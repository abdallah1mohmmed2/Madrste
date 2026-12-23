import './styles/tokens.css';
import './styles/layout.css';
import './styles/ai-assistant.css';

import { registerSW } from 'virtual:pwa-register';
import { cloudAssets } from './core/cloudAssets';
import { canAccessRouteForCloudRole } from './core/cloudRbac';
import { cloudSync } from './core/cloudSync';
import { pwa } from './core/pwa';
import { closeModal, openOmnibox, renderShellFrame, toggleSidebar } from './core/shell';
import { store } from './core/store';
import { teacherPortalStore } from './core/teacherPortalStore';
import type { RouteId } from './core/types';
import { runViewCleanup } from './core/viewLifecycle';
import { pullCustomCertTemplatesFromCloud } from './views/appreciationCertsPanel';
import { renderArchiveView } from './views/archiveView';
import { renderAuthGateView } from './views/authGateView';
import { pullCertOverlayProfilesFromCloud } from './views/certOverlayPanel';
import { pullOfficialPrintPrefsFromCloud } from './views/officialTemplatesPanel';
import {
  renderStaffAttendanceView,
  renderStaffTimetableView,
  renderStudentAttendanceView,
} from './views/attendanceView';
import { renderAuditView } from './views/auditView';
import { renderControlView } from './views/controlView';
import { renderCurriculum3DRoadmapView } from './views/curriculum3DRoadmapView';
import { renderDashboardView } from './views/dashboardView';
import { renderFinanceView } from './views/financeView';
import { renderGradebookView } from './views/gradebookView';
import { renderGradesManagementView } from './views/gradesManagementView';
import { renderImportView } from './views/importView';
import { renderReportsView } from './views/reportsView';
import { renderStaffProfileView } from './views/staffProfileView';
import { renderStaffView } from './views/staffView';
import { renderStudentProfileView } from './views/studentProfileView';
import { renderStudentsView } from './views/studentsView';
import { renderSubjectBooksManagerView } from './views/subjectBooksManagerView';
import { renderTeacherDashboardView } from './views/teacherDashboardView';
import { renderTeacherExamBuilderView } from './views/teacherExamBuilderView';
import { renderTeacherReportsView } from './views/teacherReportsView';
import { renderTeacherScheduleView } from './views/teacherScheduleView';
import { renderTextbooksView } from './views/textbooksView';
import { renderParentCommsView } from './views/parentCommsView';
import { renderTransportView } from './views/transportView';
import { mountAiAssistant, unmountAiAssistant } from './views/aiAssistantPanel';

const VIEW_RENDERERS: Record<RouteId, (container: HTMLElement) => void> = {
  dashboard: renderDashboardView,
  students: renderStudentsView,
  gradesManagement: renderGradesManagementView,
  teacherExamBuilder: renderTeacherExamBuilderView,
  curriculumRoadmap: renderCurriculum3DRoadmapView,
  subjectBooks: renderSubjectBooksManagerView,
  attendance: renderStudentAttendanceView,
  gradebook: renderGradebookView,
  control: renderControlView,
  staff: renderStaffView,
  staffAttendance: renderStaffAttendanceView,
  staffTimetable: renderStaffTimetableView,
  finance: renderFinanceView,
  textbooks: renderTextbooksView,
  archive: renderArchiveView,
  import: renderImportView,
  reports: renderReportsView,
  audit: renderAuditView,
  studentProfile: renderStudentProfileView,
  staffProfile: renderStaffProfileView,
  parentComms: renderParentCommsView,
  transport: renderTransportView,
};

const TEACHER_ALLOWED_ROUTES: RouteId[] = [
  'dashboard',
  'gradebook',
  'teacherExamBuilder',
  'curriculumRoadmap',
  'subjectBooks',
  'attendance',
  'parentComms',
  'staffTimetable',
  'reports',
  'studentProfile',
];

let lastRoute: RouteId | null = null;
let lastCloudKey = '';
let conflictActionBusy = false;

