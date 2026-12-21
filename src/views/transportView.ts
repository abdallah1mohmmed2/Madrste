import { icon } from '../core/icons';
import { CURRENCY_SYMBOLS, escapeHtml } from '../core/logic';
import { downloadPdfDocument, printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import {
  TRIP_MODE_LABELS,
  buildBusMonthlyBillingPreview,
  getEffectiveBusFee,
  getRouteOccupancy,
  renderBusManifestPrintHtml,
} from '../core/transportLogic';
import type { BusRouteRecord, BusStudentAssignment } from '../core/types';

let activeRouteId: string | null = null;

export function renderTransportView(container: HTMLElement): void {
  const s = store.state;
  const routes = s.busRoutes || [];
  const cur = s.selectedCurrency || 'YER';
  const sym = CURRENCY_SYMBOLS[cur];
  const studentMap = new Map(s.students.map((st) => [st.id, st]));

  if (!activeRouteId || !routes.some((r) => r.id === activeRouteId)) {
    activeRouteId = routes[0]?.id || null;
  }
  const activeRoute = routes.find((r) => r.id === activeRouteId) || null;

  const totalRiders = routes.reduce((acc, r) => acc + r.assignments.filter((a) => a.active).length, 0);
  const totalCapacity = routes.reduce((acc, r) => acc + (r.active ? r.capacity : 0), 0);
  const totalProjected = routes.reduce((acc, r) => acc + (r.active ? getRouteOccupancy(r).projectedMonthlyRevenue : 0), 0);

  container.innerHTML = `
    <div class="page-stack">
      <section class="desk-tile" style="gap:10px;">
        <div class="toolbar" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <h2 class="section-title">النقل المدرسي والحافلات</h2>
            <div class="meta-line">إدارة خطوط السير، تسكين الطلاب على المقاعد، طباعة كشف الركاب، واحتساب الرسوم الشهرية تلقائياً في المالية.</div>
          </div>
          <div class="toolbar-group" style="gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="tr-billing-btn">${icon('finance', 14)}<span>احتساب رسوم النقل للشهر</span></button>
            <button type="button" class="btn btn-primary btn-sm" id="tr-add-route-btn">${icon('plus', 14)}<span>إضافة خط / حافلة</span></button>
          </div>
        </div>

        <div class="gm-form-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));">
          <div class="desk-tile" style="padding:10px 12px;gap:2px;">
            <span class="meta-line">عدد الحافلات النشطة</span>
            <strong class="tabular-nums" style="font-size:1.25rem;">${routes.filter((r) => r.active).length}</strong>
          </div>
          <div class="desk-tile" style="padding:10px 12px;gap:2px;">
            <span class="meta-line">إجمالي الركاب المسكنين</span>
            <strong class="tabular-nums" style="font-size:1.25rem;">${totalRiders} / ${totalCapacity}</strong>
          </div>
          <div class="desk-tile" style="padding:10px 12px;gap:2px;">
            <span class="meta-line">الإيراد الشهري المتوقع</span>
            <strong class="tabular-nums" style="font-size:1.25rem;">${totalProjected.toLocaleString('en-US')} ${escapeHtml(sym)}</strong>
          </div>
        </div>
      </section>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:12px;">
        <section class="desk-tile" style="gap:8px;">
          <strong>الخطوط والحافلات (${routes.length})</strong>
          ${
            routes.length
              ? routes
                  .map((r) => {
                    const occ = getRouteOccupancy(r);
                    const isActive = r.id === activeRoute?.id;
                    return `
                  <button type="button" class="desk-tile" data-tr-pick="${escapeHtml(r.id)}" style="text-align:right;cursor:pointer;padding:10px 12px;gap:4px;border-color:${isActive ? 'var(--accent-primary)' : 'var(--border-hairline)'};background:${isActive ? 'var(--bg-subtle)' : 'var(--bg-surface)'};">
                    <div style="display:flex;justify-content:space-between;align-items:center;width:100%;">
                      <strong>${escapeHtml(r.busCode)} · ${escapeHtml(r.routeName)}</strong>
                      <span class="tabular-nums ${occ.isFull ? 'status-danger' : 'status-success'}" style="font-size:0.82rem;font-weight:700;">${occ.activeCount}/${occ.capacity}</span>
                    </div>
                    <div class="meta-line">السائق: ${escapeHtml(r.driverName)} (${escapeHtml(r.driverPhone || '—')}) · ${r.monthlyFee.toLocaleString('en-US')} ${escapeHtml(sym)}/شهر</div>
                  </button>`;
                  })
                  .join('')
              : `<div class="gm-empty-box">لم تُضف حافلات بعد. اضغط «إضافة خط / حافلة».</div>`
          }
        </section>

        <section class="desk-tile" style="gap:10px;grid-column:span 1;">
          ${
            activeRoute
              ? (() => {
                  const occ = getRouteOccupancy(activeRoute);
                  const activeRiders = activeRoute.assignments.filter((a) => a.active);
                  return `
                <div class="toolbar" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
                  <div>
                    <strong>${escapeHtml(activeRoute.busCode)} — ${escapeHtml(activeRoute.routeName)}</strong>
                    <div class="meta-line">اللوحة: ${escapeHtml(activeRoute.plateNumber || '—')} · المشرف/ة: ${escapeHtml(activeRoute.supervisorName || '—')} · الأوقات: ${escapeHtml(activeRoute.morningTime)} / ${escapeHtml(activeRoute.afternoonTime)}</div>
                  </div>
                  <div class="toolbar-group" style="gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm" id="tr-edit-route-btn">تعديل</button>
                    <button type="button" class="btn btn-sm" id="tr-print-manifest-btn">${icon('print', 13)}<span>طباعة الكشف</span></button>
                    <button type="button" class="btn btn-primary btn-sm" id="tr-assign-btn" ${occ.isFull ? 'disabled' : ''}>${icon('plus', 13)}<span>تسكين طالب</span></button>
                  </div>
                </div>
                <div class="meta-line">نقاط التجمع: ${activeRoute.stops.length ? activeRoute.stops.map((st) => escapeHtml(st)).join(' ← ') : '—'}</div>
                <div style="overflow:auto;">
                  <table class="data-table" style="width:100%;">
                    <thead>
                      <tr>
                        <th>الطالب/ة</th>
                        <th>الصف</th>
                        <th>النقطة</th>
                        <th>الرحلة</th>
                        <th>الرسوم</th>
                        <th>إجراء</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${
                        activeRiders.length
                          ? activeRiders
                              .map((a) => {
                                const st = studentMap.get(a.studentId);
                                return `
                            <tr>
                              <td><strong>${escapeHtml(st?.name || a.studentId)}</strong></td>
                              <td>${escapeHtml(st?.grade || '—')}</td>
                              <td>${escapeHtml(a.stopName || '—')}</td>
                              <td>${escapeHtml(TRIP_MODE_LABELS[a.tripMode])}</td>
                              <td class="tabular-nums">${getEffectiveBusFee(activeRoute, a).toLocaleString('en-US')} ${escapeHtml(sym)}</td>
                              <td><button type="button" class="btn btn-sm btn-danger" style="min-height:26px;padding:1px 8px;" data-tr-remove="${escapeHtml(a.studentId)}">إزالة</button></td>
                            </tr>`;
                              })
                              .join('')
                          : `<tr><td colspan="6" style="text-align:center;padding:14px;" class="meta-line">لا يوجد ركاب مسكنون في هذه الحافلة بعد.</td></tr>`
                      }
                    </tbody>
                  </table>
                </div>
                <div class="toolbar" style="justify-content:flex-end;">
                  <button type="button" class="btn btn-sm btn-danger" id="tr-delete-route-btn">حذف المسار</button>
                </div>
              `;
                })()
              : `<div class="gm-empty-box">اختر خط حافلة من القائمة لعرض الركاب وإدارتهم.</div>`
          }
        </section>
      </div>
    </div>
  `;

  const openRouteForm = (existing?: BusRouteRecord) => {
    const dialog = openModal(
      existing ? `تعديل المسار · ${existing.busCode}` : 'إضافة خط / حافلة مدرسية جديدة',
      `
        <div class="gm-form-stack" style="gap:10px;">
          <div id="tr-form-err" class="notice-banner notice-danger" style="display:none;"></div>
          <div class="gm-form-grid" style="grid-template-columns:120px 1fr;">
            <div class="form-field"><label for="tr-code">رمز الحافلة *</label><input id="tr-code" class="ctrl" value="${escapeHtml(existing?.busCode || '')}" placeholder="ح-03" /></div>
            <div class="form-field"><label for="tr-name">اسم خط السير *</label><input id="tr-name" class="ctrl" value="${escapeHtml(existing?.routeName || '')}" placeholder="مثال: الخط الشرقي" /></div>
          </div>
          <div class="gm-form-grid">
            <div class="form-field"><label for="tr-driver">اسم السائق</label><input id="tr-driver" class="ctrl" value="${escapeHtml(existing?.driverName || '')}" /></div>
            <div class="form-field"><label for="tr-phone">هاتف السائق</label><input id="tr-phone" class="ctrl" value="${escapeHtml(existing?.driverPhone || '')}" /></div>
            <div class="form-field"><label for="tr-sup">المشرف / المشرفة</label><input id="tr-sup" class="ctrl" value="${escapeHtml(existing?.supervisorName || '')}" /></div>
          </div>
          <div class="gm-form-grid" style="grid-template-columns:repeat(4,minmax(0,1fr));">
            <div class="form-field"><label for="tr-plate">رقم اللوحة</label><input id="tr-plate" class="ctrl" value="${escapeHtml(existing?.plateNumber || '')}" /></div>
            <div class="form-field"><label for="tr-cap">السعة (مقاعد)</label><input id="tr-cap" type="number" min="4" max="80" class="ctrl tabular-nums" value="${existing?.capacity || 28}" /></div>
            <div class="form-field"><label for="tr-fee">الرسوم/شهر (${escapeHtml(sym)})</label><input id="tr-fee" type="number" min="0" step="500" class="ctrl tabular-nums" value="${existing?.monthlyFee ?? 8000}" /></div>
            <div class="form-field"><label for="tr-times">صباحي / مسائي</label><input id="tr-times" class="ctrl" value="${escapeHtml(`${existing?.morningTime || '06:45'} - ${existing?.afternoonTime || '13:15'}`)}" /></div>
          </div>
          <div class="form-field">
            <label for="tr-stops">نقاط التجمع (افصل بينها بفاصلة ،)</label>
            <input id="tr-stops" class="ctrl" value="${escapeHtml((existing?.stops || []).join('، '))}" placeholder="جولة التحرير، شارع الستين، بوابة المدرسة" />
          </div>
          <div class="toolbar" style="justify-content:flex-end;gap:8px;">
            <button type="button" class="btn" id="tr-cancel">إلغاء</button>
            <button type="button" class="btn btn-primary" id="tr-save">حفظ المسار</button>
          </div>
        </div>
      `,
      '680px'
    );
    if (!dialog) return;
    dialog.querySelector('#tr-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#tr-save')?.addEventListener('click', () => {
      const times = (dialog.querySelector('#tr-times') as HTMLInputElement).value.split('-').map((x) => x.trim());
      const rec: BusRouteRecord = {
        id: existing?.id || `BUS-${Date.now()}`,
        busCode: (dialog.querySelector('#tr-code') as HTMLInputElement).value.trim(),
        routeName: (dialog.querySelector('#tr-name') as HTMLInputElement).value.trim(),
        driverName: (dialog.querySelector('#tr-driver') as HTMLInputElement).value.trim(),
        driverPhone: (dialog.querySelector('#tr-phone') as HTMLInputElement).value.trim(),
        supervisorName: (dialog.querySelector('#tr-sup') as HTMLInputElement).value.trim(),
        plateNumber: (dialog.querySelector('#tr-plate') as HTMLInputElement).value.trim(),
        capacity: Math.max(1, Number((dialog.querySelector('#tr-cap') as HTMLInputElement).value) || 28),
        monthlyFee: Math.max(0, Number((dialog.querySelector('#tr-fee') as HTMLInputElement).value) || 0),
        morningTime: times[0] || '06:45',
        afternoonTime: times[1] || '13:15',
        stops: (dialog.querySelector('#tr-stops') as HTMLInputElement).value.split(/[،,]+/).map((x) => x.trim()).filter(Boolean),
        assignments: existing?.assignments || [],
        active: existing?.active ?? true,
        updatedAt: new Date().toISOString().slice(0, 10),
      };
      const res = store.upsertBusRoute(rec);
      if (!res.ok) {
        const err = dialog.querySelector<HTMLElement>('#tr-form-err');
        if (err) {
          err.textContent = res.error || 'بيانات غير مكتملة.';
          err.style.display = 'block';
        }
        return;
      }
      activeRouteId = rec.id;
      closeModal();
      renderTransportView(container);
      showToast('تم حفظ بيانات خط الحافلة');
    });
  };

  container.querySelectorAll<HTMLButtonElement>('[data-tr-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeRouteId = btn.dataset.trPick || null;
      renderTransportView(container);
    });
  });
  document.getElementById('tr-add-route-btn')?.addEventListener('click', () => openRouteForm());
  document.getElementById('tr-edit-route-btn')?.addEventListener('click', () => activeRoute && openRouteForm(activeRoute));
  document.getElementById('tr-delete-route-btn')?.addEventListener('click', () => {
    if (!activeRoute) return;
    store.deleteBusRoute(activeRoute.id);
    activeRouteId = null;
    renderTransportView(container);
    showToast('تم حذف مسار الحافلة');
  });

  document.getElementById('tr-assign-btn')?.addEventListener('click', () => {
    if (!activeRoute) return;
    const pool = s.students.filter((st) => st.status !== 'مستبعد' && st.status !== 'متخرج' && st.status !== 'منقول');
    const dialog = openModal(
      `تسكين طالب في الحافلة (${activeRoute.busCode})`,
      `
        <div class="gm-form-stack" style="gap:10px;">
          <div class="form-field">
            <label for="ta-st">الطالب / الطالبة</label>
            <select id="ta-st" class="ctrl">
              ${pool.map((st) => `<option value="${escapeHtml(st.id)}">${escapeHtml(st.name)} · ${escapeHtml(st.grade)}</option>`).join('')}
            </select>
          </div>
          <div class="gm-form-grid">
            <div class="form-field">
              <label for="ta-stop">نقطة التجمع</label>
              <input id="ta-stop" list="ta-stops-list" class="ctrl" value="${escapeHtml(activeRoute.stops[0] || '')}" />
              <datalist id="ta-stops-list">${activeRoute.stops.map((st) => `<option value="${escapeHtml(st)}"></option>`).join('')}</datalist>
            </div>
            <div class="form-field">
              <label for="ta-mode">نوع الرحلة</label>
              <select id="ta-mode" class="ctrl">
                <option value="both">ذهاب وعودة (100%)</option>
                <option value="morning">ذهاب فقط (60%)</option>
                <option value="afternoon">عودة فقط (60%)</option>
              </select>
            </div>
            <div class="form-field">
              <label for="ta-override">رسوم مخصصة (اختياري)</label>
              <input id="ta-override" type="number" min="0" class="ctrl tabular-nums" placeholder="اتركه فارغاً للافتراضي" />
            </div>
          </div>
          <div class="toolbar" style="justify-content:flex-end;gap:8px;">
            <button type="button" class="btn" id="ta-cancel">إلغاء</button>
            <button type="button" class="btn btn-primary" id="ta-save">تأكيد التسكين</button>
          </div>
        </div>
      `,
      '600px'
    );
    if (!dialog) return;
    dialog.querySelector('#ta-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#ta-save')?.addEventListener('click', () => {
      const ovRaw = (dialog.querySelector('#ta-override') as HTMLInputElement).value.trim();
      const assignment: BusStudentAssignment = {
        studentId: (dialog.querySelector('#ta-st') as HTMLSelectElement).value,
        stopName: (dialog.querySelector('#ta-stop') as HTMLInputElement).value.trim() || activeRoute.routeName,
        tripMode: (dialog.querySelector('#ta-mode') as HTMLSelectElement).value as BusStudentAssignment['tripMode'],
        monthlyFeeOverride: ovRaw !== '' ? Math.max(0, Number(ovRaw) || 0) : undefined,
        active: true,
      };
      const res = store.assignStudentToBus(activeRoute.id, assignment);
      if (!res.ok) {
        showToast(res.error || 'تعذر تسكين الطالب');
        return;
      }
      closeModal();
      renderTransportView(container);
      showToast('تم تسكين الطالب في الحافلة');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-tr-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activeRoute) return;
      store.removeStudentFromBus(activeRoute.id, btn.dataset.trRemove || '');
      renderTransportView(container);
      showToast('تمت إزالة الطالب من الحافلة');
    });
  });

  document.getElementById('tr-print-manifest-btn')?.addEventListener('click', async () => {
    if (!activeRoute) return;
    const html = renderBusManifestPrintHtml({
      schoolName: s.letterhead.school,
      route: activeRoute,
      students: s.students,
      currency: cur,
    });
    const dialog = openModal(
      `كشف ركاب الحافلة · ${activeRoute.busCode}`,
      `
        <div class="gm-form-stack" style="gap:10px;">
          <div style="max-height:66vh;overflow:auto;background:#fff;padding:8px;border:1px solid var(--border-hairline);">${html}</div>
          <div class="toolbar" style="justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-sm" id="tr-man-pdf">${icon('import', 14)}<span>تحميل PDF</span></button>
            <button type="button" class="btn btn-sm btn-primary" id="tr-man-print">${icon('print', 14)}<span>طباعة</span></button>
          </div>
        </div>
      `,
      '840px'
    );
    if (!dialog) return;
    dialog.querySelector('#tr-man-print')?.addEventListener('click', () => {
      printHtmlDocument({ title: `كشف حافلة ${activeRoute.busCode}`, bodyHtml: html, paperSize: 'A4', orientation: 'landscape', marginMm: 8 });
    });
    dialog.querySelector('#tr-man-pdf')?.addEventListener('click', async () => {
      await downloadPdfDocument(`كشف_حافلة_${activeRoute.busCode}.pdf`, {
        title: `كشف حافلة ${activeRoute.busCode}`,
        bodyHtml: html,
        paperSize: 'A4',
        orientation: 'landscape',
        marginMm: 8,
      });
    });
  });

  document.getElementById('tr-billing-btn')?.addEventListener('click', () => {
    const defaultPeriod = new Date().toISOString().slice(0, 7);
    const dialog = openModal(
      'احتساب رسوم النقل المدرسي الشهرية',
      `
        <div class="gm-form-stack" style="gap:10px;">
          <div class="form-field">
            <label for="tb-period">الشهر المطلوب فوترته</label>
            <input id="tb-period" type="month" class="ctrl" value="${defaultPeriod}" />
          </div>
          <div id="tb-preview" class="desk-tile" style="padding:10px;gap:4px;"></div>
          <div class="toolbar" style="justify-content:flex-end;gap:8px;">
            <button type="button" class="btn" id="tb-cancel">إلغاء</button>
            <button type="button" class="btn btn-primary" id="tb-apply">إدراج الرسوم في المالية</button>
          </div>
        </div>
      `,
      '520px'
    );
    if (!dialog) return;
    const periodInp = dialog.querySelector<HTMLInputElement>('#tb-period');
    const prevEl = dialog.querySelector<HTMLElement>('#tb-preview');
    const renderPrev = () => {
      const period = periodInp?.value || defaultPeriod;
      const pv = buildBusMonthlyBillingPreview({
        routes: store.state.busRoutes || [],
        students: store.state.students,
        financeAccounts: store.state.financeAccounts,
        period,
      });
      if (prevEl) {
        prevEl.innerHTML = `
          <div>طلاب سيُفوترون: <strong class="tabular-nums">${pv.toBillCount}</strong></div>
          <div>طلاب مفوترون مسبقاً (سيُتخطون): <strong class="tabular-nums">${pv.skippedCount}</strong></div>
          <div>إجمالي المبلغ: <strong class="tabular-nums status-success">${pv.totalAmount.toLocaleString('en-US')} ${escapeHtml(sym)}</strong></div>
        `;
      }
    };
    renderPrev();
    periodInp?.addEventListener('change', renderPrev);
    dialog.querySelector('#tb-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#tb-apply')?.addEventListener('click', () => {
      const res = store.applyBusMonthlyBilling(periodInp?.value || defaultPeriod);
      if (!res.ok) {
        showToast(res.error || 'تعذر الاحتساب');
        return;
      }
      closeModal();
      showToast(`تم إدراج رسوم النقل لـ ${res.billedCount} طالب (تخطي ${res.skippedCount} مفوتر مسبقاً)`);
    });
  });
}
