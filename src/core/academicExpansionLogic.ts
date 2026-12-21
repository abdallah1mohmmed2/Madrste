import { getGradeGradingPolicy } from './gradesConfigRepository';
import { calcAttendanceStats, calcGradebookResult, escapeHtml } from './logic';
import type {
  AttendanceRecordMap,
  ControlExamRow,
  CurriculumLessonStatus,
  CurriculumUnit,
  ExamPaper,
  ExamPaperStatus,
  ExamPaperType,
  ExamQuestionType,
  GradeLevel,
  GradeSubjectConfig,
  GradebookStudentRow,
  Section,
  StaffMember,
  StudentRecord,
  Subject,
  SubjectBook,
  SubjectRecord,
  TeacherAssignment,
  TeacherDailyLog,
} from './types';

export interface ExpansionStateSlice {
  gradeLevels: GradeLevel[];
  sections: Section[];
  subjectCatalog: Subject[];
  gradeSubjectConfigs: GradeSubjectConfig[];
  subjects: SubjectRecord[];
  students: StudentRecord[];
  staff: StaffMember[];
  assignments: TeacherAssignment[];
  attendance: AttendanceRecordMap;
  gradebookRows: GradebookStudentRow[];
  gradebookRounding: 'ceil' | 'exact';
  gradebookWorkflow: 'draft' | 'submitted' | 'locked';
  controlRows: ControlExamRow[];
  controlLockLevel: 0 | 1 | 2;
  teacherDailyLogs: TeacherDailyLog[];
  examPapers: ExamPaper[];
  curriculumUnits: CurriculumUnit[];
  subjectBooks: SubjectBook[];
}

export const EXAM_TYPE_LABELS: Record<ExamPaperType, string> = {
  monthly: 'شهري',
  midterm: 'نصفي (فصل أول)',
  final: 'نهائي (فصل ثاني)',
};

export const EXAM_STATUS_LABELS: Record<ExamPaperStatus, string> = {
  draft: 'مسودة',
  submitted: 'بانتظار الاعتماد',
  revision_requested: 'مطلوب تعديل',
  approved: 'معتمد للطباعة',
};

export const QUESTION_TYPE_LABELS: Record<ExamQuestionType, string> = {
  mcq: 'اختيار من متعدد',
  true_false: 'صح / خطأ',
  essay: 'مقالي / إنشائي',
};

export const LESSON_STATUS_LABELS: Record<CurriculumLessonStatus, string> = {
  completed: 'مكتمل',
  current: 'الدرس الحالي',
  upcoming: 'قادم',
  behind: 'متأخر عن الخطة',
};

export const BOOK_CONDITION_LABELS: Record<SubjectBook['conditionRef'], string> = {
  new: 'جديد فقط',
  used: 'مستخدم فقط',
  both: 'جديد ومستخدم',
};

export function sanitizeExternalUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  return '';
}

export function computeExamPaperTotalMarks(paper: Pick<ExamPaper, 'questions'>): number {
  return paper.questions.reduce((acc, q) => acc + Math.max(0, Number(q.marks) || 0), 0);
}

export function validateExamPaper(paper: ExamPaper): { ok: boolean; error?: string; totalMarks: number } {
  const totalMarks = computeExamPaperTotalMarks(paper);
  if (!paper.title.trim() || paper.title.trim().length < 3) {
    return { ok: false, error: 'أدخل عنواناً واضحاً للاختبار (3 أحرف على الأقل).', totalMarks };
  }
  if (!Number.isFinite(paper.maxScore) || paper.maxScore <= 0 || paper.maxScore > 500) {
    return { ok: false, error: 'الدرجة العظمى للاختبار يجب أن تكون بين 1 و 500.', totalMarks };
  }
  if (!Number.isFinite(paper.durationMinutes) || paper.durationMinutes < 10 || paper.durationMinutes > 300) {
    return { ok: false, error: 'مدة الاختبار يجب أن تكون بين 10 و 300 دقيقة.', totalMarks };
  }
  if (paper.questions.length === 0 && !paper.attachmentName && !paper.attachmentUrl) {
    return {
      ok: false,
      error: 'أضف سؤالاً واحداً على الأقل أو أرفق ملف أسئلة (PDF/Word) قبل التسليم.',
      totalMarks,
    };
  }
  if (paper.questions.length > 0 && Math.abs(totalMarks - paper.maxScore) > 0.01) {
    return {
      ok: false,
      error: `مجموع درجات الأسئلة (${totalMarks}) لا يطابق الدرجة العظمى للاختبار (${paper.maxScore}).`,
      totalMarks,
    };
  }
  return { ok: true, totalMarks };
}

