import { icon } from '../core/icons';
import { CURRENCY_SYMBOLS, EXEMPTION_CATEGORY_LABELS, calcAccountSummary, escapeHtml } from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  downloadPdfDocument,
  printHtmlDocument,
} from '../core/printEngine';
import { openQuickEntryModal } from '../core/quickEntryModal';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type { CurrencyCode } from '../core/types';
import {
  bindCommunityContributionsEvents,
  renderCommunityContributionsPanelHtml,
} from './communityContributionsPanel';

let activeTab: 'ledger' | 'contributions' | 'donors' = 'ledger';
let viewMode: 'students' | 'families' = 'students';
let dirFilter: 'all' | 'alayh' | 'lahu' | 'zero' = 'all';
let searchQuery = '';
let activeFinOutsideHandler: ((e: MouseEvent) => void) | null = null;
let activeFinKeyHandler: ((e: KeyboardEvent) => void) | null = null;

function cleanupFinMenuListeners() {
  if (activeFinOutsideHandler) {
    document.removeEventListener('click', activeFinOutsideHandler);
    activeFinOutsideHandler = null;
  }
  if (activeFinKeyHandler) {
    document.removeEventListener('keydown', activeFinKeyHandler);
    activeFinKeyHandler = null;
  }
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeWaPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.length === 9 && digits.startsWith('7')) return `967${digits}`;
  if (digits.length === 10 && digits.startsWith('07')) return `967${digits.slice(1)}`;
  return digits;
}

function formatDirText(absBal: number, dir: 'alayh' | 'lahu' | 'zero', sym: string): string {
  if (dir === 'alayh') return `<span class="status-text status-danger tabular-nums">عليه: ${absBal.toLocaleString()} ${escapeHtml(sym)}</span>`;
  if (dir === 'lahu') return `<span class="status-text status-success tabular-nums">له: ${absBal.toLocaleString()} ${escapeHtml(sym)}</span>`;
  return `<span class="status-text status-muted tabular-nums">خالص</span>`;
}

let autoBillCheckedThisRender = false;

