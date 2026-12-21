import type {
  AttendanceCode,
  ExamCommitteeSummary,
  GradeClassRecord,
  GradeCellValue,
  GradebookStudentRow,
  PeriodScheduleConfig,
  StaffMember,
  StudentRecord,
  SubjectRecord,
  TeacherAssignment,
  TimetableSlot,
} from './types';
import {
  buildDailyBellSchedule,
  calcAttendanceStats,
  calcGradebookResult,
  normalizeArabic,
} from './logic';
import type { CloudMemberRecord } from './cloudRbac';

export type BehaviorTagKind = 'star' | 'forgot_book' | 'noise' | 'missing_hw';

export interface BehaviorTagMeta {
  kind: BehaviorTagKind;
  label: string;
  shortLabel: string;
  delta: number; // Points effect on monthly discipline/participation
  tone: 'success' | 'warning' | 'danger';
}

export const BEHAVIOR_TAGS: BehaviorTagMeta[] = [
  { kind: 'star', label: 'مشاركة ممتازة ★', shortLabel: 'مشاركة ★', delta: 0.5, tone: 'success' },
  { kind: 'forgot_book', label: 'نسيان كتاب', shortLabel: 'نسيان كتاب', delta: -0.5, tone: 'warning' },
  { kind: 'missing_hw', label: 'واجب ناقص', shortLabel: 'واجب ناقص', delta: -0.5, tone: 'warning' },
  { kind: 'noise', label: 'شغب / تشتيت', shortLabel: 'شغب', delta: -1, tone: 'danger' },
];

export interface TeacherBehaviorEvent {
  id: string;
  studentId: string;
  classCode: string;
  subjectKey: string;
  kind: BehaviorTagKind;
  date: string;
  note?: string;
}

export interface TeacherLessonLog {
  id: string;
  teacherId: string;
  classCode: string;
  subjectKey: string;
  date: string;
  lessonTitle: string;
  pageRef: string;
  lessonIndex: number; // e.g., 1..totalLessons
  notes?: string;
}

export interface TeacherCurriculumPlan {
  subjectKey: string;
  classCode: string;
  totalLessons: number;
  expectedLessonNow: number;
  termLabel: string;
}

export interface TeacherQuickNote {
  id: string;
  teacherId: string;
  classCode: string;
  text: string;
  done: boolean;
  createdAt: string;
}

export interface ProctoringDuty {
  id: string;
  dayLabel: string;
  dateStr: string;
  periodLabel: string;
  subjectName: string;
  committeeNumber: number;
  roomName: string;
  buildingName: string;
  role: 'أساسي' | 'احتياطي';
}

export interface TeacherIdentity {
  staffId: string;
  displayName: string;
  specialty: string;
  assignedGrades: string[];
  assignedSubjects: string[]; // Subject names or keys
  isHomeroom: boolean;
  homeroomGrade: string | null;
  hasAttendanceDuty: boolean;
  allowTermExamEntry: boolean;
  isScoped: boolean;
}

export interface GsyncPacket {
  format: 'YS-GSYNC-1';
  createdAt: string;
  teacherId: string;
  teacherName: string;
  assignedGrades: string[];
  assignedSubjects: string[];
  gradebookCount: number;
  attendanceCount: number;
  lessonLogCount: number;
  behaviorCount: number;
  payload: {
    gradebookRows: Array<{
      studentId: string;
      scores: Record<string, Record<string, GradeCellValue>>;
    }>;
    datedAttendance: Record<string, Record<string, AttendanceCode>>;
    lessonLogs: TeacherLessonLog[];
    behaviorEvents: TeacherBehaviorEvent[];
  };
  checksum: string;
}

export function computeSimpleChecksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function resolveTeacherIdentity(params: {
  staff: StaffMember[];
  assignments: TeacherAssignment[];
  activeMember: CloudMemberRecord | null;
  impersonatingName: string | null;
  allowTermExamEntry?: boolean;
}): TeacherIdentity {
  const { staff, assignments, activeMember, impersonatingName, allowTermExamEntry = false } = params;

  let matchedStaff: StaffMember | undefined;
  if (activeMember?.staffId) {
    matchedStaff = staff.find((st) => st.id === activeMember.staffId);
  }
  if (!matchedStaff && impersonatingName) {
    matchedStaff = staff.find((st) => normalizeArabic(st.name) === normalizeArabic(impersonatingName));
  }
  if (!matchedStaff && activeMember?.displayName) {
    matchedStaff = staff.find(
      (st) => normalizeArabic(st.name) === normalizeArabic(activeMember.displayName)
    );
  }
  if (!matchedStaff) {
    matchedStaff = staff.find((st) => st.role === 'معلم' && st.active) || staff[0];
  }

  const staffId = matchedStaff?.id || 'EMP-129';
  const displayName = activeMember?.displayName || matchedStaff?.name || 'معلم المادة';
  const specialty = matchedStaff?.specialty || 'التدريس';

  const myAssignments = assignments.filter((a) => a.teacherId === staffId);

  const isCloudTeacher = activeMember?.role === 'teacher';
  const gradesFromCloud = activeMember?.assignedGrades?.filter(Boolean) || [];
  const gradesFromAssignments = myAssignments.map((a) => a.section);
  const gradesFromStaff = matchedStaff?.assignedClasses || [];
  const assignedGrades = Array.from(
    new Set(
      isCloudTeacher
        ? gradesFromCloud
        : gradesFromCloud.length
          ? gradesFromCloud
          : gradesFromAssignments.length
            ? gradesFromAssignments
            : gradesFromStaff
    )
  );

  const subjectsFromCloud = activeMember?.assignedSubjects?.filter(Boolean) || [];
  const subjectsFromAssignments = myAssignments.map((a) => a.subject);
  const assignedSubjects = Array.from(
    new Set(
      subjectsFromCloud.length
        ? subjectsFromCloud
        : subjectsFromAssignments.length
          ? subjectsFromAssignments
          : specialty
            ? [specialty]
            : []
    )
  );

  const hasLeadershipAllowance = Boolean(
    matchedStaff?.allowances?.classLeadership && matchedStaff.allowances.classLeadership > 0
  );
  const isHomeroom = hasLeadershipAllowance && assignedGrades.length > 0;
  const homeroomGrade = isHomeroom ? assignedGrades[0] : null;
  const hasAttendanceDuty = isHomeroom || myAssignments.some((a) => a.type === 'primary');

  return {
    staffId,
    displayName,
    specialty,
    assignedGrades,
    assignedSubjects,
    isHomeroom,
    homeroomGrade,
    hasAttendanceDuty,
    allowTermExamEntry,
    isScoped: isCloudTeacher || assignedGrades.length > 0 || assignedSubjects.length > 0,
  };
}

