import {
  buildCertOverlayPrintStyles,
  buildLiveCertificateStudentsFromStore,
  buildStandaloneOverlayHtml,
  cloneDefaultCoordsConfig,
  createMockCertificateStudents,
  evaluateCertificateStudent,
  renderCertificateBatchHtml,
  renderCertificatePageHtml,
  roundMm,
  type CertFace,
  type CertOverlayCoordsConfig,
  type CertStudentInput,
  type FieldAlign,
  type GradeColKey,
  type PrinterCalibrationProfile,
} from '../core/certOverlayLogic';
import { cloudAssets, compressImageFileToDataUrl } from '../core/cloudAssets';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { downloadPdfDocument, printHtmlDocument, triggerBlobDownload } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import { registerViewCleanup } from '../core/viewLifecycle';

const STORAGE_PROFILES_KEY = 'school_erp_cert_overlay_profiles_v2';

interface StoredCalibrationState {
  activeProfileId: string;
  profiles: PrinterCalibrationProfile[];
}

function loadCalibrationState(): StoredCalibrationState {
  try {
    const raw = localStorage.getItem(STORAGE_PROFILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredCalibrationState;
      if (parsed && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupted storage and fall back to defaults
  }
  const now = new Date().toISOString();
  return {
    activeProfileId: 'hp-main',
    profiles: [
      {
        id: 'hp-main',
        name: 'طابعة الإدارة الرئيسية (HP LaserJet)',
        coords: cloneDefaultCoordsConfig(),
        updatedAt: now,
      },
      {
        id: 'canon-control',
        name: 'طابعة الكنترول (Canon LBP)',
        coords: {
          ...cloneDefaultCoordsConfig(),
          globalOffset: { x: 0.5, y: -1.0 },
        },
        updatedAt: now,
      },
      {
        id: 'epson-color',
        name: 'طابعة الشهادات الملونة (Epson)',
        coords: {
          ...cloneDefaultCoordsConfig(),
          globalOffset: { x: -0.5, y: 0.5 },
        },
        updatedAt: now,
      },
    ],
  };
}

let calibPushTimer: number | null = null;

function saveCalibrationState(st: StoredCalibrationState) {
  try {
    localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(st));
  } catch {
    // ignore quota error
  }
  if (calibPushTimer !== null) window.clearTimeout(calibPushTimer);
  calibPushTimer = window.setTimeout(() => {
    calibPushTimer = null;
    void cloudAssets.pushPrefRecord(
      'certOverlayProfiles',
      st as unknown as Record<string, unknown>
    );
  }, 1200);
}

export async function pushCertOverlayProfilesToCloud(): Promise<{ ok: boolean; error?: string }> {
  return cloudAssets.pushPrefRecord(
    'certOverlayProfiles',
    calibState as unknown as Record<string, unknown>
  );
}

export async function pullCertOverlayProfilesFromCloud(): Promise<{ ok: boolean; loaded: boolean }> {
  const remote = await cloudAssets.pullPrefRecord<StoredCalibrationState>('certOverlayProfiles');
  if (!remote || !Array.isArray(remote.profiles) || remote.profiles.length === 0) {
    return { ok: true, loaded: false };
  }
  calibState = remote;
  try {
    localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(remote));
  } catch {
    // ignore storage errors
  }
  return { ok: true, loaded: true };
}

let calibState: StoredCalibrationState = loadCalibrationState();
type CertDataSource = 'live_all' | 'live_basic' | 'mock';
let activeFace: CertFace = 'inner';
let dataSource: CertDataSource = 'live_all';
let selectedStudentIdx = 0;
let selectedFieldKey: string = 'fullName';
let previewZoom: 'fit' | 'actual' = 'fit';
let bgOpacity = 0.88;
let showGridGuide = true;
let customBgImages: { inner?: string; cover?: string } = {};

let activeDragCleanup: (() => void) | null = null;
let activePrintCleanup: (() => void) | null = null;
let activePrintFallbackTimer: number | null = null;
let activeAfterPrintCallbackTimer: number | null = null;
let unregisterCertCleanup: (() => void) | null = null;

function disposeCertDrag() {
  if (activeDragCleanup) {
    activeDragCleanup();
    activeDragCleanup = null;
  }
}

function disposeCertPrint() {
  if (activePrintFallbackTimer !== null) {
    window.clearTimeout(activePrintFallbackTimer);
    activePrintFallbackTimer = null;
  }
  if (activeAfterPrintCallbackTimer !== null) {
    window.clearTimeout(activeAfterPrintCallbackTimer);
    activeAfterPrintCallbackTimer = null;
  }
  if (activePrintCleanup) {
    activePrintCleanup();
    activePrintCleanup = null;
  }
}

function disposeCertOverlayResources() {
  disposeCertDrag();
  disposeCertPrint();
  const staleStyle = document.getElementById('ys-cert-overlay-style');
  if (staleStyle) staleStyle.remove();
  unregisterCertCleanup = null;
}

function getActiveProfile(): PrinterCalibrationProfile {
  return (
    calibState.profiles.find((p) => p.id === calibState.activeProfileId) ||
    calibState.profiles[0]
  );
}

