import { escapeHtml } from './logic';
import type { GradeClassRecord, StudentRecord, SubjectRecord } from './types';

export type AnnualPaperMode = 'auto' | 'A4' | 'A3';
export type AnnualGroupKey = 'boys_pass' | 'girls_pass' | 'boys_fail' | 'girls_fail';
export type AnnualScoreInput = number | 'غ' | '';

export interface AnnualSubjectConfig {
  key: string;
  name: string;
  includeInTotal: boolean;
}

export interface SubjectTermScores {
  m1: AnnualScoreInput; // المحصلة الأولى (20)
  mid: AnnualScoreInput; // نصف العام (30)
  m2: AnnualScoreInput; // المحصلة الثانية (20)
  fin: AnnualScoreInput; // آخر العام (30)
}

export interface PreviousCertInfo {
  gov: string;
  district: string;
  school: string;
  year: string;
}

export interface AnnualStudentEntry {
  id: string;
  seatNo: number | string;
  fullName: string;
  gender: 'ذكر' | 'أنثى';
  scores: Record<string, SubjectTermScores>;
  prevCert1: PreviousCertInfo;
  prevCert2: PreviousCertInfo;
  notes?: string;
}

export interface AnnualLogoSlot {
  enabled: boolean;
  customDataUrl: string | null;
  kind: 'emblem' | 'ministry' | 'school';
}

export interface AnnualSignatory {
  title: string;
  name: string;
}

export interface AnnualSheetConfig {
  governorate: string;
  district: string;
  schoolName: string;
  stageName: string;
  gradeLabel: string;
  gradeNum: number;
  sectionLetter: string;
  hijriYear: string;
  gregorianYear: string;
  startSheetNumber: number;
  paperMode: AnnualPaperMode;
  showPrevCerts: boolean;
  showNotes: boolean;
  showGroupDividers: boolean;
  directorName: string;
  prep: {
    writer: string;
    dictator: string;
    reviewer: string;
  };
  logos: {
    right: AnnualLogoSlot;
    center: AnnualLogoSlot;
    left: AnnualLogoSlot;
  };
  signatories: AnnualSignatory[];
}

export interface EvaluatedSubjectCell {
  key: string;
  m1: AnnualScoreInput;
  mid: AnnualScoreInput;
  m2: AnnualScoreInput;
  fin: AnnualScoreInput;
  total: number | 'غ';
  isFail: boolean;
  includeInTotal: boolean;
}

export interface EvaluatedAnnualStudent {
  student: AnnualStudentEntry;
  subjectCells: Record<string, EvaluatedSubjectCell>;
  grandTotal: number;
  maxTotal: number;
  averagePct: number;
  result: 'ناجح' | 'راسب' | 'غائب';
  groupKey: AnnualGroupKey;
}

export interface AutoDensityProfile {
  paperSize: 'A4' | 'A3';
  densityMode: 'normal' | 'compact' | 'expanded-a3' | 'ultra-compact-a4';
  modeLabel: string;
  fontSizePt: number;
  headerFontPt: number;
  verticalHeaderFontPt: number;
  verticalHeadHeightPx: number;
  cellPadV: number;
  cellPadH: number;
  pageMarginMm: number;
  nameColMinPct: number;
  seatColPct: number;
}

export type PaginatedSheetRow =
  | {
      kind: 'divider';
      groupKey: AnnualGroupKey;
      label: string;
      continued: boolean;
      countInGroup: number;
    }
  | {
      kind: 'student';
      rowNumber: number;
      data: EvaluatedAnnualStudent;
    };

export interface PaginatedAnnualPage {
  pageIndex: number;
  totalPages: number;
  sheetNumber: number;
  rows: PaginatedSheetRow[];
  studentsOnPageCount: number;
  stats: {
    pass: number;
    fail: number;
    absent: number;
    total: number;
  };
}

export const GROUP_LABELS: Record<AnnualGroupKey, string> = {
  boys_pass: 'أولاً: الذكور الناجحون',
  girls_pass: 'ثانياً: الإناث الناجحات',
  boys_fail: 'ثالثاً: الذكور الراسبون والغائبون',
  girls_fail: 'رابعاً: الإناث الراسبات والغائبات',
};

export const GROUP_ORDER: AnnualGroupKey[] = ['boys_pass', 'girls_pass', 'boys_fail', 'girls_fail'];

export const ALL_13_SUBJECT_POOL: AnnualSubjectConfig[] = [
  { key: 'quran', name: 'القرآن الكريم', includeInTotal: true },
  { key: 'islamic', name: 'التربية الإسلامية', includeInTotal: true },
  { key: 'arabic', name: 'اللغة العربية', includeInTotal: true },
  { key: 'english', name: 'اللغة الإنجليزية', includeInTotal: true },
  { key: 'math', name: 'الرياضيات', includeInTotal: true },
  { key: 'science', name: 'العلوم', includeInTotal: true },
  { key: 'history', name: 'التاريخ', includeInTotal: true },
  { key: 'geography', name: 'الجغرافيا', includeInTotal: true },
  { key: 'national', name: 'التربية الوطنية', includeInTotal: true },
  { key: 'behavior', name: 'السلوك والمواظبة', includeInTotal: false },
  { key: 'computer', name: 'الحاسوب', includeInTotal: true },
  { key: 'art', name: 'التربية الفنية', includeInTotal: false },
  { key: 'civic', name: 'التربية الاجتماعية', includeInTotal: true },
];

export function getDefaultAnnualConfig(): AnnualSheetConfig {
  return {
    governorate: 'أمانة العاصمة',
    district: 'السبعين',
    schoolName: 'مدرسة النهضة النموذجية الأساسية الثانوية',
    stageName: 'الأساسية',
    gradeLabel: 'الثامن الأساسي',
    gradeNum: 8,
    sectionLetter: 'أ',
    hijriYear: '1447هـ / 1448هـ',
    gregorianYear: '2026م / 2027م',
    startSheetNumber: 1,
    paperMode: 'auto',
    showPrevCerts: true,
    showNotes: true,
    showGroupDividers: true,
    directorName: 'أ. عبدالكريم يحيى المنتصر',
    prep: {
      writer: 'أ. طارق محمد السريحي',
      dictator: 'أ. فهد عبدالله الإرياني',
      reviewer: 'أ. صادق علي الحيمي',
    },
    logos: {
      right: { enabled: true, customDataUrl: null, kind: 'emblem' },
      center: { enabled: true, customDataUrl: null, kind: 'ministry' },
      left: { enabled: true, customDataUrl: null, kind: 'school' },
    },
    signatories: [
      { title: 'مدير المدرسة', name: 'أ. عبدالكريم المنتصر' },
      { title: 'ر.ق. الاختبارات', name: 'أ. صادق الحيمي' },
      { title: 'مدير التربية بالمديرية', name: 'أ. خالد الشامي' },
      { title: 'مدير إدارة الاختبارات', name: 'أ. نبيل الجند' },
      { title: 'رئيس شعبة المناهج والتوجيه', name: 'أ. منصور الأكوع' },
      { title: 'يعتمد مدير عام مكتب التربية', name: 'أ. عبدالقادر المهدي' },
    ],
  };
}