export function getTeacherScopedClasses(
  classes: GradeClassRecord[],
  identity: TeacherIdentity
): GradeClassRecord[] {
  if (!identity.assignedGrades.length) {
    return identity.isScoped ? [] : classes;
  }
  const allowed = new Set(identity.assignedGrades);
  return classes.filter((c) => allowed.has(c.code));
}

export function subjectMatchesIdentity(
  subject: SubjectRecord,
  identity: TeacherIdentity
): boolean {
  if (!identity.assignedSubjects.length) return true;
  const subName = normalizeArabic(subject.name);
  const subKey = normalizeArabic(subject.key);
  return identity.assignedSubjects.some((raw) => {
    const n = normalizeArabic(raw);
    return n === subKey || n === subName || subName.includes(n) || n.includes(subName);
  });
}

export function getTeacherScopedSubjects(
  subjects: SubjectRecord[],
  identity: TeacherIdentity,
  gradeFilter = 'all'
): SubjectRecord[] {
  const byTeacher = subjects.filter((s) => subjectMatchesIdentity(s, identity));
  const pool = byTeacher.length ? byTeacher : subjects;
  if (gradeFilter === 'all') {
    if (!identity.assignedGrades.length) return pool;
    const gSet = new Set(identity.assignedGrades);
    return pool.filter((s) => s.gradeCodes.some((g) => gSet.has(g)));
  }
  return pool.filter((s) => s.gradeCodes.includes(gradeFilter));
}

export function getTeacherScopedStudents(
  students: StudentRecord[],
  identity: TeacherIdentity
): StudentRecord[] {
  const active = students.filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد');
  if (!identity.assignedGrades.length) {
    return identity.isScoped ? [] : active;
  }
  const allowed = new Set(identity.assignedGrades);
  return active.filter((st) => allowed.has(st.grade));
}

export function stripSecretStudentFieldsForTeacher(student: StudentRecord): StudentRecord {
  return {
    ...student,
    secret: null,
    revealedSecret: false,
  };
}

export interface TodayTeacherPeriod {
  periodNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  classCode: string;
  subject: string;
  location: string;
  state: 'current' | 'next' | 'done' | 'upcoming';
}

export function getTeacherTodaySchedule(params: {
  timetable: TimetableSlot[];
  classes: GradeClassRecord[];
  periodConfig: PeriodScheduleConfig;
  identity: TeacherIdentity;
  dayIndex: number; // 0 = Saturday/Sunday index used in app
  currentPeriodNumber?: number;
}): TodayTeacherPeriod[] {
  const { timetable, classes, periodConfig, identity, dayIndex, currentPeriodNumber = 3 } = params;
  const bell = buildDailyBellSchedule(periodConfig).filter((b) => b.kind === 'period');

  const slots = timetable
    .filter((slot) => {
      const matchTeacher =
        slot.teacherId === identity.staffId ||
        normalizeArabic(slot.teacherName) === normalizeArabic(identity.displayName);
      return matchTeacher && slot.dayIndex === dayIndex;
    })
    .sort((a, b) => a.period - b.period);

  // If no explicit slots exist for this dayIndex, synthesize a sensible preview from assignments
  const resolvedSlots = slots.length
    ? slots
    : identity.assignedGrades.slice(0, 3).map((gradeCode, idx) => ({
        classCode: gradeCode,
        dayIndex,
        period: idx === 0 ? currentPeriodNumber : currentPeriodNumber + idx + 1,
        subject: identity.assignedSubjects[0] || identity.specialty,
        teacherId: identity.staffId,
        teacherName: identity.displayName,
      }));

  let foundNext = false;
  return resolvedSlots.map((slot) => {
    const b = bell.find((item) => item.periodNumber === slot.period);
    const cls = classes.find((c) => c.code === slot.classCode);
    let state: TodayTeacherPeriod['state'] = 'upcoming';
    if (slot.period < currentPeriodNumber) {
      state = 'done';
    } else if (slot.period === currentPeriodNumber) {
      state = 'current';
    } else if (!foundNext) {
      state = 'next';
      foundNext = true;
    }

    return {
      periodNumber: slot.period,
      label: b?.label || `الحصة ${slot.period}`,
      startTime: b?.startTime || '08:00',
      endTime: b?.endTime || '08:45',
      classCode: slot.classCode,
      subject: slot.subject,
      location: cls?.location || `قاعة ${slot.classCode}`,
      state,
    };
  });
}

