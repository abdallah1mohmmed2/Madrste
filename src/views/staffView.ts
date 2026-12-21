import {
  getStaffCategoryFilterMatch,
  partitionStaffMembers,
} from '../core/entitySeparation';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  downloadCsvExcel,
  downloadPdfDocument,
  printHtmlDocument,
} from '../core/printEngine';
import { showToast } from '../core/shell';
import { isStaffTeacher } from '../core/staffProfileLogic';
import { store } from '../core/store';
import type { StaffMember } from '../core/types';
import { openAddStaffModal } from './auditView';

type StaffFilter = 'all' | 'teachers' | 'admin';

let activeFilter: StaffFilter = 'all';
let searchQuery = '';
let showSalaryCols = false;
let activeStaffOutsideHandler: ((e: MouseEvent) => void) | null = null;
let activeStaffKeyHandler: ((e: KeyboardEvent) => void) | null = null;

function cleanupStaffMenuListeners() {
  if (activeStaffOutsideHandler) {
    document.removeEventListener('click', activeStaffOutsideHandler);
    activeStaffOutsideHandler = null;
  }
  if (activeStaffKeyHandler) {
    document.removeEventListener('keydown', activeStaffKeyHandler);
    activeStaffKeyHandler = null;
  }
}

function buildHrSelectHtml(u: StaffMember): string {
  return `
    <select class="ctrl" style="min-height: 30px; padding: 3px 8px; font-size: 0.78rem;" data-staff-hr-select="${escapeHtml(u.id)}" aria-label="الحالة الوظيفية لـ ${escapeHtml(u.name)}">
      <option value="على رأس العمل" ${u.hrStatus === 'على رأس العمل' ? 'selected' : ''}>على رأس العمل</option>
      <option value="مجاز" ${u.hrStatus === 'مجاز' ? 'selected' : ''}>مجاز</option>
      <option value="موقوف" ${u.hrStatus === 'موقوف' ? 'selected' : ''}>موقوف</option>
      <option value="منتهي الخدمة" ${u.hrStatus === 'منتهي الخدمة' ? 'selected' : ''}>منتهي الخدمة</option>
    </select>
  `;
}

