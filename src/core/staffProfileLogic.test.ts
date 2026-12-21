import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStaffAttendanceAndLeaves,
  buildStaffEvaluationSummary,
  buildStaffFinanceSummary,
  buildStaffScheduleSummary,
  checkStaffClearanceReadiness,
  getStaffStatusBadge,
  isStaffTeacher,
} from './staffProfileLogic';
import type {
  GradebookStudentRow,
  StaffCustodyItem,
  StaffDocumentItem,
  StaffEvalItem,
  StaffFinancialLedgerItem,
  StaffLeaveRequest,
  StaffMember,
  StaffPayrollSlip,
  StudentRecord,
  SubjectRecord,
  TeacherAssignment,
  TeacherDailyLog,
  TimetableSlot,
} from './types';

const TEACHER_FIXTURE: StaffMember = {
  id: 'EMP-129',
  name: 'أ. فهد الدوسري',
  specialty: 'الرياضيات',
  role: 'معلم',
  scope: 'الثانوي · 1/ث - أ، 2/ث - أ',
  assignedClasses: ['1/ث - أ', '2/ث - أ'],
  salary: 95000,
  allowances: { transport: 10000, supervision: 5000, classLeadership: 7000 },
  substitutePayMode: 'extra_pay',
  substituteExtraRate: 2000,
  hrStatus: 'على رأس العمل',
  active: true,
  delegation: null,
  load: 18,
  maxLoad: 24,
  sessions: [],
};

const ADMIN_FIXTURE: StaffMember = {
  id: 'EMP-112',
  name: 'أ. أحمد السالم',
  specialty: 'محاسبة مالية',
  role: 'محاسب مالي',
  scope: 'كل الفروع',
  salary: 90000,
  hrStatus: 'مجاز',
  active: true,
  delegation: null,
  load: 0,
  maxLoad: 0,
  sessions: [],
};

test('isStaffTeacher auto-detects teachers vs administrative/support staff', () => {
  assert.equal(isStaffTeacher(TEACHER_FIXTURE, [], []), true);
  assert.equal(isStaffTeacher(ADMIN_FIXTURE, [], []), false);

  const customGuard: StaffMember = { ...ADMIN_FIXTURE, id: 'EMP-145', role: 'حارس أمن', specialty: 'أمن وسلامة' };
  assert.equal(isStaffTeacher(customGuard, [], []), false);

  // If an admin covers an assigned class slot, teacher flag enables dynamically
  const slots: TimetableSlot[] = [
    { classCode: '1/ث - أ', dayIndex: 0, period: 1, subject: 'رياضيات', teacherId: 'EMP-112', teacherName: 'أ. أحمد' },
  ];
  assert.equal(isStaffTeacher(ADMIN_FIXTURE, [], slots), true);
  assert.equal(getStaffStatusBadge(ADMIN_FIXTURE).tone, 'warning');
});

