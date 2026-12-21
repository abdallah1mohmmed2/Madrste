import { cloudAssets } from '../core/cloudAssets';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import {
  OFFICIAL_TEMPLATE_GROUPS,
  OFFICIAL_TEMPLATE_SPECS,
  buildOfficialTemplateDocument,
  getOfficialTemplateSpec,
  isCardTemplateId,
  listEligibleStudentsForTemplate,
  resolveEffectivePrintSettings,
  type OfficialTemplateGroup,
  type OfficialTemplateId,
} from '../core/officialTemplatesEngine';
import {
  downloadCsvExcel,
  downloadPdfDocument,
  downloadStandaloneHtml,
  printHtmlDocument,
  type PrintOrientation,
  type PrintPaperSize,
} from '../core/printEngine';
import { formatArabicMonthLabel } from '../core/reportsLogic';
import { closeModal, openModal, showToast } from '../core/shell';
import { isStaffTeacher } from '../core/staffProfileLogic';
import { store } from '../core/store';
import { registerViewCleanup } from '../core/viewLifecycle';

let activeMenuCleanup: (() => void) | null = null;

const PRINT_PREFS_STORAGE_KEY = 'ys_official_print_prefs_v1';

interface PrintLayoutPrefs {
  paperSizeOverride?: PrintPaperSize;
  orientationOverride?: PrintOrientation;
  marginMm?: number;
  rowsPerPage?: number;
  cardsPerPage?: number;
  cardColumns?: 1 | 2;
  showCutLines?: boolean;
  splitColumns?: 1 | 2;
  fontScalePct?: number;
  rowPaddingPx?: number;
  showPageNumbers?: boolean;
  repeatHeaderOnPages?: boolean;
}

type PrintPrefsMap = Partial<Record<OfficialTemplateId, PrintLayoutPrefs>>;
type PreviewZoomMode = 'fit' | '0.75' | '0.9' | '1' | '1.15';

let activeGroup: OfficialTemplateGroup = 'control';
let selectedOfficialId: OfficialTemplateId = 'half_year_control_sheet';
let filterClassCode = 'all';
let filterSubjectKey = '';
let filterTermLabel = 'الفصل الدراسي الأول';
let filterShiftLabel = 'الصباحية';
let filterMonthLabel = '';
let footerMode: 'mode1' | 'mode2' = 'mode1';
let secondaryTrack: 'science' | 'literary' = 'science';
let timetableMode: 'class' | 'teacher' = 'class';
let selectedTeacherId = '';
let showSecret = true;
let showSeal = true;
let excludeIsolated = true;
let settingsOpen = false;
let previewZoom: PreviewZoomMode = 'fit';
let sortBy: 'default' | 'alpha' | 'seat' | 'total_desc' = 'default';
let maxRecords = 0; // 0 = all
let copiesCount = 1;
let manualSelectedIds: string[] | null = null; // null = all eligible

function loadAllPrintPrefs(): PrintPrefsMap {
  try {
    const raw = window.localStorage.getItem(PRINT_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PrintPrefsMap) : {};
  } catch {
    return {};
  }
}

let printPrefsPushTimer: number | null = null;

