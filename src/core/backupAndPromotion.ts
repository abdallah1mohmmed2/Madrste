import { evaluateControlExam, normalizeArabic } from './logic';
import type { AcademicYearRecord, ControlExamRow, GradeClassRecord, StudentRecord } from './types';

export interface SchoolBackupEnvelope<TState = Record<string, unknown>> {
  format: 'yemen-school-erp-backup';
  version: 1;
  exportedAt: string;
  schoolName: string;
  academicYearLabel: string;
  counts: {
    students: number;
    staff: number;
    classes: number;
    subjects: number;
  };
  state: TState;
}

export interface BackupValidationResult<TState = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  backup?: SchoolBackupEnvelope<TState>;
}

export function serializeSchoolBackup<
  TState extends {
    students: unknown[];
    staff: unknown[];
    classes: unknown[];
    subjects: unknown[];
    letterhead?: { school?: string };
    schoolCalendar?: { academicYearLabel?: string };
  },
>(state: TState): string {
  const envelope: SchoolBackupEnvelope<TState> = {
    format: 'yemen-school-erp-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    schoolName: state.letterhead?.school || 'المدرسة',
    academicYearLabel: state.schoolCalendar?.academicYearLabel || '',
    counts: {
      students: Array.isArray(state.students) ? state.students.length : 0,
      staff: Array.isArray(state.staff) ? state.staff.length : 0,
      classes: Array.isArray(state.classes) ? state.classes.length : 0,
      subjects: Array.isArray(state.subjects) ? state.subjects.length : 0,
    },
    state,
  };
  return JSON.stringify(envelope, null, 2);
}

export function validateAndParseBackup<TState = Record<string, unknown>>(
  rawJson: string
): BackupValidationResult<TState> {
  if (!rawJson || !rawJson.trim()) {
    return { ok: false, error: 'الملف فارغ ولا يحتوي على بيانات نسخة احتياطية.' };
  }
  if (rawJson.length > 15 * 1024 * 1024) {
    return { ok: false, error: 'حجم الملف يتجاوز الحد المسموح به (15 ميجابايت).' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'صيغة JSON غير صالحة أو الملف تالف.' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'بنية النسخة الاحتياطية غير صالحة.' };
  }
  const obj = parsed as Partial<SchoolBackupEnvelope<TState>>;
  if (obj.format !== 'yemen-school-erp-backup' || obj.version !== 1 || !obj.state || typeof obj.state !== 'object') {
    return { ok: false, error: 'هذا الملف ليس نسخة احتياطية معتمدة من منظومة المدرسة.' };
  }
  const st = obj.state as Record<string, unknown>;
  for (const key of ['students', 'staff', 'classes', 'subjects']) {
    if (!Array.isArray(st[key])) {
      return { ok: false, error: `النسخة الاحتياطية ناقصة الحقل الأساسي: ${key}` };
    }
  }
  return { ok: true, backup: obj as SchoolBackupEnvelope<TState> };
}

export interface NextGradeResolution {
  nextGradeCode: string;
  nextGradeLabel: string;
  graduated: boolean;
}

function extractSectionLetter(code: string): string {
  const m = code.match(/-\s*([^\s]+)\s*$/);
  return m ? m[1].trim() : 'أ';
}

export function computeNextGradeCode(
  currentGradeCode: string,
  classes: GradeClassRecord[]
): NextGradeResolution {
  const normalized = normalizeArabic(currentGradeCode);
  const sectionLetter = extractSectionLetter(currentGradeCode);

  const matched = classes.find((c) => normalizeArabic(c.code) === normalized);
  let gradeNum: number | null = null;
  if (matched) {
    gradeNum = matched.gradeNum;
  } else {
    const highMatch = currentGradeCode.match(/(\d+)\s*\/\s*ث/);
    const midMatch = currentGradeCode.match(/(\d+)\s*\/\s*م/);
    const basicMatch = currentGradeCode.match(/(\d+)\s*\/\s*ب/);
    if (highMatch) {
      const n = Number(highMatch[1]);
      gradeNum = n >= 10 ? n : 9 + n;
    } else if (midMatch) {
      const n = Number(midMatch[1]);
      gradeNum = n >= 7 ? n : 6 + n;
    } else if (basicMatch) {
      gradeNum = Number(basicMatch[1]);
    }
  }

  if (gradeNum === null || gradeNum >= 12) {
    return {
      nextGradeCode: currentGradeCode,
      nextGradeLabel: 'متخرج',
      graduated: true,
    };
  }

  const nextNum = gradeNum + 1;
  const targetSameLetter = classes.find(
    (c) =>
      c.gradeNum === nextNum &&
      normalizeArabic(extractSectionLetter(c.code)) === normalizeArabic(sectionLetter)
  );
  if (targetSameLetter) {
    return {
      nextGradeCode: targetSameLetter.code,
      nextGradeLabel: targetSameLetter.label,
      graduated: false,
    };
  }
  const targetAny = classes.find((c) => c.gradeNum === nextNum);
  if (targetAny) {
    return {
      nextGradeCode: targetAny.code,
      nextGradeLabel: targetAny.label,
      graduated: false,
    };
  }

  if (nextNum <= 6) {
    return { nextGradeCode: `${nextNum}/ب - ${sectionLetter}`, nextGradeLabel: `الصف ${nextNum} أساسي - ${sectionLetter}`, graduated: false };
  }
  if (nextNum <= 9) {
    return { nextGradeCode: `${nextNum}/م - ${sectionLetter}`, nextGradeLabel: `الصف ${nextNum} إعدادي - ${sectionLetter}`, graduated: false };
  }
  return { nextGradeCode: `${nextNum - 9}/ث - ${sectionLetter}`, nextGradeLabel: `الصف ${nextNum - 9} ثانوي - ${sectionLetter}`, graduated: false };
}

