import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeneralCommitteeGuideRows,
  canAccessControlSecrets,
  checkSamePeriodRoomConflict,
  createDefaultBuildings,
  createDefaultPeriods,
  distributeExamGroup,
  generateSeatNumbers,
  generateSecretCodes,
  getDefaultSeatRangesMap,
  syncRoomsFromClasses,
} from './examLogic';
import type { GradeClassRecord, StudentRecord, SubjectRecord } from './types';

function makeStudent(
  id: string,
  name: string,
  gradeNum: number,
  grade: string,
  seat: number | null = null
): StudentRecord {
  return {
    id,
    name,
    gender: 'ذكر',
    dob: '2014-01-01',
    gradeNum,
    grade,
    branch: 'boys',
    status: 'مستجد',
    guardianName: 'ولي أمر',
    guardianPhone: '0550000000',
    medical: '',
    seat,
    secret: null,
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: 'A1',
    archiveDeadline: null,
    archiveOverdue: false,
  };
}

test('imports classrooms (1-12) into spaced exam rooms and supports building/room toggles', () => {
  const classes: GradeClassRecord[] = [
    { id: 'C4', code: '4/ب - أ', label: 'الصف الرابع (4/ب - أ)', stage: 'أساسي', gradeNum: 4, branch: 'boys', capacity: 35, location: 'مبنى الأساسي · الدور الأول' },
    { id: 'C12', code: '3/ث - أ', label: 'الصف الثالث ثانوي (3/ث - أ)', stage: 'ثانوي', gradeNum: 12, branch: 'boys', capacity: 30, location: 'مبنى البنين · الدور الثاني' },
  ];
  const buildings = createDefaultBuildings();
  const rooms = syncRoomsFromClasses(classes, buildings, []);
  assert.equal(rooms.length, 2);
  assert.equal(rooms[0].regularCapacity, 35);
  assert.equal(rooms[0].examCapacity, 20);
  assert.equal(rooms[0].buildingId, 'BLD-A');
  assert.equal(rooms[1].buildingId, 'BLD-B');

  // Preserve custom examCapacity when syncing classes again
  rooms[0].examCapacity = 24;
  rooms[0].enabled = false;
  const resynced = syncRoomsFromClasses(classes, buildings, rooms);
  assert.equal(resynced[0].examCapacity, 24);
  assert.equal(resynced[0].enabled, false);
});

test('Round-Robin equal distribution splits 24-seat room 8+8+8 across 3 grades with alternating columns', () => {
  const classes: GradeClassRecord[] = [
    { id: 'C4', code: '4/ب - أ', label: 'الصف الرابع', stage: 'أساسي', gradeNum: 4, branch: 'boys', capacity: 40 },
    { id: 'C5', code: '5/ب - أ', label: 'الصف الخامس', stage: 'أساسي', gradeNum: 5, branch: 'boys', capacity: 40 },
    { id: 'C6', code: '6/ب - أ', label: 'الصف السادس', stage: 'أساسي', gradeNum: 6, branch: 'boys', capacity: 40 },
  ];
  const buildings = createDefaultBuildings();
  const rooms = syncRoomsFromClasses(classes, buildings, []);
  rooms[0].examCapacity = 24;
  rooms[0].columnsCount = 3;
  rooms[1].examCapacity = 24;
  rooms[1].columnsCount = 3;

  const students: StudentRecord[] = [];
  for (let i = 1; i <= 10; i++) {
    students.push(makeStudent(`S4-${i}`, `طالب رابع ${i}`, 4, '4/ب - أ', 4000 + i));
    students.push(makeStudent(`S5-${i}`, `طالب خامس ${i}`, 5, '5/ب - أ', 5000 + i));
    students.push(makeStudent(`S6-${i}`, `طالب سادس ${i}`, 6, '6/ب - أ', 6000 + i));
  }

  const periods = createDefaultPeriods();
  const group = {
    id: 'G-PRI',
    name: 'دمج رابع + خامس + سادس',
    periodId: periods[0].id,
    gradeNums: [4, 5, 6],
    roomIds: [rooms[0].id, rooms[1].id],
    sortMode: 'seat_asc' as const,
    mergeSections: true,
    genderMode: 'all' as const,
    excludeIsolated: true,
  };

  const res = distributeExamGroup({
    group,
    allGroups: [group],
    students,
    classes,
    rooms,
    buildings,
    subjects: [],
    seatRangeStarts: getDefaultSeatRangesMap(),
    perSubjectSecret: false,
    existingAssignments: [],
    existingCommittees: [],
    rng: () => 0.42,
  });

  assert.equal(res.error, undefined);
  assert.equal(res.groupPlacedCount, 30);
  assert.equal(res.unplacedStudents.length, 0);

  // Room 1 (capacity 24) MUST contain 8 from Grade 4 + 8 from Grade 5 + 8 from Grade 6
  const comm1 = res.committees[0];
  assert.equal(comm1.assignedCount, 24);
  assert.deepEqual(
    comm1.gradeBreakdown.map((g) => g.count),
    [8, 8, 8]
  );

  // Verify column alternation inside Committee 1: no adjacent horizontal desk neighbors share the same grade!
  const comm1Seats = res.assignments
    .filter((a) => a.committeeNumber === comm1.committeeNumber)
    .sort((a, b) => a.deskIndex - b.deskIndex);
  for (let i = 0; i < comm1Seats.length - 1; i++) {
    if (comm1Seats[i].rowIndex === comm1Seats[i + 1].rowIndex) {
      assert.notEqual(comm1Seats[i].gradeNum, comm1Seats[i + 1].gradeNum);
    }
  }
});