export function renderFinanceView(container: HTMLElement) {
  if (!autoBillCheckedThisRender) {
    autoBillCheckedThisRender = true;
    queueMicrotask(() => {
      autoBillCheckedThisRender = false;
      const autoRes = store.maybeRunAutoCommunityBilling();
      if (autoRes.ran && autoRes.billedCount && autoRes.billedCount > 0) {
        showToast(`تم توليد المساهمة المجتمعية تلقائياً لشهر ${autoRes.period} (${autoRes.billedCount} طالب)`);
      }
    });
  }
  const s = store.state;
  const cur = s.selectedCurrency;
  const sym = CURRENCY_SYMBOLS[cur];
  const byCur = s.financeAccounts.filter((a) => a.currency === cur);

  let totAlayh = 0;
  let totLahu = 0;
  let totPaid = 0;
  let totWaivers = 0;

  for (const acc of byCur) {
    const sum = calcAccountSummary(acc.entries);
    if (sum.dir === 'alayh') totAlayh += sum.absBal;
    if (sum.dir === 'lahu') totLahu += sum.absBal;
    totPaid += sum.paid;
    totWaivers += sum.waivers;
  }

  const buildLedgerResults = () => {
    const q = searchQuery.trim().toLowerCase();

    if (viewMode === 'families') {
      const famMap: Record<
        string,
        { guardian: string; phone: string; firstStudentId: string; kids: string[]; debit: number; paid: number; waivers: number; net: number }
      > = {};
      for (const acc of byCur) {
        const st = s.students.find((x) => x.id === acc.studentId);
        if (!st) continue;
        const key = st.guardianPhone;
        if (!famMap[key]) {
          famMap[key] = {
            guardian: st.guardianName,
            phone: st.guardianPhone,
            firstStudentId: st.id,
            kids: [],
            debit: 0,
            paid: 0,
            waivers: 0,
            net: 0,
          };
        }
        const sum = calcAccountSummary(acc.entries);
        famMap[key].kids.push(st.name);
        famMap[key].debit += sum.debit;
        famMap[key].paid += sum.paid;
        famMap[key].waivers += sum.waivers;
        famMap[key].net += sum.net;
      }

      const fams = Object.values(famMap).filter((f) => {
        const dir = f.net > 0 ? 'alayh' : f.net < 0 ? 'lahu' : 'zero';
        if (dirFilter !== 'all' && dir !== dirFilter) return false;
        if (q && !(f.guardian + f.phone + f.kids.join(' ')).toLowerCase().includes(q)) return false;
        return true;
      });

      const tableRows = fams
        .map((f) => {
          const dir = f.net > 0 ? 'alayh' : f.net < 0 ? 'lahu' : 'zero';
          return `
            <tr class="stu-row-compact">
              <td>
                <strong>${escapeHtml(f.guardian)}</strong>
                <div class="meta-line"><span>الأبناء: ${escapeHtml(f.kids.join('، '))}</span><span class="meta-sep">·</span><span class="tabular-nums">${escapeHtml(f.phone)}</span></div>
              </td>
              <td class="tabular-nums">${f.debit.toLocaleString()} ${escapeHtml(sym)}</td>
              <td class="tabular-nums status-success"><strong>${f.paid.toLocaleString()}</strong></td>
              <td class="tabular-nums status-purple"><strong>${f.waivers.toLocaleString()}</strong></td>
              <td>${formatDirText(Math.abs(f.net), dir, sym)}</td>
              <td><button type="button" class="btn btn-sm btn-primary" style="min-height:30px;padding:3px 9px;" data-voucher="receipt" data-voucher-stu="${escapeHtml(f.firstStudentId)}">دفعة عائلية</button></td>
            </tr>
          `;
        })
        .join('');

      const mobileRows = fams
        .map((f) => {
          const dir = f.net > 0 ? 'alayh' : f.net < 0 ? 'lahu' : 'zero';
          return `
            <div class="stu-mobile-row">
              <div class="stu-mobile-head">
                <div style="min-width:0;flex:1;">
                  <strong>${escapeHtml(f.guardian)}</strong>
                  <div class="meta-line"><span>${escapeHtml(f.kids.join('، '))}</span><span class="meta-sep">·</span><span class="tabular-nums">${escapeHtml(f.phone)}</span></div>
                </div>
                ${formatDirText(Math.abs(f.net), dir, sym)}
              </div>
              <div class="stu-mobile-meta">
                <div class="tabular-nums">مستحق: ${f.debit.toLocaleString()} · محصّل: <span class="status-success">${f.paid.toLocaleString()}</span>${f.waivers ? ` · إعفاء: <span class="status-purple">${f.waivers.toLocaleString()}</span>` : ''}</div>
                <button type="button" class="btn btn-sm btn-primary" style="min-height:30px;padding:3px 9px;" data-voucher="receipt" data-voucher-stu="${escapeHtml(f.firstStudentId)}">دفعة عائلية</button>
              </div>
            </div>
          `;
        })
        .join('');

      return { count: fams.length, tableRows, mobileRows };
    }

    const items = byCur.filter((acc) => {
      const st = s.students.find((x) => x.id === acc.studentId);
      if (!st) return false;
      const sum = calcAccountSummary(acc.entries);
      if (dirFilter !== 'all' && sum.dir !== dirFilter) return false;
      if (q && !(st.name + st.id + st.guardianName + st.guardianPhone).toLowerCase().includes(q)) return false;
      return true;
    });

    const tableRows = items
      .map((acc) => {
        const st = s.students.find((x) => x.id === acc.studentId)!;
        const sum = calcAccountSummary(acc.entries);
        return `
          <tr class="stu-row-compact">
            <td>
              <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
              <div class="meta-line">
                <span class="tabular-nums">${escapeHtml(st.id)}</span>
                <span class="meta-sep">·</span>
                <span>${escapeHtml(st.guardianName)}</span>
                ${
                  st.exemptionCategory && st.exemptionCategory !== 'none'
                    ? `<span class="meta-sep">·</span><span class="status-text status-purple">${escapeHtml(EXEMPTION_CATEGORY_LABELS[st.exemptionCategory])}</span>`
                    : ''
                }
              </div>
            </td>
            <td>
              <span class="tabular-nums"><strong>${sum.debit.toLocaleString()}</strong> ${escapeHtml(sym)}</span>
              <div class="meta-line"><span>${escapeHtml(acc.installments)}</span></div>
            </td>
            <td class="tabular-nums status-success"><strong>${sum.paid.toLocaleString()}</strong></td>
            <td class="tabular-nums status-purple"><strong>${sum.waivers ? sum.waivers.toLocaleString() : '—'}</strong></td>
            <td>${formatDirText(sum.absBal, sum.dir, sym)}</td>
            <td>
              <div class="toolbar-group" style="gap:4px;flex-wrap:nowrap;">
                <button type="button" class="btn btn-sm" style="min-height:30px;padding:3px 8px;" data-stmt-id="${escapeHtml(st.id)}">كشف</button>
                ${sum.dir === 'alayh' ? `<button type="button" class="btn btn-sm btn-primary" style="min-height:30px;padding:3px 8px;" data-voucher="receipt" data-voucher-stu="${escapeHtml(st.id)}">قبض</button>` : ''}
                ${sum.dir === 'lahu' ? `<button type="button" class="btn btn-sm btn-success" style="min-height:30px;padding:3px 8px;" data-voucher="refund" data-voucher-stu="${escapeHtml(st.id)}">رد</button>` : ''}
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    const mobileRows = items
      .map((acc) => {
        const st = s.students.find((x) => x.id === acc.studentId)!;
        const sum = calcAccountSummary(acc.entries);
        return `
          <div class="stu-mobile-row">
            <div class="stu-mobile-head">
              <div style="min-width:0;flex:1;">
                <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
                <div class="meta-line">
                  <span class="tabular-nums">${escapeHtml(st.id)}</span>
                  <span class="meta-sep">·</span>
                  <span>${escapeHtml(st.guardianName)}</span>
                </div>
              </div>
              ${formatDirText(sum.absBal, sum.dir, sym)}
            </div>
            <div class="stu-mobile-meta">
              <div class="tabular-nums">مستحق: ${sum.debit.toLocaleString()} · محصّل: <span class="status-success">${sum.paid.toLocaleString()}</span></div>
              <div class="stu-mobile-actions">
                <button type="button" class="btn btn-sm" style="min-height:30px;padding:3px 8px;" data-stmt-id="${escapeHtml(st.id)}">كشف</button>
                ${sum.dir === 'alayh' ? `<button type="button" class="btn btn-sm btn-primary" style="min-height:30px;padding:3px 8px;" data-voucher="receipt" data-voucher-stu="${escapeHtml(st.id)}">قبض</button>` : ''}
                ${sum.dir === 'lahu' ? `<button type="button" class="btn btn-sm btn-success" style="min-height:30px;padding:3px 8px;" data-voucher="refund" data-voucher-stu="${escapeHtml(st.id)}">رد</button>` : ''}
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    return { count: items.length, tableRows, mobileRows };
  };

  const renderLedgerZoneHtml = () => {
    const { tableRows, mobileRows } = buildLedgerResults();
    return `
      <div class="table-wrap stu-desktop-table">
        <table class="data-table">
          <thead>
            <tr>
              <th>${viewMode === 'families' ? 'ولي الأمر والأبناء' : 'الطالب'}</th>
              <th>الاستحقاق</th>
              <th>المحصّل</th>
              <th>الإعفاءات</th>
              <th>الذمة (له / عليه)</th>
              <th style="width: 126px;">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows || `<tr><td colspan="6" style="text-align: center; padding: 22px; color: var(--text-muted);">لا توجد حسابات بهذه العملة أو التصفية</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="stu-mobile-list">
        ${mobileRows || `<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:var(--text-sm);">لا توجد حسابات مطابقة للتصفية</div>`}
      </div>
    `;
  };

  cleanupFinMenuListeners();
  let tabBodyHtml = '';

  if (activeTab === 'ledger') {
    const initialCount = buildLedgerResults().count;
    tabBodyHtml = `
      <section class="surface-card">
        <div class="stu-toolbar">
          <div class="stu-toolbar-start">
            <input id="fin-search" type="search" class="ctrl" value="${escapeHtml(searchQuery)}" placeholder="بحث بالطالب أو ولي الأمر أو الهاتف..." aria-label="بحث في الحسابات المالية" />
            <select id="fin-mode" class="ctrl" aria-label="نمط العرض">
              <option value="students" ${viewMode === 'students' ? 'selected' : ''}>طلاب</option>
              <option value="families" ${viewMode === 'families' ? 'selected' : ''}>عائلات</option>
            </select>
            <select id="fin-dir" class="ctrl" aria-label="تصفية اتجاه الذمة">
              <option value="all" ${dirFilter === 'all' ? 'selected' : ''}>كل الذمم</option>
              <option value="alayh" ${dirFilter === 'alayh' ? 'selected' : ''}>عليه فقط</option>
              <option value="lahu" ${dirFilter === 'lahu' ? 'selected' : ''}>له فقط</option>
              <option value="zero" ${dirFilter === 'zero' ? 'selected' : ''}>خالص فقط</option>
            </select>
          </div>
          <div class="stu-toolbar-end">
            <div class="stu-more-wrap">
              <button type="button" class="btn btn-sm" id="btn-fin-more" aria-expanded="false" aria-haspopup="menu">
                <span>المزيد</span>${icon('chevronDown', 13)}
              </button>
              <div class="stu-more-menu" id="fin-more-menu" role="menu">
                <button type="button" class="stu-more-item" data-voucher="refund" role="menuitem">
                  ${icon('finance', 14)}<span>سند صرف / رد فائض</span>
                </button>
                <button type="button" class="stu-more-item is-warn" id="fin-waiver-btn" role="menuitem">
                  ${icon('shield', 14)}<span>اعتماد إعفاء</span>
                </button>
                <button type="button" class="stu-more-item" id="fin-quick-collect-btn" role="menuitem">
                  ${icon('plus', 14)}<span>تحصيل سريع متتالي</span>
                </button>
                <button type="button" class="stu-more-item" id="fin-reminders-btn" role="menuitem">
                  ${icon('alert', 14)}<span>مطالبات واتساب</span>
                </button>
                <button type="button" class="stu-more-item" id="fin-zreport-btn" role="menuitem">
                  ${icon('check', 14)}<span>إغلاق الصندوق (Z-Report)</span>
                </button>
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" data-voucher="receipt">
              ${icon('plus', 14)}<span>سند قبض</span>
            </button>
          </div>
        </div>

        <div id="fin-results-count" class="meta-line" style="font-size:0.78rem;">
          <span>عرض <strong class="tabular-nums">${initialCount}</strong> حساب (${viewMode === 'families' ? 'مجمّع عائلي' : 'فردي'}) · العملة: ${escapeHtml(sym)}</span>
        </div>

        <div id="fin-results-zone">${renderLedgerZoneHtml()}</div>
      </section>
    `;
  } else if (activeTab === 'contributions') {
    tabBodyHtml = renderCommunityContributionsPanelHtml();
  } else {
    tabBodyHtml = `
      <section class="bento-equal-2">
        ${s.communityProjects
          .map((p) => {
            const pct = Math.min(100, Math.round((p.collected / p.target) * 100));
            return `
            <div class="surface-card">
              <div class="section-head">
                <strong style="font-size:0.92rem;">${escapeHtml(p.name)}</strong>
                <span class="status-text status-success tabular-nums">${pct}%</span>
              </div>
              <div class="meta-line tabular-nums">
                <span>المجمع: ${p.collected.toLocaleString()} / ${p.target.toLocaleString()} ر.ي</span>
                <span class="meta-sep">·</span>
                <span>المصروف: ${p.spent.toLocaleString()} ر.ي</span>
              </div>
              <div class="progress-track" style="height:6px;"><div class="progress-fill" style="width: ${pct}%; background: var(--success);"></div></div>
            </div>
          `;
          })
          .join('')}
      </section>

      <section class="surface-card">
        <div class="section-head">
          <h2 class="section-title">سجل الداعمين والمساهمات</h2>
          <button type="button" class="btn btn-sm btn-primary" id="fin-add-donor-btn">${icon('plus', 14)}<span>تسجيل مساهمة</span></button>
        </div>

        <div class="table-wrap stu-desktop-table">
          <table class="data-table">
            <thead>
              <tr>
                <th>الداعم</th>
                <th>النوع</th>
                <th>الوصف</th>
                <th>القيمة</th>
                <th>المشروع</th>
              </tr>
            </thead>
            <tbody>
              ${s.communityDonors
                .map(
                  (d) => `
                <tr class="stu-row-compact">
                  <td><strong>${escapeHtml(d.name)}</strong></td>
                  <td><span class="status-text ${d.kind.includes('عينية') ? 'status-purple' : 'status-success'}">${escapeHtml(d.kind)}</span></td>
                  <td>${escapeHtml(d.desc)}</td>
                  <td class="tabular-nums"><strong>${d.amount.toLocaleString()} ${escapeHtml(CURRENCY_SYMBOLS[d.currency])}</strong></td>
                  <td>${escapeHtml(d.project)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <div class="stu-mobile-list">
          ${s.communityDonors
            .map(
              (d) => `
            <div class="stu-mobile-row">
              <div class="stu-mobile-head">
                <strong>${escapeHtml(d.name)}</strong>
                <strong class="tabular-nums">${d.amount.toLocaleString()} ${escapeHtml(CURRENCY_SYMBOLS[d.currency])}</strong>
              </div>
              <div class="meta-line">
                <span class="${d.kind.includes('عينية') ? 'status-purple' : 'status-success'}">${escapeHtml(d.kind)}</span>
                <span class="meta-sep">·</span>
                <span>${escapeHtml(d.desc)}</span>
                <span class="meta-sep">·</span>
                <span>${escapeHtml(d.project)}</span>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  container.innerHTML = `
    <section class="stu-filter-bar">
      <div class="segmented" role="tablist" aria-label="أقسام المساهمات والمالية">
        <button type="button" class="seg-btn ${activeTab === 'ledger' ? 'active' : ''}" data-fin-tab="ledger">ذمم الطلاب والعائلات</button>
        <button type="button" class="seg-btn ${activeTab === 'contributions' ? 'active' : ''}" data-fin-tab="contributions">المساهمة الشهرية</button>
        <button type="button" class="seg-btn ${activeTab === 'donors' ? 'active' : ''}" data-fin-tab="donors">التبرعات والمشاريع</button>
      </div>

      <div class="toolbar-group" style="gap: 8px;">
        <div class="meta-line" style="font-size: 0.78rem;">
          <span class="status-danger tabular-nums">عليه: <strong>${totAlayh.toLocaleString()}</strong></span>
          <span class="meta-sep">·</span>
          <span class="status-success tabular-nums">له: <strong>${totLahu.toLocaleString()}</strong></span>
          <span class="meta-sep">·</span>
          <span class="tabular-nums">المحصّل: <strong>${totPaid.toLocaleString()}</strong></span>
          <span class="meta-sep">·</span>
          <span class="status-purple tabular-nums">إعفاء: <strong>${totWaivers.toLocaleString()}</strong> ${escapeHtml(sym)}</span>
        </div>
        <select id="fin-currency-select" class="ctrl" style="min-height:32px;padding:3px 8px;font-size:0.8rem;" aria-label="تصفية العملة">
          <option value="YER" ${cur === 'YER' ? 'selected' : ''}>ر.ي (YER)</option>
          <option value="SAR" ${cur === 'SAR' ? 'selected' : ''}>ر.س (SAR)</option>
          <option value="USD" ${cur === 'USD' ? 'selected' : ''}>$ (USD)</option>
        </select>
      </div>
    </section>

    ${tabBodyHtml}
  `;

  const wireLedgerRows = () => {
    const zone = document.getElementById('fin-results-zone');
    if (!zone) return;
    zone.querySelectorAll<HTMLButtonElement>('[data-stmt-id]').forEach((btn) => {
      btn.addEventListener('click', () => openStatementModal(btn.dataset.stmtId!));
    });
    zone.querySelectorAll<HTMLButtonElement>('[data-voucher]').forEach((btn) => {
      btn.addEventListener('click', () => openVoucherModal(btn.dataset.voucher as 'receipt' | 'refund', btn.dataset.voucherStu));
    });
  };

  const refreshLedgerOnly = () => {
    const zone = document.getElementById('fin-results-zone');
    const countEl = document.getElementById('fin-results-count');
    if (zone) zone.innerHTML = renderLedgerZoneHtml();
    if (countEl) {
      const latestCount = buildLedgerResults().count;
      countEl.innerHTML = `<span>عرض <strong class="tabular-nums">${latestCount}</strong> حساب (${viewMode === 'families' ? 'مجمّع عائلي' : 'فردي'}) · العملة: ${escapeHtml(sym)}</span>`;
    }
    wireLedgerRows();
  };

  wireLedgerRows();

  container.querySelectorAll<HTMLButtonElement>('[data-fin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.finTab as 'ledger' | 'contributions' | 'donors';
      renderFinanceView(container);
    });
  });

  if (activeTab === 'contributions') {
    bindCommunityContributionsEvents(container, () => renderFinanceView(container));
  }

  document.getElementById('fin-currency-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value as CurrencyCode;
    store.update((draft) => {
      draft.selectedCurrency = val;
    });
  });

  const searchInput = document.getElementById('fin-search') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    refreshLedgerOnly();
  });

  document.getElementById('fin-mode')?.addEventListener('change', (e) => {
    viewMode = (e.target as HTMLSelectElement).value as 'students' | 'families';
    renderFinanceView(container);
  });
  document.getElementById('fin-dir')?.addEventListener('change', (e) => {
    dirFilter = (e.target as HTMLSelectElement).value as typeof dirFilter;
    refreshLedgerOnly();
  });

  // More menu
  const moreBtn = document.getElementById('btn-fin-more');
  const moreMenu = document.getElementById('fin-more-menu');
  const closeMoreMenu = () => {
    moreMenu?.classList.remove('open');
    moreBtn?.setAttribute('aria-expanded', 'false');
  };
  moreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = moreMenu?.classList.toggle('open') ?? false;
    moreBtn.setAttribute('aria-expanded', String(isOpen));
  });
  activeFinOutsideHandler = (e: MouseEvent) => {
    if (!moreMenu?.contains(e.target as Node) && e.target !== moreBtn) {
      closeMoreMenu();
    }
  };
  activeFinKeyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeMoreMenu();
  };
  document.addEventListener('click', activeFinOutsideHandler);
  document.addEventListener('keydown', activeFinKeyHandler);

  // Toolbar voucher buttons (outside results zone)
  container.querySelectorAll<HTMLButtonElement>('.stu-toolbar [data-voucher]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeMoreMenu();
      openVoucherModal(btn.dataset.voucher as 'receipt' | 'refund', btn.dataset.voucherStu);
    });
  });

  document.getElementById('fin-waiver-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    openWaiverModal();
  });
  document.getElementById('fin-zreport-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    openZReportModal();
  });
  document.getElementById('fin-quick-collect-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    openQuickCollectModal();
  });
  document.getElementById('fin-reminders-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    openRemindersModal();
  });

  document.getElementById('fin-add-donor-btn')?.addEventListener('click', openDonorModal);
}

