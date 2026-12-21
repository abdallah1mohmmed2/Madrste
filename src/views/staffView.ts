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

export function renderStaffView(container: HTMLElement) {
  const s = store.state;
  const part = partitionStaffMembers(s.staff, s.assignments, s.timetable);

  const q = searchQuery.trim().toLowerCase();
  const filtered = s.staff.filter((u) => {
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

  const filterLabel =
    activeFilter === 'teachers'
      ? 'المعلمون والمدرسون فقط'
      : activeFilter === 'admin'
        ? 'الإداريون والمساندون فقط'
        : 'جميع المدرسين والكادر';

  container.innerHTML = `
    <section class="bento-kpi">
      <div class="kpi-card">
        <div class="kpi-head">
          <span>المعلمون والمدرسون</span>
          <span class="status-text status-info">كادر تعليمي</span>
        </div>
        <div class="kpi-value tabular-nums">${part.teachers.length}</div>
        <div class="kpi-meta">
          <span class="status-muted">مرتبطون بالحصص والإسناد</span>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span>الإداريون والمساندون</span>
          <span class="status-text status-purple">إداري / خدمات</span>
        </div>
        <div class="kpi-value tabular-nums">${part.adminAndSupport.length}</div>
        <div class="kpi-meta">
          <span class="status-muted">معزولون عن الجداول الصفية</span>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span>على رأس العمل</span>
          <span class="status-text ${part.suspendedOrEndedCount ? 'status-warning' : 'status-success'}">الحالة الوظيفية</span>
        </div>
        <div class="kpi-value tabular-nums">${part.activeCount} / ${s.staff.length}</div>
        <div class="kpi-meta">
          <span class="status-warning">مجاز: ${part.onLeaveCount}</span>
          <span class="${part.suspendedOrEndedCount ? 'status-danger' : 'status-muted'}">موقوف/منتهي: ${part.suspendedOrEndedCount}</span>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-head">
          <span>مجموع الأنصبة الأسبوعية</span>
          <span class="status-text status-success">حصة / أسبوع</span>
        </div>
        <div class="kpi-value tabular-nums">${part.teachersTotalLoad} / ${part.teachersTotalMaxLoad}</div>
        <div class="kpi-meta">
          <span class="status-muted">الرواتب الأساسية: ${part.totalMonthlyBaseSalaries.toLocaleString('en-US')} ر.ي</span>
        </div>
      </div>
    </section>

    <section class="surface-card">
      <div class="toolbar">
        <div class="toolbar-group">
          <div class="segmented" role="tablist" aria-label="تصنيف الكادر والمدرسين">
            <button type="button" class="seg-btn ${activeFilter === 'all' ? 'active' : ''}" data-staff-filter="all">
              الكل (${s.staff.length})
            </button>
            <button type="button" class="seg-btn ${activeFilter === 'teachers' ? 'active' : ''}" data-staff-filter="teachers">
              المعلمون والمدرسون (${part.teachers.length})
            </button>
            <button type="button" class="seg-btn ${activeFilter === 'admin' ? 'active' : ''}" data-staff-filter="admin">
              الإداريون والمساندون (${part.adminAndSupport.length})
            </button>
          </div>
          <input
            id="stf-dir-search"
            type="search"
            class="ctrl"
            style="min-width: 240px;"
            value="${escapeHtml(searchQuery)}"
            placeholder="بحث بالاسم، الرقم الوظيفي، التخصص، أو الهاتف..."
            aria-label="بحث في دليل المدرسين والكادر"
          />
        </div>

        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="stf-dir-att-btn">${icon('attendance', 15)}<span>حضور وأداء المدرسين</span></button>
          <button type="button" class="btn btn-sm" id="stf-dir-tt-btn">${icon('timetable', 15)}<span>الجدول الأسبوعي</span></button>
          <button type="button" class="btn btn-sm" id="stf-dir-print-btn">${icon('print', 15)}<span>طباعة الدليل</span></button>
          <button type="button" class="btn btn-sm btn-success" id="stf-dir-csv-btn">تصدير Excel/CSV</button>
          <button type="button" class="btn btn-sm btn-primary" id="stf-dir-add-btn">${icon('plus', 15)}<span>إضافة مدرس / موظف</span></button>
        </div>
      </div>

      <div class="notice-banner notice-info">
        <div>
          <strong>دليل بيانات المدرسين والكادر المستقل</strong>
          <div class="meta-line"><span>يعرض هذا السجل بيانات المعلمين والموظفين الإداريين بمعزل تام عن سجلات الطلاب والدرجات.</span></div>
        </div>
        <span class="tabular-nums">${filtered.length} سجل ظاهر · ${escapeHtml(filterLabel)}</span>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>الاسم والرقم الوظيفي</th>
              <th>التصنيف والدور</th>
              <th>التخصص والمواد الاحتياطية</th>
              <th>النصاب الأسبوعي</th>
              <th>المرتب والتواصل</th>
              <th>الحالة الوظيفية</th>
              <th>الملف الشامل</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length
                ? filtered
                    .map((u) => {
                      const teacher = isStaffTeacher(u, s.assignments, s.timetable);
                      const pct = teacher && u.maxLoad > 0 ? Math.min(100, Math.round((u.load / u.maxLoad) * 100)) : 0;
                      return `
                <tr class="${!u.active ? 'row-alert' : ''}">
                  <td>
                    <button type="button" class="student-link-btn" data-open-staff="${escapeHtml(u.id)}" title="فتح ملف الموظف الشامل">${escapeHtml(u.name)}</button>
                    <div class="meta-line">
                      <span class="tabular-nums">${escapeHtml(u.id)}</span>
                      <span class="meta-sep">·</span>
                      <span>${escapeHtml(u.scope)}</span>
                    </div>
                  </td>
                  <td>
                    <span class="status-text ${teacher ? 'status-info' : 'status-purple'}">${teacher ? 'معلم / مدرس' : 'إداري / مساند'}</span>
                    <div class="meta-line"><span>${escapeHtml(u.role)}</span></div>
                  </td>
                  <td>
                    <div><strong>${escapeHtml(u.specialty)}</strong></div>
                    ${
                      u.backupSubjects && u.backupSubjects.length > 0
                        ? `<div class="meta-line"><span>احتياط: ${escapeHtml(u.backupSubjects.join('، '))}</span></div>`
                        : `<div class="meta-line"><span>لا توجد مواد احتياطية مسجلة</span></div>`
                    }
                  </td>
                  <td>
                    ${
                      teacher
                        ? `
                        <div style="display:flex;justify-content:space-between;font-size:var(--text-xs);font-weight:700;margin-bottom:4px;">
                          <span class="tabular-nums">${u.load} / ${u.maxLoad} حصة</span>
                          <span class="tabular-nums">${pct}%</span>
                        </div>
                        <div class="progress-track" style="min-width:110px;">
                          <div class="progress-fill" style="width:${pct}%;background:${u.load >= u.maxLoad ? 'var(--danger)' : u.load >= 20 ? 'var(--warning)' : 'var(--accent)'};"></div>
                        </div>
                      `
                        : `<span class="meta-line">غير خاضع للنصاب الصفي</span>`
                    }
                  </td>
                  <td>
                    ${
                      u.salary !== undefined
                        ? `<div class="tabular-nums"><strong>${u.salary.toLocaleString('en-US')} ر.ي</strong></div>`
                        : `<div class="meta-line">المرتب غير محدد</div>`
                    }
                    <div class="meta-line">
                      ${[
                        u.phone ? `<span class="tabular-nums">${escapeHtml(u.phone)}</span>` : '',
                        u.email ? `<span>${escapeHtml(u.email)}</span>` : '',
                      ]
                        .filter(Boolean)
                        .join('<span class="meta-sep">·</span>') || '<span>لا توجد بيانات تواصل</span>'}
                    </div>
                  </td>
                  <td>
                    <select class="ctrl" style="min-height: 36px; font-size: var(--text-xs);" data-staff-hr-select="${escapeHtml(u.id)}" aria-label="الحالة الوظيفية لـ ${escapeHtml(u.name)}">
                      <option value="على رأس العمل" ${u.hrStatus === 'على رأس العمل' ? 'selected' : ''}>على رأس العمل</option>
                      <option value="مجاز" ${u.hrStatus === 'مجاز' ? 'selected' : ''}>مجاز</option>
                      <option value="موقوف" ${u.hrStatus === 'موقوف' ? 'selected' : ''}>موقوف</option>
                      <option value="منتهي الخدمة" ${u.hrStatus === 'منتهي الخدمة' ? 'selected' : ''}>منتهي الخدمة (إخلاء طرف)</option>
                    </select>
                    ${!u.active ? `<div class="meta-line status-danger">حساب مجمد</div>` : ''}
                  </td>
                  <td>
                    <button type="button" class="btn btn-sm btn-primary" data-open-staff="${escapeHtml(u.id)}">الملف الشامل</button>
                  </td>
                </tr>
              `;
                    })
                    .join('')
                : `<tr><td colspan="7" style="text-align:center;padding:24px;">لا توجد سجلات مدرسين أو موظفين مطابقة للبحث الحالي.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </section>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-staff-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.staffFilter as StaffFilter;
      renderStaffView(container);
    });
  });

  const searchInput = document.getElementById('stf-dir-search') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderStaffView(container);
    const refocused = document.getElementById('stf-dir-search') as HTMLInputElement | null;
    if (refocused) {
      refocused.focus();
      refocused.setSelectionRange(refocused.value.length, refocused.value.length);
    }
  });

  document.getElementById('stf-dir-att-btn')?.addEventListener('click', () => store.navigate('staffAttendance'));
  document.getElementById('stf-dir-tt-btn')?.addEventListener('click', () => store.navigate('staffTimetable'));
  document.getElementById('stf-dir-add-btn')?.addEventListener('click', () =>
    openAddStaffModal(activeFilter === 'admin' ? 'محاسب' : 'معلم')
  );

  document.getElementById('stf-dir-print-btn')?.addEventListener('click', () => {
    const rowsHtml = filtered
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
    const bodyHtml = `
      ${buildOfficialHeaderHtml({
        letterhead: s.letterhead,
        title: `دليل المدرسين والكادر — ${filterLabel}`,
        subtitle: `إجمالي السجلات: ${filtered.length} · المعلمون: ${part.teachers.length} · الإداريون والمساندون: ${part.adminAndSupport.length}`,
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
    const printed = printHtmlDocument({
      title: `دليل المدرسين والكادر - ${filterLabel}`,
      bodyHtml,
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 10,
    });
    showToast(printed ? `تم تجهيز دليل الكادر (${filtered.length} سجل) للطباعة` : 'تعذر فتح نافذة الطباعة');
  });

  document.getElementById('stf-dir-csv-btn')?.addEventListener('click', () => {
    downloadCsvExcel(
      `staff-directory-${new Date().toISOString().slice(0, 10)}.csv`,
      ['م', 'الاسم الكامل', 'الرقم الوظيفي', 'التصنيف', 'الدور', 'التخصص', 'مواد الاحتياط', 'النصاب الحالي', 'الحد الأقصى للنصاب', 'المرتب الشهري', 'الهاتف', 'البريد', 'العنوان', 'الحالة الوظيفية'],
      filtered.map((u, idx) => {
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
    showToast(`تم تصدير دليل المدرسين والكادر (${filtered.length} سجل)`);
  });

  container.querySelectorAll<HTMLSelectElement>('[data-staff-hr-select]').forEach((sel) => {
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
}
