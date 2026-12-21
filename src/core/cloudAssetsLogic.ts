import type { CloudMemberRole } from './cloudRbac';

export type CloudAssetKind = 'cert_template' | 'archive_scan' | 'student_photo' | 'teacher_doc';

export const MAX_CLOUD_ASSET_BYTES = 350_000;
export const MAX_CLOUD_ASSET_DATA_URL_LEN = 480_000;

export const ALLOWED_ASSET_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedAssetMimeType = (typeof ALLOWED_ASSET_MIME_TYPES)[number];

export interface CloudAssetRecord {
  assetId: string;
  workspaceId?: string | null;
  kind: CloudAssetKind;
  targetId: string;
  fileName: string;
  mimeType: AllowedAssetMimeType;
  sizeBytes: number;
  dataUrl: string;
  width?: number;
  height?: number;
  meta?: Record<string, unknown>;
  updatedAt: string;
  syncedAt?: string | null;
}

export interface CloudAssetStats {
  certTemplates: number;
  studentPhotos: number;
  archiveScans: number;
  teacherDocs: number;
  totalCount: number;
  totalBytes: number;
  syncedCount: number;
}

const SAFE_DATA_URL_RE =
  /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/;

export function sanitizeAssetIdPart(raw: string, maxLen = 40): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, maxLen);
  return cleaned || 'item';
}

export function buildAssetDocId(kind: CloudAssetKind, targetId: string): string {
  const prefix =
    kind === 'cert_template'
      ? 'tpl'
      : kind === 'student_photo'
        ? 'pho'
        : kind === 'teacher_doc'
          ? 'tdoc'
          : 'arc';
  const safeTarget = sanitizeAssetIdPart(targetId, 52);
  // Deterministic tiny hash suffix prevents collisions when Arabic/special chars get sanitized
  let hash = 2166136261;
  const input = `${kind}:${targetId}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `${prefix}_${safeTarget}_${hex}`.slice(0, 64);
}

export function sanitizeAssetFileName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\r\n\t<>:"/\\|?*]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
  return cleaned || 'file';
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1).trim();
  if (!base64) return 0;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function isAllowedAssetMimeType(mime: string): mime is AllowedAssetMimeType {
  return (ALLOWED_ASSET_MIME_TYPES as readonly string[]).includes(mime);
}

export function validateCloudAssetDataUrl(dataUrl: string): {
  ok: boolean;
  mimeType?: AllowedAssetMimeType;
  sizeBytes: number;
  error?: string;
} {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { ok: false, sizeBytes: 0, error: 'بيانات الملف غير صالحة.' };
  }
  if (dataUrl.length > MAX_CLOUD_ASSET_DATA_URL_LEN) {
    return {
      ok: false,
      sizeBytes: estimateDataUrlBytes(dataUrl),
      error: 'حجم الملف بعد الضغط يتجاوز الحد المسموح للسحابة (350 كيلوبايت). اختر صورة أو ملفاً أصغر.',
    };
  }
  const match = SAFE_DATA_URL_RE.exec(dataUrl);
  if (!match) {
    return {
      ok: false,
      sizeBytes: 0,
      error: 'صيغة الملف غير مدعومة. المسموح فقط: JPG أو PNG أو WebP أو PDF.',
    };
  }
  const mimeType = match[1] as AllowedAssetMimeType;
  const sizeBytes = estimateDataUrlBytes(dataUrl);
  if (sizeBytes <= 0 || sizeBytes > MAX_CLOUD_ASSET_BYTES) {
    return {
      ok: false,
      sizeBytes,
      error: 'حجم الملف يتجاوز الحد الأقصى للمزامنة السحابية (350 كيلوبايت).',
    };
  }
  return { ok: true, mimeType, sizeBytes };
}

export function canReadAssetKind(role: CloudMemberRole | null, kind: CloudAssetKind): boolean {
  if (!role) return false;
  if (role === 'principal' || role === 'supervisor') return true;
  if (role === 'secretary') return true;
  if (role === 'teacher') {
    return kind === 'cert_template' || kind === 'student_photo' || kind === 'teacher_doc';
  }
  if (role === 'accountant') return kind === 'cert_template';
  return false;
}

export function canWriteAssetKind(role: CloudMemberRole | null, kind: CloudAssetKind): boolean {
  if (!role) return false;
  if (role === 'principal' || role === 'supervisor') return true;
  if (role === 'secretary') return kind === 'student_photo' || kind === 'archive_scan';
  if (role === 'teacher') return kind === 'teacher_doc';
  return false;
}

export function formatAssetSizeKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 ك.ب';
  if (bytes < 1024) return `${Math.round(bytes)} بايت`;
  const kb = bytes / 1024;
  return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} ك.ب`;
}

export function summarizeAssetStats(assets: CloudAssetRecord[]): CloudAssetStats {
  let certTemplates = 0;
  let studentPhotos = 0;
  let archiveScans = 0;
  let teacherDocs = 0;
  let totalBytes = 0;
  let syncedCount = 0;
  for (const a of assets) {
    if (a.kind === 'cert_template') certTemplates++;
    else if (a.kind === 'student_photo') studentPhotos++;
    else if (a.kind === 'archive_scan') archiveScans++;
    else if (a.kind === 'teacher_doc') teacherDocs++;
    totalBytes += Math.max(0, a.sizeBytes || 0);
    if (a.syncedAt) syncedCount++;
  }
  return {
    certTemplates,
    studentPhotos,
    archiveScans,
    teacherDocs,
    totalCount: assets.length,
    totalBytes,
    syncedCount,
  };
}
