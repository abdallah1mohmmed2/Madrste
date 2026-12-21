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
let settingsOpen = false;
let customBgImages: { inner?: string; cover?: string } = {};

let activeDragCleanup: (() => void) | null = null;
let activeKeyCleanup: (() => void) | null = null;
let activeMenuCleanup: (() => void) | null = null;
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

function disposeCertMenu() {
  if (activeMenuCleanup) {
    activeMenuCleanup();
    activeMenuCleanup = null;
  }
}

function disposeCertKey() {
  if (activeKeyCleanup) {
    activeKeyCleanup();
    activeKeyCleanup = null;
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
  disposeCertKey();
  disposeCertMenu();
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
    return customBgImages.cover || '/assets/cert-overlay-p2.png';
  }
  return customBgImages.inner || '/assets/cert-overlay-p1.png';
}

function getActiveStudents(): CertStudentInput[] {
  if (dataSource === 'mock') {
    return createMockCertificateStudents();
  }
  const s = store.state;
  return buildLiveCertificateStudentsFromStore({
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
    .cert-paper-shadow {
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.22);
      border: 1px solid #94a3b8;
    }
    .co-summary-modal-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 8px;
    }
    .co-summary-kpi {
      border: 1px solid var(--border-hairline);
      border-radius: var(--radius-sm);
      background: var(--surface-subtle);
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
  `;
  styleEl.textContent = `${coreCss}\n${appWrapperCss}`;
}

function applyCertPreviewScale(container: HTMLElement) {
  const stage = container.querySelector<HTMLElement>('#co-stage-canvas');
  const scaleBox = container.querySelector<HTMLElement>('#co-scale-stage');
  const wrap = document.getElementById('co-interactive-wrap');
  if (!stage || !scaleBox || !wrap) return;
  const naturalW = (210 / 25.4) * 96;
  const naturalH = (297 / 25.4) * 96;
  let scale = 1;
  if (previewZoom === 'fit') {
    const availW = Math.max(260, stage.clientWidth - 40);
    scale = Math.max(0.32, Math.min(0.95, availW / naturalW));
  }
  scaleBox.style.width = `${Math.round(naturalW * scale)}px`;
  scaleBox.style.height = `${Math.round(naturalH * scale)}px`;
  wrap.style.width = `${Math.round(naturalW)}px`;
  wrap.style.height = `${Math.round(naturalH)}px`;
  wrap.style.transform = `scale(${scale.toFixed(4)})`;
}

function openStudentEvalSummaryModal(
  student: CertStudentInput,
  evaluated: ReturnType<typeof evaluateCertificateStudent>
) {
  const rowsHtml = evaluated.rows
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHtml(r.name)}${r.excluded ? ' (*)' : ''}</strong></td>
        <td class="tabular-nums">${escapeHtml(r.f1_t50)}</td>
        <td class="tabular-nums">${escapeHtml(r.f2_t50)}</td>
        <td class="tabular-nums"><strong>${escapeHtml(r.grand_100)}</strong></td>
        <td>${escapeHtml(r.excluded ? 'مستثنى من المجموع' : r.isAbsent ? 'غائب' : r.numericGrand >= 50 ? 'ناجح' : 'راسب')}</td>
      </tr>
    `
    )
    .join('');

  openModal(
    `ملخص احتساب الشهادة — ${escapeHtml(student.fullName)}`,
    `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div class="co-summary-modal-grid">
          <div class="co-summary-kpi">
            <span class="meta-line">المجموع (دون السلوك *)</span>
            <strong class="tabular-nums">${evaluated.totalNumeric} / ${evaluated.maxTotal}</strong>
          </div>
          <div class="co-summary-kpi">
            <span class="meta-line">النسبة المئوية</span>
            <strong class="tabular-nums">${escapeHtml(evaluated.percentageStr)}</strong>
          </div>
          <div class="co-summary-kpi">
            <span class="meta-line">النتيجة والتقدير</span>
            <strong class="${evaluated.resultWord === 'ناجح' ? 'status-success' : 'status-danger'}">${escapeHtml(evaluated.resultWord)} · ${escapeHtml(evaluated.gradeWord)}</strong>
          </div>
        </div>
        <div class="notice-banner notice-info" style="padding:8px 12px;">
          <div><strong>التفقيط العربي:</strong> ${escapeHtml(evaluated.totalWords)}</div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>المادة</th>
                <th>الفصل الأول (50)</th>
                <th>الفصل الثاني (50)</th>
                <th>المجموع (100)</th>
                <th>الحالة</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <div style="display:flex; justify-content:flex-end;">
          <button type="button" class="btn btn-primary" id="co-summary-close">إغلاق</button>
        </div>
      </div>
    `,
    '680px'
  );
  document.getElementById('co-summary-close')?.addEventListener('click', closeModal);
}