export function getTeacherProctoringDuties(params: {
  committees: ExamCommitteeSummary[];
  identity: TeacherIdentity;
  examTitle?: string;
}): ProctoringDuty[] {
  const { committees, identity } = params;
  if (!committees.length) {
    return [
      {
        id: `PRC-${identity.staffId}-1`,
        dayLabel: 'الأحد',
        dateStr: '2027-01-10',
        periodLabel: 'الفترة الأولى (08:00 - 10:00)',
        subjectName: identity.assignedSubjects[0] || identity.specialty || 'الاختبار النصفي',
        committeeNumber: 1,
        roomName: 'قاعة 201 · الدور الثاني',
        buildingName: 'مبنى البنين',
        role: 'أساسي',
      },
      {
        id: `PRC-${identity.staffId}-2`,
        dayLabel: 'الثلاثاء',
        dateStr: '2027-01-12',
        periodLabel: 'الفترة الثانية (10:30 - 12:30)',
        subjectName: 'مراقبة احتياطية',
        committeeNumber: 3,
        roomName: 'قاعة 205 · الدور الثاني',
        buildingName: 'مبنى البنين',
        role: 'احتياطي',
      },
    ];
  }

  return committees.slice(0, 2).map((c, idx) => ({
    id: `PRC-${c.committeeNumber}-${idx}`,
    dayLabel: idx === 0 ? 'الأحد' : 'الثلاثاء',
    dateStr: idx === 0 ? '2027-01-10' : '2027-01-12',
    periodLabel: idx === 0 ? 'الفترة الأولى (08:00 - 10:00)' : 'الفترة الثانية (10:30 - 12:30)',
    subjectName: idx === 0 ? (identity.assignedSubjects[0] || identity.specialty) : 'مراقبة احتياطية',
    committeeNumber: c.committeeNumber,
    roomName: c.roomName,
    buildingName: c.buildingName,
    role: idx === 0 ? 'أساسي' : 'احتياطي',
  }));
}

export interface TeacherPendingTask {
  id: string;
  kind: 'grades' | 'attendance' | 'sync';
  title: string;
  subtitle: string;
  route: 'gradebook' | 'attendance' | 'sync';
  severity: 'warning' | 'danger' | 'info';
}

export function computeTeacherPendingTasks(params: {
  identity: TeacherIdentity;
  students: StudentRecord[];
  gradebookRows: GradebookStudentRow[];
  subjects: SubjectRecord[];
  rounding: 'ceil' | 'exact';
  selectedDate: string;
  submittedAttendanceDates: Record<string, boolean>;
  offlineQueueCount: number;
  gradebookWorkflow: 'draft' | 'submitted' | 'locked';
}): TeacherPendingTask[] {
  const tasks: TeacherPendingTask[] = [];
  const scopedStudents = getTeacherScopedStudents(params.students, params.identity);
  const scopedStudentIds = new Set(scopedStudents.map((s) => s.id));
  const scopedSubjects = getTeacherScopedSubjects(params.subjects, params.identity);

  if (params.gradebookWorkflow === 'draft') {
    for (const sub of scopedSubjects) {
      let emptyCount = 0;
      for (const row of params.gradebookRows) {
        if (!scopedStudentIds.has(row.studentId)) continue;
        const scores = row.scores[sub.key] || {};
        for (const c of sub.cols) {
          if (scores[c.key] === '' || scores[c.key] === undefined) emptyCount++;
        }
      }
      if (emptyCount > 0) {
        tasks.push({
          id: `task-gb-${sub.key}`,
          kind: 'grades',
          title: `رصد درجات غير مكتمل — ${sub.name}`,
          subtitle: `توجد ${emptyCount} خانات فارغة بانتظار الرصد قبل الإرسال للكنترول`,
          route: 'gradebook',
          severity: 'warning',
        });
      }
    }
  }

  if (params.identity.hasAttendanceDuty && !params.submittedAttendanceDates[params.selectedDate]) {
    const label = params.identity.homeroomGrade || params.identity.assignedGrades.join('، ') || 'شعبك';
    tasks.push({
      id: 'task-att-today',
      kind: 'attendance',
      title: `حضور اليوم غير معتمد (${params.selectedDate})`,
      subtitle: `سجّل الغياب أو الإذن لطلاب (${label}) ثم اعتمد التحضير`,
      route: 'attendance',
      severity: 'danger',
    });
  }

  if (params.offlineQueueCount > 0) {
    tasks.push({
      id: 'task-sync',
      kind: 'sync',
      title: `${params.offlineQueueCount} تعديلات بانتظار الإرسال للكنترول`,
      subtitle: 'اضغط "إرسال التعديلات للكنترول" للمزامنة عبر السحابة أو QR أو ملف .gsync',
      route: 'sync',
      severity: 'info',
    });
  }

  return tasks;
}

export interface SectionAnalyticsItem {
  classCode: string;
  studentCount: number;
  avgEarned: number;
  avgPct: number;
  maxTotal: number;
  passRate: number;
  atRisk: Array<{ studentId: string; name: string; earned: number; max: number; pct: number }>;
  topPerformers: Array<{ studentId: string; name: string; earned: number; max: number; pct: number }>;
  deltaFromPrevMonth: number;
}