const GRADE_NAMES_MAP: Record<number, string> = {
  1: 'الأول الأساسي',
  2: 'الثاني الأساسي',
  3: 'الثالث الأساسي',
  4: 'الرابع الأساسي',
  5: 'الخامس الأساسي',
  6: 'السادس الأساسي',
  7: 'السابع الأساسي',
  8: 'الثامن الأساسي',
  9: 'التاسع الأساسي',
  10: 'الأول الثانوي',
  11: 'الثاني الثانوي',
  12: 'الثالث الثانوي',
};

export function getPreviousCertLabels(gradeNum: number): { prev1Label: string; prev2Label: string } {
  const g1 = Math.max(1, gradeNum - 2);
  const g2 = Math.max(1, gradeNum - 1);
  if (gradeNum <= 1) {
    return {
      prev1Label: 'مكان وتاريخ الحصول على شهادة التمهيدي',
      prev2Label: 'مكان وتاريخ الحصول على شهادة القيد الأول',
    };
  }
  if (gradeNum === 2) {
    return {
      prev1Label: 'مكان وتاريخ الحصول على شهادة التمهيدي',
      prev2Label: `مكان وتاريخ الحصول على شهادة الصف ${GRADE_NAMES_MAP[1]}`,
    };
  }
  return {
    prev1Label: `مكان وتاريخ الحصول على شهادة الصف ${GRADE_NAMES_MAP[g1] || g1}`,
    prev2Label: `مكان وتاريخ الحصول على شهادة الصف ${GRADE_NAMES_MAP[g2] || g2}`,
  };
}

function toScoreNum(val: AnnualScoreInput): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  return 0;
}

export function computeSubjectRowTotal(score: SubjectTermScores | undefined): { total: number | 'غ'; absentCount: number } {
  if (!score) return { total: 0, absentCount: 0 };
  const parts: AnnualScoreInput[] = [score.m1, score.mid, score.m2, score.fin];
  const absentCount = parts.filter((p) => p === 'غ').length;
  const bothFinalsAbsent = score.mid === 'غ' && score.fin === 'غ';
  if (absentCount >= 3 || bothFinalsAbsent) {
    return { total: 'غ', absentCount };
  }
  const sum = toScoreNum(score.m1) + toScoreNum(score.mid) + toScoreNum(score.m2) + toScoreNum(score.fin);
  return { total: Math.round(sum * 10) / 10, absentCount };
}

export function evaluateAnnualStudent(
  student: AnnualStudentEntry,
  subjects: AnnualSubjectConfig[]
): EvaluatedAnnualStudent {
  const subjectCells: Record<string, EvaluatedSubjectCell> = {};
  let grandTotal = 0;
  let maxTotal = 0;
  let absentSubjects = 0;
  let failedIncludedSubjects = 0;

  for (const sub of subjects) {
    const sc = student.scores[sub.key] || { m1: '', mid: '', m2: '', fin: '' };
    const { total } = computeSubjectRowTotal(sc);
    const isFail = total === 'غ' || total < 50;
    subjectCells[sub.key] = {
      key: sub.key,
      m1: sc.m1,
      mid: sc.mid,
      m2: sc.m2,
      fin: sc.fin,
      total,
      isFail,
      includeInTotal: sub.includeInTotal,
    };

    if (sub.includeInTotal) {
      maxTotal += 100;
      if (total === 'غ') {
        absentSubjects++;
      } else {
        grandTotal += total;
        if (total < 50) failedIncludedSubjects++;
      }
    }
  }

  const includedCount = subjects.filter((s) => s.includeInTotal).length;
  const averagePct = maxTotal > 0 ? Math.round((grandTotal / maxTotal) * 1000) / 10 : 0;

  let result: EvaluatedAnnualStudent['result'] = 'ناجح';
  if (includedCount > 0 && absentSubjects >= Math.max(2, Math.ceil(includedCount * 0.4))) {
    result = 'غائب';
  } else if (absentSubjects > 0 || failedIncludedSubjects > 0 || averagePct < 50) {
    result = 'راسب';
  }

  const groupKey: AnnualGroupKey =
    student.gender === 'ذكر'
      ? result === 'ناجح'
        ? 'boys_pass'
        : 'boys_fail'
      : result === 'ناجح'
        ? 'girls_pass'
        : 'girls_fail';

  return {
    student,
    subjectCells,
    grandTotal: Math.round(grandTotal * 10) / 10,
    maxTotal,
    averagePct,
    result,
    groupKey,
  };
}

export function computeAutoDensityProfile(
  subjectCount: number,
  paperOverride: AnnualPaperMode,
  showPrevCerts: boolean
): AutoDensityProfile {
  const safeCount = Math.max(1, subjectCount);
  const autoSize: 'A4' | 'A3' = safeCount >= 11 ? 'A3' : 'A4';
  const paperSize: 'A4' | 'A3' = paperOverride === 'auto' ? autoSize : paperOverride;

  if (paperSize === 'A3') {
    const denseA3 = safeCount >= 12 && showPrevCerts;
    return {
      paperSize: 'A3',
      densityMode: 'expanded-a3',
      modeLabel: `A3 أفقي موسّع (${safeCount} مواد · خط ${denseA3 ? '7.5' : '8'}pt)`,
      fontSizePt: denseA3 ? 7.5 : 8,
      headerFontPt: denseA3 ? 7 : 7.5,
      verticalHeaderFontPt: denseA3 ? 6.5 : 7,
      verticalHeadHeightPx: denseA3 ? 68 : 74,
      cellPadV: denseA3 ? 2.5 : 3,
      cellPadH: denseA3 ? 2 : 3,
      pageMarginMm: 5,
      nameColMinPct: 15.2,
      seatColPct: 3.1,
    };
  }

  if (safeCount <= 8) {
    return {
      paperSize: 'A4',
      densityMode: 'normal',
      modeLabel: `A4 أفقي قياسي (${safeCount} مواد · خط 8.5pt)`,
      fontSizePt: 8.5,
      headerFontPt: 7.4,
      verticalHeaderFontPt: 6.9,
      verticalHeadHeightPx: 74,
      cellPadV: 3,
      cellPadH: 2,
      pageMarginMm: 6,
      nameColMinPct: 15.2,
      seatColPct: 3.3,
    };
  }

  if (safeCount <= 10) {
    return {
      paperSize: 'A4',
      densityMode: 'compact',
      modeLabel: `A4 أفقي مضغوط (${safeCount} مواد · خط 7pt)`,
      fontSizePt: 7,
      headerFontPt: 6.4,
      verticalHeaderFontPt: 6,
      verticalHeadHeightPx: 64,
      cellPadV: 2,
      cellPadH: 1.5,
      pageMarginMm: 4,
      nameColMinPct: 15.1,
      seatColPct: 3.1,
    };
  }

  // Manual A4 forced with 11-13 subjects
  return {
    paperSize: 'A4',
    densityMode: 'ultra-compact-a4',
    modeLabel: `A4 أفقي فائق الضغط (${safeCount} مواد · خط 6pt)`,
    fontSizePt: 6,
    headerFontPt: 5.5,
    verticalHeaderFontPt: 5.2,
    verticalHeadHeightPx: 58,
    cellPadV: 1.5,
    cellPadH: 1,
    pageMarginMm: 3,
    nameColMinPct: 15.2,
    seatColPct: 3.3,
  };
}

