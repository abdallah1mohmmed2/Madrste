import type {
  AcademicBranch,
  AcademicStage,
  GradeAuditCommittee,
  GradeClassRecord,
  GradeLevel,
  GradeStageKey,
  GradeSubjectConfig,
  GradeTrack,
  Section,
  SectionShift,
  StaffMember,
  Subject,
  SubjectRecord,
  SubjectSchemaCol,
  TextbookSubject,
} from './types';

export interface AcademicStructureSnapshot {
  gradeLevels: GradeLevel[];
  sections: Section[];
  subjectCatalog: Subject[];
  gradeSubjectConfigs: GradeSubjectConfig[];
  gradeAuditCommittees: Record<string, GradeAuditCommittee>;
  classes: GradeClassRecord[];
  subjects: SubjectRecord[];
  textbookSubjects: TextbookSubject[];
  staff?: StaffMember[];
}

export const STAGE_LABELS: Record<GradeStageKey, string> = {
  basic: 'المرحلة الأساسية',
  secondary: 'المرحلة الثانوية',
};

export const TRACK_LABELS: Record<GradeTrack, string> = {
  general: 'عام',
  scientific: 'علمي',
  literary: 'أدبي',
};

export const SHIFT_LABELS: Record<SectionShift, string> = {
  morning: 'الصباحية',
  evening: 'المسائية',
};

export function formatStageLabel(stage: GradeStageKey): string {
  return STAGE_LABELS[stage] || stage;
}

export function formatTrackLabel(track: GradeTrack): string {
  return TRACK_LABELS[track] || track;
}

export function formatShiftLabel(shift: SectionShift): string {
  return SHIFT_LABELS[shift] || shift;
}

export function stageKeyToAcademicStage(stage: GradeStageKey, legacyGradeNum: number): AcademicStage {
  if (stage === 'secondary') return 'ثانوي';
  if (legacyGradeNum >= 7 && legacyGradeNum <= 9) return 'إعدادي';
  return 'أساسي';
}

export function academicStageToStageKey(stage: AcademicStage): GradeStageKey {
  return stage === 'ثانوي' ? 'secondary' : 'basic';
}

export function buildGradeSubjectConfigId(gradeLevelId: string, subjectKey: string): string {
  return `gsc_${gradeLevelId}_${subjectKey}`;
}

export function buildGradeSubjectCols(cfg: GradeSubjectConfig): SubjectSchemaCol[] {
  const cwMax = cfg.term1CourseworkMax > 0 ? cfg.term1CourseworkMax : Math.round(cfg.maxScore * 0.2);
  const examMax = cfg.term1ExamMax > 0 ? cfg.term1ExamMax : Math.max(0, Math.round(cfg.maxScore * 0.3));
  const writtenMax = Math.max(1, Math.round(cwMax * 0.5));
  const oralMax = Math.max(0, Math.round(cwMax * 0.2));
  const hwMax = Math.max(0, Math.round(cwMax * 0.15));
  const discMax = Math.max(0, cwMax - writtenMax - oralMax - hwMax);
  return [
    { key: 'written', label: 'تحريري', max: writtenMax, bulk: false },
    { key: 'oral', label: 'شفهي', max: oralMax, bulk: true },
    { key: 'homework', label: 'واجبات', max: hwMax, bulk: true },
    { key: 'discipline', label: 'مواظبة', max: discMax, bulk: true },
    { key: 'term1Exam', label: 'اختبار ف1', max: examMax, bulk: false },
  ];
}

export function computeTermBreakdownTotal(cfg: Pick<
  GradeSubjectConfig,
  'term1CourseworkMax' | 'term1ExamMax' | 'term2CourseworkMax' | 'term2ExamMax'
>): number {
  return (
    Number(cfg.term1CourseworkMax || 0) +
    Number(cfg.term1ExamMax || 0) +
    Number(cfg.term2CourseworkMax || 0) +
    Number(cfg.term2ExamMax || 0)
  );
}

