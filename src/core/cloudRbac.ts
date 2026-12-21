import type { RouteId, StudentRecord, UserRole } from './types';

export type CloudMemberRole =
  | 'principal'
  | 'supervisor'
  | 'accountant'
  | 'secretary'
  | 'teacher';

export type CloudMemberStatus = 'active' | 'suspended';
export type CloudInviteStatus = 'pending' | 'accepted' | 'revoked';

export interface CloudMemberRecord {
  workspaceId: string;
  uid: string;
  email: string;
  displayName: string;
  role: CloudMemberRole;
  status: CloudMemberStatus;
  assignedGrades: string[];
  assignedSubjects: string[];
  staffId?: string;
}

export interface CloudInviteRecord {
  workspaceId: string;
  inviteId: string;
  ownerId: string;
  schoolName: string;
  email: string;
  displayName: string;
  role: CloudMemberRole;
  status: CloudInviteStatus;
  assignedGrades: string[];
  assignedSubjects: string[];
  staffId?: string;
  acceptedByUid?: string;
}

export interface MemberIndexRecord {
  id: string;
  workspaceId: string;
  inviteId: string;
  ownerId: string;
  schoolName: string;
  email: string;
  role: CloudMemberRole;
  status: CloudInviteStatus | CloudMemberStatus;
}

export const CLOUD_ROLE_OPTIONS: CloudMemberRole[] = [
  'principal',
  'supervisor',
  'accountant',
  'secretary',
  'teacher',
];

export const CLOUD_RECORD_LIST_KEYS = [
  'classes',
  'subjects',
  'gradeLevels',
  'sections',
  'subjectCatalog',
  'gradeSubjectConfigs',
  'examPapers',
  'curriculumUnits',
  'subjectBooks',
  'timetable',
  'teacherDailyLogs',
  'teacherEvals',
  'dailyDutyRoster',
  'gradebookRows',
  'controlRows',
  'financeAccounts',
  'assignments',
  'reportHistory',
  'forensicLogs',
  'staffLeaveRequests',
  'staffFinancialLedger',
  'staffPayrollSlips',
  'staffEvalsHistory',
  'staffDocuments',
  'staffCustody',
  'teacherLessonLogs',
  'teacherHomework',
  'teacherNotes',
  'teacherRequests',
  'communityProjects',
  'communityDonors',
  'textbookSubjects',
  'pendingApprovals',
  'liveRooms',
  'questionBank',
  'busRoutes',
  'parentNotices',
] as const;

export const CLOUD_RECORD_MAP_KEYS = [
  'textbookCustody',
  'attendance',
  'datedAttendance',
  'datedAttendanceNotes',
  'submittedAttendanceDates',
  'periodAttendance',
  'schoolCalendar',
  'periodConfig',
  'archiveDocs',
  'examControl',
  'studentAcademicHistory',
  'studentBehaviors',
  'staffPastAssignments',
  'officialPrintPrefs',
  'certOverlayProfiles',
  'gradeAuditCommittees',
  'teacherSettings',
  'rbacTemplates',
  'workspaceSettings',
  'communityBillingConfig',
] as const;

export type CloudRecordKey =
  | (typeof CLOUD_RECORD_LIST_KEYS)[number]
  | (typeof CLOUD_RECORD_MAP_KEYS)[number];

export interface CloudRoleMeta {
  label: string;
  shortDesc: string;
  allowedRoutes: RouteId[];
  readRecordKeys: CloudRecordKey[];
  writeRecordKeys: CloudRecordKey[];
  canReadStudents: boolean;
  canWriteStudents: boolean;
  canReadStaff: boolean;
  canWriteStaff: boolean;
  canManageMembers: boolean;
}

