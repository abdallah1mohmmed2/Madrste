import {
  CURRENCY_SYMBOLS,
  DEFAULT_ATTENDANCE_DATE,
  GRADEBOOK_SCHEMAS,
  autoArrangeClassTimetable,
  calcAccountSummary,
  calcGradebookResult,
  detectTimetableConflict,
  formatBranchLabel,
  getSubjectsForGrade,
  getWorkDaysFromCalendar,
  isDateHolidayOrWeekend,
  validateCalendarRange,
  validateHolidayInput,
  validateNewClassInput,
  validateNewStaffInput,
  validateNewSubjectInput,
  validatePeriodConfig,
  type NewClassValidationInput,
  type NewStaffValidationInput,
  type NewSubjectValidationInput,
} from './logic';
import { partitionStaffMembers, partitionStudents } from './entitySeparation';
import {
  createDefaultBuildings,
  createDefaultPeriods,
  distributeExamGroup,
  generateSeatNumbers,
  generateSecretCodes,
  getDefaultSeatRangesMap,
  syncRoomsFromClasses,
} from './examLogic';
import {
  buildStaffFinanceSummary,
  buildStaffScheduleSummary,
  checkStaffClearanceReadiness,
} from './staffProfileLogic';
import {
  YEMENI_CURRICULUM_TEMPLATES,
  YEMENI_GRADING_PRESETS,
  buildGradeSubjectConfigId,
  migrateLegacyToAcademicStructure,
  syncLegacyProjectionsFromAcademicConfig,
  validateGradeLevelInput,
  validateGradeSubjectConfig,
  validateSectionInput,
} from './gradesConfigRepository';
import {
  applyLessonStatusUpdate,
  buildInitialCurriculumUnits,
  buildInitialExamPapers,
  buildInitialSubjectBooks,
  validateExamPaper,
} from './academicExpansionLogic';
import {
  buildMonthlyBillingEntries,
  createDefaultCommunityBillingConfig,
  mergeCommunityBillingConfig,
  previewBatchCommunityBilling,
  shouldRunAutoMonthlyBilling,
} from './communityBilling';
import { buildBusMonthlyBillingPreview } from './transportLogic';
import type {
  AcademicBranch,
  AcademicYearRecord,
  ArchiveDocsMap,
  AttendanceCode,
  AttendanceRecordMap,
  BookCustodyStatus,
  BusRouteRecord,
  BusStudentAssignment,
  CommunityBillingConfig,
  CommunityDonor,
  CommunityProject,
  CommunityStudentOverride,
  ControlExamRow,
  CurrencyCode,
  DailyDutyEntry,
  EtlImportRow,
  ExamBuilding,
  ExamControlConfig,
  ExamDistributionGroup,
  ExamPeriod,
  ExamRoom,
  ForensicLogEntry,
  GradeAuditCommittee,
  GradeClassRecord,
  GradeLevel,
  GradeStageKey,
  GradeSubjectConfig,
  GradeTrack,
  GradebookStudentRow,
  LiveRoomStatus,
  ParentNoticeRecord,
  PendingApproval,
  PeriodAttendanceMap,
  PeriodScheduleConfig,
  QuestionBankItem,
  ReportHistoryItem,
  RouteId,
  SchoolCalendarConfig,
  SchoolHoliday,
  Section,
  SectionShift,
  StaffCustodyItem,
  StaffDocumentItem,
  StaffEvalItem,
  StaffFinancialLedgerItem,
  StaffLeaveRequest,
  StaffMember,
  StaffPastAssignment,
  StaffPayrollSlip,
  StudentBehaviorRecord,
  StudentFinanceAccount,
  StudentRecord,
  StudentStatus,
  CurriculumLessonStatus,
  CurriculumUnit,
  ExamPaper,
  Subject,
  SubjectBook,
  SubjectRecord,
  TeacherAssignment,
  TeacherDailyLog,
  TeacherHomeworkItem,
  TeacherLessonLogRecord,
  TeacherPerformanceEval,
  TeacherQuickNoteRecord,
  TeacherRequestKind,
  TeacherRequestRecord,
  TeacherRequestStatus,
  TeacherSettingEntry,
  TextbookCustodyMap,
  TextbookSubject,
  TimetableSlot,
  UserRole,
} from './types';

const STORAGE_KEY = 'school_erp_unified_state_v1';

export interface AppState {
  route: RouteId;
  previousRoute: RouteId;
  activeStudentProfileId: string | null;
  activeStaffProfileId: string | null;
  theme: 'light' | 'dark';
  currentRole: UserRole;
  term: string;
  scope: 'all' | 'boys' | 'girls' | 'high';
  isOffline: boolean;
  offlineQueueCount: number;
  impersonating: { name: string; role: string } | null;

  // Shared core records across all screens (Single Source of Truth)
  gradeLevels: GradeLevel[];
  sections: Section[];
  subjectCatalog: Subject[];
  gradeSubjectConfigs: GradeSubjectConfig[];
  gradeAuditCommittees: Record<string, GradeAuditCommittee>;
  examPapers: ExamPaper[];
  questionBank: QuestionBankItem[];
  busRoutes: BusRouteRecord[];
  parentNotices: ParentNoticeRecord[];
  curriculumUnits: CurriculumUnit[];
  subjectBooks: SubjectBook[];
  // Projected read-only views kept synced from the normalized academic structure
  classes: GradeClassRecord[];
  subjects: SubjectRecord[];
  students: StudentRecord[];
  attendance: AttendanceRecordMap;
  selectedAttendanceDate: string;
  datedAttendance: Record<string, Record<string, AttendanceCode>>;
  datedAttendanceNotes: Record<string, Record<string, string>>;
  submittedAttendanceDates: Record<string, boolean>;
  periodAttendance: PeriodAttendanceMap;
  rollCallSubmitted: boolean;

  schoolCalendar: SchoolCalendarConfig;
  periodConfig: PeriodScheduleConfig;
  timetable: TimetableSlot[];
  teacherDailyLogs: TeacherDailyLog[];
  teacherEvals: TeacherPerformanceEval[];
  dailyDutyRoster: DailyDutyEntry[];
  teacherLessonLogs: TeacherLessonLogRecord[];
  teacherHomework: TeacherHomeworkItem[];
  teacherNotes: TeacherQuickNoteRecord[];
  teacherRequests: TeacherRequestRecord[];
  teacherSettings: Record<string, TeacherSettingEntry>;

  gradebookSchemaKey: string;
  gradebookRounding: 'ceil' | 'exact';
  gradebookExamSync: boolean;
  gradebookWorkflow: 'draft' | 'submitted' | 'locked';
  gradebookRows: GradebookStudentRow[];

  controlUnmasked: boolean;
  controlLockLevel: 0 | 1 | 2;
  controlRegistryLocked: boolean;
  controlRows: ControlExamRow[];
  examControl: ExamControlConfig;

  selectedCurrency: CurrencyCode;
  financeAccounts: StudentFinanceAccount[];
  communityProjects: CommunityProject[];
  communityDonors: CommunityDonor[];
  communityBillingConfig: CommunityBillingConfig;

  textbookSubjects: TextbookSubject[];
  textbookCustody: TextbookCustodyMap;

  archiveDocs: ArchiveDocsMap;
  studentAcademicHistory: Record<string, AcademicYearRecord[]>;
  studentBehaviors: Record<string, StudentBehaviorRecord[]>;

  etlStep: 1 | 2 | 3 | 4;
  etlSelectedSheet: string;
  etlConflictPolicy: 'overwrite' | 'blanks' | 'skip';
  etlRows: EtlImportRow[];
  etlLastBatchId: string | null;
  etlBatchUndone: boolean;

  letterhead: {
    right1: string;
    right2: string;
    school: string;
    left: string;
    logoDataUrl?: string;
  };
  reportHistory: ReportHistoryItem[];

  staff: StaffMember[];
  assignments: TeacherAssignment[];
  staffPastAssignments: Record<string, StaffPastAssignment[]>;
  staffLeaveRequests: StaffLeaveRequest[];
  staffFinancialLedger: StaffFinancialLedgerItem[];
  staffPayrollSlips: StaffPayrollSlip[];
  staffEvalsHistory: StaffEvalItem[];
  staffDocuments: StaffDocumentItem[];
  staffCustody: StaffCustodyItem[];
  rbacTemplates: Record<'teacher' | 'supervisor' | 'accountant', Array<{ module: string; perms: number[] }>>;
  termLockEnabled: boolean;
  forensicLogs: ForensicLogEntry[];

  pendingApprovals: PendingApproval[];
  liveRooms: LiveRoomStatus[];
}

