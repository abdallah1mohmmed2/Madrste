import { CLOUD_ROLE_META, parseInviteCode } from '../core/cloudRbac';
import { cloudSync } from '../core/cloudSync';
import { escapeHtml } from '../core/logic';
import { store } from '../core/store';

let localGateError = '';
let localGateBusy = false;

const GOOGLE_G_SVG = `
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style="flex-shrink:0;">
    <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.4H12v4.6h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"/>
    <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1A12 12 0 0 0 12 24Z"/>
    <path fill="#FBBC05" d="M5.2 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.2a12 12 0 0 0 0 10.8l4-3.1Z"/>
    <path fill="#EA4335" d="M12 4.7c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.2 6.6l4 3.1c1-2.9 3.6-5 6.8-5Z"/>
  </svg>
`;

const BRAND_MARK_SVG = `
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M22 10v6M2 10l10-5 10 5-10 5z"/>
    <path d="M6 12v5c3 3 9 3 12 0v-5"/>
  </svg>
`;

function renderManualInviteBox(): string {
  return `
    <div class="auth-gate-divider"><span>أو الانضمام برمز دعوة</span></div>
    <form class="auth-gate-invite-form" id="auth-gate-invite-form">
      <input
        type="text"
        id="auth-gate-invite-input"
        class="auth-gate-input"
        dir="ltr"
        autocomplete="off"
        placeholder="الصق رابط أو رمز الدعوة (WS:INV)"
        aria-label="رابط أو رمز الدعوة"
      />
      <button type="submit" class="btn btn-secondary auth-gate-btn-compact" ${localGateBusy ? 'disabled' : ''}>
        انضمام
      </button>
    </form>
  `;
}

function renderSignedInBadge(email: string, displayName?: string | null): string {
  return `
    <div class="auth-gate-account">
      <span class="auth-gate-account-name">${escapeHtml(displayName || 'حساب Google')}</span>
      <span class="auth-gate-account-email" dir="ltr">${escapeHtml(email)}</span>
    </div>
  `;
}

