import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBusMonthlyBillingPreview,
  getEffectiveBusFee,
  getRouteOccupancy,
  renderBusManifestPrintHtml,
} from './transportLogic';
import type { BusRouteRecord, StudentFinanceAccount, StudentRecord } from './types';

const st1: StudentRecord = {
  id: 'ST-1', name: 'سالم <img src=x onerror=alert(1)>', gender: 'ذكر', dob: '2013-01-01',
  gradeNum: 8, grade: '8/أ', branch: 'boys', status: 'مستجد', guardianName: 'محمد', guardianPhone: '771111111',
  medical: '', seat: 1, secret: null, revealedSecret: false, enrolledDay: 1, excludedDay: null,
  archiveLocation: '', archiveDeadline: null, archiveOverdue: false,
};
const st2: StudentRecord = { ...st1, id: 'ST-2', name: 'خالد أحمد', guardianPhone: '772222222' };

const route: BusRouteRecord = {
  id: 'BUS-1',
  busCode: 'ح-01',
  routeName: 'الخط الشمالي',
  driverName: 'أحمد صالح',
  driverPhone: '773333333',
  supervisorName: 'أ. علي',
  plateNumber: '1234',
  capacity: 2,
  monthlyFee: 10000,
  morningTime: '06:45',
  afternoonTime: '13:15',
  stops: ['جولة التحرير', 'المدرسة'],
  assignments: [
    { studentId: 'ST-1', stopName: 'جولة التحرير', tripMode: 'both', active: true },
    { studentId: 'ST-2', stopName: 'جولة التحرير', tripMode: 'morning', active: true },
  ],
  active: true,
  updatedAt: '2026-12-21',
};

test('getEffectiveBusFee and getRouteOccupancy compute trip discounts and capacity accurately', () => {
  assert.equal(getEffectiveBusFee(route, route.assignments[0]), 10000);
  assert.equal(getEffectiveBusFee(route, route.assignments[1]), 6000);
  assert.equal(getEffectiveBusFee(route, { studentId: 'X', stopName: '', tripMode: 'both', monthlyFeeOverride: 4000, active: true }), 4000);

  const occ = getRouteOccupancy(route);
  assert.equal(occ.activeCount, 2);
  assert.equal(occ.remaining, 0);
  assert.equal(occ.isFull, true);
  assert.equal(occ.projectedMonthlyRevenue, 16000);
});

test('buildBusMonthlyBillingPreview skips students already billed for the same period', () => {
  const financeAccounts: StudentFinanceAccount[] = [
    {
      studentId: 'ST-1',
      currency: 'YER',
      installments: 'شهري',
      entries: [
        { id: 'E1', date: '2026-12-01', desc: 'رسوم النقل المدرسي (ح-01) — 2026-12', debit: 10000, credit: 0, type: 'fee', voided: false, billingPeriod: '2026-12', billingBatchId: 'transport:2026-12' },
      ],
    },
  ];
  const pv = buildBusMonthlyBillingPreview({ routes: [route], students: [st1, st2], financeAccounts, period: '2026-12' });
  assert.equal(pv.toBillCount, 1);
  assert.equal(pv.skippedCount, 1);
  assert.equal(pv.totalAmount, 6000);
});

test('renderBusManifestPrintHtml renders passenger table and escapes XSS', () => {
  const html = renderBusManifestPrintHtml({ schoolName: 'مدرسة النهضة', route, students: [st1, st2], currency: 'YER' });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;img src=x'));
  assert.ok(html.includes('خالد أحمد'));
  assert.ok(html.includes('ذهاب فقط'));
});
