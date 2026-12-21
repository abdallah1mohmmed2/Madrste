import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStudentAcademicTimeline,
  buildStudentAttendanceSummary,
  buildStudentFinancialBreakdown,
  buildStudentProfileDocuments,
  findStudentSiblings,
  getBehaviorSummary,
  getStudentProfileStatusBadge,
} from './studentProfileLogic';
import type {
  AcademicYearRecord,
  GradeClassRecord,
  StudentBehaviorRecord,
  StudentRecord,
  SubjectRecord,
} from './types';

const SAMPLE_STUDENTS: StudentRecord[] = [
  {
    id: 'ST-1',
    name: 'عمر طارق الحربي',
    gender: 'ذكر',
    dob: '2010-04-12',
    gradeNum: 11,
    grade: '2/ث - أ',
    branch: 'boys',
    status: 'مستجد',
    guardianName: 'طارق الحربي',
    guardianPhone: '0551234987',
    medical: '',
    seat: 1001,
    secret: '6104',
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: 'خزانة B',
    archiveDeadline: null,
    archiveOverdue: false,
  },
  {
    id: 'ST-2',
    name: 'أحمد طارق الحربي',
    gender: 'ذكر',
    dob: '2012-06-18',
    gradeNum: 10,
    grade: '1/ث - أ',
    branch: 'boys',
    status: 'وافد',
    isTransferredRepeater: true,
    guardianName: 'طارق الحربي',
    guardianPhone: '0551234987',
    medical: '',
    seat: 1002,
    secret: '2950',
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: 'خزانة B',
    archiveDeadline: null,
    archiveOverdue: false,
  },
  {
    id: 'ST-3',
    name: 'خالد سعد الدوسري',
    gender: 'ذكر',
    dob: '2009-11-30',
    gradeNum: 12,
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
    archiveLocation: 'الأرشيف',
    archiveDeadline: null,
    archiveOverdue: false,
  },
];

test('getStudentProfileStatusBadge maps statuses to semantic profile labels', () => {
  assert.equal(getStudentProfileStatusBadge(SAMPLE_STUDENTS[0]).label, 'منتظم');
  assert.equal(getStudentProfileStatusBadge(SAMPLE_STUDENTS[0]).tone, 'success');
  assert.equal(getStudentProfileStatusBadge(SAMPLE_STUDENTS[1]).detail, 'وافد معيد');
  assert.equal(getStudentProfileStatusBadge(SAMPLE_STUDENTS[2]).label, 'منقول');
  assert.equal(getStudentProfileStatusBadge(SAMPLE_STUDENTS[2]).tone, 'warning');
  assert.equal(getStudentProfileStatusBadge({ status: 'مستبعد' }).label, 'منقطع / مستبعد');
  assert.equal(getStudentProfileStatusBadge({ status: 'مستبعد' }).tone, 'danger');
});

test('findStudentSiblings finds siblings sharing guardianPhone excluding target student', () => {
  const sibs = findStudentSiblings(SAMPLE_STUDENTS, SAMPLE_STUDENTS[0]);
  assert.equal(sibs.length, 1);
  assert.equal(sibs[0].id, 'ST-2');
  assert.equal(findStudentSiblings(SAMPLE_STUDENTS, SAMPLE_STUDENTS[2]).length, 0);
});

test('buildStudentAttendanceSummary merges legacy records, dated overrides, and filters by month/year', () => {
  const summaryAll = buildStudentAttendanceSummary({
    student: SAMPLE_STUDENTS[0],
    attendanceMap: {
      'ST-1': {
        records: { 1: 'P', 2: 'A', 3: 'E', 6: 'L' },
        notes: { 6: 'استئذان وخروج مبكر لظرف عائلي' },
      },
    },
    datedAttendance: {
      '2026-12-02': { 'ST-1': 'E' },
      '2027-01-05': { 'ST-1': 'P' },
    },
    datedNotes: {
      '2026-12-02': { 'ST-1': 'عذر طبي' },
    },
  });

  assert.equal(summaryAll.presentDays, 2);
  assert.equal(summaryAll.excusedDays, 2);
  assert.equal(summaryAll.unexcusedAbsentDays, 0);
  assert.equal(summaryAll.lateDays, 1);
  assert.equal(summaryAll.earlyLeaveCount, 1);
  assert.equal(summaryAll.attendancePct, 100);

  const summaryJan = buildStudentAttendanceSummary({
    student: SAMPLE_STUDENTS[0],
    attendanceMap: { 'ST-1': { records: { 1: 'P' }, notes: {} } },
    datedAttendance: { '2027-01-05': { 'ST-1': 'P' } },
    datedNotes: {},
    yearFilter: '2027',
    monthFilter: '01',
  });
  assert.equal(summaryJan.rows.length, 1);
  assert.equal(summaryJan.rows[0].dateStr, '2027-01-05');
});