function saveAllPrintPrefs(map: PrintPrefsMap) {
  try {
    window.localStorage.setItem(PRINT_PREFS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private browsing errors
  }
  if (printPrefsPushTimer !== null) window.clearTimeout(printPrefsPushTimer);
  printPrefsPushTimer = window.setTimeout(() => {
    printPrefsPushTimer = null;
    void cloudAssets.pushPrefRecord('officialPrintPrefs', map as Record<string, unknown>);
  }, 1200);
}

export async function pushOfficialPrintPrefsToCloud(): Promise<{ ok: boolean; error?: string }> {
  return cloudAssets.pushPrefRecord(
    'officialPrintPrefs',
    loadAllPrintPrefs() as Record<string, unknown>
  );
}

export async function pullOfficialPrintPrefsFromCloud(): Promise<{ ok: boolean; loaded: boolean }> {
  const remote = await cloudAssets.pullPrefRecord<PrintPrefsMap>('officialPrintPrefs');
  if (!remote || typeof remote !== 'object') return { ok: true, loaded: false };
  try {
    window.localStorage.setItem(PRINT_PREFS_STORAGE_KEY, JSON.stringify(remote));
  } catch {
    // ignore storage errors
  }
  return { ok: true, loaded: true };
}

function getTemplatePrefs(id: OfficialTemplateId): PrintLayoutPrefs {
  const all = loadAllPrintPrefs();
  return all[id] ? { ...all[id] } : {};
}

function updateTemplatePrefs(id: OfficialTemplateId, patch: Partial<PrintLayoutPrefs>) {
  const all = loadAllPrintPrefs();
  all[id] = { ...(all[id] || {}), ...patch };
  saveAllPrintPrefs(all);
}

function resetTemplatePrefs(id: OfficialTemplateId) {
  const all = loadAllPrintPrefs();
  delete all[id];
  saveAllPrintPrefs(all);
}

function hasCustomPrefs(id: OfficialTemplateId): boolean {
  return Object.keys(getTemplatePrefs(id)).length > 0;
}

export function selectOfficialTemplatePreset(id: OfficialTemplateId) {
  const spec = OFFICIAL_TEMPLATE_SPECS.find((t) => t.id === id);
  if (!spec) return;
  activeGroup = spec.group;
  selectedOfficialId = spec.id;
}

function applyPreviewScale() {
  const canvas = document.getElementById('ot-preview-canvas');
  const inner = document.getElementById('ot-stage-inner');
  if (!canvas || !inner) return;

  // Reset zoom before measuring natural sheet width
  (inner.style as CSSStyleDeclaration & { zoom?: string }).zoom = '1';

  if (previewZoom === 'fit') {
    const firstPage = inner.querySelector<HTMLElement>('.ot-page');
    if (!firstPage) return;
    const availW = Math.max(320, canvas.clientWidth - 48);
    const naturalW = firstPage.scrollWidth;
    if (naturalW > availW) {
      const ratio = Math.max(0.34, Math.min(1, availW / naturalW));
      (inner.style as CSSStyleDeclaration & { zoom?: string }).zoom = ratio.toFixed(3);
    } else {
      (inner.style as CSSStyleDeclaration & { zoom?: string }).zoom = '1';
    }
  } else {
    (inner.style as CSSStyleDeclaration & { zoom?: string }).zoom = previewZoom;
  }
}

export function renderOfficialTemplatesWorkspace(host: HTMLElement) {
  const s = store.state;
  if (!filterSubjectKey) filterSubjectKey = s.subjects[0]?.key || 'math';
  if (!filterMonthLabel) filterMonthLabel = formatArabicMonthLabel(s.selectedAttendanceDate);
  const teachers = s.staff.filter((u) => isStaffTeacher(u, s.assignments, s.timetable));
  if (!selectedTeacherId) selectedTeacherId = teachers[0]?.id || '';

  const specPreview = getOfficialTemplateSpec(selectedOfficialId);
  const prefs = getTemplatePrefs(selectedOfficialId);
  const eff = resolveEffectivePrintSettings(specPreview, prefs);

  const eligibleStudents = listEligibleStudentsForTemplate(s, {
    classCode: filterClassCode,
    excludeIsolated,
  });
  const activeManualIds = manualSelectedIds
    ? manualSelectedIds.filter((id) => eligibleStudents.some((st) => st.id === id))
    : null;

  const doc = buildOfficialTemplateDocument(s, selectedOfficialId, {
    classCode: filterClassCode,
    subjectKey: filterSubjectKey,
    termLabel: filterTermLabel,
    shiftLabel: filterShiftLabel,
    monthLabel: filterMonthLabel,
    footerMode,
    secondaryTrack,
    timetableMode,
    teacherId: selectedTeacherId,
    showSecret,
    showSeal,
    excludeIsolated,
    selectedStudentIds: activeManualIds ?? undefined,
    sortBy,
    maxRecords: maxRecords > 0 ? maxRecords : undefined,
    ...prefs,
  });
  const totalPrintSheets = doc.pageCount * copiesCount;

  const groupTemplates = OFFICIAL_TEMPLATE_SPECS.filter((t) => t.group === activeGroup);
  const spec = doc.spec;
  const orientLabel = doc.orientation === 'landscape' ? 'أفقي' : 'عمودي';
  const isCardTemplate = isCardTemplateId(spec.id);
  const isDualColumnTemplate = spec.id === 'community_contributions_sheet';
  const isPagedTableTemplate = !isCardTemplate && spec.pageSizeLimit !== null;
  const hasFooterToggle =
    spec.id === 'end_year_basic_card' || spec.id === 'end_year_secondary_card';
  const hasSubjectSelect =
    spec.id === 'teacher_gradebook_sheet' || spec.id === 'class_coursework_breakdown';
  const isTimetable = spec.id === 'weekly_timetable_report';
  const isAttendance = spec.id === 'daily_attendance_sheet';
  const hasSecretToggle =
    spec.id === 'half_year_control_sheet' ||
    spec.id === 'class_master_control_sheet' ||
    spec.id === 'exam_committee_roster';
  const customized = hasCustomPrefs(spec.id);

  const densityLabel = isCardTemplate
    ? `${eff.cardsPerPage} بطاقة/صفحة${eff.cardColumns === 2 ? ' (عمودان)' : ''}`
    : isDualColumnTemplate
      ? `${eff.splitColumns === 2 ? eff.rowsPerPage * 2 : eff.rowsPerPage} سطر/صفحة`
      : isPagedTableTemplate
        ? `${eff.rowsPerPage} سطر/صفحة`
        : 'تخطيط تلقائي';

  const wideClass =
    !isCardTemplate && (doc.orientation === 'landscape' || doc.paperSize === 'A3' || isDualColumnTemplate)
      ? 'ot-wide'
      : '';

  host.innerHTML = `
    <div class="ot-studio">
      <!-- 1. Compact Linked Group & Template Dropdowns -->
      <section class="surface-card ot-picker-card ys-no-print" style="padding: 10px 14px;">
        <div class="toolbar" style="align-items: flex-end; gap: 8px;">
          <div class="toolbar-group" style="flex: 1; min-width: 240px; flex-wrap: wrap;">
            <div class="form-field" style="min-width: 220px;">
              <label for="ot-group-select">مجموعة القوالب الرسمية</label>
              <select id="ot-group-select" class="ctrl" aria-label="مجموعات القوالب الرسمية المعتمدة">
                ${OFFICIAL_TEMPLATE_GROUPS.map(
                  (g) => `<option value="${g.id}" ${activeGroup === g.id ? 'selected' : ''}>${escapeHtml(g.label)}</option>`
                ).join('')}
              </select>
            </div>
            <div class="form-field" style="flex: 1; min-width: 260px;">
              <label for="ot-tpl-select">القالب الرسمي (${groupTemplates.length})</label>
              <select id="ot-tpl-select" class="ctrl" aria-label="اختيار القالب الرسمي">
                ${groupTemplates
                  .map(
                    (t) =>
                      `<option value="${t.id}" ${selectedOfficialId === t.id ? 'selected' : ''}>${t.num}. ${escapeHtml(t.shortTitle)} (${t.paperSize} ${t.orientation === 'landscape' ? 'أفقي' : 'عمودي'}${t.pageSizeLimit ? ` · ${t.pageSizeLimit}/ص` : ''})</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>
          <span class="meta-line" style="padding-bottom: 8px;">
            <span>18 قالباً رسمياً معتمداً</span>
            <span class="meta-sep">·</span>
            <span>تخصيص مستقل لكل قالب</span>
          </span>
        </div>
      </section>

      <!-- 2. Unified Spacious Command Deck + Collapsible 3-Column Settings + Full-Width Document Stage -->
      <section class="surface-card ot-deck-card">
        <!-- Command Bar -->
        <div class="ot-command-bar ys-no-print">
          <div class="ot-command-title">
            <h2 class="section-title">${escapeHtml(spec.title)}</h2>
            <div class="meta-line">
              <span>${doc.paperSize} ${orientLabel}</span>
              <span class="meta-sep">·</span>
              <span>${densityLabel}</span>
              <span class="meta-sep">·</span>
              <span>الخط ${eff.fontScalePct}%</span>
              <span class="meta-sep">·</span>
              <span>الهامش ${eff.marginMm} مم</span>
              <span class="meta-sep">·</span>
              <span>السجلات: ${doc.recordCount}</span>
              <span class="meta-sep">·</span>
              <span>الصفحات: ${doc.pageCount}</span>
              ${
                customized
                  ? `<span class="meta-sep">·</span><span class="status-text status-warning">إعداد مخصّص محفوظ</span>`
                  : ''
              }
            </div>
          </div>

          <div class="ot-command-actions">
            <button type="button" class="btn btn-sm" id="ot-toggle-settings" aria-expanded="${settingsOpen}">
              <span>${settingsOpen ? 'إخفاء الإعدادات' : 'إعدادات الطباعة'}</span>
            </button>
            <button type="button" class="btn btn-sm" id="ot-pdf-btn" ${activeManualIds && activeManualIds.length === 0 ? 'disabled' : ''}>${icon('import', 14)}<span>تحميل PDF</span></button>
            <button type="button" class="btn btn-sm btn-primary" id="ot-print-btn" ${activeManualIds && activeManualIds.length === 0 ? 'disabled' : ''}>
              ${icon('print', 14)}
              <span>طباعة (${totalPrintSheets} ص${copiesCount > 1 ? ` · ${copiesCount}×` : ''})</span>
            </button>
            <div class="stu-more-wrap">
              <button type="button" class="btn btn-sm" id="ot-more-btn" aria-haspopup="true" aria-expanded="false">
                <span>المزيد</span>
                ${icon('chevronDown', 13)}
              </button>
              <div class="stu-more-menu" id="ot-more-menu" role="menu">
                <button type="button" class="stu-more-item" id="ot-csv-btn" role="menuitem">${icon('import', 14)}<span>تصدير Excel CSV</span></button>
                <button type="button" class="stu-more-item" id="ot-html-btn" role="menuitem">${icon('reports', 14)}<span>تنزيل نسخة HTML</span></button>
              </div>
            </div>
          </div>
        </div>

        <!-- Clean 3-Column Horizontal Settings Drawer (Zero Nested Boxes!) -->
        <div class="ot-settings-drawer ys-no-print ${settingsOpen ? '' : 'collapsed'}" id="ot-settings-drawer">
          <!-- Column 1: Data Scope & Filters -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">نطاق البيانات والفرز</span>
              <span class="meta-line">${doc.recordCount} سجل</span>
            </div>

            <div class="form-field">
              <label for="ot-class">الصف / الشعبة</label>
              <select id="ot-class" class="ctrl">
                <option value="all" ${filterClassCode === 'all' ? 'selected' : ''}>جميع الصفوف والشعب</option>
                ${s.classes
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.code)}" ${filterClassCode === c.code ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label for="ot-term">الفصل الدراسي</label>
                <select id="ot-term" class="ctrl">
                  <option value="الفصل الدراسي الأول" ${filterTermLabel === 'الفصل الدراسي الأول' ? 'selected' : ''}>الفصل الأول</option>
                  <option value="الفصل الدراسي الثاني" ${filterTermLabel === 'الفصل الدراسي الثاني' ? 'selected' : ''}>الفصل الثاني</option>
                  <option value="نهاية العام الدراسي" ${filterTermLabel === 'نهاية العام الدراسي' ? 'selected' : ''}>نهاية العام</option>
                </select>
              </div>
              <div class="form-field">
                <label for="ot-shift">الفترة</label>
                <select id="ot-shift" class="ctrl">
                  <option value="الصباحية" ${filterShiftLabel === 'الصباحية' ? 'selected' : ''}>الصباحية</option>
                  <option value="المسائية" ${filterShiftLabel === 'المسائية' ? 'selected' : ''}>المسائية</option>
                </select>
              </div>
            </div>

            <div class="ot-metrics-3">
              <div class="form-field">
                <label for="ot-sort-by">ترتيب الأسماء</label>
                <select id="ot-sort-by" class="ctrl">
                  <option value="default" ${sortBy === 'default' ? 'selected' : ''}>الافتراضي</option>
                  <option value="alpha" ${sortBy === 'alpha' ? 'selected' : ''}>أبجدياً</option>
                  <option value="seat" ${sortBy === 'seat' ? 'selected' : ''}>رقم الجلوس</option>
                  <option value="total_desc" ${sortBy === 'total_desc' ? 'selected' : ''}>الأعلى درجة</option>
                </select>
              </div>
              <div class="form-field">
                <label for="ot-max-records">العدد (0=الكل)</label>
                <input id="ot-max-records" type="number" min="0" max="500" step="1" class="ctrl tabular-nums" value="${maxRecords}" />
              </div>
              <div class="form-field">
                <label for="ot-copies">عدد النسخ</label>
                <input id="ot-copies" type="number" min="1" max="10" step="1" class="ctrl tabular-nums" value="${copiesCount}" />
              </div>
            </div>

            <button type="button" class="btn btn-sm" id="ot-pick-names-btn" style="justify-content: space-between;">
              <span>تحديد الأسماء يدوياً</span>
              <span class="status-text status-info">${activeManualIds ? `${activeManualIds.length} من ${eligibleStudents.length}` : `الكل (${eligibleStudents.length})`}</span>
            </button>

            ${
              hasSubjectSelect
                ? `
              <div class="form-field">
                <label for="ot-subject">المادة الدراسية</label>
                <select id="ot-subject" class="ctrl">
                  ${s.subjects
                    .map(
                      (sub) =>
                        `<option value="${escapeHtml(sub.key)}" ${filterSubjectKey === sub.key ? 'selected' : ''}>${escapeHtml(sub.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
            `
                : ''
            }

            ${
              spec.id === 'end_year_secondary_card'
                ? `
              <div class="form-field">
                <label for="ot-track">المسار الثانوي</label>
                <select id="ot-track" class="ctrl">
                  <option value="science" ${secondaryTrack === 'science' ? 'selected' : ''}>المسار العلمي (فيزياء، كيمياء، أحياء)</option>
                  <option value="literary" ${secondaryTrack === 'literary' ? 'selected' : ''}>المسار الأدبي (تاريخ، جغرافيا، فلسفة)</option>
                </select>
              </div>
            `
                : ''
            }

            ${
              hasFooterToggle
                ? `
              <div class="form-field">
                <label for="ot-footer-mode">نمط التوقيعات</label>
                <select id="ot-footer-mode" class="ctrl">
                  <option value="mode1" ${footerMode === 'mode1' ? 'selected' : ''}>النمط 1: الكنترول | مدير المدرسة</option>
                  <option value="mode2" ${footerMode === 'mode2' ? 'selected' : ''}>النمط 2: رائد الصف | الكنترول | الوكيل | المدير</option>
                </select>
              </div>
            `
                : ''
            }

            ${
              isTimetable
                ? `
              <div class="form-grid">
                <div class="form-field">
                  <label for="ot-tt-mode">وضع الجدول</label>
                  <select id="ot-tt-mode" class="ctrl">
                    <option value="class" ${timetableMode === 'class' ? 'selected' : ''}>جدول الشعبة</option>
                    <option value="teacher" ${timetableMode === 'teacher' ? 'selected' : ''}>جدول المعلم</option>
                  </select>
                </div>
                ${
                  timetableMode === 'teacher'
                    ? `
                  <div class="form-field">
                    <label for="ot-teacher">المعلم</label>
                    <select id="ot-teacher" class="ctrl">
                      ${teachers
                        .map(
                          (t) =>
                            `<option value="${escapeHtml(t.id)}" ${selectedTeacherId === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                `
                    : ''
                }
              </div>
            `
                : ''
            }

            ${
              isAttendance
                ? `
              <div class="form-field">
                <label for="ot-month">شهر الحضور والغياب</label>
                <input id="ot-month" type="text" class="ctrl" value="${escapeHtml(filterMonthLabel)}" />
              </div>
            `
                : ''
            }
          </div>

          <!-- Column 2: Paper, Rows & Cards Density -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">الورق وعدد الأسطر والبطاقات</span>
              <span class="status-text status-info">${doc.pageCount} صفحة</span>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label for="ot-paper-size">حجم الورق</label>
                <select id="ot-paper-size" class="ctrl">
                  <option value="A4" ${eff.paperSize === 'A4' ? 'selected' : ''}>A4 قياسي</option>
                  <option value="A3" ${eff.paperSize === 'A3' ? 'selected' : ''}>A3 كبير</option>
                  <option value="A5" ${eff.paperSize === 'A5' ? 'selected' : ''}>A5 صغير</option>
                </select>
              </div>
              <div class="form-field">
                <label for="ot-orientation">اتجاه الورق</label>
                <select id="ot-orientation" class="ctrl">
                  <option value="portrait" ${eff.orientation === 'portrait' ? 'selected' : ''}>عمودي</option>
                  <option value="landscape" ${eff.orientation === 'landscape' ? 'selected' : ''}>أفقي</option>
                </select>
              </div>
            </div>

            ${
              isCardTemplate
                ? `
              <div class="form-grid">
                <div class="form-field">
                  <label for="ot-cards-per-page">عدد البطاقات في الصفحة</label>
                  <select id="ot-cards-per-page" class="ctrl tabular-nums">
                    ${[1, 2, 3, 4, 5, 6]
                      .map(
                        (n) =>
                          `<option value="${n}" ${eff.cardsPerPage === n ? 'selected' : ''}>${n} ${n === 1 ? 'بطاقة' : n === 2 ? 'بطاقتان' : 'بطاقات'} في الصفحة</option>`
                      )
                      .join('')}
                  </select>
                </div>
                <div class="form-field">
                  <label for="ot-card-columns">توزيع البطاقات</label>
                  <select id="ot-card-columns" class="ctrl">
                    <option value="1" ${eff.cardColumns === 1 ? 'selected' : ''}>عمود واحد (عمودي)</option>
                    <option value="2" ${eff.cardColumns === 2 ? 'selected' : ''}>عمودان متجاوران</option>
                  </select>
                </div>
              </div>
            `
                : ''
            }

            ${
              isPagedTableTemplate
                ? `
              <div class="form-field">
                <label for="ot-rows-per-page">
                  ${isDualColumnTemplate ? 'عدد الأسطر لكل عمود (× 2 عند العمودين)' : 'عدد الأسطر (الطلاب) في الصفحة'}
                </label>
                <div class="ot-rows-control">
                  <input
                    id="ot-rows-per-page"
                    type="number"
                    min="5"
                    max="80"
                    step="1"
                    class="ctrl tabular-nums ot-rows-input"
                    value="${eff.rowsPerPage}"
                  />
                  <div class="ot-preset-group" aria-label="اختصارات عدد الأسطر">
                    ${[10, 20, 25, 30]
                      .map(
                        (n) => `
                      <button
                        type="button"
                        class="ot-preset-btn ${eff.rowsPerPage === n ? 'active' : ''}"
                        data-ot-rows-preset="${n}"
                      >${n}</button>
                    `
                      )
                      .join('')}
                  </div>
                </div>
              </div>
            `
                : !isCardTemplate
                  ? `<div class="meta-line" style="padding-top:6px;"><span>${escapeHtml(spec.description)}</span></div>`
                  : ''
            }

            ${
              isDualColumnTemplate
                ? `
              <div class="form-field">
                <label for="ot-split-columns">توزيع أعمدة الكشف</label>
                <select id="ot-split-columns" class="ctrl">
                  <option value="2" ${eff.splitColumns === 2 ? 'selected' : ''}>عمودان متجاوران (توفير الورق)</option>
                  <option value="1" ${eff.splitColumns === 1 ? 'selected' : ''}>عمود واحد كامل</option>
                </select>
              </div>
            `
                : ''
            }
          </div>

          <!-- Column 3: Typography, Margins & Display Options -->
          <div class="ot-settings-col">
            <div class="ot-col-head">
              <span class="ot-col-title">التنسيق والخيارات</span>
              <button
                type="button"
                class="btn btn-sm"
                id="ot-reset-layout"
                ${customized ? '' : 'disabled'}
              >
                استعادة الافتراضي
              </button>
            </div>

            <div class="ot-metrics-3">
              <div class="form-field">
                <label for="ot-margin-mm">الهامش (مم)</label>
                <input id="ot-margin-mm" type="number" min="0" max="25" step="1" class="ctrl tabular-nums" value="${eff.marginMm}" />
              </div>
              <div class="form-field">
                <label for="ot-font-scale">حجم الخط (%)</label>
                <input id="ot-font-scale" type="number" min="70" max="130" step="5" class="ctrl tabular-nums" value="${eff.fontScalePct}" />
              </div>
              <div class="form-field">
                <label for="ot-row-padding">تباعد الأسطر</label>
                <input id="ot-row-padding" type="number" min="1" max="10" step="1" class="ctrl tabular-nums" value="${eff.rowPaddingPx}" />
              </div>
            </div>

            <div class="ot-toggles-grid">
              <label class="ot-toggle-label">
                <input type="checkbox" id="ot-exclude-iso" ${excludeIsolated ? 'checked' : ''} />
                <span>استبعاد المنقولين</span>
              </label>
              <label class="ot-toggle-label">
                <input type="checkbox" id="ot-show-seal" ${showSeal ? 'checked' : ''} />
                <span>الختم والتوقيعات</span>
              </label>
              ${
                isCardTemplate
                  ? `
                <label class="ot-toggle-label">
                  <input type="checkbox" id="ot-show-cut-lines" ${eff.showCutLines ? 'checked' : ''} />
                  <span>خطوط القص المنقطة</span>
                </label>
              `
                  : `
                <label class="ot-toggle-label">
                  <input type="checkbox" id="ot-repeat-header" ${eff.repeatHeaderOnPages ? 'checked' : ''} />
                  <span>تكرار الترويسة</span>
                </label>
              `
              }
              <label class="ot-toggle-label">
                <input type="checkbox" id="ot-show-page-nums" ${eff.showPageNumbers ? 'checked' : ''} />
                <span>ترقيم الصفحات</span>
              </label>
              ${
                hasSecretToggle
                  ? `
                <label class="ot-toggle-label">
                  <input type="checkbox" id="ot-show-secret" ${showSecret ? 'checked' : ''} />
                  <span>إظهار الأرقام السرية</span>
                </label>
              `
                  : ''
              }
            </div>
          </div>
        </div>

        <!-- Stage Toolbar (Zoom & Live Info) -->
        <div class="ot-stage-toolbar ys-no-print">
          <div class="meta-line">
            <span>المعاينة الحية من بيانات المنظومة</span>
            <span class="meta-sep">·</span>
            <span>${escapeHtml(spec.description)}</span>
          </div>
          <div class="segmented" role="group" aria-label="مستوى تكبير المعاينة">
            ${(
              [
                ['fit', 'ملاءمة'],
                ['0.75', '75%'],
                ['0.9', '90%'],
                ['1', '100%'],
                ['1.15', '115%'],
              ] as Array<[PreviewZoomMode, string]>
            )
              .map(
                ([val, lbl]) => `
              <button type="button" class="seg-btn ${previewZoom === val ? 'active' : ''}" data-ot-zoom="${val}">
                ${lbl}
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <!-- Full-Width Matte Studio Preview Canvas -->
        <style id="ot-preview-style">${doc.extraCss}</style>
        <div id="ot-preview-canvas" class="ot-stage-canvas">
          <div id="ot-stage-inner" class="ot-stage-inner">
            ${doc.bodyHtml}
          </div>
        </div>
      </section>
    </div>
  `;

  // Tag wide sheets so they stay intact without table spillover
  if (wideClass) {
    host.querySelectorAll('.ot-stage-canvas .ot-page').forEach((el) => el.classList.add(wideClass));
  }

  // Fit preview gracefully on next animation frame
  window.requestAnimationFrame(() => applyPreviewScale());

  // More dropdown cleanup & toggle
  if (activeMenuCleanup) {
    activeMenuCleanup();
    activeMenuCleanup = null;
  }
  const moreBtn = document.getElementById('ot-more-btn');
  const moreMenu = document.getElementById('ot-more-menu');
  const closeMoreMenu = () => {
    moreMenu?.classList.remove('open');
    moreBtn?.setAttribute('aria-expanded', 'false');
  };
  moreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = !moreMenu?.classList.contains('open');
    moreMenu?.classList.toggle('open', willOpen);
    moreBtn.setAttribute('aria-expanded', String(willOpen));
  });
  const onDocClick = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (!moreMenu?.contains(target) && !moreBtn?.contains(target)) {
      closeMoreMenu();
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeMoreMenu();
  };
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKeyDown);
  const unregister = registerViewCleanup(() => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKeyDown);
  });
  activeMenuCleanup = () => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKeyDown);
    unregister();
  };

  // Wire group & template dropdowns
  document.getElementById('ot-group-select')?.addEventListener('change', (e) => {
    activeGroup = (e.target as HTMLSelectElement).value as OfficialTemplateGroup;
    const first = OFFICIAL_TEMPLATE_SPECS.find((t) => t.group === activeGroup);
    if (first) selectedOfficialId = first.id;
    renderOfficialTemplatesWorkspace(host);
  });

  document.getElementById('ot-tpl-select')?.addEventListener('change', (e) => {
    selectedOfficialId = (e.target as HTMLSelectElement).value as OfficialTemplateId;
    renderOfficialTemplatesWorkspace(host);
  });

  // Wire collapse/expand settings drawer
  document.getElementById('ot-toggle-settings')?.addEventListener('click', () => {
    settingsOpen = !settingsOpen;
    renderOfficialTemplatesWorkspace(host);
  });

  // Wire preview zoom buttons (instant, no full re-render)
  host.querySelectorAll<HTMLButtonElement>('[data-ot-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      previewZoom = btn.dataset.otZoom as PreviewZoomMode;
      host.querySelectorAll<HTMLButtonElement>('[data-ot-zoom]').forEach((b) => {
        b.classList.toggle('active', b.dataset.otZoom === previewZoom);
      });
      applyPreviewScale();
    });
  });

  // Wire data filter controls
  document.getElementById('ot-class')?.addEventListener('change', (e) => {
    filterClassCode = (e.target as HTMLSelectElement).value;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-shift')?.addEventListener('change', (e) => {
    filterShiftLabel = (e.target as HTMLSelectElement).value;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-term')?.addEventListener('change', (e) => {
    filterTermLabel = (e.target as HTMLSelectElement).value;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-subject')?.addEventListener('change', (e) => {
    filterSubjectKey = (e.target as HTMLSelectElement).value;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-track')?.addEventListener('change', (e) => {
    secondaryTrack = (e.target as HTMLSelectElement).value as 'science' | 'literary';
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-footer-mode')?.addEventListener('change', (e) => {
    footerMode = (e.target as HTMLSelectElement).value as 'mode1' | 'mode2';
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-tt-mode')?.addEventListener('change', (e) => {
    timetableMode = (e.target as HTMLSelectElement).value as 'class' | 'teacher';
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-teacher')?.addEventListener('change', (e) => {
    selectedTeacherId = (e.target as HTMLSelectElement).value;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-month')?.addEventListener('change', (e) => {
    filterMonthLabel = (e.target as HTMLInputElement).value.trim() || formatArabicMonthLabel(s.selectedAttendanceDate);
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-exclude-iso')?.addEventListener('change', (e) => {
    excludeIsolated = (e.target as HTMLInputElement).checked;
    manualSelectedIds = null;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-sort-by')?.addEventListener('change', (e) => {
    sortBy = (e.target as HTMLSelectElement).value as typeof sortBy;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-max-records')?.addEventListener('change', (e) => {
    const val = Math.max(0, Math.floor(Number((e.target as HTMLInputElement).value) || 0));
    maxRecords = val;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-copies')?.addEventListener('change', (e) => {
    copiesCount = Math.max(1, Math.min(10, Math.floor(Number((e.target as HTMLInputElement).value) || 1)));
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-pick-names-btn')?.addEventListener('click', () => {
    const workingSet = new Set<string>(
      activeManualIds ?? eligibleStudents.map((st) => st.id)
    );
    const renderRows = (q = '') => {
      const term = q.trim().toLowerCase();
      const filtered = eligibleStudents.filter(
        (st) =>
          !term ||
          st.name.toLowerCase().includes(term) ||
          st.grade.toLowerCase().includes(term) ||
          String(st.seat || '').includes(term)
      );
      if (filtered.length === 0) {
        return `<div style="padding:18px; text-align:center; color:var(--text-muted); font-size:var(--text-xs);">لا توجد أسماء مطابقة</div>`;
      }
      return filtered
        .map(
          (st) => `
        <label class="name-picker-row">
          <div style="display:flex; align-items:center; gap:10px; min-width:0;">
            <input type="checkbox" data-ot-pick-id="${escapeHtml(st.id)}" ${workingSet.has(st.id) ? 'checked' : ''} />
            <div style="min-width:0;">
              <strong style="font-size:var(--text-sm); display:block;">${escapeHtml(st.name)}</strong>
              <span class="meta-line">${escapeHtml(st.grade)}${st.seat ? ` · جلوس: ${escapeHtml(String(st.seat))}` : ''}</span>
            </div>
          </div>
          <span class="meta-line">${escapeHtml(st.gender)}</span>
        </label>
      `
        )
        .join('');
    };

    openModal(
      'تحديد الأسماء المطلوب طباعتها يدوياً',
      `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <input id="ot-pick-search" class="ctrl" type="search" placeholder="ابحث بالاسم أو الصف أو رقم الجلوس..." />
          <div class="name-picker-toolbar">
            <div class="name-picker-quick">
              <button type="button" class="btn btn-sm" id="ot-pick-all">تحديد الكل</button>
              <button type="button" class="btn btn-sm" id="ot-pick-none">مسح التحديد</button>
              <button type="button" class="btn btn-sm" id="ot-pick-top5">أول 5</button>
              <button type="button" class="btn btn-sm" id="ot-pick-top10">أول 10</button>
            </div>
            <span class="status-text status-info" id="ot-pick-count">المختار: ${workingSet.size} / ${eligibleStudents.length}</span>
          </div>
          <div class="name-picker-list" id="ot-pick-list">${renderRows()}</div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding-top:4px;">
            <button type="button" class="btn btn-sm" id="ot-pick-reset-all">إظهار الجميع (بدون فلترة)</button>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn" id="ot-pick-cancel">إلغاء</button>
              <button type="button" class="btn btn-primary" id="ot-pick-apply">اعتماد الأسماء المحددة</button>
            </div>
          </div>
        </div>
      `
    );

    const listEl = document.getElementById('ot-pick-list') as HTMLElement | null;
    const countEl = document.getElementById('ot-pick-count') as HTMLElement | null;
    const searchEl = document.getElementById('ot-pick-search') as HTMLInputElement | null;

    const syncList = () => {
      if (listEl) listEl.innerHTML = renderRows(searchEl?.value || '');
      if (countEl) countEl.textContent = `المختار: ${workingSet.size} / ${eligibleStudents.length}`;
      listEl?.querySelectorAll<HTMLInputElement>('[data-ot-pick-id]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const id = cb.dataset.otPickId!;
          if (cb.checked) workingSet.add(id);
          else workingSet.delete(id);
          if (countEl) countEl.textContent = `المختار: ${workingSet.size} / ${eligibleStudents.length}`;
        });
      });
    };

    syncList();
    searchEl?.addEventListener('input', syncList);
    document.getElementById('ot-pick-all')?.addEventListener('click', () => {
      eligibleStudents.forEach((st) => workingSet.add(st.id));
      syncList();
    });
    document.getElementById('ot-pick-none')?.addEventListener('click', () => {
      workingSet.clear();
      syncList();
    });
    document.getElementById('ot-pick-top5')?.addEventListener('click', () => {
      workingSet.clear();
      eligibleStudents.slice(0, 5).forEach((st) => workingSet.add(st.id));
      syncList();
    });
    document.getElementById('ot-pick-top10')?.addEventListener('click', () => {
      workingSet.clear();
      eligibleStudents.slice(0, 10).forEach((st) => workingSet.add(st.id));
      syncList();
    });
    document.getElementById('ot-pick-reset-all')?.addEventListener('click', () => {
      manualSelectedIds = null;
      closeModal();
      renderOfficialTemplatesWorkspace(host);
    });
    document.getElementById('ot-pick-cancel')?.addEventListener('click', closeModal);
    document.getElementById('ot-pick-apply')?.addEventListener('click', () => {
      manualSelectedIds = eligibleStudents.filter((st) => workingSet.has(st.id)).map((st) => st.id);
      closeModal();
      renderOfficialTemplatesWorkspace(host);
      showToast(`تم تحديد ${manualSelectedIds.length} اسم للطباعة`);
    });
  });
  document.getElementById('ot-show-secret')?.addEventListener('change', (e) => {
    showSecret = (e.target as HTMLInputElement).checked;
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-show-seal')?.addEventListener('change', (e) => {
    showSeal = (e.target as HTMLInputElement).checked;
    renderOfficialTemplatesWorkspace(host);
  });

  // Wire full print layout controls (persisted per template)
  document.getElementById('ot-paper-size')?.addEventListener('change', (e) => {
    updateTemplatePrefs(selectedOfficialId, {
      paperSizeOverride: (e.target as HTMLSelectElement).value as PrintPaperSize,
    });
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-orientation')?.addEventListener('change', (e) => {
    updateTemplatePrefs(selectedOfficialId, {
      orientationOverride: (e.target as HTMLSelectElement).value as PrintOrientation,
    });
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-cards-per-page')?.addEventListener('change', (e) => {
    const val = Number((e.target as HTMLSelectElement).value);
    if (Number.isFinite(val)) {
      updateTemplatePrefs(selectedOfficialId, { cardsPerPage: val });
      renderOfficialTemplatesWorkspace(host);
    }
  });
  document.getElementById('ot-card-columns')?.addEventListener('change', (e) => {
    const val = Number((e.target as HTMLSelectElement).value) === 2 ? 2 : 1;
    updateTemplatePrefs(selectedOfficialId, { cardColumns: val });
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-show-cut-lines')?.addEventListener('change', (e) => {
    updateTemplatePrefs(selectedOfficialId, { showCutLines: (e.target as HTMLInputElement).checked });
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-rows-per-page')?.addEventListener('change', (e) => {
    const raw = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(raw)) {
      updateTemplatePrefs(selectedOfficialId, { rowsPerPage: raw });
      renderOfficialTemplatesWorkspace(host);
    }
  });
  host.querySelectorAll<HTMLButtonElement>('[data-ot-rows-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.otRowsPreset);
      if (Number.isFinite(val)) {
        updateTemplatePrefs(selectedOfficialId, { rowsPerPage: val });
        renderOfficialTemplatesWorkspace(host);
      }
    });
  });
  document.getElementById('ot-split-columns')?.addEventListener('change', (e) => {
    const val = Number((e.target as HTMLSelectElement).value) === 1 ? 1 : 2;
    updateTemplatePrefs(selectedOfficialId, { splitColumns: val });
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-margin-mm')?.addEventListener('change', (e) => {
    const raw = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(raw)) {
      updateTemplatePrefs(selectedOfficialId, { marginMm: raw });
      renderOfficialTemplatesWorkspace(host);
    }
  });
  document.getElementById('ot-font-scale')?.addEventListener('change', (e) => {
    const raw = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(raw)) {
      updateTemplatePrefs(selectedOfficialId, { fontScalePct: raw });
      renderOfficialTemplatesWorkspace(host);
    }
  });
  document.getElementById('ot-row-padding')?.addEventListener('change', (e) => {
    const raw = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(raw)) {
      updateTemplatePrefs(selectedOfficialId, { rowPaddingPx: raw });
      renderOfficialTemplatesWorkspace(host);
    }
  });
  document.getElementById('ot-repeat-header')?.addEventListener('change', (e) => {
    updateTemplatePrefs(selectedOfficialId, { repeatHeaderOnPages: (e.target as HTMLInputElement).checked });
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-show-page-nums')?.addEventListener('change', (e) => {
    updateTemplatePrefs(selectedOfficialId, { showPageNumbers: (e.target as HTMLInputElement).checked });
    renderOfficialTemplatesWorkspace(host);
  });
  document.getElementById('ot-reset-layout')?.addEventListener('click', () => {
    resetTemplatePrefs(selectedOfficialId);
    renderOfficialTemplatesWorkspace(host);
    showToast(`تمت استعادة الإعدادات الافتراضية لقالب "${spec.shortTitle}"`);
  });

  // Real Print / PDF (with exact copies expansion)
  document.getElementById('ot-print-btn')?.addEventListener('click', () => {
    if (activeManualIds && activeManualIds.length === 0) {
      showToast('اختر اسماً واحداً على الأقل للطباعة.');
      return;
    }
    const expandedBody =
      copiesCount > 1
        ? Array.from({ length: copiesCount }, () => doc.bodyHtml).join('<div class="ot-page-break"></div>')
        : doc.bodyHtml;
    const printed = printHtmlDocument({
      title: doc.title,
      bodyHtml: expandedBody,
      paperSize: doc.paperSize,
      orientation: doc.orientation,
      marginMm: doc.marginMm,
      extraCss: `${doc.extraCss}\n.ot-page-break { page-break-after: always; break-after: page; }`,
    });
    store.update((draft) => {
      draft.reportHistory.unshift({
        name: doc.title,
        scope: `${filterClassCode === 'all' ? 'جميع الصفوف' : filterClassCode} · ${doc.recordCount} اسم${copiesCount > 1 ? ` × ${copiesCount} نسخ` : ''} · PDF`,
        security: hasSecretToggle && showSecret ? 'سري للكنترول' : 'رسمي معتمد',
        date: new Date().toLocaleDateString('ar-YE-u-nu-latn'),
        templateId: 'o18_studio',
        format: 'pdf',
      });
      store.addAudit(
        hasSecretToggle && showSecret,
        'طباعة قالب رسمي معتمد',
        doc.title,
        '—',
        `${totalPrintSheets} صفحة (${doc.recordCount} اسم × ${copiesCount} · ${doc.paperSize} ${orientLabel} · ${densityLabel})`,
        'مركز القوالب الرسمية الـ 18'
      );
    });
    showToast(
      printed
        ? `تم تجهيز "${doc.title}" وفتح نافذة الطباعة (${totalPrintSheets} صفحة)`
        : 'تعذر فتح نافذة الطباعة — استخدم زر «تحميل PDF»'
    );
  });

  // Direct binary PDF download (honors copiesCount)
  document.getElementById('ot-pdf-btn')?.addEventListener('click', async (e) => {
    if (activeManualIds && activeManualIds.length === 0) {
      showToast('اختر اسماً واحداً على الأقل أولاً.');
      return;
    }
    const btn = e.currentTarget as HTMLButtonElement;
    const prev = btn.textContent || 'تحميل PDF';
    btn.disabled = true;
    btn.textContent = 'جاري تجهيز PDF...';
    const expandedBody =
      copiesCount > 1
        ? Array.from({ length: copiesCount }, () => doc.bodyHtml).join('<div class="ot-page-break"></div>')
        : doc.bodyHtml;
    try {
      const ok = await downloadPdfDocument(`${spec.id}.pdf`, {
        title: doc.title,
        bodyHtml: expandedBody,
        paperSize: doc.paperSize,
        orientation: doc.orientation,
        marginMm: doc.marginMm,
        extraCss: `${doc.extraCss}\n.ot-page-break { page-break-after: always; break-after: page; }`,
      });
      if (ok) {
        const isSensitive = hasSecretToggle && showSecret;
        store.update((draft) => {
          draft.reportHistory.unshift({
            name: `${doc.title} (PDF)`,
            scope: `${doc.recordCount} اسم${copiesCount > 1 ? ` × ${copiesCount} نسخ` : ''} · PDF مباشر`,
            security: isSensitive ? 'سري للكنترول' : 'رسمي معتمد',
            date: new Date().toLocaleDateString('ar-YE-u-nu-latn'),
            templateId: 'o18_studio',
            format: 'pdf',
          });
          if (isSensitive) {
            store.addAudit(true, 'تحميل PDF قالب رسمي حساس', doc.title, '—', `${totalPrintSheets} صفحة`, 'مركز القوالب الرسمية الـ 18');
          }
        });
        showToast(`تم تنزيل ملف PDF لقالب "${spec.shortTitle}" بنجاح`);
      } else {
        showToast('تعذر توليد ملف PDF — يمكنك تنزيل نسخة HTML.');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  // Real CSV Export
  document.getElementById('ot-csv-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    downloadCsvExcel(`${spec.id}.csv`, doc.csvHeaders, doc.csvRows);
    const isSensitive = hasSecretToggle && showSecret;
    store.update((draft) => {
      draft.reportHistory.unshift({
        name: `${doc.title} (CSV)`,
        scope: `${doc.csvRows.length} سجل · UTF-8 BOM`,
        security: isSensitive ? 'سري للكنترول' : 'تبادل رسمي',
        date: new Date().toLocaleDateString('ar-YE-u-nu-latn'),
        templateId: 'o18_studio',
        format: 'csv',
      });
      if (isSensitive) {
        store.addAudit(
          true,
          'تصدير CSV قالب رسمي حساس',
          doc.title,
          '—',
          `${doc.csvRows.length} سجل`,
          'مركز القوالب الرسمية الـ 18'
        );
      }
    });
    showToast(`تم تصدير ملف Excel (${doc.csvRows.length} سجل) لقالب "${spec.shortTitle}"`);
  });

  // Real Standalone HTML Download (honors copiesCount)
  document.getElementById('ot-html-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    const expandedBody =
      copiesCount > 1
        ? Array.from({ length: copiesCount }, () => doc.bodyHtml).join('<div class="ot-page-break"></div>')
        : doc.bodyHtml;
    downloadStandaloneHtml(`${spec.id}.html`, {
      title: doc.title,
      bodyHtml: expandedBody,
      paperSize: doc.paperSize,
      orientation: doc.orientation,
      marginMm: doc.marginMm,
      extraCss: `${doc.extraCss}\n.ot-page-break { page-break-after: always; break-after: page; }`,
    });
    const isSensitive = hasSecretToggle && showSecret;
    store.update((draft) => {
      draft.reportHistory.unshift({
        name: `${doc.title} (HTML)`,
        scope: `${doc.recordCount} اسم${copiesCount > 1 ? ` × ${copiesCount} نسخ` : ''} · HTML`,
        security: isSensitive ? 'سري للكنترول' : 'تبادل رسمي',
        date: new Date().toLocaleDateString('ar-YE-u-nu-latn'),
        templateId: 'o18_studio',
        format: 'html',
      });
      if (isSensitive) {
        store.addAudit(
          true,
          'تنزيل HTML قالب رسمي حساس',
          doc.title,
          '—',
          `${totalPrintSheets} صفحة`,
          'مركز القوالب الرسمية الـ 18'
        );
      }
    });
    showToast(`تم تنزيل نسخة HTML مستقلة لقالب "${spec.shortTitle}"`);
  });
}
