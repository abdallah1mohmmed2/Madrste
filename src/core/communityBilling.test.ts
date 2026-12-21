import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMonthlyBillingEntries,
  calcPeriodCollectionSummary,
  createDefaultCommunityBillingConfig,
  normalizeFamilyKey,
  previewBatchCommunityBilling,
  resolveBaseMonthlyFee,
  shouldRunAutoMonthlyBilling,
} from './communityBilling';
import type { GradeClassRecord, StudentFinanceAccount, StudentRecord } from './types';

function makeClass(code: string, gradeNum: number): GradeClassRecord {
  return {
    id: `CLS-${code}`,
    code,
    label: code,
    stage: gradeNum >= 10 ? 'ثانوي' : 'أساسي',
    gradeNum,
    branch: 'boys',
    capacity: 30,
    location: '',
  };
}

function makeStudent(overrides: Partial<StudentRecord> & { id: string; name: string; grade: string }): StudentRecord {
  return {
    dob: '2010-01-01',
    gender: 'ذكر',
    gradeNum: 1,
    branch: 'boys',
    status: 'مستجد',
    exemptionCategory: 'none',
    guardianName: 'ولي أمر افتراضي',
    guardianPhone: '770000000',
    guardianJob: '',
    guardianRelation: 'الأب',
    medical: '',
    seat: null,
    secret: null,
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: '',
    archiveDeadline: null,
    archiveOverdue: false,
    ...overrides,
  };
}

test('resolves fee precedence: class override > grade fee > default amount', () => {
  const classes = [makeClass('1/أ', 1), makeClass('3/ث - أ', 12), makeClass('3/ث - ب', 12)];
  const cfg = createDefaultCommunityBillingConfig();
  cfg.defaultMonthlyAmount = 2000;
  cfg.gradeFees = { '1': 1500, '12': 4000 };
  cfg.classFees = { '3/ث - أ': 5000 };

  assert.deepEqual(resolveBaseMonthlyFee({ grade: '3/ث - أ' }, classes, cfg), { amount: 5000, source: 'class' });
  assert.deepEqual(resolveBaseMonthlyFee({ grade: '3/ث - ب' }, classes, cfg), { amount: 4000, source: 'grade' });
  assert.deepEqual(resolveBaseMonthlyFee({ grade: '1/أ' }, classes, cfg), { amount: 1500, source: 'grade' });
  assert.deepEqual(resolveBaseMonthlyFee({ grade: '2/ث - ج' }, classes, cfg), { amount: 2000, source: 'default' });
});

test('normalizes family key across Yemeni phone formats and falls back to Arabic name', () => {
  assert.equal(
    normalizeFamilyKey({ guardianPhone: '771234567', guardianName: 'أحمد' }),
    normalizeFamilyKey({ guardianPhone: '0771234567', guardianName: 'احمد' })
  );
  assert.equal(
    normalizeFamilyKey({ guardianPhone: '967771234567', guardianName: '' }),
    normalizeFamilyKey({ guardianPhone: '771234567', guardianName: '' })
  );
  assert.equal(
    normalizeFamilyKey({ guardianPhone: '', guardianName: 'عبدالله إبراهيم السالم' }),
    normalizeFamilyKey({ guardianPhone: '', guardianName: 'عبدالله ابراهيم السالم' })
  );
});

test('applies sibling discount when family meets minimum count and respects applyTo mode', () => {
  const classes = [makeClass('1/أ', 1), makeClass('2/أ', 2)];
  const students = [
    makeStudent({ id: 'S1', name: 'علي', grade: '1/أ', guardianPhone: '771111111', enrolledDate: '2026-09-01' }),
    makeStudent({ id: 'S2', name: 'عمر', grade: '1/أ', guardianPhone: '0771111111', enrolledDate: '2026-09-02' }),
    makeStudent({ id: 'S3', name: 'فهد', grade: '2/أ', guardianPhone: '967771111111', enrolledDate: '2026-09-03' }),
    makeStudent({ id: 'S4', name: 'سالم', grade: '2/أ', guardianPhone: '772222222' }),
  ];

  const cfg = createDefaultCommunityBillingConfig();
  cfg.defaultMonthlyAmount = 1000;
  cfg.siblingDiscount = { enabled: true, minSiblings: 3, applyTo: 'from_nth', startFromRank: 3, mode: 'percent', value: 50 };

  const preview = previewBatchCommunityBilling({ students, classes, financeAccounts: [], config: cfg, period: '2026-12' });
  const byId = new Map(preview.rows.map((r) => [r.studentId, r]));

  assert.equal(byId.get('S1')?.siblingDiscountAmount, 0);
  assert.equal(byId.get('S2')?.siblingDiscountAmount, 0);
  assert.equal(byId.get('S3')?.siblingDiscountAmount, 500);
  assert.equal(byId.get('S3')?.netDue, 500);
  assert.equal(byId.get('S4')?.siblingDiscountAmount, 0);
  assert.equal(preview.netTotal, 3500);

  // Switch to apply to ALL siblings with fixed amount
  cfg.siblingDiscount = { enabled: true, minSiblings: 3, applyTo: 'all', startFromRank: 1, mode: 'fixed', value: 200 };
  const previewAll = previewBatchCommunityBilling({ students, classes, financeAccounts: [], config: cfg, period: '2026-12' });
  const byIdAll = new Map(previewAll.rows.map((r) => [r.studentId, r]));
  assert.equal(byIdAll.get('S1')?.netDue, 800);
  assert.equal(byIdAll.get('S2')?.netDue, 800);
  assert.equal(byIdAll.get('S3')?.netDue, 800);
  assert.equal(byIdAll.get('S4')?.netDue, 1000);
});