function openQuickCollectModal() {
  const cur = store.state.selectedCurrency;
  const sym = CURRENCY_SYMBOLS[cur];
  const byCur = store.state.financeAccounts.filter((a) => a.currency === cur);
  const qeItems = byCur.map((a) => {
    const st = store.state.students.find((x) => x.id === a.studentId);
    return {
      id: a.studentId,
      label: st?.name || a.studentId,
      sublabel: `${st?.grade || '—'} · ${st?.guardianPhone || 'بدون هاتف'}`,
      searchText: `${a.studentId} ${st?.guardianName || ''} ${st?.guardianPhone || ''}`,
      data: a.studentId,
    };
  });

  openQuickEntryModal<string>({
    title: `تحصيل سريع متتالي (${sym})`,
    items: qeItems,
    searchPlaceholder: 'ابحث بالطالب أو ولي الأمر أو الهاتف...',
    saveLabel: 'قبض',
    saveNextLabel: 'قبض والتالي',
    maxWidth: '560px',
    getHeaderMeta: (item) => {
      const acc = store.state.financeAccounts.find((a) => a.studentId === item.data);
      if (!acc) return '';
      const sum = calcAccountSummary(acc.entries);
      if (sum.dir === 'alayh') return `<span class="status-text status-danger tabular-nums">عليه ${sum.absBal.toLocaleString()} ${escapeHtml(sym)}</span>`;
      if (sum.dir === 'lahu') return `<span class="status-text status-success tabular-nums">له ${sum.absBal.toLocaleString()} ${escapeHtml(sym)}</span>`;
      return `<span class="status-text status-success">خالص الذمة</span>`;
    },
    renderBody: (item) => {
      const acc = store.state.financeAccounts.find((a) => a.studentId === item.data);
      const sum = acc ? calcAccountSummary(acc.entries) : { absBal: 0, dir: 'zero' as const };
      const suggested = sum.dir === 'alayh' ? sum.absBal : 0;
      return `
        <div class="form-grid">
          <div class="form-field">
            <label for="fin-qe-amount">المبلغ المقبوض (${escapeHtml(sym)})</label>
            <input id="fin-qe-amount" type="number" min="0" class="ctrl tabular-nums" value="${suggested}" />
          </div>
          <div class="form-field">
            <label for="fin-qe-cashbox">الصندوق / المحفظة</label>
            <select id="fin-qe-cashbox" class="ctrl">
              <option>الصندوق النقدي الرئيسي</option>
              <option>محفظة جوالي / الكريمي</option>
              <option>حساب البنك الأهلي</option>
            </select>
          </div>
        </div>
        <div class="form-field">
          <label for="fin-qe-cat">البند</label>
          <select id="fin-qe-cat" class="ctrl">
            <option>قسط المساهمة المجتمعية</option>
            <option>غرامة كتاب تالف/مفقود</option>
            <option>رسوم أخرى</option>
          </select>
        </div>
      `;
    },
    onSave: (item, bodyEl) => {
      const amount = Number(bodyEl.querySelector<HTMLInputElement>('#fin-qe-amount')?.value || 0);
      if (!amount || amount <= 0) {
        return { ok: false, error: 'أدخل مبلغاً صحيحاً أكبر من الصفر أو استخدم زر «التالي» للتخطي' };
      }
      const cashbox = bodyEl.querySelector<HTMLSelectElement>('#fin-qe-cashbox')?.value || 'الصندوق النقدي الرئيسي';
      const cat = bodyEl.querySelector<HTMLSelectElement>('#fin-qe-cat')?.value || 'قسط المساهمة المجتمعية';
      const vNo = Math.floor(3000 + Math.random() * 900);
      store.update((draft) => {
        const acc = draft.financeAccounts.find((a) => a.studentId === item.data);
        if (!acc) return;
        acc.entries.push({
          id: `V-${vNo}`,
          date: getTodayIso(),
          desc: `سند قبض #${vNo} - ${cat} (${cashbox})`,
          debit: 0,
          credit: amount,
          type: 'payment',
          voided: false,
        });
        store.addAudit(false, 'تحصيل سريع متتالي (سند قبض)', item.label, '—', `${amount} ${sym}`, cat);
      });
      return { ok: true, message: `تم قبض ${amount.toLocaleString()} ${sym} من (${item.label}) — سند #${vNo}` };
    },
  });
}

