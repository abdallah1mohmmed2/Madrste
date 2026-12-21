import defaultCoordsJson from './certDefaultCoords.json';
import { escapeHtml } from './logic';
import type { GradeClassRecord, StudentRecord } from './types';

export type CertFace = 'inner' | 'cover';
export type FieldAlign = 'right' | 'center' | 'left';

export interface OverlayFieldCoord {
  key: string;
  label: string;
  top: number; // mm
  left: number; // mm
  width: number; // mm
  fontSize: number; // pt
  align: FieldAlign;
  bold: boolean;
}

export type GradeColKey =
  | 'f1_m20'
  | 'f1_e30'
  | 'f1_t50'
  | 'f2_m20'
  | 'f2_e30'
  | 'f2_t50'
  | 'grand_100';

export interface GradeColumnCoord {
  key: GradeColKey;
  label: string;
  left: number; // mm
  width: number; // mm
}

export interface CertSubjectDef {
  key: string;
  name: string;
  excluded: boolean;
}

export interface GradeTableConfig {
  baseTop: number; // mm of row 0
  rowHeight: number; // mm per row
  fontSize: number; // pt
  columns: GradeColumnCoord[];
  subjects: CertSubjectDef[];
}

export interface CertOverlayCoordsConfig {
  version: string;
  documentName: string;
  paper: {
    size: 'A4';
    orientation: 'portrait';
    widthMm: number;
    heightMm: number;
  };
  globalOffset: {
    x: number;
    y: number;
  };
  innerFields: OverlayFieldCoord[];
  gradeTable: GradeTableConfig;
  coverFields: OverlayFieldCoord[];
}

export interface PrinterCalibrationProfile {
  id: string;
  name: string;
  coords: CertOverlayCoordsConfig;
  updatedAt: string;
}

export interface CertSubjectScoreInput {
  key: string;
  f1_m20: number | null; // null => غ (absent)
  f1_e30: number | null;
  f2_m20: number | null;
  f2_e30: number | null;
}

export interface CertStudentInput {
  id: string;
  governorate: string;
  academicYear: string;
  school: string;
  district: string;
  grade: string;
  department: string;
  fullName: string;
  gender: 'ذكر' | 'أنثى';
  nationality: string;
  dob: string;
  religion: string;
  birthPlace: string;
  section: string;
  schoolNo: string;
  academicNo: string;
  rank: string;
  dateOfIssue: string;
  absentAll?: boolean;
  scores: Record<string, CertSubjectScoreInput>;
}

export interface ComputedSubjectRow {
  key: string;
  name: string;
  excluded: boolean;
  f1_m20: string;
  f1_e30: string;
  f1_t50: string;
  f2_m20: string;
  f2_e30: string;
  f2_t50: string;
  grand_100: string;
  numericGrand: number;
  isAbsent: boolean;
}

export interface EvaluatedCertificate {
  student: CertStudentInput;
  rows: ComputedSubjectRow[];
  totalNumeric: number;
  maxTotal: number;
  totalWords: string;
  percentageNum: number;
  percentageStr: string;
  resultWord: 'ناجح' | 'راسب' | 'غائب';
  gradeWord: string;
  fieldValues: Record<string, string>;
}

export function cloneDefaultCoordsConfig(): CertOverlayCoordsConfig {
  return JSON.parse(JSON.stringify(defaultCoordsJson)) as CertOverlayCoordsConfig;
}