export function buildExamPaperPrintHtml(params: {
  paper: ExamPaper;
  schoolName: string;
  gradeName: string;
  subjectName: string;
  academicYear: string;
}): string {
  const { paper, schoolName, gradeName, subjectName, academicYear } = params;
  const totalMarks = computeExamPaperTotalMarks(paper);
  const questionsHtml = paper.questions
    .map((q, idx) => {
      const optionsHtml =
        q.type === 'mcq' && q.options?.length
          ? `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 18px;margin-top:6px;padding-right:16px;">
              ${q.options
                .map((opt, oIdx) => `<span>(${['أ', 'ب', 'ج', 'د', 'هـ'][oIdx] || oIdx + 1}) ${escapeHtml(opt)}</span>`)
                .join('')}
            </div>`
          : q.type === 'true_false'
            ? `<div style="margin-top:6px;padding-right:16px;">( &nbsp;&nbsp;&nbsp; ) صح &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ( &nbsp;&nbsp;&nbsp; ) خطأ</div>`
            : `<div style="margin-top:10px;border-bottom:1px dashed #64748b;height:20px;"></div>
               <div style="margin-top:10px;border-bottom:1px dashed #64748b;height:20px;"></div>`;

      return `
        <div style="margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid #e2e8f0;break-inside:avoid;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
            <div style="font-weight:700;font-size:0.95rem;">س${idx + 1}: ${escapeHtml(q.prompt)}</div>
            <div style="white-space:nowrap;font-weight:700;font-size:0.85rem;color:#0f172a;">(${q.marks} درجات)</div>
          </div>
          <div style="font-size:0.75rem;color:#475569;margin-top:2px;">${escapeHtml(QUESTION_TYPE_LABELS[q.type])}</div>
          ${optionsHtml}
        </div>
      `;
    })
    .join('');

  return `
    <div dir="rtl" style="font-family:inherit;color:#0f172a;">
      <div style="border:2px solid #0f172a;padding:12px 14px;margin-bottom:14px;display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:10px;font-size:0.86rem;">
        <div>
          <div style="font-weight:800;font-size:1rem;">${escapeHtml(schoolName)}</div>
          <div>${escapeHtml(paper.title)}</div>
          <div>العام الدراسي: ${escapeHtml(academicYear)} · ${escapeHtml(paper.termLabel)}</div>
        </div>
        <div>
          <div>الصف: <strong>${escapeHtml(gradeName)}</strong></div>
          <div>المادة: <strong>${escapeHtml(subjectName)}</strong></div>
          <div>نوع الاختبار: <strong>${escapeHtml(EXAM_TYPE_LABELS[paper.type])}</strong></div>
        </div>
        <div>
          <div>الزمن: <strong>${paper.durationMinutes} دقيقة</strong></div>
          <div>الدرجة الكلية: <strong>${paper.questions.length ? totalMarks : paper.maxScore}</strong></div>
          <div>المعلم: <strong>${escapeHtml(paper.teacherName)}</strong></div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1.6fr 1fr;gap:14px;margin-bottom:14px;padding:8px 12px;border:1px solid #94a3b8;font-size:0.88rem;">
        <div>اسم الطالب/ة رباعياً: ......................................................</div>
        <div>رقم الجلوس: ........................ · الشعبة: .............</div>
      </div>

      <div style="margin-bottom:10px;font-size:0.82rem;color:#334155;">
        تعليمات: أجب عن جميع الأسئلة بوضوح، وتأكد من كتابة رقم الجلوس قبل التسليم.
      </div>

      ${
        questionsHtml ||
        `<div style="padding:18px;border:1px dashed #64748b;text-align:center;">
          ملف الأسئلة المرفق: <strong>${escapeHtml(paper.attachmentName || paper.attachmentUrl || '—')}</strong>
        </div>`
      }

      <div style="margin-top:26px;display:flex;justify-content:space-between;font-size:0.85rem;font-weight:700;">
        <div>توقيع معلم المادة: ........................</div>
        <div>مراجعة رئيس الكنترول: ........................</div>
        <div>اعتماد مدير المدرسة: ........................</div>
      </div>
    </div>
  `;
}

