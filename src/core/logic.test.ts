import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRADEBOOK_SCHEMAS,
  calcAccountSummary,
  calcArchiveCompleteness,
  calcAttendanceStats,
  calcGradebookResult,
  collectMergedAttendanceForMonth,
  computeTieAwareRanks,
  detectAssignmentConflict,
  evaluateControlExam,
  findClassByCode,
  formatAutoSectionCode,
  formatBranchLabel,
  getDefaultGradeLabel,
  getLevelsForStage,
  getNextAvailableSectionLetter,
  getSubjectsForGrade,
  isArchiveDocRequired,
  normalizeArabic,
  toEnglishDigits,
  validateEtlRow,
  validateNewClassInput,
  validateNewStaffInput,
  validateNewSubjectInput,
} from './logic';

test('explicit accounting direction (له / عليه) never leaks negative balance and ignores voided entries', () => {
  const alayh = calcAccountSummary([
    { id: '1', date: '2026-09-01', desc: 'رسوم', debit: 10000, credit: 0, type: 'fee', voided: false },
    { id: '2', date: '2026-09-10', desc: 'قبض', debit: 0, credit: 6500, type: 'payment', voided: false },
    { id: '3', date: '2026-09-11', desc: 'قبض ملغى', debit: 0, credit: 3500, type: 'payment', voided: true },
  ]);
  assert.equal(alayh.dir, 'alayh');
  assert.equal(alayh.absBal, 3500);

  const lahu = calcAccountSummary([
    { id: '1', date: '2026-09-01', desc: 'رسوم', debit: 10000, credit: 0, type: 'fee', voided: false },
    { id: '2', date: '2026-09-02', desc: 'إعفاء', debit: 0, credit: 2000, type: 'waiver', voided: false },
    { id: '3', date: '2026-09-05', desc: 'قبض', debit: 0, credit: 10000, type: 'payment', voided: false },
  ]);
  assert.equal(lahu.dir, 'lahu');
  assert.equal(lahu.absBal, 2000);
  assert.equal(lahu.waivers, 2000);
});

test('gradebook calculation handles غ=0, م=exempt denominator, ع=makeup, and rounding', () => {
  const mathCols = GRADEBOOK_SCHEMAS.math.cols;
  const exemptRes = calcGradebookResult(
    { written: 19.5, oral: 10, homework: 'م', discipline: 5 },
    mathCols,
    'ceil'
  );
  assert.equal(exemptRes.max, 35);
  assert.equal(exemptRes.earned, 35);
  assert.equal(exemptRes.pct, 100);

  const makeupRes = calcGradebookResult(
    { written: 'ع', oral: 8, homework: 5, discipline: 4 },
    mathCols,
    'exact'
  );
  assert.equal(makeupRes.hasMakeup, true);
  assert.equal(makeupRes.isAtRisk, false);

  const riskRes = calcGradebookResult(
    { written: 'غ', oral: 5, homework: 2, discipline: 3 },
    mathCols,
    'ceil'
  );
  assert.equal(riskRes.earned, 10);
  assert.equal(riskRes.isAtRisk, true);
});

test('control exam enforces 30% minimum paper score (18/60), borderline 48-49, and tie-aware ranking', () => {
  const failMin = evaluateControlExam(35, 16);
  assert.equal(failMin.tone, 'danger');
  assert.match(failMin.status, /30%/);

  const borderline = evaluateControlExam(30, 19);
  assert.equal(borderline.total, 49);
  assert.equal(borderline.isBorderline, true);

  const ranked = computeTieAwareRanks([
    { id: 'a', numericTotal: 93 },
    { id: 'b', numericTotal: 93 },
    { id: 'c', numericTotal: 80 },
    { id: 'd', numericTotal: -1 },
  ]);
  assert.equal(ranked[0].rankLabel, '#1');
  assert.equal(ranked[1].rankLabel, '#1 (مكرر)');
  assert.equal(ranked[2].rankLabel, '#3');
  assert.equal(ranked[3].rankLabel, '—');
});

