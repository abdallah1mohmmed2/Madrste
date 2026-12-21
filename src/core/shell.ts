import { CLOUD_ROLE_META, canAccessRouteForCloudRole } from './cloudRbac';
import { cloudSync } from './cloudSync';
import {
  filterOmniboxEntities,
  getEntityDomainMeta,
  type OmniboxScope,
} from './entitySeparation';
import { icon, type IconName } from './icons';
import {
  getSidebarToggleMeta,
  readSidebarCollapsed,
  writeSidebarCollapsed,
} from './layoutPrefs';
import { escapeHtml } from './logic';
import { pwa } from './pwa';
import { store } from './store';
import { getTeacherScopedStudents } from './teacherPortalLogic';
import { teacherPortalStore } from './teacherPortalStore';
import type { RouteId } from './types';

export type NavGroup =
  | 'لوحة التحكم'
  | 'شؤون الطلاب والقبول'
  | 'الشؤون الأكاديمية والمناهج'
  | 'الكنترول والاختبارات'
  | 'الكادر والمالية والموارد'
  | 'الأدوات والحوكمة';

export interface NavEntry {
  id: RouteId;
  label: string;
  shortLabel: string;
  icon: IconName;
  group: NavGroup;
}

export const NAV_ITEMS: NavEntry[] = [
  { id: 'dashboard', label: 'مركز القيادة', shortLabel: 'القيادة', icon: 'dashboard', group: 'لوحة التحكم' },

  { id: 'students', label: 'سجل الطلاب والصفوف', shortLabel: 'الطلاب', icon: 'students', group: 'شؤون الطلاب والقبول' },
  { id: 'attendance', label: 'حضور وغياب الطلاب', shortLabel: 'غياب الطلاب', icon: 'attendance', group: 'شؤون الطلاب والقبول' },
  { id: 'parentComms', label: 'التواصل مع أولياء الأمور', shortLabel: 'أولياء الأمور', icon: 'wifi', group: 'شؤون الطلاب والقبول' },
  { id: 'archive', label: 'أرشيف المستندات والملفات', shortLabel: 'الأرشيف', icon: 'archive', group: 'شؤون الطلاب والقبول' },

  { id: 'gradesManagement', label: 'إدارة الصفوف والشعب والمواد', shortLabel: 'الصفوف والمواد', icon: 'textbooks', group: 'الشؤون الأكاديمية والمناهج' },
  { id: 'curriculumRoadmap', label: 'خريطة المنهج التفاعلية (3D)', shortLabel: 'خريطة المنهج', icon: 'timetable', group: 'الشؤون الأكاديمية والمناهج' },
  { id: 'subjectBooks', label: 'مراجع الكتب الدراسية (PDF)', shortLabel: 'مراجع الكتب', icon: 'textbooks', group: 'الشؤون الأكاديمية والمناهج' },
  { id: 'staffTimetable', label: 'الجدول الأسبوعي للحصص', shortLabel: 'الجدول', icon: 'timetable', group: 'الشؤون الأكاديمية والمناهج' },

  { id: 'gradebook', label: 'دفتر الدرجات وأعمال السنة', shortLabel: 'الدرجات', icon: 'gradebook', group: 'الكنترول والاختبارات' },
  { id: 'teacherExamBuilder', label: 'إعداد الاختبارات والأسئلة', shortLabel: 'الاختبارات', icon: 'reports', group: 'الكنترول والاختبارات' },
  { id: 'control', label: 'الكنترول واللجان والسري', shortLabel: 'الكنترول', icon: 'control', group: 'الكنترول والاختبارات' },
  { id: 'reports', label: 'مركز التقارير والشهادات الرسمية', shortLabel: 'التقارير', icon: 'reports', group: 'الكنترول والاختبارات' },

  { id: 'staff', label: 'دليل المدرسين والكادر', shortLabel: 'المدرسون', icon: 'staff', group: 'الكادر والمالية والموارد' },
  { id: 'staffAttendance', label: 'حضور وأداء المدرسين', shortLabel: 'أداء الكادر', icon: 'attendance', group: 'الكادر والمالية والموارد' },
  { id: 'finance', label: 'المساهمات والذمم المالية', shortLabel: 'المالية', icon: 'finance', group: 'الكادر والمالية والموارد' },
  { id: 'transport', label: 'النقل المدرسي والحافلات', shortLabel: 'الحافلات', icon: 'timetable', group: 'الكادر والمالية والموارد' },
  { id: 'textbooks', label: 'مخزون وعُهد الكتب المدرسية', shortLabel: 'عُهد الكتب', icon: 'textbooks', group: 'الكادر والمالية والموارد' },

  { id: 'import', label: 'استيراد وتنظيف الإكسل', shortLabel: 'الإكسل', icon: 'import', group: 'الأدوات والحوكمة' },
  { id: 'audit', label: 'الحوكمة والتدقيق الجنائي', shortLabel: 'الحوكمة', icon: 'audit', group: 'الأدوات والحوكمة' },
];