export function computeUnitProgress(unit: CurriculumUnit): {
  completed: number;
  behind: number;
  current: number;
  total: number;
  pct: number;
} {
  const total = unit.lessons.length;
  const completed = unit.lessons.filter((l) => l.status === 'completed').length;
  const behind = unit.lessons.filter((l) => l.status === 'behind').length;
  const current = unit.lessons.filter((l) => l.status === 'current').length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, behind, current, total, pct };
}

export function computeOverallCurriculumProgress(units: CurriculumUnit[]): {
  completed: number;
  behind: number;
  total: number;
  pct: number;
} {
  let completed = 0;
  let behind = 0;
  let total = 0;
  for (const unit of units) {
    const p = computeUnitProgress(unit);
    completed += p.completed;
    behind += p.behind;
    total += p.total;
  }
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, behind, total, pct };
}

export function applyLessonStatusUpdate(
  units: CurriculumUnit[],
  unitId: string,
  lessonId: string,
  patch: {
    status: CurriculumLessonStatus;
    taughtDate?: string;
    pageRef?: string;
    notes?: string;
  }
): CurriculumUnit[] {
  let promoteNext = false;
  return units.map((unit) => {
    const isTargetUnit = unit.id === unitId;
    const nextLessons = unit.lessons.map((lesson) => {
      if (isTargetUnit && lesson.id === lessonId) {
        if (lesson.status !== 'completed' && patch.status === 'completed') {
          promoteNext = true;
        }
        return {
          ...lesson,
          status: patch.status,
          taughtDate: patch.taughtDate !== undefined ? patch.taughtDate : lesson.taughtDate,
          pageRef: patch.pageRef !== undefined ? patch.pageRef : lesson.pageRef,
          notes: patch.notes !== undefined ? patch.notes : lesson.notes,
        };
      }
      if (promoteNext && lesson.status === 'upcoming') {
        promoteNext = false;
        return { ...lesson, status: 'current' as const };
      }
      return lesson;
    });
    return { ...unit, lessons: nextLessons };
  });
}

/* ==========================================================================
   Data-Driven Analytics for the 7-Tab GradesManagementView
   ========================================================================== */

export interface GradeTeacherProgressRow {
  teacherId: string;
  teacherName: string;
  specialty: string;
  sections: string[];
  subjects: string[];
  gradeEntryPct: number;
  curriculumPct: number;
  attendancePct: number;
  isHomeroom: boolean;
}

