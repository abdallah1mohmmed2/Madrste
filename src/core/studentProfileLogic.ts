import {
  ARCHIVE_DOC_KEYS,
  CURRENCY_SYMBOLS,
  calcAccountSummary,
  calcAttendanceStats,
  calcGradebookResult,
  evaluateControlExamForGrade,
  getDefaultGradeLabel,
  getSubjectsForGrade,
  isArchiveDocRequired,
  type ControlEvaluationOptions,
} from './logic';
import { resolveStudentGradeNum } from './examLogic';
import type {
  AcademicYearRecord,
  AcademicYearSubjectScore,
  ArchiveDocRecord,
  AttendanceCode,
  AttendanceRecordMap,
  ControlExamRow,
  CurrencyCode,
  FinanceEntry,
  GradeClassRecord,
  GradebookStudentRow,
  StudentBehaviorRecord,
  StudentRecord,
  SubjectRecord,
} from './types';

export function getStudentProfileStatusBadge(student: Pick<StudentRecord, 'status' | 'isTransferredRepeater'>): {
  label: string;
  detail: string;
  tone: 'success' | 'warning' | 'danger';
} {
  if (student.status === 'منقول') {
    return { label: 'منقول', detail: 'تم نقل قيده بشهادة انتقال', tone: 'warning' };
  }
  if (student.status === 'مستبعد') {
    return { label: 'منقطع / مستبعد', detail: 'خارج القيد الفعلي بالمدرسة', tone: 'danger' };
  }
  if (student.status === 'وافد') {
    return {
      label: 'منتظم',
      detail: student.isTransferredRepeater ? 'وافد معيد' : 'وافد منقول للمدرسة',
      tone: 'success',
    };
  }
  return {
    label: 'منتظم',
    detail: student.status === 'معيد' ? 'طالب معيد منتظم' : 'طالب مستجد منتظم',
    tone: 'success',
  };
}

export function findStudentSiblings(
  students: StudentRecord[],
  target: Pick<StudentRecord, 'id' | 'guardianPhone' | 'guardianName'>
): StudentRecord[] {
  const cleanPhone = (target.guardianPhone || '').trim();
  if (!cleanPhone) return [];
  return students.filter((s) => s.id !== target.id && s.guardianPhone.trim() === cleanPhone);
}

export interface StudentAttendanceLogItem {
  dateStr: string;
  year: string;
  month: string;
  code: AttendanceCode;
  label: string;
  tone: 'success' | 'danger' | 'info' | 'warning';
  note: string;
  isEarlyLeave: boolean;
}

export interface StudentAttendanceSummary {
  presentDays: number;
  excusedDays: number;
  unexcusedAbsentDays: number;
  lateDays: number;
  earlyLeaveCount: number;
  attendancePct: number;
  rows: StudentAttendanceLogItem[];
}

const CODE_META: Record<
  AttendanceCode,
  { label: string; tone: 'success' | 'danger' | 'info' | 'warning' }
> = {
  P: { label: 'حاضر', tone: 'success' },
  A: { label: 'غائب بدون عذر', tone: 'danger' },
  E: { label: 'غائب بعذر', tone: 'info' },
  L: { label: 'تأخر صباحي / خروج مبكر', tone: 'warning' },
};

