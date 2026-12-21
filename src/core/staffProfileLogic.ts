import { calcGradebookResult } from './logic';
import type {
  GradebookStudentRow,
  StaffCustodyItem,
  StaffDocumentItem,
  StaffEvalItem,
  StaffFinancialLedgerItem,
  StaffLeaveRequest,
  StaffMember,
  StaffPastAssignment,
  StaffPayrollSlip,
  StudentRecord,
  SubjectRecord,
  TeacherAssignment,
  TeacherAttendanceStatus,
  TeacherDailyLog,
  TeacherPerformanceEval,
  TimetableSlot,
} from './types';

export function isStaffTeacher(
  member: Pick<StaffMember, 'id' | 'role' | 'maxLoad'>,
  assignments: TeacherAssignment[] = [],
  timetable: TimetableSlot[] = []
): boolean {
  const role = (member.role || '').trim();
  if (role === 'معلم' || role.includes('معلم') || role.includes('مدرس')) {
    return true;
  }
  if (member.maxLoad > 0) return true;
  if (assignments.some((a) => a.teacherId === member.id)) return true;
  if (timetable.some((slot) => slot.teacherId === member.id)) return true;
  return false;
}

export function getStaffStatusBadge(member: Pick<StaffMember, 'hrStatus' | 'active'>): {
  label: string;
  detail: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
} {
  if (member.hrStatus === 'منتهي الخدمة') {
    return { label: 'منتهي عقده / مستقيل', detail: 'ملف مجمد ومنتهي الخدمة', tone: 'danger' };
  }
  if (member.hrStatus === 'موقوف' || !member.active) {
    return { label: 'موقوف عن العمل', detail: 'إيقاف إداري أو تجميد مؤقت', tone: 'danger' };
  }
  if (member.hrStatus === 'مجاز') {
    return { label: 'في إجازة', detail: 'إجازة معتمدة حالياً', tone: 'warning' };
  }
  return { label: 'على رأس العمل', detail: 'منتظم بالدوام الرسمي', tone: 'success' };
}

export interface StaffScheduleSummary {
  isTeacher: boolean;
  currentAssignments: Array<{
    subject: string;
    section: string;
    hours: number;
    typeLabel: string;
  }>;
  pastAssignments: StaffPastAssignment[];
  scheduledSlots: TimetableSlot[];
  scheduledWeeklyHours: number;
  maxLoad: number;
  substituteCount: number;
  substitutePayMode: 'extra_pay' | 'within_load';
  substituteExtraRate: number;
  substituteBonusTotal: number;
}