const ALL_ROUTES: RouteId[] = [
  'dashboard',
  'students',
  'gradesManagement',
  'teacherExamBuilder',
  'curriculumRoadmap',
  'subjectBooks',
  'attendance',
  'gradebook',
  'control',
  'staff',
  'staffAttendance',
  'staffTimetable',
  'finance',
  'textbooks',
  'archive',
  'import',
  'reports',
  'audit',
  'studentProfile',
  'staffProfile',
  'parentComms',
  'transport',
];

const ALL_RECORD_KEYS: CloudRecordKey[] = [
  ...CLOUD_RECORD_LIST_KEYS,
  ...CLOUD_RECORD_MAP_KEYS,
];

const FINANCE_RECORDS: CloudRecordKey[] = [
  'financeAccounts',
  'staffFinancialLedger',
  'staffPayrollSlips',
  'communityProjects',
  'communityDonors',
  'communityBillingConfig',
];

const CONTROL_RECORDS: CloudRecordKey[] = [
  'controlRows',
  'examControl',
  'forensicLogs',
];

const STAFF_SENSITIVE_RECORDS: CloudRecordKey[] = [
  'staffLeaveRequests',
  'staffEvalsHistory',
  'staffDocuments',
  'staffCustody',
];

const ATTENDANCE_RECORDS: CloudRecordKey[] = [
  'attendance',
  'datedAttendance',
  'datedAttendanceNotes',
  'submittedAttendanceDates',
  'periodAttendance',
];

const ACADEMIC_COMMON_RECORDS: CloudRecordKey[] = [
  'classes',
  'subjects',
  'gradeLevels',
  'sections',
  'subjectCatalog',
  'gradeSubjectConfigs',
  'examPapers',
  'curriculumUnits',
  'subjectBooks',
  'gradeAuditCommittees',
  'timetable',
  'schoolCalendar',
  'periodConfig',
  'assignments',
  'dailyDutyRoster',
  'reportHistory',
  'officialPrintPrefs',
  'certOverlayProfiles',
  'textbookSubjects',
  'workspaceSettings',
];