export function computeGradeTeacherProgress(
  state: Pick<
    ExpansionStateSlice,
    | 'sections'
    | 'students'
    | 'staff'
    | 'assignments'
    | 'subjects'
    | 'subjectCatalog'
    | 'gradebookRows'
    | 'attendance'
    | 'curriculumUnits'
    | 'teacherDailyLogs'
  >,
  grade: GradeLevel
): GradeTeacherProgressRow[] {
  const gradeSections = state.sections.filter((sec) => sec.gradeLevelId === grade.id);
  const sectionCodeSet = new Set(gradeSections.map((sec) => sec.code));
  const homeroomIds = new Set(
    gradeSections.map((sec) => sec.homeroomTeacherId).filter((x): x is string => Boolean(x))
  );
  const staffById = new Map(state.staff.map((m) => [m.id, m]));
  const subKeyByName = new Map(state.subjectCatalog.map((sub) => [sub.name.trim(), sub.key]));

  const teacherMap = new Map<string, { sections: Set<string>; subjects: Set<string> }>();
  for (const a of state.assignments) {
    if (!sectionCodeSet.has(a.section)) continue;
    const entry = teacherMap.get(a.teacherId) || { sections: new Set(), subjects: new Set() };
    entry.sections.add(a.section);
    entry.subjects.add(a.subject);
    teacherMap.set(a.teacherId, entry);
  }
  for (const sec of gradeSections) {
    if (!sec.homeroomTeacherId) continue;
    const entry = teacherMap.get(sec.homeroomTeacherId) || { sections: new Set(), subjects: new Set() };
    entry.sections.add(sec.code);
    const staff = staffById.get(sec.homeroomTeacherId);
    if (staff?.specialty) entry.subjects.add(staff.specialty);
    teacherMap.set(sec.homeroomTeacherId, entry);
  }

  const out: GradeTeacherProgressRow[] = [];
  for (const [teacherId, data] of teacherMap.entries()) {
    const member = staffById.get(teacherId);
    const teacherName = member?.name || state.assignments.find((a) => a.teacherId === teacherId)?.teacherName || teacherId;
    const secCodes = Array.from(data.sections);
    const subNames = Array.from(data.subjects);
    const secStudents = state.students.filter((st) => secCodes.includes(st.grade));
    const stuIdSet = new Set(secStudents.map((st) => st.id));

    // Grade entry %
    let totalCells = 0;
    let filledCells = 0;
    const matchedKeys = subNames
      .map((name) => subKeyByName.get(name.trim()))
      .filter((k): k is string => Boolean(k));
    const relevantSubjects = state.subjects.filter((s) =>
      matchedKeys.length ? matchedKeys.includes(s.key) : s.gradeCodes.some((c) => secCodes.includes(c))
    );
    const rows = state.gradebookRows.filter((r) => stuIdSet.has(r.studentId));
    for (const row of rows) {
      for (const sub of relevantSubjects) {
        const scores = row.scores[sub.key] || {};
        for (const col of sub.cols) {
          totalCells += 1;
          if (scores[col.key] !== '' && scores[col.key] !== undefined) filledCells += 1;
        }
      }
    }
    const gradeEntryPct = totalCells > 0 ? Math.round((filledCells / totalCells) * 100) : 0;

    // Curriculum pacing %
    const units = state.curriculumUnits.filter(
      (u) => u.gradeLevelId === grade.id && (!matchedKeys.length || matchedKeys.includes(u.subjectKey))
    );
    const curriculumPct = units.length
      ? computeOverallCurriculumProgress(units).pct
      : (() => {
          const logs = state.teacherDailyLogs.filter((l) => l.teacherId === teacherId);
          return logs.length ? Math.min(100, logs.length * 20) : 0;
        })();

    // Attendance entry %
    const markedStudents = secStudents.filter((st) => {
      const rec = state.attendance[st.id]?.records || {};
      return Object.keys(rec).length > 0;
    }).length;
    const attendancePct = secStudents.length
      ? Math.round((markedStudents / secStudents.length) * 100)
      : 0;

    out.push({
      teacherId,
      teacherName,
      specialty: member?.specialty || subNames[0] || '—',
      sections: secCodes,
      subjects: subNames,
      gradeEntryPct,
      curriculumPct,
      attendancePct,
      isHomeroom: homeroomIds.has(teacherId),
    });
  }

  return out.sort((a, b) => a.teacherName.localeCompare(b.teacherName, 'ar'));
}

export type ExamProgressState = 'not_started' | 'in_progress' | 'pending_approval' | 'locked';

export interface SubjectExamProgressRow {
  subjectKey: string;
  subjectName: string;
  monthly: ExamProgressState;
  midterm: ExamProgressState;
  final: ExamProgressState;
  monthlyFilledPct: number;
}

export const EXAM_PROGRESS_LABELS: Record<ExamProgressState, string> = {
  not_started: 'لم يبدأ',
  in_progress: 'جاري الرصد',
  pending_approval: 'بانتظار الاعتماد',
  locked: 'معتمد ومقفل',
};