export function paginateAnnualStudents(
  evaluated: EvaluatedAnnualStudent[],
  useGroupDividers: boolean,
  maxPerPage = 20,
  startSheetNumber = 1
): PaginatedAnnualPage[] {
  const limit = Math.max(1, maxPerPage);

  if (evaluated.length === 0) {
    return [
      {
        pageIndex: 0,
        totalPages: 1,
        sheetNumber: startSheetNumber,
        rows: [],
        studentsOnPageCount: 0,
        stats: { pass: 0, fail: 0, absent: 0, total: 0 },
      },
    ];
  }

  const orderedStream: Array<{ groupKey: AnnualGroupKey; countInGroup: number; item: EvaluatedAnnualStudent }> = [];
  if (useGroupDividers) {
    for (const gKey of GROUP_ORDER) {
      const bucket = evaluated.filter((e) => e.groupKey === gKey);
      for (const item of bucket) {
        orderedStream.push({ groupKey: gKey, countInGroup: bucket.length, item });
      }
    }
  } else {
    for (const item of evaluated) {
      orderedStream.push({ groupKey: item.groupKey, countInGroup: evaluated.length, item });
    }
  }

  const pages: PaginatedAnnualPage[] = [];
  let currentRows: PaginatedSheetRow[] = [];
  let currentCount = 0;
  let lastGroupOnPage: AnnualGroupKey | null = null;
  const startedGroups = new Set<AnnualGroupKey>();

  const flushPage = () => {
    const studentItems = currentRows.filter((r): r is Extract<PaginatedSheetRow, { kind: 'student' }> => r.kind === 'student');
    const pass = studentItems.filter((r) => r.data.result === 'ناجح').length;
    const fail = studentItems.filter((r) => r.data.result === 'راسب').length;
    const absent = studentItems.filter((r) => r.data.result === 'غائب').length;
    pages.push({
      pageIndex: pages.length,
      totalPages: 0,
      sheetNumber: startSheetNumber + pages.length,
      rows: currentRows,
      studentsOnPageCount: studentItems.length,
      stats: {
        pass,
        fail,
        absent,
        total: studentItems.length,
      },
    });
    currentRows = [];
    currentCount = 0;
    lastGroupOnPage = null;
  };

  orderedStream.forEach((entry, globalIdx) => {
    if (currentCount >= limit) {
      flushPage();
    }

    if (useGroupDividers && lastGroupOnPage !== entry.groupKey) {
      const continued = startedGroups.has(entry.groupKey);
      startedGroups.add(entry.groupKey);
      currentRows.push({
        kind: 'divider',
        groupKey: entry.groupKey,
        label: GROUP_LABELS[entry.groupKey],
        continued,
        countInGroup: entry.countInGroup,
      });
      lastGroupOnPage = entry.groupKey;
    }

    currentRows.push({
      kind: 'student',
      rowNumber: globalIdx + 1,
      data: entry.item,
    });
    currentCount++;
  });

  if (currentRows.length > 0) {
    flushPage();
  }

  for (const p of pages) {
    p.totalPages = pages.length;
  }

  return pages;
}

export function createMock25x10Dataset(subjectCount = 10): {
  subjects: AnnualSubjectConfig[];
  students: AnnualStudentEntry[];
} {
  const clampedCount = Math.max(5, Math.min(13, subjectCount));
  const subjects = ALL_13_SUBJECT_POOL.slice(0, clampedCount).map((s) => ({ ...s }));

  const boysPassNames = [
    'محمد علي صالح الحميري',
    'عبدالله يحيى أحمد السقاف',
    'أحمد حسين قاسم الأصبحي',
    'خالد عبدالرحمن غالب المخلافي',
    'ياسر محمد ناصر الشرجبي',
    'طارق سعيد عبده الحداد',
    'عمر عبدالعزيز حمود الوصابي',
    'زكريا يحيى محسن الشهاري',
    'حمزة صالح مقبل البعداني',
    'أسامة علي ثابت العولقي',
    'معاذ ناصر هادي المقطري',
  ];

  const girlsPassNames = [
    'أروى محمد عبدالله الإرياني',
    'بلقيس يحيى صالح العنسي',
    'سبأ أحمد علي المؤيد',
    'سمية حسين ناصر الخولاني',
    'فاطمة عبدالرحمن سعيد الدبعي',
    'عائشة قاسم غالب الصنعاني',
    'مريم عبدالعزيز حمود العديني',
    'هند طارق محسن الكينعي',
    'رقية صالح عبده الآنسي',
    'سارة خالد يحيى السريحي',
  ];

  const boysFailNames = [
    'فارس منصور ناجي العماري',
    'وائل حمود مسعد الحوثي',
  ];

  const girlsFailNames = [
    'ندى صادق مثنى الرياشي',
    'شيماء نعمان سنان الزبيدي',
  ];

  const govDistricts: Array<[string, string, string]> = [
    ['أمانة العاصمة', 'السبعين', 'مدرسة النهضة'],
    ['أمانة العاصمة', 'معين', 'مدرسة الفاروق'],
    ['تعز', 'القاهرة', 'مدرسة سبأ'],
    ['إب', 'الظهار', 'مدرسة النصر'],
    ['عدن', 'خور مكسر', 'مدرسة الجلاء'],
  ];

  const makePassingScores = (seed: number): Record<string, SubjectTermScores> => {
    const map: Record<string, SubjectTermScores> = {};
    ALL_13_SUBJECT_POOL.forEach((sub, idx) => {
      const m1 = 14 + ((seed * 3 + idx * 2) % 7); // 14..20
      const mid = 21 + ((seed * 5 + idx * 3) % 10); // 21..30
      const m2 = 15 + ((seed * 2 + idx * 4) % 6); // 15..20
      const fin = 22 + ((seed * 4 + idx * 5) % 9); // 22..30
      map[sub.key] = { m1, mid, m2, fin };
    });
    return map;
  };

  const makeFailScores = (seed: number, isAbsent: boolean): Record<string, SubjectTermScores> => {
    const map: Record<string, SubjectTermScores> = {};
    ALL_13_SUBJECT_POOL.forEach((sub, idx) => {
      if (isAbsent) {
        if (idx < 6) {
          map[sub.key] = { m1: 11 + (idx % 5), mid: 'غ', m2: 10 + (idx % 4), fin: 'غ' };
        } else {
          map[sub.key] = { m1: 'غ', mid: 'غ', m2: 'غ', fin: 'غ' };
        }
      } else {
        const weak = idx === 2 || idx === 4 || idx === 5;
        map[sub.key] = weak
          ? { m1: 7 + (seed % 3), mid: 9 + (idx % 4), m2: 8, fin: 10 + (seed % 5) }
          : { m1: 13 + (idx % 5), mid: 18 + (idx % 6), m2: 14, fin: 19 + (idx % 6) };
      }
    });
    return map;
  };

  const students: AnnualStudentEntry[] = [];
  let seat = 1001;

  const pushStudent = (
    fullName: string,
    gender: 'ذكر' | 'أنثى',
    scores: Record<string, SubjectTermScores>,
    notes: string
  ) => {
    const idx = students.length;
    const [gov, district, school] = govDistricts[idx % govDistricts.length];
    students.push({
      id: `MOCK-${seat}`,
      seatNo: seat,
      fullName,
      gender,
      scores,
      prevCert1: { gov, district, school, year: '2024' },
      prevCert2: { gov, district, school, year: '2025' },
      notes,
    });
    seat++;
  };

  boysPassNames.forEach((name, i) => pushStudent(name, 'ذكر', makePassingScores(i + 1), i === 0 ? 'الأول على الشعبة' : ''));
  girlsPassNames.forEach((name, i) => pushStudent(name, 'أنثى', makePassingScores(i + 15), i === 0 ? 'الأولى على الشعبة' : ''));
  pushStudent(boysFailNames[0], 'ذكر', makeFailScores(1, false), 'مكمل دور ثانٍ');
  pushStudent(boysFailNames[1], 'ذكر', makeFailScores(2, true), 'منقطع عن الاختبار');
  pushStudent(girlsFailNames[0], 'أنثى', makeFailScores(3, false), 'مكملة في مادتين');
  pushStudent(girlsFailNames[1], 'أنثى', makeFailScores(4, true), 'غائبة بعذر رسمي');

  return { subjects, students };
}