test('multi-period reuse shares identical rooms across Period 1 and Period 2 without conflict', () => {
  const classes: GradeClassRecord[] = [
    { id: 'C4', code: '4/ب - أ', label: 'الرابع', stage: 'أساسي', gradeNum: 4, branch: 'boys', capacity: 35 },
    { id: 'C10', code: '1/ث - أ', label: 'الأول ثانوي', stage: 'ثانوي', gradeNum: 10, branch: 'boys', capacity: 35 },
  ];
  const buildings = createDefaultBuildings();
  const rooms = syncRoomsFromClasses(classes, buildings, []);
  const periods = createDefaultPeriods();

  const p1Group = {
    id: 'G1',
    name: 'فترة 1',
    periodId: periods[0].id,
    gradeNums: [4],
    roomIds: [rooms[0].id],
    sortMode: 'alpha' as const,
    mergeSections: true,
    genderMode: 'all' as const,
    excludeIsolated: true,
  };
  const p2Group = {
    id: 'G2',
    name: 'فترة 2',
    periodId: periods[1].id,
    gradeNums: [10],
    roomIds: [rooms[0].id], // exact same room reused in Period 2!
    sortMode: 'alpha' as const,
    mergeSections: true,
    genderMode: 'all' as const,
    excludeIsolated: true,
  };

  assert.equal(checkSamePeriodRoomConflict([p1Group, p2Group], periods[1].id, p2Group.id, rooms[0].id), undefined);

  const students = [
    makeStudent('A1', 'أحمد', 4, '4/ب - أ', 4001),
    makeStudent('B1', 'بندر', 10, '1/ث - أ', 10001),
  ];

  const r1 = distributeExamGroup({
    group: p1Group,
    allGroups: [p1Group, p2Group],
    students,
    classes,
    rooms,
    buildings,
    subjects: [],
    seatRangeStarts: getDefaultSeatRangesMap(),
    perSubjectSecret: false,
    existingAssignments: [],
    existingCommittees: [],
    rng: () => 0.3,
  });
  const r2 = distributeExamGroup({
    group: p2Group,
    allGroups: [p1Group, p2Group],
    students,
    classes,
    rooms,
    buildings,
    subjects: [],
    seatRangeStarts: getDefaultSeatRangesMap(),
    perSubjectSecret: false,
    existingAssignments: r1.assignments,
    existingCommittees: r1.committees,
    rng: () => 0.7,
  });

  assert.equal(r2.assignments.length, 2);
  assert.equal(r2.committees.length, 2);
  const guide = buildGeneralCommitteeGuideRows(r2.committees, periods);
  assert.equal(guide.length, 2);
  assert.match(guide[0].seatRangeText, /4001/);
  assert.match(guide[1].seatRangeText, /10001/);
});

test('auto-generates grade-based seat ranges, unique per-subject secrets, and enforces control chief RBAC', () => {
  const classes: GradeClassRecord[] = [
    { id: 'C4', code: '4/ب - أ', label: 'الرابع', stage: 'أساسي', gradeNum: 4, branch: 'boys', capacity: 35 },
    { id: 'C12', code: '3/ث - أ', label: 'الثالث ثانوي', stage: 'ثانوي', gradeNum: 12, branch: 'boys', capacity: 35 },
  ];
  const students = [
    makeStudent('ST-1', 'ياسر', 4, '4/ب - أ'),
    makeStudent('ST-2', 'أحمد', 4, '4/ب - أ'),
    makeStudent('ST-3', 'خالد', 12, '3/ث - أ'),
  ];
  const seatRes = generateSeatNumbers(students, classes, { 4: 4001, 12: 12001 }, []);
  assert.equal(seatRes.studentSeatMap.get('ST-2'), 4001); // أحمد comes alphabetically before ياسر
  assert.equal(seatRes.studentSeatMap.get('ST-1'), 4002);
  assert.equal(seatRes.studentSeatMap.get('ST-3'), 12001);

  const subjects: SubjectRecord[] = [
    { key: 'math', name: 'رياضيات', weeklyHours: 5, gradeCodes: ['3/ث - أ'], cols: [], hasTextbook: true },
    { key: 'physics', name: 'فيزياء', weeklyHours: 4, gradeCodes: ['3/ث - أ'], cols: [], hasTextbook: true },
  ];
  let seed = 17;
  const detRng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const secrets = generateSecretCodes(students, subjects, true, detRng);
  const s1 = secrets.get('ST-1')!;
  const s3 = secrets.get('ST-3')!;
  assert.ok(s1.subjectSecrets.math);
  assert.ok(s1.subjectSecrets.physics);
  assert.notEqual(s1.subjectSecrets.math, s1.subjectSecrets.physics);
  assert.notEqual(s1.secretCode, s3.secretCode);

  assert.equal(canAccessControlSecrets('principal'), true);
  assert.equal(canAccessControlSecrets('supervisor'), true);
  assert.equal(canAccessControlSecrets('teacher'), false);
  assert.equal(canAccessControlSecrets('accountant'), false);
});