export function computeGradeExamsProgressMatrix(
  state: Pick<
    ExpansionStateSlice,
    | 'sections'
    | 'students'
    | 'subjectCatalog'
    | 'gradeSubjectConfigs'
    | 'subjects'
    | 'gradebookRows'
    | 'gradebookWorkflow'
    | 'controlRows'
    | 'controlLockLevel'
    | 'examPapers'
  >,
  grade: GradeLevel
): SubjectExamProgressRow[] {
  const secCodes = new Set(
    state.sections.filter((sec) => sec.gradeLevelId === grade.id).map((sec) => sec.code)
  );
  const stuIds = new Set(
    state.students.filter((st) => secCodes.has(st.grade)).map((st) => st.id)
  );
  const cfgs = state.gradeSubjectConfigs.filter(
    (c) => c.gradeLevelId === grade.id && c.isActive
  );
  const catalogByKey = new Map(state.subjectCatalog.map((s) => [s.key, s]));
  const subjectsByKey = new Map(state.subjects.map((s) => [s.key, s]));
  const gradeGbRows = state.gradebookRows.filter((r) => stuIds.has(r.studentId));
  const gradeCtrlRows = state.controlRows.filter((r) => stuIds.has(r.studentId));

  const ctrlFilled = gradeCtrlRows.filter((r) => r.entry1 !== undefined && r.entry1 !== null).length;

  return cfgs.map((cfg) => {
    const subName = catalogByKey.get(cfg.subjectKey)?.name || cfg.subjectKey;
    const subRec = subjectsByKey.get(cfg.subjectKey);
    const cols = subRec?.cols || [];

    let total = 0;
    let filled = 0;
    for (const row of gradeGbRows) {
      const sc = row.scores[cfg.subjectKey] || {};
      for (const col of cols) {
        total += 1;
        if (sc[col.key] !== '' && sc[col.key] !== undefined) filled += 1;
      }
    }
    const pct = total > 0 ? Math.round((filled / total) * 100) : 0;

    const papersForSub = state.examPapers.filter(
      (p) => p.gradeLevelId === grade.id && p.subjectKey === cfg.subjectKey
    );
    const deriveFromPaper = (type: ExamPaperType, fallback: ExamProgressState): ExamProgressState => {
      const p = papersForSub.find((x) => x.type === type);
      if (p?.status === 'approved') return 'locked';
      if (p?.status === 'submitted') return 'pending_approval';
      return fallback;
    };

    const monthly: ExamProgressState =
      state.gradebookWorkflow === 'locked'
        ? 'locked'
        : state.gradebookWorkflow === 'submitted'
          ? 'pending_approval'
          : pct > 0
            ? 'in_progress'
            : deriveFromPaper('monthly', 'not_started');

    const midterm: ExamProgressState =
      state.controlLockLevel >= 2
        ? 'locked'
        : state.controlLockLevel === 1
          ? 'pending_approval'
          : deriveFromPaper('midterm', ctrlFilled > 0 ? 'in_progress' : pct >= 50 ? 'in_progress' : 'not_started');

    const final: ExamProgressState =
      state.controlLockLevel >= 2
        ? 'locked'
        : deriveFromPaper('final', 'not_started');

    return {
      subjectKey: cfg.subjectKey,
      subjectName: subName,
      monthly,
      midterm,
      final,
      monthlyFilledPct: pct,
    };
  });
}

export interface HonorRollEntry {
  studentId: string;
  studentName: string;
  sectionCode: string;
  earned: number;
  maxPossible: number;
  pct: number;
  rank: number;
  rankLabel: string;
  isTied: boolean;
  estimate: string;
}

const ARABIC_ORDINALS = [
  '',
  'الأول',
  'الثاني',
  'الثالث',
  'الرابع',
  'الخامس',
  'السادس',
  'السابع',
  'الثامن',
  'التاسع',
  'العاشر',
];

export function getArabicEstimateLabel(pct: number): string {
  if (pct >= 90) return 'ممتاز';
  if (pct >= 80) return 'جيد جداً';
  if (pct >= 65) return 'جيد';
  if (pct >= 50) return 'مقبول';
  return 'ضعيف / راسب';
}