test('buildStudentAcademicTimeline combines live coursework with archived years', () => {
  const classes: GradeClassRecord[] = [
    { id: 'C1', code: '2/ث - أ', label: 'الصف الثاني ثانوي', stage: 'ثانوي', gradeNum: 11, branch: 'boys', capacity: 35 },
  ];
  const subjects: SubjectRecord[] = [
    {
      key: 'math',
      name: 'الرياضيات',
      weeklyHours: 5,
      gradeCodes: ['2/ث - أ'],
      cols: [
        { key: 'written', label: 'تحريري', max: 20, bulk: false },
        { key: 'oral', label: 'شفهي', max: 10, bulk: true },
        { key: 'homework', label: 'واجبات', max: 5, bulk: true },
        { key: 'discipline', label: 'مواظبة', max: 5, bulk: true },
      ],
      hasTextbook: true,
    },
  ];
  const archived: AcademicYearRecord[] = [
    {
      id: 'AY-2025',
      academicYear: '2025 - 2026',
      gradeLabel: 'الصف الأول ثانوي',
      sectionCode: '1/ث - أ',
      gpaPct: 92,
      rankLabel: '#1',
      resultStatus: 'ناجح',
      subjects: [{ subjectName: 'الرياضيات', monthlyAvg: 38, midtermScore: 46, finalScore: 55, total: 93, maxTotal: 100 }],
    },
  ];

  const timeline = buildStudentAcademicTimeline({
    student: SAMPLE_STUDENTS[0],
    classes,
    subjects,
    gradebookRow: {
      studentId: 'ST-1',
      prevWritten: 18,
      scores: { math: { written: 18, oral: 9, homework: 5, discipline: 5 } },
      history: {},
    },
    controlRow: { studentId: 'ST-1', entry1: 55, entry2: 55 },
    archivedYears: archived,
  });

  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].resultStatus, 'قيد الدراسة');
  assert.equal(timeline[0].subjects[0].subjectName, 'الرياضيات');
  assert.equal(timeline[1].gpaPct, 92);
});

test('buildStudentFinancialBreakdown separates categories and ignores voided entries', () => {
  const fin = buildStudentFinancialBreakdown(
    [
      { id: '1', date: '2026-09-01', desc: 'الرسوم الدراسية السنوية', debit: 10000, credit: 0, type: 'fee', voided: false },
      { id: '2', date: '2026-09-02', desc: 'رسوم الباص والمواصلات', debit: 3000, credit: 0, type: 'fee', voided: false },
      { id: '3', date: '2026-09-05', desc: 'خصم إخوة', debit: 0, credit: 2000, type: 'waiver', voided: false },
      { id: '4', date: '2026-10-01', desc: 'سند قبض ملغى', debit: 0, credit: 5000, type: 'payment', voided: true },
      { id: '5', date: '2026-10-02', desc: 'سند قبض نقدي', debit: 0, credit: 6000, type: 'payment', voided: false },
    ],
    'YER'
  );

  assert.equal(fin.currencySymbol, 'ر.ي');
  assert.equal(fin.summary.dir, 'alayh');
  assert.equal(fin.summary.absBal, 5000);
  assert.equal(fin.categories.find((c) => c.category.includes('المواصلات'))?.amount, 3000);
  assert.equal(fin.categories.find((c) => c.kind === 'discount')?.amount, 2000);
});

test('buildStudentProfileDocuments and getBehaviorSummary aggregate signed pledges and net points', () => {
  const behaviors: StudentBehaviorRecord[] = [
    {
      id: 'B1',
      studentId: 'ST-1',
      kind: 'positive',
      category: 'شهادة تقدير',
      title: 'أولمبياد الرياضيات',
      points: 20,
      date: '2026-11-10',
      recordedBy: 'أ. فهد',
    },
    {
      id: 'B2',
      studentId: 'ST-1',
      kind: 'disciplinary',
      category: 'تعهد ولي أمر',
      title: 'تعهد بالانضباط الصباحي',
      points: 5,
      date: '2026-12-01',
      recordedBy: 'أ. خالد',
      guardianSigned: true,
    },
  ];

  const bSum = getBehaviorSummary(behaviors);
  assert.equal(bSum.positivePoints, 20);
  assert.equal(bSum.disciplinaryPoints, 5);
  assert.equal(bSum.netPoints, 15);

  const docs = buildStudentProfileDocuments(
    SAMPLE_STUDENTS[0],
    { birth: { st: 'ok', copy: 'أصل', verified: true, scan: 'birth.pdf' } },
    behaviors
  );
  assert.ok(docs.some((d) => d.key === 'birth' && d.verified));
  assert.ok(docs.some((d) => d.key === 'pledge-B2' && d.category === 'سلوكي'));
});