export function computeTeacherAnalytics(params: {
  students: StudentRecord[];
  gradebookRows: GradebookStudentRow[];
  subject: SubjectRecord;
  rounding: 'ceil' | 'exact';
  identity: TeacherIdentity;
}): {
  overallAvgPct: number;
  overallPassRate: number;
  totalStudents: number;
  sections: SectionAnalyticsItem[];
  allAtRisk: Array<{ studentId: string; name: string; grade: string; pct: number; earned: number; max: number }>;
  allTop: Array<{ studentId: string; name: string; grade: string; pct: number; earned: number; max: number }>;
} {
  const { students, gradebookRows, subject, rounding, identity } = params;
  const scopedStudents = getTeacherScopedStudents(students, identity);
  const fullMax = subject.cols.reduce((acc, c) => acc + c.max, 0) || 1;
  const groupMap = new Map<string, SectionAnalyticsItem & { _sumPct: number; _passCnt: number; _deltaSum: number }>();
  const allAtRisk: Array<{ studentId: string; name: string; grade: string; pct: number; earned: number; max: number }> = [];
  const allTop: Array<{ studentId: string; name: string; grade: string; pct: number; earned: number; max: number }> = [];

  for (const st of scopedStudents) {
    const row = gradebookRows.find((r) => r.studentId === st.id);
    if (!row) continue;
    const scores = row.scores[subject.key] || {};
    const res = calcGradebookResult(scores, subject.cols, rounding);
    if (!groupMap.has(st.grade)) {
      groupMap.set(st.grade, {
        classCode: st.grade,
        studentCount: 0,
        avgEarned: 0,
        avgPct: 0,
        maxTotal: fullMax,
        passRate: 0,
        atRisk: [],
        topPerformers: [],
        deltaFromPrevMonth: 0,
        _sumPct: 0,
        _passCnt: 0,
        _deltaSum: 0,
      });
    }
    const g = groupMap.get(st.grade)!;
    g.studentCount++;
    g._sumPct += res.pct;
    g.avgEarned += res.earned;
    if (!res.isAtRisk && !res.hasMakeup) g._passCnt++;

    const currentWritten = typeof scores.written === 'number' ? scores.written : 0;
    const prevWritten = row.prevWritten || 0;
    g._deltaSum += currentWritten - prevWritten;

    if (res.isAtRisk) {
      g.atRisk.push({ studentId: st.id, name: st.name, earned: res.earned, max: res.max, pct: res.pct });
      allAtRisk.push({ studentId: st.id, name: st.name, grade: st.grade, pct: res.pct, earned: res.earned, max: res.max });
    } else if (res.pct >= 85) {
      g.topPerformers.push({ studentId: st.id, name: st.name, earned: res.earned, max: res.max, pct: res.pct });
      allTop.push({ studentId: st.id, name: st.name, grade: st.grade, pct: res.pct, earned: res.earned, max: res.max });
    }
  }

  let totalStudents = 0;
  let sumAllPct = 0;
  let totalPass = 0;

  const sections: SectionAnalyticsItem[] = Array.from(groupMap.values()).map((g) => {
    const cnt = g.studentCount || 1;
    totalStudents += g.studentCount;
    sumAllPct += g._sumPct;
    totalPass += g._passCnt;
    return {
      classCode: g.classCode,
      studentCount: g.studentCount,
      avgEarned: Math.round((g.avgEarned / cnt) * 10) / 10,
      avgPct: Math.round(g._sumPct / cnt),
      maxTotal: g.maxTotal,
      passRate: Math.round((g._passCnt / cnt) * 100),
      atRisk: g.atRisk.sort((a, b) => a.pct - b.pct),
      topPerformers: g.topPerformers.sort((a, b) => b.pct - a.pct),
      deltaFromPrevMonth: Math.round((g._deltaSum / cnt) * 10) / 10,
    };
  });

  sections.sort((a, b) => b.avgPct - a.avgPct);
  allAtRisk.sort((a, b) => a.pct - b.pct);
  allTop.sort((a, b) => b.pct - a.pct);

  return {
    overallAvgPct: totalStudents ? Math.round(sumAllPct / totalStudents) : 0,
    overallPassRate: totalStudents ? Math.round((totalPass / totalStudents) * 100) : 0,
    totalStudents,
    sections,
    allAtRisk,
    allTop,
  };
}

export interface VoiceParseResult {
  ok: boolean;
  studentId?: string;
  studentName?: string;
  value?: GradeCellValue;
  rawTranscript: string;
  error?: string;
}

const ARABIC_WORD_NUMBERS: Record<string, number> = {
  صفر: 0,
  واحد: 1,
  واحدة: 1,
  اثنين: 2,
  اثنان: 2,
  ثلاثة: 3,
  ثلاث: 3,
  أربعة: 4,
  اربعة: 4,
  أربع: 4,
  اربع: 4,
  خمسة: 5,
  خمس: 5,
  ستة: 6,
  ست: 6,
  سبعة: 7,
  سبع: 7,
  ثمانية: 8,
  ثمان: 8,
  تسعة: 9,
  تسع: 9,
  عشرة: 10,
  عشر: 10,
  احدعش: 11,
  'أحد عشر': 11,
  'احد عشر': 11,
  'اثنا عشر': 12,
  'اثني عشر': 12,
  'ثلاثة عشر': 13,
  'ثلاث عشر': 13,
  'أربعة عشر': 14,
  'اربعة عشر': 14,
  'خمسة عشر': 15,
  'خمس عشر': 15,
  'ستة عشر': 16,
  'ست عشر': 16,
  'سبعة عشر': 17,
  'سبع عشر': 17,
  'ثمانية عشر': 18,
  'ثماني عشر': 18,
  'تسعة عشر': 19,
  'تسع عشر': 19,
  عشرين: 20,
  عشرون: 20,
  خمسةوعشرين: 25,
  'خمسة وعشرين': 25,
  'خمسة وعشرون': 25,
};

