import {
  CLOUD_ROLE_META,
  CLOUD_ROLE_OPTIONS,
  buildInviteCode,
  buildInviteJoinUrl,
  parseInviteCode,
  type CloudMemberRecord,
  type CloudMemberRole,
} from '../core/cloudRbac';
import { cloudSync } from '../core/cloudSync';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';

function copyTextSafe(text: string, okMsg: string) {
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).then(
      () => showToast(okMsg),
      () => showToast('تعذر النسخ تلقائياً — حدّد النص وانسخه يدوياً.')
    );
  } else {
    showToast('انسخ النص يدوياً من المتصفح.');
  }
}

export function buildCloudMembersPanelHtml(): string {
  const s = store.state;
  const snap = cloudSync.snapshot;
  const user = snap.user;
  const canManage = cloudSync.canManageMembers();
  const activeRoleLabel = snap.activeRole ? CLOUD_ROLE_META[snap.activeRole].label : 'وضع محلي';

  const pendingInvitesBanner =
    user && (snap.pendingUserInvites.length > 0 || snap.pendingUrlInvite)
      ? `
        <div class="notice-banner notice-info" style="flex-direction:column; align-items:stretch; gap:10px;">
          <strong>لديك دعوات انضمام معلّقة لمدارس أخرى</strong>
          ${snap.pendingUserInvites
            .map(
              (inv) => `
            <div class="divided-row" style="padding:8px 0;">
              <div>
                <strong>${escapeHtml(inv.schoolName)}</strong>
                <div class="meta-line">
                  <span>الدور: ${escapeHtml(CLOUD_ROLE_META[inv.role]?.label || inv.role)}</span>
                  <span class="meta-sep">·</span>
                  <span>${escapeHtml(inv.email)}</span>
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-primary" data-cm-accept-ws="${escapeHtml(inv.workspaceId)}" data-cm-accept-inv="${escapeHtml(inv.inviteId)}">
                قبول الدعوة والانضمام
              </button>
            </div>
          `
            )
            .join('')}
          ${
            snap.pendingUrlInvite
              ? `
            <div class="divided-row" style="padding:8px 0;">
              <div>
                <strong>دعوة مباشرة عبر الرابط</strong>
                <div class="meta-line"><span>كود المدرسة: ${escapeHtml(snap.pendingUrlInvite.workspaceId)}</span></div>
              </div>
              <div class="toolbar-group">
                <button type="button" class="btn btn-sm btn-primary" id="cm-accept-url-invite-btn">قبول والانضمام</button>
                <button type="button" class="btn btn-sm" id="cm-dismiss-url-invite-btn">تجاهل</button>
              </div>
            </div>
          `
              : ''
          }
        </div>
      `
      : '';

  const wsSwitchOptions = user
    ? [
        {
          id: cloudSync.ownWorkspaceIdFor(user.uid),
          label: `مدرستي الخاصة (${snap.isWorkspaceOwner && snap.workspaceSchoolName ? snap.workspaceSchoolName : 'حساب المالك'})`,
        },
        ...snap.myMemberships
          .filter((m) => m.workspaceId !== cloudSync.ownWorkspaceIdFor(user.uid))
          .map((m) => ({
            id: m.workspaceId,
            label: `${m.schoolName} — ${CLOUD_ROLE_META[m.role]?.label || m.role}`,
          })),
      ]
    : [];

  const memberRows = snap.members
    .map((m) => {
      const isOwnerRow = m.uid === snap.workspaceOwnerId;
      const scopeText =
        m.role === 'teacher'
          ? m.assignedGrades.length
            ? `${m.assignedGrades.join('، ')}${m.assignedSubjects.length ? ` · (${m.assignedSubjects.join('، ')})` : ''}`
            : 'كل الصفوف (غير مقيّد)'
          : CLOUD_ROLE_META[m.role]?.shortDesc || '';
      return `
        <tr>
          <td>
            <strong>${escapeHtml(m.displayName || 'مستخدم')}</strong>
            <div class="meta-line"><span>${escapeHtml(m.email)}</span>${isOwnerRow ? '<span class="meta-sep">·</span><span class="status-info">المالك</span>' : ''}</div>
          </td>
          <td>
            <select
              class="ctrl"
              style="min-width:170px;"
              data-cm-role-uid="${escapeHtml(m.uid)}"
              aria-label="دور ${escapeHtml(m.displayName)}"
              ${isOwnerRow ? 'disabled' : ''}
            >
              ${CLOUD_ROLE_OPTIONS.map(
                (r) => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${escapeHtml(CLOUD_ROLE_META[r].label)}</option>`
              ).join('')}
            </select>
          </td>
          <td style="min-width:190px;">
            <span class="meta-line">${escapeHtml(scopeText)}</span>
          </td>
          <td>
            <span class="status-text ${m.status === 'active' ? 'status-success' : 'status-danger'}">
              ${m.status === 'active' ? 'نشط' : 'موقوف'}
            </span>
          </td>
          <td>
            <div class="toolbar-group" style="flex-wrap:nowrap;">
              ${
                m.role === 'teacher'
                  ? `<button type="button" class="btn btn-sm" data-cm-scope-uid="${escapeHtml(m.uid)}">الصفوف والمواد</button>`
                  : ''
              }
              ${
                !isOwnerRow
                  ? `
                    <button type="button" class="btn btn-sm ${m.status === 'active' ? 'btn-warning' : 'btn-success'}" data-cm-toggle-uid="${escapeHtml(m.uid)}" data-cm-next-status="${m.status === 'active' ? 'suspended' : 'active'}">
                      ${m.status === 'active' ? 'إيقاف' : 'تفعيل'}
                    </button>
                    <button type="button" class="btn btn-sm btn-danger" data-cm-remove-uid="${escapeHtml(m.uid)}">إزالة</button>
                  `
                  : `<span class="meta-line">—</span>`
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  const inviteRows = snap.invites
    .map((inv) => {
      const code = buildInviteCode(inv.workspaceId, inv.inviteId);
      const joinUrl =
        typeof window !== 'undefined'
          ? buildInviteJoinUrl(window.location.origin, inv.workspaceId, inv.inviteId)
          : code;
      const scopeText =
        inv.role === 'teacher' && inv.assignedGrades.length
          ? `${inv.assignedGrades.join('، ')}${inv.assignedSubjects.length ? ` · ${inv.assignedSubjects.join('، ')}` : ''}`
          : CLOUD_ROLE_META[inv.role]?.label || inv.role;
      return `
        <tr>
          <td>
            <strong>${escapeHtml(inv.displayName)}</strong>
            <div class="meta-line"><span>${escapeHtml(inv.email)}</span></div>
          </td>
          <td>${escapeHtml(CLOUD_ROLE_META[inv.role]?.label || inv.role)}</td>
          <td><span class="meta-line">${escapeHtml(scopeText)}</span></td>
          <td>
            <div class="toolbar-group" style="flex-wrap:nowrap;">
              <button type="button" class="btn btn-sm" data-cm-copy-link="${escapeHtml(joinUrl)}">نسخ رابط الدعوة</button>
              <button type="button" class="btn btn-sm" data-cm-copy-code="${escapeHtml(code)}">نسخ الكود</button>
              <button type="button" class="btn btn-sm btn-danger" data-cm-revoke-inv="${escapeHtml(inv.inviteId)}">إلغاء</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="surface-card" id="cloud-members-panel">
      <div class="section-head">
        <div>
          <h2 class="section-title">تعدد الحسابات والصلاحيات السحابية</h2>
          <div class="meta-line">
            <span>حسابك الحالي: <strong>${escapeHtml(activeRoleLabel)}</strong></span>
            ${snap.workspaceSchoolName ? `<span class="meta-sep">·</span><span>${escapeHtml(snap.workspaceSchoolName)}</span>` : ''}
          </div>
        </div>
        ${
          user && canManage
            ? `<button type="button" class="btn btn-sm" id="cm-refresh-btn">${icon('refresh', 15)}<span>تحديث القائمة</span></button>`
            : `<span class="status-text ${user ? 'status-success' : 'status-warning'}">${icon('shield', 14)}<span>${user ? 'محمي بقواعد السحابة' : 'بانتظار تسجيل الدخول'}</span></span>`
        }
      </div>

      ${pendingInvitesBanner}

      ${
        !user
          ? `
            <div class="notice-banner notice-info">
              <span>سجّل الدخول بحساب Google لإرسال دعوات للمدرسين والوكلاء والمحاسب وأمين السر، أو للانضمام إلى مدرسة مدعوّ إليها.</span>
              <button type="button" class="btn btn-sm btn-primary" id="cm-signin-btn">تسجيل الدخول بحساب Google</button>
            </div>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap: 10px; margin-top: 12px;">
              ${CLOUD_ROLE_OPTIONS.map(
                (r) => `
                  <div class="desk-tile" style="gap: 4px; padding: 12px;">
                    <strong style="font-size: var(--text-sm); color: var(--text-primary);">${escapeHtml(CLOUD_ROLE_META[r].label)}</strong>
                    <div class="meta-line" style="line-height: 1.5;"><span>${escapeHtml(CLOUD_ROLE_META[r].shortDesc)}</span></div>
                  </div>
                `
              ).join('')}
            </div>
          `
          : `
            <div class="bento-equal-2" style="gap:14px;">
              <div class="desk-tile" style="gap:10px;">
                <strong>التبديل بين المدارس المتاحة لحسابك</strong>
                <div class="toolbar-group">
                  <select id="cm-ws-switcher" class="ctrl" style="flex:1; min-width:200px;" aria-label="اختيار المدرسة النشطة">
                    ${wsSwitchOptions
                      .map(
                        (opt) => `<option value="${escapeHtml(opt.id)}" ${opt.id === snap.workspaceId ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                      )
                      .join('')}
                  </select>
                  <button type="button" class="btn btn-sm" id="cm-ws-switch-btn">انتقال</button>
                </div>
              </div>

              <div class="desk-tile" style="gap:10px;">
                <strong>الانضمام إلى مدرسة بكود أو رابط دعوة</strong>
                <div class="toolbar-group">
                  <input id="cm-join-code-input" type="text" class="ctrl" style="flex:1; min-width:190px;" placeholder="الصق رابط الدعوة أو الكود (ws_...:inv_...)" />
                  <button type="button" class="btn btn-sm btn-primary" id="cm-join-code-btn">انضمام</button>
                </div>
              </div>
            </div>

            ${
              canManage
                ? `
                  <div style="border-top:1px solid var(--border-hairline); padding-top:14px;">
                    <div class="toolbar" style="margin-bottom:10px; gap:10px;">
                      <div>
                        <h3 class="section-title" style="font-size:var(--text-base);">الحسابات النشطة والموقوفة (${snap.members.length})</h3>
                        <span class="meta-line">تُفرض الصلاحيات فعلياً داخل قواعد Firestore ولا يمكن للموظف رفع صلاحياته</span>
                      </div>
                      <button type="button" class="btn btn-primary btn-sm" id="cm-open-invite-modal-btn">
                        ${icon('plus', 15)}
                        <span>دعوة موظف جديد (Google)</span>
                      </button>
                    </div>
                    <div class="table-wrap">
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>الاسم والبريد</th>
                            <th>الدور السحابي</th>
                            <th>النطاق / الصفوف</th>
                            <th>الحالة</th>
                            <th>إجراءات</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${memberRows || `<tr><td colspan="5" style="text-align:center; padding:18px;" class="meta-line">اضغط "تحديث القائمة" أو "حفظ في السحابة الآن" لإظهار حساب المالك والأعضاء.</td></tr>`}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  ${
                    snap.invites.length > 0
                      ? `
                    <div style="border-top:1px solid var(--border-hairline); padding-top:14px;">
                      <div class="section-head" style="margin-bottom:8px;">
                        <h3 class="section-title" style="font-size:var(--text-base);">الدعوات المعلّقة (${snap.invites.length})</h3>
                      </div>
                      <div class="table-wrap">
                        <table class="data-table">
                          <thead>
                            <tr>
                              <th>المدعو والبريد</th>
                              <th>الدور</th>
                              <th>النطاق المحدد</th>
                              <th>مشاركة الدعوة / إلغاء</th>
                            </tr>
                          </thead>
                          <tbody>${inviteRows}</tbody>
                        </table>
                      </div>
                    </div>
                  `
                      : ''
                  }
                `
                : `
                  <div class="notice-banner notice-success">
                    <span>حسابك مربوط بدور <strong>${escapeHtml(activeRoleLabel)}</strong> — ${escapeHtml(snap.activeRole ? CLOUD_ROLE_META[snap.activeRole].shortDesc : '')}</span>
                  </div>
                `
            }
          `
      }
    </section>
  `;
}

function openTeacherScopeModal(member: CloudMemberRecord, onUpdated: () => void) {
  const s = store.state;
  const currentAllowTerm = Boolean(
    s.teacherSettings?.[member.uid]?.allowTermExamEntry ??
      (member.staffId ? s.teacherSettings?.[member.staffId]?.allowTermExamEntry : false)
  );
  const dialog = openModal(
    `تحديد صفوف ومواد وصلاحيات: ${member.displayName}`,
    `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div>
          <strong style="font-size:var(--text-sm);">الصفوف المسموح للمعلم برؤيتها ورصد درجاتها:</strong>
          <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:8px;">
            ${s.classes
              .map(
                (c) => `
              <label class="ot-toggle-label">
                <input type="checkbox" data-sc-grade="${escapeHtml(c.label)}" ${member.assignedGrades.includes(c.label) ? 'checked' : ''} />
                <span>${escapeHtml(c.label)}</span>
              </label>
            `
              )
              .join('')}
          </div>
        </div>
        <div style="border-top:1px solid var(--border-hairline); padding-top:10px;">
          <strong style="font-size:var(--text-sm);">المواد المسندة:</strong>
          <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:8px;">
            ${s.subjects
              .map(
                (sub) => `
              <label class="ot-toggle-label">
                <input type="checkbox" data-sc-subject="${escapeHtml(sub.name)}" ${member.assignedSubjects.includes(sub.name) ? 'checked' : ''} />
                <span>${escapeHtml(sub.name)}</span>
              </label>
            `
              )
              .join('')}
          </div>
        </div>
        <div style="border-top:1px solid var(--border-hairline); padding-top:10px;">
          <label class="ot-toggle-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="sc-allow-term-exam" ${currentAllowTerm ? 'checked' : ''} />
            <span><strong>السماح برصد الاختبار النهائي (نصف العام / آخر العام)</strong> — متزامن سحابياً</span>
          </label>
        </div>
        <div class="toolbar" style="justify-content:flex-end;">
          <button type="button" class="btn" id="sc-cancel-btn">إلغاء</button>
          <button type="button" class="btn btn-primary" id="sc-save-btn">حفظ النطاق في السحابة</button>
        </div>
      </div>
    `,
    '580px'
  );
  if (!dialog) return;

  dialog.querySelector('#sc-cancel-btn')?.addEventListener('click', closeModal);
  dialog.querySelector('#sc-save-btn')?.addEventListener('click', async () => {
    const grades = Array.from(
      dialog.querySelectorAll<HTMLInputElement>('[data-sc-grade]:checked')
    ).map((el) => el.dataset.scGrade || '');
    const subjects = Array.from(
      dialog.querySelectorAll<HTMLInputElement>('[data-sc-subject]:checked')
    ).map((el) => el.dataset.scSubject || '');
    const allowTerm = Boolean(
      (dialog.querySelector('#sc-allow-term-exam') as HTMLInputElement | null)?.checked
    );
    const actorName = cloudSync.snapshot.user?.displayName || 'المدير العام';
    store.setTeacherTermExamAllowed(member.uid, allowTerm, actorName);
    if (member.staffId) {
      store.setTeacherTermExamAllowed(member.staffId, allowTerm, actorName);
    }

    const res = await cloudSync.updateMemberAccess(member.uid, {
      assignedGrades: grades,
      assignedSubjects: subjects,
    });
    if (res.ok) {
      closeModal();
      showToast('تم تحديث نطاق الصفوف والمواد وصلاحية رصد النهائي في السحابة');
      onUpdated();
    } else {
      showToast(res.error || 'تعذر حفظ النطاق');
    }
  });
}

export function bindCloudMembersPanel(container: HTMLElement, rerender: () => void) {
  container.querySelector('#cm-signin-btn')?.addEventListener('click', async () => {
    const res = await cloudSync.signInWithGoogle();
    if (res.ok) {
      showToast('تم تسجيل الدخول بحساب Google');
      rerender();
    } else {
      showToast(res.error || 'تعذر تسجيل الدخول');
    }
  });

  container.querySelector('#cm-refresh-btn')?.addEventListener('click', async () => {
    const res = await cloudSync.loadTeamAccess();
    if (res.ok) {
      showToast('تم تحديث قائمة الحسابات والدعوات');
      rerender();
    } else {
      showToast(res.error || 'تعذر التحديث');
    }
  });

  container.querySelector('#cm-ws-switch-btn')?.addEventListener('click', async () => {
    const sel = container.querySelector<HTMLSelectElement>('#cm-ws-switcher');
    if (!sel?.value) return;
    showToast('جاري التبديل إلى المدرسة المحددة...');
    const res = await cloudSync.switchWorkspace(sel.value);
    if (res.ok) {
      showToast('تم تحميل بيانات المدرسة بنجاح');
      rerender();
    } else {
      showToast(res.error || 'تعذر التبديل للمدرسة');
    }
  });

  container.querySelector('#cm-join-code-btn')?.addEventListener('click', async () => {
    const input = container.querySelector<HTMLInputElement>('#cm-join-code-input');
    const parsed = parseInviteCode(input?.value || '');
    if (!parsed) {
      showToast('أدخل كود دعوة صحيحاً (مثال: ws_xxx:inv_yyy) أو رابط الدعوة الكامل.');
      return;
    }
    const res = await cloudSync.acceptInvite(parsed.workspaceId, parsed.inviteId);
    if (res.ok) {
      showToast('تم قبول الدعوة والانضمام إلى المدرسة بنجاح');
      rerender();
    } else {
      showToast(res.error || 'تعذر قبول الدعوة');
    }
  });

  container.querySelector('#cm-accept-url-invite-btn')?.addEventListener('click', async () => {
    const p = cloudSync.snapshot.pendingUrlInvite;
    if (!p) return;
    const res = await cloudSync.acceptInvite(p.workspaceId, p.inviteId);
    if (res.ok) {
      showToast('تم الانضمام للمدرسة وتفعيل صلاحياتك السحابية');
      rerender();
    } else {
      showToast(res.error || 'تعذر قبول الدعوة');
    }
  });

  container.querySelector('#cm-dismiss-url-invite-btn')?.addEventListener('click', () => {
    cloudSync.dismissPendingUrlInvite();
    rerender();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cm-accept-ws]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const wsId = btn.dataset.cmAcceptWs || '';
      const invId = btn.dataset.cmAcceptInv || '';
      const res = await cloudSync.acceptInvite(wsId, invId);
      if (res.ok) {
        showToast('تم الانضمام للمدرسة بنجاح');
        rerender();
      } else {
        showToast(res.error || 'تعذر قبول الدعوة');
      }
    });
  });

  container.querySelector('#cm-open-invite-modal-btn')?.addEventListener('click', () => {
    openInviteMemberModal(rerender);
  });

  container.querySelectorAll<HTMLSelectElement>('[data-cm-role-uid]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const uid = sel.dataset.cmRoleUid || '';
      const role = sel.value as CloudMemberRole;
      const res = await cloudSync.updateMemberAccess(uid, { role });
      if (res.ok) {
        showToast('تم تحديث دور الموظف في السحابة فوراً');
        rerender();
      } else {
        showToast(res.error || 'تعذر تحديث الدور');
        rerender();
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cm-scope-uid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.cmScopeUid || '';
      const mem = cloudSync.snapshot.members.find((m) => m.uid === uid);
      if (mem) openTeacherScopeModal(mem, rerender);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cm-toggle-uid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.cmToggleUid || '';
      const nextStatus = btn.dataset.cmNextStatus as 'active' | 'suspended';
      const res = await cloudSync.updateMemberAccess(uid, { status: nextStatus });
      if (res.ok) {
        showToast(nextStatus === 'active' ? 'تم تفعيل الحساب السحابي' : 'تم إيقاف الحساب وسحب الصلاحيات فوراً');
        rerender();
      } else {
        showToast(res.error || 'تعذر تحديث حالة الحساب');
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cm-remove-uid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.cmRemoveUid || '';
      const res = await cloudSync.removeMember(uid);
      if (res.ok) {
        showToast('تمت إزالة الحساب من المدرسة وسحب وصوله السحابي');
        rerender();
      } else {
        showToast(res.error || 'تعذر إزالة الحساب');
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cm-copy-link]').forEach((btn) => {
    btn.addEventListener('click', () => {
      copyTextSafe(btn.dataset.cmCopyLink || '', 'تم نسخ رابط الدعوة');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cm-copy-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      copyTextSafe(btn.dataset.cmCopyCode || '', 'تم نسخ كود الدعوة');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cm-revoke-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const invId = btn.dataset.cmRevokeInv || '';
      const res = await cloudSync.revokeInvite(invId);
      if (res.ok) {
        showToast('تم إلغاء الدعوة');
        rerender();
      } else {
        showToast(res.error || 'تعذر إلغاء الدعوة');
      }
    });
  });
}

function openInviteMemberModal(onDone: () => void) {
  const s = store.state;
  const dialog = openModal(
    'إرسال دعوة لحساب موظف جديد (Google)',
    `
      <div class="gm-form-stack">
        <div class="meta-line">عند قبول الموظف للدعوة بنفس بريده الإلكتروني على Google يُفعّل حسابه فوراً بالصلاحيات المحددة فقط.</div>
        <div class="form-grid">
          <div class="form-field">
            <label for="cm-inv-email">بريد Google للموظف *</label>
            <input id="cm-inv-email" type="email" class="ctrl" placeholder="teacher@gmail.com" dir="ltr" />
          </div>
          <div class="form-field">
            <label for="cm-inv-name">الاسم الكامل *</label>
            <input id="cm-inv-name" type="text" class="ctrl" placeholder="أ. خالد محمد" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="cm-inv-role">الدور الوظيفي *</label>
            <select id="cm-inv-role" class="ctrl">
              <option value="teacher">معلم / مدرس</option>
              <option value="supervisor">الوكيل / المشرف الأكاديمي</option>
              <option value="accountant">المحاسب المالي</option>
              <option value="secretary">أمين السر / شؤون الطلاب</option>
              <option value="principal">مدير مشارك</option>
            </select>
          </div>
          <div class="form-field">
            <label for="cm-inv-staff">ربط بسجل موظف (اختياري)</label>
            <select id="cm-inv-staff" class="ctrl">
              <option value="">— بدون ربط —</option>
              ${s.staff
                .map((st) => `<option value="${escapeHtml(st.id)}">${escapeHtml(st.name)} (${escapeHtml(st.role)})</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div id="cm-teacher-scope-box" style="display:flex; flex-direction:column; gap:10px; padding:12px 14px; border-radius:var(--radius-md); background:var(--surface-subtle); border:1px solid var(--border-hairline);">
          <div class="meta-line"><strong>نطاق الصفوف والمواد للمعلم (اختياري — اتركه فارغاً للسماح بكل صفوفه):</strong></div>
          <div style="display:flex; flex-wrap:wrap; gap:10px;">
            ${s.classes
              .map(
                (c) => `
              <label class="ot-toggle-label">
                <input type="checkbox" data-cm-inv-grade="${escapeHtml(c.label)}" />
                <span>${escapeHtml(c.label)}</span>
              </label>
            `
              )
              .join('')}
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:10px; border-top:1px solid var(--border-hairline); padding-top:8px;">
            ${s.subjects
              .map(
                (sub) => `
              <label class="ot-toggle-label">
                <input type="checkbox" data-cm-inv-subject="${escapeHtml(sub.name)}" />
                <span>${escapeHtml(sub.name)}</span>
              </label>
            `
              )
              .join('')}
          </div>
        </div>
        <div class="toolbar" style="justify-content:flex-end;">
          <button type="button" class="btn" id="cm-inv-cancel-btn">إلغاء</button>
          <button type="button" class="btn btn-primary" id="cm-send-invite-btn">${icon('plus', 15)}<span>إنشاء وإرسال الدعوة</span></button>
        </div>
      </div>
    `,
    '640px'
  );
  if (!dialog) return;

  const roleSelect = dialog.querySelector<HTMLSelectElement>('#cm-inv-role');
  const scopeBox = dialog.querySelector<HTMLElement>('#cm-teacher-scope-box');
  roleSelect?.addEventListener('change', () => {
    if (scopeBox) scopeBox.style.display = roleSelect.value === 'teacher' ? 'flex' : 'none';
  });

  const staffSelect = dialog.querySelector<HTMLSelectElement>('#cm-inv-staff');
  const nameInput = dialog.querySelector<HTMLInputElement>('#cm-inv-name');
  staffSelect?.addEventListener('change', () => {
    const match = store.state.staff.find((st) => st.id === staffSelect.value);
    if (match && nameInput && !nameInput.value.trim()) {
      nameInput.value = match.name;
    }
  });

  dialog.querySelector('#cm-inv-cancel-btn')?.addEventListener('click', closeModal);
  dialog.querySelector('#cm-send-invite-btn')?.addEventListener('click', async () => {
    const emailEl = dialog.querySelector<HTMLInputElement>('#cm-inv-email');
    const nameEl = dialog.querySelector<HTMLInputElement>('#cm-inv-name');
    const roleEl = dialog.querySelector<HTMLSelectElement>('#cm-inv-role');
    const staffEl = dialog.querySelector<HTMLSelectElement>('#cm-inv-staff');

    const grades = Array.from(
      dialog.querySelectorAll<HTMLInputElement>('[data-cm-inv-grade]:checked')
    ).map((el) => el.dataset.cmInvGrade || '');
    const subjects = Array.from(
      dialog.querySelectorAll<HTMLInputElement>('[data-cm-inv-subject]:checked')
    ).map((el) => el.dataset.cmInvSubject || '');

    const res = await cloudSync.inviteMember({
      email: emailEl?.value || '',
      displayName: nameEl?.value || '',
      role: (roleEl?.value || 'teacher') as CloudMemberRole,
      assignedGrades: grades,
      assignedSubjects: subjects,
      staffId: staffEl?.value || undefined,
    });

    if (res.ok && res.workspaceId && res.inviteId) {
      const link = buildInviteJoinUrl(window.location.origin, res.workspaceId, res.inviteId);
      closeModal();
      copyTextSafe(link, 'تم إنشاء الدعوة ونسخ رابطها تلقائياً — شاركه مع الموظف');
      onDone();
    } else {
      showToast(res.error || 'تعذر إرسال الدعوة');
    }
  });
}
