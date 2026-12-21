import type {
  AcademicBranch,
  AcademicStage,
  ArchiveDocRecord,
  AttendanceCode,
  ClassMapPin,
  CurrencyCode,
  EtlImportRow,
  FinanceEntry,
  GradeCellValue,
  GradeClassRecord,
  PeriodScheduleConfig,
  SchoolCalendarConfig,
  SchoolHoliday,
  StaffMember,
  StudentAddress,
  StudentRecord,
  StudentStatus,
  SubjectRecord,
  SubjectSchemaCol,
  TeacherAssignment,
  TeacherDailyLog,
  TeacherPerformanceEval,
  TimetableSlot,
} from './types';

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  YER: 'ر.ي',
  SAR: 'ر.س',
  USD: '$',
};

export const HOLIDAY_DAYS = new Set([4, 5, 11, 12, 18, 19, 25, 26]);
export const ATTENDANCE_TODAY = 16;
export const ATTENDANCE_EXAM_DAY = 14;

export interface SchemaColumn {
  key: string;
  label: string;
  max: number;
  bulk: boolean;
}

export const GRADEBOOK_SCHEMAS: Record<string, { name: string; cols: SchemaColumn[] }> = {
  math: {
    name: 'الرياضيات',
    cols: [
      { key: 'written', label: 'تحريري', max: 20, bulk: false },
      { key: 'oral', label: 'شفهي', max: 10, bulk: false },
      { key: 'homework', label: 'واجبات', max: 5, bulk: true },
      { key: 'discipline', label: 'مواظبة', max: 5, bulk: true },
    ],
  },
  quran: {
    name: 'القرآن الكريم',
    cols: [
      { key: 'written', label: 'حفظ وتلاوة', max: 25, bulk: false },
      { key: 'oral', label: 'تجويد', max: 10, bulk: false },
      { key: 'discipline', label: 'مواظبة', max: 5, bulk: true },
    ],
  },
};

export const ARCHIVE_DOC_KEYS = [
  { key: 'folder', label: 'الملف' },
  { key: 'birth', label: 'شهادة الميلاد' },
  { key: 'health', label: 'البطاقة الصحية' },
  { key: 'transfer', label: 'وثيقة النقل' },
  { key: 'sh1', label: 'شهادة ش1 (1 أساسي)' },
  { key: 'sh2', label: 'شهادة ش2 (2 أساسي)' },
  { key: 'sh3', label: 'شهادة ش3 (3 أساسي)' },
  { key: 'sh4', label: 'شهادة ش4 (4 أساسي)' },
  { key: 'sh5', label: 'شهادة ش5 (5 أساسي)' },
  { key: 'sh6', label: 'شهادة ش6 (6 أساسي)' },
  { key: 'sh7', label: 'شهادة ش7 (7 أساسي)' },
  { key: 'sh8', label: 'شهادة ش8 (8 أساسي)' },
  { key: 'sh9', label: 'شهادة ش9 (التاسع الوزارية)' },
  { key: 'sh10', label: 'شهادة ش10 (1 ثانوي)' },
  { key: 'sh11', label: 'شهادة ش11 (2 ثانوي)' },
] as const;

export const EXEMPTION_CATEGORY_LABELS: Record<NonNullable<StudentRecord['exemptionCategory']>, string> = {
  none: 'بدون إعفاء (مساهمة كاملة)',
  martyr_child: 'أبناء الشهداء',
  orphan: 'الأيتام',
  teacher_child: 'أبناء المعلمين والكادر',
  social_case: 'حالة اجتماعية / معسر',
};

export function computeMonthHolidayDays(
  year: number,
  month1Based: number,
  weekendDays: number[] = [5]
): Set<number> {
  const days = new Set<number>();
  const weekendSet = new Set(weekendDays);
  const totalDays = new Date(year, month1Based, 0).getDate();
  for (let d = 1; d <= totalDays; d++) {
    const weekday = new Date(year, month1Based - 1, d).getDay();
    if (weekendSet.has(weekday)) days.add(d);
  }
  return days;
}

export function getSchoolMonthHolidayDays(
  schoolCalendar: Pick<SchoolCalendarConfig, 'weekendDays'>,
  dateStr?: string | null
): Set<number> {
  const [yrStr, moStr] = (dateStr || '2026-12-16').split('-');
  const year = Number(yrStr) || 2026;
  const month = Number(moStr) || 12;
  const weekendDays = Array.isArray(schoolCalendar?.weekendDays)
    ? schoolCalendar.weekendDays
    : [5];
  return computeMonthHolidayDays(year, month, weekendDays);
}