export const TEACHER_NAV_ITEMS: NavEntry[] = [
  { id: 'dashboard', label: 'لوحة المعلم', shortLabel: 'الرئيسية', icon: 'dashboard', group: 'لوحة التحكم' },
  { id: 'gradebook', label: 'دفتر درجاتي', shortLabel: 'الدرجات', icon: 'gradebook', group: 'الكنترول والاختبارات' },
  { id: 'teacherExamBuilder', label: 'إعداد الاختبارات', shortLabel: 'الاختبارات', icon: 'reports', group: 'الكنترول والاختبارات' },
  { id: 'curriculumRoadmap', label: 'خريطة المنهج 3D', shortLabel: 'المنهج', icon: 'timetable', group: 'الشؤون الأكاديمية والمناهج' },
  { id: 'subjectBooks', label: 'مراجع الكتب (PDF)', shortLabel: 'المراجع', icon: 'textbooks', group: 'الشؤون الأكاديمية والمناهج' },
  { id: 'attendance', label: 'حضور شعبي', shortLabel: 'الحضور', icon: 'attendance', group: 'شؤون الطلاب والقبول' },
  { id: 'parentComms', label: 'أولياء الأمور', shortLabel: 'التواصل', icon: 'wifi', group: 'شؤون الطلاب والقبول' },
  { id: 'staffTimetable', label: 'جدولي ومراقبتي', shortLabel: 'جدولي', icon: 'timetable', group: 'الشؤون الأكاديمية والمناهج' },
  { id: 'reports', label: 'تقاريري الخاصة', shortLabel: 'تقاريري', icon: 'reports', group: 'الكنترول والاختبارات' },
];

const MOBILE_PRIMARY_IDS: RouteId[] = ['dashboard', 'students', 'staff', 'finance'];
const TEACHER_MOBILE_PRIMARY_IDS: RouteId[] = ['dashboard', 'gradebook', 'teacherExamBuilder', 'attendance'];
let omniboxFocusTimer: number | null = null;

export function showToast(message: string) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = 'toast-item';
  el.setAttribute('role', 'status');
  el.textContent = message;
  stack.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, 3400);
}

export function openModal(title: string, bodyHtml: string, maxWidth = '580px') {
  const backdrop = document.getElementById('app-modal-backdrop');
  const dialog = document.getElementById('app-modal-dialog');
  if (!backdrop || !dialog) return;

  dialog.style.maxWidth = maxWidth;
  dialog.innerHTML = `
    <div class="section-head" style="padding-bottom: 10px; border-bottom: 1px solid var(--border-hairline);">
      <h2 class="section-title" id="app-modal-title">${escapeHtml(title)}</h2>
      <button type="button" class="btn btn-sm btn-icon" id="app-modal-close" aria-label="إغلاق النافذة">
        ${icon('close', 16)}
      </button>
    </div>
    <div id="app-modal-body">${bodyHtml}</div>
  `;
  backdrop.classList.add('open');

  document.getElementById('app-modal-close')?.addEventListener('click', closeModal);
  return dialog;
}

export function closeModal() {
  const backdrop = document.getElementById('app-modal-backdrop');
  if (backdrop) backdrop.classList.remove('open');
}