export function buildLiveDatasetFromStore(params: {
  students: StudentRecord[];
  subjects: SubjectRecord[];
  gradeClasses: GradeClassRecord[];
  selectedClassCode: string;
  getCourseworkTotal: (studentId: string) => number;
  getFinalScore: (studentId: string) => number | 'غ' | 'ع' | null;
  gradebookRows?: Array<{
    studentId: string;
    scores: Record<string, Record<string, number | string | undefined>>;
  }>;
  academicYearLabel?: string;
}): {
  subjects: AnnualSubjectConfig[];
  students: AnnualStudentEntry[];
  gradeNum: number;
  gradeLabel: string;
  stageName: string;
  sectionLetter: string;
} {
  const cls =
    params.gradeClasses.find((c) => c.code === params.selectedClassCode) || params.gradeClasses[0];
  const gradeCode = cls?.code || 'all';
  const gradeNum = cls?.gradeNum || 8;
  const stageName = cls?.stage === 'ثانوي' ? 'الثانوية' : 'الأساسية';
  const sectionParts = (cls?.code || '').split('-');
  const sectionLetter = sectionParts[1]?.trim() || 'أ';

  const filteredSubs = params.subjects.filter((sub) => gradeCode === 'all' || sub.gradeCodes.includes(gradeCode));
  const annualSubs: AnnualSubjectConfig[] = (filteredSubs.length > 0 ? filteredSubs : params.subjects)
    .slice(0, 13)
    .map((sub) => ({
      key: sub.key,
      name: sub.name,
      includeInTotal: !sub.name.includes('سلوك') && !sub.name.includes('نشاط'),
    }));

  const yearMatch = (params.academicYearLabel || '').match(/(20\d{2})/);
  const baseYear = yearMatch ? Number(yearMatch[1]) : 2026;
  const prev1Year = String(baseYear - 2);
  const prev2Year = String(baseYear - 1);

  const gbByStudent = new Map(
    (params.gradebookRows || []).map((r) => [r.studentId, r.scores || {}])
  );

  const activeStudents = params.students.filter(
    (st) => st.status !== 'منقول' && st.status !== 'مستبعد' && (!cls || st.grade === cls.code)
  );

  const numOrZero = (v: number | string | undefined): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const annualStudents: AnnualStudentEntry[] = activeStudents.map((st, sIdx) => {
    const baseFin = params.getFinalScore(st.id); // out of 60 or غ/ع or null when unrecorded
    const isAbsent = baseFin === 'غ';
    const hasFin = typeof baseFin === 'number';
    const finMid = hasFin ? Math.max(0, Math.min(30, Math.round((baseFin / 60) * 30))) : '';
    const stuScores = gbByStudent.get(st.id) || {};

    const scores: Record<string, SubjectTermScores> = {};
    annualSubs.forEach((sub) => {
      const sc = stuScores[sub.key];
      const hasGb = Boolean(sc && Object.keys(sc).length > 0);
      const m1Val = hasGb
        ? Math.max(
            0,
            Math.min(
              20,
              Math.round(
                ((numOrZero(sc.written === 'غ' ? 0 : sc.written) +
                  numOrZero(sc.oral) +
                  numOrZero(sc.homework) +
                  numOrZero(sc.discipline)) /
                  40) *
                  20
              )
            )
          )
        : '';

      if (isAbsent) {
        scores[sub.key] = { m1: m1Val, mid: 'غ', m2: '', fin: 'غ' };
      } else {
        scores[sub.key] = { m1: m1Val, mid: finMid, m2: '', fin: '' };
      }
    });

    return {
      id: st.id,
      seatNo: st.seat || 2001 + sIdx,
      fullName: st.name,
      gender: st.gender,
      scores,
      prevCert1: {
        gov: st.address?.governorate || 'أمانة العاصمة',
        district: st.address?.district || 'السبعين',
        school: st.previousSchool || 'المدرسة نفسها',
        year: prev1Year,
      },
      prevCert2: {
        gov: st.address?.governorate || 'أمانة العاصمة',
        district: st.address?.district || 'السبعين',
        school: st.previousSchool || 'المدرسة نفسها',
        year: prev2Year,
      },
      notes: st.status === 'معيد' ? 'معيد' : st.status === 'وافد' ? 'وافد' : '',
    };
  });

  return {
    subjects: annualSubs.length >= 5 ? annualSubs : ALL_13_SUBJECT_POOL.slice(0, 8),
    students: annualStudents,
    gradeNum,
    gradeLabel: cls?.label || GRADE_NAMES_MAP[gradeNum] || 'الثامن الأساسي',
    stageName,
    sectionLetter,
  };
}

