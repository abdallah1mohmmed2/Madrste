import { getDefaultGradeLabel, normalizeArabic } from './logic';
import type {
  ExamBuilding,
  ExamCommitteeSummary,
  ExamDistributionGroup,
  ExamPeriod,
  ExamRoom,
  ExamSeatAssignment,
  ExamSortMode,
  GradeClassRecord,
  StudentRecord,
  SubjectRecord,
  UserRole,
} from './types';

export function resolveStudentGradeNum(
  student: Pick<StudentRecord, 'grade' | 'gradeNum'>,
  classes: Array<Pick<GradeClassRecord, 'code' | 'gradeNum'>>
): number {
  const matched = classes.find((c) => c.code === student.grade);
  if (matched) return matched.gradeNum;
  return student.gradeNum;
}

export function getGradeDefaultSeatStart(gradeNum: number): number {
  return gradeNum * 1000 + 1;
}

export function getDefaultSeatRangesMap(): Record<number, number> {
  const map: Record<number, number> = {};
  for (let g = 1; g <= 12; g++) {
    map[g] = getGradeDefaultSeatStart(g);
  }
  return map;
}

export function canAccessControlSecrets(role: UserRole): boolean {
  return role === 'principal' || role === 'supervisor';
}

function inferBuildingAndFloor(cls: GradeClassRecord): { buildingId: string; floor: string } {
  const loc = cls.location || '';
  let floor = 'الدور الأرضي';
  if (loc.includes('الثالث')) floor = 'الدور الثالث';
  else if (loc.includes('الثاني')) floor = 'الدور الثاني';
  else if (loc.includes('الأول')) floor = 'الدور الأول';
  else if (cls.gradeNum >= 10) floor = 'الدور الثاني';
  else if (cls.gradeNum >= 7) floor = 'الدور الأول';

  if (cls.branch === 'girls' || loc.includes('البنات')) {
    return { buildingId: 'BLD-GIRLS', floor };
  }
  if (cls.stage === 'أساسي' || loc.includes('الأساسي')) {
    return { buildingId: 'BLD-A', floor };
  }
  return { buildingId: 'BLD-B', floor };
}

export function computeExamSpacingCapacity(regularCapacity: number): number {
  const clean = Math.max(8, Math.round(regularCapacity || 30));
  return Math.max(6, Math.min(28, Math.round((clean * 0.58) / 2) * 2));
}

export function createDefaultBuildings(): ExamBuilding[] {
  return [
    { id: 'BLD-A', name: 'المبنى أ - الأساسي', branchScope: 'boys', enabled: true },
    { id: 'BLD-B', name: 'المبنى ب - الأساسي الأعلى والثانوي', branchScope: 'boys', enabled: true },
    { id: 'BLD-GIRLS', name: 'المبنى ج - مبنى البنات / الملحق', branchScope: 'girls', enabled: true },
  ];
}

export function syncRoomsFromClasses(
  classes: GradeClassRecord[],
  buildings: ExamBuilding[],
  existingRooms: ExamRoom[]
): ExamRoom[] {
  const bySource = new Map<string, ExamRoom>();
  for (const r of existingRooms) {
    if (r.sourceClassId) bySource.set(r.sourceClassId, r);
  }

  const fallbackBuildingId = buildings[0]?.id || 'BLD-A';
  const result: ExamRoom[] = [];
  const handledIds = new Set<string>();

  for (const cls of classes) {
    const prev = bySource.get(cls.id);
    if (prev) {
      result.push({
        ...prev,
        code: cls.code,
        regularCapacity: cls.capacity,
      });
      handledIds.add(prev.id);
    } else {
      const { buildingId, floor } = inferBuildingAndFloor(cls);
      const validBuilding = buildings.some((b) => b.id === buildingId) ? buildingId : fallbackBuildingId;
      const room: ExamRoom = {
        id: `RM-${cls.id}`,
        sourceClassId: cls.id,
        code: cls.code,
        name: `قاعة (${cls.code})`,
        buildingId: validBuilding,
        floor,
        regularCapacity: cls.capacity,
        examCapacity: computeExamSpacingCapacity(cls.capacity),
        columnsCount: 3,
        enabled: true,
      };
      result.push(room);
      handledIds.add(room.id);
    }
  }

  for (const r of existingRooms) {
    if (!handledIds.has(r.id) && !r.sourceClassId) {
      result.push(r);
    }
  }

  return result;
}