function convertEasternDigits(input: string): string {
  return input.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function parseArabicVoiceScoreEntry(
  rawInput: string,
  students: StudentRecord[],
  maxScore: number
): VoiceParseResult {
  const cleaned = convertEasternDigits(rawInput).trim();
  if (!cleaned) {
    return { ok: false, rawTranscript: rawInput, error: 'لم يُلتقط أي نص للإملاء.' };
  }

  let parsedValue: GradeCellValue | undefined;
  let workingText = cleaned;

  if (/(^|\s)(غائب|غايبه|غياب|غ)(?=\s|$)/.test(cleaned)) {
    parsedValue = 'غ';
    workingText = cleaned.replace(/(^|\s)(غائب|غايبه|غياب|غ)(?=\s|$)/g, ' ');
  } else if (/(^|\s)(معذور|بعذر|تعويضي|ع)(?=\s|$)/.test(cleaned)) {
    parsedValue = 'ع';
    workingText = cleaned.replace(/(^|\s)(معذور|بعذر|تعويضي|ع)(?=\s|$)/g, ' ');
  } else if (/(^|\s)(معفى|اعفاء|إعفاء|م)(?=\s|$)/.test(cleaned)) {
    parsedValue = 'م';
    workingText = cleaned.replace(/(^|\s)(معفى|اعفاء|إعفاء|م)(?=\s|$)/g, ' ');
  }

  // Try matching student by seat number first if there are 2+ numbers
  const numMatches = [...workingText.matchAll(/\d+(?:\.\d+)?/g)];
  let matchedBySeat: StudentRecord | undefined;

  if (parsedValue === undefined) {
    if (numMatches.length >= 2) {
      const seatNum = Number(numMatches[0][0]);
      matchedBySeat = students.find((s) => s.seat === seatNum);
      parsedValue = Number(numMatches[numMatches.length - 1][0]);
      workingText = workingText.replace(numMatches[0][0], ' ').replace(numMatches[numMatches.length - 1][0], ' ');
    } else if (numMatches.length === 1) {
      parsedValue = Number(numMatches[0][0]);
      workingText = workingText.replace(numMatches[0][0], ' ');
    } else {
      // Match longest Arabic word number phrase
      const sortedPhrases = Object.entries(ARABIC_WORD_NUMBERS).sort((a, b) => b[0].length - a[0].length);
      for (const [phrase, num] of sortedPhrases) {
        if (cleaned.includes(phrase)) {
          parsedValue = num;
          workingText = cleaned.replace(phrase, ' ');
          break;
        }
      }
    }
    if (typeof parsedValue === 'number' && /(ونصف|ونص|نصف)/.test(cleaned)) {
      parsedValue += 0.5;
      workingText = workingText.replace(/(ونصف|ونص|نصف)/g, ' ');
    }
  } else if (numMatches.length >= 1) {
    const maybeSeat = Number(numMatches[0][0]);
    matchedBySeat = students.find((s) => s.seat === maybeSeat);
  }

  if (parsedValue === undefined) {
    return { ok: false, rawTranscript: rawInput, error: 'تعذر فهم الدرجة. مثال: "عمر الحربي 18" أو "1001 غائب".' };
  }

  if (typeof parsedValue === 'number' && (parsedValue < 0 || parsedValue > maxScore)) {
    return {
      ok: false,
      rawTranscript: rawInput,
      error: `الدرجة (${parsedValue}) خارج الحد المسموح (0 إلى ${maxScore}).`,
    };
  }

  if (matchedBySeat) {
    return {
      ok: true,
      studentId: matchedBySeat.id,
      studentName: matchedBySeat.name,
      value: parsedValue,
      rawTranscript: rawInput,
    };
  }

  const queryNorm = normalizeArabic(workingText.replace(/[^\p{L}\s]/gu, ' ')).trim();
  const queryTokens = queryNorm.split(/\s+/).filter((t) => t.length >= 2);
  if (!queryTokens.length) {
    return { ok: false, rawTranscript: rawInput, error: 'اذكر اسم الطالب أو رقم جلوسه مع الدرجة.' };
  }

  let bestStudent: StudentRecord | undefined;
  let bestScore = 0;
  for (const st of students) {
    const nameNorm = normalizeArabic(st.name);
    let score = 0;
    for (const tok of queryTokens) {
      if (nameNorm.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestStudent = st;
    }
  }

  if (!bestStudent || bestScore === 0) {
    return {
      ok: false,
      rawTranscript: rawInput,
      error: `لم يتم العثور على طالب مطابق للاسم "${queryTokens.join(' ')}" ضمن شعبك.`,
    };
  }

  return {
    ok: true,
    studentId: bestStudent.id,
    studentName: bestStudent.name,
    value: parsedValue,
    rawTranscript: rawInput,
  };
}

export interface CurriculumPacingStatus {
  loggedCount: number;
  totalLessons: number;
  expectedNow: number;
  progressPct: number;
  expectedPct: number;
  diff: number;
  status: 'ahead' | 'on_track' | 'behind';
  label: string;
}

export function computeCurriculumPacing(
  plan: TeacherCurriculumPlan,
  logs: TeacherLessonLog[]
): CurriculumPacingStatus {
  const total = Math.max(1, plan.totalLessons);
  const expected = Math.min(total, Math.max(0, plan.expectedLessonNow));
  const maxLogged = logs.reduce((m, l) => Math.max(m, l.lessonIndex), 0);
  const loggedCount = Math.min(total, Math.max(maxLogged, logs.length));
  const diff = loggedCount - expected;
  const status: CurriculumPacingStatus['status'] =
    diff >= 1 ? 'ahead' : diff <= -2 ? 'behind' : 'on_track';
  const label =
    status === 'ahead'
      ? `متقدم عن الخطة (+${diff} درس)`
      : status === 'behind'
        ? `متأخر عن الخطة (${diff} درس)`
        : 'موافق لخطة توزيع المنهج';

  return {
    loggedCount,
    totalLessons: total,
    expectedNow: expected,
    progressPct: Math.round((loggedCount / total) * 100),
    expectedPct: Math.round((expected / total) * 100),
    diff,
    status,
    label,
  };
}

export function buildGsyncPacket(params: {
  identity: TeacherIdentity;
  gradebookRows: GradebookStudentRow[];
  scopedStudentIds: Set<string>;
  datedAttendance: Record<string, Record<string, AttendanceCode>>;
  lessonLogs: TeacherLessonLog[];
  behaviorEvents: TeacherBehaviorEvent[];
}): GsyncPacket {
  const filteredGb = params.gradebookRows
    .filter((r) => params.scopedStudentIds.has(r.studentId))
    .map((r) => ({
      studentId: r.studentId,
      scores: r.scores,
    }));

  const filteredAtt: Record<string, Record<string, AttendanceCode>> = {};
  for (const [dateKey, dayMap] of Object.entries(params.datedAttendance)) {
    const sub: Record<string, AttendanceCode> = {};
    for (const [sid, code] of Object.entries(dayMap)) {
      if (params.scopedStudentIds.has(sid)) sub[sid] = code;
    }
    if (Object.keys(sub).length > 0) filteredAtt[dateKey] = sub;
  }

  const payload = {
    gradebookRows: filteredGb,
    datedAttendance: filteredAtt,
    lessonLogs: params.lessonLogs.filter((l) => l.teacherId === params.identity.staffId),
    behaviorEvents: params.behaviorEvents.filter((b) => params.scopedStudentIds.has(b.studentId)),
  };
  const checksum = computeSimpleChecksum(JSON.stringify(payload));

  return {
    format: 'YS-GSYNC-1',
    createdAt: new Date().toISOString(),
    teacherId: params.identity.staffId,
    teacherName: params.identity.displayName,
    assignedGrades: params.identity.assignedGrades,
    assignedSubjects: params.identity.assignedSubjects,
    gradebookCount: filteredGb.length,
    attendanceCount: Object.values(filteredAtt).reduce((sum, m) => sum + Object.keys(m).length, 0),
    lessonLogCount: payload.lessonLogs.length,
    behaviorCount: payload.behaviorEvents.length,
    payload,
    checksum,
  };
}

export function validateGsyncPacket(rawJson: string): { ok: boolean; packet?: GsyncPacket; error?: string } {
  try {
    const parsed = JSON.parse(rawJson) as Partial<GsyncPacket>;
    if (parsed.format !== 'YS-GSYNC-1' || !parsed.payload || !parsed.checksum) {
      return { ok: false, error: 'صيغة ملف المزامنة (.gsync) غير صالحة.' };
    }
    const recomputed = computeSimpleChecksum(JSON.stringify(parsed.payload));
    if (recomputed !== parsed.checksum) {
      return { ok: false, error: 'فشل التحقق من سلامة البيانات (تعارض Checksum).' };
    }
    return { ok: true, packet: parsed as GsyncPacket };
  } catch {
    return { ok: false, error: 'تعذر قراءة ملف .gsync (JSON غير سليم).' };
  }
}

export function sanitizeWhatsappPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('05') && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith('7') && digits.length === 9) return `967${digits}`;
  if (digits.startsWith('0') && digits.length >= 9) return digits.slice(1);
  return digits;
}

