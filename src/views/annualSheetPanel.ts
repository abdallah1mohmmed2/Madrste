import {
  ALL_13_SUBJECT_POOL,
  buildLiveDatasetFromStore,
  buildStandaloneAnnualHtmlDocument,
  buildAnnualSheetStyles,
  createMock25x10Dataset,
  getDefaultAnnualConfig,
  renderAnnualSheetsHtml,
  type AnnualPaperMode,
  type AnnualSheetConfig,
  type AnnualSubjectConfig,
} from '../core/annualSheetLogic';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { downloadPdfDocument, printHtmlDocument, triggerBlobDownload } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import { registerViewCleanup } from '../core/viewLifecycle';

type DataSourceMode = 'live_store' | 'mock_25x10';

let dataSourceMode: DataSourceMode = 'live_store';
let mockSubjectCount = 10;
let liveClassCode = '';
let previewScaleMode: 'fit' | 'actual' = 'fit';

let sheetConfig: AnnualSheetConfig = getDefaultAnnualConfig();
let subjectIncludeOverrides: Record<string, boolean> = {};

let activeAnnualPrintCleanup: (() => void) | null = null;
let activeAnnualPrintTimer: number | null = null;
let activeAnnualFallbackTimer: number | null = null;
let unregisterAnnualCleanup: (() => void) | null = null;

function disposeAnnualPrintResources() {
  if (activeAnnualPrintTimer !== null) {
    window.clearTimeout(activeAnnualPrintTimer);
    activeAnnualPrintTimer = null;
  }
  if (activeAnnualFallbackTimer !== null) {
    window.clearTimeout(activeAnnualFallbackTimer);
    activeAnnualFallbackTimer = null;
  }
  if (activeAnnualPrintCleanup) {
    activeAnnualPrintCleanup();
    activeAnnualPrintCleanup = null;
  }
  const staleStyle = document.getElementById('ys-dynamic-print-style');
  if (staleStyle) staleStyle.remove();
  unregisterAnnualCleanup = null;
}

function ensureDynamicStyleTag(cssText: string) {
  let styleEl = document.getElementById('ys-dynamic-print-style') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'ys-dynamic-print-style';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = cssText;
}

function getActiveDataset(): {
  subjects: AnnualSubjectConfig[];
  students: ReturnType<typeof createMock25x10Dataset>['students'];
  effectiveConfig: AnnualSheetConfig;
} {
  const s = store.state;
  if (dataSourceMode === 'mock_25x10') {
    const mock = createMock25x10Dataset(mockSubjectCount);
    const subjects = mock.subjects.map((sub) => ({
      ...sub,
      includeInTotal:
        subjectIncludeOverrides[sub.key] !== undefined
          ? subjectIncludeOverrides[sub.key]
          : sub.includeInTotal,
    }));
    return {
      subjects,
      students: mock.students,
      effectiveConfig: sheetConfig,
    };
  }

  if (!liveClassCode || !s.classes.some((c) => c.code === liveClassCode)) {
    liveClassCode = s.classes[0]?.code || '';
  }

  const live = buildLiveDatasetFromStore({
    students: s.students,
    subjects: s.subjects,
    gradeClasses: s.classes,
    selectedClassCode: liveClassCode,
    getCourseworkTotal: (id) => store.getStudentCourseworkTotal(id),
    getFinalScore: (id) => {
      const row = s.controlRows.find((r) => r.studentId === id);
      return row ? row.entry1 : null;
    },
    gradebookRows: s.gradebookRows,
    academicYearLabel: s.schoolCalendar.academicYearLabel,
  });

  const subjects = live.subjects.map((sub) => ({
    ...sub,
    includeInTotal:
      subjectIncludeOverrides[sub.key] !== undefined
        ? subjectIncludeOverrides[sub.key]
        : sub.includeInTotal,
  }));

  const directorStaff = s.staff.find((u) => u.active && u.role.includes('مدير'));

  return {
    subjects,
    students: live.students,
    effectiveConfig: {
      ...sheetConfig,
      schoolName: s.letterhead.school || sheetConfig.schoolName,
      directorName: directorStaff?.name || sheetConfig.directorName,
      gregorianYear: s.schoolCalendar.academicYearLabel || sheetConfig.gregorianYear,
      gradeNum: live.gradeNum,
      gradeLabel: live.gradeLabel,
      stageName: live.stageName,
      sectionLetter: live.sectionLetter,
    },
  };
}