export interface PromotionCandidate {
  studentId: string;
  studentName: string;
  currentGrade: string;
  targetGrade: string;
  totalScore: number;
  outcome: 'promoted' | 'retained' | 'graduated' | 'skipped';
  reason: string;
}

export interface YearPromotionPreview {
  candidates: PromotionCandidate[];
  promotedCount: number;
  retainedCount: number;
  graduatedCount: number;
  skippedCount: number;
}

export function buildYearPromotionPreview(params: {
  students: StudentRecord[];
  classes: GradeClassRecord[];
  controlRows: Array<Pick<ControlExamRow, 'studentId' | 'entry1'>>;
  getCourseworkTotal: (studentId: string) => number;
}): YearPromotionPreview {
  const candidates: PromotionCandidate[] = [];
  let promotedCount = 0;
  let retainedCount = 0;
  let graduatedCount = 0;
  let skippedCount = 0;

  for (const st of params.students) {
    if (st.status === 'منقول' || st.status === 'مستبعد' || st.status === 'متخرج') {
      skippedCount++;
      candidates.push({
        studentId: st.id,
        studentName: st.name,
        currentGrade: st.grade,
        targetGrade: st.grade,
        totalScore: 0,
        outcome: 'skipped',
        reason: `معزول (${st.status})`,
      });
      continue;
    }

    const ctl = params.controlRows.find((r) => r.studentId === st.id);
    const cw = params.getCourseworkTotal(st.id);
    const finalScore: number | 'غ' | 'ع' = ctl ? ctl.entry1 : 45;
    const ev = evaluateControlExam(cw, finalScore);
    const passed = ev.tone === 'success';
    const numericTotal = Math.max(0, ev.numericTotal);

    if (!passed) {
      retainedCount++;
      candidates.push({
        studentId: st.id,
        studentName: st.name,
        currentGrade: st.grade,
        targetGrade: st.grade,
        totalScore: numericTotal,
        outcome: 'retained',
        reason: ev.status || 'راسب / مكمل',
      });
      continue;
    }

    const next = computeNextGradeCode(st.grade, params.classes);
    if (next.graduated) {
      graduatedCount++;
      candidates.push({
        studentId: st.id,
        studentName: st.name,
        currentGrade: st.grade,
        targetGrade: 'متخرج',
        totalScore: numericTotal,
        outcome: 'graduated',
        reason: 'إتمام المرحلة الثانوية',
      });
    } else {
      promotedCount++;
      candidates.push({
        studentId: st.id,
        studentName: st.name,
        currentGrade: st.grade,
        targetGrade: next.nextGradeCode,
        totalScore: numericTotal,
        outcome: 'promoted',
        reason: 'ناجح ومنقول للصف التالي',
      });
    }
  }

  return {
    candidates,
    promotedCount,
    retainedCount,
    graduatedCount,
    skippedCount,
  };
}

export function buildArchiveEntryForPromotion(params: {
  student: StudentRecord;
  candidate: PromotionCandidate;
  oldAcademicYearLabel: string;
}): AcademicYearRecord {
  const { student, candidate, oldAcademicYearLabel } = params;
  return {
    id: `AY-${student.id}-${Date.now()}`,
    academicYear: oldAcademicYearLabel,
    gradeLabel: student.grade,
    sectionCode: student.grade,
    gpaPct: Math.min(100, Math.max(0, candidate.totalScore)),
    rankLabel: candidate.outcome === 'graduated' ? 'خريج' : candidate.outcome === 'promoted' ? 'ناجح' : 'معيد',
    resultStatus: candidate.outcome === 'retained' ? 'راسب' : 'ناجح',
    subjects: [],
  };
}