test('attendance calculation tracks consecutive absences and isolates excluded days', () => {
  const stats = calcAttendanceStats(
    { enrolledDay: 1, excludedDay: null },
    { 7: 'A', 8: 'A', 9: 'A', 14: 'A', 15: 'A', 16: 'A' },
    16,
    14
  );
  assert.equal(stats.maxConsecA, 3);
  assert.equal(stats.examAbsent, true);

  const excludedStats = calcAttendanceStats(
    { enrolledDay: 1, excludedDay: 10 },
    { 1: 'P', 10: 'A', 13: 'A', 14: 'A' },
    16,
    14
  );
  assert.equal(excludedStats.A, 0);
});

test('archive dynamic eligibility disables sh1-sh6 for grade 1 and requires transfer only for وافد', () => {
  assert.equal(isArchiveDocRequired({ gradeNum: 1, status: 'مستجد' }, 'sh1'), false);
  assert.equal(isArchiveDocRequired({ gradeNum: 1, status: 'مستجد' }, 'transfer'), false);
  assert.equal(isArchiveDocRequired({ gradeNum: 5, status: 'وافد' }, 'transfer'), true);
  assert.equal(isArchiveDocRequired({ gradeNum: 5, status: 'وافد' }, 'sh4'), true);
  assert.equal(isArchiveDocRequired({ gradeNum: 5, status: 'وافد' }, 'sh5'), false);

  const comp = calcArchiveCompleteness(
    { gradeNum: 1, status: 'مستجد' },
    {
      folder: { st: 'ok', copy: 'أصل', verified: true, scan: null },
      birth: { st: 'ok', copy: 'أصل', verified: true, scan: null },
      health: { st: 'missing', copy: 'صورة عادية', verified: false, scan: null },
    }
  );
  assert.equal(comp.required, 3);
  assert.equal(comp.complete, 2);
  assert.equal(comp.pct, 67);
});

test('ETL Arabic normalization, Hindi digit conversion, and row validation', () => {
  assert.equal(normalizeArabic('أحمد  إبراهيم ةى'), 'احمد ابراهيم هي');
  assert.equal(toEnglishDigits('١٨'), '18');

  const dirty = validateEtlRow({
    id: 1,
    rawName: 'سالم',
    matchStatus: 'matched',
    matchedStudentId: 'ST-1',
    score: '١٨',
    absent: '٢',
    books: 'لم يسلم',
    missingAction: 'pending',
  });
  assert.equal(dirty.isReady, false);
  assert.equal(dirty.errors.length, 3);

  const clean = validateEtlRow({
    id: 1,
    rawName: 'سالم',
    matchStatus: 'matched',
    matchedStudentId: 'ST-1',
    score: '18',
    absent: '2',
    books: 'false',
    missingAction: 'pending',
  });
  assert.equal(clean.isReady, true);
});

test('teacher assignment conflict detection permits substitute/assistant while blocking duplicate primary', () => {
  const existing = [
    { teacherId: 'T1', teacherName: 'أ. فهد', subject: 'رياضيات', section: '1/ث - أ', hours: 5, type: 'primary' as const },
  ];
  assert.ok(detectAssignmentConflict(existing, 'رياضيات', '1/ث - أ', 'primary'));
  assert.equal(detectAssignmentConflict(existing, 'رياضيات', '1/ث - أ', 'substitute'), undefined);
  assert.equal(detectAssignmentConflict(existing, 'رياضيات', '1/ث - أ', 'assistant'), undefined);
});