export const CLOUD_ROLE_META: Record<CloudMemberRole, CloudRoleMeta> = {
  principal: {
    label: 'المدير العام',
    shortDesc: 'كامل الصلاحيات وإدارة الحسابات والدعوات والأقفال',
    allowedRoutes: ALL_ROUTES,
    readRecordKeys: ALL_RECORD_KEYS,
    writeRecordKeys: ALL_RECORD_KEYS,
    canReadStudents: true,
    canWriteStudents: true,
    canReadStaff: true,
    canWriteStaff: true,
    canManageMembers: true,
  },
  supervisor: {
    label: 'الوكيل / المشرف الأكاديمي',
    shortDesc: 'إدارة الطلاب والكادر والحضور والدرجات والكنترول والتقارير',
    allowedRoutes: ALL_ROUTES.filter((r) => r !== 'finance'),
    readRecordKeys: ALL_RECORD_KEYS.filter((k) => !FINANCE_RECORDS.includes(k)),
    writeRecordKeys: ALL_RECORD_KEYS.filter((k) => !FINANCE_RECORDS.includes(k)),
    canReadStudents: true,
    canWriteStudents: true,
    canReadStaff: true,
    canWriteStaff: true,
    canManageMembers: false,
  },
  accountant: {
    label: 'المحاسب المالي',
    shortDesc: 'المالية والذمم والرواتب وعُهد الكتب والتقارير المالية فقط',
    allowedRoutes: [
      'dashboard',
      'students',
      'studentProfile',
      'finance',
      'textbooks',
      'reports',
      'staff',
      'staffProfile',
      'parentComms',
      'transport',
    ],
    readRecordKeys: [
      ...ACADEMIC_COMMON_RECORDS,
      ...FINANCE_RECORDS,
      'textbookCustody',
      'busRoutes',
      'parentNotices',
    ],
    writeRecordKeys: [...FINANCE_RECORDS, 'textbookCustody', 'textbookSubjects', 'reportHistory', 'busRoutes', 'parentNotices'],
    canReadStudents: true,
    canWriteStudents: false,
    canReadStaff: true,
    canWriteStaff: false,
    canManageMembers: false,
  },
  secretary: {
    label: 'أمين السر / شؤون الطلاب',
    shortDesc: 'سجلات الطلاب، الحضور، الأرشيف، الكتب، واستيراد الإكسل',
    allowedRoutes: [
      'dashboard',
      'students',
      'studentProfile',
      'attendance',
      'textbooks',
      'archive',
      'import',
      'reports',
      'staff',
      'staffProfile',
      'parentComms',
      'transport',
    ],
    readRecordKeys: [
      ...ACADEMIC_COMMON_RECORDS,
      ...ATTENDANCE_RECORDS,
      ...STAFF_SENSITIVE_RECORDS,
      'textbookCustody',
      'archiveDocs',
      'studentAcademicHistory',
      'studentBehaviors',
      'staffPastAssignments',
      'teacherDailyLogs',
      'busRoutes',
      'parentNotices',
    ],
    writeRecordKeys: [
      ...ATTENDANCE_RECORDS,
      'textbookCustody',
      'textbookSubjects',
      'archiveDocs',
      'studentBehaviors',
      'reportHistory',
      'officialPrintPrefs',
      'certOverlayProfiles',
      'busRoutes',
      'parentNotices',
    ],
    canReadStudents: true,
    canWriteStudents: true,
    canReadStaff: true,
    canWriteStaff: false,
    canManageMembers: false,
  },
  teacher: {
    label: 'معلم / مدرس',
    shortDesc: 'رصد حضور ودرجات الصفوف والمواد المسندة إليه فقط',
    allowedRoutes: [
      'dashboard',
      'studentProfile',
      'attendance',
      'gradebook',
      'teacherExamBuilder',
      'curriculumRoadmap',
      'subjectBooks',
      'staffTimetable',
      'reports',
      'parentComms',
    ],
    readRecordKeys: [
      ...ACADEMIC_COMMON_RECORDS,
      ...ATTENDANCE_RECORDS,
      'gradebookRows',
      'teacherDailyLogs',
      'studentBehaviors',
      'teacherLessonLogs',
      'teacherHomework',
      'teacherNotes',
      'teacherRequests',
      'teacherSettings',
      'questionBank',
      'parentNotices',
    ],
    writeRecordKeys: [
      ...ATTENDANCE_RECORDS,
      'gradebookRows',
      'teacherDailyLogs',
      'examPapers',
      'curriculumUnits',
      'subjectBooks',
      'studentBehaviors',
      'teacherLessonLogs',
      'teacherHomework',
      'teacherNotes',
      'teacherRequests',
      'questionBank',
      'parentNotices',
    ],
    canReadStudents: true,
    canWriteStudents: false,
    canReadStaff: false,
    canWriteStaff: false,
    canManageMembers: false,
  },
};

export function cloudRoleToAppRole(role: CloudMemberRole): UserRole {
  if (role === 'secretary') return 'supervisor';
  return role;
}

export function canAccessRouteForCloudRole(
  role: CloudMemberRole | null,
  route: RouteId
): boolean {
  if (!role) return true;
  return CLOUD_ROLE_META[role].allowedRoutes.includes(route);
}

export function getReadableRecordKeys(role: CloudMemberRole): CloudRecordKey[] {
  return CLOUD_ROLE_META[role].readRecordKeys;
}

export function getWritableRecordKeys(role: CloudMemberRole): CloudRecordKey[] {
  return CLOUD_ROLE_META[role].writeRecordKeys;
}

export function canRoleReadControl(role: CloudMemberRole): boolean {
  return role === 'principal' || role === 'supervisor';
}

export function isControlRecordKey(key: CloudRecordKey): boolean {
  return CONTROL_RECORDS.includes(key);
}

export function normalizeInviteEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidInviteEmail(raw: string): boolean {
  const email = normalizeInviteEmail(raw);
  return /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email) && email.length <= 200;
}