export function buildTeacherWhatsAppMessage(params: {
  schoolName: string;
  teacherName: string;
  student: StudentRecord;
  kind: 'grade' | 'absence' | 'praise';
  subjectName?: string;
  earned?: number;
  max?: number;
  pct?: number;
  absentDays?: number;
  note?: string;
}): { text: string; waUrl: string } {
  const { schoolName, teacherName, student, kind, subjectName, earned, max, pct, absentDays, note } = params;
  const lines: string[] = [
    `السلام عليكم ولي أمر الطالب/ة: ${student.name}`,
    `من: ${schoolName}`,
  ];

  if (kind === 'grade') {
    lines.push(`📊 إشعار المستوى الشهري — مادة ${subjectName || ''}`);
    lines.push(`الصف: ${student.grade}`);
    if (earned !== undefined && max !== undefined) {
      lines.push(`الدرجة: ${earned} / ${max}${pct !== undefined ? ` (${pct}%)` : ''}`);
    }
  } else if (kind === 'absence') {
    lines.push(`⚠️ تنبيه غياب للطالب/ة — الصف ${student.grade}`);
    if (absentDays !== undefined) {
      lines.push(`عدد أيام الغياب المسجلة: ${absentDays} أيام`);
    }
  } else {
    lines.push(`🌟 شكر وتقدير وتميّز للطالب/ة`);
    lines.push(`الصف: ${student.grade}${subjectName ? ` · مادة ${subjectName}` : ''}`);
  }

  if (note?.trim()) {
    lines.push(`ملاحظة المعلم: ${note.trim()}`);
  }
  lines.push(`مع التحية، ${teacherName}`);

  const text = lines.join('\n');
  const phone = sanitizeWhatsappPhone(student.guardianPhone || '');
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  return { text, waUrl };
}