export function buildStaffScheduleSummary(params: {
  member: StaffMember;
  assignments: TeacherAssignment[];
  timetable: TimetableSlot[];
  dailyLogs: TeacherDailyLog[];
  evalRec?: TeacherPerformanceEval;
  pastAssignments: StaffPastAssignment[];
}): StaffScheduleSummary {
  const { member, assignments, timetable, dailyLogs, evalRec, pastAssignments } = params;
  const isTeacher = isStaffTeacher(member, assignments, timetable);

  const memberAssignments = assignments.filter((a) => a.teacherId === member.id);
  const memberSlots = timetable.filter((t) => t.teacherId === member.id);

  // Merge assignments + live timetable slots if not duplicated
  const seenKeys = new Set<string>();
  const currentAssignments: StaffScheduleSummary['currentAssignments'] = [];

  for (const a of memberAssignments) {
    const key = `${a.subject}::${a.section}`;
    seenKeys.add(key);
    currentAssignments.push({
      subject: a.subject,
      section: a.section,
      hours: a.hours,
      typeLabel: a.type === 'primary' ? 'معلم أساسي' : a.type === 'substitute' ? 'معلم بديل' : 'معلم مساعد',
    });
  }

  // Group slots missing from formal assignments
  const slotGroups = new Map<string, { subject: string; section: string; count: number }>();
  for (const sl of memberSlots) {
    const key = `${sl.subject}::${sl.classCode}`;
    if (seenKeys.has(key)) continue;
    const prev = slotGroups.get(key) || { subject: sl.subject, section: sl.classCode, count: 0 };
    prev.count += 1;
    slotGroups.set(key, prev);
  }
  for (const g of slotGroups.values()) {
    currentAssignments.push({
      subject: g.subject,
      section: g.section,
      hours: g.count,
      typeLabel: 'مجدول أسبوعياً',
    });
  }

  const slotHours = memberSlots.length;
  const scheduledWeeklyHours = slotHours > 0 ? slotHours : member.load || 0;
  const maxLoad = member.maxLoad || 24;

  const logSubs = dailyLogs
    .filter((l) => l.teacherId === member.id)
    .reduce((sum, l) => sum + (l.substitutesCovered || 0), 0);
  const slotSubs = memberSlots.filter((sl) => sl.isSubstitute).length;
  const substituteCount = Math.max(evalRec?.substitutesCovered || 0, logSubs, slotSubs);

  const substitutePayMode = member.substitutePayMode || 'extra_pay';
  const substituteExtraRate = member.substituteExtraRate ?? 1500;
  const substituteBonusTotal = substitutePayMode === 'extra_pay' ? substituteCount * substituteExtraRate : 0;

  return {
    isTeacher,
    currentAssignments,
    pastAssignments,
    scheduledSlots: memberSlots,
    scheduledWeeklyHours,
    maxLoad,
    substituteCount,
    substitutePayMode,
    substituteExtraRate,
    substituteBonusTotal,
  };
}

export interface StaffAttendanceLogRow {
  date: string;
  status: TeacherAttendanceStatus;
  statusLabel: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
  arrivalTime: string;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  note: string;
}

export interface StaffLeaveBalanceItem {
  type: 'سنوية' | 'مرضية' | 'طارئة';
  entitled: number;
  used: number;
  remaining: number;
}

export interface StaffAttendanceAndLeavesSummary {
  presentDays: number;
  excusedAbsentDays: number;
  unexcusedAbsentDays: number;
  lateCount: number;
  totalLateMinutes: number;
  earlyLeaveCount: number;
  commitmentPct: number;
  rows: StaffAttendanceLogRow[];
  leaveBalances: StaffLeaveBalanceItem[];
  totalLeavesRemaining: number;
  leaveRequests: StaffLeaveRequest[];
}

const LOG_STATUS_META: Record<
  TeacherAttendanceStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'info' }
> = {
  present: { label: 'حاضر في الموعد', tone: 'success' },
  late: { label: 'تأخر صباحي', tone: 'warning' },
  excused: { label: 'غياب بعذر', tone: 'info' },
  absent: { label: 'غياب بدون عذر', tone: 'danger' },
  leave: { label: 'إجازة معتمدة', tone: 'info' },
};

const LEAVE_ENTITLEMENTS: Record<'سنوية' | 'مرضية' | 'طارئة', number> = {
  'سنوية': 21,
  'مرضية': 14,
  'طارئة': 5,
};