function openStatementModal(studentId: string) {
  const st = store.state.students.find((x) => x.id === studentId);
  const acc = store.state.financeAccounts.find((a) => a.studentId === studentId);
  if (!st || !acc) return;
  const sym = CURRENCY_SYMBOLS[acc.currency];
  const sum = calcAccountSummary(acc.entries);

  let running = 0;
  const rowsHtml = acc.entries
    .map((e) => {
      if (!e.voided) running += e.debit - e.credit;
      const dir = running > 0 ? 'alayh' : running < 0 ? 'lahu' : 'zero';
      return `
      <tr class="${e.voided ? 'row-void' : ''}">
        <td class="tabular-nums">${escapeHtml(e.date)}</td>
        <td><strong>${escapeHtml(e.desc)}</strong> ${e.voided ? '<span class="status-danger">(ملغى بقيد عكسي)</span>' : ''}</td>
        <td class="tabular-nums status-danger">${e.debit ? e.debit.toLocaleString() : '—'}</td>
        <td class="tabular-nums status-success">${e.credit ? e.credit.toLocaleString() : '—'}</td>
        <td>${formatDirText(Math.abs(running), dir, sym)}</td>
        <td>
          ${
            !e.voided && e.type === 'payment'
              ? `<button type="button" class="btn btn-sm btn-danger" data-void-entry="${e.id}">عكس سند</button>`
              : '—'
          }
        </td>
      </tr>
    `;
    })
    .join('');

  const buildStatementPrintableHtml = () => {
    let run = 0;
    const printRows = acc.entries
      .map((e) => {
        if (!e.voided) run += e.debit - e.credit;
        const dirLabel = run > 0 ? `عليه ${Math.abs(run).toLocaleString()}` : run < 0 ? `له ${Math.abs(run).toLocaleString()}` : '0';
        return `
          <tr style="${e.voided ? 'text-decoration:line-through;opacity:0.6;' : ''}">
            <td class="tabular-nums">${escapeHtml(e.date)}</td>
            <td style="text-align:right;">${escapeHtml(e.desc)}</td>
            <td class="tabular-nums">${e.debit ? e.debit.toLocaleString() : '—'}</td>
            <td class="tabular-nums">${e.credit ? e.credit.toLocaleString() : '—'}</td>
            <td class="tabular-nums">${dirLabel} ${escapeHtml(sym)}</td>
          </tr>
        `;
      })
      .join('');
    return `
      ${buildOfficialHeaderHtml({
        letterhead: store.state.letterhead,
        title: `كشف حساب طالب تفصيلي`,
        subtitle: `${st.name} (${st.id}) · ${st.grade} · ولي الأمر: ${st.guardianName} (${st.guardianPhone})`,
        refCode: `STMT-${st.id}-${getTodayIso()}`,
      })}
      <table>
        <thead><tr><th>التاريخ</th><th>البيان</th><th>عليه</th><th>له</th><th>الرصيد</th></tr></thead>
        <tbody>${printRows}</tbody>
      </table>
      <p style="margin-top:10px;font-weight:800;">
        الصافي النهائي: ${sum.dir === 'alayh' ? `عليه ${sum.absBal.toLocaleString()} ${escapeHtml(sym)}` : sum.dir === 'lahu' ? `له ${sum.absBal.toLocaleString()} ${escapeHtml(sym)}` : 'خالص الذمة (0)'}
      </p>
      ${buildOfficialFooterHtml(['أمين الصندوق', 'المحاسب المالي', 'مدير المدرسة'], true)}
    `;
  };

  openModal(
    `كشف حساب تفصيلي · ${st.name}`,
    `
      <div class="notice-banner ${sum.dir === 'zero' ? 'notice-success' : 'notice-warning'}">
        <span>
          ${
            sum.dir === 'zero'
              ? 'الطالب خالص الذمة ومسموح بنقله أو طباعة شهادته.'
              : `تنبيه: الطالب ${sum.dir === 'alayh' ? 'عليه' : 'له'} ${sum.absBal.toLocaleString()} ${escapeHtml(sym)} يجب تصفيتها قبل النقل.`
          }
        </span>
        <div class="toolbar-group" style="gap:6px;">
          <button type="button" class="btn btn-sm" id="stmt-print-btn">${icon('print', 14)}<span>طباعة</span></button>
          <button type="button" class="btn btn-sm btn-primary" id="stmt-pdf-btn">تحميل PDF</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>التاريخ</th><th>البيان</th><th>عليه</th><th>له</th><th>الرصيد التراكمي</th><th>رقابة</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `,
    '760px'
  );

  document.getElementById('stmt-print-btn')?.addEventListener('click', () => {
    const printed = printHtmlDocument({
      title: `كشف حساب - ${st.name}`,
      bodyHtml: buildStatementPrintableHtml(),
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast(printed ? `تم تجهيز كشف حساب (${st.name}) وفتح نافذة الطباعة` : 'تعذر فتح نافذة الطباعة');
  });

  document.getElementById('stmt-pdf-btn')?.addEventListener('click', async () => {
    const ok = await downloadPdfDocument(`statement-${st.id}.pdf`, {
      title: `كشف حساب - ${st.name}`,
      bodyHtml: buildStatementPrintableHtml(),
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast(ok ? `تم تنزيل ملف PDF لكشف حساب (${st.name})` : 'تعذر توليد ملف PDF حالياً');
  });

  document.querySelectorAll<HTMLButtonElement>('[data-void-entry]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const entryId = btn.dataset.voidEntry!;
      const entry = acc.entries.find((x) => x.id === entryId);
      if (!entry) return;
      store.update((draft) => {
        const targetAcc = draft.financeAccounts.find((a) => a.studentId === studentId);
        const targetEntry = targetAcc?.entries.find((x) => x.id === entryId);
        if (!targetAcc || !targetEntry) return;
        targetEntry.voided = true;
        targetAcc.entries.push({
          id: `REV-${Date.now()}`,
          date: getTodayIso(),
          desc: `قيد عكسي لـ (${targetEntry.desc})`,
          debit: 0,
          credit: 0,
          type: 'reversal',
          voided: false,
        });
        store.addAudit(true, 'تنفيذ قيد عكسي لسند مالي', `${st.name} · ${targetEntry.desc}`, `${targetEntry.credit} ${sym}`, 'ملغى بقيد عكسي', 'مراجعة مالية محاسبية');
      });
      showToast('تم تنفيذ القيد العكسي وتوثيقه في التدقيق دون حذف السند الأصلي');
      openStatementModal(studentId);
    });
  });
}

function openVoucherModal(type: 'receipt' | 'refund', preselectId?: string) {
  const cur = store.state.selectedCurrency;
  const sym = CURRENCY_SYMBOLS[cur];
  const byCur = store.state.financeAccounts.filter((a) => a.currency === cur);

  openModal(
    type === 'receipt' ? 'إصدار سند قبض رسمي' : 'إصدار سند صرف / رد فائض',
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="vc-student">الطالب</label>
          <select id="vc-student" class="ctrl">
            ${byCur
              .map((a) => {
                const st = store.state.students.find((x) => x.id === a.studentId);
                return `<option value="${a.studentId}" ${a.studentId === preselectId ? 'selected' : ''}>${escapeHtml(st?.name || a.studentId)}</option>`;
              })
              .join('')}
          </select>
        </div>
        <div class="form-field">
          <label for="vc-cashbox">الصندوق / المحفظة</label>
          <select id="vc-cashbox" class="ctrl">
            <option>الصندوق النقدي الرئيسي</option>
            <option>محفظة جوالي / الكريمي</option>
            <option>حساب البنك الأهلي</option>
          </select>
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="vc-amount">المبلغ (${escapeHtml(sym)})</label>
          <input id="vc-amount" type="number" class="ctrl tabular-nums" value="3000" />
        </div>
        <div class="form-field">
          <label for="vc-cat">البند</label>
          <select id="vc-cat" class="ctrl">
            <option>قسط المساهمة المجتمعية</option>
            <option>غرامة كتاب تالف/مفقود</option>
            <option>رد فائض رصيد دائن (له)</option>
          </select>
        </div>
      </div>
      <button type="button" class="btn btn-primary" id="vc-save-btn">حفظ السند ومعاينة الإيصال</button>
    `
  );

  document.getElementById('vc-save-btn')?.addEventListener('click', () => {
    const id = (document.getElementById('vc-student') as HTMLSelectElement).value;
    const amount = Number((document.getElementById('vc-amount') as HTMLInputElement).value);
    const cashbox = (document.getElementById('vc-cashbox') as HTMLSelectElement).value;
    const cat = (document.getElementById('vc-cat') as HTMLSelectElement).value;
    if (!amount || amount <= 0) {
      showToast('يرجى إدخال مبلغ صحيح أكبر من الصفر');
      return;
    }
    const st = store.state.students.find((x) => x.id === id);
    const vNo = Math.floor(3000 + Math.random() * 900);

    store.update((draft) => {
      const acc = draft.financeAccounts.find((a) => a.studentId === id);
      if (!acc) return;
      if (type === 'receipt') {
        acc.entries.push({
          id: `V-${vNo}`,
          date: getTodayIso(),
          desc: `سند قبض #${vNo} - ${cat} (${cashbox})`,
          debit: 0,
          credit: amount,
          type: 'payment',
          voided: false,
        });
      } else {
        acc.entries.push({
          id: `V-${vNo}`,
          date: getTodayIso(),
          desc: `سند صرف/رد فائض #${vNo} (${cashbox})`,
          debit: amount,
          credit: 0,
          type: 'refund',
          voided: false,
        });
      }
      store.addAudit(false, type === 'receipt' ? `إصدار سند قبض #${vNo}` : `إصدار سند صرف #${vNo}`, st?.name || id, '—', `${amount.toLocaleString()} ${sym}`, cat);
    });

    const bal = store.getStudentBalance(id);
    const receiptHtml = `
      <div style="width: 72mm; margin: 0 auto; background: #fff; color: #0f172a; border: 1px dashed #334155; padding: 10px; border-radius: 4px; font-size: 0.78rem;">
        <div style="text-align: center; font-weight: 800; font-size: 0.88rem;">${escapeHtml(store.state.letterhead.school)}</div>
        <div style="text-align: center; margin-bottom: 6px; font-weight: 700;">${type === 'receipt' ? 'سند قبض مساهمة مجتمعية' : 'سند صرف / رد فائض'} #${vNo}</div>
        <hr style="border: none; border-top: 1px dashed #64748b; margin: 6px 0;" />
        <div>التاريخ: ${escapeHtml(new Date().toLocaleDateString('ar-YE-u-nu-latn'))}</div>
        <div>الطالب: <strong>${escapeHtml(st?.name || id)}</strong></div>
        <div>الصف: ${escapeHtml(st?.grade || '—')}</div>
        <div>البند: ${escapeHtml(cat)}</div>
        <div>الصندوق: ${escapeHtml(cashbox)}</div>
        <hr style="border: none; border-top: 1px dashed #64748b; margin: 6px 0;" />
        <div style="text-align: center; font-weight: 800; font-size: 1rem;">المبلغ: ${amount.toLocaleString()} ${escapeHtml(sym)}</div>
        <div style="text-align: center; margin-top: 4px; font-weight: 700;">
          المتبقي: ${bal.dir === 'alayh' ? 'عليه ' : bal.dir === 'lahu' ? 'له ' : 'خالص الذمة '}${bal.absBal.toLocaleString()} ${escapeHtml(bal.sym)}
        </div>
        <div style="margin-top: 14px; text-align: center; font-size: 0.68rem; color: #475569;">توقيع أمين الصندوق: ______________</div>
      </div>
    `;
    openModal(
      `إيصال حراري 80mm · #${vNo}`,
      `
        <div style="display:flex;justify-content:center;">${receiptHtml}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" id="th-print-btn" style="flex:1;">طباعة على الطابعة الحرارية</button>
          <button type="button" class="btn" id="th-pdf-btn">تحميل PDF</button>
        </div>
      `,
      '400px'
    );
    document.getElementById('th-print-btn')?.addEventListener('click', () => {
      const printed = printHtmlDocument({
        title: `إيصال #${vNo} - ${st?.name || id}`,
        bodyHtml: receiptHtml,
        paperSize: '80mm',
        orientation: 'portrait',
        marginMm: 2,
      });
      closeModal();
      showToast(printed ? `تم تجهيز الإيصال #${vNo} وفتح نافذة الطباعة` : 'تعذر فتح نافذة الطباعة — استخدم زر «تحميل PDF»');
    });
    document.getElementById('th-pdf-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      btn.disabled = true;
      btn.textContent = 'جاري...';
      try {
        const ok = await downloadPdfDocument(`receipt-${vNo}.pdf`, {
          title: `إيصال #${vNo} - ${st?.name || id}`,
          bodyHtml: receiptHtml,
          paperSize: '80mm',
          orientation: 'portrait',
          marginMm: 2,
        });
        showToast(ok ? `تم تنزيل إيصال PDF #${vNo} بنجاح` : 'تعذر توليد ملف PDF للإيصال');
        if (ok) closeModal();
      } finally {
        btn.disabled = false;
        btn.textContent = 'تحميل PDF';
      }
    });
  });
}