export const YEMENI_GRADING_PRESETS = {
  yemeni_50_50: {
    label: 'نقل يمني (20 أعمال + 30 اختبار × فصلين = 100)',
    term1CourseworkMax: 20,
    term1ExamMax: 30,
    term2CourseworkMax: 20,
    term2ExamMax: 30,
    controlCourseworkMax: 40,
    controlExamMax: 60,
    finalPaperMinPct: 30,
    passingPct: 50,
  },
  final_40_60: {
    label: 'أعمال سنة + اختبار نهائي (40 + 60 = 100)',
    term1CourseworkMax: 20,
    term1ExamMax: 20,
    term2CourseworkMax: 0,
    term2ExamMax: 60,
    controlCourseworkMax: 40,
    controlExamMax: 60,
    finalPaperMinPct: 30,
    passingPct: 50,
  },
} as const;

export function getGradeGradingPolicy(grade?: Pick<GradeLevel, 'gradingPreset' | 'finalPaperMinPct' | 'isMinisterial'> | null) {
  const presetKey = grade?.gradingPreset || 'yemeni_50_50';
  const preset = YEMENI_GRADING_PRESETS[presetKey];
  return {
    presetKey,
    ...preset,
    finalPaperMinPct: Number.isFinite(grade?.finalPaperMinPct) ? Number(grade?.finalPaperMinPct) : preset.finalPaperMinPct,
    isMinisterial: Boolean(grade?.isMinisterial),
  };
}

export function resolveGradePolicyForStudent(
  state: Pick<AcademicStructureSnapshot, 'sections' | 'gradeLevels'>,
  student?: { grade?: string } | null
) {
  const sec = student?.grade
    ? state.sections.find((x) => x.code === student.grade)
    : undefined;
  const grade = sec
    ? state.gradeLevels.find((g) => g.id === sec.gradeLevelId)
    : undefined;
  return getGradeGradingPolicy(grade);
}

export interface YemeniCurriculumSubjectItem {
  key: string;
  name: string;
  weeklyHours: number;
  maxScore: number;
  minPassingScore: number;
  isCountedInTotal: boolean;
  hasTextbook: boolean;
}

export interface YemeniCurriculumTemplate {
  key: string;
  label: string;
  description: string;
  stage: GradeStageKey;
  track: GradeTrack;
  subjects: YemeniCurriculumSubjectItem[];
}

