import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStandaloneOverlayHtml,
  cloneDefaultCoordsConfig,
  createMockCertificateStudents,
  evaluateCertificateStudent,
  renderCertificateBatchHtml,
  renderCertificatePageHtml,
  resolveFieldPosition,
  resolveGradeCellPosition,
  tafkeetArabic,
} from './certOverlayLogic';

test('tafkeetArabic converts exam totals accurately into Arabic words', () => {
  assert.equal(tafkeetArabic(0), 'صفر');
  assert.equal(tafkeetArabic(100), 'مائة');
  assert.equal(tafkeetArabic(200), 'مائتان');
  assert.equal(tafkeetArabic(315), 'ثلاثمائة وخمسة عشر');
  assert.equal(tafkeetArabic(581), 'خمسمائة وواحد وثمانون');
  assert.equal(tafkeetArabic(648), 'ستمائة وثمانية وأربعون');
  assert.equal(tafkeetArabic(700), 'سبعمائة');
});

test('evaluateCertificateStudent excludes (*) Behavior subject from 700 total and percentage', () => {
  const [st1, st2] = createMockCertificateStudents();
  const ev1 = evaluateCertificateStudent(st1);

  // Sum of 7 core subjects: 97 + 94 + 92 + 88 + 95 + 90 + 92 = 648; behavior = 99 MUST be excluded!
  assert.equal(ev1.maxTotal, 700);
  assert.equal(ev1.totalNumeric, 648);
  assert.equal(ev1.percentageNum, 92.6);
  assert.equal(ev1.percentageStr, '92.6%');
  assert.equal(ev1.resultWord, 'ناجح');
  assert.equal(ev1.gradeWord, 'ممتاز');
  assert.equal(ev1.totalWords, 'ستمائة وثمانية وأربعون درجة');

  const behaviorRow = ev1.rows.find((r) => r.key === 'behavior');
  assert.ok(behaviorRow);
  assert.equal(behaviorRow.excluded, true);
  assert.equal(behaviorRow.grand_100, '99');

  const ev2 = evaluateCertificateStudent(st2);
  // Sum of 7 core subjects: 89 + 86 + 82 + 77 + 81 + 82 + 84 = 581; behavior = 96 excluded
  assert.equal(ev2.totalNumeric, 581);
  assert.equal(ev2.maxTotal, 700);
  assert.equal(ev2.percentageNum, 83.0);
  assert.equal(ev2.gradeWord, 'جيد جداً');
});

test('evaluateCertificateStudent marks failing or absent students properly', () => {
  const [st1] = createMockCertificateStudents();
  const failing = {
    ...st1,
    scores: {
      ...st1.scores,
      math: { key: 'math', f1_m20: 5, f1_e30: 10, f2_m20: 6, f2_e30: 12 }, // 33 < 50
    },
  };
  const evFail = evaluateCertificateStudent(failing);
  assert.equal(evFail.resultWord, 'راسب');
  assert.equal(evFail.gradeWord, 'ضعيف');
  assert.equal(evFail.fieldValues.rank, '—');

  const absent = { ...st1, absentAll: true };
  const evAbs = evaluateCertificateStudent(absent);
  assert.equal(evAbs.resultWord, 'غائب');
  assert.equal(evAbs.totalNumeric, 0);
  assert.equal(evAbs.rows[0].grand_100, 'غ');
});

test('global calibration offset shifts fields and grade table cells accurately in mm', () => {
  const coords = cloneDefaultCoordsConfig();
  coords.globalOffset = { x: 2.5, y: -1.5 };

  const fullNameField = coords.innerFields.find((f) => f.key === 'fullName')!;
  const resolved = resolveFieldPosition(fullNameField, coords.globalOffset);
  assert.equal(resolved.top, Math.round((fullNameField.top - 1.5) * 100) / 100);
  assert.equal(resolved.left, Math.round((fullNameField.left + 2.5) * 100) / 100);

  const cellPos = resolveGradeCellPosition(
    coords.gradeTable,
    2,
    coords.gradeTable.columns[0],
    coords.globalOffset
  );
  assert.equal(
    cellPos.top,
    Math.round((coords.gradeTable.baseTop + 2 * coords.gradeTable.rowHeight - 1.5) * 100) / 100
  );
  assert.equal(cellPos.left, Math.round((coords.gradeTable.columns[0].left + 2.5) * 100) / 100);
});

test('default coords stay inside A4 (210x297mm) and cover face renders 3 fields only', () => {
  const coords = cloneDefaultCoordsConfig();
  for (const f of [...coords.innerFields, ...coords.coverFields]) {
    assert.ok(f.top >= 0 && f.top < 297, `${f.key} top out of range`);
    assert.ok(f.left >= 0 && f.left + f.width <= 210, `${f.key} horizontal out of range`);
  }
  assert.equal(coords.coverFields.length, 3);
  assert.equal(coords.gradeTable.subjects.length, 8);
  assert.equal(coords.gradeTable.columns.length, 7);

  const [st1] = createMockCertificateStudents();
  const ev1 = evaluateCertificateStudent(st1);
  const coverHtml = renderCertificatePageHtml({
    evaluated: ev1,
    coords,
    face: 'cover',
    bgImageSrc: '/assets/cert-overlay-p2.png',
  });
  assert.ok(coverHtml.includes(st1.fullName));
  assert.ok(coverHtml.includes(st1.grade));
  assert.ok(!coverHtml.includes('data-field-kind="grade-col"'));
});

test('batch rendering emits one A4 page per student and standalone CSS hides background on print', () => {
  const coords = cloneDefaultCoordsConfig();
  const students = createMockCertificateStudents();
  const batchHtml = renderCertificateBatchHtml({
    students,
    coords,
    face: 'inner',
  });

  const pageMatches = batchHtml.match(/class="cert-overlay-sheet /g) || [];
  assert.equal(pageMatches.length, 2);
  assert.ok(batchHtml.includes('عبدالرحمن محمد يحيى الإرياني'));
  assert.ok(batchHtml.includes('أروى علي صالح المتوكل'));

  const standalone = buildStandaloneOverlayHtml({
    students,
    coords,
    face: 'inner',
  });
  assert.ok(standalone.includes('@media print'));
  assert.ok(standalone.includes('size: A4 portrait'));
  assert.ok(standalone.includes('margin: 0 !important'));
  assert.ok(standalone.includes('.cert-overlay-bg'));
  assert.ok(standalone.includes('display: none !important'));
});