function openWaiverModal() {
  const cur = store.state.selectedCurrency;
  const byCur = store.state.financeAccounts.filter((a) => a.currency === cur);
  openModal(
    'اعتماد إعفاء / تخفيض رسمي',
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="wv-stu">الطالب</label>
          <select id="wv-stu" class="ctrl">
            ${byCur
              .map((a) => {
                const st = store.state.students.find((x) => x.id === a.studentId);
                return `<option value="${a.studentId}">${escapeHtml(st?.name || a.studentId)}</option>`;
              })
              .join('')}
          </select>
        </div>
        <div class="form-field">
          <label for="wv-amt">مبلغ الإعفاء</label>
          <input id="wv-amt" type="number" class="ctrl tabular-nums" value="3000" />
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="wv-type">فئة الإعفاء</label>
          <select id="wv-type" class="ctrl">
            <option>أسر أشد فقراً</option>
            <option>يتيم</option>
            <option>أبناء المعلمين</option>
            <option>خصم الإخوة</option>
          </select>
        </div>
        <div class="form-field">
          <label for="wv-dec">رقم القرار الإلزامي</label>
          <input id="wv-dec" type="text" class="ctrl" value="DEC-2026-41" />
        </div>
      </div>
      <button type="button" class="btn btn-primary" id="wv-save-btn">اعتماد الإعفاء</button>
    `
  );
  document.getElementById('wv-save-btn')?.addEventListener('click', () => {
    const id = (document.getElementById('wv-stu') as HTMLSelectElement).value;
    const amt = Number((document.getElementById('wv-amt') as HTMLInputElement).value);
    const type = (document.getElementById('wv-type') as HTMLSelectElement).value;
    const dec = (document.getElementById('wv-dec') as HTMLInputElement).value.trim();
    if (!amt || amt <= 0 || !dec) {
      showToast('يرجى إدخال مبلغ الإعفاء ورقم القرار الإلزامي');
      return;
    }
    const st = store.state.students.find((x) => x.id === id);
    store.update((draft) => {
      const acc = draft.financeAccounts.find((a) => a.studentId === id);
      if (!acc) return;
      acc.entries.push({
        id: `W-${Date.now()}`,
        date: getTodayIso(),
        desc: `إعفاء معتمد (${type} - قرار ${dec})`,
        debit: 0,
        credit: amt,
        type: 'waiver',
        voided: false,
      });
      store.addAudit(true, 'اعتماد إعفاء مالي رسمي', st?.name || id, '—', `${amt.toLocaleString()} (${type})`, `قرار ${dec}`);
    });
    closeModal();
    showToast('تم اعتماد الإعفاء وخصمه من ذمة الطالب');
  });
}

function openRemindersModal() {
  const cur = store.state.selectedCurrency;
  const sym = CURRENCY_SYMBOLS[cur];
  const schoolName = store.state.letterhead.school;
  const overdue = store.state.financeAccounts
    .filter((a) => a.currency === cur)
    .map((acc) => {
      const st = store.state.students.find((x) => x.id === acc.studentId);
      const sum = calcAccountSummary(acc.entries);
      return st && sum.dir === 'alayh' ? { st, sum } : null;
    })
    .filter((x): x is { st: (typeof store.state.students)[number]; sum: ReturnType<typeof calcAccountSummary> } => Boolean(x));

  const rowsHtml = overdue.length
    ? overdue
        .map(({ st, sum }, idx) => {
          const msg = `السلام عليكم ولي أمر الطالب/ة ${st.name} (${st.grade})، نود تذكيركم بلطف بوجود رصيد متبقٍ قدره ${sum.absBal.toLocaleString()} ${sym} لصالح ${schoolName}. شاكرين تعاونكم الدائم.`;
          const waPhone = normalizeWaPhone(st.guardianPhone);
          const waHref = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}` : '';
          return `
            <div class="stu-mobile-row" style="display:flex;">
              <div class="stu-mobile-head">
                <div style="min-width:0;flex:1;">
                  <strong>${escapeHtml(st.name)}</strong>
                  <div class="meta-line"><span>${escapeHtml(st.guardianName)}</span><span class="meta-sep">·</span><span class="tabular-nums">${escapeHtml(st.guardianPhone || 'بدون رقم')}</span></div>
                </div>
                <span class="status-text status-danger tabular-nums">${sum.absBal.toLocaleString()} ${escapeHtml(sym)}</span>
              </div>
              <div class="toolbar-group" style="gap:6px;">
                ${waHref ? `<a href="${waHref}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-success" style="text-decoration:none;">فتح واتساب</a>` : `<span class="meta-line status-muted">لا يوجد هاتف صالح</span>`}
                <button type="button" class="btn btn-sm" data-copy-wa-idx="${idx}">نسخ الرسالة</button>
              </div>
            </div>
          `;
        })
        .join('')
    : `<div class="notice-banner notice-success">لا توجد ذمم متأخرة بهذه العملة (${escapeHtml(sym)}).</div>`;

  openModal(`مطالبات واتساب المهذبة (${overdue.length})`, `<div style="display:flex;flex-direction:column;gap:4px;">${rowsHtml}</div>`, '640px');

  document.querySelectorAll<HTMLButtonElement>('[data-copy-wa-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = overdue[Number(btn.dataset.copyWaIdx)];
      if (!item) return;
      const msg = `السلام عليكم ولي أمر الطالب/ة ${item.st.name} (${item.st.grade})، نود تذكيركم بلطف بوجود رصيد متبقٍ قدره ${item.sum.absBal.toLocaleString()} ${sym} لصالح ${schoolName}. شاكرين تعاونكم الدائم.`;
      void navigator.clipboard?.writeText(msg).then(
        () => showToast(`تم نسخ رسالة (${item.st.name})`),
        () => showToast('تعذر النسخ التلقائي — افتح واتساب مباشرة')
      );
    });
  });
}