export function computeGradeTop10HonorRoll(
  state: Pick<
    ExpansionStateSlice,
    | 'sections'
    | 'students'
    | 'gradeSubjectConfigs'
    | 'subjects'
    | 'gradebookRows'
    | 'gradebookRounding'
    | 'controlRows'
  >,
  grade: GradeLevel,
  period: 'half_year' | 'end_year'
): HonorRollEntry[] {
  const secCodes = new Set(
    state.sections.filter((sec) => sec.gradeLevelId === grade.id).map((sec) => sec.code)
  );
  const activeStudents = state.students.filter(
    (st) => secCodes.has(st.grade) && st.status !== 'مستبعد' && st.status !== 'منقول'
  );
  const countedConfigs = state.gradeSubjectConfigs.filter(
    (c) => c.gradeLevelId === grade.id && c.isActive && c.isCountedInTotal
  );
  const subjectsByKey = new Map(state.subjects.map((s) => [s.key, s]));
  const gbByStudent = new Map(state.gradebookRows.map((r) => [r.studentId, r]));
  const ctrlByStudent = new Map(state.controlRows.map((r) => [r.studentId, r]));

  const scored = activeStudents.map((st) => {
    const gb = gbByStudent.get(st.id);
    const ctrl = ctrlByStudent.get(st.id);
    let earned = 0;
    let maxPossible = 0;

    if (gb && countedConfigs.length) {
      for (const cfg of countedConfigs) {
        const subRec = subjectsByKey.get(cfg.subjectKey);
        const cols = subRec?.cols || [];
        if (cols.length) {
          const res = calcGradebookResult(gb.scores[cfg.subjectKey] || {}, cols, state.gradebookRounding);
          earned += res.earned;
          maxPossible += res.max;
        }
      }
    }

    if (period === 'end_year' && ctrl && typeof ctrl.entry1 === 'number') {
      const policy = getGradeGradingPolicy(grade);
      earned += ctrl.entry1;
      maxPossible += policy.controlExamMax;
    }

    const pct = maxPossible > 0 ? Math.round((earned / maxPossible) * 1000) / 10 : 0;
    return {
      studentId: st.id,
      studentName: st.name,
      sectionCode: st.grade,
      earned: Math.round(earned * 10) / 10,
      maxPossible: Math.round(maxPossible * 10) / 10,
      pct,
    };
  });

  const sorted = scored.sort((a, b) => b.pct - a.pct || a.studentName.localeCompare(b.studentName, 'ar'));
  const pctCounts = new Map<number, number>();
  for (const item of sorted) {
    pctCounts.set(item.pct, (pctCounts.get(item.pct) || 0) + 1);
  }

  let currentRank = 0;
  let prevPct: number | null = null;
  const ranked: HonorRollEntry[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i];
    if (prevPct === null || item.pct !== prevPct) {
      currentRank = i + 1;
      prevPct = item.pct;
    }
    if (currentRank > 10) break;
    const isTied = (pctCounts.get(item.pct) || 0) > 1;
    const ordinal = ARABIC_ORDINALS[currentRank] || `المركز ${currentRank}`;
    ranked.push({
      ...item,
      rank: currentRank,
      rankLabel: isTied ? `${ordinal} مكرر` : ordinal,
      isTied,
      estimate: getArabicEstimateLabel(item.pct),
    });
  }

  return ranked;
}

export function getStudentAttendanceSummaryPct(
  student: StudentRecord,
  attendance: AttendanceRecordMap,
  holidayDays?: Set<number>
): number {
  const rec = attendance[student.id]?.records || {};
  return calcAttendanceStats(student, rec, undefined, undefined, holidayDays).pct;
}

/* ==========================================================================
   Initial Starter Seed Data (Used ONLY when new collections don't exist yet)
   Derived directly from the school's real grades, subjects & staff.
   ========================================================================== */

