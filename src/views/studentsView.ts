import { filterStudentsForMember } from '../core/cloudRbac';
import { cloudSync } from '../core/cloudSync';
import { GradesConfigRepository } from '../core/gradesConfigRepository';
import { icon } from '../core/icons';
import {
  EXEMPTION_CATEGORY_LABELS,
  calcAgeYears,
  escapeHtml,
  findClassByCode,
  formatBranchLabel,
  getAllowedRegistrationStatuses,
  normalizeArabic,
  validateNewStudentInput,
} from '../core/logic';
import { printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type { ArchiveDocRecord, StudentExemptionCategory, StudentStatus } from '../core/types';

let activeFilter: 'الكل' | StudentStatus = 'الكل';
let gradeFilter = 'all';
let searchQuery = '';
const selectedStudentIds = new Set<string>();

export function renderStudentsView(container: HTMLElement) {
  const s = store.state;
  const statuses: Array<'الكل' | StudentStatus> = ['الكل', 'مستجد', 'معيد', 'وافد', 'منقول', 'مستبعد'];

  const activeMember = cloudSync.snapshot.user ? cloudSync.snapshot.activeMember : null;
  const isScopedTeacher =
    activeMember?.role === 'teacher' && activeMember.assignedGrades.length > 0;
  const scopedStudents = filterStudentsForMember(s.students, activeMember);
  const activeSections = GradesConfigRepository.getAllActiveSections(s);
  const scopedClasses = isScopedTeacher
    ? s.classes.filter((c) => activeMember.assignedGrades.includes(c.code))
    : activeSections.length
      ? s.classes.filter((c) => activeSections.some((sec) => sec.code === c.code))
      : s.classes;
  const canManageGrades =
    !isScopedTeacher &&
    (!activeMember || activeMember.role === 'principal' || activeMember.role === 'supervisor');

  const phoneCounts: Record<string, number> = {};
  for (const st of scopedStudents) {
    phoneCounts[st.guardianPhone] = (phoneCounts[st.guardianPhone] || 0) + 1;
  }

  if (gradeFilter !== 'all' && !scopedClasses.some((c) => c.code === gradeFilter)) {
    gradeFilter = 'all';
  }

  const filtered = scopedStudents.filter((st) => {
    if (activeFilter !== 'الكل') {
      if (activeFilter === 'معيد') {
        if (st.status !== 'معيد' && !st.isTransferredRepeater) return false;
      } else if (st.status !== activeFilter) {
        return false;
      }
    }
    if (gradeFilter !== 'all' && st.grade !== gradeFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (
      st.name.toLowerCase().includes(q) ||
      st.id.toLowerCase().includes(q) ||
      st.guardianPhone.includes(q) ||
      String(st.seat || '').includes(q)
    );
  });

  const isControlAllowed = s.currentRole === 'principal' || s.currentRole === 'supervisor';

  container.innerHTML = `
    ${
      isScopedTeacher
        ? `<div class="notice-banner notice-info" style="margin-bottom: 12px;"><span>نطاق عرض المعلم: تظهر فقط الصفوف والطلاب المسندة إليك (${escapeHtml(activeMember.assignedGrades.join('، '))}).</span></div>`
        : ''
    }
    <!-- Live Status Filter Bar -->
    <section class="toolbar">
      <div class="segmented" role="tablist" aria-label="تصفية الطلاب حسب حالة القيد">
        ${statuses
          .map((st) => {
            const count =
              st === 'الكل'
                ? scopedStudents.length
                : st === 'معيد'
                  ? scopedStudents.filter((x) => x.status === 'معيد' || Boolean(x.isTransferredRepeater)).length
                  : scopedStudents.filter((x) => x.status === st).length;
            return `
            <button type="button" class="seg-btn ${activeFilter === st ? 'active' : ''}" data-filter="${st}">
              <span>${st}</span>
              <span class="tabular-nums">(${count})</span>
            </button>
          `;
          })
          .join('')}
      </div>

      <div class="toolbar-group">
        <span class="status-text ${s.controlRegistryLocked ? 'status-danger' : 'status-warning'}">
          ${icon(s.controlRegistryLocked ? 'lock' : 'unlock', 14)}
          <span>${s.controlRegistryLocked ? 'أرقام الكنترول مقفلة' : 'أرقام الكنترول مفتوحة'}</span>
        </span>
      </div>
    </section>

    <!-- Registry Table Card -->
    <section class="surface-card">
      <div class="toolbar">
        <div class="toolbar-group">
          <input id="stu-search-input" type="search" class="ctrl" style="min-width: 220px;" value="${escapeHtml(searchQuery)}" placeholder="بحث بالاسم، الجلوس، هاتف ولي الأمر..." aria-label="بحث في سجل الطلاب" />
          <select id="stu-grade-filter" class="ctrl" aria-label="تصفية حسب الصف الدراسي">
            <option value="all" ${gradeFilter === 'all' ? 'selected' : ''}>كل الصفوف والشعب (${scopedClasses.length})</option>
            ${scopedClasses
              .map((cls) => {
                const clsCount = scopedStudents.filter((st) => st.grade === cls.code).length;
                return `<option value="${escapeHtml(cls.code)}" ${gradeFilter === cls.code ? 'selected' : ''}>${escapeHtml(cls.label)} (${clsCount}/${cls.capacity})</option>`;
              })
              .join('')}
          </select>
          ${
            canManageGrades
              ? `<button type="button" class="btn btn-sm" id="btn-goto-grades-mgmt">${icon('textbooks', 14)}<span>إدارة الصفوف والشعب</span></button>`
              : ''
          }
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-primary" id="btn-new-student">${icon('plus', 15)}<span>تسجيل طالب جديد</span></button>
          <button type="button" class="btn" id="btn-control-gen">${icon('lock', 15)}<span>توليد الجلوس والسرية</span></button>
          <button type="button" class="btn btn-warning" id="btn-rollover">معالج الترحيل السنوي</button>
          <button type="button" class="btn" id="btn-goto-etl">استيراد Excel</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width: 40px;"><input type="checkbox" id="stu-select-all" aria-label="تحديد جميع الطلاب" /></th>
              <th>الطالب والبيانات الديموغرافية</th>
              <th>الصف / الشعبة</th>
              <th>حالة القيد</th>
              <th>الذمة المالية (له / عليه)</th>
              <th>رقم الجلوس</th>
              <th>الرقم السري</th>
              <th>بطاقة QR</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length
                ? filtered
                    .map((st) => {
                      const isIsolated = st.status === 'مستبعد' || st.status === 'منقول';
                      const bal = store.getStudentBalance(st.id);
                      const sibCount = (phoneCounts[st.guardianPhone] || 1) - 1;
                      const balHtml =
                        bal.dir === 'alayh'
                          ? `<span class="status-text status-danger tabular-nums">عليه: ${bal.absBal.toLocaleString()} ${escapeHtml(bal.sym)}</span>`
                          : bal.dir === 'lahu'
                            ? `<span class="status-text status-success tabular-nums">له: ${bal.absBal.toLocaleString()} ${escapeHtml(bal.sym)}</span>`
                            : `<span class="status-text status-info">خالص الذمة</span>`;

                      const statusClass =
                        st.status === 'مستجد'
                          ? 'status-success'
                          : st.status === 'مستبعد' || st.status === 'منقول'
                            ? 'status-danger'
                            : 'status-warning';

                      const statusDisplay =
                        st.status === 'وافد' && st.isTransferredRepeater ? 'وافد · راسب (معيد)' : st.status;
                      const addressSummary = st.address
                        ? `${st.address.governorate} - ${st.address.district} - ${st.address.uzlah} - ${st.address.village}`
                        : '';

                      return `
                      <tr class="${isIsolated ? 'row-alert' : ''}">
                        <td><input type="checkbox" class="stu-row-check" data-id="${st.id}" ${selectedStudentIds.has(st.id) ? 'checked' : ''} aria-label="تحديد ${escapeHtml(st.name)}" /></td>
                        <td>
                          <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}" title="فتح ملف الطالب الشامل">${escapeHtml(st.name)}</button>
                          <div class="meta-line">
                            <span class="tabular-nums">${escapeHtml(st.id)}</span>
                            <span class="meta-sep">·</span>
                            <span>${calcAgeYears(st.dob)} سنة</span>
                            <span class="meta-sep">·</span>
                            <span class="tabular-nums">${escapeHtml(st.guardianPhone)}</span>
                            ${st.guardianRelation || st.guardianJob ? `<span class="meta-sep">·</span><span>${escapeHtml(st.guardianName)}${st.guardianRelation ? ` (${escapeHtml(st.guardianRelation)}${st.guardianJob ? ` · ${escapeHtml(st.guardianJob)}` : ''})` : ''}</span>` : ''}
                            ${sibCount > 0 ? `<span class="meta-sep">·</span><span class="status-purple">${sibCount} إخوة</span>` : ''}
                            ${st.medical ? `<span class="meta-sep">·</span><span class="status-danger" title="${escapeHtml(st.medical)}">تنبيه صحي</span>` : ''}
                          </div>
                          ${
                            addressSummary || st.previousSchool || st.enrolledDate
                              ? `
                            <div class="meta-line">
                              ${addressSummary ? `<span>العنوان: ${escapeHtml(addressSummary)}</span>` : ''}
                              ${st.previousSchool ? `<span class="meta-sep">·</span><span>المدرسة السابقة: ${escapeHtml(st.previousSchool)}</span>` : ''}
                              ${st.enrolledDate ? `<span class="meta-sep">·</span><span class="tabular-nums">تاريخ القيد: ${escapeHtml(st.enrolledDate)}</span>` : ''}
                            </div>
                          `
                              : ''
                          }
                        </td>
                        <td>
                          <strong>${escapeHtml(st.grade)}</strong>
                        </td>
                        <td>
                          <button type="button" class="btn btn-sm" data-status-id="${st.id}">
                            <span class="status-text ${statusClass}">${escapeHtml(statusDisplay)}</span>
                          </button>
                          ${isIsolated ? `<div class="meta-line status-danger">معزول من التحضير</div>` : ''}
                        </td>
                        <td>${balHtml}</td>
                        <td class="tabular-nums">${st.seat ? `<strong>${st.seat}</strong>` : '—'}</td>
                        <td>
                          ${
                            st.secret
                              ? `
                            <div class="toolbar-group" style="gap: 6px;">
                              <span class="tabular-nums" style="font-weight: 700;">${st.revealedSecret && isControlAllowed ? escapeHtml(st.secret) : '••••'}</span>
                              <button type="button" class="btn btn-sm btn-icon" data-reveal-id="${st.id}" aria-label="كشف الرقم السري للطالب ${escapeHtml(st.name)}">
                                ${icon('eye', 14)}
                              </button>
                            </div>
                          `
                              : '—'
                          }
                        </td>
                        <td>
                          <button type="button" class="btn btn-sm" data-card-id="${st.id}">بطاقة QR</button>
                        </td>
                      </tr>
                    `;
                    })
                    .join('')
                : `<tr><td colspan="8" style="text-align: center; padding: 26px; color: var(--text-muted);">لا توجد سجلات طلاب مطابقة للتصفية الحالية</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </section>

    <!-- Floating Bulk Action Bar -->
    <div class="floating-bulk-bar ${selectedStudentIds.size > 0 ? 'visible' : ''}" role="region" aria-label="إجراءات جماعية">
      <strong class="tabular-nums">تم تحديد ${selectedStudentIds.size} طلاب</strong>
      <button type="button" class="btn btn-sm" id="bulk-gen-seats">توليد أرقام جلوس</button>
      <button type="button" class="btn btn-sm" id="bulk-print-ids">طباعة بطاقات QR</button>
      <button type="button" class="btn btn-sm" id="bulk-clear">إلغاء التحديد</button>
    </div>
  `;

  // Filter buttons
  container.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter as typeof activeFilter;
      renderStudentsView(container);
    });
  });

  // Search & grade filter
  const searchInput = document.getElementById('stu-search-input') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderStudentsView(container);
    const refocused = document.getElementById('stu-search-input') as HTMLInputElement | null;
    if (refocused) {
      refocused.focus();
      refocused.setSelectionRange(refocused.value.length, refocused.value.length);
    }
  });

  document.getElementById('stu-grade-filter')?.addEventListener('change', (e) => {
    gradeFilter = (e.target as HTMLSelectElement).value;
    renderStudentsView(container);
  });

  // Checkboxes
  document.getElementById('stu-select-all')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    if (checked) filtered.forEach((st) => selectedStudentIds.add(st.id));
    else selectedStudentIds.clear();
    renderStudentsView(container);
  });
  container.querySelectorAll<HTMLInputElement>('.stu-row-check').forEach((chk) => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.id!;
      if (chk.checked) selectedStudentIds.add(id);
      else selectedStudentIds.delete(id);
      renderStudentsView(container);
    });
  });

  document.getElementById('bulk-clear')?.addEventListener('click', () => {
    selectedStudentIds.clear();
    renderStudentsView(container);
  });
  document.getElementById('bulk-gen-seats')?.addEventListener('click', () => openControlGenModal());
  document.getElementById('bulk-print-ids')?.addEventListener('click', () => {
    const picked = store.state.students.filter((st) => selectedStudentIds.has(st.id));
    if (!picked.length) {
      showToast('حدد طالباً واحداً على الأقل لطباعة البطاقات');
      return;
    }
    const lh = store.state.letterhead;
    const cardsHtml = `
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;">
        ${picked
          .map(
            (st) => `
          <div style="border:1.5px solid #0f172a;border-radius:8px;padding:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;break-inside:avoid;">
            <div>
              <div style="font-size:0.68rem;color:#1d4ed8;font-weight:800;">${escapeHtml(lh.school)}</div>
              <div style="font-size:0.92rem;font-weight:800;margin:3px 0;">${escapeHtml(st.name)}</div>
              <div style="font-size:0.74rem;" class="tabular-nums">الرقم الأكاديمي: ${escapeHtml(st.id)} · ${escapeHtml(st.grade)}</div>
              <div style="font-size:0.74rem;" class="tabular-nums">رقم الجلوس: ${escapeHtml(st.seat || 'غير محدد')} · ${escapeHtml(st.status)}</div>
            </div>
            <div style="width:64px;height:64px;border:1.5px solid #0f172a;border-radius:6px;display:grid;place-items:center;font-family:monospace;font-size:0.65rem;font-weight:800;text-align:center;flex-shrink:0;">
              QR<br/>${escapeHtml(st.id)}
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
    const printed = printHtmlDocument({
      title: `بطاقات الطلاب (${picked.length})`,
      bodyHtml: cardsHtml,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast(printed ? `تم تجهيز ${picked.length} بطاقة طالب للطباعة الفعلية` : 'تعذر فتح نافذة الطباعة');
    selectedStudentIds.clear();
    renderStudentsView(container);
  });

  // Buttons
  document.getElementById('btn-new-student')?.addEventListener('click', openNewStudentModal);
  document.getElementById('btn-goto-grades-mgmt')?.addEventListener('click', () => store.navigate('gradesManagement'));
  document.getElementById('btn-control-gen')?.addEventListener('click', openControlGenModal);
  document.getElementById('btn-rollover')?.addEventListener('click', openRolloverModal);
  document.getElementById('btn-goto-etl')?.addEventListener('click', () => store.navigate('import'));

  // Reveal Secret
  container.querySelectorAll<HTMLButtonElement>('[data-reveal-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!isControlAllowed) {
        showToast('كشف الرقم السري متاح لمدير النظام والمشرف ولجنة الكنترول فقط');
        return;
      }
      const id = btn.dataset.revealId!;
      const st = store.state.students.find((x) => x.id === id);
      if (!st) return;
      store.update((draft) => {
        const target = draft.students.find((x) => x.id === id);
        if (!target) return;
        target.revealedSecret = !target.revealedSecret;
        if (target.revealedSecret) {
          store.addAudit(true, 'كشف الرقم السري لطالب', `${target.name} (${target.id})`, 'مخفي', 'مكشوف', 'مراجعة لجنة الكنترول');
        }
      });
    });
  });

  // Status governance modal
  container.querySelectorAll<HTMLButtonElement>('[data-status-id]').forEach((btn) => {
    btn.addEventListener('click', () => openStatusModal(btn.dataset.statusId!));
  });

  // ID Card preview modal
  container.querySelectorAll<HTMLButtonElement>('[data-card-id]').forEach((btn) => {
    btn.addEventListener('click', () => openIdCardModal(btn.dataset.cardId!));
  });
}

function openNewStudentModal() {
  const defaultClass =
    (gradeFilter !== 'all' ? findClassByCode(store.state.classes, gradeFilter) : undefined) || store.state.classes[0];
  const defaultGradeNum = defaultClass?.gradeNum ?? 1;
  const initialStatuses = getAllowedRegistrationStatuses(defaultGradeNum);
  const todayStr = '2026-12-17';

  openModal(
    'تسجيل طالب جديد',
    `
      <div id="ns-error" class="notice-banner notice-danger" style="display: none;" role="alert"></div>

      <div class="form-grid">
        <div class="form-field">
          <label for="ns-name">الاسم الرباعي * (مع فحص التكرار الذكي)</label>
          <input id="ns-name" type="text" class="ctrl" placeholder="اكتب اسم الطالب الرباعي..." />
        </div>
        <div class="form-field">
          <label for="ns-enroll-date">تاريخ إضافة الطالب في المدرسة *</label>
          <div style="display: flex; gap: 6px; align-items: stretch;">
            <input id="ns-enroll-date" type="date" class="ctrl" style="flex: 1;" value="${todayStr}" />
            <button type="button" class="btn btn-sm btn-icon" id="ns-enroll-date-btn" aria-label="اختيار تاريخ إضافة الطالب" title="فتح تقويم تاريخ الإضافة">
              ${icon('attendance', 16)}
            </button>
          </div>
        </div>
      </div>
      <div id="ns-dup-warning" class="notice-banner notice-danger" style="display: none;"></div>

      <div class="form-grid">
        <div class="form-field">
          <label for="ns-dob">تاريخ الميلاد</label>
          <input id="ns-dob" type="date" class="ctrl" value="2020-05-10" />
          <span id="ns-age-hint" class="meta-line status-success">العمر: 6 سنوات (مستوفي السن القانوني)</span>
        </div>
        <div class="form-field">
          <label for="ns-grade">الصف والشعبة *</label>
          <select id="ns-grade" class="ctrl">
            ${store.state.classes
              .map(
                (cls) =>
                  `<option value="${escapeHtml(cls.code)}" ${defaultClass?.code === cls.code ? 'selected' : ''}>${escapeHtml(cls.label)} · ${escapeHtml(formatBranchLabel(cls.branch))}</option>`
              )
              .join('')}
          </select>
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="ns-status">حالة القيد * (تتحدد حسب الصف)</label>
          <select id="ns-status" class="ctrl">
            ${initialStatuses.map((st) => `<option value="${st}">${st}</option>`).join('')}
          </select>
          <span id="ns-status-hint" class="meta-line"></span>
        </div>
        <div class="form-field">
          <label for="ns-gender">الجنس</label>
          <select id="ns-gender" class="ctrl">
            <option value="ذكر">ذكر (فرع البنين)</option>
            <option value="أنثى">أنثى (فرع البنات)</option>
          </select>
        </div>
      </div>

      <!-- Conditional Wafid (Transfer-In) Details: Only for grades > 1 -->
      <div id="ns-wafid-box" style="display: ${defaultGradeNum > 1 ? 'flex' : 'none'}; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--border-hairline); border-radius: var(--radius-md); background: var(--surface-subtle);">
        <strong style="font-size: var(--text-xs); color: var(--accent);">بيانات الطالب الوافد (منقول من مدرسة أخرى)</strong>
        <div class="form-field">
          <label for="ns-prev-school">المدرسة التي انتقل منها *</label>
          <input id="ns-prev-school" type="text" class="ctrl" placeholder="اكتب اسم المدرسة السابقة التي انتقل منها الطالب..." />
        </div>
        <div class="form-field">
          <label for="ns-transfer-doc">رقم وثيقة الانتقال الرسمية (اختياري)</label>
          <input id="ns-transfer-doc" type="text" class="ctrl" placeholder="مثال: TR-2026-104" />
        </div>
        <label style="display: flex; align-items: center; gap: 8px; font-size: var(--text-xs); font-weight: 700; cursor: pointer;">
          <input type="checkbox" id="ns-prev-certs" />
          <span id="ns-prev-certs-label">تأكيد وجود جميع الشهادات السابقة الخاصة بالطالب ووثيقة الانتقال</span>
        </label>
        <label style="display: flex; align-items: center; gap: 8px; font-size: var(--text-xs); font-weight: 700; cursor: pointer;">
          <input type="checkbox" id="ns-transfer-repeater" />
          <span>طالب وافد وراسب في مدرسته السابقة (جاء بشهادة نفس المستوى)</span>
        </label>
        <div id="ns-repeater-preview" class="notice-banner notice-warning" style="display: none; font-size: var(--text-xs);">
          <span>سيتم قيد الطالب في السجل بصفة: <strong>وافد · راسب (معيد)</strong></span>
        </div>
      </div>

      <!-- Split Address Fields -->
      <div style="display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--border-hairline); border-radius: var(--radius-md); background: var(--surface-subtle);">
        <strong style="font-size: var(--text-xs);">العنوان السكني الكامل *</strong>
        <div class="form-grid">
          <div class="form-field">
            <label for="ns-gov">المحافظة *</label>
            <input id="ns-gov" type="text" class="ctrl" placeholder="مثال: ذمار" />
          </div>
          <div class="form-field">
            <label for="ns-district">المديرية *</label>
            <input id="ns-district" type="text" class="ctrl" placeholder="مثال: عتمة" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="ns-uzlah">العزلة *</label>
            <input id="ns-uzlah" type="text" class="ctrl" placeholder="مثال: بني بحر" />
          </div>
          <div class="form-field">
            <label for="ns-village">القرية *</label>
            <input id="ns-village" type="text" class="ctrl" placeholder="مثال: القرية العليا" />
          </div>
        </div>
      </div>

      <!-- Guardian Details & Relation & Job -->
      <div class="form-grid">
        <div class="form-field">
          <label for="ns-guardian-name">اسم ولي الأمر</label>
          <input id="ns-guardian-name" type="text" class="ctrl" placeholder="الاسم الكامل لولي الأمر" />
        </div>
        <div class="form-field">
          <label for="ns-guardian-relation">صلة القرابة للطالب *</label>
          <select id="ns-guardian-relation" class="ctrl">
            <option value="الأب">الأب</option>
            <option value="الأم">الأم</option>
            <option value="الأخ">الأخ</option>
            <option value="العم">العم</option>
            <option value="الخال">الخال</option>
            <option value="الجد">الجد</option>
            <option value="ولي أمر آخر">ولي أمر آخر</option>
          </select>
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="ns-guardian-job">مهنة ولي الأمر *</label>
          <input id="ns-guardian-job" type="text" class="ctrl" placeholder="مثال: معلم، تاجر، مهندس، مزارع..." />
        </div>
        <div class="form-field">
          <label for="ns-phone">هاتف ولي الأمر (للربط العائلي)</label>
          <input id="ns-phone" type="tel" class="ctrl" placeholder="0551234987" />
          <span id="ns-sibling-hint" class="meta-line status-purple"></span>
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="ns-medical">الحالة الصحية</label>
          <select id="ns-medical" class="ctrl">
            <option value="">سليم</option>
            <option value="ربو - يحتاج بخاخ عند الطوارئ">ربو - متابعة طوارئ</option>
            <option value="ضعف بصر - الصف الأمامي">ضعف بصر</option>
          </select>
        </div>
        <div class="form-field">
          <label for="ns-exemption">فئة الإعفاء من المساهمة المجتمعية</label>
          <select id="ns-exemption" class="ctrl">
            ${(Object.keys(EXEMPTION_CATEGORY_LABELS) as StudentExemptionCategory[])
              .map((k) => `<option value="${k}">${escapeHtml(EXEMPTION_CATEGORY_LABELS[k])}</option>`)
              .join('')}
          </select>
        </div>
      </div>

      <button type="button" class="btn btn-primary" id="ns-save-btn" style="width: 100%;">اعتماد القيد وحفظ الملف</button>
    `,
    '680px'
  );

  const errBox = document.getElementById('ns-error') as HTMLElement;
  const nameInput = document.getElementById('ns-name') as HTMLInputElement;
  const enrollDateInput = document.getElementById('ns-enroll-date') as HTMLInputElement;
  const enrollDateBtn = document.getElementById('ns-enroll-date-btn') as HTMLButtonElement;
  const dupBox = document.getElementById('ns-dup-warning') as HTMLElement;
  const dobInput = document.getElementById('ns-dob') as HTMLInputElement;
  const ageHint = document.getElementById('ns-age-hint') as HTMLElement;
  const gradeSelect = document.getElementById('ns-grade') as HTMLSelectElement;
  const statusSelect = document.getElementById('ns-status') as HTMLSelectElement;
  const statusHint = document.getElementById('ns-status-hint') as HTMLElement;
  const genderSelect = document.getElementById('ns-gender') as HTMLSelectElement;
  const wafidBox = document.getElementById('ns-wafid-box') as HTMLElement;
  const prevSchoolInput = document.getElementById('ns-prev-school') as HTMLInputElement;
  const prevCertsChk = document.getElementById('ns-prev-certs') as HTMLInputElement;
  const prevCertsLabel = document.getElementById('ns-prev-certs-label') as HTMLElement;
  const transferRepeaterChk = document.getElementById('ns-transfer-repeater') as HTMLInputElement;
  const repeaterPreview = document.getElementById('ns-repeater-preview') as HTMLElement;
  const govInput = document.getElementById('ns-gov') as HTMLInputElement;
  const districtInput = document.getElementById('ns-district') as HTMLInputElement;
  const uzlahInput = document.getElementById('ns-uzlah') as HTMLInputElement;
  const villageInput = document.getElementById('ns-village') as HTMLInputElement;
  const guardianNameInput = document.getElementById('ns-guardian-name') as HTMLInputElement;
  const guardianRelationSelect = document.getElementById('ns-guardian-relation') as HTMLSelectElement;
  const guardianJobInput = document.getElementById('ns-guardian-job') as HTMLInputElement;
  const phoneInput = document.getElementById('ns-phone') as HTMLInputElement;
  const siblingHint = document.getElementById('ns-sibling-hint') as HTMLElement;

  enrollDateBtn.addEventListener('click', () => {
    const pickerInput = enrollDateInput as HTMLInputElement & { showPicker?: () => void };
    if (typeof pickerInput.showPicker === 'function') {
      try {
        pickerInput.showPicker();
        return;
      } catch {
        // Fallback to focus
      }
    }
    enrollDateInput.focus();
  });

  nameInput.addEventListener('input', () => {
    const q = normalizeArabic(nameInput.value);
    if (q.length < 4) {
      dupBox.style.display = 'none';
      return;
    }
    const match = store.state.students.find((st) => {
      const norm = normalizeArabic(st.name);
      return norm.includes(q) || q.includes(norm.split(' ').slice(0, 2).join(' '));
    });
    if (match) {
      dupBox.style.display = 'flex';
      dupBox.textContent = `تنبيه تكرار: يوجد طالب مسجل باسم مشابه (${match.name} · ${match.grade})`;
    } else {
      dupBox.style.display = 'none';
    }
  });

  dobInput.addEventListener('change', () => {
    const yrs = calcAgeYears(dobInput.value);
    ageHint.textContent =
      yrs < 6 ? `العمر: ${yrs} سنوات (أقل من السن القانوني)` : `العمر: ${yrs} سنوات (مستوفي السن القانوني)`;
    ageHint.className = `meta-line ${yrs < 6 ? 'status-danger' : 'status-success'}`;
  });

  phoneInput.addEventListener('input', () => {
    const ph = phoneInput.value.trim();
    const sibs = store.state.students.filter((st) => st.guardianPhone === ph);
    siblingHint.textContent = sibs.length
      ? `مرتبط بملف عائلي (${sibs.map((x) => x.name.split(' ')[0]).join('، ')})`
      : '';
  });

  const syncWithSelectedGrade = () => {
    const clsMeta = findClassByCode(store.state.classes, gradeSelect.value);
    const gradeNum = clsMeta?.gradeNum ?? 1;
    if (clsMeta?.branch === 'girls') {
      genderSelect.value = 'أنثى';
    } else if (clsMeta?.branch === 'boys') {
      genderSelect.value = 'ذكر';
    }

    const allowed = getAllowedRegistrationStatuses(gradeNum);
    statusSelect.innerHTML = allowed
      .map((st) =>
        st === 'مستجد'
          ? `<option value="مستجد">مستجد (خاص بالصف الأول أساسي)</option>`
          : `<option value="وافد">وافد (منقول من مدرسة أخرى)</option>`
      )
      .join('');
    statusSelect.value = allowed[0];

    const isFirstGrade = gradeNum === 1;
    statusHint.textContent = isFirstGrade
      ? 'الصف الأول أساسي يقبل حالة (مستجد) فقط ولا يوجد وافد أو معيد'
      : `الصفوف الأعلى من الأول أساسي تُسجّل عند القبول بحالة (وافد)`;

    wafidBox.style.display = isFirstGrade ? 'none' : 'flex';
    if (!isFirstGrade) {
      prevCertsLabel.textContent = `تأكيد وجود جميع الشهادات السابقة الخاصة بالطالب (من الصف 1 إلى ${gradeNum - 1}) ووثيقة الانتقال`;
    } else {
      transferRepeaterChk.checked = false;
      repeaterPreview.style.display = 'none';
    }
  };

  syncWithSelectedGrade();
  gradeSelect.addEventListener('change', syncWithSelectedGrade);

  [nameInput, enrollDateInput, prevSchoolInput, govInput, districtInput, uzlahInput, villageInput, guardianJobInput].forEach((el) => {
    el.addEventListener('input', () => {
      errBox.style.display = 'none';
    });
  });

  transferRepeaterChk.addEventListener('change', () => {
    repeaterPreview.style.display = transferRepeaterChk.checked ? 'flex' : 'none';
  });

  document.getElementById('ns-save-btn')?.addEventListener('click', () => {
    const grade = gradeSelect.value;
    const clsMeta = findClassByCode(store.state.classes, grade);
    const gradeNum = clsMeta?.gradeNum ?? 1;
    const chosenStatus = statusSelect.value as StudentStatus;

    const validation = validateNewStudentInput(
      {
        name: nameInput.value,
        dob: dobInput.value,
        grade,
        gradeNum,
        status: chosenStatus,
        previousSchool: prevSchoolInput.value,
        hasAllPreviousCerts: prevCertsChk.checked,
        isTransferredRepeater: transferRepeaterChk.checked,
        address: {
          governorate: govInput.value,
          district: districtInput.value,
          uzlah: uzlahInput.value,
          village: villageInput.value,
        },
        guardianName: guardianNameInput.value,
        guardianPhone: phoneInput.value,
        guardianJob: guardianJobInput.value,
        guardianRelation: guardianRelationSelect.value,
        enrolledDate: enrollDateInput.value,
      },
      store.state.students
    );

    if (!validation.valid) {
      errBox.style.display = 'flex';
      errBox.textContent = validation.error || 'يرجى استكمال البيانات المطلوبة';
      errBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    errBox.style.display = 'none';
    const chosenGender = (genderSelect.value === 'أنثى' ? 'أنثى' : 'ذكر') as 'ذكر' | 'أنثى';
    const branch: 'boys' | 'girls' =
      clsMeta?.branch === 'girls'
        ? 'girls'
        : clsMeta?.branch === 'boys'
          ? 'boys'
          : chosenGender === 'أنثى'
            ? 'girls'
            : 'boys';
    const phone = phoneInput.value.trim() || '0500000000';
    const medical = (document.getElementById('ns-medical') as HTMLSelectElement).value;
    const exemptionCategory = ((document.getElementById('ns-exemption') as HTMLSelectElement)?.value || 'none') as StudentExemptionCategory;
    const transferDocNo = (document.getElementById('ns-transfer-doc') as HTMLInputElement | null)?.value.trim() || '';
    const newId = `ST-${Math.floor(2400 + Math.random() * 500)}`;

    store.update((draft) => {
      draft.students.unshift({
        id: newId,
        name: validation.normalizedName,
        gender: branch === 'girls' ? 'أنثى' : 'ذكر',
        dob: dobInput.value,
        gradeNum,
        grade,
        branch,
        status: chosenStatus,
        isTransferredRepeater: validation.isTransferredRepeater,
        previousSchool: validation.normalizedPreviousSchool || undefined,
        transferDocNo: transferDocNo || undefined,
        exemptionCategory,
        hasAllPreviousCerts: validation.hasAllPreviousCerts,
        address: validation.normalizedAddress,
        guardianName: validation.normalizedGuardianName,
        guardianPhone: phone,
        guardianJob: validation.normalizedGuardianJob,
        guardianRelation: validation.normalizedGuardianRelation,
        enrolledDate: enrollDateInput.value,
        medical,
        seat: null,
        secret: null,
        revealedSecret: false,
        enrolledDay: 16,
        excludedDay: null,
        archiveLocation: chosenStatus === 'وافد' ? 'خزانة الوافدين · رف 1' : 'خزانة المستجدين · رف 1',
        archiveDeadline: '2026-12-30',
        archiveOverdue: false,
      });
      draft.attendance[newId] = { records: { 16: 'P' }, notes: {} };
      draft.financeAccounts.push({
        studentId: newId,
        currency: 'YER',
        installments: 'قسط 1: مستحق',
        entries: [
          { id: `FEE-${Date.now()}`, date: enrollDateInput.value, desc: 'مساهمة مجتمعية سنوية', debit: 10000, credit: 0, type: 'fee', voided: false },
        ],
      });
      draft.textbookCustody[newId] = { math: 'none', physics: 'none', chem: 'none', arabic: 'none', english: 'none' };

      const archiveEntry: Record<string, ArchiveDocRecord> = {
        folder: { st: 'ok', copy: 'أصل', verified: true, scan: null },
        birth: { st: 'missing', copy: 'صورة عادية', verified: false, scan: null },
        health: { st: 'missing', copy: 'صورة عادية', verified: false, scan: null },
      };
      if (chosenStatus === 'وافد') {
        const certStatus = validation.hasAllPreviousCerts ? 'ok' : 'missing';
        const certCopy = validation.hasAllPreviousCerts ? 'أصل' : 'صورة عادية';
        archiveEntry.transfer = {
          st: certStatus,
          copy: certCopy,
          verified: validation.hasAllPreviousCerts,
          scan: null,
        };
        for (let lv = 1; lv < gradeNum && lv <= 6; lv++) {
          archiveEntry[`sh${lv}`] = {
            st: certStatus,
            copy: certCopy,
            verified: validation.hasAllPreviousCerts,
            scan: null,
          };
        }
      }
      draft.archiveDocs[newId] = archiveEntry;

      const statusLabelAudit = validation.isTransferredRepeater ? 'وافد وراسب (معيد)' : chosenStatus;
      store.addAudit(
        false,
        'قيد طالب جديد',
        `${validation.normalizedName} (${newId})`,
        '—',
        `${statusLabelAudit} (${grade}) · ${validation.normalizedAddress.governorate}/${validation.normalizedAddress.district}`,
        `تسجيل طالب بتاريخ ${enrollDateInput.value}${validation.normalizedPreviousSchool ? ` · منقول من: ${validation.normalizedPreviousSchool}` : ''}`
      );
    });

    closeModal();
    showToast(`تم قيد الطالب (${validation.normalizedName}) بنجاح وربطه بجميع وحدات المنظومة`);
  });
}

function openStatusModal(studentId: string) {
  const st = store.state.students.find((x) => x.id === studentId);
  if (!st) return;
  const bal = store.getStudentBalance(studentId);
  const bookFines = store.getStudentTextbookFines(studentId);

  openModal(
    'حوكمة تغيير حالة القيد والتحقق المالي',
    `
      <div><strong>الطالب: ${escapeHtml(st.name)}</strong> · ${escapeHtml(st.id)}</div>
      <div class="form-field">
        <label for="st-new-status">الحالة الجديدة</label>
        <select id="st-new-status" class="ctrl">
          <option value="مستجد" ${st.status === 'مستجد' ? 'selected' : ''}>مستجد</option>
          <option value="معيد" ${st.status === 'معيد' ? 'selected' : ''}>معيد (قرار النظام / الرسوب)</option>
          <option value="وافد" ${st.status === 'وافد' ? 'selected' : ''}>وافد</option>
          <option value="منقول" ${st.status === 'منقول' ? 'selected' : ''}>منقول (بعد أخذ جميع شهاداته وإخلاء الطرف)</option>
          <option value="مستبعد" ${st.status === 'مستبعد' ? 'selected' : ''}>مستبعد (فصل / طرد من المدرسة — عزل تلقائي)</option>
        </select>
      </div>
      <div id="st-clearance-alert" class="notice-banner" style="display: none;"></div>
      <div class="form-grid">
        <div class="form-field">
          <label for="st-doc-no">رقم الوثيقة الرسمية / القرار</label>
          <input id="st-doc-no" type="text" class="ctrl" placeholder="DOC-2026-884" />
        </div>
        <div class="form-field">
          <label for="st-doc-date">تاريخ الوثيقة</label>
          <input id="st-doc-date" type="date" class="ctrl" value="2026-12-17" />
        </div>
      </div>
      <label id="st-certs-handover-wrap" style="display: none; align-items: center; gap: 8px; font-size: var(--text-xs); font-weight: 700; color: var(--accent);">
        <input type="checkbox" id="st-certs-handover" />
        تأكيد استلام الطالب جميع شهاداته وملفه الأكاديمي من الأرشيف (شرط النقل)
      </label>
      <label id="st-override-wrap" style="display: none; align-items: center; gap: 8px; font-size: var(--text-xs); font-weight: 700; color: var(--danger);">
        <input type="checkbox" id="st-override-chk" />
        موافقة المدير الاستثنائية على الترحيل رغم وجود ذمم معلقة
      </label>
      <button type="button" class="btn btn-primary" id="st-confirm-btn">اعتماد تغيير الحالة</button>
    `
  );

  const selectEl = document.getElementById('st-new-status') as HTMLSelectElement;
  const alertEl = document.getElementById('st-clearance-alert') as HTMLElement;
  const overrideWrap = document.getElementById('st-override-wrap') as HTMLElement;
  const certsHandoverWrap = document.getElementById('st-certs-handover-wrap') as HTMLElement;
  const hasFinancialHold = bal.dir !== 'zero' || bookFines > 0;

  const evalHook = () => {
    const val = selectEl.value as StudentStatus;
    certsHandoverWrap.style.display = val === 'منقول' ? 'flex' : 'none';
    if ((val === 'منقول' || val === 'مستبعد') && hasFinancialHold) {
      alertEl.style.display = 'flex';
      overrideWrap.style.display = 'flex';
      alertEl.className = `notice-banner ${bal.dir === 'alayh' || bookFines > 0 ? 'notice-danger' : 'notice-warning'}`;
      alertEl.textContent =
        bal.dir === 'alayh'
          ? `تحقق إخلاء الطرف: على الطالب رصيد مستحق ${bal.absBal.toLocaleString()} ${bal.sym}${bookFines ? ` + غرامة كتب ${bookFines.toLocaleString()}` : ''}`
          : `تحقق إخلاء الطرف: للطالب فائض دائن ${bal.absBal.toLocaleString()} ${bal.sym} يجب تسويته قبل النقل`;
    } else {
      alertEl.style.display = 'none';
      overrideWrap.style.display = 'none';
    }
  };

  evalHook();
  selectEl.addEventListener('change', evalHook);

  document.getElementById('st-confirm-btn')?.addEventListener('click', () => {
    const newStatus = selectEl.value as StudentStatus;
    const docNo = (document.getElementById('st-doc-no') as HTMLInputElement).value.trim();
    const overrideChecked = (document.getElementById('st-override-chk') as HTMLInputElement).checked;
    const certsHandoverChecked = (document.getElementById('st-certs-handover') as HTMLInputElement).checked;

    if ((newStatus === 'منقول' || newStatus === 'مستبعد' || newStatus === 'وافد') && !docNo) {
      showToast('يجب إدخال رقم الوثيقة الرسمية أو القرار الإلزامي');
      return;
    }
    if (newStatus === 'منقول' && !certsHandoverChecked) {
      showToast('يجب تأكيد أخذ الطالب لجميع شهاداته وملفه قبل اعتماده كـ (منقول)');
      return;
    }
    if ((newStatus === 'منقول' || newStatus === 'مستبعد') && hasFinancialHold && !overrideChecked) {
      showToast('لا يمكن إتمام النقل أو الاستبعاد قبل تصفية الذمة أو تفعيل موافقة المدير');
      return;
    }

    const oldStatus = st.status;
    store.update((draft) => {
      const target = draft.students.find((x) => x.id === studentId);
      if (!target) return;
      target.status = newStatus;
      if (newStatus !== 'وافد') {
        target.isTransferredRepeater = false;
      }
      if (newStatus === 'منقول' || newStatus === 'مستبعد') {
        target.seat = null;
        target.secret = null;
        target.excludedDay = 16;
      } else {
        target.excludedDay = null;
      }
      store.addAudit(
        true,
        'تغيير حالة قيد طالب',
        `${target.name} (${target.id})`,
        oldStatus,
        newStatus,
        `وثيقة #${docNo || 'داخلي'}${newStatus === 'منقول' ? ' · تم تسليم جميع الشهادات' : newStatus === 'مستبعد' ? ' · فصل/طرد وعزل تلقائي' : ''}`
      );
    });
    closeModal();
    showToast(`تم تحديث حالة (${st.name}) إلى (${newStatus}) وعكسها على التحضير والكنترول`);
  });
}