function openZReportModal() {
  const currencies: CurrencyCode[] = ['YER', 'SAR', 'USD'];
  const summaryRows = currencies
    .map((code) => {
      const accs = store.state.financeAccounts.filter((a) => a.currency === code);
      let receipts = 0;
      let refunds = 0;
      for (const acc of accs) {
        for (const e of acc.entries) {
          if (e.voided) continue;
          if (e.type === 'payment') receipts += e.credit;
          if (e.type === 'refund') refunds += e.debit;
        }
      }
      const net = receipts - refunds;
      return { code, sym: CURRENCY_SYMBOLS[code], receipts, refunds, net, hasAccounts: accs.length > 0 };
    })
    .filter((r) => r.hasAccounts || r.receipts > 0 || r.refunds > 0);

  openModal(
    'إغلاق الصندوق اليومي (Z-Report)',
    `
      <div class="meta-line"><span>الأرقام محسوبة مباشرة من قيود السندات الفعلية غير الملغاة حسب كل عملة.</span></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>العملة</th><th>المقبوضات</th><th>المصروفات/الرد</th><th>الصافي المتوقع</th><th>النقد الفعلي</th><th>الفرق</th></tr></thead>
          <tbody>
            ${
              summaryRows.length
                ? summaryRows
                    .map(
                      (r) => `
                  <tr>
                    <td><strong>${escapeHtml(r.code)} (${escapeHtml(r.sym)})</strong></td>
                    <td class="tabular-nums status-success">${r.receipts.toLocaleString()}</td>
                    <td class="tabular-nums status-danger">${r.refunds.toLocaleString()}</td>
                    <td class="tabular-nums"><strong>${r.net.toLocaleString()}</strong></td>
                    <td><input type="number" class="ctrl tabular-nums" style="width:105px;min-height:32px;" data-zr-actual="${r.code}" data-zr-expected="${r.net}" value="${r.net}" aria-label="النقد الفعلي بعملة ${r.code}" /></td>
                    <td class="tabular-nums" id="zr-diff-${r.code}"><strong>0</strong></td>
                  </tr>
                `
                    )
                    .join('')
                : `<tr><td colspan="6" style="text-align:center;padding:18px;color:var(--text-muted);">لا توجد حركات مالية مسجلة حتى الآن.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-success" id="zr-confirm-btn">اعتماد إغلاق الصندوق اليومي</button>
    `,
    '720px'
  );

  document.querySelectorAll<HTMLInputElement>('[data-zr-actual]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const code = inp.dataset.zrActual!;
      const expected = Number(inp.dataset.zrExpected || 0);
      const actual = Number(inp.value || 0);
      const diff = actual - expected;
      const diffEl = document.getElementById(`zr-diff-${code}`);
      if (diffEl) {
        diffEl.innerHTML = `<strong class="${diff === 0 ? 'status-success' : 'status-danger'}">${diff > 0 ? '+' : ''}${diff.toLocaleString()}</strong>`;
      }
    });
  });

  document.getElementById('zr-confirm-btn')?.addEventListener('click', () => {
    const diffs = summaryRows.map((r) => {
      const inp = document.querySelector<HTMLInputElement>(`[data-zr-actual="${r.code}"]`);
      const actual = Number(inp?.value ?? r.net);
      const diff = actual - r.net;
      return `${r.code}: ${actual.toLocaleString()} (فرق ${diff})`;
    });
    store.update(() => {
      store.addAudit(true, 'إغلاق الصندوق اليومي (Z-Report)', 'الصندوق الرئيسي', 'مفتوح', 'مغلق', diffs.join(' · ') || 'لا توجد حركات');
    });
    closeModal();
    showToast('تم اعتماد إغلاق الصندوق اليومي وتوثيق الجرد الفعلي في سجل التدقيق');
  });
}

function openDonorModal() {
  openModal(
    'تسجيل مساهمة مجتمعية / عينية',
    `
      <div class="form-field"><label for="dn-name">اسم الداعم / الشريك</label><input id="dn-name" type="text" class="ctrl" placeholder="مؤسسة الخير للتنمية" /></div>
      <div class="form-grid">
        <div class="form-field">
          <label for="dn-kind">النوع</label>
          <select id="dn-kind" class="ctrl"><option value="نقدية">نقدية</option><option value="عينية (In-Kind)">عينية (In-Kind)</option></select>
        </div>
        <div class="form-field"><label for="dn-amt">القيمة (ر.ي)</label><input id="dn-amt" type="number" class="ctrl tabular-nums" value="150000" /></div>
      </div>
      <div class="form-field"><label for="dn-desc">الوصف</label><input id="dn-desc" type="text" class="ctrl" value="دعم صيانة المعمل" /></div>
      <button type="button" class="btn btn-primary" id="dn-save-btn">حفظ المساهمة</button>
    `
  );
  document.getElementById('dn-save-btn')?.addEventListener('click', () => {
    const name = (document.getElementById('dn-name') as HTMLInputElement).value.trim();
    const kind = (document.getElementById('dn-kind') as HTMLSelectElement).value as 'نقدية' | 'عينية (In-Kind)';
    const amount = Number((document.getElementById('dn-amt') as HTMLInputElement).value);
    const desc = (document.getElementById('dn-desc') as HTMLInputElement).value.trim();
    if (!name || !amount) {
      showToast('يرجى إدخال اسم الداعم والقيمة');
      return;
    }
    store.update((draft) => {
      draft.communityDonors.unshift({
        id: `D-${Date.now()}`,
        name,
        kind,
        desc: desc || 'مساهمة مجتمعية',
        amount,
        currency: 'YER',
        project: draft.communityProjects[0].name,
      });
      draft.communityProjects[0].collected += amount;
    });
    closeModal();
    showToast('تم تسجيل المساهمة المجتمعية وتحديث تقدم المشروع');
  });
}
