import {
  BUILT_IN_CERT_TEMPLATES,
  CERT_FIELD_LABELS,
  applyCertUploadPreset,
  buildAppreciationPrintCss,
  buildAppreciationStandaloneHtml,
  buildStaffCertRecipients,
  buildStudentCertRecipients,
  computeSnappedCertCoords,
  createDefaultCertText,
  createDefaultFieldLayouts,
  getCertPageDimensionsMm,
  isSafeCertImageSrc,
  renderAppreciationCertHtml,
  resolveCertPrintQueue,
  type AnyCertTemplate,
  type CertAudience,
  type CertBgFit,
  type CertFieldKey,
  type CertFieldLayout,
  type CertOrientation,
  type CertPhotoShape,
  type CertPrintSortMode,
  type CertRecipient,
  type CertTextAlign,
  type CertTextContent,
  type CertUploadPreset,
  type CustomCertTemplate,
} from '../core/appreciationCertsEngine';
import { cloudAssets, compressImageFileToDataUrl } from '../core/cloudAssets';
import { canWriteAssetKind } from '../core/cloudAssetsLogic';
import { cloudSync } from '../core/cloudSync';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { downloadPdfDocument, printHtmlDocument, triggerBlobDownload } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import { registerViewCleanup } from '../core/viewLifecycle';

const CUSTOM_TPL_STORAGE_KEY = 'ys_appreciation_templates_v1';

interface StoredAppreciationPrefs {
  customTemplates: CustomCertTemplate[];
  recipientPhotos?: Record<string, string>;
}

const SHORT_FIELD_LABELS: Record<CertFieldKey, string> = {
  header: 'الترويسة',
  title: 'العنوان',
  subtitle: 'المناسبة',
  recipientLabel: 'التقديم',
  recipientName: 'الاسم',
  recipientMeta: 'الصف/التخصص',
  body: 'النص',
  date: 'التاريخ',
  sigRight: 'توقيع يمين',
  sigLeft: 'توقيع يسار',
  recipientPhoto: 'صورة المكرَّم',
};