export function summarizeAttendanceAlertsForTeacher(
  students: StudentRecord[],
  attendance: Record<string, { records: Record<number, AttendanceCode> }>,
  holidayDays?: Set<number>
): Array<{ studentId: string; name: string; grade: string; absentDays: number; streak: number; phone: string }> {
  const alerts: Array<{ studentId: string; name: string; grade: string; absentDays: number; streak: number; phone: string }> = [];
  for (const st of students) {
    const rec = attendance[st.id]?.records || {};
    const stats = calcAttendanceStats(st, rec, undefined, undefined, holidayDays);
    if (stats.maxConsecA >= 3 || stats.A >= 5) {
      alerts.push({
        studentId: st.id,
        name: st.name,
        grade: st.grade,
        absentDays: stats.A,
        streak: stats.maxConsecA,
        phone: st.guardianPhone,
      });
    }
  }
  return alerts.sort((a, b) => b.streak - a.streak || b.absentDays - a.absentDays);
}

/* ==========================================================================
   Real-Time Bell Schedule, Alerts, Scoping & .gsync Merge Helpers
   ========================================================================== */

function hhmmToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Converts a JS Date into the school's dayIndex (0 = Saturday, 1 = Sunday, ..., 4 = Wednesday)
 * and matches the current or next period from periodConfig.
 */
export function resolveCurrentBellPeriod(
  periodConfig: PeriodScheduleConfig,
  nowDate: Date = new Date()
): {
  dayIndex: number; // 0..4 (Sat..Wed) clamped to school days
  jsWeekday: number;
  currentPeriodNumber: number;
  isWithinSchoolHours: boolean;
  isWeekend: boolean;
} {
  const jsWeekday = nowDate.getDay(); // 0 Sun .. 6 Sat
  // Yemeni school week: Sat (6) -> 0, Sun (0) -> 1, Mon (1) -> 2, Tue (2) -> 3, Wed (3) -> 4
  const map: Record<number, number> = { 6: 0, 0: 1, 1: 2, 2: 3, 3: 4 };
  const isWeekend = jsWeekday === 4 || jsWeekday === 5; // Thu/Fri
  const dayIndex = map[jsWeekday] ?? 0;

  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const periods = buildDailyBellSchedule(periodConfig).filter((b) => b.kind === 'period');
  if (!periods.length) {
    return { dayIndex, jsWeekday, currentPeriodNumber: 1, isWithinSchoolHours: false, isWeekend };
  }

  let matched = 0;
  let isWithinSchoolHours = false;
  for (const p of periods) {
    const startMin = hhmmToMinutes(p.startTime);
    const endMin = hhmmToMinutes(p.endTime);
    if (nowMin >= startMin && nowMin < endMin) {
      matched = p.periodNumber || 1;
      isWithinSchoolHours = true;
      break;
    }
    if (nowMin < startMin && matched === 0) {
      matched = p.periodNumber || 1;
      break;
    }
  }
  if (matched === 0) {
    matched = periods[periods.length - 1].periodNumber || periods.length;
  }

  return { dayIndex, jsWeekday, currentPeriodNumber: matched, isWithinSchoolHours, isWeekend };
}

export interface PeriodAlertTrigger {
  key: string;
  kind: 'starting_soon' | 'ending_soon';
  periodNumber: number;
  classCode: string;
  message: string;
}

export function checkUpcomingPeriodAlert(
  todaySchedule: TodayTeacherPeriod[],
  nowDate: Date = new Date(),
  leadMinutes = 5
): PeriodAlertTrigger | null {
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const dateKey = nowDate.toISOString().slice(0, 10);

  for (const slot of todaySchedule) {
    const startMin = hhmmToMinutes(slot.startTime);
    const endMin = hhmmToMinutes(slot.endTime);
    const toStart = startMin - nowMin;
    const toEnd = endMin - nowMin;

    if (toStart > 0 && toStart <= leadMinutes) {
      return {
        key: `${dateKey}_start_${slot.periodNumber}`,
        kind: 'starting_soon',
        periodNumber: slot.periodNumber,
        classCode: slot.classCode,
        message: `تنبيه الحصة: تبدأ ${slot.label} (${slot.subject} - ${slot.classCode}) بعد ${toStart} دقائق`,
      };
    }
    if (toEnd > 0 && toEnd <= leadMinutes) {
      return {
        key: `${dateKey}_end_${slot.periodNumber}`,
        kind: 'ending_soon',
        periodNumber: slot.periodNumber,
        classCode: slot.classCode,
        message: `قرب انتهاء ${slot.label} (${slot.classCode}) — متبقي ${toEnd} دقائق`,
      };
    }
  }
  return null;
}

export function filterGradeLevelsForTeacher<T extends { id: string }>(
  gradeLevels: T[],
  sections: Array<{ code: string; gradeLevelId: string }>,
  identity: TeacherIdentity,
  isTeacherMode: boolean
): T[] {
  if (!isTeacherMode) return gradeLevels;
  if (!identity.assignedGrades.length) return [];
  const allowedCodes = new Set(identity.assignedGrades);
  const allowedGradeIds = new Set(
    sections.filter((sec) => allowedCodes.has(sec.code)).map((sec) => sec.gradeLevelId)
  );
  if (!allowedGradeIds.size) {
    return gradeLevels.filter((g) => allowedCodes.has(g.id));
  }
  return gradeLevels.filter((g) => allowedGradeIds.has(g.id));
}

