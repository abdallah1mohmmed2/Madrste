import { CURRENCY_SYMBOLS, EXEMPTION_CATEGORY_LABELS, calcAccountSummary, escapeHtml } from '../core/logic';
import { downloadPdfDocument, printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type { CurrencyCode } from '../core/types';

let activeTab: 'ledger' | 'donors' = 'ledger';
let viewMode: 'students' | 'families' = 'students';
let dirFilter: 'all' | 'alayh' | 'lahu' | 'zero' = 'all';
let searchQuery = '';

function formatDirText(absBal: number, dir: 'alayh' | 'lahu' | 'zero', sym: string): string {
  if (dir === 'alayh') return `<span class="status-text status-danger tabular-nums">عليه للمدرسة: ${absBal.toLocaleString()} ${escapeHtml(sym)}</span>`;
  if (dir === 'lahu') return `<span class="status-text status-success tabular-nums">له عند المدرسة: ${absBal.toLocaleString()} ${escapeHtml(sym)}</span>`;
  return `<span class="status-text status-muted tabular-nums">خالص الذمة: 0</span>`;
}

export function renderFinanceView(container: HTMLElement) {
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

  let tabBodyHtml = '';

  if (activeTab === 'ledger') {
    const q = searchQuery.trim().toLowerCase();
    let tableRowsHtml = '';

    if (viewMode === 'families') {
      const famMap: Record<string, { guardian: string; phone: string; kids: string[]; debit: number; paid: number; waivers: number; net: number }> = {};
      for (const acc of byCur) {
        const st = s.students.find((x) => x.id === acc.studentId);
        if (!st) continue;
        const key = st.guardianPhone;
        if (!famMap[key]) {
          famMap[key] = { guardian: st.guardianName, phone: st.guardianPhone, kids: [], debit: 0, paid: 0, waivers: 0, net: 0 };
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

      tableRowsHtml = fams
        .map((f) => {
          const dir = f.net > 0 ? 'alayh' : f.net < 0 ? 'lahu' : 'zero';
          return `
            <tr>
              <td>
                <strong>ولي الأمر: ${escapeHtml(f.guardian)}</strong>
                <div class="meta-line"><span>الأبناء: ${escapeHtml(f.kids.join('، '))}</span><span class="meta-sep">·</span><span class="tabular-nums">${escapeHtml(f.phone)}</span></div>
              </td>
              <td class="tabular-nums">${f.debit.toLocaleString()} ${escapeHtml(sym)}</td>
              <td class="tabular-nums status-success"><strong>${f.paid.toLocaleString()} ${escapeHtml(sym)}</strong></td>
              <td class="tabular-nums status-purple"><strong>${f.waivers.toLocaleString()} ${escapeHtml(sym)}</strong></td>
              <td>${formatDirText(Math.abs(f.net), dir, sym)}</td>
              <td><button type="button" class="btn btn-sm btn-primary" data-voucher="receipt">دفعة عائلية</button></td>
            </tr>
          `;
        })
        .join('');
    } else {
      const items = byCur.filter((acc) => {
        const st = s.students.find((x) => x.id === acc.studentId);
        if (!st) return false;
        const sum = calcAccountSummary(acc.entries);
        if (dirFilter !== 'all' && sum.dir !== dirFilter) return false;
        if (q && !(st.name + st.id + st.guardianName + st.guardianPhone).toLowerCase().includes(q)) return false;
        return true;
      });

      tableRowsHtml = items
        .map((acc) => {
          const st = s.students.find((x) => x.id === acc.studentId)!;
          const sum = calcAccountSummary(acc.entries);
          return `
            <tr>
              <td>
                <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
                <div class="meta-line">
                  <span>${escapeHtml(st.id)}</span>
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
                <strong class="tabular-nums">${sum.debit.toLocaleString()} ${escapeHtml(sym)}</strong>
                <div class="meta-line"><span>${escapeHtml(acc.installments)}</span></div>
              </td>
              <td class="tabular-nums status-success"><strong>${sum.paid.toLocaleString()} ${escapeHtml(sym)}</strong></td>
              <td class="tabular-nums status-purple"><strong>${sum.waivers.toLocaleString()} ${escapeHtml(sym)}</strong></td>
              <td>${formatDirText(sum.absBal, sum.dir, sym)}</td>
              <td>
                <div class="toolbar-group">
                  <button type="button" class="btn btn-sm" data-stmt-id="${st.id}">كشف الحساب</button>
                  ${sum.dir === 'alayh' ? `<button type="button" class="btn btn-sm btn-primary" data-voucher="receipt" data-voucher-stu="${st.id}">سند قبض</button>` : ''}
                  ${sum.dir === 'lahu' ? `<button type="button" class="btn btn-sm btn-success" data-voucher="refund" data-voucher-stu="${st.id}">رد فائض</button>` : ''}
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    tabBodyHtml = `
      <section class="surface-card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input id="fin-search" type="search" class="ctrl" style="min-width: 220px;" value="${escapeHtml(searchQuery)}" placeholder="بحث بالطالب أو ولي الأمر..." aria-label="بحث في الحسابات المالية" />
            <select id="fin-mode" class="ctrl" aria-label="نمط العرض">
              <option value="students" ${viewMode === 'students' ? 'selected' : ''}>ملفات الطلاب الفردية</option>
              <option value="families" ${viewMode === 'families' ? 'selected' : ''}>الحساب العائلي المجمع</option>
            </select>
            <select id="fin-dir" class="ctrl" aria-label="تصفية اتجاه الذمة">
              <option value="all" ${dirFilter === 'all' ? 'selected' : ''}>كل الذمم</option>
              <option value="alayh" ${dirFilter === 'alayh' ? 'selected' : ''}>عليه للمدرسة فقط</option>
              <option value="lahu" ${dirFilter === 'lahu' ? 'selected' : ''}>له عند المدرسة فقط</option>
              <option value="zero" ${dirFilter === 'zero' ? 'selected' : ''}>خالص الذمة</option>
            </select>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm btn-primary" data-voucher="receipt">سند قبض</button>
            <button type="button" class="btn btn-sm btn-success" data-voucher="refund">سند صرف / رد فائض</button>
            <button type="button" class="btn btn-sm btn-warning" id="fin-waiver-btn">اعتماد إعفاء</button>
            <button type="button" class="btn btn-sm" id="fin-reminders-btn">مطالبات واتساب</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الطالب / ولي الأمر</th>
                <th>الاستحقاق والأقساط</th>
                <th>المحصّل الفعلي</th>
                <th>الإعفاءات المعتمدة</th>
                <th>الاتجاه الفعلي للذمة (له / عليه)</th>
                <th>سندات وإجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${tableRowsHtml || `<tr><td colspan="6" style="text-align: center; padding: 24px; color: var(--text-muted);">لا توجد حسابات بهذه العملة أو التصفية</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
    `;
  } else {
    tabBodyHtml = `
      <section class="bento-equal-2">
        ${s.communityProjects
          .map((p) => {
            const pct = Math.min(100, Math.round((p.collected / p.target) * 100));
            return `
            <div class="surface-card">
              <div class="section-head">
                <strong>${escapeHtml(p.name)}</strong>
                <span class="status-text status-success tabular-nums">${pct}% مكتمل</span>
              </div>
              <div class="meta-line tabular-nums">
                <span>المجمع: ${p.collected.toLocaleString()} من ${p.target.toLocaleString()} ر.ي</span>
                <span class="meta-sep">·</span>
                <span>المصروف: ${p.spent.toLocaleString()} ر.ي</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width: ${pct}%; background: var(--success);"></div></div>
            </div>
          `;
          })
          .join('')}
      </section>

      <section class="surface-card">
        <div class="section-head">
          <h2 class="section-title">سجل الداعمين والمساهمات العينية والنقدية</h2>
          <button type="button" class="btn btn-sm btn-primary" id="fin-add-donor-btn">تسجيل مساهمة مجتمعية</button>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الداعم / الشريك</th>
                <th>نوع المساهمة</th>
                <th>الوصف / أوجه الصرف</th>
                <th>القيمة</th>
                <th>المشروع المخصص</th>
              </tr>
            </thead>
            <tbody>
              ${s.communityDonors
                .map(
                  (d) => `
                <tr>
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
      </section>
    `;
  }

  container.innerHTML = `
    <section class="toolbar">
      <div class="segmented" role="tablist" aria-label="أقسام المساهمات والمالية">
        <button type="button" class="seg-btn ${activeTab === 'ledger' ? 'active' : ''}" data-fin-tab="ledger">ذمم الطلاب والحساب العائلي</button>
        <button type="button" class="seg-btn ${activeTab === 'donors' ? 'active' : ''}" data-fin-tab="donors">التبرعات العينية ومشاريع مجلس الآباء</button>
      </div>

      <div class="toolbar-group">
        <select id="fin-currency-select" class="ctrl" aria-label="تصفية العملة">
          <option value="YER" ${cur === 'YER' ? 'selected' : ''}>العملة: الريال اليمني (ر.ي)</option>
          <option value="SAR" ${cur === 'SAR' ? 'selected' : ''}>العملة: الريال السعودي (ر.س)</option>
          <option value="USD" ${cur === 'USD' ? 'selected' : ''}>العملة: الدولار الأمريكي ($)</option>
        </select>
        <button type="button" class="btn btn-warning btn-sm" id="fin-zreport-btn">إغلاق الصندوق (Z-Report)</button>
      </div>
    </section>

    <section class="bento-kpi">
      <div class="kpi-card">
        <div class="kpi-head"><span>المستحق على الطلاب (عليه)</span><span class="status-danger">متأخرات</span></div>
        <div class="kpi-value tabular-nums status-danger">${totAlayh.toLocaleString()} ${escapeHtml(sym)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>المستحق للطلاب (له)</span><span class="status-success">فائض دائن</span></div>
        <div class="kpi-value tabular-nums status-success">${totLahu.toLocaleString()} ${escapeHtml(sym)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>المحصّل الفعلي</span><span>الصندوق</span></div>
        <div class="kpi-value tabular-nums">${totPaid.toLocaleString()} ${escapeHtml(sym)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>الإعفاءات المعتمدة</span><span class="status-purple">تكافل</span></div>
        <div class="kpi-value tabular-nums status-purple">${totWaivers.toLocaleString()} ${escapeHtml(sym)}</div>
      </div>
    </section>

    ${tabBodyHtml}
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-fin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.finTab as 'ledger' | 'donors';
      renderFinanceView(container);
    });
  });

  document.getElementById('fin-currency-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value as CurrencyCode;
    store.update((draft) => {
      draft.selectedCurrency = val;
    });
  });

  document.getElementById('fin-zreport-btn')?.addEventListener('click', openZReportModal);

  const searchInput = document.getElementById('fin-search') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderFinanceView(container);
    const refocused = document.getElementById('fin-search') as HTMLInputElement | null;
    if (refocused) {
      refocused.focus();
      refocused.setSelectionRange(refocused.value.length, refocused.value.length);
    }
  });

  document.getElementById('fin-mode')?.addEventListener('change', (e) => {
    viewMode = (e.target as HTMLSelectElement).value as 'students' | 'families';
    renderFinanceView(container);
  });
  document.getElementById('fin-dir')?.addEventListener('change', (e) => {
    dirFilter = (e.target as HTMLSelectElement).value as typeof dirFilter;
    renderFinanceView(container);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-stmt-id]').forEach((btn) => {
    btn.addEventListener('click', () => openStatementModal(btn.dataset.stmtId!));
  });

  container.querySelectorAll<HTMLButtonElement>('[data-voucher]').forEach((btn) => {
    btn.addEventListener('click', () => openVoucherModal(btn.dataset.voucher as 'receipt' | 'refund', btn.dataset.voucherStu));
  });

  document.getElementById('fin-waiver-btn')?.addEventListener('click', openWaiverModal);
  document.getElementById('fin-reminders-btn')?.addEventListener('click', () => {
    const overdueCount = byCur.filter((a) => calcAccountSummary(a.entries).dir === 'alayh').length;
    showToast(`تم تجهيز ${overdueCount} رسالة مطالبة سداد مهذبة لأولياء الأمور`);
  });

  document.getElementById('fin-add-donor-btn')?.addEventListener('click', openDonorModal);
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

  openModal(
    `كشف حساب تفصيلي · ${st.name}`,
    `
      <div class="notice-banner ${sum.dir === 'zero' ? 'notice-success' : 'notice-warning'}">
        ${
          sum.dir === 'zero'
            ? 'بوابة إخلاء الطرف المالي: الطالب خالص الذمة ومسموح بنقله أو طباعة شهادته.'
            : `تنبيه إخلاء الطرف: الطالب ${sum.dir === 'alayh' ? 'عليه' : 'له'} ${sum.absBal.toLocaleString()} ${sym} يجب تصفيتها قبل النقل.`
        }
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
          date: '2026-12-16',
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
          date: '2026-12-16',
          desc: `سند قبض #${vNo} - ${cat} (${cashbox})`,
          debit: 0,
          credit: amount,
          type: 'payment',
          voided: false,
        });
      } else {
        acc.entries.push({
          id: `V-${vNo}`,
          date: '2026-12-16',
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
        date: '2026-12-16',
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

function openZReportModal() {
  openModal(
    'إغلاق الصندوق اليومي (Z-Report)',
    `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>العملة</th><th>المقبوضات</th><th>المدفوعات</th><th>الصافي</th><th>النقد الفعلي</th></tr></thead>
          <tbody>
            <tr><td>ريال يمني</td><td class="tabular-nums">25,000</td><td class="tabular-nums">2,000</td><td class="tabular-nums"><strong>23,000</strong></td><td><input type="number" class="ctrl tabular-nums" style="width: 100px;" value="23000" aria-label="النقد الفعلي بالريال اليمني" /></td></tr>
            <tr><td>ريال سعودي</td><td class="tabular-nums">1,200</td><td class="tabular-nums">0</td><td class="tabular-nums"><strong>1,200</strong></td><td><input type="number" class="ctrl tabular-nums" style="width: 100px;" value="1200" aria-label="النقد الفعلي بالريال السعودي" /></td></tr>
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-success" id="zr-confirm-btn">اعتماد إغلاق الصندوق اليومي</button>
    `
  );
  document.getElementById('zr-confirm-btn')?.addEventListener('click', () => {
    store.update(() => {
      store.addAudit(true, 'إغلاق الصندوق اليومي (Z-Report)', 'الصندوق الرئيسي', 'مفتوح', 'مغلق ومطابق', 'تطابق الجرد النقدي');
    });
    closeModal();
    showToast('تمت مطابقة الدرج وإغلاق الصندوق اليومي بنجاح');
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