function loadPrefs(): StoredAppreciationPrefs {
  try {
    const raw = localStorage.getItem(CUSTOM_TPL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredAppreciationPrefs;
      if (parsed && Array.isArray(parsed.customTemplates)) {
        return {
          customTemplates: parsed.customTemplates,
          recipientPhotos:
            parsed.recipientPhotos && typeof parsed.recipientPhotos === 'object'
              ? parsed.recipientPhotos
              : {},
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return { customTemplates: [], recipientPhotos: {} };
}

function savePrefs(p: StoredAppreciationPrefs): boolean {
  try {
    localStorage.setItem(CUSTOM_TPL_STORAGE_KEY, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}

export async function pushCustomCertTemplatesToCloud(): Promise<{ ok: boolean; uploaded: number; error?: string }> {
  await cloudAssets.ensureHydrated();
  let uploaded = 0;
  for (const tpl of prefs.customTemplates) {
    const res = await cloudAssets.putAsset({
      kind: 'cert_template',
      targetId: tpl.id,
      fileName: `${tpl.name}.jpg`,
      dataUrl: tpl.imageDataUrl,
      meta: {
        name: tpl.name,
        audienceHint: tpl.audienceHint,
        orientation: tpl.orientation,
        printBackground: tpl.printBackground,
        bgFit: tpl.bgFit || 'contain',
        fields: tpl.fields,
        createdAt: tpl.createdAt,
      },
    });
    if (res.ok && res.synced) uploaded++;
  }
  return { ok: true, uploaded };
}

export async function pullCustomCertTemplatesFromCloud(): Promise<{ ok: boolean; loaded: number; error?: string }> {
  const res = await cloudAssets.pullAllCloudAssets(['cert_template']);
  if (!res.ok) return { ok: false, loaded: 0, error: res.error };
  const cloudTpls = cloudAssets.listAssets('cert_template');
  let merged = 0;
  const byId = new Map<string, CustomCertTemplate>();
  for (const existing of prefs.customTemplates) {
    byId.set(existing.id, existing);
  }
  for (const rec of cloudTpls) {
    if (!rec.targetId || !rec.dataUrl) continue;
    const m = (rec.meta || {}) as Record<string, unknown>;
    const bgFit: CertBgFit =
      m.bgFit === 'cover' || m.bgFit === 'fill' || m.bgFit === 'contain' ? m.bgFit : 'contain';
    const rebuilt: CustomCertTemplate = {
      id: rec.targetId,
      kind: 'custom',
      name: typeof m.name === 'string' && m.name.trim() ? m.name : rec.fileName.replace(/\.[^.]+$/, ''),
      audienceHint:
        m.audienceHint === 'student' || m.audienceHint === 'teacher' || m.audienceHint === 'both'
          ? m.audienceHint
          : 'both',
      orientation: m.orientation === 'portrait' ? 'portrait' : 'landscape',
      imageDataUrl: rec.dataUrl,
      printBackground: typeof m.printBackground === 'boolean' ? m.printBackground : true,
      bgFit,
      fields:
        m.fields && typeof m.fields === 'object'
          ? (m.fields as CustomCertTemplate['fields'])
          : undefined,
      createdAt: typeof m.createdAt === 'string' ? m.createdAt : rec.updatedAt,
    };
    byId.set(rebuilt.id, rebuilt);
    merged++;
  }
  if (merged > 0) {
    prefs.customTemplates = Array.from(byId.values());
    savePrefs(prefs);
  }
  return { ok: true, loaded: merged };
}

let prefs: StoredAppreciationPrefs = loadPrefs();
let audience: CertAudience = 'student';
let studentClassFilter = 'all';
let staffScopeFilter: 'teachers' | 'all' = 'teachers';
let selectedTemplateId: string = BUILT_IN_CERT_TEMPLATES[0].id;
let selectedRecipientIdx = 0;
let selectedFieldKey: CertFieldKey = 'recipientName';
let settingsOpen = true;
let previewZoom: 'fit' | '0.65' | '0.85' | '1' = 'fit';
let bgOpacity = 1;
let showGuides = false;
let snapToCenter = true;
let orientationOverride: CertOrientation | null = null;
let certSortBy: CertPrintSortMode = 'default';
let certLimitCount = 0; // 0 = all selected
let certCopiesPerPerson = 1;
let selectedIdsByAudience: Partial<Record<CertAudience, string[] | null>> = {};
let customManualEntries: CertRecipient[] = [];

let textByAudience: Partial<Record<CertAudience, CertTextContent>> = {};
let fieldsCache: Record<string, Record<CertFieldKey, CertFieldLayout>> = {};

let activeDragCleanup: (() => void) | null = null;
let activeKeyCleanup: (() => void) | null = null;
let activePrintCleanup: (() => void) | null = null;
let activePrintTimer: number | null = null;
let cloudPersistTimer: number | null = null;
let unregisterCleanup: (() => void) | null = null;

function disposeDrag() {
  if (activeDragCleanup) {
    activeDragCleanup();
    activeDragCleanup = null;
  }
}

function disposePrint() {
  if (activePrintTimer !== null) {
    window.clearTimeout(activePrintTimer);
    activePrintTimer = null;
  }
  if (activePrintCleanup) {
    activePrintCleanup();
    activePrintCleanup = null;
  }
}

function disposeResources() {
  disposeDrag();
  if (activeKeyCleanup) {
    activeKeyCleanup();
    activeKeyCleanup = null;
  }
  if (cloudPersistTimer !== null) {
    window.clearTimeout(cloudPersistTimer);
    cloudPersistTimer = null;
  }
  disposePrint();
  const staleStyle = document.getElementById('ys-appreciation-cert-style');
  if (staleStyle) staleStyle.remove();
  unregisterCleanup = null;
}

function getRecipientPhotoUrl(r: CertRecipient): string {
  const localMap = prefs.recipientPhotos || {};
  if (localMap[r.id]) return isSafeCertImageSrc(localMap[r.id]);
  if (r.photoDataUrl) return isSafeCertImageSrc(r.photoDataUrl);
  if (r.id.startsWith('manual-')) return '';
  const asset =
    r.audience === 'student'
      ? cloudAssets.getAsset('student_photo', r.id)
      : cloudAssets.getAsset('teacher_doc', `cert_photo_${r.id}`);
  return isSafeCertImageSrc(asset?.dataUrl);
}

function buildRecipientPhotoMap(pool: CertRecipient[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const r of pool) {
    const src = getRecipientPhotoUrl(r);
    if (src) map[r.id] = src;
  }
  return map;
}

async function saveRecipientPhoto(r: CertRecipient, dataUrl: string): Promise<string> {
  if (!prefs.recipientPhotos) prefs.recipientPhotos = {};
  prefs.recipientPhotos[r.id] = dataUrl;
  const savedLocal = savePrefs(prefs);

  let synced = false;
  if (!r.id.startsWith('manual-')) {
    const role = cloudSync.snapshot.activeRole;
    const kind = r.audience === 'student' ? 'student_photo' : 'teacher_doc';
    const targetId = r.audience === 'student' ? r.id : `cert_photo_${r.id}`;
    if (cloudSync.snapshot.user && canWriteAssetKind(role, kind)) {
      const res = await cloudAssets.putAsset({
        kind,
        targetId,
        fileName: `${r.name}.jpg`,
        dataUrl,
        meta: { source: 'appreciation_cert', name: r.name },
      });
      synced = res.ok && Boolean(res.synced);
    }
  }
  if (synced) return 'تم حفظ صورة المكرَّم ومزامنتها سحابياً بنجاح.';
  if (savedLocal) return 'تم حفظ صورة المكرَّم على هذا الجهاز بنجاح.';
  return 'تمت إضافة صورة المكرَّم لهذه الجلسة (مساحة المتصفح ممتلئة).';
}

async function deleteRecipientPhoto(r: CertRecipient): Promise<void> {
  if (prefs.recipientPhotos) {
    delete prefs.recipientPhotos[r.id];
    savePrefs(prefs);
  }
  if (!r.id.startsWith('manual-')) {
    const role = cloudSync.snapshot.activeRole;
    const kind = r.audience === 'student' ? 'student_photo' : 'teacher_doc';
    const targetId = r.audience === 'student' ? r.id : `cert_photo_${r.id}`;
    if (cloudSync.snapshot.user && canWriteAssetKind(role, kind)) {
      await cloudAssets.deleteAsset(kind, targetId);
    }
  }
}

function getAllTemplates(): AnyCertTemplate[] {
  return [...BUILT_IN_CERT_TEMPLATES, ...prefs.customTemplates];
}

function getActiveTemplate(): AnyCertTemplate {
  const all = getAllTemplates();
  const base = all.find((t) => t.id === selectedTemplateId) || all[0];
  if (orientationOverride && base.orientation !== orientationOverride) {
    return { ...base, orientation: orientationOverride };
  }
  return base;
}

function getOrCreateFields(tpl: AnyCertTemplate): Record<CertFieldKey, CertFieldLayout> {
  const cacheKey = `${tpl.id}__${tpl.orientation}`;
  if (!fieldsCache[cacheKey]) {
    const defaultColors = tpl.kind === 'builtin' ? tpl.defaultColors : {};
    const defaults = createDefaultFieldLayouts(tpl.orientation, defaultColors);
    if (tpl.kind === 'custom' && tpl.fields) {
      (Object.keys(tpl.fields) as CertFieldKey[]).forEach((k) => {
        if (tpl.fields && tpl.fields[k]) {
          defaults[k] = { ...defaults[k], ...tpl.fields[k] };
        }
      });
    }
    fieldsCache[cacheKey] = defaults;
  }
  return fieldsCache[cacheKey];
}

function getOrCreateText(aud: CertAudience): CertTextContent {
  if (!textByAudience[aud]) {
    const s = store.state;
    textByAudience[aud] = createDefaultCertText(
      aud,
      s.letterhead.school || 'مدرسة النور النموذجية الأساسية والثانوية',
      s.schoolCalendar.academicYearLabel || '2026 - 2027م',
      s.letterhead.right1 || 'الجمهورية اليمنية · وزارة التربية والتعليم'
    );
  }
  return textByAudience[aud]!;
}

function ensureLiveStyles(orientation: CertOrientation, printBg: boolean) {
  let el = document.getElementById('ys-appreciation-cert-style') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'ys-appreciation-cert-style';
    document.head.appendChild(el);
  }
  el.textContent = buildAppreciationPrintCss(orientation, printBg, false);
}

function buildMiniThumbHtml(tpl: AnyCertTemplate): string {
  if (tpl.kind === 'custom') {
    return `<img src="${escapeHtml(tpl.imageDataUrl)}" alt="${escapeHtml(tpl.name)}" />`;
  }
  const a = tpl.accentColor;
  const s = tpl.secondaryColor;
  const bg = tpl.paperBg;
  if (tpl.id === 'academic-royal') {
    return `<svg viewBox="0 0 160 100" aria-hidden="true">
      <rect width="160" height="100" fill="${bg}"/>
      <rect x="0" y="0" width="8" height="100" fill="${s}"/>
      <rect x="8" y="0" width="3" height="100" fill="${a}"/>
      <rect x="152" y="0" width="8" height="100" fill="${s}"/>
      <rect x="149" y="0" width="3" height="100" fill="${a}"/>
      <rect x="20" y="14" width="120" height="72" fill="none" stroke="${a}" stroke-width="1.2" opacity="0.6"/>
      <rect x="46" y="28" width="68" height="6" rx="2" fill="${s}" opacity="0.8"/>
      <rect x="54" y="42" width="52" height="4" rx="2" fill="${a}" opacity="0.6"/>
      <rect x="38" y="56" width="84" height="3" rx="1.5" fill="#94a3b8" opacity="0.6"/>
      <rect x="48" y="64" width="64" height="3" rx="1.5" fill="#94a3b8" opacity="0.45"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 160 100" aria-hidden="true">
    <rect width="160" height="100" fill="${bg}"/>
    <rect x="7" y="7" width="146" height="86" fill="none" stroke="${tpl.id === 'classic-gold' ? s : a}" stroke-width="3"/>
    <rect x="12" y="12" width="136" height="76" fill="none" stroke="${tpl.id === 'classic-gold' ? a : s}" stroke-width="1"/>
    <rect x="46" y="26" width="68" height="6" rx="2" fill="${tpl.id === 'classic-gold' ? s : a}" opacity="0.85"/>
    <rect x="56" y="40" width="48" height="4" rx="2" fill="${tpl.id === 'classic-gold' ? a : s}" opacity="0.7"/>
    <rect x="38" y="55" width="84" height="3" rx="1.5" fill="#94a3b8" opacity="0.6"/>
    <rect x="48" y="63" width="64" height="3" rx="1.5" fill="#94a3b8" opacity="0.45"/>
    <circle cx="80" cy="80" r="4" fill="${a}" opacity="0.55"/>
  </svg>`;
}

function compressUploadedImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المحدد.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('صيغة الصورة غير مدعومة.'));
      img.onload = () => {
        const maxEdge = 1600;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxEdge || h > maxEdge) {
          if (w >= h) {
            h = Math.round((h * maxEdge) / w);
            w = maxEdge;
          } else {
            w = Math.round((w * maxEdge) / h);
            h = maxEdge;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة في المتصفح.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function syncCustomTemplateToCloudDebounced(tpl: CustomCertTemplate) {
  if (cloudPersistTimer !== null) {
    window.clearTimeout(cloudPersistTimer);
  }
  cloudPersistTimer = window.setTimeout(() => {
    cloudPersistTimer = null;
    void cloudAssets.putAsset({
      kind: 'cert_template',
      targetId: tpl.id,
      fileName: `${tpl.name}.jpg`,
      dataUrl: tpl.imageDataUrl,
      meta: {
        name: tpl.name,
        audienceHint: tpl.audienceHint,
        orientation: tpl.orientation,
        printBackground: tpl.printBackground,
        bgFit: tpl.bgFit || 'contain',
        fields: tpl.fields,
        createdAt: tpl.createdAt,
      },
    });
  }, 650);
}

function persistCustomTemplateFields(tpl: AnyCertTemplate, fieldKey: CertFieldKey, patch: Partial<CertFieldLayout>) {
  if (tpl.kind !== 'custom') return;
  const idx = prefs.customTemplates.findIndex((c) => c.id === tpl.id);
  if (idx === -1) return;
  const existing = prefs.customTemplates[idx];
  const nextFields = { ...(existing.fields || {}) };
  nextFields[fieldKey] = { ...(nextFields[fieldKey] || {}), ...patch };
  const updated: CustomCertTemplate = { ...existing, fields: nextFields };
  prefs.customTemplates[idx] = updated;
  savePrefs(prefs);
  syncCustomTemplateToCloudDebounced(updated);
}

function applyStageZoom(host: HTMLElement, orientation: CertOrientation) {
  const stage = host.querySelector('#ac-stage-canvas') as HTMLElement | null;
  const scaleBox = host.querySelector('#ac-scale-stage') as HTMLElement | null;
  const inner = host.querySelector('#ac-live-sheet-wrap') as HTMLElement | null;
  if (!stage || !scaleBox || !inner) return;
  const { w, h } = getCertPageDimensionsMm(orientation);
  const naturalW = (w / 25.4) * 96;
  const naturalH = (h / 25.4) * 96;
  let scale = 1;
  if (previewZoom === 'fit') {
    const availW = Math.max(280, stage.clientWidth - 40);
    const availH = Math.max(380, Math.min(720, window.innerHeight - 190));
    scale = Math.max(0.32, Math.min(0.95, availW / naturalW, availH / naturalH));
  } else {
    scale = Number(previewZoom) || 0.85;
  }
  scaleBox.style.width = `${Math.round(naturalW * scale)}px`;
  scaleBox.style.height = `${Math.round(naturalH * scale)}px`;
  inner.style.width = `${Math.round(naturalW)}px`;
  inner.style.height = `${Math.round(naturalH)}px`;
  inner.style.transform = `scale(${scale.toFixed(4)})`;
}

function openUploadTemplateModal(host: HTMLElement, onAfterPrint?: (summary: string) => void) {
  let pendingDataUrl = '';
  let detectedOrientation: CertOrientation = 'landscape';

  openModal(
    'رفع قالب شهادة تقديرية مخصص',
    `
      <div style="display: flex; flex-direction: column; gap: 14px;">
        <div class="form-field">
          <label for="ac-up-name">اسم القالب</label>
          <input id="ac-up-name" class="ctrl" type="text" placeholder="مثال: شهادة تفوق المدرسة 2027" />
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="ac-up-audience">مناسب لـ</label>
            <select id="ac-up-audience" class="ctrl">
              <option value="both" selected>الطلاب والمدرسين</option>
              <option value="student">الطلاب فقط</option>
              <option value="teacher">المدرسين والكادر فقط</option>
            </select>
          </div>
          <div class="form-field">
            <label for="ac-up-orient">اتجاه الورق</label>
            <select id="ac-up-orient" class="ctrl">
              <option value="landscape" selected>A4 أفقي</option>
              <option value="portrait">A4 عمودي</option>
            </select>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="ac-up-bgfit">احتواء الصورة داخل A4</label>
            <select id="ac-up-bgfit" class="ctrl">
              <option value="contain" selected>احتواء كامل بدون قص الحواف (موصى به)</option>
              <option value="fill">تمديد لملء الورقة بالكامل</option>
              <option value="cover">ملء مع قص الزوائد</option>
            </select>
          </div>
          <div class="form-field">
            <label for="ac-up-preset">توزيع النصوص بعد الرفع</label>
            <select id="ac-up-preset" class="ctrl">
              <option value="preprinted" selected>تصميم جاهز (إظهار الاسم والصف والنص فقط)</option>
              <option value="full">قالب فارغ (إظهار جميع الحقول)</option>
            </select>
          </div>
        </div>
        <div class="form-field">
          <label for="ac-up-file">صورة القالب (PNG / JPG / WebP)</label>
          <input id="ac-up-file" class="ctrl" type="file" accept="image/*" style="padding-top: 6px;" />
          <span class="ac-token-hint">بعد الحفظ سيتم فتح شبكة المحاذاة تلقائياً لتسحب النصوص وصورة الشخص بدقة فوق القالب.</span>
        </div>
        <label class="ot-toggle-label">
          <input type="checkbox" id="ac-up-enable-photo" />
          <span>إظهار موضع صورة المكرَّم (الطالب / المعلم) مباشرة على الشهادة</span>
        </label>
        <label class="ot-toggle-label">
          <input type="checkbox" id="ac-up-print-bg" checked />
          <span>طباعة صورة الخلفية مع النصوص (أزل التحديد إذا كنت تطبع على ورق شهادة جاهز في الطابعة)</span>
        </label>
        <div id="ac-up-preview" style="display:none; border: 1px solid var(--border-hairline); border-radius: 8px; overflow: hidden; max-height: 220px; background: #f8fafc; align-items: center; justify-content: center;"></div>
        <div style="display: flex; justify-content: flex-end; gap: 8px; padding-top: 6px;">
          <button type="button" class="btn" id="ac-up-cancel">إلغاء</button>
          <button type="button" class="btn btn-primary" id="ac-up-save" disabled>حفظ وضبط أماكن النصوص</button>
        </div>
      </div>
    `
  );

  const fileInput = document.getElementById('ac-up-file') as HTMLInputElement | null;
  const nameInput = document.getElementById('ac-up-name') as HTMLInputElement | null;
  const orientSelect = document.getElementById('ac-up-orient') as HTMLSelectElement | null;
  const audSelect = document.getElementById('ac-up-audience') as HTMLSelectElement | null;
  const bgFitSelect = document.getElementById('ac-up-bgfit') as HTMLSelectElement | null;
  const presetSelect = document.getElementById('ac-up-preset') as HTMLSelectElement | null;
  const enablePhotoInput = document.getElementById('ac-up-enable-photo') as HTMLInputElement | null;
  const printBgInput = document.getElementById('ac-up-print-bg') as HTMLInputElement | null;
  const previewEl = document.getElementById('ac-up-preview') as HTMLElement | null;
  const saveBtn = document.getElementById('ac-up-save') as HTMLButtonElement | null;

  document.getElementById('ac-up-cancel')?.addEventListener('click', closeModal);

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxEdge: 1280,
        maxBytes: 320_000,
        initialQuality: 0.78,
      });
      pendingDataUrl = compressed.dataUrl;
      detectedOrientation = compressed.width >= compressed.height ? 'landscape' : 'portrait';
      if (orientSelect) orientSelect.value = detectedOrientation;
      if (nameInput && !nameInput.value.trim()) {
        nameInput.value = file.name.replace(/\.[^.]+$/, '');
      }
      if (previewEl) {
        previewEl.style.display = 'flex';
        previewEl.innerHTML = `<img src="${pendingDataUrl}" alt="معاينة القالب" style="max-width:100%; max-height:210px; object-fit:contain;" />`;
      }
      if (saveBtn) saveBtn.disabled = false;
    } catch {
      try {
        const fallback = await compressUploadedImage(file);
        pendingDataUrl = fallback;
        if (previewEl) {
          previewEl.style.display = 'flex';
          previewEl.innerHTML = `<img src="${fallback}" alt="معاينة القالب" style="max-width:100%; max-height:210px; object-fit:contain;" />`;
        }
        if (saveBtn) saveBtn.disabled = false;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر قراءة الصورة');
      }
    }
  });

  saveBtn?.addEventListener('click', () => {
    if (!pendingDataUrl) return;
    const orientation = (orientSelect?.value as CertOrientation) || detectedOrientation;
    const preset = (presetSelect?.value as CertUploadPreset) || 'preprinted';
    const initialFields = applyCertUploadPreset(orientation, preset);
    if (enablePhotoInput?.checked) {
      const base = createDefaultFieldLayouts(orientation);
      initialFields.recipientPhoto = {
        ...(initialFields.recipientPhoto || base.recipientPhoto),
        visible: true,
      };
    }

    const newTpl: CustomCertTemplate = {
      id: `custom-${Date.now()}`,
      kind: 'custom',
      name: (nameInput?.value || '').trim() || 'قالب شهادة مخصص',
      audienceHint: (audSelect?.value as CustomCertTemplate['audienceHint']) || 'both',
      orientation,
      imageDataUrl: pendingDataUrl,
      printBackground: printBgInput ? printBgInput.checked : true,
      bgFit: (bgFitSelect?.value as CertBgFit) || 'contain',
      fields: Object.keys(initialFields).length > 0 ? initialFields : undefined,
      createdAt: new Date().toISOString(),
    };
    prefs.customTemplates.unshift(newTpl);
    const saved = savePrefs(prefs);
    void cloudAssets
      .putAsset({
        kind: 'cert_template',
        targetId: newTpl.id,
        fileName: `${newTpl.name}.jpg`,
        dataUrl: newTpl.imageDataUrl,
        meta: {
          name: newTpl.name,
          audienceHint: newTpl.audienceHint,
          orientation: newTpl.orientation,
          printBackground: newTpl.printBackground,
          bgFit: newTpl.bgFit,
          fields: newTpl.fields,
          createdAt: newTpl.createdAt,
        },
      })
      .then((res) => {
        if (res.synced) {
          showToast(`تم حفظ ومزامنة قالب "${newTpl.name}" في السحابة بنجاح`);
        }
      });
    if (!saved) {
      showToast('تم حفظ القالب في ذاكرة المرفقات السحابية (مساحة المتصفح النصية ممتلئة).');
    }
    selectedTemplateId = newTpl.id;
    orientationOverride = null;
    showGuides = true;
    snapToCenter = true;
    selectedFieldKey = enablePhotoInput?.checked ? 'recipientPhoto' : 'recipientName';
    if (newTpl.audienceHint === 'student' || newTpl.audienceHint === 'teacher') {
      audience = newTpl.audienceHint;
      selectedRecipientIdx = 0;
    }
    closeModal();
    showToast('تم رفع القالب وتفعيل شبكة المحاذاة — اسحب النصوص أو الصورة مباشرة لضبط مواضعها.');
    renderAppreciationCertsWorkspace(host, onAfterPrint);
    window.setTimeout(() => {
      document.getElementById('ac-stage-canvas')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  });
}

function printCertificatesBatch(
  tpl: AnyCertTemplate,
  fields: Record<CertFieldKey, CertFieldLayout>,
  text: CertTextContent,
  recipients: ReturnType<typeof buildStudentCertRecipients>,
  summary: string,
  onAfterPrint?: (summary: string) => void
) {
  if (recipients.length === 0) {
    showToast('لا توجد أسماء مطابقة للطباعة حالياً.');
    return;
  }
  disposePrint();
  const s = store.state;
  const printBg = tpl.kind === 'custom' ? tpl.printBackground : true;
  ensureLiveStyles(tpl.orientation, printBg);

  const recipientPhotoMap = buildRecipientPhotoMap(recipients);
  const bodyHtml = recipients
    .map((r) =>
      renderAppreciationCertHtml({
        template: tpl,
        fields,
        text,
        recipient: r,
        schoolName: s.letterhead.school || 'مدرسة النور النموذجية الأساسية والثانوية',
        academicYear: s.schoolCalendar.academicYearLabel || '2026 - 2027م',
        interactive: false,
        bgOpacity: 1,
        recipientPhotoMap,
      })
    )
    .join('');

  activePrintTimer = window.setTimeout(() => {
    activePrintTimer = null;
    const printed = printHtmlDocument({
      title: `شهادات تقديرية - ${tpl.name}`,
      bodyHtml,
      paperSize: 'A4',
      orientation: tpl.orientation,
      marginMm: 0,
      rawMode: true,
      extraCss: buildAppreciationPrintCss(tpl.orientation, printBg, true),
    });
    if (printed) {
      onAfterPrint?.(summary);
    } else {
      showToast('تعذر فتح نافذة الطباعة — يمكنك تنزيل نسخة HTML مستقلة.');
    }
  }, 120);
}

export function renderAppreciationCertsWorkspace(
  host: HTMLElement,
  onAfterPrint?: (summary: string) => void
) {
  disposeDrag();
  if (!unregisterCleanup) {
    unregisterCleanup = registerViewCleanup(disposeResources);
  }

  const s = store.state;
  const schoolName = s.letterhead.school || 'مدرسة النور النموذجية الأساسية والثانوية';
  const academicYear = s.schoolCalendar.academicYearLabel || '2026 - 2027م';

  const baseRecipients =
    audience === 'student'
      ? buildStudentCertRecipients(s, studentClassFilter)
      : buildStaffCertRecipients(s, staffScopeFilter);
  const manualForAudience = customManualEntries.filter((e) => e.audience === audience);
  const fullPool = [...manualForAudience, ...baseRecipients];

  const rawSelectedIds = selectedIdsByAudience[audience] ?? null;
  const activeSelectedIds = rawSelectedIds
    ? rawSelectedIds.filter((id) => fullPool.some((r) => r.id === id))
    : null;

  const printQueue = resolveCertPrintQueue(fullPool, {
    selectedIds: activeSelectedIds,
    sortBy: certSortBy,
    limitCount: certLimitCount > 0 ? certLimitCount : null,
    copiesPerRecipient: certCopiesPerPerson,
  });
  const recipients = printQueue.unique.length > 0 ? printQueue.unique : [];
  const previewPool = recipients.length > 0 ? recipients : fullPool;

  if (selectedRecipientIdx >= previewPool.length) selectedRecipientIdx = 0;
  const currentRecipient =
    previewPool[selectedRecipientIdx] || {
      id: 'sample',
      audience,
      name: audience === 'student' ? 'اسم الطالب/ـة' : 'اسم الأستاذ/ـة',
      meta: audience === 'student' ? 'الصف الأول' : 'معلم',
      gradeOrDept: audience === 'student' ? 'الصف الأول' : 'معلم',
      sectionOrRole: '',
      metricText: '',
    };

  const tpl = getActiveTemplate();
  const printBg = tpl.kind === 'custom' ? tpl.printBackground : true;
  ensureLiveStyles(tpl.orientation, printBg);

  const fields = getOrCreateFields(tpl);
  const text = getOrCreateText(audience);
  const selField = fields[selectedFieldKey] || fields.recipientName;
  const isPhotoSelected = selectedFieldKey === 'recipientPhoto';
  const currentPhotoSrc = getRecipientPhotoUrl(currentRecipient);
  const allTemplates = getAllTemplates();
  const orientLabel = tpl.orientation === 'landscape' ? 'A4 أفقي' : 'A4 عمودي';

  const previewHtml = renderAppreciationCertHtml({
    template: tpl,
    fields,
    text,
    recipient: { ...currentRecipient, photoDataUrl: currentPhotoSrc || undefined },
    schoolName,
    academicYear,
    interactive: true,
    selectedField: selectedFieldKey,
    bgOpacity,
    showGuides,
  });

  host.innerHTML = `
    <div class="ot-studio">
      <!-- 1. Compact Audience & Template Selector + Optional Gallery Modal -->
      <section class="surface-card ot-picker-card ys-no-print" style="padding: 12px 16px;">
        <div class="toolbar" style="align-items: flex-end; gap: 12px;">
          <div class="toolbar-group" style="flex: 1; min-width: 240px; flex-wrap: wrap;">
            <div class="form-field" style="min-width: 210px;">
              <label for="ac-aud-select">فئة الشهادات</label>
              <select id="ac-aud-select" class="ctrl" aria-label="فئة الشهادات التقديرية">
                <option value="student" ${audience === 'student' ? 'selected' : ''}>شهادات الطلاب (${buildStudentCertRecipients(s, 'all').length})</option>
                <option value="teacher" ${audience === 'teacher' ? 'selected' : ''}>شهادات المدرسين والكادر (${buildStaffCertRecipients(s, 'all').length})</option>
              </select>
            </div>
            <div class="form-field" style="flex: 1; min-width: 250px;">
              <label for="ac-tpl-select">قالب الشهادة (${BUILT_IN_CERT_TEMPLATES.length} جاهز · ${prefs.customTemplates.length} مرفوع)</label>
              <select id="ac-tpl-select" class="ctrl" aria-label="اختيار قالب الشهادة التقديرية">
                ${allTemplates
                  .map(
                    (t) =>
                      `<option value="${escapeHtml(t.id)}" ${tpl.id === t.id ? 'selected' : ''}>${escapeHtml(t.name)} (${t.kind === 'custom' ? 'مرفوع يدوياً' : 'جاهز'} · ${t.orientation === 'landscape' ? 'أفقي' : 'عمودي'})</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <div class="toolbar-group" style="flex-wrap: wrap;">
            <button type="button" class="btn btn-sm" id="ac-gallery-btn">
              <span>معرض القوالب</span>
            </button>
            <button type="button" class="btn btn-sm" id="ac-cloud-sync-btn" title="مزامنة القوالب المرفوعة مع السحابة">
              ${icon('refresh', 14)}
              <span>مزامنة السحابة</span>
            </button>
            <button type="button" class="btn btn-sm btn-primary" id="ac-upload-btn">
              ${icon('upload', 14)}
              <span>رفع قالب يدوي</span>
            </button>
          </div>
        </div>
      </section>

      <!-- 2. Spacious Command Deck + 3-Column Settings Drawer + Interactive Zoomable Stage -->
      <section class="surface-card ot-deck-card">
        <div class="ot-command-bar ys-no-print">
          <div class="ot-command-title">
            <h2 class="section-title">${escapeHtml(tpl.name)}</h2>
            <div class="meta-line">
              <span>${audience === 'student' ? 'للطالب/ـة' : 'للمدرس/ـة والكادر'}</span>
              <span class="meta-sep">·</span>
              <span>${orientLabel}</span>
              <span class="meta-sep">·</span>
              <span>${printBg ? 'طباعة كاملة مع الخلفية' : 'نصوص فقط على ورق جاهز'}</span>
              <span class="meta-sep">·</span>
              <span>المحدّد للطباعة: ${printQueue.unique.length} اسم × ${printQueue.copies} نسخة = ${printQueue.expanded.length} ورقة</span>
            </div>
          </div>

          <div class="ot-command-actions">
            <button type="button" class="btn" id="ac-toggle-settings" aria-expanded="${settingsOpen}">
              <span>${settingsOpen ? 'إخفاء الإعدادات' : 'تعديل الإعدادات'}</span>
            </button>
            <button type="button" class="btn" id="ac-html-btn" ${printQueue.expanded.length === 0 ? 'disabled' : ''}>تنزيل HTML</button>
            <button type="button" class="btn" id="ac-pdf-btn" ${printQueue.expanded.length === 0 ? 'disabled' : ''}>تحميل PDF</button>
            <button type="button" class="btn" id="ac-print-one-btn">طباعة الحالي</button>
            <button type="button" class="btn btn-primary" id="ac-print-all-btn" ${printQueue.expanded.length === 0 ? 'disabled' : ''}>
              ${icon('print', 15)}
              <span>طباعة المحددين (${printQueue.expanded.length} ورقة)</span>
            </button>
          </div>
        </div>

        <div class="ot-settings-drawer ys-no-print ${settingsOpen ? '' : 'collapsed'}" id="ac-settings-drawer">
          <!-- Column 1: Recipient Scope & Paper -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">المكرَّم ونطاق الطباعة</span>
              <span class="status-text status-info">${printQueue.unique.length} / ${fullPool.length} اسم</span>
            </div>

            ${
              audience === 'student'
                ? `
              <div class="form-field">
                <label for="ac-class-filter">الصف / الشعبة</label>
                <select id="ac-class-filter" class="ctrl">
                  <option value="all" ${studentClassFilter === 'all' ? 'selected' : ''}>جميع الطلاب المقيدين</option>
                  ${s.classes
                    .map(
                      (c) =>
                        `<option value="${escapeHtml(c.code)}" ${studentClassFilter === c.code ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                    )
                    .join('')}
                </select>
              </div>
            `
                : `
              <div class="form-field">
                <label for="ac-staff-scope">فئة الكادر</label>
                <select id="ac-staff-scope" class="ctrl">
                  <option value="teachers" ${staffScopeFilter === 'teachers' ? 'selected' : ''}>المعلمون والمدرسون فقط</option>
                  <option value="all" ${staffScopeFilter === 'all' ? 'selected' : ''}>جميع الكادر (معلمين وإداريين)</option>
                </select>
              </div>
            `
            }

            <button type="button" class="btn btn-sm" id="ac-pick-names-btn" style="justify-content: space-between;">
              <span>اختيار الأسماء وإضافة يدوية</span>
              <span class="status-text status-info">${activeSelectedIds ? `محدد: ${activeSelectedIds.length}` : `الكل (${fullPool.length})`}</span>
            </button>

            <div class="ot-metrics-3">
              <div class="form-field">
                <label for="ac-sort-by">الترتيب</label>
                <select id="ac-sort-by" class="ctrl">
                  <option value="default" ${certSortBy === 'default' ? 'selected' : ''}>الافتراضي</option>
                  <option value="alpha" ${certSortBy === 'alpha' ? 'selected' : ''}>أبجدياً</option>
                  <option value="group" ${certSortBy === 'group' ? 'selected' : ''}>حسب الصف</option>
                </select>
              </div>
              <div class="form-field">
                <label for="ac-limit-count">العدد (0=الكل)</label>
                <input id="ac-limit-count" type="number" min="0" max="500" step="1" class="ctrl tabular-nums" value="${certLimitCount}" />
              </div>
              <div class="form-field">
                <label for="ac-copies-count">النسخ/اسم</label>
                <input id="ac-copies-count" type="number" min="1" max="10" step="1" class="ctrl tabular-nums" value="${certCopiesPerPerson}" />
              </div>
            </div>

            <div class="form-field">
              <label for="ac-recipient-select">${audience === 'student' ? 'الطالب المعروض للمعاينة' : 'المدرس المعروض للمعاينة'}</label>
              <select id="ac-recipient-select" class="ctrl">
                ${
                  previewPool.length > 0
                    ? previewPool
                        .map(
                          (r, i) =>
                            `<option value="${i}" ${i === selectedRecipientIdx ? 'selected' : ''}>${escapeHtml(r.name)} (${escapeHtml(r.gradeOrDept)})</option>`
                        )
                        .join('')
                    : `<option value="0">لا توجد سجلات</option>`
                }
              </select>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label for="ac-orientation">اتجاه الورق</label>
                <select id="ac-orientation" class="ctrl">
                  <option value="landscape" ${tpl.orientation === 'landscape' ? 'selected' : ''}>A4 أفقي</option>
                  <option value="portrait" ${tpl.orientation === 'portrait' ? 'selected' : ''}>A4 عمودي</option>
                </select>
              </div>
              <div class="form-field">
                <label for="ac-bg-opacity">شفافية الخلفية (${Math.round(bgOpacity * 100)}%)</label>
                <input id="ac-bg-opacity" type="range" min="0.2" max="1" step="0.05" value="${bgOpacity}" style="margin-top: 8px;" />
              </div>
            </div>

            <div class="form-field">
              <label>صورة المكرَّم الحالي (${escapeHtml(currentRecipient.name)})</label>
              <div class="ac-photo-box">
                <div class="ac-photo-thumb">
                  ${currentPhotoSrc ? `<img src="${escapeHtml(currentPhotoSrc)}" alt="${escapeHtml(currentRecipient.name)}" />` : `<span>بدون</span>`}
                </div>
                <div class="ac-photo-actions">
                  <label class="btn btn-sm btn-primary" for="ac-person-photo-input" style="cursor:pointer;">
                    ${icon('upload', 13)}
                    <span>${currentPhotoSrc ? 'تغيير الصورة' : 'إضافة صورة للشخص'}</span>
                  </label>
                  <input type="file" id="ac-person-photo-input" accept="image/jpeg,image/png,image/webp" style="display:none;" />
                  ${currentPhotoSrc ? `<button type="button" class="btn btn-sm" id="ac-person-photo-del" style="color:var(--danger);">حذف</button>` : ''}
                </div>
              </div>
              <span class="ac-token-hint">تُحفظ صور الطلاب تلقائياً في ملفاتهم السحابية عند توفر الصلاحية.</span>
            </div>

            ${
              tpl.kind === 'custom'
                ? `
              <div class="form-field">
                <label for="ac-bg-fit">طريقة ملاءمة القالب المرفوع</label>
                <select id="ac-bg-fit" class="ctrl">
                  <option value="contain" ${(tpl.bgFit || 'contain') === 'contain' ? 'selected' : ''}>احتواء كامل بدون قص الحواف</option>
                  <option value="fill" ${tpl.bgFit === 'fill' ? 'selected' : ''}>تمديد لملء ورقة A4</option>
                  <option value="cover" ${tpl.bgFit === 'cover' ? 'selected' : ''}>ملء كامل مع قص الزوائد</option>
                </select>
              </div>
              <label class="ot-toggle-label">
                <input type="checkbox" id="ac-print-bg" ${tpl.printBackground ? 'checked' : ''} />
                <span>طباعة صورة الخلفية المرفوعة مع النصوص</span>
              </label>
            `
                : ''
            }
          </div>

          <!-- Column 2: Editable Text & Signatories -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">نصوص الشهادة والتوقيعات</span>
              <button type="button" class="btn btn-sm" id="ac-reset-text">استعادة النص</button>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label for="ac-txt-title">عنوان الشهادة</label>
                <input id="ac-txt-title" class="ctrl" type="text" value="${escapeHtml(text.title)}" />
              </div>
              <div class="form-field">
                <label for="ac-txt-date">تاريخ الإصدار</label>
                <input id="ac-txt-date" class="ctrl" type="text" value="${escapeHtml(text.dateText)}" />
              </div>
            </div>

            <div class="form-field">
              <label for="ac-txt-subtitle">سطر المناسبة</label>
              <input id="ac-txt-subtitle" class="ctrl" type="text" value="${escapeHtml(text.subtitle)}" />
            </div>

            <div class="form-field">
              <label for="ac-txt-label">عبارة التقديم</label>
              <input id="ac-txt-label" class="ctrl" type="text" value="${escapeHtml(text.recipientLabel)}" />
            </div>

            <div class="form-field">
              <label for="ac-txt-body">نص الشكر والتقدير</label>
              <textarea id="ac-txt-body" class="ctrl ac-body-textarea">${escapeHtml(text.body)}</textarea>
              <span class="ac-token-hint">متغيرات تلقائية: {الاسم} · {الصف} · {التخصص} · {المدرسة} · {العام}</span>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label for="ac-txt-sig-r">التوقيع الأيمن</label>
                <input id="ac-txt-sig-r" class="ctrl" type="text" value="${escapeHtml(text.sigRightTitle)}" />
              </div>
              <div class="form-field">
                <label for="ac-txt-sig-l">التوقيع الأيسر</label>
                <input id="ac-txt-sig-l" class="ctrl" type="text" value="${escapeHtml(text.sigLeftTitle)}" />
              </div>
            </div>
          </div>

          <!-- Column 3: Field Coordinates, Quick Visibility Chips & Photo Style -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">تحريك وتنسيق العناصر (سحب مباشر / أسهم)</span>
              <button type="button" class="btn btn-sm" id="ac-reset-layout">إعادة التوزيع</button>
            </div>

            <div class="ac-field-chips" role="group" aria-label="اختيار وإظهار عناصر الشهادة">
              ${(Object.keys(fields) as CertFieldKey[])
                .map((k) => {
                  const f = fields[k];
                  return `<span class="ac-field-chip ${k === selectedFieldKey ? 'selected' : ''} ${f.visible ? '' : 'hidden-field'}">
                    <button type="button" class="ac-field-chip-sel" data-ac-chip-sel="${k}">${escapeHtml(SHORT_FIELD_LABELS[k])}</button>
                    <button type="button" class="ac-field-chip-eye" data-ac-chip-eye="${k}" title="${f.visible ? 'إخفاء الحقل' : 'إظهار الحقل'}">${f.visible ? '✓' : '○'}</button>
                  </span>`;
                })
                .join('')}
            </div>

            <div class="form-field">
              <label for="ac-field-select">العنصر المحدد</label>
              <select id="ac-field-select" class="ctrl">
                ${(Object.keys(fields) as CertFieldKey[])
                  .map(
                    (k) =>
                      `<option value="${k}" ${k === selectedFieldKey ? 'selected' : ''}>${escapeHtml(CERT_FIELD_LABELS[k])}</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="ot-metrics-3">
              <div class="form-field">
                <label for="ac-f-x">أفقي X%</label>
                <input id="ac-f-x" type="number" min="4" max="96" step="0.5" class="ctrl tabular-nums" value="${selField.xPct}" />
              </div>
              <div class="form-field">
                <label for="ac-f-y">رأسي Y%</label>
                <input id="ac-f-y" type="number" min="4" max="96" step="0.5" class="ctrl tabular-nums" value="${selField.yPct}" />
              </div>
              ${
                isPhotoSelected
                  ? `
                <div class="form-field">
                  <label for="ac-f-width">حجم الصورة (%)</label>
                  <input id="ac-f-width" type="number" min="6" max="45" step="0.5" class="ctrl tabular-nums" value="${selField.widthPct}" />
                </div>
              `
                  : `
                <div class="form-field">
                  <label for="ac-f-size">الخط (pt)</label>
                  <input id="ac-f-size" type="number" min="7" max="44" step="0.5" class="ctrl tabular-nums" value="${selField.fontSizePt}" />
                </div>
              `
              }
            </div>

            <div class="ac-nudge-row" aria-label="تحريك دقيق للعنصر">
              <button type="button" class="btn btn-sm" data-ac-nudge="0,-0.5" title="للأعلى">↑</button>
              <button type="button" class="btn btn-sm" data-ac-nudge="0,0.5" title="للأسفل">↓</button>
              <button type="button" class="btn btn-sm" data-ac-nudge="0.5,0" title="لليمين">→</button>
              <button type="button" class="btn btn-sm" data-ac-nudge="-0.5,0" title="لليسار">←</button>
              <button type="button" class="btn btn-sm" id="ac-center-x-btn">توسيط أفقي</button>
              <button type="button" class="btn btn-sm" id="ac-center-y-btn">توسيط رأسي</button>
            </div>

            ${
              isPhotoSelected
                ? `
              <div class="form-grid">
                <div class="form-field">
                  <label for="ac-p-shape">شكل إطار الصورة</label>
                  <select id="ac-p-shape" class="ctrl">
                    <option value="rounded" ${(selField.photoShape || 'rounded') === 'rounded' ? 'selected' : ''}>زوايا ناعمة</option>
                    <option value="circle" ${selField.photoShape === 'circle' ? 'selected' : ''}>دائري</option>
                    <option value="square" ${selField.photoShape === 'square' ? 'selected' : ''}>مربع</option>
                    <option value="portrait" ${selField.photoShape === 'portrait' ? 'selected' : ''}>بورتريه (3:4)</option>
                  </select>
                </div>
                <div class="form-field">
                  <label for="ac-p-borderw">سُمك الإطار (px)</label>
                  <input id="ac-p-borderw" type="number" min="1" max="10" step="1" class="ctrl tabular-nums" value="${selField.photoBorderWidthPx ?? 3}" />
                </div>
              </div>
              <div class="form-field">
                <label for="ac-f-color">لون الإطار</label>
                <div class="ac-color-row">
                  <input id="ac-f-color" type="color" class="ac-color-input" value="${selField.color}" />
                  <label class="ot-toggle-label">
                    <input type="checkbox" id="ac-f-bold" ${selField.bold ? 'checked' : ''} />
                    <span>إظهار الإطار</span>
                  </label>
                  <label class="ot-toggle-label">
                    <input type="checkbox" id="ac-f-visible" ${selField.visible ? 'checked' : ''} />
                    <span>إظهار الصورة</span>
                  </label>
                </div>
              </div>
            `
                : `
              <div class="form-grid">
                <div class="form-field">
                  <label for="ac-f-width">عرض الصندوق (%)</label>
                  <input id="ac-f-width" type="number" min="12" max="96" step="1" class="ctrl tabular-nums" value="${selField.widthPct}" />
                </div>
                <div class="form-field">
                  <label for="ac-f-align">المحاذاة</label>
                  <select id="ac-f-align" class="ctrl">
                    <option value="center" ${selField.align === 'center' ? 'selected' : ''}>توسيط</option>
                    <option value="right" ${selField.align === 'right' ? 'selected' : ''}>يمين</option>
                    <option value="left" ${selField.align === 'left' ? 'selected' : ''}>يسار</option>
                  </select>
                </div>
              </div>

              <div class="form-field">
                <label for="ac-f-color">لون النص</label>
                <div class="ac-color-row">
                  <input id="ac-f-color" type="color" class="ac-color-input" value="${selField.color}" />
                  <label class="ot-toggle-label">
                    <input type="checkbox" id="ac-f-bold" ${selField.bold ? 'checked' : ''} />
                    <span>خط عريض</span>
                  </label>
                  <label class="ot-toggle-label">
                    <input type="checkbox" id="ac-f-visible" ${selField.visible ? 'checked' : ''} />
                    <span>إظهار الحقل</span>
                  </label>
                </div>
              </div>
            `
            }
          </div>
        </div>

        <!-- Zoom & Guides Toolbar -->
        <div class="ot-stage-toolbar ys-no-print" style="flex-wrap: wrap; gap: 8px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span class="meta-line">
              <span>اسحب أي نص أو صورة مباشرة، أو اسحب النقطة الزرقاء لتغيير الحجم، أو استخدم أسهم لوحة المفاتيح</span>
            </span>
            <button type="button" class="btn btn-sm ${showGuides ? 'btn-primary' : ''}" id="ac-toggle-guides">شبكة المحاذاة</button>
            <button type="button" class="btn btn-sm ${snapToCenter ? 'btn-primary' : ''}" id="ac-toggle-snap">انجذاب للمنتصف</button>
          </div>
          <div class="segmented" role="group" aria-label="تكبير الشهادة">
            ${(
              [
                ['fit', 'ملاءمة'],
                ['0.65', '65%'],
                ['0.85', '85%'],
                ['1', '100%'],
              ] as const
            )
              .map(
                ([val, label]) => `
              <button type="button" class="seg-btn ${previewZoom === val ? 'active' : ''}" data-ac-zoom="${val}">
                ${label}
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <!-- Preview Canvas -->
        <div class="ot-stage-canvas" id="ac-stage-canvas">
          <div class="ac-scale-stage" id="ac-scale-stage">
            <div class="ac-sheet-shadow" id="ac-live-sheet-wrap">${previewHtml}</div>
          </div>
        </div>
      </section>
    </div>
  `;

  applyStageZoom(host, tpl.orientation);

  // Audience dropdown
  document.getElementById('ac-aud-select')?.addEventListener('change', (e) => {
    audience = (e.target as HTMLSelectElement).value as CertAudience;
    selectedRecipientIdx = 0;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });

  // Template dropdown
  document.getElementById('ac-tpl-select')?.addEventListener('change', (e) => {
    selectedTemplateId = (e.target as HTMLSelectElement).value || BUILT_IN_CERT_TEMPLATES[0].id;
    orientationOverride = null;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });

  // Optional visual gallery modal
  document.getElementById('ac-gallery-btn')?.addEventListener('click', () => {
    const dialog = openModal(
      'معرض قوالب الشهادات التقديرية',
      `
        <div class="ac-tpl-grid">
          ${allTemplates
            .map(
              (t) => `
            <div class="ac-tpl-card ${tpl.id === t.id ? 'active' : ''}" data-ac-modal-tpl="${escapeHtml(t.id)}" role="button" tabindex="0">
              ${
                t.kind === 'custom'
                  ? `<button type="button" class="ac-tpl-del" data-ac-modal-del="${escapeHtml(t.id)}" title="حذف القالب المرفوع" aria-label="حذف القالب">×</button>`
                  : ''
              }
              <div class="ac-tpl-thumb">${buildMiniThumbHtml(t)}</div>
              <div class="ot-tpl-title">${escapeHtml(t.name)}</div>
              <div class="ot-tpl-meta">
                <span>${t.kind === 'custom' ? 'مرفوع يدوياً' : 'قالب جاهز'}</span>
                <span class="meta-sep">·</span>
                <span>${t.orientation === 'landscape' ? 'أفقي' : 'عمودي'}</span>
              </div>
            </div>
          `
            )
            .join('')}
          <button type="button" class="ac-tpl-card ac-upload-card" id="ac-modal-upload-tile">
            ${icon('upload', 22)}
            <strong style="font-size: var(--text-xs);">رفع تصميم جديد</strong>
            <span style="font-size: 0.7rem; color: var(--text-muted);">PNG / JPG / WebP</span>
          </button>
        </div>
      `,
      '820px'
    );
    if (!dialog) return;
    dialog.querySelectorAll<HTMLElement>('[data-ac-modal-tpl]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-ac-modal-del]')) return;
        selectedTemplateId = card.dataset.acModalTpl || BUILT_IN_CERT_TEMPLATES[0].id;
        orientationOverride = null;
        closeModal();
        renderAppreciationCertsWorkspace(host, onAfterPrint);
      });
    });
    dialog.querySelectorAll<HTMLButtonElement>('[data-ac-modal-del]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const delId = btn.dataset.acModalDel;
        if (!delId) return;
        prefs.customTemplates = prefs.customTemplates.filter((t) => t.id !== delId);
        savePrefs(prefs);
        void cloudAssets.deleteAsset('cert_template', delId);
        if (selectedTemplateId === delId) {
          selectedTemplateId = BUILT_IN_CERT_TEMPLATES[0].id;
        }
        closeModal();
        showToast('تم حذف القالب المخصص من الجهاز والسحابة.');
        renderAppreciationCertsWorkspace(host, onAfterPrint);
      });
    });
    dialog.querySelector('#ac-modal-upload-tile')?.addEventListener('click', () => {
      closeModal();
      openUploadTemplateModal(host, onAfterPrint);
    });
  });

  // Cloud sync trigger
  document.getElementById('ac-cloud-sync-btn')?.addEventListener('click', async () => {
    showToast('جاري مزامنة قوالب الشهادات مع السحابة...');
    const pushed = await pushCustomCertTemplatesToCloud();
    const pulled = await pullCustomCertTemplatesFromCloud();
    if (!pulled.ok) {
      showToast(pulled.error || 'سجّل الدخول بحساب Google أولاً لمزامنة القوالب.');
    } else {
      showToast(`تمت المزامنة: رفع ${pushed.uploaded} · استرداد ${pulled.loaded} قالب.`);
      renderAppreciationCertsWorkspace(host, onAfterPrint);
    }
  });

  // Upload trigger
  document.getElementById('ac-upload-btn')?.addEventListener('click', () =>
    openUploadTemplateModal(host, onAfterPrint)
  );

  // Collapse toggle
  document.getElementById('ac-toggle-settings')?.addEventListener('click', () => {
    settingsOpen = !settingsOpen;
    const drawer = document.getElementById('ac-settings-drawer');
    const toggleBtn = document.getElementById('ac-toggle-settings');
    drawer?.classList.toggle('collapsed', !settingsOpen);
    toggleBtn?.setAttribute('aria-expanded', String(settingsOpen));
    const span = toggleBtn?.querySelector('span');
    if (span) span.textContent = settingsOpen ? 'إخفاء الإعدادات' : 'تعديل الإعدادات';
    applyStageZoom(host, tpl.orientation);
  });

  // Zoom controls
  host.querySelectorAll<HTMLButtonElement>('[data-ac-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      previewZoom = btn.dataset.acZoom as typeof previewZoom;
      host.querySelectorAll<HTMLButtonElement>('[data-ac-zoom]').forEach((b) => {
        b.classList.toggle('active', b.dataset.acZoom === previewZoom);
      });
      applyStageZoom(host, tpl.orientation);
    });
  });

  // Scope & recipient controls
  document.getElementById('ac-class-filter')?.addEventListener('change', (e) => {
    studentClassFilter = (e.target as HTMLSelectElement).value;
    selectedRecipientIdx = 0;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-staff-scope')?.addEventListener('change', (e) => {
    staffScopeFilter = (e.target as HTMLSelectElement).value as typeof staffScopeFilter;
    selectedRecipientIdx = 0;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-recipient-select')?.addEventListener('change', (e) => {
    selectedRecipientIdx = Number((e.target as HTMLSelectElement).value) || 0;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-sort-by')?.addEventListener('change', (e) => {
    certSortBy = (e.target as HTMLSelectElement).value as CertPrintSortMode;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-limit-count')?.addEventListener('change', (e) => {
    certLimitCount = Math.max(0, Math.floor(Number((e.target as HTMLInputElement).value) || 0));
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-copies-count')?.addEventListener('change', (e) => {
    certCopiesPerPerson = Math.max(1, Math.min(10, Math.floor(Number((e.target as HTMLInputElement).value) || 1)));
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-pick-names-btn')?.addEventListener('click', () => {
    const workingSet = new Set<string>(activeSelectedIds ?? fullPool.map((r) => r.id));

    const getPoolNow = () => {
      const manual = customManualEntries.filter((e) => e.audience === audience);
      return [...manual, ...baseRecipients];
    };

    const renderRows = (q = '') => {
      const term = q.trim().toLowerCase();
      const poolNow = getPoolNow();
      const filtered = poolNow.filter(
        (r) =>
          !term ||
          r.name.toLowerCase().includes(term) ||
          r.gradeOrDept.toLowerCase().includes(term) ||
          r.meta.toLowerCase().includes(term)
      );
      if (filtered.length === 0) {
        return `<div style="padding:18px; text-align:center; color:var(--text-muted); font-size:var(--text-xs);">لا توجد أسماء مطابقة</div>`;
      }
      return filtered
        .map((r) => {
          const isManual = r.id.startsWith('manual-');
          return `
        <label class="name-picker-row">
          <div style="display:flex; align-items:center; gap:10px; min-width:0;">
            <input type="checkbox" data-ac-pick-id="${escapeHtml(r.id)}" ${workingSet.has(r.id) ? 'checked' : ''} />
            <div style="min-width:0;">
              <strong style="font-size:var(--text-sm); display:block;">${escapeHtml(r.name)}</strong>
              <span class="meta-line">${escapeHtml(r.meta || r.gradeOrDept)}${isManual ? ' · اسم مضاف يدوياً' : ''}</span>
            </div>
          </div>
          ${
            isManual
              ? `<button type="button" class="btn btn-sm" data-ac-del-manual="${escapeHtml(r.id)}" style="color:var(--danger);">حذف</button>`
              : `<span class="meta-line">${escapeHtml(r.sectionOrRole || '')}</span>`
          }
        </label>
      `;
        })
        .join('');
    };

    openModal(
      audience === 'student' ? 'تحديد الطلاب وإضافة أسماء يدوية للشهادات' : 'تحديد المدرسين وإضافة أسماء يدوية للشهادات',
      `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <input id="ac-pick-search" class="ctrl" type="search" placeholder="ابحث بالاسم أو الصف أو التخصص..." />
          <div class="name-picker-toolbar">
            <div class="name-picker-quick">
              <button type="button" class="btn btn-sm" id="ac-pick-all">تحديد الكل</button>
              <button type="button" class="btn btn-sm" id="ac-pick-none">مسح التحديد</button>
              <button type="button" class="btn btn-sm" id="ac-pick-top3">أول 3</button>
              <button type="button" class="btn btn-sm" id="ac-pick-top5">أول 5</button>
              <button type="button" class="btn btn-sm" id="ac-pick-top10">أول 10</button>
            </div>
            <span class="status-text status-info" id="ac-pick-count">المختار: ${workingSet.size} / ${fullPool.length}</span>
          </div>
          <div class="name-picker-list" id="ac-pick-list">${renderRows()}</div>
          <div class="name-picker-add-box">
            <input id="ac-manual-name" class="ctrl" type="text" placeholder="إضافة اسم مخصص (مثلاً: ضيف شرف / ولي أمر)" />
            <input id="ac-manual-meta" class="ctrl" type="text" placeholder="${audience === 'student' ? 'الصف أو اللقب' : 'الصفة أو التخصص'}" />
            <button type="button" class="btn" id="ac-manual-add-btn">+ إضافة</button>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding-top:4px;">
            <button type="button" class="btn btn-sm" id="ac-pick-reset-all">إظهار الجميع</button>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn" id="ac-pick-cancel">إلغاء</button>
              <button type="button" class="btn btn-primary" id="ac-pick-apply">اعتماد الأسماء المحددة</button>
            </div>
          </div>
        </div>
      `
    );

    const listEl = document.getElementById('ac-pick-list') as HTMLElement | null;
    const countEl = document.getElementById('ac-pick-count') as HTMLElement | null;
    const searchEl = document.getElementById('ac-pick-search') as HTMLInputElement | null;

    const syncList = () => {
      const poolNow = getPoolNow();
      if (listEl) listEl.innerHTML = renderRows(searchEl?.value || '');
      if (countEl) countEl.textContent = `المختار: ${workingSet.size} / ${poolNow.length}`;
      listEl?.querySelectorAll<HTMLInputElement>('[data-ac-pick-id]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const id = cb.dataset.acPickId!;
          if (cb.checked) workingSet.add(id);
          else workingSet.delete(id);
          if (countEl) countEl.textContent = `المختار: ${workingSet.size} / ${getPoolNow().length}`;
        });
      });
      listEl?.querySelectorAll<HTMLButtonElement>('[data-ac-del-manual]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const delId = btn.dataset.acDelManual!;
          customManualEntries = customManualEntries.filter((x) => x.id !== delId);
          workingSet.delete(delId);
          syncList();
        });
      });
    };

    syncList();
    searchEl?.addEventListener('input', syncList);
    document.getElementById('ac-pick-all')?.addEventListener('click', () => {
      getPoolNow().forEach((r) => workingSet.add(r.id));
      syncList();
    });
    document.getElementById('ac-pick-none')?.addEventListener('click', () => {
      workingSet.clear();
      syncList();
    });
    document.getElementById('ac-pick-top3')?.addEventListener('click', () => {
      workingSet.clear();
      getPoolNow().slice(0, 3).forEach((r) => workingSet.add(r.id));
      syncList();
    });
    document.getElementById('ac-pick-top5')?.addEventListener('click', () => {
      workingSet.clear();
      getPoolNow().slice(0, 5).forEach((r) => workingSet.add(r.id));
      syncList();
    });
    document.getElementById('ac-pick-top10')?.addEventListener('click', () => {
      workingSet.clear();
      getPoolNow().slice(0, 10).forEach((r) => workingSet.add(r.id));
      syncList();
    });
    document.getElementById('ac-manual-add-btn')?.addEventListener('click', () => {
      const nameInput = document.getElementById('ac-manual-name') as HTMLInputElement | null;
      const metaInput = document.getElementById('ac-manual-meta') as HTMLInputElement | null;
      const name = (nameInput?.value || '').trim();
      if (!name) {
        showToast('أدخل الاسم أولاً.');
        return;
      }
      const meta = (metaInput?.value || '').trim() || (audience === 'student' ? 'مكرّم' : 'تقدير خاص');
      const id = `manual-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      customManualEntries.unshift({
        id,
        audience,
        name,
        meta,
        gradeOrDept: meta,
        sectionOrRole: 'إضافة يدوية',
        metricText: '',
      });
      workingSet.add(id);
      if (nameInput) nameInput.value = '';
      if (metaInput) metaInput.value = '';
      syncList();
      showToast(`تمت إضافة "${name}" للقائمة.`);
    });
    document.getElementById('ac-pick-reset-all')?.addEventListener('click', () => {
      selectedIdsByAudience[audience] = null;
      closeModal();
      renderAppreciationCertsWorkspace(host, onAfterPrint);
    });
    document.getElementById('ac-pick-cancel')?.addEventListener('click', closeModal);
    document.getElementById('ac-pick-apply')?.addEventListener('click', () => {
      selectedIdsByAudience[audience] = getPoolNow()
        .filter((r) => workingSet.has(r.id))
        .map((r) => r.id);
      selectedRecipientIdx = 0;
      closeModal();
      renderAppreciationCertsWorkspace(host, onAfterPrint);
      showToast(`تم تحديد ${selectedIdsByAudience[audience]?.length || 0} اسم للطباعة`);
    });
  });

  document.getElementById('ac-orientation')?.addEventListener('change', (e) => {
    orientationOverride = (e.target as HTMLSelectElement).value as CertOrientation;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-bg-opacity')?.addEventListener('input', (e) => {
    bgOpacity = Number((e.target as HTMLInputElement).value);
    const bgLayer = host.querySelector('.ac-bg-layer') as HTMLElement | null;
    if (bgLayer) bgLayer.style.opacity = String(bgOpacity);
    const label = host.querySelector('label[for="ac-bg-opacity"]');
    if (label) label.textContent = `شفافية الخلفية (${Math.round(bgOpacity * 100)}%)`;
  });
  document.getElementById('ac-bg-fit')?.addEventListener('change', (e) => {
    if (tpl.kind !== 'custom') return;
    const bgFit = (e.target as HTMLSelectElement).value as CertBgFit;
    const idx = prefs.customTemplates.findIndex((c) => c.id === tpl.id);
    if (idx >= 0) {
      const updated = { ...prefs.customTemplates[idx], bgFit };
      prefs.customTemplates[idx] = updated;
      savePrefs(prefs);
      syncCustomTemplateToCloudDebounced(updated);
    }
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-print-bg')?.addEventListener('change', (e) => {
    if (tpl.kind !== 'custom') return;
    const checked = (e.target as HTMLInputElement).checked;
    const idx = prefs.customTemplates.findIndex((c) => c.id === tpl.id);
    if (idx >= 0) {
      const updated = { ...prefs.customTemplates[idx], printBackground: checked };
      prefs.customTemplates[idx] = updated;
      savePrefs(prefs);
      syncCustomTemplateToCloudDebounced(updated);
    }
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });

  // Guides & snap toggles
  document.getElementById('ac-toggle-guides')?.addEventListener('click', () => {
    showGuides = !showGuides;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-toggle-snap')?.addEventListener('click', () => {
    snapToCenter = !snapToCenter;
    const btn = document.getElementById('ac-toggle-snap');
    btn?.classList.toggle('btn-primary', snapToCenter);
    showToast(snapToCenter ? 'تم تفعيل الانجذاب التلقائي للمنتصف.' : 'تم تعطيل الانجذاب التلقائي.');
  });

  // Auto-fetch recipient cloud photo if missing locally
  if (!currentPhotoSrc && !currentRecipient.id.startsWith('manual-') && cloudSync.snapshot.user) {
    const kind = currentRecipient.audience === 'student' ? 'student_photo' : 'teacher_doc';
    const targetId = currentRecipient.audience === 'student' ? currentRecipient.id : `cert_photo_${currentRecipient.id}`;
    void cloudAssets.fetchAssetFromCloud(kind, targetId).then((remote) => {
      if (remote?.dataUrl) {
        updatePreviewInPlace();
        const thumb = host.querySelector('.ac-photo-thumb');
        if (thumb) {
          thumb.innerHTML = `<img src="${escapeHtml(remote.dataUrl)}" alt="${escapeHtml(currentRecipient.name)}" />`;
        }
      }
    });
  }

  // Recipient photo upload/delete
  document.getElementById('ac-person-photo-input')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxEdge: 640,
        maxBytes: 180_000,
        initialQuality: 0.84,
      });
      const msg = await saveRecipientPhoto(currentRecipient, compressed.dataUrl);
      fields.recipientPhoto = { ...fields.recipientPhoto, visible: true };
      persistCustomTemplateFields(tpl, 'recipientPhoto', { visible: true });
      selectedFieldKey = 'recipientPhoto';
      showToast(`${msg} يمكنك الآن سحبها وتغيير حجمها على الشهادة.`);
      renderAppreciationCertsWorkspace(host, onAfterPrint);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحميل صورة الشخص.');
    }
  });
  document.getElementById('ac-person-photo-del')?.addEventListener('click', async () => {
    await deleteRecipientPhoto(currentRecipient);
    showToast('تم حذف صورة المكرَّم.');
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });

  // Live text updater (without losing focus!)
  const updatePreviewInPlace = () => {
    const wrap = document.getElementById('ac-live-sheet-wrap');
    if (!wrap) return;
    const latestPhoto = getRecipientPhotoUrl(currentRecipient);
    wrap.innerHTML = renderAppreciationCertHtml({
      template: tpl,
      fields,
      text,
      recipient: { ...currentRecipient, photoDataUrl: latestPhoto || undefined },
      schoolName,
      academicYear,
      interactive: true,
      selectedField: selectedFieldKey,
      bgOpacity,
      showGuides,
    });
    bindDragHandlers();
  };

  const bindTextInput = (id: string, key: keyof CertTextContent) => {
    document.getElementById(id)?.addEventListener('input', (e) => {
      text[key] = (e.target as HTMLInputElement | HTMLTextAreaElement).value;
      updatePreviewInPlace();
    });
  };
  bindTextInput('ac-txt-title', 'title');
  bindTextInput('ac-txt-subtitle', 'subtitle');
  bindTextInput('ac-txt-label', 'recipientLabel');
  bindTextInput('ac-txt-body', 'body');
  bindTextInput('ac-txt-date', 'dateText');
  bindTextInput('ac-txt-sig-r', 'sigRightTitle');
  bindTextInput('ac-txt-sig-l', 'sigLeftTitle');

  document.getElementById('ac-reset-text')?.addEventListener('click', () => {
    delete textByAudience[audience];
    showToast('تمت استعادة النصوص الافتراضية للشهادة.');
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });

  // Quick field chips
  host.querySelectorAll<HTMLButtonElement>('[data-ac-chip-sel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedFieldKey = btn.dataset.acChipSel as CertFieldKey;
      renderAppreciationCertsWorkspace(host, onAfterPrint);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-ac-chip-eye]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.acChipEye as CertFieldKey;
      const nextVis = !fields[k].visible;
      fields[k] = { ...fields[k], visible: nextVis };
      persistCustomTemplateFields(tpl, k, { visible: nextVis });
      if (nextVis) selectedFieldKey = k;
      renderAppreciationCertsWorkspace(host, onAfterPrint);
    });
  });

  // Field controls
  document.getElementById('ac-field-select')?.addEventListener('change', (e) => {
    selectedFieldKey = (e.target as HTMLSelectElement).value as CertFieldKey;
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });

  const patchSelectedField = (patch: Partial<CertFieldLayout>) => {
    fields[selectedFieldKey] = { ...fields[selectedFieldKey], ...patch };
    persistCustomTemplateFields(tpl, selectedFieldKey, patch);
    updatePreviewInPlace();
  };

  document.getElementById('ac-f-x')?.addEventListener('input', (e) =>
    patchSelectedField({ xPct: Math.max(4, Math.min(96, Number((e.target as HTMLInputElement).value) || 50)) })
  );
  document.getElementById('ac-f-y')?.addEventListener('input', (e) =>
    patchSelectedField({ yPct: Math.max(4, Math.min(96, Number((e.target as HTMLInputElement).value) || 50)) })
  );
  document.getElementById('ac-f-size')?.addEventListener('input', (e) =>
    patchSelectedField({ fontSizePt: Math.max(7, Math.min(44, Number((e.target as HTMLInputElement).value) || 12)) })
  );
  document.getElementById('ac-f-width')?.addEventListener('input', (e) => {
    const minW = selectedFieldKey === 'recipientPhoto' ? 6 : 12;
    const maxW = selectedFieldKey === 'recipientPhoto' ? 45 : 96;
    const val = Number((e.target as HTMLInputElement).value) || minW;
    patchSelectedField({ widthPct: Math.max(minW, Math.min(maxW, val)) });
  });
  document.getElementById('ac-f-align')?.addEventListener('change', (e) =>
    patchSelectedField({ align: (e.target as HTMLSelectElement).value as CertTextAlign })
  );
  document.getElementById('ac-f-color')?.addEventListener('input', (e) =>
    patchSelectedField({ color: (e.target as HTMLInputElement).value })
  );
  document.getElementById('ac-f-bold')?.addEventListener('change', (e) =>
    patchSelectedField({ bold: (e.target as HTMLInputElement).checked })
  );
  document.getElementById('ac-f-visible')?.addEventListener('change', (e) => {
    patchSelectedField({ visible: (e.target as HTMLInputElement).checked });
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });
  document.getElementById('ac-p-shape')?.addEventListener('change', (e) =>
    patchSelectedField({ photoShape: (e.target as HTMLSelectElement).value as CertPhotoShape })
  );
  document.getElementById('ac-p-borderw')?.addEventListener('input', (e) =>
    patchSelectedField({ photoBorderWidthPx: Math.max(1, Math.min(10, Number((e.target as HTMLInputElement).value) || 3)) })
  );

  // Nudge & quick centering buttons
  const syncCoordInputs = (k: CertFieldKey) => {
    const fx = document.getElementById('ac-f-x') as HTMLInputElement | null;
    const fy = document.getElementById('ac-f-y') as HTMLInputElement | null;
    const fw = document.getElementById('ac-f-width') as HTMLInputElement | null;
    if (fx) fx.value = String(fields[k].xPct);
    if (fy) fy.value = String(fields[k].yPct);
    if (fw) fw.value = String(fields[k].widthPct);
  };

  host.querySelectorAll<HTMLButtonElement>('[data-ac-nudge]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [dx, dy] = (btn.dataset.acNudge || '0,0').split(',').map(Number);
      const nextX = Math.round(Math.max(4, Math.min(96, fields[selectedFieldKey].xPct + dx)) * 2) / 2;
      const nextY = Math.round(Math.max(4, Math.min(96, fields[selectedFieldKey].yPct + dy)) * 2) / 2;
      patchSelectedField({ xPct: nextX, yPct: nextY });
      syncCoordInputs(selectedFieldKey);
    });
  });
  document.getElementById('ac-center-x-btn')?.addEventListener('click', () => {
    patchSelectedField({ xPct: 50 });
    syncCoordInputs(selectedFieldKey);
  });
  document.getElementById('ac-center-y-btn')?.addEventListener('click', () => {
    patchSelectedField({ yPct: 50 });
    syncCoordInputs(selectedFieldKey);
  });

  document.getElementById('ac-reset-layout')?.addEventListener('click', () => {
    const cacheKey = `${tpl.id}__${tpl.orientation}`;
    delete fieldsCache[cacheKey];
    if (tpl.kind === 'custom') {
      const idx = prefs.customTemplates.findIndex((c) => c.id === tpl.id);
      if (idx >= 0) {
        const updated = { ...prefs.customTemplates[idx], fields: undefined };
        prefs.customTemplates[idx] = updated;
        savePrefs(prefs);
        syncCustomTemplateToCloudDebounced(updated);
      }
    }
    showToast('تمت إعادة توزيع الحقول للموضع الافتراضي.');
    renderAppreciationCertsWorkspace(host, onAfterPrint);
  });

  // Print & Export buttons
  document.getElementById('ac-print-one-btn')?.addEventListener('click', () => {
    printCertificatesBatch(
      tpl,
      fields,
      text,
      [{ ...currentRecipient, photoDataUrl: getRecipientPhotoUrl(currentRecipient) || undefined }],
      `شهادة تقدير: ${currentRecipient.name} · ${tpl.name}`,
      onAfterPrint
    );
  });
  document.getElementById('ac-print-all-btn')?.addEventListener('click', () => {
    printCertificatesBatch(
      tpl,
      fields,
      text,
      printQueue.expanded,
      `طباعة محددة (${printQueue.unique.length} اسم × ${printQueue.copies} نسخة = ${printQueue.expanded.length} ورقة · ${audience === 'student' ? 'طلاب' : 'مدرسين'}) · ${tpl.name}`,
      onAfterPrint
    );
  });
  document.getElementById('ac-pdf-btn')?.addEventListener('click', async (e) => {
    if (printQueue.expanded.length === 0) {
      showToast('اختر اسماً واحداً على الأقل أولاً.');
      return;
    }
    const btn = e.currentTarget as HTMLButtonElement;
    const prev = btn.textContent || 'تحميل PDF';
    btn.disabled = true;
    btn.textContent = 'جاري تجهيز PDF...';
    const printBg = tpl.kind === 'custom' ? tpl.printBackground : true;
    try {
      const photoMap = buildRecipientPhotoMap(printQueue.expanded);
      const bodyHtml = printQueue.expanded
        .map((r) =>
          renderAppreciationCertHtml({
            template: tpl,
            fields,
            text,
            recipient: r,
            schoolName,
            academicYear,
            interactive: false,
            bgOpacity: 1,
            recipientPhotoMap: photoMap,
          })
        )
        .join('');
      const ok = await downloadPdfDocument(`شهادات-تقديرية-${audience}-${printQueue.expanded.length}.pdf`, {
        title: `شهادات تقديرية - ${tpl.name}`,
        bodyHtml,
        paperSize: 'A4',
        orientation: tpl.orientation,
        marginMm: 0,
        rawMode: true,
        extraCss: buildAppreciationPrintCss(tpl.orientation, printBg, true),
      });
      if (ok) {
        onAfterPrint?.(`تحميل PDF (${printQueue.expanded.length} شهادة · ${tpl.name})`);
        showToast(`تم تنزيل ${printQueue.expanded.length} شهادة بصيغة PDF بنجاح.`);
      } else {
        showToast('تعذر توليد ملف PDF — يمكنك تنزيل نسخة HTML.');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });
  document.getElementById('ac-html-btn')?.addEventListener('click', () => {
    if (printQueue.expanded.length === 0) {
      showToast('اختر اسماً واحداً على الأقل أولاً.');
      return;
    }
    const photoMap = buildRecipientPhotoMap(printQueue.expanded);
    const html = buildAppreciationStandaloneHtml(
      { template: tpl, fields, text, schoolName, academicYear, recipientPhotoMap: photoMap },
      printQueue.expanded,
      `شهادات تقديرية - ${tpl.name}`
    );
    triggerBlobDownload(
      `شهادات-تقديرية-${audience}-${printQueue.expanded.length}.html`,
      new Blob([html], { type: 'text/html;charset=utf-8' })
    );
    showToast(`تم تنزيل ${printQueue.expanded.length} شهادة بصيغة HTML.`);
  });

  // Keyboard arrow-key nudging
  if (activeKeyCleanup) {
    activeKeyCleanup();
    activeKeyCleanup = null;
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
      return;
    }
    if (!host.isConnected || !host.querySelector('#ac-live-sheet-wrap')) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.shiftKey ? 2 : 0.5;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    if (e.key === 'ArrowRight') dx = step;
    if (e.key === 'ArrowUp') dy = -step;
    if (e.key === 'ArrowDown') dy = step;
    const f = fields[selectedFieldKey];
    const nextX = Math.round(Math.max(4, Math.min(96, f.xPct + dx)) * 2) / 2;
    const nextY = Math.round(Math.max(4, Math.min(96, f.yPct + dy)) * 2) / 2;
    fields[selectedFieldKey] = { ...f, xPct: nextX, yPct: nextY };
    const el = host.querySelector<HTMLElement>(`#ac-live-sheet-wrap [data-ac-field="${selectedFieldKey}"]`);
    if (el) {
      el.style.left = `${nextX}%`;
      el.style.top = `${nextY}%`;
    }
    syncCoordInputs(selectedFieldKey);
    persistCustomTemplateFields(tpl, selectedFieldKey, { xPct: nextX, yPct: nextY });
  };
  window.addEventListener('keydown', onKeyDown);
  activeKeyCleanup = () => window.removeEventListener('keydown', onKeyDown);

  // Drag & resize positioning directly on the certificate canvas
  const bindDragHandlers = () => {
    disposeDrag();
    const sheet = host.querySelector('#ac-live-sheet-wrap .ac-sheet') as HTMLElement | null;
    if (!sheet) return;

    let mode: 'move' | 'resize' | null = null;
    let draggingKey: CertFieldKey | null = null;
    let draggedEl: HTMLElement | null = null;
    let sheetRect: DOMRect | null = null;
    let moved = false;

    const setSnapLines = (sx: boolean, sy: boolean) => {
      sheet.querySelector('#ac-snap-line-x')?.classList.toggle('active', sx);
      sheet.querySelector('#ac-snap-line-y')?.classList.toggle('active', sy);
    };

    const onPointerDown = (e: PointerEvent) => {
      const resizeHandle = (e.target as HTMLElement).closest<HTMLElement>('[data-ac-resize]');
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-ac-field]');
      if (!target) return;
      const k = target.dataset.acField as CertFieldKey;
      mode = resizeHandle ? 'resize' : 'move';
      draggingKey = k;
      draggedEl = target;
      sheetRect = sheet.getBoundingClientRect();
      moved = false;

      if (selectedFieldKey !== k) {
        selectedFieldKey = k;
      }

      e.preventDefault();
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!mode || !draggingKey || !draggedEl || !sheetRect || sheetRect.width === 0 || sheetRect.height === 0) return;
      moved = true;

      if (mode === 'move') {
        const rawX = ((e.clientX - sheetRect.left) / sheetRect.width) * 100;
        const rawY = ((e.clientY - sheetRect.top) / sheetRect.height) * 100;
        const snapped = computeSnappedCertCoords(rawX, rawY, snapToCenter);
        draggedEl.style.left = `${snapped.xPct}%`;
        draggedEl.style.top = `${snapped.yPct}%`;
        fields[draggingKey] = { ...fields[draggingKey], xPct: snapped.xPct, yPct: snapped.yPct };
        setSnapLines(snapped.snappedX, snapped.snappedY);
        syncCoordInputs(draggingKey);
      } else if (mode === 'resize') {
        const f = fields[draggingKey];
        const centerX = sheetRect.left + (f.xPct / 100) * sheetRect.width;
        const halfDist = Math.abs(e.clientX - centerX);
        const minW = draggingKey === 'recipientPhoto' ? 6 : 12;
        const maxW = draggingKey === 'recipientPhoto' ? 45 : 96;
        const nextW = Math.round(Math.max(minW, Math.min(maxW, (halfDist * 2 / sheetRect.width) * 100)) * 2) / 2;
        draggedEl.style.width = `${nextW}%`;
        fields[draggingKey] = { ...f, widthPct: nextW };
        syncCoordInputs(draggingKey);
      }
    };

    const onPointerUp = () => {
      if (!mode || !draggingKey) return;
      setSnapLines(false, false);
      const finishedKey = draggingKey;
      const finishedMode = mode;
      mode = null;
      draggingKey = null;
      draggedEl = null;
      sheetRect = null;

      if (moved) {
        if (finishedMode === 'move') {
          persistCustomTemplateFields(tpl, finishedKey, {
            xPct: fields[finishedKey].xPct,
            yPct: fields[finishedKey].yPct,
          });
        } else {
          persistCustomTemplateFields(tpl, finishedKey, {
            widthPct: fields[finishedKey].widthPct,
          });
        }
      }
      renderAppreciationCertsWorkspace(host, onAfterPrint);
    };

    sheet.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    activeDragCleanup = () => {
      sheet.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  };

  bindDragHandlers();
}