export function renderStaffView(container: HTMLElement) {
  const s = store.state;
  const part = partitionStaffMembers(s.staff, s.assignments, s.timetable);

  const getFiltered = (): StaffMember[] => {
    const q = searchQuery.trim().toLowerCase();
    return s.staff.filter((u) => {
      if (!getStaffCategoryFilterMatch(u, activeFilter, s.assignments, s.timetable)) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        u.name,
        u.id,
        u.role,
        u.specialty,
        u.phone || '',
        u.email || '',
        u.address || '',
        u.scope || '',
        ...(u.backupSubjects || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  };

  const filterLabel =
    activeFilter === 'teachers'
      ? 'المعلمون فقط'
      : activeFilter === 'admin'
        ? 'الإداريون والمساندون فقط'
        : 'جميع المدرسين والكادر';

  const buildDirectoryPrintHtml = (rows: StaffMember[]) => {
    const rowsHtml = rows
      .map((u, idx) => {
        const teacher = isStaffTeacher(u, s.assignments, s.timetable);
        return `
          <tr>
            <td class="tabular-nums">${idx + 1}</td>
            <td style="text-align:right;"><strong>${escapeHtml(u.name)}</strong></td>
            <td class="tabular-nums">${escapeHtml(u.id)}</td>
            <td>${teacher ? 'معلم / مدرس' : 'إداري / مساند'}</td>
            <td>${escapeHtml(u.role)}</td>
            <td>${escapeHtml(u.specialty)}</td>
            <td>${escapeHtml((u.backupSubjects || []).join('، ') || '—')}</td>
            <td class="tabular-nums">${teacher ? `${u.load}/${u.maxLoad}` : '—'}</td>
            <td class="tabular-nums">${u.salary !== undefined ? u.salary.toLocaleString('en-US') : '—'}</td>
            <td class="tabular-nums">${escapeHtml(u.phone || '—')}</td>
            <td>${escapeHtml(u.hrStatus)}</td>
          </tr>
        `;
      })
      .join('');
    return `
      ${buildOfficialHeaderHtml({
        letterhead: s.letterhead,
        title: `دليل المدرسين والكادر — ${filterLabel}`,
        subtitle: `إجمالي السجلات: ${rows.length} · المعلمون: ${part.teachers.length} · الإداريون والمساندون: ${part.adminAndSupport.length}`,
        refCode: `STAFF-${new Date().toISOString().slice(0, 10)}`,
      })}
      <table>
        <thead>
          <tr>
            <th>م</th>
            <th>الاسم الكامل</th>
            <th>الرقم الوظيفي</th>
            <th>التصنيف</th>
            <th>الدور</th>
            <th>التخصص</th>
            <th>مواد الاحتياط</th>
            <th>النصاب</th>
            <th>المرتب (ر.ي)</th>
            <th>الهاتف</th>
            <th>الحالة</th>
          </tr>
        </thead>
        <tbody>${rowsHtml || '<tr><td colspan="11">لا توجد سجلات</td></tr>'}</tbody>
      </table>
      ${buildOfficialFooterHtml(['شؤون الموظفين', 'وكيل المدرسة', 'مدير المدرسة'], true)}
    `;
  };

  const buildResultsMarkup = (filtered: StaffMember[]) => {
    const colSpan = showSalaryCols ? 6 : 5;
    const rowsHtml = filtered.length
      ? filtered
          .map((u) => {
            const teacher = isStaffTeacher(u, s.assignments, s.timetable);
            const pct = teacher && u.maxLoad > 0 ? Math.min(100, Math.round((u.load / u.maxLoad) * 100)) : 0;
            const backupText =
              u.backupSubjects && u.backupSubjects.length > 0
                ? `<span class="meta-sep">·</span><span>احتياط: ${escapeHtml(u.backupSubjects.join('، '))}</span>`
                : '';

            return `
              <tr class="stu-row-compact ${!u.active ? 'row-alert' : ''}">
                <td>
                  <button type="button" class="student-link-btn" data-open-staff="${escapeHtml(u.id)}" title="فتح ملف الموظف الشامل">${escapeHtml(u.name)}</button>
                  <div class="meta-line">
                    <span class="tabular-nums">${escapeHtml(u.id)}</span>
                    <span class="meta-sep">·</span>
                    <span>${escapeHtml(u.scope)}</span>
                    ${!u.active ? `<span class="meta-sep">·</span><span class="status-danger">مجمد</span>` : ''}
                  </div>
                </td>
                <td>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="status-text ${teacher ? 'status-info' : 'status-purple'}" style="font-size:0.78rem;">${teacher ? 'معلم' : 'إداري'}</span>
                    <strong style="font-size:0.86rem;">${escapeHtml(u.specialty)}</strong>
                  </div>
                  <div class="meta-line">
                    <span>${escapeHtml(u.role)}</span>
                    ${backupText}
                  </div>
                </td>
                <td>
                  ${
                    teacher
                      ? `
                        <div style="display:flex;justify-content:space-between;font-size:0.75rem;font-weight:700;margin-bottom:3px;min-width:96px;">
                          <span class="tabular-nums">${u.load}/${u.maxLoad}</span>
                          <span class="tabular-nums">${pct}%</span>
                        </div>
                        <div class="progress-track" style="min-width:96px;height:5px;">
                          <div class="progress-fill" style="width:${pct}%;background:${u.load >= u.maxLoad ? 'var(--danger)' : u.load >= 20 ? 'var(--warning)' : 'var(--accent)'};"></div>
                        </div>
                      `
                      : `<span class="meta-line">—</span>`
                  }
                </td>
                ${
                  showSalaryCols
                    ? `
                      <td>
                        <div class="tabular-nums" style="font-size:0.84rem;"><strong>${u.salary !== undefined ? `${u.salary.toLocaleString('en-US')} ر.ي` : '—'}</strong></div>
                        <div class="meta-line">
                          ${[
                            u.phone ? `<span class="tabular-nums">${escapeHtml(u.phone)}</span>` : '',
                            u.email ? `<span>${escapeHtml(u.email)}</span>` : '',
                          ]
                            .filter(Boolean)
                            .join('<span class="meta-sep">·</span>') || '<span>—</span>'}
                        </div>
                      </td>
                    `
                    : ''
                }
                <td>${buildHrSelectHtml(u)}</td>
                <td>
                  <button type="button" class="btn btn-sm" style="min-height: 30px; padding: 3px 9px;" data-open-staff="${escapeHtml(u.id)}">الملف</button>
                </td>
              </tr>
            `;
          })
          .join('')
      : `<tr><td colspan="${colSpan}" style="text-align:center;padding:22px;color:var(--text-muted);">لا توجد سجلات مدرسين أو موظفين مطابقة للبحث الحالي.</td></tr>`;

    const mobileHtml = filtered.length
      ? filtered
          .map((u) => {
            const teacher = isStaffTeacher(u, s.assignments, s.timetable);
            return `
              <div class="stu-mobile-row ${!u.active ? 'row-alert' : ''}">
                <div class="stu-mobile-head">
                  <div style="min-width:0;flex:1;">
                    <button type="button" class="student-link-btn" data-open-staff="${escapeHtml(u.id)}">${escapeHtml(u.name)}</button>
                    <div class="meta-line">
                      <span class="status-text ${teacher ? 'status-info' : 'status-purple'}">${teacher ? 'معلم' : 'إداري'}</span>
                      <span class="meta-sep">·</span>
                      <strong>${escapeHtml(u.specialty)}</strong>
                      <span class="meta-sep">·</span>
                      <span class="tabular-nums">${escapeHtml(u.id)}</span>
                      ${!u.active ? `<span class="meta-sep">·</span><span class="status-danger">مجمد</span>` : ''}
                    </div>
                  </div>
                  <button type="button" class="btn btn-sm" style="min-height: 30px; padding: 3px 9px;" data-open-staff="${escapeHtml(u.id)}">الملف</button>
                </div>
                <div class="stu-mobile-meta">
                  <div>
                    ${teacher ? `<span class="tabular-nums"><strong>نصاب: ${u.load}/${u.maxLoad}</strong></span>` : `<span class="status-muted">${escapeHtml(u.role)}</span>`}
                    ${showSalaryCols && u.salary !== undefined ? ` <span class="meta-sep">·</span> <span class="tabular-nums">${u.salary.toLocaleString('en-US')} ر.ي</span>` : ''}
                    ${showSalaryCols && u.phone ? ` <span class="meta-sep">·</span> <span class="tabular-nums">${escapeHtml(u.phone)}</span>` : ''}
                  </div>
                  <div>${buildHrSelectHtml(u)}</div>
                </div>
              </div>
            `;
          })
          .join('')
      : `<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:var(--text-sm);">لا توجد سجلات مطابقة للبحث الحالي.</div>`;

    return `
      <div class="table-wrap stu-desktop-table">
        <table class="data-table">
          <thead>
            <tr>
              <th>الاسم</th>
              <th>التصنيف والتخصص</th>
              <th>النصاب</th>
              ${showSalaryCols ? '<th>المرتب والتواصل</th>' : ''}
              <th>الحالة الوظيفية</th>
              <th style="width: 78px;">إجراء</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="stu-mobile-list">${mobileHtml}</div>
    `;
  };

  cleanupStaffMenuListeners();
  const filtered = getFiltered();

  container.innerHTML = `
    <!-- Compact Filter Tabs + Single Inline Summary -->
    <section class="stu-filter-bar">
      <div class="segmented" role="tablist" aria-label="تصنيف الكادر والمدرسين">
        <button type="button" class="seg-btn ${activeFilter === 'all' ? 'active' : ''}" data-staff-filter="all">
          الكل (${s.staff.length})
        </button>
        <button type="button" class="seg-btn ${activeFilter === 'teachers' ? 'active' : ''}" data-staff-filter="teachers">
          المعلمون (${part.teachers.length})
        </button>
        <button type="button" class="seg-btn ${activeFilter === 'admin' ? 'active' : ''}" data-staff-filter="admin">
          الإداريون (${part.adminAndSupport.length})
        </button>
      </div>

      <div class="meta-line" style="font-size: 0.78rem;">
        <span class="status-success tabular-nums">نشط: ${part.activeCount}/${s.staff.length}</span>
        <span class="meta-sep">·</span>
        <span class="status-warning tabular-nums">مجاز: ${part.onLeaveCount}</span>
        ${part.suspendedOrEndedCount ? `<span class="meta-sep">·</span><span class="status-danger tabular-nums">موقوف/منتهي: ${part.suspendedOrEndedCount}</span>` : ''}
        <span class="meta-sep">·</span>
        <span class="tabular-nums">الأنصبة: ${part.teachersTotalLoad}/${part.teachersTotalMaxLoad}</span>
      </div>
    </section>

    <section class="surface-card">
      <div class="stu-toolbar">
        <div class="stu-toolbar-start">
          <input
            id="stf-dir-search"
            type="search"
            class="ctrl"
            value="${escapeHtml(searchQuery)}"
            placeholder="بحث بالاسم، الرقم الوظيفي، التخصص، الهاتف..."
            aria-label="بحث في دليل المدرسين والكادر"
          />
        </div>

        <div class="stu-toolbar-end">
          <button type="button" class="btn btn-sm ${showSalaryCols ? 'btn-primary' : ''}" id="stf-toggle-salary-btn" aria-pressed="${showSalaryCols}">
            ${icon('finance', 14)}
            <span>${showSalaryCols ? 'إخفاء الرواتب' : 'إظهار الرواتب'}</span>
          </button>

          <div class="stu-more-wrap">
            <button type="button" class="btn btn-sm" id="btn-stf-more" aria-expanded="false" aria-haspopup="menu">
              <span>المزيد</span>${icon('chevronDown', 13)}
            </button>
            <div class="stu-more-menu" id="stf-more-menu" role="menu">
              <button type="button" class="stu-more-item" id="stf-dir-att-btn" role="menuitem">
                ${icon('attendance', 14)}<span>حضور وأداء المدرسين</span>
              </button>
              <button type="button" class="stu-more-item" id="stf-dir-tt-btn" role="menuitem">
                ${icon('timetable', 14)}<span>الجدول الأسبوعي</span>
              </button>
              <button type="button" class="stu-more-item" id="stf-dir-print-btn" role="menuitem">
                ${icon('print', 14)}<span>طباعة الدليل</span>
              </button>
              <button type="button" class="stu-more-item" id="stf-dir-pdf-btn" role="menuitem">
                ${icon('print', 14)}<span>تحميل PDF مباشر</span>
              </button>
              <button type="button" class="stu-more-item" id="stf-dir-csv-btn" role="menuitem">
                ${icon('upload', 14)}<span>تصدير Excel/CSV</span>
              </button>
            </div>
          </div>

          <button type="button" class="btn btn-sm btn-primary" id="stf-dir-add-btn">
            ${icon('plus', 14)}<span>إضافة مدرس / موظف</span>
          </button>
        </div>
      </div>

      <div id="stf-results-count" class="meta-line" style="font-size: 0.78rem;">
        <span>عرض <strong class="tabular-nums">${filtered.length}</strong> سجل (${escapeHtml(filterLabel)})${showSalaryCols ? ` · إجمالي الرواتب الأساسية: <strong class="tabular-nums">${part.totalMonthlyBaseSalaries.toLocaleString('en-US')} ر.ي</strong>` : ' — اضغط الاسم أو زر «الملف» لفتح كامل التفاصيل.'}</span>
      </div>

      <div id="stf-results-zone">${buildResultsMarkup(filtered)}</div>
    </section>
  `;

  const wireHrSelects = () => {
    const zone = document.getElementById('stf-results-zone');
    if (!zone) return;
    zone.querySelectorAll<HTMLSelectElement>('[data-staff-hr-select]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const id = sel.dataset.staffHrSelect!;
        const val = sel.value as StaffMember['hrStatus'];
        const targetUser = store.state.staff.find((u) => u.id === id);
        if (!targetUser) return;
        const oldStatus = targetUser.hrStatus;

        if (val === 'منتهي الخدمة') {
          const clearance = store.checkClearanceForStaff(id);
          if (!clearance.canClear) {
            sel.value = oldStatus;
            showToast(`تعذر إنهاء الخدمة: ${clearance.blockers[0]} — افتح الملف الشامل لإخلاء الطرف`);
            return;
          }
        }

        store.update((draft) => {
          const u = draft.staff.find((x) => x.id === id);
          if (!u) return;
          u.hrStatus = val;
          if (val === 'منتهي الخدمة' || val === 'موقوف') {
            u.active = false;
            u.sessions = [];
            store.addAudit(true, 'تجميد تلقائي لحساب موظف (ربط HR)', u.name, oldStatus, `${val} (حساب مجمد)`, 'تحديث من دليل المدرسين والكادر');
          } else {
            u.active = true;
            store.addAudit(false, 'تحديث الحالة الوظيفية (HR)', u.name, oldStatus, val, 'تحديث من دليل المدرسين والكادر');
          }
        });
        showToast(
          val === 'منتهي الخدمة' || val === 'موقوف'
            ? `تم تجميد حساب ${targetUser.name} وإنهاء جلساته تلقائياً`
            : `تم تحديث الحالة الوظيفية لـ ${targetUser.name}`
        );
      });
    });
  };

  const refreshResultsOnly = () => {
    const zone = document.getElementById('stf-results-zone');
    const countEl = document.getElementById('stf-results-count');
    const latest = getFiltered();
    if (zone) zone.innerHTML = buildResultsMarkup(latest);
    if (countEl) {
      countEl.innerHTML = `<span>عرض <strong class="tabular-nums">${latest.length}</strong> سجل (${escapeHtml(filterLabel)})${showSalaryCols ? ` · إجمالي الرواتب الأساسية: <strong class="tabular-nums">${part.totalMonthlyBaseSalaries.toLocaleString('en-US')} ر.ي</strong>` : ' — اضغط الاسم أو زر «الملف» لفتح كامل التفاصيل.'}</span>`;
    }
    wireHrSelects();
  };

  wireHrSelects();

  container.querySelectorAll<HTMLButtonElement>('[data-staff-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.staffFilter as StaffFilter;
      renderStaffView(container);
    });
  });

  // Partial search refresh (zero focus flicker)
  const searchInput = document.getElementById('stf-dir-search') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    refreshResultsOnly();
  });

  // Salary/contact columns toggle
  document.getElementById('stf-toggle-salary-btn')?.addEventListener('click', () => {
    showSalaryCols = !showSalaryCols;
    renderStaffView(container);
  });

  // More dropdown menu
  const moreBtn = document.getElementById('btn-stf-more');
  const moreMenu = document.getElementById('stf-more-menu');
  const closeMoreMenu = () => {
    moreMenu?.classList.remove('open');
    moreBtn?.setAttribute('aria-expanded', 'false');
  };
  moreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = moreMenu?.classList.toggle('open') ?? false;
    moreBtn.setAttribute('aria-expanded', String(isOpen));
  });
  activeStaffOutsideHandler = (e: MouseEvent) => {
    if (!moreMenu?.contains(e.target as Node) && e.target !== moreBtn) {
      closeMoreMenu();
    }
  };
  activeStaffKeyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeMoreMenu();
  };
  document.addEventListener('click', activeStaffOutsideHandler);
  document.addEventListener('keydown', activeStaffKeyHandler);

  document.getElementById('stf-dir-att-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    store.navigate('staffAttendance');
  });
  document.getElementById('stf-dir-tt-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    store.navigate('staffTimetable');
  });
  document.getElementById('stf-dir-add-btn')?.addEventListener('click', () =>
    openAddStaffModal(activeFilter === 'admin' ? 'محاسب' : 'معلم')
  );

  document.getElementById('stf-dir-print-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    const latest = getFiltered();
    const printed = printHtmlDocument({
      title: `دليل المدرسين والكادر - ${filterLabel}`,
      bodyHtml: buildDirectoryPrintHtml(latest),
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 10,
    });
    showToast(printed ? `تم تجهيز دليل الكادر (${latest.length} سجل) وفتح نافذة الطباعة` : 'تعذر فتح نافذة الطباعة');
  });

  document.getElementById('stf-dir-pdf-btn')?.addEventListener('click', async () => {
    closeMoreMenu();
    const latest = getFiltered();
    const ok = await downloadPdfDocument(`staff-directory-${new Date().toISOString().slice(0, 10)}.pdf`, {
      title: `دليل المدرسين والكادر - ${filterLabel}`,
      bodyHtml: buildDirectoryPrintHtml(latest),
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 10,
    });
    showToast(ok ? `تم تحميل ملف PDF لدليل الكادر (${latest.length} سجل)` : 'تعذر توليد ملف PDF حالياً');
  });

  document.getElementById('stf-dir-csv-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    const latest = getFiltered();
    downloadCsvExcel(
      `staff-directory-${new Date().toISOString().slice(0, 10)}.csv`,
      ['م', 'الاسم الكامل', 'الرقم الوظيفي', 'التصنيف', 'الدور', 'التخصص', 'مواد الاحتياط', 'النصاب الحالي', 'الحد الأقصى للنصاب', 'المرتب الشهري', 'الهاتف', 'البريد', 'العنوان', 'الحالة الوظيفية'],
      latest.map((u, idx) => {
        const teacher = isStaffTeacher(u, s.assignments, s.timetable);
        return [
          idx + 1,
          u.name,
          u.id,
          teacher ? 'معلم / مدرس' : 'إداري / مساند',
          u.role,
          u.specialty,
          (u.backupSubjects || []).join('، '),
          teacher ? u.load : '',
          teacher ? u.maxLoad : '',
          u.salary ?? '',
          u.phone || '',
          u.email || '',
          u.address || '',
          u.hrStatus,
        ];
      })
    );
    showToast(`تم تصدير دليل المدرسين والكادر (${latest.length} سجل)`);
  });
}
