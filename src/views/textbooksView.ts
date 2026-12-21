import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  downloadPdfDocument,
  printHtmlDocument,
} from '../core/printEngine';
import { openQuickEntryModal } from '../core/quickEntryModal';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type { BookCustodyStatus } from '../core/types';
import { registerViewCleanup } from '../core/viewLifecycle';

let smartFilter: 'all' | 'backorder' | 'overdue' | 'lifecycle' = 'all';
let searchQuery = '';
const selectedIds = new Set<string>();
let activeMenuCleanup: (() => void) | null = null;

const CODE_MAP: Record<BookCustodyStatus, { txt: string; cls: string; label: string }> = {
  new: { txt: 'ج', cls: 'cell-info', label: 'مُسلّم (جديد)' },
  used: { txt: 'م', cls: 'cell-ok', label: 'مُسلّم (مستخدم)' },
  backorder: { txt: 'ن', cls: 'cell-warn', label: 'ناقص (بانتظار التوريد)' },
  returned: { txt: 'ر', cls: 'cell-ok', label: 'تم الإرجاع سليماً' },
  damaged: { txt: 'ت', cls: 'cell-danger', label: 'تالف / مفقود (عليه غرامة)' },
  none: { txt: '—', cls: '', label: 'غير مُسلّم بعد' },
};

function getFilteredStudents() {
  const s = store.state;
  const q = searchQuery.trim().toLowerCase();
  return s.students.filter((st) => {
    if (q && !st.name.toLowerCase().includes(q)) return false;
    const cust = s.textbookCustody[st.id] || {};
    const vals = Object.values(cust);
    if (smartFilter === 'backorder') return vals.includes('backorder');
    if (smartFilter === 'overdue') return vals.includes('damaged') || st.status === 'منقول';
    if (smartFilter === 'lifecycle') return st.status !== 'مستجد';
    return true;
  });
}

