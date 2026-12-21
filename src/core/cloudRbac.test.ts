import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInviteCode,
  buildInviteId,
  buildInviteJoinUrl,
  buildRecordShardId,
  canAccessRouteForCloudRole,
  chunkArray,
  cloudRoleToAppRole,
  computeDeletedIds,
  computeEffectiveDeletions,
  decodeChunkedRecord,
  encodeRecordForStorage,
  estimateUtf8Bytes,
  filterGradebookRowsForMember,
  filterStudentsForMember,
  getReadableRecordKeys,
  getWritableRecordKeys,
  hasSyncConflict,
  isChunkedRecordManifest,
  isRetryableSyncError,
  mergeByIdForTeacher,
  mergeNestedMapForTeacher,
  nextRetryDelayMs,
  parseInviteCode,
  resolveCloudAccessState,
  validateInvitePayload,
  type CloudMemberRecord,
} from './cloudRbac';
import type { StudentRecord } from './types';

function makeStudent(id: string, grade: string): StudentRecord {
  return {
    id,
    name: `طالب ${id}`,
    gender: 'ذكر',
    dob: '2010-01-01',
    gradeNum: 1,
    grade,
    branch: 'boys',
    status: 'مستجد',
    seatNo: id,
    secretNo: `S-${id}`,
    room: '1',
    guardian: 'ولي أمر',
    phone: '777000000',
    address: { governorate: 'صنعاء', district: 'التحرير', uzlah: '-', village: '-' },
    healthNotes: '',
    missingDocs: 0,
  } as unknown as StudentRecord;
}

test('enforces strict route isolation by cloud role', () => {
  assert.equal(canAccessRouteForCloudRole('principal', 'audit'), true);
  assert.equal(canAccessRouteForCloudRole('principal', 'finance'), true);

  assert.equal(canAccessRouteForCloudRole('teacher', 'gradebook'), true);
  assert.equal(canAccessRouteForCloudRole('teacher', 'attendance'), true);
  assert.equal(canAccessRouteForCloudRole('teacher', 'finance'), false);
  assert.equal(canAccessRouteForCloudRole('teacher', 'control'), false);
  assert.equal(canAccessRouteForCloudRole('teacher', 'audit'), false);
  assert.equal(canAccessRouteForCloudRole('teacher', 'staff'), false);

  assert.equal(canAccessRouteForCloudRole('accountant', 'finance'), true);
  assert.equal(canAccessRouteForCloudRole('accountant', 'textbooks'), true);
  assert.equal(canAccessRouteForCloudRole('accountant', 'control'), false);
  assert.equal(canAccessRouteForCloudRole('accountant', 'gradebook'), false);

  assert.equal(canAccessRouteForCloudRole('secretary', 'archive'), true);
  assert.equal(canAccessRouteForCloudRole('secretary', 'import'), true);
  assert.equal(canAccessRouteForCloudRole('secretary', 'finance'), false);
  assert.equal(canAccessRouteForCloudRole('secretary', 'control'), false);

  assert.equal(canAccessRouteForCloudRole('supervisor', 'control'), true);
  assert.equal(canAccessRouteForCloudRole('supervisor', 'finance'), false);
});

test('enforces strict Firestore record key read/write matrices', () => {
  assert.equal(getReadableRecordKeys('teacher').includes('financeAccounts'), false);
  assert.equal(getReadableRecordKeys('teacher').includes('controlRows'), false);
  assert.equal(getReadableRecordKeys('teacher').includes('staffPayrollSlips'), false);
  assert.equal(getWritableRecordKeys('teacher').includes('gradebookRows'), true);
  assert.equal(getWritableRecordKeys('teacher').includes('classes'), false);

  assert.equal(getWritableRecordKeys('accountant').includes('financeAccounts'), true);
  assert.equal(getWritableRecordKeys('accountant').includes('staffPayrollSlips'), true);
  assert.equal(getWritableRecordKeys('accountant').includes('gradebookRows'), false);
  assert.equal(getReadableRecordKeys('accountant').includes('forensicLogs'), false);

  assert.equal(getWritableRecordKeys('secretary').includes('archiveDocs'), true);
  assert.equal(getWritableRecordKeys('secretary').includes('financeAccounts'), false);
});