export function buildInitialExamPapers(state: {
  gradeLevels: GradeLevel[];
  subjectCatalog: Subject[];
  staff: StaffMember[];
}): ExamPaper[] {
  const activeGrades = state.gradeLevels.filter((g) => g.isActive);
  const g1 = activeGrades[0] || state.gradeLevels[0];
  const g2 = activeGrades[1] || g1;
  const teacher1 = state.staff.find((m) => m.role === 'معلم') || state.staff[0];
  const teacher2 = state.staff.filter((m) => m.role === 'معلم')[1] || teacher1;
  const mathKey = state.subjectCatalog.find((s) => s.key === 'math')?.key || state.subjectCatalog[0]?.key || 'math';
  const arKey = state.subjectCatalog.find((s) => s.key === 'arabic')?.key || mathKey;
  if (!g1 || !teacher1) return [];

  return [
    {
      id: 'EXP-101',
      gradeLevelId: g1.id,
      subjectKey: mathKey,
      teacherId: teacher1.id,
      teacherName: teacher1.name,
      type: 'midterm',
      title: `الاختبار النصفي لمادة الرياضيات — ${g1.name}`,
      termLabel: 'الفصل الدراسي الأول',
      durationMinutes: 60,
      maxScore: 30,
      status: 'submitted',
      submittedAt: '2026-12-18',
      updatedAt: '2026-12-18',
      questions: [
        {
          id: 'Q-1',
          type: 'mcq',
          prompt: 'إذا كانت د(س) = 2س + 3 فإن قيمة د(4) تساوي:',
          marks: 6,
          options: ['8', '11', '9', '14'],
          correctAnswer: '11',
        },
        {
          id: 'Q-2',
          type: 'true_false',
          prompt: 'مجموع زوايا المثلث الداخلية في الهندسة الإقليدية يساوي 180 درجة.',
          marks: 4,
          correctAnswer: 'صح',
        },
        {
          id: 'Q-3',
          type: 'essay',
          prompt: 'حل المعادلة التالية موضحاً جميع الخطوات: 3س - 5 = 2س + 7 ثم تحقق من صحة الحل.',
          marks: 10,
        },
        {
          id: 'Q-4',
          type: 'essay',
          prompt: 'أوجد مساحة ومحيط مستطيل طوله 12 سم وعرضه 7 سم مع كتابة القانون المستخدم.',
          marks: 10,
        },
      ],
    },
    {
      id: 'EXP-102',
      gradeLevelId: g2?.id || g1.id,
      subjectKey: arKey,
      teacherId: teacher2?.id || teacher1.id,
      teacherName: teacher2?.name || teacher1.name,
      type: 'monthly',
      title: `الاختبار الشهري للغة العربية — ${g2?.name || g1.name}`,
      termLabel: 'الفصل الدراسي الأول',
      durationMinutes: 45,
      maxScore: 20,
      status: 'approved',
      submittedAt: '2026-12-12',
      reviewedAt: '2026-12-14',
      reviewerNote: 'الأسئلة واضحة ومتوازنة ومطابقة لجدول المواصفات — معتمدة للطباعة.',
      updatedAt: '2026-12-14',
      questions: [
        {
          id: 'Q-201',
          type: 'mcq',
          prompt: 'نوع الخبر في جملة (العلمُ نورٌ يهدي الناس) هو:',
          marks: 5,
          options: ['مفرد', 'جملة اسمية', 'جملة فعلية', 'شبه جملة'],
          correctAnswer: 'مفرد',
        },
        {
          id: 'Q-202',
          type: 'true_false',
          prompt: 'الفاعل مرفوع دائماً وتكون علامة رفعه الضمة في الاسم المفرد.',
          marks: 5,
          correctAnswer: 'صح',
        },
        {
          id: 'Q-203',
          type: 'essay',
          prompt: 'أعرب الجملة الآتية إعراباً كاملاً: يكتبُ الطالبُ الدرسَ باجتهادٍ.',
          marks: 10,
        },
      ],
    },
  ];
}

