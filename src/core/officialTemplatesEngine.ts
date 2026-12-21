import {
  CURRENCY_SYMBOLS,
  calcAccountSummary,
  calcAttendanceStats,
  collectMergedAttendanceForMonth,
  escapeHtml,
  extractSectionLetter,
  getSubjectsForGrade,
  normalizeArabic,
} from './logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  type PrintOrientation,
  type PrintPaperSize,
} from './printEngine';
import { formatArabicMonthLabel } from './reportsLogic';
import type { AppState } from './store';
import type { StudentRecord, SubjectRecord } from './types';

export type OfficialTemplateId =
  | 'half_year_control_sheet'
  | 'class_master_control_sheet'
  | 'half_year_student_card'
  | 'end_year_basic_card'
  | 'end_year_secondary_card'
  | 'final_statistics_report'
  | 'teacher_gradebook_sheet'
  | 'class_coursework_breakdown'
  | 'monthly_summaries_sheet'
  | 'daily_attendance_sheet'
  | 'textbooks_distribution_sheet'
  | 'student_archive_sheet'
  | 'community_contributions_sheet'
  | 'top_ten_students_report'
  | 'weekly_timetable_report'
  | 'exam_schedule_report'
  | 'exam_committee_roster'
  | 'proctors_distribution_sheet';

export type OfficialTemplateGroup = 'control' | 'coursework' | 'students' | 'exams';

export interface OfficialTemplateSpec {
  id: OfficialTemplateId;
  num: number;
  group: OfficialTemplateGroup;
  title: string;
  shortTitle: string;
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  pageSizeLimit: number | null;
  signatories: string[];
  description: string;
}

export const OFFICIAL_TEMPLATE_GROUPS: Array<{ id: OfficialTemplateGroup; label: string }> = [
  { id: 'control', label: 'الكنترول والنتائج والإحصاء (6)' },
  { id: 'coursework', label: 'أعمال السنة والرصد الشهري (3)' },
  { id: 'students', label: 'شؤون الطلاب والمتابعة والأوائل (5)' },
  { id: 'exams', label: 'الحصص والامتحانات واللجان (4)' },
];

export const OFFICIAL_TEMPLATE_SPECS: OfficialTemplateSpec[] = [
  // Group 1: Control, Results & Statistics (6)
  {
    id: 'half_year_control_sheet',
    num: 2,
    group: 'control',
    title: 'كشف رصد درجات نصف العام',
    shortTitle: 'رصد نصف العام',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: 25,
    signatories: ['الكنترول', 'مدير المدرسة', 'المختص', 'رئيس قسم الامتحانات بالمديرية', 'مدير التربية بالمديرية'],
    description: '25 طالباً في الصفحة · A4 أفقي · المحصلة الأولى (20) + نصف العام (30) + المجموع (50) لكل مادة',
  },
  {
    id: 'class_master_control_sheet',
    num: 3,
    group: 'control',
    title: 'كشف الصف التفصيلي والأوائل',
    shortTitle: 'الشيت العام والأوائل',
    paperSize: 'A3',
    orientation: 'landscape',
    pageSizeLimit: 30,
    signatories: ['رئيس الكنترول', 'وكيل المدرسة', 'مدير المدرسة', 'رئيس قسم الامتحانات'],
    description: '30 طالباً في الصفحة · A3 أفقي · تفصيل ف1 وف2 + جدولا الأوائل نصف وآخر العام (1 إلى 10)',
  },
  {
    id: 'half_year_student_card',
    num: 4,
    group: 'control',
    title: 'بطاقة إشعار نتيجة نصف العام الفردية',
    shortTitle: 'بطاقة نصف العام (3/ص)',
    paperSize: 'A4',
    orientation: 'portrait',
    pageSizeLimit: 3,
    signatories: ['مسؤول الحاسوب', 'رئيس الكنترول', 'مدير المدرسة'],
    description: '3 بطاقات متطابقة في الصفحة A4 عمودي تفصلها خطوط قص منقطة',
  },
  {
    id: 'end_year_basic_card',
    num: 5,
    group: 'control',
    title: 'بطاقة إشعار نتيجة آخر العام - المرحلة الأساسية',
    shortTitle: 'بطاقة أساسي (3/ص)',
    paperSize: 'A4',
    orientation: 'portrait',
    pageSizeLimit: 3,
    signatories: ['رئيس الكنترول', 'مدير المدرسة'],
    description: '3 بطاقات في الصفحة A4 عمودي · ف1 + ف2 + السنوي (100) · نمطا تذييل قابلان للاختيار',
  },
  {
    id: 'end_year_secondary_card',
    num: 6,
    group: 'control',
    title: 'بطاقة إشعار نتيجة آخر العام - المرحلة الثانوية',
    shortTitle: 'بطاقة ثانوي (3/ص)',
    paperSize: 'A4',
    orientation: 'portrait',
    pageSizeLimit: 3,
    signatories: ['رئيس الكنترول', 'مدير المدرسة'],
    description: '3 بطاقات في الصفحة A4 عمودي · توليد ديناميكي لمواد المسار العلمي أو الأدبي',
  },
  {
    id: 'final_statistics_report',
    num: 7,
    group: 'control',
    title: 'خلاصة الإحصائية الختامية',
    shortTitle: 'الإحصائية الختامية',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: null,
    signatories: ['مسؤول الإحصاء', 'رئيس الكنترول', 'مدير المدرسة'],
    description: 'A4 أفقي · رأس من مستويين (تقدم / حضر / غاب / نجح / رسب) + إجمالي عام مظلل',
  },

  // Group 2: Coursework & Monthly Gradebooks (3)
  {
    id: 'teacher_gradebook_sheet',
    num: 8,
    group: 'coursework',
    title: 'سجل درجات أعمال السنة - دفتر الأستاذ',
    shortTitle: 'دفتر الأستاذ (مادة)',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: 30,
    signatories: ['معلم المادة', 'مدير المدرسة'],
    description: '30 طالباً في الصفحة · A4 أفقي · 3 أشهر × (شفهي، مواظبة، واجبات، تحريري، مجموع، محصلة 20)',
  },
  {
    id: 'class_coursework_breakdown',
    num: 9,
    group: 'coursework',
    title: 'كشف درجات أعمال السنة التفصيلي للشعبة',
    shortTitle: 'أعمال السنة التفصيلي',
    paperSize: 'A3',
    orientation: 'landscape',
    pageSizeLimit: 30,
    signatories: ['معلم المادة', 'رئيس الكنترول', 'مدير المدرسة'],
    description: '30 طالباً في الصفحة · A3 أفقي · ف1 (محرم، صفر، ربيع الأول) + ف2 (جمادى1، جمادى2، رجب)',
  },
  {
    id: 'monthly_summaries_sheet',
    num: 10,
    group: 'coursework',
    title: 'سجل المحصلات الشهرية المجمّع',
    shortTitle: 'المحصلات المجمّع',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: 30,
    signatories: ['رائد / مربي الفصل', 'مدير المدرسة'],
    description: '30 طالباً في الصفحة · A4 أفقي · جميع المواد النشطة (ش1، ش2، ش3، المحصلة 20)',
  },

  // Group 3: Student Affairs, Tracking & Top Ten (5)
  {
    id: 'daily_attendance_sheet',
    num: 11,
    group: 'students',
    title: 'كشف الحضور والغياب اليومي',
    shortTitle: 'الغياب اليومي (1–31)',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: 30,
    signatories: ['مربي الصف', 'مدير المدرسة'],
    description: '30 طالباً في الصفحة · A4 أفقي · الأيام من 1 إلى 31 + حضور / غياب / إذن',
  },
  {
    id: 'textbooks_distribution_sheet',
    num: 12,
    group: 'students',
    title: 'كشف استلام الكتب المدرسية',
    shortTitle: 'توزيع الكتب',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: 30,
    signatories: ['أمين المخزن / المسؤول', 'مدير المدرسة'],
    description: '30 طالباً في الصفحة · A4 أفقي · أعمدة ديناميكية بأسماء الكتب (جديد / مستخدم / —)',
  },
  {
    id: 'student_archive_sheet',
    num: 13,
    group: 'students',
    title: 'سجل الأرشيف والوثائق الثبوتية',
    shortTitle: 'سجل الأرشيف',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: 30,
    signatories: ['مسؤول الأرشيف / السكرتير', 'مدير المدرسة'],
    description: '30 طالباً في الصفحة · A4 أفقي · الملف، الميلاد، الصحية، الشهادات السابقة ش1–ش6',
  },
  {
    id: 'community_contributions_sheet',
    num: 14,
    group: 'students',
    title: 'كشف المساهمة المجتمعية والذمم',
    shortTitle: 'المساهمات (60/ص)',
    paperSize: 'A4',
    orientation: 'portrait',
    pageSizeLimit: 60,
    signatories: ['أمين الصندوق / المختص', 'مدير المدرسة'],
    description: '60 طالباً في الصفحة · A4 عمودي · جدول مزدوج متجاور (30 يمين + 30 يسار)',
  },
  {
    id: 'top_ten_students_report',
    num: 15,
    group: 'students',
    title: 'كشف العشرة الأوائل الرسمي',
    shortTitle: 'العشرة الأوائل',
    paperSize: 'A4',
    orientation: 'portrait',
    pageSizeLimit: null,
    signatories: ['رئيس الكنترول', 'مدير المدرسة'],
    description: 'A4 عمودي · الترتيب مع إضافة كلمة «مكرر» تلقائياً عند تساوي الدرجات',
  },

  // Group 4: Timetables, Exams, Committees & Proctors (4)
  {
    id: 'weekly_timetable_report',
    num: 16,
    group: 'exams',
    title: 'الجدول المدرسي الأسبوعي',
    shortTitle: 'الجدول الأسبوعي',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: null,
    signatories: ['وكيل المدرسة', 'مدير المدرسة'],
    description: 'A4 أفقي · السبت إلى الخميس × 7 حصص (للشعبة أو للمعلم)',
  },
  {
    id: 'exam_schedule_report',
    num: 17,
    group: 'exams',
    title: 'جدول مواعيد الاختبارات',
    shortTitle: 'مواعيد الاختبارات',
    paperSize: 'A4',
    orientation: 'portrait',
    pageSizeLimit: null,
    signatories: ['رئيس الكنترول', 'مدير المدرسة'],
    description: 'A4 عمودي · م، اليوم، التاريخ، الفترة، المادة، من الساعة، إلى الساعة',
  },
  {
    id: 'exam_committee_roster',
    num: 18,
    group: 'exams',
    title: 'كشف توزيع الطلاب على اللجان - قائمة المناداة',
    shortTitle: 'مناداة اللجان (لكل قاعة)',
    paperSize: 'A4',
    orientation: 'portrait',
    pageSizeLimit: null,
    signatories: ['مراقب اللجنة', 'رئيس الكنترول', 'مدير المدرسة'],
    description: 'A4 عمودي · صفحة مستقلة لكل قاعة/لجنة مع خانة توقيع الطالب',
  },
  {
    id: 'proctors_distribution_sheet',
    num: 19,
    group: 'exams',
    title: 'جدول توزيع المراقبين على اللجان',
    shortTitle: 'توزيع المراقبين',
    paperSize: 'A4',
    orientation: 'landscape',
    pageSizeLimit: null,
    signatories: ['رئيس الكنترول', 'مدير المدرسة'],
    description: 'A4 أفقي · أعمدة ديناميكية لكل اللجان (المراقب الأساسي + الاحتياطي)',
  },
];

export interface OfficialTemplateRenderOptions {
  classCode?: string; // 'all' or specific code like '2/ث - أ'
  subjectKey?: string;
  termLabel?: string;
  shiftLabel?: string;
  monthLabel?: string;
  footerMode?: 'mode1' | 'mode2';
  secondaryTrack?: 'science' | 'literary';
  timetableMode?: 'class' | 'teacher';
  teacherId?: string;
  showSecret?: boolean;
  showSeal?: boolean;
  excludeIsolated?: boolean;
  genderFilter?: 'all' | 'boys' | 'girls';
  // Exact recipient selection & deterministic print ordering
  selectedStudentIds?: string[];
  sortBy?: 'default' | 'alpha' | 'seat' | 'total_desc';
  maxRecords?: number;
  // Full print layout controls
  paperSizeOverride?: PrintPaperSize;
  orientationOverride?: PrintOrientation;
  marginMm?: number;
  rowsPerPage?: number;
  cardsPerPage?: number;
  cardColumns?: 1 | 2;
  showCutLines?: boolean;
  splitColumns?: 1 | 2;
  fontScalePct?: number;
  rowPaddingPx?: number;
  showPageNumbers?: boolean;
  repeatHeaderOnPages?: boolean;
}

export interface EffectivePrintLayout {
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  marginMm: number;
  rowsPerPage: number;
  cardsPerPage: number;
  cardColumns: 1 | 2;
  showCutLines: boolean;
  splitColumns: 1 | 2;
  fontScalePct: number;
  rowPaddingPx: number;
  showPageNumbers: boolean;
  repeatHeaderOnPages: boolean;
}