export function createDefaultPeriods(): ExamPeriod[] {
  return [
    {
      id: 'PER-1',
      name: 'الفترة الأولى (صباحي)',
      shiftLabel: 'صباحي',
      startTime: '08:00',
      endTime: '10:00',
      examDate: '2026-12-28',
    },
    {
      id: 'PER-2',
      name: 'الفترة الثانية (مسائي / فترية)',
      shiftLabel: 'فترة ثانية',
      startTime: '10:30',
      endTime: '12:30',
      examDate: '2026-12-28',
    },
  ];
}

export function checkSamePeriodRoomConflict(
  groups: ExamDistributionGroup[],
  periodId: string,
  currentGroupId: string,
  roomId: string
): ExamDistributionGroup | undefined {
  return groups.find(
    (g) => g.periodId === periodId && g.id !== currentGroupId && g.roomIds.includes(roomId)
  );
}

function shuffleWithRng<T>(arr: T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function sortStudentsForExam(
  students: StudentRecord[],
  classes: GradeClassRecord[],
  sortMode: ExamSortMode,
  mergeSections: boolean,
  rng: () => number = Math.random
): StudentRecord[] {
  if (sortMode === 'random') {
    return shuffleWithRng(students, rng);
  }
  if (sortMode === 'seat_asc') {
    return [...students].sort((a, b) => {
      const sa = a.seat ?? 999999;
      const sb = b.seat ?? 999999;
      if (sa !== sb) return sa - sb;
      return normalizeArabic(a.name).localeCompare(normalizeArabic(b.name), 'ar');
    });
  }

  // sortMode === 'alpha'
  return [...students].sort((a, b) => {
    const ga = resolveStudentGradeNum(a, classes);
    const gb = resolveStudentGradeNum(b, classes);
    if (ga !== gb) return ga - gb;
    if (!mergeSections && a.grade !== b.grade) {
      return normalizeArabic(a.grade).localeCompare(normalizeArabic(b.grade), 'ar');
    }
    return normalizeArabic(a.name).localeCompare(normalizeArabic(b.name), 'ar');
  });
}

export function generateSecretCodes(
  students: StudentRecord[],
  subjects: SubjectRecord[],
  perSubjectSecret: boolean,
  rng: () => number = Math.random
): Map<string, { secretCode: string; subjectSecrets: Record<string, string> }> {
  const totalCodesNeeded = perSubjectSecret
    ? Math.max(1, students.length) * Math.max(2, subjects.length + 1)
    : Math.max(1, students.length);
  const useFiveDigits = totalCodesNeeded > 4000;
  const minVal = useFiveDigits ? 10000 : 1000;
  const span = useFiveDigits ? 89999 : 8999;

  const used = new Set<string>();
  const nextUniqueCode = (): string => {
    let attempts = 0;
    while (attempts < 50000) {
      attempts++;
      const code = String(minVal + Math.floor(rng() * span));
      if (!used.has(code)) {
        used.add(code);
        return code;
      }
    }
    // Fallback deterministic non-colliding increment
    let seq = minVal;
    while (used.has(String(seq))) seq++;
    used.add(String(seq));
    return String(seq);
  };

  const out = new Map<string, { secretCode: string; subjectSecrets: Record<string, string> }>();
  for (const st of students) {
    const primary = nextUniqueCode();
    const subjectSecrets: Record<string, string> = {};
    if (perSubjectSecret) {
      for (const sub of subjects) {
        subjectSecrets[sub.key] = nextUniqueCode();
      }
    }
    out.set(st.id, { secretCode: primary, subjectSecrets });
  }
  return out;
}

export function generateSeatNumbers(
  students: StudentRecord[],
  classes: GradeClassRecord[],
  seatRangeStarts: Record<number, number>,
  existingAssignments: ExamSeatAssignment[]
): {
  studentSeatMap: Map<string, number>;
  updatedAssignments: ExamSeatAssignment[];
  totalAssigned: number;
} {
  const eligible = students.filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد');
  const byGrade = new Map<number, StudentRecord[]>();

  for (const st of eligible) {
    const g = resolveStudentGradeNum(st, classes);
    const list = byGrade.get(g) || [];
    list.push(st);
    byGrade.set(g, list);
  }

  const studentSeatMap = new Map<string, number>();
  let totalAssigned = 0;

  const sortedGrades = Array.from(byGrade.keys()).sort((a, b) => a - b);
  for (const g of sortedGrades) {
    const baseStart = seatRangeStarts[g] || getGradeDefaultSeatStart(g);
    const list = (byGrade.get(g) || []).sort((a, b) => {
      if (a.grade !== b.grade) return normalizeArabic(a.grade).localeCompare(normalizeArabic(b.grade), 'ar');
      return normalizeArabic(a.name).localeCompare(normalizeArabic(b.name), 'ar');
    });
    list.forEach((st, idx) => {
      studentSeatMap.set(st.id, baseStart + idx);
      totalAssigned++;
    });
  }

  const updatedAssignments = existingAssignments.map((a) => ({
    ...a,
    seatNumber: studentSeatMap.get(a.studentId) ?? a.seatNumber,
  }));

  return { studentSeatMap, updatedAssignments, totalAssigned };
}

export interface DistributeExamGroupResult {
  assignments: ExamSeatAssignment[];
  committees: ExamCommitteeSummary[];
  unplacedStudents: StudentRecord[];
  groupPlacedCount: number;
  error?: string;
}

export function distributeExamGroup(params: {
  group: ExamDistributionGroup;
  allGroups: ExamDistributionGroup[];
  students: StudentRecord[];
  classes: GradeClassRecord[];
  rooms: ExamRoom[];
  buildings: ExamBuilding[];
  subjects: SubjectRecord[];
  seatRangeStarts: Record<number, number>;
  perSubjectSecret: boolean;
  existingAssignments: ExamSeatAssignment[];
  existingCommittees: ExamCommitteeSummary[];
  rng?: () => number;
}): DistributeExamGroupResult {
  const {
    group,
    students,
    classes,
    rooms,
    buildings,
    subjects,
    seatRangeStarts,
    perSubjectSecret,
    existingAssignments,
    existingCommittees,
    rng = Math.random,
  } = params;

  if (group.gradeNums.length === 0) {
    return {
      assignments: existingAssignments,
      committees: existingCommittees,
      unplacedStudents: [],
      groupPlacedCount: 0,
      error: 'يرجى تحديد صف دراسي واحد على الأقل داخل مجموعة التوزيع',
    };
  }

  const enabledBuildingsSet = new Set(buildings.filter((b) => b.enabled).map((b) => b.id));
  const selectedRooms = rooms.filter(
    (r) => group.roomIds.includes(r.id) && r.enabled && enabledBuildingsSet.has(r.buildingId)
  );

  if (selectedRooms.length === 0) {
    return {
      assignments: existingAssignments,
      committees: existingCommittees,
      unplacedStudents: [],
      groupPlacedCount: 0,
      error: 'لا توجد قاعات مفعّلة مختارة لهذه المجموعة في هذه الفترة',
    };
  }

  const selectedGrades = [...group.gradeNums].sort((a, b) => a - b);
  const eligibleStudents = students.filter((st) => {
    if (group.excludeIsolated && (st.status === 'منقول' || st.status === 'مستبعد')) return false;
    if (group.genderMode === 'boys' && st.gender !== 'ذكر') return false;
    if (group.genderMode === 'girls' && st.gender !== 'أنثى') return false;
    const gNum = resolveStudentGradeNum(st, classes);
    return selectedGrades.includes(gNum);
  });

  if (eligibleStudents.length === 0) {
    return {
      assignments: existingAssignments,
      committees: existingCommittees,
      unplacedStudents: [],
      groupPlacedCount: 0,
      error: 'لا يوجد طلاب مستوفون لشروط الصفوف والفلاتر المختارة',
    };
  }

  // Ensure every eligible student has a valid seat number and secret code
  const nextSeatCursor = new Map<number, number>();
  for (const g of selectedGrades) {
    nextSeatCursor.set(g, seatRangeStarts[g] || getGradeDefaultSeatStart(g));
  }
  const secretMap = generateSecretCodes(eligibleStudents, subjects, perSubjectSecret, rng);

  // Organize and sort per-grade buckets independently for Round-Robin fairness
  const buckets = new Map<number, StudentRecord[]>();
  for (const g of selectedGrades) {
    const rawBucket = eligibleStudents.filter((st) => resolveStudentGradeNum(st, classes) === g);
    if (rawBucket.length > 0) {
      buckets.set(g, sortStudentsForExam(rawBucket, classes, group.sortMode, group.mergeSections, rng));
    }
  }

  // Remove old assignments/committees ONLY for this specific groupId (keeps other periods & other groups untouched!)
  const preservedAssignments = existingAssignments.filter((a) => a.groupId !== group.id);
  const preservedCommittees = existingCommittees.filter((c) => c.groupId !== group.id);

  // Determine committee numbering inside this period
  const maxPeriodCommNum = preservedCommittees
    .filter((c) => c.periodId === group.periodId)
    .reduce((m, c) => Math.max(m, c.committeeNumber), 0);
  let nextCommNum = maxPeriodCommNum + 1;

  const newAssignments: ExamSeatAssignment[] = [];
  const newCommittees: ExamCommitteeSummary[] = [];

  for (const room of selectedRooms) {
    const activeGrades = selectedGrades.filter((g) => (buckets.get(g)?.length || 0) > 0);
    if (activeGrades.length === 0) break;

    const capacity = Math.max(1, room.examCapacity);
    const numCols = Math.max(1, room.columnsCount || 3);

    // Compute fair Round-Robin quota per active grade inside this room
    const baseQuota = Math.floor(capacity / activeGrades.length);
    const remainder = capacity % activeGrades.length;
    const targetTake = new Map<number, number>();
    activeGrades.forEach((g, idx) => {
      targetTake.set(g, baseQuota + (idx < remainder ? 1 : 0));
    });

    // Pull students up to quota, then fill any remaining slack if a bucket exhausted early
    const roomGradePicks = new Map<number, StudentRecord[]>();
    let pickedTotal = 0;

    for (const g of activeGrades) {
      const b = buckets.get(g) || [];
      const want = targetTake.get(g) || 0;
      const takeCount = Math.min(want, b.length);
      roomGradePicks.set(g, b.splice(0, takeCount));
      pickedTotal += takeCount;
    }

    // Fill unused capacity round-robin from remaining buckets
    let loopGuard = 0;
    while (pickedTotal < capacity && loopGuard < capacity * 2) {
      loopGuard++;
      let progressed = false;
      for (const g of activeGrades) {
        if (pickedTotal >= capacity) break;
        const b = buckets.get(g) || [];
        if (b.length > 0) {
          const picked = roomGradePicks.get(g) || [];
          picked.push(b.shift()!);
          roomGradePicks.set(g, picked);
          pickedTotal++;
          progressed = true;
        }
      }
      if (!progressed) break;
    }

    if (pickedTotal === 0) continue;

    // Interleave students across grades (Column-Alternating Anti-Cheating Layout):
    // Cycling [g0, g1, g2, g0, g1, g2...] prevents same-grade neighbors along rows!
    const interleaved: StudentRecord[] = [];
    const pickCursors = new Map<number, number>(activeGrades.map((g) => [g, 0]));
    while (interleaved.length < pickedTotal) {
      let pushed = false;
      for (const g of activeGrades) {
        const list = roomGradePicks.get(g) || [];
        const cur = pickCursors.get(g) || 0;
        if (cur < list.length) {
          interleaved.push(list[cur]);
          pickCursors.set(g, cur + 1);
          pushed = true;
        }
      }
      if (!pushed) break;
    }

    const commNum = nextCommNum++;
    const building = buildings.find((b) => b.id === room.buildingId);
    const buildingName = building?.name || 'مبنى الاختبارات';
    const commName = `لجنة رقم (${commNum}) - ${room.name}`;

    const gradeRangeMap = new Map<number, { minSeat: number; maxSeat: number }>();

    interleaved.forEach((st, idx) => {
      const g = resolveStudentGradeNum(st, classes);
      const fallbackSeat = nextSeatCursor.get(g) || getGradeDefaultSeatStart(g);
      const seatNum = st.seat ?? fallbackSeat;
      if (st.seat === null) {
        nextSeatCursor.set(g, fallbackSeat + 1);
      }
      const sec = secretMap.get(st.id) || { secretCode: st.secret || '1001', subjectSecrets: {} };
      const deskIndex = idx + 1;
      const rowIndex = Math.floor(idx / numCols) + 1;
      const colIndex = (idx % numCols) + 1;

      const curRange = gradeRangeMap.get(g);
      if (!curRange) {
        gradeRangeMap.set(g, { minSeat: seatNum, maxSeat: seatNum });
      } else {
        curRange.minSeat = Math.min(curRange.minSeat, seatNum);
        curRange.maxSeat = Math.max(curRange.maxSeat, seatNum);
      }

      newAssignments.push({
        studentId: st.id,
        studentName: st.name,
        gradeNum: g,
        gradeCode: st.grade,
        gender: st.gender,
        seatNumber: seatNum,
        secretCode: sec.secretCode,
        subjectSecrets: sec.subjectSecrets,
        periodId: group.periodId,
        groupId: group.id,
        roomId: room.id,
        committeeNumber: commNum,
        committeeName: commName,
        buildingName,
        floor: room.floor,
        deskIndex,
        rowIndex,
        colIndex,
      });
    });

    const gradeBreakdown = activeGrades
      .map((g) => ({
        gradeNum: g,
        gradeLabel: getDefaultGradeLabel(g),
        count: (roomGradePicks.get(g) || []).length,
        quota: targetTake.get(g) || 0,
      }))
      .filter((x) => x.count > 0);

    const seatRangeByGrade = Array.from(gradeRangeMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([g, rngSeats]) => ({
        gradeNum: g,
        gradeLabel: getDefaultGradeLabel(g),
        minSeat: rngSeats.minSeat,
        maxSeat: rngSeats.maxSeat,
      }));

    newCommittees.push({
      committeeNumber: commNum,
      roomId: room.id,
      roomName: room.name,
      buildingId: room.buildingId,
      buildingName,
      floor: room.floor,
      periodId: group.periodId,
      groupId: group.id,
      examCapacity: room.examCapacity,
      columnsCount: numCols,
      assignedCount: interleaved.length,
      gradeBreakdown,
      seatRangeByGrade,
    });
  }

  const unplacedStudents: StudentRecord[] = [];
  for (const g of selectedGrades) {
    unplacedStudents.push(...(buckets.get(g) || []));
  }

  return {
    assignments: [...preservedAssignments, ...newAssignments],
    committees: [...preservedCommittees, ...newCommittees].sort((a, b) => a.committeeNumber - b.committeeNumber),
    unplacedStudents,
    groupPlacedCount: newAssignments.length,
  };
}

export interface CommitteeGuideRow {
  committeeNumber: number;
  roomName: string;
  buildingName: string;
  floor: string;
  periodName: string;
  gradesSummary: string;
  seatRangeText: string;
  assignedCount: number;
  examCapacity: number;
}

export function buildGeneralCommitteeGuideRows(
  committees: ExamCommitteeSummary[],
  periods: ExamPeriod[]
): CommitteeGuideRow[] {
  return [...committees]
    .sort((a, b) => {
      if (a.periodId !== b.periodId) return a.periodId.localeCompare(b.periodId);
      return a.committeeNumber - b.committeeNumber;
    })
    .map((c) => {
      const p = periods.find((x) => x.id === c.periodId);
      const gradesSummary = c.gradeBreakdown.map((g) => `${g.gradeLabel} (${g.count})`).join(' + ');
      const seatRangeText = c.seatRangeByGrade
        .map((r) =>
          r.minSeat === r.maxSeat
            ? `${r.gradeLabel}: ${r.minSeat}`
            : `${r.gradeLabel}: من ${r.minSeat} إلى ${r.maxSeat}`
        )
        .join(' | ');
      return {
        committeeNumber: c.committeeNumber,
        roomName: c.roomName,
        buildingName: c.buildingName,
        floor: c.floor,
        periodName: p?.name || c.periodId,
        gradesSummary,
        seatRangeText,
        assignedCount: c.assignedCount,
        examCapacity: c.examCapacity,
      };
    });
}