export function sanitizeCloudId(raw: string, maxLen = 64): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned || 'item';
}

export function buildInviteId(email: string): string {
  const norm = normalizeInviteEmail(email);
  // Deterministic safe hash to keep invite doc IDs clean & idempotent per email
  let hash = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const local = norm.split('@')[0]?.replace(/[^a-z0-9]/g, '').slice(0, 12) || 'user';
  return `inv_${local}_${hex}`;
}

export function buildInviteCode(workspaceId: string, inviteId: string): string {
  return `${sanitizeCloudId(workspaceId, 64)}:${sanitizeCloudId(inviteId, 64)}`;
}

export function parseInviteCode(
  raw: string
): { workspaceId: string; inviteId: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Accept either full URL (?join=...&invite=...) or direct WS:INV code
  if (trimmed.includes('join=') && trimmed.includes('invite=')) {
    try {
      const url = new URL(trimmed);
      const ws = url.searchParams.get('join') || '';
      const inv = url.searchParams.get('invite') || '';
      if (/^[a-zA-Z0-9_-]{3,64}$/.test(ws) && /^[a-zA-Z0-9_-]{3,64}$/.test(inv)) {
        return { workspaceId: ws, inviteId: inv };
      }
      return null;
    } catch {
      return null;
    }
  }

  const parts = trimmed.split(':');
  if (parts.length !== 2) return null;
  const [ws, inv] = parts.map((p) => p.trim());
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(ws) || !/^[a-zA-Z0-9_-]{3,64}$/.test(inv)) {
    return null;
  }
  return { workspaceId: ws, inviteId: inv };
}

export function buildInviteJoinUrl(
  origin: string,
  workspaceId: string,
  inviteId: string
): string {
  const base = origin.replace(/\/+$/, '');
  const ws = encodeURIComponent(sanitizeCloudId(workspaceId, 64));
  const inv = encodeURIComponent(sanitizeCloudId(inviteId, 64));
  return `${base}/?join=${ws}&invite=${inv}`;
}

export function validateInvitePayload(input: {
  email: string;
  displayName: string;
  role: CloudMemberRole;
  assignedGrades: string[];
  assignedSubjects: string[];
}): {
  ok: boolean;
  error?: string;
  email: string;
  displayName: string;
  role: CloudMemberRole;
  grades: string[];
  subjects: string[];
} {
  const email = normalizeInviteEmail(input.email);
  if (!isValidInviteEmail(email)) {
    return {
      ok: false,
      error: 'أدخل بريداً إلكترونياً صالحاً (مرتبط بحساب Google).',
      email,
      displayName: '',
      role: input.role,
      grades: [],
      subjects: [],
    };
  }
  const displayName = input.displayName.trim().slice(0, 120);
  if (displayName.length < 2) {
    return {
      ok: false,
      error: 'أدخل اسم الموظف / المعلم (حرفان على الأقل).',
      email,
      displayName,
      role: input.role,
      grades: [],
      subjects: [],
    };
  }
  if (!CLOUD_ROLE_OPTIONS.includes(input.role)) {
    return {
      ok: false,
      error: 'اختر دوراً وظيفياً صحيحاً.',
      email,
      displayName,
      role: input.role,
      grades: [],
      subjects: [],
    };
  }
  const grades = Array.from(new Set(input.assignedGrades.map((g) => g.trim()).filter(Boolean))).slice(0, 20);
  const subjects = Array.from(new Set(input.assignedSubjects.map((s) => s.trim()).filter(Boolean))).slice(0, 20);
  return { ok: true, email, displayName, role: input.role, grades, subjects };
}

export function filterStudentsForMember(
  students: StudentRecord[],
  member: CloudMemberRecord | null
): StudentRecord[] {
  if (!member || member.role !== 'teacher') return students;
  if (!member.assignedGrades.length) return [];
  const allowed = new Set(member.assignedGrades);
  return students.filter((s) => allowed.has(s.grade));
}