function renderSyncConflictBanner(viewportEl: HTMLElement): void {
  const conflict = cloudSync.snapshot.syncConflict;
  if (!conflict) return;

  const banner = document.createElement('div');
  banner.className = 'sync-conflict-banner';
  banner.setAttribute('role', 'alert');
  banner.innerHTML = `
    <div class="sync-conflict-text">
      <strong>تنبيه مزامنة: توجد نسخة أحدث على السحابة</strong>
      <span>لديك تعديلات محلية غير مرفوعة وتحديثات أحدث من جهاز آخر. اختر النسخة التي تريد اعتمادها قبل المتابعة.</span>
    </div>
    <div class="sync-conflict-actions">
      <button type="button" class="btn btn-primary auth-gate-btn-compact" id="conflict-keep-local-btn" ${conflictActionBusy ? 'disabled' : ''}>
        الإبقاء على تعديلاتي ورفعها
      </button>
      <button type="button" class="btn btn-secondary auth-gate-btn-compact" id="conflict-use-cloud-btn" ${conflictActionBusy ? 'disabled' : ''}>
        تحميل النسخة السحابية
      </button>
    </div>
  `;

  viewportEl.prepend(banner);

  banner.querySelector('#conflict-keep-local-btn')?.addEventListener('click', async () => {
    if (conflictActionBusy) return;
    conflictActionBusy = true;
    renderApp();
    await cloudSync.resolveConflictKeepLocal();
    conflictActionBusy = false;
    renderApp();
  });

  banner.querySelector('#conflict-use-cloud-btn')?.addEventListener('click', async () => {
    if (conflictActionBusy) return;
    conflictActionBusy = true;
    renderApp();
    await cloudSync.resolveConflictUseCloud();
    conflictActionBusy = false;
    renderApp();
  });
}

function renderApp() {
  document.documentElement.classList.toggle('dark', store.state.theme === 'dark');

  const cloudSnap = cloudSync.snapshot;
  const appRoot = document.getElementById('app');

  if (cloudSnap.accessState !== 'ready') {
    unmountAiAssistant();
    runViewCleanup();
    lastRoute = null;
    closeModal();
    if (appRoot) {
      renderAuthGateView(appRoot);
    }
    return;
  }

  const isTeacher = teacherPortalStore.isTeacherMode();
  const restrictedRole =
    cloudSnap.user && !cloudSnap.isWorkspaceOwner ? cloudSnap.activeRole : null;
  if (
    (restrictedRole && !canAccessRouteForCloudRole(restrictedRole, store.state.route)) ||
    (isTeacher && !TEACHER_ALLOWED_ROUTES.includes(store.state.route))
  ) {
    store.navigate('dashboard');
    return;
  }

  const routeChanged =
    lastRoute !== store.state.route ||
    store.state.route === 'studentProfile' ||
    store.state.route === 'staffProfile';
  const savedScrollY = routeChanged ? 0 : window.scrollY;
  lastRoute = store.state.route;

  if (routeChanged) {
    runViewCleanup();
  }

  const { viewportEl } = renderShellFrame(store.state.route);
  const renderer = isTeacher
    ? store.state.route === 'dashboard'
      ? renderTeacherDashboardView
      : store.state.route === 'staffTimetable'
        ? renderTeacherScheduleView
        : store.state.route === 'reports'
          ? renderTeacherReportsView
          : VIEW_RENDERERS[store.state.route] || renderTeacherDashboardView
    : VIEW_RENDERERS[store.state.route] || renderDashboardView;
  renderer(viewportEl);
  mountAiAssistant();
  renderSyncConflictBanner(viewportEl);

  if (routeChanged) {
    window.scrollTo({ top: 0, behavior: 'auto' });
  } else {
    window.scrollTo({ top: savedScrollY, behavior: 'auto' });
  }
}

