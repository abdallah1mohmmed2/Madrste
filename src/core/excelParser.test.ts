import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { mapSheetRowsToEtl, parseExcelWorkbook } from './excelParser';
import type { StudentRecord } from './types';

const BASE_STUDENT: Omit<StudentRecord, 'id' | 'name' | 'guardianPhone'> = {
  grade: '2/ث - أ',
  gradeNum: 11,
  branch: 'boys',
  gender: 'ذكر',
  dob: '2010-01-01',
  status: 'مستجد',
  guardianName: 'ولي الأمر',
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
  { ...BASE_STUDENT, id: 'ST-2041', name: 'عمر طارق الحربي', guardianPhone: '777111222' },
  { ...BASE_STUDENT, id: 'ST-2110', name: 'ياسر علي القحطاني', guardianPhone: '777333444' },
];

test('parses a real XLSX workbook buffer and preserves Arabic columns', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    { 'اسم الطالب': 'عمر طارق الحربي', الدرجة: '١٩', الغياب: '٢', الكتب: 'نعم' },
    { 'اسم الطالب': 'خالد سعيد الحربي', الدرجة: '15', الغياب: '0', الكتب: 'لم يسلم' },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'الشعبة 2-ث أ');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const parsed = parseExcelWorkbook(out, 'test.xlsx');
  assert.equal(parsed.sheets.length, 1);
  assert.equal(parsed.sheets[0].name, 'الشعبة 2-ث أ');

  const etlRows = mapSheetRowsToEtl(parsed.sheets[0].rows, STUDENTS);
  assert.equal(etlRows.length, 2);
  assert.equal(etlRows[0].matchStatus, 'matched');
  assert.equal(etlRows[0].matchedStudentId, 'ST-2041');
  assert.equal(etlRows[0].score, '19');
  assert.equal(etlRows[0].absent, '2');
  assert.equal(etlRows[0].books, 'true');
  assert.equal(etlRows[1].books, 'لم يسلم');
});

test('detects fuzzy matches when student name differs slightly', () => {
  const rows = mapSheetRowsToEtl(
    [{ Name: 'احمد طارق الحربي', Score: '17', Absent: '1', Books: 'true' }],
    STUDENTS
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].matchStatus, 'fuzzy');
});
