export type RouteId =
  | 'dashboard'
  | 'students'
  | 'attendance'
  | 'gradebook'
  | 'control'
  | 'staff'
  | 'staffAttendance'
  | 'staffTimetable'
  | 'finance'
  | 'textbooks'
  | 'archive'
  | 'import'
  | 'reports'
  | 'audit'
  | 'gradesManagement'
  | 'teacherExamBuilder'
  | 'curriculumRoadmap'
  | 'subjectBooks'
  | 'studentProfile'
  | 'staffProfile'
  | 'parentComms'
  | 'transport';

export type UserRole = 'principal' | 'supervisor' | 'accountant' | 'teacher';
export type StudentStatus = 'مستجد' | 'معيد' | 'وافد' | 'منقول' | 'مستبعد' | 'متخرج';
export type CurrencyCode = 'YER' | 'SAR' | 'USD';
export type AttendanceCode = 'P' | 'A' | 'E' | 'L';
export type BookCustodyStatus = 'new' | 'used' | 'backorder' | 'returned' | 'damaged' | 'none';
export type ArchiveDocStatus = 'ok' | 'partial' | 'missing' | 'borrowed';
export type AcademicStage = 'أساسي' | 'إعدادي' | 'ثانوي';
export type AcademicBranch = 'boys' | 'girls' | 'both';

export interface ClassMapPin {
  x: number;
  y: number;
  zone: string;
}

export interface GradeClassRecord {
  id: string;
  code: string;
  label: string;
  stage: AcademicStage;
  gradeNum: number;
  branch: AcademicBranch;
  capacity: number;
  location?: string;
  mapPin?: ClassMapPin;
}

export interface SubjectSchemaCol {
  key: string;
  label: string;
  max: number;
  bulk: boolean;
}

export interface SubjectRecord {
  key: string;
  name: string;
  weeklyHours: number;
  gradeCodes: string[];
  cols: SubjectSchemaCol[];
  hasTextbook: boolean;
}

/* ==========================================================================
   Normalized Single-Source-of-Truth Academic Structure Models
   ========================================================================== */
export type GradeStageKey = 'basic' | 'secondary';
export type GradeTrack = 'general' | 'scientific' | 'literary';
export type SectionShift = 'morning' | 'evening';

export interface GradeLevel {
  id: string;
  name: string;
  code: string;
  order: number;
  stage: GradeStageKey;
  track: GradeTrack;
  isActive: boolean;
  nextGradeId: string | null;
  legacyGradeNum: number;
  /** True for Yemeni ministerial certificate grades (9th Basic & 3rd Secondary) */
  isMinisterial?: boolean;
  /** Unified grading policy preset for this grade (optional; defaults to Yemeni 50+50 transport or ministerial) */
  gradingPreset?: 'yemeni_50_50' | 'final_40_60';
  finalPaperMinPct?: number;
}

export interface Section {
  id: string;
  gradeLevelId: string;
  name: string;
  code: string;
  shift: SectionShift;
  roomHall: string;
  capacity: number;
  homeroomTeacherId: string | null;
  branch: AcademicBranch;
  location?: string;
  mapPin?: ClassMapPin;
  isActive: boolean;
}

export interface Subject {
  key: string;
  name: string;
  defaultWeeklyHours: number;
  hasTextbook: boolean;
  isActive: boolean;
}

export interface GradeSubjectConfig {
  id: string;
  gradeLevelId: string;
  subjectKey: string;
  isActive: boolean;
  weeklyHours: number;
  maxScore: number;
  minPassingScore: number;
  term1CourseworkMax: number;
  term1ExamMax: number;
  term2CourseworkMax: number;
  term2ExamMax: number;
  isCountedInTotal: boolean;
  textbookTitle?: string;
  textbookPrice?: number;
  textbookStockNew?: number;
  textbookStockUsed?: number;
}

export interface GradeAuditCommittee {
  gradeLevelId: string;
  chairName: string;
  reviewerIds: string[];
  approvalStatus: 'draft' | 'reviewed' | 'approved';
  lastReviewedAt: string | null;
  notes: string;
}

/* ==========================================================================
   Teacher Workspace & Expanded Academic Models (Single Source of Truth)
   ========================================================================== */