test('academic grade/class validation enforces 1-6/7-9/10-12 stage ranges, auto-labels, section letters, 3-way branch, and edit exclusion', () => {
  assert.deepEqual(getLevelsForStage('أساسي'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(getLevelsForStage('إعدادي'), [7, 8, 9]);
  assert.deepEqual(getLevelsForStage('ثانوي'), [10, 11, 12]);
  assert.equal(getDefaultGradeLabel(1), 'الصف الأول أساسي');
  assert.equal(getDefaultGradeLabel(7), 'الصف السابع');
  assert.equal(getDefaultGradeLabel(12), 'الصف الثالث ثانوي');
  assert.equal(formatBranchLabel('both'), 'فرع البنين والبنات معاً');

  const existing = [
    { id: 'CLS-1', code: '2/أ', label: 'الصف الثاني أساسي (2/أ)', stage: 'أساسي' as const, gradeNum: 2, branch: 'boys' as const, capacity: 35 },
  ];

  assert.equal(getNextAvailableSectionLetter(2, existing), 'ب');
  assert.equal(formatAutoSectionCode(2, 'ب'), '2/ب');
  assert.equal(getNextAvailableSectionLetter(2, existing, 'CLS-1'), 'أ');

  const emptyRes = validateNewClassInput({ code: '   ', stage: 'ثانوي', gradeNum: 10, branch: 'boys', capacity: 30 }, existing);
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.error);

  const mismatchedStage = validateNewClassInput({ code: '12/أ', stage: 'أساسي', gradeNum: 12, branch: 'boys', capacity: 30 }, existing);
  assert.equal(mismatchedStage.valid, false);

  const dupRes = validateNewClassInput({ code: '2/أ', stage: 'أساسي', gradeNum: 2, branch: 'boys', capacity: 35 }, existing);
  assert.equal(dupRes.valid, false);

  // Editing same class keeps its own code allowed
  const editSame = validateNewClassInput(
    { code: '2/أ', label: 'الصف الثاني أساسي', stage: 'أساسي', gradeNum: 2, branch: 'both', capacity: 38, location: 'الدور الأول - قاعة 101' },
    existing,
    'CLS-1'
  );
  assert.equal(editSame.valid, true);
  assert.equal(editSame.normalizedLocation, 'الدور الأول - قاعة 101');

  const validRes = validateNewClassInput(
    { code: '12/أ', label: 'الصف الثالث ثانوي', stage: 'ثانوي', gradeNum: 12, branch: 'both', capacity: 32, location: 'مبنى المشترك' },
    existing
  );
  assert.equal(validRes.valid, true);
  assert.equal(validRes.normalizedCode, '12/أ');
  assert.equal(validRes.resolvedLabel, 'الصف الثالث ثانوي (12/أ)');

  assert.ok(findClassByCode(existing, '2/أ'));
  assert.equal(findClassByCode(existing, 'غير موجود'), undefined);
});

test('new teacher/staff validation enforces role, address, phone, optional salary/empCode/email, and backup subjects', () => {
  const existing = [{ id: 'EMP-129', name: 'أ. فهد الدوسري' }];

  const emptyName = validateNewStaffInput(
    { name: '   ', specialty: 'رياضيات', role: 'معلم', address: 'ذمار', phone: '777123456', maxLoad: 24 },
    existing
  );
  assert.equal(emptyName.valid, false);

  const emptySpec = validateNewStaffInput(
    { name: 'أ. محمد علي', specialty: '', role: 'معلم', address: 'ذمار', phone: '777123456', maxLoad: 24 },
    existing
  );
  assert.equal(emptySpec.valid, false);

  const dupName = validateNewStaffInput(
    { name: 'ا. فهد الدوسري', specialty: 'رياضيات', role: 'معلم', address: 'ذمار', phone: '777123456', maxLoad: 24 },
    existing
  );
  assert.equal(dupName.valid, false);

  const dupEmpCode = validateNewStaffInput(
    { name: 'أ. صالح ناصر', specialty: 'كيمياء', role: 'معلم', employeeCode: 'EMP-129', address: 'ذمار', phone: '777123456', maxLoad: 20 },
    existing
  );
  assert.equal(dupEmpCode.valid, false);

  const badEmail = validateNewStaffInput(
    { name: 'أ. صالح ناصر', specialty: 'كيمياء', role: 'معلم', address: 'ذمار', phone: '777123456', email: 'not-an-email', maxLoad: 20 },
    existing
  );
  assert.equal(badEmail.valid, false);

  const missingAddr = validateNewStaffInput(
    { name: 'أ. صالح ناصر', specialty: 'كيمياء', role: 'وكيل', address: '   ', phone: '777123456', maxLoad: 0 },
    existing
  );
  assert.equal(missingAddr.valid, false);

  const badLoad = validateNewStaffInput(
    { name: 'أ. طارق السبيعي', specialty: 'كيمياء', role: 'معلم', address: 'ذمار', phone: '777123456', maxLoad: 0 },
    existing
  );
  assert.equal(badLoad.valid, false);

  const classesFixture = [
    { code: '1/ث - أ', stage: 'ثانوي' as const },
    { code: '2/ث - أ', stage: 'ثانوي' as const },
    { code: '1/ب - أ', stage: 'أساسي' as const },
  ];

  const validTeacher = validateNewStaffInput(
    {
      name: 'أ. عبد الرحمن السعيد',
      specialty: 'كيمياء',
      role: 'معلم',
      employeeCode: 'EMP-555',
      salary: 95000,
      backupSubjects: ['الفيزياء', 'الرياضيات', 'الفيزياء'],
      address: 'ذمار - عتمة - القرية العليا',
      phone: '٧٧١٢٣٤٥٦٧',
      email: 'abdulrahman@school.edu',
      notes: 'بكالوريوس علوم',
      classCodes: ['1/ث - أ', '2/ث - أ'],
      maxLoad: 20,
    },
    existing,
    classesFixture
  );
  assert.equal(validTeacher.valid, true);
  assert.equal(validTeacher.normalizedName, 'أ. عبد الرحمن السعيد');
  assert.equal(validTeacher.normalizedEmployeeCode, 'EMP-555');
  assert.equal(validTeacher.normalizedSalary, 95000);
  assert.equal(validTeacher.normalizedPhone, '771234567');
  assert.deepEqual(validTeacher.backupSubjects, ['الفيزياء', 'الرياضيات']);
  assert.equal(validTeacher.maxLoad, 20);
  assert.deepEqual(validTeacher.selectedClasses, ['1/ث - أ', '2/ث - أ']);
  assert.equal(validTeacher.resolvedScope, 'ثانوي · 1/ث - أ، 2/ث - أ');

  const validCustomRole = validateNewStaffInput(
    {
      name: 'أ. سالم الحربي',
      specialty: 'شؤون إدارية',
      role: 'وكيل',
      address: 'ذمار - المدينة',
      phone: '777888999',
      classCodes: ['1/ث - أ', '2/ث - أ', '1/ب - أ'],
      maxLoad: 0,
    },
    existing,
    classesFixture
  );
  assert.equal(validCustomRole.valid, true);
  assert.equal(validCustomRole.normalizedRole, 'وكيل');
  assert.equal(validCustomRole.normalizedSalary, undefined);
  assert.equal(validCustomRole.normalizedEmail, undefined);
  assert.equal(validCustomRole.resolvedScope, 'جميع الصفوف والشعب (3)');
});

test('academic subject validation rejects empty, duplicate, missing grades, and invalid grade sums, and filters by grade', () => {
  const existing = [
    {
      key: 'math',
      name: 'الرياضيات',
      weeklyHours: 5,
      gradeCodes: ['2/ث - أ', '1/ث - أ'],
      cols: [{ key: 'written', label: 'تحريري', max: 20, bulk: false }],
      hasTextbook: true,
    },
  ];

  const emptyName = validateNewSubjectInput(
    { name: '  ', weeklyHours: 4, writtenMax: 20, oralMax: 10, homeworkMax: 5, disciplineMax: 5, gradeCodes: ['2/ث - أ'], hasTextbook: true },
    existing
  );
  assert.equal(emptyName.valid, false);

  const dupName = validateNewSubjectInput(
    { name: 'الرياضيات', weeklyHours: 4, writtenMax: 20, oralMax: 10, homeworkMax: 5, disciplineMax: 5, gradeCodes: ['2/ث - أ'], hasTextbook: true },
    existing
  );
  assert.equal(dupName.valid, false);

  const noGrades = validateNewSubjectInput(
    { name: 'الأحياء', weeklyHours: 4, writtenMax: 20, oralMax: 10, homeworkMax: 5, disciplineMax: 5, gradeCodes: [], hasTextbook: true },
    existing
  );
  assert.equal(noGrades.valid, false);

  const validSub = validateNewSubjectInput(
    { name: 'الأحياء', weeklyHours: 3, writtenMax: 20, oralMax: 10, homeworkMax: 5, disciplineMax: 5, gradeCodes: ['2/ث - أ', '1/ث - ب'], hasTextbook: true },
    existing
  );
  assert.equal(validSub.valid, true);
  assert.equal(validSub.cols.length, 4);
  assert.equal(validSub.weeklyHours, 3);

  const filtered = getSubjectsForGrade(existing, '1/ث - أ');
  assert.equal(filtered.length, 1);
  assert.equal(getSubjectsForGrade(existing, '3/ث - بنات').length, 0);
});

import {
  buildControlRosterGroups,
  extractSectionLetter,
  getAvailableSectionLetters,
  type ControlRosterItem,
} from './logic';

test('mid-year pass/fail roster filters by result, gender separation, and section letter أ/ب', () => {
  assert.equal(extractSectionLetter('2/ث - أ'), 'أ');
  assert.equal(extractSectionLetter('2/ث - ب'), 'ب');
  assert.equal(extractSectionLetter('3/ث - بنات'), 'بنات');

  const letters = getAvailableSectionLetters([
    { code: '2/ث - أ' },
    { code: '2/ث - ب' },
    { code: '1/ث - أ' },
    { code: '3/ث - بنات' },
  ]);
  assert.deepEqual(letters, ['أ', 'ب']);

  const makeRow = (
    id: string,
    name: string,
    gender: 'ذكر' | 'أنثى',
    grade: string,
    total: number,
    passed: boolean
  ): ControlRosterItem => ({
    student: {
      id,
      name,
      gender,
      dob: '2010-01-01',
      gradeNum: 5,
      grade,
      branch: gender === 'ذكر' ? 'boys' : 'girls',
      status: 'مستجد',
      guardianName: 'ولي الأمر',
      guardianPhone: '0500000000',
      medical: '',
      seat: 1001,
      secret: '1111',
      revealedSecret: false,
      enrolledDay: 1,
      excludedDay: null,
      archiveLocation: '',
      archiveDeadline: null,
      archiveOverdue: false,
    },
    coursework: 35,
    finalScore: passed ? 50 : 14,
    total,
    status: passed ? 'ناجح' : 'مُكمل / دور ثاني',
    tone: passed ? 'success' : 'danger',
    numericTotal: total,
    isIsolated: false,
    passed,
  });

  const rows: ControlRosterItem[] = [
    makeRow('1', 'طالب أ1', 'ذكر', '2/ث - أ', 85, true),
    makeRow('2', 'طالب أ2', 'ذكر', '2/ث - أ', 42, false),
    makeRow('3', 'طالب ب1', 'ذكر', '2/ث - ب', 78, true),
    makeRow('4', 'طالبة 1', 'أنثى', '3/ث - بنات', 90, true),
    makeRow('5', 'طالبة 2', 'أنثى', '3/ث - بنات', 38, false),
  ];

  // Boys only, grouped by section
  const boysSplit = buildControlRosterGroups(rows, {
    sectionMode: 'all',
    genderMode: 'boys',
    resultFilter: 'all',
    groupBySection: true,
  });
  assert.equal(boysSplit.length, 2);
  assert.equal(boysSplit[0].sectionCode, '2/ث - أ');
  assert.equal(boysSplit[0].passCount, 1);
  assert.equal(boysSplit[0].failCount, 1);
  assert.equal(boysSplit[1].sectionCode, '2/ث - ب');

  // Section letter ب only
  const secB = buildControlRosterGroups(rows, {
    sectionMode: 'letter',
    sectionLetter: 'ب',
    genderMode: 'all',
    resultFilter: 'all',
    groupBySection: true,
  });
  assert.equal(secB.length, 1);
  assert.equal(secB[0].items[0].student.id, '3');

  // Split boys & girls separately, only failing students
  const failingSplit = buildControlRosterGroups(rows, {
    sectionMode: 'all',
    genderMode: 'split',
    resultFilter: 'fail',
    groupBySection: true,
  });
  assert.equal(failingSplit.length, 2);
  assert.equal(failingSplit[0].genderLabel, 'الذكور (بنين)');
  assert.equal(failingSplit[0].items.length, 1);
  assert.equal(failingSplit[1].genderLabel, 'الإناث (بنات)');
  assert.equal(failingSplit[1].items.length, 1);
});

import { getAllowedRegistrationStatuses, validateNewStudentInput } from './logic';

test('new student registration enforces grade-specific statuses, wafid transfer/repeater, split address, guardian job/relation, and date', () => {
  assert.deepEqual(getAllowedRegistrationStatuses(1), ['مستجد']);
  assert.deepEqual(getAllowedRegistrationStatuses(2), ['وافد']);
  assert.deepEqual(getAllowedRegistrationStatuses(10), ['وافد']);

  const baseAddress = {
    governorate: 'ذمار',
    district: 'عتمة',
    uzlah: 'بني بحر',
    village: 'القرية العليا',
  };

  // Grade 1 cannot register as وافد
  const wafidGrade1 = validateNewStudentInput(
    {
      name: 'يوسف سالم أحمد علي',
      dob: '2020-04-01',
      grade: '1/أ',
      gradeNum: 1,
      status: 'وافد',
      previousSchool: 'مدرسة الفجر',
      address: baseAddress,
      guardianJob: 'معلم',
      guardianRelation: 'الأب',
      enrolledDate: '2026-12-17',
    },
    []
  );
  assert.equal(wafidGrade1.valid, false);

  // Grade 5 cannot register as مستجد, معيد, منقول, or مستبعد
  for (const forbidden of ['مستجد', 'معيد', 'منقول', 'مستبعد'] as const) {
    const res = validateNewStudentInput(
      {
        name: 'خالد ناصر محمد علي',
        dob: '2015-03-10',
        grade: '5/أ',
        gradeNum: 5,
        status: forbidden,
        address: baseAddress,
        guardianJob: 'تاجر',
        guardianRelation: 'الأب',
        enrolledDate: '2026-12-17',
      },
      []
    );
    assert.equal(res.valid, false);
  }

  // Missing previous school for وافد
  const missingSchool = validateNewStudentInput(
    {
      name: 'خالد ناصر محمد علي',
      dob: '2015-03-10',
      grade: '5/أ',
      gradeNum: 5,
      status: 'وافد',
      previousSchool: '   ',
      hasAllPreviousCerts: true,
      address: baseAddress,
      guardianJob: 'تاجر',
      guardianRelation: 'الأب',
      enrolledDate: '2026-12-17',
    },
    []
  );
  assert.equal(missingSchool.valid, false);

  // Missing split address part (uzlah empty)
  const missingAddress = validateNewStudentInput(
    {
      name: 'خالد ناصر محمد علي',
      dob: '2015-03-10',
      grade: '1/أ',
      gradeNum: 1,
      status: 'مستجد',
      address: { ...baseAddress, uzlah: '' },
      guardianJob: 'تاجر',
      guardianRelation: 'الأب',
      enrolledDate: '2026-12-17',
    },
    []
  );
  assert.equal(missingAddress.valid, false);

  // Valid وافد + راسب (transferred repeater)
  const validWafidRepeater = validateNewStudentInput(
    {
      name: 'مروان يحيى عبد الله صالح',
      dob: '2014-08-15',
      grade: '6/أ',
      gradeNum: 6,
      status: 'وافد',
      previousSchool: 'مدرسة النجاح الأساسية',
      hasAllPreviousCerts: true,
      isTransferredRepeater: true,
      address: baseAddress,
      guardianName: 'يحيى عبد الله صالح',
      guardianJob: 'مهندس',
      guardianRelation: 'الأب',
      enrolledDate: '2026-12-17',
    },
    []
  );
  assert.equal(validWafidRepeater.valid, true);
  assert.equal(validWafidRepeater.isTransferredRepeater, true);
  assert.equal(validWafidRepeater.hasAllPreviousCerts, true);
  assert.equal(validWafidRepeater.normalizedPreviousSchool, 'مدرسة النجاح الأساسية');
  assert.equal(isArchiveDocRequired({ gradeNum: 6, status: 'وافد', isTransferredRepeater: true }, 'transfer'), true);
});

import {
  autoArrangeClassTimetable,
  buildDailyBellSchedule,
  calcTeacherPerformanceSummary,
  computeCalendarSummary,
  detectTimetableConflict,
  getWorkDaysFromCalendar,
  isDateHolidayOrWeekend,
  validateCalendarRange,
  validateHolidayInput,
} from './logic';

test('school calendar, holiday range, and period bell schedule calculate working days and exact timestamps', () => {
  const calendar = {
    academicYearLabel: '2026 - 2027',
    startDate: '2026-12-01',
    endDate: '2026-12-10',
    weekendDays: [5, 6],
    holidays: [
      { id: 'H1', title: 'عطلة رسمية', startDate: '2026-12-07', endDate: '2026-12-08', type: 'عطلة رسمية' as const },
    ],
  };

  assert.equal(validateCalendarRange('2026-12-10', '2026-12-01', [5, 6]).valid, false);
  assert.equal(validateCalendarRange('2026-12-01', '2026-12-10', [0, 1, 2, 3, 4, 5, 6]).valid, false);
  assert.equal(validateHolidayInput({ title: '', startDate: '2026-12-07', endDate: '2026-12-07', type: 'عطلة رسمية' }, []).valid, false);

  assert.equal(isDateHolidayOrWeekend('2026-12-04', calendar).kind, 'weekend');
  assert.equal(isDateHolidayOrWeekend('2026-12-07', calendar).kind, 'holiday');
  assert.equal(isDateHolidayOrWeekend('2026-11-30', calendar).kind, 'outside');
  assert.equal(isDateHolidayOrWeekend('2026-12-09', calendar).isOff, false);

  const sum = computeCalendarSummary(calendar);
  assert.equal(sum.totalDays, 10);
  assert.equal(sum.weekendCount, 2);
  assert.equal(sum.holidayCount, 2);
  assert.equal(sum.workingDaysCount, 6);

  assert.deepEqual(getWorkDaysFromCalendar(calendar), [0, 1, 2, 3, 4]);

  const bells = buildDailyBellSchedule({
    firstAssemblyTime: '07:30',
    periodsPerDay: 4,
    defaultDurationMin: 45,
    customDurations: { 1: 40 },
    breakAfterPeriod: 2,
    breakDurationMin: 20,
    lateGraceMin: 10,
  });
  assert.equal(bells.length, 5);
  assert.equal(bells[0].startTime, '07:30');
  assert.equal(bells[0].endTime, '08:10');
  assert.equal(bells[1].startTime, '08:10');
  assert.equal(bells[1].endTime, '08:55');
  assert.equal(bells[2].kind, 'break');
  assert.equal(bells[2].startTime, '08:55');
  assert.equal(bells[2].endTime, '09:15');
  assert.equal(bells[3].startTime, '09:15');
});

test('weekly timetable detects teacher double-booking, auto-arranges conflict-free lessons, and evaluates teacher performance', () => {
  const existingSlots = [
    { classCode: '1/ث - أ', dayIndex: 0, period: 1, subject: 'الرياضيات', teacherId: 'T1', teacherName: 'أ. فهد' },
  ];

  const conflict = detectTimetableConflict(existingSlots, 'T1', 0, 1, '2/ث - أ');
  assert.equal(conflict?.classCode, '1/ث - أ');
  assert.equal(detectTimetableConflict(existingSlots, 'T1', 0, 2, '2/ث - أ'), undefined);

  const staff = [
    {
      id: 'T1',
      name: 'أ. فهد',
      specialty: 'الرياضيات',
      role: 'معلم',
      scope: 'الكل',
      hrStatus: 'على رأس العمل' as const,
      active: true,
      delegation: null,
      load: 5,
      maxLoad: 24,
      sessions: [],
    },
  ];
  const gradeSubjects = [
    { key: 'math', name: 'الرياضيات', weeklyHours: 3, gradeCodes: ['2/ث - أ'], cols: [], hasTextbook: true },
  ];

  const arranged = autoArrangeClassTimetable({
    classCode: '2/ث - أ',
    workDays: [0, 1],
    periodsPerDay: 2,
    gradeSubjects,
    assignments: [{ teacherId: 'T1', teacherName: 'أ. فهد', subject: 'الرياضيات', section: '2/ث - أ', hours: 3, type: 'primary' }],
    staff,
    otherClassSlots: existingSlots,
  });
  assert.equal(arranged.slots.length, 3);
  assert.equal(arranged.slots.some((s) => s.dayIndex === 0 && s.period === 1), false);

  const perf = calcTeacherPerformanceSummary(
    staff[0],
    { teacherId: 'T1', prepScore: 90, deliveryScore: 90, commitmentScore: 90, substitutesCovered: 2, lastEvaluated: '2026-12-16', supervisorNote: '' },
    [
      { date: '2026-12-15', teacherId: 'T1', status: 'present' },
      { date: '2026-12-16', teacherId: 'T1', status: 'late', lateMinutes: 12 },
    ],
    10
  );
  assert.equal(perf.presentDays, 1);
  assert.equal(perf.lateDays, 1);
  assert.equal(perf.totalLateMins, 12);
  assert.equal(perf.scheduledPeriodsCount, 10);
  assert.equal(perf.substitutesCovered, 2);
  assert.ok(perf.overallScore >= 85 && perf.overallScore <= 95);
});

test('collectMergedAttendanceForMonth supports any YYYY-MM month and gives datedAttendance precedence over legacy December records', () => {
  const legacy = { 1: 'P' as const, 5: 'A' as const, 10: 'L' as const };
  const dated = {
    '2026-12-05': { 'ST-1': 'P' as const },
    '2026-12-12': { 'ST-1': 'E' as const },
    '2027-01-03': { 'ST-1': 'A' as const },
    '2027-01-15': { 'ST-1': 'P' as const, 'ST-2': 'L' as const },
  };

  // December merges legacy with dated overrides
  const dec = collectMergedAttendanceForMonth('ST-1', legacy, dated, '2026-12-18');
  assert.deepEqual(dec, { 1: 'P', 5: 'P', 10: 'L', 12: 'E' });

  // Non-December month ignores legacy December records and reads datedAttendance only
  const jan = collectMergedAttendanceForMonth('ST-1', legacy, dated, '2027-01-15');
  assert.deepEqual(jan, { 3: 'A', 15: 'P' });

  // Different student only sees their own entries
  const janOther = collectMergedAttendanceForMonth('ST-2', legacy, dated, '2027-01-20');
  assert.deepEqual(janOther, { 15: 'L' });
});