export function isCardTemplateId(id: OfficialTemplateId): boolean {
  return (
    id === 'half_year_student_card' ||
    id === 'end_year_basic_card' ||
    id === 'end_year_secondary_card'
  );
}

export function resolveEffectivePrintSettings(
  spec: OfficialTemplateSpec,
  options: OfficialTemplateRenderOptions = {}
): EffectivePrintLayout {
  const defaultRows =
    spec.id === 'community_contributions_sheet'
      ? 30
      : spec.pageSizeLimit && !isCardTemplateId(spec.id)
        ? spec.pageSizeLimit
        : 30;
  return {
    paperSize: options.paperSizeOverride || spec.paperSize,
    orientation: options.orientationOverride || spec.orientation,
    marginMm: clamp(options.marginMm ?? (spec.paperSize === 'A3' ? 5 : 6), 0, 25),
    rowsPerPage: clamp(Math.round(options.rowsPerPage ?? defaultRows), 5, 80),
    cardsPerPage: clamp(Math.round(options.cardsPerPage ?? 3), 1, 6),
    cardColumns: options.cardColumns === 2 ? 2 : 1,
    showCutLines: options.showCutLines !== false,
    splitColumns: options.splitColumns === 1 ? 1 : 2,
    fontScalePct: clamp(Math.round(options.fontScalePct ?? 100), 70, 130),
    rowPaddingPx: clamp(Math.round(options.rowPaddingPx ?? 2), 1, 10),
    showPageNumbers: options.showPageNumbers !== false,
    repeatHeaderOnPages: options.repeatHeaderOnPages !== false,
  };
}

export interface RenderedOfficialTemplate {
  spec: OfficialTemplateSpec;
  title: string;
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  marginMm: number;
  effectiveLayout: EffectivePrintLayout;
  bodyHtml: string;
  extraCss: string;
  recordCount: number;
  pageCount: number;
  csvHeaders: string[];
  csvRows: Array<Array<string | number>>;
}

export function chunkPages<T>(items: T[], pageSize: number): T[][] {
  if (!items.length) return [[]];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += pageSize) {
    out.push(items.slice(i, i + pageSize));
  }
  return out;
}

export interface RankedEntry<T> {
  item: T;
  score: number;
  rank: number;
  rankLabel: string;
  isTie: boolean;
}

export function rankWithArabicTies<T>(items: T[], getScore: (item: T) => number): RankedEntry<T>[] {
  const scored = items
    .map((item) => ({ item, score: Math.round(getScore(item) * 100) / 100 }))
    .sort((a, b) => b.score - a.score);

  const counts = new Map<number, number>();
  for (const s of scored) {
    counts.set(s.score, (counts.get(s.score) || 0) + 1);
  }

  let currentRank = 0;
  let prevScore: number | null = null;
  return scored.map((entry, idx) => {
    if (prevScore === null || entry.score !== prevScore) {
      currentRank = idx + 1;
      prevScore = entry.score;
    }
    const isTie = (counts.get(entry.score) || 0) > 1;
    return {
      item: entry.item,
      score: entry.score,
      rank: currentRank,
      rankLabel: isTie ? `${currentRank} مكرر` : String(currentRank),
      isTie,
    };
  });
}

export function arabicGradeLabel(pct: number): string {
  if (pct >= 90) return 'ممتاز';
  if (pct >= 80) return 'جيد جداً';
  if (pct >= 65) return 'جيد';
  if (pct >= 50) return 'مقبول';
  return 'ضعيف / راسب';
}

export function encouragingPhrase(pct: number): string {
  if (pct >= 90) return 'ممتاز — تفوق باهر، واصل الإبداع';
  if (pct >= 80) return 'جيد جداً — أداء متميز، بارك الله فيك';
  if (pct >= 65) return 'جيد — مستوى طيّب، استمر في التقدم';
  if (pct >= 50) return 'مقبول — نجحت، يمكنك تحقيق الأفضل';
  return 'يحتاج متابعة ومراجعة مكثفة';
}

export interface SubjectTermBreakdown {
  subjectName: string;
  cw1: number; // out of 20
  exam1: number; // out of 30
  total1: number; // out of 50
  cw2: number; // out of 20
  exam2: number; // out of 30
  total2: number; // out of 50
  annual: number; // out of 100
  absent1: boolean;
  absent2: boolean;
  exemptFromTotal: boolean;
  passed1: boolean;
  passedAnnual: boolean;
  months1: Array<{ oral: number; disc: number; hw: number; written: number; total: number }>;
  months2: Array<{ oral: number; disc: number; hw: number; written: number; total: number }>;
}

export interface StudentFullEval {
  student: StudentRecord;
  subjects: SubjectTermBreakdown[];
  sumTerm1: number;
  maxTerm1: number;
  pctTerm1: number;
  passTerm1: boolean;
  sumTerm2: number;
  maxTerm2: number;
  sumAnnual: number;
  maxAnnual: number;
  pctAnnual: number;
  passAnnual: boolean;
  absentAny: boolean;
}

const SECONDARY_SCIENCE_SUBJECTS = [
  'القرآن الكريم',
  'التربية الإسلامية',
  'اللغة العربية',
  'اللغة الإنجليزية',
  'الرياضيات',
  'الفيزياء',
  'الكيمياء',
  'الأحياء',
  'السلوك',
];

const SECONDARY_LITERARY_SUBJECTS = [
  'القرآن الكريم',
  'التربية الإسلامية',
  'اللغة العربية',
  'اللغة الإنجليزية',
  'الرياضيات',
  'التاريخ',
  'الجغرافيا',
  'الفلسفة والمنطق',
  'السلوك',
];