test('buildStaffScheduleSummary computes weekly slots, current/past assignments, and substitute extra pay', () => {
  const assignments: TeacherAssignment[] = [
    { teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري', subject: 'الرياضيات', section: '1/ث - أ', hours: 5, type: 'primary' },
  ];
  const timetable: TimetableSlot[] = [
    { classCode: '1/ث - أ', dayIndex: 6, period: 1, subject: 'الرياضيات', teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري' },
    { classCode: '2/ث - أ', dayIndex: 0, period: 2, subject: 'الرياضيات', teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري' },
  ];
  const dailyLogs: TeacherDailyLog[] = [
    { date: '2026-12-15', teacherId: 'EMP-129', status: 'present', substitutesCovered: 2 },
    { date: '2026-12-16', teacherId: 'EMP-129', status: 'present', substitutesCovered: 1 },
  ];

  const summary = buildStaffScheduleSummary({
    member: TEACHER_FIXTURE,
    assignments,
    timetable,
    dailyLogs,
    pastAssignments: [{ academicYear: '2025 - 2026', subject: 'الرياضيات', section: '1/ث - ب', hours: 20, roleLabel: 'معلم أساسي' }],
  });

  assert.equal(summary.isTeacher, true);
  assert.equal(summary.scheduledWeeklyHours, 2);
  assert.equal(summary.currentAssignments.length, 2);
  assert.equal(summary.substituteCount, 3);
  assert.equal(summary.substituteBonusTotal, 6000);

  const withinLoadSummary = buildStaffScheduleSummary({
    member: { ...TEACHER_FIXTURE, substitutePayMode: 'within_load' },
    assignments,
    timetable,
    dailyLogs,
    pastAssignments: [],
  });
  assert.equal(withinLoadSummary.substituteBonusTotal, 0);
});

test('buildStaffAttendanceAndLeaves tracks attendance stats, late minutes, early leave, and approved leave consumption only', () => {
  const dailyLogs: TeacherDailyLog[] = [
    { date: '2026-12-14', teacherId: 'EMP-129', status: 'present', arrivalTime: '07:24', lateMinutes: 0 },
    { date: '2026-12-15', teacherId: 'EMP-129', status: 'late', arrivalTime: '07:42', lateMinutes: 12, note: 'خروج مبكر الساعة 12:30' },
    { date: '2026-12-16', teacherId: 'EMP-129', status: 'absent', note: 'غائب دون إشعار' },
  ];
  const leaves: StaffLeaveRequest[] = [
    { id: 'L1', staffId: 'EMP-129', leaveType: 'سنوية', startDate: '2026-11-01', endDate: '2026-11-04', days: 4, reason: 'سفر', status: 'معتمدة' },
    { id: 'L2', staffId: 'EMP-129', leaveType: 'طارئة', startDate: '2026-12-01', endDate: '2026-12-02', days: 2, reason: 'ظرف', status: 'مرفوضة' },
  ];

  const res = buildStaffAttendanceAndLeaves({ staffId: 'EMP-129', dailyLogs, leaveRequests: leaves });
  assert.equal(res.presentDays, 2);
  assert.equal(res.lateCount, 1);
  assert.equal(res.totalLateMinutes, 12);
  assert.equal(res.earlyLeaveCount, 1);
  assert.equal(res.unexcusedAbsentDays, 1);

  const annual = res.leaveBalances.find((b) => b.type === 'سنوية')!;
  const emergency = res.leaveBalances.find((b) => b.type === 'طارئة')!;
  assert.equal(annual.used, 4);
  assert.equal(annual.remaining, 17);
  assert.equal(emergency.used, 0); // rejected leave does not reduce balance
  assert.equal(emergency.remaining, 5);
});

test('buildStaffFinanceSummary calculates explicit له/عليه net balance from salary, allowances, advances, bonuses, and deductions', () => {
  const ledger: StaffFinancialLedgerItem[] = [
    { id: 'F1', staffId: 'EMP-129', date: '2026-12-05', kind: 'advance', title: 'سلفة نقدية', amount: 30000 },
    { id: 'F2', staffId: 'EMP-129', date: '2026-12-10', kind: 'repayment', title: 'استقطاع قسط', amount: 10000 },
    { id: 'F3', staffId: 'EMP-129', date: '2026-12-12', kind: 'bonus', title: 'مكافأة أولمبياد', amount: 15000 },
  ];
  const slips: StaffPayrollSlip[] = [
    {
      id: 'PS-1',
      staffId: 'EMP-129',
      monthKey: '2026-12',
      monthLabel: 'ديسمبر 2026',
      basePay: 95000,
      allowancesTotal: 22000,
      substitutePay: 4000,
      bonuses: 15000,
      deductions: 0,
      advanceInstallment: 10000,
      netPay: 126000,
      status: 'مستحق الصرف',
    },
  ];

  const finLahu = buildStaffFinanceSummary({
    member: TEACHER_FIXTURE,
    ledger,
    slips,
    substituteBonusTotal: 4000,
  });
  assert.equal(finLahu.outstandingAdvances, 20000);
  assert.equal(finLahu.netDirection, 'lahu');
  assert.equal(finLahu.netAbs, 126000 + 15000 + 4000 - 20000);

  // Admin with only unpaid advance & zero pending payslip => عليه
  const finAlayh = buildStaffFinanceSummary({
    member: ADMIN_FIXTURE,
    ledger: [{ id: 'F9', staffId: 'EMP-112', date: '2026-12-10', kind: 'advance', title: 'سلفة', amount: 25000 }],
    slips: [],
    substituteBonusTotal: 0,
  });
  assert.equal(finAlayh.netDirection, 'alayh');
  assert.equal(finAlayh.netAbs, 25000);
});

test('buildStaffEvaluationSummary computes teacher student-average index and isolates teacher-only records', () => {
  const subjects: SubjectRecord[] = [
    {
      key: 'math',
      name: 'الرياضيات',
      weeklyHours: 5,
      gradeCodes: ['1/ث - أ'],
      hasTextbook: true,
      cols: [
        { key: 'written', label: 'تحريري', max: 20, bulk: true },
        { key: 'oral', label: 'شفوي', max: 20, bulk: false },
      ],
    },
  ];
  const students = [{ id: 'ST-1', grade: '1/ث - أ' } as StudentRecord];
  const gradebookRows: GradebookStudentRow[] = [
    { studentId: 'ST-1', prevWritten: 0, scores: { math: { written: 18, oral: 18 } }, history: {} },
  ];
  const evalItems: StaffEvalItem[] = [
    { id: 'E1', staffId: 'EMP-129', date: '2026-12-14', kind: 'supervision', title: 'زيارة صفية', evaluator: 'المشرف', score: 94 },
    { id: 'E2', staffId: 'EMP-129', date: '2026-12-01', kind: 'training', title: 'ورشة التعليم النشط', evaluator: 'الوزارة' },
  ];

  const teacherEval = buildStaffEvaluationSummary({
    member: TEACHER_FIXTURE,
    isTeacher: true,
    evalItems,
    assignments: [],
    students,
    subjects,
    gradebookRows,
  });
  assert.equal(teacherEval.studentAvgIndex, 90);
  assert.equal(teacherEval.supervisionVisits.length, 1);
  assert.equal(teacherEval.trainings.length, 1);

  const adminEval = buildStaffEvaluationSummary({
    member: ADMIN_FIXTURE,
    isTeacher: false,
    evalItems: [],
    assignments: [],
    students,
    subjects,
    gradebookRows,
  });
  assert.equal(adminEval.studentAvgIndex, null);
});

test('checkStaffClearanceReadiness enforces return of custody assets and settlement of financial debt before closing file', () => {
  const custody: StaffCustodyItem[] = [
    { id: 'C1', staffId: 'EMP-129', itemName: 'لابتوب HP', category: 'جهاز لوحي / لابتوب', serialOrCode: 'SN-10', deliveredDate: '2026-09-01', status: 'مسلمة للموظف' },
  ];
  const docs: StaffDocumentItem[] = [
    { id: 'D1', staffId: 'EMP-129', docType: 'هوية / جواز', title: 'البطاقة الشخصية', status: 'مكتمل', uploadedAt: '2026-09-01' },
  ];

  const blocked = checkStaffClearanceReadiness({
    custodyItems: custody,
    financeSummary: { outstandingAdvances: 15000, netDirection: 'alayh', netAbs: 15000 },
    documents: docs,
  });
  assert.equal(blocked.canClear, false);
  assert.equal(blocked.blockers.length, 2);

  const cleared = checkStaffClearanceReadiness({
    custodyItems: [{ ...custody[0], status: 'مسترجعة', returnedDate: '2026-12-17' }],
    financeSummary: { outstandingAdvances: 0, netDirection: 'lahu', netAbs: 50000 },
    documents: docs,
  });
  assert.equal(cleared.canClear, true);
  assert.equal(cleared.blockers.length, 0);
});