function defaultLogoSvg(kind: AnnualLogoSlot['kind']): string {
  if (kind === 'emblem') {
    return `
      <svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true">
        <circle cx="32" cy="32" r="29" fill="#fef3c7" stroke="#b45309" stroke-width="2.2"/>
        <path d="M18 42 L32 16 L46 42 Z" fill="none" stroke="#92400e" stroke-width="2.2"/>
        <rect x="24" y="34" width="16" height="5" rx="1" fill="#dc2626"/>
        <rect x="24" y="39" width="16" height="4" fill="#ffffff"/>
        <rect x="24" y="43" width="16" height="4" fill="#0f172a"/>
        <text x="32" y="29" text-anchor="middle" font-size="9" font-weight="800" fill="#78350f">اليمن</text>
      </svg>
    `;
  }
  if (kind === 'ministry') {
    return `
      <svg viewBox="0 0 64 64" width="42" height="42" aria-hidden="true">
        <rect x="6" y="6" width="52" height="52" rx="12" fill="#eff6ff" stroke="#1d4ed8" stroke-width="2.2"/>
        <path d="M18 40 C24 35, 30 35, 32 42 C34 35, 40 35, 46 40 V24 C40 20, 34 21, 32 26 C30 21, 24 20, 18 24 Z" fill="#dbeafe" stroke="#1d4ed8" stroke-width="2"/>
        <circle cx="32" cy="17" r="3" fill="#1d4ed8"/>
      </svg>
    `;
  }
  return `
    <svg viewBox="0 0 64 64" width="42" height="42" aria-hidden="true">
      <polygon points="32,6 56,20 56,48 32,58 8,48 8,20" fill="#f0fdf4" stroke="#047857" stroke-width="2.2"/>
      <text x="32" y="36" text-anchor="middle" font-size="13" font-weight="800" fill="#065f46">المدرسة</text>
    </svg>
  `;
}

function renderLogoHtml(slot: AnnualLogoSlot, alt: string): string {
  if (!slot.enabled) return '';
  if (slot.customDataUrl) {
    return `<div class="ys-logo-box"><img src="${escapeHtml(slot.customDataUrl)}" alt="${escapeHtml(alt)}" /></div>`;
  }
  return `<div class="ys-logo-box">${defaultLogoSvg(slot.kind)}</div>`;
}

export function computeColumnWidthsPct(
  density: AutoDensityProfile,
  subjectCount: number,
  showPrevCerts: boolean,
  showNotes: boolean
): {
  seatPct: number;
  namePct: number;
  subCellPct: number;
  totalPct: number;
  avgPct: number;
  resPct: number;
  certPlacePct: number;
  certYearPct: number;
  notesPct: number;
} {
  const seatPct = density.seatColPct;
  const namePct = density.nameColMinPct;

  // Fixed safe minimum percentages so numbers like "100%", "86.5%", "2024", "راسب" never clip at any font size
  const totalPct = density.paperSize === 'A3' ? 2.7 : density.densityMode === 'normal' ? 3.5 : 3.2;
  const avgPct = density.paperSize === 'A3' ? 2.6 : density.densityMode === 'normal' ? 3.8 : 3.3;
  const resPct = density.paperSize === 'A3' ? 2.5 : density.densityMode === 'normal' ? 3.3 : 3.1;
  const notesPct = showNotes ? (density.paperSize === 'A3' ? 3.6 : 4.2) : 0;

  const certPlacePct = showPrevCerts ? (density.paperSize === 'A3' ? 1.85 : density.densityMode === 'normal' ? 2.3 : 2.1) : 0;
  const certYearPct = showPrevCerts ? (density.paperSize === 'A3' ? 1.75 : density.densityMode === 'normal' ? 2.5 : 2.25) : 0;
  const totalCertsPct = showPrevCerts ? certPlacePct * 6 + certYearPct * 2 : 0;

  const reservedPct = seatPct + namePct + totalPct + avgPct + resPct + notesPct + totalCertsPct;
  const remainingForSubjects = Math.max(30, 100 - reservedPct);
  const subCellPct = remainingForSubjects / (subjectCount * 5);

  return {
    seatPct,
    namePct,
    subCellPct,
    totalPct,
    avgPct,
    resPct,
    certPlacePct,
    certYearPct,
    notesPct,
  };
}