function deterministicOffset(seed: string, mod: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % mod;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function numVal(v: unknown, fallback: number): number {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function resolveSubjectListForTemplate(
  state: AppState,
  classCode: string | undefined,
  secondaryTrack?: 'science' | 'literary'
): string[] {
  const gradeLevels = state.gradeLevels || [];
  const configs = state.gradeSubjectConfigs || [];
  const catalogByKey = new Map((state.subjectCatalog || []).map((x) => [x.key, x.name]));

  if (secondaryTrack && gradeLevels.length && configs.length) {
    const trackGrade = gradeLevels.find(
      (g) => g.isActive && g.track === secondaryTrack
    );
    if (trackGrade) {
      const names = configs
        .filter((c) => c.gradeLevelId === trackGrade.id && c.isActive)
        .map((c) => catalogByKey.get(c.subjectKey) || c.subjectKey)
        .filter(Boolean);
      if (names.length) return names;
    }
  }
  if (classCode && classCode !== 'all' && gradeLevels.length && configs.length) {
    const sec = (state.sections || []).find((x) => x.code === classCode);
    const gl = sec ? gradeLevels.find((g) => g.id === sec.gradeLevelId) : undefined;
    if (gl) {
      const names = configs
        .filter((c) => c.gradeLevelId === gl.id && c.isActive)
        .map((c) => catalogByKey.get(c.subjectKey) || c.subjectKey)
        .filter(Boolean);
      if (names.length) return names;
    }
  }
  if (secondaryTrack === 'science') return SECONDARY_SCIENCE_SUBJECTS;
  if (secondaryTrack === 'literary') return SECONDARY_LITERARY_SUBJECTS;
  if (classCode && classCode !== 'all') {
    const matched = getSubjectsForGrade(state.subjects, classCode).map((x) => x.name);
    if (matched.length) return matched;
  }
  const names = state.subjects.map((x) => x.name);
  return names.length ? names : ['القرآن الكريم', 'اللغة العربية', 'الرياضيات', 'الإنجليزي', 'الفيزياء'];
}

export function buildStudentFullEval(
  state: AppState,
  student: StudentRecord,
  subjectNames: string[]
): StudentFullEval {
  const gbRow = state.gradebookRows.find((r) => r.studentId === student.id);
  const ctlRow = state.controlRows.find((r) => r.studentId === student.id);
  const isCtlAbsent = ctlRow?.entry1 === 'غ' || ctlRow?.entry1 === 'ع';

  const sec = (state.sections || []).find((x) => x.code === student.grade);
  const glId = sec?.gradeLevelId;
  const cfgBySubKey = new Map(
    (state.gradeSubjectConfigs || [])
      .filter((c) => glId && c.gradeLevelId === glId)
      .map((c) => [c.subjectKey, c])
  );

  const emptyMonth = { oral: 0, disc: 0, hw: 0, written: 0, total: 0 };

  const subjects: SubjectTermBreakdown[] = subjectNames.map((name) => {
    const subObj: SubjectRecord | undefined = state.subjects.find(
      (s) => normalizeArabic(s.name) === normalizeArabic(name)
    );
    const catalogObj = (state.subjectCatalog || []).find(
      (s) => normalizeArabic(s.name) === normalizeArabic(name)
    );
    const key = subObj?.key || catalogObj?.key || name;
    const cfg = cfgBySubKey.get(key);
    const isBehavior = cfg ? !cfg.isCountedInTotal : name.includes('السلوك') || name.includes('(*)');
    const sc = gbRow?.scores[key];

    const absent1 = !isBehavior && (sc?.written === 'غ' || isCtlAbsent);
    const absent2 = !isBehavior && ctlRow?.entry2 === 'غ';

    const cwMax1 = cfg?.term1CourseworkMax ?? 20;
    const exMax1 = cfg?.term1ExamMax ?? 30;
    const cwMax2 = cfg?.term2CourseworkMax ?? 20;
    const exMax2 = cfg?.term2ExamMax ?? 30;
    const term1Max = cwMax1 + exMax1;
    const annualMax = term1Max + cwMax2 + exMax2;
    const passAnnual = cfg?.minPassingScore ?? Math.round(annualMax * 0.5);
    const pass1 = Math.round(passAnnual * (term1Max / Math.max(1, annualMax)));

    // Real Term 1 coursework from gradebookRows (0 when unrecorded — never fabricate grades)
    let cw1 = 0;
    let monthOral = 0;
    let monthDisc = 0;
    let monthHw = 0;
    let monthWritten = 0;
    if (sc && Object.keys(sc).length > 0) {
      const w = sc.written === 'غ' ? 0 : numVal(sc.written, 0);
      const o = numVal(sc.oral, 0);
      const hw = numVal(sc.homework, 0);
      const d = numVal(sc.discipline, 0);
      cw1 = clamp(Math.round(((w + o + hw + d) / 40) * cwMax1), 0, cwMax1);
      monthOral = o;
      monthDisc = d;
      monthHw = hw;
      monthWritten = w;
    }

    // Real Term 1 & Term 2 exam scores from controlRows when numeric
    const exam1 = absent1
      ? 0
      : ctlRow && typeof ctlRow.entry1 === 'number'
        ? clamp(Math.round((ctlRow.entry1 / 60) * exMax1), 0, exMax1)
        : 0;
    const total1 = cw1 + exam1;

    const cw2 = 0;
    const exam2 = absent2
      ? 0
      : ctlRow && typeof ctlRow.entry2 === 'number'
        ? clamp(Math.round((ctlRow.entry2 / 60) * exMax2), 0, exMax2)
        : 0;
    const total2 = cw2 + exam2;
    const annual = total1 + total2;

    const hasRealMonth = monthOral + monthDisc + monthHw + monthWritten > 0;
    const firstMonth = hasRealMonth
      ? {
          oral: monthOral,
          disc: monthDisc,
          hw: monthHw,
          written: monthWritten,
          total: monthOral + monthDisc + monthHw + monthWritten,
        }
      : { ...emptyMonth };

    return {
      subjectName: name,
      cw1,
      exam1,
      total1,
      cw2,
      exam2,
      total2,
      annual,
      absent1,
      absent2,
      exemptFromTotal: isBehavior,
      passed1: !absent1 && total1 >= pass1,
      passedAnnual: !absent1 && !absent2 && annual >= passAnnual,
      months1: [firstMonth, { ...emptyMonth }, { ...emptyMonth }],
      months2: [{ ...emptyMonth }, { ...emptyMonth }, { ...emptyMonth }],
    };
  });

  const counted = subjects.filter((s) => !s.exemptFromTotal);
  const sumTerm1 = counted.reduce((acc, s) => acc + s.total1, 0);
  const maxTerm1 = counted.length * 50;
  const pctTerm1 = maxTerm1 > 0 ? Math.round((sumTerm1 / maxTerm1) * 1000) / 10 : 0;
  const passTerm1 = counted.length > 0 && counted.every((s) => s.passed1);

  const sumTerm2 = counted.reduce((acc, s) => acc + s.total2, 0);
  const maxTerm2 = counted.length * 50;
  const sumAnnual = sumTerm1 + sumTerm2;
  const maxAnnual = maxTerm1 + maxTerm2;
  const pctAnnual = maxAnnual > 0 ? Math.round((sumAnnual / maxAnnual) * 1000) / 10 : 0;
  const passAnnual = counted.length > 0 && counted.every((s) => s.passedAnnual);
  const absentAny = counted.some((s) => s.absent1 || s.absent2);

  return {
    student,
    subjects,
    sumTerm1,
    maxTerm1,
    pctTerm1,
    passTerm1,
    sumTerm2,
    maxTerm2,
    sumAnnual,
    maxAnnual,
    pctAnnual,
    passAnnual,
    absentAny,
  };
}

export function listEligibleStudentsForTemplate(
  state: AppState,
  options: OfficialTemplateRenderOptions = {}
): StudentRecord[] {
  return state.students.filter((st) => {
    if (options.excludeIsolated !== false && (st.status === 'منقول' || st.status === 'مستبعد')) return false;
    if (options.classCode && options.classCode !== 'all' && st.grade !== options.classCode) return false;
    if (options.genderFilter === 'boys' && st.gender !== 'ذكر') return false;
    if (options.genderFilter === 'girls' && st.gender !== 'أنثى') return false;
    return true;
  });
}

function filterStudents(state: AppState, options: OfficialTemplateRenderOptions): StudentRecord[] {
  let list = listEligibleStudentsForTemplate(state, options);

  if (Array.isArray(options.selectedStudentIds)) {
    const idOrder = new Map<string, number>();
    options.selectedStudentIds.forEach((id, idx) => idOrder.set(id, idx));
    list = list.filter((st) => idOrder.has(st.id));
    if (!options.sortBy || options.sortBy === 'default') {
      list.sort((a, b) => (idOrder.get(a.id) ?? 0) - (idOrder.get(b.id) ?? 0));
    }
  }

  if (options.sortBy === 'alpha') {
    list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  } else if (options.sortBy === 'seat') {
    list = [...list].sort((a, b) => Number(a.seat || 999999) - Number(b.seat || 999999));
  } else if (options.sortBy === 'total_desc') {
    const scoreMap = new Map<string, number>();
    state.controlRows.forEach((r) => scoreMap.set(r.studentId, Number(r.entry1) || 0));
    list = [...list].sort((a, b) => (scoreMap.get(b.id) ?? -1) - (scoreMap.get(a.id) ?? -1));
  }

  if (typeof options.maxRecords === 'number' && options.maxRecords > 0) {
    list = list.slice(0, Math.floor(options.maxRecords));
  }

  return list;
}

function buildCompactCardHeader(state: AppState, titleText: string, subtitleText: string): string {
  const lh = state.letterhead;
  return `
    <div class="ot-card-head">
      <div class="ot-card-head-side">
        <div>${escapeHtml(lh.right1)}</div>
        <div>${escapeHtml(lh.right2)}</div>
        <div style="color:#1e40af;font-weight:800;">${escapeHtml(lh.school)}</div>
      </div>
      <div class="ot-card-head-center">
        <div class="ot-card-title">${escapeHtml(titleText)}</div>
        <div class="ot-card-sub">${escapeHtml(subtitleText)}</div>
      </div>
      <div class="ot-card-head-side" style="text-align:left;">
        <div>${escapeHtml(lh.left)}</div>
        <div class="tabular-nums">${escapeHtml(new Date().toLocaleDateString('ar-YE-u-nu-latn'))}</div>
      </div>
    </div>
  `;
}

function buildBaseTemplateCss(layout: EffectivePrintLayout): string {
  const scale = (layout.fontScalePct / 100).toFixed(2);
  const padY = layout.rowPaddingPx;
  const padX = Math.max(2, layout.rowPaddingPx + 1);
  return `
    .ot-page {
      background: #ffffff;
      color: #0f172a;
      padding: 8px 10px;
      font-family: "Cairo", "Tahoma", "Arial", sans-serif;
      direction: rtl;
      box-sizing: border-box;
      --ot-scale: ${scale};
    }
    .ot-cards-grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      align-items: start;
    }
    .ot-cards-grid-2 .ot-card {
      padding: 6px 7px;
      font-size: calc(0.6rem * var(--ot-scale, 1));
    }
    .ot-cards-grid-2 .ot-card-head {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 4px 8px;
      align-items: start;
      font-size: calc(0.54rem * var(--ot-scale, 1));
    }
    .ot-cards-grid-2 .ot-card-head-center {
      grid-column: 1 / -1;
      order: 3;
      border-top: 1px solid #cbd5e1;
      padding-top: 3px;
      margin-top: 1px;
    }
    .ot-cards-grid-2 .ot-card-title {
      font-size: calc(0.66rem * var(--ot-scale, 1));
    }
    .ot-cards-grid-2 .ot-student-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 3px 8px;
      font-size: calc(0.54rem * var(--ot-scale, 1));
    }
    .ot-cards-grid-2 .ot-summary-bar {
      flex-wrap: wrap;
      font-size: calc(0.54rem * var(--ot-scale, 1));
    }
    .ot-cards-grid-2 .ot-table {
      font-size: calc(0.5rem * var(--ot-scale, 1));
    }
    .ot-cards-grid-2 .ot-table th,
    .ot-cards-grid-2 .ot-table td {
      padding: ${Math.max(1, padY - 1)}px 3px;
    }
    .ot-cards-grid-2 .ot-card-note {
      font-size: calc(0.49rem * var(--ot-scale, 1));
    }
    .ot-cards-grid-2 .ot-card-sigs {
      font-size: calc(0.52rem * var(--ot-scale, 1));
    }
    .ot-page .pd-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 6px;
      margin-bottom: 8px;
      font-size: 0.66rem;
      font-weight: 700;
    }
    .ot-page .pd-title-box {
      text-align: center;
      background: #f1f5f9;
      border: 1px solid #94a3b8;
      border-radius: 5px;
      padding: 5px 10px;
      margin-bottom: 6px;
    }
    .ot-page .pd-title-box h2 {
      margin: 0;
      font-size: 0.86rem;
      color: #0f172a;
    }
    .ot-page .pd-subtitle {
      font-size: 0.64rem;
      color: #334155;
      margin-top: 2px;
    }
    .ot-page .pd-footer-sigs {
      display: flex;
      justify-content: space-around;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 12px;
      padding-top: 8px;
      border-top: 1px dashed #64748b;
      font-size: 0.64rem;
      font-weight: 700;
      text-align: center;
      break-inside: avoid;
    }
    .ot-page .pd-sig-line {
      margin-top: 14px;
      color: #64748b;
    }
    .ot-page-break {
      page-break-after: always;
      break-after: page;
    }
    .ot-page-break:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .ot-table {
      width: 100%;
      border-collapse: collapse;
      font-size: calc(0.66rem * var(--ot-scale, 1));
      margin-top: 6px;
    }
    .ot-table.compact { font-size: calc(0.54rem * var(--ot-scale, 1)); }
    .ot-table.ultra { font-size: calc(0.45rem * var(--ot-scale, 1)); }
    .ot-table th, .ot-table td {
      border: 1px solid #334155;
      padding: ${padY}px ${padX}px;
      text-align: center;
      vertical-align: middle;
    }
    .ot-table th {
      background: #e2e8f0;
      font-weight: 800;
      color: #0f172a;
    }
    .ot-table .name-col {
      text-align: right;
      white-space: nowrap;
      font-weight: 700;
    }
    .ot-table .sub-group { background: #dbeafe; }
    .ot-table .sub-group-2 { background: #fef3c7; }
    .ot-table .grand-row {
      background: #e0f2fe !important;
      font-weight: 800;
    }
    .ot-meta-strip {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      border: 1px solid #64748b;
      background: #f8fafc;
      border-radius: 4px;
      padding: 4px 10px;
      font-size: 0.7rem;
      font-weight: 700;
      margin-top: 4px;
    }
    .ot-card {
      border: 1.5px solid #0f172a;
      border-radius: 6px;
      padding: 7px 9px;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      gap: 4px;
      box-sizing: border-box;
      break-inside: avoid;
    }
    .ot-dashed-cut {
      border: none;
      border-top: 1.5px dashed #64748b;
      margin: 7px 0;
    }
    .ot-card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      border-bottom: 1.5px solid #0f172a;
      padding-bottom: 4px;
      font-size: 0.62rem;
      font-weight: 700;
    }
    .ot-card-head-center { text-align: center; flex: 1; }
    .ot-card-title { font-size: 0.76rem; font-weight: 800; color: #0f172a; }
    .ot-card-sub { font-size: 0.6rem; color: #334155; }
    .ot-student-bar {
      display: grid;
      grid-template-columns: 2fr 1fr 0.8fr 0.9fr 0.9fr;
      gap: 4px;
      border: 1px solid #94a3b8;
      background: #f1f5f9;
      padding: 3px 6px;
      font-size: 0.64rem;
      font-weight: 700;
      border-radius: 4px;
    }
    .ot-card-note {
      font-size: 0.56rem;
      color: #334155;
      background: #fefce8;
      border: 1px solid #fde047;
      padding: 2px 6px;
      border-radius: 3px;
    }
    .ot-summary-bar {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      background: #eff6ff;
      border: 1px solid #93c5fd;
      padding: 3px 8px;
      border-radius: 4px;
      font-size: 0.64rem;
      font-weight: 800;
    }
    .ot-card-sigs {
      display: flex;
      justify-content: space-around;
      padding-top: 6px;
      font-size: 0.62rem;
      font-weight: 700;
      text-align: center;
    }
    .ot-split-60 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: 6px;
    }
    .ot-top-pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-top: 10px;
    }
    .ot-tt-cell {
      padding: 6px 4px;
      min-height: 44px;
      font-size: 0.68rem;
      line-height: 1.4;
    }
    .ot-tt-sub { font-weight: 800; color: #0f172a; }
    .ot-tt-meta { font-size: 0.58rem; color: #475569; }
    .ot-pass { color: #15803d; font-weight: 800; }
    .ot-fail { color: #b91c1c; font-weight: 800; }
    .ot-page-num { font-size: 0.62rem; font-variant-numeric: tabular-nums; color: #475569; text-align: left; margin-top: 10px; padding-top: 4px; border-top: 1px dashed #e2e8f0; }
  `;
}

export function getOfficialTemplateSpec(id: OfficialTemplateId): OfficialTemplateSpec {
  return OFFICIAL_TEMPLATE_SPECS.find((t) => t.id === id) || OFFICIAL_TEMPLATE_SPECS[0];
}

export function buildOfficialTemplateDocument(
  state: AppState,
  templateId: OfficialTemplateId,
  options: OfficialTemplateRenderOptions = {}
): RenderedOfficialTemplate {
  const spec = getOfficialTemplateSpec(templateId);
  const layout = resolveEffectivePrintSettings(spec, options);
  const rowsLimit = layout.rowsPerPage;
  const cardsLimit = layout.cardsPerPage;
  const yearLabel = state.schoolCalendar.academicYearLabel || '2026 - 2027';
  const termLabel = options.termLabel || 'الفصل الدراسي الأول';
  const shiftLabel = options.shiftLabel || 'الصباحية';
  const monthLabel = options.monthLabel || formatArabicMonthLabel(state.selectedAttendanceDate);
  const showSecret = options.showSecret !== false;
  const showSeal = options.showSeal !== false;
  const shouldShowHeader = (pageIndex: number) => layout.repeatHeaderOnPages || pageIndex === 0;
  const pageFooterNum = (pageIndex: number, totalPages: number, detail?: string) =>
    layout.showPageNumbers
      ? `<div class="ot-page-num">صفحة ${pageIndex + 1} / ${totalPages}${detail ? ` · ${escapeHtml(detail)}` : ''}</div>`
      : '';
  const classScopeLabel =
    options.classCode && options.classCode !== 'all' ? options.classCode : 'جميع الصفوف والشعب';
  const sectionLetter =
    options.classCode && options.classCode !== 'all' ? extractSectionLetter(options.classCode) : 'الكل';

  const students = filterStudents(state, options);
  const subjectNames = resolveSubjectListForTemplate(
    state,
    options.classCode,
    templateId === 'end_year_secondary_card' ? options.secondaryTrack || 'science' : undefined
  );
  const evals = students.map((st) => buildStudentFullEval(state, st, subjectNames));
  const rankedTerm1 = rankWithArabicTies(evals, (e) => e.sumTerm1);
  const rankedAnnual = rankWithArabicTies(evals, (e) => e.sumAnnual);
  const rank1Map = new Map(rankedTerm1.map((r) => [r.item.student.id, r.rankLabel]));
  const rankAnnMap = new Map(rankedAnnual.map((r) => [r.item.student.id, r.rankLabel]));

  const csvHeaders: string[] = [];
  const csvRows: Array<Array<string | number>> = [];
  const pages: string[] = [];

  // ---------------------------------------------------------------------------
  // #2: half_year_control_sheet — A4 Landscape, customizable rows/page (default 25)
  // ---------------------------------------------------------------------------
  if (templateId === 'half_year_control_sheet') {
    const paged = chunkPages(evals, rowsLimit);
    csvHeaders.push('م', 'رقم الجلوس', 'اسم الطالب', 'الرقم السري');
    for (const sName of subjectNames) {
      csvHeaders.push(`${sName} (محصلة 20)`, `${sName} (نصف 30)`, `${sName} (مجموع 50)`);
    }
    csvHeaders.push('المجموع الكلي', 'النتيجة العامة', 'الترتيب', 'ملاحظات');

    for (const ev of evals) {
      const r: Array<string | number> = [
        csvRows.length + 1,
        ev.student.seat ?? '',
        ev.student.name,
        showSecret ? ev.student.secret || '' : '****',
      ];
      for (const sub of ev.subjects) r.push(sub.cw1, sub.absent1 ? 'غ' : sub.exam1, sub.total1);
      r.push(
        ev.sumTerm1,
        ev.passTerm1 ? 'ناجح' : 'راسب',
        rank1Map.get(ev.student.id) || '',
        ev.absentAny ? 'غائب' : ''
      );
      csvRows.push(r);
    }

    paged.forEach((slice, pIdx) => {
      const offset = pIdx * rowsLimit;
      const bodyRows = slice
        .map((ev, i) => {
          const cells = ev.subjects
            .map(
              (sub) => `
              <td class="tabular-nums">${sub.cw1}</td>
              <td class="tabular-nums">${sub.absent1 ? 'غ' : sub.exam1}</td>
              <td class="tabular-nums" style="font-weight:800;${sub.passed1 ? '' : 'color:#b91c1c;'}">${sub.total1}</td>`
            )
            .join('');
          return `
            <tr>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="tabular-nums">${ev.student.seat ?? '—'}</td>
              <td class="name-col">${escapeHtml(ev.student.name)}</td>
              <td class="tabular-nums">${showSecret ? escapeHtml(ev.student.secret || '—') : '****'}</td>
              ${cells}
              <td class="tabular-nums"><strong>${ev.sumTerm1}</strong></td>
              <td class="${ev.passTerm1 ? 'ot-pass' : 'ot-fail'}">${ev.passTerm1 ? 'ناجح' : 'راسب'}</td>
              <td class="tabular-nums">${escapeHtml(rank1Map.get(ev.student.id) || '—')}</td>
              <td>${ev.absentAny ? 'غياب' : ''}</td>
            </tr>
          `;
        })
        .join('');

      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `كشف رصد درجات نصف العام — للعام الدراسي ${yearLabel}`,
            subtitle: `الصف/الشعبة: ${classScopeLabel} · الفترة: ${shiftLabel} · صفحة ${pIdx + 1} من ${paged.length}`,
            refCode: `HYC-${pIdx + 1}`,
          }) : ''}
          <table class="ot-table compact">
            <thead>
              <tr>
                <th rowspan="2">م</th>
                <th rowspan="2">رقم الجلوس</th>
                <th rowspan="2" style="min-width:120px;">اسم الطالب / الطالبة رباعياً مع اللقب</th>
                <th rowspan="2">الرقم السري</th>
                ${subjectNames.map((n) => `<th colspan="3" class="sub-group">${escapeHtml(n)}</th>`).join('')}
                <th rowspan="2">المجموع الكلي</th>
                <th rowspan="2">النتيجة العامة</th>
                <th rowspan="2">الترتيب</th>
                <th rowspan="2">ملاحظات</th>
              </tr>
              <tr>
                ${subjectNames.map(() => `<th>محصلة (20)</th><th>نصف العام (30)</th><th>المجموع (50)</th>`).join('')}
              </tr>
            </thead>
            <tbody>${bodyRows || `<tr><td colspan="${8 + subjectNames.length * 3}">لا توجد بيانات طلاب</td></tr>`}</tbody>
          </table>
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `حد الصفحة: ${rowsLimit} طالباً`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #3: class_master_control_sheet — A3 Landscape, customizable rows/page (default 30)
  // ---------------------------------------------------------------------------
  else if (templateId === 'class_master_control_sheet') {
    const paged = chunkPages(evals, rowsLimit);
    const roomsCount = Math.max(1, state.classes.length);
    const perRoom = Math.ceil(students.length / roomsCount);

    csvHeaders.push('م', 'الأبجدة', 'اسم الطالب', 'رقم الجلوس', 'الرقم السري', 'الصف', 'الشعبة', 'الفترة', 'حالة القيد', 'الجنس', 'مجموع ف1', 'نتيجة ف1', 'ترتيب ف1', 'مجموع ف2', 'المجموع السنوي', 'النسبة %', 'التقدير', 'النتيجة النهائية', 'الترتيب العام');
    evals.forEach((ev, idx) => {
      csvRows.push([
        idx + 1,
        idx + 1,
        ev.student.name,
        ev.student.seat ?? '',
        showSecret ? ev.student.secret || '' : '****',
        ev.student.grade,
        extractSectionLetter(ev.student.grade),
        shiftLabel,
        ev.student.status,
        ev.student.gender,
        ev.sumTerm1,
        ev.passTerm1 ? 'ناجح' : 'راسب',
        rank1Map.get(ev.student.id) || '',
        ev.sumTerm2,
        ev.sumAnnual,
        ev.pctAnnual,
        arabicGradeLabel(ev.pctAnnual),
        ev.passAnnual ? 'ناجح' : 'راسب',
        rankAnnMap.get(ev.student.id) || '',
      ]);
    });

    const top10MidHtml = rankedTerm1
      .slice(0, 10)
      .map(
        (r) => `<tr><td class="tabular-nums">${escapeHtml(r.rankLabel)}</td><td class="name-col">${escapeHtml(r.item.student.name)}</td><td class="tabular-nums">${r.item.sumTerm1}</td><td class="tabular-nums">${r.item.pctTerm1}%</td></tr>`
      )
      .join('');
    const top10EndHtml = rankedAnnual
      .slice(0, 10)
      .map(
        (r) => `<tr><td class="tabular-nums">${escapeHtml(r.rankLabel)}</td><td class="name-col">${escapeHtml(r.item.student.name)}</td><td class="tabular-nums">${r.item.sumAnnual}</td><td class="tabular-nums">${r.item.pctAnnual}%</td></tr>`
      )
      .join('');

    paged.forEach((slice, pIdx) => {
      const offset = pIdx * rowsLimit;
      const bodyRows = slice
        .map((ev, i) => {
          const sec = extractSectionLetter(ev.student.grade);
          const subCells = ev.subjects
            .map(
              (sub) => `<td class="tabular-nums">${sub.total1}</td><td class="tabular-nums">${sub.total2}</td>`
            )
            .join('');
          return `
            <tr>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="name-col">${escapeHtml(ev.student.name)}</td>
              <td class="tabular-nums">${ev.student.seat ?? '—'}</td>
              <td class="tabular-nums">${showSecret ? escapeHtml(ev.student.secret || '—') : '****'}</td>
              <td>${escapeHtml(ev.student.grade)}</td>
              <td>${escapeHtml(sec)}</td>
              <td>${escapeHtml(shiftLabel)}</td>
              <td>${escapeHtml(ev.student.status)}</td>
              <td>${escapeHtml(ev.student.gender)}</td>
              ${subCells}
              <td class="tabular-nums"><strong>${ev.sumTerm1}</strong></td>
              <td class="${ev.passTerm1 ? 'ot-pass' : 'ot-fail'}">${ev.passTerm1 ? 'ناجح' : 'راسب'}</td>
              <td class="tabular-nums">${escapeHtml(rank1Map.get(ev.student.id) || '')}</td>
              <td class="tabular-nums">${ev.sumTerm2}</td>
              <td class="tabular-nums"><strong>${ev.sumAnnual}</strong></td>
              <td class="tabular-nums">${ev.pctAnnual}%</td>
              <td>${escapeHtml(arabicGradeLabel(ev.pctAnnual))}</td>
              <td class="${ev.passAnnual ? 'ot-pass' : 'ot-fail'}">${ev.passAnnual ? 'ناجح' : 'راسب'}</td>
              <td class="tabular-nums">${escapeHtml(rankAnnMap.get(ev.student.id) || '')}</td>
            </tr>
          `;
        })
        .join('');

      const closingTopTables =
        pIdx === paged.length - 1
          ? `
            <div class="ot-top-pair">
              <div>
                <div style="font-size:0.72rem;font-weight:800;text-align:center;background:#dbeafe;border:1px solid #334155;padding:3px;">جدول الأوائل — نصف العام (1 إلى 10)</div>
                <table class="ot-table compact" style="margin-top:0;">
                  <thead><tr><th>الترتيب</th><th>اسم الطالب</th><th>مجموع ف1</th><th>النسبة %</th></tr></thead>
                  <tbody>${top10MidHtml || '<tr><td colspan="4">لا يوجد</td></tr>'}</tbody>
                </table>
              </div>
              <div>
                <div style="font-size:0.72rem;font-weight:800;text-align:center;background:#dcfce7;border:1px solid #334155;padding:3px;">جدول الأوائل — آخر العام (1 إلى 10)</div>
                <table class="ot-table compact" style="margin-top:0;">
                  <thead><tr><th>الترتيب</th><th>اسم الطالب</th><th>المجموع السنوي</th><th>النسبة %</th></tr></thead>
                  <tbody>${top10EndHtml || '<tr><td colspan="4">لا يوجد</td></tr>'}</tbody>
                </table>
              </div>
            </div>
          `
          : '';

      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `كشف الصف التفصيلي والأوائل (الشيت العام) — ${yearLabel}`,
            subtitle: `النطاق: ${classScopeLabel} · ${layout.paperSize} ${layout.orientation === 'landscape' ? 'أفقي' : 'عمودي'} · صفحة ${pIdx + 1} من ${paged.length}`,
            refCode: `CMC-${pIdx + 1}`,
          }) : ''}
          <div class="ot-meta-strip">
            <span class="tabular-nums">عدد الطلاب (بدون المستبعدين): ${students.length}</span>
            <span class="tabular-nums">عدد القاعات الدراسية: ${roomsCount}</span>
            <span class="tabular-nums">عدد الطلاب بالقاعة: ${perRoom}</span>
          </div>
          <table class="ot-table ultra">
            <thead>
              <tr>
                <th rowspan="2">المسلسل</th>
                <th rowspan="2">للأبجدة</th>
                <th rowspan="2" style="min-width:105px;">اسم الطالب رباعياً مع اللقب</th>
                <th rowspan="2">رقم الجلوس</th>
                <th rowspan="2">الرقم السري</th>
                <th rowspan="2">الصف</th>
                <th rowspan="2">الشعبة</th>
                <th rowspan="2">الفترة</th>
                <th rowspan="2">حالة القيد</th>
                <th rowspan="2">الجنس</th>
                ${subjectNames.map((n) => `<th colspan="2" class="sub-group">${escapeHtml(n)}</th>`).join('')}
                <th rowspan="2">مجموع ف1</th>
                <th rowspan="2">نتيجة ف1</th>
                <th rowspan="2">ترتيب ف1</th>
                <th rowspan="2">مجموع ف2</th>
                <th rowspan="2">المجموع السنوي</th>
                <th rowspan="2">النسبة %</th>
                <th rowspan="2">التقدير</th>
                <th rowspan="2">النتيجة النهائية</th>
                <th rowspan="2">الترتيب العام</th>
              </tr>
              <tr>
                ${subjectNames.map(() => `<th>ف1</th><th>ف2</th>`).join('')}
              </tr>
            </thead>
            <tbody>${bodyRows || `<tr><td colspan="${19 + subjectNames.length * 2}">لا توجد بيانات</td></tr>`}</tbody>
          </table>
          ${closingTopTables}
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `${rowsLimit} سطر/صفحة`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #4: half_year_student_card — customizable cards/page (default 3)
  // ---------------------------------------------------------------------------
  else if (templateId === 'half_year_student_card') {
    const paged = chunkPages(evals, cardsLimit);
    csvHeaders.push('اسم الطالب', 'الصف', 'رقم الجلوس', 'المجموع ف1', 'النسبة %', 'النتيجة', 'الترتيب');
    evals.forEach((ev) => {
      csvRows.push([ev.student.name, ev.student.grade, ev.student.seat ?? '', ev.sumTerm1, ev.pctTerm1, ev.passTerm1 ? 'ناجح' : 'راسب', rank1Map.get(ev.student.id) || '']);
    });

    paged.forEach((slice) => {
      const cardsHtml = slice
        .map((ev) => {
          const rows = ev.subjects
            .map(
              (sub) => `
              <tr>
                <td class="name-col">${escapeHtml(sub.subjectName)}</td>
                <td class="tabular-nums">${sub.cw1}</td>
                <td class="tabular-nums">${sub.absent1 ? 'غ' : sub.exam1}</td>
                <td class="tabular-nums"><strong>${sub.total1}</strong></td>
                <td class="${sub.passed1 ? 'ot-pass' : 'ot-fail'}">${escapeHtml(arabicGradeLabel((sub.total1 / 50) * 100))}</td>
              </tr>
            `
            )
            .join('');
          return `
            <div class="ot-card">
              ${buildCompactCardHeader(
                state,
                `النتيجة النهائية للفصل الدراسي الأول للعام الدراسي (${yearLabel})`,
                'بطاقة إشعار نتيجة نصف العام الفردية'
              )}
              <div class="ot-student-bar">
                <span>اسم الطالب/ـة: ${escapeHtml(ev.student.name)}</span>
                <span>الصف: ${escapeHtml(ev.student.grade)}</span>
                <span>الشعبة: ${escapeHtml(extractSectionLetter(ev.student.grade))}</span>
                <span>الفترة: ${escapeHtml(shiftLabel)}</span>
                <span class="tabular-nums">الجلوس: ${ev.student.seat ?? '—'}</span>
              </div>
              <table class="ot-table compact" style="margin-top:2px;">
                <thead>
                  <tr>
                    <th>المادة</th>
                    <th>المحصلة الأولى (20)</th>
                    <th>اختبار نصف العام (30)</th>
                    <th>المجموع (50)</th>
                    <th>التقدير</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows}
                  <tr class="grand-row">
                    <td>المجموع الكلي</td>
                    <td colspan="2">—</td>
                    <td class="tabular-nums"><span dir="ltr">${ev.sumTerm1} / ${ev.maxTerm1}</span></td>
                    <td>${escapeHtml(arabicGradeLabel(ev.pctTerm1))}</td>
                  </tr>
                </tbody>
              </table>
              <div class="ot-card-note">ملاحظة: المحصلة الأولى من (20)، اختبار نصف العام من (30)، المجموع (50) درجة لكل مادة، أقل من (25) درجة للمادة يعد راسباً.</div>
              <div class="ot-summary-bar">
                <span>النتيجة النهائية: <span class="${ev.passTerm1 ? 'ot-pass' : 'ot-fail'}">${ev.passTerm1 ? 'ناجح' : 'راسب'}</span></span>
                <span class="tabular-nums">الترتيب: ${escapeHtml(rank1Map.get(ev.student.id) || '—')}</span>
                <span class="tabular-nums">النسبة %: ${ev.pctTerm1}%</span>
                <span>${escapeHtml(encouragingPhrase(ev.pctTerm1))}</span>
              </div>
              <div class="ot-card-sigs">
                <span>مسؤول الحاسوب<br/>___________</span>
                <span>رئيس الكنترول<br/>___________</span>
                <span>مدير المدرسة<br/>___________</span>
              </div>
            </div>
          `;
        })
        .join(layout.cardColumns === 2 ? '' : layout.showCutLines ? '<hr class="ot-dashed-cut" />' : '<div style="height:6px;"></div>');

      const wrapStart = layout.cardColumns === 2 ? '<div class="ot-cards-grid-2">' : '';
      const wrapEnd = layout.cardColumns === 2 ? '</div>' : '';
      pages.push(`<div class="ot-page ot-page-break">${wrapStart}${cardsHtml}${wrapEnd}${pageFooterNum(paged.indexOf(slice), paged.length, `${cardsLimit} بطاقة/صفحة`)}</div>`);
    });
  }

  // ---------------------------------------------------------------------------
  // #5 & #6: end_year_basic_card & end_year_secondary_card — A4 Portrait, 3/page
  // ---------------------------------------------------------------------------
  else if (templateId === 'end_year_basic_card' || templateId === 'end_year_secondary_card') {
    const isSecondary = templateId === 'end_year_secondary_card';
    const trackLabel = isSecondary
      ? options.secondaryTrack === 'literary'
        ? 'المسار الأدبي'
        : 'المسار العلمي'
      : 'المرحلة الأساسية';
    const cardSigs =
      options.footerMode === 'mode2'
        ? ['رائد الصف', 'رئيس الكنترول', 'وكيل المدرسة', 'مدير المدرسة']
        : ['رئيس الكنترول', 'مدير المدرسة'];

    const paged = chunkPages(evals, cardsLimit);
    csvHeaders.push('اسم الطالب', 'الصف', 'رقم الجلوس', 'مجموع ف1', 'مجموع ف2', 'المجموع السنوي', 'النسبة %', 'النتيجة', 'الترتيب');
    evals.forEach((ev) => {
      csvRows.push([ev.student.name, ev.student.grade, ev.student.seat ?? '', ev.sumTerm1, ev.sumTerm2, ev.sumAnnual, ev.pctAnnual, ev.passAnnual ? 'ناجح' : 'راسب', rankAnnMap.get(ev.student.id) || '']);
    });

    paged.forEach((slice) => {
      const cardsHtml = slice
        .map((ev) => {
          const rows = ev.subjects
            .map(
              (sub) => `
              <tr>
                <td class="name-col">${escapeHtml(sub.subjectName)}</td>
                <td class="tabular-nums">${sub.cw1}</td>
                <td class="tabular-nums">${sub.absent1 ? 'غ' : sub.exam1}</td>
                <td class="tabular-nums">${sub.total1}</td>
                <td class="tabular-nums">${sub.cw2}</td>
                <td class="tabular-nums">${sub.absent2 ? 'غ' : sub.exam2}</td>
                <td class="tabular-nums">${sub.total2}</td>
                <td class="tabular-nums"><strong>${sub.annual}</strong></td>
                <td class="${sub.passedAnnual ? 'ot-pass' : 'ot-fail'}">${sub.passedAnnual ? 'ناجح' : 'راسب'}</td>
              </tr>
            `
            )
            .join('');
          return `
            <div class="ot-card">
              ${buildCompactCardHeader(
                state,
                `بطاقة إشعار نتيجة آخر العام — ${trackLabel} (${yearLabel})`,
                isSecondary ? 'شهادة المرحلة الثانوية — مواد ديناميكية حسب التخصص' : 'شهادة تقييم آخر العام — المرحلة الأساسية'
              )}
              <div class="ot-student-bar">
                <span>اسم الطالب/ـة: ${escapeHtml(ev.student.name)}</span>
                <span>الصف: ${escapeHtml(ev.student.grade)}</span>
                <span>الشعبة: ${escapeHtml(extractSectionLetter(ev.student.grade))}</span>
                <span>الفترة: ${escapeHtml(shiftLabel)}</span>
                <span class="tabular-nums">الجلوس: ${ev.student.seat ?? '—'}</span>
              </div>
              <table class="ot-table ultra" style="margin-top:2px;">
                <thead>
                  <tr>
                    <th>المادة</th>
                    <th>المحصلة الأولى (20)</th>
                    <th>اختبار نصف العام (30)</th>
                    <th>مجموع النصف الأول (50)</th>
                    <th>المحصلة الثانية (20)</th>
                    <th>اختبار آخر العام (30)</th>
                    <th>مجموع النصف الثاني (50)</th>
                    <th>المجموع السنوي (100)</th>
                    <th>النتيجة</th>
                  </tr>
                </thead>
                <tbody>${rows}</tbody>
              </table>
              <div class="ot-summary-bar">
                <span class="tabular-nums">المجموع الكلي: <span dir="ltr">${ev.sumAnnual} / ${ev.maxAnnual}</span></span>
                <span>النتيجة النهائية: <span class="${ev.passAnnual ? 'ot-pass' : 'ot-fail'}">${ev.passAnnual ? 'ناجح' : 'راسب'}</span></span>
                <span class="tabular-nums">الترتيب: ${escapeHtml(rankAnnMap.get(ev.student.id) || '—')}</span>
                <span class="tabular-nums">النسبة %: ${ev.pctAnnual}%</span>
                <span>التقدير: ${escapeHtml(arabicGradeLabel(ev.pctAnnual))}</span>
              </div>
              <div class="ot-card-sigs">
                ${cardSigs.map((sig) => `<span>${escapeHtml(sig)}<br/>___________</span>`).join('')}
              </div>
            </div>
          `;
        })
        .join(layout.cardColumns === 2 ? '' : layout.showCutLines ? '<hr class="ot-dashed-cut" />' : '<div style="height:6px;"></div>');

      const wrapStart = layout.cardColumns === 2 ? '<div class="ot-cards-grid-2">' : '';
      const wrapEnd = layout.cardColumns === 2 ? '</div>' : '';
      pages.push(`<div class="ot-page ot-page-break">${wrapStart}${cardsHtml}${wrapEnd}${pageFooterNum(paged.indexOf(slice), paged.length, `${cardsLimit} بطاقة/صفحة`)}</div>`);
    });
  }

  // ---------------------------------------------------------------------------
  // #7: final_statistics_report — A4 Landscape, 2-level header
  // ---------------------------------------------------------------------------
  else if (templateId === 'final_statistics_report') {
    const gradeLabels: Array<{ label: string; gradeNum: number; track?: string }> = [
      { label: 'الأول الأساسي', gradeNum: 1 },
      { label: 'الثاني الأساسي', gradeNum: 2 },
      { label: 'الثالث الأساسي', gradeNum: 3 },
      { label: 'الرابع الأساسي', gradeNum: 4 },
      { label: 'الخامس الأساسي', gradeNum: 5 },
      { label: 'السادس الأساسي', gradeNum: 6 },
      { label: 'السابع الأساسي (1/م)', gradeNum: 7 },
      { label: 'الثامن الأساسي (2/م)', gradeNum: 8 },
      { label: 'التاسع الأساسي (3/م)', gradeNum: 9 },
      { label: 'الأول الثانوي (1/ث)', gradeNum: 10 },
      { label: 'الثاني الثانوي علمي', gradeNum: 11 },
      { label: 'الثاني الثانوي أدبي', gradeNum: 11, track: 'literary' },
      { label: 'الثالث الثانوي علمي', gradeNum: 12 },
      { label: 'الثالث الثانوي أدبي', gradeNum: 12, track: 'literary' },
    ];

    const resolveStudentGradeNum = (st: StudentRecord): number => {
      const cls = state.classes.find((c) => c.code === st.grade);
      return cls ? cls.gradeNum : st.gradeNum;
    };

    const totals = {
      regM: 0, regF: 0,
      attM: 0, attF: 0,
      absM: 0, absF: 0,
      passM: 0, passF: 0,
      failM: 0, failF: 0,
    };

    csvHeaders.push(
      'الصف الدراسي',
      'تقدم ذكور', 'تقدم إناث', 'تقدم إجمالي',
      'حضر ذكور', 'حضر إناث', 'حضر إجمالي',
      'غاب ذكور', 'غاب إناث', 'غاب إجمالي',
      'نجح ذكور', 'نجح إناث', 'نجح إجمالي',
      'رسب ذكور', 'رسب إناث', 'رسب إجمالي'
    );

    const rowsHtml = gradeLabels
      .map((g) => {
        const list = g.track
          ? []
          : students.filter((st) => resolveStudentGradeNum(st) === g.gradeNum);
        let regM = 0, regF = 0, attM = 0, attF = 0, absM = 0, absF = 0, passM = 0, passF = 0, failM = 0, failF = 0;

        for (const st of list) {
          const ev = evals.find((x) => x.student.id === st.id);
          const isMale = st.gender === 'ذكر';
          if (isMale) regM++; else regF++;
          if (ev?.absentAny) {
            if (isMale) absM++; else absF++;
          } else {
            if (isMale) attM++; else attF++;
            if (ev?.passTerm1) {
              if (isMale) passM++; else passF++;
            } else {
              if (isMale) failM++; else failF++;
            }
          }
        }

        totals.regM += regM; totals.regF += regF;
        totals.attM += attM; totals.attF += attF;
        totals.absM += absM; totals.absF += absF;
        totals.passM += passM; totals.passF += passF;
        totals.failM += failM; totals.failF += failF;

        csvRows.push([
          g.label,
          regM, regF, regM + regF,
          attM, attF, attM + attF,
          absM, absF, absM + absF,
          passM, passF, passM + passF,
          failM, failF, failM + failF,
        ]);

        return `
          <tr>
            <td class="name-col">${escapeHtml(g.label)}</td>
            <td class="tabular-nums">${regM}</td><td class="tabular-nums">${regF}</td><td class="tabular-nums"><strong>${regM + regF}</strong></td>
            <td class="tabular-nums">${attM}</td><td class="tabular-nums">${attF}</td><td class="tabular-nums"><strong>${attM + attF}</strong></td>
            <td class="tabular-nums">${absM}</td><td class="tabular-nums">${absF}</td><td class="tabular-nums"><strong>${absM + absF}</strong></td>
            <td class="tabular-nums">${passM}</td><td class="tabular-nums">${passF}</td><td class="tabular-nums"><strong>${passM + passF}</strong></td>
            <td class="tabular-nums">${failM}</td><td class="tabular-nums">${failF}</td><td class="tabular-nums"><strong>${failM + failF}</strong></td>
          </tr>
        `;
      })
      .join('');

    csvRows.push([
      'الإجمالي العام للمدرسة',
      totals.regM, totals.regF, totals.regM + totals.regF,
      totals.attM, totals.attF, totals.attM + totals.attF,
      totals.absM, totals.absF, totals.absM + totals.absF,
      totals.passM, totals.passF, totals.passM + totals.passF,
      totals.failM, totals.failF, totals.failM + totals.failF,
    ]);

    pages.push(`
      <div class="ot-page ot-page-break">
        ${buildOfficialHeaderHtml({
          letterhead: state.letterhead,
          title: `خلاصة بأعداد الطلاب المتقدمين لامتحانات ${termLabel} للعام (${yearLabel})`,
          subtitle: 'الإحصائية الختامية للمدرسة (من الأول الأساسي حتى الثالث الثانوي علمي/أدبي)',
          refCode: 'STAT-FINAL',
        })}
        <table class="ot-table">
          <thead>
            <tr>
              <th rowspan="2" style="min-width:140px;">الصف الدراسي</th>
              <th colspan="3" class="sub-group">تقدم للامتحانات</th>
              <th colspan="3" class="sub-group-2">حضر الامتحان</th>
              <th colspan="3">غاب عن الامتحان</th>
              <th colspan="3" style="background:#dcfce7;">نجح في الامتحان</th>
              <th colspan="3" style="background:#fee2e2;">رسب في الامتحان</th>
            </tr>
            <tr>
              <th>ذكور</th><th>إناث</th><th>إجمالي</th>
              <th>ذكور</th><th>إناث</th><th>إجمالي</th>
              <th>ذكور</th><th>إناث</th><th>إجمالي</th>
              <th>ذكور</th><th>إناث</th><th>إجمالي</th>
              <th>ذكور</th><th>إناث</th><th>إجمالي</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr class="grand-row">
              <td class="name-col">الإجمالي العام للمدرسة</td>
              <td class="tabular-nums">${totals.regM}</td><td class="tabular-nums">${totals.regF}</td><td class="tabular-nums">${totals.regM + totals.regF}</td>
              <td class="tabular-nums">${totals.attM}</td><td class="tabular-nums">${totals.attF}</td><td class="tabular-nums">${totals.attM + totals.attF}</td>
              <td class="tabular-nums">${totals.absM}</td><td class="tabular-nums">${totals.absF}</td><td class="tabular-nums">${totals.absM + totals.absF}</td>
              <td class="tabular-nums">${totals.passM}</td><td class="tabular-nums">${totals.passF}</td><td class="tabular-nums">${totals.passM + totals.passF}</td>
              <td class="tabular-nums">${totals.failM}</td><td class="tabular-nums">${totals.failF}</td><td class="tabular-nums">${totals.failM + totals.failF}</td>
            </tr>
          </tbody>
        </table>
        ${buildOfficialFooterHtml(spec.signatories, showSeal)}
      </div>
    `);
  }

  // ---------------------------------------------------------------------------
  // #8: teacher_gradebook_sheet — A4 Landscape, 30 students/page
  // ---------------------------------------------------------------------------
  else if (templateId === 'teacher_gradebook_sheet') {
    const subKey = options.subjectKey || state.subjects[0]?.key || 'math';
    const subName = state.subjects.find((s) => s.key === subKey)?.name || state.subjects[0]?.name || 'الرياضيات';
    const paged = chunkPages(students, rowsLimit);

    csvHeaders.push('م', 'اسم الطالب', 'الشهر 1 المحصلة (20)', 'الشهر 2 المحصلة (20)', 'الشهر 3 المحصلة (20)', 'متوسط المحصلة (20)');
    paged.forEach((slice, pIdx) => {
      const offset = pIdx * rowsLimit;
      const bodyRows = slice
        .map((st, i) => {
          const ev = buildStudentFullEval(state, st, [subName]);
          const sub = ev.subjects[0];
          const ms = sub.months1;
          const mRes = ms.map((m) => Math.round((m.total / 100) * 20));
          const avg = Math.round(((mRes[0] + mRes[1] + mRes[2]) / 3) * 10) / 10;
          csvRows.push([offset + i + 1, st.name, mRes[0], mRes[1], mRes[2], avg]);
          return `
            <tr>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="name-col">${escapeHtml(st.name)}</td>
              ${ms
                .map(
                  (m, idx) => `
                  <td class="tabular-nums">${m.oral}</td>
                  <td class="tabular-nums">${m.disc}</td>
                  <td class="tabular-nums">${m.hw}</td>
                  <td class="tabular-nums">${m.written}</td>
                  <td class="tabular-nums">${m.total}</td>
                  <td class="tabular-nums"><strong>${mRes[idx]}</strong></td>`
                )
                .join('')}
              <td class="tabular-nums"><strong>${avg}</strong></td>
              <td></td>
            </tr>
          `;
        })
        .join('');

      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `سجل درجات أعمال السنة للعام الدراسي (${yearLabel}) لمادة (${subName})`,
            subtitle: `الصف/الشعبة: ${classScopeLabel} · الشعبة: ${sectionLetter} · صفحة ${pIdx + 1} من ${paged.length}`,
            refCode: `TGB-${subKey.toUpperCase()}`,
          }) : ''}
          <table class="ot-table compact">
            <thead>
              <tr>
                <th rowspan="2">م</th>
                <th rowspan="2" style="min-width:120px;">اسم الطالب</th>
                <th colspan="6" class="sub-group">الشهر الأول</th>
                <th colspan="6" class="sub-group-2">الشهر الثاني</th>
                <th colspan="6" class="sub-group">الشهر الثالث</th>
                <th rowspan="2">متوسط المحصلة (20)</th>
                <th rowspan="2">ملاحظات</th>
              </tr>
              <tr>
                ${[1, 2, 3].map(() => `<th>شفهي (20)</th><th>مواظبة (20)</th><th>واجبات (20)</th><th>تحريري (40)</th><th>المجموع (100)</th><th>المحصلة (20)</th>`).join('')}
              </tr>
            </thead>
            <tbody>${bodyRows || '<tr><td colspan="22">لا توجد بيانات</td></tr>'}</tbody>
          </table>
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `${rowsLimit} سطر/صفحة`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #9: class_coursework_breakdown — A3 Landscape, 30 students/page
  // ---------------------------------------------------------------------------
  else if (templateId === 'class_coursework_breakdown') {
    const subKey = options.subjectKey || state.subjects[0]?.key || 'math';
    const subName = state.subjects.find((s) => s.key === subKey)?.name || state.subjects[0]?.name || 'الرياضيات';
    const paged = chunkPages(students, rowsLimit);

    csvHeaders.push('م', 'اسم الطالب', 'محصلة ف1 (20%)', 'النصفي (30%)', 'مجموع ف1 (50%)', 'محصلة ف2 (20%)', 'النهائي (30%)', 'مجموع ف2 (50%)', 'المجموع النهائي (100%)');
    paged.forEach((slice, pIdx) => {
      const offset = pIdx * rowsLimit;
      const bodyRows = slice
        .map((st, i) => {
          const ev = buildStudentFullEval(state, st, [subName]);
          const sub = ev.subjects[0];
          csvRows.push([offset + i + 1, st.name, sub.cw1, sub.exam1, sub.total1, sub.cw2, sub.exam2, sub.total2, sub.annual]);
          const mCols = (ms: typeof sub.months1) =>
            ms
              .map(
                (m) => `<td class="tabular-nums">${m.hw}</td><td class="tabular-nums">${m.oral}</td><td class="tabular-nums">${m.disc}</td><td class="tabular-nums">${m.written}</td><td class="tabular-nums">${m.total}</td>`
              )
              .join('');
          return `
            <tr>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="name-col">${escapeHtml(st.name)}</td>
              ${mCols(sub.months1)}
              <td class="tabular-nums">${sub.cw1}</td>
              <td class="tabular-nums">${sub.exam1}</td>
              <td class="tabular-nums"><strong>${sub.total1}</strong></td>
              ${mCols(sub.months2)}
              <td class="tabular-nums">${sub.cw2}</td>
              <td class="tabular-nums">${sub.exam2}</td>
              <td class="tabular-nums"><strong>${sub.total2}</strong></td>
              <td class="tabular-nums grand-row">${sub.annual}</td>
              <td></td>
            </tr>
          `;
        })
        .join('');

      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `كشف درجات أعمال السنة التفصيلي للشعبة — مادة ${subName} (${yearLabel})`,
            subtitle: `${layout.paperSize} ${layout.orientation === 'landscape' ? 'أفقي' : 'عمودي'} · الفصل الأول (محرم، صفر، ربيع الأول) + الفصل الثاني (جمادى الأولى، جمادى الثانية، رجب) · صفحة ${pIdx + 1}/${paged.length}`,
            refCode: 'CWB-A3',
          }) : ''}
          <table class="ot-table ultra">
            <thead>
              <tr>
                <th rowspan="3">م</th>
                <th rowspan="3" style="min-width:105px;">اسم الطالب/ـة</th>
                <th colspan="18" class="sub-group">الفصل الدراسي الأول</th>
                <th colspan="18" class="sub-group-2">الفصل الدراسي الثاني</th>
                <th rowspan="3">المجموع النهائي 100%</th>
                <th rowspan="3">ملاحظات</th>
              </tr>
              <tr>
                <th colspan="5">محرم</th>
                <th colspan="5">صفر</th>
                <th colspan="5">ربيع الأول</th>
                <th rowspan="2">محصلة الشهري 1 (20%)</th>
                <th rowspan="2">الامتحان النصفي 30%</th>
                <th rowspan="2">مجموع ف1 50%</th>
                <th colspan="5">جمادى الأولى</th>
                <th colspan="5">جمادى الثانية</th>
                <th colspan="5">رجب</th>
                <th rowspan="2">محصلة الشهري 2 (20%)</th>
                <th rowspan="2">الامتحان النهائي 30%</th>
                <th rowspan="2">مجموع ف2 50%</th>
              </tr>
              <tr>
                ${[1, 2, 3, 4, 5, 6].map(() => `<th>واجبات</th><th>شفهي</th><th>مواظبة</th><th>تحريري</th><th>المجموع</th>`).join('')}
              </tr>
            </thead>
            <tbody>${bodyRows || '<tr><td colspan="40">لا توجد بيانات</td></tr>'}</tbody>
          </table>
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `${rowsLimit} سطر/صفحة`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #10: monthly_summaries_sheet — A4 Landscape, 30 students/page
  // ---------------------------------------------------------------------------
  else if (templateId === 'monthly_summaries_sheet') {
    const paged = chunkPages(evals, rowsLimit);
    csvHeaders.push('م', 'اسم الطالب', ...subjectNames.flatMap((n) => [`${n} ش1`, `${n} ش2`, `${n} ش3`, `${n} محصلة`]), 'ملاحظات');

    paged.forEach((slice, pIdx) => {
      const offset = pIdx * rowsLimit;
      const bodyRows = slice
        .map((ev, i) => {
          const rowCsv: Array<string | number> = [offset + i + 1, ev.student.name];
          const cells = ev.subjects
            .map((sub) => {
              const r = sub.months1.map((m) => Math.round((m.total / 100) * 20));
              rowCsv.push(r[0], r[1], r[2], sub.cw1);
              return `<td class="tabular-nums">${r[0]}</td><td class="tabular-nums">${r[1]}</td><td class="tabular-nums">${r[2]}</td><td class="tabular-nums"><strong>${sub.cw1}</strong></td>`;
            })
            .join('');
          rowCsv.push('');
          csvRows.push(rowCsv);
          return `
            <tr>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="name-col">${escapeHtml(ev.student.name)}</td>
              ${cells}
              <td></td>
            </tr>
          `;
        })
        .join('');

      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `سجل المحصلات الشهرية المجمّع — ${yearLabel}`,
            subtitle: `الصف/الشعبة: ${classScopeLabel} · صفحة ${pIdx + 1} من ${paged.length}`,
            refCode: 'MSS-20',
          }) : ''}
          <table class="ot-table ultra">
            <thead>
              <tr>
                <th rowspan="2">م</th>
                <th rowspan="2" style="min-width:110px;">اسم الطالب/ـة</th>
                ${subjectNames.map((n) => `<th colspan="4" class="sub-group">${escapeHtml(n)}</th>`).join('')}
                <th rowspan="2">ملاحظات</th>
              </tr>
              <tr>
                ${subjectNames.map(() => `<th>الشهر 1</th><th>الشهر 2</th><th>الشهر 3</th><th>المحصلة (20)</th>`).join('')}
              </tr>
            </thead>
            <tbody>${bodyRows || `<tr><td colspan="${3 + subjectNames.length * 4}">لا توجد بيانات</td></tr>`}</tbody>
          </table>
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `${rowsLimit} سطر/صفحة`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #11: daily_attendance_sheet — A4 Landscape, 30 students/page, days 1..31
  // ---------------------------------------------------------------------------
  else if (templateId === 'daily_attendance_sheet') {
    const paged = chunkPages(students, rowsLimit);
    const days = Array.from({ length: 31 }, (_, i) => i + 1);
    csvHeaders.push('م', 'اسم الطالب', 'حضور', 'غياب', 'إذن', 'ملاحظة');

    paged.forEach((slice, pIdx) => {
      const offset = pIdx * rowsLimit;
      const bodyRows = slice
        .map((st, i) => {
          const recMap = collectMergedAttendanceForMonth(
            st.id,
            state.attendance[st.id]?.records,
            state.datedAttendance,
            state.selectedAttendanceDate
          );
          const stats = calcAttendanceStats(st, recMap);
          const dayCells = days
            .map((d) => {
              const code = recMap[d];
              const sym = code === 'P' ? '✓' : code === 'A' ? 'غ' : code === 'E' ? 'إ' : code === 'L' ? 'ت' : '';
              const color = code === 'A' ? 'color:#b91c1c;font-weight:800;' : code === 'E' ? 'color:#b45309;' : '';
              return `<td style="width:14px;${color}">${sym}</td>`;
            })
            .join('');
          csvRows.push([offset + i + 1, st.name, stats.P, stats.A, stats.E, '']);
          return `
            <tr>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="name-col">${escapeHtml(st.name)}</td>
              ${dayCells}
              <td class="tabular-nums">${stats.P}</td>
              <td class="tabular-nums">${stats.A}</td>
              <td class="tabular-nums">${stats.E}</td>
              <td></td>
            </tr>
          `;
        })
        .join('');

      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `كشف الحضور والغياب اليومي — غياب شهر (${monthLabel})`,
            subtitle: `العام الدراسي: ${yearLabel}`,
            refCode: 'ATT-31',
          }) : ''}
          <div class="ot-meta-strip">
            <span>الصف: ${escapeHtml(classScopeLabel)}</span>
            <span>الشعبة: ${escapeHtml(sectionLetter)}</span>
            <span>الفترة: ${escapeHtml(shiftLabel)}</span>
            <span>غياب شهر: ${escapeHtml(monthLabel)}</span>
            <span class="tabular-nums">العدد: ${students.length}</span>
          </div>
          <table class="ot-table ultra">
            <thead>
              <tr>
                <th>م</th>
                <th style="min-width:110px;">اسم الطالب/ـة</th>
                ${days.map((d) => `<th class="tabular-nums">${d}</th>`).join('')}
                <th>حضور</th>
                <th>غياب</th>
                <th>إذن</th>
                <th>ملاحظة</th>
              </tr>
            </thead>
            <tbody>${bodyRows || '<tr><td colspan="37">لا توجد بيانات</td></tr>'}</tbody>
          </table>
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `${rowsLimit} سطر/صفحة`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #12: textbooks_distribution_sheet — A4 Landscape, 30 students/page
  // ---------------------------------------------------------------------------
  else if (templateId === 'textbooks_distribution_sheet') {
    const books = state.textbookSubjects;
    const paged = chunkPages(students, rowsLimit);
    csvHeaders.push('م', 'اسم الطالب', ...books.map((b) => b.name), 'ملاحظة');

    paged.forEach((slice, pIdx) => {
      const offset = pIdx * rowsLimit;
      const bodyRows = slice
        .map((st, i) => {
          const custody = state.textbookCustody[st.id] || {};
          const cells = books.map((b) => {
            const stCode = custody[b.key];
            if (stCode === 'new') return 'جديد';
            if (stCode === 'used') return 'مستخدم';
            if (stCode === 'returned') return 'مرتجع';
            if (stCode === 'damaged') return 'تالف';
            return '—';
          });
          csvRows.push([offset + i + 1, st.name, ...cells, '']);
          return `
            <tr>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="name-col">${escapeHtml(st.name)}</td>
              ${cells.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}
              <td></td>
            </tr>
          `;
        })
        .join('');

      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `كشف استلام الكتب المدرسية — ${yearLabel}`,
            subtitle: `الصف/الشعبة: ${classScopeLabel} · صفحة ${pIdx + 1} من ${paged.length}`,
            refCode: 'TXT-DIST',
          }) : ''}
          <table class="ot-table">
            <thead>
              <tr>
                <th>م</th>
                <th style="min-width:140px;">اسم الطالب/ـة</th>
                ${books.map((b) => `<th>${escapeHtml(b.name)}</th>`).join('')}
                <th>ملاحظة</th>
              </tr>
            </thead>
            <tbody>${bodyRows || `<tr><td colspan="${3 + books.length}">لا توجد بيانات</td></tr>`}</tbody>
          </table>
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `${rowsLimit} سطر/صفحة`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #13: student_archive_sheet — A4 Landscape, 30 students/page
  // ---------------------------------------------------------------------------
  else if (templateId === 'student_archive_sheet') {
    const docCols = [
      { key: 'folder', label: 'الملف' },
      { key: 'birth', label: 'شهادة الميلاد' },
      { key: 'health', label: 'البطاقة الصحية' },
      { key: 'sh1', label: 'ش1' },
      { key: 'sh2', label: 'ش2' },
      { key: 'sh3', label: 'ش3' },
      { key: 'sh4', label: 'ش4' },
      { key: 'sh5', label: 'ش5' },
      { key: 'sh6', label: 'ش6' },
    ];
    const paged = chunkPages(students, rowsLimit);
    csvHeaders.push('م', 'اسم الطالب', ...docCols.map((d) => d.label), 'ملاحظة');

    const mapDocStatus = (sCode: string | undefined): string => {
      if (sCode === 'ok') return '✓';
      if (sCode === 'partial') return 'صورة';
      if (sCode === 'borrowed') return 'مستعار';
      if (sCode === 'missing') return 'ناقص';
      return '—';
    };

    paged.forEach((slice, pIdx) => {
      const offset = pIdx * rowsLimit;
      const bodyRows = slice
        .map((st, i) => {
          const docs = state.archiveDocs[st.id] || {};
          const vals = docCols.map((d) => mapDocStatus(docs[d.key]?.st));
          csvRows.push([offset + i + 1, st.name, ...vals, '']);
          return `
            <tr>
              <td class="tabular-nums">${offset + i + 1}</td>
              <td class="name-col">${escapeHtml(st.name)}</td>
              ${vals
                .map((v) => `<td style="${v === 'ناقص' ? 'color:#b91c1c;font-weight:800;' : v === '✓' ? 'color:#15803d;font-weight:800;' : ''}">${v}</td>`)
                .join('')}
              <td></td>
            </tr>
          `;
        })
        .join('');

      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `سجل الأرشيف والوثائق الثبوتية — ${yearLabel}`,
            subtitle: `الصف/الشعبة: ${classScopeLabel} · صفحة ${pIdx + 1} من ${paged.length}`,
            refCode: 'ARC-DOC',
          }) : ''}
          <table class="ot-table">
            <thead>
              <tr>
                <th>م</th>
                <th style="min-width:140px;">اسم الطالب/ـة</th>
                ${docCols.map((d) => `<th>${escapeHtml(d.label)}</th>`).join('')}
                <th>ملاحظة</th>
              </tr>
            </thead>
            <tbody>${bodyRows || '<tr><td colspan="12">لا توجد بيانات</td></tr>'}</tbody>
          </table>
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `${rowsLimit} سطر/صفحة`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #14: community_contributions_sheet — A4 Portrait, 60/page (30 right + 30 left)
  // ---------------------------------------------------------------------------
  else if (templateId === 'community_contributions_sheet') {
    const perPage = layout.splitColumns === 2 ? rowsLimit * 2 : rowsLimit;
    const paged = chunkPages(students, perPage);
    csvHeaders.push('م', 'اسم الطالب', 'المبلغ / الحالة', 'الرصيد (له / عليه)');

    const renderHalfTable = (slice: StudentRecord[], startNum: number) => {
      const rows = slice
        .map((st, idx) => {
          const acc = state.financeAccounts.find((a) => a.studentId === st.id);
          const sym = acc ? CURRENCY_SYMBOLS[acc.currency] : 'ر.ي';
          const sum = acc ? calcAccountSummary(acc.entries) : { paid: 0, waivers: 0, absBal: 0, dir: 'zero' as const };
          const statusText = sum.paid + sum.waivers > 0 ? `${(sum.paid + sum.waivers).toLocaleString()} ${sym}` : 'غير مسدد';
          const balText =
            sum.dir === 'alayh'
              ? `عليه ${sum.absBal.toLocaleString()} ${sym}`
              : sum.dir === 'lahu'
                ? `له ${sum.absBal.toLocaleString()} ${sym}`
                : '0 (خالص)';
          csvRows.push([startNum + idx, st.name, statusText, balText]);
          return `
            <tr>
              <td class="tabular-nums">${startNum + idx}</td>
              <td class="name-col">${escapeHtml(st.name)}</td>
              <td class="tabular-nums">${escapeHtml(statusText)}</td>
              <td class="tabular-nums" style="${sum.dir === 'alayh' ? 'color:#b91c1c;font-weight:700;' : sum.dir === 'lahu' ? 'color:#15803d;font-weight:700;' : ''}">${escapeHtml(balText)}</td>
            </tr>
          `;
        })
        .join('');
      return `
        <table class="ot-table ultra" style="margin-top:0;">
          <thead>
            <tr>
              <th>م</th>
              <th>اسم الطالب/ـة</th>
              <th>المبلغ / الحالة</th>
              <th>الرصيد (له / عليه)</th>
            </tr>
          </thead>
          <tbody>${rows || '<tr><td colspan="4">—</td></tr>'}</tbody>
        </table>
      `;
    };

    paged.forEach((slice, pIdx) => {
      const half = rowsLimit;
      const rightHalf = slice.slice(0, half);
      const leftHalf = layout.splitColumns === 2 ? slice.slice(half, half * 2) : [];
      const tableBody =
        layout.splitColumns === 2
          ? `<div class="ot-split-60">
              <div>${renderHalfTable(rightHalf, pIdx * perPage + 1)}</div>
              <div>${renderHalfTable(leftHalf, pIdx * perPage + half + 1)}</div>
            </div>`
          : `<div style="margin-top:6px;">${renderHalfTable(rightHalf, pIdx * perPage + 1)}</div>`;
      pages.push(`
        <div class="ot-page ot-page-break">
          ${shouldShowHeader(pIdx) ? buildOfficialHeaderHtml({
            letterhead: state.letterhead,
            title: `كشف المساهمة المجتمعية والذمم — ${yearLabel}`,
            subtitle: layout.splitColumns === 2
              ? `نموذج توفير الورق: ${perPage} طالباً في الصفحة (${half} يمين + ${half} يسار) · صفحة ${pIdx + 1}/${paged.length}`
              : `قائمة عمود واحدة: ${perPage} طالباً في الصفحة · صفحة ${pIdx + 1}/${paged.length}`,
            refCode: `FIN-${perPage}`,
          }) : ''}
          ${tableBody}
          ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          ${pageFooterNum(pIdx, paged.length, `${perPage} طالباً/صفحة`)}
        </div>
      `);
    });
  }

  // ---------------------------------------------------------------------------
  // #15: top_ten_students_report — A4 Portrait, auto "مكرر" on ties
  // ---------------------------------------------------------------------------
  else if (templateId === 'top_ten_students_report') {
    const top10 = rankedAnnual.slice(0, 10);
    csvHeaders.push('الترتيب', 'اسم الطالب', 'الشعبة', 'المجموع الكلي', 'النسبة المئوية %', 'التقدير');

    const bodyRows = top10
      .map((r) => {
        const gradeText = arabicGradeLabel(r.item.pctAnnual);
        csvRows.push([r.rankLabel, r.item.student.name, r.item.student.grade, r.item.sumAnnual, r.item.pctAnnual, gradeText]);
        return `
          <tr>
            <td class="tabular-nums"><strong>${escapeHtml(r.rankLabel)}</strong></td>
            <td class="name-col">${escapeHtml(r.item.student.name)}</td>
            <td>${escapeHtml(r.item.student.grade)}</td>
            <td class="tabular-nums"><strong><span dir="ltr">${r.item.sumAnnual} / ${r.item.maxAnnual}</span></strong></td>
            <td class="tabular-nums">${r.item.pctAnnual}%</td>
            <td>${escapeHtml(gradeText)}</td>
          </tr>
        `;
      })
      .join('');

    pages.push(`
      <div class="ot-page ot-page-break">
        ${buildOfficialHeaderHtml({
          letterhead: state.letterhead,
          title: `كشف العشرة الأوائل الرسمي — ${yearLabel}`,
          subtitle: `النطاق: ${classScopeLabel} · تُضاف كلمة «مكرر» تلقائياً عند تساوي المجموع`,
          refCode: 'TOP-10',
        })}
        <table class="ot-table">
          <thead>
            <tr>
              <th>الترتيب</th>
              <th style="min-width:160px;">اسم الطالب/ـة رباعياً</th>
              <th>الشعبة</th>
              <th>المجموع الكلي</th>
              <th>النسبة المئوية %</th>
              <th>التقدير</th>
            </tr>
          </thead>
          <tbody>${bodyRows || '<tr><td colspan="6">لا توجد نتائج</td></tr>'}</tbody>
        </table>
        ${buildOfficialFooterHtml(spec.signatories, showSeal)}
      </div>
    `);
  }

  // ---------------------------------------------------------------------------
  // #16: weekly_timetable_report — A4 Landscape (class OR teacher view)
  // ---------------------------------------------------------------------------
  else if (templateId === 'weekly_timetable_report') {
    const days = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
    const periods = [1, 2, 3, 4, 5, 6, 7];
    const mode = options.timetableMode || 'class';
    const targetClass =
      options.classCode && options.classCode !== 'all' ? options.classCode : state.classes[0]?.code || '2/ث - أ';
    const targetTeacherId = options.teacherId || state.staff.find((u) => u.role === 'معلم')?.id || '';
    const targetTeacherName = state.staff.find((u) => u.id === targetTeacherId)?.name || 'المعلم';

    csvHeaders.push('اليوم', ...periods.map((p) => `الحصة ${p}`));
    const bodyRows = days
      .map((dayName, dayIdx) => {
        const dayCsv: Array<string | number> = [dayName];
        const cells = periods
          .map((p) => {
            const slot =
              mode === 'teacher'
                ? state.timetable.find((t) => t.teacherId === targetTeacherId && t.dayIndex === dayIdx && t.period === p)
                : state.timetable.find((t) => t.classCode === targetClass && t.dayIndex === dayIdx && t.period === p);
            if (!slot) {
              dayCsv.push('—');
              return `<td class="ot-tt-cell"><span class="ot-tt-meta">—</span></td>`;
            }
            const subLine = mode === 'teacher' ? slot.classCode : slot.teacherName;
            dayCsv.push(`${slot.subject} (${subLine})`);
            return `
              <td class="ot-tt-cell">
                <div class="ot-tt-sub">${escapeHtml(slot.subject)}</div>
                <div class="ot-tt-meta">${escapeHtml(subLine)}</div>
              </td>
            `;
          })
          .join('');
        csvRows.push(dayCsv);
        return `<tr><th>${dayName}</th>${cells}</tr>`;
      })
      .join('');

    pages.push(`
      <div class="ot-page ot-page-break">
        ${buildOfficialHeaderHtml({
          letterhead: state.letterhead,
          title:
            mode === 'teacher'
              ? `الجدول المدرسي الأسبوعي للمعلم: ${targetTeacherName}`
              : `الجدول المدرسي الأسبوعي للشعبة: ${targetClass}`,
          subtitle: `العام الدراسي: ${yearLabel} · 6 أيام × 7 حصص`,
          refCode: mode === 'teacher' ? 'TT-TCH' : 'TT-CLS',
        })}
        <table class="ot-table">
          <thead>
            <tr>
              <th style="width:90px;">اليوم</th>
              ${periods.map((p) => `<th>الحصة ${p}</th>`).join('')}
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
        ${buildOfficialFooterHtml(spec.signatories, showSeal)}
      </div>
    `);
  }

  // ---------------------------------------------------------------------------
  // #17: exam_schedule_report — A4 Portrait
  // ---------------------------------------------------------------------------
  else if (templateId === 'exam_schedule_report') {
    const days = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
    const basePeriod = state.examControl.periods[0];
    const startT = basePeriod?.startTime || '08:30';
    const endT = basePeriod?.endTime || '10:30';
    const baseDateStr = basePeriod?.examDate || '2027-01-10';
    const baseDate = new Date(`${baseDateStr}T00:00:00`);

    csvHeaders.push('م', 'اليوم', 'التاريخ', 'الفترة', 'المادة الدراسية', 'من الساعة', 'إلى الساعة', 'ملاحظات');
    const rowsHtml = subjectNames
      .map((sName, idx) => {
        const dt = new Date(baseDate.getTime() + idx * 86400000);
        const dateFormatted = Number.isNaN(dt.getTime())
          ? baseDateStr
          : dt.toISOString().slice(0, 10);
        const dayName = days[idx % days.length];
        csvRows.push([idx + 1, dayName, dateFormatted, shiftLabel, sName, startT, endT, '']);
        return `
          <tr>
            <td class="tabular-nums">${idx + 1}</td>
            <td>${dayName}</td>
            <td class="tabular-nums">${dateFormatted}</td>
            <td>${escapeHtml(shiftLabel)}</td>
            <td class="name-col">${escapeHtml(sName)}</td>
            <td class="tabular-nums">${escapeHtml(startT)}</td>
            <td class="tabular-nums">${escapeHtml(endT)}</td>
            <td></td>
          </tr>
        `;
      })
      .join('');

    pages.push(`
      <div class="ot-page ot-page-break">
        ${buildOfficialHeaderHtml({
          letterhead: state.letterhead,
          title: `جدول مواعيد الاختبارات — ${termLabel} (${yearLabel})`,
          subtitle: `النطاق: ${classScopeLabel}`,
          refCode: 'EXM-SCH',
        })}
        <table class="ot-table">
          <thead>
            <tr>
              <th>م</th>
              <th>اليوم</th>
              <th>التاريخ</th>
              <th>الفترة</th>
              <th style="min-width:140px;">المادة الدراسية</th>
              <th>من الساعة</th>
              <th>إلى الساعة</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || '<tr><td colspan="8">لا توجد مواد مجدولة</td></tr>'}</tbody>
        </table>
        ${buildOfficialFooterHtml(spec.signatories, showSeal)}
      </div>
    `);
  }

  // ---------------------------------------------------------------------------
  // #18: exam_committee_roster — A4 Portrait, 1 independent page per room/committee
  // ---------------------------------------------------------------------------
  else if (templateId === 'exam_committee_roster') {
    const committees = state.examControl.committees;
    csvHeaders.push('اللجنة', 'رقم الجلوس', 'اسم الطالب', 'الصف / الشعبة', 'الرقم السري', 'التوقيع');

    if (committees.length > 0 && state.examControl.assignments.length > 0) {
      for (const com of committees) {
        const seats = state.examControl.assignments.filter((a) => a.roomId === com.roomId && a.committeeNumber === com.committeeNumber);
        const rows = seats
          .map((a, idx) => {
            csvRows.push([com.committeeNumber, a.seatNumber, a.studentName, a.gradeCode, showSecret ? a.secretCode : '****', '']);
            return `
              <tr>
                <td class="tabular-nums">${idx + 1}</td>
                <td class="tabular-nums">${a.seatNumber}</td>
                <td class="name-col">${escapeHtml(a.studentName)}</td>
                <td>${escapeHtml(a.gradeCode)}</td>
                <td class="tabular-nums">${showSecret ? escapeHtml(a.secretCode) : '****'}</td>
                <td style="min-width:95px;"></td>
              </tr>
            `;
          })
          .join('');
        pages.push(`
          <div class="ot-page ot-page-break">
            ${buildOfficialHeaderHtml({
              letterhead: state.letterhead,
              title: `كشف توزيع الطلاب على اللجان - قائمة المناداة`,
              subtitle: `لجنة رقم (${com.committeeNumber}) — ${com.roomName}`,
              refCode: `COM-${com.committeeNumber}`,
            })}
            <div class="ot-meta-strip">
              <span>رقم/اسم القاعة: ${escapeHtml(com.roomName)}</span>
              <span>مقر اللجنة: ${escapeHtml(com.buildingName)} (${escapeHtml(com.floor)})</span>
              <span>الصفوف الممتحنة: ${escapeHtml(com.gradeBreakdown.map((g) => g.gradeLabel).join('، ') || 'متنوع')}</span>
              <span class="tabular-nums">إجمالي الطلاب: ${seats.length}</span>
            </div>
            <table class="ot-table">
              <thead>
                <tr>
                  <th>م</th>
                  <th>رقم الجلوس</th>
                  <th style="min-width:150px;">اسم الطالب/ـة رباعياً</th>
                  <th>الصف / الشعبة</th>
                  <th>الرقم السري</th>
                  <th>توقيع الطالب (الحضور)</th>
                </tr>
              </thead>
              <tbody>${rows || '<tr><td colspan="6">اللجنة خالية</td></tr>'}</tbody>
            </table>
            ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          </div>
        `);
      }
    } else {
      // Fallback: group live students by their classroom so every room gets its own independent page
      const byRoom = new Map<string, StudentRecord[]>();
      for (const st of students) {
        const list = byRoom.get(st.grade) || [];
        list.push(st);
        byRoom.set(st.grade, list);
      }
      let roomIdx = 1;
      for (const [roomName, roomStudents] of byRoom.entries()) {
        const rows = roomStudents
          .map((st, idx) => {
            csvRows.push([roomIdx, st.seat ?? '', st.name, st.grade, showSecret ? st.secret || '' : '****', '']);
            return `
              <tr>
                <td class="tabular-nums">${idx + 1}</td>
                <td class="tabular-nums">${st.seat ?? '—'}</td>
                <td class="name-col">${escapeHtml(st.name)}</td>
                <td>${escapeHtml(st.grade)}</td>
                <td class="tabular-nums">${showSecret ? escapeHtml(st.secret || '—') : '****'}</td>
                <td style="min-width:95px;"></td>
              </tr>
            `;
          })
          .join('');
        pages.push(`
          <div class="ot-page ot-page-break">
            ${buildOfficialHeaderHtml({
              letterhead: state.letterhead,
              title: `كشف توزيع الطلاب على اللجان - قائمة المناداة`,
              subtitle: `لجنة رقم (${roomIdx}) — قاعة ${roomName}`,
              refCode: `COM-${roomIdx}`,
            })}
            <div class="ot-meta-strip">
              <span>رقم/اسم القاعة: قاعة ${escapeHtml(roomName)}</span>
              <span>مقر اللجنة: المبنى الرئيسي</span>
              <span>الصفوف الممتحنة: ${escapeHtml(roomName)}</span>
              <span class="tabular-nums">إجمالي الطلاب: ${roomStudents.length}</span>
            </div>
            <table class="ot-table">
              <thead>
                <tr>
                  <th>م</th>
                  <th>رقم الجلوس</th>
                  <th style="min-width:150px;">اسم الطالب/ـة رباعياً</th>
                  <th>الصف / الشعبة</th>
                  <th>الرقم السري</th>
                  <th>توقيع الطالب (الحضور)</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
            ${buildOfficialFooterHtml(spec.signatories, showSeal)}
          </div>
        `);
        roomIdx++;
      }
      if (!pages.length) {
        pages.push(`<div class="ot-page">لا توجد قاعات أو طلاب لتوليد قوائم المناداة</div>`);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // #19: proctors_distribution_sheet — A4 Landscape, dynamic room columns
  // ---------------------------------------------------------------------------
  else if (templateId === 'proctors_distribution_sheet') {
    const rooms =
      state.examControl.committees.length > 0
        ? state.examControl.committees.map((c, idx) => ({ num: idx + 1, name: c.roomName }))
        : state.classes.map((c, idx) => ({ num: idx + 1, name: c.code }));
    const staffPool = state.staff.filter((u) => u.active);
    const days = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];

    csvHeaders.push('اليوم والتاريخ', 'الفترة / المادة', ...rooms.map((r) => `اللجنة (${r.num})`));
    const baseDate = new Date('2027-01-10T00:00:00');
    const bodyRows = subjectNames
      .slice(0, 6)
      .map((sName, rowIdx) => {
        const dt = new Date(baseDate.getTime() + rowIdx * 86400000).toISOString().slice(0, 10);
        const dayLabel = `${days[rowIdx % days.length]} ${dt}`;
        const periodLabel = `${shiftLabel} / ${sName}`;
        const csvLine: Array<string | number> = [dayLabel, periodLabel];
        const cells = rooms
          .map((_, rIdx) => {
            const p1 = staffPool[(rowIdx + rIdx) % Math.max(1, staffPool.length)]?.name || '—';
            const p2 = staffPool[(rowIdx + rIdx + 1) % Math.max(1, staffPool.length)]?.name || '—';
            csvLine.push(`أساسي: ${p1} | احتياط: ${p2}`);
            return `
              <td class="ot-tt-cell">
                <div class="ot-tt-sub">${escapeHtml(p1)}</div>
                <div class="ot-tt-meta">احتياط: ${escapeHtml(p2)}</div>
              </td>
            `;
          })
          .join('');
        csvRows.push(csvLine);
        return `
          <tr>
            <td class="tabular-nums"><strong>${escapeHtml(dayLabel)}</strong></td>
            <td>${escapeHtml(periodLabel)}</td>
            ${cells}
          </tr>
        `;
      })
      .join('');

    pages.push(`
      <div class="ot-page ot-page-break">
        ${buildOfficialHeaderHtml({
          letterhead: state.letterhead,
          title: `جدول توزيع المراقبين على اللجان — ${termLabel} (${yearLabel})`,
          subtitle: `عدد اللجان: ${rooms.length} لجنة (مراقب أساسي + مراقب احتياطي لكل لجنة)`,
          refCode: 'PRC-DIST',
        })}
        <table class="ot-table compact">
          <thead>
            <tr>
              <th>اليوم والتاريخ</th>
              <th>الفترة / المادة</th>
              ${rooms.map((r) => `<th>اللجنة (${r.num})<br/><small>${escapeHtml(r.name)}</small></th>`).join('')}
            </tr>
          </thead>
          <tbody>${bodyRows || '<tr><td colspan="4">لا توجد لجان مفعّلة</td></tr>'}</tbody>
        </table>
        ${buildOfficialFooterHtml(spec.signatories, showSeal)}
      </div>
    `);
  }

  return {
    spec,
    title: spec.title,
    paperSize: layout.paperSize,
    orientation: layout.orientation,
    marginMm: layout.marginMm,
    effectiveLayout: layout,
    bodyHtml: pages.join(''),
    extraCss: buildBaseTemplateCss(layout),
    recordCount: students.length,
    pageCount: pages.length,
    csvHeaders,
    csvRows,
  };
}