export function buildInitialCurriculumUnits(state: {
  gradeLevels: GradeLevel[];
  subjectCatalog: Subject[];
}): CurriculumUnit[] {
  const activeGrades = state.gradeLevels.filter((g) => g.isActive);
  const g1 = activeGrades[0] || state.gradeLevels[0];
  const mathKey = state.subjectCatalog.find((s) => s.key === 'math')?.key || state.subjectCatalog[0]?.key || 'math';
  if (!g1) return [];

  return [
    {
      id: 'UNIT-MATH-1',
      gradeLevelId: g1.id,
      subjectKey: mathKey,
      unitNumber: 1,
      title: 'الوحدة الأولى: الجبر والمعادلات الخطية',
      description: 'مفاهيم المتغيرات وحل المعادلات والأنظمة الخطية بيانياً وجبرياً.',
      lessons: [
        { id: 'LSN-101', lessonIndex: 1, title: 'مقدمة في العبارات الجبرية', pageRef: 'ص 8 - 12', plannedDate: '2026-11-02', taughtDate: '2026-11-02', status: 'completed', notes: 'تفاعل ممتاز من الطلاب' },
        { id: 'LSN-102', lessonIndex: 2, title: 'حل المعادلات الخطية ذات الخطوة الواحدة', pageRef: 'ص 13 - 18', plannedDate: '2026-11-06', taughtDate: '2026-11-07', status: 'completed', notes: 'حل تمارين الكتاب كاملة' },
        { id: 'LSN-103', lessonIndex: 3, title: 'المعادلات ذات المتغيرين والتمثيل البياني', pageRef: 'ص 19 - 25', plannedDate: '2026-11-12', taughtDate: '2026-11-13', status: 'completed' },
        { id: 'LSN-104', lessonIndex: 4, title: 'ميل المستقيم ومعادلة الخط المستقيم', pageRef: 'ص 26 - 32', plannedDate: '2026-11-18', taughtDate: '2026-11-19', status: 'completed' },
      ],
    },
    {
      id: 'UNIT-MATH-2',
      gradeLevelId: g1.id,
      subjectKey: mathKey,
      unitNumber: 2,
      title: 'الوحدة الثانية: الدوال والمثلثات',
      description: 'دراسة الدوال الأساسية والنسب المثلثية وتطبيقاتها العملية.',
      lessons: [
        { id: 'LSN-201', lessonIndex: 5, title: 'مفهوم الدالة والمجال والمدى', pageRef: 'ص 34 - 40', plannedDate: '2026-11-26', taughtDate: '2026-11-27', status: 'completed' },
        { id: 'LSN-202', lessonIndex: 6, title: 'النسب المثلثية في المثلث القائم', pageRef: 'ص 41 - 47', plannedDate: '2026-12-03', status: 'behind', notes: 'مؤجل بسبب إجازة رسمية — يُعوض الأسبوع القادم' },
        { id: 'LSN-203', lessonIndex: 7, title: 'الدوال المثلثية وتطبيقاتها الهندسية', pageRef: 'ص 48 - 55', plannedDate: '2026-12-18', status: 'current', notes: 'جارٍ الشرح والأنشطة الصفية' },
        { id: 'LSN-204', lessonIndex: 8, title: 'حل المثلثات وتطبيقات الارتفاع والانخفاض', pageRef: 'ص 56 - 62', plannedDate: '2026-12-26', status: 'upcoming' },
        { id: 'LSN-205', lessonIndex: 9, title: 'مراجعة الوحدة والتقويم التكويني', pageRef: 'ص 63 - 68', plannedDate: '2027-01-03', status: 'upcoming' },
      ],
    },
  ];
}

export function buildInitialSubjectBooks(state: {
  gradeLevels: GradeLevel[];
  subjectCatalog: Subject[];
  gradeSubjectConfigs: GradeSubjectConfig[];
}): SubjectBook[] {
  const catalogByKey = new Map(state.subjectCatalog.map((s) => [s.key, s]));
  const activeGrades = new Set(state.gradeLevels.filter((g) => g.isActive).map((g) => g.id));
  const out: SubjectBook[] = [];

  for (const cfg of state.gradeSubjectConfigs) {
    if (!cfg.isActive || !activeGrades.has(cfg.gradeLevelId)) continue;
    const sub = catalogByKey.get(cfg.subjectKey);
    if (!sub || !sub.hasTextbook) continue;
    if (out.length >= 12) break;
    out.push({
      id: `SBK-${cfg.gradeLevelId}-${cfg.subjectKey}`,
      gradeLevelId: cfg.gradeLevelId,
      subjectKey: cfg.subjectKey,
      title: cfg.textbookTitle || `كتاب ${sub.name} المقرر`,
      edition: 'طبعة 2026 / 2027',
      author: 'قطاع المناهج والتوجيه التربوي',
      totalPages: 148,
      totalUnits: 6,
      conditionRef: 'both',
      newCount: cfg.textbookStockNew ?? 30,
      usedCount: cfg.textbookStockUsed ?? 8,
      notes: 'مرتبط تلقائياً بمخزون الكتب وتبويب المواد الدراسية.',
      updatedBy: 'إدارة المدرسة',
      updatedAt: '2026-12-15',
    });
  }
  return out;
}
