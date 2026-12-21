import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildYearPromotionPreview,
  computeNextGradeCode,
  serializeSchoolBackup,
  validateAndParseBackup,
} from './backupAndPromotion';
import type { GradeClassRecord, StudentRecord } from './types';

const CLASSES: GradeClassRecord[] = [
  { id: 'C1', code: '1/ث - أ', gradeNum: 10, stage: 'ثانوي', label: 'الأول ثانوي - أ', branch: 'boys', capacity: 35 },
  { id: 'C2', code: '2/ث - أ', gradeNum: 11, stage: 'ثانوي', label: 'الثاني ثانوي - أ', branch: 'boys', capacity: 35 },
  { id: 'C3', code: '3/ث - أ', gradeNum: 12, stage: 'ثانوي', label: 'الثالث ثانوي - أ', branch: 'boys', capacity: 30 },
];

const BASE_STUDENT: Omit<StudentRecord, 'id' | 'name' | 'grade' | 'status'> = {
  gender: 'ذكر',
  dob: '2010-01-01',
  gradeNum: 10,
  branch: 'boys',
  guardianName: 'ولي الأمر',
  guardianPhone: '777000000',
  medical: '',
  seat: null,
  secret: null,
  revealedSecret: false,
  enrolledDay: 1,
  excludedDay: null,
  archiveLocation: '',
  archiveDeadline: null,
  archiveOverdue: false,
};

const STUDENTS: StudentRecord[] = [
  { ...BASE_STUDENT, id: 'ST-1', name: 'طالب ناجح', grade: '1/ث - أ', status: 'مستجد', guardianPhone: '777000111' },
  { ...BASE_STUDENT, id: 'ST-2', name: 'طالب راسب', grade: '2/ث - أ', status: 'مستجد', guardianPhone: '777000222' },
  { ...BASE_STUDENT, id: 'ST-3', name: 'خريج ثالث ثانوي', grade: '3/ث - أ', status: 'مستجد', guardianPhone: '777000333' },
  { ...BASE_STUDENT, id: 'ST-4', name: 'طالب منقول', grade: '1/ث - أ', status: 'منقول', guardianPhone: '777000444' },
];

test('serializes and validates full school backup envelope', () => {
  const raw = serializeSchoolBackup({
    students: STUDENTS,
    staff: [{ id: 'EMP-1' }],
    classes: CLASSES,
    subjects: [{ id: 'SUB-1' }],
    letterhead: { school: 'مدرسة النور' },
    schoolCalendar: { academicYearLabel: '2026 - 2027' },
  });
  const res = validateAndParseBackup(raw);
  assert.equal(res.ok, true);
  assert.equal(res.backup?.counts.students, 4);
  assert.equal(res.backup?.schoolName, 'مدرسة النور');
});

test('rejects invalid or tampered backup JSON payloads', () => {
  assert.equal(validateAndParseBackup('').ok, false);
  assert.equal(validateAndParseBackup('{bad').ok, false);
  assert.equal(validateAndParseBackup(JSON.stringify({ format: 'wrong', version: 1, state: {} })).ok, false);
  assert.equal(
    validateAndParseBackup(
      JSON.stringify({ format: 'yemen-school-erp-backup', version: 1, state: { students: [] } })
    ).ok,
    false
  );
});

test('computes next grade promotion and detects grade 12 graduation', () => {
  assert.equal(computeNextGradeCode('1/ث - أ', CLASSES).nextGradeCode, '2/ث - أ');
  assert.equal(computeNextGradeCode('2/ث - أ', CLASSES).nextGradeCode, '3/ث - أ');
  assert.equal(computeNextGradeCode('3/ث - أ', CLASSES).graduated, true);
});

test('builds accurate year promotion preview from coursework and control scores', () => {
  const preview = buildYearPromotionPreview({
    students: STUDENTS,
    classes: CLASSES,
    controlRows: [
      { studentId: 'ST-1', entry1: 50 },
      { studentId: 'ST-2', entry1: 10 },
      { studentId: 'ST-3', entry1: 52 },
    ],
    getCourseworkTotal: (id) => (id === 'ST-2' ? 20 : 35),
  });

  assert.equal(preview.promotedCount, 1);
  assert.equal(preview.retainedCount, 1);
  assert.equal(preview.graduatedCount, 1);
  assert.equal(preview.skippedCount, 1);
});