export function buildAnnualSheetStyles(density: AutoDensityProfile): string {
  const pageDims =
    density.paperSize === 'A3'
      ? { minW: '410mm', minH: '285mm' }
      : { minW: '289mm', minH: '200mm' };

  return `
    .yemeni-sheets-print-root {
      direction: rtl;
      font-family: 'IBM Plex Sans Arabic', 'Tahoma', 'Arial', sans-serif;
      color: #0f172a;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }

    .ys-sheet-page {
      background: #ffffff;
      color: #0f172a;
      width: ${pageDims.minW};
      min-height: ${pageDims.minH};
      margin: 0 auto;
      padding: ${density.pageMarginMm}mm;
      border: 1px solid #94a3b8;
      border-radius: 4px;
      box-shadow: 0 6px 24px rgba(15, 23, 42, 0.1);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 6px;
      box-sizing: border-box;
      page-break-after: always;
      break-after: page;
    }

    .ys-sheet-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }

    /* Official 3-Zone Header */
    .ys-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 5px;
    }

    .ys-hdr-side {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1 1 0;
    }

    .ys-hdr-right {
      justify-content: flex-start;
      text-align: right;
    }

    .ys-hdr-center {
      flex: 1.35 1 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 2px;
    }

    .ys-hdr-left {
      justify-content: flex-end;
      text-align: center;
    }

    .ys-logo-box {
      width: 44px;
      height: 44px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      overflow: hidden;
      border-radius: 6px;
    }

    .ys-logo-box img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }

    .ys-gov-lines {
      font-size: ${Math.max(7.2, density.fontSizePt + 0.3)}pt;
      font-weight: 700;
      line-height: 1.35;
    }

    .ys-school-line {
      color: #1e3a8a;
      font-weight: 800;
    }

    .ys-bismillah {
      font-size: ${Math.max(7.5, density.fontSizePt + 0.5)}pt;
      font-weight: 700;
    }

    .ys-main-title {
      font-size: ${Math.max(9.2, density.fontSizePt + 2.1)}pt;
      font-weight: 800;
      color: #0f172a;
      line-height: 1.25;
    }

    .ys-sub-title {
      font-size: ${Math.max(7.5, density.fontSizePt + 0.6)}pt;
      font-weight: 700;
      color: #1e293b;
    }

    .ys-meta-boxes {
      display: flex;
      gap: 6px;
      align-items: stretch;
    }

    .ys-meta-box {
      border: 1.5px solid #0f172a;
      border-radius: 4px;
      min-width: 58px;
      overflow: hidden;
      text-align: center;
      background: #ffffff;
    }

    .ys-meta-box-lbl {
      background: #e2e8f0;
      border-bottom: 1px solid #0f172a;
      font-size: ${Math.max(6.5, density.fontSizePt - 0.5)}pt;
      font-weight: 800;
      padding: 2px 6px;
    }

    .ys-meta-box-val {
      font-size: ${Math.max(9, density.fontSizePt + 2)}pt;
      font-weight: 800;
      padding: 3px 6px;
      font-variant-numeric: tabular-nums;
    }

    /* Official Dynamic Grid Table */
    .ys-table-wrap {
      width: 100%;
      flex: 1 1 auto;
    }

    .ys-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: ${density.fontSizePt}pt;
      line-height: 1.18;
      border: 1.5px solid #0f172a;
    }

    .ys-table th,
    .ys-table td {
      border: 1px solid #334155;
      padding: ${density.cellPadV}px 1px;
      text-align: center;
      vertical-align: middle;
      font-variant-numeric: tabular-nums;
      overflow: hidden;
    }

    .ys-table thead th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 800;
      font-size: ${density.headerFontPt}pt;
      line-height: 1.15;
    }

    .ys-table thead tr.ys-hdr-r1 th {
      background: #e2e8f0;
      border-bottom: 1px solid #0f172a;
      padding: 3px 2px;
    }

    .ys-table thead tr.ys-hdr-r2 th {
      background: #f1f5f9;
      font-size: ${Math.max(5.5, density.headerFontPt - 0.5)}pt;
    }

    .ys-table th.ys-v-hdr-sm {
      height: 28px;
      padding: 2px 0;
    }

    .ys-table th.ys-v-hdr-sm > span {
      writing-mode: vertical-rl;
      transform: rotate(180deg);
      display: inline-block;
      white-space: nowrap;
      line-height: 1;
      font-weight: 800;
    }

    .ys-table th.ys-v-hdr {
      height: ${density.verticalHeadHeightPx}px;
      padding: 3px 0;
      background: #f8fafc;
      font-size: ${density.verticalHeaderFontPt}pt;
    }

    .ys-table th.ys-v-hdr > span {
      writing-mode: vertical-rl;
      transform: rotate(180deg);
      display: inline-block;
      white-space: nowrap;
      line-height: 1.08;
      font-weight: 700;
    }

    .ys-table td.ys-cert-cell {
      font-size: ${Math.max(5.2, density.fontSizePt - 1.5)}pt;
      line-height: 1.08;
      padding: 2px 1px;
      overflow-wrap: break-word;
      word-break: normal;
    }

    .ys-table td.ys-cert-year {
      font-size: ${Math.max(5.4, density.fontSizePt - 1.1)}pt;
      white-space: nowrap;
      padding: 2px 0;
    }

    .ys-table td.ys-avg-cell {
      font-size: ${Math.max(5.8, density.fontSizePt - 0.8)}pt;
      white-space: nowrap;
      font-weight: 700;
    }

    .ys-table td.ys-score-cell {
      font-size: ${Math.max(5.6, density.fontSizePt - 0.4)}pt;
    }

    .ys-table td.ys-notes-cell {
      font-size: ${Math.max(5.6, density.fontSizePt - 0.9)}pt;
      line-height: 1.12;
      padding: 2px 2px;
    }

    .ys-table th.ys-excluded-sub {
      background: #fef3c7 !important;
      color: #78350f;
    }

    .ys-table td.ys-name-cell {
      text-align: right;
      font-weight: 700;
      padding-right: 4px;
      padding-left: 3px;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .ys-table td.ys-sub-total-cell {
      background: #f8fafc;
      font-weight: 800;
    }

    .ys-table td.ys-fail-val {
      color: #b91c1c;
      font-weight: 800;
      text-decoration: underline;
    }

    .ys-table td.ys-absent-val {
      color: #b45309;
      font-weight: 800;
      background: #fffbeb;
    }

    .ys-table td.ys-grand-cell {
      background: #eff6ff;
      font-weight: 800;
    }

    .ys-table td.ys-res-pass {
      color: #065f46;
      font-weight: 800;
      background: #ecfdf5;
    }

    .ys-table td.ys-res-fail {
      color: #991b1b;
      font-weight: 800;
      background: #fef2f2;
    }

    .ys-table td.ys-res-absent {
      color: #92400e;
      font-weight: 800;
      background: #fffbeb;
    }

    .ys-table tr.ys-group-divider td {
      background: #dbeafe !important;
      color: #0f172a;
      font-weight: 800;
      text-align: right;
      padding: ${Math.max(2, density.cellPadV)}px 8px;
      font-size: ${Math.max(7, density.fontSizePt + 0.3)}pt;
      border-top: 1.5px solid #0f172a;
      border-bottom: 1.5px solid #0f172a;
    }

    .ys-table tr.ys-group-divider.fail-group td {
      background: #fee2e2 !important;
      color: #7f1d1d;
    }

    /* Official Footer */
    .ys-footer {
      border-top: 1.5px solid #0f172a;
      padding-top: 5px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .ys-footer-top {
      display: grid;
      grid-template-columns: minmax(0, 2.5fr) minmax(0, 1.05fr) minmax(0, 1.05fr);
      gap: 8px;
      align-items: stretch;
    }

    .ys-oath-box {
      border: 1px solid #475569;
      border-radius: 3px;
      padding: 4px 7px;
      font-size: ${Math.max(6.4, density.fontSizePt - 0.5)}pt;
      line-height: 1.38;
      font-weight: 600;
      text-align: justify;
      background: #f8fafc;
    }

    .ys-stats-table {
      width: 100%;
      height: 100%;
      border-collapse: collapse;
      font-size: ${Math.max(6.5, density.fontSizePt - 0.4)}pt;
    }

    .ys-stats-table th,
    .ys-stats-table td {
      border: 1px solid #334155;
      padding: 2px 4px;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }

    .ys-stats-table th {
      background: #e2e8f0;
      font-weight: 800;
    }

    .ys-prep-box {
      border: 1px solid #334155;
      border-radius: 3px;
      padding: 3px 6px;
      display: flex;
      flex-direction: column;
      justify-content: space-around;
      font-size: ${Math.max(6.5, density.fontSizePt - 0.4)}pt;
      font-weight: 700;
      background: #ffffff;
    }

    .ys-prep-row {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      border-bottom: 1px dotted #cbd5e1;
      padding-bottom: 1px;
    }

    .ys-prep-row:last-child {
      border-bottom: none;
      padding-bottom: 0;
    }

    .ys-signatures {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 6px;
      border-top: 1px dashed #64748b;
      padding-top: 4px;
    }

    .ys-sig-col {
      text-align: center;
      font-size: ${Math.max(6.3, density.fontSizePt - 0.5)}pt;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .ys-sig-title {
      font-weight: 800;
      color: #0f172a;
    }

    .ys-sig-name {
      font-weight: 600;
      color: #334155;
      min-height: 12px;
    }

    .ys-sig-line {
      color: #64748b;
      margin-top: 2px;
    }
  `;
}