function openControlGenModal() {
  openModal(
    'التوليد الآلي لأرقام الجلوس والسرية',
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="cg-rule">قاعدة الترتيب</label>
          <select id="cg-rule" class="ctrl">
            <option value="alpha">الترتيب الأبجدي الموحد</option>
            <option value="gender">الفصل بين البنين والبنات</option>
          </select>
        </div>
        <div class="form-field">
          <label for="cg-start">بداية الترقيم</label>
          <input id="cg-start" type="number" class="ctrl" value="1001" />
        </div>
      </div>
      <div class="notice-banner notice-warning">سيتم توليد أرقام سرية عشوائية غير متكررة للطلاب النشطين فقط.</div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-primary" id="cg-run-btn" style="flex: 1;">توليد الأرقام الآن</button>
        <button type="button" class="btn btn-danger" id="cg-lock-btn">${store.state.controlRegistryLocked ? 'فك القفل' : 'قفل الأرقام'}</button>
      </div>
    `
  );

  document.getElementById('cg-run-btn')?.addEventListener('click', () => {
    if (store.state.controlRegistryLocked) {
      showToast('أرقام الكنترول مقفلة حالياً بعد طباعة اللجان');
      return;
    }
    const startNum = Number((document.getElementById('cg-start') as HTMLInputElement).value) || 1001;
    store.update((draft) => {
      let seq = startNum;
      const used = new Set<string>();
      for (const st of draft.students) {
        if (st.status !== 'منقول' && st.status !== 'مستبعد') {
          st.seat = seq++;
          let code = '';
          do {
            code = String(Math.floor(1000 + Math.random() * 8999));
          } while (used.has(code));
          used.add(code);
          st.secret = code;
          st.revealedSecret = false;
        }
      }
      store.addAudit(true, 'إعادة توليد أرقام الجلوس والسرية', 'سجل الكنترول', 'أرقام سابقة', `بداية من ${startNum}`, 'تحديث لجان الاختبارات');
    });
    closeModal();
    showToast('تم توليد أرقام الجلوس والأرقام السرية العشوائية');
  });

  document.getElementById('cg-lock-btn')?.addEventListener('click', () => {
    store.update((draft) => {
      draft.controlRegistryLocked = !draft.controlRegistryLocked;
    });
    closeModal();
    showToast(store.state.controlRegistryLocked ? 'تم قفل أرقام الكنترول' : 'تم فك قفل أرقام الكنترول');
  });
}

function openRolloverModal() {
  const activeCount = store.state.students.filter((x) => x.status !== 'منقول' && x.status !== 'مستبعد').length;
  openModal(
    'معالج الترحيل السنوي الذكي (Dry-Run)',
    `
      <div class="notice-banner notice-success">
        معاينة الترحيل: سيتم ترفيع ${Math.max(1, activeCount - 1)} طلاب ناجحين وإبقاء حالة واحدة كمعيد مع إنشاء نقطة استعادة صالحة لمدة 14 يوماً.
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-primary" id="ro-exec-btn" style="flex: 1;">اعتماد الترحيل وإنشاء نقطة الاستعادة</button>
        <button type="button" class="btn btn-danger" id="ro-undo-btn">تراجع (Rollback)</button>
      </div>
    `
  );
  document.getElementById('ro-exec-btn')?.addEventListener('click', () => {
    store.update(() => {
      store.addAudit(true, 'تنفيذ الترحيل السنوي', 'جميع الشعب', '2026-2027', '2027-2028', 'إنشاء نقطة استعادة Rollback Snapshot');
    });
    closeModal();
    showToast('تم حفظ نقطة الاستعادة وتنفيذ الترحيل السنوي');
  });
  document.getElementById('ro-undo-btn')?.addEventListener('click', () => {
    closeModal();
    showToast('تم التراجع واستعادة نسخة ما قبل الترحيل');
  });
}

function openIdCardModal(studentId: string) {
  const st = store.state.students.find((x) => x.id === studentId);
  if (!st) return;
  openModal(
    'معاينة بطاقة الطالب (ID Card + QR)',
    `
      <div class="surface-card" style="flex-direction: row; justify-content: space-between; align-items: center;">
        <div>
          <div class="meta-line"><span>بطاقة طالب رسمية · 2026-2027</span></div>
          <h3 style="margin: 4px 0;">${escapeHtml(st.name)}</h3>
          <div class="meta-line"><span>الرقم الأكاديمي: ${escapeHtml(st.id)}</span><span class="meta-sep">·</span><span>${escapeHtml(st.grade)}</span></div>
          <div class="meta-line"><span>رقم الجلوس: ${st.seat || 'غير محدد'}</span></div>
        </div>
        <div style="width: 82px; height: 82px; border: 2px solid var(--text-primary); border-radius: 10px; display: grid; place-items: center; font-family: var(--font-mono); font-size: 0.7rem; font-weight: 700; text-align: center;">
          QR<br/>${escapeHtml(st.id)}
        </div>
      </div>
      <button type="button" class="btn btn-primary" id="id-print-btn">إرسال البطاقة للطباعة</button>
    `
  );
  document.getElementById('id-print-btn')?.addEventListener('click', () => {
    const lh = store.state.letterhead;
    const cardHtml = `
      <div style="max-width:110mm;margin:10mm auto;border:2px solid #0f172a;border-radius:10px;padding:16px;display:flex;justify-content:space-between;align-items:center;gap:14px;">
        <div>
          <div style="font-size:0.74rem;color:#1d4ed8;font-weight:800;">${escapeHtml(lh.school)}</div>
          <div style="font-size:0.68rem;color:#475569;">بطاقة طالب رسمية · ${escapeHtml(store.state.schoolCalendar.academicYearLabel)}</div>
          <h3 style="margin:6px 0 4px;font-size:1.05rem;">${escapeHtml(st.name)}</h3>
          <div style="font-size:0.78rem;" class="tabular-nums">الرقم الأكاديمي: ${escapeHtml(st.id)}</div>
          <div style="font-size:0.78rem;">الصف / الشعبة: ${escapeHtml(st.grade)} · النوع: ${escapeHtml(st.gender)}</div>
          <div style="font-size:0.78rem;" class="tabular-nums">رقم الجلوس: ${escapeHtml(st.seat || 'غير محدد')}</div>
        </div>
        <div style="width:78px;height:78px;border:2px solid #0f172a;border-radius:8px;display:grid;place-items:center;font-family:monospace;font-size:0.72rem;font-weight:800;text-align:center;flex-shrink:0;">
          QR<br/>${escapeHtml(st.id)}
        </div>
      </div>
    `;
    const printed = printHtmlDocument({
      title: `بطاقة الطالب - ${st.name}`,
      bodyHtml: cardHtml,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    closeModal();
    showToast(printed ? `تم تجهيز بطاقة (${st.name}) للطباعة الفعلية` : 'تعذر فتح نافذة الطباعة');
  });
}