export const YEMENI_CURRICULUM_TEMPLATES: YemeniCurriculumTemplate[] = [
  {
    key: 'basic_1_3',
    label: 'الأساسي المبكر (الأول – الثالث الأساسي)',
    description: 'خطة المواد الأساسية المعتمدة للصفوف 1–3 أساسي مع الأنشطة غير الداخلة في المجموع.',
    stage: 'basic',
    track: 'general',
    subjects: [
      { key: 'quran', name: 'القرآن الكريم', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'islamic', name: 'التربية الإسلامية', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'arabic', name: 'اللغة العربية', weeklyHours: 8, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'math', name: 'الرياضيات', weeklyHours: 5, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'science', name: 'العلوم', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'art', name: 'التربية الفنية', weeklyHours: 2, maxScore: 50, minPassingScore: 25, isCountedInTotal: false, hasTextbook: false },
      { key: 'sport', name: 'التربية البدنية', weeklyHours: 1, maxScore: 50, minPassingScore: 25, isCountedInTotal: false, hasTextbook: false },
    ],
  },
  {
    key: 'basic_4_6',
    label: 'الأساسي الأوسط (الرابع – السادس الأساسي)',
    description: 'تشمل الدراسات الاجتماعية والوطنية إلى جانب المواد الأساسية.',
    stage: 'basic',
    track: 'general',
    subjects: [
      { key: 'quran', name: 'القرآن الكريم', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'islamic', name: 'التربية الإسلامية', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'arabic', name: 'اللغة العربية', weeklyHours: 7, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'math', name: 'الرياضيات', weeklyHours: 5, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'science', name: 'العلوم', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'social', name: 'الدراسات الاجتماعية', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'national', name: 'التربية الوطنية', weeklyHours: 1, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'art', name: 'التربية الفنية', weeklyHours: 1, maxScore: 50, minPassingScore: 25, isCountedInTotal: false, hasTextbook: false },
    ],
  },
  {
    key: 'basic_7_9',
    label: 'الأساسي الأعلى (السابع – التاسع الأساسي)',
    description: 'تتضمن اللغة الإنجليزية وتُجهّز طلاب التاسع للشهادة الوزارية الأساسية.',
    stage: 'basic',
    track: 'general',
    subjects: [
      { key: 'quran', name: 'القرآن الكريم', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'islamic', name: 'التربية الإسلامية', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'arabic', name: 'اللغة العربية', weeklyHours: 6, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'english', name: 'اللغة الإنجليزية', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'math', name: 'الرياضيات', weeklyHours: 5, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'science', name: 'العلوم', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'social', name: 'الدراسات الاجتماعية', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'national', name: 'التربية الوطنية', weeklyHours: 1, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'computer', name: 'الحاسوب', weeklyHours: 2, maxScore: 50, minPassingScore: 25, isCountedInTotal: false, hasTextbook: true },
    ],
  },
  {
    key: 'sec_10_general',
    label: 'الأول الثانوي (مسار عام)',
    description: 'المواد المشتركة للعلوم والآداب قبل التخصص في الثاني الثانوي.',
    stage: 'secondary',
    track: 'general',
    subjects: [
      { key: 'quran', name: 'القرآن الكريم', weeklyHours: 2, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'islamic', name: 'التربية الإسلامية', weeklyHours: 2, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'arabic', name: 'اللغة العربية', weeklyHours: 5, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'english', name: 'اللغة الإنجليزية', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'math', name: 'الرياضيات', weeklyHours: 5, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'physics', name: 'الفيزياء', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'chemistry', name: 'الكيمياء', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'biology', name: 'الأحياء', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'history', name: 'التاريخ', weeklyHours: 2, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'geography', name: 'الجغرافيا', weeklyHours: 2, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'computer', name: 'الحاسوب', weeklyHours: 1, maxScore: 50, minPassingScore: 25, isCountedInTotal: false, hasTextbook: true },
    ],
  },
  {
    key: 'sec_11_12_sci',
    label: 'الثاني والثالث الثانوي (القسم العلمي)',
    description: 'الخطة العلمية الرسمية المعتمدة في المدارس الثانوية اليمنية.',
    stage: 'secondary',
    track: 'scientific',
    subjects: [
      { key: 'quran', name: 'القرآن الكريم', weeklyHours: 2, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'islamic', name: 'التربية الإسلامية', weeklyHours: 2, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'arabic', name: 'اللغة العربية', weeklyHours: 5, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'english', name: 'اللغة الإنجليزية', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'math', name: 'الرياضيات', weeklyHours: 6, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'physics', name: 'الفيزياء', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'chemistry', name: 'الكيمياء', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'biology', name: 'الأحياء', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
    ],
  },
  {
    key: 'sec_11_12_lit',
    label: 'الثاني والثالث الثانوي (القسم الأدبي)',
    description: 'الخطة الأدبية الرسمية المعتمدة في المدارس الثانوية اليمنية.',
    stage: 'secondary',
    track: 'literary',
    subjects: [
      { key: 'quran', name: 'القرآن الكريم', weeklyHours: 2, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'islamic', name: 'التربية الإسلامية', weeklyHours: 2, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'arabic', name: 'اللغة العربية', weeklyHours: 6, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'english', name: 'اللغة الإنجليزية', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'history', name: 'التاريخ', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'geography', name: 'الجغرافيا', weeklyHours: 4, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'philosophy', name: 'الفلسفة والمنطق', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'psychology', name: 'علم النفس والاجتماع', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
      { key: 'math', name: 'الرياضيات الأساسية', weeklyHours: 3, maxScore: 100, minPassingScore: 50, isCountedInTotal: true, hasTextbook: true },
    ],
  },
];

export function suggestTemplateKeyForGrade(grade: Pick<GradeLevel, 'stage' | 'track' | 'legacyGradeNum'>): string {
  if (grade.stage === 'basic') {
    if (grade.legacyGradeNum <= 3) return 'basic_1_3';
    if (grade.legacyGradeNum <= 6) return 'basic_4_6';
    return 'basic_7_9';
  }
  if (grade.legacyGradeNum <= 10) return 'sec_10_general';
  return grade.track === 'literary' ? 'sec_11_12_lit' : 'sec_11_12_sci';
}

/**
 * Generates the official Yemeni academic ladder:
 * Grades 1–9 (التعليم الأساسي - عام, with 9th flagged ministerial),
 * Grade 10 (الأول الثانوي - عام),
 * Grades 11–12 (الثاني والثالث الثانوي - علمي / أدبي, with 3rd Secondary flagged ministerial).
 */
export function buildDefaultGradeLadder(): GradeLevel[] {
  return [
    { id: 'GRD-01', name: 'الأول الأساسي', code: '1/أ', order: 1, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-02', legacyGradeNum: 1, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-02', name: 'الثاني الأساسي', code: '2/أ', order: 2, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-03', legacyGradeNum: 2, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-03', name: 'الثالث الأساسي', code: '3/أ', order: 3, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-04', legacyGradeNum: 3, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-04', name: 'الرابع الأساسي', code: '4/أ', order: 4, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-05', legacyGradeNum: 4, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-05', name: 'الخامس الأساسي', code: '5/أ', order: 5, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-06', legacyGradeNum: 5, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-06', name: 'السادس الأساسي', code: '6/أ', order: 6, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-07', legacyGradeNum: 6, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-07', name: 'السابع الأساسي', code: '7/أ', order: 7, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-08', legacyGradeNum: 7, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-08', name: 'الثامن الأساسي', code: '8/أ', order: 8, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-09', legacyGradeNum: 8, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-09', name: 'التاسع الأساسي', code: '9/أ', order: 9, stage: 'basic', track: 'general', isActive: false, nextGradeId: 'GRD-10', legacyGradeNum: 9, isMinisterial: true, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-10', name: 'الأول الثانوي', code: '1/ث', order: 10, stage: 'secondary', track: 'general', isActive: true, nextGradeId: 'GRD-11-SCI', legacyGradeNum: 10, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-11-SCI', name: 'الثاني الثانوي - علمي', code: '2/ث', order: 11, stage: 'secondary', track: 'scientific', isActive: true, nextGradeId: 'GRD-12-SCI', legacyGradeNum: 11, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-11-LIT', name: 'الثاني الثانوي - أدبي', code: '2/ث-أدبي', order: 12, stage: 'secondary', track: 'literary', isActive: false, nextGradeId: 'GRD-12-LIT', legacyGradeNum: 11, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-12-SCI', name: 'الثالث الثانوي - علمي', code: '3/ث', order: 13, stage: 'secondary', track: 'scientific', isActive: true, nextGradeId: null, legacyGradeNum: 12, isMinisterial: true, gradingPreset: 'yemeni_50_50' },
    { id: 'GRD-12-LIT', name: 'الثالث الثانوي - أدبي', code: '3/ث-أدبي', order: 14, stage: 'secondary', track: 'literary', isActive: false, nextGradeId: null, legacyGradeNum: 12, isMinisterial: true, gradingPreset: 'yemeni_50_50' },
  ];
}

function extractSectionShortName(code: string): string {
  const parts = code.split('-');
  if (parts.length >= 2) {
    const tail = parts[parts.length - 1].trim();
    if (tail) return tail;
  }
  const slashParts = code.split('/');
  if (slashParts.length >= 2) {
    const tail = slashParts[slashParts.length - 1].trim();
    if (tail && tail !== 'ث' && tail !== 'ب' && tail !== 'م') return tail;
  }
  return 'أ';
}

export function migrateLegacyToAcademicStructure(input: {
  classes: GradeClassRecord[];
  subjects: SubjectRecord[];
  textbookSubjects: TextbookSubject[];
  staff?: StaffMember[];
}): {
  gradeLevels: GradeLevel[];
  sections: Section[];
  subjectCatalog: Subject[];
  gradeSubjectConfigs: GradeSubjectConfig[];
  gradeAuditCommittees: Record<string, GradeAuditCommittee>;
} {
  const gradeLevels = buildDefaultGradeLadder();
  const findGradeForClass = (cls: GradeClassRecord): GradeLevel => {
    const byNum = gradeLevels.find(
      (g) => g.legacyGradeNum === cls.gradeNum && (g.track === 'general' || g.track === 'scientific')
    );
    if (byNum) return byNum;
    const byStage = gradeLevels.find(
      (g) => g.stage === academicStageToStageKey(cls.stage) && g.legacyGradeNum === cls.gradeNum
    );
    return byStage || gradeLevels[0];
  };

  // Activate every grade that already has sections
  const sections: Section[] = input.classes.map((cls) => {
    const grade = findGradeForClass(cls);
    grade.isActive = true;
    const homeroomTeacher = input.staff?.find((m) => m.scope === cls.code);
    return {
      id: cls.id,
      gradeLevelId: grade.id,
      name: extractSectionShortName(cls.code),
      code: cls.code,
      shift: 'morning',
      roomHall: cls.location || `قاعة ${cls.code}`,
      capacity: cls.capacity || 35,
      homeroomTeacherId: homeroomTeacher?.id || null,
      branch: cls.branch,
      location: cls.location,
      mapPin: cls.mapPin,
      isActive: true,
    };
  });

  const textbookByKey = new Map(input.textbookSubjects.map((b) => [b.key, b]));

  const subjectCatalog: Subject[] = input.subjects.map((sub) => ({
    key: sub.key,
    name: sub.name,
    defaultWeeklyHours: sub.weeklyHours || 4,
    hasTextbook: Boolean(sub.hasTextbook || textbookByKey.has(sub.key)),
    isActive: true,
  }));

  const gradeSubjectConfigs: GradeSubjectConfig[] = [];
  const activeGradeSet = new Set(gradeLevels.filter((g) => g.isActive).map((g) => g.id));

  for (const grade of gradeLevels) {
    const gradeSectionCodes = new Set(
      sections.filter((sec) => sec.gradeLevelId === grade.id).map((sec) => sec.code)
    );
    for (const sub of input.subjects) {
      const attached =
        gradeSectionCodes.size > 0
          ? sub.gradeCodes.some((code) => gradeSectionCodes.has(code))
          : activeGradeSet.has(grade.id) &&
            (grade.stage === 'secondary' ? true : ['math', 'quran', 'arabic', 'english'].includes(sub.key));
      if (!attached) continue;

      const book = textbookByKey.get(sub.key);
      gradeSubjectConfigs.push({
        id: buildGradeSubjectConfigId(grade.id, sub.key),
        gradeLevelId: grade.id,
        subjectKey: sub.key,
        isActive: true,
        weeklyHours: sub.weeklyHours || 4,
        maxScore: 100,
        minPassingScore: 50,
        term1CourseworkMax: 20,
        term1ExamMax: 30,
        term2CourseworkMax: 20,
        term2ExamMax: 30,
        isCountedInTotal: true,
        textbookTitle: book ? `كتاب ${book.name}` : sub.hasTextbook ? `كتاب ${sub.name}` : undefined,
        textbookPrice: book?.price ?? (sub.hasTextbook ? 2000 : 0),
        textbookStockNew: book?.newStock ?? (sub.hasTextbook ? 30 : 0),
        textbookStockUsed: book?.usedStock ?? 0,
      });
    }
  }

  const gradeAuditCommittees: Record<string, GradeAuditCommittee> = {};
  for (const grade of gradeLevels) {
    if (!grade.isActive) continue;
    gradeAuditCommittees[grade.id] = {
      gradeLevelId: grade.id,
      chairName: 'رئيس الكنترول / المشرف الأكاديمي',
      reviewerIds: [],
      approvalStatus: 'draft',
      lastReviewedAt: null,
      notes: '',
    };
  }

  return {
    gradeLevels,
    sections,
    subjectCatalog,
    gradeSubjectConfigs,
    gradeAuditCommittees,
  };
}

/**
 * Checks whether setting grade.nextGradeId = targetId creates a cycle.
 */
export function detectRolloverCycle(
  gradeLevels: GradeLevel[],
  gradeId: string,
  candidateNextId: string | null
): boolean {
  if (!candidateNextId) return false;
  if (candidateNextId === gradeId) return true;
  const byId = new Map(gradeLevels.map((g) => [g.id, g]));
  const visited = new Set<string>([gradeId]);
  let cursor: string | null = candidateNextId;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = byId.get(cursor)?.nextGradeId ?? null;
  }
  return false;
}

export function validateGradeLevelInput(
  input: {
    name: string;
    code: string;
    stage: GradeStageKey;
    track: GradeTrack;
    nextGradeId: string | null;
    legacyGradeNum: number;
  },
  existing: GradeLevel[],
  editingId?: string
): { ok: boolean; error?: string } {
  const name = input.name.trim();
  const code = input.code.trim();
  if (name.length < 2) {
    return { ok: false, error: 'أدخل اسم الصف الدراسي (حرفان على الأقل).' };
  }
  if (!code) {
    return { ok: false, error: 'أدخل رمز الصف المختصر (مثل: 1/ث أو 4/ب).' };
  }
  const dup = existing.find(
    (g) => g.id !== editingId && g.code.trim().toLowerCase() === code.toLowerCase()
  );
  if (dup) {
    return { ok: false, error: `رمز الصف (${code}) مستخدم بالفعل في (${dup.name}).` };
  }
  if (editingId && detectRolloverCycle(existing, editingId, input.nextGradeId)) {
    return { ok: false, error: 'رابط الترحيل السنوي يؤدي إلى حلقة دائرية غير صالحة.' };
  }
  if (input.legacyGradeNum < 1 || input.legacyGradeNum > 12) {
    return { ok: false, error: 'رقم المستوى الدراسي يجب أن يكون بين 1 و 12.' };
  }
  return { ok: true };
}

export function validateSectionInput(
  input: {
    gradeLevelId: string;
    name: string;
    code: string;
    capacity: number;
    roomHall: string;
    shift: SectionShift;
    branch: AcademicBranch;
  },
  existingSections: Section[],
  editingId?: string
): { ok: boolean; error?: string } {
  const name = input.name.trim();
  const code = input.code.trim();
  if (!name) return { ok: false, error: 'أدخل اسم الشعبة (مثل: أ، ب، ج).' };
  if (!code) return { ok: false, error: 'أدخل رمز الشعبة الفريد.' };
  const dup = existingSections.find(
    (sec) => sec.id !== editingId && sec.code.trim().toLowerCase() === code.toLowerCase()
  );
  if (dup) {
    return { ok: false, error: `رمز الشعبة (${code}) مسجل مسبقاً.` };
  }
  if (!Number.isFinite(input.capacity) || input.capacity < 1 || input.capacity > 200) {
    return { ok: false, error: 'السعة الاستيعابية يجب أن تكون بين 1 و 200 طالب.' };
  }
  return { ok: true };
}

export function validateGradeSubjectConfig(cfg: GradeSubjectConfig): { ok: boolean; error?: string } {
  if (cfg.maxScore <= 0 || cfg.maxScore > 1000) {
    return { ok: false, error: 'النهاية العظمى للمادة يجب أن تكون بين 1 و 1000.' };
  }
  if (cfg.minPassingScore < 0 || cfg.minPassingScore > cfg.maxScore) {
    return { ok: false, error: 'درجة النجاح الصغرى لا يمكن أن تتجاوز النهاية العظمى.' };
  }
  const termTotal = computeTermBreakdownTotal(cfg);
  if (termTotal !== cfg.maxScore) {
    return {
      ok: false,
      error: `مجموع توزيع الفصلين (${termTotal}) لا يساوي النهاية العظمى (${cfg.maxScore}).`,
    };
  }
  if (cfg.weeklyHours < 0 || cfg.weeklyHours > 30) {
    return { ok: false, error: 'عدد الحصص الأسبوعية غير صالح.' };
  }
  return { ok: true };
}

/**
 * Rebuilds legacy read projections (`classes`, `subjects`, `textbookSubjects`) strictly from
 * the normalized Single Source of Truth (`gradeLevels`, `sections`, `subjectCatalog`, `gradeSubjectConfigs`).
 * Guarantees ALL downstream screens & 19 PDF/Excel reports reflect updates instantly.
 */
export function syncLegacyProjectionsFromAcademicConfig(state: AcademicStructureSnapshot): void {
  const activeGradesOrdered = [...state.gradeLevels]
    .filter((g) => g.isActive)
    .sort((a, b) => a.order - b.order);
  const gradeById = new Map(state.gradeLevels.map((g) => [g.id, g]));

  // 1. Project active sections into `state.classes`
  const nextClasses: GradeClassRecord[] = [];
  for (const grade of activeGradesOrdered) {
    const gradeSections = state.sections.filter(
      (sec) => sec.gradeLevelId === grade.id && sec.isActive
    );
    for (const sec of gradeSections) {
      nextClasses.push({
        id: sec.id,
        code: sec.code,
        label: `الصف ${grade.name} (${sec.code})`,
        stage: stageKeyToAcademicStage(grade.stage, grade.legacyGradeNum),
        gradeNum: grade.legacyGradeNum,
        branch: sec.branch,
        capacity: sec.capacity,
        location: sec.roomHall || sec.location || undefined,
        mapPin: sec.mapPin,
      });
    }
  }
  state.classes = nextClasses;

  // 2. Project active catalog subjects + gradeSubjectConfigs into `state.subjects`
  const activeConfigs = state.gradeSubjectConfigs.filter((c) => c.isActive);
  const nextSubjects: SubjectRecord[] = [];
  for (const sub of state.subjectCatalog) {
    if (!sub.isActive) continue;
    const subConfigs = activeConfigs.filter(
      (c) => c.subjectKey === sub.key && gradeById.get(c.gradeLevelId)?.isActive
    );
    const gradeCodes: string[] = [];
    for (const cfg of subConfigs) {
      const secs = state.sections.filter(
        (sec) => sec.gradeLevelId === cfg.gradeLevelId && sec.isActive
      );
      for (const sec of secs) {
        if (!gradeCodes.includes(sec.code)) {
          gradeCodes.push(sec.code);
        }
      }
    }
    const representativeCfg = subConfigs[0];
    const cols = representativeCfg
      ? buildGradeSubjectCols(representativeCfg)
      : [
          { key: 'written', label: 'تحريري', max: 20, bulk: false },
          { key: 'oral', label: 'شفهي', max: 10, bulk: true },
          { key: 'homework', label: 'واجبات', max: 5, bulk: true },
          { key: 'discipline', label: 'مواظبة', max: 5, bulk: true },
        ];
    nextSubjects.push({
      key: sub.key,
      name: sub.name,
      weeklyHours: representativeCfg?.weeklyHours ?? sub.defaultWeeklyHours,
      gradeCodes,
      cols,
      hasTextbook: sub.hasTextbook,
    });
  }
  state.subjects = nextSubjects;

  // 3. Project textbook-enabled subjects into `state.textbookSubjects`
  const existingBooks = new Map(state.textbookSubjects.map((b) => [b.key, b]));
  const nextBooks: TextbookSubject[] = [];
  for (const sub of state.subjectCatalog) {
    if (!sub.isActive || !sub.hasTextbook) continue;
    const firstCfg = activeConfigs.find((c) => c.subjectKey === sub.key);
    const prev = existingBooks.get(sub.key);
    nextBooks.push({
      key: sub.key,
      name: sub.name,
      newStock: firstCfg?.textbookStockNew ?? prev?.newStock ?? 30,
      usedStock: firstCfg?.textbookStockUsed ?? prev?.usedStock ?? 0,
      price: firstCfg?.textbookPrice ?? prev?.price ?? 2000,
    });
  }
  state.textbookSubjects = nextBooks;
}

/**
 * Pure read-only Repository (Single Source of Truth consumer API)
 */
export const GradesConfigRepository = {
  getAllGradeLevels(state: Pick<AcademicStructureSnapshot, 'gradeLevels'>): GradeLevel[] {
    return [...state.gradeLevels].sort((a, b) => a.order - b.order);
  },

  getActiveGradeLevels(state: Pick<AcademicStructureSnapshot, 'gradeLevels'>): GradeLevel[] {
    return [...state.gradeLevels]
      .filter((g) => g.isActive)
      .sort((a, b) => a.order - b.order);
  },

  getGradeLevelsByStage(
    state: Pick<AcademicStructureSnapshot, 'gradeLevels'>,
    stage: GradeStageKey
  ): GradeLevel[] {
    return [...state.gradeLevels]
      .filter((g) => g.stage === stage)
      .sort((a, b) => a.order - b.order);
  },

  getGradeLevelById(
    state: Pick<AcademicStructureSnapshot, 'gradeLevels'>,
    id: string
  ): GradeLevel | undefined {
    return state.gradeLevels.find((g) => g.id === id);
  },

  getSectionsForGrade(
    state: Pick<AcademicStructureSnapshot, 'sections'>,
    gradeLevelId: string,
    includeInactive = true
  ): Section[] {
    return state.sections.filter(
      (sec) => sec.gradeLevelId === gradeLevelId && (includeInactive || sec.isActive)
    );
  },

  getAllActiveSections(
    state: Pick<AcademicStructureSnapshot, 'gradeLevels' | 'sections'>
  ): Section[] {
    const activeIds = new Set(state.gradeLevels.filter((g) => g.isActive).map((g) => g.id));
    return state.sections.filter((sec) => sec.isActive && activeIds.has(sec.gradeLevelId));
  },

  getSectionByCode(
    state: Pick<AcademicStructureSnapshot, 'sections'>,
    code: string
  ): Section | undefined {
    return state.sections.find((sec) => sec.code === code);
  },

  getSubjectConfigsForGrade(
    state: Pick<AcademicStructureSnapshot, 'gradeSubjectConfigs'>,
    gradeLevelId: string,
    activeOnly = false
  ): GradeSubjectConfig[] {
    return state.gradeSubjectConfigs.filter(
      (c) => c.gradeLevelId === gradeLevelId && (!activeOnly || c.isActive)
    );
  },

  getSubjectRecordsForSectionCode(
    state: Pick<
      AcademicStructureSnapshot,
      'sections' | 'subjectCatalog' | 'gradeSubjectConfigs' | 'subjects'
    >,
    sectionCode: string
  ): SubjectRecord[] {
    const sec = state.sections.find((x) => x.code === sectionCode);
    if (!sec) return state.subjects;
    const cfgs = state.gradeSubjectConfigs.filter(
      (c) => c.gradeLevelId === sec.gradeLevelId && c.isActive
    );
    const catalogByKey = new Map(state.subjectCatalog.map((s) => [s.key, s]));
    const out: SubjectRecord[] = [];
    for (const cfg of cfgs) {
      const sub = catalogByKey.get(cfg.subjectKey);
      if (!sub || !sub.isActive) continue;
      out.push({
        key: sub.key,
        name: sub.name,
        weeklyHours: cfg.weeklyHours,
        gradeCodes: [sectionCode],
        cols: buildGradeSubjectCols(cfg),
        hasTextbook: sub.hasTextbook,
      });
    }
    return out;
  },

  getTotalMaxScoreForGrade(
    state: Pick<AcademicStructureSnapshot, 'gradeSubjectConfigs'>,
    gradeLevelId: string
  ): number {
    return state.gradeSubjectConfigs
      .filter((c) => c.gradeLevelId === gradeLevelId && c.isActive && c.isCountedInTotal)
      .reduce((acc, c) => acc + Number(c.maxScore || 0), 0);
  },

  getNextGradeForRollover(
    state: Pick<AcademicStructureSnapshot, 'gradeLevels'>,
    gradeLevelId: string
  ): GradeLevel | null {
    const cur = state.gradeLevels.find((g) => g.id === gradeLevelId);
    if (!cur?.nextGradeId) return null;
    return state.gradeLevels.find((g) => g.id === cur.nextGradeId) || null;
  },
};