export function formatHijriDate(dateStr?: string | null): string {
  const target = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
  if (Number.isNaN(target.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('ar-YE-u-ca-islamic', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(target);
  } catch {
    return '';
  }
}

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeArabic(str: string): string {
  return str
    .trim()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

const HINDI_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

export function toEnglishDigits(str: string): string {
  return String(str).replace(/[٠-٩]/g, (d) => HINDI_DIGITS[d] ?? d).trim();
}

export function calcAgeYears(dobStr: string, refDateStr = '2026-12-16'): number {
  const dob = new Date(dobStr);
  const ref = new Date(refDateStr);
  if (Number.isNaN(dob.getTime())) return 0;
  let years = ref.getFullYear() - dob.getFullYear();
  const months = ref.getMonth() - dob.getMonth();
  if (months < 0 || (months === 0 && ref.getDate() < dob.getDate())) years--;
  return Math.max(0, years);
}

// Explicit Financial Direction Engine (له / عليه — zero negative signs shown to user)
export function calcAccountSummary(entries: FinanceEntry[]) {
  let debit = 0;
  let paid = 0;
  let waivers = 0;

  for (const e of entries) {
    if (e.voided) continue;
    debit += e.debit;
    if (e.type === 'waiver') waivers += e.credit;
    else paid += e.credit;
  }

  const net = debit - (paid + waivers);
  const dir: 'alayh' | 'lahu' | 'zero' = net > 0 ? 'alayh' : net < 0 ? 'lahu' : 'zero';
  return { debit, paid, waivers, absBal: Math.abs(net), dir, net };
}

// Attendance stats & consecutive absence escalation
export function calcAttendanceStats(
  student: Pick<StudentRecord, 'enrolledDay' | 'excludedDay'>,
  records: Record<number, AttendanceCode>,
  today = ATTENDANCE_TODAY,
  examDay = ATTENDANCE_EXAM_DAY,
  holidayDays: Set<number> = HOLIDAY_DAYS
) {
  let P = 0;
  let A = 0;
  let E = 0;
  let L = 0;
  let maxConsecA = 0;
  let curConsecA = 0;
  let validDays = 0;

  for (let d = 1; d <= today; d++) {
    if (holidayDays.has(d)) continue;
    if (d < student.enrolledDay || (student.excludedDay && d >= student.excludedDay)) continue;
    validDays++;
    const st = records[d] || 'P';
    if (st === 'P') {
      P++;
      curConsecA = 0;
    } else if (st === 'A') {
      A++;
      curConsecA++;
      if (curConsecA > maxConsecA) maxConsecA = curConsecA;
    } else if (st === 'E') {
      E++;
      curConsecA = 0;
    } else if (st === 'L') {
      L++;
      curConsecA = 0;
    }
  }

  const pct = validDays > 0 ? Math.round(((P + L) / validDays) * 100) : 100;
  const behaviorScore = Math.max(0, 100 - A * 3 - Math.floor(L / 3) * 2);
  const examAbsent = records[examDay] === 'A';
  return { P, A, E, L, maxConsecA, pct, behaviorScore, examAbsent, validDays };
}

// Monthly Gradebook calculation (supports 'غ'=0, 'ع'=makeup, 'م'=exempt from denominator)
export function calcGradebookResult(
  scores: Record<string, GradeCellValue>,
  cols: SchemaColumn[],
  roundingPolicy: 'ceil' | 'exact'
) {
  let earned = 0;
  let effectiveMax = 0;
  let hasMakeup = false;
  let hasEmpty = false;

  for (const c of cols) {
    const raw = scores[c.key];
    if (raw === '' || raw === null || raw === undefined) {
      hasEmpty = true;
      effectiveMax += c.max;
    } else if (raw === 'م') {
      // Exempt from denominator
    } else if (raw === 'ع') {
      hasMakeup = true;
      effectiveMax += c.max;
    } else if (raw === 'غ') {
      effectiveMax += c.max;
    } else {
      const num = Number(raw);
      if (!Number.isNaN(num)) earned += num;
      effectiveMax += c.max;
    }
  }

  const finalEarned = roundingPolicy === 'ceil' ? Math.ceil(earned) : Math.round(earned * 10) / 10;
  const pct = effectiveMax > 0 ? Math.round((finalEarned / effectiveMax) * 100) : 0;
  const isAtRisk = !hasEmpty && !hasMakeup && pct < 50;
  return { earned: finalEarned, max: effectiveMax, pct, hasMakeup, hasEmpty, isAtRisk };
}

export interface ControlEvaluationOptions {
  examMax?: number;
  courseworkMax?: number;
  minPaperPct?: number;
  passingPct?: number;
  isMinisterial?: boolean;
}

export function evaluateControlExamForGrade(
  coursework: number,
  entry1: number | 'غ' | 'ع',
  options: ControlEvaluationOptions = {}
) {
  const examMax = options.examMax ?? 60;
  const courseworkMax = options.courseworkMax ?? 40;
  const minPaperPct = options.minPaperPct ?? 30;
  const passingPct = options.passingPct ?? 50;
  const minPaperScore = Math.ceil((examMax * minPaperPct) / 100);
  const fullTotal = courseworkMax + examMax;
  const passScore = Math.ceil((fullTotal * passingPct) / 100);

  if (options.isMinisterial) {
    if (entry1 === 'ع') {
      return {
        total: 'مؤجل' as const,
        status: 'شهادة وزارية — أعمال سنة مسلّمة / اختبار مؤجل',
        tone: 'warning' as const,
        isBorderline: false,
        numericTotal: -1,
      };
    }
    const finalScore = entry1 === 'غ' ? 0 : Number(entry1);
    const total = coursework + finalScore;
    return {
      total,
      status: `شهادة وزارية (النتيجة النهائية من مكتب التربية · أعمال السنة: ${coursework})`,
      tone: 'info' as const,
      isBorderline: false,
      numericTotal: total,
    };
  }

  if (entry1 === 'ع') {
    return {
      total: 'مؤجل' as const,
      status: 'مؤجل (دور ثاني بدرجة كاملة)',
      tone: 'warning' as const,
      isBorderline: false,
      numericTotal: -1,
    };
  }
  const finalScore = entry1 === 'غ' ? 0 : Number(entry1);
  const total = coursework + finalScore;
  const isBorderline = total === passScore - 2 || total === passScore - 1;

  if (finalScore < minPaperScore) {
    return {
      total,
      status: `مُكمل / دور ثاني (لم يحقق ${minPaperPct}% بالورقة)`,
      tone: 'danger' as const,
      isBorderline,
      numericTotal: total,
    };
  }
  if (total >= passScore) {
    return {
      total,
      status: 'ناجح',
      tone: 'success' as const,
      isBorderline: false,
      numericTotal: total,
    };
  }
  return {
    total,
    status: 'مُكمل / دور ثاني',
    tone: 'danger' as const,
    isBorderline,
    numericTotal: total,
  };
}

// Control Exam academic evaluation (40 coursework + 60 final; min 18/60 = 30%)
export function evaluateControlExam(coursework: number, entry1: number | 'غ' | 'ع') {
  return evaluateControlExamForGrade(coursework, entry1, {
    courseworkMax: 40,
    examMax: 60,
    minPaperPct: 30,
    passingPct: 50,
    isMinisterial: false,
  });
}

// Tie-Aware Ranking
export function computeTieAwareRanks<T extends { numericTotal: number }>(items: T[]): Array<T & { rankLabel: string }> {
  const sorted = [...items].sort((a, b) => b.numericTotal - a.numericTotal);
  let currentRank = 1;
  return sorted.map((item, idx) => {
    if (item.numericTotal < 0) {
      return { ...item, rankLabel: '—' };
    }
    if (idx > 0 && item.numericTotal < sorted[idx - 1].numericTotal) {
      currentRank = idx + 1;
    }
    const isTied = idx > 0 && item.numericTotal === sorted[idx - 1].numericTotal;
    return { ...item, rankLabel: `#${currentRank}${isTied ? ' (مكرر)' : ''}` };
  });
}

// Archive Dynamic Document Eligibility
export function isArchiveDocRequired(
  student: Pick<StudentRecord, 'gradeNum' | 'status' | 'isTransferredRepeater'>,
  key: string
): boolean {
  if (key === 'folder' || key === 'birth' || key === 'health') return true;
  if (key === 'transfer') return student.status === 'وافد' || Boolean(student.isTransferredRepeater);
  if (key.startsWith('sh')) {
    const num = Number.parseInt(key.replace('sh', ''), 10);
    return num < student.gradeNum;
  }
  return false;
}

export function calcArchiveCompleteness(
  student: Pick<StudentRecord, 'gradeNum' | 'status'>,
  docs: Record<string, ArchiveDocRecord>
) {
  let required = 0;
  let complete = 0;
  const missingList: string[] = [];

  for (const d of ARCHIVE_DOC_KEYS) {
    if (!isArchiveDocRequired(student, d.key)) continue;
    required++;
    const rec = docs[d.key];
    if (rec && rec.st === 'ok') {
      complete++;
    } else {
      const reason =
        rec?.st === 'partial'
          ? '(صورة فقط - مطلوب الأصل)'
          : rec?.st === 'borrowed'
            ? '(مُعار - بانتظار الإرجاع)'
            : '(غير موجود)';
      missingList.push(`${d.label} ${reason}`);
    }
  }

  const pct = required > 0 ? Math.round((complete / required) * 100) : 100;
  return { required, complete, pct, missingList };
}

// ETL Sanitizer Row Validation
export function validateEtlRow(row: EtlImportRow) {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (row.matchStatus === 'missing' && row.missingAction === 'pending') {
    errors.push('طالب غير مسجل');
  }
  if (row.matchStatus === 'fuzzy' && !row.matchedStudentId) {
    warnings.push('تأكيد تطابق الاسم');
  }

  const sc = String(row.score).trim();
  if (/[٠-٩]/.test(sc)) {
    errors.push('أرقام هندية في الدرجة');
  } else if (sc !== 'ABSENT (0)' && sc !== 'EXCUSED') {
    const num = Number(sc);
    if (sc === '' || Number.isNaN(num)) errors.push('نص غير رقمي في الدرجة');
    else if (num < 0 || num > 20) errors.push('تجاوز الحد الأقصى (20)');
  }

  const ab = String(row.absent).trim();
  if (/[٠-٩]/.test(ab)) {
    errors.push('أرقام هندية في الغياب');
  } else if (ab !== 'NULL' && (ab === '' || Number.isNaN(Number(ab)))) {
    errors.push('قيمة غياب غير صالحة');
  }

  if (row.books !== 'true' && row.books !== 'false') {
    errors.push('قيمة كتب غير منطقية');
  }

  return { errors, warnings, isReady: errors.length === 0 && warnings.length === 0 };
}

// Teacher Assignment Conflict Detection
export function detectAssignmentConflict(
  existing: TeacherAssignment[],
  subject: string,
  section: string,
  type: 'primary' | 'substitute' | 'assistant'
): TeacherAssignment | undefined {
  if (type !== 'primary') return undefined;
  return existing.find((a) => a.subject === subject && a.section === section && a.type === 'primary');
}

// Academic Grade / Class Validation, Stage Levels (1-6 / 7-9 / 10-12), Auto-Labels & Section Letters
export const CLASS_SECTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي'] as const;

export function getLevelsForStage(stage: AcademicStage): number[] {
  if (stage === 'أساسي') return [1, 2, 3, 4, 5, 6];
  if (stage === 'إعدادي') return [7, 8, 9];
  return [10, 11, 12];
}

const DEFAULT_GRADE_LABELS: Record<number, string> = {
  1: 'الصف الأول أساسي',
  2: 'الصف الثاني أساسي',
  3: 'الصف الثالث أساسي',
  4: 'الصف الرابع أساسي',
  5: 'الصف الخامس أساسي',
  6: 'الصف السادس أساسي',
  7: 'الصف السابع',
  8: 'الصف الثامن',
  9: 'الصف التاسع',
  10: 'الصف الأول ثانوي',
  11: 'الصف الثاني ثانوي',
  12: 'الصف الثالث ثانوي',
};

export function getDefaultGradeLabel(gradeNum: number): string {
  return DEFAULT_GRADE_LABELS[gradeNum] || `الصف ${gradeNum}`;
}

export function formatBranchLabel(branch: AcademicBranch): string {
  if (branch === 'girls') return 'فرع البنات';
  if (branch === 'both') return 'فرع البنين والبنات معاً';
  return 'فرع البنين';
}

export function formatAutoSectionCode(gradeNum: number, letter: string): string {
  return `${gradeNum}/${letter.trim()}`;
}

export function getNextAvailableSectionLetter(
  gradeNum: number,
  existing: Array<Pick<GradeClassRecord, 'code'> & { id?: string }>,
  excludeClassId?: string
): string {
  const used = new Set(
    existing
      .filter((cls) => !excludeClassId || cls.id !== excludeClassId)
      .map((cls) => normalizeArabic(cls.code).toLowerCase())
  );
  for (const letter of CLASS_SECTION_LETTERS) {
    const candidate = normalizeArabic(formatAutoSectionCode(gradeNum, letter)).toLowerCase();
    if (!used.has(candidate)) return letter;
  }
  return CLASS_SECTION_LETTERS[0];
}

export interface NewClassValidationInput {
  code: string;
  label?: string;
  stage: AcademicStage;
  gradeNum: number;
  branch: AcademicBranch;
  capacity: number;
  location?: string;
  mapPin?: ClassMapPin;
}

export function validateNewClassInput(
  input: NewClassValidationInput,
  existing: Array<Pick<GradeClassRecord, 'code'> & { id?: string }>,
  excludeClassId?: string
): { valid: boolean; error?: string; normalizedCode: string; resolvedLabel: string; normalizedLocation: string } {
  const normalizedCode = input.code.trim().replace(/\s+/g, ' ');
  if (!normalizedCode) {
    return {
      valid: false,
      error: 'يرجى تحديد رمز أو حرف الشعبة الدراسية (مثال: 2/أ)',
      normalizedCode: '',
      resolvedLabel: '',
      normalizedLocation: '',
    };
  }

  const allowedLevels = getLevelsForStage(input.stage);
  if (!Number.isInteger(input.gradeNum) || !allowedLevels.includes(input.gradeNum)) {
    return {
      valid: false,
      error: `يرجى تحديد مستوى دراسي صحيح لمرحلة (${input.stage}) بين ${allowedLevels[0]} و ${allowedLevels[allowedLevels.length - 1]}`,
      normalizedCode,
      resolvedLabel: '',
      normalizedLocation: '',
    };
  }

  if (!Number.isFinite(input.capacity) || input.capacity < 1 || input.capacity > 200) {
    return {
      valid: false,
      error: 'يرجى إدخال سعة استيعابية صالحة بين 1 و 200 طالب',
      normalizedCode,
      resolvedLabel: '',
      normalizedLocation: '',
    };
  }

  const targetKey = normalizeArabic(normalizedCode).toLowerCase();
  const isDuplicate = existing.some(
    (cls) => (!excludeClassId || cls.id !== excludeClassId) && normalizeArabic(cls.code).toLowerCase() === targetKey
  );
  if (isDuplicate) {
    return {
      valid: false,
      error: `الصف أو الشعبة "${normalizedCode}" مسجل مسبقاً في المنظومة`,
      normalizedCode,
      resolvedLabel: '',
      normalizedLocation: '',
    };
  }

  const customLabel = (input.label || '').trim();
  const baseLabel = customLabel || getDefaultGradeLabel(input.gradeNum);
  const resolvedLabel = baseLabel.includes(normalizedCode) ? baseLabel : `${baseLabel} (${normalizedCode})`;
  const normalizedLocation = (input.location || '').trim();

  return {
    valid: true,
    normalizedCode,
    resolvedLabel,
    normalizedLocation,
  };
}

export function findClassByCode(classes: GradeClassRecord[], code: string): GradeClassRecord | undefined {
  const target = normalizeArabic(code).toLowerCase();
  return classes.find((c) => normalizeArabic(c.code).toLowerCase() === target);
}

// New Student Registration Rules (Enrollment Status by Grade, Wafid Transfer/Repeater, Split Address, Guardian Metadata, Date)
export function getAllowedRegistrationStatuses(gradeNum: number): StudentStatus[] {
  return gradeNum === 1 ? ['مستجد'] : ['وافد'];
}

export interface NewStudentValidationInput {
  name: string;
  dob: string;
  grade: string;
  gradeNum: number;
  status: StudentStatus;
  previousSchool?: string;
  hasAllPreviousCerts?: boolean;
  isTransferredRepeater?: boolean;
  address: StudentAddress;
  guardianName?: string;
  guardianPhone?: string;
  guardianJob: string;
  guardianRelation: string;
  enrolledDate: string;
}

export function validateNewStudentInput(
  input: NewStudentValidationInput,
  existing: Array<Pick<StudentRecord, 'name'>>
): {
  valid: boolean;
  error?: string;
  normalizedName: string;
  normalizedPreviousSchool: string;
  normalizedAddress: StudentAddress;
  normalizedGuardianName: string;
  normalizedGuardianJob: string;
  normalizedGuardianRelation: string;
  isTransferredRepeater: boolean;
  hasAllPreviousCerts: boolean;
} {
  const normalizedName = input.name.trim().replace(/\s+/g, ' ');
  const normalizedAddress: StudentAddress = {
    governorate: (input.address?.governorate || '').trim(),
    district: (input.address?.district || '').trim(),
    uzlah: (input.address?.uzlah || '').trim(),
    village: (input.address?.village || '').trim(),
  };
  const normalizedPreviousSchool = (input.previousSchool || '').trim().replace(/\s+/g, ' ');
  const normalizedGuardianJob = (input.guardianJob || '').trim().replace(/\s+/g, ' ');
  const normalizedGuardianRelation = (input.guardianRelation || '').trim();
  const normalizedGuardianName =
    (input.guardianName || '').trim().replace(/\s+/g, ' ') ||
    `ولي أمر ${normalizedName.split(' ')[1] || normalizedName}`;

  const fail = (error: string) => ({
    valid: false,
    error,
    normalizedName,
    normalizedPreviousSchool,
    normalizedAddress,
    normalizedGuardianName,
    normalizedGuardianJob,
    normalizedGuardianRelation,
    isTransferredRepeater: false,
    hasAllPreviousCerts: false,
  });

  if (!normalizedName) {
    return fail('يرجى إدخال اسم الطالب الرباعي');
  }

  const allowedStatuses = getAllowedRegistrationStatuses(input.gradeNum);
  if (!allowedStatuses.includes(input.status)) {
    if (input.gradeNum === 1) {
      return fail('طلاب الصف الأول أساسي يُقيدون بحالة (مستجد) فقط ولا يقبلون بحالة وافد أو معيد');
    }
    return fail('الطلاب الجدد في الصفوف أعلى من الأول أساسي يُقيدون بحالة (وافد) فقط');
  }

  if (input.status === 'وافد' && !normalizedPreviousSchool) {
    return fail('يرجى إدخال اسم المدرسة التي انتقل منها الطالب الوافد');
  }

  if (
    !normalizedAddress.governorate ||
    !normalizedAddress.district ||
    !normalizedAddress.uzlah ||
    !normalizedAddress.village
  ) {
    return fail('يرجى استكمال حقول العنوان الأربعة: المحافظة، المديرية، العزلة، والقرية');
  }

  if (!normalizedGuardianJob) {
    return fail('يرجى إدخال مهنة ولي الأمر');
  }

  if (!normalizedGuardianRelation) {
    return fail('يرجى تحديد صلة القرابة للطالب');
  }

  if (!input.enrolledDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.enrolledDate.trim())) {
    return fail('يرجى تحديد تاريخ إضافة الطالب في المدرسة');
  }

  const nameKey = normalizeArabic(normalizedName).toLowerCase();
  const isDup = existing.some((st) => normalizeArabic(st.name).toLowerCase() === nameKey);
  if (isDup) {
    return fail(`يوجد طالب مسجل مسبقاً بالاسم "${normalizedName}"`);
  }

  return {
    valid: true,
    normalizedName,
    normalizedPreviousSchool: input.status === 'وافد' ? normalizedPreviousSchool : '',
    normalizedAddress,
    normalizedGuardianName,
    normalizedGuardianJob,
    normalizedGuardianRelation,
    isTransferredRepeater: input.status === 'وافد' && Boolean(input.isTransferredRepeater),
    hasAllPreviousCerts: input.status === 'وافد' ? Boolean(input.hasAllPreviousCerts) : true,
  };
}

// New Teacher / Staff Member Validation
export const STAFF_ROLE_OPTIONS = [
  'معلم',
  'وكيل',
  'مدير',
  'محاسب مالي',
  'مشرف أكاديمي',
  'مرشد طلابي',
  'أمين مختبر',
  'أمين مكتبة',
  'سكرتير',
] as const;

export interface NewStaffValidationInput {
  name: string;
  specialty: string;
  role: string;
  employeeCode?: string;
  salary?: number | string;
  backupSubjects?: string[];
  address: string;
  phone: string;
  email?: string;
  notes?: string;
  scope?: string;
  classCodes?: string[];
  maxLoad: number;
}

export function formatStaffScope(
  classCodes: string[],
  classes: Array<Pick<GradeClassRecord, 'code' | 'stage'>>,
  fallbackScope = '',
  isTeacher = true
): { selectedClasses: string[]; resolvedScope: string } {
  const selectedClasses = Array.from(new Set(classCodes.map((c) => c.trim()).filter(Boolean)));
  if (selectedClasses.length === 0) {
    return {
      selectedClasses: [],
      resolvedScope: fallbackScope.trim() || (isTeacher ? 'كل المراحل والشعب' : 'كل الفروع'),
    };
  }

  if (classes.length > 0 && selectedClasses.length >= classes.length) {
    const allMatch = classes.every((c) => selectedClasses.includes(c.code));
    if (allMatch) {
      return {
        selectedClasses,
        resolvedScope: `جميع الصفوف والشعب (${selectedClasses.length})`,
      };
    }
  }

  const stageSet = new Set<string>();
  for (const code of selectedClasses) {
    const cls = classes.find((c) => c.code === code);
    if (cls) stageSet.add(cls.stage);
  }

  const joinedCodes = selectedClasses.join('، ');
  const resolvedScope = stageSet.size === 1 ? `${Array.from(stageSet)[0]} · ${joinedCodes}` : joinedCodes;
  return { selectedClasses, resolvedScope };
}

export function validateNewStaffInput(
  input: NewStaffValidationInput,
  existing: Array<Pick<StaffMember, 'name'> & { id?: string }>,
  classes: Array<Pick<GradeClassRecord, 'code' | 'stage'>> = []
): {
  valid: boolean;
  error?: string;
  normalizedName: string;
  normalizedRole: string;
  normalizedSpecialty: string;
  normalizedEmployeeCode?: string;
  normalizedSalary?: number;
  backupSubjects: string[];
  normalizedAddress: string;
  normalizedPhone: string;
  normalizedEmail?: string;
  normalizedNotes?: string;
  resolvedScope: string;
  selectedClasses: string[];
  maxLoad: number;
} {
  const normalizedName = input.name.trim().replace(/\s+/g, ' ');
  const normalizedRole = input.role.trim().replace(/\s+/g, ' ');
  const normalizedSpecialty = input.specialty.trim().replace(/\s+/g, ' ');
  const normalizedEmployeeCode = (input.employeeCode || '').trim().replace(/\s+/g, '-');
  const normalizedAddress = (input.address || '').trim().replace(/\s+/g, ' ');
  const normalizedPhone = toEnglishDigits((input.phone || '').trim()).replace(/\s+/g, '');
  const normalizedEmail = (input.email || '').trim();
  const normalizedNotes = (input.notes || '').trim().replace(/\s+/g, ' ');
  const backupSubjects = Array.from(
    new Set((input.backupSubjects || []).map((s) => s.trim()).filter(Boolean))
  );

  const fail = (error: string) => ({
    valid: false,
    error,
    normalizedName,
    normalizedRole,
    normalizedSpecialty,
    backupSubjects,
    normalizedAddress,
    normalizedPhone,
    resolvedScope: '',
    selectedClasses: [],
    maxLoad: 0,
  });

  if (!normalizedName) {
    return fail('يرجى إدخال اسم المدرس أو الموظف الكامل');
  }

  if (!normalizedRole) {
    return fail('يرجى تحديد الدور الوظيفي للمدرس أو الموظف');
  }

  if (!normalizedSpecialty) {
    return fail('يرجى إدخال التخصص الدراسي أو المسمى الوظيفي');
  }

  const isTeacher = normalizedRole === 'معلم';
  const maxLoad = isTeacher ? Math.round(input.maxLoad) : 0;
  if (isTeacher && (!Number.isFinite(input.maxLoad) || maxLoad < 1 || maxLoad > 40)) {
    return fail('يرجى تحديد النصاب الأسبوعي الأقصى للمعلم (من 1 إلى 40 حصة)');
  }

  let normalizedSalary: number | undefined;
  if (input.salary !== undefined && input.salary !== null && String(input.salary).trim() !== '') {
    const parsedSalary = Number(toEnglishDigits(String(input.salary).trim()));
    if (!Number.isFinite(parsedSalary) || parsedSalary < 0) {
      return fail('يرجى إدخال قيمة مرتب صحيحة (أو تركه فارغاً إذا لم يوجد)');
    }
    normalizedSalary = Math.round(parsedSalary);
  }

  if (normalizedEmployeeCode) {
    const empKey = normalizedEmployeeCode.toLowerCase();
    if (existing.some((s) => (s.id || '').toLowerCase() === empKey)) {
      return fail(`الرقم الوظيفي "${normalizedEmployeeCode}" مستخدم مسبقاً لموظف آخر`);
    }
  }

  if (!normalizedAddress) {
    return fail('يرجى إدخال عنوان سكن المدرس أو الموظف');
  }

  if (!normalizedPhone || normalizedPhone.length < 7) {
    return fail('يرجى إدخال رقم هاتف صحيح للتواصل');
  }

  if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return fail('يرجى إدخال بريد إلكتروني صحيح (أو ترك الحقل فارغاً)');
  }

  const nameKey = normalizeArabic(normalizedName).toLowerCase();
  const isDuplicate = existing.some((s) => normalizeArabic(s.name).toLowerCase() === nameKey);
  if (isDuplicate) {
    return fail(`يوجد موظف أو مدرس مسجل باسم "${normalizedName}" بالفعل`);
  }

  const { selectedClasses, resolvedScope } = formatStaffScope(
    input.classCodes || [],
    classes,
    input.scope || '',
    isTeacher
  );

  return {
    valid: true,
    normalizedName,
    normalizedRole,
    normalizedSpecialty,
    normalizedEmployeeCode: normalizedEmployeeCode || undefined,
    normalizedSalary,
    backupSubjects,
    normalizedAddress,
    normalizedPhone,
    normalizedEmail: normalizedEmail || undefined,
    normalizedNotes: normalizedNotes || undefined,
    resolvedScope,
    selectedClasses,
    maxLoad,
  };
}

// Academic Subject Validation & Grade Curriculum Helpers
export interface NewSubjectValidationInput {
  name: string;
  weeklyHours: number;
  writtenMax: number;
  oralMax: number;
  homeworkMax: number;
  disciplineMax: number;
  gradeCodes: string[];
  hasTextbook: boolean;
  initialStock?: number;
  bookPrice?: number;
}

export function validateNewSubjectInput(
  input: NewSubjectValidationInput,
  existing: Array<Pick<SubjectRecord, 'name'>>
): {
  valid: boolean;
  error?: string;
  normalizedName: string;
  weeklyHours: number;
  cols: SubjectSchemaCol[];
  gradeCodes: string[];
} {
  const normalizedName = input.name.trim().replace(/\s+/g, ' ');
  if (!normalizedName) {
    return {
      valid: false,
      error: 'يرجى إدخال اسم المادة الدراسية (مثال: الأحياء أو الحاسوب)',
      normalizedName: '',
      weeklyHours: 0,
      cols: [],
      gradeCodes: [],
    };
  }

  const nameKey = normalizeArabic(normalizedName).toLowerCase();
  if (existing.some((sub) => normalizeArabic(sub.name).toLowerCase() === nameKey)) {
    return {
      valid: false,
      error: `المادة "${normalizedName}" مسجلة مسبقاً في المنهج الدراسي`,
      normalizedName,
      weeklyHours: 0,
      cols: [],
      gradeCodes: [],
    };
  }

  const weeklyHours = Math.round(input.weeklyHours);
  if (!Number.isFinite(input.weeklyHours) || weeklyHours < 1 || weeklyHours > 15) {
    return {
      valid: false,
      error: 'يرجى إدخال عدد الحصص الأسبوعية للمادة (من 1 إلى 15 حصة)',
      normalizedName,
      weeklyHours: 0,
      cols: [],
      gradeCodes: [],
    };
  }

  const written = Math.round(input.writtenMax);
  const oral = Math.round(input.oralMax);
  const homework = Math.round(input.homeworkMax);
  const discipline = Math.round(input.disciplineMax);
  const totalMax = written + oral + homework + discipline;
  if (
    [written, oral, homework, discipline].some((v) => !Number.isFinite(v) || v < 0) ||
    totalMax < 5 ||
    totalMax > 100
  ) {
    return {
      valid: false,
      error: 'يرجى ضبط توزيع درجات أعمال السنة بحيث يكون المجموع بين 5 و 100 درجة',
      normalizedName,
      weeklyHours,
      cols: [],
      gradeCodes: [],
    };
  }

  const gradeCodes = Array.from(new Set(input.gradeCodes.map((g) => g.trim()).filter(Boolean)));
  if (gradeCodes.length === 0) {
    return {
      valid: false,
      error: 'يرجى تحديد صف دراسي واحد على الأقل تدرس فيه المادة',
      normalizedName,
      weeklyHours,
      cols: [],
      gradeCodes: [],
    };
  }

  const cols: SubjectSchemaCol[] = [];
  if (written > 0) cols.push({ key: 'written', label: 'تحريري', max: written, bulk: false });
  if (oral > 0) cols.push({ key: 'oral', label: 'شفهي', max: oral, bulk: false });
  if (homework > 0) cols.push({ key: 'homework', label: 'واجبات', max: homework, bulk: true });
  if (discipline > 0) cols.push({ key: 'discipline', label: 'مواظبة', max: discipline, bulk: true });

  return {
    valid: true,
    normalizedName,
    weeklyHours,
    cols,
    gradeCodes,
  };
}

export function getSubjectsForGrade(subjects: SubjectRecord[], gradeCode: string): SubjectRecord[] {
  if (!gradeCode || gradeCode === 'all') return subjects;
  return subjects.filter((s) => s.gradeCodes.includes(gradeCode));
}

// Mid-Year & Control Roster Filtering / Grouping (Pass/Fail, Gender Split, Section Letter أ/ب/شعبة)
export type RosterSectionMode = 'all' | 'single' | 'letter';
export type RosterGenderMode = 'all' | 'boys' | 'girls' | 'split';
export type RosterResultFilter = 'all' | 'pass' | 'fail';

export function extractSectionLetter(gradeCode: string): string {
  const cleaned = gradeCode.trim();
  const dashMatch = cleaned.match(/[-–/]\s*([أإآابجدهوزحطيكلمنسعفصقرشتثخذضظغ])\s*$/);
  if (dashMatch) {
    return dashMatch[1].replace(/[أإآ]/g, 'أ');
  }
  if (cleaned.includes('بنات')) return 'بنات';
  return '';
}

export function getAvailableSectionLetters(classes: Array<Pick<GradeClassRecord, 'code'>>): string[] {
  const set = new Set<string>();
  for (const cls of classes) {
    const letter = extractSectionLetter(cls.code);
    if (letter && letter !== 'بنات') set.add(letter);
  }
  return Array.from(set);
}

export interface ControlRosterItem {
  student: StudentRecord;
  coursework: number;
  finalScore: number | 'غ' | 'ع' | '—';
  total: number | 'مؤجل' | '—';
  status: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
  numericTotal: number;
  isIsolated: boolean;
  passed: boolean;
  rankLabel?: string;
}

export interface ControlRosterGroup {
  key: string;
  title: string;
  genderLabel: string;
  sectionCode: string;
  items: ControlRosterItem[];
  passCount: number;
  failCount: number;
}

export interface ControlRosterOptions {
  sectionMode: RosterSectionMode;
  singleGradeCode?: string;
  sectionLetter?: string;
  genderMode: RosterGenderMode;
  resultFilter: RosterResultFilter;
  groupBySection: boolean;
}

export function buildControlRosterGroups(
  rows: ControlRosterItem[],
  opts: ControlRosterOptions
): ControlRosterGroup[] {
  const filtered = rows.filter((item) => {
    const st = item.student;
    if (opts.sectionMode === 'single' && opts.singleGradeCode && st.grade !== opts.singleGradeCode) {
      return false;
    }
    if (opts.sectionMode === 'letter' && opts.sectionLetter) {
      const letter = extractSectionLetter(st.grade);
      if (normalizeArabic(letter) !== normalizeArabic(opts.sectionLetter)) return false;
    }
    if (opts.genderMode === 'boys' && st.gender !== 'ذكر') return false;
    if (opts.genderMode === 'girls' && st.gender !== 'أنثى') return false;

    if (opts.resultFilter === 'pass') {
      if (item.isIsolated || !item.passed) return false;
    } else if (opts.resultFilter === 'fail') {
      if (item.isIsolated || item.passed) return false;
    }
    return true;
  });

  if (filtered.length === 0) return [];

  const shouldSplitByGender = opts.genderMode === 'split';
  const shouldGroup = opts.groupBySection || shouldSplitByGender;

  if (!shouldGroup) {
    const ranked = computeTieAwareRanks(filtered);
    const passCount = ranked.filter((r) => !r.isIsolated && r.passed).length;
    const failCount = ranked.filter((r) => !r.isIsolated && !r.passed && r.status !== 'غير مرصود').length;
    return [
      {
        key: 'unified',
        title:
          opts.sectionMode === 'single' && opts.singleGradeCode
            ? `شعبة ${opts.singleGradeCode}`
            : opts.sectionMode === 'letter' && opts.sectionLetter
              ? `شعبة (${opts.sectionLetter}) لجميع الصفوف`
              : 'كشف موحد لجميع الصفوف والشعب',
        genderLabel:
          opts.genderMode === 'boys' ? 'الذكور (بنين)' : opts.genderMode === 'girls' ? 'الإناث (بنات)' : 'الكل',
        sectionCode: opts.singleGradeCode || 'all',
        items: ranked,
        passCount,
        failCount,
      },
    ];
  }

  const buckets = new Map<string, { sectionCode: string; gender: 'ذكر' | 'أنثى' | 'مختلط'; items: ControlRosterItem[] }>();
  for (const item of filtered) {
    const sec = opts.groupBySection ? item.student.grade : 'كل الشعب';
    const gen: 'ذكر' | 'أنثى' | 'مختلط' = shouldSplitByGender
      ? item.student.gender
      : opts.genderMode === 'boys'
        ? 'ذكر'
        : opts.genderMode === 'girls'
          ? 'أنثى'
          : 'مختلط';
    const key = `${gen}__${sec}`;
    const existing = buckets.get(key);
    if (existing) existing.items.push(item);
    else buckets.set(key, { sectionCode: sec, gender: gen, items: [item] });
  }

  // Sort groups: boys sections first, then girls sections, then section code
  const ordered = Array.from(buckets.entries()).sort(([, a], [, b]) => {
    const gOrder = (g: string) => (g === 'ذكر' ? 0 : g === 'أنثى' ? 1 : 2);
    const diff = gOrder(a.gender) - gOrder(b.gender);
    if (diff !== 0) return diff;
    return a.sectionCode.localeCompare(b.sectionCode, 'ar');
  });

  return ordered.map(([key, bucket]) => {
    const ranked = computeTieAwareRanks(bucket.items);
    const passCount = ranked.filter((r) => !r.isIsolated && r.passed).length;
    const failCount = ranked.filter((r) => !r.isIsolated && !r.passed && r.status !== 'غير مرصود').length;
    const genderLabel =
      bucket.gender === 'ذكر' ? 'الذكور (بنين)' : bucket.gender === 'أنثى' ? 'الإناث (بنات)' : 'مختلط';
    return {
      key,
      title: bucket.sectionCode === 'كل الشعب' ? `${genderLabel} · جميع الشعب` : `شعبة ${bucket.sectionCode} · ${genderLabel}`,
      genderLabel,
      sectionCode: bucket.sectionCode,
      items: ranked,
      passCount,
      failCount,
    };
  });
}

// School Calendar, Holidays, Period Bell Schedule, Weekly Timetable & Teacher Performance Engine
export const ARABIC_WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] as const;

