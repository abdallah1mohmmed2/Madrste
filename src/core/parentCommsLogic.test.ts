import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildParentNoticeMessage,
  buildWhatsappHref,
  renderParentPortalCardHtml,
  sanitizeWhatsappPhone,
} from './parentCommsLogic';
import type { StudentRecord } from './types';

const sampleStudent: StudentRecord = {
  id: 'ST-1',
  name: 'أحمد <script>x</script> علي',
  gender: 'ذكر',
  dob: '2012-01-01',
  gradeNum: 9,
  grade: '9/أ',
  branch: 'boys',
  status: 'مستجد',
  guardianName: 'علي محمد',
  guardianPhone: '771 234 567',
  medical: '',
  seat: 101,
  secret: null,
  revealedSecret: false,
  enrolledDay: 1,
  excludedDay: null,
  archiveLocation: 'خزانة 1',
  archiveDeadline: null,
  archiveOverdue: false,
};

test('sanitizeWhatsappPhone normalizes Yemeni mobile numbers and rejects invalid strings', () => {
  assert.equal(sanitizeWhatsappPhone('771 234 567'), '967771234567');
  assert.equal(sanitizeWhatsappPhone('0771234567'), '967771234567');
  assert.equal(sanitizeWhatsappPhone('00967771234567'), '967771234567');
  assert.equal(sanitizeWhatsappPhone('123'), null);
  assert.equal(sanitizeWhatsappPhone(''), null);
});

test('buildWhatsappHref encodes message and blocks invalid numbers', () => {
  const href = buildWhatsappHref('771234567', 'مرحباً بكم');
  assert.ok(href?.startsWith('https://wa.me/967771234567?text='));
  assert.equal(buildWhatsappHref('', 'مرحباً'), null);
});

test('buildParentNoticeMessage builds clear Arabic notices for all kinds', () => {
  const abs = buildParentNoticeMessage({
    kind: 'absence',
    schoolName: 'مدرسة النهضة',
    student: sampleStudent,
    dateLabel: '2026-12-21',
    attendanceStatus: 'A',
    attendanceSummary: { present: 10, absent: 2, excused: 0, late: 1 },
  });
  assert.match(abs, /غائب/);
  assert.match(abs, /2026-12-21/);

  const paid = buildParentNoticeMessage({
    kind: 'finance',
    schoolName: 'مدرسة النهضة',
    student: sampleStudent,
    balanceDue: 0,
    currency: 'YER',
  });
  assert.match(paid, /مسدد بالكامل/);

  const due = buildParentNoticeMessage({
    kind: 'finance',
    schoolName: 'مدرسة النهضة',
    student: sampleStudent,
    balanceDue: 15000,
    currency: 'YER',
  });
  assert.match(due, /15,000 YER/);
});

test('renderParentPortalCardHtml escapes XSS payloads cleanly', () => {
  const html = renderParentPortalCardHtml({
    schoolName: 'مدرسة النهضة',
    academicYear: '2026-2027',
    student: sampleStudent,
    attendanceSummary: { present: 15, absent: 1, excused: 0, late: 0 },
    subjectScores: [{ subjectName: 'العلوم', total: 48, maxTotal: 50 }],
    balanceDue: 5000,
    currency: 'YER',
    behaviors: [{ id: 'B1', studentId: 'ST-1', kind: 'positive', category: 'انضباط', title: '<b>طالب متميز</b>', points: 5, date: '2026-12-01', recordedBy: 'المعلم' }],
    busLine: 'ح-01',
  });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('48 / 50'));
  assert.ok(html.includes('ح-01'));
});