document.addEventListener('click', (e) => {
  if (cloudSync.snapshot.accessState !== 'ready') return;
  const target = e.target as HTMLElement | null;
  const studentTrigger = target?.closest?.('[data-open-student]') as HTMLElement | null;
  if (studentTrigger) {
    const studentId = studentTrigger.dataset.openStudent;
    if (studentId) {
      closeModal();
      store.openStudentProfile(studentId);
      return;
    }
  }
  const staffTrigger = target?.closest?.('[data-open-staff]') as HTMLElement | null;
  if (staffTrigger) {
    const staffId = staffTrigger.dataset.openStaff;
    if (staffId) {
      closeModal();
      store.openStaffProfile(staffId);
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (cloudSync.snapshot.accessState !== 'ready') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openOmnibox();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    toggleSidebar();
  } else if (e.key === 'Escape') {
    closeModal();
    document.getElementById('mobile-drawer-backdrop')?.classList.remove('open');
  }
});

store.subscribe(renderApp);
cloudSync.init();
pwa.init();
if (typeof window !== 'undefined') {
  registerSW({ immediate: true });
}
cloudSync.subscribe(() => {
  const snap = cloudSync.snapshot;
  const btn = document.getElementById('topbar-cloud-label');
  if (btn) {
    if (!snap.user) {
      btn.textContent = 'دخول / السحابة';
    } else if (snap.status === 'syncing') {
      btn.textContent = 'جاري المزامنة...';
    } else if (snap.status === 'conflict') {
      btn.textContent = 'تعارض مزامنة';
    } else if (snap.status === 'offline') {
      btn.textContent = 'دون اتصال';
    } else if (snap.pendingUserInvites.length > 0) {
      btn.textContent = `دعوة (${snap.pendingUserInvites.length})`;
    } else if (snap.status === 'synced') {
      btn.textContent = snap.user.displayName?.split(' ')[0] || 'متزامن';
    } else {
      btn.textContent = snap.user.displayName?.split(' ')[0] || 'حسابي';
    }
  }

  const nextCloudKey = [
    snap.accessState,
    snap.loadingAccess ? '1' : '0',
    snap.status === 'conflict' ? 'C' : '',
    snap.syncConflict?.remoteUpdatedAtMs || 0,
    snap.lastError || '',
    snap.myMemberships.length,
    snap.user?.uid || '',
    snap.workspaceId || '',
    snap.activeRole || '',
    snap.isWorkspaceOwner ? '1' : '0',
    snap.pendingUserInvites.length,
    snap.pendingUrlInvite ? `${snap.pendingUrlInvite.workspaceId}:${snap.pendingUrlInvite.inviteId}` : '',
    snap.activeMember?.assignedGrades.join(',') || '',
  ].join('|');

  if (nextCloudKey !== lastCloudKey) {
    lastCloudKey = nextCloudKey;
    renderApp();
  }
});
pwa.subscribe(() => {
  const banner = document.getElementById('pwa-offline-banner');
  if (banner) banner.style.display = pwa.isOnline ? 'none' : 'flex';
  const installBtn = document.getElementById('pwa-install-btn');
  if (installBtn) {
    installBtn.style.display = !pwa.isInstalled && (pwa.deferredPrompt || pwa.isIOS) ? 'flex' : 'none';
  }
});
let lastHydratedWorkspaceId: string | null = null;
cloudSync.onWorkspaceChanged((workspaceId) => {
  teacherPortalStore.reloadForScope(workspaceId);
  if (!workspaceId) {
    lastHydratedWorkspaceId = null;
    return;
  }
  if (workspaceId === lastHydratedWorkspaceId) return;
  lastHydratedWorkspaceId = workspaceId;
  void (async () => {
    await Promise.allSettled([
      pullOfficialPrintPrefsFromCloud(),
      pullCertOverlayProfilesFromCloud(),
      pullCustomCertTemplatesFromCloud(),
      cloudAssets.pullAllCloudAssets(['teacher_doc']),
    ]);
  })();
});

renderApp();