export const DEFAULT_ATTENDANCE_DATE = '2026-12-16';

export function getDayOfWeek(dateStr: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return -1;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(dt.getTime()) ? -1 : dt.getUTCDay();
}

export function getMonthDaysMeta(yearMonth: string, calendar: SchoolCalendarConfig) {
  const m = /^(\d{4})-(\d{2})$/.exec(yearMonth.trim());
  if (!m) return [] as Array<{ day: number; dateStr: string; dayOfWeek: number; isOff: boolean; reason?: string }>;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const out: Array<{ day: number; dateStr: string; dayOfWeek: number; isOff: boolean; reason?: string }> = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dow = getDayOfWeek(dateStr);
    const status = isDateHolidayOrWeekend(dateStr, calendar);
    out.push({ day: d, dateStr, dayOfWeek: dow, isOff: status.isOff, reason: status.reason });
  }
  return out;
}

export function isDateHolidayOrWeekend(
  dateStr: string,
  calendar: SchoolCalendarConfig
): { isOff: boolean; reason?: string; kind?: 'outside' | 'weekend' | 'holiday' } {
  const clean = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return { isOff: true, kind: 'outside', reason: 'صيغة تاريخ غير صالحة' };
  }
  if (clean < calendar.startDate || clean > calendar.endDate) {
    return {
      isOff: true,
      kind: 'outside',
      reason: `التاريخ خارج نطاق دوام السنة الدراسية (${calendar.startDate} إلى ${calendar.endDate})`,
    };
  }
  const dow = getDayOfWeek(clean);
  if (dow >= 0 && calendar.weekendDays.includes(dow)) {
    return {
      isOff: true,
      kind: 'weekend',
      reason: `إجازة نهاية الأسبوع (${ARABIC_WEEKDAYS[dow]})`,
    };
  }
  const holiday = calendar.holidays.find((h) => clean >= h.startDate && clean <= h.endDate);
  if (holiday) {
    return {
      isOff: true,
      kind: 'holiday',
      reason: `${holiday.type}: ${holiday.title}`,
    };
  }
  return { isOff: false };
}

