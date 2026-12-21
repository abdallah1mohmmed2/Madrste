import {
  COMMUNITY_EXEMPTION_KEYS,
  calcPeriodCollectionSummary,
  mergeCommunityBillingConfig,
  previewBatchCommunityBilling,
} from '../core/communityBilling';
import { icon } from '../core/icons';
import { CURRENCY_SYMBOLS, EXEMPTION_CATEGORY_LABELS, escapeHtml } from '../core/logic';
import { openQuickEntryModal } from '../core/quickEntryModal';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type {
  CommunityBillingConfig,
  CommunityExemptionCategoryKey,
  CommunityStudentOverride,
  CurrencyCode,
} from '../core/types';

let selectedPeriod = new Date().toISOString().slice(0, 7);
let selectedClasses: string[] = []; // empty = all classes
let selectedInstallments: 1 | 2 | null = null;
let overrideSearchFilter = '';

export function renderCommunityContributionsPanelHtml(): string {
  const s = store.state;
  const cfg = mergeCommunityBillingConfig(s.communityBillingConfig);
  const sym = CURRENCY_SYMBOLS[cfg.currency];
  const validClasses = s.classes.map((c) => c.code);
  // Drop stale class selections if classes were removed
  selectedClasses = selectedClasses.filter((code) => validClasses.includes(code));

  const instCount: 1 | 2 = selectedInstallments ?? cfg.installmentsCount;
  const periodSum = calcPeriodCollectionSummary(s.financeAccounts, selectedPeriod, cfg.currency);
  const preview = previewBatchCommunityBilling({
    students: s.students,
    classes: s.classes,
    financeAccounts: s.financeAccounts,
    config: cfg,
    period: selectedPeriod,
    classCodes: selectedClasses.length > 0 ? selectedClasses : undefined,
  });

  const q = overrideSearchFilter.trim().toLowerCase();
  const visibleRows = q
    ? preview.rows.filter(
        (r) =>
          r.studentName.toLowerCase().includes(q) ||
          r.studentId.toLowerCase().includes(q) ||
          r.grade.toLowerCase().includes(q) ||
          r.guardianName.toLowerCase().includes(q) ||
          r.guardianPhone.includes(q)
      )
    : preview.rows;

  const classChipsHtml = s.classes
    .map((c) => {
      const active = selectedClasses.includes(c.code);
      const classFeeHint = Object.prototype.hasOwnProperty.call(cfg.classFees, c.code)
        ? cfg.classFees[c.code]
        : Object.prototype.hasOwnProperty.call(cfg.gradeFees, String(c.gradeNum))
          ? cfg.gradeFees[String(c.gradeNum)]
          : cfg.defaultMonthlyAmount;
      return `
        <button
          type="button"
          class="btn btn-sm ${active ? 'btn-primary' : ''}"
          style="min-height:30px;padding:3px 10px;font-size:0.78rem;"
          data-cc-class-chip="${escapeHtml(c.code)}"
          aria-pressed="${active ? 'true' : 'false'}"
        >
          <span>${escapeHtml(c.code)}</span>
          <span class="tabular-nums" style="opacity:0.82;">(${classFeeHint.toLocaleString()})</span>
        </button>
      `;
    })
    .join('');

  const desktopRows = visibleRows
    .map((r) => {
      const srcLabel = r.baseSource === 'class' ? 'سعر فصل' : r.baseSource === 'grade' ? 'سعر صف' : 'افتراضي';
      const statusHtml = r.alreadyBilled
        ? `<span class="status-text status-muted">مُفوتر مسبقاً</span>`
        : r.isFullyExempt
          ? `<span class="status-text status-purple">معفى كلياً</span>`
          : r.totalDiscount > 0
            ? `<span class="status-text status-info">جاهز (مخفّض)</span>`
            : `<span class="status-text status-success">جاهز</span>`;
      const reasonsHtml = r.reasons.length
        ? `<div class="meta-line" style="font-size:0.74rem;"><span>${escapeHtml(r.reasons.join(' · '))}</span></div>`
        : '';
      return `
        <tr class="stu-row-compact" style="${r.alreadyBilled ? 'opacity:0.72;' : ''}">
          <td>
            <button type="button" class="student-link-btn" data-open-student="${escapeHtml(r.studentId)}">${escapeHtml(r.studentName)}</button>
            <div class="meta-line">
              <span>${escapeHtml(r.grade)}</span>
              <span class="meta-sep">·</span>
              <span class="tabular-nums">${escapeHtml(r.studentId)}</span>
              ${r.hasOverride ? `<span class="meta-sep">·</span><span class="status-text status-purple">تخصيص خاص</span>` : ''}
            </div>
          </td>
          <td class="tabular-nums">
            <strong>${r.feeAmount.toLocaleString()}</strong> ${escapeHtml(sym)}
            <div class="meta-line" style="font-size:0.72rem;"><span>${srcLabel}</span></div>
          </td>
          <td class="tabular-nums">
            ${
              r.siblingCount >= 2
                ? `<span>${r.siblingCount} إخوة (#${r.siblingRank})</span>${r.siblingDiscountAmount > 0 ? `<div class="meta-line status-success" style="font-size:0.74rem;"><span>-${r.siblingDiscountAmount.toLocaleString()}</span></div>` : ''}`
                : `<span class="status-muted">—</span>`
            }
          </td>
          <td>
            ${
              r.totalDiscount > 0
                ? `<strong class="tabular-nums status-purple">-${r.totalDiscount.toLocaleString()}</strong> ${escapeHtml(sym)}`
                : `<span class="status-muted">—</span>`
            }
            ${reasonsHtml}
          </td>
          <td class="tabular-nums">
            <strong class="${r.netDue === 0 ? 'status-purple' : 'status-danger'}">${r.netDue.toLocaleString()}</strong> ${escapeHtml(sym)}
          </td>
          <td>${statusHtml}</td>
          <td>
            <button type="button" class="btn btn-sm" style="min-height:30px;padding:3px 8px;" data-cc-override-stu="${escapeHtml(r.studentId)}">
              ${r.hasOverride ? 'تعديل' : 'تخصيص'}
            </button>
          </td>
        </tr>
      `;
    })
    .join('');

  const mobileRows = visibleRows
    .map((r) => {
      const statusHtml = r.alreadyBilled
        ? `<span class="status-text status-muted">مُفوتر</span>`
        : r.isFullyExempt
          ? `<span class="status-text status-purple">معفى كلياً</span>`
          : `<span class="status-text status-success">جاهز</span>`;
      return `
        <div class="stu-mobile-row" style="${r.alreadyBilled ? 'opacity:0.75;' : ''}">
          <div class="stu-mobile-head">
            <div style="min-width:0;flex:1;">
              <button type="button" class="student-link-btn" data-open-student="${escapeHtml(r.studentId)}">${escapeHtml(r.studentName)}</button>
              <div class="meta-line">
                <span>${escapeHtml(r.grade)}</span>
                ${r.siblingCount >= 2 ? `<span class="meta-sep">·</span><span>${r.siblingCount} إخوة (#${r.siblingRank})</span>` : ''}
              </div>
            </div>
            ${statusHtml}
          </div>
          ${r.reasons.length ? `<div class="meta-line" style="font-size:0.74rem;"><span>${escapeHtml(r.reasons.join(' · '))}</span></div>` : ''}
          <div class="stu-mobile-meta">
            <div class="tabular-nums">
              أساسي: ${r.feeAmount.toLocaleString()}
              ${r.totalDiscount > 0 ? ` · خصم: <span class="status-purple">-${r.totalDiscount.toLocaleString()}</span>` : ''}
              · صافي: <strong>${r.netDue.toLocaleString()} ${escapeHtml(sym)}</strong>
            </div>
            <button type="button" class="btn btn-sm" style="min-height:30px;padding:3px 8px;" data-cc-override-stu="${escapeHtml(r.studentId)}">
              ${r.hasOverride ? 'تعديل' : 'تخصيص'}
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  const historyRows = cfg.billedHistory
    .slice(0, 12)
    .map(
      (h) => `
      <tr class="stu-row-compact">
        <td class="tabular-nums"><strong>${escapeHtml(h.period)}</strong><div class="meta-line" style="font-size:0.72rem;"><span>${escapeHtml(h.date)}</span></div></td>
        <td>${escapeHtml(h.scopeLabel)}</td>
        <td><span class="status-text ${h.isAuto ? 'status-info' : 'status-muted'}">${h.isAuto ? 'تلقائي' : 'يدوي'}</span></td>
        <td class="tabular-nums">${h.billedCount} ${h.skippedCount > 0 ? `<span class="meta-line">(تخطي ${h.skippedCount})</span>` : ''}</td>
        <td class="tabular-nums">${h.grossTotal.toLocaleString()} ${escapeHtml(CURRENCY_SYMBOLS[h.currency])}</td>
        <td class="tabular-nums status-purple">-${h.discountTotal.toLocaleString()}</td>
        <td class="tabular-nums"><strong>${h.netTotal.toLocaleString()}</strong> ${escapeHtml(CURRENCY_SYMBOLS[h.currency])}</td>
      </tr>
    `
    )
    .join('');

  const autoNote = cfg.autoBillEnabled
    ? `<span class="status-text status-success">التوليد التلقائي مفعّل · يوم ${cfg.billingDay} من كل شهر${cfg.lastAutoBilledPeriod ? ` (آخر توليد: ${escapeHtml(cfg.lastAutoBilledPeriod)})` : ''}</span>`
    : `<span class="status-text status-muted">التوليد التلقائي متوقف — يمكنك التشغيل يدوياً أو تفعيله من الإعدادات</span>`;

  return `
    <section class="surface-card">
      <div class="section-head" style="flex-wrap:wrap;gap:8px;">
        <div>
          <h2 class="section-title">احتساب وتحصيل المساهمة الشهرية (${escapeHtml(selectedPeriod)})</h2>
          <div class="meta-line" style="font-size:0.78rem;">${autoNote}</div>
        </div>
        <div class="toolbar-group" style="gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="cc-settings-btn">${icon('finance', 14)}<span>التسعير والقواعد</span></button>
          <button type="button" class="btn btn-sm" id="cc-overrides-btn">${icon('shield', 14)}<span>تخصيص الطلاب (${Object.keys(cfg.studentOverrides).length})</span></button>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            id="cc-apply-batch-btn"
            ${preview.eligibleCount === 0 ? 'disabled' : ''}
          >
            ${icon('check', 14)}<span>إصدار دفعة الشهر (${preview.eligibleCount})</span>
          </button>
        </div>
      </div>

      <div class="meta-line tabular-nums" style="font-size:0.8rem;padding:8px 10px;border-radius:var(--radius-sm);background:var(--surface-muted);">
        <span>المفوتر للشهر: <strong>${periodSum.billed.toLocaleString()}</strong> ${escapeHtml(sym)}</span>
        <span class="meta-sep">·</span>
        <span class="status-purple">إعفاءات وخصومات: <strong>${periodSum.waivers.toLocaleString()}</strong></span>
        <span class="meta-sep">·</span>
        <span>الصافي المطلوب: <strong>${periodSum.netExpected.toLocaleString()}</strong></span>
        <span class="meta-sep">·</span>
        <span class="status-success">المحصّل خلال الشهر: <strong>${periodSum.paidInPeriod.toLocaleString()}</strong> (${periodSum.collectionPct}%)</span>
        <span class="meta-sep">·</span>
        <span>الطلاب المفوترون: <strong>${periodSum.billedStudentsCount}</strong></span>
      </div>

      <div class="stu-toolbar" style="margin-top:4px;">
        <div class="stu-toolbar-start" style="flex-wrap:wrap;">
          <input id="cc-period-input" type="month" class="ctrl" style="max-width:165px;" value="${escapeHtml(selectedPeriod)}" aria-label="شهر المساهمة" />
          <input id="cc-search-input" type="search" class="ctrl" value="${escapeHtml(overrideSearchFilter)}" placeholder="بحث داخل المعاينة بالطالب أو ولي الأمر..." aria-label="بحث في معاينة المساهمة" />
          <select id="cc-inst-select" class="ctrl" style="max-width:145px;" aria-label="طريقة الأقساط">
            <option value="1" ${instCount === 1 ? 'selected' : ''}>دفعة واحدة</option>
            <option value="2" ${instCount === 2 ? 'selected' : ''}>قسطان (50%/50%)</option>
          </select>
        </div>
      </div>

      <div class="toolbar-group" style="gap:6px;flex-wrap:wrap;">
        <button
          type="button"
          class="btn btn-sm ${selectedClasses.length === 0 ? 'btn-primary' : ''}"
          style="min-height:30px;padding:3px 10px;font-size:0.78rem;"
          id="cc-class-all-btn"
        >
          جميع الفصول (${s.classes.length})
        </button>
        ${classChipsHtml}
      </div>

      <div class="meta-line tabular-nums" style="font-size:0.78rem;">
        <span>طلاب النطاق: <strong>${preview.totalStudents}</strong></span>
        <span class="meta-sep">·</span>
        <span class="status-success">جاهز للإصدار: <strong>${preview.eligibleCount}</strong></span>
        <span class="meta-sep">·</span>
        <span class="status-muted">مُفوتر مسبقاً: <strong>${preview.alreadyBilledCount}</strong></span>
        <span class="meta-sep">·</span>
        <span class="status-purple">معفى كلياً: <strong>${preview.exemptCount}</strong></span>
        <span class="meta-sep">·</span>
        <span>إجمالي الدفعة الجديدة: <strong>${preview.grossTotal.toLocaleString()}</strong> − خصم <strong class="status-purple">${preview.discountTotal.toLocaleString()}</strong> = صافي <strong class="status-danger">${preview.netTotal.toLocaleString()} ${escapeHtml(sym)}</strong></span>
      </div>

      <div class="table-wrap stu-desktop-table">
        <table class="data-table">
          <thead>
            <tr>
              <th>الطالب والفصل</th>
              <th>الرسوم الأساسية</th>
              <th>الإخوة</th>
              <th>الإعفاء / التخفيض</th>
              <th>الصافي المستحق</th>
              <th>الحالة</th>
              <th style="width:82px;">تخصيص</th>
            </tr>
          </thead>
          <tbody>
            ${desktopRows || `<tr><td colspan="7" style="text-align:center;padding:22px;color:var(--text-muted);">لا يوجد طلاب نشطون في النطاق المختار</td></tr>`}
          </tbody>
        </table>
      </div>

      <div class="stu-mobile-list">
        ${mobileRows || `<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:var(--text-sm);">لا يوجد طلاب مطابقون للتصفية</div>`}
      </div>
    </section>

    <section class="surface-card">
      <div class="section-head">
        <h3 class="section-title" style="font-size:0.95rem;">سجل الدفعات المُصدرة</h3>
        <span class="meta-line tabular-nums">${cfg.billedHistory.length} دفعة</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>الشهر</th>
              <th>النطاق</th>
              <th>النوع</th>
              <th>العدد</th>
              <th>الإجمالي</th>
              <th>الخصومات</th>
              <th>الصافي</th>
            </tr>
          </thead>
          <tbody>
            ${historyRows || `<tr><td colspan="7" style="text-align:center;padding:18px;color:var(--text-muted);">لم يتم إصدار أي دفعة شهرية بعد. اختر فصلاً أو جميع الفصول ثم اضغط «إصدار دفعة الشهر».</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

export function bindCommunityContributionsEvents(container: HTMLElement, rerender: () => void) {
  document.getElementById('cc-period-input')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLInputElement).value;
    if (/^\d{4}-\d{2}$/.test(val)) {
      selectedPeriod = val;
      rerender();
    }
  });

  document.getElementById('cc-search-input')?.addEventListener('input', (e) => {
    overrideSearchFilter = (e.target as HTMLInputElement).value;
    // Defer rerender only on search? Keep instant focus by preserving selection
    const inputEl = e.target as HTMLInputElement;
    const pos = inputEl.selectionStart ?? overrideSearchFilter.length;
    rerender();
    const nextEl = document.getElementById('cc-search-input') as HTMLInputElement | null;
    if (nextEl) {
      nextEl.focus();
      try {
        nextEl.setSelectionRange(pos, pos);
      } catch {
        // Ignore non-text input error
      }
    }
  });

  document.getElementById('cc-inst-select')?.addEventListener('change', (e) => {
    selectedInstallments = Number((e.target as HTMLSelectElement).value) === 2 ? 2 : 1;
    rerender();
  });

  document.getElementById('cc-class-all-btn')?.addEventListener('click', () => {
    selectedClasses = [];
    rerender();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cc-class-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.dataset.ccClassChip!;
      if (selectedClasses.includes(code)) {
        selectedClasses = selectedClasses.filter((c) => c !== code);
      } else {
        selectedClasses = [...selectedClasses, code];
      }
      rerender();
    });
  });

  document.getElementById('cc-settings-btn')?.addEventListener('click', () => {
    openBillingSettingsModal(rerender);
  });

  document.getElementById('cc-overrides-btn')?.addEventListener('click', () => {
    openStudentOverridesQuickModal(undefined, rerender);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cc-override-stu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openStudentOverridesQuickModal(btn.dataset.ccOverrideStu, rerender);
    });
  });

  document.getElementById('cc-apply-batch-btn')?.addEventListener('click', () => {
    const cfg = mergeCommunityBillingConfig(store.state.communityBillingConfig);
    const instCount: 1 | 2 = selectedInstallments ?? cfg.installmentsCount;
    const preview = previewBatchCommunityBilling({
      students: store.state.students,
      classes: store.state.classes,
      financeAccounts: store.state.financeAccounts,
      config: cfg,
      period: selectedPeriod,
      classCodes: selectedClasses.length > 0 ? selectedClasses : undefined,
    });
    if (preview.eligibleCount === 0) {
      showToast('جميع طلاب النطاق المختار مفوترون مسبقاً لهذا الشهر');
      return;
    }

    const sym = CURRENCY_SYMBOLS[cfg.currency];
    const scopeLabel = selectedClasses.length > 0 ? selectedClasses.join('، ') : 'جميع الفصول النشطة';

    openModal(
      `تأكيد إصدار المساهمة الشهرية (${selectedPeriod})`,
      `
        <div class="notice-banner notice-info" style="font-size:0.86rem;">
          سيتم إصدار قيود الاستحقاق والخصومات/الإعفاءات التلقائية لـ <strong>${preview.eligibleCount}</strong> طالباً في <strong>${escapeHtml(scopeLabel)}</strong>.
          ${preview.alreadyBilledCount > 0 ? `<br/>سيتم تخطي <strong>${preview.alreadyBilledCount}</strong> طالباً مفوترين مسبقاً في هذا الشهر منعاً للتكرار.` : ''}
        </div>
        <div class="form-field">
          <label for="cc-confirm-label">وصف القيد في كشف الطالب</label>
          <input id="cc-confirm-label" type="text" class="ctrl" value="${escapeHtml(cfg.defaultLabel)}" />
        </div>
        <div class="meta-line tabular-nums" style="padding:8px 10px;border-radius:var(--radius-sm);background:var(--surface-muted);">
          <span>الإجمالي قبل الخصم: <strong>${preview.grossTotal.toLocaleString()}</strong></span>
          <span class="meta-sep">·</span>
          <span class="status-purple">الإعفاءات والخصومات: <strong>-${preview.discountTotal.toLocaleString()}</strong></span>
          <span class="meta-sep">·</span>
          <span class="status-danger">الصافي المطلوب: <strong>${preview.netTotal.toLocaleString()} ${escapeHtml(sym)}</strong></span>
        </div>
        <div class="toolbar-group" style="justify-content:flex-end;gap:8px;">
          <button type="button" class="btn" id="cc-cancel-batch-btn">إلغاء</button>
          <button type="button" class="btn btn-primary" id="cc-confirm-batch-btn">اعتماد وإصدار القيود</button>
        </div>
      `,
      '560px'
    );

    document.getElementById('cc-cancel-batch-btn')?.addEventListener('click', closeModal);
    document.getElementById('cc-confirm-batch-btn')?.addEventListener('click', () => {
      const label = (document.getElementById('cc-confirm-label') as HTMLInputElement)?.value.trim() || cfg.defaultLabel;
      const res = store.applyCommunityBillingBatch({
        period: selectedPeriod,
        classCodes: selectedClasses.length > 0 ? selectedClasses : undefined,
        installmentsCount: instCount,
        label,
        isAuto: false,
      });
      closeModal();
      if (!res.ok) {
        showToast(res.error || 'تعذر إصدار دفعة المساهمة');
        return;
      }
      showToast(
        `تم إصدار قيود شهر ${res.period} لـ ${res.billedCount} طالب${res.skippedCount > 0 ? ` (تخطي ${res.skippedCount})` : ''} بصافي ${res.netTotal.toLocaleString()} ${sym}`
      );
      rerender();
    });
  });
}

function openBillingSettingsModal(onSaved: () => void) {
  const s = store.state;
  const cfg = mergeCommunityBillingConfig(s.communityBillingConfig);
  const sym = CURRENCY_SYMBOLS[cfg.currency];

  // Collect unique grade numbers sorted ascending
  const gradeNumsMap = new Map<number, string>();
  for (const c of s.classes) {
    if (!gradeNumsMap.has(c.gradeNum)) {
      gradeNumsMap.set(c.gradeNum, c.stage === 'ثانوي' ? `صف ${c.gradeNum} (ثانوي)` : `صف ${c.gradeNum} (أساسي)`);
    }
  }
  const gradeNums = Array.from(gradeNumsMap.entries()).sort((a, b) => a[0] - b[0]);

  const gradeRowsHtml = gradeNums
    .map(
      ([gNum, label]) => `
      <div class="form-field" style="gap:4px;">
        <label for="cbs-grade-${gNum}">${escapeHtml(label)}</label>
        <input
          id="cbs-grade-${gNum}"
          type="number"
          min="0"
          class="ctrl tabular-nums"
          data-cbs-grade="${gNum}"
          value="${Object.prototype.hasOwnProperty.call(cfg.gradeFees, String(gNum)) ? cfg.gradeFees[String(gNum)] : ''}"
          placeholder="الافتراضي (${cfg.defaultMonthlyAmount})"
        />
      </div>
    `
    )
    .join('');

  const classRowsHtml = s.classes
    .map(
      (c) => `
      <div class="form-field" style="gap:4px;">
        <label for="cbs-class-${escapeHtml(c.id)}">${escapeHtml(c.code)}</label>
        <input
          id="cbs-class-${escapeHtml(c.id)}"
          type="number"
          min="0"
          class="ctrl tabular-nums"
          data-cbs-class="${escapeHtml(c.code)}"
          value="${Object.prototype.hasOwnProperty.call(cfg.classFees, c.code) ? cfg.classFees[c.code] : ''}"
          placeholder="سعر الصف / الافتراضي"
        />
      </div>
    `
    )
    .join('');

  const exRulesHtml = COMMUNITY_EXEMPTION_KEYS.map((key: CommunityExemptionCategoryKey) => {
    const rule = cfg.exemptionRules[key];
    const excluded = new Set(rule.excludedClasses || []);
    const classCheckboxes = s.classes
      .map(
        (c) => `
        <label style="display:inline-flex;align-items:center;gap:4px;font-size:0.74rem;cursor:pointer;">
          <input type="checkbox" data-cbs-ex-excl="${key}" value="${escapeHtml(c.code)}" ${excluded.has(c.code) ? 'checked' : ''} />
          <span>${escapeHtml(c.code)}</span>
        </label>
      `
      )
      .join('');
    return `
      <div class="stu-mobile-row" style="display:flex;gap:6px;padding:10px;">
        <div class="stu-mobile-head" style="align-items:center;">
          <label style="display:inline-flex;align-items:center;gap:6px;font-weight:600;cursor:pointer;">
            <input type="checkbox" data-cbs-ex-en="${key}" ${rule.enabled ? 'checked' : ''} />
            <span>${escapeHtml(EXEMPTION_CATEGORY_LABELS[key])}</span>
          </label>
          <div style="display:inline-flex;align-items:center;gap:6px;">
            <span class="meta-line" style="font-size:0.76rem;">نسبة الإعفاء %</span>
            <input type="number" min="0" max="100" class="ctrl tabular-nums" style="width:76px;min-height:30px;" data-cbs-ex-pct="${key}" value="${rule.discountPct}" />
          </div>
        </div>
        ${
          s.classes.length
            ? `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><span class="meta-line" style="font-size:0.74rem;">استثناء فصول من هذا الإعفاء:</span>${classCheckboxes}</div>`
            : ''
        }
      </div>
    `;
  }).join('');

  openModal(
    'إعدادات تسعير وقواعد المساهمة المجتمعية',
    `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div>
          <strong style="font-size:0.88rem;display:block;margin-bottom:6px;">1) الإعداد العام والأتمتة الشهرية</strong>
          <div class="form-grid">
            <div class="form-field">
              <label for="cbs-default-amt">المبلغ الشهري الافتراضي (${escapeHtml(sym)})</label>
              <input id="cbs-default-amt" type="number" min="0" class="ctrl tabular-nums" value="${cfg.defaultMonthlyAmount}" />
            </div>
            <div class="form-field">
              <label for="cbs-currency">عملة الفوترة</label>
              <select id="cbs-currency" class="ctrl">
                <option value="YER" ${cfg.currency === 'YER' ? 'selected' : ''}>ريال يمني (YER)</option>
                <option value="SAR" ${cfg.currency === 'SAR' ? 'selected' : ''}>ريال سعودي (SAR)</option>
                <option value="USD" ${cfg.currency === 'USD' ? 'selected' : ''}>دولار أمريكي (USD)</option>
              </select>
            </div>
            <div class="form-field">
              <label for="cbs-inst">طريقة الأقساط الافتراضية</label>
              <select id="cbs-inst" class="ctrl">
                <option value="1" ${cfg.installmentsCount === 1 ? 'selected' : ''}>دفعة واحدة شهرياً</option>
                <option value="2" ${cfg.installmentsCount === 2 ? 'selected' : ''}>قسطان شهرياً</option>
              </select>
            </div>
            <div class="form-field">
              <label for="cbs-label">وصف القيد الافتراضي</label>
              <input id="cbs-label" type="text" class="ctrl" value="${escapeHtml(cfg.defaultLabel)}" />
            </div>
          </div>
          <div class="form-grid" style="margin-top:8px;align-items:center;">
            <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem;">
              <input id="cbs-auto-en" type="checkbox" ${cfg.autoBillEnabled ? 'checked' : ''} />
              <span>تفعيل التوليد التلقائي الشهري عند دخول النظام</span>
            </label>
            <div class="form-field">
              <label for="cbs-billing-day">يوم الاستحقاق من كل شهر (1–28)</label>
              <input id="cbs-billing-day" type="number" min="1" max="28" class="ctrl tabular-nums" value="${cfg.billingDay}" />
            </div>
          </div>
        </div>

        <div>
          <strong style="font-size:0.88rem;display:block;margin-bottom:4px;">2) تسعير مختلف لكل صف دراسي</strong>
          <div class="meta-line" style="font-size:0.75rem;margin-bottom:6px;">اترك الحقل فارغاً لاستخدام المبلغ الافتراضي.</div>
          <div class="form-grid">${gradeRowsHtml}</div>
        </div>

        <div>
          <strong style="font-size:0.88rem;display:block;margin-bottom:4px;">3) تسعير خاص لفصل / شعبة محددة (اختياري)</strong>
          <div class="meta-line" style="font-size:0.75rem;margin-bottom:6px;">يتجاوز سعر الصف والمبلغ الافتراضي لطلاب هذا الفصل فقط.</div>
          <div class="form-grid">${classRowsHtml}</div>
        </div>

        <div>
          <strong style="font-size:0.88rem;display:block;margin-bottom:6px;">4) قاعدة خصم الإخوة التلقائي</strong>
          <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem;margin-bottom:8px;">
            <input id="cbs-sib-en" type="checkbox" ${cfg.siblingDiscount.enabled ? 'checked' : ''} />
            <span>تفعيل خصم الإخوة تلقائياً (يُكتشف تلقائياً عبر رقم ولي الأمر أو الاسم)</span>
          </label>
          <div class="form-grid">
            <div class="form-field">
              <label for="cbs-sib-min">الحد الأدنى لعدد الإخوة</label>
              <input id="cbs-sib-min" type="number" min="2" max="15" class="ctrl tabular-nums" value="${cfg.siblingDiscount.minSiblings}" />
            </div>
            <div class="form-field">
              <label for="cbs-sib-apply">نطاق التطبيق</label>
              <select id="cbs-sib-apply" class="ctrl">
                <option value="from_nth" ${cfg.siblingDiscount.applyTo === 'from_nth' ? 'selected' : ''}>بدءاً من الأخ رقم N فأكثر</option>
                <option value="all" ${cfg.siblingDiscount.applyTo === 'all' ? 'selected' : ''}>جميع الإخوة</option>
              </select>
            </div>
            <div class="form-field">
              <label for="cbs-sib-rank">ترتيب الأخ (N)</label>
              <input id="cbs-sib-rank" type="number" min="1" max="15" class="ctrl tabular-nums" value="${cfg.siblingDiscount.startFromRank}" />
            </div>
            <div class="form-field">
              <label for="cbs-sib-mode">نوع الخصم</label>
              <select id="cbs-sib-mode" class="ctrl">
                <option value="percent" ${cfg.siblingDiscount.mode === 'percent' ? 'selected' : ''}>نسبة مئوية (%)</option>
                <option value="fixed" ${cfg.siblingDiscount.mode === 'fixed' ? 'selected' : ''}>مبلغ ثابت (${escapeHtml(sym)})</option>
              </select>
            </div>
            <div class="form-field">
              <label for="cbs-sib-val">قيمة الخصم</label>
              <input id="cbs-sib-val" type="number" min="0" class="ctrl tabular-nums" value="${cfg.siblingDiscount.value}" />
            </div>
          </div>
        </div>

        <div>
          <strong style="font-size:0.88rem;display:block;margin-bottom:6px;">5) قواعد الإعفاء التلقائي حسب الفئة (مع استثناء الفصول)</strong>
          <div style="display:flex;flex-direction:column;gap:6px;">${exRulesHtml}</div>
        </div>

        <div class="toolbar-group" style="justify-content:flex-end;gap:8px;">
          <button type="button" class="btn" id="cbs-cancel-btn">إلغاء</button>
          <button type="button" class="btn btn-primary" id="cbs-save-btn">حفظ القواعد وتحديث المعاينة</button>
        </div>
      </div>
    `,
    '780px'
  );

  document.getElementById('cbs-cancel-btn')?.addEventListener('click', closeModal);
  document.getElementById('cbs-save-btn')?.addEventListener('click', () => {
    const gradeFees: Record<string, number> = {};
    document.querySelectorAll<HTMLInputElement>('[data-cbs-grade]').forEach((inp) => {
      const raw = inp.value.trim();
      if (raw !== '') {
        const val = Number(raw);
        if (Number.isFinite(val) && val >= 0) gradeFees[inp.dataset.cbsGrade!] = Math.round(val);
      }
    });
    const classFees: Record<string, number> = {};
    document.querySelectorAll<HTMLInputElement>('[data-cbs-class]').forEach((inp) => {
      const raw = inp.value.trim();
      if (raw !== '') {
        const val = Number(raw);
        if (Number.isFinite(val) && val >= 0) classFees[inp.dataset.cbsClass!] = Math.round(val);
      }
    });

    const exemptionRules = { ...cfg.exemptionRules };
    for (const key of COMMUNITY_EXEMPTION_KEYS) {
      const en = document.querySelector<HTMLInputElement>(`[data-cbs-ex-en="${key}"]`)?.checked ?? false;
      const pct = Number(document.querySelector<HTMLInputElement>(`[data-cbs-ex-pct="${key}"]`)?.value ?? 0);
      const excludedClasses = Array.from(
        document.querySelectorAll<HTMLInputElement>(`[data-cbs-ex-excl="${key}"]:checked`)
      ).map((el) => el.value);
      exemptionRules[key] = {
        enabled: en,
        discountPct: Math.max(0, Math.min(100, pct || 0)),
        excludedClasses,
        includedClassesOnly: [],
      };
    }

    const nextCfg: CommunityBillingConfig = {
      ...cfg,
      defaultMonthlyAmount: Math.max(0, Number((document.getElementById('cbs-default-amt') as HTMLInputElement).value) || 0),
      currency: ((document.getElementById('cbs-currency') as HTMLSelectElement).value as CurrencyCode) || 'YER',
      installmentsCount: Number((document.getElementById('cbs-inst') as HTMLSelectElement).value) === 2 ? 2 : 1,
      defaultLabel: (document.getElementById('cbs-label') as HTMLInputElement).value.trim() || cfg.defaultLabel,
      autoBillEnabled: (document.getElementById('cbs-auto-en') as HTMLInputElement).checked,
      billingDay: Math.max(1, Math.min(28, Number((document.getElementById('cbs-billing-day') as HTMLInputElement).value) || 1)),
      gradeFees,
      classFees,
      siblingDiscount: {
        enabled: (document.getElementById('cbs-sib-en') as HTMLInputElement).checked,
        minSiblings: Math.max(2, Number((document.getElementById('cbs-sib-min') as HTMLInputElement).value) || 2),
        applyTo: (document.getElementById('cbs-sib-apply') as HTMLSelectElement).value === 'all' ? 'all' : 'from_nth',
        startFromRank: Math.max(1, Number((document.getElementById('cbs-sib-rank') as HTMLInputElement).value) || 2),
        mode: (document.getElementById('cbs-sib-mode') as HTMLSelectElement).value === 'fixed' ? 'fixed' : 'percent',
        value: Math.max(0, Number((document.getElementById('cbs-sib-val') as HTMLInputElement).value) || 0),
      },
      exemptionRules,
    };

    store.saveCommunityBillingConfig(nextCfg);
    closeModal();
    showToast('تم حفظ تسعير وقواعد المساهمة المجتمعية وتحديث المعاينة');
    onSaved();
  });
}

function openStudentOverridesQuickModal(initialStudentId: string | undefined, onChanged: () => void) {
  const s = store.state;
  const cfg = mergeCommunityBillingConfig(s.communityBillingConfig);
  const sym = CURRENCY_SYMBOLS[cfg.currency];
  const previewAll = previewBatchCommunityBilling({
    students: s.students,
    classes: s.classes,
    financeAccounts: s.financeAccounts,
    config: cfg,
    period: selectedPeriod,
    classCodes: selectedClasses.length > 0 ? selectedClasses : undefined,
  });

  const targetRows = previewAll.rows.length
    ? previewAll.rows
    : previewBatchCommunityBilling({
        students: s.students,
        classes: s.classes,
        financeAccounts: s.financeAccounts,
        config: cfg,
        period: selectedPeriod,
      }).rows;

  const items = targetRows.map((r) => ({
    id: r.studentId,
    label: r.studentName,
    sublabel: `${r.grade} · ${r.guardianName}`,
    searchText: `${r.studentId} ${r.grade} ${r.guardianName} ${r.guardianPhone}`,
    data: r.studentId,
  }));

  if (!items.length) {
    showToast('لا يوجد طلاب متاحون للتخصيص');
    return;
  }

  openQuickEntryModal<string>({
    title: `تخصيص إعفاء / تخفيض المساهمة (${selectedPeriod})`,
    items,
    initialId: initialStudentId,
    searchPlaceholder: 'ابحث باسم الطالب أو الفصل أو ولي الأمر...',
    saveLabel: 'حفظ التخصيص',
    saveNextLabel: 'حفظ والتالي',
    maxWidth: '580px',
    getHeaderMeta: (item) => {
      const liveCfg = mergeCommunityBillingConfig(store.state.communityBillingConfig);
      const pv = previewBatchCommunityBilling({
        students: store.state.students,
        classes: store.state.classes,
        financeAccounts: store.state.financeAccounts,
        config: liveCfg,
        period: selectedPeriod,
      });
      const r = pv.rows.find((x) => x.studentId === item.data);
      if (!r) return '';
      return `<span class="tabular-nums">الصافي: <strong class="${r.netDue === 0 ? 'status-purple' : 'status-danger'}">${r.netDue.toLocaleString()} ${escapeHtml(sym)}</strong></span>`;
    },
    renderBody: (item) => {
      const liveCfg = mergeCommunityBillingConfig(store.state.communityBillingConfig);
      const pv = previewBatchCommunityBilling({
        students: store.state.students,
        classes: store.state.classes,
        financeAccounts: store.state.financeAccounts,
        config: liveCfg,
        period: selectedPeriod,
      });
      const r = pv.rows.find((x) => x.studentId === item.data);
      const ov = liveCfg.studentOverrides[item.data];
      const modeVal: string = ov?.mode || 'none';
      const numVal = ov ? ov.value : 0;
      const reasonVal = ov?.reason || '';
      const scopeVal = ov?.classScope || '';

      return `
        <div class="meta-line tabular-nums" style="padding:8px 10px;border-radius:var(--radius-sm);background:var(--surface-muted);margin-bottom:8px;">
          <span>الأساسي: <strong>${r?.feeAmount.toLocaleString() ?? 0}</strong></span>
          <span class="meta-sep">·</span>
          <span>الإخوة: <strong>${r?.siblingCount ?? 1}</strong></span>
          <span class="meta-sep">·</span>
          <span>فئة الإعفاء: <strong>${escapeHtml(EXEMPTION_CATEGORY_LABELS[r?.exemptionCategory || 'none'])}</strong></span>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="cc-ov-mode">نوع التخصيص للطالب</label>
            <select id="cc-ov-mode" class="ctrl">
              <option value="none" ${modeVal === 'none' ? 'selected' : ''}>بدون تخصيص (تطبيق القواعد التلقائية)</option>
              <option value="exempt_full" ${modeVal === 'exempt_full' ? 'selected' : ''}>إعفاء كامل (0 مستحق)</option>
              <option value="discount_percent" ${modeVal === 'discount_percent' ? 'selected' : ''}>تخفيض بنسبة مئوية (%)</option>
              <option value="discount_fixed" ${modeVal === 'discount_fixed' ? 'selected' : ''}>تخفيض بمبلغ ثابت (${escapeHtml(sym)})</option>
              <option value="custom_amount" ${modeVal === 'custom_amount' ? 'selected' : ''}>مبلغ شهري مخصص بديل (${escapeHtml(sym)})</option>
            </select>
          </div>
          <div class="form-field">
            <label for="cc-ov-val">القيمة / النسبة</label>
            <input id="cc-ov-val" type="number" min="0" class="ctrl tabular-nums" value="${numVal}" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="cc-ov-scope">نطاق الفصل</label>
            <select id="cc-ov-scope" class="ctrl">
              <option value="" ${!scopeVal ? 'selected' : ''}>دائماً بغض النظر عن الفصل</option>
              ${r?.grade ? `<option value="${escapeHtml(r.grade)}" ${scopeVal === r.grade ? 'selected' : ''}>فقط في فصل (${escapeHtml(r.grade)})</option>` : ''}
            </select>
          </div>
          <div class="form-field">
            <label for="cc-ov-reason">السبب / رقم القرار (اختياري)</label>
            <input id="cc-ov-reason" type="text" class="ctrl" value="${escapeHtml(reasonVal)}" placeholder="مثال: حالة خاصة بموافقة الإدارة" />
          </div>
        </div>
      `;
    },
    bindBody: (bodyEl) => {
      const modeSel = bodyEl.querySelector<HTMLSelectElement>('#cc-ov-mode');
      const valInp = bodyEl.querySelector<HTMLInputElement>('#cc-ov-val');
      const syncDisabled = () => {
        if (!modeSel || !valInp) return;
        valInp.disabled = modeSel.value === 'none' || modeSel.value === 'exempt_full';
      };
      syncDisabled();
      modeSel?.addEventListener('change', syncDisabled);
    },
    onSave: (item, bodyEl) => {
      const mode = bodyEl.querySelector<HTMLSelectElement>('#cc-ov-mode')?.value || 'none';
      const val = Number(bodyEl.querySelector<HTMLInputElement>('#cc-ov-val')?.value || 0);
      const scope = bodyEl.querySelector<HTMLSelectElement>('#cc-ov-scope')?.value || '';
      const reason = bodyEl.querySelector<HTMLInputElement>('#cc-ov-reason')?.value.trim() || '';

      if (mode === 'none') {
        store.setCommunityStudentOverride(item.data, null);
        onChanged();
        return { ok: true, toast: 'تمت إزالة التخصيص والعودة للقواعد التلقائية' };
      }

      if (mode === 'discount_percent' && (val < 0 || val > 100)) {
        return { ok: false, message: 'نسبة التخفيض يجب أن تكون بين 0 و 100%' };
      }

      const ov: CommunityStudentOverride = {
        studentId: item.data,
        mode: mode as CommunityStudentOverride['mode'],
        value: mode === 'exempt_full' ? 0 : Math.max(0, val),
        reason,
        ...(scope ? { classScope: scope } : {}),
      };
      store.setCommunityStudentOverride(item.data, ov);
      onChanged();
      return { ok: true, toast: `تم حفظ تخصيص المساهمة للطالب (${item.label})` };
    },
  });
}