export function openCloudAccountModal() {
  const snap = cloudSync.snapshot;
  const user = snap.user;
  const roleLabel = snap.activeRole ? CLOUD_ROLE_META[snap.activeRole].label : 'غير محدد';
  const roleScopeNote =
    snap.activeMember?.role === 'teacher' && snap.activeMember.assignedGrades.length > 0
      ? `الصفوف المسندة: ${snap.activeMember.assignedGrades.join('، ')}`
      : snap.activeRole
        ? CLOUD_ROLE_META[snap.activeRole].shortDesc
        : '';
  const statusLabel = !user
    ? 'غير متصل بحساب Google — البيانات محفوظة محلياً على هذا الجهاز'
    : snap.status === 'syncing'
      ? 'جاري مزامنة البيانات مع السحابة...'
      : snap.status === 'synced'
        ? `متزامن مع Firestore · آخر حفظ: ${snap.lastSyncedAt || 'الآن'}`
        : snap.status === 'offline'
          ? 'دون اتصال بالإنترنت — التغييرات محفوظة محلياً مؤقتاً'
          : snap.status === 'error'
            ? `تنبيه مزامنة: ${snap.lastError || 'تحقق من الاتصال'}`
            : 'جاهز للمزامنة السحابية';

  const pendingInvitesHtml =
    user && snap.pendingUserInvites.length > 0
      ? `
        <div class="desk-tile" style="margin-top: 10px;">
          <div style="font-weight: 800; font-size: var(--text-sm); margin-bottom: 6px;">
            دعوات مدرسية معلّقة لبريدك (${snap.pendingUserInvites.length})
          </div>
          <div class="divided-list">
            ${snap.pendingUserInvites
              .map(
                (inv) => `
              <div class="divided-row">
                <div>
                  <strong>${escapeHtml(inv.schoolName || 'مدرسة')}</strong>
                  <div class="meta-line"><span>الدور: ${escapeHtml(CLOUD_ROLE_META[inv.role].label)}</span></div>
                </div>
                <button type="button" class="btn btn-sm btn-success" data-modal-accept-ws="${escapeHtml(inv.workspaceId)}" data-modal-accept-inv="${escapeHtml(inv.inviteId)}">قبول والانضمام</button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  const showManageBtn = !user || cloudSync.canManageMembers();

  openModal(
    'الحساب السحابي والمزامنة (Firebase)',
    user
      ? `
        <div class="notice-banner ${snap.status === 'error' ? 'notice-danger' : snap.status === 'offline' ? 'notice-warning' : 'notice-success'}">
          <div>
            <strong>${escapeHtml(user.displayName || 'مستخدم المنظومة')}</strong>
            <div class="meta-line"><span>${escapeHtml(user.email || '')}</span><span class="meta-sep">·</span><span>${escapeHtml(statusLabel)}</span></div>
            <div class="meta-line" style="margin-top: 4px;">
              <strong>الدور السحابي: ${escapeHtml(roleLabel)}</strong>
              ${snap.workspaceSchoolName ? `<span class="meta-sep">·</span><span>${escapeHtml(snap.workspaceSchoolName)}</span>` : ''}
            </div>
            ${roleScopeNote ? `<div class="meta-line"><span>${escapeHtml(roleScopeNote)}</span></div>` : ''}
          </div>
        </div>
        ${pendingInvitesHtml}
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <button type="button" class="btn btn-primary" id="cloud-push-btn">حفظ ورفع للسحابة الآن</button>
          <button type="button" class="btn" id="cloud-pull-btn">استرداد البيانات من السحابة</button>
          ${
            showManageBtn
              ? `<button type="button" class="btn" id="cloud-open-backup-btn">إدارة حسابات الموظفين والصلاحيات</button>`
              : `<button type="button" class="btn" id="cloud-open-backup-btn">السحابة والحسابات</button>`
          }
          <button type="button" class="btn btn-danger" id="cloud-signout-btn">تسجيل الخروج</button>
        </div>
      `
      : `
        <div class="notice-banner notice-info">
          <div>
            <strong>العمل المحلي نشط حالياً</strong>
            <div class="meta-line"><span>سجّل الدخول بحساب Google لمزامنة بيانات الطلاب والمدرسين والدرجات والمالية بأمان عبر السحابة والأجهزة المتعددة، أو للانضمام إلى مدرسة مدعو إليها.</span></div>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" class="btn btn-primary" id="cloud-signin-btn">تسجيل الدخول بحساب Google</button>
          <button type="button" class="btn" id="cloud-open-backup-btn">الحسابات والنسخ الاحتياطي</button>
        </div>
      `,
    '560px'
  );

  document.getElementById('cloud-signin-btn')?.addEventListener('click', async () => {
    const res = await cloudSync.signInWithGoogle();
    if (res.ok) {
      closeModal();
      showToast('تم تسجيل الدخول بحساب Google وبدء المزامنة السحابية');
    } else {
      showToast(res.error || 'تعذر تسجيل الدخول');
    }
  });

  document.getElementById('cloud-signout-btn')?.addEventListener('click', async () => {
    await cloudSync.logOut();
    closeModal();
    showToast('تم تسجيل الخروج بنجاح');
  });

  document.getElementById('cloud-push-btn')?.addEventListener('click', async () => {
    showToast('جاري حفظ البيانات في السحابة...');
    const res = await cloudSync.pushWorkspace();
    if (res.ok) {
      showToast('تم حفظ البيانات المصرّح بها في قاعدة البيانات السحابية بنجاح');
      openCloudAccountModal();
    } else {
      showToast(res.error || 'تعذر الرفع للسحابة');
    }
  });

  document.getElementById('cloud-pull-btn')?.addEventListener('click', async () => {
    const res = await cloudSync.pullWorkspace();
    if (res.ok && res.loaded) {
      closeModal();
      showToast('تم استرداد أحدث نسخة سحابية بنجاح');
    } else if (res.ok) {
      showToast('لا توجد نسخة سحابية محفوظة لهذا الحساب بعد — اضغط "حفظ ورفع للسحابة الآن"');
    } else {
      showToast(res.error || 'تعذر الاسترداد من السحابة');
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-modal-accept-ws]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const wsId = btn.dataset.modalAcceptWs || '';
      const invId = btn.dataset.modalAcceptInv || '';
      btn.disabled = true;
      const res = await cloudSync.acceptInvite(wsId, invId);
      if (res.ok) {
        closeModal();
        showToast('تم قبول الدعوة والانضمام للمدرسة بنجاح');
      } else {
        btn.disabled = false;
        showToast(res.error || 'تعذر قبول الدعوة');
      }
    });
  });

  document.getElementById('cloud-open-backup-btn')?.addEventListener('click', () => {
    closeModal();
    void import('../views/auditView').then((mod) => {
      mod.selectAuditTab('system');
      store.navigate('audit');
    });
  });
}