export function buildStudentAttendanceSummary(params: {
  student: StudentRecord;
  attendanceMap: AttendanceRecordMap;
  datedAttendance: Record<string, Record<string, AttendanceCode>>;
  datedNotes: Record<string, Record<string, string>>;
  yearFilter?: string;
  monthFilter?: string;
  holidayDays?: Set<number>;
}): StudentAttendanceSummary {
  const { student, attendanceMap, datedAttendance, datedNotes, yearFilter = 'all', monthFilter = 'all', holidayDays } = params;
  const legacyRecs = attendanceMap[student.id]?.records || {};
  const legacyNotes = attendanceMap[student.id]?.notes || {};
  const baseStats = calcAttendanceStats(student, legacyRecs, undefined, undefined, holidayDays);

  const mergedByDate = new Map<string, { code: AttendanceCode; note: string }>();

  for (const [dayKey, code] of Object.entries(legacyRecs)) {
    const dayNum = Number(dayKey);
    if (!Number.isFinite(dayNum)) continue;
    if (dayNum < student.enrolledDay) continue;
    if (student.excludedDay !== null && dayNum >= student.excludedDay) continue;
    const dateStr = `2026-12-${String(dayNum).padStart(2, '0')}`;
    mergedByDate.set(dateStr, { code, note: legacyNotes[dayNum] || '' });
  }

  for (const [dateStr, perStudent] of Object.entries(datedAttendance)) {
    const code = perStudent[student.id];
    if (!code) continue;
    const note = datedNotes[dateStr]?.[student.id] || mergedByDate.get(dateStr)?.note || '';
    mergedByDate.set(dateStr, { code, note });
  }

  let presentDays = 0;
  let excusedDays = 0;
  let unexcusedAbsentDays = 0;
  let lateDays = 0;
  let earlyLeaveCount = 0;

  const allRows: StudentAttendanceLogItem[] = [];

  for (const [dateStr, entry] of mergedByDate.entries()) {
    const [year, month] = dateStr.split('-');
    const isEarlyLeave = entry.code === 'L' && (entry.note.includes('خروج') || entry.note.includes('استئذان'));
    const meta = CODE_META[entry.code];

    if (entry.code === 'P') presentDays++;
    else if (entry.code === 'E') excusedDays++;
    else if (entry.code === 'A') unexcusedAbsentDays++;
    else if (entry.code === 'L') {
      lateDays++;
      if (isEarlyLeave) earlyLeaveCount++;
    }

    if (yearFilter !== 'all' && year !== yearFilter) continue;
    if (monthFilter !== 'all' && month !== monthFilter) continue;

    allRows.push({
      dateStr,
      year,
      month,
      code: entry.code,
      label: isEarlyLeave ? 'استئذان / خروج مبكر' : meta.label,
      tone: meta.tone,
      note: entry.note,
      isEarlyLeave,
    });
  }

  allRows.sort((a, b) => b.dateStr.localeCompare(a.dateStr));

  const effectiveTotal = presentDays + excusedDays + unexcusedAbsentDays + lateDays;
  const attendancePct =
    effectiveTotal > 0
      ? Math.round(((presentDays + excusedDays + lateDays) / effectiveTotal) * 1000) / 10
      : baseStats.pct;

  return {
    presentDays,
    excusedDays,
    unexcusedAbsentDays,
    lateDays,
    earlyLeaveCount,
    attendancePct,
    rows: allRows,
  };
}

export function buildStudentAcademicTimeline(params: {
  student: StudentRecord;
  classes: GradeClassRecord[];
  subjects: SubjectRecord[];
  gradebookRow?: GradebookStudentRow;
  controlRow?: ControlExamRow;
  archivedYears: AcademicYearRecord[];
  currentYearLabel?: string;
  controlPolicy?: ControlEvaluationOptions;
}): AcademicYearRecord[] {
  const {
    student,
    classes,
    subjects,
    gradebookRow,
    controlRow,
    archivedYears,
    currentYearLabel = '2026 - 2027',
    controlPolicy,
  } = params;

  const gradeNum = resolveStudentGradeNum(student, classes);
  const gradeLabel = getDefaultGradeLabel(gradeNum);
  const gradeSubjects = getSubjectsForGrade(subjects, student.grade);
  const cwMax = controlPolicy?.courseworkMax ?? 40;
  const exMax = controlPolicy?.examMax ?? 60;
  const fullMax = cwMax + exMax;

  const liveSubjects: AcademicYearSubjectScore[] = gradeSubjects.map((sub, idx) => {
    const subScores = gradebookRow?.scores[sub.key] || {};
    const gbRes = calcGradebookResult(subScores, sub.cols, 'ceil');
    const courseworkVal = Math.min(cwMax, Math.round((gbRes.pct * cwMax) / 100));
    const ctrlFinal =
      idx === 0 && controlRow
        ? controlRow.entry1 === 'غ' || controlRow.entry1 === 'ع'
          ? 0
          : controlRow.entry1
        : Math.min(exMax, Math.round((gbRes.pct * exMax * 0.93) / 100));
    const ev = idx === 0 && controlRow ? evaluateControlExamForGrade(courseworkVal, controlRow.entry1, controlPolicy) : null;
    const total = ev ? ev.numericTotal : Math.min(fullMax, courseworkVal + ctrlFinal);

    return {
      subjectName: sub.name,
      monthlyAvg: courseworkVal,
      midtermScore: Math.round(gbRes.pct * 0.45),
      finalScore: ctrlFinal,
      total: total < 0 ? courseworkVal : total,
      maxTotal: fullMax,
    };
  });

  const scoredSubjects = liveSubjects.filter((s) => s.total > 0);
  const gpaPool = scoredSubjects.length > 0 ? scoredSubjects : liveSubjects;
  const liveGpa =
    gpaPool.length > 0
      ? Math.round((gpaPool.reduce((s, r) => s + r.total, 0) / gpaPool.length) * 10) / 10
      : 0;

  const currentYearNode: AcademicYearRecord = {
    id: `AY-CURRENT-${student.id}`,
    academicYear: currentYearLabel,
    gradeLabel,
    sectionCode: student.grade,
    gpaPct: liveGpa,
    rankLabel: liveGpa >= 90 ? 'الأول / متفوق' : liveGpa >= 75 ? 'ضمن العشرة الأوائل' : 'منتظم',
    resultStatus: 'قيد الدراسة',
    subjects: liveSubjects,
  };

  return [currentYearNode, ...archivedYears];
}