export function computeCalendarSummary(calendar: SchoolCalendarConfig) {
  const sMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(calendar.startDate);
  const eMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(calendar.endDate);
  if (!sMatch || !eMatch) {
    return { totalDays: 0, weekendCount: 0, holidayCount: 0, workingDaysCount: 0 };
  }
  const startMs = Date.UTC(Number(sMatch[1]), Number(sMatch[2]) - 1, Number(sMatch[3]));
  const endMs = Date.UTC(Number(eMatch[1]), Number(eMatch[2]) - 1, Number(eMatch[3]));
  if (endMs < startMs) {
    return { totalDays: 0, weekendCount: 0, holidayCount: 0, workingDaysCount: 0 };
  }

  let totalDays = 0;
  let weekendCount = 0;
  let holidayCount = 0;
  let workingDaysCount = 0;
  const maxSpan = 550;

  for (let ms = startMs; ms <= endMs && totalDays < maxSpan; ms += 86400000) {
    totalDays++;
    const dt = new Date(ms);
    const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    const dow = dt.getUTCDay();
    if (calendar.weekendDays.includes(dow)) {
      weekendCount++;
    } else if (calendar.holidays.some((h) => iso >= h.startDate && iso <= h.endDate)) {
      holidayCount++;
    } else {
      workingDaysCount++;
    }
  }

  return { totalDays, weekendCount, holidayCount, workingDaysCount };
}