export function openOmnibox() {
  const isTeacher = teacherPortalStore.isTeacherMode();
  const teacherIdentity = isTeacher ? teacherPortalStore.getActiveIdentity() : null;
  const searchStudents = teacherIdentity
    ? getTeacherScopedStudents(store.state.students, teacherIdentity)
    : store.state.students;

  const dialog = openModal(
    isTeacher ? 'بحث سريع في طلاب شعبي' : 'البحث الشامل السريع (مفصول حسب الفئة)',
    `
      ${
        isTeacher
          ? ''
          : `<div class="toolbar" style="margin-bottom: 8px;">
              <div class="segmented" role="tablist" aria-label="تصفية نطاق البحث">
                <button type="button" class="seg-btn active" data-omni-scope="all">الكل</button>
                <button type="button" class="seg-btn" data-omni-scope="students">الطلاب فقط</button>
                <button type="button" class="seg-btn" data-omni-scope="staff">المدرسون والكادر فقط</button>
              </div>
            </div>`
      }
      <div class="form-field">
        <label for="omnibox-query">${isTeacher ? 'ابحث باسم الطالب أو رقم الجلوس ضمن شعبك فقط' : 'ابحث باسم الطالب، الرقم الأكاديمي، رقم الجلوس، أو بيانات المدرس / الموظف'}</label>
        <input id="omnibox-query" type="search" class="ctrl" placeholder="مثال: عمر الحربي، 1001..." />
      </div>
      <div id="omnibox-results" style="max-height: 380px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px;"></div>
    `,
    '640px'
  );
  if (!dialog) return;

  const input = document.getElementById('omnibox-query') as HTMLInputElement | null;
  const resultsEl = document.getElementById('omnibox-results');
  if (!input || !resultsEl) return;

  let currentScope: OmniboxScope = isTeacher ? 'students' : 'all';

  const renderResults = (q: string) => {
    const { students: matchedStudents, staff: matchedStaff } = filterOmniboxEntities({
      students: searchStudents,
      staff: isTeacher ? [] : store.state.staff,
      query: q,
      scope: currentScope,
    });

    const sectionsHtml: string[] = [];

    if (currentScope !== 'staff') {
      const studentRows = matchedStudents
        .map((s) => {
          const metaBalHtml = isTeacher
            ? `<span>${escapeHtml(s.grade)}</span>${s.seat ? `<span class="meta-sep">·</span><span class="tabular-nums">جلوس: ${s.seat}</span>` : ''}`
            : (() => {
                const bal = store.getStudentBalance(s.id);
                const balText =
                  bal.dir === 'alayh'
                    ? `عليه ${bal.absBal.toLocaleString()} ${bal.sym}`
                    : bal.dir === 'lahu'
                      ? `له ${bal.absBal.toLocaleString()} ${bal.sym}`
                      : 'خالص الذمة';
                return `
                  <span class="status-info">طالب</span><span class="meta-sep">·</span>
                  <span class="tabular-nums">${escapeHtml(s.id)}</span><span class="meta-sep">·</span>
                  <span>${escapeHtml(s.grade)}</span><span class="meta-sep">·</span>
                  <span>${escapeHtml(balText)}</span>
                `;
              })();
          return `
            <div class="divided-row">
              <div>
                <button type="button" class="student-link-btn" data-open-student="${escapeHtml(s.id)}">${escapeHtml(s.name)}</button>
                <div class="meta-line">
                  ${metaBalHtml}
                </div>
              </div>
              <div class="toolbar-group">
                <button type="button" class="btn btn-sm btn-primary" data-open-student="${escapeHtml(s.id)}">${isTeacher ? 'عرض البطاقة' : 'ملف الطالب'}</button>
                ${
                  isTeacher
                    ? `<button type="button" class="btn btn-sm" data-jump-route="gradebook">دفتر درجاتي</button>`
                    : `<button type="button" class="btn btn-sm" data-jump-route="attendance">حضور الطلاب</button>`
                }
              </div>
            </div>
          `;
        })
        .join('');

      if (matchedStudents.length > 0 || currentScope === 'students') {
        sectionsHtml.push(`
          <section>
            <div class="meta-line" style="font-weight: 800; color: var(--text-primary); padding-bottom: 6px; border-bottom: 1px solid var(--border-hairline);">
              <span>قسم الطلاب</span><span class="meta-sep">·</span><span class="tabular-nums">(${matchedStudents.length})</span>
            </div>
            <div class="divided-list">
              ${studentRows || `<div class="meta-line" style="padding: 12px; justify-content: center;">لا يوجد طلاب مطابقون</div>`}
            </div>
          </section>
        `);
      }
    }

    if (currentScope !== 'students') {
      const staffRows = matchedStaff
        .map(
          (u) => `
            <div class="divided-row">
              <div>
                <button type="button" class="student-link-btn" data-open-staff="${escapeHtml(u.id)}">${escapeHtml(u.name)}</button>
                <div class="meta-line">
                  <span class="status-purple">${escapeHtml(u.role)}</span><span class="meta-sep">·</span>
                  <span class="tabular-nums">${escapeHtml(u.id)}</span><span class="meta-sep">·</span>
                  <span>${escapeHtml(u.specialty)}</span>
                </div>
              </div>
              <div class="toolbar-group">
                <button type="button" class="btn btn-sm btn-primary" data-open-staff="${escapeHtml(u.id)}">ملف الموظف</button>
                <button type="button" class="btn btn-sm" data-jump-route="staff">دليل الكادر</button>
              </div>
            </div>
          `
        )
        .join('');

      if (matchedStaff.length > 0 || currentScope === 'staff') {
        sectionsHtml.push(`
          <section>
            <div class="meta-line" style="font-weight: 800; color: var(--text-primary); padding-bottom: 6px; border-bottom: 1px solid var(--border-hairline);">
              <span>قسم المدرسين والكادر</span><span class="meta-sep">·</span><span class="tabular-nums">(${matchedStaff.length})</span>
            </div>
            <div class="divided-list">
              ${staffRows || `<div class="meta-line" style="padding: 12px; justify-content: center;">لا يوجد مدرسون أو موظفون مطابقون</div>`}
            </div>
          </section>
        `);
      }
    }

    resultsEl.innerHTML =
      sectionsHtml.join('') ||
      `<div class="meta-line" style="padding: 18px; justify-content: center;">لا توجد نتائج مطابقة للبحث "${escapeHtml(q)}"</div>`;

    resultsEl.querySelectorAll<HTMLButtonElement>('[data-jump-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.jumpRoute as RouteId;
        closeModal();
        store.navigate(target);
      });
    });
  };

  dialog.querySelectorAll<HTMLButtonElement>('[data-omni-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentScope = btn.dataset.omniScope as OmniboxScope;
      dialog.querySelectorAll<HTMLButtonElement>('[data-omni-scope]').forEach((b) => {
        b.classList.toggle('active', b.dataset.omniScope === currentScope);
      });
      renderResults(input.value);
    });
  });

  renderResults('');
  input.addEventListener('input', () => renderResults(input.value));
  if (omniboxFocusTimer !== null) {
    window.clearTimeout(omniboxFocusTimer);
    omniboxFocusTimer = null;
  }
  omniboxFocusTimer = window.setTimeout(() => {
    omniboxFocusTimer = null;
    if (input.isConnected) input.focus();
  }, 40);
}