export type ExamPaperType = 'monthly' | 'midterm' | 'final';
export type ExamPaperStatus = 'draft' | 'submitted' | 'revision_requested' | 'approved';
export type ExamQuestionType =
  | 'mcq'
  | 'true_false'
  | 'fill_blank'
  | 'matching'
  | 'short_answer'
  | 'essay';

export type ExamTemplateId = 'yemeni_geometric' | 'yemeni_ribbon' | 'yemeni_classic_clean';
export type ExamModelCode = 'A' | 'B' | 'C';

export interface ExamMatchingPair {
  left: string;
  right: string;
}

export interface ExamQuestion {
  id: string;
  type: ExamQuestionType;
  prompt: string;
  marks: number;
  options?: string[];
  correctAnswer?: string;
  /** Pairs for matching questions: Column (أ) vs Column (ب) */
  matchingPairs?: ExamMatchingPair[];
  /** Optional blank answers in order for fill_blank questions */
  blanksAnswers?: string[];
  /** Optional number of dotted answer lines for short_answer / essay */
  answerLines?: number;
  /** Optional safe compressed image data URL (<= 240KB) or https image URL */
  imageDataUrl?: string;
  /** Optional mathematical formula / equation displayed in a crisp box under the prompt */
  formulaText?: string;
}

export interface ExamPaper {
  id: string;
  gradeLevelId: string;
  subjectKey: string;
  teacherId: string;
  teacherName: string;
  type: ExamPaperType;
  title: string;
  termLabel: string;
  durationMinutes: number;
  maxScore: number;
  status: ExamPaperStatus;
  questions: ExamQuestion[];
  templateId?: ExamTemplateId;
  governorate?: string;
  directorate?: string;
  examRound?: string;
  examDate?: string;
  sectionLabel?: string;
  instructionLine?: string;
  closingLine?: string;
  principalName?: string;
  /** Typography / density controls for exact page fit */
  fontSizePt?: number;
  lineSpacing?: number;
  showSchoolLogo?: boolean;
  attachmentName?: string;
  attachmentUrl?: string;
  reviewerNote?: string;
  submittedAt?: string;
  reviewedAt?: string;
  updatedAt: string;
}

export interface QuestionBankItem extends ExamQuestion {
  gradeLevelId: string;
  subjectKey: string;
  teacherId: string;
  teacherName: string;
  tags?: string[];
  difficulty?: 'easy' | 'medium' | 'hard';
  createdAt: string;
}

export type ParentNoticeKind = 'absence' | 'grades' | 'finance' | 'behavior' | 'general';

export interface ParentNoticeRecord {
  id: string;
  studentId: string;
  studentName: string;
  guardianName: string;
  guardianPhone: string;
  kind: ParentNoticeKind;
  title: string;
  message: string;
  channel: 'whatsapp' | 'copy' | 'print_card';
  teacherId?: string;
  teacherName: string;
  createdAt: string;
}

export interface BusStudentAssignment {
  studentId: string;
  stopName: string;
  tripMode: 'both' | 'morning' | 'afternoon';
  monthlyFeeOverride?: number;
  active: boolean;
}

export interface BusRouteRecord {
  id: string;
  busCode: string;
  routeName: string;
  driverName: string;
  driverPhone: string;
  supervisorName: string;
  plateNumber: string;
  capacity: number;
  monthlyFee: number;
  morningTime: string;
  afternoonTime: string;
  stops: string[];
  assignments: BusStudentAssignment[];
  active: boolean;
  notes?: string;
  updatedAt: string;
}

export type CurriculumLessonStatus = 'completed' | 'current' | 'upcoming' | 'behind';

export interface CurriculumLessonNode {
  id: string;
  title: string;
  lessonIndex: number;
  pageRef: string;
  plannedDate: string;
  taughtDate?: string;
  status: CurriculumLessonStatus;
  notes?: string;
}

export interface CurriculumUnit {
  id: string;
  gradeLevelId: string;
  subjectKey: string;
  unitNumber: number;
  title: string;
  description: string;
  lessons: CurriculumLessonNode[];
}