export function validateCalendarRange(
  startDate: string,
  endDate: string,
  weekendDays: number[]
): { valid: boolean; error?: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { valid: false, error: 'يرجى تحديد تاريخ بداية ونهاية السنة الدراسية بشكل صحيح' };
  }
  if (endDate <= startDate) {
    return { valid: false, error: 'تاريخ نهاية السنة الدراسية يجب أن يكون بعد تاريخ البداية' };
  }
  const uniqueWeekends = new Set(weekendDays.filter((d) => d >= 0 && d <= 6));
  if (uniqueWeekends.size >= 7) {
    return { valid: false, error: 'لا يمكن تحديد كل أيام الأسبوع كعطلة؛ يجب وجود يوم دوام واحد على الأقل' };
  }
  return { valid: true };
}

export function validateHolidayInput(
  input: Omit<SchoolHoliday, 'id'>,
  existing: SchoolHoliday[]
): { valid: boolean; error?: string; normalizedTitle: string } {
  const normalizedTitle = input.title.trim().replace(/\s+/g, ' ');
  if (!normalizedTitle) {
    return { valid: false, error: 'يرجى كتابة اسم العطلة أو الإجازة', normalizedTitle };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(input.endDate)) {
    return { valid: false, error: 'يرجى تحديد تاريخ بداية ونهاية الإجازة', normalizedTitle };
  }
  if (input.endDate < input.startDate) {
    return { valid: false, error: 'تاريخ نهاية الإجازة لا يمكن أن يسبق تاريخ بدايتها', normalizedTitle };
  }
  const dup = existing.some(
    (h) =>
      normalizeArabic(h.title) === normalizeArabic(normalizedTitle) &&
      h.startDate === input.startDate &&
      h.endDate === input.endDate
  );
  if (dup) {
    return { valid: false, error: 'هذه الإجازة مسجلة مسبقاً بنفس التاريخ', normalizedTitle };
  }
  return { valid: true, normalizedTitle };
}