function getBgImageForFace(face: CertFace): string {
  const cached = cloudAssets.getAsset('cert_template', `overlay_${face}`);
  if (cached?.dataUrl) return cached.dataUrl;
  if (face === 'cover') {
    return customBgImages.cover || `${import.meta.env.BASE_URL}assets/cert-overlay-p2.png`;
  }
  return customBgImages.inner || `${import.meta.env.BASE_URL}assets/cert-overlay-p1.png`;
}

function getActiveStudents(): CertStudentInput[] {
  if (dataSource === 'mock') {
    return createMockCertificateStudents();
  }
  const s = store.state;
  const live = buildLiveCertificateStudentsFromStore({
    students: s.students,
    classes: s.classes,
    schoolName: s.letterhead.school || '',
    academicYear: s.schoolCalendar.academicYearLabel || '2026 - 2027م',
    getCourseworkTotal: (id) => store.getStudentCourseworkTotal(id),
    getFinalScore: (id) => {
      const row = s.controlRows.find((r) => r.studentId === id);
      return row ? row.entry1 : null;
    },
    gradebookRows: s.gradebookRows,
    includeAllActive: dataSource === 'live_all',
  });
  return live;
}

function ensureOverlayPrintStyles() {
  let styleEl = document.getElementById('ys-cert-overlay-style') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'ys-cert-overlay-style';
    document.head.appendChild(styleEl);
  }
  const coreCss = buildCertOverlayPrintStyles({ includePrintRules: false });
  const appWrapperCss = `
    .cert-workspace-grid {
      display: grid;
      grid-template-columns: minmax(290px, 360px) minmax(0, 1fr);
      gap: 16px;
      align-items: start;
    }
    @media (max-width: 1080px) {
      .cert-workspace-grid {
        grid-template-columns: 1fr;
      }
    }
    .cert-stage-outer {
      background: #e2e8f0;
      border: 1px solid var(--border-hairline);
      border-radius: 10px;
      padding: 16px;
      overflow: auto;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      max-height: 82vh;
    }
    .cert-stage-zoom-fit {
      zoom: 0.78;
    }
    .cert-stage-zoom-actual {
      zoom: 1;
    }
    .cert-paper-shadow {
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.22);
      border: 1px solid #94a3b8;
    }
  `;
  styleEl.textContent = `${coreCss}\n${appWrapperCss}`;
}

function applyCertPreviewScale(container: HTMLElement) {
  const stage = container.querySelector<HTMLElement>('.cert-stage-outer');
  const wrap = document.getElementById('co-interactive-wrap');
  if (!stage || !wrap) return;
  if (previewZoom === 'actual') {
    (wrap.style as CSSStyleDeclaration & { zoom?: string }).zoom = '1';
    return;
  }
  (wrap.style as CSSStyleDeclaration & { zoom?: string }).zoom = '1';
  const availW = Math.max(260, stage.clientWidth - 36);
  const naturalW = wrap.scrollWidth || 794;
  const ratio = Math.max(0.32, Math.min(1, availW / naturalW));
  (wrap.style as CSSStyleDeclaration & { zoom?: string }).zoom = ratio.toFixed(3);
}