export function renderAuthGateView(container: HTMLElement): void {
  const snap = cloudSync.snapshot;
  const isDark = store.state.theme === 'dark';
  const userEmail = snap.user?.email || '';
  const userDisplayName = snap.user?.displayName || '';
  const errorMessage = localGateError || (snap.accessState === 'error' ? snap.lastError || '' : '');

  let bodyHtml = '';

  if (snap.accessState === 'loading') {
    bodyHtml = `
      <div class="auth-gate-loading" role="status" aria-live="polite">
        <div class="auth-gate-spinner" aria-hidden="true"></div>
        <p class="auth-gate-subtitle">جاري التحقق من الحساب والصلاحيات...</p>
      </div>
    `;
  } else if (snap.accessState === 'signed_out') {
    const inviteNotice = snap.pendingUrlInvite
      ? `<div class="auth-gate-notice auth-gate-notice-info">
          لديك رابط دعوة للانضمام إلى مدرسة. سجّل الدخول بحساب Google المعتمد لقبول الدعوة مباشرة.
        </div>`
      : '';
    bodyHtml = `
      <p class="auth-gate-welcome">مرحباً بك — سجّل الدخول للوصول إلى منظومتك المدرسية</p>
      ${inviteNotice}
      ${errorMessage ? `<div class="auth-gate-notice auth-gate-notice-danger" role="alert">${escapeHtml(errorMessage)}</div>` : ''}
      <button type="button" class="auth-gate-google-btn" id="auth-gate-google-btn" ${localGateBusy ? 'disabled' : ''}>
        ${GOOGLE_G_SVG}
        <span>${localGateBusy ? 'جاري فتح تسجيل الدخول...' : 'المتابعة باستخدام Google'}</span>
      </button>
      <p class="auth-gate-footer-note">الوصول متاح للحسابات المعتمدة وأعضاء المدارس المدعوين فقط</p>
    `;
  } else if (snap.accessState === 'unverified') {
    bodyHtml = `
      ${renderSignedInBadge(userEmail, userDisplayName)}
      <div class="auth-gate-notice auth-gate-notice-warning" role="alert">
        بريد هذا الحساب غير موثّق بعد. يرجى توثيق بريدك الإلكتروني في حساب Google ثم إعادة المحاولة.
      </div>
      ${errorMessage ? `<div class="auth-gate-notice auth-gate-notice-danger" role="alert">${escapeHtml(errorMessage)}</div>` : ''}
      <div class="auth-gate-actions">
        <button type="button" class="btn btn-primary" id="auth-gate-refresh-btn" ${localGateBusy ? 'disabled' : ''}>
          إعادة التحقق
        </button>
        <button type="button" class="btn btn-secondary" id="auth-gate-logout-btn" ${localGateBusy ? 'disabled' : ''}>
          تسجيل الخروج
        </button>
      </div>
    `;
  } else if (snap.accessState === 'pending_invite') {
    const inviteCards = snap.pendingUserInvites
      .map((inv) => {
        const roleLabel = CLOUD_ROLE_META[inv.role]?.label || inv.role;
        return `
          <div class="auth-gate-invite-card">
            <div class="auth-gate-invite-meta">
              <div class="auth-gate-invite-school">${escapeHtml(inv.schoolName || 'مساحة مدرسة')}</div>
              <div class="auth-gate-invite-role">الدور الممنوح: ${escapeHtml(roleLabel)}</div>
            </div>
            <button
              type="button"
              class="btn btn-primary auth-gate-btn-compact"
              data-accept-ws="${escapeHtml(inv.workspaceId)}"
              data-accept-inv="${escapeHtml(inv.inviteId)}"
              ${localGateBusy ? 'disabled' : ''}
            >
              قبول الدعوة
            </button>
          </div>
        `;
      })
      .join('');

    const urlInviteCard = snap.pendingUrlInvite
      ? `
        <div class="auth-gate-invite-card">
          <div class="auth-gate-invite-meta">
            <div class="auth-gate-invite-school">دعوة من رابط الانضمام</div>
            <div class="auth-gate-invite-role" dir="ltr">${escapeHtml(snap.pendingUrlInvite.workspaceId)}</div>
          </div>
          <div class="auth-gate-inline-btns">
            <button
              type="button"
              class="btn btn-primary auth-gate-btn-compact"
              data-accept-ws="${escapeHtml(snap.pendingUrlInvite.workspaceId)}"
              data-accept-inv="${escapeHtml(snap.pendingUrlInvite.inviteId)}"
              ${localGateBusy ? 'disabled' : ''}
            >
              قبول الدعوة
            </button>
            <button
              type="button"
              class="btn btn-secondary auth-gate-btn-compact"
              id="auth-gate-dismiss-url-btn"
              ${localGateBusy ? 'disabled' : ''}
            >
              تجاهل
            </button>
          </div>
        </div>
      `
      : '';

    bodyHtml = `
      ${renderSignedInBadge(userEmail, userDisplayName)}
      <p class="auth-gate-welcome">لديك دعوة بانتظار القبول للانضمام إلى المدرسة</p>
      ${errorMessage ? `<div class="auth-gate-notice auth-gate-notice-danger" role="alert">${escapeHtml(errorMessage)}</div>` : ''}
      <div class="auth-gate-invite-list">
        ${inviteCards}
        ${urlInviteCard}
      </div>
      ${renderManualInviteBox()}
      <div class="auth-gate-actions">
        <button type="button" class="btn btn-secondary" id="auth-gate-refresh-btn" ${localGateBusy ? 'disabled' : ''}>
          تحديث القائمة
        </button>
        <button type="button" class="btn btn-secondary" id="auth-gate-logout-btn" ${localGateBusy ? 'disabled' : ''}>
          تسجيل الخروج
        </button>
      </div>
    `;
  } else if (snap.accessState === 'suspended') {
    bodyHtml = `
      ${renderSignedInBadge(userEmail, userDisplayName)}
      <div class="auth-gate-notice auth-gate-notice-warning" role="alert">
        تم إيقاف عضويتك مؤقتاً في المدرسة. يرجى التواصل مع مدير المدرسة لإعادة تفعيل الصلاحية.
      </div>
      ${errorMessage ? `<div class="auth-gate-notice auth-gate-notice-danger" role="alert">${escapeHtml(errorMessage)}</div>` : ''}
      <div class="auth-gate-actions">
        <button type="button" class="btn btn-primary" id="auth-gate-refresh-btn" ${localGateBusy ? 'disabled' : ''}>
          تحديث الحالة
        </button>
        <button type="button" class="btn btn-secondary" id="auth-gate-logout-btn" ${localGateBusy ? 'disabled' : ''}>
          تسجيل الخروج
        </button>
      </div>
    `;
  } else if (snap.accessState === 'error') {
    bodyHtml = `
      ${renderSignedInBadge(userEmail, userDisplayName)}
      <div class="auth-gate-notice auth-gate-notice-danger" role="alert">
        ${escapeHtml(errorMessage || 'تعذر التحقق من صلاحيات الوصول حالياً. يرجى المحاولة مجدداً.')}
      </div>
      <div class="auth-gate-actions">
        <button type="button" class="btn btn-primary" id="auth-gate-refresh-btn" ${localGateBusy ? 'disabled' : ''}>
          إعادة المحاولة
        </button>
        <button type="button" class="btn btn-secondary" id="auth-gate-logout-btn" ${localGateBusy ? 'disabled' : ''}>
          تسجيل الخروج
        </button>
      </div>
    `;
  } else {
    // unauthorized
    bodyHtml = `
      ${renderSignedInBadge(userEmail, userDisplayName)}
      <div class="auth-gate-notice auth-gate-notice-warning" role="alert">
        هذا الحساب غير مرتبط بأي مدرسة معتمدة ولا توجد له دعوة معلقة حالياً. اطلب من مدير المدرسة إرسال دعوة إلى بريدك الإلكتروني أو أدخل رمز الدعوة أدناه.
      </div>
      ${errorMessage ? `<div class="auth-gate-notice auth-gate-notice-danger" role="alert">${escapeHtml(errorMessage)}</div>` : ''}
      ${renderManualInviteBox()}
      <div class="auth-gate-actions">
        <button type="button" class="btn btn-primary" id="auth-gate-refresh-btn" ${localGateBusy ? 'disabled' : ''}>
          إعادة الفحص
        </button>
        <button type="button" class="btn btn-secondary" id="auth-gate-logout-btn" ${localGateBusy ? 'disabled' : ''}>
          تسجيل الخروج
        </button>
      </div>
    `;
  }

  container.innerHTML = `
    <main class="auth-gate-shell" dir="rtl">
      <button
        type="button"
        class="auth-gate-theme-toggle"
        id="auth-gate-theme-toggle"
        aria-label="${isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}"
        title="${isDark ? 'الوضع النهاري' : 'الوضع الليلي'}"
      >
        ${isDark ? '☀' : '☾'}
      </button>
      <section class="auth-gate-card" aria-labelledby="auth-gate-title">
        <header class="auth-gate-header">
          <div class="auth-gate-logo">${BRAND_MARK_SVG}</div>
          <h1 class="auth-gate-title" id="auth-gate-title">مدرستي</h1>
          <p class="auth-gate-subtitle">منظومة الإدارة المدرسية الموحدة</p>
        </header>
        <div class="auth-gate-body">
          ${bodyHtml}
        </div>
      </section>
    </main>
  `;

  container.querySelector('#auth-gate-theme-toggle')?.addEventListener('click', () => {
    store.update((s) => {
      s.theme = s.theme === 'dark' ? 'light' : 'dark';
    });
    document.documentElement.classList.toggle('dark', store.state.theme === 'dark');
  });

  container.querySelector('#auth-gate-google-btn')?.addEventListener('click', async () => {
    localGateError = '';
    localGateBusy = true;
    renderAuthGateView(container);
    const res = await cloudSync.signInWithGoogle();
    localGateBusy = false;
    if (!res.ok && res.error) {
      localGateError = res.error;
    }
    if (cloudSync.snapshot.accessState !== 'ready') {
      renderAuthGateView(container);
    }
  });

  container.querySelector('#auth-gate-refresh-btn')?.addEventListener('click', async () => {
    localGateError = '';
    localGateBusy = true;
    renderAuthGateView(container);
    await cloudSync.refreshSessionAccess();
    localGateBusy = false;
    if (cloudSync.snapshot.accessState !== 'ready') {
      renderAuthGateView(container);
    }
  });

  container.querySelector('#auth-gate-logout-btn')?.addEventListener('click', async () => {
    localGateError = '';
    localGateBusy = true;
    renderAuthGateView(container);
    await cloudSync.logOut();
    localGateBusy = false;
    if (cloudSync.snapshot.accessState !== 'ready') {
      renderAuthGateView(container);
    }
  });

  container.querySelector('#auth-gate-dismiss-url-btn')?.addEventListener('click', () => {
    localGateError = '';
    cloudSync.dismissPendingUrlInvite();
    if (cloudSync.snapshot.accessState !== 'ready') {
      renderAuthGateView(container);
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-accept-ws][data-accept-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const wsId = btn.dataset.acceptWs || '';
      const invId = btn.dataset.acceptInv || '';
      if (!wsId || !invId) return;
      localGateError = '';
      localGateBusy = true;
      renderAuthGateView(container);
      const res = await cloudSync.acceptInvite(wsId, invId);
      localGateBusy = false;
      if (!res.ok) {
        localGateError = res.error || 'تعذر قبول الدعوة.';
      }
      if (cloudSync.snapshot.accessState !== 'ready') {
        renderAuthGateView(container);
      }
    });
  });

  const inviteForm = container.querySelector('#auth-gate-invite-form') as HTMLFormElement | null;
  inviteForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = container.querySelector('#auth-gate-invite-input') as HTMLInputElement | null;
    const raw = input?.value || '';
    const parsed = parseInviteCode(raw);
    if (!parsed) {
      localGateError = 'صيغة رابط أو رمز الدعوة غير صحيحة. يرجى التحقق والمحاولة مجدداً.';
      renderAuthGateView(container);
      return;
    }
    localGateError = '';
    localGateBusy = true;
    renderAuthGateView(container);
    const res = await cloudSync.acceptInvite(parsed.workspaceId, parsed.inviteId);
    localGateBusy = false;
    if (!res.ok) {
      localGateError = res.error || 'تعذر الانضمام باستخدام هذا الرمز.';
    }
    if (cloudSync.snapshot.accessState !== 'ready') {
      renderAuthGateView(container);
    }
  });
}
