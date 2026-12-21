import { escapeHtml } from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  printHtmlDocument,
} from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type { BookCustodyStatus } from '../core/types';

let smartFilter: 'all' | 'backorder' | 'overdue' | 'lifecycle' = 'all';
let searchQuery = '';
const selectedIds = new Set<string>();

const CODE_MAP: Record<BookCustodyStatus, { txt: string; cls: string; label: string }> = {
  new: { txt: 'ج', cls: 'cell-info', label: 'مُسلّم (جديد)' },
  used: { txt: 'م', cls: 'cell-ok', label: 'مُسلّم (مستخدم)' },
  backorder: { txt: 'ن', cls: 'cell-warn', label: 'ناقص (بانتظار التوريد)' },
  returned: { txt: 'ر', cls: 'cell-ok', label: 'تم الإرجاع سليماً' },
  damaged: { txt: 'ت', cls: 'cell-danger', label: 'تالف / مفقود (عليه غرامة)' },
  none: { txt: '—', cls: '', label: 'غير مُسلّم بعد' },
};

export function renderTextbooksView(container: HTMLElement) {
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

  const filtered = s.students.filter((st) => {
    if (searchQuery.trim() && !st.name.toLowerCase().includes(searchQuery.trim().toLowerCase())) return false;
    const cust = s.textbookCustody[st.id] || {};
    const vals = Object.values(cust);
    if (smartFilter === 'backorder') return vals.includes('backorder');
    if (smartFilter === 'overdue') return vals.includes('damaged') || st.status === 'منقول';
    if (smartFilter === 'lifecycle') return st.status !== 'مستجد';
    return true;
  });

  container.innerHTML = `
    <div class="notice-banner notice-info" style="justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
      <span>هذه الشاشة مخصصة لـ <strong>عُهد ومخزون الكتب الورقية للطلاب</strong> فقط. لإدارة طبعات الكتب وملفات PDF المرجعية لكل صف ومادة، افتح مكتبة المراجع.</span>
      <button type="button" class="btn btn-sm btn-primary" id="tb-goto-subject-books">فتح مراجع الكتب PDF</button>
    </div>

    <section class="bento-kpi">
      <div class="kpi-card">
        <div class="kpi-head"><span>نسبة تغطية الكتب</span><span>الباقة المقررة</span></div>
        <div class="kpi-value tabular-nums">${coveragePct}%</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>بانتظار الصرف (عجز)</span><span class="status-warning">Backorder</span></div>
        <div class="kpi-value tabular-nums status-warning">${backorderCount} كتاب</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>غرامات تلف / فقدان</span><span class="status-danger">مربوط بالمالية</span></div>
        <div class="kpi-value tabular-nums status-danger">${totalFines.toLocaleString()} ر.ي</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>المسترجع الصالح للتدوير</span><span class="status-success">مستخدم</span></div>
        <div class="kpi-value tabular-nums status-success">${reusableCount} نسخة</div>
      </div>
    </section>

    <section class="toolbar">
      <div class="segmented" role="tablist" aria-label="تصفية عهد الكتب">
        <button type="button" class="seg-btn ${smartFilter === 'all' ? 'active' : ''}" data-tb-filter="all">كل الطلاب</button>
        <button type="button" class="seg-btn ${smartFilter === 'backorder' ? 'active' : ''}" data-tb-filter="backorder">قائمة النواقص</button>
        <button type="button" class="seg-btn ${smartFilter === 'overdue' ? 'active' : ''}" data-tb-filter="overdue">المتأخرون / غرامات</button>
        <button type="button" class="seg-btn ${smartFilter === 'lifecycle' ? 'active' : ''}" data-tb-filter="lifecycle">تنبيهات المنقول / الوافد</button>
      </div>
    </section>

    <section class="surface-card">
      <div class="toolbar">
        <div class="toolbar-group">
          <input id="tb-search" type="search" class="ctrl" value="${escapeHtml(searchQuery)}" placeholder="بحث باسم الطالب..." aria-label="بحث في الكتب" />
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm btn-primary" id="tb-print-roster">كشف استلام الشعبة</button>
          <button type="button" class="btn btn-sm btn-warning" id="tb-supply-req">طلب توريد عجز</button>
        </div>
      </div>

      <div class="meta-line" style="padding: 8px 12px; background: var(--surface-subtle); border-radius: var(--radius-sm);">
        <span class="status-info">ج: مُسلّم (جديد)</span><span class="meta-sep">·</span>
        <span class="status-success">م: مُسلّم (مستخدم)</span><span class="meta-sep">·</span>
        <span class="status-warning">ن: ناقص (انتظار)</span><span class="meta-sep">·</span>
        <span class="status-success">ر: مُرجع سليم</span><span class="meta-sep">·</span>
        <span class="status-danger">ت: تالف/مفقود (يُرحّل للمالية تلقائياً)</span>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width: 38px;"><input type="checkbox" id="tb-select-all" aria-label="تحديد الكل" /></th>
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
                <tr>
                  <td><input type="checkbox" class="tb-row-chk" data-id="${st.id}" ${selectedIds.has(st.id) ? 'checked' : ''} aria-label="تحديد ${escapeHtml(st.name)}" /></td>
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
                        <button type="button" class="matrix-cell-btn ${cfg.cls}" data-tb-stu="${st.id}" data-tb-sub="${sub.key}" title="${escapeHtml(sub.name)}: ${escapeHtml(cfg.label)}" aria-label="${escapeHtml(st.name)} - ${escapeHtml(sub.name)}: ${escapeHtml(cfg.label)}">${cfg.txt}</button>
                      </td>
                    `;
                    })
                    .join('')}
                  <td>
                    <div class="toolbar-group">
                      <button type="button" class="btn btn-sm btn-primary" data-tb-bundle="${st.id}">تسليم الباقة</button>
                      <button type="button" class="btn btn-sm" data-tb-receipt="${st.id}">إيصال</button>
                    </div>
                  </td>
                </tr>
              `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>

    <div class="floating-bulk-bar ${selectedIds.size > 0 ? 'visible' : ''}">
      <strong class="tabular-nums">تم تحديد ${selectedIds.size} طلاب</strong>
      <select id="tb-batch-sub" class="ctrl" style="min-height: 36px;">
        ${subjects.map((sub) => `<option value="${sub.key}">${escapeHtml(sub.name)} (متوفر: ${sub.newStock})</option>`).join('')}
      </select>
      <button type="button" class="btn btn-sm btn-primary" id="tb-batch-deliver">صرف جماعي (جديد)</button>
      <button type="button" class="btn btn-sm" id="tb-batch-clear">إلغاء</button>
    </div>
  `;

  document.getElementById('tb-goto-subject-books')?.addEventListener('click', () => {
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
    renderTextbooksView(container);
    const refocused = document.getElementById('tb-search') as HTMLInputElement | null;
    if (refocused) {
      refocused.focus();
      refocused.setSelectionRange(refocused.value.length, refocused.value.length);
    }
  });

  document.getElementById('tb-print-roster')?.addEventListener('click', () => {
    const bodyHtml = `
      ${buildOfficialHeaderHtml({
        letterhead: store.state.letterhead,
        title: 'كشف استلام وتسليم الكتب المدرسية (عُهد الطلاب)',
        subtitle: `عدد الطلاب: ${filtered.length} · عدد المواد المقررة: ${subjects.length}`,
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
          ${filtered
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
    const printed = printHtmlDocument({
      title: 'كشف عُهد الكتب المدرسية',
      bodyHtml,
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 8,
    });
    showToast(printed ? `تم إرسال كشف استلام الكتب (${filtered.length} طلاب) للطباعة` : 'تعذر فتح نافذة الطباعة');
  });
  document.getElementById('tb-supply-req')?.addEventListener('click', () => {
    const shortages = subjects.filter((sub) => sub.newStock < 5);
    const bodyHtml = `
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
    printHtmlDocument({
      title: 'طلب توريد عجز الكتب المدرسية',
      bodyHtml,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast('تم تجهيز طلب توريد العجز المخزني للطباعة');
  });

  document.getElementById('tb-select-all')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    if (checked) filtered.forEach((st) => selectedIds.add(st.id));
    else selectedIds.clear();
    renderTextbooksView(container);
  });

  container.querySelectorAll<HTMLInputElement>('.tb-row-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.id!;
      if (chk.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      renderTextbooksView(container);
    });
  });

  document.getElementById('tb-batch-clear')?.addEventListener('click', () => {
    selectedIds.clear();
    renderTextbooksView(container);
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

  container.querySelectorAll<HTMLButtonElement>('[data-tb-stu]').forEach((btn) => {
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

  container.querySelectorAll<HTMLButtonElement>('[data-tb-bundle]').forEach((btn) => {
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

  container.querySelectorAll<HTMLButtonElement>('[data-tb-receipt]').forEach((btn) => {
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
}