export function filterGradebookRowsForMember<T extends { studentId: string }>(
  rows: T[],
  students: StudentRecord[],
  member: CloudMemberRecord | null
): T[] {
  if (!member || member.role !== 'teacher') return rows;
  if (!member.assignedGrades.length) return [];
  const allowedStudentIds = new Set(
    filterStudentsForMember(students, member).map((s) => s.id)
  );
  return rows.filter((r) => allowedStudentIds.has(r.studentId));
}

export type CloudAccessState =
  | 'loading'
  | 'signed_out'
  | 'unverified'
  | 'pending_invite'
  | 'suspended'
  | 'unauthorized'
  | 'error'
  | 'ready';

export function resolveCloudAccessState(input: {
  authReady: boolean;
  hasUser: boolean;
  emailVerified: boolean;
  loadingAccess: boolean;
  isBootstrapAdmin: boolean;
  hasOwnedWorkspace: boolean;
  hasActiveMembership: boolean;
  hasSuspendedMembership: boolean;
  hasPendingInvites: boolean;
  hasPendingUrlInvite: boolean;
  hasFatalError: boolean;
}): CloudAccessState {
  if (!input.authReady) return 'loading';
  if (!input.hasUser) return 'signed_out';
  if (!input.emailVerified) return 'unverified';
  if (input.loadingAccess) return 'loading';
  if (input.hasActiveMembership || input.hasOwnedWorkspace || input.isBootstrapAdmin) {
    return 'ready';
  }
  if (input.hasPendingInvites || input.hasPendingUrlInvite) {
    return 'pending_invite';
  }
  if (input.hasSuspendedMembership) return 'suspended';
  if (input.hasFatalError) return 'error';
  return 'unauthorized';
}

export function computeDeletedIds(
  previousSyncedIds: string[],
  currentLocalIds: string[]
): string[] {
  if (!previousSyncedIds.length) return [];
  // Safety guard: never auto-delete the entire cloud collection from an empty local array
  if (!currentLocalIds.length) return [];
  const currentSet = new Set(currentLocalIds);
  return previousSyncedIds.filter((id) => !currentSet.has(id));
}

export function computeEffectiveDeletions(input: {
  previousSyncedIds: string[];
  currentLocalIds: string[];
  explicitDeletedIds: string[];
}): string[] {
  const currentSet = new Set(input.currentLocalIds);
  const explicitSet = new Set(input.explicitDeletedIds.filter((id) => !currentSet.has(id)));

  // If local list is empty, only delete IDs that were explicitly removed by the user.
  // An unexpected empty list without explicit tombstones will NOT wipe the cloud collection.
  if (!input.currentLocalIds.length) {
    return Array.from(explicitSet);
  }

  const inferred = computeDeletedIds(input.previousSyncedIds, input.currentLocalIds);
  for (const id of inferred) {
    explicitSet.add(id);
  }
  return Array.from(explicitSet);
}

export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) return [items];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export function hasSyncConflict(input: {
  localDirty: boolean;
  lastPulledRemoteMs: number;
  remoteUpdatedAtMs: number;
  lastPulledRevision?: number;
  remoteRevision?: number;
}): boolean {
  if (!input.localDirty) return false;
  if (
    typeof input.remoteRevision === 'number' &&
    input.remoteRevision > 0 &&
    typeof input.lastPulledRevision === 'number'
  ) {
    if (input.remoteRevision > input.lastPulledRevision) return true;
    if (input.remoteRevision === input.lastPulledRevision && input.lastPulledRevision > 0) {
      return false;
    }
  }
  if (!input.remoteUpdatedAtMs) return false;
  return input.remoteUpdatedAtMs > input.lastPulledRemoteMs;
}

export const RECORD_CHUNK_TARGET_BYTES = 450_000;
export const RECORD_HARD_WARN_BYTES = 900_000;