export interface BellScheduleItem {
  kind: 'period' | 'break';
  periodNumber?: number;
  label: string;
  startTime: string;
  endTime: string;
  durationMin: number;
}

function formatMinutesClock(totalMins: number): string {
  const wrapped = ((totalMins % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function validatePeriodConfig(cfg: PeriodScheduleConfig): { valid: boolean; error?: string } {
  if (!/^\d{2}:\d{2}$/.test(cfg.firstAssemblyTime)) {
    return { valid: false, error: 'يرجى إدخال وقت بداية الدوام بصيغة صحيحة (HH:MM)' };
  }
  if (!Number.isFinite(cfg.periodsPerDay) || cfg.periodsPerDay < 4 || cfg.periodsPerDay > 10) {
    return { valid: false, error: 'عدد الحصص اليومية يجب أن يكون بين 4 و 10 حصص' };
  }
  if (!Number.isFinite(cfg.defaultDurationMin) || cfg.defaultDurationMin < 20 || cfg.defaultDurationMin > 120) {
    return { valid: false, error: 'مدة الحصة الافتراضية يجب أن تكون بين 20 و 120 دقيقة' };
  }
  if (!Number.isFinite(cfg.breakDurationMin) || cfg.breakDurationMin < 0 || cfg.breakDurationMin > 60) {
    return { valid: false, error: 'مدة الفسحة يجب أن تكون بين 0 و 60 دقيقة' };
  }
  if (!Number.isFinite(cfg.lateGraceMin) || cfg.lateGraceMin < 0 || cfg.lateGraceMin > 45) {
    return { valid: false, error: 'فترة السماح للتأخر يجب أن تكون بين 0 و 45 دقيقة' };
  }
  return { valid: true };
}

export function buildDailyBellSchedule(cfg: PeriodScheduleConfig): BellScheduleItem[] {
  const parts = cfg.firstAssemblyTime.split(':').map(Number);
  let cursor = (parts[0] || 7) * 60 + (parts[1] || 30);
  const items: BellScheduleItem[] = [];

  for (let p = 1; p <= cfg.periodsPerDay; p++) {
    const custom = cfg.customDurations?.[p];
    const dur = Number.isFinite(custom) && custom >= 15 && custom <= 120 ? Math.round(custom) : Math.round(cfg.defaultDurationMin);
    const startTime = formatMinutesClock(cursor);
    cursor += dur;
    const endTime = formatMinutesClock(cursor);
    items.push({
      kind: 'period',
      periodNumber: p,
      label: `الحصة ${p}`,
      startTime,
      endTime,
      durationMin: dur,
    });

    if (cfg.breakAfterPeriod === p && cfg.breakDurationMin > 0 && p < cfg.periodsPerDay) {
      const bStart = formatMinutesClock(cursor);
      cursor += Math.round(cfg.breakDurationMin);
      const bEnd = formatMinutesClock(cursor);
      items.push({
        kind: 'break',
        label: 'الفسحة',
        startTime: bStart,
        endTime: bEnd,
        durationMin: Math.round(cfg.breakDurationMin),
      });
    }
  }

  return items;
}

export function getWorkDaysFromCalendar(calendar: SchoolCalendarConfig): number[] {
  const order = [6, 0, 1, 2, 3, 4, 5];
  return order.filter((d) => !calendar.weekendDays.includes(d));
}

export function detectTimetableConflict(
  timetable: TimetableSlot[],
  teacherId: string,
  dayIndex: number,
  period: number,
  targetClassCode: string
): TimetableSlot | undefined {
  if (!teacherId) return undefined;
  return timetable.find(
    (s) =>
      s.teacherId === teacherId &&
      s.dayIndex === dayIndex &&
      s.period === period &&
      s.classCode !== targetClassCode
  );
}

export function autoArrangeClassTimetable(params: {
  classCode: string;
  workDays: number[];
  periodsPerDay: number;
  gradeSubjects: SubjectRecord[];
  assignments: TeacherAssignment[];
  staff: StaffMember[];
  otherClassSlots: TimetableSlot[];
}): { slots: TimetableSlot[]; unscheduledSubjects: string[] } {
  const { classCode, workDays, periodsPerDay, gradeSubjects, assignments, staff, otherClassSlots } = params;
  const activeTeachers = staff.filter((u) => u.active && u.role === 'معلم');

  const resolveTeacher = (subjectName: string) => {
    const assigned = assignments.find(
      (a) => a.section === classCode && normalizeArabic(a.subject) === normalizeArabic(subjectName) && a.type === 'primary'
    );
    if (assigned) {
      const member = activeTeachers.find((t) => t.id === assigned.teacherId);
      if (member) return member;
    }
    const specMatch = activeTeachers.find(
      (t) =>
        normalizeArabic(t.specialty).includes(normalizeArabic(subjectName)) ||
        normalizeArabic(subjectName).includes(normalizeArabic(t.specialty))
    );
    if (specMatch) return specMatch;
    const backupMatch = activeTeachers.find((t) =>
      (t.backupSubjects || []).some((b) => normalizeArabic(b) === normalizeArabic(subjectName))
    );
    if (backupMatch) return backupMatch;
    return activeTeachers[0];
  };

  const remaining = gradeSubjects.map((sub) => ({
    subject: sub.name,
    left: Math.max(1, sub.weeklyHours),
    teacher: resolveTeacher(sub.name),
  }));

  const queue: Array<{ subject: string; teacher?: StaffMember }> = [];
  let added = true;
  while (added) {
    added = false;
    for (const item of remaining) {
      if (item.left > 0) {
        queue.push({ subject: item.subject, teacher: item.teacher });
        item.left--;
        added = true;
      }
    }
  }

  const generated: TimetableSlot[] = [];
  const usedCoords = new Set<string>();
  const unscheduledSet = new Set<string>();

  for (const lesson of queue) {
    let placed = false;
    for (let p = 1; p <= periodsPerDay && !placed; p++) {
      for (const d of workDays) {
        const coord = `${d}-${p}`;
        if (usedCoords.has(coord)) continue;
        const teacher = lesson.teacher;
        if (teacher) {
          const busyInOther = otherClassSlots.some(
            (s) => s.teacherId === teacher.id && s.dayIndex === d && s.period === p
          );
          if (busyInOther) continue;
        }
        usedCoords.add(coord);
        generated.push({
          classCode,
          dayIndex: d,
          period: p,
          subject: lesson.subject,
          teacherId: teacher?.id || '',
          teacherName: teacher?.name || 'بانتظار إسناد معلم',
        });
        placed = true;
        break;
      }
    }
    if (!placed) {
      unscheduledSet.add(lesson.subject);
    }
  }

  return { slots: generated, unscheduledSubjects: Array.from(unscheduledSet) };
}

export function calcTeacherPerformanceSummary(
  teacher: Pick<StaffMember, 'id' | 'load' | 'maxLoad'>,
  evalRec: TeacherPerformanceEval | undefined,
  logs: TeacherDailyLog[],
  scheduledPeriodsCount: number
) {
  const teacherLogs = logs.filter((l) => l.teacherId === teacher.id);
  const presentDays = teacherLogs.filter((l) => l.status === 'present').length;
  const lateDays = teacherLogs.filter((l) => l.status === 'late').length;
  const excusedDays = teacherLogs.filter((l) => l.status === 'excused' || l.status === 'leave').length;
  const absentDays = teacherLogs.filter((l) => l.status === 'absent').length;
  const totalLoggedDays = teacherLogs.length;
  const totalLateMins = teacherLogs.reduce((acc, l) => acc + (l.status === 'late' ? Math.max(0, l.lateMinutes || 0) : 0), 0);

  const attendancePct =
    totalLoggedDays > 0
      ? Math.max(0, Math.round(((presentDays + lateDays * 0.75 + excusedDays * 0.85) / totalLoggedDays) * 100))
      : 100;

  const prep = evalRec?.prepScore ?? 90;
  const delivery = evalRec?.deliveryScore ?? 90;
  const commitment = evalRec?.commitmentScore ?? 90;

  const overallScore = Math.round(prep * 0.25 + delivery * 0.3 + commitment * 0.25 + attendancePct * 0.2);

  const ratingLabel =
    overallScore >= 90
      ? 'ممتاز'
      : overallScore >= 80
        ? 'جيد جداً'
        : overallScore >= 70
          ? 'جيد'
          : 'يحتاج متابعة';

  return {
    overallScore,
    ratingLabel,
    attendancePct,
    presentDays,
    lateDays,
    excusedDays,
    absentDays,
    totalLoggedDays,
    totalLateMins,
    scheduledPeriodsCount,
    prepScore: prep,
    deliveryScore: delivery,
    commitmentScore: commitment,
    substitutesCovered: evalRec?.substitutesCovered ?? 0,
  };
}

/**
 * Merges legacy day-of-month attendance (`state.attendance[studentId].records`)
 * with date-keyed attendance (`state.datedAttendance['YYYY-MM-DD'][studentId]`)
 * for the month of `targetDateStr` (e.g. '2027-01-12').
 * Entries in `datedAttendance` always take precedence for their matching day.
 */
export function collectMergedAttendanceForMonth(
  studentId: string,
  legacyRecords: Record<number, AttendanceCode> | undefined,
  datedAttendance: Record<string, Record<string, AttendanceCode>> | undefined,
  targetDateStr: string
): Record<number, AttendanceCode> {
  const monthPrefix =
    typeof targetDateStr === 'string' && /^\d{4}-\d{2}/.test(targetDateStr)
      ? targetDateStr.slice(0, 7)
      : '2026-12';
  const merged: Record<number, AttendanceCode> =
    monthPrefix === '2026-12' && legacyRecords ? { ...legacyRecords } : {};

  if (datedAttendance && typeof datedAttendance === 'object') {
    for (const [dateKey, dayMap] of Object.entries(datedAttendance)) {
      if (!dateKey.startsWith(`${monthPrefix}-`) || !dayMap) continue;
      const code = dayMap[studentId];
      if (!code) continue;
      const dayNum = Number.parseInt(dateKey.slice(8, 10), 10);
      if (Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= 31) {
        merged[dayNum] = code;
      }
    }
  }
  return merged;
}