export function renderAnnualSheetWorkspace(
  container: HTMLElement,
  onAfterPrint?: (summary: string) => void
) {
  if (!unregisterAnnualCleanup) {
    unregisterAnnualCleanup = registerViewCleanup(disposeAnnualPrintResources);
  }
  const s = store.state;
  const { subjects, students, effectiveConfig } = getActiveDataset();
  const rendered = renderAnnualSheetsHtml(effectiveConfig, subjects, students, 20);
  const sheetStyles = buildAnnualSheetStyles(rendered.density);
  ensureDynamicStyleTag(sheetStyles);

  const logoLabels: Array<{ slot: 'right' | 'center' | 'left'; label: string }> = [
    { slot: 'right', label: 'شعار اليمين' },
    { slot: 'center', label: 'شعار الوسط' },
    { slot: 'left', label: 'شعار اليسار' },
  ];

  container.innerHTML = `
    <section class="surface-card ys-no-print">
      <div class="section-head">
        <div>
          <h2 class="section-title">قالب كشف رصد درجات أعمال السنة لاختبارات النقل المدرسية (المعتمد)</h2>
          <div class="meta-line">
            <span>${escapeHtml(rendered.density.modeLabel)}</span>
            <span class="meta-sep">·</span>
            <span class="tabular-nums">${students.length} طالباً · ${rendered.pages.length} صفحات (20 طالب/صفحة)</span>
            <span class="meta-sep">·</span>
            <span class="tabular-nums">المجموع الكلي: من ${rendered.maxTotal}</span>
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="ys-edit-meta-btn">تعديل الترويسة والتعهد والتوقيعات</button>
          <button type="button" class="btn btn-sm btn-success" id="ys-download-html-btn">تنزيل HTML مستقل</button>
          <button type="button" class="btn btn-sm" id="ys-download-pdf-btn">تحميل PDF مباشر</button>
          <button type="button" class="btn btn-sm btn-primary" id="ys-print-btn">${icon('print', 15)}<span>طباعة رسمية (${rendered.density.paperSize})</span></button>
        </div>
      </div>

      <!-- Quick Control Panel Before Print -->
      <div class="form-grid" style="grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));">
        <div class="form-field">
          <label for="ys-source-mode">مصدر البيانات</label>
          <select id="ys-source-mode" class="ctrl">
            <option value="live_store" ${dataSourceMode === 'live_store' ? 'selected' : ''}>بيانات المدرسة الحية (${s.students.length} طلاب)</option>
            <option value="mock_25x10" ${dataSourceMode === 'mock_25x10' ? 'selected' : ''}>بيانات اختبارية شاملة (25 طالباً للمحاكاة)</option>
          </select>
        </div>

        ${
          dataSourceMode === 'mock_25x10'
            ? `
          <div class="form-field">
            <label for="ys-mock-sub-count">عدد المواد (اختبار التحجيم 5–13)</label>
            <select id="ys-mock-sub-count" class="ctrl">
              ${[5, 6, 7, 8, 9, 10, 11, 12, 13]
                .map(
                  (cnt) => `
                <option value="${cnt}" ${mockSubjectCount === cnt ? 'selected' : ''}>
                  ${cnt} مواد ${cnt <= 8 ? '(A4 8.5pt)' : cnt <= 10 ? '(A4 مضغوط 7pt)' : '(A3 تلقائي)'}
                </option>
              `
                )
                .join('')}
            </select>
          </div>
        `
            : `
          <div class="form-field">
            <label for="ys-live-class">الصف والشعبة (من النظام)</label>
            <select id="ys-live-class" class="ctrl">
              ${s.classes
                .map(
                  (cls) =>
                    `<option value="${escapeHtml(cls.code)}" ${liveClassCode === cls.code ? 'selected' : ''}>${escapeHtml(cls.label)}</option>`
                )
                .join('')}
            </select>
          </div>
        `
        }

        <div class="form-field">
          <label for="ys-paper-mode">مقاس الورق (أفقي)</label>
          <select id="ys-paper-mode" class="ctrl">
            <option value="auto" ${sheetConfig.paperMode === 'auto' ? 'selected' : ''}>تلقائي حسب عدد المواد (${rendered.density.paperSize})</option>
            <option value="A4" ${sheetConfig.paperMode === 'A4' ? 'selected' : ''}>A4 أفقي (297 × 210 ملم)</option>
            <option value="A3" ${sheetConfig.paperMode === 'A3' ? 'selected' : ''}>A3 أفقي (420 × 297 ملم)</option>
          </select>
        </div>

        <div class="form-field">
          <label for="ys-preview-scale">وضع عرض المعاينة</label>
          <select id="ys-preview-scale" class="ctrl">
            <option value="fit" ${previewScaleMode === 'fit' ? 'selected' : ''}>ملاءمة عرض الشاشة</option>
            <option value="actual" ${previewScaleMode === 'actual' ? 'selected' : ''}>الحجم الطباعي الفعلي (1:1)</option>
          </select>
        </div>
      </div>

      <!-- Column Visibility & Group Toggles -->
      <div class="toolbar" style="padding: 8px 12px; background: var(--surface-subtle); border-radius: var(--radius-md); border: 1px solid var(--border-hairline);">
        <div class="toolbar-group" style="font-size: var(--text-xs); font-weight: 700;">
          <label style="display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
            <input type="checkbox" id="ys-tg-prevcerts" ${sheetConfig.showPrevCerts ? 'checked' : ''} />
            إظهار أعمدة الشهادات السابقة (8 أعمدة)
          </label>
          <label style="display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
            <input type="checkbox" id="ys-tg-notes" ${sheetConfig.showNotes ? 'checked' : ''} />
            إظهار عمود الملاحظات
          </label>
          <label style="display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
            <input type="checkbox" id="ys-tg-groups" ${sheetConfig.showGroupDividers ? 'checked' : ''} />
            فواصل المجموعات (ذكور/إناث · ناجح/راسب)
          </label>
        </div>
      </div>

      <!-- Flexible 3-Logo Slots & Subject Total-Inclusion Bar -->
      <div class="bento-equal-2">
        <div style="border: 1px solid var(--border-hairline); border-radius: var(--radius-md); padding: 10px 12px; background: var(--surface-subtle); display: flex; flex-direction: column; gap: 8px;">
          <strong style="font-size: var(--text-xs); color: var(--text-muted);">إدارة الشعارات الثلاثة (تغيير / إزالة نهائية)</strong>
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px;">
            ${logoLabels
              .map(({ slot, label }) => {
                const slotData = sheetConfig.logos[slot];
                return `
                <div style="border: 1px solid var(--border-hairline); border-radius: 8px; padding: 7px; background: var(--surface); display: flex; flex-direction: column; gap: 5px; font-size: var(--text-xs);">
                  <label style="display: flex; align-items: center; justify-content: space-between; font-weight: 700; cursor: pointer;">
                    <span>${label}</span>
                    <input type="checkbox" data-logo-toggle="${slot}" ${slotData.enabled ? 'checked' : ''} />
                  </label>
                  <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                    <label class="btn btn-sm" style="min-height: 26px; padding: 2px 7px; flex: 1; font-size: 0.7rem;">
                      رفع صورة
                      <input type="file" accept="image/*" data-logo-upload="${slot}" style="display: none;" />
                    </label>
                    ${
                      slotData.customDataUrl
                        ? `<button type="button" class="btn btn-sm btn-danger" style="min-height: 26px; padding: 2px 7px; font-size: 0.7rem;" data-logo-reset="${slot}">افتراضي</button>`
                        : ''
                    }
                  </div>
                </div>
              `;
              })
              .join('')}
          </div>
        </div>

        <div style="border: 1px solid var(--border-hairline); border-radius: var(--radius-md); padding: 10px 12px; background: var(--surface-subtle); display: flex; flex-direction: column; gap: 8px;">
          <strong style="font-size: var(--text-xs); color: var(--text-muted);">المواد الداخلة في المجموع الكلي (${rendered.maxTotal} من ${subjects.length * 100})</strong>
          <div style="display: flex; flex-wrap: wrap; gap: 6px;">
            ${subjects
              .map(
                (sub) => `
              <label style="display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 6px; border: 1px solid ${sub.includeInTotal ? 'var(--border-hairline)' : 'rgba(217,119,6,0.4)'}; background: ${sub.includeInTotal ? 'var(--surface)' : 'var(--warning-soft)'}; font-size: 0.72rem; font-weight: 700; cursor: pointer;">
                <input type="checkbox" data-sub-include="${escapeHtml(sub.key)}" ${sub.includeInTotal ? 'checked' : ''} />
                <span>${escapeHtml(sub.name)}${sub.includeInTotal ? '' : ' (مستثناة)'}</span>
              </label>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    </section>

    <!-- Multi-page Print Preview Stage -->
    <section
      class="ys-preview-stage"
      style="
        background: #cbd5e1;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-lg);
        padding: 16px;
        overflow-x: auto;
        ${previewScaleMode === 'fit' ? `zoom: ${rendered.density.paperSize === 'A3' ? '0.68' : '0.94'};` : ''}
      "
    >
      ${rendered.html}
    </section>
  `;

  document.getElementById('ys-source-mode')?.addEventListener('change', (e) => {
    dataSourceMode = (e.target as HTMLSelectElement).value as DataSourceMode;
    renderAnnualSheetWorkspace(container, onAfterPrint);
  });

  document.getElementById('ys-mock-sub-count')?.addEventListener('change', (e) => {
    mockSubjectCount = Number((e.target as HTMLSelectElement).value) || 10;
    renderAnnualSheetWorkspace(container, onAfterPrint);
  });

  document.getElementById('ys-live-class')?.addEventListener('change', (e) => {
    liveClassCode = (e.target as HTMLSelectElement).value;
    renderAnnualSheetWorkspace(container, onAfterPrint);
  });

  document.getElementById('ys-paper-mode')?.addEventListener('change', (e) => {
    sheetConfig.paperMode = (e.target as HTMLSelectElement).value as AnnualPaperMode;
    renderAnnualSheetWorkspace(container, onAfterPrint);
  });

  document.getElementById('ys-preview-scale')?.addEventListener('change', (e) => {
    previewScaleMode = (e.target as HTMLSelectElement).value as 'fit' | 'actual';
    renderAnnualSheetWorkspace(container, onAfterPrint);
  });

  document.getElementById('ys-tg-prevcerts')?.addEventListener('change', (e) => {
    sheetConfig.showPrevCerts = (e.target as HTMLInputElement).checked;
    renderAnnualSheetWorkspace(container, onAfterPrint);
  });

  document.getElementById('ys-tg-notes')?.addEventListener('change', (e) => {
    sheetConfig.showNotes = (e.target as HTMLInputElement).checked;
    renderAnnualSheetWorkspace(container, onAfterPrint);
  });

  document.getElementById('ys-tg-groups')?.addEventListener('change', (e) => {
    sheetConfig.showGroupDividers = (e.target as HTMLInputElement).checked;
    renderAnnualSheetWorkspace(container, onAfterPrint);
  });

  container.querySelectorAll<HTMLInputElement>('[data-logo-toggle]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const slot = chk.dataset.logoToggle as 'right' | 'center' | 'left';
      sheetConfig.logos[slot].enabled = chk.checked;
      renderAnnualSheetWorkspace(container, onAfterPrint);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-logo-upload]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const slot = inp.dataset.logoUpload as 'right' | 'center' | 'left';
      const file = inp.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (!container.isConnected) return;
        if (typeof reader.result === 'string') {
          sheetConfig.logos[slot].customDataUrl = reader.result;
          sheetConfig.logos[slot].enabled = true;
          renderAnnualSheetWorkspace(container, onAfterPrint);
          showToast('تم تحديث الشعار في الترويسة بنجاح');
        }
      };
      reader.readAsDataURL(file);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-logo-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slot = btn.dataset.logoReset as 'right' | 'center' | 'left';
      sheetConfig.logos[slot].customDataUrl = null;
      sheetConfig.logos[slot].enabled = true;
      renderAnnualSheetWorkspace(container, onAfterPrint);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-sub-include]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const key = chk.dataset.subInclude!;
      subjectIncludeOverrides[key] = chk.checked;
      renderAnnualSheetWorkspace(container, onAfterPrint);
    });
  });

  document.getElementById('ys-edit-meta-btn')?.addEventListener('click', () => {
    openEditAnnualMetaModal(() => renderAnnualSheetWorkspace(container, onAfterPrint));
  });

  document.getElementById('ys-download-html-btn')?.addEventListener('click', () => {
    const { subjects: curSubs, students: curStuds, effectiveConfig: curCfg } = getActiveDataset();
    const fullDoc = buildStandaloneAnnualHtmlDocument(curCfg, curSubs, curStuds);
    triggerBlobDownload(
      `kashf-rasd-${curCfg.gradeNum}-${curCfg.sectionLetter}.html`,
      new Blob(['\ufeff', fullDoc], { type: 'text/html;charset=utf-8' })
    );
    showToast('تم تنزيل ملف HTML المستقل الجاهز للطباعة');
    onAfterPrint?.(`تصدير HTML مستقل (${rendered.density.paperSize} · ${rendered.pages.length} صفحات)`);
  });

  document.getElementById('ys-download-pdf-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const prev = btn.textContent || 'تحميل PDF مباشر';
    btn.disabled = true;
    btn.textContent = 'جاري تجهيز PDF...';
    try {
      const { subjects: curSubs, students: curStuds, effectiveConfig: curCfg } = getActiveDataset();
      const curRendered = renderAnnualSheetsHtml(curCfg, curSubs, curStuds, 20);
      const curStyles = buildAnnualSheetStyles(curRendered.density);
      const ok = await downloadPdfDocument(`kashf-rasd-${curCfg.gradeNum}-${curCfg.sectionLetter}.pdf`, {
        title: `كشف رصد درجات أعمال السنة - ${curCfg.gradeLabel} (${curCfg.sectionLetter})`,
        bodyHtml: curRendered.html,
        paperSize: curRendered.density.paperSize,
        orientation: 'landscape',
        marginMm: curRendered.density.pageMarginMm,
        rawMode: true,
        extraCss: `${curStyles}\n.print-doc-raw .ys-sheet-page { width: 100% !important; min-height: 0 !important; margin: 0 !important; border: none !important; box-shadow: none !important; }`,
      });
      if (ok) {
        onAfterPrint?.(`تحميل PDF مباشر (${curRendered.density.paperSize} · ${curRendered.pages.length} صفحات)`);
        showToast('تم تنزيل ملف PDF لكشف الرصد بنجاح');
      } else {
        showToast('تعذر توليد ملف PDF — يمكنك تنزيل نسخة HTML.');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  document.getElementById('ys-print-btn')?.addEventListener('click', () => {
    const { subjects: curSubs, students: curStuds, effectiveConfig: curCfg } = getActiveDataset();
    const curRendered = renderAnnualSheetsHtml(curCfg, curSubs, curStuds, 20);
    const curStyles = buildAnnualSheetStyles(curRendered.density);
    disposeAnnualPrintResources();
    const printed = printHtmlDocument({
      title: `كشف رصد درجات أعمال السنة - ${curCfg.gradeLabel} (${curCfg.sectionLetter})`,
      bodyHtml: curRendered.html,
      paperSize: curRendered.density.paperSize,
      orientation: 'landscape',
      marginMm: curRendered.density.pageMarginMm,
      rawMode: true,
      extraCss: `${curStyles}\n.print-doc-raw .ys-sheet-page { width: 100% !important; min-height: 0 !important; margin: 0 !important; border: none !important; box-shadow: none !important; }`,
    });
    const summary = `${dataSourceMode === 'live_store' ? 'بيانات حية' : 'محاكاة'} (${curRendered.density.paperSize} · ${curStuds.length} طالب · ${curRendered.pages.length} صفحات)`;
    if (printed) onAfterPrint?.(summary);
    showToast(printed ? `تم تجهيز كشف الرصد وفتح نافذة الطباعة: ${summary}` : 'تعذر فتح نافذة الطباعة — استخدم زر «تحميل PDF مباشر»');
  });
}

function openEditAnnualMetaModal(onSaved: () => void) {
  const cfg = sheetConfig;
  openModal(
    'تعديل بيانات الترويسة والتعهد وشريط التوقيعات',
    `
      <div class="form-grid">
        <div class="form-field"><label for="ym-gov">المحافظة</label><input id="ym-gov" class="ctrl" value="${escapeHtml(cfg.governorate)}" /></div>
        <div class="form-field"><label for="ym-dist">المديرية</label><input id="ym-dist" class="ctrl" value="${escapeHtml(cfg.district)}" /></div>
        <div class="form-field"><label for="ym-sch">اسم المدرسة</label><input id="ym-sch" class="ctrl" value="${escapeHtml(cfg.schoolName)}" /></div>
        <div class="form-field"><label for="ym-stage">المرحلة</label><input id="ym-stage" class="ctrl" value="${escapeHtml(cfg.stageName)}" /></div>
        <div class="form-field"><label for="ym-grade-lbl">الصف الدراسي</label><input id="ym-grade-lbl" class="ctrl" value="${escapeHtml(cfg.gradeLabel)}" /></div>
        <div class="form-field"><label for="ym-grade-num">رقم الصف (لتسمية الشهادات السابقة)</label><input id="ym-grade-num" type="number" min="1" max="12" class="ctrl" value="${cfg.gradeNum}" /></div>
        <div class="form-field"><label for="ym-sec">الشعبة</label><input id="ym-sec" class="ctrl" value="${escapeHtml(cfg.sectionLetter)}" /></div>
        <div class="form-field"><label for="ym-start-no">رقم الكشف الابتدائي</label><input id="ym-start-no" type="number" min="1" class="ctrl" value="${cfg.startSheetNumber}" /></div>
        <div class="form-field"><label for="ym-hijri">العام الهجري</label><input id="ym-hijri" class="ctrl" value="${escapeHtml(cfg.hijriYear)}" /></div>
        <div class="form-field"><label for="ym-greg">العام الميلادي</label><input id="ym-greg" class="ctrl" value="${escapeHtml(cfg.gregorianYear)}" /></div>
      </div>

      <div class="form-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
        <div class="form-field"><label for="ym-dir">اسم مدير المدرسة (في نص التعهد)</label><input id="ym-dir" class="ctrl" value="${escapeHtml(cfg.directorName)}" /></div>
        <div class="form-field"><label for="ym-writer">كتبه</label><input id="ym-writer" class="ctrl" value="${escapeHtml(cfg.prep.writer)}" /></div>
        <div class="form-field"><label for="ym-dictator">أملاه</label><input id="ym-dictator" class="ctrl" value="${escapeHtml(cfg.prep.dictator)}" /></div>
        <div class="form-field"><label for="ym-reviewer">راجعه</label><input id="ym-reviewer" class="ctrl" value="${escapeHtml(cfg.prep.reviewer)}" /></div>
      </div>

      <div style="border-top: 1px solid var(--border-hairline); padding-top: 10px;">
        <strong style="font-size: var(--text-xs); color: var(--text-muted); display: block; margin-bottom: 8px;">أسماء الموقعين الستة أسفل الكشف</strong>
        <div class="form-grid">
          ${cfg.signatories
            .map(
              (sig, idx) => `
            <div class="form-field">
              <label for="ym-sig-name-${idx}">${escapeHtml(sig.title)}</label>
              <input id="ym-sig-name-${idx}" class="ctrl" value="${escapeHtml(sig.name)}" />
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <button type="button" class="btn btn-primary" id="ym-save-btn">حفظ وتطبيق على صفحات الكشف</button>
    `,
    '720px'
  );

  document.getElementById('ym-save-btn')?.addEventListener('click', () => {
    sheetConfig.governorate = (document.getElementById('ym-gov') as HTMLInputElement).value.trim() || cfg.governorate;
    sheetConfig.district = (document.getElementById('ym-dist') as HTMLInputElement).value.trim() || cfg.district;
    sheetConfig.schoolName = (document.getElementById('ym-sch') as HTMLInputElement).value.trim() || cfg.schoolName;
    sheetConfig.stageName = (document.getElementById('ym-stage') as HTMLInputElement).value.trim() || cfg.stageName;
    sheetConfig.gradeLabel = (document.getElementById('ym-grade-lbl') as HTMLInputElement).value.trim() || cfg.gradeLabel;
    sheetConfig.gradeNum = Math.max(1, Math.min(12, Number((document.getElementById('ym-grade-num') as HTMLInputElement).value) || 8));
    sheetConfig.sectionLetter = (document.getElementById('ym-sec') as HTMLInputElement).value.trim() || 'أ';
    sheetConfig.startSheetNumber = Math.max(1, Number((document.getElementById('ym-start-no') as HTMLInputElement).value) || 1);
    sheetConfig.hijriYear = (document.getElementById('ym-hijri') as HTMLInputElement).value.trim() || cfg.hijriYear;
    sheetConfig.gregorianYear = (document.getElementById('ym-greg') as HTMLInputElement).value.trim() || cfg.gregorianYear;
    sheetConfig.directorName = (document.getElementById('ym-dir') as HTMLInputElement).value.trim();
    sheetConfig.prep = {
      writer: (document.getElementById('ym-writer') as HTMLInputElement).value.trim(),
      dictator: (document.getElementById('ym-dictator') as HTMLInputElement).value.trim(),
      reviewer: (document.getElementById('ym-reviewer') as HTMLInputElement).value.trim(),
    };
    sheetConfig.signatories = cfg.signatories.map((sig, idx) => ({
      title: sig.title,
      name: (document.getElementById(`ym-sig-name-${idx}`) as HTMLInputElement)?.value.trim() || '',
    }));

    closeModal();
    onSaved();
    showToast('تم تحديث بيانات كشف رصد أعمال السنة');
  });
}

// Keep unused reference tree-shakable for type completeness
export const SUPPORTED_MAX_SUBJECTS = ALL_13_SUBJECT_POOL.length;