export function roundMm(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Arabic Number-to-Words (تفقيط الأرقام العربية الصحيحة للدرجات 0 - 9999)
 */
export function tafkeetArabic(num: number): string {
  const n = Math.round(num);
  if (!Number.isFinite(n) || n < 0) return 'صفر';
  if (n === 0) return 'صفر';

  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
  const teens = [
    'عشرة',
    'أحد عشر',
    'اثنا عشر',
    'ثلاثة عشر',
    'أربعة عشر',
    'خمسة عشر',
    'ستة عشر',
    'سبعة عشر',
    'ثمانية عشر',
    'تسعة عشر',
  ];
  const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const hundreds = [
    '',
    'مائة',
    'مائتان',
    'ثلاثمائة',
    'أربعمائة',
    'خمسمائة',
    'ستمائة',
    'سبعمائة',
    'ثمانمائة',
    'تسعمائة',
  ];

  const convertUnder1000 = (val: number): string => {
    const parts: string[] = [];
    const h = Math.floor(val / 100);
    const rem = val % 100;
    if (h > 0) parts.push(hundreds[h]);
    if (rem > 0) {
      if (rem < 10) {
        parts.push(ones[rem]);
      } else if (rem < 20) {
        parts.push(teens[rem - 10]);
      } else {
        const u = rem % 10;
        const t = Math.floor(rem / 10);
        if (u > 0) {
          parts.push(`${ones[u]} و${tens[t]}`);
        } else {
          parts.push(tens[t]);
        }
      }
    }
    return parts.join(' و');
  };

  if (n < 1000) {
    return convertUnder1000(n);
  }

  const th = Math.floor(n / 1000);
  const rem = n % 1000;
  let thWord = '';
  if (th === 1) thWord = 'ألف';
  else if (th === 2) thWord = 'ألفان';
  else if (th <= 10) thWord = `${ones[th]} آلاف`;
  else thWord = `${convertUnder1000(th)} ألفاً`;

  return rem > 0 ? `${thWord} و${convertUnder1000(rem)}` : thWord;
}

export function getArabicGradeWord(pct: number, resultWord: 'ناجح' | 'راسب' | 'غائب'): string {
  if (resultWord === 'غائب') return 'غائب';
  if (resultWord === 'راسب') return 'ضعيف';
  if (pct >= 90) return 'ممتاز';
  if (pct >= 80) return 'جيد جداً';
  if (pct >= 65) return 'جيد';
  if (pct >= 50) return 'مقبول';
  return 'ضعيف';
}

export function evaluateCertificateStudent(
  student: CertStudentInput,
  subjectDefs: CertSubjectDef[] = defaultCoordsJson.gradeTable.subjects as CertSubjectDef[]
): EvaluatedCertificate {
  let grandSum = 0;
  let maxTotal = 0;
  let anyCoreFailed = false;
  let anyCoreAbsent = false;

  const rows: ComputedSubjectRow[] = subjectDefs.map((sub) => {
    const sc = student.scores[sub.key];
    const isAbsent =
      !!student.absentAll ||
      !sc ||
      sc.f1_m20 === null ||
      sc.f1_e30 === null ||
      sc.f2_m20 === null ||
      sc.f2_e30 === null;

    if (isAbsent) {
      if (!sub.excluded) {
        maxTotal += 100;
        anyCoreAbsent = true;
      }
      return {
        key: sub.key,
        name: sub.name,
        excluded: sub.excluded,
        f1_m20: sc?.f1_m20 !== null && sc?.f1_m20 !== undefined ? String(sc.f1_m20) : 'غ',
        f1_e30: sc?.f1_e30 !== null && sc?.f1_e30 !== undefined ? String(sc.f1_e30) : 'غ',
        f1_t50: 'غ',
        f2_m20: sc?.f2_m20 !== null && sc?.f2_m20 !== undefined ? String(sc.f2_m20) : 'غ',
        f2_e30: sc?.f2_e30 !== null && sc?.f2_e30 !== undefined ? String(sc.f2_e30) : 'غ',
        f2_t50: 'غ',
        grand_100: 'غ',
        numericGrand: 0,
        isAbsent: true,
      };
    }

    const f1m = Math.max(0, Math.min(20, Math.round(sc.f1_m20!)));
    const f1e = Math.max(0, Math.min(30, Math.round(sc.f1_e30!)));
    const f1t = f1m + f1e;
    const f2m = Math.max(0, Math.min(20, Math.round(sc.f2_m20!)));
    const f2e = Math.max(0, Math.min(30, Math.round(sc.f2_e30!)));
    const f2t = f2m + f2e;
    const grand = f1t + f2t;

    // Crucial Rule: Subjects marked (*) (e.g. السلوك) are EXCLUDED from total & average
    if (!sub.excluded) {
      grandSum += grand;
      maxTotal += 100;
      if (grand < 50) {
        anyCoreFailed = true;
      }
    }

    return {
      key: sub.key,
      name: sub.name,
      excluded: sub.excluded,
      f1_m20: String(f1m),
      f1_e30: String(f1e),
      f1_t50: String(f1t),
      f2_m20: String(f2m),
      f2_e30: String(f2e),
      f2_t50: String(f2t),
      grand_100: String(grand),
      numericGrand: grand,
      isAbsent: false,
    };
  });

  const percentageNum = maxTotal > 0 ? Math.round((grandSum / maxTotal) * 1000) / 10 : 0;
  const percentageStr = `${percentageNum.toFixed(1)}%`;
  const resultWord: 'ناجح' | 'راسب' | 'غائب' = student.absentAll || anyCoreAbsent
    ? 'غائب'
    : anyCoreFailed || percentageNum < 50
      ? 'راسب'
      : 'ناجح';

  const gradeWord = getArabicGradeWord(percentageNum, resultWord);
  const totalWords = `${tafkeetArabic(grandSum)} درجة`;

  const fieldValues: Record<string, string> = {
    governorate: student.governorate,
    academicYear: student.academicYear,
    school: student.school,
    district: student.district,
    grade: student.grade,
    department: student.department,
    fullName: student.fullName,
    gender: student.gender,
    nationality: student.nationality,
    dob: student.dob,
    religion: student.religion,
    birthPlace: student.birthPlace,
    section: student.section,
    schoolNo: student.schoolNo,
    academicNo: student.academicNo,
    totalNumber: String(grandSum),
    totalWords,
    result: resultWord,
    percentage: percentageStr,
    gradeWord,
    rank: resultWord === 'ناجح' ? student.rank : '—',
    dateOfIssue: student.dateOfIssue,
    coverAcademicYear: student.academicYear,
    coverStudentName: student.fullName,
    coverGrade: student.grade,
  };

  return {
    student,
    rows,
    totalNumeric: grandSum,
    maxTotal,
    totalWords,
    percentageNum,
    percentageStr,
    resultWord,
    gradeWord,
    fieldValues,
  };
}

/**
 * 2-student Yemeni mock dataset ready for testing & instant preview
 */
export function createMockCertificateStudents(): CertStudentInput[] {
  return [
    {
      id: 'cert-mock-1',
      governorate: 'أمانة العاصمة',
      academicYear: '2026 - 2027م',
      school: 'مجمع النهضة التعليمي',
      district: 'التحرير',
      grade: 'السادس أساسي',
      department: 'عربي',
      fullName: 'عبدالرحمن محمد يحيى الإرياني',
      gender: 'ذكر',
      nationality: 'يمني',
      dob: '2015/03/14',
      religion: 'مسلم',
      birthPlace: 'صنعاء',
      section: 'أ',
      schoolNo: '4021',
      academicNo: '202611402',
      rank: 'الأول',
      dateOfIssue: '2027 / 05 / 22',
      scores: {
        quran: { key: 'quran', f1_m20: 19, f1_e30: 29, f2_m20: 20, f2_e30: 29 }, // 97
        islamic: { key: 'islamic', f1_m20: 19, f1_e30: 28, f2_m20: 19, f2_e30: 28 }, // 94
        arabic: { key: 'arabic', f1_m20: 18, f1_e30: 27, f2_m20: 19, f2_e30: 28 }, // 92
        english: { key: 'english', f1_m20: 17, f1_e30: 26, f2_m20: 18, f2_e30: 27 }, // 88
        math: { key: 'math', f1_m20: 19, f1_e30: 29, f2_m20: 19, f2_e30: 28 }, // 95
        science: { key: 'science', f1_m20: 18, f1_e30: 27, f2_m20: 18, f2_e30: 27 }, // 90
        social: { key: 'social', f1_m20: 18, f1_e30: 28, f2_m20: 18, f2_e30: 28 }, // 92 -> sum 648 / 700
        behavior: { key: 'behavior', f1_m20: 20, f1_e30: 30, f2_m20: 20, f2_e30: 29 }, // 99 (*) excluded
      },
    },
    {
      id: 'cert-mock-2',
      governorate: 'أمانة العاصمة',
      academicYear: '2026 - 2027م',
      school: 'مجمع النهضة التعليمي',
      district: 'التحرير',
      grade: 'الرابع أساسي',
      department: 'عربي',
      fullName: 'أروى علي صالح المتوكل',
      gender: 'أنثى',
      nationality: 'يمنية',
      dob: '2017/08/09',
      religion: 'مسلمة',
      birthPlace: 'تعز',
      section: 'ب',
      schoolNo: '4088',
      academicNo: '202611488',
      rank: 'الثالثة',
      dateOfIssue: '2027 / 05 / 22',
      scores: {
        quran: { key: 'quran', f1_m20: 18, f1_e30: 26, f2_m20: 18, f2_e30: 27 }, // 89
        islamic: { key: 'islamic', f1_m20: 17, f1_e30: 25, f2_m20: 18, f2_e30: 26 }, // 86
        arabic: { key: 'arabic', f1_m20: 16, f1_e30: 24, f2_m20: 17, f2_e30: 25 }, // 82
        english: { key: 'english', f1_m20: 15, f1_e30: 22, f2_m20: 16, f2_e30: 24 }, // 77
        math: { key: 'math', f1_m20: 16, f1_e30: 23, f2_m20: 17, f2_e30: 25 }, // 81
        science: { key: 'science', f1_m20: 17, f1_e30: 24, f2_m20: 17, f2_e30: 24 }, // 82
        social: { key: 'social', f1_m20: 16, f1_e30: 25, f2_m20: 17, f2_e30: 26 }, // 84 -> sum 581 / 700
        behavior: { key: 'behavior', f1_m20: 19, f1_e30: 28, f2_m20: 20, f2_e30: 29 }, // 96 (*) excluded
      },
    },
  ];
}

export function buildLiveCertificateStudentsFromStore(params: {
  students: StudentRecord[];
  classes: GradeClassRecord[];
  schoolName: string;
  governorate?: string;
  district?: string;
  academicYear?: string;
  getCourseworkTotal: (studentId: string) => number;
  getFinalScore: (studentId: string) => number | string | null;
  gradebookRows?: Array<{
    studentId: string;
    scores: Record<string, Record<string, number | string | undefined>>;
  }>;
  includeAllActive?: boolean;
}): CertStudentInput[] {
  const {
    students,
    classes,
    schoolName,
    governorate = 'أمانة العاصمة',
    district = 'التحرير',
    academicYear = '2026 - 2027م',
    getFinalScore,
    gradebookRows = [],
    includeAllActive = false,
  } = params;

  const basicStudents = students.filter((st) => {
    if (st.status === 'منقول' || st.status === 'مستبعد') return false;
    if (includeAllActive) return true;
    const cls = classes.find((c) => c.code === st.grade);
    const numMatch = st.grade.match(/^(\d+)/);
    const gradeNum = cls ? cls.gradeNum : numMatch ? Number(numMatch[1]) : 0;
    return gradeNum >= 1 && gradeNum <= 8;
  });

  const gbByStudent = new Map(gradebookRows.map((r) => [r.studentId, r.scores || {}]));
  const numOrZero = (v: number | string | undefined): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const clamp20 = (n: number) => Math.max(0, Math.min(20, n));
  const clamp30 = (n: number) => Math.max(0, Math.min(30, n));

  return basicStudents.map((st, idx) => {
    const cls = classes.find((c) => c.code === st.grade);
    const rawFinal = getFinalScore(st.id);
    const isAbsent = rawFinal === 'غ';
    const hasFinal = typeof rawFinal === 'number';
    const fBase = isAbsent || !hasFinal ? 0 : clamp30(Math.round((rawFinal / 60) * 30));
    const stuScores = gbByStudent.get(st.id) || {};

    const readSubCw20 = (key: string): number => {
      const sc = stuScores[key];
      if (!sc || Object.keys(sc).length === 0) return 0;
      const sum =
        numOrZero(sc.written === 'غ' ? 0 : sc.written) +
        numOrZero(sc.oral) +
        numOrZero(sc.homework) +
        numOrZero(sc.discipline);
      return clamp20(Math.round((sum / 40) * 20));
    };

    const buildScoreRow = (key: string) => ({
      key,
      f1_m20: readSubCw20(key),
      f1_e30: fBase,
      f2_m20: 0,
      f2_e30: 0,
    });

    const yearDigits = (academicYear.match(/(20\d{2})/) || [])[1] || '2026';

    return {
      id: st.id,
      governorate: st.address?.governorate || governorate,
      academicYear,
      school: schoolName || '',
      district: st.address?.district || district,
      grade: cls ? cls.label : `الصف ${st.grade}`,
      department: 'عربي',
      fullName: st.name,
      gender: st.gender,
      nationality: st.nationality || (st.gender === 'أنثى' ? 'يمنية' : 'يمني'),
      dob: st.dob || '',
      religion: st.gender === 'أنثى' ? 'مسلمة' : 'مسلم',
      birthPlace: st.birthPlace || st.address?.governorate || '',
      section: st.grade.split('/')[1] || 'أ',
      schoolNo: st.seat ? String(st.seat) : String(idx + 1),
      academicNo: `${yearDigits}${String(st.id).replace(/\D/g, '').padStart(5, '0')}`,
      rank: '',
      dateOfIssue: '',
      absentAll: isAbsent,
      scores: {
        quran: buildScoreRow('quran'),
        islamic: buildScoreRow('islamic'),
        arabic: buildScoreRow('arabic'),
        english: buildScoreRow('english'),
        math: buildScoreRow('math'),
        science: buildScoreRow('science'),
        social: buildScoreRow('social'),
        behavior: buildScoreRow('behavior'),
      },
    };
  });
}

export function resolveFieldPosition(
  field: Pick<OverlayFieldCoord, 'top' | 'left' | 'width'>,
  globalOffset: { x: number; y: number }
): { top: number; left: number; width: number } {
  return {
    top: roundMm(field.top + globalOffset.y),
    left: roundMm(field.left + globalOffset.x),
    width: roundMm(field.width),
  };
}

export function resolveGradeCellPosition(
  table: GradeTableConfig,
  rowIndex: number,
  col: GradeColumnCoord,
  globalOffset: { x: number; y: number }
): { top: number; left: number; width: number } {
  return {
    top: roundMm(table.baseTop + rowIndex * table.rowHeight + globalOffset.y),
    left: roundMm(col.left + globalOffset.x),
    width: roundMm(col.width),
  };
}

export function buildCertOverlayPrintStyles(options?: { includePrintRules?: boolean }): string {
  const includePrintRules = options?.includePrintRules !== false;
  const printBlock = includePrintRules
    ? `
    @media print {
      @page {
        size: A4 portrait;
        margin: 0 !important;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 210mm !important;
        background: #ffffff !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .cert-overlay-sheet {
        margin: 0 !important;
        box-shadow: none !important;
        border: none !important;
        background: transparent !important;
        page-break-after: always;
        break-after: page;
      }
      .cert-overlay-sheet:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .cert-overlay-bg,
      .cert-overlay-grid-guide {
        display: none !important;
        visibility: hidden !important;
        opacity: 0 !important;
      }
      .cert-overlay-field {
        outline: none !important;
        border: none !important;
        background: transparent !important;
        color: #000000 !important;
      }
    }`
    : '';
  return `
    .cert-overlay-sheet {
      position: relative;
      width: 210mm;
      height: 297mm;
      background: #ffffff;
      overflow: hidden;
      direction: rtl;
      font-family: "Cairo", "Amiri", "Traditional Arabic", "Tahoma", sans-serif;
      color: #0f172a;
      box-sizing: border-box;
      user-select: none;
    }
    .cert-overlay-bg {
      position: absolute;
      inset: 0;
      width: 210mm;
      height: 297mm;
      object-fit: fill;
      pointer-events: none;
      z-index: 1;
    }
    .cert-overlay-grid-guide {
      position: absolute;
      inset: 0;
      z-index: 2;
      pointer-events: none;
      background-image:
        linear-gradient(to right, rgba(37, 99, 235, 0.14) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(37, 99, 235, 0.14) 1px, transparent 1px);
      background-size: 10mm 10mm;
    }
    .cert-overlay-field {
      position: absolute;
      z-index: 5;
      line-height: 1.25;
      white-space: nowrap;
      overflow: hidden;
      color: #0b1120;
      box-sizing: border-box;
      padding: 0 0.2mm;
      font-variant-numeric: tabular-nums;
      transition: background 0.12s ease, outline-color 0.12s ease;
    }
    .cert-overlay-sheet.is-interactive .cert-overlay-field {
      cursor: move;
      border-radius: 1mm;
      outline: 1px dashed rgba(37, 99, 235, 0.45);
      background: rgba(255, 255, 255, 0.35);
    }
    .cert-overlay-sheet.is-interactive .cert-overlay-field:hover {
      outline: 1.5px solid #2563eb;
      background: rgba(219, 234, 254, 0.55);
      z-index: 10;
    }
    .cert-overlay-sheet.is-interactive .cert-overlay-field.is-selected {
      outline: 2px solid #dc2626;
      background: rgba(254, 226, 226, 0.6);
      z-index: 12;
    }
    .cert-overlay-calibration-mark {
      position: absolute;
      z-index: 6;
      pointer-events: none;
      font-size: 8pt;
      color: #dc2626;
      font-weight: 700;
    }
    ${printBlock}
  `;
}

export function renderCertificatePageHtml(opts: {
  evaluated: EvaluatedCertificate;
  coords: CertOverlayCoordsConfig;
  face: CertFace;
  bgImageSrc?: string;
  bgOpacity?: number;
  showGrid?: boolean;
  interactive?: boolean;
  selectedFieldKey?: string | null;
  testCalibrationMode?: boolean;
}): string {
  const {
    evaluated,
    coords,
    face,
    bgImageSrc,
    bgOpacity = 0.85,
    showGrid = false,
    interactive = false,
    selectedFieldKey = null,
    testCalibrationMode = false,
  } = opts;

  const fieldsList = face === 'cover' ? coords.coverFields : coords.innerFields;

  const fieldsHtml = fieldsList
    .map((f) => {
      const pos = resolveFieldPosition(f, coords.globalOffset);
      const val = testCalibrationMode ? `[${f.label}]` : (evaluated.fieldValues[f.key] ?? '');
      const isSelected = interactive && selectedFieldKey === f.key;
      return `<div
        class="cert-overlay-field ${isSelected ? 'is-selected' : ''}"
        data-field-key="${escapeHtml(f.key)}"
        data-field-kind="single"
        title="${escapeHtml(f.label)} (${pos.top}mm, ${pos.left}mm)"
        style="top: ${pos.top}mm; left: ${pos.left}mm; width: ${pos.width}mm; font-size: ${f.fontSize}pt; text-align: ${f.align}; font-weight: ${f.bold ? '700' : '500'};"
      >${escapeHtml(val)}</div>`;
    })
    .join('');

  let gradeCellsHtml = '';
  if (face === 'inner') {
    gradeCellsHtml = coords.gradeTable.subjects
      .map((sub, rIdx) => {
        const evalRow = evaluated.rows.find((r) => r.key === sub.key);
        return coords.gradeTable.columns
          .map((col) => {
            const pos = resolveGradeCellPosition(coords.gradeTable, rIdx, col, coords.globalOffset);
            const cellKey = `grade:${col.key}:${rIdx}`;
            const rawVal = testCalibrationMode
              ? '99'
              : evalRow
                ? evalRow[col.key]
                : '';
            const isSelected = interactive && selectedFieldKey === `col:${col.key}`;
            return `<div
              class="cert-overlay-field ${isSelected ? 'is-selected' : ''}"
              data-field-key="col:${escapeHtml(col.key)}"
              data-cell-key="${escapeHtml(cellKey)}"
              data-field-kind="grade-col"
              title="${escapeHtml(sub.name)} · ${escapeHtml(col.label)} (${pos.top}mm, ${pos.left}mm)"
              style="top: ${pos.top}mm; left: ${pos.left}mm; width: ${pos.width}mm; font-size: ${coords.gradeTable.fontSize}pt; text-align: center; font-weight: 700;"
            >${escapeHtml(rawVal)}</div>`;
          })
          .join('');
      })
      .join('');
  }

  const testMarksHtml = testCalibrationMode
    ? `
      <div class="cert-overlay-calibration-mark" style="top: ${roundMm(8 + coords.globalOffset.y)}mm; left: ${roundMm(10 + coords.globalOffset.x)}mm; border-top: 1.5px solid #000; border-left: 1.5px solid #000; padding: 1mm 2mm; color: #000;">
        + نقطة مرجعية (10mm, 8mm) | الإزاحة: X=${coords.globalOffset.x}mm, Y=${coords.globalOffset.y}mm
      </div>
      <div class="cert-overlay-calibration-mark" style="top: ${roundMm(282 + coords.globalOffset.y)}mm; left: ${roundMm(130 + coords.globalOffset.x)}mm; border-bottom: 1.5px solid #000; border-right: 1.5px solid #000; padding: 1mm 2mm; color: #000;">
        نهاية الورقة A4 (210×297mm) +
      </div>
    `
    : '';

  return `
    <div
      class="cert-overlay-sheet ${interactive ? 'is-interactive' : ''}"
      data-cert-face="${face}"
      data-student-id="${escapeHtml(evaluated.student.id)}"
    >
      ${
        bgImageSrc
          ? `<img src="${escapeHtml(bgImageSrc)}" alt="نموذج الشهادة الرسمي الفارغ" class="cert-overlay-bg" style="opacity: ${bgOpacity};" />`
          : ''
      }
      ${showGrid ? '<div class="cert-overlay-grid-guide"></div>' : ''}
      ${fieldsHtml}
      ${gradeCellsHtml}
      ${testMarksHtml}
    </div>
  `;
}

export function renderCertificateBatchHtml(opts: {
  students: CertStudentInput[];
  coords: CertOverlayCoordsConfig;
  face: CertFace;
  bgImageSrc?: string;
  bgOpacity?: number;
  showGrid?: boolean;
}): string {
  return opts.students
    .map((st) => {
      const evaluated = evaluateCertificateStudent(st, opts.coords.gradeTable.subjects);
      return renderCertificatePageHtml({
        evaluated,
        coords: opts.coords,
        face: opts.face,
        bgImageSrc: opts.bgImageSrc,
        bgOpacity: opts.bgOpacity,
        showGrid: opts.showGrid,
        interactive: false,
      });
    })
    .join('');
}

export function buildStandaloneOverlayHtml(opts: {
  students: CertStudentInput[];
  coords: CertOverlayCoordsConfig;
  face: CertFace;
  title?: string;
  testCalibrationMode?: boolean;
}): string {
  const styles = buildCertOverlayPrintStyles();
  const pages = opts.testCalibrationMode
    ? renderCertificatePageHtml({
        evaluated: evaluateCertificateStudent(opts.students[0], opts.coords.gradeTable.subjects),
        coords: opts.coords,
        face: opts.face,
        testCalibrationMode: true,
      })
    : renderCertificateBatchHtml({
        students: opts.students,
        coords: opts.coords,
        face: opts.face,
      });

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(opts.title || 'طباعة شهادة التلميذ بالإحداثيات المطلقة')}</title>
  <style>${styles}</style>
</head>
<body>
  ${pages}
</body>
</html>`;
}