export interface ChunkedRecordManifest {
  chunked: true;
  format: 'list' | 'map';
  chunkCount: number;
  totalBytes: number;
}

export interface RecordShardPayload {
  partIndex: number;
  items?: unknown[];
  entries?: Array<[string, unknown]>;
}

export function estimateUtf8Bytes(input: unknown): number {
  const str = typeof input === 'string' ? input : JSON.stringify(input) ?? '';
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      i += 1;
      bytes += 4;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function isChunkedRecordManifest(payload: unknown): payload is ChunkedRecordManifest {
  if (!payload || typeof payload !== 'object') return false;
  const p = payload as Partial<ChunkedRecordManifest>;
  return (
    p.chunked === true &&
    (p.format === 'list' || p.format === 'map') &&
    typeof p.chunkCount === 'number' &&
    Number.isInteger(p.chunkCount) &&
    p.chunkCount >= 0
  );
}

export function buildRecordShardId(index: number): string {
  return `part_${String(index).padStart(4, '0')}`;
}

export function encodeRecordForStorage(
  value: unknown,
  format: 'list' | 'map',
  targetBytes = RECORD_CHUNK_TARGET_BYTES
): {
  chunked: false;
  payload: { items?: unknown[]; data?: Record<string, unknown> };
  totalBytes: number;
} | {
  chunked: true;
  manifest: ChunkedRecordManifest;
  shards: RecordShardPayload[];
} {
  const wrapped =
    format === 'list'
      ? { items: Array.isArray(value) ? value : [] }
      : { data: value && typeof value === 'object' ? (value as Record<string, unknown>) : {} };
  const totalBytes = estimateUtf8Bytes(wrapped);

  if (totalBytes <= targetBytes) {
    return {
      chunked: false,
      payload: wrapped,
      totalBytes,
    };
  }

  const shards: RecordShardPayload[] = [];

  if (format === 'list') {
    const items = Array.isArray(value) ? value : [];
    let current: unknown[] = [];
    let currentBytes = 2; // []
    for (const item of items) {
      const itemBytes = estimateUtf8Bytes(item) + 1;
      if (current.length > 0 && currentBytes + itemBytes > targetBytes) {
        shards.push({ partIndex: shards.length, items: current });
        current = [item];
        currentBytes = 2 + itemBytes;
      } else {
        current.push(item);
        currentBytes += itemBytes;
      }
    }
    if (current.length > 0 || shards.length === 0) {
      shards.push({ partIndex: shards.length, items: current });
    }
  } else {
    const entries =
      value && typeof value === 'object'
        ? Object.entries(value as Record<string, unknown>)
        : [];
    let current: Array<[string, unknown]> = [];
    let currentBytes = 2;
    for (const entry of entries) {
      const entryBytes = estimateUtf8Bytes(entry) + 1;
      if (current.length > 0 && currentBytes + entryBytes > targetBytes) {
        shards.push({ partIndex: shards.length, entries: current });
        current = [entry];
        currentBytes = 2 + entryBytes;
      } else {
        current.push(entry);
        currentBytes += entryBytes;
      }
    }
    if (current.length > 0 || shards.length === 0) {
      shards.push({ partIndex: shards.length, entries: current });
    }
  }

  return {
    chunked: true,
    manifest: {
      chunked: true,
      format,
      chunkCount: shards.length,
      totalBytes,
    },
    shards,
  };
}

export function decodeChunkedRecord(
  manifest: ChunkedRecordManifest,
  shards: RecordShardPayload[]
): unknown[] | Record<string, unknown> {
  const ordered = [...shards].sort((a, b) => a.partIndex - b.partIndex);
  if (manifest.format === 'list') {
    const out: unknown[] = [];
    for (const shard of ordered) {
      if (Array.isArray(shard.items)) {
        out.push(...shard.items);
      }
    }
    return out;
  }
  const out: Record<string, unknown> = {};
  for (const shard of ordered) {
    if (Array.isArray(shard.entries)) {
      for (const pair of shard.entries) {
        if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string') {
          out[pair[0]] = pair[1];
        }
      }
    }
  }
  return out;
}

