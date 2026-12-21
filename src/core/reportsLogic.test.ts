import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAcademicTermOptions,
  buildFinanceReportDataset,
  buildOpsReportDataset,
  buildStatsReportDataset,
  canAccessReportTemplate,
  canShowSecretControlColumn,
  evaluateControlScoreOrPending,
  formatArabicMonthLabel,
  formatTodayDateSlash,
  isBasicStageGrade,
  isSecondaryStageGrade,
  resolveActualExamScore,
} from './reportsLogic';
import type { StudentRecord } from './types';

const sampleStudents: StudentRecord[] = [
  {
    id: 'S1',
    name: 'أحمد علي',
    gradeNum: 7,
    grade: '7/أ',
    branch: 'boys',
    gender: 'ذكر',
    status: 'مستجد',
    dob: '2012-01-01',
    guardianName: 'علي',
    guardianPhone: '777000111',
    medical: '',
    seat: 101,
    secret: '9001',
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: 'A-1',
    archiveDeadline: null,
    archiveOverdue: false,
  },
  {
    id: 'S2',
    name: 'فاطمة محمد',
    gradeNum: 11,
    grade: '11/أ',
    branch: 'girls',
    gender: 'أنثى',
    status: 'منقول',
    dob: '2009-02-02',
    guardianName: 'محمد',
    guardianPhone: '777000222',
    medical: '',
    seat: 201,
    secret: '9002',
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: 'A-2',
    archiveDeadline: null,
    archiveOverdue: true,
  },
];

test('resolveActualExamScore returns null instead of fabricating 45', () => {
  assert.equal(resolveActualExamScore(undefined), null);
  assert.equal(resolveActualExamScore({ studentId: 'S1', entry1: 38, entry2: 38 }), 38);
  assert.equal(resolveActualExamScore({ studentId: 'S1', entry1: 'غ', entry2: 'غ' }), 'غ');
});

test('evaluateControlScoreOrPending flags unrecorded students cleanly', () => {
  const pending = evaluateControlScoreOrPending(18, null, {
    courseworkMax: 20,
    examMax: 30,
    minPaperPct: 30,
    passingPct: 50,
    isMinisterial: false,
  });
  assert.equal(pending.total, '—');
  assert.equal(pending.status, 'غير مرصود');
  assert.equal(pending.passed, false);
});

test('role guards restrict teacher and control secrets properly', () => {
  assert.equal(canAccessReportTemplate('principal', { id: 't3', cat: 'staff', sensitive: true }), true);
  assert.equal(canAccessReportTemplate('teacher', { id: 't3', cat: 'staff', sensitive: true }), false);
  assert.equal(canAccessReportTemplate('teacher', { id: 'f1', cat: 'finance', sensitive: true }), false);
  assert.equal(canAccessReportTemplate('accountant', { id: 'f4', cat: 'finance', sensitive: true }), true);
  assert.equal(canAccessReportTemplate('accountant', { id: 'c1', cat: 'control', sensitive: true }), false);
  assert.equal(canShowSecretControlColumn('teacher'), false);
  assert.equal(canShowSecretControlColumn('accountant'), false);
  assert.equal(canShowSecretControlColumn('principal'), true);
});

test('dynamic date and academic term helpers avoid hardcoded 2026 values', () => {
  assert.equal(formatTodayDateSlash(new Date(2027, 4, 9)), '2027/05/09');
  assert.equal(formatArabicMonthLabel('2028-03-14'), 'مارس 2028');
  const terms = buildAcademicTermOptions('2027-2028');
  assert.ok(terms[0].value.includes('2027-2028'));
});

test('finance report datasets produce distinct data for f1, f2, f3, f4', () => {
  const params = {
    scopedStudents: sampleStudents,
    financeAccounts: [
      {
        studentId: 'S1',
        currency: 'YER' as const,
        installments: '1',
        entries: [
          { id: 'e1', date: '2026-12-01', desc: 'رسوم', debit: 10000, credit: 0, type: 'fee' as const, voided: false },
          { id: 'e2', date: '2026-12-02', desc: 'دفعة أولى', debit: 0, credit: 4000, type: 'payment' as const, voided: false },
          { id: 'e3', date: '2026-12-03', desc: 'ملغى', debit: 0, credit: 1000, type: 'payment' as const, voided: true },
        ],
      },
    ],
    communityProjects: [
      { id: 'p1', name: 'تظليل الساحة', target: 50000, collected: 20000, spent: 5000, currency: 'YER' as const },
    ],
    communityDonors: [
      { id: 'd1', name: 'فاعل خير', kind: 'نقدية' as const, desc: 'دعم', amount: 15000, currency: 'YER' as const, project: 'تظليل الساحة' },
    ],
  };

  const f1 = buildFinanceReportDataset('f1', params);
  assert.equal(f1.rows.length, 1); // ignores voided payment
  assert.equal(f1.rows[0][5], 4000);

  const f2 = buildFinanceReportDataset('f2', params);
  assert.equal(f2.rows.length, 2); // 1 project + 1 donor

  const f3 = buildFinanceReportDataset('f3', params);
  assert.equal(f3.rows.length, 2); // 2 students

  const f4 = buildFinanceReportDataset('f4', params);
  assert.equal(f4.rows.length, 6); // 6 entry types
  assert.ok(f4.summaryPairs.some((p) => p.value === '1')); // 1 voided entry tracked
});

test('ops and stats report datasets respect filters and return distinct schemas', () => {
  const o2 = buildOpsReportDataset('o2', {
    scopedStudents: sampleStudents,
    attendance: {},
    datedAttendance: {},
    selectedAttendanceDate: '2026-12-10',
    holidayDays: new Set(),
    textbookSubjects: [{ key: 'math', name: 'رياضيات', newStock: 10, usedStock: 2, price: 500 }],
    textbookCustody: { S1: { math: 'damaged' } },
    getStudentTextbookFines: (id) => (id === 'S1' ? 500 : 0),
    archiveDocs: {},
  });
  assert.equal(o2.rows[0][5], 1); // damaged/lost count
  assert.equal(o2.rows[0][6], 500);

  const s1 = buildStatsReportDataset('s1', [sampleStudents[0]]);
  assert.equal(s1.rows.length, 1);
  assert.equal(s1.rows[0][1], '7/أ');

  const s2 = buildStatsReportDataset('s2', sampleStudents);
  assert.equal(s2.rows.length, 2); // مستجد & منقول
  assert.equal(isBasicStageGrade('7/أ'), true);
  assert.equal(isSecondaryStageGrade('11/أ'), true);
});