export interface AnnualFeeBreakdownRow {
  category: string;
  amount: number;
  kind: 'charge' | 'discount' | 'payment';
}

export function buildStudentFinancialBreakdown(
  entries: FinanceEntry[],
  currency: CurrencyCode
): {
  categories: AnnualFeeBreakdownRow[];
  summary: ReturnType<typeof calcAccountSummary>;
  currencySymbol: string;
} {
  const summary = calcAccountSummary(entries);
  const cats: Record<string, AnnualFeeBreakdownRow> = {
    tuition: { category: 'الرسوم الدراسية المقررة', amount: 0, kind: 'charge' },
    transport: { category: 'رسوم المواصلات والباص', amount: 0, kind: 'charge' },
    books: { category: 'رسوم الكتب والملخصات', amount: 0, kind: 'charge' },
    uniform: { category: 'رسوم الزي المدرسي والأنشطة', amount: 0, kind: 'charge' },
    discounts: { category: 'خصومات وإعفاءات (إخوة / تفوق)', amount: 0, kind: 'discount' },
  };

  for (const e of entries) {
    if (e.voided) continue;
    if (e.type === 'waiver') {
      cats.discounts.amount += e.credit;
      continue;
    }
    if (e.debit > 0) {
      const desc = e.desc;
      if (desc.includes('مواصلات') || desc.includes('باص') || desc.includes('نقل')) {
        cats.transport.amount += e.debit;
      } else if (desc.includes('كتاب') || desc.includes('كتب') || desc.includes('عهدة')) {
        cats.books.amount += e.debit;
      } else if (desc.includes('زي') || desc.includes('نشاط')) {
        cats.uniform.amount += e.debit;
      } else {
        cats.tuition.amount += e.debit;
      }
    }
  }

  return {
    categories: Object.values(cats).filter((c) => c.amount > 0),
    summary,
    currencySymbol: CURRENCY_SYMBOLS[currency],
  };
}

export interface ProfileDocumentItem {
  key: string;
  label: string;
  category: 'رسمي' | 'شهادات' | 'طبي' | 'سلوكي';
  required: boolean;
  status: 'ok' | 'partial' | 'missing' | 'borrowed';
  copy: string;
  verified: boolean;
  scan: string | null;
  note?: string;
}

export function buildStudentProfileDocuments(
  student: StudentRecord,
  archiveRecord: Record<string, ArchiveDocRecord>,
  behaviors: StudentBehaviorRecord[]
): ProfileDocumentItem[] {
  const docs: ProfileDocumentItem[] = [];

  for (const def of ARCHIVE_DOC_KEYS) {
    const req = isArchiveDocRequired(student, def.key);
    const rec = archiveRecord[def.key];
    if (!req && !rec) continue;
    const category: ProfileDocumentItem['category'] =
      def.key === 'health'
        ? 'طبي'
        : def.key.startsWith('sh')
          ? 'شهادات'
          : 'رسمي';
    docs.push({
      key: def.key,
      label: def.label,
      category,
      required: req,
      status: rec?.st || 'missing',
      copy: rec?.copy || 'غير مرفق',
      verified: rec?.verified ?? false,
      scan: rec?.scan || null,
      note: rec?.borrowNote,
    });
  }

  for (const b of behaviors) {
    if (b.kind === 'disciplinary' && b.guardianSigned) {
      docs.push({
        key: `pledge-${b.id}`,
        label: `تعهد ولي أمر مصوّر: ${b.title}`,
        category: 'سلوكي',
        required: false,
        status: 'ok',
        copy: 'أصل موقّع',
        verified: true,
        scan: `pledge_${student.id}_${b.date}.pdf`,
        note: `بتاريخ ${b.date} · سجّله ${b.recordedBy}`,
      });
    }
  }

  return docs;
}

export function getBehaviorSummary(behaviors: StudentBehaviorRecord[]) {
  const positive = behaviors.filter((b) => b.kind === 'positive');
  const disciplinary = behaviors.filter((b) => b.kind === 'disciplinary');
  const positivePoints = positive.reduce((s, b) => s + Math.max(0, b.points), 0);
  const disciplinaryPoints = disciplinary.reduce((s, b) => s + Math.abs(b.points), 0);
  return {
    positive,
    disciplinary,
    positivePoints,
    disciplinaryPoints,
    netPoints: positivePoints - disciplinaryPoints,
  };
}