export function nextRetryDelayMs(attempt: number): number | null {
  const delays = [5_000, 15_000, 45_000, 90_000, 120_000];
  if (attempt < 0 || attempt >= delays.length) return null;
  return delays[attempt];
}

export function isRetryableSyncError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';

  if (
    code.includes('permission-denied') ||
    code.includes('unauthenticated') ||
    code.includes('invalid-argument')
  ) {
    return false;
  }
  return (
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    code.includes('resource-exhausted') ||
    code.includes('aborted') ||
    code.includes('internal') ||
    msg.includes('network') ||
    msg.includes('offline') ||
    msg.includes('timeout') ||
    msg.includes('fetch') ||
    msg.includes('unavailable')
  );
}

/**
 * Safely merges a teacher's local array items into the latest remote array so
 * concurrent records authored by other teachers or admins are never wiped out.
 * Items matching `isOwnedByTeacher(item)` follow local state; all other remote items are preserved.
 */
export function mergeByIdForTeacher<T extends { id: string }>(params: {
  remoteItems: T[];
  localItems: T[];
  isOwnedByTeacher: (item: T) => boolean;
}): T[] {
  const { remoteItems, localItems, isOwnedByTeacher } = params;
  const localById = new Map<string, T>();
  for (const item of localItems) {
    if (item && typeof item.id === 'string') {
      localById.set(item.id, item);
    }
  }
  const seenIds = new Set<string>();
  const merged: T[] = [];

  for (const remote of remoteItems) {
    if (!remote || typeof remote.id !== 'string') continue;
    seenIds.add(remote.id);
    const localMatch = localById.get(remote.id);
    if (localMatch && isOwnedByTeacher(localMatch)) {
      merged.push(localMatch);
    } else if (!isOwnedByTeacher(remote)) {
      // Preserve untouched records owned by other teachers or admins
      merged.push(remote);
    } else if (localMatch) {
      merged.push(localMatch);
    }
    // Note: if remote IS owned by this teacher and missing locally, teacher deleted it -> omit
  }

  for (const local of localItems) {
    if (!local || typeof local.id !== 'string') continue;
    if (!seenIds.has(local.id)) {
      merged.push(local);
    }
  }

  return merged;
}

/**
 * Safely merges a teacher's allowed student keys inside a nested map
 * (e.g. `datedAttendance[dateKey][studentId]`, `periodAttendance[key][studentId]`, `attendance[studentId]`, `studentBehaviors[studentId]`).
 */
export function mergeNestedMapForTeacher(params: {
  remoteMap: Record<string, unknown>;
  localMap: Record<string, unknown>;
  allowedStudentIds: Set<string>;
  keyLevel: 'student_top' | 'date_then_student';
}): Record<string, unknown> {
  const { remoteMap, localMap, allowedStudentIds, keyLevel } = params;
  const out: Record<string, unknown> = { ...remoteMap };

  if (keyLevel === 'student_top') {
    for (const [sid, val] of Object.entries(localMap)) {
      if (allowedStudentIds.has(sid)) {
        out[sid] = val;
      }
    }
    return out;
  }

  for (const [outerKey, localInner] of Object.entries(localMap)) {
    if (!localInner || typeof localInner !== 'object') continue;
    const remoteInner =
      remoteMap[outerKey] && typeof remoteMap[outerKey] === 'object'
        ? { ...(remoteMap[outerKey] as Record<string, unknown>) }
        : {};
    let changed = false;
    for (const [sid, val] of Object.entries(localInner as Record<string, unknown>)) {
      if (allowedStudentIds.has(sid)) {
        remoteInner[sid] = val;
        changed = true;
      }
    }
    if (changed) {
      out[outerKey] = remoteInner;
    }
  }

  return out;
}