export function toggleSidebar(): boolean {
  const next = writeSidebarCollapsed(!readSidebarCollapsed());
  const shell = document.querySelector<HTMLElement>('.app-shell');
  if (shell) {
    shell.classList.toggle('sidebar-collapsed', next);
    shell.dataset.sidebar = next ? 'collapsed' : 'expanded';
  }
  const btn = document.getElementById('sidebar-toggle-btn');
  if (btn) {
    const meta = getSidebarToggleMeta(next);
    btn.setAttribute('aria-expanded', meta.expanded);
    btn.setAttribute('aria-label', meta.label);
    btn.setAttribute('title', `${meta.label} (Ctrl+B)`);
    btn.classList.toggle('is-collapsed', next);
  }
  // Notify charts/stages that measure container width (e.g. certificate fit zoom)
  window.dispatchEvent(new Event('resize'));
  return next;
}

export function renderShellFrame(activeRoute: RouteId): {
  viewportEl: HTMLElement;
} {
  const root = document.getElementById('app');
  if (!root) throw new Error('Missing #app root element');
  const isSidebarCollapsed = readSidebarCollapsed();
  const sidebarToggleMeta = getSidebarToggleMeta(isSidebarCollapsed);

  const isTeacher = teacherPortalStore.isTeacherMode();
  const teacherIdentity = isTeacher ? teacherPortalStore.getActiveIdentity() : null;
  const isCloudRestrictedTeacher =
    Boolean(cloudSync.snapshot.user && !cloudSync.snapshot.isWorkspaceOwner && cloudSync.snapshot.activeRole === 'teacher');

  const sidebarHighlightRoute: RouteId =
    activeRoute === 'studentProfile'
      ? isTeacher ? 'gradebook' : 'students'
      : activeRoute === 'staffProfile'
        ? 'staff'
        : activeRoute;
  const domainMeta = isTeacher
    ? { label: `بوابة المدرس · ${teacherIdentity?.displayName || ''}` }
    : getEntityDomainMeta(activeRoute);

  const restrictedRole =
    cloudSync.snapshot.user && !cloudSync.snapshot.isWorkspaceOwner
      ? cloudSync.snapshot.activeRole
      : null;

  const visibleNavItems = isTeacher
    ? TEACHER_NAV_ITEMS.filter(
        (item) => item.id !== 'attendance' || Boolean(teacherIdentity?.hasAttendanceDuty)
      )
    : restrictedRole
      ? NAV_ITEMS.filter((item) => canAccessRouteForCloudRole(restrictedRole, item.id))
      : NAV_ITEMS;

  const activeEntry =
    activeRoute === 'studentProfile'
      ? { id: 'studentProfile' as RouteId, label: isTeacher ? 'بطاقة الطالب (للقراءة فقط)' : 'ملف الطالب الشامل (360°)' }
      : activeRoute === 'staffProfile'
        ? { id: 'staffProfile' as RouteId, label: 'ملف الموظف / المدرس الشامل (360°)' }
        : visibleNavItems.find((n) => n.id === activeRoute) ||
          NAV_ITEMS.find((n) => n.id === activeRoute) ||
          NAV_ITEMS[0];

  const groups: NavGroup[] = [
    'لوحة التحكم',
    'شؤون الطلاب والقبول',
    'الشؤون الأكاديمية والمناهج',
    'الكنترول والاختبارات',
    'الكادر والمالية والموارد',
    'الأدوات والحوكمة',
  ];

  const visibleMobileIds = (isTeacher ? TEACHER_MOBILE_PRIMARY_IDS : MOBILE_PRIMARY_IDS).filter((id) =>
    visibleNavItems.some((item) => item.id === id)
  );

  const sidebarHtml = isTeacher
    ? `
        <div>
          <div class="nav-group-label">مساحة عمل المعلم</div>
          <div class="nav-list">
            ${visibleNavItems
              .map(
                (item) => `
              <button
                type="button"
                class="nav-item ${item.id === sidebarHighlightRoute ? 'active' : ''}"
                data-route="${item.id}"
                aria-current="${item.id === sidebarHighlightRoute ? 'page' : 'false'}"
              >
                ${icon(item.icon, 18)}
                <span class="nav-item-text">${escapeHtml(item.label)}</span>
              </button>
            `
              )
              .join('')}
          </div>
        </div>
      `
    : groups
        .map((g) => {
          const items = visibleNavItems.filter((n) => n.group === g);
          if (items.length === 0) return '';
          return `
            <div>
              <div class="nav-group-label">${g}</div>
              <div class="nav-list">
                ${items
                  .map(
                    (item) => `
                  <button
                    type="button"
                    class="nav-item ${item.id === sidebarHighlightRoute ? 'active' : ''}"
                    data-route="${item.id}"
                    aria-current="${item.id === sidebarHighlightRoute ? 'page' : 'false'}"
                  >
                    ${icon(item.icon, 18)}
                    <span class="nav-item-text">${escapeHtml(item.label)}</span>
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          `;
        })
        .join('');

  const mobileBarButtons = visibleMobileIds
    .map((id) => {
      const item = visibleNavItems.find((n) => n.id === id)!;
      return `
      <button
        type="button"
        class="mobile-nav-btn ${sidebarHighlightRoute === item.id ? 'active' : ''}"
        data-route="${item.id}"
      >
        ${icon(item.icon, 20)}
        <span>${escapeHtml(item.shortLabel)}</span>
      </button>
    `;
    })
    .join('');

  const isDrawerRouteActive = !visibleMobileIds.includes(sidebarHighlightRoute);

  const impersonationBanner = store.state.impersonating
    ? `
      <div class="notice-banner notice-warning" style="margin: 12px 24px 0;">
        <span>وضع المعاينة: تتصفح المنظومة الآن بصلاحيات ${escapeHtml(store.state.impersonating.name)} (${escapeHtml(store.state.impersonating.role)})</span>
        <button type="button" class="btn btn-sm" id="exit-impersonate-btn">إنهاء المعاينة</button>
      </div>
    `
    : '';

  root.innerHTML = `
    <div class="app-shell ${isSidebarCollapsed ? 'sidebar-collapsed' : ''}" data-sidebar="${isSidebarCollapsed ? 'collapsed' : 'expanded'}">
      <aside class="sidebar" id="app-sidebar" aria-label="القائمة الرئيسية">
        <div class="sidebar-brand">
          <div class="brand-mark" aria-hidden="true">${icon('shield', 19)}</div>
          <span class="brand-name">${isTeacher ? 'بوابة المعلم' : 'منظومة المدرسة'}</span>
        </div>
        <nav class="nav-groups">${sidebarHtml}</nav>
        <div class="sidebar-footer" style="display:flex;flex-direction:column;gap:6px;">
          ${
            isTeacher && !isCloudRestrictedTeacher
              ? `<button type="button" class="btn btn-sm" id="exit-teacher-preview-btn">
                  ${icon('arrowRight', 16)}
                  <span>العودة لوضع الإدارة</span>
                </button>`
              : ''
          }
          <button
            type="button"
            class="btn btn-sm btn-primary"
            id="pwa-install-btn"
            style="display:${!pwa.isInstalled && (pwa.deferredPrompt || pwa.isIOS) ? 'flex' : 'none'};"
          >
            ${icon('import', 16)}
            <span>${pwa.isIOS ? 'تثبيت على iPhone / iPad' : 'تثبيت التطبيق على الجهاز'}</span>
          </button>
          <button type="button" class="btn btn-sm" id="sidebar-theme-btn">
            ${icon(store.state.theme === 'dark' ? 'sun' : 'moon', 16)}
            <span>${store.state.theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}</span>
          </button>
        </div>
      </aside>

      <div class="main-column">
        <header class="topbar">
          <div class="topbar-zone-start">
            <button
              type="button"
              class="btn btn-sm btn-icon desktop-only sidebar-toggle-btn ${isSidebarCollapsed ? 'is-collapsed' : ''}"
              id="sidebar-toggle-btn"
              aria-controls="app-sidebar"
              aria-expanded="${sidebarToggleMeta.expanded}"
              aria-label="${sidebarToggleMeta.label}"
              title="${sidebarToggleMeta.label} (Ctrl+B)"
            >
              ${icon('panelRight', 19)}
            </button>
            <div class="topbar-title-stack">
              <h1 class="page-title">${escapeHtml(activeEntry.label)}</h1>
              <span class="meta-line topbar-domain-meta">${escapeHtml(domainMeta.label)}</span>
            </div>
          </div>

          <div class="topbar-zone-center">
            <button type="button" class="omnibox-btn" id="open-omnibox-btn">
              <span class="omnibox-label">
                ${icon('search', 16)}
                <span>${isTeacher ? 'بحث سريع في طلاب شعبي...' : 'بحث سريع عن طالب، موظف، أو رقم جلوس...'}</span>
              </span>
              <span class="kbd-chip">Ctrl+K</span>
            </button>
          </div>

          <div class="topbar-zone-end">
            <button type="button" class="btn btn-sm mobile-only btn-icon" id="mobile-search-btn" aria-label="بحث سريع">
              ${icon('search', 17)}
            </button>
            <button type="button" class="btn btn-sm mobile-only btn-icon" id="mobile-theme-btn" aria-label="تبديل المظهر">
              ${icon(store.state.theme === 'dark' ? 'sun' : 'moon', 17)}
            </button>
            ${
              isTeacher
                ? `<button type="button" class="btn btn-primary btn-sm" id="topbar-teacher-sync-btn" aria-label="إرسال التعديلات للكنترول">
                    ${icon('upload', 15)}
                    <span class="quick-report-label">إرسال التعديلات للكنترول${store.state.offlineQueueCount > 0 ? ` (${store.state.offlineQueueCount})` : ''}</span>
                  </button>`
                : `<button type="button" class="btn btn-sm" id="topbar-cloud-btn" aria-label="الحساب السحابي والمزامنة">
                    ${icon('wifi', 15)}
                    <span id="topbar-cloud-label">${
                      cloudSync.snapshot.user
                        ? escapeHtml(cloudSync.snapshot.user.displayName?.split(' ')[0] || 'متزامن')
                        : 'دخول / السحابة'
                    }</span>
                  </button>
                  <button type="button" class="btn btn-primary btn-sm" id="topbar-quick-report-btn" aria-label="تصدير سريع">
                    ${icon('print', 15)}
                    <span class="quick-report-label">تصدير سريع</span>
                  </button>`
            }
          </div>
        </header>

        <div id="pwa-offline-banner" class="notice-banner notice-warning" style="display:${pwa.isOnline ? 'none' : 'flex'}; margin: 12px 24px 0;">
          <span>وضع عدم الاتصال نشط — يمكنك متابعة العمل على البيانات المخزنة مؤقتاً وستتم المزامنة عند عودة الإنترنت.</span>
        </div>

        ${impersonationBanner}

        <main class="viewport view-enter" id="main-viewport"></main>
      </div>
    </div>

    <nav class="mobile-bottom-nav" aria-label="التنقل السفلي">
      ${mobileBarButtons}
      <button
        type="button"
        class="mobile-nav-btn ${isDrawerRouteActive ? 'active' : ''}"
        id="mobile-more-btn"
        aria-expanded="false"
      >
        ${icon('menu', 20)}
        <span>المزيد</span>
      </button>
    </nav>

    <div class="mobile-drawer-backdrop" id="mobile-drawer-backdrop">
      <div class="mobile-drawer-sheet" role="dialog" aria-label="جميع شاشات المنظومة">
        <div class="drawer-handle"></div>
        <div class="section-head" style="margin-bottom: 12px;">
          <h2 class="section-title">جميع وحدات المنظومة (${visibleNavItems.length} شاشة)</h2>
          <button type="button" class="btn btn-sm" id="close-drawer-btn">إغلاق</button>
        </div>
        <div class="drawer-grid">
          ${visibleNavItems.map(
            (item) => `
            <button type="button" class="btn ${item.id === activeRoute ? 'btn-primary' : ''}" data-route="${item.id}" style="justify-content: flex-start;">
              ${icon(item.icon, 16)}
              <span>${escapeHtml(item.shortLabel)}</span>
            </button>
          `
          ).join('')}
        </div>
      </div>
    </div>

    <div class="modal-backdrop" id="app-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="app-modal-title">
      <div class="modal-dialog" id="app-modal-dialog"></div>
    </div>

    <div class="toast-stack" id="toast-stack" aria-live="polite"></div>
  `;

  // Navigation handlers
  root.querySelectorAll<HTMLButtonElement>('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.route as RouteId;
      document.getElementById('mobile-drawer-backdrop')?.classList.remove('open');
      store.navigate(target);
    });
  });

  // Desktop sidebar collapse toggle
  document.getElementById('sidebar-toggle-btn')?.addEventListener('click', toggleSidebar);

  // Theme toggles
  const toggleTheme = () => {
    store.update((s) => {
      s.theme = s.theme === 'dark' ? 'light' : 'dark';
    });
    document.documentElement.classList.toggle('dark', store.state.theme === 'dark');
  };
  document.getElementById('sidebar-theme-btn')?.addEventListener('click', toggleTheme);
  document.getElementById('mobile-theme-btn')?.addEventListener('click', toggleTheme);

  // Omnibox triggers
  document.getElementById('open-omnibox-btn')?.addEventListener('click', openOmnibox);
  document.getElementById('mobile-search-btn')?.addEventListener('click', openOmnibox);

  // Quick report CTA in header
  document.getElementById('topbar-quick-report-btn')?.addEventListener('click', () => {
    store.navigate('reports');
  });

  // Teacher single sync action in header
  document.getElementById('topbar-teacher-sync-btn')?.addEventListener('click', () => {
    void import('../views/teacherSyncModal').then((mod) => mod.openTeacherSyncModal());
  });

  // Exit local teacher preview back to admin
  document.getElementById('exit-teacher-preview-btn')?.addEventListener('click', () => {
    store.update((d) => {
      d.currentRole = 'principal';
      d.impersonating = null;
    });
    store.navigate('dashboard');
    showToast('تمت العودة إلى واجهة الإدارة');
  });

  // Cloud account & sync modal trigger
  document.getElementById('topbar-cloud-btn')?.addEventListener('click', openCloudAccountModal);

  // PWA Install button
  document.getElementById('pwa-install-btn')?.addEventListener('click', async () => {
    if (pwa.deferredPrompt) {
      const outcome = await pwa.promptInstall();
      if (outcome === 'accepted') showToast('تم تثبيت منظومة المدرسة على جهازك بنجاح');
    } else if (pwa.isIOS) {
      openModal(
        'تثبيت المنظومة على iPhone / iPad',
        `
          <p style="font-size: var(--text-sm); line-height: 1.8;">
            1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط متصفح Safari.<br />
            2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.<br />
            3. ستعمل المنظومة كـ تطبيق مستقل يدعم العمل دون اتصال.
          </p>
        `,
        '440px'
      );
    }
  });

  // Exit impersonation
  document.getElementById('exit-impersonate-btn')?.addEventListener('click', () => {
    store.update((s) => {
      s.impersonating = null;
    });
    showToast('تم إنهاء وضع المعاينة والعودة لحساب المدير');
  });

  // Mobile Drawer
  const drawerBackdrop = document.getElementById('mobile-drawer-backdrop');
  const moreBtn = document.getElementById('mobile-more-btn');
  moreBtn?.addEventListener('click', () => {
    drawerBackdrop?.classList.add('open');
    moreBtn.setAttribute('aria-expanded', 'true');
  });
  document.getElementById('close-drawer-btn')?.addEventListener('click', () => {
    drawerBackdrop?.classList.remove('open');
    moreBtn?.setAttribute('aria-expanded', 'false');
  });
  drawerBackdrop?.addEventListener('click', (e) => {
    if (e.target === drawerBackdrop) {
      drawerBackdrop.classList.remove('open');
      moreBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  // Modal backdrop close
  const modalBackdrop = document.getElementById('app-modal-backdrop');
  modalBackdrop?.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeModal();
  });

  return {
    viewportEl: document.getElementById('main-viewport') as HTMLElement,
  };
}