export function renderAnnualSheetsHtml(
  config: AnnualSheetConfig,
  subjects: AnnualSubjectConfig[],
  students: AnnualStudentEntry[],
  maxPerPage = 20
): {
  html: string;
  density: AutoDensityProfile;
  pages: PaginatedAnnualPage[];
  maxTotal: number;
  totalColsCount: number;
} {
  const evaluated = students.map((st) => evaluateAnnualStudent(st, subjects));
  const pages = paginateAnnualStudents(
    evaluated,
    config.showGroupDividers,
    maxPerPage,
    config.startSheetNumber
  );
  const density = computeAutoDensityProfile(subjects.length, config.paperMode, config.showPrevCerts);
  const widths = computeColumnWidthsPct(density, subjects.length, config.showPrevCerts, config.showNotes);
  const { prev1Label, prev2Label } = getPreviousCertLabels(config.gradeNum);

  const includedCount = subjects.filter((s) => s.includeInTotal).length;
  const maxTotal = includedCount * 100;
  const totalColsCount =
    2 +
    subjects.length * 5 +
    3 +
    (config.showPrevCerts ? 8 : 0) +
    (config.showNotes ? 1 : 0);

  const colgroupHtml = `
    <colgroup>
      <col style="width: ${widths.seatPct.toFixed(2)}%;" />
      <col style="width: ${widths.namePct.toFixed(2)}%;" />
      ${subjects
        .map(
          () =>
            `<col style="width: ${widths.subCellPct.toFixed(2)}%;" />`.repeat(5)
        )
        .join('')}
      <col style="width: ${widths.totalPct.toFixed(2)}%;" />
      <col style="width: ${widths.avgPct.toFixed(2)}%;" />
      <col style="width: ${widths.resPct.toFixed(2)}%;" />
      ${
        config.showPrevCerts
          ? (
              `<col style="width: ${widths.certPlacePct.toFixed(2)}%;" />`.repeat(3) +
              `<col style="width: ${widths.certYearPct.toFixed(2)}%;" />`
            ).repeat(2)
          : ''
      }
      ${config.showNotes ? `<col style="width: ${widths.notesPct.toFixed(2)}%;" />` : ''}
    </colgroup>
  `;

  const theadHtml = `
    <thead>
      <tr class="ys-hdr-r1">
        <th rowspan="3">رقم<br/>الجلوس</th>
        <th rowspan="3">اسم الطالب من واقع شهادة الميلاد</th>
        ${subjects
          .map(
            (sub) => `
          <th colspan="5" class="${sub.includeInTotal ? '' : 'ys-excluded-sub'}" title="${sub.includeInTotal ? 'تدخل في المجموع الكلي' : 'مادة مرصودة ولا تدخل في المجموع الكلي'}">
            ${escapeHtml(sub.name)}${sub.includeInTotal ? '' : ' *'}
          </th>
        `
          )
          .join('')}
        <th rowspan="3">المجموع<br/>الكلي<br/>(${maxTotal})</th>
        <th rowspan="3">المعدل<br/>%</th>
        <th rowspan="3">النتيجة<br/>النهائية</th>
        ${
          config.showPrevCerts
            ? `
          <th colspan="4">${escapeHtml(prev1Label)}</th>
          <th colspan="4">${escapeHtml(prev2Label)}</th>
        `
            : ''
        }
        ${config.showNotes ? '<th rowspan="3">ملاحظات</th>' : ''}
      </tr>
      <tr class="ys-hdr-r2">
        ${subjects
          .map(
            () => `
          <th colspan="2">الفصل الأول</th>
          <th colspan="2">الفصل الثاني</th>
          <th class="ys-v-hdr-sm"><span>المجموع</span></th>
        `
          )
          .join('')}
        ${
          config.showPrevCerts
            ? `
          <th colspan="4">بيانات الشهادة الأولى</th>
          <th colspan="4">بيانات الشهادة الثانية</th>
        `
            : ''
        }
      </tr>
      <tr class="ys-hdr-r3">
        ${subjects
          .map(
            () => `
          <th class="ys-v-hdr"><span>المحصلة الأولى (20)</span></th>
          <th class="ys-v-hdr"><span>نصف العام (30)</span></th>
          <th class="ys-v-hdr"><span>المحصلة الثانية (20)</span></th>
          <th class="ys-v-hdr"><span>آخر العام (30)</span></th>
          <th class="ys-v-hdr"><span>المجموع (100)</span></th>
        `
          )
          .join('')}
        ${
          config.showPrevCerts
            ? `
          <th class="ys-v-hdr"><span>المحافظة</span></th>
          <th class="ys-v-hdr"><span>المديرية</span></th>
          <th class="ys-v-hdr"><span>المدرسة</span></th>
          <th class="ys-v-hdr"><span>العام</span></th>
          <th class="ys-v-hdr"><span>المحافظة</span></th>
          <th class="ys-v-hdr"><span>المديرية</span></th>
          <th class="ys-v-hdr"><span>المدرسة</span></th>
          <th class="ys-v-hdr"><span>العام</span></th>
        `
            : ''
        }
      </tr>
    </thead>
  `;

  const directorText = config.directorName.trim() || '........................';

  const pagesHtml = pages
    .map((page) => {
      const tbodyHtml =
        page.rows.length > 0
          ? page.rows
              .map((row) => {
                if (row.kind === 'divider') {
                  const isFailGrp = row.groupKey === 'boys_fail' || row.groupKey === 'girls_fail';
                  return `
                    <tr class="ys-group-divider ${isFailGrp ? 'fail-group' : ''}">
                      <td colspan="${totalColsCount}">
                        ${escapeHtml(row.label)}${row.continued ? ' (تابع)' : ''} — إجمالي المجموعة: ${row.countInGroup}
                      </td>
                    </tr>
                  `;
                }

                const ev = row.data;
                const st = ev.student;
                const resClass =
                  ev.result === 'ناجح' ? 'ys-res-pass' : ev.result === 'غائب' ? 'ys-res-absent' : 'ys-res-fail';

                return `
                  <tr>
                    <td>${escapeHtml(st.seatNo)}</td>
                    <td class="ys-name-cell">${escapeHtml(st.fullName)}</td>
                    ${subjects
                      .map((sub) => {
                        const cell = ev.subjectCells[sub.key];
                        const totalClass =
                          cell.total === 'غ'
                            ? 'ys-absent-val'
                            : cell.isFail
                              ? 'ys-fail-val'
                              : '';
                        return `
                          <td class="ys-score-cell ${cell.m1 === 'غ' ? 'ys-absent-val' : ''}">${escapeHtml(cell.m1 === '' ? '—' : cell.m1)}</td>
                          <td class="ys-score-cell ${cell.mid === 'غ' ? 'ys-absent-val' : ''}">${escapeHtml(cell.mid === '' ? '—' : cell.mid)}</td>
                          <td class="ys-score-cell ${cell.m2 === 'غ' ? 'ys-absent-val' : ''}">${escapeHtml(cell.m2 === '' ? '—' : cell.m2)}</td>
                          <td class="ys-score-cell ${cell.fin === 'غ' ? 'ys-absent-val' : ''}">${escapeHtml(cell.fin === '' ? '—' : cell.fin)}</td>
                          <td class="ys-score-cell ys-sub-total-cell ${totalClass}">${escapeHtml(cell.total)}</td>
                        `;
                      })
                      .join('')}
                    <td class="ys-grand-cell">${ev.grandTotal}</td>
                    <td class="ys-avg-cell">${ev.averagePct}%</td>
                    <td class="${resClass}">${escapeHtml(ev.result)}</td>
                    ${
                      config.showPrevCerts
                        ? `
                      <td class="ys-cert-cell">${escapeHtml(st.prevCert1.gov)}</td>
                      <td class="ys-cert-cell">${escapeHtml(st.prevCert1.district)}</td>
                      <td class="ys-cert-cell">${escapeHtml(st.prevCert1.school)}</td>
                      <td class="ys-cert-year">${escapeHtml(st.prevCert1.year)}</td>
                      <td class="ys-cert-cell">${escapeHtml(st.prevCert2.gov)}</td>
                      <td class="ys-cert-cell">${escapeHtml(st.prevCert2.district)}</td>
                      <td class="ys-cert-cell">${escapeHtml(st.prevCert2.school)}</td>
                      <td class="ys-cert-year">${escapeHtml(st.prevCert2.year)}</td>
                    `
                        : ''
                    }
                    ${config.showNotes ? `<td class="ys-notes-cell">${escapeHtml(st.notes || '')}</td>` : ''}
                  </tr>
                `;
              })
              .join('')
          : `<tr><td colspan="${totalColsCount}" style="padding: 18px;">لا توجد بيانات طلاب لعرضها في هذا الكشف</td></tr>`;

      return `
        <article class="ys-sheet-page" data-sheet-page="${page.pageIndex + 1}" data-paper="${density.paperSize}">
          <header class="ys-header">
            <div class="ys-hdr-side ys-hdr-right">
              ${renderLogoHtml(config.logos.right, 'شعار الجمهورية')}
              <div class="ys-gov-lines">
                <div>الجمهورية اليمنية</div>
                <div>وزارة التربية والتعليم</div>
                <div>مكتب التربية والتعليم بمحافظة: ${escapeHtml(config.governorate)}</div>
                <div>مكتب التربية والتعليم بمديرية: ${escapeHtml(config.district)}</div>
                <div class="ys-school-line">اسم المدرسة: ${escapeHtml(config.schoolName)}</div>
              </div>
            </div>

            <div class="ys-hdr-center">
              ${renderLogoHtml(config.logos.center, 'شعار الوزارة')}
              <div class="ys-bismillah">بسم الله الرحمن الرحيم</div>
              <div class="ys-main-title">كشف رصد درجات أعمال السنة لاختبارات النقل المدرسية للمرحلة ${escapeHtml(config.stageName)}</div>
              <div class="ys-sub-title">
                للصف ${escapeHtml(config.gradeLabel)} للعام الدراسي ${escapeHtml(config.hijriYear)} الموافق ${escapeHtml(config.gregorianYear)}
              </div>
            </div>

            <div class="ys-hdr-side ys-hdr-left">
              <div class="ys-meta-boxes">
                <div class="ys-meta-box">
                  <div class="ys-meta-box-lbl">الشعبة</div>
                  <div class="ys-meta-box-val">${escapeHtml(config.sectionLetter)}</div>
                </div>
                <div class="ys-meta-box">
                  <div class="ys-meta-box-lbl">رقم الكشف</div>
                  <div class="ys-meta-box-val" data-sheet-no="${page.sheetNumber}">${page.sheetNumber}</div>
                </div>
              </div>
              ${renderLogoHtml(config.logos.left, 'شعار المدرسة')}
            </div>
          </header>

          <div class="ys-table-wrap">
            <table class="ys-table">
              ${colgroupHtml}
              ${theadHtml}
              <tbody>
                ${tbodyHtml}
              </tbody>
            </table>
          </div>

          <footer class="ys-footer">
            <div class="ys-footer-top">
              <div class="ys-oath-box">
                أقر وأتعهد أنا <strong>${escapeHtml(directorText)}</strong> بصفتي مديراً للمدرسة أن جميع الأسماء والمعلومات والبيانات المدونة أعلاه هم جميعاً من طلاب المدرسة ومنتظمين في الدراسة في صفوفهم الدراسية بحسب ما تنص عليه اللوائح والأدلة المنظمة لعملية القيد والتسجيل وعلى مسئوليتي صحة ما ورد في هذا الكشف من معلومات وبيانات أعلاه.
              </div>

              <div>
                <table class="ys-stats-table" aria-label="إحصائية الصفحة الحالية">
                  <thead>
                    <tr>
                      <th colspan="4">إحصائية الصفحة (${page.pageIndex + 1} / ${page.totalPages})</th>
                    </tr>
                    <tr>
                      <th>ناجح</th>
                      <th>راسب</th>
                      <th>غائب</th>
                      <th>المجموع</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td data-page-stat="pass"><strong>${page.stats.pass}</strong></td>
                      <td data-page-stat="fail"><strong>${page.stats.fail}</strong></td>
                      <td data-page-stat="absent"><strong>${page.stats.absent}</strong></td>
                      <td data-page-stat="total"><strong>${page.stats.total}</strong></td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div class="ys-prep-box">
                <div class="ys-prep-row"><span>كتبه:</span><span>${escapeHtml(config.prep.writer || '................')}</span></div>
                <div class="ys-prep-row"><span>أملاه:</span><span>${escapeHtml(config.prep.dictator || '................')}</span></div>
                <div class="ys-prep-row"><span>راجعه:</span><span>${escapeHtml(config.prep.reviewer || '................')}</span></div>
              </div>
            </div>

            <div class="ys-signatures">
              ${config.signatories
                .slice(0, 6)
                .map(
                  (sig) => `
                <div class="ys-sig-col">
                  <div class="ys-sig-title">${escapeHtml(sig.title)}</div>
                  <div class="ys-sig-name">${escapeHtml(sig.name || '................')}</div>
                  <div class="ys-sig-line">التوقيع / ................</div>
                </div>
              `
                )
                .join('')}
            </div>
          </footer>
        </article>
      `;
    })
    .join('');

  return {
    html: `<div class="yemeni-sheets-print-root" data-paper-size="${density.paperSize}">${pagesHtml}</div>`,
    density,
    pages,
    maxTotal,
    totalColsCount,
  };
}