test('enforces class-scoped category exemptions and individual student overrides', () => {
  const classes = [makeClass('1/أ', 1), makeClass('2/أ', 2)];
  const students = [
    makeStudent({ id: 'S1', name: 'أحمد يتيم', grade: '1/أ', exemptionCategory: 'orphan' }),
    makeStudent({ id: 'S2', name: 'سعيد يتيم', grade: '2/أ', exemptionCategory: 'orphan' }),
    makeStudent({ id: 'S3', name: 'خالد خصم خاص', grade: '1/أ', guardianPhone: '779000001' }),
    makeStudent({ id: 'S4', name: 'ماجد سعر مخصص', grade: '1/أ', guardianPhone: '779000002' }),
  ];

  const cfg = createDefaultCommunityBillingConfig();
  cfg.defaultMonthlyAmount = 2000;
  cfg.siblingDiscount.enabled = false;
  cfg.exemptionRules.orphan = { enabled: true, discountPct: 100, excludedClasses: ['2/أ'] };
  cfg.studentOverrides = {
    S3: { studentId: 'S3', mode: 'discount_fixed', value: 750, reason: 'تخفيف مؤقت' },
    S4: { studentId: 'S4', mode: 'custom_amount', value: 3000, reason: 'نشاط إضافي' },
  };

  const preview = previewBatchCommunityBilling({ students, classes, financeAccounts: [], config: cfg, period: '2026-12' });
  const byId = new Map(preview.rows.map((r) => [r.studentId, r]));

  assert.equal(byId.get('S1')?.netDue, 0);
  assert.equal(byId.get('S1')?.isFullyExempt, true);
  assert.equal(byId.get('S2')?.netDue, 2000); // excluded class
  assert.equal(byId.get('S3')?.netDue, 1250);
  assert.equal(byId.get('S4')?.feeAmount, 3000);
  assert.equal(byId.get('S4')?.netDue, 3000);
});

test('skips already-billed students, splits installments accurately, and computes period summary', () => {
  const classes = [makeClass('1/أ', 1)];
  const students = [
    makeStudent({ id: 'S1', name: 'طالب 1', grade: '1/أ', guardianPhone: '773000001' }),
    makeStudent({ id: 'S2', name: 'طالب 2', grade: '1/أ', guardianPhone: '773000002', exemptionCategory: 'teacher_child' }),
  ];
  const cfg = createDefaultCommunityBillingConfig();
  cfg.defaultMonthlyAmount = 2001;
  cfg.siblingDiscount.enabled = false;
  cfg.exemptionRules.teacher_child = { enabled: true, discountPct: 50 };

  const preview = previewBatchCommunityBilling({ students, classes, financeAccounts: [], config: cfg, period: '2026-12' });
  const s1Entries = buildMonthlyBillingEntries({
    row: preview.rows.find((r) => r.studentId === 'S1')!,
    period: '2026-12',
    billDate: '2026-12-01',
    batchId: 'B1',
    label: 'مساهمة شهرية',
    installmentsCount: 2,
    idSeed: 's1',
  });
  const s2Entries = buildMonthlyBillingEntries({
    row: preview.rows.find((r) => r.studentId === 'S2')!,
    period: '2026-12',
    billDate: '2026-12-01',
    batchId: 'B1',
    label: 'مساهمة شهرية',
    installmentsCount: 1,
    idSeed: 's2',
  });

  // Odd installment sum equals exact feeAmount
  const s1Debit = s1Entries.reduce((a, e) => a + e.debit, 0);
  assert.equal(s1Entries.length, 2);
  assert.equal(s1Debit, 2001);

  const s2Net = s2Entries.reduce((a, e) => a + e.debit - e.credit, 0);
  assert.equal(s2Net, preview.rows.find((r) => r.studentId === 'S2')!.netDue);

  const accounts: StudentFinanceAccount[] = [
    {
      studentId: 'S1',
      currency: 'YER',
      installments: '',
      entries: [
        ...s1Entries,
        { id: 'PAY1', date: '2026-12-05', desc: 'قبض', debit: 0, credit: 1000, type: 'payment', voided: false },
      ],
    },
  ];

  const rerun = previewBatchCommunityBilling({ students, classes, financeAccounts: accounts, config: cfg, period: '2026-12' });
  assert.equal(rerun.alreadyBilledCount, 1);
  assert.equal(rerun.eligibleCount, 1);

  const sum = calcPeriodCollectionSummary(accounts, '2026-12', 'YER');
  assert.equal(sum.billed, 2001);
  assert.equal(sum.paidInPeriod, 1000);
  assert.equal(sum.billedStudentsCount, 1);
});

test('triggers auto monthly billing only when enabled, past billingDay, and not yet billed', () => {
  const cfg = createDefaultCommunityBillingConfig();
  assert.equal(shouldRunAutoMonthlyBilling(cfg, '2026-12-10').due, false);

  cfg.autoBillEnabled = true;
  cfg.billingDay = 5;
  assert.equal(shouldRunAutoMonthlyBilling(cfg, '2026-12-04').due, false);
  assert.deepEqual(shouldRunAutoMonthlyBilling(cfg, '2026-12-05'), { due: true, period: '2026-12' });

  cfg.lastAutoBilledPeriod = '2026-12';
  assert.equal(shouldRunAutoMonthlyBilling(cfg, '2026-12-20').due, false);
  assert.deepEqual(shouldRunAutoMonthlyBilling(cfg, '2027-01-05'), { due: true, period: '2027-01' });
});