export function renderCertOverlayWorkspace(
  container: HTMLElement,
  onAfterPrint?: (summary: string) => void
) {
  disposeCertDrag();
  disposeCertKey();
  disposeCertMenu();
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

  const selectableFieldsList = [
    ...activeSingleFields.map((f) => ({ key: f.key, label: f.label })),
    ...(activeFace === 'inner'
      ? coords.gradeTable.columns.map((c) => ({
          key: `col:${c.key}`,
          label: `عمود: ${c.label}`,
        }))
      : []),
  ];

  const fieldInspectorHtml = selectedSingleField
    ? `
      <div class="ot-metrics-3">
        <div class="form-field">
          <label for="co-fld-top">Top (mm)</label>
          <input id="co-fld-top" type="number" step="0.2" class="ctrl tabular-nums" value="${selectedSingleField.top}" />
        </div>
        <div class="form-field">
          <label for="co-fld-left">Left (mm)</label>
          <input id="co-fld-left" type="number" step="0.2" class="ctrl tabular-nums" value="${selectedSingleField.left}" />
        </div>
        <div class="form-field">
          <label for="co-fld-size">الخط (pt)</label>
          <input id="co-fld-size" type="number" step="0.5" min="6" max="22" class="ctrl tabular-nums" value="${selectedSingleField.fontSize}" />
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="co-fld-width">العرض (mm)</label>
          <input id="co-fld-width" type="number" step="0.5" min="5" class="ctrl tabular-nums" value="${selectedSingleField.width}" />
        </div>
        <div class="form-field">
          <label for="co-fld-align">المحاذاة</label>
          <select id="co-fld-align" class="ctrl">
            <option value="right" ${selectedSingleField.align === 'right' ? 'selected' : ''}>يمين</option>
            <option value="center" ${selectedSingleField.align === 'center' ? 'selected' : ''}>توسيط</option>
            <option value="left" ${selectedSingleField.align === 'left' ? 'selected' : ''}>يسار</option>
          </select>
        </div>
      </div>
    `
    : selectedGradeCol
      ? `
      <div class="ot-metrics-3">
        <div class="form-field">
          <label for="co-col-left">Left (mm)</label>
          <input id="co-col-left" type="number" step="0.2" class="ctrl tabular-nums" value="${selectedGradeCol.left}" />
        </div>
        <div class="form-field">
          <label for="co-tbl-basetop">أول صف (mm)</label>
          <input id="co-tbl-basetop" type="number" step="0.2" class="ctrl tabular-nums" value="${coords.gradeTable.baseTop}" />
        </div>
        <div class="form-field">
          <label for="co-tbl-fsize">الخط (pt)</label>
          <input id="co-tbl-fsize" type="number" step="0.5" min="6" max="18" class="ctrl tabular-nums" value="${coords.gradeTable.fontSize}" />
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="co-col-width">العرض (mm)</label>
          <input id="co-col-width" type="number" step="0.5" min="6" class="ctrl tabular-nums" value="${selectedGradeCol.width}" />
        </div>
        <div class="form-field">
          <label for="co-tbl-rowh">ارتفاع الصف (mm)</label>
          <input id="co-tbl-rowh" type="number" step="0.05" min="4" max="12" class="ctrl tabular-nums" value="${coords.gradeTable.rowHeight}" />
        </div>
      </div>
    `
      : '';

  container.innerHTML = `
    <div class="ot-studio cert-screen-only">
      <section class="surface-card ot-deck-card">
        <!-- Compact Command Bar -->
        <div class="ot-command-bar ys-no-print">
          <div class="ot-command-title">
            <h2 class="section-title">الطباعة بالإحداثيات المطلقة — شهادة التعليم الأساسي (1 - 8)</h2>
            <div class="meta-line">
              <span>${activeFace === 'inner' ? 'الوجه الداخلي (الدرجات)' : 'الغلاف الخارجي'}</span>
              <span class="meta-sep">·</span>
              <span>${escapeHtml(profile.name)}</span>
              <span class="meta-sep">·</span>
              <span class="tabular-nums">${escapeHtml(currentStudent.fullName)}: ${evaluated.totalNumeric}/${evaluated.maxTotal} (${escapeHtml(evaluated.percentageStr)})</span>
              <span class="meta-sep">·</span>
              <span class="${evaluated.resultWord === 'ناجح' ? 'status-text status-success' : 'status-text status-danger'}">${escapeHtml(evaluated.resultWord)}</span>
            </div>
          </div>

          <div class="ot-command-actions">
            <button type="button" class="btn btn-sm" id="co-toggle-settings" aria-expanded="${settingsOpen}">
              <span>${settingsOpen ? 'إخفاء المعايرة' : 'إعدادات المعايرة'}</span>
            </button>
            <button type="button" class="btn btn-sm" id="co-summary-btn">ملخص الدرجات</button>
            <button type="button" class="btn btn-sm btn-success" id="co-print-single-btn">
              ${icon('print', 14)}
              <span>طباعة الطالب</span>
            </button>
            <button type="button" class="btn btn-sm btn-primary" id="co-print-batch-btn">
              ${icon('print', 14)}
              <span>طباعة الكل (${students.length})</span>
            </button>
            <div class="stu-more-wrap">
              <button type="button" class="btn btn-sm" id="co-more-btn" aria-haspopup="true" aria-expanded="false">
                <span>المزيد</span>
                ${icon('chevronDown', 13)}
              </button>
              <div class="stu-more-menu" id="co-more-menu" role="menu">
                <button type="button" class="stu-more-item" id="co-print-test-btn" role="menuitem">${icon('print', 14)}<span>طباعة صفحة اختبار</span></button>
                <button type="button" class="stu-more-item" id="co-download-pdf-btn" role="menuitem">${icon('import', 14)}<span>تحميل PDF (100%)</span></button>
                <button type="button" class="stu-more-item" id="co-download-html-btn" role="menuitem">${icon('reports', 14)}<span>تنزيل HTML للطباعة</span></button>
                <button type="button" class="stu-more-item" id="co-json-btn" role="menuitem">${icon('control', 14)}<span>إحداثيات المعايرة JSON</span></button>
              </div>
            </div>
          </div>
        </div>

        <!-- Collapsible 3-Column Calibration Drawer (Zero Nested Cards) -->
        <div class="ot-settings-drawer ys-no-print ${settingsOpen ? '' : 'collapsed'}" id="co-settings-drawer">
          <!-- Column 1: Face, Data & Printer Profile -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">الوجه والبيانات والطابعة</span>
              <button type="button" class="btn btn-sm" id="co-reset-defaults-btn">استعادة الافتراضي</button>
            </div>

            <div class="segmented" role="tablist" aria-label="اختيار وجه الشهادة">
              <button type="button" class="seg-btn ${activeFace === 'inner' ? 'active' : ''}" data-co-face="inner">الوجه الداخلي</button>
              <button type="button" class="seg-btn ${activeFace === 'cover' ? 'active' : ''}" data-co-face="cover">الغلاف (3 حقول)</button>
            </div>

            <div class="form-field">
              <label for="co-datasource">مصدر البيانات</label>
              <select id="co-datasource" class="ctrl">
                <option value="live_all" ${dataSource === 'live_all' ? 'selected' : ''}>جميع الطلاب المقيدين (${store.state.students.filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد').length})</option>
                <option value="live_basic" ${dataSource === 'live_basic' ? 'selected' : ''}>طلاب الصفوف (1 - 8)</option>
                <option value="mock" ${dataSource === 'mock' ? 'selected' : ''}>بيانات تجريبية للمعايرة (2)</option>
              </select>
            </div>

            <div class="form-field">
              <label for="co-student-select">معاينة الطالب</label>
              <select id="co-student-select" class="ctrl">
                ${students
                  .map(
                    (st, idx) =>
                      `<option value="${idx}" ${idx === selectedStudentIdx ? 'selected' : ''}>${escapeHtml(st.fullName)} (${escapeHtml(st.grade)})</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="form-field">
              <label for="co-printer-profile">ملف معايرة الطابعة</label>
              <div style="display:flex; gap:6px;">
                <select id="co-printer-profile" class="ctrl" style="flex:1;">
                  ${calibState.profiles
                    .map(
                      (p) =>
                        `<option value="${escapeHtml(p.id)}" ${p.id === profile.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
                    )
                    .join('')}
                </select>
                <button type="button" class="btn btn-sm" id="co-add-profile-btn">+ طابعة</button>
              </div>
            </div>
          </div>

          <!-- Column 2: Selected Field Coordinate Editor -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">إحداثيات الحقل المحدد (مم)</span>
              <span class="meta-line">سحب مباشر / أسهم</span>
            </div>

            <div class="form-field">
              <label for="co-field-picker">الحقل أو عمود الدرجات</label>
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

            <div class="ac-nudge-row" aria-label="تحريك دقيق بالمليمتر">
              <button type="button" class="btn btn-sm" data-co-nudge="0,-0.2" title="أعلى 0.2 مم">↑</button>
              <button type="button" class="btn btn-sm" data-co-nudge="0,0.2" title="أسفل 0.2 مم">↓</button>
              <button type="button" class="btn btn-sm" data-co-nudge="0.2,0" title="يمين 0.2 مم">→</button>
              <button type="button" class="btn btn-sm" data-co-nudge="-0.2,0" title="يسار 0.2 مم">←</button>
              <span class="meta-line">خطوة 0.2 مم (Shift + سهم = 1 مم)</span>
            </div>
          </div>

          <!-- Column 3: Global Offset & Background Guide -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">الإزاحة العامة وخلفية القياس</span>
              <span class="meta-line">A4 عمودي</span>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label for="co-offset-x">إزاحة أفقية X (mm)</label>
                <div style="display:flex; gap:4px;">
                  <button type="button" class="btn btn-sm" data-offset-step="x:-0.5">-</button>
                  <input id="co-offset-x" type="number" step="0.5" class="ctrl tabular-nums" style="text-align:center;" value="${coords.globalOffset.x}" />
                  <button type="button" class="btn btn-sm" data-offset-step="x:0.5">+</button>
                </div>
              </div>
              <div class="form-field">
                <label for="co-offset-y">إزاحة رأسية Y (mm)</label>
                <div style="display:flex; gap:4px;">
                  <button type="button" class="btn btn-sm" data-offset-step="y:-0.5">-</button>
                  <input id="co-offset-y" type="number" step="0.5" class="ctrl tabular-nums" style="text-align:center;" value="${coords.globalOffset.y}" />
                  <button type="button" class="btn btn-sm" data-offset-step="y:0.5">+</button>
                </div>
              </div>
            </div>

            <div class="form-field">
              <label for="co-bg-opacity">شفافية خلفية القياس (${Math.round(bgOpacity * 100)}%)</label>
              <input id="co-bg-opacity" type="range" min="0" max="1" step="0.05" value="${bgOpacity}" />
            </div>

            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
              <label class="ot-toggle-label">
                <input id="co-grid-toggle" type="checkbox" ${showGridGuide ? 'checked' : ''} />
                <span>شبكة القياس (10 مم)</span>
              </label>
              <div style="display:flex; gap:6px;">
                <label class="btn btn-sm" style="cursor:pointer;">
                  رفع قالب مخصص
                  <input id="co-upload-bg" type="file" accept="image/*" style="display:none;" />
                </label>
                ${
                  customBgImages[activeFace]
                    ? `<button type="button" class="btn btn-sm" id="co-clear-bg-btn">استعادة</button>`
                    : ''
                }
              </div>
            </div>
          </div>
        </div>

        <!-- Stage Toolbar -->
        <div class="ot-stage-toolbar ys-no-print" style="flex-wrap:wrap; gap:8px;">
          <span class="meta-line">
            <span>انقر على أي حقل واسحبه مباشرة — تُطبع النصوص والأرقام فقط بدقة 100% فوق الورق الرسمي</span>
          </span>
          <div class="segmented" role="group" aria-label="تكبير المعاينة">
            <button type="button" class="seg-btn ${previewZoom === 'fit' ? 'active' : ''}" data-co-zoom="fit">ملاءمة</button>
            <button type="button" class="seg-btn ${previewZoom === 'actual' ? 'active' : ''}" data-co-zoom="actual">100% حقيقي</button>
          </div>
        </div>

        <!-- Full-Width Preview Canvas -->
        <div class="ot-stage-canvas" id="co-stage-canvas" data-testid="cert-preview-stage">
          <div class="ac-scale-stage" id="co-scale-stage">
            <div class="cert-paper-shadow" id="co-interactive-wrap">${sheetHtml}</div>
          </div>
        </div>
      </section>
    </div>
  `;

  window.requestAnimationFrame(() => applyCertPreviewScale(container));

  // Toggle settings drawer
  document.getElementById('co-toggle-settings')?.addEventListener('click', () => {
    settingsOpen = !settingsOpen;
    renderCertOverlayWorkspace(container, onAfterPrint);
  });

  // More dropdown menu
  const moreBtn = document.getElementById('co-more-btn');
  const moreMenu = document.getElementById('co-more-menu');
  if (moreBtn && moreMenu) {
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = moreMenu.classList.toggle('open');
      moreBtn.setAttribute('aria-expanded', String(open));
    });
    const closeMenu = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && moreMenu.contains(e.target as Node)) return;
      moreMenu.classList.remove('open');
      moreBtn.setAttribute('aria-expanded', 'false');
    };
    document.addEventListener('click', closeMenu);
    document.addEventListener('keydown', closeMenu);
    activeMenuCleanup = () => {
      document.removeEventListener('click', closeMenu);
      document.removeEventListener('keydown', closeMenu);
    };
  }

  // Student evaluation summary modal
  document.getElementById('co-summary-btn')?.addEventListener('click', () =>
    openStudentEvalSummaryModal(currentStudent, evaluated)
  );

  // Face Switcher
  container.querySelectorAll<HTMLButtonElement>('[data-co-face]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFace = btn.dataset.coFace as CertFace;
      renderCertOverlayWorkspace(container, onAfterPrint);
    });
  });

  // Zoom switcher
  container.querySelectorAll<HTMLButtonElement>('[data-co-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      previewZoom = btn.dataset.coZoom as 'fit' | 'actual';
      container.querySelectorAll<HTMLButtonElement>('[data-co-zoom]').forEach((b) => {
        b.classList.toggle('active', b.dataset.coZoom === previewZoom);
      });
      applyCertPreviewScale(container);
    });
  });

  // Data Source & Student Picker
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

  const nudgeSelectedField = (dxMm: number, dyMm: number) => {
    if (selectedSingleField) {
      selectedSingleField.left = roundMm(Math.max(0, Math.min(200, selectedSingleField.left + dxMm)));
      selectedSingleField.top = roundMm(Math.max(0, Math.min(290, selectedSingleField.top + dyMm)));
    } else if (selectedGradeCol) {
      selectedGradeCol.left = roundMm(Math.max(0, Math.min(200, selectedGradeCol.left + dxMm)));
      coords.gradeTable.baseTop = roundMm(Math.max(80, Math.min(240, coords.gradeTable.baseTop + dyMm)));
    } else {
      return;
    }
    profile.updatedAt = new Date().toISOString();
    saveCalibrationState(calibState);
    renderCertOverlayWorkspace(container, onAfterPrint);
  };

  container.querySelectorAll<HTMLButtonElement>('[data-co-nudge]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [dx, dy] = (btn.dataset.coNudge || '0,0').split(',').map(Number);
      nudgeSelectedField(dx, dy);
    });
  });

  // Arrow-key nudging
  const onKeyDown = (e: KeyboardEvent) => {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;
    if (!container.isConnected || !container.querySelector('#co-interactive-wrap')) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.shiftKey ? 1 : 0.2;
    nudgeSelectedField(
      e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0,
      e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0
    );
  };
  window.addEventListener('keydown', onKeyDown);
  activeKeyCleanup = () => window.removeEventListener('keydown', onKeyDown);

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
    ['co-col-left', 'co-col-width', 'co-tbl-basetop', 'co-tbl-rowh', 'co-tbl-fsize'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', updateGradeCol);
    });
  }

  // Interactive Pointer Drag-to-Calibrate (accurate with transform: scale)
  const sheetEl = container.querySelector<HTMLElement>('.cert-overlay-sheet');
  if (sheetEl) {
    sheetEl.querySelectorAll<HTMLElement>('.cert-overlay-field').forEach((fldEl) => {
      fldEl.addEventListener('pointerdown', (ev) => {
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

        const onPointerMove = (moveEv: PointerEvent) => {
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

        const onPointerUp = () => {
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
        activeDragCleanup = () => {
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('blur', onPointerUp);
        };
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('blur', onPointerUp);
      });
    });
  }

  // Background opacity, Grid, Custom Upload
  document.getElementById('co-bg-opacity')?.addEventListener('input', (e) => {
    bgOpacity = Number((e.target as HTMLInputElement).value);
    const bgImg = container.querySelector<HTMLImageElement>('.cert-overlay-bg');
    if (bgImg) bgImg.style.opacity = String(bgOpacity);
    const lbl = container.querySelector<HTMLLabelElement>('label[for="co-bg-opacity"]');
    if (lbl) lbl.textContent = `شفافية خلفية القياس (${Math.round(bgOpacity * 100)}%)`;
  });

  document.getElementById('co-grid-toggle')?.addEventListener('change', (e) => {
    showGridGuide = (e.target as HTMLInputElement).checked;
    renderCertOverlayWorkspace(container, onAfterPrint);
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
    moreMenu?.classList.remove('open');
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
      triggerBlobDownload(
        `cert-coords-${profile.id}.json`,
        new Blob([jsonText], { type: 'application/json;charset=utf-8' })
      );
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

  // Print Helper
  const triggerPrint = (mode: 'single' | 'batch' | 'test') => {
    moreMenu?.classList.remove('open');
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

  document.getElementById('co-download-pdf-btn')?.addEventListener('click', async () => {
    moreMenu?.classList.remove('open');
    showToast('جاري تجهيز ملف PDF...');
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
  });

  document.getElementById('co-download-html-btn')?.addEventListener('click', () => {
    moreMenu?.classList.remove('open');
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