export function buildStandaloneAnnualHtmlDocument(
  config: AnnualSheetConfig,
  subjects: AnnualSubjectConfig[],
  students: AnnualStudentEntry[]
): string {
  const rendered = renderAnnualSheetsHtml(config, subjects, students, 20);
  const sheetStyles = buildAnnualSheetStyles(rendered.density);

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>كشف رصد درجات أعمال السنة - ${escapeHtml(config.gradeLabel)}</title>
  <style>
    @page {
      size: ${rendered.density.paperSize} landscape;
      margin: ${rendered.density.pageMarginMm}mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: #e2e8f0;
      font-family: 'IBM Plex Sans Arabic', 'Tahoma', 'Arial', sans-serif;
      direction: rtl;
    }
    .standalone-bar {
      max-width: 1120px;
      margin: 0 auto 14px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 10px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 13px;
    }
    .standalone-bar button {
      background: #1d4ed8;
      color: #ffffff;
      border: none;
      border-radius: 6px;
      padding: 8px 16px;
      font-family: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    @media print {
      body {
        padding: 0;
        background: #ffffff;
      }
      .standalone-bar {
        display: none !important;
      }
      .ys-sheet-page {
        border: none !important;
        box-shadow: none !important;
        margin: 0 !important;
        width: 100% !important;
        min-height: 100% !important;
      }
    }
    ${sheetStyles}
  </style>
</head>
<body>
  <div class="standalone-bar">
    <div>
      <strong>كشف رصد درجات أعمال السنة لاختبارات النقل المدرسية</strong>
      <span> · ${escapeHtml(rendered.density.modeLabel)} · ${rendered.pages.length} صفحات</span>
    </div>
    <button type="button" onclick="window.print()">طباعة رسمية / حفظ PDF</button>
  </div>
  ${rendered.html}
</body>
</html>`;
}