export function filterSubjectsForTeacher<T extends { key: string; name: string }>(
  catalog: T[],
  identity: TeacherIdentity,
  isTeacherMode: boolean
): T[] {
  if (!isTeacherMode) return catalog;
  if (!identity.assignedSubjects.length) return catalog;
  const matched = catalog.filter((s) => {
    const subName = normalizeArabic(s.name);
    const subKey = normalizeArabic(s.key);
    return identity.assignedSubjects.some((raw) => {
      const n = normalizeArabic(raw);
      return n === subKey || n === subName || subName.includes(n) || n.includes(subName);
    });
  });
  return matched.length ? matched : catalog;
}

export interface GsyncMergeSummary {
  updatedGradebookCells: number;
  updatedAttendanceEntries: number;
  addedLessonLogs: number;
  addedBehaviorRecords: number;
}

export function mergeGsyncPacketIntoState(params: {
  packet: GsyncPacket;
  existingGradebookRows: GradebookStudentRow[];
  existingDatedAttendance: Record<string, Record<string, AttendanceCode>>;
  existingLessonLogs: TeacherLessonLog[];
  existingBehaviors: Record<string, Array<{
    id: string;
    studentId: string;
    kind: 'positive' | 'disciplinary';
    category: string;
    title: string;
    points: number;
    date: string;
    recordedBy: string;
    notes?: string;
  }>>;
  subjects: SubjectRecord[];
}): {
  gradebookRows: GradebookStudentRow[];
  datedAttendance: Record<string, Record<string, AttendanceCode>>;
  lessonLogs: TeacherLessonLog[];
  studentBehaviors: Record<string, Array<{
    id: string;
    studentId: string;
    kind: 'positive' | 'disciplinary';
    category: string;
    title: string;
    points: number;
    date: string;
    recordedBy: string;
    notes?: string;
  }>>;
  summary: GsyncMergeSummary;
} {
  const summary: GsyncMergeSummary = {
    updatedGradebookCells: 0,
    updatedAttendanceEntries: 0,
    addedLessonLogs: 0,
    addedBehaviorRecords: 0,
  };

  // Clone safely
  const gradebookRows = params.existingGradebookRows.map((r) => ({
    ...r,
    scores: Object.fromEntries(
      Object.entries(r.scores).map(([k, v]) => [k, { ...v }])
    ),
    history: { ...r.history },
  }));

  for (const incoming of params.packet.payload.gradebookRows || []) {
    if (!incoming.studentId || !incoming.scores) continue;
    let target = gradebookRows.find((r) => r.studentId === incoming.studentId);
    if (!target) {
      target = { studentId: incoming.studentId, prevWritten: 0, scores: {}, history: {} };
      gradebookRows.push(target);
    }
    for (const [subKey, cols] of Object.entries(incoming.scores)) {
      if (!target.scores[subKey]) target.scores[subKey] = {};
      for (const [colKey, val] of Object.entries(cols)) {
        if (target.scores[subKey][colKey] !== val) {
          target.scores[subKey][colKey] = val;
          summary.updatedGradebookCells++;
        }
      }
    }
  }

  const datedAttendance: Record<string, Record<string, AttendanceCode>> = {};
  for (const [d, m] of Object.entries(params.existingDatedAttendance)) {
    datedAttendance[d] = { ...m };
  }
  for (const [dateKey, dayMap] of Object.entries(params.packet.payload.datedAttendance || {})) {
    if (!datedAttendance[dateKey]) datedAttendance[dateKey] = {};
    for (const [sid, code] of Object.entries(dayMap)) {
      if (datedAttendance[dateKey][sid] !== code) {
        datedAttendance[dateKey][sid] = code;
        summary.updatedAttendanceEntries++;
      }
    }
  }

  const lessonLogs = [...params.existingLessonLogs];
  const existingLogIds = new Set(lessonLogs.map((l) => l.id));
  for (const log of params.packet.payload.lessonLogs || []) {
    if (!log.id || existingLogIds.has(log.id)) continue;
    lessonLogs.unshift(log);
    existingLogIds.add(log.id);
    summary.addedLessonLogs++;
  }

  const studentBehaviors: typeof params.existingBehaviors = {};
  for (const [sid, list] of Object.entries(params.existingBehaviors)) {
    studentBehaviors[sid] = [...list];
  }
  const existingBhIds = new Set(
    Object.values(studentBehaviors).flatMap((list) => list.map((b) => b.id))
  );
  for (const ev of params.packet.payload.behaviorEvents || []) {
    const mappedId = `GS-${ev.id}`;
    if (!ev.studentId || existingBhIds.has(mappedId)) continue;
    const subName = params.subjects.find((s) => s.key === ev.subjectKey)?.name || ev.subjectKey;
    const isPos = ev.kind === 'star';
    const titleMap: Record<BehaviorTagKind, string> = {
      star: `مشاركة وتفاعل متميز في ${subName}`,
      forgot_book: `نسيان الكتاب في ${subName}`,
      missing_hw: `واجب ناقص في ${subName}`,
      noise: `ملاحظة سلوكية في ${subName}`,
    };
    if (!studentBehaviors[ev.studentId]) studentBehaviors[ev.studentId] = [];
    studentBehaviors[ev.studentId].unshift({
      id: mappedId,
      studentId: ev.studentId,
      kind: isPos ? 'positive' : 'disciplinary',
      category: 'استيراد معلم (.gsync)',
      title: titleMap[ev.kind] || `ملاحظة في ${subName}`,
      points: isPos ? 2 : ev.kind === 'noise' ? 2 : 1,
      date: ev.date,
      recordedBy: params.packet.teacherName || 'معلم المادة',
      notes: ev.note,
    });
    existingBhIds.add(mappedId);
    summary.addedBehaviorRecords++;
  }

  return {
    gradebookRows,
    datedAttendance,
    lessonLogs,
    studentBehaviors,
    summary,
  };
}
