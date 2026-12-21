import assert from 'node:assert/strict';
import test from 'node:test';
import {
  YEMENI_CURRICULUM_TEMPLATES,
  buildDefaultGradeLadder,
  getGradeGradingPolicy,
  resolveGradePolicyForStudent,
  suggestTemplateKeyForGrade,
} from './gradesConfigRepository';
import {
  ARCHIVE_DOC_KEYS,
  computeMonthHolidayDays,
  evaluateControlExamForGrade,
  formatHijriDate,
  getSchoolMonthHolidayDays,
  isArchiveDocRequired,
} from './logic';

test('Yemeni grade ladder uses official basic codes (1/أ–9/أ) and flags ministerial grades (9th & 3rd Sec)', () => {
  const ladder = buildDefaultGradeLadder();
  const basic = ladder.filter((g) => g.stage === 'basic');
  assert.ok(basic.every((g) => g.code.endsWith('/أ')));
  assert.ok(!ladder.some((g) => g.code.includes('/م')));

  const ministerialIds = ladder.filter((g) => g.isMinisterial).map((g) => g.id).sort();
  assert.deepEqual(ministerialIds, ['GRD-09', 'GRD-12-LIT', 'GRD-12-SCI']);
});

test('Yemeni curriculum templates cover all 6 official stage/track bands cleanly', () => {
  assert.equal(YEMENI_CURRICULUM_TEMPLATES.length, 6);
  const ladder = buildDefaultGradeLadder();
  const g1 = ladder.find((g) => g.id === 'GRD-01')!;
  const g5 = ladder.find((g) => g.id === 'GRD-05')!;
  const g9 = ladder.find((g) => g.id === 'GRD-09')!;
  const g10 = ladder.find((g) => g.id === 'GRD-10')!;
  const g12Sci = ladder.find((g) => g.id === 'GRD-12-SCI')!;
  const g12Lit = ladder.find((g) => g.id === 'GRD-12-LIT')!;

  assert.equal(suggestTemplateKeyForGrade(g1), 'basic_1_3');
  assert.equal(suggestTemplateKeyForGrade(g5), 'basic_4_6');
  assert.equal(suggestTemplateKeyForGrade(g9), 'basic_7_9');
  assert.equal(suggestTemplateKeyForGrade(g10), 'sec_10_general');
  assert.equal(suggestTemplateKeyForGrade(g12Sci), 'sec_11_12_sci');
  assert.equal(suggestTemplateKeyForGrade(g12Lit), 'sec_11_12_lit');

  // Ensure activities are separated (not counted in total)
  const b13 = YEMENI_CURRICULUM_TEMPLATES.find((t) => t.key === 'basic_1_3')!;
  assert.ok(b13.subjects.some((s) => s.key === 'art' && !s.isCountedInTotal));
});

test('unified grading policy and ministerial evaluator handle Yemeni transport vs ministerial grades', () => {
  const ladder = buildDefaultGradeLadder();
  const g9 = ladder.find((g) => g.id === 'GRD-09')!;
  const g10 = ladder.find((g) => g.id === 'GRD-10')!;

  const g9Policy = getGradeGradingPolicy(g9);
  assert.equal(g9Policy.isMinisterial, true);
  const g9Eval = evaluateControlExamForGrade(38, 0, {
    courseworkMax: g9Policy.controlCourseworkMax,
    examMax: g9Policy.controlExamMax,
    isMinisterial: true,
  });
  assert.equal(g9Eval.tone, 'info');
  assert.match(g9Eval.status, /شهادة وزارية/);

  const g10Policy = getGradeGradingPolicy(g10);
  assert.equal(g10Policy.isMinisterial, false);
  const g10Pass = evaluateControlExamForGrade(35, 30, {
    courseworkMax: g10Policy.controlCourseworkMax,
    examMax: g10Policy.controlExamMax,
    minPaperPct: g10Policy.finalPaperMinPct,
    passingPct: g10Policy.passingPct,
    isMinisterial: false,
  });
  assert.equal(g10Pass.tone, 'success');
  assert.equal(g10Pass.status, 'ناجح');
});

test('archive certificates extend through sh1–sh11 and require 9th basic cert for secondary students', () => {
  assert.ok(ARCHIVE_DOC_KEYS.some((d) => d.key === 'sh9'));
  assert.ok(ARCHIVE_DOC_KEYS.some((d) => d.key === 'sh11'));
  assert.equal(isArchiveDocRequired({ gradeNum: 10, status: 'مستجد' }, 'sh9'), true);
  assert.equal(isArchiveDocRequired({ gradeNum: 12, status: 'مستجد' }, 'sh11'), true);
  assert.equal(isArchiveDocRequired({ gradeNum: 9, status: 'مستجد' }, 'sh9'), false);
});

test('computeMonthHolidayDays respects flexible Yemeni weekend days and formatHijriDate returns valid text', () => {
  // Dec 2026: Fridays are 4, 11, 18, 25
  const fridaysOnly = computeMonthHolidayDays(2026, 12, [5]);
  assert.deepEqual(Array.from(fridaysOnly).sort((a, b) => a - b), [4, 11, 18, 25]);

  const thuFri = computeMonthHolidayDays(2026, 12, [4, 5]);
  assert.ok(thuFri.has(3) && thuFri.has(4));
  assert.ok(!thuFri.has(5));

  const hijri = formatHijriDate('2026-12-20');
  assert.ok(hijri.length > 0);
});

test('getSchoolMonthHolidayDays derives dynamic month weekends from schoolCalendar', () => {
  const fridays = getSchoolMonthHolidayDays({ weekendDays: [5] }, '2026-12-16');
  assert.deepEqual(Array.from(fridays).sort((a, b) => a - b), [4, 11, 18, 25]);

  const friSat = getSchoolMonthHolidayDays({ weekendDays: [5, 6] }, '2026-12-16');
  assert.ok(friSat.has(4) && friSat.has(5) && !friSat.has(3));
});

test('resolveGradePolicyForStudent maps student section to grade-level ministerial/grading policy', () => {
  const gradeLevels = buildDefaultGradeLadder();
  const sections = [
    {
      id: 'SEC-9A',
      gradeLevelId: 'GRD-09',
      code: '9/أ',
      name: 'أ',
      shift: 'morning' as const,
      roomHall: 'قاعة 9',
      capacity: 30,
      homeroomTeacherId: null,
      branch: 'boys' as const,
      isActive: true,
    },
    {
      id: 'SEC-10A',
      gradeLevelId: 'GRD-10',
      code: '1/ث - أ',
      name: 'أ',
      shift: 'morning' as const,
      roomHall: 'قاعة 10',
      capacity: 35,
      homeroomTeacherId: null,
      branch: 'boys' as const,
      isActive: true,
    },
  ];

  const p9 = resolveGradePolicyForStudent({ gradeLevels, sections }, { grade: '9/أ' });
  assert.equal(p9.isMinisterial, true);

  const p10 = resolveGradePolicyForStudent({ gradeLevels, sections }, { grade: '1/ث - أ' });
  assert.equal(p10.isMinisterial, false);
  assert.equal(p10.controlExamMax, 60);

  const fallback = resolveGradePolicyForStudent({ gradeLevels, sections }, undefined);
  assert.equal(fallback.isMinisterial, false);
  assert.equal(fallback.controlCourseworkMax, 40);
});