export function buildStaffAttendanceAndLeaves(params: {
  staffId: string;
  dailyLogs: TeacherDailyLog[];
  leaveRequests: StaffLeaveRequest[];
  monthFilter?: string;
}): StaffAttendanceAndLeavesSummary {
  const { staffId, dailyLogs, leaveRequests, monthFilter = 'all' } = params;
  const memberLogs = dailyLogs.filter((l) => l.teacherId === staffId);

  let presentDays = 0;
  let excusedAbsentDays = 0;
  let unexcusedAbsentDays = 0;
  let lateCount = 0;
  let totalLateMinutes = 0;
  let earlyLeaveCount = 0;

  const rows: StaffAttendanceLogRow[] = [];

  for (const log of memberLogs) {
    const [, month] = log.date.split('-');
    const note = log.note || '';
    const isEarlyLeave = note.includes('خروج مبكر') || note.includes('استئذان');
    const earlyMins = isEarlyLeave ? 25 : 0;

    if (log.status === 'present') {
      presentDays += 1;
    } else if (log.status === 'late') {
      presentDays += 1;
      lateCount += 1;
      totalLateMinutes += log.lateMinutes || 10;
    } else if (log.status === 'excused' || log.status === 'leave') {
      excusedAbsentDays += 1;
    } else if (log.status === 'absent') {
      unexcusedAbsentDays += 1;
    }
    if (isEarlyLeave) earlyLeaveCount += 1;

    if (monthFilter !== 'all' && month !== monthFilter) continue;

    const meta = LOG_STATUS_META[log.status];
    rows.push({
      date: log.date,
      status: log.status,
      statusLabel: meta.label,
      tone: meta.tone,
      arrivalTime: log.arrivalTime || '—',
      lateMinutes: log.lateMinutes || 0,
      earlyLeaveMinutes: earlyMins,
      note: log.note || '—',
    });
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));

  const totalWorkSignals = memberLogs.length;
  const commitmentPct =
    totalWorkSignals > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(((presentDays + excusedAbsentDays * 0.7 - lateCount * 0.15) / totalWorkSignals) * 100)
          )
        )
      : 98;

  const memberLeaves = leaveRequests
    .filter((lr) => lr.staffId === staffId)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));

  const leaveBalances: StaffLeaveBalanceItem[] = (['سنوية', 'مرضية', 'طارئة'] as const).map((type) => {
    const entitled = LEAVE_ENTITLEMENTS[type];
    const used = memberLeaves
      .filter((lr) => lr.leaveType === type && lr.status === 'معتمدة')
      .reduce((sum, lr) => sum + Math.max(0, lr.days), 0);
    return {
      type,
      entitled,
      used,
      remaining: Math.max(0, entitled - used),
    };
  });

  const totalLeavesRemaining = leaveBalances.reduce((s, b) => s + b.remaining, 0);

  return {
    presentDays,
    excusedAbsentDays,
    unexcusedAbsentDays,
    lateCount,
    totalLateMinutes,
    earlyLeaveCount,
    commitmentPct,
    rows,
    leaveBalances,
    totalLeavesRemaining,
    leaveRequests: memberLeaves,
  };
}

export interface StaffFinanceSummary {
  contractType: 'شهري ثابت' | 'بنظام الحصة' | 'موسمي';
  baseSalary: number;
  hourlyRate: number;
  transportAllowance: number;
  supervisionAllowance: number;
  classLeadershipAllowance: number;
  allowancesTotal: number;
  substituteExtraPay: number;
  grossMonthlyPackage: number;
  totalAdvancesDisbursed: number;
  totalRepayments: number;
  outstandingAdvances: number;
  totalBonuses: number;
  totalDeductions: number;
  unpaidPayrollTotal: number;
  netBalance: number; // + => له لدى المدرسة , - => عليه للمدرسة
  netDirection: 'lahu' | 'alayh' | 'balanced';
  netAbs: number;
  ledger: StaffFinancialLedgerItem[];
  slips: StaffPayrollSlip[];
}

