import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  MAX_CLOUD_ASSET_BYTES,
  buildAssetDocId,
  canReadAssetKind,
  canWriteAssetKind,
  sanitizeAssetFileName,
  summarizeAssetStats,
  validateCloudAssetDataUrl,
  type AllowedAssetMimeType,
  type CloudAssetKind,
  type CloudAssetRecord,
  type CloudAssetStats,
} from './cloudAssetsLogic';
import { getWritableRecordKeys } from './cloudRbac';
import { cloudSync } from './cloudSync';
import { OperationType, db, handleFirestoreError } from './firebase';

export type PrefRecordKey = 'officialPrintPrefs' | 'certOverlayProfiles';

const IDB_NAME = 'ys_school_assets_v1';
const IDB_STORE = 'assets';
const IDB_VERSION = 1;

function openAssetsDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onerror = () => resolve(null);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE, { keyPath: 'assetId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetAll(): Promise<CloudAssetRecord[]> {
  const database = await openAssetsDb();
  if (!database) return [];
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onerror = () => resolve([]);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as CloudAssetRecord[]) : [];
        resolve(rows);
      };
    } catch {
      resolve([]);
    }
  });
}

async function idbPut(record: CloudAssetRecord): Promise<void> {
  const database = await openAssetsDb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(assetId: string): Promise<void> {
  const database = await openAssetsDb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(assetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export interface CompressImageResult {
  dataUrl: string;
  mimeType: AllowedAssetMimeType;
  sizeBytes: number;
  width: number;
  height: number;
}

export function compressImageFileToDataUrl(
  file: File,
  opts?: {
    maxEdge?: number;
    maxBytes?: number;
    initialQuality?: number;
    squareCrop?: boolean;
  }
): Promise<CompressImageResult> {
  const maxEdge = opts?.maxEdge ?? 1280;
  const maxBytes = Math.min(opts?.maxBytes ?? 320_000, MAX_CLOUD_ASSET_BYTES);
  const initialQuality = opts?.initialQuality ?? 0.8;
  const squareCrop = Boolean(opts?.squareCrop);

  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
      reject(new Error('اختر صورة بصيغة JPG أو PNG أو WebP فقط.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح أو تالف.'));
      img.onload = () => {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;

        let edge = maxEdge;
        let quality = initialQuality;

        const encodeAttempt = (): CompressImageResult | null => {
          let sx = 0;
          let sy = 0;
          let sw = srcW;
          let sh = srcH;
          let dw = srcW;
          let dh = srcH;

          if (squareCrop) {
            const side = Math.min(srcW, srcH);
            sx = Math.round((srcW - side) / 2);
            sy = Math.round((srcH - side) / 2);
            sw = side;
            sh = side;
            dw = Math.min(edge, side);
            dh = dw;
          } else if (dw > edge || dh > edge) {
            if (dw >= dh) {
              dh = Math.max(1, Math.round((dh * edge) / dw));
              dw = edge;
            } else {
              dw = Math.max(1, Math.round((dw * edge) / dh));
              dh = edge;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = dw;
          canvas.height = dh;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, dw, dh);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const check = validateCloudAssetDataUrl(dataUrl);
          if (check.ok && check.sizeBytes <= maxBytes && check.mimeType) {
            return {
              dataUrl,
              mimeType: check.mimeType,
              sizeBytes: check.sizeBytes,
              width: dw,
              height: dh,
            };
          }
          return null;
        };

        for (let attempt = 0; attempt < 7; attempt++) {
          const ok = encodeAttempt();
          if (ok) {
            resolve(ok);
            return;
          }
          if (quality > 0.45) {
            quality = Math.max(0.4, quality - 0.12);
          } else {
            edge = Math.max(240, Math.round(edge * 0.78));
          }
        }
        reject(new Error('تعذر ضغط الصورة تحت الحد المسموح للسحابة (350 كيلوبايت).'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function readValidatedPdfFile(file: File): Promise<CompressImageResult> {
  return new Promise((resolve, reject) => {
    if (file.type !== 'application/pdf') {
      reject(new Error('الملف يجب أن يكون بصيغة PDF أو صورة JPG/PNG/WebP.'));
      return;
    }
    if (file.size > MAX_CLOUD_ASSET_BYTES) {
      reject(
        new Error(
          `حجم ملف PDF (${Math.round(file.size / 1024)} ك.ب) يتجاوز الحد الأقصى للمزامنة السحابية (350 ك.ب). استخدم صورة ممسوحة ضوئياً ليتم ضغطها تلقائياً أو ملف PDF أصغر.`
        )
      );
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف PDF.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const check = validateCloudAssetDataUrl(dataUrl);
      if (!check.ok || !check.mimeType) {
        reject(new Error(check.error || 'ملف PDF غير صالح.'));
        return;
      }
      resolve({
        dataUrl,
        mimeType: check.mimeType,
        sizeBytes: check.sizeBytes,
        width: 0,
        height: 0,
      });
    };
    reader.readAsDataURL(file);
  });
}

function stripUndefinedDeep<T>(val: T): T {
  if (val === undefined || val === null) return val;
  if (Array.isArray(val)) return val.map((item) => stripUndefinedDeep(item)) as unknown as T;
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return val;
}

type AssetListener = () => void;

class CloudAssetsService {
  private cache = new Map<string, CloudAssetRecord>();
  private listeners = new Set<AssetListener>();
  private hydrated = false;
  private hydrating: Promise<void> | null = null;
  public lastSyncAt: string | null = null;

  subscribe(fn: AssetListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  private scopedCacheKey(assetId: string, workspaceId?: string | null): string {
    return workspaceId ? `${workspaceId}__${assetId}` : assetId;
  }

  private currentWorkspaceId(): string | null {
    return cloudSync.snapshot.workspaceId || null;
  }

  async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    if (this.hydrating) return this.hydrating;
    this.hydrating = idbGetAll().then((rows) => {
      for (const row of rows) {
        if (row?.assetId) {
          this.cache.set(this.scopedCacheKey(row.assetId, row.workspaceId), row);
        }
      }
      this.hydrated = true;
      this.hydrating = null;
      this.emit();
    });
    return this.hydrating;
  }

  getAsset(kind: CloudAssetKind, targetId: string): CloudAssetRecord | null {
    const assetId = buildAssetDocId(kind, targetId);
    const wsId = this.currentWorkspaceId();
    if (wsId) {
      return this.cache.get(this.scopedCacheKey(assetId, wsId)) || null;
    }
    return this.cache.get(assetId) || null;
  }

  listAssets(kind?: CloudAssetKind): CloudAssetRecord[] {
    const wsId = this.currentWorkspaceId();
    const all = Array.from(this.cache.values()).filter((a) =>
      wsId ? a.workspaceId === wsId : !a.workspaceId
    );
    return kind ? all.filter((a) => a.kind === kind) : all;
  }

  getStats(): CloudAssetStats {
    return summarizeAssetStats(this.listAssets());
  }

  private getActiveContext() {
    const snap = cloudSync.snapshot;
    if (!snap.user || !snap.user.emailVerified || !snap.workspaceId || !snap.workspaceOwnerId) {
      return null;
    }
    return {
      uid: snap.user.uid,
      workspaceId: snap.workspaceId,
      ownerId: snap.workspaceOwnerId,
      role: snap.isWorkspaceOwner ? ('principal' as const) : snap.activeRole,
    };
  }

  async putAsset(input: {
    kind: CloudAssetKind;
    targetId: string;
    fileName: string;
    dataUrl: string;
    width?: number;
    height?: number;
    meta?: Record<string, unknown>;
  }): Promise<{ ok: boolean; record?: CloudAssetRecord; synced?: boolean; error?: string }> {
    await this.ensureHydrated();
    const check = validateCloudAssetDataUrl(input.dataUrl);
    if (!check.ok || !check.mimeType) {
      return { ok: false, error: check.error || 'ملف غير صالح.' };
    }

    const assetId = buildAssetDocId(input.kind, input.targetId);
    const ctx = this.getActiveContext();
    const wsId = ctx?.workspaceId || this.currentWorkspaceId();
    const cacheKey = this.scopedCacheKey(assetId, wsId);
    const now = new Date().toISOString();
    const record: CloudAssetRecord = {
      assetId,
      ...(wsId ? { workspaceId: wsId } : {}),
      kind: input.kind,
      targetId: input.targetId.slice(0, 120),
      fileName: sanitizeAssetFileName(input.fileName),
      mimeType: check.mimeType,
      sizeBytes: check.sizeBytes,
      dataUrl: input.dataUrl,
      ...(input.width && input.width > 0 ? { width: Math.round(input.width) } : {}),
      ...(input.height && input.height > 0 ? { height: Math.round(input.height) } : {}),
      ...(input.meta ? { meta: stripUndefinedDeep(input.meta) } : {}),
      updatedAt: now,
      syncedAt: null,
    };

    this.cache.set(cacheKey, record);
    await idbPut(record);
    this.emit();

    if (!ctx || !canWriteAssetKind(ctx.role, input.kind)) {
      return { ok: true, record, synced: false };
    }

    const up = await this.uploadRecordToCloud(record, ctx);
    return up.ok
      ? { ok: true, record: this.cache.get(cacheKey) || record, synced: true }
      : { ok: true, record, synced: false, error: up.error };
  }

  private async uploadRecordToCloud(
    record: CloudAssetRecord,
    ctx: { uid: string; workspaceId: string; ownerId: string }
  ): Promise<{ ok: boolean; error?: string }> {
    const path = `workspaces/${ctx.workspaceId}/assets/${record.assetId}`;
    try {
      const ref = doc(db, 'workspaces', ctx.workspaceId, 'assets', record.assetId);
      const existing = await getDoc(ref);
      const payload: Record<string, unknown> = {
        fileName: record.fileName,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
        dataUrl: record.dataUrl,
        ...(record.width ? { width: record.width } : {}),
        ...(record.height ? { height: record.height } : {}),
        ...(record.meta ? { meta: stripUndefinedDeep(record.meta) } : {}),
        updatedByUid: ctx.uid,
        updatedAt: serverTimestamp(),
      };
      if (existing.exists()) {
        await setDoc(ref, payload, { merge: true });
      } else {
        await setDoc(ref, {
          ownerId: ctx.ownerId,
          assetId: record.assetId,
          kind: record.kind,
          targetId: record.targetId,
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      const syncedRecord: CloudAssetRecord = {
        ...record,
        workspaceId: ctx.workspaceId,
        syncedAt: new Date().toISOString(),
      };
      this.cache.set(this.scopedCacheKey(record.assetId, ctx.workspaceId), syncedRecord);
      await idbPut(syncedRecord);
      this.lastSyncAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.emit();
      return { ok: true };
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, path);
      } catch {
        // Logged structured error via handleFirestoreError
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'تعذر رفع المرفق إلى السحابة.',
      };
    }
  }

  async deleteAsset(
    kind: CloudAssetKind,
    targetId: string
  ): Promise<{ ok: boolean; synced?: boolean; error?: string }> {
    await this.ensureHydrated();
    const assetId = buildAssetDocId(kind, targetId);
    const ctx = this.getActiveContext();
    const wsId = ctx?.workspaceId || this.currentWorkspaceId();
    this.cache.delete(this.scopedCacheKey(assetId, wsId));
    await idbDelete(assetId);
    this.emit();

    if (!ctx || !canWriteAssetKind(ctx.role, kind)) {
      return { ok: true, synced: false };
    }
    const path = `workspaces/${ctx.workspaceId}/assets/${assetId}`;
    try {
      await deleteDoc(doc(db, 'workspaces', ctx.workspaceId, 'assets', assetId));
      return { ok: true, synced: true };
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, path);
      } catch {
        // Logged structured error
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'تعذر حذف المرفق من السحابة.',
      };
    }
  }

  async fetchAssetFromCloud(
    kind: CloudAssetKind,
    targetId: string
  ): Promise<CloudAssetRecord | null> {
    await this.ensureHydrated();
    const ctx = this.getActiveContext();
    if (!ctx || !canReadAssetKind(ctx.role, kind)) {
      return this.getAsset(kind, targetId);
    }
    const assetId = buildAssetDocId(kind, targetId);
    const path = `workspaces/${ctx.workspaceId}/assets/${assetId}`;
    try {
      const snap = await getDoc(doc(db, 'workspaces', ctx.workspaceId, 'assets', assetId));
      if (!snap.exists()) return this.getAsset(kind, targetId);
      const d = snap.data();
      const rec: CloudAssetRecord = {
        assetId: String(d.assetId || assetId),
        workspaceId: ctx.workspaceId,
        kind: d.kind as CloudAssetKind,
        targetId: String(d.targetId || targetId),
        fileName: String(d.fileName || 'file'),
        mimeType: d.mimeType as AllowedAssetMimeType,
        sizeBytes: Number(d.sizeBytes || 0),
        dataUrl: String(d.dataUrl || ''),
        ...(typeof d.width === 'number' ? { width: d.width } : {}),
        ...(typeof d.height === 'number' ? { height: d.height } : {}),
        ...(d.meta && typeof d.meta === 'object' ? { meta: d.meta as Record<string, unknown> } : {}),
        updatedAt: new Date().toISOString(),
        syncedAt: new Date().toISOString(),
      };
      if (rec.dataUrl) {
        this.cache.set(this.scopedCacheKey(rec.assetId, ctx.workspaceId), rec);
        await idbPut(rec);
        this.emit();
      }
      return rec;
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged
      }
      return this.getAsset(kind, targetId);
    }
  }

  async pushAllLocalAssets(): Promise<{ ok: boolean; uploaded: number; failed: number; error?: string }> {
    await this.ensureHydrated();
    const ctx = this.getActiveContext();
    if (!ctx) {
      return { ok: false, uploaded: 0, failed: 0, error: 'سجّل الدخول بحساب Google الموثّق أولاً.' };
    }
    let uploaded = 0;
    let failed = 0;
    for (const rec of this.listAssets()) {
      if (!canWriteAssetKind(ctx.role, rec.kind)) continue;
      const res = await this.uploadRecordToCloud(rec, ctx);
      if (res.ok) uploaded++;
      else failed++;
    }
    return { ok: failed === 0, uploaded, failed };
  }

  async pullAllCloudAssets(
    kinds?: CloudAssetKind[]
  ): Promise<{ ok: boolean; loaded: number; error?: string }> {
    await this.ensureHydrated();
    const ctx = this.getActiveContext();
    if (!ctx) {
      return { ok: false, loaded: 0, error: 'سجّل الدخول بحساب Google الموثّق أولاً.' };
    }
    const targetKinds: CloudAssetKind[] = kinds || [
      'cert_template',
      'student_photo',
      'archive_scan',
      'teacher_doc',
    ];
    let loaded = 0;
    try {
      for (const kind of targetKinds) {
        if (!canReadAssetKind(ctx.role, kind)) continue;
        const q = query(
          collection(db, 'workspaces', ctx.workspaceId, 'assets'),
          where('kind', '==', kind),
          limit(100)
        );
        const snap = await getDocs(q);
        for (const docSnap of snap.docs) {
          const d = docSnap.data();
          const rec: CloudAssetRecord = {
            assetId: String(d.assetId || docSnap.id),
            workspaceId: ctx.workspaceId,
            kind,
            targetId: String(d.targetId || ''),
            fileName: String(d.fileName || 'file'),
            mimeType: d.mimeType as AllowedAssetMimeType,
            sizeBytes: Number(d.sizeBytes || 0),
            dataUrl: String(d.dataUrl || ''),
            ...(typeof d.width === 'number' ? { width: d.width } : {}),
            ...(typeof d.height === 'number' ? { height: d.height } : {}),
            ...(d.meta && typeof d.meta === 'object' ? { meta: d.meta as Record<string, unknown> } : {}),
            updatedAt: new Date().toISOString(),
            syncedAt: new Date().toISOString(),
          };
          if (rec.dataUrl && rec.targetId) {
            this.cache.set(this.scopedCacheKey(rec.assetId, ctx.workspaceId), rec);
            await idbPut(rec);
            loaded++;
          }
        }
      }
      this.lastSyncAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.emit();
      return { ok: true, loaded };
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${ctx.workspaceId}/assets`);
      } catch {
        // Logged
      }
      return {
        ok: false,
        loaded,
        error: error instanceof Error ? error.message : 'تعذر استرداد المرفقات من السحابة.',
      };
    }
  }

  async pushPrefRecord(
    key: PrefRecordKey,
    data: Record<string, unknown>
  ): Promise<{ ok: boolean; error?: string }> {
    const ctx = this.getActiveContext();
    if (!ctx) return { ok: false, error: 'غير متصل بحساب Google.' };
    if (!ctx.role || !getWritableRecordKeys(ctx.role).includes(key)) {
      return { ok: false, error: 'لا تملك صلاحية حفظ إعدادات الطباعة على السحابة.' };
    }
    const path = `workspaces/${ctx.workspaceId}/records/${key}`;
    try {
      await setDoc(
        doc(db, 'workspaces', ctx.workspaceId, 'records', key),
        {
          ownerId: ctx.ownerId,
          kind: key,
          payload: { data: stripUndefinedDeep(data) },
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      this.lastSyncAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.emit();
      return { ok: true };
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, path);
      } catch {
        // Logged
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'تعذر مزامنة إعدادات الطباعة.',
      };
    }
  }

  async pullPrefRecord<T>(key: PrefRecordKey): Promise<T | null> {
    const ctx = this.getActiveContext();
    if (!ctx) return null;
    const path = `workspaces/${ctx.workspaceId}/records/${key}`;
    try {
      const snap = await getDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', key));
      if (!snap.exists()) return null;
      const payload = snap.data().payload as { data?: T } | undefined;
      return payload?.data ?? null;
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged
      }
      return null;
    }
  }
}

export const cloudAssets = new CloudAssetsService();

if (typeof window !== 'undefined') {
  void cloudAssets.ensureHydrated();
}