function renderResultsHtml(filtered: ReturnType<typeof getFilteredStudents>): string {
  const s = store.state;
  const subjects = s.textbookSubjects;

  if (!filtered.length) {
    return `<div class="meta-line" style="padding: 18px 8px; justify-content: center;"><span>لا يوجد طلاب مطابقون للبحث أو التصفية الحالية.</span></div>`;
  }

  const allSelected = filtered.length > 0 && filtered.every((st) => selectedIds.has(st.id));

  const desktopTable = `
    <div class="table-wrap stu-desktop-table">
      <table class="data-table">
        <thead>
          <tr>
            <th style="width: 36px;"><input type="checkbox" id="tb-select-all" ${allSelected ? 'checked' : ''} aria-label="تحديد الكل" /></th>
            <th class="sticky-right">الطالب وحالة القيد</th>
            ${subjects
              .map((sub) => {
                const low = sub.newStock + sub.usedStock < 3;
                return `
                <th style="text-align: center;">
                  <div>${escapeHtml(sub.name)}</div>
                  <div class="meta-line tabular-nums" style="justify-content: center; ${low ? 'color: var(--danger);' : ''}">
                    ${low ? 'عجز: ' : ''}ج ${sub.newStock} · م ${sub.usedStock}
                  </div>
                </th>
              `;
              })
              .join('')}
            <th>إجراءات</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map((st) => {
              const cust = s.textbookCustody[st.id] || {};
              const hasFine = Object.values(cust).includes('damaged');
              return `
              <tr class="stu-row-compact ${hasFine ? 'row-alert' : ''}">
                <td><input type="checkbox" class="tb-row-chk" data-id="${escapeHtml(st.id)}" ${selectedIds.has(st.id) ? 'checked' : ''} aria-label="تحديد ${escapeHtml(st.name)}" /></td>
                <td class="sticky-right">
                  <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
                  <div class="meta-line">
                    <span>${escapeHtml(st.status)}</span>
                    ${hasFine ? `<span class="meta-sep">·</span><span class="status-danger">إخلاء طرف معلق</span>` : ''}
                  </div>
                </td>
                ${subjects
                  .map((sub) => {
                    const status = cust[sub.key] || 'none';
                    const cfg = CODE_MAP[status];
                    return `
                    <td style="text-align: center;">
                      <button type="button" class="matrix-cell-btn ${cfg.cls}" data-tb-stu="${escapeHtml(st.id)}" data-tb-sub="${escapeHtml(sub.key)}" title="${escapeHtml(sub.name)}: ${escapeHtml(cfg.label)}" aria-label="${escapeHtml(st.name)} - ${escapeHtml(sub.name)}: ${escapeHtml(cfg.label)}">${cfg.txt}</button>
                    </td>
                  `;
                  })
                  .join('')}
                <td>
                  <div class="toolbar-group">
                    <button type="button" class="btn btn-sm" data-tb-qe="${escapeHtml(st.id)}">إدارة</button>
                    <button type="button" class="btn btn-sm btn-primary" data-tb-bundle="${escapeHtml(st.id)}">تسليم الباقة</button>
                    <button type="button" class="btn btn-sm" data-tb-receipt="${escapeHtml(st.id)}">إيصال</button>
                  </div>
                </td>
              </tr>
            `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  const mobileList = `
    <div class="stu-mobile-list" aria-label="عهد الكتب للجوال">
      ${filtered
        .map((st) => {
          const cust = s.textbookCustody[st.id] || {};
          const hasFine = Object.values(cust).includes('damaged');
          return `
          <div class="stu-mobile-row ${hasFine ? 'row-alert' : ''}">
            <div class="stu-mobile-head">
              <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                <input type="checkbox" class="tb-row-chk" data-id="${escapeHtml(st.id)}" ${selectedIds.has(st.id) ? 'checked' : ''} aria-label="تحديد ${escapeHtml(st.name)}" />
                <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
              </div>
              <span class="meta-line ${hasFine ? 'status-danger' : ''}">${hasFine ? 'إخلاء معلق' : escapeHtml(st.status)}</span>
            </div>
            <div class="tb-mobile-grid">
              ${subjects
                .map((sub) => {
                  const status = cust[sub.key] || 'none';
                  const cfg = CODE_MAP[status];
                  return `
                  <button type="button" class="tb-mobile-chip ${cfg.cls}" data-tb-stu="${escapeHtml(st.id)}" data-tb-sub="${escapeHtml(sub.key)}" title="${escapeHtml(cfg.label)}">
                    <span>${escapeHtml(sub.name)}</span>
                    <strong>${cfg.txt}</strong>
                  </button>
                `;
                })
                .join('')}
            </div>
            <div class="stu-mobile-actions">
              <button type="button" class="btn btn-sm" data-tb-qe="${escapeHtml(st.id)}">إدارة</button>
              <button type="button" class="btn btn-sm btn-primary" data-tb-bundle="${escapeHtml(st.id)}">تسليم الباقة</button>
              <button type="button" class="btn btn-sm" data-tb-receipt="${escapeHtml(st.id)}">إيصال</button>
            </div>
          </div>
        `;
        })
        .join('')}
    </div>
  `;

  return desktopTable + mobileList;
}

export function renderTextbooksView(container: HTMLElement) {
  if (activeMenuCleanup) {
    activeMenuCleanup();
    activeMenuCleanup = null;
  }

  const s = store.state;
  const subjects = s.textbookSubjects;

  let totalCells = 0;
  let coveredCells = 0;
  let backorderCount = 0;
  let totalFines = 0;
  let reusableCount = 0;

  for (const sub of subjects) reusableCount += sub.usedStock;

  for (const st of s.students) {
    const cust = s.textbookCustody[st.id] || {};
    for (const sub of subjects) {
      totalCells++;
      const status = cust[sub.key] || 'none';
      if (status === 'new' || status === 'used' || status === 'returned') coveredCells++;
      if (status === 'backorder') backorderCount++;
      if (status === 'damaged') totalFines += sub.price;
    }
  }

  const coveragePct = totalCells ? Math.round((coveredCells / totalCells) * 100) : 100;
  const filtered = getFilteredStudents();

  const buildRosterPrintHtml = (rows: typeof filtered) => `
    ${buildOfficialHeaderHtml({
      letterhead: store.state.letterhead,
      title: 'كشف استلام وتسليم الكتب المدرسية (عُهد الطلاب)',
      subtitle: `عدد الطلاب: ${rows.length} · عدد المواد المقررة: ${subjects.length}`,
      refCode: 'TB-ROSTER-2026',
    })}
    <table>
      <thead>
        <tr>
          <th>م</th>
          <th>اسم الطالب</th>
          <th>الصف</th>
          ${subjects.map((sub) => `<th>${escapeHtml(sub.name)}</th>`).join('')}
          <th>توقيع المستلم</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map((st, idx) => {
            const cust = store.state.textbookCustody[st.id] || {};
            return `
              <tr>
                <td class="tabular-nums">${idx + 1}</td>
                <td style="text-align:right;"><strong>${escapeHtml(st.name)}</strong></td>
                <td>${escapeHtml(st.grade)}</td>
                ${subjects
                  .map((sub) => {
                    const code = cust[sub.key] || 'none';
                    return `<td>${escapeHtml(CODE_MAP[code].txt)}</td>`;
                  })
                  .join('')}
                <td style="min-width:85px;">&nbsp;</td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
    <div style="margin-top:8px;font-size:0.72rem;color:#334155;">دليل الرموز: ج = جديد | م = مستخدم | ن = ناقص (بانتظار التوريد) | ر = مرتجع | ت = تالف/مفقود</div>
    ${buildOfficialFooterHtml(['أمين المخزن', 'وكيل المدرسة', 'مدير المدرسة'], true)}
  `;

  const buildSupplyPrintHtml = () => {
    const shortages = subjects.filter((sub) => sub.newStock < 5);
    return `
      ${buildOfficialHeaderHtml({
        letterhead: store.state.letterhead,
        title: 'طلب توريد العجز المخزني للكتب المدرسية',
        subtitle: `الموجه إلى: مكتب التربية والتعليم · إجمالي العجز المسجل: ${backorderCount} كتاب`,
        refCode: 'TB-SUPPLY-2026',
      })}
      <table>
        <thead><tr><th>م</th><th>المادة</th><th>المتاح جديد</th><th>المتاح مستخدم</th><th>السعر المرجعي</th></tr></thead>
        <tbody>
          ${(shortages.length ? shortages : subjects)
            .map(
              (sub, i) => `
            <tr>
              <td class="tabular-nums">${i + 1}</td>
              <td style="text-align:right;"><strong>${escapeHtml(sub.name)}</strong></td>
              <td class="tabular-nums">${sub.newStock}</td>
              <td class="tabular-nums">${sub.usedStock}</td>
              <td class="tabular-nums">${sub.price.toLocaleString()} ر.ي</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${buildOfficialFooterHtml(['أمين المخزن', 'مدير المدرسة'], true)}
    `;
  };

  container.innerHTML = `
    <section class="surface-card" style="gap: 10px;">
      <div class="stu-filter-bar">
        <div class="segmented" role="tablist" aria-label="تصفية عهد الكتب">
          <button type="button" class="seg-btn ${smartFilter === 'all' ? 'active' : ''}" data-tb-filter="all">الكل</button>
          <button type="button" class="seg-btn ${smartFilter === 'backorder' ? 'active' : ''}" data-tb-filter="backorder">النواقص</button>
          <button type="button" class="seg-btn ${smartFilter === 'overdue' ? 'active' : ''}" data-tb-filter="overdue">متأخرون / غرامات</button>
          <button type="button" class="seg-btn ${smartFilter === 'lifecycle' ? 'active' : ''}" data-tb-filter="lifecycle">منقول / وافد</button>
        </div>
        <div class="compact-inline-summary tabular-nums">
          <span>تغطية: <strong>${coveragePct}%</strong></span>
          <span class="meta-sep">·</span>
          <span class="${backorderCount > 0 ? 'status-warning' : ''}">عجز: <strong>${backorderCount}</strong></span>
          <span class="meta-sep">·</span>
          <span class="${totalFines > 0 ? 'status-danger' : ''}">غرامات: <strong>${totalFines.toLocaleString()} ر.ي</strong></span>
          <span class="meta-sep">·</span>
          <span class="status-success">مسترجع: <strong>${reusableCount}</strong></span>
        </div>
      </div>

      <div class="stu-toolbar">
        <div class="stu-toolbar-start">
          <input id="tb-search" type="search" class="ctrl" value="${escapeHtml(searchQuery)}" placeholder="بحث باسم الطالب..." aria-label="بحث في الكتب" />
        </div>
        <div class="stu-toolbar-end">
          <button type="button" class="btn btn-sm btn-primary" id="tb-quick-entry-btn">
            ${icon('plus', 14)}<span>إدارة سريعة</span>
          </button>
          <div class="stu-more-wrap">
            <button type="button" class="btn btn-sm" id="tb-more-btn" aria-haspopup="true" aria-expanded="false">
              <span>المزيد</span>
              ${icon('chevronDown', 13)}
            </button>
            <div class="stu-more-menu" id="tb-more-menu" role="menu">
              <button type="button" class="stu-more-item" id="tb-print-roster" role="menuitem">${icon('print', 14)}<span>كشف استلام الشعبة (طباعة)</span></button>
              <button type="button" class="stu-more-item" id="tb-pdf-roster" role="menuitem">${icon('import', 14)}<span>كشف استلام الشعبة (PDF)</span></button>
              <button type="button" class="stu-more-item is-warn" id="tb-supply-req" role="menuitem">${icon('alert', 14)}<span>طلب توريد عجز (طباعة)</span></button>
              <button type="button" class="stu-more-item is-warn" id="tb-pdf-supply" role="menuitem">${icon('import', 14)}<span>طلب توريد عجز (PDF)</span></button>
              <button type="button" class="stu-more-item" id="tb-goto-subject-books" role="menuitem">${icon('textbooks', 14)}<span>فتح مراجع الكتب PDF</span></button>
            </div>
          </div>
        </div>
      </div>

      <div class="meta-line compact-legend">
        <span class="status-info">ج: جديد</span><span class="meta-sep">·</span>
        <span class="status-success">م: مستخدم</span><span class="meta-sep">·</span>
        <span class="status-warning">ن: ناقص</span><span class="meta-sep">·</span>
        <span class="status-success">ر: مُرجع سليم</span><span class="meta-sep">·</span>
        <span class="status-danger">ت: تالف/مفقود (يُرحّل للمالية)</span>
      </div>

      <div id="tb-results-zone">${renderResultsHtml(filtered)}</div>
    </section>

    <div class="floating-bulk-bar ${selectedIds.size > 0 ? 'visible' : ''}" id="tb-bulk-bar">
      <strong class="tabular-nums" id="tb-bulk-count">تم تحديد ${selectedIds.size} طلاب</strong>
      <select id="tb-batch-sub" class="ctrl" style="min-height: 36px;">
        ${subjects.map((sub) => `<option value="${escapeHtml(sub.key)}">${escapeHtml(sub.name)} (متوفر: ${sub.newStock})</option>`).join('')}
      </select>
      <button type="button" class="btn btn-sm btn-primary" id="tb-batch-deliver">صرف جماعي (جديد)</button>
      <button type="button" class="btn btn-sm" id="tb-batch-clear">إلغاء</button>
    </div>
  `;

  const syncBulkBar = () => {
    const bar = document.getElementById('tb-bulk-bar');
    const countEl = document.getElementById('tb-bulk-count');
    if (bar) bar.classList.toggle('visible', selectedIds.size > 0);
    if (countEl) countEl.textContent = `تم تحديد ${selectedIds.size} طلاب`;
  };

  const resultsZone = document.getElementById('tb-results-zone');

  const bindResultsEvents = () => {
    if (!resultsZone) return;
    const currentFiltered = getFilteredStudents();

    resultsZone.querySelector('#tb-select-all')?.addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      if (checked) currentFiltered.forEach((st) => selectedIds.add(st.id));
      else currentFiltered.forEach((st) => selectedIds.delete(st.id));
      resultsZone.querySelectorAll<HTMLInputElement>('.tb-row-chk').forEach((chk) => {
        chk.checked = selectedIds.has(chk.dataset.id || '');
      });
      syncBulkBar();
    });

    resultsZone.querySelectorAll<HTMLInputElement>('.tb-row-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = chk.dataset.id!;
        if (chk.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        resultsZone.querySelectorAll<HTMLInputElement>(`.tb-row-chk[data-id="${CSS.escape(id)}"]`).forEach((peer) => {
          peer.checked = chk.checked;
        });
        const selAll = resultsZone.querySelector<HTMLInputElement>('#tb-select-all');
        if (selAll) {
          selAll.checked =
            currentFiltered.length > 0 && currentFiltered.every((st) => selectedIds.has(st.id));
        }
        syncBulkBar();
      });
    });

    resultsZone.querySelectorAll<HTMLButtonElement>('[data-tb-stu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stuId = btn.dataset.tbStu!;
        const subKey = btn.dataset.tbSub!;
        const st = store.state.students.find((x) => x.id === stuId);
        const sub = store.state.textbookSubjects.find((x) => x.key === subKey);
        if (!st || !sub) return;

        openModal(
          `إدارة عهدة كتاب: ${sub.name}`,
          `
            <div class="meta-line">
              <span>الطالب: ${escapeHtml(st.name)}</span><span class="meta-sep">·</span>
              <span>رصيد المخزن (جديد: ${sub.newStock} · مستخدم: ${sub.usedStock})</span>
            </div>
            <div class="bento-equal-2" style="gap: 8px;">
              <button type="button" class="btn btn-primary" data-tb-act="new">تسليم نسخة جديدة</button>
              <button type="button" class="btn btn-success" data-tb-act="used">تسليم نسخة مستخدمة</button>
              <button type="button" class="btn btn-warning" data-tb-act="backorder">وضع بقائمة الانتظار (ن)</button>
              <button type="button" class="btn" data-tb-act="replace">استبدال تالف مصنعياً</button>
              <button type="button" class="btn" data-tb-act="returned">إرجاع سليم (للتدوير)</button>
              <button type="button" class="btn btn-danger" data-tb-act="damaged">تالف / مفقود (+${sub.price.toLocaleString()} ر.ي)</button>
            </div>
          `
        );

        document.querySelectorAll<HTMLButtonElement>('[data-tb-act]').forEach((actBtn) => {
          actBtn.addEventListener('click', () => {
            const act = actBtn.dataset.tbAct as Parameters<typeof store.applyTextbookAction>[2];
            const msg = store.applyTextbookAction(stuId, subKey, act);
            closeModal();
            if (msg) showToast(msg);
          });
        });
      });
    });

    resultsZone.querySelectorAll<HTMLButtonElement>('[data-tb-bundle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stuId = btn.dataset.tbBundle!;
        let delivered = 0;
        let backordered = 0;
        for (const sub of store.state.textbookSubjects) {
          const cur = store.state.textbookCustody[stuId]?.[sub.key] || 'none';
          if (cur === 'none' || cur === 'backorder') {
            if (sub.newStock > 0) {
              store.applyTextbookAction(stuId, sub.key, 'new');
              delivered++;
            } else if (sub.usedStock > 0) {
              store.applyTextbookAction(stuId, sub.key, 'used');
              delivered++;
            } else {
              store.applyTextbookAction(stuId, sub.key, 'backorder');
              backordered++;
            }
          }
        }
        showToast(`تم تسليم ${delivered} كتب${backordered ? ` ووضع ${backordered} في قائمة الانتظار` : ''}`);
      });
    });

    resultsZone.querySelectorAll<HTMLButtonElement>('[data-tb-receipt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stuId = btn.dataset.tbReceipt!;
        const st = store.state.students.find((x) => x.id === stuId);
        const cust = store.state.textbookCustody[stuId] || {};
        const fine = store.getStudentTextbookFines(stuId);
        openModal(
          `إيصال عهدة الكتب · ${st?.name || stuId}`,
          `
            <div class="divided-list">
              ${store.state.textbookSubjects
                .map(
                  (sub) => `
                <div class="divided-row">
                  <strong>${escapeHtml(sub.name)}</strong>
                  <span>${escapeHtml(CODE_MAP[cust[sub.key] || 'none'].label)}</span>
                </div>
              `
                )
                .join('')}
            </div>
            <div class="notice-banner ${fine > 0 ? 'notice-danger' : 'notice-success'}">
              ${fine > 0 ? `إخلاء طرف الكتب معلق: غرامة تلف/فقدان بقيمة ${fine.toLocaleString()} ر.ي` : 'إخلاء طرف الكتب سليم'}
            </div>
          `
        );
      });
    });
    resultsZone.querySelectorAll<HTMLButtonElement>('[data-tb-qe]').forEach((btn) => {
      btn.addEventListener('click', () => openTextbooksQuickEntry(btn.dataset.tbQe));
    });
  };

  const openTextbooksQuickEntry = (initialStudentId?: string) => {
    const rows = getFilteredStudents();
    const qeItems = rows.map((st) => ({
      id: st.id,
      label: st.name,
      sublabel: `${st.grade} · ${st.status}`,
      searchText: `${st.id} ${st.grade}`,
      data: st.id,
    }));

    openQuickEntryModal<string>({
      title: 'إدارة باقة عهد الكتب للطالب',
      items: qeItems,
      initialId: initialStudentId,
      searchPlaceholder: 'ابحث باسم الطالب...',
      saveLabel: 'حفظ العهدة',
      saveNextLabel: 'حفظ والتالي',
      maxWidth: '640px',
      getHeaderMeta: (item) => {
        const fine = store.getStudentTextbookFines(item.data);
        return fine > 0
          ? `<span class="status-text status-danger tabular-nums">غرامات: ${fine.toLocaleString()} ر.ي</span>`
          : `<span class="status-text status-success">إخلاء طرف سليم</span>`;
      },
      renderBody: (item) => {
        const cust = store.state.textbookCustody[item.data] || {};
        return `
          ${store.state.textbookSubjects
            .map((sub) => {
              const cur: BookCustodyStatus = cust[sub.key] || 'none';
              return `
                <div class="qe-list-row">
                  <div>
                    <strong style="font-size:var(--text-sm);">${escapeHtml(sub.name)}</strong>
                    <div class="meta-line tabular-nums">متاح: ج ${sub.newStock} · م ${sub.usedStock} · ${sub.price.toLocaleString()} ر.ي</div>
                  </div>
                  <select class="ctrl" style="min-height:32px; font-size:0.78rem; min-width:155px;" data-tb-qe-sub="${escapeHtml(sub.key)}" aria-label="${escapeHtml(sub.name)}">
                    <option value="none" ${cur === 'none' ? 'selected' : ''}>غير مُسلّم</option>
                    <option value="new" ${cur === 'new' ? 'selected' : ''}>مُسلّم (جديد)</option>
                    <option value="used" ${cur === 'used' ? 'selected' : ''}>مُسلّم (مستخدم)</option>
                    <option value="backorder" ${cur === 'backorder' ? 'selected' : ''}>ناقص (انتظار)</option>
                    <option value="returned" ${cur === 'returned' ? 'selected' : ''}>مُرجع سليم</option>
                    <option value="damaged" ${cur === 'damaged' ? 'selected' : ''}>تالف / مفقود</option>
                  </select>
                </div>
              `;
            })
            .join('')}
        `;
      },
      onSave: (item, bodyEl) => {
        const curCust = store.state.textbookCustody[item.data] || {};
        let changedCount = 0;
        for (const sub of store.state.textbookSubjects) {
          const sel = bodyEl.querySelector<HTMLSelectElement>(`[data-tb-qe-sub="${sub.key}"]`);
          if (!sel) continue;
          const next = sel.value as BookCustodyStatus;
          const prev: BookCustodyStatus = curCust[sub.key] || 'none';
          if (next === prev) continue;
          if (next === 'none') {
            store.update((draft) => {
              if (!draft.textbookCustody[item.data]) draft.textbookCustody[item.data] = {};
              draft.textbookCustody[item.data][sub.key] = 'none';
            });
          } else {
            store.applyTextbookAction(item.data, sub.key, next);
          }
          changedCount++;
        }
        return {
          ok: true,
          message: changedCount
            ? `تم تحديث ${changedCount} كتب للطالب (${item.label})`
            : `لا توجد تغييرات لـ (${item.label})`,
        };
      },
    });
  };

  document.getElementById('tb-quick-entry-btn')?.addEventListener('click', () => openTextbooksQuickEntry());

  bindResultsEvents();

  // More dropdown toggle & outside click / Escape cleanup
  const moreBtn = document.getElementById('tb-more-btn');
  const moreMenu = document.getElementById('tb-more-menu');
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

  document.getElementById('tb-goto-subject-books')?.addEventListener('click', () => {
    closeMoreMenu();
    store.navigate('subjectBooks');
  });

  container.querySelectorAll<HTMLButtonElement>('[data-tb-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      smartFilter = btn.dataset.tbFilter as typeof smartFilter;
      renderTextbooksView(container);
    });
  });

  const searchEl = document.getElementById('tb-search') as HTMLInputElement | null;
  searchEl?.addEventListener('input', () => {
    searchQuery = searchEl.value;
    if (resultsZone) {
      resultsZone.innerHTML = renderResultsHtml(getFilteredStudents());
      bindResultsEvents();
    }
  });

  document.getElementById('tb-print-roster')?.addEventListener('click', () => {
    closeMoreMenu();
    const rows = getFilteredStudents();
    const printed = printHtmlDocument({
      title: 'كشف عُهد الكتب المدرسية',
      bodyHtml: buildRosterPrintHtml(rows),
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 8,
    });
    showToast(
      printed
        ? `تم تجهيز كشف استلام الكتب (${rows.length} طلاب) وفتح نافذة الطباعة`
        : 'تعذر فتح نافذة الطباعة'
    );
  });

  document.getElementById('tb-pdf-roster')?.addEventListener('click', async () => {
    closeMoreMenu();
    const rows = getFilteredStudents();
    const ok = await downloadPdfDocument('كشف_عهد_الكتب.pdf', {
      title: 'كشف عُهد الكتب المدرسية',
      bodyHtml: buildRosterPrintHtml(rows),
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 8,
    });
    showToast(ok ? 'تم تنزيل كشف استلام الكتب بصيغة PDF' : 'تعذر إنشاء ملف PDF');
  });

  document.getElementById('tb-supply-req')?.addEventListener('click', () => {
    closeMoreMenu();
    const printed = printHtmlDocument({
      title: 'طلب توريد عجز الكتب المدرسية',
      bodyHtml: buildSupplyPrintHtml(),
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast(
      printed
        ? 'تم تجهيز طلب توريد العجز المخزني وفتح نافذة الطباعة'
        : 'تعذر فتح نافذة الطباعة'
    );
  });

  document.getElementById('tb-pdf-supply')?.addEventListener('click', async () => {
    closeMoreMenu();
    const ok = await downloadPdfDocument('طلب_توريد_عجز_الكتب.pdf', {
      title: 'طلب توريد عجز الكتب المدرسية',
      bodyHtml: buildSupplyPrintHtml(),
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast(ok ? 'تم تنزيل طلب توريد العجز بصيغة PDF' : 'تعذر إنشاء ملف PDF');
  });

  document.getElementById('tb-batch-clear')?.addEventListener('click', () => {
    selectedIds.clear();
    if (resultsZone) {
      resultsZone.querySelectorAll<HTMLInputElement>('.tb-row-chk, #tb-select-all').forEach((chk) => {
        chk.checked = false;
      });
    }
    syncBulkBar();
  });

  document.getElementById('tb-batch-deliver')?.addEventListener('click', () => {
    const subKey = (document.getElementById('tb-batch-sub') as HTMLSelectElement).value;
    let count = 0;
    selectedIds.forEach((id) => {
      const sub = store.state.textbookSubjects.find((x) => x.key === subKey);
      if (sub && sub.newStock > 0) {
        store.applyTextbookAction(id, subKey, 'new');
        count++;
      } else {
        store.applyTextbookAction(id, subKey, 'backorder');
      }
    });
    selectedIds.clear();
    showToast(`تم صرف الكتاب جماعياً لـ ${count} طلاب`);
  });
}