export interface SubjectBook {
  id: string;
  gradeLevelId: string;
  subjectKey: string;
  title: string;
  edition: string;
  author?: string;
  totalPages: number;
  totalUnits: number;
  conditionRef: 'new' | 'used' | 'both';
  newCount: number;
  usedCount: number;
  pdfUrl?: string;
  pdfFileName?: string;
  notes?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface TeacherLessonLogRecord {
  id: string;
  teacherId: string;
  classCode: string;
  subjectKey: string;
  date: string;
  lessonTitle: string;
  pageRef: string;
  lessonIndex: number;
  notes?: string;
}

export interface TeacherHomeworkItem {
  id: string;
  teacherId: string;
  classCode: string;
  subjectKey: string;
  kind: 'homework' | 'quiz';
  title: string;
  dueDate: string;
  maxPoints: number;
  completedStudentIds: string[];
  createdAt: string;
}

export interface TeacherQuickNoteRecord {
  id: string;
  teacherId: string;
  classCode: string;
  text: string;
  done: boolean;
  createdAt: string;
}

export type TeacherRequestKind = 'leave' | 'gradebook_unlock' | 'exam_revision' | 'substitute';
export type TeacherRequestStatus = 'pending' | 'approved' | 'rejected';

export interface TeacherRequestRecord {
  id: string;
  teacherId: string;
  teacherName: string;
  kind: TeacherRequestKind;
  title: string;
  details: string;
  targetDate?: string;
  classCode?: string;
  subjectKey?: string;
  status: TeacherRequestStatus;
  adminNote?: string;
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface TeacherSettingEntry {
  allowTermExamEntry: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

/** Key format: `${date}__${classCode}__P${period}` -> `{ [studentId]: AttendanceCode }` */
export type PeriodAttendanceMap = Record<string, Record<string, AttendanceCode>>;

export interface StudentAddress {
  governorate: string;
  district: string;
  uzlah: string;
  village: string;
}

export type StudentExemptionCategory =
  | 'none'
  | 'martyr_child'
  | 'orphan'
  | 'teacher_child'
  | 'social_case';

export interface StudentRecord {
  id: string;
  name: string;
  gender: 'ذكر' | 'أنثى';
  dob: string;
  gradeNum: number;
  grade: string;
  branch: 'boys' | 'girls';
  status: StudentStatus;
  isTransferredRepeater?: boolean;
  previousSchool?: string;
  transferDocNo?: string;
  exemptionCategory?: StudentExemptionCategory;
  hasAllPreviousCerts?: boolean;
  address?: StudentAddress;
  guardianName: string;
  guardianPhone: string;
  guardianJob?: string;
  guardianRelation?: string;
  emergencyPhone?: string;
  birthPlace?: string;
  nationality?: string;
  enrollmentYear?: string;
  bloodType?: string;
  allergies?: string;
  enrolledDate?: string;
  medical: string;
  seat: number | null;
  secret: string | null;
  revealedSecret: boolean;
  enrolledDay: number;
  excludedDay: number | null;
  archiveLocation: string;
  archiveDeadline: string | null;
  archiveOverdue: boolean;
}

export interface FinanceEntry {
  id: string;
  date: string;
  desc: string;
  debit: number;
  credit: number;
  type: 'fee' | 'fine' | 'payment' | 'waiver' | 'refund' | 'reversal';
  voided: boolean;
  /** Optional YYYY-MM tag linking monthly community contribution fees/waivers */
  billingPeriod?: string;
  /** Optional batch ID linking entries generated together */
  billingBatchId?: string;
  /** Optional line classification for monthly contribution billing */
  billingKind?: 'base' | 'sibling_discount' | 'category_exemption' | 'student_override';
}

export interface StudentFinanceAccount {
  studentId: string;
  currency: CurrencyCode;
  installments: string;
  entries: FinanceEntry[];
}

export type CommunityDiscountMode = 'percent' | 'fixed';

export type CommunityExemptionCategoryKey =
  | 'martyr_child'
  | 'orphan'
  | 'teacher_child'
  | 'social_case';

export interface CommunityExemptionRule {
  enabled: boolean;
  /** 0..100 */
  discountPct: number;
  /** If non-empty, only apply automatically inside these class codes */
  includedClassesOnly?: string[];
  /** Optional class codes excluded from this automatic exemption */
  excludedClasses?: string[];
}

export interface CommunityStudentOverride {
  studentId: string;
  mode: 'exempt_full' | 'discount_percent' | 'discount_fixed' | 'custom_amount';
  value: number;
  reason: string;
  /** Optional class code scope; if omitted, applies regardless of class */
  classScope?: string;
}

export interface CommunityBillingBatchLog {
  id: string;
  period: string;
  date: string;
  scopeLabel: string;
  currency: CurrencyCode;
  billedCount: number;
  skippedCount: number;
  grossTotal: number;
  discountTotal: number;
  netTotal: number;
  isAuto: boolean;
}

export interface CommunityBillingConfig {
  currency: CurrencyCode;
  defaultMonthlyAmount: number;
  /** Monthly fee override per class code (e.g. { '3/ث - أ': 15000 }) */
  classFees: Record<string, number>;
  /** Monthly fee override per gradeNum string (e.g. { '1': 5000, '12': 12000 }) */
  gradeFees: Record<string, number>;
  siblingDiscount: {
    enabled: boolean;
    /** Minimum active enrolled children in the same family to qualify */
    minSiblings: number;
    /** 'all' discounts every sibling, 'from_nth' discounts only children >= startFromRank */
    applyTo: 'all' | 'from_nth';
    /** 1-based rank threshold when applyTo === 'from_nth' (e.g. 3 means 3rd child and onward) */
    startFromRank: number;
    mode: CommunityDiscountMode;
    /** Percentage (0..100) or fixed currency amount */
    value: number;
  };
  exemptionRules: Record<CommunityExemptionCategoryKey, CommunityExemptionRule>;
  studentOverrides: Record<string, CommunityStudentOverride>;
  autoBillEnabled: boolean;
  /** Day of month (1..28) when automatic monthly generation triggers */
  billingDay: number;
  installmentsCount: 1 | 2;
  defaultLabel: string;
  /** Last YYYY-MM automatically generated */
  lastAutoBilledPeriod: string | null;
  billedHistory: CommunityBillingBatchLog[];
}

export interface CommunityProject {
  id: string;
  name: string;
  target: number;
  collected: number;
  spent: number;
  currency: CurrencyCode;
}

export interface CommunityDonor {
  id: string;
  name: string;
  kind: 'نقدية' | 'عينية (In-Kind)';
  desc: string;
  amount: number;
  currency: CurrencyCode;
  project: string;
}

export interface AttendanceRecordMap {
  [studentId: string]: {
    records: Record<number, AttendanceCode>;
    notes: Record<number, string>;
  };
}

export type GradeCellValue = number | '' | 'غ' | 'ع' | 'م';

export interface GradebookStudentRow {
  studentId: string;
  prevWritten: number;
  scores: Record<string, Record<string, GradeCellValue>>;
  history: Record<string, string>;
}

export interface ControlExamRow {
  studentId: string;
  entry1: number | 'غ' | 'ع';
  entry2: number | 'غ' | 'ع';
}

export interface TextbookSubject {
  key: string;
  name: string;
  newStock: number;
  usedStock: number;
  price: number;
}

export interface TextbookCustodyMap {
  [studentId: string]: Record<string, BookCustodyStatus>;
}

export interface ArchiveDocRecord {
  st: ArchiveDocStatus;
  copy: string;
  verified: boolean;
  scan: string | null;
  borrowNote?: string;
  returnDate?: string;
}

export interface ArchiveDocsMap {
  [studentId: string]: Record<string, ArchiveDocRecord>;
}

export interface EtlImportRow {
  id: number;
  rawName: string;
  matchStatus: 'matched' | 'fuzzy' | 'missing';
  matchedStudentId: string;
  score: string;
  absent: string;
  books: string;
  missingAction: 'pending' | 'create' | 'ignore';
}

export type StaffHrStatus = 'على رأس العمل' | 'مجاز' | 'موقوف' | 'منتهي الخدمة';

export interface StaffMember {
  id: string;
  name: string;
  specialty: string;
  role: string;
  scope: string;
  assignedClasses?: string[];
  backupSubjects?: string[];
  salary?: number;
  allowances?: {
    transport: number;
    supervision: number;
    classLeadership: number;
  };
  contractType?: 'شهري ثابت' | 'بنظام الحصة' | 'موسمي';
  hourlyRate?: number;
  branchName?: string;
  directManager?: string;
  hireDate?: string;
  nationalId?: string;
  dob?: string;
  emergencyPhone?: string;
  degree?: string;
  major?: string;
  gradYear?: string;
  prevExpYears?: number;
  substitutePayMode?: 'extra_pay' | 'within_load';
  substituteExtraRate?: number;
  address?: string;
  phone?: string;
  email?: string;
  notes?: string;
  hrStatus: StaffHrStatus;
  active: boolean;
  delegation: string | null;
  load: number;
  maxLoad: number;
  sessions: Array<{ id: string; device: string; ip: string; time: string }>;
}

export interface TeacherAssignment {
  teacherId: string;
  teacherName: string;
  subject: string;
  section: string;
  hours: number;
  type: 'primary' | 'substitute' | 'assistant';
}

export interface ForensicLogEntry {
  id: string;
  sensitive: boolean;
  action: string;
  actor: string;
  target: string;
  oldVal: string;
  newVal: string;
  reason: string;
  device: string;
  deviceTime: string;
  serverTime: string;
  offline: boolean;
}

export interface PendingApproval {
  id: number;
  title: string;
  sub: string;
  roles: UserRole[];
  category: string;
}

export interface LiveRoomStatus {
  name: string;
  subject: string;
  teacher: string;
  vacant: boolean;
}

export interface ReportHistoryItem {
  name: string;
  scope: string;
  security: string;
  date: string;
  templateId?: string;
  format?: 'pdf' | 'csv' | 'html' | 'batch';
}

export interface SchoolHoliday {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  type: 'عطلة رسمية' | 'إجازة نصف العام' | 'إجازة طارئة / مناسبة';
}

export interface SchoolCalendarConfig {
  academicYearLabel: string;
  startDate: string;
  endDate: string;
  weekendDays: number[];
  holidays: SchoolHoliday[];
  showHijriDates?: boolean;
}

export interface PeriodScheduleConfig {
  firstAssemblyTime: string;
  periodsPerDay: number;
  defaultDurationMin: number;
  customDurations: Record<number, number>;
  breakAfterPeriod: number;
  breakDurationMin: number;
  lateGraceMin: number;
}

export interface TimetableSlot {
  classCode: string;
  dayIndex: number;
  period: number;
  subject: string;
  teacherId: string;
  teacherName: string;
  isSubstitute?: boolean;
}

export type TeacherAttendanceStatus = 'present' | 'late' | 'excused' | 'absent' | 'leave';

export interface TeacherDailyLog {
  date: string;
  teacherId: string;
  status: TeacherAttendanceStatus;
  arrivalTime?: string;
  lateMinutes?: number;
  periodsDelivered?: number;
  substitutesCovered?: number;
  note?: string;
}

export interface TeacherPerformanceEval {
  teacherId: string;
  prepScore: number;
  deliveryScore: number;
  commitmentScore: number;
  substitutesCovered: number;
  lastEvaluated: string;
  supervisorNote: string;
}

export interface DailyDutyEntry {
  dayIndex: number;
  supervisorId: string;
  supervisorName: string;
  area: string;
}

export interface ExamBuilding {
  id: string;
  name: string;
  branchScope: 'boys' | 'girls' | 'mixed';
  enabled: boolean;
}

export interface ExamRoom {
  id: string;
  sourceClassId?: string;
  code: string;
  name: string;
  buildingId: string;
  floor: string;
  regularCapacity: number;
  examCapacity: number;
  columnsCount: number;
  enabled: boolean;
}

export interface ExamPeriod {
  id: string;
  name: string;
  shiftLabel: string;
  startTime: string;
  endTime: string;
  examDate: string;
}

export type ExamSortMode = 'alpha' | 'seat_asc' | 'random';

export interface ExamDistributionGroup {
  id: string;
  name: string;
  periodId: string;
  gradeNums: number[];
  roomIds: string[];
  sortMode: ExamSortMode;
  mergeSections: boolean;
  genderMode: 'all' | 'boys' | 'girls';
  excludeIsolated: boolean;
}

export interface ExamSeatAssignment {
  studentId: string;
  studentName: string;
  gradeNum: number;
  gradeCode: string;
  gender: 'ذكر' | 'أنثى';
  seatNumber: number;
  secretCode: string;
  subjectSecrets: Record<string, string>;
  periodId: string;
  groupId: string;
  roomId: string;
  committeeNumber: number;
  committeeName: string;
  buildingName: string;
  floor: string;
  deskIndex: number;
  rowIndex: number;
  colIndex: number;
}

export interface ExamCommitteeSummary {
  committeeNumber: number;
  roomId: string;
  roomName: string;
  buildingId: string;
  buildingName: string;
  floor: string;
  periodId: string;
  groupId: string;
  examCapacity: number;
  columnsCount: number;
  assignedCount: number;
  gradeBreakdown: Array<{ gradeNum: number; gradeLabel: string; count: number; quota: number }>;
  seatRangeByGrade: Array<{ gradeNum: number; gradeLabel: string; minSeat: number; maxSeat: number }>;
}

export interface ExamControlConfig {
  examTitle: string;
  buildings: ExamBuilding[];
  rooms: ExamRoom[];
  periods: ExamPeriod[];
  groups: ExamDistributionGroup[];
  seatRangeStarts: Record<number, number>;
  perSubjectSecret: boolean;
  assignments: ExamSeatAssignment[];
  committees: ExamCommitteeSummary[];
  confirmedAt: string | null;
  lastDistributedGroupId: string | null;
}

export interface AcademicYearSubjectScore {
  subjectName: string;
  monthlyAvg: number;
  midtermScore: number;
  finalScore: number;
  total: number;
  maxTotal: number;
}

export interface AcademicYearRecord {
  id: string;
  academicYear: string;
  gradeLabel: string;
  sectionCode: string;
  gpaPct: number;
  rankLabel: string;
  resultStatus: 'ناجح' | 'راسب' | 'مكمل' | 'قيد الدراسة';
  subjects: AcademicYearSubjectScore[];
}

export interface StudentBehaviorRecord {
  id: string;
  studentId: string;
  kind: 'positive' | 'disciplinary';
  category: string;
  title: string;
  points: number;
  date: string;
  recordedBy: string;
  guardianSigned?: boolean;
  notes?: string;
}

export interface StaffLeaveRequest {
  id: string;
  staffId: string;
  leaveType: 'سنوية' | 'مرضية' | 'طارئة';
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: 'معتمدة' | 'مرفوضة' | 'قيد المراجعة';
}

export interface StaffFinancialLedgerItem {
  id: string;
  staffId: string;
  date: string;
  kind: 'salary' | 'advance' | 'repayment' | 'bonus' | 'deduction';
  title: string;
  amount: number;
  monthlyInstallment?: number;
  note?: string;
  settled?: boolean;
}

export interface StaffPayrollSlip {
  id: string;
  staffId: string;
  monthKey: string;
  monthLabel: string;
  basePay: number;
  allowancesTotal: number;
  substitutePay: number;
  bonuses: number;
  deductions: number;
  advanceInstallment: number;
  netPay: number;
  status: 'مصروف' | 'مستحق الصرف';
}

export interface StaffEvalItem {
  id: string;
  staffId: string;
  date: string;
  kind: 'supervision' | 'admin_eval' | 'training' | 'appreciation' | 'warning';
  title: string;
  evaluator: string;
  score?: number;
  criteria?: {
    classroomMgmt: number;
    curriculumCommit: number;
    preparation: number;
  };
  note?: string;
}

export interface StaffDocumentItem {
  id: string;
  staffId: string;
  docType: 'هوية / جواز' | 'شهادة جامعية' | 'عقد العمل الموقع' | 'السيرة الذاتية' | 'شهادة خبرة';
  title: string;
  status: 'مكتمل' | 'قيد المراجعة' | 'ناقص';
  uploadedAt: string;
  fileName?: string;
}

export interface StaffCustodyItem {
  id: string;
  staffId: string;
  itemName: string;
  category: 'مفاتيح' | 'جهاز لوحي / لابتوب' | 'كتب معلم' | 'أدوات مختبر' | 'عهدة إدارية';
  serialOrCode: string;
  deliveredDate: string;
  returnedDate?: string;
  status: 'مسلمة للموظف' | 'مسترجعة';
  notes?: string;
}

export interface StaffPastAssignment {
  academicYear: string;
  subject: string;
  section: string;
  hours: number;
  roleLabel: string;
}