test('maps secretary cloud role cleanly to legacy UserRole', () => {
  assert.equal(cloudRoleToAppRole('secretary'), 'supervisor');
  assert.equal(cloudRoleToAppRole('teacher'), 'teacher');
  assert.equal(cloudRoleToAppRole('accountant'), 'accountant');
});

test('generates and parses invite IDs, codes, and join URLs safely', () => {
  const id1 = buildInviteId('  Teacher@School.Edu ');
  const id2 = buildInviteId('teacher@school.edu');
  assert.equal(id1, id2);
  assert.match(id1, /^inv_[a-z0-9]+_[a-f0-9]{8}$/);

  const code = buildInviteCode('ws_abc123', id1);
  assert.deepEqual(parseInviteCode(code), { workspaceId: 'ws_abc123', inviteId: id1 });

  const url = buildInviteJoinUrl('https://school.app/', 'ws_abc123', id1);
  assert.deepEqual(parseInviteCode(url), { workspaceId: 'ws_abc123', inviteId: id1 });

  assert.equal(parseInviteCode('invalid'), null);
  assert.equal(parseInviteCode('ws_a:../bad'), null);
});

test('validates invite payloads and rejects malformed emails or short names', () => {
  const badEmail = validateInvitePayload({
    email: 'not-an-email',
    displayName: 'أحمد علي',
    role: 'teacher',
    assignedGrades: [],
    assignedSubjects: [],
  });
  assert.equal(badEmail.ok, false);

  const ok = validateInvitePayload({
    email: '  Sara@Example.COM ',
    displayName: '  أ. سارة خالد  ',
    role: 'teacher',
    assignedGrades: ['2/ث - أ', '2/ث - أ', ' 3/ث - ب '],
    assignedSubjects: ['الرياضيات'],
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.email, 'sara@example.com');
  assert.deepEqual(ok.grades, ['2/ث - أ', '3/ث - ب']);
});

test('scopes students and gradebook rows to assigned classes and fails closed for unassigned teachers', () => {
  const students = [
    makeStudent('1', '2/ث - أ'),
    makeStudent('2', '2/ث - ب'),
    makeStudent('3', '3/ث - أ'),
  ];
  const teacher: CloudMemberRecord = {
    workspaceId: 'ws_1',
    uid: 'u_t1',
    email: 't@school.edu',
    displayName: 'أ. معلم',
    role: 'teacher',
    status: 'active',
    assignedGrades: ['2/ث - أ'],
    assignedSubjects: ['الرياضيات'],
  };
  const unassignedTeacher: CloudMemberRecord = {
    ...teacher,
    uid: 'u_t2',
    assignedGrades: [],
  };
  const principal: CloudMemberRecord = { ...teacher, role: 'principal' };

  assert.deepEqual(
    filterStudentsForMember(students, teacher).map((s) => s.id),
    ['1']
  );
  assert.deepEqual(filterStudentsForMember(students, unassignedTeacher), []);
  assert.deepEqual(
    filterGradebookRowsForMember(
      [{ studentId: '1' }, { studentId: '2' }, { studentId: '3' }],
      students,
      unassignedTeacher
    ),
    []
  );
  assert.deepEqual(
    filterStudentsForMember(students, principal).map((s) => s.id),
    ['1', '2', '3']
  );
  assert.deepEqual(
    filterGradebookRowsForMember(
      [{ studentId: '1' }, { studentId: '2' }, { studentId: '3' }],
      students,
      teacher
    ),
    [{ studentId: '1' }]
  );
});

test('resolves mandatory cloud access states accurately', () => {
  const base = {
    authReady: true,
    hasUser: true,
    emailVerified: true,
    loadingAccess: false,
    isBootstrapAdmin: false,
    hasOwnedWorkspace: false,
    hasActiveMembership: false,
    hasSuspendedMembership: false,
    hasPendingInvites: false,
    hasPendingUrlInvite: false,
    hasFatalError: false,
  };

  assert.equal(resolveCloudAccessState({ ...base, authReady: false }), 'loading');
  assert.equal(resolveCloudAccessState({ ...base, hasUser: false }), 'signed_out');
  assert.equal(resolveCloudAccessState({ ...base, emailVerified: false }), 'unverified');
  assert.equal(resolveCloudAccessState({ ...base, loadingAccess: true }), 'loading');
  assert.equal(resolveCloudAccessState({ ...base, isBootstrapAdmin: true }), 'ready');
  assert.equal(resolveCloudAccessState({ ...base, hasOwnedWorkspace: true }), 'ready');
  assert.equal(resolveCloudAccessState({ ...base, hasActiveMembership: true }), 'ready');
  assert.equal(resolveCloudAccessState({ ...base, hasPendingInvites: true }), 'pending_invite');
  assert.equal(resolveCloudAccessState({ ...base, hasPendingUrlInvite: true }), 'pending_invite');
  assert.equal(resolveCloudAccessState({ ...base, hasSuspendedMembership: true }), 'suspended');
  assert.equal(resolveCloudAccessState({ ...base, hasFatalError: true }), 'error');
  assert.equal(resolveCloudAccessState(base), 'unauthorized');
});

test('computes safe deletions, chunks batches, and detects sync conflicts', () => {
  assert.deepEqual(computeDeletedIds(['a', 'b', 'c'], ['a', 'c']), ['b']);
  assert.deepEqual(computeDeletedIds([], ['a', 'b']), []);
  assert.deepEqual(computeDeletedIds(['a', 'b'], []), []);

  assert.deepEqual(chunkArray([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunkArray([1, 2], 0), [[1, 2]]);

  assert.equal(
    hasSyncConflict({ localDirty: false, lastPulledRemoteMs: 100, remoteUpdatedAtMs: 200 }),
    false
  );
  assert.equal(
    hasSyncConflict({ localDirty: true, lastPulledRemoteMs: 200, remoteUpdatedAtMs: 200 }),
    false
  );
  assert.equal(
    hasSyncConflict({ localDirty: true, lastPulledRemoteMs: 100, remoteUpdatedAtMs: 0 }),
    false
  );
  assert.equal(
    hasSyncConflict({ localDirty: true, lastPulledRemoteMs: 100, remoteUpdatedAtMs: 250 }),
    true
  );
  // Detects teacher/member edits via monotonic revision even if workspace updatedAtMs stayed unchanged
  assert.equal(
    hasSyncConflict({
      localDirty: true,
      lastPulledRemoteMs: 100,
      remoteUpdatedAtMs: 100,
      lastPulledRevision: 3,
      remoteRevision: 4,
    }),
    true
  );
  assert.equal(
    hasSyncConflict({
      localDirty: true,
      lastPulledRemoteMs: 100,
      remoteUpdatedAtMs: 250,
      lastPulledRevision: 4,
      remoteRevision: 4,
    }),
    false
  );
});

test('distinguishes intentional empty-list deletions from accidental local wipe', () => {
  // Accidental empty local state with NO explicit tombstones -> MUST NOT wipe cloud
  assert.deepEqual(
    computeEffectiveDeletions({
      previousSyncedIds: ['st_1', 'st_2', 'st_3'],
      currentLocalIds: [],
      explicitDeletedIds: [],
    }),
    []
  );

  // Intentional deletion of ALL records with explicit tombstones -> MUST propagate deletions
  assert.deepEqual(
    computeEffectiveDeletions({
      previousSyncedIds: ['st_1', 'st_2'],
      currentLocalIds: [],
      explicitDeletedIds: ['st_1', 'st_2'],
    }),
    ['st_1', 'st_2']
  );

  // Re-added ID present in currentLocalIds must NOT be deleted even if previously tombstoned
  assert.deepEqual(
    computeEffectiveDeletions({
      previousSyncedIds: ['st_1', 'st_2'],
      currentLocalIds: ['st_1'],
      explicitDeletedIds: ['st_1', 'st_3'],
    }).sort(),
    ['st_2', 'st_3']
  );
});

test('estimates Arabic UTF-8 bytes and transparently shards/reassembles large list & map records', () => {
  const arabicText = 'مدرسة';
  assert.ok(estimateUtf8Bytes(arabicText) > arabicText.length);
  assert.equal(buildRecordShardId(0), 'part_0000');
  assert.equal(buildRecordShardId(12), 'part_0012');

  // Small list stays single-doc
  const smallList = [{ id: 1, name: 'عمر' }];
  const smallEncoded = encodeRecordForStorage(smallList, 'list', 5000);
  assert.equal(smallEncoded.chunked, false);

  // Oversized list splits and decodes losslessly
  const bigList = Array.from({ length: 40 }, (_, i) => ({
    id: `row_${i}`,
    student: `طالب رقم ${i} - سجل درجات مفصل`,
    note: 'ملاحظة طويلة للتحقق من تقسيم المستندات في Firestore بأمان',
  }));
  const listEncoded = encodeRecordForStorage(bigList, 'list', 1200);
  assert.equal(listEncoded.chunked, true);
  if (listEncoded.chunked) {
    assert.ok(listEncoded.shards.length > 1);
    assert.equal(isChunkedRecordManifest(listEncoded.manifest), true);
    const decoded = decodeChunkedRecord(listEncoded.manifest, listEncoded.shards);
    assert.deepEqual(decoded, bigList);
  }

  // Oversized map splits and decodes losslessly
  const bigMap: Record<string, { status: string; note: string }> = {};
  for (let i = 0; i < 35; i++) {
    bigMap[`2026-12-${String(i + 1).padStart(2, '0')}_ST-${i}`] = {
      status: 'حاضر',
      note: 'سجل حضور وتفاصيل ملاحظات يومية طويلة بالعربية',
    };
  }
  const mapEncoded = encodeRecordForStorage(bigMap, 'map', 1200);
  assert.equal(mapEncoded.chunked, true);
  if (mapEncoded.chunked) {
    assert.ok(mapEncoded.shards.length > 1);
    const decodedMap = decodeChunkedRecord(mapEncoded.manifest, mapEncoded.shards);
    assert.deepEqual(decodedMap, bigMap);
  }
});

test('computes exponential reconnect backoff and classifies retryable sync errors', () => {
  assert.equal(nextRetryDelayMs(0), 5_000);
  assert.equal(nextRetryDelayMs(1), 15_000);
  assert.equal(nextRetryDelayMs(2), 45_000);
  assert.equal(nextRetryDelayMs(3), 90_000);
  assert.equal(nextRetryDelayMs(4), 120_000);
  assert.equal(nextRetryDelayMs(5), null);

  assert.equal(isRetryableSyncError({ code: 'unavailable', message: 'offline' }), true);
  assert.equal(isRetryableSyncError(new Error('Network request failed')), true);
  assert.equal(isRetryableSyncError({ code: 'permission-denied', message: 'Missing permissions' }), false);
  assert.equal(isRetryableSyncError({ code: 'unauthenticated', message: 'Sign in required' }), false);
});

test('includes newly synced AppState keys with strict RBAC boundaries', () => {
  assert.equal(getReadableRecordKeys('accountant').includes('communityProjects'), true);
  assert.equal(getWritableRecordKeys('accountant').includes('communityDonors'), true);
  assert.equal(getReadableRecordKeys('accountant').includes('communityBillingConfig'), true);
  assert.equal(getWritableRecordKeys('accountant').includes('communityBillingConfig'), true);
  assert.equal(getReadableRecordKeys('supervisor').includes('communityBillingConfig'), false);
  assert.equal(getReadableRecordKeys('teacher').includes('communityBillingConfig'), false);
  assert.equal(getReadableRecordKeys('supervisor').includes('communityProjects'), false);
  assert.equal(getReadableRecordKeys('teacher').includes('communityProjects'), false);
  assert.equal(getReadableRecordKeys('teacher').includes('staffPayrollSlips'), false);

  assert.equal(getReadableRecordKeys('teacher').includes('textbookSubjects'), true);
  assert.equal(getWritableRecordKeys('teacher').includes('textbookSubjects'), false);
  assert.equal(getWritableRecordKeys('secretary').includes('textbookSubjects'), true);
  assert.equal(getWritableRecordKeys('accountant').includes('textbookSubjects'), true);

  assert.equal(getReadableRecordKeys('supervisor').includes('pendingApprovals'), true);
  assert.equal(getWritableRecordKeys('supervisor').includes('liveRooms'), true);
  assert.equal(getWritableRecordKeys('supervisor').includes('rbacTemplates'), true);
  assert.equal(getReadableRecordKeys('teacher').includes('rbacTemplates'), false);

  assert.equal(getReadableRecordKeys('teacher').includes('workspaceSettings'), true);
  assert.equal(getWritableRecordKeys('teacher').includes('workspaceSettings'), false);
  assert.equal(getWritableRecordKeys('supervisor').includes('workspaceSettings'), true);
});

test('safely merges teacher-owned list items and nested attendance/behavior maps without clobbering others', () => {
  const remoteList = [
    { id: 'L-1', teacherId: 'T-1', text: 'old-t1' },
    { id: 'L-2', teacherId: 'T-2', text: 'keep-t2' },
    { id: 'L-3', teacherId: 'T-1', text: 'deleted-by-t1' },
  ];
  const localList = [
    { id: 'L-1', teacherId: 'T-1', text: 'updated-t1' },
    { id: 'L-4', teacherId: 'T-1', text: 'new-t1' },
  ];
  const mergedList = mergeByIdForTeacher({
    remoteItems: remoteList,
    localItems: localList,
    isOwnedByTeacher: (item) => item.teacherId === 'T-1',
  });
  assert.deepEqual(mergedList, [
    { id: 'L-1', teacherId: 'T-1', text: 'updated-t1' },
    { id: 'L-2', teacherId: 'T-2', text: 'keep-t2' },
    { id: 'L-4', teacherId: 'T-1', text: 'new-t1' },
  ]);

  const mergedDateMap = mergeNestedMapForTeacher({
    remoteMap: { '2027-01-10': { 'ST-OTHER': 'P', 'ST-MINE': 'P' } },
    localMap: { '2027-01-10': { 'ST-MINE': 'A' } },
    allowedStudentIds: new Set(['ST-MINE']),
    keyLevel: 'date_then_student',
  });
  assert.deepEqual(mergedDateMap, {
    '2027-01-10': { 'ST-OTHER': 'P', 'ST-MINE': 'A' },
  });

  const mergedBehaviorMap = mergeNestedMapForTeacher({
    remoteMap: { 'ST-OTHER': [{ id: 'B-1' }], 'ST-MINE': [{ id: 'B-OLD' }] },
    localMap: { 'ST-MINE': [{ id: 'B-NEW' }] },
    allowedStudentIds: new Set(['ST-MINE']),
    keyLevel: 'student_top',
  });
  assert.deepEqual(mergedBehaviorMap, {
    'ST-OTHER': [{ id: 'B-1' }],
    'ST-MINE': [{ id: 'B-NEW' }],
  });
});