function createInitialState(): AppState {
  const classes: GradeClassRecord[] = [
    { id: 'CLS-1', code: '2/ث - أ', label: 'الصف الثاني ثانوي (2/ث - أ)', stage: 'ثانوي', gradeNum: 11, branch: 'boys', capacity: 35, location: 'مبنى البنين · الدور الثاني · قاعة 201' },
    { id: 'CLS-2', code: '1/ث - أ', label: 'الصف الأول ثانوي (1/ث - أ)', stage: 'ثانوي', gradeNum: 10, branch: 'boys', capacity: 35, location: 'مبنى البنين · الدور الأول · قاعة 102' },
    { id: 'CLS-3', code: '2/ث - ب', label: 'الصف الثاني ثانوي (2/ث - ب)', stage: 'ثانوي', gradeNum: 11, branch: 'boys', capacity: 35, location: 'مبنى البنين · الدور الثاني · قاعة 202' },
    { id: 'CLS-4', code: '3/ث - أ', label: 'الصف الثالث ثانوي (3/ث - أ)', stage: 'ثانوي', gradeNum: 12, branch: 'boys', capacity: 30, location: 'مبنى البنين · الدور الثاني · قاعة 205' },
    { id: 'CLS-5', code: '3/ث - بنات', label: 'الصف الثالث ثانوي (3/ث - بنات)', stage: 'ثانوي', gradeNum: 12, branch: 'girls', capacity: 35, location: 'مبنى البنات · الدور الثاني · قاعة 204' },
    { id: 'CLS-6', code: '1/أ', label: 'الصف الأول الأساسي (1/أ)', stage: 'أساسي', gradeNum: 1, branch: 'boys', capacity: 30, location: 'مبنى الأساسي · الدور الأرضي · قاعة 01' },
  ];

  const allCodes = classes.map((c) => c.code);
  const highCodes = classes.filter((c) => c.stage === 'ثانوي').map((c) => c.code);
  const standardCols = GRADEBOOK_SCHEMAS.math.cols.map((c) => ({ ...c }));

  const subjects: SubjectRecord[] = [
    {
      key: 'math',
      name: 'الرياضيات',
      weeklyHours: 5,
      gradeCodes: [...allCodes],
      cols: standardCols.map((c) => ({ ...c })),
      hasTextbook: true,
    },
    {
      key: 'quran',
      name: 'القرآن الكريم',
      weeklyHours: 3,
      gradeCodes: [...allCodes],
      cols: GRADEBOOK_SCHEMAS.quran.cols.map((c) => ({ ...c })),
      hasTextbook: false,
    },
    {
      key: 'arabic',
      name: 'اللغة العربية',
      weeklyHours: 5,
      gradeCodes: [...allCodes],
      cols: standardCols.map((c) => ({ ...c })),
      hasTextbook: true,
    },
    {
      key: 'english',
      name: 'الإنجليزي',
      weeklyHours: 4,
      gradeCodes: [...allCodes],
      cols: standardCols.map((c) => ({ ...c })),
      hasTextbook: true,
    },
    {
      key: 'physics',
      name: 'الفيزياء',
      weeklyHours: 4,
      gradeCodes: [...highCodes],
      cols: standardCols.map((c) => ({ ...c })),
      hasTextbook: true,
    },
    {
      key: 'chem',
      name: 'الكيمياء',
      weeklyHours: 4,
      gradeCodes: [...highCodes],
      cols: standardCols.map((c) => ({ ...c })),
      hasTextbook: true,
    },
  ];

  const students: StudentRecord[] = [
    {
      id: 'ST-2041',
      name: 'عمر طارق الحربي',
      gender: 'ذكر',
      dob: '2010-04-12',
      gradeNum: 5,
      grade: '2/ث - أ',
      branch: 'boys',
      status: 'مستجد',
      guardianName: 'طارق الحربي',
      guardianPhone: '0551234987',
      medical: 'ربو - يحتاج بخاخ عند الطوارئ',
      seat: 1001,
      secret: '6104',
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: null,
      archiveLocation: 'خزانة B · رف 2 · ملف 18',
      archiveDeadline: '2026-12-22',
      archiveOverdue: false,
    },
    {
      id: 'ST-2110',
      name: 'ياسر علي القحطاني',
      gender: 'ذكر',
      dob: '2011-01-05',
      gradeNum: 3,
      grade: '2/ث - أ',
      branch: 'boys',
      status: 'معيد',
      guardianName: 'علي القحطاني',
      guardianPhone: '0563344551',
      medical: 'ضعف بصر - الصف الأمامي',
      seat: 1002,
      secret: '8412',
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: null,
      archiveLocation: 'خزانة A · رف 4 · ملف 08',
      archiveDeadline: null,
      archiveOverdue: false,
    },
    {
      id: 'ST-2205',
      name: 'أحمد طارق الحربي',
      gender: 'ذكر',
      dob: '2012-06-18',
      gradeNum: 5,
      grade: '2/ث - أ',
      branch: 'boys',
      status: 'وافد',
      guardianName: 'طارق الحربي',
      guardianPhone: '0551234987',
      medical: '',
      seat: 1003,
      secret: '2950',
      revealedSecret: false,
      enrolledDay: 8,
      excludedDay: null,
      archiveLocation: 'خزانة B · رف 3 · ملف 42',
      archiveDeadline: '2026-12-10',
      archiveOverdue: true,
    },
    {
      id: 'ST-1984',
      name: 'سارة محمد العلي',
      gender: 'أنثى',
      dob: '2009-09-20',
      gradeNum: 3,
      grade: '3/ث - بنات',
      branch: 'girls',
      status: 'مستجد',
      guardianName: 'محمد العلي',
      guardianPhone: '0509876543',
      medical: '',
      seat: 1004,
      secret: '3185',
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: null,
      archiveLocation: 'خزانة C · رف 1 · ملف 11',
      archiveDeadline: null,
      archiveOverdue: false,
    },
    {
      id: 'ST-1990',
      name: 'سالم محمد العتيبي',
      gender: 'ذكر',
      dob: '2010-08-14',
      gradeNum: 1,
      grade: '2/ث - أ',
      branch: 'boys',
      status: 'مستجد',
      guardianName: 'محمد العتيبي',
      guardianPhone: '0547788990',
      medical: '',
      seat: 1005,
      secret: '4738',
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: null,
      archiveLocation: 'خزانة A · رف 1 · ملف 12',
      archiveDeadline: '2026-12-25',
      archiveOverdue: false,
    },
    {
      id: 'ST-1890',
      name: 'خالد سعد الدوسري',
      gender: 'ذكر',
      dob: '2009-11-30',
      gradeNum: 5,
      grade: '3/ث - أ',
      branch: 'boys',
      status: 'منقول',
      guardianName: 'سعد الدوسري',
      guardianPhone: '0541122334',
      medical: '',
      seat: null,
      secret: null,
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: 12,
      archiveLocation: 'خزانة الأرشيف · رف 2',
      archiveDeadline: null,
      archiveOverdue: false,
    },
    {
      id: 'ST-2301',
      name: 'فيصل ماجد الغامدي',
      gender: 'ذكر',
      dob: '2010-03-11',
      gradeNum: 5,
      grade: '2/ث - ب',
      branch: 'boys',
      status: 'مستجد',
      guardianName: 'ماجد الغامدي',
      guardianPhone: '0559988112',
      medical: '',
      seat: 1006,
      secret: '5120',
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: null,
      archiveLocation: 'خزانة B · رف 4 · ملف 03',
      archiveDeadline: null,
      archiveOverdue: false,
    },
    {
      id: 'ST-2302',
      name: 'تركي سعد الشهري',
      gender: 'ذكر',
      dob: '2010-07-22',
      gradeNum: 5,
      grade: '2/ث - ب',
      branch: 'boys',
      status: 'معيد',
      guardianName: 'سعد الشهري',
      guardianPhone: '0504455667',
      medical: '',
      seat: 1007,
      secret: '7341',
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: null,
      archiveLocation: 'خزانة B · رف 4 · ملف 09',
      archiveDeadline: null,
      archiveOverdue: false,
    },
    {
      id: 'ST-2303',
      name: 'نورة خالد الدوسري',
      gender: 'أنثى',
      dob: '2009-12-04',
      gradeNum: 3,
      grade: '3/ث - بنات',
      branch: 'girls',
      status: 'مستجد',
      guardianName: 'خالد الدوسري',
      guardianPhone: '0532211448',
      medical: '',
      seat: 1008,
      secret: '9024',
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: null,
      archiveLocation: 'خزانة C · رف 2 · ملف 07',
      archiveDeadline: null,
      archiveOverdue: false,
    },
  ];

  const attendance: AttendanceRecordMap = {
    'ST-2041': {
      records: { 1: 'P', 2: 'P', 3: 'P', 6: 'P', 7: 'A', 8: 'A', 9: 'A', 10: 'P', 13: 'P', 14: 'A', 15: 'A', 16: 'A' },
      notes: { 14: 'غائب في يوم الاختبار الشهري' },
    },
    'ST-2110': {
      records: { 1: 'P', 2: 'L', 3: 'P', 6: 'L', 7: 'P', 8: 'P', 9: 'P', 10: 'L', 13: 'P', 14: 'P', 15: 'P', 16: 'P' },
      notes: { 2: 'تأخر صباحي 15د', 6: 'تأخر صباحي 10د', 10: 'تأخر صباحي 20د' },
    },
    'ST-2205': {
      records: { 8: 'P', 9: 'P', 10: 'P', 13: 'P', 14: 'E', 15: 'P', 16: 'P' },
      notes: { 14: 'عذر طبي مرفق' },
    },
    'ST-1984': {
      records: { 1: 'P', 2: 'P', 3: 'P', 6: 'P', 7: 'P', 8: 'P', 9: 'P', 10: 'P', 13: 'P', 14: 'P', 15: 'P', 16: 'P' },
      notes: {},
    },
    'ST-1990': {
      records: { 1: 'A', 2: 'A', 3: 'A', 6: 'A', 7: 'A', 8: 'P', 9: 'P', 10: 'P', 13: 'P', 14: 'P', 15: 'P', 16: 'P' },
      notes: {},
    },
    'ST-1890': {
      records: { 1: 'P', 2: 'P', 3: 'P', 6: 'P', 7: 'P', 8: 'P', 9: 'P', 10: 'P' },
      notes: {},
    },
    'ST-2301': {
      records: { 1: 'P', 2: 'P', 3: 'P', 6: 'P', 7: 'P', 8: 'P', 9: 'P', 10: 'P', 13: 'P', 14: 'P', 15: 'P', 16: 'P' },
      notes: {},
    },
    'ST-2302': {
      records: { 1: 'P', 2: 'L', 3: 'P', 6: 'P', 7: 'P', 8: 'P', 9: 'P', 10: 'P', 13: 'P', 14: 'P', 15: 'P', 16: 'P' },
      notes: {},
    },
    'ST-2303': {
      records: { 1: 'P', 2: 'P', 3: 'P', 6: 'P', 7: 'P', 8: 'P', 9: 'P', 10: 'P', 13: 'P', 14: 'P', 15: 'P', 16: 'P' },
      notes: {},
    },
  };

  const gradebookRows: GradebookStudentRow[] = [
    {
      studentId: 'ST-2041',
      prevWritten: 18,
      scores: {
        math: { written: 'غ', oral: 8, homework: 4, discipline: 3.5 },
        quran: { written: 21, oral: 8, discipline: 4 },
      },
      history: { oral: 'عُدلت من 6 إلى 8 بواسطة أ. فهد بتاريخ 15/12' },
    },
    {
      studentId: 'ST-2110',
      prevWritten: 19,
      scores: {
        math: { written: 19.5, oral: 10, homework: 5, discipline: 5 },
        quran: { written: 24, oral: 10, discipline: 5 },
      },
      history: {},
    },
    {
      studentId: 'ST-2205',
      prevWritten: 16,
      scores: {
        math: { written: 'ع', oral: 9, homework: 5, discipline: 4.5 },
        quran: { written: 20, oral: 9, discipline: 4.5 },
      },
      history: {},
    },
    {
      studentId: 'ST-1984',
      prevWritten: 19,
      scores: {
        math: { written: 19, oral: 10, homework: 5, discipline: 5 },
        quran: { written: 25, oral: 10, discipline: 5 },
      },
      history: {},
    },
    {
      studentId: 'ST-1990',
      prevWritten: 17,
      scores: {
        math: { written: 2, oral: 7, homework: 'م', discipline: 4 },
        quran: { written: 18, oral: 7, discipline: 4 },
      },
      history: {},
    },
    {
      studentId: 'ST-2301',
      prevWritten: 18,
      scores: {
        math: { written: 18, oral: 9, homework: 5, discipline: 5 },
        quran: { written: 23, oral: 9, discipline: 5 },
      },
      history: {},
    },
    {
      studentId: 'ST-2302',
      prevWritten: 12,
      scores: {
        math: { written: 8, oral: 5, homework: 3, discipline: 4 },
        quran: { written: 15, oral: 6, discipline: 4 },
      },
      history: {},
    },
    {
      studentId: 'ST-2303',
      prevWritten: 14,
      scores: {
        math: { written: 10, oral: 6, homework: 4, discipline: 4 },
        quran: { written: 19, oral: 7, discipline: 4 },
      },
      history: {},
    },
  ];

  const controlRows: ControlExamRow[] = [
    { studentId: 'ST-2110', entry1: 55, entry2: 55 },
    { studentId: 'ST-1984', entry1: 54, entry2: 54 },
    { studentId: 'ST-2041', entry1: 30, entry2: 30 },
    { studentId: 'ST-1990', entry1: 16, entry2: 26 },
    { studentId: 'ST-2205', entry1: 'ع', entry2: 'ع' },
    { studentId: 'ST-2301', entry1: 49, entry2: 49 },
    { studentId: 'ST-2302', entry1: 15, entry2: 15 },
    { studentId: 'ST-2303', entry1: 14, entry2: 14 },
  ];

  const financeAccounts: StudentFinanceAccount[] = [
    {
      studentId: 'ST-2041',
      currency: 'YER',
      installments: 'قسط 1: مستحق · قسط 2: فبراير 2027',
      entries: [
        { id: 'E1', date: '2026-09-01', desc: 'مساهمة مجتمعية سنوية (قسط 1)', debit: 10000, credit: 0, type: 'fee', voided: false },
        { id: 'E2', date: '2026-10-15', desc: 'غرامة كتاب فيزياء مفقود', debit: 2000, credit: 0, type: 'fine', voided: false },
        { id: 'E3', date: '2026-11-02', desc: 'سند قبض #1041 (الصندوق النقدي)', debit: 0, credit: 7000, type: 'payment', voided: false },
      ],
    },
    {
      studentId: 'ST-2205',
      currency: 'YER',
      installments: 'قسط 1: مسدد · خصم إخوة معتمد',
      entries: [
        { id: 'E4', date: '2026-09-01', desc: 'مساهمة مجتمعية سنوية', debit: 10000, credit: 0, type: 'fee', voided: false },
        { id: 'E5', date: '2026-09-05', desc: 'إعفاء خصم إخوة (قرار #DEC-12)', debit: 0, credit: 2000, type: 'waiver', voided: false },
        { id: 'E6', date: '2026-09-10', desc: 'سند قبض #1012 (محفظة الكريمي)', debit: 0, credit: 10000, type: 'payment', voided: false },
      ],
    },
    {
      studentId: 'ST-2110',
      currency: 'YER',
      installments: 'معفى كلياً (يتيم)',
      entries: [
        { id: 'E7', date: '2026-09-01', desc: 'مساهمة مجتمعية سنوية', debit: 10000, credit: 0, type: 'fee', voided: false },
        { id: 'E8', date: '2026-09-02', desc: 'إعفاء كلي - يتيم (قرار #DEC-04)', debit: 0, credit: 10000, type: 'waiver', voided: false },
      ],
    },
    {
      studentId: 'ST-1990',
      currency: 'YER',
      installments: 'قسط 1: مستحق',
      entries: [
        { id: 'E11', date: '2026-09-01', desc: 'مساهمة مجتمعية سنوية', debit: 10000, credit: 0, type: 'fee', voided: false },
        { id: 'E12', date: '2026-10-05', desc: 'سند قبض #1089 (الصندوق النقدي)', debit: 0, credit: 6000, type: 'payment', voided: false },
      ],
    },
    {
      studentId: 'ST-1984',
      currency: 'SAR',
      installments: 'قسط 1: مستحق',
      entries: [
        { id: 'E9', date: '2026-09-01', desc: 'رسوم ومساهمة الأنشطة', debit: 500, credit: 0, type: 'fee', voided: false },
        { id: 'E10', date: '2026-10-01', desc: 'سند قبض #2004 (تحويل بنكي)', debit: 0, credit: 350, type: 'payment', voided: false },
      ],
    },
    {
      studentId: 'ST-1890',
      currency: 'YER',
      installments: 'خالص الذمة',
      entries: [
        { id: 'E13', date: '2026-09-01', desc: 'مساهمة مجتمعية سنوية', debit: 10000, credit: 0, type: 'fee', voided: false },
        { id: 'E14', date: '2026-09-20', desc: 'سند قبض #1004 (الصندوق النقدي)', debit: 0, credit: 10000, type: 'payment', voided: false },
      ],
    },
  ];

  const communityProjects: CommunityProject[] = [
    { id: 'P1', name: 'منظومة الطاقة الشمسية للمدرسة', target: 2000000, collected: 1640000, spent: 1400000, currency: 'YER' },
    { id: 'P2', name: 'صندوق صيانة المعمل المدرسي', target: 450000, collected: 450000, spent: 420000, currency: 'YER' },
  ];

  const communityDonors: CommunityDonor[] = [
    { id: 'D1', name: 'الحاج / علي محمد السالم', kind: 'عينية (In-Kind)', desc: 'توريد 4 ألواح طاقة شمسية + بطاريتين ليثيوم', amount: 1200000, currency: 'YER', project: 'منظومة الطاقة الشمسية للمدرسة' },
    { id: 'D2', name: 'مجلس الآباء والأمهات', kind: 'نقدية', desc: 'صيانة مقاعد وطلاء فصول الدور الأول', amount: 350000, currency: 'YER', project: 'صيانة المعمل والفصول' },
    { id: 'D3', name: 'مكتبة المعرفة', kind: 'عينية (In-Kind)', desc: '50 حقيبة مدرسية وأدوات مكتبية للأسر الأشد فقراً', amount: 250000, currency: 'YER', project: 'صندوق التكافل الطلابي' },
  ];

  const textbookSubjects: TextbookSubject[] = [
    { key: 'math', name: 'الرياضيات', newStock: 45, usedStock: 12, price: 2000 },
    { key: 'physics', name: 'الفيزياء', newStock: 0, usedStock: 1, price: 2500 },
    { key: 'chem', name: 'الكيمياء', newStock: 28, usedStock: 8, price: 2000 },
    { key: 'arabic', name: 'اللغة العربية', newStock: 34, usedStock: 15, price: 1500 },
    { key: 'english', name: 'الإنجليزي', newStock: 19, usedStock: 6, price: 2000 },
  ];

  const textbookCustody: TextbookCustodyMap = {
    'ST-2041': { math: 'new', physics: 'backorder', chem: 'used', arabic: 'new', english: 'none' },
    'ST-2110': { math: 'returned', physics: 'damaged', chem: 'returned', arabic: 'new', english: 'used' },
    'ST-2205': { math: 'returned', physics: 'backorder', chem: 'none', arabic: 'returned', english: 'none' },
    'ST-1984': { math: 'new', physics: 'used', chem: 'new', arabic: 'new', english: 'new' },
    'ST-1990': { math: 'new', physics: 'none', chem: 'new', arabic: 'used', english: 'none' },
    'ST-1890': { math: 'new', physics: 'none', chem: 'used', arabic: 'new', english: 'none' },
  };

  const archiveDocs: ArchiveDocsMap = {
    'ST-2041': {
      folder: { st: 'ok', copy: 'أصل', verified: true, scan: 'ملف_عمر.pdf' },
      birth: { st: 'ok', copy: 'أصل', verified: true, scan: 'ميلاد_عمر.jpg' },
      health: { st: 'ok', copy: 'أصل', verified: true, scan: 'صحية_عمر.pdf' },
      sh1: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش1.pdf' },
      sh2: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش2.pdf' },
      sh3: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش3.pdf' },
      sh4: { st: 'partial', copy: 'صورة عادية', verified: false, scan: 'ش4_صورة.jpg' },
    },
    'ST-2110': {
      folder: { st: 'ok', copy: 'أصل', verified: true, scan: 'ملف_ياسر.pdf' },
      birth: { st: 'ok', copy: 'أصل', verified: true, scan: 'ميلاد_ياسر.pdf' },
      health: { st: 'ok', copy: 'أصل', verified: true, scan: 'صحية_ياسر.pdf' },
      sh1: { st: 'ok', copy: 'أصل (داخلي تلقائي)', verified: true, scan: 'أرشيف_النظام.pdf' },
      sh2: { st: 'ok', copy: 'أصل (داخلي تلقائي)', verified: true, scan: 'أرشيف_النظام.pdf' },
    },
    'ST-2205': {
      folder: { st: 'ok', copy: 'أصل', verified: true, scan: 'ملف_احمد.pdf' },
      birth: { st: 'borrowed', copy: 'أصل', verified: true, scan: 'ميلاد_احمد.jpg', borrowNote: 'ولي الأمر - استخراج جواز سفر', returnDate: '2026-12-14' },
      health: { st: 'ok', copy: 'أصل', verified: false, scan: null },
      transfer: { st: 'missing', copy: 'صورة عادية', verified: false, scan: null },
      sh1: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش1.pdf' },
      sh2: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش2.pdf' },
      sh3: { st: 'ok', copy: 'صورة طبق الأصل', verified: true, scan: 'ش3.pdf' },
      sh4: { st: 'partial', copy: 'صورة عادية', verified: false, scan: 'ش4_صورة.jpg' },
    },
    'ST-1984': {
      folder: { st: 'ok', copy: 'أصل', verified: true, scan: 'ملف_سارة.pdf' },
      birth: { st: 'ok', copy: 'أصل', verified: true, scan: 'ميلاد_سارة.pdf' },
      health: { st: 'ok', copy: 'أصل', verified: true, scan: 'صحية_سارة.pdf' },
      sh1: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش1.pdf' },
      sh2: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش2.pdf' },
    },
    'ST-1990': {
      folder: { st: 'ok', copy: 'أصل', verified: true, scan: 'ملف_سالم.pdf' },
      birth: { st: 'ok', copy: 'أصل', verified: true, scan: 'ميلاد_سالم.jpg' },
      health: { st: 'missing', copy: 'صورة عادية', verified: false, scan: null },
    },
    'ST-1890': {
      folder: { st: 'ok', copy: 'أصل', verified: true, scan: 'ملف_خالد.pdf' },
      birth: { st: 'ok', copy: 'أصل', verified: true, scan: 'ميلاد_خالد.pdf' },
      health: { st: 'ok', copy: 'أصل', verified: true, scan: 'صحية_خالد.pdf' },
      sh1: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش1.pdf' },
      sh2: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش2.pdf' },
      sh3: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش3.pdf' },
      sh4: { st: 'ok', copy: 'أصل', verified: true, scan: 'ش4.pdf' },
    },
  };

  const etlRows: EtlImportRow[] = [
    { id: 1, rawName: 'عمر طارق الحربي', matchStatus: 'matched', matchedStudentId: 'ST-2041', score: '١٨', absent: '٢', books: 'true', missingAction: 'pending' },
    { id: 2, rawName: 'ياسر علي القحطاني', matchStatus: 'matched', matchedStudentId: 'ST-2110', score: '25', absent: '0', books: 'لم يسلم', missingAction: 'pending' },
    { id: 3, rawName: 'احمد طارق الحربي', matchStatus: 'fuzzy', matchedStudentId: '', score: 'غائب', absent: '-', books: 'لم يسلم', missingAction: 'pending' },
    { id: 4, rawName: 'سالم محمد العتيبي', matchStatus: 'matched', matchedStudentId: 'ST-1990', score: 'معذور', absent: '١', books: 'true', missingAction: 'pending' },
    { id: 5, rawName: 'طارق ناصر السبيعي', matchStatus: 'missing', matchedStudentId: '', score: '16', absent: '0', books: 'true', missingAction: 'pending' },
  ];

  const staff: StaffMember[] = [
    {
      id: 'EMP-104',
      name: 'أ. خالد عبدالله العتيبي',
      specialty: 'إشراف أكاديمي',
      role: 'مشرف أكاديمي',
      scope: 'فرع البنين · الثانوي',
      salary: 120000,
      allowances: { transport: 12000, supervision: 18000, classLeadership: 0 },
      contractType: 'شهري ثابت',
      branchName: 'فرع البنين',
      directManager: 'أ. عبدالله المنصور (المدير العام)',
      hireDate: '2021-09-01',
      nationalId: '0101-1986-44120',
      dob: '1986-04-12',
      phone: '777410220',
      emergencyPhone: '777410999',
      email: 'k.alotaibi@alnoor-school.ye',
      address: 'ذمار · مديرية عتمة · حي النهضة',
      degree: 'ماجستير إدارة تربوية',
      major: 'الإشراف التربوي والمناهج',
      gradYear: '2014',
      prevExpYears: 7,
      hrStatus: 'على رأس العمل',
      active: true,
      delegation: null,
      load: 0,
      maxLoad: 0,
      sessions: [
        { id: 'S1', device: 'Chrome · Windows 11', ip: '192.168.1.42', time: 'نشط الآن' },
        { id: 'S2', device: 'Safari · iPhone 15', ip: '10.0.4.18', time: 'منذ 14 دقيقة' },
      ],
    },
    {
      id: 'EMP-112',
      name: 'أ. أحمد محمد السالم',
      specialty: 'محاسبة مالية',
      role: 'محاسب مالي',
      scope: 'كل الفروع · المالية',
      salary: 110000,
      allowances: { transport: 10000, supervision: 10000, classLeadership: 0 },
      contractType: 'شهري ثابت',
      branchName: 'الإدارة العامة (كل الفروع)',
      directManager: 'أ. عبدالله المنصور (المدير العام)',
      hireDate: '2022-08-15',
      nationalId: '0101-1990-33814',
      dob: '1990-11-05',
      phone: '777320551',
      emergencyPhone: '771320552',
      email: 'a.alsalem@alnoor-school.ye',
      address: 'ذمار · مدينة ذمار · شارع رداع',
      degree: 'بكالوريوس محاسبة ومراجعة',
      major: 'المحاسبة المالية',
      gradYear: '2015',
      prevExpYears: 6,
      hrStatus: 'على رأس العمل',
      active: true,
      delegation: null,
      load: 0,
      maxLoad: 0,
      sessions: [{ id: 'S3', device: 'Edge · Windows 11', ip: '192.168.1.19', time: 'نشط الآن' }],
    },
    {
      id: 'EMP-129',
      name: 'أ. فهد الدوسري',
      specialty: 'الرياضيات',
      role: 'معلم',
      scope: 'الثانوي · 1/ث - أ، 2/ث - أ',
      assignedClasses: ['1/ث - أ', '2/ث - أ'],
      backupSubjects: ['الفيزياء', 'الإحصاء'],
      salary: 95000,
      allowances: { transport: 8000, supervision: 5000, classLeadership: 6000 },
      contractType: 'شهري ثابت',
      branchName: 'فرع البنين',
      directManager: 'أ. خالد عبدالله العتيبي (المشرف الأكاديمي)',
      hireDate: '2023-09-02',
      nationalId: '0101-1992-88541',
      dob: '1992-07-19',
      phone: '777890114',
      emergencyPhone: '773890115',
      email: 'f.aldosari@alnoor-school.ye',
      address: 'ذمار · مديرية عتمة · المركز',
      degree: 'بكالوريوس تربية رياضيات',
      major: 'الرياضيات البحتة والتطبيقية',
      gradYear: '2017',
      prevExpYears: 5,
      substitutePayMode: 'extra_pay',
      substituteExtraRate: 1800,
      hrStatus: 'على رأس العمل',
      active: true,
      delegation: null,
      load: 18,
      maxLoad: 24,
      sessions: [{ id: 'S4', device: 'Android · Galaxy S24', ip: '172.16.0.9', time: 'نشط الآن' }],
    },
    {
      id: 'EMP-140',
      name: 'أ. ناصر الزهراني',
      specialty: 'الفيزياء',
      role: 'معلم',
      scope: 'الثانوي · 2/ث - ب، 1/ث - أ',
      assignedClasses: ['2/ث - ب', '1/ث - أ'],
      backupSubjects: ['الكيمياء', 'الرياضيات'],
      salary: 92000,
      allowances: { transport: 8000, supervision: 0, classLeadership: 5000 },
      contractType: 'شهري ثابت',
      branchName: 'فرع البنين',
      directManager: 'أ. خالد عبدالله العتيبي (المشرف الأكاديمي)',
      hireDate: '2024-09-01',
      nationalId: '0101-1994-66201',
      dob: '1994-02-23',
      phone: '775612400',
      emergencyPhone: '771612401',
      email: 'n.alzahrani@alnoor-school.ye',
      address: 'ذمار · مديرية عتمة · حارة السلام',
      degree: 'بكالوريوس علوم فيزيائية',
      major: 'الفيزياء التطبيقية',
      gradYear: '2019',
      prevExpYears: 4,
      substitutePayMode: 'within_load',
      substituteExtraRate: 1500,
      hrStatus: 'مجاز',
      active: true,
      delegation: 'مفوّض إلى أ. ماجد حتى 2026-12-20',
      load: 20,
      maxLoad: 24,
      sessions: [],
    },
    {
      id: 'EMP-145',
      name: 'سالم يحيى الوصابي',
      specialty: 'أمن وسلامة وحراسة',
      role: 'حارس أمن',
      scope: 'البوابة الرئيسية والمباني',
      salary: 65000,
      allowances: { transport: 5000, supervision: 0, classLeadership: 0 },
      contractType: 'شهري ثابت',
      branchName: 'المقر الرئيسي',
      directManager: 'أ. عبدالله المنصور (المدير العام)',
      hireDate: '2020-10-01',
      nationalId: '0101-1982-19402',
      dob: '1982-01-10',
      phone: '773991204',
      emergencyPhone: '777991205',
      address: 'ذمار · مديرية عتمة · القرية الغربية',
      degree: 'ثانوية عامة + دورة سلامة مهنية',
      major: 'الأمن المدرسي والوقاية',
      gradYear: '2004',
      prevExpYears: 9,
      hrStatus: 'على رأس العمل',
      active: true,
      delegation: null,
      load: 0,
      maxLoad: 0,
      sessions: [],
    },
  ];

  const assignments: TeacherAssignment[] = [
    { teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري', subject: 'الرياضيات', section: '1/ث - أ', hours: 5, type: 'primary' },
    { teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري', subject: 'الرياضيات', section: '2/ث - أ', hours: 5, type: 'primary' },
    { teacherId: 'EMP-140', teacherName: 'أ. ناصر الزهراني', subject: 'الفيزياء', section: '2/ث - أ', hours: 4, type: 'primary' },
    { teacherId: 'EMP-140', teacherName: 'أ. ناصر الزهراني', subject: 'الفيزياء', section: '2/ث - ب', hours: 4, type: 'primary' },
  ];

  const staffPastAssignments: Record<string, StaffPastAssignment[]> = {
    'EMP-129': [
      { academicYear: '2025 - 2026', subject: 'الرياضيات', section: '1/ث - أ', hours: 10, roleLabel: 'معلم أساسي + ريادة فصل' },
      { academicYear: '2025 - 2026', subject: 'الرياضيات', section: '3/ث - أ', hours: 10, roleLabel: 'معلم أساسي' },
      { academicYear: '2024 - 2025', subject: 'الرياضيات', section: '9/أ', hours: 18, roleLabel: 'معلم أساسي' },
    ],
    'EMP-140': [
      { academicYear: '2025 - 2026', subject: 'الفيزياء', section: '2/ث - أ', hours: 16, roleLabel: 'معلم أساسي' },
    ],
  };

  const staffLeaveRequests: StaffLeaveRequest[] = [
    { id: 'LV-101', staffId: 'EMP-129', leaveType: 'سنوية', startDate: '2026-10-10', endDate: '2026-10-12', days: 3, reason: 'سفر عائلي مجدول', status: 'معتمدة' },
    { id: 'LV-102', staffId: 'EMP-129', leaveType: 'مرضية', startDate: '2026-11-22', endDate: '2026-11-22', days: 1, reason: 'تقرير طبي (مراجعة عيادة)', status: 'معتمدة' },
    { id: 'LV-103', staffId: 'EMP-140', leaveType: 'طارئة', startDate: '2026-12-16', endDate: '2026-12-20', days: 4, reason: 'ظرف عائلي طارئ', status: 'معتمدة' },
    { id: 'LV-104', staffId: 'EMP-112', leaveType: 'سنوية', startDate: '2026-11-01', endDate: '2026-11-05', days: 5, reason: 'إجازة سنوية دورية', status: 'معتمدة' },
    { id: 'LV-105', staffId: 'EMP-145', leaveType: 'طارئة', startDate: '2026-12-03', endDate: '2026-12-04', days: 2, reason: 'مراجعة مرورية', status: 'مرفوضة' },
  ];

  const staffFinancialLedger: StaffFinancialLedgerItem[] = [
    { id: 'SFIN-1', staffId: 'EMP-129', date: '2026-12-02', kind: 'advance', title: 'سلفة شخصية (تُستقطع على قسطين)', amount: 30000, monthlyInstallment: 15000, note: 'صُرفت بشيك رقم 4012' },
    { id: 'SFIN-2', staffId: 'EMP-129', date: '2026-12-08', kind: 'repayment', title: 'سداد قسط سلفة أول', amount: 15000, note: 'تم التوريد' },
    { id: 'SFIN-3', staffId: 'EMP-129', date: '2026-12-14', kind: 'bonus', title: 'مكافأة تدريب فريق أولمبياد الرياضيات', amount: 12000, note: 'اعتماد المدير العام' },
    { id: 'SFIN-4', staffId: 'EMP-140', date: '2026-12-04', kind: 'advance', title: 'سلفة نقدية طارئة', amount: 40000, monthlyInstallment: 20000 },
    { id: 'SFIN-5', staffId: 'EMP-140', date: '2026-12-15', kind: 'deduction', title: 'خصم تأخر صباحي (15 دقيقة متكرر)', amount: 3500 },
    { id: 'SFIN-6', staffId: 'EMP-112', date: '2026-12-01', kind: 'bonus', title: 'حافز إقفال الحسابات الربع سنوية', amount: 15000 },
    { id: 'SFIN-7', staffId: 'EMP-145', date: '2026-12-06', kind: 'advance', title: 'سلفة مستلزمات شتوية', amount: 20000, monthlyInstallment: 10000 },
  ];

  const staffPayrollSlips: StaffPayrollSlip[] = [
    {
      id: 'PAY-129-12',
      staffId: 'EMP-129',
      monthKey: '2026-12',
      monthLabel: 'ديسمبر 2026',
      basePay: 95000,
      allowancesTotal: 19000,
      substitutePay: 3600,
      bonuses: 12000,
      deductions: 0,
      advanceInstallment: 15000,
      netPay: 114600,
      status: 'مستحق الصرف',
    },
    {
      id: 'PAY-129-11',
      staffId: 'EMP-129',
      monthKey: '2026-11',
      monthLabel: 'نوفمبر 2026',
      basePay: 95000,
      allowancesTotal: 19000,
      substitutePay: 1800,
      bonuses: 0,
      deductions: 0,
      advanceInstallment: 0,
      netPay: 115800,
      status: 'مصروف',
    },
    {
      id: 'PAY-112-12',
      staffId: 'EMP-112',
      monthKey: '2026-12',
      monthLabel: 'ديسمبر 2026',
      basePay: 110000,
      allowancesTotal: 20000,
      substitutePay: 0,
      bonuses: 15000,
      deductions: 0,
      advanceInstallment: 0,
      netPay: 145000,
      status: 'مستحق الصرف',
    },
    {
      id: 'PAY-104-12',
      staffId: 'EMP-104',
      monthKey: '2026-12',
      monthLabel: 'ديسمبر 2026',
      basePay: 120000,
      allowancesTotal: 30000,
      substitutePay: 0,
      bonuses: 0,
      deductions: 0,
      advanceInstallment: 0,
      netPay: 150000,
      status: 'مستحق الصرف',
    },
  ];

  const staffEvalsHistory: StaffEvalItem[] = [
    {
      id: 'EV-1',
      staffId: 'EMP-129',
      date: '2026-12-14',
      kind: 'supervision',
      title: 'زيارة إشرافية صفية — درس التفاضل (2/ث - أ)',
      evaluator: 'أ. خالد العتيبي (المشرف الأكاديمي)',
      score: 95,
      criteria: { classroomMgmt: 96, curriculumCommit: 94, preparation: 95 },
      note: 'استخدام ممتاز للسبورة التفاعلية وتوزيع الأسئلة على جميع المستويات',
    },
    {
      id: 'EV-2',
      staffId: 'EMP-129',
      date: '2026-11-28',
      kind: 'training',
      title: 'دورة استراتيجيات التقويم البنائي الحديثة (18 ساعة)',
      evaluator: 'مركز التدريب التربوي بالمديرية',
      score: 98,
      note: 'شهادة اجتياز بتقدير امتياز',
    },
    {
      id: 'EV-3',
      staffId: 'EMP-129',
      date: '2026-11-19',
      kind: 'appreciation',
      title: 'خطاب شكر وتقدير لتميز طلابه في أولمبياد الرياضيات',
      evaluator: 'أ. عبدالله المنصور (المدير العام)',
      note: 'تُضاف لملف الترقية السنوية',
    },
    {
      id: 'EV-4',
      staffId: 'EMP-140',
      date: '2026-12-12',
      kind: 'supervision',
      title: 'زيارة توجيهية — مختبر الفيزياء (2/ث - ب)',
      evaluator: 'أ. خالد العتيبي',
      score: 85,
      criteria: { classroomMgmt: 86, curriculumCommit: 88, preparation: 81 },
      note: 'شرح واضح للتجربة مع التوصية بضبط الحضور المبكر قبل قرع الجرس',
    },
    {
      id: 'EV-5',
      staffId: 'EMP-140',
      date: '2026-12-15',
      kind: 'warning',
      title: 'تنبيه إداري أول — التأخر عن الطابور الصباحي 15 دقيقة',
      evaluator: 'شؤون الموظفين',
      note: 'تم الإشعار والتوقيع بالعلم',
    },
    {
      id: 'EV-6',
      staffId: 'EMP-112',
      date: '2026-12-10',
      kind: 'admin_eval',
      title: 'التقييم الإداري الربع سنوي — دقة القيود والمطابقة اليومية',
      evaluator: 'أ. عبدالله المنصور (المدير العام)',
      score: 96,
      note: 'التزام عالٍ بإقفال الصندوق وسجلات الإيرادات دون فروقات',
    },
    {
      id: 'EV-7',
      staffId: 'EMP-112',
      date: '2026-10-18',
      kind: 'training',
      title: 'ورشة التحول الرقمي والفوترة المدرسية الموحدة',
      evaluator: 'معهد الإدارة والمالية',
    },
    {
      id: 'EV-8',
      staffId: 'EMP-145',
      date: '2026-12-01',
      kind: 'admin_eval',
      title: 'التقييم الدوري للانضباط وحراسة البوابات',
      evaluator: 'أ. عبدالله المنصور (المدير العام)',
      score: 93,
      note: 'يقظة وتعاون ممتاز مع أولياء الأمور خلال أوقات الانصراف',
    },
  ];

  const staffDocuments: StaffDocumentItem[] = [
    { id: 'SD-1', staffId: 'EMP-129', docType: 'هوية / جواز', title: 'صورة البطاقة الشخصية السارية', status: 'مكتمل', uploadedAt: '2023-09-02', fileName: 'id_fahd_129.pdf' },
    { id: 'SD-2', staffId: 'EMP-129', docType: 'شهادة جامعية', title: 'شهادة البكالوريوس — تربية رياضيات (مصدقة)', status: 'مكتمل', uploadedAt: '2023-09-02', fileName: 'bsc_math_129.pdf' },
    { id: 'SD-3', staffId: 'EMP-129', docType: 'عقد العمل الموقع', title: 'عقد العمل السنوي المجدد 2026-2027', status: 'مكتمل', uploadedAt: '2026-09-01', fileName: 'contract_2026_129.pdf' },
    { id: 'SD-4', staffId: 'EMP-129', docType: 'السيرة الذاتية', title: 'السيرة الذاتية المحدثة', status: 'مكتمل', uploadedAt: '2023-09-02', fileName: 'cv_129.pdf' },
    { id: 'SD-5', staffId: 'EMP-112', docType: 'هوية / جواز', title: 'صورة البطاقة الشخصية', status: 'مكتمل', uploadedAt: '2022-08-15', fileName: 'id_ahmed_112.pdf' },
    { id: 'SD-6', staffId: 'EMP-112', docType: 'شهادة جامعية', title: 'بكالوريوس المحاسبة والمراجعة', status: 'مكتمل', uploadedAt: '2022-08-15', fileName: 'bsc_acc_112.pdf' },
    { id: 'SD-7', staffId: 'EMP-112', docType: 'عقد العمل الموقع', title: 'عقد العمل المالي الموقع', status: 'مكتمل', uploadedAt: '2026-09-01', fileName: 'contract_112.pdf' },
    { id: 'SD-8', staffId: 'EMP-145', docType: 'هوية / جواز', title: 'صورة الهوية الوطنية', status: 'مكتمل', uploadedAt: '2020-10-01', fileName: 'id_salem_145.pdf' },
    { id: 'SD-9', staffId: 'EMP-145', docType: 'عقد العمل الموقع', title: 'عقد الحراسة والأمن المعتمد', status: 'مكتمل', uploadedAt: '2026-09-01', fileName: 'contract_145.pdf' },
  ];

  const staffCustody: StaffCustodyItem[] = [
    { id: 'CU-1', staffId: 'EMP-129', itemName: 'جهاز لوحي لرصد الحضور والدرجات (Lenovo Tab)', category: 'جهاز لوحي / لابتوب', serialOrCode: 'TAB-2026-09', deliveredDate: '2026-09-05', status: 'مسلمة للموظف', notes: 'بحالة ممتازة مع الشاحن' },
    { id: 'CU-2', staffId: 'EMP-129', itemName: 'دليل المعلم — الرياضيات (1/ث + 2/ث)', category: 'كتب معلم', serialOrCode: 'BK-MTH-04', deliveredDate: '2026-09-06', status: 'مسلمة للموظف' },
    { id: 'CU-3', staffId: 'EMP-129', itemName: 'مفتاح خزانة شعبة 2/ث - أ', category: 'مفاتيح', serialOrCode: 'KEY-201', deliveredDate: '2025-09-05', returnedDate: '2026-06-01', status: 'مسترجعة', notes: 'أُعيدت نهاية العام الماضي' },
    { id: 'CU-4', staffId: 'EMP-140', itemName: 'حقيبة أدوات مختبر الفيزياء الميدانية', category: 'أدوات مختبر', serialOrCode: 'LAB-PHY-02', deliveredDate: '2026-09-07', status: 'مسلمة للموظف' },
    { id: 'CU-5', staffId: 'EMP-112', itemName: 'لابتوب المحاسبة المالية (Dell Latitude) + مفتاح الخزنة', category: 'جهاز لوحي / لابتوب', serialOrCode: 'FIN-PC-01', deliveredDate: '2022-08-20', status: 'مسلمة للموظف' },
    { id: 'CU-6', staffId: 'EMP-145', itemName: 'طقم مفاتيح البوابة الرئيسية + جهاز لاسلكي', category: 'مفاتيح', serialOrCode: 'SEC-KEY-01', deliveredDate: '2020-10-01', status: 'مسلمة للموظف' },
  ];

  const forensicLogs: ForensicLogEntry[] = [
    {
      id: 'LOG-1',
      sensitive: true,
      action: 'تعديل درجة مرصودة مسبقاً (كيمياء)',
      actor: 'أ. خالد العتيبي (EMP-104)',
      target: 'الطالب: عمر طارق الحربي (ST-2041)',
      oldVal: '14 / 20',
      newVal: '19 / 20',
      reason: 'إعادة تصحيح السؤال الثالث بعد مراجعة ورقة الاختبار بموافقة اللجنة',
      device: 'Chrome / Win11',
      deviceTime: '10:12 ص',
      serverTime: '10:12 ص',
      offline: false,
    },
    {
      id: 'LOG-2',
      sensitive: true,
      action: 'تغيير حالة قيد طالب',
      actor: 'أ. عبدالله المنصور (المدير العام)',
      target: 'الطالب: ياسر علي القحطاني (ST-2110)',
      oldVal: 'منقطع',
      newVal: 'معيد',
      reason: 'تقديم عذر طبي معتمد من المستشفى وسداد رسوم إعادة القيد',
      device: 'Safari / MacOS',
      deviceTime: '09:40 ص',
      serverTime: '09:58 ص',
      offline: true,
    },
    {
      id: 'LOG-3',
      sensitive: false,
      action: 'إصدار سند قبض #1041',
      actor: 'أ. أحمد السالم (EMP-112)',
      target: 'الطالب: عمر طارق الحربي (ST-2041)',
      oldVal: 'عليه: 12,000 ر.ي',
      newVal: 'عليه: 5,000 ر.ي',
      reason: 'سداد جزء من المساهمة المجتمعية عبر الصندوق النقدي',
      device: 'Edge / Win11',
      deviceTime: '09:15 ص',
      serverTime: '09:15 ص',
      offline: false,
    },
  ];

  const schoolCalendar: SchoolCalendarConfig = {
    academicYearLabel: '2026 - 2027',
    startDate: '2026-09-05',
    endDate: '2027-05-27',
    weekendDays: [5],
    showHijriDates: true,
    holidays: [
      {
        id: 'HOL-1',
        title: 'عطلة اليوم الوطني للاستقلال (30 نوفمبر)',
        startDate: '2026-11-30',
        endDate: '2026-11-30',
        type: 'عطلة رسمية',
      },
      {
        id: 'HOL-2',
        title: 'إجازة منتصف العام الدراسي',
        startDate: '2027-01-16',
        endDate: '2027-01-23',
        type: 'إجازة نصف العام',
      },
    ],
  };

  const periodConfig: PeriodScheduleConfig = {
    firstAssemblyTime: '07:30',
    periodsPerDay: 6,
    defaultDurationMin: 45,
    customDurations: {},
    breakAfterPeriod: 3,
    breakDurationMin: 20,
    lateGraceMin: 10,
  };

  const timetable: TimetableSlot[] = [
    { classCode: '2/ث - أ', dayIndex: 6, period: 1, subject: 'الرياضيات', teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري' },
    { classCode: '2/ث - أ', dayIndex: 6, period: 2, subject: 'الفيزياء', teacherId: 'EMP-140', teacherName: 'أ. ناصر الزهراني' },
    { classCode: '2/ث - أ', dayIndex: 0, period: 1, subject: 'اللغة العربية', teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري' },
    { classCode: '2/ث - أ', dayIndex: 1, period: 2, subject: 'الرياضيات', teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري' },
    { classCode: '1/ث - أ', dayIndex: 6, period: 2, subject: 'الرياضيات', teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري' },
    { classCode: '1/ث - أ', dayIndex: 0, period: 2, subject: 'الفيزياء', teacherId: 'EMP-140', teacherName: 'أ. ناصر الزهراني' },
    { classCode: '2/ث - ب', dayIndex: 6, period: 3, subject: 'الفيزياء', teacherId: 'EMP-140', teacherName: 'أ. ناصر الزهراني' },
  ];

  const teacherDailyLogs: TeacherDailyLog[] = [
    { date: '2026-12-15', teacherId: 'EMP-129', status: 'present', arrivalTime: '07:22', lateMinutes: 0, periodsDelivered: 4, substitutesCovered: 1, note: 'التزام مبكر وحضور الطابور' },
    { date: '2026-12-16', teacherId: 'EMP-129', status: 'present', arrivalTime: '07:25', lateMinutes: 0, periodsDelivered: 3, substitutesCovered: 0 },
    { date: '2026-12-15', teacherId: 'EMP-140', status: 'late', arrivalTime: '07:45', lateMinutes: 15, periodsDelivered: 3, substitutesCovered: 0, note: 'تأخر 15 دقيقة عن الطابور' },
    { date: '2026-12-16', teacherId: 'EMP-140', status: 'leave', note: 'إجازة اضطرارية مفوّضة إلى أ. ماجد' },
  ];

  const teacherEvals: TeacherPerformanceEval[] = [
    {
      teacherId: 'EMP-129',
      prepScore: 95,
      deliveryScore: 94,
      commitmentScore: 96,
      substitutesCovered: 2,
      lastEvaluated: '2026-12-14',
      supervisorNote: 'تحضير نموذجي وتفاعل ممتاز مع الطلاب وقيام بحصص الاحتياط',
    },
    {
      teacherId: 'EMP-140',
      prepScore: 86,
      deliveryScore: 88,
      commitmentScore: 80,
      substitutesCovered: 0,
      lastEvaluated: '2026-12-12',
      supervisorNote: 'جيد علمياً ويحتاج مزيداً من الالتزام بوقت الطابور والحصة الأولى',
    },
  ];

  const dailyDutyRoster: DailyDutyEntry[] = [
    { dayIndex: 6, supervisorId: 'EMP-104', supervisorName: 'أ. خالد العتيبي', area: 'الساحة الرئيسية وبوابة البنين' },
    { dayIndex: 0, supervisorId: 'EMP-129', supervisorName: 'أ. فهد الدوسري', area: 'المبنى الثانوي والطابور' },
    { dayIndex: 1, supervisorId: 'EMP-104', supervisorName: 'أ. خالد العتيبي', area: 'الفسحة والساحة الغربية' },
    { dayIndex: 2, supervisorId: 'EMP-129', supervisorName: 'أ. فهد الدوسري', area: 'بوابة الانصراف والطابق الثاني' },
    { dayIndex: 3, supervisorId: 'EMP-104', supervisorName: 'أ. خالد العتيبي', area: 'الإشراف العام والأنشطة' },
  ];

  return {
    route: 'dashboard',
    previousRoute: 'students',
    activeStudentProfileId: null,
    activeStaffProfileId: null,
    theme: 'light',
    currentRole: 'principal',
    term: '2026-2',
    scope: 'all',
    isOffline: false,
    offlineQueueCount: 0,
    impersonating: null,
    ...(() => {
      const academic = migrateLegacyToAcademicStructure({
        classes,
        subjects,
        textbookSubjects,
        staff,
      });
      return {
        ...academic,
        examPapers: buildInitialExamPapers({
          gradeLevels: academic.gradeLevels,
          subjectCatalog: academic.subjectCatalog,
          staff,
        }),
        curriculumUnits: buildInitialCurriculumUnits({
          gradeLevels: academic.gradeLevels,
          subjectCatalog: academic.subjectCatalog,
        }),
        subjectBooks: buildInitialSubjectBooks({
          gradeLevels: academic.gradeLevels,
          subjectCatalog: academic.subjectCatalog,
          gradeSubjectConfigs: academic.gradeSubjectConfigs,
        }),
      };
    })(),
    classes,
    subjects,
    students,
    attendance,
    selectedAttendanceDate: DEFAULT_ATTENDANCE_DATE,
    datedAttendance: {},
    datedAttendanceNotes: {},
    submittedAttendanceDates: {},
    periodAttendance: {},
    rollCallSubmitted: false,
    schoolCalendar,
    periodConfig,
    timetable,
    teacherDailyLogs,
    teacherEvals,
    dailyDutyRoster,
    teacherLessonLogs: [
      {
        id: 'LL-1',
        teacherId: 'EMP-129',
        classCode: '2/ث - أ',
        subjectKey: 'math',
        date: '2026-12-14',
        lessonTitle: 'الدوال المثلثية وتطبيقاتها',
        pageRef: 'ص 64 - 68',
        lessonIndex: 9,
        notes: 'حل تمارين 1 إلى 4 جماعياً',
      },
      {
        id: 'LL-2',
        teacherId: 'EMP-129',
        classCode: '1/ث - أ',
        subjectKey: 'math',
        date: '2026-12-15',
        lessonTitle: 'حل المعادلات الخطية بمتغيرين',
        pageRef: 'ص 42 - 46',
        lessonIndex: 7,
      },
    ],
    teacherHomework: [
      {
        id: 'HW-1',
        teacherId: 'EMP-129',
        classCode: '2/ث - أ',
        subjectKey: 'math',
        kind: 'homework',
        title: 'تمارين الدوال المثلثية (1 إلى 6)',
        dueDate: '2026-12-22',
        maxPoints: 10,
        completedStudentIds: ['ST-2110'],
        createdAt: '2026-12-18',
      },
    ],
    teacherNotes: [
      {
        id: 'QN-1',
        teacherId: 'EMP-129',
        classCode: '2/ث - أ',
        text: 'اختبار شفهي قصير للطلاب المتعثرين في بداية الحصة القادمة',
        done: false,
        createdAt: '2026-12-16',
      },
      {
        id: 'QN-2',
        teacherId: 'EMP-129',
        classCode: '1/ث - أ',
        text: 'إحضار مسطرة الرسم البياني لشرح الدرس الجديد',
        done: false,
        createdAt: '2026-12-16',
      },
    ],
    teacherRequests: [],
    teacherSettings: {},
    gradebookSchemaKey: 'math',
    gradebookRounding: 'ceil',
    gradebookExamSync: true,
    gradebookWorkflow: 'draft',
    gradebookRows,
    controlUnmasked: false,
    controlLockLevel: 0,
    controlRegistryLocked: false,
    controlRows,
    examControl: (() => {
      const buildings = createDefaultBuildings();
      const rooms = syncRoomsFromClasses(classes, buildings, []);
      const periods = createDefaultPeriods();
      const seatRangeStarts = getDefaultSeatRangesMap();
      const groups: ExamDistributionGroup[] = [
        {
          id: 'GRP-1',
          name: 'مجموعة الدمج (الثاني + الثالث ثانوي)',
          periodId: 'PER-1',
          gradeNums: [11, 12],
          roomIds: rooms.filter((r) => r.buildingId === 'BLD-B' || r.buildingId === 'BLD-GIRLS').map((r) => r.id),
          sortMode: 'alpha',
          mergeSections: true,
          genderMode: 'all',
          excludeIsolated: true,
        },
        {
          id: 'GRP-2',
          name: 'مجموعة الفترة الثانية (إعادة استغلال نفس القاعات)',
          periodId: 'PER-2',
          gradeNums: [10, 11],
          roomIds: rooms.slice(0, 2).map((r) => r.id),
          sortMode: 'alpha',
          mergeSections: true,
          genderMode: 'all',
          excludeIsolated: true,
        },
      ];
      const distRes = distributeExamGroup({
        group: groups[0],
        allGroups: groups,
        students,
        classes,
        rooms,
        buildings,
        subjects,
        seatRangeStarts,
        perSubjectSecret: false,
        existingAssignments: [],
        existingCommittees: [],
      });
      return {
        examTitle: 'اختبارات الفصل الدراسي 2026 - 2027',
        buildings,
        rooms,
        periods,
        groups,
        seatRangeStarts,
        perSubjectSecret: false,
        assignments: distRes.assignments,
        committees: distRes.committees,
        confirmedAt: null,
        lastDistributedGroupId: groups[0].id,
      };
    })(),
    selectedCurrency: 'YER',
    financeAccounts,
    communityProjects,
    communityDonors,
    communityBillingConfig: createDefaultCommunityBillingConfig(),
    questionBank: [],
    busRoutes: [
      {
        id: 'BUS-1',
        busCode: 'ح-01',
        routeName: 'الخط الشمالي (التحرير — الحصبة — المدرسة)',
        driverName: 'أحمد صالح الحاج',
        driverPhone: '771234567',
        supervisorName: 'أ. سالم المروني',
        plateNumber: 'أ/14285',
        capacity: 28,
        monthlyFee: 8000,
        morningTime: '06:45',
        afternoonTime: '13:15',
        stops: ['جولة التحرير', 'سوق الحصبة', 'شارع الستين الشمالي', 'بوابة المدرسة'],
        assignments: [],
        active: true,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
      {
        id: 'BUS-2',
        busCode: 'ح-02',
        routeName: 'الخط الجنوبي (حدة — الأصبحي — المدرسة)',
        driverName: 'علي يحيى الشامي',
        driverPhone: '777654321',
        supervisorName: 'أ. هدى العبسي',
        plateNumber: 'أ/28910',
        capacity: 24,
        monthlyFee: 9000,
        morningTime: '06:40',
        afternoonTime: '13:20',
        stops: ['جولة حدة', 'شارع الأصبحي', 'حي بيت بوس', 'بوابة المدرسة'],
        assignments: [],
        active: true,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
    ],
    parentNotices: [],
    textbookSubjects,
    textbookCustody,
    archiveDocs,
    studentAcademicHistory: {
      'ST-2041': [
        {
          id: 'AY-2041-2025',
          academicYear: '2025 - 2026',
          gradeLabel: 'الصف الأول ثانوي',
          sectionCode: '1/ث - أ',
          gpaPct: 91.4,
          rankLabel: '#2 على الشعبة',
          resultStatus: 'ناجح',
          subjects: [
            { subjectName: 'الرياضيات', monthlyAvg: 37, midtermScore: 46, finalScore: 55, total: 92, maxTotal: 100 },
            { subjectName: 'اللغة العربية', monthlyAvg: 36, midtermScore: 45, finalScore: 54, total: 90, maxTotal: 100 },
            { subjectName: 'الفيزياء', monthlyAvg: 38, midtermScore: 47, finalScore: 56, total: 94, maxTotal: 100 },
            { subjectName: 'الكيمياء', monthlyAvg: 35, midtermScore: 44, finalScore: 54, total: 89, maxTotal: 100 },
          ],
        },
        {
          id: 'AY-2041-2024',
          academicYear: '2024 - 2025',
          gradeLabel: 'الصف التاسع الأساسي',
          sectionCode: '9/أ',
          gpaPct: 89.0,
          rankLabel: '#4 على المدرسة',
          resultStatus: 'ناجح',
          subjects: [
            { subjectName: 'الرياضيات', monthlyAvg: 35, midtermScore: 44, finalScore: 54, total: 89, maxTotal: 100 },
            { subjectName: 'اللغة العربية', monthlyAvg: 36, midtermScore: 45, finalScore: 53, total: 89, maxTotal: 100 },
            { subjectName: 'العلوم', monthlyAvg: 36, midtermScore: 44, finalScore: 54, total: 90, maxTotal: 100 },
          ],
        },
      ],
      'ST-2110': [
        {
          id: 'AY-2110-2025',
          academicYear: '2025 - 2026',
          gradeLabel: 'الصف الثاني ثانوي',
          sectionCode: '2/ث - أ',
          gpaPct: 54.0,
          rankLabel: '—',
          resultStatus: 'راسب',
          subjects: [
            { subjectName: 'الرياضيات', monthlyAvg: 22, midtermScore: 24, finalScore: 26, total: 48, maxTotal: 100 },
            { subjectName: 'الفيزياء', monthlyAvg: 20, midtermScore: 22, finalScore: 25, total: 45, maxTotal: 100 },
            { subjectName: 'اللغة العربية', monthlyAvg: 28, midtermScore: 34, finalScore: 41, total: 69, maxTotal: 100 },
          ],
        },
      ],
    },
    studentBehaviors: {
      'ST-2041': [
        {
          id: 'BH-1',
          studentId: 'ST-2041',
          kind: 'positive',
          category: 'شهادة تقدير وتفوق',
          title: 'المركز الثاني في أولمبياد الرياضيات على مستوى المديرية',
          points: 25,
          date: '2026-11-18',
          recordedBy: 'أ. فهد الدوسري',
          notes: 'مشاركة متميزة وتمثيل مشرّف للمدرسة',
        },
        {
          id: 'BH-2',
          studentId: 'ST-2041',
          kind: 'positive',
          category: 'نشاط ومبادرة',
          title: 'تنظيم الإذاعة المدرسية الأسبوعية',
          points: 10,
          date: '2026-12-03',
          recordedBy: 'أ. خالد العتيبي',
        },
        {
          id: 'BH-3',
          studentId: 'ST-2041',
          kind: 'disciplinary',
          category: 'تنبيه غياب متكرر',
          title: 'تنبيه حول الغياب ليومين متتاليين دون إشعار مسبق',
          points: 5,
          date: '2026-12-10',
          recordedBy: 'أ. خالد العتيبي',
          guardianSigned: true,
          notes: 'تم التواصل مع ولي الأمر طارق الحربي وتعهد بالانضباط',
        },
      ],
      'ST-2110': [
        {
          id: 'BH-4',
          studentId: 'ST-2110',
          kind: 'disciplinary',
          category: 'تعهد ولي أمر',
          title: 'تعهد خطي بعدم تكرار التأخر الصباحي',
          points: 5,
          date: '2026-12-08',
          recordedBy: 'أ. عبدالله المنصور',
          guardianSigned: true,
          notes: 'حضر ولي الأمر علي القحطاني ووقّع التعهد في الأرشيف',
        },
      ],
    },
    etlStep: 1,
    etlSelectedSheet: 'الشعبة 2/ث - أ',
    etlConflictPolicy: 'overwrite',
    etlRows,
    etlLastBatchId: null,
    etlBatchUndone: false,
    letterhead: {
      right1: 'الجمهورية اليمنية - وزارة التربية والتعليم',
      right2: 'مكتب التربية والتعليم - مديرية عتمة',
      school: 'مدرسة النور النموذجية الأساسية والثانوية',
      left: 'العام الدراسي: 2026 - 2027م',
    },
    reportHistory: [
      { name: 'الإحصائية الختامية - نسخة 2', scope: 'كل الصفوف · PDF (A3)', security: 'معتمد رسمياً + QR', date: '2026-12-16 09:40 ص' },
      { name: 'كشف الذمم التفصيلي (له / عليه)', scope: 'ريال يمني · Excel معادلات', security: 'حساس (موثّق بالتدقيق)', date: '2026-12-15 01:15 م' },
    ],
    staff,
    assignments,
    staffPastAssignments,
    staffLeaveRequests,
    staffFinancialLedger,
    staffPayrollSlips,
    staffEvalsHistory,
    staffDocuments,
    staffCustody,
    rbacTemplates: {
      teacher: [
        { module: 'رصد الدرجات والاختبارات', perms: [1, 1, 1, 0, 1, 0] },
        { module: 'التحضير والغياب اليومي', perms: [1, 1, 1, 0, 0, 0] },
        { module: 'المالية والرسوم الدراسية', perms: [0, 0, 0, 0, 0, 0] },
        { module: 'ملفات الطلاب (شؤون طلاب)', perms: [1, 0, 0, 0, 0, 0] },
      ],
      supervisor: [
        { module: 'رصد الدرجات والاختبارات', perms: [1, 0, 1, 0, 1, 1] },
        { module: 'التحضير والغياب اليومي', perms: [1, 1, 1, 0, 1, 1] },
        { module: 'المالية والرسوم الدراسية', perms: [0, 0, 0, 0, 0, 0] },
        { module: 'ملفات الطلاب (شؤون طلاب)', perms: [1, 1, 1, 0, 1, 0] },
      ],
      accountant: [
        { module: 'رصد الدرجات والاختبارات', perms: [0, 0, 0, 0, 0, 0] },
        { module: 'التحضير والغياب اليومي', perms: [0, 0, 0, 0, 0, 0] },
        { module: 'المالية والرسوم الدراسية', perms: [1, 1, 1, 0, 1, 1] },
        { module: 'ملفات الطلاب (شؤون طلاب)', perms: [1, 0, 0, 0, 1, 0] },
      ],
    },
    termLockEnabled: true,
    forensicLogs,
    pendingApprovals: [
      { id: 101, title: 'إذن خروج مبكر - الطالب ياسر علي القحطاني', sub: 'موعد طبي · موافقة ولي الأمر مرفقة', roles: ['principal', 'supervisor'], category: 'شؤون طلاب' },
      { id: 102, title: 'سند صرف رقم #4412 (2,400 ر.س)', sub: 'صيانة أجهزة المعمل · أعده المحاسب أحمد السالم', roles: ['principal', 'accountant'], category: 'مالي' },
      { id: 103, title: 'طلب إجازة اضطرارية (يوم واحد)', sub: 'المعلم: أ. ناصر الزهراني · غداً الخميس', roles: ['principal', 'supervisor'], category: 'موارد بشرية' },
    ],
    liveRooms: [
      { name: '3/ث - أ', subject: 'فيزياء', teacher: 'أ. ماجد الحربي', vacant: false },
      { name: '2/ث - ب', subject: 'حصة فراغ / انتظار', teacher: 'المعلم غائب (أ. ناصر)', vacant: true },
      { name: '1/ث - أ', subject: 'رياضيات', teacher: 'أ. فهد الدوسري', vacant: false },
      { name: '3/م - ج', subject: 'حصة فراغ / انتظار', teacher: 'لم يحضر المعلم بعد', vacant: true },
      { name: '2/م - أ', subject: 'لغة عربية', teacher: 'أ. عادل الشهري', vacant: false },
      { name: '6/ب - أ', subject: 'علوم', teacher: 'أ. راشد العنزي', vacant: false },
    ],
  };
}

function normalizeLoadedClasses(classes: GradeClassRecord[]): GradeClassRecord[] {
  return classes.map((cls) => {
    if (cls.stage === 'ثانوي' && cls.gradeNum < 10) {
      const mapped = cls.gradeNum <= 4 ? 10 : cls.gradeNum === 5 ? 11 : 12;
      return { ...cls, gradeNum: mapped };
    }
    if (cls.stage === 'إعدادي' && (cls.gradeNum < 7 || cls.gradeNum > 9)) {
      const mapped = cls.gradeNum <= 1 ? 7 : cls.gradeNum === 2 ? 8 : 9;
      return { ...cls, gradeNum: mapped };
    }
    if (cls.stage === 'أساسي' && (cls.gradeNum < 1 || cls.gradeNum > 6)) {
      return { ...cls, gradeNum: 1 };
    }
    return cls;
  });
}

function loadState(storageKey = STORAGE_KEY): AppState {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(storageKey) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      const base = createInitialState();
      return {
        ...base,
        ...parsed,
        selectedAttendanceDate: parsed.selectedAttendanceDate || base.selectedAttendanceDate,
        datedAttendance: parsed.datedAttendance || base.datedAttendance,
        datedAttendanceNotes: parsed.datedAttendanceNotes || base.datedAttendanceNotes,
        submittedAttendanceDates: parsed.submittedAttendanceDates || base.submittedAttendanceDates,
        schoolCalendar: parsed.schoolCalendar
          ? {
              ...base.schoolCalendar,
              ...parsed.schoolCalendar,
              weekendDays: Array.isArray(parsed.schoolCalendar.weekendDays)
                ? parsed.schoolCalendar.weekendDays
                : base.schoolCalendar.weekendDays,
              holidays: Array.isArray(parsed.schoolCalendar.holidays)
                ? parsed.schoolCalendar.holidays
                : base.schoolCalendar.holidays,
            }
          : base.schoolCalendar,
        periodConfig: parsed.periodConfig
          ? {
              ...base.periodConfig,
              ...parsed.periodConfig,
              customDurations: parsed.periodConfig.customDurations || {},
            }
          : base.periodConfig,
        timetable: Array.isArray(parsed.timetable) ? parsed.timetable : base.timetable,
        teacherDailyLogs: Array.isArray(parsed.teacherDailyLogs) ? parsed.teacherDailyLogs : base.teacherDailyLogs,
        teacherEvals: Array.isArray(parsed.teacherEvals) ? parsed.teacherEvals : base.teacherEvals,
        dailyDutyRoster: Array.isArray(parsed.dailyDutyRoster) ? parsed.dailyDutyRoster : base.dailyDutyRoster,
        classes:
          Array.isArray(parsed.classes) && parsed.classes.length > 0
            ? normalizeLoadedClasses(parsed.classes)
            : base.classes,
        subjects: Array.isArray(parsed.subjects) && parsed.subjects.length > 0 ? parsed.subjects : base.subjects,
        ...(() => {
          const loadedClasses =
            Array.isArray(parsed.classes) && parsed.classes.length > 0
              ? normalizeLoadedClasses(parsed.classes)
              : base.classes;
          const loadedSubjects =
            Array.isArray(parsed.subjects) && parsed.subjects.length > 0 ? parsed.subjects : base.subjects;
          const loadedBooks =
            Array.isArray(parsed.textbookSubjects) && parsed.textbookSubjects.length > 0
              ? parsed.textbookSubjects
              : base.textbookSubjects;
          const loadedStaff = Array.isArray(parsed.staff) ? parsed.staff : base.staff;
          const hasNormalized =
            Array.isArray(parsed.gradeLevels) &&
            parsed.gradeLevels.length > 0 &&
            Array.isArray(parsed.sections);
          if (hasNormalized) {
            const normalizedGrades = (parsed.gradeLevels as GradeLevel[]).map((g) => ({
              ...g,
              isMinisterial:
                typeof g.isMinisterial === 'boolean'
                  ? g.isMinisterial
                  : g.legacyGradeNum === 9 || g.legacyGradeNum === 12,
              gradingPreset: g.gradingPreset || 'yemeni_50_50',
            }));
            return {
              gradeLevels: normalizedGrades,
              sections: parsed.sections as Section[],
              subjectCatalog: Array.isArray(parsed.subjectCatalog) && parsed.subjectCatalog.length > 0
                ? parsed.subjectCatalog
                : migrateLegacyToAcademicStructure({
                    classes: loadedClasses,
                    subjects: loadedSubjects,
                    textbookSubjects: loadedBooks,
                    staff: loadedStaff,
                  }).subjectCatalog,
              gradeSubjectConfigs: Array.isArray(parsed.gradeSubjectConfigs)
                ? parsed.gradeSubjectConfigs
                : base.gradeSubjectConfigs,
              gradeAuditCommittees:
                parsed.gradeAuditCommittees && typeof parsed.gradeAuditCommittees === 'object'
                  ? parsed.gradeAuditCommittees
                  : base.gradeAuditCommittees,
              examPapers: Array.isArray(parsed.examPapers) ? parsed.examPapers : base.examPapers,
              curriculumUnits: Array.isArray(parsed.curriculumUnits)
                ? parsed.curriculumUnits
                : base.curriculumUnits,
              subjectBooks: Array.isArray(parsed.subjectBooks)
                ? parsed.subjectBooks
                : base.subjectBooks,
            };
          }
          const migrated = migrateLegacyToAcademicStructure({
            classes: loadedClasses,
            subjects: loadedSubjects,
            textbookSubjects: loadedBooks,
            staff: loadedStaff,
          });
          return {
            ...migrated,
            examPapers: Array.isArray(parsed.examPapers)
              ? parsed.examPapers
              : buildInitialExamPapers({
                  gradeLevels: migrated.gradeLevels,
                  subjectCatalog: migrated.subjectCatalog,
                  staff: loadedStaff,
                }),
            curriculumUnits: Array.isArray(parsed.curriculumUnits)
              ? parsed.curriculumUnits
              : buildInitialCurriculumUnits({
                  gradeLevels: migrated.gradeLevels,
                  subjectCatalog: migrated.subjectCatalog,
                }),
            subjectBooks: Array.isArray(parsed.subjectBooks)
              ? parsed.subjectBooks
              : buildInitialSubjectBooks({
                  gradeLevels: migrated.gradeLevels,
                  subjectCatalog: migrated.subjectCatalog,
                  gradeSubjectConfigs: migrated.gradeSubjectConfigs,
                }),
          };
        })(),
        previousRoute: parsed.previousRoute || 'students',
        activeStudentProfileId: parsed.activeStudentProfileId || null,
        activeStaffProfileId: parsed.activeStaffProfileId || null,
        studentAcademicHistory: parsed.studentAcademicHistory || base.studentAcademicHistory,
        studentBehaviors: parsed.studentBehaviors || base.studentBehaviors,
        staffPastAssignments: parsed.staffPastAssignments || base.staffPastAssignments,
        staffLeaveRequests: Array.isArray(parsed.staffLeaveRequests) ? parsed.staffLeaveRequests : base.staffLeaveRequests,
        staffFinancialLedger: Array.isArray(parsed.staffFinancialLedger) ? parsed.staffFinancialLedger : base.staffFinancialLedger,
        staffPayrollSlips: Array.isArray(parsed.staffPayrollSlips) ? parsed.staffPayrollSlips : base.staffPayrollSlips,
        staffEvalsHistory: Array.isArray(parsed.staffEvalsHistory) ? parsed.staffEvalsHistory : base.staffEvalsHistory,
        staffDocuments: Array.isArray(parsed.staffDocuments) ? parsed.staffDocuments : base.staffDocuments,
        staffCustody: Array.isArray(parsed.staffCustody) ? parsed.staffCustody : base.staffCustody,
        periodAttendance:
          parsed.periodAttendance && typeof parsed.periodAttendance === 'object'
            ? parsed.periodAttendance
            : base.periodAttendance,
        teacherLessonLogs: Array.isArray(parsed.teacherLessonLogs)
          ? parsed.teacherLessonLogs
          : base.teacherLessonLogs,
        teacherHomework: Array.isArray(parsed.teacherHomework)
          ? parsed.teacherHomework
          : base.teacherHomework,
        teacherNotes: Array.isArray(parsed.teacherNotes) ? parsed.teacherNotes : base.teacherNotes,
        teacherRequests: Array.isArray(parsed.teacherRequests)
          ? parsed.teacherRequests
          : base.teacherRequests,
        teacherSettings:
          parsed.teacherSettings && typeof parsed.teacherSettings === 'object'
            ? parsed.teacherSettings
            : base.teacherSettings,
        examControl: parsed.examControl
          ? {
              ...base.examControl,
              ...parsed.examControl,
              buildings: Array.isArray(parsed.examControl.buildings)
                ? parsed.examControl.buildings
                : base.examControl.buildings,
              rooms: Array.isArray(parsed.examControl.rooms)
                ? parsed.examControl.rooms
                : base.examControl.rooms,
              periods: Array.isArray(parsed.examControl.periods)
                ? parsed.examControl.periods
                : base.examControl.periods,
              groups: Array.isArray(parsed.examControl.groups)
                ? parsed.examControl.groups
                : base.examControl.groups,
              seatRangeStarts: parsed.examControl.seatRangeStarts || base.examControl.seatRangeStarts,
              assignments: Array.isArray(parsed.examControl.assignments)
                ? parsed.examControl.assignments
                : base.examControl.assignments,
              committees: Array.isArray(parsed.examControl.committees)
                ? parsed.examControl.committees
                : base.examControl.committees,
            }
          : base.examControl,
        communityBillingConfig: mergeCommunityBillingConfig(parsed.communityBillingConfig),
        questionBank: Array.isArray(parsed.questionBank) ? parsed.questionBank : base.questionBank,
        busRoutes: Array.isArray(parsed.busRoutes) ? parsed.busRoutes : base.busRoutes,
        parentNotices: Array.isArray(parsed.parentNotices) ? parsed.parentNotices : base.parentNotices,
      };
    }
  } catch {
    // Fallback to initial seed state
  }
  return createInitialState();
}

export const ROLE_META: Record<UserRole, { name: string; label: string }> = {
  principal: { name: 'أ. عبدالله المنصور', label: 'المدير العام' },
  supervisor: { name: 'أ. خالد العتيبي', label: 'المشرف الأكاديمي' },
  accountant: { name: 'أ. أحمد السالم', label: 'المحاسب المالي' },
  teacher: { name: 'أ. فهد الدوسري', label: 'معلم رياضيات' },
};

type Listener = () => void;

class UnifiedSchoolStore {
  private activeStorageKey: string = STORAGE_KEY;
  state: AppState = loadState(STORAGE_KEY);
  private listeners = new Set<Listener>();
  private deletionListener: ((kind: 'student' | 'staff', ids: string[]) => void) | null = null;

  setDeletionListener(fn: ((kind: 'student' | 'staff', ids: string[]) => void) | null) {
    this.deletionListener = fn;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getListenerCount(): number {
    return this.listeners.size;
  }

  getActiveStorageKey(): string {
    return this.activeStorageKey;
  }

  buildScopeStorageKey(scopeId: string): string {
    const clean = scopeId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 160);
    return `school_erp_ws_${clean}_v1`;
  }

  hasStoredScope(scopeId: string): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      return localStorage.getItem(this.buildScopeStorageKey(scopeId)) !== null;
    } catch {
      return false;
    }
  }

  switchStorageScope(scopeId: string | null, opts?: { seedFromLegacy?: boolean; emptyIfNew?: boolean }) {
    const nextKey = scopeId ? this.buildScopeStorageKey(scopeId) : STORAGE_KEY;
    if (nextKey === this.activeStorageKey) return;

    // Preserve current scope data before switching — never delete local data
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.activeStorageKey, JSON.stringify(this.state));
      }
    } catch {
      // Ignore quota issues
    }

    this.activeStorageKey = nextKey;
    const exists = (() => {
      try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(nextKey) !== null;
      } catch {
        return false;
      }
    })();

    if (exists) {
      this.state = loadState(nextKey);
    } else if (opts?.seedFromLegacy && scopeId) {
      this.state = loadState(STORAGE_KEY);
    } else if (opts?.emptyIfNew && scopeId) {
      const fresh = createInitialState();
      fresh.students = [];
      fresh.staff = [];
      fresh.gradebookRows = [];
      fresh.controlRows = [];
      fresh.financeAccounts = [];
      fresh.forensicLogs = [];
      fresh.archiveDocs = {};
      fresh.attendance = {};
      fresh.datedAttendance = {};
      fresh.periodAttendance = {};
      fresh.teacherLessonLogs = [];
      fresh.teacherHomework = [];
      fresh.teacherNotes = [];
      fresh.teacherRequests = [];
      fresh.teacherSettings = {};
      fresh.studentAcademicHistory = {};
      fresh.studentBehaviors = {};
      this.state = fresh;
    } else {
      this.state = loadState(STORAGE_KEY);
    }
    this.persistAndNotify();
  }

  private persistAndNotify() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.activeStorageKey, JSON.stringify(this.state));
      }
    } catch {
      // Ignore quota issues
    }
    const snapshot = Array.from(this.listeners);
    for (const fn of snapshot) {
      if (this.listeners.has(fn)) {
        fn();
      }
    }
  }

  update(mutator: (draft: AppState) => void) {
    const prevStudentIds = this.deletionListener
      ? this.state.students.map((st) => st.id)
      : null;
    const prevStaffIds = this.deletionListener
      ? this.state.staff.map((m) => m.id)
      : null;

    mutator(this.state);

    if (this.deletionListener && prevStudentIds && prevStaffIds) {
      const nextStudentSet = new Set(this.state.students.map((st) => st.id));
      const removedStudents = prevStudentIds.filter((id) => !nextStudentSet.has(id));
      if (removedStudents.length > 0) {
        this.deletionListener('student', removedStudents);
      }

      const nextStaffSet = new Set(this.state.staff.map((m) => m.id));
      const removedStaff = prevStaffIds.filter((id) => !nextStaffSet.has(id));
      if (removedStaff.length > 0) {
        this.deletionListener('staff', removedStaff);
      }
    }

    if (this.state.isOffline) {
      this.state.offlineQueueCount++;
    }
    this.persistAndNotify();
  }

  resetDemoData() {
    this.state = createInitialState();
    this.persistAndNotify();
  }

  navigate(route: RouteId) {
    if (this.state.route === route) return;
    this.state.route = route;
    this.persistAndNotify();
  }

  addAudit(sensitive: boolean, action: string, target: string, oldVal: string, newVal: string, reason: string) {
    const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
    const actorMeta = ROLE_META[this.state.currentRole];
    this.state.forensicLogs.unshift({
      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 99)}`,
      sensitive,
      action,
      actor: `${actorMeta.name} (${actorMeta.label})`,
      target,
      oldVal,
      newVal,
      reason,
      device: navigator.userAgent.includes('Android') ? 'Android Touch' : 'Windows Desktop',
      deviceTime: now,
      serverTime: now,
      offline: this.state.isOffline,
    });
  }

  // Explicit Entity Separation Selectors (Students vs Teachers & Admin Staff)
  getActiveStudents() {
    return partitionStudents(this.state.students).active;
  }

  getIsolatedStudents() {
    return partitionStudents(this.state.students).isolated;
  }

  getTeachersOnly() {
    return partitionStaffMembers(this.state.staff, this.state.assignments, this.state.timetable).teachers;
  }

  getAdminStaffOnly() {
    return partitionStaffMembers(this.state.staff, this.state.assignments, this.state.timetable).adminAndSupport;
  }

  // Shared cross-screen helpers
  getStudentBalance(studentId: string) {
    const acc = this.state.financeAccounts.find((a) => a.studentId === studentId);
    if (!acc) return { dir: 'zero' as const, absBal: 0, currency: 'YER' as CurrencyCode, sym: CURRENCY_SYMBOLS.YER };
    const sum = calcAccountSummary(acc.entries);
    return { ...sum, currency: acc.currency, sym: CURRENCY_SYMBOLS[acc.currency] };
  }

  getStudentTextbookFines(studentId: string): number {
    const custody = this.state.textbookCustody[studentId];
    if (!custody) return 0;
    let total = 0;
    for (const sub of this.state.textbookSubjects) {
      if (custody[sub.key] === 'damaged') total += sub.price;
    }
    return total;
  }

  getSubjectSchema(subjectKey: string) {
    const found = this.state.subjects.find((s) => s.key === subjectKey);
    if (found) return { name: found.name, cols: found.cols };
    return GRADEBOOK_SCHEMAS[subjectKey] || GRADEBOOK_SCHEMAS.math;
  }

  getStudentCourseworkAverageOrNull(studentId: string, subjectKey?: string): number | null {
    const gb = this.state.gradebookRows.find((r) => r.studentId === studentId);
    if (!gb) return null;
    if (subjectKey) {
      const entry = gb.scores[subjectKey];
      if (!entry || Object.keys(entry).length === 0) return null;
      const cols = this.getSubjectSchema(subjectKey).cols;
      return calcGradebookResult(entry, cols, this.state.gradebookRounding).earned;
    }
    const keys = Object.keys(gb.scores || {}).filter((k) => {
      const e = gb.scores[k];
      return e && Object.keys(e).length > 0;
    });
    if (keys.length === 0) return null;
    let sum = 0;
    let count = 0;
    for (const k of keys) {
      const cols = this.getSubjectSchema(k).cols;
      const res = calcGradebookResult(gb.scores[k], cols, this.state.gradebookRounding);
      if (res.max > 0) {
        sum += res.earned;
        count++;
      }
    }
    if (count === 0) return null;
    return this.state.gradebookRounding === 'ceil'
      ? Math.ceil(sum / count)
      : Math.round((sum / count) * 10) / 10;
  }

  getStudentCourseworkTotal(studentId: string, subjectKey?: string): number {
    return this.getStudentCourseworkAverageOrNull(studentId, subjectKey) ?? 0;
  }

  // Cross-screen mutation: damaging/losing a book posts a real fine to student's finance ledger
  applyTextbookAction(studentId: string, subKey: string, action: 'new' | 'used' | 'backorder' | 'replace' | 'returned' | 'damaged') {
    let message = '';
    this.update((s) => {
      const student = s.students.find((x) => x.id === studentId);
      const sub = s.textbookSubjects.find((x) => x.key === subKey);
      if (!student || !sub) return;
      if (!s.textbookCustody[studentId]) {
        s.textbookCustody[studentId] = { math: 'none', physics: 'none', chem: 'none', arabic: 'none', english: 'none' };
      }

      const prevStatus: BookCustodyStatus = s.textbookCustody[studentId][subKey] || 'none';

      if (action === 'new') {
        if (sub.newStock <= 0) {
          s.textbookCustody[studentId][subKey] = 'backorder';
          message = `نفد الرصيد الجديد لمادة ${sub.name}؛ وُضع في قائمة الانتظار`;
        } else {
          sub.newStock--;
          s.textbookCustody[studentId][subKey] = 'new';
          message = `تم تسليم نسخة جديدة من ${sub.name} وخصمها من المخزن`;
        }
      } else if (action === 'used') {
        if (sub.usedStock <= 0) {
          message = `لا تتوفر نسخ مستخدمة من ${sub.name} حالياً`;
          return;
        }
        sub.usedStock--;
        s.textbookCustody[studentId][subKey] = 'used';
        message = `تم تسليم نسخة مستخدمة من ${sub.name} وخصمها من المخزن`;
      } else if (action === 'backorder') {
        s.textbookCustody[studentId][subKey] = 'backorder';
        message = `تم إدراج ${sub.name} في قائمة النواقص`;
      } else if (action === 'replace') {
        if (sub.newStock <= 0) {
          message = `لا تتوفر نسخة بديلة في المخزن لمادة ${sub.name}`;
          return;
        }
        sub.newStock--;
        s.textbookCustody[studentId][subKey] = 'new';
        message = `تم استبدال النسخة التالفة مصنعياً من ${sub.name}`;
      } else if (action === 'returned') {
        sub.usedStock++;
        s.textbookCustody[studentId][subKey] = 'returned';
        message = `تم إرجاع ${sub.name} سليماً وأُضيف لرصيد التدوير`;
      } else if (action === 'damaged') {
        s.textbookCustody[studentId][subKey] = 'damaged';
        // Post real fine to Finance ledger!
        let acc = s.financeAccounts.find((a) => a.studentId === studentId);
        if (!acc) {
          acc = { studentId, currency: 'YER', installments: 'رسوم عُهد', entries: [] };
          s.financeAccounts.push(acc);
        }
        acc.entries.push({
          id: `FINE-${Date.now()}`,
          date: '2026-12-16',
          desc: `غرامة كتاب ${sub.name} تالف/مفقود (ربط المخزون)`,
          debit: sub.price,
          credit: 0,
          type: 'fine',
          voided: false,
        });
        this.addAudit(
          true,
          'ترحيل غرامة تلف/فقدان كتاب إلى الذمم المالية',
          `${student.name} · ${sub.name}`,
          prevStatus,
          `تالف (+${sub.price} ر.ي)`,
          'تسجيل تلف عهدة مدرسية عبر شاشة الكتب'
        );
        message = `تم تسجيل ${sub.name} تالفاً وترحيل غرامة ${sub.price.toLocaleString()} ر.ي إلى الذمم المالية`;
      }
    });
    return message;
  }

  getAttendanceStatus(studentId: string, day: number): AttendanceCode {
    return this.state.attendance[studentId]?.records[day] || 'P';
  }

  addClass(
    input: NewClassValidationInput,
    addToLiveMap = true
  ): { ok: boolean; error?: string; created?: GradeClassRecord } {
    const check = validateNewClassInput(input, this.state.classes);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }

    const newClass: GradeClassRecord = {
      id: `CLS-${Date.now()}`,
      code: check.normalizedCode,
      label: check.resolvedLabel,
      stage: input.stage,
      gradeNum: input.gradeNum,
      branch: input.branch,
      capacity: Math.round(input.capacity),
      location: check.normalizedLocation || undefined,
      mapPin: input.mapPin,
    };

    this.update((draft) => {
      draft.classes.push(newClass);
      draft.examControl.rooms = syncRoomsFromClasses(
        draft.classes,
        draft.examControl.buildings,
        draft.examControl.rooms
      );
      const coreKeys = new Set(
        newClass.stage === 'ثانوي'
          ? ['math', 'quran', 'arabic', 'english', 'physics', 'chem']
          : ['math', 'quran', 'arabic', 'english']
      );
      for (const sub of draft.subjects) {
        if (coreKeys.has(sub.key) && !sub.gradeCodes.includes(newClass.code)) {
          sub.gradeCodes.push(newClass.code);
        }
      }
      if (addToLiveMap && !draft.liveRooms.some((r) => r.name === newClass.code)) {
        draft.liveRooms.push({
          name: newClass.code,
          subject: 'فصل مضاف حديثاً',
          teacher: 'بانتظار إسناد الحصص',
          vacant: true,
        });
      }
      this.addAudit(
        false,
        'إضافة صف دراسي / شعبة جديدة',
        newClass.label,
        '—',
        `${newClass.stage} · ${formatBranchLabel(newClass.branch)} · سعة ${newClass.capacity}${newClass.location ? ` · ${newClass.location}` : ''}`,
        'تهيئة الهيكل الدراسي والصفوف'
      );
    });

    return { ok: true, created: newClass };
  }

  updateClass(
    classId: string,
    input: NewClassValidationInput,
    addToLiveMap = true
  ): { ok: boolean; error?: string; updated?: GradeClassRecord } {
    const existingCls = this.state.classes.find((c) => c.id === classId);
    if (!existingCls) return { ok: false, error: 'الصف الدراسي غير موجود' };

    const check = validateNewClassInput(input, this.state.classes, classId);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }

    const oldCode = existingCls.code;
    const oldLabel = existingCls.label;
    const updatedClass: GradeClassRecord = {
      ...existingCls,
      code: check.normalizedCode,
      label: check.resolvedLabel,
      stage: input.stage,
      gradeNum: input.gradeNum,
      branch: input.branch,
      capacity: Math.round(input.capacity),
      location: check.normalizedLocation || undefined,
      mapPin: input.mapPin,
    };

    this.update((draft) => {
      const idx = draft.classes.findIndex((c) => c.id === classId);
      if (idx === -1) return;
      draft.classes[idx] = updatedClass;

      if (oldCode !== updatedClass.code) {
        for (const st of draft.students) {
          if (st.grade === oldCode) {
            st.grade = updatedClass.code;
          }
        }
        for (const sub of draft.subjects) {
          sub.gradeCodes = sub.gradeCodes.map((g) => (g === oldCode ? updatedClass.code : g));
        }
        for (const assign of draft.assignments) {
          if (assign.section === oldCode) {
            assign.section = updatedClass.code;
          }
        }
        for (const room of draft.liveRooms) {
          if (room.name === oldCode) {
            room.name = updatedClass.code;
          }
        }
      }

      if (addToLiveMap && !draft.liveRooms.some((r) => r.name === updatedClass.code)) {
        draft.liveRooms.push({
          name: updatedClass.code,
          subject: 'فصل مفعّل',
          teacher: 'بانتظار إسناد الحصص',
          vacant: true,
        });
      } else if (!addToLiveMap) {
        draft.liveRooms = draft.liveRooms.filter((r) => r.name !== updatedClass.code);
      }

      this.addAudit(
        false,
        'تعديل بيانات صف دراسي / شعبة',
        updatedClass.label,
        oldLabel,
        `${updatedClass.stage} · المستوى ${updatedClass.gradeNum} · ${formatBranchLabel(updatedClass.branch)} · سعة ${updatedClass.capacity}${updatedClass.location ? ` · ${updatedClass.location}` : ''}`,
        'تحديث بيانات الصفوف والشعب الدراسية'
      );
    });

    return { ok: true, updated: updatedClass };
  }

  removeClass(classId: string): { ok: boolean; error?: string } {
    const target = this.state.classes.find((c) => c.id === classId);
    if (!target) return { ok: false, error: 'الصف غير موجود' };
    const enrolled = this.state.students.filter((st) => st.grade === target.code).length;
    if (enrolled > 0) {
      return { ok: false, error: `لا يمكن حذف الصف (${target.code}) لوجود ${enrolled} طلاب مقيدين فيه` };
    }
    this.update((draft) => {
      draft.classes = draft.classes.filter((c) => c.id !== classId);
      draft.liveRooms = draft.liveRooms.filter((r) => r.name !== target.code);
      for (const sub of draft.subjects) {
        sub.gradeCodes = sub.gradeCodes.filter((g) => g !== target.code);
      }
      this.addAudit(false, 'حذف صف دراسي فارغ', target.label, 'مفعّل', 'محذوف', 'إدارة الصفوف والشعب');
    });
    return { ok: true };
  }

  /* ========================================================================
     Single-Source-of-Truth Academic Structure Mutators (GradesManagementView)
     Every change automatically projects to classes, subjects, textbookSubjects,
     examControl.rooms, and liveRooms so ALL downstream screens stay synced.
     ======================================================================== */
  saveGradeLevel(
    input: {
      name: string;
      code: string;
      stage: GradeStageKey;
      track: GradeTrack;
      nextGradeId: string | null;
      legacyGradeNum: number;
      isActive?: boolean;
      isMinisterial?: boolean;
      gradingPreset?: 'yemeni_50_50' | 'final_40_60';
    },
    editingId?: string
  ): { ok: boolean; error?: string; grade?: GradeLevel } {
    const check = validateGradeLevelInput(input, this.state.gradeLevels, editingId);
    if (!check.ok) return { ok: false, error: check.error };

    let saved!: GradeLevel;
    this.update((draft) => {
      if (editingId) {
        const idx = draft.gradeLevels.findIndex((g) => g.id === editingId);
        if (idx === -1) return;
        saved = {
          ...draft.gradeLevels[idx],
          name: input.name.trim(),
          code: input.code.trim(),
          stage: input.stage,
          track: input.track,
          nextGradeId: input.nextGradeId || null,
          legacyGradeNum: input.legacyGradeNum,
          isActive: input.isActive ?? draft.gradeLevels[idx].isActive,
          isMinisterial: input.isMinisterial ?? draft.gradeLevels[idx].isMinisterial,
          gradingPreset: input.gradingPreset ?? draft.gradeLevels[idx].gradingPreset ?? 'yemeni_50_50',
        };
        draft.gradeLevels[idx] = saved;
      } else {
        const maxOrder = draft.gradeLevels.reduce((m, g) => Math.max(m, g.order), 0);
        saved = {
          id: `GRD-${Date.now()}`,
          name: input.name.trim(),
          code: input.code.trim(),
          order: maxOrder + 1,
          stage: input.stage,
          track: input.track,
          isActive: input.isActive ?? true,
          nextGradeId: input.nextGradeId || null,
          legacyGradeNum: input.legacyGradeNum,
          isMinisterial: input.isMinisterial ?? (input.legacyGradeNum === 9 || input.legacyGradeNum === 12),
          gradingPreset: input.gradingPreset ?? 'yemeni_50_50',
        };
        draft.gradeLevels.push(saved);
        if (!draft.gradeAuditCommittees[saved.id]) {
          draft.gradeAuditCommittees[saved.id] = {
            gradeLevelId: saved.id,
            chairName: 'رئيس الكنترول / المشرف الأكاديمي',
            reviewerIds: [],
            approvalStatus: 'draft',
            lastReviewedAt: null,
            notes: '',
          };
        }
      }
      syncLegacyProjectionsFromAcademicConfig(draft);
      draft.examControl.rooms = syncRoomsFromClasses(
        draft.classes,
        draft.examControl.buildings,
        draft.examControl.rooms
      );
      this.addAudit(
        false,
        editingId ? 'تعديل صف دراسي' : 'إضافة صف دراسي جديد',
        saved.name,
        '—',
        `${saved.code} · ${saved.stage === 'basic' ? 'الأساسية' : 'الثانوية'} · ${saved.track}`,
        'إدارة الهيكل الأكاديمي الموحد'
      );
    });
    return { ok: true, grade: saved };
  }

  toggleGradeLevelActive(gradeLevelId: string): { ok: boolean; error?: string } {
    const target = this.state.gradeLevels.find((g) => g.id === gradeLevelId);
    if (!target) return { ok: false, error: 'الصف غير موجود.' };
    this.update((draft) => {
      const g = draft.gradeLevels.find((x) => x.id === gradeLevelId);
      if (!g) return;
      g.isActive = !g.isActive;
      syncLegacyProjectionsFromAcademicConfig(draft);
      draft.examControl.rooms = syncRoomsFromClasses(
        draft.classes,
        draft.examControl.buildings,
        draft.examControl.rooms
      );
      this.addAudit(
        false,
        g.isActive ? 'تفعيل صف دراسي' : 'تعطيل صف دراسي',
        g.name,
        g.isActive ? 'معطّل' : 'مفعّل',
        g.isActive ? 'مفعّل' : 'معطّل',
        'إدارة الصفوف والشعب والمواد'
      );
    });
    return { ok: true };
  }

  reorderGradeLevel(gradeLevelId: string, direction: 'up' | 'down'): { ok: boolean } {
    const ordered = [...this.state.gradeLevels].sort((a, b) => a.order - b.order);
    const idx = ordered.findIndex((g) => g.id === gradeLevelId);
    if (idx === -1) return { ok: false };
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= ordered.length) return { ok: false };

    this.update((draft) => {
      const a = draft.gradeLevels.find((g) => g.id === ordered[idx].id);
      const b = draft.gradeLevels.find((g) => g.id === ordered[swapIdx].id);
      if (!a || !b) return;
      const tmp = a.order;
      a.order = b.order;
      b.order = tmp;
      syncLegacyProjectionsFromAcademicConfig(draft);
    });
    return { ok: true };
  }

  deleteGradeLevel(gradeLevelId: string): { ok: boolean; error?: string } {
    const target = this.state.gradeLevels.find((g) => g.id === gradeLevelId);
    if (!target) return { ok: false, error: 'الصف غير موجود.' };
    const secCount = this.state.sections.filter((s) => s.gradeLevelId === gradeLevelId).length;
    if (secCount > 0) {
      return { ok: false, error: `لا يمكن حذف (${target.name}) لوجود ${secCount} شعبة مرتبطة به. احذف الشعب أولاً أو قم بتعطيله.` };
    }
    this.update((draft) => {
      draft.gradeLevels = draft.gradeLevels.filter((g) => g.id !== gradeLevelId);
      draft.gradeSubjectConfigs = draft.gradeSubjectConfigs.filter((c) => c.gradeLevelId !== gradeLevelId);
      delete draft.gradeAuditCommittees[gradeLevelId];
      for (const g of draft.gradeLevels) {
        if (g.nextGradeId === gradeLevelId) g.nextGradeId = null;
      }
      syncLegacyProjectionsFromAcademicConfig(draft);
      this.addAudit(false, 'حذف صف دراسي', target.name, 'موجود', 'محذوف', 'إدارة الصفوف والشعب والمواد');
    });
    return { ok: true };
  }

  saveSection(
    input: {
      gradeLevelId: string;
      name: string;
      code: string;
      shift: SectionShift;
      roomHall: string;
      capacity: number;
      homeroomTeacherId: string | null;
      branch: AcademicBranch;
      isActive?: boolean;
    },
    editingId?: string
  ): { ok: boolean; error?: string; section?: Section } {
    const check = validateSectionInput(input, this.state.sections, editingId);
    if (!check.ok) return { ok: false, error: check.error };

    let saved!: Section;
    this.update((draft) => {
      if (editingId) {
        const idx = draft.sections.findIndex((sec) => sec.id === editingId);
        if (idx === -1) return;
        const oldCode = draft.sections[idx].code;
        saved = {
          ...draft.sections[idx],
          gradeLevelId: input.gradeLevelId,
          name: input.name.trim(),
          code: input.code.trim(),
          shift: input.shift,
          roomHall: input.roomHall.trim(),
          location: input.roomHall.trim() || undefined,
          capacity: Math.round(input.capacity),
          homeroomTeacherId: input.homeroomTeacherId || null,
          branch: input.branch,
          isActive: input.isActive ?? draft.sections[idx].isActive,
        };
        draft.sections[idx] = saved;
        if (oldCode !== saved.code) {
          for (const st of draft.students) {
            if (st.grade === oldCode) st.grade = saved.code;
          }
          for (const assign of draft.assignments) {
            if (assign.section === oldCode) assign.section = saved.code;
          }
          for (const room of draft.liveRooms) {
            if (room.name === oldCode) room.name = saved.code;
          }
          for (const slot of draft.timetable) {
            if (slot.classCode === oldCode) slot.classCode = saved.code;
          }
        }
      } else {
        saved = {
          id: `CLS-${Date.now()}`,
          gradeLevelId: input.gradeLevelId,
          name: input.name.trim(),
          code: input.code.trim(),
          shift: input.shift,
          roomHall: input.roomHall.trim(),
          location: input.roomHall.trim() || undefined,
          capacity: Math.round(input.capacity),
          homeroomTeacherId: input.homeroomTeacherId || null,
          branch: input.branch,
          isActive: input.isActive ?? true,
        };
        draft.sections.push(saved);
        if (!draft.liveRooms.some((r) => r.name === saved.code)) {
          draft.liveRooms.push({
            name: saved.code,
            subject: 'شعبة مضافة حديثاً',
            teacher: 'بانتظار إسناد الحصص',
            vacant: true,
          });
        }
      }
      // Keep teacher homeroom scope consistent
      if (saved.homeroomTeacherId) {
        const teacher = draft.staff.find((m) => m.id === saved.homeroomTeacherId);
        if (teacher) teacher.scope = saved.code;
      }
      syncLegacyProjectionsFromAcademicConfig(draft);
      draft.examControl.rooms = syncRoomsFromClasses(
        draft.classes,
        draft.examControl.buildings,
        draft.examControl.rooms
      );
      this.addAudit(
        false,
        editingId ? 'تعديل شعبة دراسية' : 'إضافة شعبة دراسية',
        saved.code,
        '—',
        `${saved.roomHall || '—'} · سعة ${saved.capacity} · ${saved.shift === 'morning' ? 'صباحية' : 'مسائية'}`,
        'إدارة الصفوف والشعب والمواد'
      );
    });
    return { ok: true, section: saved };
  }

  deleteSection(sectionId: string): { ok: boolean; error?: string } {
    const target = this.state.sections.find((sec) => sec.id === sectionId);
    if (!target) return { ok: false, error: 'الشعبة غير موجودة.' };
    const enrolled = this.state.students.filter((st) => st.grade === target.code).length;
    if (enrolled > 0) {
      return { ok: false, error: `لا يمكن حذف الشعبة (${target.code}) لوجود ${enrolled} طلاب مقيدين فيها.` };
    }
    this.update((draft) => {
      draft.sections = draft.sections.filter((sec) => sec.id !== sectionId);
      draft.liveRooms = draft.liveRooms.filter((r) => r.name !== target.code);
      syncLegacyProjectionsFromAcademicConfig(draft);
      draft.examControl.rooms = syncRoomsFromClasses(
        draft.classes,
        draft.examControl.buildings,
        draft.examControl.rooms
      );
      this.addAudit(false, 'حذف شعبة فارغة', target.code, 'مفعّلة', 'محذوفة', 'إدارة الصفوف والشعب والمواد');
    });
    return { ok: true };
  }

  saveMasterSubject(input: {
    name: string;
    defaultWeeklyHours: number;
    hasTextbook: boolean;
    attachToGradeId?: string;
  }): { ok: boolean; error?: string; subject?: Subject } {
    const name = input.name.trim();
    if (name.length < 2) return { ok: false, error: 'أدخل اسم المادة الدراسية (حرفان على الأقل).' };
    if (this.state.subjectCatalog.some((s) => s.name.trim().toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: `المادة (${name}) موجودة بالفعل في الدليل.` };
    }
    const key = `sub_${Date.now()}`;
    const subject: Subject = {
      key,
      name,
      defaultWeeklyHours: Math.max(1, Math.min(20, Math.round(input.defaultWeeklyHours || 4))),
      hasTextbook: Boolean(input.hasTextbook),
      isActive: true,
    };
    this.update((draft) => {
      draft.subjectCatalog.push(subject);
      if (input.attachToGradeId) {
        draft.gradeSubjectConfigs.push({
          id: buildGradeSubjectConfigId(input.attachToGradeId, key),
          gradeLevelId: input.attachToGradeId,
          subjectKey: key,
          isActive: true,
          weeklyHours: subject.defaultWeeklyHours,
          maxScore: 100,
          minPassingScore: 50,
          term1CourseworkMax: 20,
          term1ExamMax: 30,
          term2CourseworkMax: 20,
          term2ExamMax: 30,
          isCountedInTotal: true,
          textbookTitle: subject.hasTextbook ? `كتاب ${subject.name}` : undefined,
          textbookPrice: subject.hasTextbook ? 2000 : 0,
          textbookStockNew: subject.hasTextbook ? 30 : 0,
          textbookStockUsed: 0,
        });
      }
      syncLegacyProjectionsFromAcademicConfig(draft);
      this.addAudit(false, 'إضافة مادة إلى الدليل الموحد', subject.name, '—', `${subject.defaultWeeklyHours} حصص`, 'إدارة الصفوف والشعب والمواد');
    });
    return { ok: true, subject };
  }

  toggleSubjectInGrade(gradeLevelId: string, subjectKey: string): { ok: boolean } {
    this.update((draft) => {
      const existing = draft.gradeSubjectConfigs.find(
        (c) => c.gradeLevelId === gradeLevelId && c.subjectKey === subjectKey
      );
      if (existing) {
        existing.isActive = !existing.isActive;
      } else {
        const sub = draft.subjectCatalog.find((s) => s.key === subjectKey);
        if (!sub) return;
        draft.gradeSubjectConfigs.push({
          id: buildGradeSubjectConfigId(gradeLevelId, subjectKey),
          gradeLevelId,
          subjectKey,
          isActive: true,
          weeklyHours: sub.defaultWeeklyHours,
          maxScore: 100,
          minPassingScore: 50,
          term1CourseworkMax: 20,
          term1ExamMax: 30,
          term2CourseworkMax: 20,
          term2ExamMax: 30,
          isCountedInTotal: true,
          textbookTitle: sub.hasTextbook ? `كتاب ${sub.name}` : undefined,
          textbookPrice: sub.hasTextbook ? 2000 : 0,
          textbookStockNew: sub.hasTextbook ? 30 : 0,
          textbookStockUsed: 0,
        });
      }
      syncLegacyProjectionsFromAcademicConfig(draft);
    });
    return { ok: true };
  }

  saveGradeSubjectConfig(cfg: GradeSubjectConfig): { ok: boolean; error?: string } {
    const check = validateGradeSubjectConfig(cfg);
    if (!check.ok) return { ok: false, error: check.error };
    this.update((draft) => {
      const idx = draft.gradeSubjectConfigs.findIndex(
        (c) => c.id === cfg.id || (c.gradeLevelId === cfg.gradeLevelId && c.subjectKey === cfg.subjectKey)
      );
      if (idx === -1) {
        draft.gradeSubjectConfigs.push({ ...cfg });
      } else {
        draft.gradeSubjectConfigs[idx] = { ...draft.gradeSubjectConfigs[idx], ...cfg };
      }
      syncLegacyProjectionsFromAcademicConfig(draft);
      const subName = draft.subjectCatalog.find((s) => s.key === cfg.subjectKey)?.name || cfg.subjectKey;
      const gradeName = draft.gradeLevels.find((g) => g.id === cfg.gradeLevelId)?.name || cfg.gradeLevelId;
      this.addAudit(
        false,
        'تحديث توزيع درجات مادة',
        `${subName} · ${gradeName}`,
        '—',
        `العظمى ${cfg.maxScore} · الصغرى ${cfg.minPassingScore} · ف1(${cfg.term1CourseworkMax}+${cfg.term1ExamMax}) · ف2(${cfg.term2CourseworkMax}+${cfg.term2ExamMax})`,
        'إدارة الصفوف والشعب والمواد'
      );
    });
    return { ok: true };
  }

  applyYemeniCurriculumTemplate(
    gradeLevelId: string,
    templateKey: string
  ): { ok: boolean; error?: string; appliedCount?: number } {
    const template = YEMENI_CURRICULUM_TEMPLATES.find((t) => t.key === templateKey);
    if (!template) return { ok: false, error: 'قالب المنهج المحدد غير موجود.' };
    const grade = this.state.gradeLevels.find((g) => g.id === gradeLevelId);
    if (!grade) return { ok: false, error: 'الصف الدراسي غير موجود.' };

    const preset = YEMENI_GRADING_PRESETS[grade.gradingPreset || 'yemeni_50_50'];
    let appliedCount = 0;

    this.update((draft) => {
      const targetKeys = new Set(template.subjects.map((item) => item.key));

      // Disable subjects not included in this official template for this grade
      for (const existing of draft.gradeSubjectConfigs) {
        if (existing.gradeLevelId === gradeLevelId && !targetKeys.has(existing.subjectKey)) {
          existing.isActive = false;
        }
      }

      for (const item of template.subjects) {
        // Ensure subject exists in master catalog
        if (!draft.subjectCatalog.some((s) => s.key === item.key)) {
          draft.subjectCatalog.push({
            key: item.key,
            name: item.name,
            defaultWeeklyHours: item.weeklyHours,
            hasTextbook: item.hasTextbook,
            isActive: true,
          });
        }

        const scale = item.maxScore / 100;
        const t1Cw = Math.round(preset.term1CourseworkMax * scale);
        const t1Ex = Math.round(preset.term1ExamMax * scale);
        const t2Cw = Math.round(preset.term2CourseworkMax * scale);
        const t2Ex = item.maxScore - t1Cw - t1Ex - t2Cw;

        const existingCfg = draft.gradeSubjectConfigs.find(
          (c) => c.gradeLevelId === gradeLevelId && c.subjectKey === item.key
        );
        if (existingCfg) {
          existingCfg.isActive = true;
          existingCfg.weeklyHours = item.weeklyHours;
          existingCfg.maxScore = item.maxScore;
          existingCfg.minPassingScore = item.minPassingScore;
          existingCfg.isCountedInTotal = item.isCountedInTotal;
          existingCfg.term1CourseworkMax = t1Cw;
          existingCfg.term1ExamMax = t1Ex;
          existingCfg.term2CourseworkMax = t2Cw;
          existingCfg.term2ExamMax = t2Ex;
        } else {
          draft.gradeSubjectConfigs.push({
            id: buildGradeSubjectConfigId(gradeLevelId, item.key),
            gradeLevelId,
            subjectKey: item.key,
            isActive: true,
            weeklyHours: item.weeklyHours,
            maxScore: item.maxScore,
            minPassingScore: item.minPassingScore,
            term1CourseworkMax: t1Cw,
            term1ExamMax: t1Ex,
            term2CourseworkMax: t2Cw,
            term2ExamMax: t2Ex,
            isCountedInTotal: item.isCountedInTotal,
            textbookTitle: item.hasTextbook ? `كتاب ${item.name}` : undefined,
            textbookPrice: item.hasTextbook ? 2000 : 0,
            textbookStockNew: item.hasTextbook ? 30 : 0,
            textbookStockUsed: 0,
          });
        }
        appliedCount += 1;
      }

      syncLegacyProjectionsFromAcademicConfig(draft);
      this.addAudit(
        false,
        'تطبيق قالب المنهج اليمني الرسمي',
        `${grade.name}`,
        '—',
        `${template.label} (${appliedCount} مادة)`,
        'توحيد خطة المواد الدراسية مع لوائح وزارة التربية والتعليم'
      );
    });

    return { ok: true, appliedCount };
  }

  applyGradeGradingPreset(
    gradeLevelId: string,
    presetKey: 'yemeni_50_50' | 'final_40_60'
  ): { ok: boolean } {
    const preset = YEMENI_GRADING_PRESETS[presetKey];
    const grade = this.state.gradeLevels.find((g) => g.id === gradeLevelId);
    if (!grade) return { ok: false };

    this.update((draft) => {
      const target = draft.gradeLevels.find((g) => g.id === gradeLevelId);
      if (!target) return;
      target.gradingPreset = presetKey;
      for (const cfg of draft.gradeSubjectConfigs) {
        if (cfg.gradeLevelId !== gradeLevelId) continue;
        const scale = cfg.maxScore / 100;
        const t1Cw = Math.round(preset.term1CourseworkMax * scale);
        const t1Ex = Math.round(preset.term1ExamMax * scale);
        const t2Cw = Math.round(preset.term2CourseworkMax * scale);
        cfg.term1CourseworkMax = t1Cw;
        cfg.term1ExamMax = t1Ex;
        cfg.term2CourseworkMax = t2Cw;
        cfg.term2ExamMax = cfg.maxScore - t1Cw - t1Ex - t2Cw;
      }
      syncLegacyProjectionsFromAcademicConfig(draft);
      this.addAudit(
        false,
        'توحيد نظام توزيع درجات الصف',
        target.name,
        '—',
        preset.label,
        'مواءمة توزيع أعمال السنة والامتحان النهائي مع الكنترول'
      );
    });
    return { ok: true };
  }

  saveGradeCommittee(committee: GradeAuditCommittee): { ok: boolean } {
    this.update((draft) => {
      draft.gradeAuditCommittees[committee.gradeLevelId] = { ...committee };
      const gradeName = draft.gradeLevels.find((g) => g.id === committee.gradeLevelId)?.name || committee.gradeLevelId;
      this.addAudit(
        false,
        'تحديث لجنة التدقيق والمراجعة للصف',
        gradeName,
        '—',
        `${committee.chairName} · ${committee.approvalStatus}`,
        'إدارة الصفوف والشعب والمواد'
      );
    });
    return { ok: true };
  }

  /* ==========================================================================
     Exam Papers, Curriculum 3D Units & Subject Books Mutators
     ========================================================================== */
  saveExamPaper(
    paper: ExamPaper,
    options: { submitForReview?: boolean } = {}
  ): { ok: boolean; error?: string; paper?: ExamPaper } {
    const nextPaper: ExamPaper = {
      ...paper,
      title: paper.title.trim(),
      status: options.submitForReview ? 'submitted' : paper.status,
      submittedAt: options.submitForReview
        ? new Date().toISOString().slice(0, 10)
        : paper.submittedAt,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    if (options.submitForReview) {
      const check = validateExamPaper(nextPaper);
      if (!check.ok) return { ok: false, error: check.error };
    } else if (!nextPaper.title || nextPaper.title.length < 3) {
      return { ok: false, error: 'أدخل عنواناً واضحاً للاختبار (3 أحرف على الأقل).' };
    }

    this.update((draft) => {
      const idx = draft.examPapers.findIndex((p) => p.id === nextPaper.id);
      if (idx >= 0) draft.examPapers[idx] = nextPaper;
      else draft.examPapers.unshift(nextPaper);
      this.addAudit(
        false,
        options.submitForReview ? 'تسليم ورقة اختبار للاعتماد' : 'حفظ مسودة ورقة اختبار',
        nextPaper.title,
        '—',
        nextPaper.status,
        `بواسطة ${nextPaper.teacherName}`
      );
    });
    return { ok: true, paper: nextPaper };
  }

  deleteExamPaper(paperId: string): { ok: boolean } {
    this.update((draft) => {
      draft.examPapers = draft.examPapers.filter((p) => p.id !== paperId);
    });
    return { ok: true };
  }

  reviewExamPaper(
    paperId: string,
    decision: 'approved' | 'revision_requested',
    reviewerNote: string
  ): { ok: boolean; error?: string } {
    const target = this.state.examPapers.find((p) => p.id === paperId);
    if (!target) return { ok: false, error: 'ورقة الاختبار غير موجودة.' };
    this.update((draft) => {
      const item = draft.examPapers.find((p) => p.id === paperId);
      if (!item) return;
      item.status = decision;
      item.reviewerNote = reviewerNote.trim();
      item.reviewedAt = new Date().toISOString().slice(0, 10);
      item.updatedAt = item.reviewedAt;
      this.addAudit(
        false,
        decision === 'approved' ? 'اعتماد أسئلة اختبار للطباعة' : 'إعادة أسئلة اختبار للتعديل',
        item.title,
        target.status,
        decision,
        reviewerNote.trim() || 'مراجعة الكنترول والإدارة'
      );
    });
    return { ok: true };
  }

  saveCurriculumUnit(unit: CurriculumUnit): { ok: boolean; error?: string } {
    if (!unit.title.trim()) {
      return { ok: false, error: 'أدخل عنوان الوحدة الدراسية.' };
    }
    this.update((draft) => {
      const idx = draft.curriculumUnits.findIndex((u) => u.id === unit.id);
      if (idx >= 0) draft.curriculumUnits[idx] = { ...unit };
      else draft.curriculumUnits.push({ ...unit });
    });
    return { ok: true };
  }

  updateCurriculumLesson(
    unitId: string,
    lessonId: string,
    patch: {
      status: CurriculumLessonStatus;
      taughtDate?: string;
      pageRef?: string;
      notes?: string;
    }
  ): { ok: boolean } {
    this.update((draft) => {
      draft.curriculumUnits = applyLessonStatusUpdate(
        draft.curriculumUnits,
        unitId,
        lessonId,
        patch
      );
    });
    return { ok: true };
  }

  saveSubjectBook(book: SubjectBook): { ok: boolean; error?: string } {
    if (!book.title.trim()) {
      return { ok: false, error: 'أدخل عنوان الكتاب أو المرجع.' };
    }
    const nextBook: SubjectBook = {
      ...book,
      title: book.title.trim(),
      edition: book.edition.trim() || 'طبعة حالية',
      totalPages: Math.max(0, Math.round(Number(book.totalPages) || 0)),
      totalUnits: Math.max(0, Math.round(Number(book.totalUnits) || 0)),
      newCount: Math.max(0, Math.round(Number(book.newCount) || 0)),
      usedCount: Math.max(0, Math.round(Number(book.usedCount) || 0)),
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    this.update((draft) => {
      const idx = draft.subjectBooks.findIndex((b) => b.id === nextBook.id);
      if (idx >= 0) draft.subjectBooks[idx] = nextBook;
      else draft.subjectBooks.unshift(nextBook);

      // Keep Single Source of Truth synced with gradeSubjectConfigs & textbookSubjects
      const cfg = draft.gradeSubjectConfigs.find(
        (c) => c.gradeLevelId === nextBook.gradeLevelId && c.subjectKey === nextBook.subjectKey
      );
      if (cfg) {
        cfg.textbookTitle = nextBook.title;
        cfg.textbookStockNew = nextBook.newCount;
        cfg.textbookStockUsed = nextBook.usedCount;
      }
      syncLegacyProjectionsFromAcademicConfig(draft);
      this.addAudit(
        false,
        'حفظ كتاب / مرجع مادة دراسية',
        nextBook.title,
        '—',
        `جديد ${nextBook.newCount} · مستخدم ${nextBook.usedCount}`,
        'مزامنة مع إدارة الصفوف والمخزون'
      );
    });
    return { ok: true };
  }

  deleteSubjectBook(bookId: string): { ok: boolean } {
    this.update((draft) => {
      draft.subjectBooks = draft.subjectBooks.filter((b) => b.id !== bookId);
    });
    return { ok: true };
  }

  saveTeacherLessonLog(entry: Omit<TeacherLessonLogRecord, 'id'> & { id?: string }): TeacherLessonLogRecord {
    const item: TeacherLessonLogRecord = {
      ...entry,
      id: entry.id || `LL-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    };
    this.update((draft) => {
      const idx = draft.teacherLessonLogs.findIndex((l) => l.id === item.id);
      if (idx >= 0) draft.teacherLessonLogs[idx] = item;
      else draft.teacherLessonLogs.unshift(item);
      draft.offlineQueueCount += 1;
    });
    return item;
  }

  deleteTeacherLessonLog(id: string) {
    this.update((draft) => {
      draft.teacherLessonLogs = draft.teacherLessonLogs.filter((l) => l.id !== id);
    });
  }

  saveTeacherHomework(item: Omit<TeacherHomeworkItem, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): TeacherHomeworkItem {
    const saved: TeacherHomeworkItem = {
      ...item,
      id: item.id || `HW-${Date.now()}`,
      createdAt: item.createdAt || new Date().toISOString().slice(0, 10),
    };
    this.update((draft) => {
      const idx = draft.teacherHomework.findIndex((h) => h.id === saved.id);
      if (idx >= 0) draft.teacherHomework[idx] = saved;
      else draft.teacherHomework.unshift(saved);
    });
    return saved;
  }

  deleteTeacherHomework(id: string) {
    this.update((draft) => {
      draft.teacherHomework = draft.teacherHomework.filter((h) => h.id !== id);
    });
  }

  toggleHomeworkStudentCompletion(homeworkId: string, studentId: string, syncToGradebook = true) {
    this.update((draft) => {
      const hw = draft.teacherHomework.find((h) => h.id === homeworkId);
      if (!hw) return;
      const exists = hw.completedStudentIds.includes(studentId);
      if (exists) {
        hw.completedStudentIds = hw.completedStudentIds.filter((id) => id !== studentId);
      } else {
        hw.completedStudentIds.push(studentId);
      }

      if (syncToGradebook) {
        // Compute homework completion ratio for this student & subject across homework items in class
        const related = draft.teacherHomework.filter(
          (h) => h.classCode === hw.classCode && h.subjectKey === hw.subjectKey && h.kind === 'homework'
        );
        if (related.length > 0) {
          const doneCount = related.filter((h) => h.completedStudentIds.includes(studentId)).length;
          const sub = draft.subjects.find((s) => s.key === hw.subjectKey);
          const hwCol = sub?.cols.find((c) => c.key === 'homework');
          if (hwCol) {
            const score = Math.round((doneCount / related.length) * hwCol.max);
            let row = draft.gradebookRows.find((r) => r.studentId === studentId);
            if (!row) {
              row = { studentId, prevWritten: 0, scores: {}, history: {} };
              draft.gradebookRows.push(row);
            }
            if (!row.scores[hw.subjectKey]) row.scores[hw.subjectKey] = {};
            row.scores[hw.subjectKey][hwCol.key] = Math.min(hwCol.max, Math.max(0, score));
          }
        }
      }
    });
  }

  saveTeacherNote(teacherId: string, classCode: string, text: string): TeacherQuickNoteRecord {
    const item: TeacherQuickNoteRecord = {
      id: `QN-${Date.now()}`,
      teacherId,
      classCode,
      text: text.trim().slice(0, 240),
      done: false,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    this.update((draft) => {
      draft.teacherNotes.unshift(item);
    });
    return item;
  }

  toggleTeacherNote(id: string) {
    this.update((draft) => {
      const note = draft.teacherNotes.find((n) => n.id === id);
      if (note) note.done = !note.done;
    });
  }

  deleteTeacherNote(id: string) {
    this.update((draft) => {
      draft.teacherNotes = draft.teacherNotes.filter((n) => n.id !== id);
    });
  }

  submitTeacherRequest(input: {
    teacherId: string;
    teacherName: string;
    kind: TeacherRequestKind;
    title: string;
    details: string;
    targetDate?: string;
    classCode?: string;
    subjectKey?: string;
  }): { ok: boolean; error?: string; created?: TeacherRequestRecord } {
    if (!input.title.trim()) {
      return { ok: false, error: 'أدخل عنوان الطلب أو التنبيه.' };
    }
    const created: TeacherRequestRecord = {
      id: `TRQ-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      teacherId: input.teacherId,
      teacherName: input.teacherName,
      kind: input.kind,
      title: input.title.trim().slice(0, 160),
      details: input.details.trim().slice(0, 500),
      targetDate: input.targetDate,
      classCode: input.classCode,
      subjectKey: input.subjectKey,
      status: 'pending',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    this.update((draft) => {
      draft.teacherRequests.unshift(created);
      this.addAudit(
        false,
        'إرسال طلب / تنبيه من بوابة المعلم',
        created.teacherName,
        '—',
        created.title,
        created.details || created.kind
      );
    });
    return { ok: true, created };
  }

  resolveTeacherRequest(
    requestId: string,
    status: TeacherRequestStatus,
    adminNote: string,
    resolvedBy: string
  ): { ok: boolean } {
    this.update((draft) => {
      const req = draft.teacherRequests.find((r) => r.id === requestId);
      if (!req) return;
      req.status = status;
      req.adminNote = adminNote.trim().slice(0, 300);
      req.resolvedAt = new Date().toISOString().slice(0, 10);
      req.resolvedBy = resolvedBy;

      // Auto-unlock gradebook if principal approves a gradebook_unlock request
      if (status === 'approved' && req.kind === 'gradebook_unlock' && draft.gradebookWorkflow !== 'draft') {
        draft.gradebookWorkflow = 'draft';
      }

      this.addAudit(
        true,
        status === 'approved' ? 'اعتماد طلب معلم' : 'رفض / مراجعة طلب معلم',
        req.teacherName,
        'قيد المراجعة',
        status === 'approved' ? 'معتمد' : 'مرفوض',
        `${req.title}${req.adminNote ? ' · ' + req.adminNote : ''}`
      );
    });
    return { ok: true };
  }

  setTeacherTermExamAllowed(key: string, allowed: boolean, updatedBy: string) {
    if (!key) return;
    this.update((draft) => {
      draft.teacherSettings[key] = {
        allowTermExamEntry: allowed,
        updatedAt: new Date().toISOString().slice(0, 10),
        updatedBy,
      };
      this.addAudit(
        true,
        'تحديث صلاحية رصد الاختبار النهائي للمعلم',
        key,
        allowed ? 'مغلق' : 'مسموح',
        allowed ? 'مسموح' : 'مغلق',
        `بواسطة ${updatedBy}`
      );
    });
  }

  setPeriodAttendanceCode(
    date: string,
    classCode: string,
    period: number,
    studentId: string,
    code: AttendanceCode
  ) {
    const key = `${date}__${classCode}__P${period}`;
    this.update((draft) => {
      if (!draft.periodAttendance[key]) draft.periodAttendance[key] = {};
      draft.periodAttendance[key][studentId] = code;
      draft.offlineQueueCount += 1;
    });
  }

  addStaffMember(
    input: NewStaffValidationInput
  ): { ok: boolean; error?: string; created?: StaffMember } {
    const check = validateNewStaffInput(input, this.state.staff, this.state.classes);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }

    let seq = 150 + this.state.staff.length;
    while (this.state.staff.some((s) => s.id === `EMP-${seq}`)) {
      seq++;
    }

    const newMember: StaffMember = {
      id: check.normalizedEmployeeCode || `EMP-${seq}`,
      name: check.normalizedName,
      specialty: check.normalizedSpecialty,
      role: check.normalizedRole,
      scope: check.resolvedScope,
      assignedClasses: check.selectedClasses,
      backupSubjects: check.backupSubjects,
      salary: check.normalizedSalary,
      address: check.normalizedAddress,
      phone: check.normalizedPhone,
      email: check.normalizedEmail,
      notes: check.normalizedNotes,
      hrStatus: 'على رأس العمل',
      active: true,
      delegation: null,
      load: 0,
      maxLoad: check.maxLoad,
      sessions: [],
    };

    this.update((draft) => {
      draft.staff.unshift(newMember);
      this.addAudit(
        false,
        'إضافة مدرس / موظف جديد',
        `${newMember.name} (${newMember.id})`,
        '—',
        `${newMember.role} · ${newMember.specialty}${newMember.backupSubjects?.length ? ` · احتياط: ${newMember.backupSubjects.join('، ')}` : ''}`,
        `تسجيل كادر جديد${newMember.salary ? ` · المرتب: ${newMember.salary.toLocaleString()}` : ''}`
      );
    });

    return { ok: true, created: newMember };
  }

  addSubject(
    input: NewSubjectValidationInput
  ): { ok: boolean; error?: string; created?: SubjectRecord } {
    const check = validateNewSubjectInput(input, this.state.subjects);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }

    const key = `sub_${Date.now()}`;
    const newSubject: SubjectRecord = {
      key,
      name: check.normalizedName,
      weeklyHours: check.weeklyHours,
      gradeCodes: check.gradeCodes,
      cols: check.cols,
      hasTextbook: input.hasTextbook,
    };

    this.update((draft) => {
      draft.subjects.push(newSubject);
      if (input.hasTextbook) {
        draft.textbookSubjects.push({
          key,
          name: check.normalizedName,
          newStock: Math.max(0, Math.round(input.initialStock ?? 30)),
          usedStock: 0,
          price: Math.max(0, Math.round(input.bookPrice ?? 2000)),
        });
      }
      this.addAudit(
        false,
        'إضافة مادة دراسية جديدة للمنهج',
        newSubject.name,
        '—',
        `${newSubject.weeklyHours} حصص أسبوعياً · ${newSubject.gradeCodes.join('، ')}`,
        'تحديث الخطة الدراسية وتوزيع المواد على الصفوف'
      );
    });

    return { ok: true, created: newSubject };
  }

  updateClassSubjects(gradeCode: string, subjectKeys: string[]): { ok: boolean; error?: string } {
    const cls = this.state.classes.find((c) => c.code === gradeCode);
    if (!cls) return { ok: false, error: 'الصف الدراسي غير موجود' };
    const selectedSet = new Set(subjectKeys);
    const chosenNames = this.state.subjects
      .filter((sub) => selectedSet.has(sub.key))
      .map((sub) => sub.name);

    this.update((draft) => {
      for (const sub of draft.subjects) {
        const has = sub.gradeCodes.includes(gradeCode);
        if (selectedSet.has(sub.key) && !has) {
          sub.gradeCodes.push(gradeCode);
        } else if (!selectedSet.has(sub.key) && has) {
          sub.gradeCodes = sub.gradeCodes.filter((g) => g !== gradeCode);
        }
      }
      this.addAudit(
        false,
        'تحديد المواد الدراسية للصف',
        cls.label,
        'الخطة السابقة',
        chosenNames.length ? `${chosenNames.length} مواد (${chosenNames.join('، ')})` : 'بدون مواد مقررة',
        'تخصيص الخطة الدراسية للصف'
      );
    });

    return { ok: true };
  }

  getStudentAttendanceForDate(studentId: string, dateStr: string): AttendanceCode {
    const dated = this.state.datedAttendance[dateStr]?.[studentId];
    if (dated) return dated;
    if (dateStr.startsWith('2026-12-')) {
      const day = Number.parseInt(dateStr.slice(8, 10), 10);
      if (Number.isFinite(day)) {
        return this.state.attendance[studentId]?.records[day] || 'P';
      }
    }
    return 'P';
  }

  setStudentAttendanceForDate(studentId: string, dateStr: string, code: AttendanceCode, note?: string) {
    this.update((draft) => {
      if (!draft.datedAttendance[dateStr]) draft.datedAttendance[dateStr] = {};
      draft.datedAttendance[dateStr][studentId] = code;
      if (note !== undefined) {
        if (!draft.datedAttendanceNotes[dateStr]) draft.datedAttendanceNotes[dateStr] = {};
        draft.datedAttendanceNotes[dateStr][studentId] = note;
      }
      if (dateStr.startsWith('2026-12-')) {
        const day = Number.parseInt(dateStr.slice(8, 10), 10);
        if (Number.isFinite(day)) {
          if (!draft.attendance[studentId]) draft.attendance[studentId] = { records: {}, notes: {} };
          draft.attendance[studentId].records[day] = code;
          if (note !== undefined) draft.attendance[studentId].notes[day] = note;
        }
      }
    });
  }

  markAllPresentForDate(dateStr: string, studentIds: string[]): { ok: boolean; error?: string } {
    const off = isDateHolidayOrWeekend(dateStr, this.state.schoolCalendar);
    if (off.isOff) return { ok: false, error: off.reason || 'هذا اليوم عطلة' };
    this.update((draft) => {
      if (!draft.datedAttendance[dateStr]) draft.datedAttendance[dateStr] = {};
      const dayNum = dateStr.startsWith('2026-12-') ? Number.parseInt(dateStr.slice(8, 10), 10) : NaN;
      for (const id of studentIds) {
        draft.datedAttendance[dateStr][id] = 'P';
        if (Number.isFinite(dayNum)) {
          if (!draft.attendance[id]) draft.attendance[id] = { records: {}, notes: {} };
          draft.attendance[id].records[dayNum] = 'P';
        }
      }
    });
    return { ok: true };
  }

  submitAttendanceDate(dateStr: string) {
    this.update((draft) => {
      draft.submittedAttendanceDates[dateStr] = true;
      if (dateStr === DEFAULT_ATTENDANCE_DATE) {
        draft.rollCallSubmitted = true;
      }
      this.addAudit(false, 'اعتماد إقرار الحضور اليومي', `تاريخ ${dateStr}`, 'مسودة', 'مُعتمد', 'اكتمال رصد الحضور للتاريخ المحدد');
    });
  }

  updateSchoolCalendar(
    startDate: string,
    endDate: string,
    weekendDays: number[],
    academicYearLabel?: string,
    showHijriDates?: boolean
  ): { ok: boolean; error?: string } {
    const check = validateCalendarRange(startDate, endDate, weekendDays);
    if (!check.valid) return { ok: false, error: check.error };
    const cleanWeekends = Array.from(new Set(weekendDays.filter((d) => d >= 0 && d <= 6))).sort((a, b) => a - b);
    this.update((draft) => {
      draft.schoolCalendar.startDate = startDate;
      draft.schoolCalendar.endDate = endDate;
      draft.schoolCalendar.weekendDays = cleanWeekends;
      if (showHijriDates !== undefined) {
        draft.schoolCalendar.showHijriDates = showHijriDates;
      }
      if (academicYearLabel !== undefined && academicYearLabel.trim()) {
        draft.schoolCalendar.academicYearLabel = academicYearLabel.trim();
        draft.letterhead.left = `العام الدراسي: ${draft.schoolCalendar.academicYearLabel}`;
      }
      this.addAudit(
        false,
        'تحديث تقويم الدوام للسنة الدراسية',
        draft.schoolCalendar.academicYearLabel,
        'التقويم السابق',
        `من ${startDate} إلى ${endDate}`,
        'ضبط بداية ونهاية السنة الدراسية وعطل نهاية الأسبوع'
      );
    });
    return { ok: true };
  }

  addHoliday(input: Omit<SchoolHoliday, 'id'>): { ok: boolean; error?: string; created?: SchoolHoliday } {
    const check = validateHolidayInput(input, this.state.schoolCalendar.holidays);
    if (!check.valid) return { ok: false, error: check.error };
    const created: SchoolHoliday = {
      id: `HOL-${Date.now()}`,
      title: check.normalizedTitle,
      startDate: input.startDate,
      endDate: input.endDate,
      type: input.type,
    };
    this.update((draft) => {
      draft.schoolCalendar.holidays.push(created);
      draft.schoolCalendar.holidays.sort((a, b) => a.startDate.localeCompare(b.startDate));
      this.addAudit(
        false,
        'إضافة عطلة / إجازة رسمية للتقويم',
        created.title,
        'يوم دوام',
        `${created.startDate}${created.endDate !== created.startDate ? ` إلى ${created.endDate}` : ''}`,
        created.type
      );
    });
    return { ok: true, created };
  }

  removeHoliday(holidayId: string) {
    const target = this.state.schoolCalendar.holidays.find((h) => h.id === holidayId);
    if (!target) return;
    this.update((draft) => {
      draft.schoolCalendar.holidays = draft.schoolCalendar.holidays.filter((h) => h.id !== holidayId);
      this.addAudit(false, 'إزالة عطلة من التقويم المدرسي', target.title, target.startDate, 'محذوفة', 'تحديث جدول الإجازات');
    });
  }

  updatePeriodConfig(cfg: PeriodScheduleConfig): { ok: boolean; error?: string } {
    const check = validatePeriodConfig(cfg);
    if (!check.valid) return { ok: false, error: check.error };
    this.update((draft) => {
      draft.periodConfig = {
        ...cfg,
        customDurations: { ...(cfg.customDurations || {}) },
      };
      draft.timetable = draft.timetable.filter((s) => s.period <= cfg.periodsPerDay);
      this.addAudit(
        false,
        'تعديل ضبط مدة الحصص وتوقيت الدوام',
        `بداية ${cfg.firstAssemblyTime}`,
        'التوقيت السابق',
        `${cfg.periodsPerDay} حصص × ${cfg.defaultDurationMin} دقيقة · فسحة ${cfg.breakDurationMin} د`,
        'ضبط جرس الحصص وتوقيت اليوم الدراسي'
      );
    });
    return { ok: true };
  }

  setTimetableSlot(slot: TimetableSlot): { ok: boolean; error?: string } {
    if (!slot.subject.trim()) return { ok: false, error: 'يرجى اختيار المادة الدراسية للحصة' };
    if (slot.teacherId) {
      const conflict = detectTimetableConflict(this.state.timetable, slot.teacherId, slot.dayIndex, slot.period, slot.classCode);
      if (conflict) {
        return {
          ok: false,
          error: `تعارض جدول: المعلم (${slot.teacherName}) لديه حصة (${conflict.subject}) في فصل (${conflict.classCode}) بنفس التوقيت!`,
        };
      }
    }
    this.update((draft) => {
      draft.timetable = draft.timetable.filter(
        (s) => !(s.classCode === slot.classCode && s.dayIndex === slot.dayIndex && s.period === slot.period)
      );
      draft.timetable.push(slot);
      this.addAudit(
        false,
        'تحديث حصة في الجدول الأسبوعي',
        `${slot.classCode} · الحصة ${slot.period}`,
        '—',
        `${slot.subject} (${slot.teacherName || 'غير مسند'})`,
        'ترتيب جدول الحصص الأسبوعي'
      );
    });
    return { ok: true };
  }

  clearTimetableSlot(classCode: string, dayIndex: number, period: number) {
    this.update((draft) => {
      draft.timetable = draft.timetable.filter(
        (s) => !(s.classCode === classCode && s.dayIndex === dayIndex && s.period === period)
      );
    });
  }

  autoArrangeTimetableForClass(classCode: string): { ok: boolean; placedCount: number; unscheduledSubjects: string[]; error?: string } {
    const gradeSubjects = getSubjectsForGrade(this.state.subjects, classCode);
    if (gradeSubjects.length === 0) {
      return { ok: false, placedCount: 0, unscheduledSubjects: [], error: 'لا توجد مواد دراسية مقررة لهذا الصف؛ أضف المواد أولاً' };
    }
    const workDays = getWorkDaysFromCalendar(this.state.schoolCalendar);
    const otherClassSlots = this.state.timetable.filter((s) => s.classCode !== classCode);
    const res = autoArrangeClassTimetable({
      classCode,
      workDays,
      periodsPerDay: this.state.periodConfig.periodsPerDay,
      gradeSubjects,
      assignments: this.state.assignments,
      staff: this.state.staff,
      otherClassSlots,
    });

    this.update((draft) => {
      draft.timetable = [...draft.timetable.filter((s) => s.classCode !== classCode), ...res.slots];
      this.addAudit(
        false,
        'توليد وتوزيع تلقائي لجدول الحصص الأسبوعي',
        classCode,
        'الجدول السابق',
        `تم جدولة ${res.slots.length} حصة دون تعارض`,
        'ترتيب آلي لجدول الفصل حسب الخطة الأسبوعية'
      );
    });

    return { ok: true, placedCount: res.slots.length, unscheduledSubjects: res.unscheduledSubjects };
  }

  recordTeacherDailyStatus(log: TeacherDailyLog) {
    const teacher = this.state.staff.find((u) => u.id === log.teacherId);
    this.update((draft) => {
      const idx = draft.teacherDailyLogs.findIndex((l) => l.date === log.date && l.teacherId === log.teacherId);
      if (idx >= 0) draft.teacherDailyLogs[idx] = log;
      else draft.teacherDailyLogs.unshift(log);
      const labelMap: Record<TeacherDailyLog['status'], string> = {
        present: 'حاضر في الموعد',
        late: `متأخر (${log.lateMinutes || 0} دقيقة)`,
        excused: 'غائب بعذر',
        absent: 'غائب بدون عذر',
        leave: 'إجازة',
      };
      this.addAudit(
        log.status === 'absent',
        'رصد دوام وانضباط معلم',
        `${teacher?.name || log.teacherId} (${log.date})`,
        '—',
        labelMap[log.status],
        log.note || 'متابعة الدوام المدرسي اليومي'
      );
    });
  }

  saveTeacherEvaluation(evalRec: TeacherPerformanceEval) {
    const teacher = this.state.staff.find((u) => u.id === evalRec.teacherId);
    this.update((draft) => {
      const idx = draft.teacherEvals.findIndex((e) => e.teacherId === evalRec.teacherId);
      if (idx >= 0) draft.teacherEvals[idx] = evalRec;
      else draft.teacherEvals.push(evalRec);
      this.addAudit(
        false,
        'تحديث تقييم أداء المعلم الصفي',
        teacher?.name || evalRec.teacherId,
        'التقييم السابق',
        `تحضير ${evalRec.prepScore}% · شرح ${evalRec.deliveryScore}% · التزام ${evalRec.commitmentScore}%`,
        evalRec.supervisorNote || 'زيارة إشرافية ومتابعة أداء'
      );
    });
  }

  setDailyDuty(entry: DailyDutyEntry) {
    this.update((draft) => {
      draft.dailyDutyRoster = draft.dailyDutyRoster.filter((d) => d.dayIndex !== entry.dayIndex);
      draft.dailyDutyRoster.push(entry);
      this.addAudit(
        false,
        'تعيين المشرف المناوب اليومي',
        entry.supervisorName,
        '—',
        entry.area,
        'تنظيم المناوبة اليومية والدوام'
      );
    });
  }

  syncExamRoomsFromClasses(): number {
    let beforeCount = 0;
    let afterCount = 0;
    this.update((draft) => {
      beforeCount = draft.examControl.rooms.length;
      draft.examControl.rooms = syncRoomsFromClasses(
        draft.classes,
        draft.examControl.buildings,
        draft.examControl.rooms
      );
      afterCount = draft.examControl.rooms.length;
      this.addAudit(
        false,
        'استيراد وتحديث قاعات الاختبار من الفصول الدراسية',
        `${afterCount} قاعة اختبار`,
        `${beforeCount} قاعة`,
        `${afterCount} قاعة`,
        'تهيئة المباني والقاعات من هيكل المدرسة'
      );
    });
    return afterCount;
  }

  addExamBuilding(name: string, branchScope: ExamBuilding['branchScope']): { ok: boolean; error?: string; created?: ExamBuilding } {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) return { ok: false, error: 'يرجى إدخال اسم المبنى المدرسي' };
    if (this.state.examControl.buildings.some((b) => b.name === clean)) {
      return { ok: false, error: `المبنى "${clean}" مضاف مسبقاً` };
    }
    const created: ExamBuilding = {
      id: `BLD-${Date.now()}`,
      name: clean,
      branchScope,
      enabled: true,
    };
    this.update((draft) => {
      draft.examControl.buildings.push(created);
      this.addAudit(false, 'إضافة مبنى اختبارات جديد', clean, '—', 'مفعّل', 'تجهيز هيكل المباني واللجان');
    });
    return { ok: true, created };
  }

  toggleExamBuilding(buildingId: string, enabled: boolean) {
    this.update((draft) => {
      const b = draft.examControl.buildings.find((x) => x.id === buildingId);
      if (b) b.enabled = enabled;
      for (const r of draft.examControl.rooms) {
        if (r.buildingId === buildingId) r.enabled = enabled;
      }
    });
  }

  updateExamRoom(
    roomId: string,
    patch: Partial<Pick<ExamRoom, 'buildingId' | 'floor' | 'examCapacity' | 'columnsCount' | 'enabled' | 'name'>>
  ): { ok: boolean; error?: string } {
    if (patch.examCapacity !== undefined && (patch.examCapacity < 4 || patch.examCapacity > 60)) {
      return { ok: false, error: 'السعة الامتحانية للقاعة يجب أن تكون بين 4 و 60 طالباً' };
    }
    if (patch.columnsCount !== undefined && (patch.columnsCount < 1 || patch.columnsCount > 6)) {
      return { ok: false, error: 'عدد الأعمدة داخل القاعة يجب أن يكون بين 1 و 6 أعمدة' };
    }
    this.update((draft) => {
      const r = draft.examControl.rooms.find((x) => x.id === roomId);
      if (!r) return;
      Object.assign(r, patch);
    });
    return { ok: true };
  }

  addExamRoom(input: {
    name: string;
    buildingId: string;
    floor: string;
    regularCapacity: number;
    examCapacity: number;
    columnsCount: number;
  }): { ok: boolean; error?: string } {
    const cleanName = input.name.trim().replace(/\s+/g, ' ');
    if (!cleanName) return { ok: false, error: 'يرجى إدخال اسم القاعة الإضافية' };
    if (input.examCapacity < 4 || input.examCapacity > 60) {
      return { ok: false, error: 'السعة الامتحانية يجب أن تكون بين 4 و 60 طالباً' };
    }
    this.update((draft) => {
      const room: ExamRoom = {
        id: `RM-CUSTOM-${Date.now()}`,
        code: cleanName,
        name: cleanName,
        buildingId: input.buildingId,
        floor: input.floor.trim() || 'الدور الأرضي',
        regularCapacity: Math.max(input.examCapacity, input.regularCapacity || input.examCapacity),
        examCapacity: Math.round(input.examCapacity),
        columnsCount: Math.max(1, Math.min(6, Math.round(input.columnsCount || 3))),
        enabled: true,
      };
      draft.examControl.rooms.push(room);
      this.addAudit(false, 'إضافة قاعة اختبار مستقلة', cleanName, '—', `سعة ${room.examCapacity} طالب`, 'تهيئة قاعات الاختبارات');
    });
    return { ok: true };
  }

  addExamPeriod(input: Omit<ExamPeriod, 'id'>): { ok: boolean; error?: string; created?: ExamPeriod } {
    const name = input.name.trim().replace(/\s+/g, ' ');
    if (!name) return { ok: false, error: 'يرجى إدخال اسم الفترة الامتحانية' };
    if (!input.startTime || !input.endTime) return { ok: false, error: 'يرجى تحديد وقت بداية ونهاية الفترة' };
    const created: ExamPeriod = {
      id: `PER-${Date.now()}`,
      name,
      shiftLabel: input.shiftLabel.trim() || 'فترة إضافية',
      startTime: input.startTime,
      endTime: input.endTime,
      examDate: input.examDate || DEFAULT_ATTENDANCE_DATE,
    };
    this.update((draft) => {
      draft.examControl.periods.push(created);
      this.addAudit(false, 'إضافة فترة امتحانية جديدة', name, '—', `${created.startTime} - ${created.endTime}`, 'استغلال القاعات على فترات');
    });
    return { ok: true, created };
  }

  saveExamDistributionGroup(group: ExamDistributionGroup): { ok: boolean; error?: string } {
    if (!group.name.trim()) return { ok: false, error: 'يرجى إدخال اسم مجموعة التوزيع' };
    if (group.gradeNums.length === 0) return { ok: false, error: 'يرجى اختيار صف واحد على الأقل داخل المجموعة' };
    if (group.roomIds.length === 0) return { ok: false, error: 'يرجى تحديد قاعة واحدة على الأقل للتوزيع' };
    this.update((draft) => {
      const idx = draft.examControl.groups.findIndex((g) => g.id === group.id);
      if (idx >= 0) draft.examControl.groups[idx] = { ...group, name: group.name.trim() };
      else draft.examControl.groups.push({ ...group, name: group.name.trim() });
    });
    return { ok: true };
  }

  deleteExamDistributionGroup(groupId: string) {
    this.update((draft) => {
      draft.examControl.groups = draft.examControl.groups.filter((g) => g.id !== groupId);
      draft.examControl.assignments = draft.examControl.assignments.filter((a) => a.groupId !== groupId);
      draft.examControl.committees = draft.examControl.committees.filter((c) => c.groupId !== groupId);
    });
  }

  runExamDistribution(groupId: string): { ok: boolean; placedCount: number; unplacedCount: number; error?: string } {
    const grp = this.state.examControl.groups.find((g) => g.id === groupId);
    if (!grp) return { ok: false, placedCount: 0, unplacedCount: 0, error: 'لم يتم العثور على مجموعة التوزيع' };

    const res = distributeExamGroup({
      group: grp,
      allGroups: this.state.examControl.groups,
      students: this.state.students,
      classes: this.state.classes,
      rooms: this.state.examControl.rooms,
      buildings: this.state.examControl.buildings,
      subjects: this.state.subjects,
      seatRangeStarts: this.state.examControl.seatRangeStarts,
      perSubjectSecret: this.state.examControl.perSubjectSecret,
      existingAssignments: this.state.examControl.assignments,
      existingCommittees: this.state.examControl.committees,
    });

    if (res.error) {
      return { ok: false, placedCount: 0, unplacedCount: 0, error: res.error };
    }

    this.update((draft) => {
      draft.examControl.assignments = res.assignments;
      draft.examControl.committees = res.committees;
      draft.examControl.lastDistributedGroupId = grp.id;
      draft.examControl.confirmedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
      // Sync generated seats & secrets to core student roster
      for (const a of res.assignments) {
        const st = draft.students.find((x) => x.id === a.studentId);
        if (st) {
          st.seat = a.seatNumber;
          st.secret = a.secretCode;
        }
      }
      this.addAudit(
        true,
        'تشغيل محرك التوزيع المتساوي للجان (Round-Robin)',
        grp.name,
        'توزيع غير معتمد',
        `${res.groupPlacedCount} طالب على ${res.committees.filter((c) => c.groupId === grp.id).length} لجان`,
        `فرز: ${grp.sortMode} · أعمدة متناوبة لمنع الغش`
      );
    });

    return { ok: true, placedCount: res.groupPlacedCount, unplacedCount: res.unplacedStudents.length };
  }

  updateSeatRangeStarts(ranges: Record<number, number>) {
    this.update((draft) => {
      draft.examControl.seatRangeStarts = { ...draft.examControl.seatRangeStarts, ...ranges };
    });
  }

  regenerateExamSeatsAndSecrets(opts: {
    regenerateSeats?: boolean;
    regenerateSecrets?: boolean;
    perSubjectSecret?: boolean;
  }): { totalUpdated: number } {
    let totalUpdated = 0;
    this.update((draft) => {
      if (opts.perSubjectSecret !== undefined) {
        draft.examControl.perSubjectSecret = opts.perSubjectSecret;
      }

      if (opts.regenerateSeats) {
        const seatRes = generateSeatNumbers(
          draft.students,
          draft.classes,
          draft.examControl.seatRangeStarts,
          draft.examControl.assignments
        );
        draft.examControl.assignments = seatRes.updatedAssignments;
        for (const st of draft.students) {
          const newSeat = seatRes.studentSeatMap.get(st.id);
          if (newSeat !== undefined) st.seat = newSeat;
        }
        // Refresh committee seat ranges after renumbering
        for (const comm of draft.examControl.committees) {
          const members = draft.examControl.assignments.filter(
            (a) => a.committeeNumber === comm.committeeNumber && a.periodId === comm.periodId
          );
          const map = new Map<number, { minSeat: number; maxSeat: number }>();
          for (const m of members) {
            const cur = map.get(m.gradeNum);
            if (!cur) map.set(m.gradeNum, { minSeat: m.seatNumber, maxSeat: m.seatNumber });
            else {
              cur.minSeat = Math.min(cur.minSeat, m.seatNumber);
              cur.maxSeat = Math.max(cur.maxSeat, m.seatNumber);
            }
          }
          comm.seatRangeByGrade = comm.seatRangeByGrade.map((sr) => {
            const r = map.get(sr.gradeNum);
            return r ? { ...sr, minSeat: r.minSeat, maxSeat: r.maxSeat } : sr;
          });
        }
        totalUpdated = seatRes.totalAssigned;
      }

      if (opts.regenerateSecrets) {
        const secMap = generateSecretCodes(draft.students, draft.subjects, draft.examControl.perSubjectSecret);
        for (const st of draft.students) {
          const sec = secMap.get(st.id);
          if (sec) st.secret = sec.secretCode;
        }
        draft.examControl.assignments = draft.examControl.assignments.map((a) => {
          const sec = secMap.get(a.studentId);
          return sec
            ? { ...a, secretCode: sec.secretCode, subjectSecrets: sec.subjectSecrets }
            : a;
        });
        totalUpdated = Math.max(totalUpdated, secMap.size);
      }

      this.addAudit(
        true,
        opts.regenerateSeats && opts.regenerateSecrets
          ? 'إعادة توليد أرقام الجلوس والأرقام السرية'
          : opts.regenerateSeats
            ? 'إعادة ترقيم أرقام الجلوس التلقائية'
            : 'توليد أرقام سرية عشوائية جديدة للكنترول',
        `${totalUpdated} طالب`,
        'الترقيم السابق',
        draft.examControl.perSubjectSecret ? 'سري مستقل لكل مادة' : 'رقم سري موحد',
        'تجهيز لجان الاختبارات والكنترول'
      );
    });
    return { totalUpdated };
  }

  openStudentProfile(studentId: string) {
    if (!this.state.students.some((s) => s.id === studentId)) return;
    if (this.state.route === 'studentProfile' && this.state.activeStudentProfileId === studentId) return;
    this.update((draft) => {
      if (draft.route !== 'studentProfile') {
        draft.previousRoute = draft.route;
      }
      draft.activeStudentProfileId = studentId;
      draft.route = 'studentProfile';
    });
  }

  closeStudentProfile() {
    this.update((draft) => {
      draft.route = draft.previousRoute && draft.previousRoute !== 'studentProfile' ? draft.previousRoute : 'students';
    });
  }

  updateStudentPersonalHealth(
    studentId: string,
    patch: Partial<
      Pick<
        StudentRecord,
        | 'birthPlace'
        | 'nationality'
        | 'emergencyPhone'
        | 'bloodType'
        | 'allergies'
        | 'medical'
        | 'previousSchool'
        | 'transferDocNo'
        | 'exemptionCategory'
        | 'guardianPhone'
        | 'guardianJob'
        | 'guardianRelation'
        | 'enrollmentYear'
        | 'address'
      >
    >
  ) {
    const st = this.state.students.find((s) => s.id === studentId);
    if (!st) return;
    this.update((draft) => {
      const target = draft.students.find((s) => s.id === studentId);
      if (!target) return;
      Object.assign(target, patch);
      this.addAudit(
        false,
        'تحديث البيانات الشخصية والصحية في ملف الطالب الشامل',
        target.name,
        'السجل السابق',
        `فصيلة: ${target.bloodType || '—'} · طوارئ: ${target.emergencyPhone || target.guardianPhone}`,
        'تحديث بطاقة الطالب التراكمية'
      );
    });
  }

  transferStudentSection(studentId: string, targetClassCode: string): { ok: boolean; error?: string } {
    const cls = this.state.classes.find((c) => c.code === targetClassCode);
    const st = this.state.students.find((s) => s.id === studentId);
    if (!st || !cls) return { ok: false, error: 'تعذر تحديد الطالب أو الشعبة الهدف' };
    if (st.grade === cls.code) return { ok: false, error: 'الطالب مسجل في نفس الشعبة المختارة بالفعل' };

    const oldGrade = st.grade;
    this.update((draft) => {
      const target = draft.students.find((s) => s.id === studentId);
      if (!target) return;
      target.grade = cls.code;
      target.gradeNum = cls.gradeNum;
      target.branch = cls.branch === 'girls' ? 'girls' : 'boys';
      this.addAudit(
        true,
        'نقل طالب إلى شعبة دراسية أخرى',
        target.name,
        oldGrade,
        cls.code,
        'إجراء سريع من ملف الطالب الشامل'
      );
    });
    return { ok: true };
  }

  addStudentBehaviorRecord(rec: Omit<StudentBehaviorRecord, 'id'>): { ok: boolean; error?: string } {
    if (!rec.title.trim()) return { ok: false, error: 'يرجى كتابة عنوان السجل السلوكي أو التكريم' };
    const created: StudentBehaviorRecord = {
      ...rec,
      id: `BH-${Date.now()}`,
      title: rec.title.trim(),
    };
    const st = this.state.students.find((s) => s.id === rec.studentId);
    this.update((draft) => {
      const list = draft.studentBehaviors[rec.studentId] || [];
      draft.studentBehaviors[rec.studentId] = [created, ...list];
      this.addAudit(
        rec.kind === 'disciplinary',
        rec.kind === 'positive' ? 'إضافة تكريم / نقاط تميز لطالب' : 'تسجيل إجراء انضباطي / تعهد طالب',
        st?.name || rec.studentId,
        '—',
        `${created.category}: ${created.title}`,
        `بواسطة ${created.recordedBy}`
      );
    });
    return { ok: true };
  }

  openStaffProfile(staffId: string) {
    if (!this.state.staff.some((u) => u.id === staffId)) return;
    if (this.state.route === 'staffProfile' && this.state.activeStaffProfileId === staffId) return;
    this.update((draft) => {
      if (draft.route !== 'staffProfile' && draft.route !== 'studentProfile') {
        draft.previousRoute = draft.route;
      }
      draft.activeStaffProfileId = staffId;
      draft.route = 'staffProfile';
    });
  }

  closeStaffProfile() {
    this.update((draft) => {
      draft.route =
        draft.previousRoute && draft.previousRoute !== 'staffProfile' && draft.previousRoute !== 'studentProfile'
          ? draft.previousRoute
          : 'staff';
    });
  }

  updateStaffPersonalContract(
    staffId: string,
    patch: Partial<
      Pick<
        StaffMember,
        | 'phone'
        | 'emergencyPhone'
        | 'email'
        | 'address'
        | 'nationalId'
        | 'dob'
        | 'degree'
        | 'major'
        | 'gradYear'
        | 'prevExpYears'
        | 'contractType'
        | 'branchName'
        | 'directManager'
        | 'hireDate'
        | 'salary'
        | 'hourlyRate'
        | 'allowances'
      >
    >
  ) {
    const member = this.state.staff.find((u) => u.id === staffId);
    if (!member) return;
    this.update((draft) => {
      const target = draft.staff.find((u) => u.id === staffId);
      if (!target) return;
      Object.assign(target, patch);
      this.addAudit(
        false,
        'تحديث البيانات الشخصية والتعاقدية للموظف',
        target.name,
        'ملف سابق',
        `عقد: ${target.contractType || 'شهري ثابت'} · هاتف: ${target.phone || '—'}`,
        'تحديث من ملف الموظف الشامل'
      );
    });
  }

  setStaffSubstituteMode(staffId: string, mode: 'extra_pay' | 'within_load', extraRate: number) {
    const member = this.state.staff.find((u) => u.id === staffId);
    if (!member) return;
    this.update((draft) => {
      const target = draft.staff.find((u) => u.id === staffId);
      if (!target) return;
      target.substitutePayMode = mode;
      target.substituteExtraRate = Math.max(0, Math.round(extraRate || 0));
      this.addAudit(
        false,
        'تعديل آلية احتساب حصص الاحتياط للمعلم',
        target.name,
        '—',
        mode === 'extra_pay' ? `أجر إضافي (${target.substituteExtraRate} ر.ي/حصة)` : 'ضمن النصاب الأسبوعي',
        'ضبط الأعباء التدريسية'
      );
    });
  }

  addStaffLeaveRequest(req: Omit<StaffLeaveRequest, 'id'>): { ok: boolean; error?: string } {
    if (!req.reason.trim()) return { ok: false, error: 'يرجى كتابة سبب طلب الإجازة' };
    if (!req.startDate || !req.endDate || req.days <= 0) {
      return { ok: false, error: 'يرجى تحديد تاريخ البداية والنهاية وعدد الأيام بشكل صحيح' };
    }
    const created: StaffLeaveRequest = { ...req, id: `LV-${Date.now()}`, reason: req.reason.trim() };
    const member = this.state.staff.find((u) => u.id === req.staffId);
    this.update((draft) => {
      draft.staffLeaveRequests.unshift(created);
      if (created.status === 'معتمدة') {
        const target = draft.staff.find((u) => u.id === req.staffId);
        if (target && target.hrStatus === 'على رأس العمل') {
          target.hrStatus = 'مجاز';
        }
      }
      this.addAudit(
        false,
        `تسجيل طلب إجازة (${created.leaveType})`,
        member?.name || req.staffId,
        '—',
        `${created.days} أيام (${created.status})`,
        created.reason
      );
    });
    return { ok: true };
  }

  updateStaffLeaveStatus(leaveId: string, status: StaffLeaveRequest['status']) {
    const existing = this.state.staffLeaveRequests.find((l) => l.id === leaveId);
    if (!existing) return;
    const member = this.state.staff.find((u) => u.id === existing.staffId);
    this.update((draft) => {
      const target = draft.staffLeaveRequests.find((l) => l.id === leaveId);
      if (!target) return;
      const oldSt = target.status;
      target.status = status;
      this.addAudit(false, 'تحديث حالة طلب إجازة موظف', member?.name || existing.staffId, oldSt, status, target.reason);
    });
  }

  addStaffFinanceItem(item: Omit<StaffFinancialLedgerItem, 'id'>): { ok: boolean; error?: string } {
    if (!item.title.trim()) return { ok: false, error: 'يرجى إدخال بيان المعاملة المالية' };
    if (!Number.isFinite(item.amount) || item.amount <= 0) {
      return { ok: false, error: 'يرجى إدخال مبلغ صحيح أكبر من الصفر' };
    }
    const created: StaffFinancialLedgerItem = {
      ...item,
      id: `SFIN-${Date.now()}`,
      title: item.title.trim(),
      amount: Math.round(item.amount),
    };
    const member = this.state.staff.find((u) => u.id === item.staffId);
    this.update((draft) => {
      draft.staffFinancialLedger.unshift(created);
      this.addAudit(
        item.kind === 'advance' || item.kind === 'deduction',
        item.kind === 'advance'
          ? 'صرف سلفة مالية لموظف'
          : item.kind === 'repayment'
            ? 'تسجيل سداد قسط سلفة'
            : item.kind === 'bonus'
              ? 'صرف مكافأة / حافز مالي'
              : 'تسجيل خصم إداري / غياب',
        member?.name || item.staffId,
        '—',
        `${created.amount.toLocaleString('en-US')} ر.ي (${created.title})`,
        created.note || 'إجراء مالي من ملف الموظف الشامل'
      );
    });
    return { ok: true };
  }

  markPayrollSlipPaid(slipId: string) {
    const slip = this.state.staffPayrollSlips.find((s) => s.id === slipId);
    if (!slip || slip.status === 'مصروف') return;
    const member = this.state.staff.find((u) => u.id === slip.staffId);
    this.update((draft) => {
      const target = draft.staffPayrollSlips.find((s) => s.id === slipId);
      if (!target) return;
      target.status = 'مصروف';
      this.addAudit(
        true,
        `اعتماد وصرف قسيمة راتب (${target.monthLabel})`,
        member?.name || slip.staffId,
        'مستحق الصرف',
        `مصروف (${target.netPay.toLocaleString('en-US')} ر.ي)`,
        'إقفال مسير الرواتب'
      );
    });
  }

  addStaffEvalEntry(entry: Omit<StaffEvalItem, 'id'>): { ok: boolean; error?: string } {
    if (!entry.title.trim()) return { ok: false, error: 'يرجى كتابة عنوان التقييم أو الدورة أو التنبيه' };
    const created: StaffEvalItem = { ...entry, id: `EV-${Date.now()}`, title: entry.title.trim() };
    const member = this.state.staff.find((u) => u.id === entry.staffId);
    this.update((draft) => {
      draft.staffEvalsHistory.unshift(created);
      this.addAudit(
        entry.kind === 'warning',
        entry.kind === 'warning'
          ? 'تسجيل لفت نظر / جزاء إداري لموظف'
          : entry.kind === 'appreciation'
            ? 'منح كتاب شكر وتكريم لموظف'
            : entry.kind === 'training'
              ? 'إضافة دورة تدريبية لملف الموظف'
              : 'تسجيل زيارة إشرافية / تقييم أداء',
        member?.name || entry.staffId,
        '—',
        created.title,
        `المُقيّم: ${created.evaluator}`
      );
    });
    return { ok: true };
  }

  addStaffDocument(doc: Omit<StaffDocumentItem, 'id'>): { ok: boolean; error?: string } {
    if (!doc.title.trim()) return { ok: false, error: 'يرجى كتابة مسمى الوثيقة' };
    const created: StaffDocumentItem = { ...doc, id: `SD-${Date.now()}`, title: doc.title.trim() };
    const member = this.state.staff.find((u) => u.id === doc.staffId);
    this.update((draft) => {
      draft.staffDocuments.unshift(created);
      this.addAudit(false, 'إرفاق وثيقة توظيف في أرشيف الموظف', member?.name || doc.staffId, '—', created.title, created.docType);
    });
    return { ok: true };
  }

  addStaffCustodyItem(item: Omit<StaffCustodyItem, 'id' | 'status'>): { ok: boolean; error?: string } {
    if (!item.itemName.trim()) return { ok: false, error: 'يرجى كتابة اسم العُهدة المسلمة' };
    const created: StaffCustodyItem = {
      ...item,
      id: `CU-${Date.now()}`,
      itemName: item.itemName.trim(),
      serialOrCode: item.serialOrCode.trim() || `AST-${Date.now().toString().slice(-4)}`,
      status: 'مسلمة للموظف',
    };
    const member = this.state.staff.find((u) => u.id === item.staffId);
    this.update((draft) => {
      draft.staffCustody.unshift(created);
      this.addAudit(
        true,
        'تسليم عُهدة جديدة لموظف',
        member?.name || item.staffId,
        '—',
        `${created.itemName} (${created.serialOrCode})`,
        'توثيق سجل العُهد لإخلاء الطرف'
      );
    });
    return { ok: true };
  }

  returnStaffCustodyItem(custodyId: string, returnedDate = '2026-12-17') {
    const item = this.state.staffCustody.find((c) => c.id === custodyId);
    if (!item || item.status === 'مسترجعة') return;
    const member = this.state.staff.find((u) => u.id === item.staffId);
    this.update((draft) => {
      const target = draft.staffCustody.find((c) => c.id === custodyId);
      if (!target) return;
      target.status = 'مسترجعة';
      target.returnedDate = returnedDate;
      this.addAudit(
        false,
        'استرجاع عُهدة من موظف',
        member?.name || item.staffId,
        'مسلمة للموظف',
        `مسترجعة بتاريخ ${returnedDate} (${target.itemName})`,
        'تحديث سجل العُهد'
      );
    });
  }

  checkClearanceForStaff(staffId: string) {
    const member = this.state.staff.find((u) => u.id === staffId);
    if (!member) return { canClear: false, unreturnedCustody: [], outstandingAdvances: 0, financialDebt: 0, missingRequiredDocs: [], blockers: ['الموظف غير موجود'] };
    const evalRec = this.state.teacherEvals.find((e) => e.teacherId === staffId);
    const sched = buildStaffScheduleSummary({
      member,
      assignments: this.state.assignments,
      timetable: this.state.timetable,
      dailyLogs: this.state.teacherDailyLogs,
      evalRec,
      pastAssignments: this.state.staffPastAssignments[staffId] || [],
    });
    const fin = buildStaffFinanceSummary({
      member,
      ledger: this.state.staffFinancialLedger,
      slips: this.state.staffPayrollSlips,
      substituteBonusTotal: sched.substituteBonusTotal,
    });
    const custodyItems = this.state.staffCustody.filter((c) => c.staffId === staffId);
    const docs = this.state.staffDocuments.filter((d) => d.staffId === staffId);
    return checkStaffClearanceReadiness({ custodyItems, financeSummary: fin, documents: docs });
  }

  finalizeStaffClearance(staffId: string, reason: string): { ok: boolean; error?: string; blockers?: string[] } {
    if (!reason.trim()) return { ok: false, error: 'يجب كتابة سبب إنهاء الخدمة وإخلاء الطرف' };
    const check = this.checkClearanceForStaff(staffId);
    if (!check.canClear) {
      return {
        ok: false,
        error: 'لا يمكن إغلاق ملف الموظف قبل تصفية جميع العُهد والموقف المالي',
        blockers: check.blockers,
      };
    }
    const member = this.state.staff.find((u) => u.id === staffId);
    if (!member) return { ok: false, error: 'تعذر العثور على الموظف' };

    this.update((draft) => {
      const target = draft.staff.find((u) => u.id === staffId);
      if (!target) return;
      const oldHr = target.hrStatus;
      target.hrStatus = 'منتهي الخدمة';
      target.active = false;
      target.sessions = [];
      this.addAudit(
        true,
        'إتمام إخلاء الطرف وإنهاء خدمة موظف',
        target.name,
        oldHr,
        'منتهي الخدمة (ملف مخلى ومغلق)',
        reason.trim()
      );
    });
    return { ok: true };
  }

  // --- Community Contribution Monthly Billing ---
  saveCommunityBillingConfig(next: CommunityBillingConfig, auditNote = 'تحديث قواعد وتسعير المساهمة المجتمعية الشهرية') {
    const normalized = mergeCommunityBillingConfig(next);
    this.update((draft) => {
      draft.communityBillingConfig = normalized;
      this.addAudit(
        true,
        'تحديث إعدادات المساهمة المجتمعية',
        'قواعد الفوترة الشهرية',
        '—',
        `افتراضي: ${normalized.defaultMonthlyAmount.toLocaleString()} ${CURRENCY_SYMBOLS[normalized.currency]} · تلقائي: ${normalized.autoBillEnabled ? `مفعّل (يوم ${normalized.billingDay})` : 'موقف'}`,
        auditNote
      );
    });
  }

  setCommunityStudentOverride(studentId: string, override: CommunityStudentOverride | null) {
    const st = this.state.students.find((x) => x.id === studentId);
    this.update((draft) => {
      const cfg = mergeCommunityBillingConfig(draft.communityBillingConfig);
      if (!override) {
        delete cfg.studentOverrides[studentId];
      } else {
        cfg.studentOverrides[studentId] = {
          studentId,
          mode: override.mode,
          value: Math.max(0, Number(override.value) || 0),
          reason: (override.reason || '').trim().slice(0, 140),
          ...(override.classScope ? { classScope: override.classScope } : {}),
        };
      }
      draft.communityBillingConfig = cfg;
      this.addAudit(
        true,
        override ? 'تخصيص إعفاء/تخفيض مساهمة لطالب' : 'إزالة تخصيص مساهمة طالب',
        st?.name || studentId,
        '—',
        override ? `${override.mode} (${override.value})` : 'العودة للقاعدة الافتراضية',
        override?.reason || 'شاشة المساهمة الشهرية'
      );
    });
  }

  applyCommunityBillingBatch(params: {
    period: string;
    classCodes?: string[];
    installmentsCount?: 1 | 2;
    label?: string;
    billDate?: string;
    isAuto?: boolean;
  }): {
    ok: boolean;
    period: string;
    billedCount: number;
    skippedCount: number;
    grossTotal: number;
    discountTotal: number;
    netTotal: number;
    error?: string;
  } {
    const period = params.period.trim();
    if (!/^\d{4}-\d{2}$/.test(period)) {
      return { ok: false, period, billedCount: 0, skippedCount: 0, grossTotal: 0, discountTotal: 0, netTotal: 0, error: 'صيغة الشهر غير صالحة (YYYY-MM)' };
    }

    const cfg = mergeCommunityBillingConfig(this.state.communityBillingConfig);
    const preview = previewBatchCommunityBilling({
      students: this.state.students,
      classes: this.state.classes,
      financeAccounts: this.state.financeAccounts,
      config: cfg,
      period,
      classCodes: params.classCodes,
    });

    const billDate = params.billDate || new Date().toISOString().slice(0, 10);
    const installmentsCount = params.installmentsCount ?? cfg.installmentsCount;
    const label = (params.label || cfg.defaultLabel || 'المساهمة المجتمعية الشهرية').trim().slice(0, 120);
    const batchId = `MCB-${period}-${Date.now()}`;
    const scopeLabel =
      params.classCodes && params.classCodes.length > 0
        ? params.classCodes.join('، ')
        : 'جميع الفصول النشطة';

    let billedCount = 0;

    this.update((draft) => {
      const nextCfg = mergeCommunityBillingConfig(draft.communityBillingConfig);
      for (const row of preview.rows) {
        if (row.alreadyBilled) continue;
        const newEntries = buildMonthlyBillingEntries({
          row,
          period,
          billDate,
          batchId,
          label,
          installmentsCount,
          idSeed: `${period}-${row.studentId}-${Date.now().toString(36)}`,
        });
        if (!newEntries.length) continue;
        let acc = draft.financeAccounts.find(
          (a) => a.studentId === row.studentId && a.currency === nextCfg.currency
        );
        if (!acc) {
          acc = {
            studentId: row.studentId,
            currency: nextCfg.currency,
            installments: installmentsCount === 2 ? `قسطان (${period})` : `دفعة شهرية (${period})`,
            entries: [],
          };
          draft.financeAccounts.push(acc);
        } else {
          acc.installments = `آخر استحقاق: ${period}`;
        }
        acc.entries.push(...newEntries);
        billedCount++;
      }

      if (billedCount > 0 || params.isAuto) {
        if (params.isAuto) {
          nextCfg.lastAutoBilledPeriod = period;
        }
        if (billedCount > 0) {
          nextCfg.billedHistory.unshift({
            id: batchId,
            period,
            date: billDate,
            scopeLabel,
            currency: nextCfg.currency,
            billedCount,
            skippedCount: preview.alreadyBilledCount,
            grossTotal: preview.grossTotal,
            discountTotal: preview.discountTotal,
            netTotal: preview.netTotal,
            isAuto: Boolean(params.isAuto),
          });
          nextCfg.billedHistory = nextCfg.billedHistory.slice(0, 60);
        }
        draft.communityBillingConfig = nextCfg;
      }

      if (billedCount > 0) {
        this.addAudit(
          true,
          params.isAuto ? 'توليد تلقائي للمساهمة المجتمعية الشهرية' : 'إصدار دفعة المساهمة المجتمعية الشهرية',
          scopeLabel,
          `شهر ${period}`,
          `${billedCount} طالب · صافي ${preview.netTotal.toLocaleString()} ${CURRENCY_SYMBOLS[nextCfg.currency]}`,
          `تخطي ${preview.alreadyBilledCount} مفوتر مسبقاً · خصومات وإعفاءات ${preview.discountTotal.toLocaleString()}`
        );
      }
    });

    return {
      ok: true,
      period,
      billedCount,
      skippedCount: preview.alreadyBilledCount,
      grossTotal: preview.grossTotal,
      discountTotal: preview.discountTotal,
      netTotal: preview.netTotal,
    };
  }

  maybeRunAutoCommunityBilling(): { ran: boolean; period?: string; billedCount?: number } {
    if (this.state.currentRole !== 'principal' && this.state.currentRole !== 'accountant') {
      return { ran: false };
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    const cfg = mergeCommunityBillingConfig(this.state.communityBillingConfig);
    const check = shouldRunAutoMonthlyBilling(cfg, todayIso);
    if (!check.due) return { ran: false };
    const res = this.applyCommunityBillingBatch({
      period: check.period,
      billDate: todayIso,
      isAuto: true,
    });
    return { ran: true, period: check.period, billedCount: res.billedCount };
  }

  /* ==================== Gradebook Quick Cell Setter ==================== */
  setGradebookCell(studentId: string, colKey: string, value: number | '', subjectKey?: string): void {
    this.update((draft) => {
      const sk = subjectKey || draft.gradebookSchemaKey;
      let row = draft.gradebookRows.find((r) => r.studentId === studentId);
      if (!row) {
        row = { studentId, prevWritten: 0, scores: {}, history: {} };
        draft.gradebookRows.push(row);
      }
      if (!row.scores[sk]) row.scores[sk] = {};
      row.scores[sk][colKey] = value;
      row.history[`${sk}.${colKey}`] = new Date().toISOString().slice(0, 10);
    });
  }

  /* ==================== School Logo & Exam Paper Clone / Question Bank ==================== */
  setSchoolLogo(logoDataUrl: string | undefined): void {
    this.update((draft) => {
      draft.letterhead = { ...draft.letterhead, logoDataUrl: logoDataUrl || undefined };
      this.addAudit(false, 'تحديث شعار المدرسة للطباعة', draft.letterhead.school, '—', logoDataUrl ? 'شعار مخصص' : 'شعار افتراضي', 'تخصيص ترويسة الاختبارات');
    });
  }

  duplicateExamPaper(
    paperId: string,
    overrides: { title: string; gradeLevelId: string; subjectKey: string; termLabel?: string; sectionLabel?: string }
  ): { ok: boolean; paper?: ExamPaper; error?: string } {
    const src = this.state.examPapers.find((p) => p.id === paperId);
    if (!src) return { ok: false, error: 'ورقة الاختبار غير موجودة.' };
    const cleanTitle = overrides.title.trim();
    if (cleanTitle.length < 3) return { ok: false, error: 'أدخل عنواناً واضحاً للنسخة الجديدة.' };
    const now = new Date().toISOString().slice(0, 10);
    const cloned: ExamPaper = {
      ...src,
      id: `EX-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: cleanTitle,
      gradeLevelId: overrides.gradeLevelId || src.gradeLevelId,
      subjectKey: overrides.subjectKey || src.subjectKey,
      termLabel: overrides.termLabel?.trim() || src.termLabel,
      sectionLabel: overrides.sectionLabel?.trim() ?? src.sectionLabel,
      status: 'draft',
      submittedAt: undefined,
      reviewedAt: undefined,
      reviewerNote: undefined,
      questions: src.questions.map((q, idx) => ({
        ...q,
        id: `Q-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        options: q.options ? [...q.options] : undefined,
        matchingPairs: q.matchingPairs ? q.matchingPairs.map((p) => ({ ...p })) : undefined,
        blanksAnswers: q.blanksAnswers ? [...q.blanksAnswers] : undefined,
      })),
      updatedAt: now,
    };
    this.update((draft) => {
      draft.examPapers.unshift(cloned);
      this.addAudit(false, 'نسخ ورقة اختبار', cloned.title, src.title, 'مسودة جديدة', 'منشئ الاختبارات');
    });
    return { ok: true, paper: cloned };
  }

  upsertQuestionBankItem(item: QuestionBankItem): { ok: boolean; error?: string } {
    if (!item.prompt.trim() && item.type !== 'matching') {
      return { ok: false, error: 'أدخل نص السؤال قبل حفظه في بنك الأسئلة.' };
    }
    this.update((draft) => {
      if (!Array.isArray(draft.questionBank)) draft.questionBank = [];
      const idx = draft.questionBank.findIndex((q) => q.id === item.id);
      if (idx >= 0) draft.questionBank[idx] = { ...item };
      else draft.questionBank.unshift({ ...item });
    });
    return { ok: true };
  }

  deleteQuestionBankItem(id: string): void {
    this.update((draft) => {
      draft.questionBank = (draft.questionBank || []).filter((q) => q.id !== id);
    });
  }

  /* ==================== Parent Communications Log ==================== */
  logParentNotice(notice: Omit<ParentNoticeRecord, 'id' | 'createdAt'>): ParentNoticeRecord {
    const rec: ParentNoticeRecord = {
      ...notice,
      id: `PN-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString(),
    };
    this.update((draft) => {
      if (!Array.isArray(draft.parentNotices)) draft.parentNotices = [];
      draft.parentNotices.unshift(rec);
      if (draft.parentNotices.length > 500) {
        draft.parentNotices = draft.parentNotices.slice(0, 500);
      }
    });
    return rec;
  }

  deleteParentNotice(id: string): void {
    this.update((draft) => {
      draft.parentNotices = (draft.parentNotices || []).filter((n) => n.id !== id);
    });
  }

  /* ==================== School Transport & Bus Billing ==================== */
  upsertBusRoute(route: BusRouteRecord): { ok: boolean; error?: string } {
    if (!route.routeName.trim() || !route.busCode.trim()) {
      return { ok: false, error: 'أدخل رمز الحافلة واسم خط السير.' };
    }
    const next: BusRouteRecord = { ...route, updatedAt: new Date().toISOString().slice(0, 10) };
    this.update((draft) => {
      if (!Array.isArray(draft.busRoutes)) draft.busRoutes = [];
      const idx = draft.busRoutes.findIndex((r) => r.id === next.id);
      if (idx >= 0) draft.busRoutes[idx] = next;
      else draft.busRoutes.push(next);
      this.addAudit(false, 'تحديث مسار حافلة مدرسية', `${next.busCode} · ${next.routeName}`, '—', `سعة ${next.capacity}`, 'النقل المدرسي');
    });
    return { ok: true };
  }

  deleteBusRoute(routeId: string): void {
    this.update((draft) => {
      draft.busRoutes = (draft.busRoutes || []).filter((r) => r.id !== routeId);
    });
  }

  assignStudentToBus(routeId: string, assignment: BusStudentAssignment): { ok: boolean; error?: string } {
    const route = (this.state.busRoutes || []).find((r) => r.id === routeId);
    if (!route) return { ok: false, error: 'مسار الحافلة غير موجود.' };
    const existing = route.assignments.find((a) => a.studentId === assignment.studentId);
    const activeCount = route.assignments.filter((a) => a.active && a.studentId !== assignment.studentId).length;
    if (assignment.active && !existing && activeCount >= route.capacity) {
      return { ok: false, error: `الحافلة ممتلئة (${route.capacity} مقعداً).` };
    }
    this.update((draft) => {
      // Remove student from other routes to guarantee single active bus per student
      for (const r of draft.busRoutes || []) {
        if (r.id === routeId) {
          const i = r.assignments.findIndex((a) => a.studentId === assignment.studentId);
          if (i >= 0) r.assignments[i] = { ...assignment };
          else r.assignments.push({ ...assignment });
          r.updatedAt = new Date().toISOString().slice(0, 10);
        } else {
          r.assignments = r.assignments.filter((a) => a.studentId !== assignment.studentId);
        }
      }
    });
    return { ok: true };
  }

  removeStudentFromBus(routeId: string, studentId: string): void {
    this.update((draft) => {
      const r = (draft.busRoutes || []).find((b) => b.id === routeId);
      if (!r) return;
      r.assignments = r.assignments.filter((a) => a.studentId !== studentId);
      r.updatedAt = new Date().toISOString().slice(0, 10);
    });
  }

  applyBusMonthlyBilling(period: string): { ok: boolean; billedCount: number; skippedCount: number; totalAmount: number; error?: string } {
    if (!/^\d{4}-\d{2}$/.test(period)) {
      return { ok: false, billedCount: 0, skippedCount: 0, totalAmount: 0, error: 'صيغة الشهر غير صالحة (YYYY-MM).' };
    }
    const preview = buildBusMonthlyBillingPreview({
      routes: this.state.busRoutes || [],
      students: this.state.students,
      financeAccounts: this.state.financeAccounts,
      period,
    });
    const toBill = preview.items.filter((i) => !i.alreadyBilled && i.amount > 0);
    if (!toBill.length) {
      return { ok: true, billedCount: 0, skippedCount: preview.skippedCount, totalAmount: 0 };
    }
    const today = new Date().toISOString().slice(0, 10);
    const batchId = `transport:${period}`;
    this.update((draft) => {
      const cur = draft.selectedCurrency || 'YER';
      for (const item of toBill) {
        let acc = draft.financeAccounts.find((a) => a.studentId === item.studentId);
        if (!acc) {
          acc = { studentId: item.studentId, currency: cur, installments: 'شهري', entries: [] };
          draft.financeAccounts.push(acc);
        }
        acc.entries.push({
          id: `ENT-BUS-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          date: today,
          desc: `رسوم النقل المدرسي (${item.busCode}) — ${period}`,
          debit: item.amount,
          credit: 0,
          type: 'fee',
          voided: false,
          billingPeriod: period,
          billingBatchId: batchId,
        });
      }
      this.addAudit(
        true,
        'احتساب رسوم النقل المدرسي الشهرية',
        `شهر ${period}`,
        '—',
        `${toBill.length} طالب · إجمالي ${preview.totalAmount.toLocaleString()} ${CURRENCY_SYMBOLS[cur]}`,
        `تخطي ${preview.skippedCount} مفوتر مسبقاً`
      );
    });
    return { ok: true, billedCount: toBill.length, skippedCount: preview.skippedCount, totalAmount: preview.totalAmount };
  }
}

export const store = new UnifiedSchoolStore();

