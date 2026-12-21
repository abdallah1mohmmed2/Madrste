import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefaultGradeLadder,
  buildGradeSubjectConfigId,
  detectRolloverCycle,
  GradesConfigRepository,
  migrateLegacyToAcademicStructure,
  syncLegacyProjectionsFromAcademicConfig,
  validateGradeLevelInput,
  validateGradeSubjectConfig,
  validateSectionInput,
  type AcademicStructureSnapshot,
} from './gradesConfigRepository';
import type { GradeClassRecord, GradeSubjectConfig, SubjectRecord, TextbookSubject } from './types';

function makeLegacyFixture() {
  const classes: GradeClassRecord[] = [
    { id: 'CLS-10A', code: '1/ث-أ', label: 'الأول الثانوي (أ)', stage: 'ثانوي', gradeNum: 10, branch: 'boys', capacity: 35, location: 'قاعة 101' },
    { id: 'CLS-11S', code: '2/ث-أ', label: 'الثاني الثانوي علمي (أ)', stage: 'ثانوي', gradeNum: 11, branch: 'boys', capacity: 30, location: 'قاعة 201' },
  ];
  const subjects: SubjectRecord[] = [
    {
      key: 'math',
      name: 'الرياضيات',
      weeklyHours: 5,
      gradeCodes: ['1/ث-أ', '2/ث-أ'],
      cols: [
        { key: 'written', label: 'تحريري', max: 10, bulk: false },
        { key: 'oral', label: 'شفهي', max: 4, bulk: true },
        { key: 'homework', label: 'واجبات', max: 3, bulk: true },
        { key: 'discipline', label: 'مواظبة', max: 3, bulk: true },
      ],
      hasTextbook: true,
    },
    {
      key: 'physics',
      name: 'الفيزياء',
      weeklyHours: 4,
      gradeCodes: ['2/ث-أ'],
      cols: [{ key: 'written', label: 'تحريري', max: 20, bulk: false }],
      hasTextbook: true,
    },
  ];
  const textbookSubjects: TextbookSubject[] = [
    { key: 'math', name: 'الرياضيات', newStock: 40, usedStock: 5, price: 2500 },
    { key: 'physics', name: 'الفيزياء', newStock: 25, usedStock: 2, price: 2200 },
  ];
  return { classes, subjects, textbookSubjects };
}

test('default ladder covers 1st primary to 3rd secondary scientific and literary tracks', () => {
  const ladder = buildDefaultGradeLadder();
  assert.equal(ladder.length, 14);
  const basic = ladder.filter((g) => g.stage === 'basic');
  const secondary = ladder.filter((g) => g.stage === 'secondary');
  assert.equal(basic.length, 9);
  assert.equal(secondary.length, 5);
  assert.ok(ladder.some((g) => g.id === 'GRD-11-SCI' && g.track === 'scientific'));
  assert.ok(ladder.some((g) => g.id === 'GRD-11-LIT' && g.track === 'literary'));
  assert.ok(ladder.some((g) => g.id === 'GRD-12-SCI' && g.nextGradeId === null));
  assert.ok(ladder.some((g) => g.id === 'GRD-12-LIT' && g.nextGradeId === null));
});

test('migrateLegacyToAcademicStructure preserves classes, subjects, textbooks, and activates populated grades', () => {
  const legacy = makeLegacyFixture();
  const migrated = migrateLegacyToAcademicStructure(legacy);

  assert.equal(migrated.sections.length, 2);
  assert.equal(migrated.subjectCatalog.length, 2);

  const grd10 = migrated.gradeLevels.find((g) => g.id === 'GRD-10');
  const grd11Sci = migrated.gradeLevels.find((g) => g.id === 'GRD-11-SCI');
  const grd1 = migrated.gradeLevels.find((g) => g.id === 'GRD-01');
  assert.equal(grd10?.isActive, true);
  assert.equal(grd11Sci?.isActive, true);
  assert.equal(grd1?.isActive, false);

  const mathOn10 = migrated.gradeSubjectConfigs.find(
    (c) => c.gradeLevelId === 'GRD-10' && c.subjectKey === 'math'
  );
  const physicsOn10 = migrated.gradeSubjectConfigs.find(
    (c) => c.gradeLevelId === 'GRD-10' && c.subjectKey === 'physics'
  );
  const physicsOn11 = migrated.gradeSubjectConfigs.find(
    (c) => c.gradeLevelId === 'GRD-11-SCI' && c.subjectKey === 'physics'
  );
  assert.ok(mathOn10);
  assert.equal(physicsOn10, undefined);
  assert.ok(physicsOn11);
  assert.equal(mathOn10.textbookPrice, 2500);
  assert.equal(mathOn10.textbookStockNew, 40);
});

test('detectRolloverCycle flags self-links and multi-hop loops while allowing valid chains', () => {
  const ladder = buildDefaultGradeLadder();
  assert.equal(detectRolloverCycle(ladder, 'GRD-01', 'GRD-01'), true);
  assert.equal(detectRolloverCycle(ladder, 'GRD-03', 'GRD-01'), true);
  assert.equal(detectRolloverCycle(ladder, 'GRD-01', 'GRD-02'), false);
  assert.equal(detectRolloverCycle(ladder, 'GRD-12-SCI', null), false);
});