export function buildStaffFinanceSummary(params: {
  member: StaffMember;
  ledger: StaffFinancialLedgerItem[];
  slips: StaffPayrollSlip[];
  substituteBonusTotal: number;
}): StaffFinanceSummary {
  const { member, ledger, slips, substituteBonusTotal } = params;
  const contractType = member.contractType || 'شهري ثابت';
  const baseSalary = member.salary ?? 85000;
  const hourlyRate = member.hourlyRate ?? 1500;
  const transportAllowance = member.allowances?.transport ?? 8000;
  const supervisionAllowance = member.allowances?.supervision ?? (member.role === 'معلم' ? 5000 : 12000);
  const classLeadershipAllowance = member.allowances?.classLeadership ?? (member.role === 'معلم' ? 5000 : 0);
  const allowancesTotal = transportAllowance + supervisionAllowance + classLeadershipAllowance;

  const grossMonthlyPackage = baseSalary + allowancesTotal + substituteBonusTotal;

  const memberLedger = ledger
    .filter((item) => item.staffId === member.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const memberSlips = slips
    .filter((sl) => sl.staffId === member.id)
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey));

  let totalAdvancesDisbursed = 0;
  let totalRepayments = 0;
  let totalBonuses = 0;
  let totalDeductions = 0;
  let accruedSalaryItems = 0;

  for (const item of memberLedger) {
    if (item.kind === 'advance') totalAdvancesDisbursed += item.amount;
    else if (item.kind === 'repayment') totalRepayments += item.amount;
    else if (item.kind === 'bonus') totalBonuses += item.amount;
    else if (item.kind === 'deduction') totalDeductions += item.amount;
    else if (item.kind === 'salary' && !item.settled) accruedSalaryItems += item.amount;
  }

  const outstandingAdvances = Math.max(0, totalAdvancesDisbursed - totalRepayments);
  const unpaidPayrollTotal = memberSlips
    .filter((s) => s.status === 'مستحق الصرف')
    .reduce((sum, s) => sum + s.netPay, 0);

  // If no unpaid slip exists yet, include accrued salary credit minus advances/deductions + bonuses
  const creditSide =
    (unpaidPayrollTotal > 0 ? unpaidPayrollTotal : accruedSalaryItems) + totalBonuses + substituteBonusTotal;
  const debitSide = outstandingAdvances + totalDeductions;
  const netBalance = creditSide - debitSide;

  return {
    contractType,
    baseSalary,
    hourlyRate,
    transportAllowance,
    supervisionAllowance,
    classLeadershipAllowance,
    allowancesTotal,
    substituteExtraPay: substituteBonusTotal,
    grossMonthlyPackage,
    totalAdvancesDisbursed,
    totalRepayments,
    outstandingAdvances,
    totalBonuses,
    totalDeductions,
    unpaidPayrollTotal,
    netBalance,
    netDirection: netBalance > 0 ? 'lahu' : netBalance < 0 ? 'alayh' : 'balanced',
    netAbs: Math.abs(netBalance),
    ledger: memberLedger,
    slips: memberSlips,
  };
}

export interface StaffEvaluationSummary {
  isTeacher: boolean;
  overallPct: number;
  studentAvgIndex: number | null;
  studentEvalSampleSize: number;
  supervisionVisits: StaffEvalItem[];
  adminEvaluations: StaffEvalItem[];
  trainings: StaffEvalItem[];
  appreciations: StaffEvalItem[];
  warnings: StaffEvalItem[];
}