export function renderCertOverlayWorkspace(
  container: HTMLElement,
  onAfterPrint?: (summary: string) => void
) {
  disposeCertDrag();
  if (!unregisterCertCleanup) {
    unregisterCertCleanup = registerViewCleanup(disposeCertOverlayResources);
  }
  ensureOverlayPrintStyles();

  const profile = getActiveProfile();
  const coords = profile.coords;
  const students = getActiveStudents();
  if (selectedStudentIdx >= students.length) selectedStudentIdx = 0;
  const currentStudent = students[selectedStudentIdx];
  const evaluated = evaluateCertificateStudent(currentStudent, coords.gradeTable.subjects);

  // Ensure selectedFieldKey belongs to current face
  const activeSingleFields = activeFace === 'cover' ? coords.coverFields : coords.innerFields;
  const isGradeColSelected = activeFace === 'inner' && selectedFieldKey.startsWith('col:');
  if (
    !isGradeColSelected &&
    !activeSingleFields.some((f) => f.key === selectedFieldKey)
  ) {
    selectedFieldKey = activeSingleFields[0]?.key || '';
  }

  const selectedSingleField = activeSingleFields.find((f) => f.key === selectedFieldKey);
  const selectedColKey = isGradeColSelected
    ? (selectedFieldKey.replace('col:', '') as GradeColKey)
    : null;
  const selectedGradeCol = selectedColKey
    ? coords.gradeTable.columns.find((c) => c.key === selectedColKey)
    : undefined;

  const sheetHtml = renderCertificatePageHtml({
    evaluated,
    coords,
    face: activeFace,
    bgImageSrc: getBgImageForFace(activeFace),
    bgOpacity,
    showGrid: showGridGuide,
    interactive: true,
    selectedFieldKey,
  });

  const fieldInspectorHtml = selectedSingleField
    ? `
      <div style="display:flex; flex-direction:column; gap:8px; padding:10px; border:1px solid var(--border-hairline); border-radius:8px; background:var(--surface-subtle);">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong style="font-size:0.84rem; color:var(--accent);">${escapeHtml(selectedSingleField.label)}</strong>
          <span class="meta-line">حقل مفرد (${escapeHtml(selectedSingleField.key)})</span>
        </div>
        <div class="form-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr)); gap:8px;">
          <div class="form-field">
            <label for="co-fld-top">الموضع الرأسي Top (mm)</label>
            <input id="co-fld-top" type="number" step="0.2" class="ctrl tabular-nums" value="${selectedSingleField.top}" />
          </div>
          <div class="form-field">
            <label for="co-fld-left">الموضع الأفقي Left (mm)</label>
            <input id="co-fld-left" type="number" step="0.2" class="ctrl tabular-nums" value="${selectedSingleField.left}" />
          </div>
          <div class="form-field">
            <label for="co-fld-width">العرض Width (mm)</label>
            <input id="co-fld-width" type="number" step="0.5" min="5" class="ctrl tabular-nums" value="${selectedSingleField.width}" />
          </div>
          <div class="form-field">
            <label for="co-fld-size">حجم الخط (pt)</label>
            <input id="co-fld-size" type="number" step="0.5" min="6" max="22" class="ctrl tabular-nums" value="${selectedSingleField.fontSize}" />
          </div>
        </div>
        <div class="form-field">
          <label for="co-fld-align">المحاذاة داخل الصندوق</label>
          <select id="co-fld-align" class="ctrl">
            <option value="right" ${selectedSingleField.align === 'right' ? 'selected' : ''}>يمين (Right)</option>
            <option value="center" ${selectedSingleField.align === 'center' ? 'selected' : ''}>توسيط (Center)</option>
            <option value="left" ${selectedSingleField.align === 'left' ? 'selected' : ''}>يسار (Left)</option>
          </select>
        </div>
      </div>
    `
    : selectedGradeCol
      ? `
      <div style="display:flex; flex-direction:column; gap:8px; padding:10px; border:1px solid var(--border-hairline); border-radius:8px; background:var(--surface-subtle);">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong style="font-size:0.84rem; color:var(--accent);">عمود الدرجات: ${escapeHtml(selectedGradeCol.label)}</strong>
          <span class="meta-line">8 صفوف مواد</span>
        </div>
        <div class="form-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr)); gap:8px;">
          <div class="form-field">
            <label for="co-col-left">إزاحة العمود Left (mm)</label>
            <input id="co-col-left" type="number" step="0.2" class="ctrl tabular-nums" value="${selectedGradeCol.left}" />
          </div>
          <div class="form-field">
            <label for="co-col-width">عرض العمود Width (mm)</label>
            <input id="co-col-width" type="number" step="0.5" min="6" class="ctrl tabular-nums" value="${selectedGradeCol.width}" />
          </div>
          <div class="form-field">
            <label for="co-tbl-basetop">بداية الصف الأول Top (mm)</label>
            <input id="co-tbl-basetop" type="number" step="0.2" class="ctrl tabular-nums" value="${coords.gradeTable.baseTop}" />
          </div>
          <div class="form-field">
            <label for="co-tbl-rowh">ارتفاع الصف Row (mm)</label>
            <input id="co-tbl-rowh" type="number" step="0.05" min="4" max="12" class="ctrl tabular-nums" value="${coords.gradeTable.rowHeight}" />
          </div>
        </div>
        <div class="form-field">
          <label for="co-tbl-fsize">حجم خط الدرجات (pt)</label>
          <input id="co-tbl-fsize" type="number" step="0.5" min="6" max="18" class="ctrl tabular-nums" value="${coords.gradeTable.fontSize}" />
        </div>
      </div>
    `
      : '';

  const selectableFieldsList = [
    ...activeSingleFields.map((f) => ({ key: f.key, label: f.label })),
    ...(activeFace === 'inner'
      ? coords.gradeTable.columns.map((c) => ({
          key: `col:${c.key}`,
          label: `جدول الدرجات: ${c.label}`,
        }))
      : []),
  ];

  container.innerHTML = `
    <!-- Top Header & Actions Bar -->
    <section class="surface-card ys-no-print cert-screen-only">
      <div class="section-head">
        <div>
          <h2 class="section-title">الطباعة بالإحداثيات المطلقة على الورق الرسمي — شهادة التعليم الأساسي (الصفوف 1 - 8)</h2>
          <div class="meta-line">
            <span>A4 عمودي (210 × 297 مم)</span>
            <span class="meta-sep">·</span>
            <span>دقة مليمترية (mm)</span>
            <span class="meta-sep">·</span>
            <span>السلوك (*) مستثنى من المجموع (من 700) والنسبة تلقائياً</span>
          </div>
        </div>
        <div class="toolbar-group" style="flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="co-json-btn">ملف الإحداثيات JSON</button>
          <button type="button" class="btn btn-sm" id="co-download-html-btn">تنزيل HTML للطباعة</button>
          <button type="button" class="btn btn-sm" id="co-download-pdf-btn">تحميل PDF (100%)</button>
          <button type="button" class="btn btn-sm btn-warning" id="co-print-test-btn">طباعة صفحة اختبار</button>
          <button type="button" class="btn btn-sm btn-success" id="co-print-single-btn">${icon('print', 15)}<span>طباعة هذا الطالب (100%)</span></button>
          <button type="button" class="btn btn-sm btn-primary" id="co-print-batch-btn">${icon('print', 15)}<span>طباعة جماعية (${students.length} طلاب)</span></button>
        </div>
      </div>

      <!-- Face Switcher & Dataset Toolbar -->
      <div class="toolbar" style="margin-top: 8px; gap: 12px; flex-wrap: wrap;">
        <div class="segmented" role="tablist" aria-label="اختيار وجه الشهادة">
          <button type="button" class="seg-btn ${activeFace === 'inner' ? 'active' : ''}" data-co-face="inner">
            الوجه الداخلي (الدرجات والتفاصيل - ص 1)
          </button>
          <button type="button" class="seg-btn ${activeFace === 'cover' ? 'active' : ''}" data-co-face="cover">
            الغلاف الخارجي (3 حقول - ص 2)
          </button>
        </div>

        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <label for="co-datasource" style="font-size:0.78rem; font-weight:700;">مصدر البيانات:</label>
          <select id="co-datasource" class="ctrl" style="width:auto; min-width:210px;">
            <option value="live_all" ${dataSource === 'live_all' ? 'selected' : ''}>جميع طلاب النظام المقيدين (${store.state.students.filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد').length})</option>
            <option value="live_basic" ${dataSource === 'live_basic' ? 'selected' : ''}>طلاب الصفوف (1 - 8) من النظام</option>
            <option value="mock" ${dataSource === 'mock' ? 'selected' : ''}>بيانات تجريبية للمعايرة (طالبان)</option>
          </select>

          <label for="co-student-select" style="font-size:0.78rem; font-weight:700;">معاينة الطالب:</label>
          <select id="co-student-select" class="ctrl" style="width:auto; min-width:210px;">
            ${students
              .map(
                (st, idx) =>
                  `<option value="${idx}" ${idx === selectedStudentIdx ? 'selected' : ''}>${escapeHtml(st.fullName)} (${escapeHtml(st.grade)})</option>`
              )
              .join('')}
          </select>
        </div>
      </div>

      <!-- Live Calculation Summary Banner (verifies 700 max & Behavior (*) exclusion + Arabic Tafqeet) -->
      <div style="display:flex; flex-wrap:wrap; gap:12px; align-items:center; justify-content:space-between; margin-top:10px; padding:10px 14px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border-hairline); font-size:var(--text-sm);">
        <div><strong>التلميذ:</strong> ${escapeHtml(currentStudent.fullName)} · <span>${escapeHtml(currentStudent.grade)} (${escapeHtml(currentStudent.section)})</span></div>
        <div><strong>المجموع (دون السلوك *):</strong> <span style="font-variant-numeric:tabular-nums; font-weight:700;">${evaluated.totalNumeric} / ${evaluated.maxTotal}</span> — <span style="color:var(--accent); font-weight:700;">${escapeHtml(evaluated.totalWords)}</span></div>
        <div><strong>النتيجة:</strong> <span class="${evaluated.resultWord === 'ناجح' ? 'status-success' : 'status-danger'}" style="font-weight:800;">${escapeHtml(evaluated.resultWord)}</span> · <strong>النسبة:</strong> <span style="font-variant-numeric:tabular-nums;">${escapeHtml(evaluated.percentageStr)}</span> (${escapeHtml(evaluated.gradeWord)})</div>
      </div>
    </section>

    <!-- Main Workspace: Side Calibration Tool + A4 Certificate Overlay Canvas -->
    <div class="cert-workspace-grid cert-screen-only">
      <!-- Calibration Panel -->
      <aside class="surface-card ys-no-print" style="display:flex; flex-direction:column; gap:14px;">
        <div style="display:flex; flex-wrap:wrap; gap:8px; justify-content:space-between; align-items:center;">
          <h3 class="section-title" style="margin:0;">أداة معايرة الطابعة والإحداثيات</h3>
          <button type="button" class="btn btn-sm" id="co-reset-defaults-btn">استعادة الافتراضي</button>
        </div>

        <!-- Printer Profile Management -->
        <div style="display:flex; flex-direction:column; gap:6px;">
          <label for="co-printer-profile" style="font-size:0.78rem; font-weight:700;">ملف معايرة الطابعة (محفوظ محلياً)</label>
          <div style="display:flex; gap:6px;">
            <select id="co-printer-profile" class="ctrl" style="flex:1;">
              ${calibState.profiles
                .map(
                  (p) =>
                    `<option value="${escapeHtml(p.id)}" ${p.id === profile.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
                )
                .join('')}
            </select>
            <button type="button" class="btn btn-sm" id="co-add-profile-btn" title="إضافة ملف طابعة جديد">+ طابعة</button>
          </div>
        </div>

        <!-- Global Page Offset X/Y -->
        <div style="padding:10px; border:1px solid var(--border-hairline); border-radius:8px; background:var(--surface-subtle);">
          <div style="font-size:0.8rem; font-weight:800; margin-bottom:8px;">الإزاحة العامة للصفحة (Global Offset · خطوة 0.5 مم)</div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
              <label for="co-offset-x" style="font-size:0.76rem; font-weight:700;">إزاحة أفقية X (mm)</label>
              <div style="display:flex; align-items:center; gap:4px;">
                <button type="button" class="btn btn-sm" data-offset-step="x:-0.5">-0.5</button>
                <input id="co-offset-x" type="number" step="0.5" class="ctrl tabular-nums" style="width:74px; text-align:center;" value="${coords.globalOffset.x}" />
                <button type="button" class="btn btn-sm" data-offset-step="x:0.5">+0.5</button>
              </div>
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
              <label for="co-offset-y" style="font-size:0.76rem; font-weight:700;">إزاحة رأسية Y (mm)</label>
              <div style="display:flex; align-items:center; gap:4px;">
                <button type="button" class="btn btn-sm" data-offset-step="y:-0.5">-0.5</button>
                <input id="co-offset-y" type="number" step="0.5" class="ctrl tabular-nums" style="width:74px; text-align:center;" value="${coords.globalOffset.y}" />
                <button type="button" class="btn btn-sm" data-offset-step="y:0.5">+0.5</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Select Any Field / Drag Info -->
        <div class="form-field">
          <label for="co-field-picker">اختيار حقل للتعديل (أو اسحبه مباشرة على الورقة)</label>
          <select id="co-field-picker" class="ctrl">
            ${selectableFieldsList
              .map(
                (item) =>
                  `<option value="${escapeHtml(item.key)}" ${item.key === selectedFieldKey ? 'selected' : ''}>${escapeHtml(item.label)}</option>`
              )
              .join('')}
          </select>
        </div>

        ${fieldInspectorHtml}

        <!-- Background Image & Preview Options -->
        <div style="padding:10px; border:1px solid var(--border-hairline); border-radius:8px; display:flex; flex-direction:column; gap:8px;">
          <div style="font-size:0.78rem; font-weight:800;">خلفية المعاينة الإرشادية (تختفي تلقائياً عند الطباعة)</div>
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <label for="co-bg-opacity" style="font-size:0.74rem;">شفافية الخلفية: ${Math.round(bgOpacity * 100)}%</label>
            <input id="co-bg-opacity" type="range" min="0" max="1" step="0.05" value="${bgOpacity}" style="width:120px;" />
          </div>
          <label style="display:flex; align-items:center; gap:8px; font-size:0.76rem; cursor:pointer;">
            <input id="co-grid-toggle" type="checkbox" ${showGridGuide ? 'checked' : ''} />
            إظهار شبكة القياس (10 مم)
          </label>
          <div class="form-field">
            <label for="co-zoom-select">تكبير المعاينة</label>
            <select id="co-zoom-select" class="ctrl">
              <option value="fit" ${previewZoom === 'fit' ? 'selected' : ''}>ملاءمة عرض الشاشة</option>
              <option value="actual" ${previewZoom === 'actual' ? 'selected' : ''}>الحجم الحقيقي 100% (210×297 مم)</option>
            </select>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:2px;">
            <label class="btn btn-sm" style="cursor:pointer; flex:1; justify-content:center;">
              رفع صورة شهادة مخصصة
              <input id="co-upload-bg" type="file" accept="image/*" style="display:none;" />
            </label>
            ${
              customBgImages[activeFace]
                ? `<button type="button" class="btn btn-sm" id="co-clear-bg-btn">إعادة الصورة الأصلية</button>`
                : ''
            }
          </div>
        </div>
      </aside>

      <!-- Live 210x297mm Canvas Stage -->
      <section class="surface-card ys-no-print">
        <div class="section-head" style="margin-bottom:8px;">
          <div>
            <strong style="font-size:0.88rem;">معاينة الإسقاط المليمتري الحية (${activeFace === 'inner' ? 'الوجه الداخلي - الدرجات' : 'الغلاف الخارجي'})</strong>
            <div class="meta-line">انقر على أي رقم أو اسم لتحديده، أو اسحبه بالفأرة لتصحيح موضعه مباشرة</div>
          </div>
          <span class="status-text status-success">تطبع النصوص والأرقام فقط عند الطباعة</span>
        </div>
        <div class="cert-stage-outer" data-testid="cert-preview-stage">
          <div class="${previewZoom === 'actual' ? 'cert-stage-zoom-actual' : 'cert-stage-zoom-fit'} cert-paper-shadow" id="co-interactive-wrap">
            ${sheetHtml}
          </div>
        </div>
      </section>
    </div>
  `;

  window.requestAnimationFrame(() => applyCertPreviewScale(container));

  // Bind Face Switcher
  container.querySelectorAll<HTMLButtonElement>('[data-co-face]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFace = btn.dataset.coFace as CertFace;
      renderCertOverlayWorkspace(container, onAfterPrint);
    });
  });

  // Bind Data Source & Student Picker
  document.getElementById('co-datasource')?.addEventListener('change', (e) => {
    dataSource = (e.target as HTMLSelectElement).value as CertDataSource;
    selectedStudentIdx = 0;
    renderCertOverlayWorkspace(container, onAfterPrint);
  });

  document.getElementById('co-student-select')?.addEventListener('change', (e) => {
    selectedStudentIdx = Number((e.target as HTMLSelectElement).value) || 0;
    renderCertOverlayWorkspace(container, onAfterPrint);
  });

  // Printer Profile Switch & Add
  document.getElementById('co-printer-profile')?.addEventListener('change', (e) => {
    calibState.activeProfileId = (e.target as HTMLSelectElement).value;
    saveCalibrationState(calibState);
    renderCertOverlayWorkspace(container, onAfterPrint);
    showToast(`تم تحميل معايرة: ${getActiveProfile().name}`);
  });

  document.getElementById('co-add-profile-btn')?.addEventListener('click', () => {
    openModal(
      'حفظ إعدادات المعايرة لطابعة جديدة',
      `
        <div class="form-field">
          <label for="co-new-prof-name">اسم الطابعة / المكتب</label>
          <input id="co-new-prof-name" type="text" class="ctrl" placeholder="مثال: طابعة شؤون الطلاب - الدور الأرضي" />
        </div>
        <button type="button" class="btn btn-primary" id="co-new-prof-save">حفظ وتفعيل ملف المعايرة</button>
      `
    );
    document.getElementById('co-new-prof-save')?.addEventListener('click', () => {
      const name = (document.getElementById('co-new-prof-name') as HTMLInputElement).value.trim();
      if (!name) {
        showToast('أدخل اسم الطابعة أولاً');
        return;
      }
      const id = `printer-${Date.now()}`;
      calibState.profiles.push({
        id,
        name,
        coords: JSON.parse(JSON.stringify(profile.coords)) as CertOverlayCoordsConfig,
        updatedAt: new Date().toISOString(),
      });
      calibState.activeProfileId = id;
      saveCalibrationState(calibState);
      closeModal();
      renderCertOverlayWorkspace(container, onAfterPrint);
      showToast(`تم حفظ ملف طابعة جديد: ${name}`);
    });
  });

  // Reset Defaults
  document.getElementById('co-reset-defaults-btn')?.addEventListener('click', () => {
    profile.coords = cloneDefaultCoordsConfig();
    profile.updatedAt = new Date().toISOString();
    saveCalibrationState(calibState);
    renderCertOverlayWorkspace(container, onAfterPrint);
    showToast('تمت استعادة الإحداثيات الافتراضية القياسية بنجاح');
  });

  // Global Offset X & Y Steppers and Direct Inputs
  const applyOffsetUpdate = (axis: 'x' | 'y', nextVal: number) => {
    profile.coords.globalOffset[axis] = roundMm(nextVal);
    profile.updatedAt = new Date().toISOString();
    saveCalibrationState(calibState);
    renderCertOverlayWorkspace(container, onAfterPrint);
  };

  container.querySelectorAll<HTMLButtonElement>('[data-offset-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [axis, deltaStr] = btn.dataset.offsetStep!.split(':') as ['x' | 'y', string];
      applyOffsetUpdate(axis, profile.coords.globalOffset[axis] + Number(deltaStr));
    });
  });

  document.getElementById('co-offset-x')?.addEventListener('change', (e) => {
    applyOffsetUpdate('x', Number((e.target as HTMLInputElement).value) || 0);
  });
  document.getElementById('co-offset-y')?.addEventListener('change', (e) => {
    applyOffsetUpdate('y', Number((e.target as HTMLInputElement).value) || 0);
  });

  // Field Picker & Coordinate Inputs
  document.getElementById('co-field-picker')?.addEventListener('change', (e) => {
    selectedFieldKey = (e.target as HTMLSelectElement).value;
    renderCertOverlayWorkspace(container, onAfterPrint);
  });

  if (selectedSingleField) {
    const updateSingle = () => {
      selectedSingleField.top = roundMm(
        Number((document.getElementById('co-fld-top') as HTMLInputElement).value) || 0
      );
      selectedSingleField.left = roundMm(
        Number((document.getElementById('co-fld-left') as HTMLInputElement).value) || 0
      );
      selectedSingleField.width = Math.max(
        5,
        roundMm(Number((document.getElementById('co-fld-width') as HTMLInputElement).value) || 10)
      );
      selectedSingleField.fontSize = Math.max(
        6,
        Number((document.getElementById('co-fld-size') as HTMLInputElement).value) || 10
      );
      selectedSingleField.align = (
        document.getElementById('co-fld-align') as HTMLSelectElement
      ).value as FieldAlign;
      profile.updatedAt = new Date().toISOString();
      saveCalibrationState(calibState);
      renderCertOverlayWorkspace(container, onAfterPrint);
    };
    ['co-fld-top', 'co-fld-left', 'co-fld-width', 'co-fld-size', 'co-fld-align'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', updateSingle);
    });
  } else if (selectedGradeCol) {
    const updateGradeCol = () => {
      selectedGradeCol.left = roundMm(
        Number((document.getElementById('co-col-left') as HTMLInputElement).value) || 0
      );
      selectedGradeCol.width = Math.max(
        5,
        roundMm(Number((document.getElementById('co-col-width') as HTMLInputElement).value) || 10)
      );
      coords.gradeTable.baseTop = roundMm(
        Number((document.getElementById('co-tbl-basetop') as HTMLInputElement).value) || 120
      );
      coords.gradeTable.rowHeight = Math.max(
        4,
        roundMm(Number((document.getElementById('co-tbl-rowh') as HTMLInputElement).value) || 6.18)
      );
      coords.gradeTable.fontSize = Math.max(
        6,
        Number((document.getElementById('co-tbl-fsize') as HTMLInputElement).value) || 10
      );
      profile.updatedAt = new Date().toISOString();
      saveCalibrationState(calibState);
      renderCertOverlayWorkspace(container, onAfterPrint);
    };
    ['co-col-left', 'co-col-width', 'co-tbl-basetop', 'co-tbl-rowh', 'co-tbl-fsize'].forEach(
      (id) => {
        document.getElementById(id)?.addEventListener('change', updateGradeCol);
      }
    );
  }

  // Interactive Click & Mouse Drag-to-Calibrate directly on A4 sheet
  const sheetEl = container.querySelector<HTMLElement>('.cert-overlay-sheet');
  if (sheetEl) {
    sheetEl.querySelectorAll<HTMLElement>('.cert-overlay-field').forEach((fldEl) => {
      fldEl.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        const key = fldEl.dataset.fieldKey || '';
        const kind = fldEl.dataset.fieldKind;
        selectedFieldKey = key;

        const sheetRect = sheetEl.getBoundingClientRect();
        const pxPerMmX = sheetRect.width / 210;
        const pxPerMmY = sheetRect.height / 297;
        const startClientX = ev.clientX;
        const startClientY = ev.clientY;
        let moved = false;

        const targetSingle =
          kind === 'single' ? activeSingleFields.find((f) => f.key === key) : undefined;
        const targetColKey = kind === 'grade-col' ? (key.replace('col:', '') as GradeColKey) : null;
        const targetCol = targetColKey
          ? coords.gradeTable.columns.find((c) => c.key === targetColKey)
          : undefined;

        const origTop = targetSingle ? targetSingle.top : coords.gradeTable.baseTop;
        const origLeft = targetSingle ? targetSingle.left : targetCol ? targetCol.left : 0;

        const onMouseMove = (moveEv: MouseEvent) => {
          const dxPx = moveEv.clientX - startClientX;
          const dyPx = moveEv.clientY - startClientY;
          if (Math.abs(dxPx) > 2 || Math.abs(dyPx) > 2) moved = true;
          if (!moved) return;

          const dxMm = dxPx / pxPerMmX;
          const dyMm = dyPx / pxPerMmY;

          if (targetSingle) {
            targetSingle.left = roundMm(Math.max(0, Math.min(200, origLeft + dxMm)));
            targetSingle.top = roundMm(Math.max(0, Math.min(290, origTop + dyMm)));
            fldEl.style.left = `${roundMm(targetSingle.left + coords.globalOffset.x)}mm`;
            fldEl.style.top = `${roundMm(targetSingle.top + coords.globalOffset.y)}mm`;
          } else if (targetCol) {
            targetCol.left = roundMm(Math.max(0, Math.min(200, origLeft + dxMm)));
            coords.gradeTable.baseTop = roundMm(Math.max(80, Math.min(240, origTop + dyMm)));
            // Move all 8 cells of this column visually during drag
            sheetEl
              .querySelectorAll<HTMLElement>(`[data-field-key="col:${targetCol.key}"]`)
              .forEach((cellEl, rIdx) => {
                cellEl.style.left = `${roundMm(targetCol.left + coords.globalOffset.x)}mm`;
                cellEl.style.top = `${roundMm(
                  coords.gradeTable.baseTop + rIdx * coords.gradeTable.rowHeight + coords.globalOffset.y
                )}mm`;
              });
          }
        };

        const onMouseUp = () => {
          disposeCertDrag();
          if (moved) {
            profile.updatedAt = new Date().toISOString();
            saveCalibrationState(calibState);
          }
          if (container.isConnected) {
            renderCertOverlayWorkspace(container, onAfterPrint);
          }
        };

        disposeCertDrag();
        const cleanupDrag = () => {
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);
          window.removeEventListener('blur', onMouseUp);
        };
        activeDragCleanup = cleanupDrag;
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        window.addEventListener('blur', onMouseUp);
      });
    });
  }

  // Background opacity, Grid, Zoom, Custom Upload
  document.getElementById('co-bg-opacity')?.addEventListener('input', (e) => {
    bgOpacity = Number((e.target as HTMLInputElement).value);
    const bgImg = container.querySelector<HTMLImageElement>('.cert-overlay-bg');
    if (bgImg) bgImg.style.opacity = String(bgOpacity);
    const lbl = container.querySelector<HTMLLabelElement>('label[for="co-bg-opacity"]');
    if (lbl) lbl.textContent = `شفافية الخلفية: ${Math.round(bgOpacity * 100)}%`;
  });

  document.getElementById('co-grid-toggle')?.addEventListener('change', (e) => {
    showGridGuide = (e.target as HTMLInputElement).checked;
    renderCertOverlayWorkspace(container, onAfterPrint);
  });

  document.getElementById('co-zoom-select')?.addEventListener('change', (e) => {
    previewZoom = (e.target as HTMLSelectElement).value as 'fit' | 'actual';
    applyCertPreviewScale(container);
  });

  document.getElementById('co-upload-bg')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxEdge: 1600,
        maxBytes: 320_000,
      });
      if (!container.isConnected) return;
      customBgImages[activeFace] = compressed.dataUrl;
      await cloudAssets.putAsset({
        kind: 'cert_template',
        targetId: `overlay_${activeFace}`,
        fileName: file.name || `overlay_${activeFace}.jpg`,
        dataUrl: compressed.dataUrl,
        width: compressed.width,
        height: compressed.height,
      });
      renderCertOverlayWorkspace(container, onAfterPrint);
      showToast('تم حفظ صورة الشهادة المخصصة ومزامنتها');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحميل صورة الشهادة');
    }
  });

  document.getElementById('co-clear-bg-btn')?.addEventListener('click', () => {
    delete customBgImages[activeFace];
    void cloudAssets.deleteAsset('cert_template', `overlay_${activeFace}`);
    renderCertOverlayWorkspace(container, onAfterPrint);
    showToast('تمت استعادة صورة الشهادة الأصلية');
  });

  // View / Export JSON Coordinates
  document.getElementById('co-json-btn')?.addEventListener('click', () => {
    const jsonText = JSON.stringify(profile.coords, null, 2);
    openModal(
      `إحداثيات المعايرة JSON — ${escapeHtml(profile.name)}`,
      `
        <div style="display:flex; flex-direction:column; gap:10px;">
          <p class="meta-line" style="margin:0;">يمكنك نسخ هذا الملف أو تنزيله لحفظ إحداثيات الطابعة أو مشاركتها.</p>
          <textarea id="co-json-area" class="ctrl tabular-nums" dir="ltr" rows="14" style="font-family:monospace; font-size:0.75rem; white-space:pre;">${escapeHtml(jsonText)}</textarea>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="co-json-download">تنزيل ملف JSON</button>
            <button type="button" class="btn btn-success" id="co-json-apply">تطبيق التعديلات اليدوية</button>
          </div>
        </div>
      `
    );
    document.getElementById('co-json-download')?.addEventListener('click', () => {
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cert-coords-${profile.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('تم تنزيل ملف الإحداثيات JSON');
    });
    document.getElementById('co-json-apply')?.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(
          (document.getElementById('co-json-area') as HTMLTextAreaElement).value
        ) as CertOverlayCoordsConfig;
        if (!parsed.innerFields || !parsed.gradeTable || !parsed.coverFields) {
          throw new Error('بنية ملف JSON غير مكتملة');
        }
        profile.coords = parsed;
        profile.updatedAt = new Date().toISOString();
        saveCalibrationState(calibState);
        closeModal();
        renderCertOverlayWorkspace(container, onAfterPrint);
        showToast('تم تطبيق ملف الإحداثيات JSON بنجاح');
      } catch (err) {
        showToast(`خطأ في صيغة JSON: ${err instanceof Error ? err.message : 'غير صالح'}`);
      }
    });
  });

  // Print Helper (routes through unified printEngine with scoped raw A4 portrait zero-margin CSS)
  const triggerPrint = (mode: 'single' | 'batch' | 'test') => {
    const listToPrint = mode === 'batch' ? students : [currentStudent];
    const bodyHtml =
      mode === 'test'
        ? renderCertificatePageHtml({
            evaluated,
            coords,
            face: activeFace,
            testCalibrationMode: true,
          })
        : renderCertificateBatchHtml({
            students: listToPrint,
            coords,
            face: activeFace,
          });

    disposeCertPrint();
    const printed = printHtmlDocument({
      title: `شهادة تقييم التلميذ - ${profile.name}`,
      bodyHtml,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 0,
      rawMode: true,
      extraCss: buildCertOverlayPrintStyles({ includePrintRules: true }),
    });

    if (!printed) {
      showToast('تعذر فتح نافذة الطباعة — يمكنك استخدام زر تنزيل HTML');
      return;
    }

    const summary =
      mode === 'test'
        ? `صفحة اختبار معايرة (${profile.name})`
        : mode === 'batch'
          ? `طباعة جماعية بالإحداثيات (${listToPrint.length} شهادات · ${activeFace === 'inner' ? 'داخلي' : 'غلاف'})`
          : `شهادة فردية بالإحداثيات (${currentStudent.fullName})`;

    onAfterPrint?.(summary);
    showToast(`تم تجهيز الطباعة على الورق الرسمي (100%): ${summary}`);
  };

  document.getElementById('co-print-single-btn')?.addEventListener('click', () => triggerPrint('single'));
  document.getElementById('co-print-batch-btn')?.addEventListener('click', () => triggerPrint('batch'));
  document.getElementById('co-print-test-btn')?.addEventListener('click', () => triggerPrint('test'));

  document.getElementById('co-download-pdf-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const prev = btn.textContent || 'تحميل PDF (100%)';
    btn.disabled = true;
    btn.textContent = 'جاري تجهيز PDF...';
    try {
      const bodyHtml = renderCertificateBatchHtml({
        students: [currentStudent],
        coords,
        face: activeFace,
      });
      const ok = await downloadPdfDocument(`cert-1-8-${activeFace}.pdf`, {
        title: `شهادة تقييم التلميذ - ${currentStudent.fullName}`,
        bodyHtml,
        paperSize: 'A4',
        orientation: 'portrait',
        marginMm: 0,
        rawMode: true,
        extraCss: buildCertOverlayPrintStyles({ includePrintRules: true }),
      });
      if (ok) {
        onAfterPrint?.(`تحميل PDF بالإحداثيات (${currentStudent.fullName})`);
        showToast('تم تنزيل ملف PDF للشهادة بنجاح (بالمقياس الحقيقي 100%)');
      } else {
        showToast('تعذر توليد ملف PDF — يمكنك تنزيل نسخة HTML.');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  document.getElementById('co-download-html-btn')?.addEventListener('click', () => {
    const html = buildStandaloneOverlayHtml({
      students,
      coords,
      face: activeFace,
      title: `شهادات التعليم الأساسي (1-8) - ${activeFace === 'inner' ? 'الوجه الداخلي' : 'الغلاف'}`,
    });
    triggerBlobDownload(
      `yemeni-certificates-overlay-${activeFace}.html`,
      new Blob([html], { type: 'text/html;charset=utf-8' })
    );
    onAfterPrint?.(`تصدير HTML طباعة بالإحداثيات (${students.length} طلاب)`);
    showToast('تم تنزيل ملف HTML مستقل للطباعة المباشرة على الورق الرسمي');
  });
}