test('validators reject duplicate codes, rollover cycles, invalid capacity, and term breakdown mismatches', () => {
  const ladder = buildDefaultGradeLadder();
  assert.equal(
    validateGradeLevelInput(
      { name: 'صف مكرر', code: '1/ث', stage: 'secondary', track: 'general', nextGradeId: null, legacyGradeNum: 10 },
      ladder
    ).ok,
    false
  );
  assert.equal(
    validateGradeLevelInput(
      { name: 'الأول الأساسي', code: '1/ب', stage: 'basic', track: 'general', nextGradeId: 'GRD-01', legacyGradeNum: 1 },
      ladder,
      'GRD-01'
    ).ok,
    false
  );
  assert.equal(
    validateGradeLevelInput(
      { name: 'الصف التمهيدي', code: '0/ت', stage: 'basic', track: 'general', nextGradeId: 'GRD-01', legacyGradeNum: 1 },
      ladder
    ).ok,
    true
  );

  assert.equal(
    validateSectionInput(
      { gradeLevelId: 'GRD-10', name: 'ب', code: '1/ث-ب', capacity: 35, roomHall: 'قاعة 2', shift: 'morning', branch: 'boys' },
      [{ id: 's1', gradeLevelId: 'GRD-10', name: 'أ', code: '1/ث-أ', shift: 'morning', roomHall: 'قاعة 1', capacity: 35, homeroomTeacherId: null, branch: 'boys', isActive: true }]
    ).ok,
    true
  );
  assert.equal(
    validateSectionInput(
      { gradeLevelId: 'GRD-10', name: 'ب', code: '1/ث-أ', capacity: 35, roomHall: 'قاعة 2', shift: 'morning', branch: 'boys' },
      [{ id: 's1', gradeLevelId: 'GRD-10', name: 'أ', code: '1/ث-أ', shift: 'morning', roomHall: 'قاعة 1', capacity: 35, homeroomTeacherId: null, branch: 'boys', isActive: true }]
    ).ok,
    false
  );
  assert.equal(
    validateSectionInput(
      { gradeLevelId: 'GRD-10', name: 'ج', code: '1/ث-ج', capacity: 0, roomHall: 'قاعة 3', shift: 'morning', branch: 'boys' },
      []
    ).ok,
    false
  );

  const invalidCfg: GradeSubjectConfig = {
    id: buildGradeSubjectConfigId('GRD-10', 'math'),
    gradeLevelId: 'GRD-10',
    subjectKey: 'math',
    isActive: true,
    weeklyHours: 5,
    maxScore: 100,
    minPassingScore: 50,
    term1CourseworkMax: 20,
    term1ExamMax: 25,
    term2CourseworkMax: 20,
    term2ExamMax: 30,
    isCountedInTotal: true,
  };
  assert.equal(validateGradeSubjectConfig(invalidCfg).ok, false);
  invalidCfg.term1ExamMax = 30;
  assert.equal(validateGradeSubjectConfig(invalidCfg).ok, true);
});

test('syncLegacyProjectionsFromAcademicConfig and GradesConfigRepository stay consistent', () => {
  const legacy = makeLegacyFixture();
  const migrated = migrateLegacyToAcademicStructure(legacy);
  const snapshot: AcademicStructureSnapshot = {
    ...migrated,
    classes: [],
    subjects: [],
    textbookSubjects: [],
  };

  // Add an uncounted elective subject to GRD-10 and customize math maxScore on GRD-10
  snapshot.subjectCatalog.push({
    key: 'art',
    name: 'التربية الفنية',
    defaultWeeklyHours: 2,
    hasTextbook: false,
    isActive: true,
  });
  snapshot.gradeSubjectConfigs.push({
    id: buildGradeSubjectConfigId('GRD-10', 'art'),
    gradeLevelId: 'GRD-10',
    subjectKey: 'art',
    isActive: true,
    weeklyHours: 2,
    maxScore: 50,
    minPassingScore: 25,
    term1CourseworkMax: 10,
    term1ExamMax: 15,
    term2CourseworkMax: 10,
    term2ExamMax: 15,
    isCountedInTotal: false,
  });

  const math10 = snapshot.gradeSubjectConfigs.find(
    (c) => c.gradeLevelId === 'GRD-10' && c.subjectKey === 'math'
  )!;
  math10.maxScore = 120;
  math10.minPassingScore = 60;
  math10.term1CourseworkMax = 24;
  math10.term1ExamMax = 36;
  math10.term2CourseworkMax = 24;
  math10.term2ExamMax = 36;

  syncLegacyProjectionsFromAcademicConfig(snapshot);

  assert.equal(snapshot.classes.length, 2);
  assert.equal(snapshot.subjects.length, 3);
  assert.equal(snapshot.textbookSubjects.length, 2); // art hasTextbook=false

  // Total max score for GRD-10 excludes `art` (isCountedInTotal=false)
  assert.equal(GradesConfigRepository.getTotalMaxScoreForGrade(snapshot, 'GRD-10'), 120);

  // Section 1/ث-أ gets custom math cols reflecting term1CourseworkMax=24 and term1ExamMax=36
  const sec10Subjects = GradesConfigRepository.getSubjectRecordsForSectionCode(snapshot, '1/ث-أ');
  const mathRec = sec10Subjects.find((s) => s.key === 'math')!;
  const colSum = mathRec.cols.reduce((sum, c) => sum + c.max, 0);
  assert.equal(colSum, 60); // 24 coursework + 36 term1 exam

  // Rollover chain resolution
  const nextFrom10 = GradesConfigRepository.getNextGradeForRollover(snapshot, 'GRD-10');
  assert.equal(nextFrom10?.id, 'GRD-11-SCI');
  assert.equal(GradesConfigRepository.getNextGradeForRollover(snapshot, 'GRD-12-SCI'), null);
});