export function buildStaffEvaluationSummary(params: {
  member: StaffMember;
  isTeacher: boolean;
  evalRec?: TeacherPerformanceEval;
  evalItems: StaffEvalItem[];
  assignments: TeacherAssignment[];
  students: StudentRecord[];
  subjects: SubjectRecord[];
  gradebookRows: GradebookStudentRow[];
}): StaffEvaluationSummary {
  const { member, isTeacher, evalRec, evalItems, assignments, students, subjects, gradebookRows } = params;
  const memberItems = evalItems
    .filter((e) => e.staffId === member.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const supervisionVisits = memberItems.filter((e) => e.kind === 'supervision');
  const adminEvaluations = memberItems.filter((e) => e.kind === 'admin_eval');
  const trainings = memberItems.filter((e) => e.kind === 'training');
  const appreciations = memberItems.filter((e) => e.kind === 'appreciation');
  const warnings = memberItems.filter((e) => e.kind === 'warning');

  let studentAvgIndex: number | null = null;
  let studentEvalSampleSize = 0;

  if (isTeacher) {
    const teacherSections = new Set(
      [
        ...(member.assignedClasses || []),
        ...assignments.filter((a) => a.teacherId === member.id).map((a) => a.section),
      ].filter(Boolean)
    );
    const matchingSubject = subjects.find(
      (sub) => sub.name === member.specialty || member.specialty.includes(sub.name) || sub.name.includes(member.specialty)
    );

    const studentScores: number[] = [];
    for (const row of gradebookRows) {
      const st = students.find((x) => x.id === row.studentId);
      if (!st) continue;
      if (teacherSections.size > 0 && !teacherSections.has(st.grade)) continue;
      if (matchingSubject && row.scores[matchingSubject.key]) {
        const res = calcGradebookResult(row.scores[matchingSubject.key], matchingSubject.cols, 'ceil');
        if (res.max > 0) studentScores.push(res.pct);
      } else {
        const firstSub = subjects[0];
        if (firstSub && row.scores[firstSub.key]) {
          const res = calcGradebookResult(row.scores[firstSub.key], firstSub.cols, 'ceil');
          if (res.max > 0) studentScores.push(res.pct);
        }
      }
    }

    if (studentScores.length > 0) {
      studentEvalSampleSize = studentScores.length;
      studentAvgIndex = Math.round(
        (studentScores.reduce((s, v) => s + v, 0) / studentScores.length) * 10
      ) / 10;
    }
  }

  let overallPct = 90;
  if (isTeacher && evalRec) {
    overallPct = Math.round((evalRec.prepScore + evalRec.deliveryScore + evalRec.commitmentScore) / 3);
  } else if (adminEvaluations.length > 0 && adminEvaluations[0].score !== undefined) {
    overallPct = adminEvaluations[0].score;
  } else if (supervisionVisits.length > 0 && supervisionVisits[0].score !== undefined) {
    overallPct = supervisionVisits[0].score;
  }

  return {
    isTeacher,
    overallPct,
    studentAvgIndex,
    studentEvalSampleSize,
    supervisionVisits,
    adminEvaluations,
    trainings,
    appreciations,
    warnings,
  };
}

export interface StaffClearanceCheckResult {
  canClear: boolean;
  unreturnedCustody: StaffCustodyItem[];
  outstandingAdvances: number;
  financialDebt: number;
  missingRequiredDocs: StaffDocumentItem[];
  blockers: string[];
}

export function checkStaffClearanceReadiness(params: {
  custodyItems: StaffCustodyItem[];
  financeSummary: Pick<StaffFinanceSummary, 'outstandingAdvances' | 'netDirection' | 'netAbs'>;
  documents: StaffDocumentItem[];
}): StaffClearanceCheckResult {
  const { custodyItems, financeSummary, documents } = params;
  const unreturnedCustody = custodyItems.filter((c) => c.status === 'مسلمة للموظف');
  const financialDebt = financeSummary.netDirection === 'alayh' ? financeSummary.netAbs : 0;
  const outstandingAdvances = financeSummary.outstandingAdvances;
  const missingRequiredDocs = documents.filter((d) => d.status === 'ناقص');

  const blockers: string[] = [];
  if (unreturnedCustody.length > 0) {
    blockers.push(
      `توجد ${unreturnedCustody.length} عُهد غير مسترجعة (${unreturnedCustody.map((c) => c.itemName).join('، ')})`
    );
  }
  if (outstandingAdvances > 0 || financialDebt > 0) {
    const owed = Math.max(outstandingAdvances, financialDebt);
    blockers.push(`يوجد رصيد سلف / التزامات مالية غير مسددة بقيمة ${owed.toLocaleString('en-US')} ر.ي`);
  }

  return {
    canClear: blockers.length === 0,
    unreturnedCustody,
    outstandingAdvances,
    financialDebt,
    missingRequiredDocs,
    blockers,
  };
}
