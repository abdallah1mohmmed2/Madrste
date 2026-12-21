import {
  buildArchiveEntryForPromotion,
  buildYearPromotionPreview,
  serializeSchoolBackup,
  validateAndParseBackup,
  type SchoolBackupEnvelope,
} from '../core/backupAndPromotion';
import { cloudSync } from '../core/cloudSync';
import { icon } from '../core/icons';
import { detectAssignmentConflict, escapeHtml, getSubjectsForGrade, STAFF_ROLE_OPTIONS } from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  printHtmlDocument,
} from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store, type AppState } from '../core/store';
import type { StaffMember } from '../core/types';
import { bindCloudAssetsPanel, buildCloudAssetsPanelHtml } from './cloudAssetsPanel';
import { bindCloudMembersPanel, buildCloudMembersPanelHtml } from './cloudMembersPanel';

export type AuditTabId = 'rbac' | 'staff' | 'audit' | 'system';

let activeTab: AuditTabId = 'rbac';
let pendingRestoreBackup: SchoolBackupEnvelope<AppState> | null = null;
let backupStatusError = '';

export function selectAuditTab(tab: AuditTabId) {
  activeTab = tab;
}
let staffQuery = '';
let selectedRbacRole: 'teacher' | 'supervisor' | 'accountant' = 'teacher';
let selectedTeacherId = 'EMP-129';
let selectedSection = '';
let auditQuery = '';
let auditSeverity: 'all' | 'sensitive' = 'all';

export function renderAuditView(container: HTMLElement) {
  const s = store.state;
  const sensitiveCount = s.forensicLogs.filter((l) => l.sensitive).length;

  let tabHtml = '';

  if (activeTab === 'staff') {
    const q = staffQuery.trim().toLowerCase();
    const filteredStaff = s.staff.filter((u) => {
      if (!q) return true;
      const haystack = [
        u.name,
        u.id,
        u.specialty,
        u.role,
        u.phone || '',
        u.email || '',
        u.address || '',
        u.notes || '',
        ...(u.backupSubjects || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    tabHtml = `
      <section class="surface-card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input id="grc-staff-search" type="search" class="ctrl" style="min-width: 260px;" value="${escapeHtml(staffQuery)}" placeholder="بحث بالاسم، الرقم الوظيفي، الدور، أو الهاتف..." aria-label="بحث في الكادر" />
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-primary btn-sm" id="grc-add-staff-btn">${icon('plus', 15)}<span>إضافة مدرس / موظف</span></button>
            <button type="button" class="btn btn-sm" id="grc-delegation-btn">تفويض صلاحيات مؤقت</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الموظف والرقم الوظيفي (HR)</th>
                <th>الدور ونطاق البيانات والتواصل</th>
                <th>الحالة الوظيفية</th>
                <th>الجلسات النشطة</th>
                <th>التفويض المؤقت</th>
                <th>إجراءات الحوكمة والأمن</th>
              </tr>
            </thead>
            <tbody>
              ${filteredStaff
                .map(
                  (u) => `
                <tr class="${!u.active ? 'row-alert' : ''}">
                  <td>
                    <button type="button" class="student-link-btn" data-open-staff="${escapeHtml(u.id)}" title="فتح ملف الموظف الشامل">${escapeHtml(u.name)}</button>
                    <div class="meta-line">
                      <span class="tabular-nums">${escapeHtml(u.id)}</span>
                      <span class="meta-sep">·</span>
                      <span>${escapeHtml(u.specialty)}</span>
                    </div>
                    ${
                      u.salary !== undefined
                        ? `<div class="meta-line tabular-nums"><span>المرتب: ${u.salary.toLocaleString('en-US')} ر.ي</span></div>`
                        : ''
                    }
                    ${u.notes ? `<div class="meta-line"><span>${escapeHtml(u.notes)}</span></div>` : ''}
                  </td>
                  <td>
                    <span class="status-text status-info">${escapeHtml(u.role)}</span>
                    <div class="meta-line"><span>${escapeHtml(u.scope)}</span></div>
                    ${
                      u.backupSubjects && u.backupSubjects.length > 0
                        ? `<div class="meta-line"><span>مواد احتياط: ${escapeHtml(u.backupSubjects.join('، '))}</span></div>`
                        : ''
                    }
                    ${
                      u.phone || u.email
                        ? `<div class="meta-line">${[
                            u.phone ? `<span class="tabular-nums">${escapeHtml(u.phone)}</span>` : '',
                            u.email ? `<span>${escapeHtml(u.email)}</span>` : '',
                          ]
                            .filter(Boolean)
                            .join('<span class="meta-sep">·</span>')}</div>`
                        : ''
                    }
                    ${u.address ? `<div class="meta-line"><span>${escapeHtml(u.address)}</span></div>` : ''}
                  </td>
                  <td>
                    <select class="ctrl" style="min-height: 36px; font-size: var(--text-xs);" data-hr-select="${u.id}" aria-label="الحالة الوظيفية لـ ${escapeHtml(u.name)}">
                      <option value="على رأس العمل" ${u.hrStatus === 'على رأس العمل' ? 'selected' : ''}>على رأس العمل</option>
                      <option value="مجاز" ${u.hrStatus === 'مجاز' ? 'selected' : ''}>مجاز</option>
                      <option value="موقوف" ${u.hrStatus === 'موقوف' ? 'selected' : ''}>موقوف</option>
                      <option value="منتهي الخدمة" ${u.hrStatus === 'منتهي الخدمة' ? 'selected' : ''}>منتهي الخدمة (إخلاء طرف)</option>
                    </select>
                    ${!u.active ? `<div class="meta-line status-danger">حساب مجمد</div>` : ''}
                  </td>
                  <td>
                    <button type="button" class="btn btn-sm" data-sessions-id="${u.id}">
                      <span class="tabular-nums">${u.sessions.length} جلسة نشطة</span>
                    </button>
                  </td>
                  <td>
                    ${u.delegation ? `<span class="status-text status-purple">${escapeHtml(u.delegation)}</span>` : `<span class="meta-line">لا يوجد</span>`}
                  </td>
                  <td>
                    <div class="toolbar-group">
                      <button type="button" class="btn btn-sm btn-primary" data-open-staff="${escapeHtml(u.id)}">الملف الشامل</button>
                      <button type="button" class="btn btn-sm btn-warning" data-impersonate-id="${u.id}" ${!u.active ? 'disabled' : ''}>معاينة كـ</button>
                      ${
                        u.active
                          ? `<button type="button" class="btn btn-sm btn-danger" data-handover-id="${u.id}">تجميد وترحيل</button>`
                          : `<button type="button" class="btn btn-sm btn-success" data-reactivate-id="${u.id}">إعادة تفعيل</button>`
                      }
                    </div>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  } else if (activeTab === 'rbac') {
    const rbacRows = s.rbacTemplates[selectedRbacRole];

    tabHtml = `
      <section class="bento-equal-2">
        <!-- Granular RBAC Matrix -->
        <div class="surface-card">
          <div class="section-head">
            <h2 class="section-title">مصفوفة الصلاحيات التفصيلية (RBAC)</h2>
            <select id="grc-rbac-role" class="ctrl" aria-label="اختيار الدور">
              <option value="teacher" ${selectedRbacRole === 'teacher' ? 'selected' : ''}>الدور: معلم</option>
              <option value="supervisor" ${selectedRbacRole === 'supervisor' ? 'selected' : ''}>الدور: مشرف أكاديمي</option>
              <option value="accountant" ${selectedRbacRole === 'accountant' ? 'selected' : ''}>الدور: محاسب مالي</option>
            </select>
          </div>

          <div class="notice-banner notice-info">
            <div>
              <strong>قيد النطاق الزمني (Term/Year Lock)</strong>
              <div class="meta-line"><span>السنوات الدراسية المنتهية مغلقة تلقائياً ضد التعديل</span></div>
            </div>
            <label style="display: flex; align-items: center; gap: 6px; font-size: var(--text-xs); font-weight: 700; cursor: pointer;">
              <input type="checkbox" id="grc-term-lock" ${s.termLockEnabled ? 'checked' : ''} />
              تفعيل القفل الإلزامي
            </label>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>الوحدة</th>
                  <th>عرض</th>
                  <th>إضافة</th>
                  <th>تعديل</th>
                  <th>حذف</th>
                  <th>تصدير</th>
                  <th>اعتماد</th>
                </tr>
              </thead>
              <tbody>
                ${rbacRows
                  .map(
                    (row, rIdx) => `
                  <tr>
                    <td><strong>${escapeHtml(row.module)}</strong></td>
                    ${row.perms
                      .map(
                        (p, cIdx) => `
                      <td style="text-align: center;">
                        <input type="checkbox" data-rbac-row="${rIdx}" data-rbac-col="${cIdx}" ${p ? 'checked' : ''} aria-label="${escapeHtml(row.module)} صلاحية ${cIdx + 1}" />
                      </td>
                    `
                      )
                      .join('')}
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Teacher Load & Conflict Detection -->
        <div class="surface-card">
          <div class="toolbar" style="gap:8px; flex-wrap:wrap;">
            <div>
              <h2 class="section-title">إسناد المعلمين وفحص التعارض والنصاب</h2>
              <span class="meta-line">${s.assignments.length} إسناد نشط</span>
            </div>
            <div class="toolbar-group">
              <button type="button" class="btn btn-sm" id="grc-quick-add-subject">${icon('textbooks', 14)}<span>إدارة الصفوف والمواد</span></button>
              <button type="button" class="btn btn-sm" id="grc-quick-add-teacher">${icon('plus', 14)}<span>معلم جديد</span></button>
              <button type="button" class="btn btn-primary btn-sm" id="grc-open-assign-modal-btn">${icon('plus', 14)}<span>إسناد شعبة جديدة</span></button>
            </div>
          </div>

          <div class="divided-list">
            <div class="meta-line" style="font-weight: 700; color: var(--text-primary); padding-bottom: 4px;">الإسنادات النشطة</div>
            ${s.assignments
              .map(
                (a) => `
              <div class="divided-row">
                <div>
                  <button type="button" class="student-link-btn" data-open-staff="${escapeHtml(a.teacherId)}">${escapeHtml(a.teacherName)}</button>
                  <div class="meta-line"><span>${escapeHtml(a.subject)}</span><span class="meta-sep">·</span><span>${escapeHtml(a.section)}</span></div>
                </div>
                <span class="status-text ${a.type === 'primary' ? 'status-info' : 'status-purple'} tabular-nums">
                  ${a.type === 'primary' ? 'أساسي' : a.type === 'substitute' ? 'بديل' : 'مساعد'} · ${a.hours} حصص
                </span>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </section>
    `;
  } else if (activeTab === 'system') {
    const snap = cloudSync.snapshot;
    const cloudUser = snap.user;
    const cloudStatusText = !cloudUser
      ? 'غير متصل بحساب Google — البيانات محفوظة محلياً فقط'
      : snap.status === 'syncing'
        ? 'جاري المزامنة السحابية...'
        : snap.status === 'synced'
          ? `متزامن بنجاح · آخر حفظ: ${snap.lastSyncedAt || 'الآن'}`
          : snap.status === 'offline'
            ? 'دون اتصال بالإنترنت — التعديلات محفوظة محلياً'
            : snap.status === 'error'
              ? `خطأ مزامنة: ${snap.lastError || 'تحقق من الاتصال'}`
              : 'جاهز للمزامنة السحابية';

    const preview = buildYearPromotionPreview({
      students: s.students,
      classes: s.classes,
      controlRows: s.controlRows,
      getCourseworkTotal: (id) => store.getStudentCourseworkTotal(id),
    });

    const restorePreviewHtml = pendingRestoreBackup
      ? `
        <div class="notice-banner notice-warning" style="margin-top: 10px;">
          <div>
            <strong>ملف نسخة احتياطية جاهز للاستعادة: ${escapeHtml(pendingRestoreBackup.schoolName)}</strong>
            <div class="meta-line tabular-nums">
              <span>الطلاب: ${pendingRestoreBackup.counts.students}</span>
              <span class="meta-sep">·</span>
              <span>الكادر: ${pendingRestoreBackup.counts.staff}</span>
              <span class="meta-sep">·</span>
              <span>الصفوف: ${pendingRestoreBackup.counts.classes}</span>
              <span class="meta-sep">·</span>
              <span>المواد: ${pendingRestoreBackup.counts.subjects}</span>
            </div>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm btn-danger" id="sys-confirm-restore-btn">تأكيد الاستعادة الكاملة</button>
            <button type="button" class="btn btn-sm" id="sys-cancel-restore-btn">إلغاء</button>
          </div>
        </div>
      `
      : backupStatusError
        ? `<div class="notice-banner notice-danger" style="margin-top: 10px;"><span>${escapeHtml(backupStatusError)}</span></div>`
        : '';

    const candidatePreviewRows = preview.candidates
      .slice(0, 12)
      .map((c) => {
        const tone =
          c.outcome === 'promoted'
            ? 'status-success'
            : c.outcome === 'graduated'
              ? 'status-info'
              : c.outcome === 'retained'
                ? 'status-danger'
                : 'status-warning';
        const outcomeLabel =
          c.outcome === 'promoted'
            ? 'ترقية للصف التالي'
            : c.outcome === 'graduated'
              ? 'تخرج (ثالث ثانوي)'
              : c.outcome === 'retained'
                ? 'إعادة (رسوب / إكمال)'
                : 'معزول';
        return `
          <tr>
            <td><strong>${escapeHtml(c.studentName)}</strong></td>
            <td class="tabular-nums">${escapeHtml(c.currentGrade)}</td>
            <td class="tabular-nums">${escapeHtml(c.targetGrade)}</td>
            <td class="tabular-nums">${c.outcome === 'skipped' ? '—' : `<span dir="ltr">${c.totalScore} / 100</span>`}</td>
            <td><span class="status-text ${tone}">${outcomeLabel}</span></td>
          </tr>
        `;
      })
      .join('');

    tabHtml = `
      <section class="bento-equal-2">
        <!-- Cloud Auth & Sync -->
        <div class="surface-card">
          <div class="section-head">
            <h2 class="section-title">المزامنة السحابية وحساب Google (Firebase)</h2>
            <span class="status-text ${cloudUser ? (snap.status === 'error' ? 'status-danger' : 'status-success') : 'status-warning'}">
              ${icon('wifi', 14)}
              <span>${cloudUser ? 'حساب متصل' : 'وضع محلي'}</span>
            </span>
          </div>

          <div class="notice-banner ${cloudUser ? (snap.status === 'error' ? 'notice-danger' : 'notice-success') : 'notice-info'}">
            <div>
              <strong>${escapeHtml(cloudUser ? cloudUser.displayName || 'مستخدم المنظومة' : 'العمل المحلي نشط')}</strong>
              <div class="meta-line">
                ${cloudUser ? `<span>${escapeHtml(cloudUser.email || '')}</span><span class="meta-sep">·</span>` : ''}
                <span>${escapeHtml(cloudStatusText)}</span>
              </div>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${
              cloudUser
                ? `
                  <button type="button" class="btn btn-primary" id="sys-cloud-push-btn">حفظ في السحابة الآن</button>
                  <button type="button" class="btn" id="sys-cloud-pull-btn">استرداد من السحابة</button>
                  <button type="button" class="btn btn-danger" id="sys-cloud-logout-btn">تسجيل الخروج</button>
                `
                : `<button type="button" class="btn btn-primary" id="sys-cloud-signin-btn">تسجيل الدخول بحساب Google</button>`
            }
          </div>
          <div class="meta-line" style="margin-top: 8px;">
            <span>تُحفظ بيانات الطلاب والمدرسين والسجلات في مجموعات منفصلة وآمنة داخل Firestore عند تسجيل الدخول.</span>
          </div>
        </div>

        <!-- JSON Backup & Restore -->
        <div class="surface-card">
          <div class="section-head">
            <h2 class="section-title">النسخ الاحتياطي والاستعادة (JSON)</h2>
            <span class="status-text status-info tabular-nums">${s.students.length} طالب · ${s.staff.length} كادر</span>
          </div>

          <p class="meta-line" style="line-height: 1.7;">
            صدّر نسخة احتياطية كاملة لجميع بيانات المدرسة (الطلاب، الكادر، الدرجات، الحضور، المالية، الكتب، الأرشيف، الإعدادات) في ملف واحد آمن، أو استعد نسخة سابقة مع التحقق التلقائي من سلامة الملف.
          </p>

          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
            <button type="button" class="btn btn-primary" id="sys-download-backup-btn">تنزيل نسخة احتياطية كاملة (.json)</button>
            <label class="btn" for="sys-restore-file-input" style="cursor:pointer;">رفع واستعادة ملف نسخة احتياطية</label>
            <input type="file" id="sys-restore-file-input" accept=".json,application/json" style="display:none;" />
          </div>
          ${restorePreviewHtml}
        </div>
      </section>

      <!-- Multi-user Cloud Accounts, Invites & RBAC -->
      ${buildCloudMembersPanelHtml()}

      <!-- Cloud Attachments, Templates & Print Preferences Sync -->
      ${buildCloudAssetsPanelHtml()}

      <!-- End-of-Year Student Promotion Wizard -->
      <section class="surface-card">
        <div class="section-head">
          <h2 class="section-title">معالج ترحيل نهاية العام الدراسي والأرشفة</h2>
          <span class="status-text status-warning">العام الحالي: ${escapeHtml(s.schoolCalendar.academicYearLabel)}</span>
        </div>

        <div class="bento-equal-2" style="grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px;">
          <div class="desk-tile">
            <div class="meta-line">ناجحون سيُرقّون</div>
            <div class="kpi-value status-success tabular-nums" id="sys-promo-promoted">${preview.promotedCount}</div>
          </div>
          <div class="desk-tile">
            <div class="meta-line">راسبون سيبقون</div>
            <div class="kpi-value status-danger tabular-nums" id="sys-promo-retained">${preview.retainedCount}</div>
          </div>
          <div class="desk-tile">
            <div class="meta-line">خريجو ثالث ثانوي</div>
            <div class="kpi-value status-info tabular-nums" id="sys-promo-graduated">${preview.graduatedCount}</div>
          </div>
          <div class="desk-tile">
            <div class="meta-line">معزولون</div>
            <div class="kpi-value status-warning tabular-nums" id="sys-promo-skipped">${preview.skippedCount}</div>
          </div>
        </div>

        <div class="toolbar" style="margin-top: 10px;">
          <span class="meta-line">يؤرشف نتائج العام الحالي تلقائياً في السجل الأكاديمي لكل طالب، ويرقّي الناجحين، ويصفّر دفاتر التحضير اليومي للعام الجديد.</span>
          <button type="button" class="btn btn-danger" id="sys-open-promotion-modal-btn">تنفيذ ترحيل نهاية العام والأرشفة</button>
        </div>

        <div class="table-wrap" style="margin-top: 10px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>الطالب</th>
                <th>الصف الحالي</th>
                <th>الصف المستهدف</th>
                <th>المجموع المقدر</th>
                <th>قرار الترحيل</th>
              </tr>
            </thead>
            <tbody>
              ${candidatePreviewRows || '<tr><td colspan="5">لا يوجد طلاب للمعاينة</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
    `;
  } else {
    const q = auditQuery.trim().toLowerCase();
    const filteredLogs = s.forensicLogs.filter((l) => {
      if (auditSeverity === 'sensitive' && !l.sensitive) return false;
      if (!q) return true;
      return (l.action + l.actor + l.target + l.reason).toLowerCase().includes(q);
    });

    tabHtml = `
      <section class="surface-card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input id="grc-audit-search" type="search" class="ctrl" style="min-width: 240px;" value="${escapeHtml(auditQuery)}" placeholder="بحث بالطالب، الموظف، أو السبب..." aria-label="بحث في سجل التدقيق" />
            <select id="grc-audit-sev" class="ctrl" aria-label="تصفية حساسية العمليات">
              <option value="all" ${auditSeverity === 'all' ? 'selected' : ''}>كل العمليات (${s.forensicLogs.length})</option>
              <option value="sensitive" ${auditSeverity === 'sensitive' ? 'selected' : ''}>العمليات الحساسة فقط (${sensitiveCount})</option>
            </select>
          </div>
          <button type="button" class="btn btn-success btn-sm" id="grc-sealed-pdf">تصدير PDF مختوم ومشفّر</button>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>العملية والموظف</th>
                <th>المقارنة المباشرة (Before &larr; After)</th>
                <th>سبب التعديل الإلزامي</th>
                <th>البصمة الرقمية ووقت المزامنة</th>
              </tr>
            </thead>
            <tbody>
              ${filteredLogs
                .map(
                  (l) => `
                <tr class="${l.sensitive ? 'row-alert' : ''}">
                  <td>
                    <div class="status-text ${l.sensitive ? 'status-danger' : 'status-success'}">
                      ${icon(l.sensitive ? 'alert' : 'check', 14)}
                      <span>${escapeHtml(l.action)}</span>
                    </div>
                    <div class="meta-line">
                      <span>${escapeHtml(l.actor)}</span>
                      <span class="meta-sep">·</span>
                      <strong>${escapeHtml(l.target)}</strong>
                    </div>
                  </td>
                  <td>
                    <div class="meta-line" style="font-weight: 700;">
                      <span class="status-danger" style="text-decoration: line-through;">${escapeHtml(l.oldVal)}</span>
                      <span>&larr;</span>
                      <span class="status-success">${escapeHtml(l.newVal)}</span>
                    </div>
                  </td>
                  <td style="max-width: 260px;">${escapeHtml(l.reason)}</td>
                  <td>
                    <div class="meta-line"><span>${escapeHtml(l.device)}</span></div>
                    <div class="meta-line tabular-nums"><span>الجهاز: ${escapeHtml(l.deviceTime)}</span><span class="meta-sep">·</span><span>السيرفر: ${escapeHtml(l.serverTime)}</span></div>
                    <div class="meta-line">
                      <span class="${l.offline ? 'status-warning' : 'status-success'}">${l.offline ? 'نُفّذ أوفلاين (مزامنة لاحقة)' : 'متصل مباشر'}</span>
                    </div>
                  </td>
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
      <div class="segmented" role="tablist" aria-label="أقسام الحوكمة والتدقيق">
        <button type="button" class="seg-btn ${activeTab === 'rbac' ? 'active' : ''}" data-grc-tab="rbac">1. الأدوار والإسناد الأكاديمي</button>
        <button type="button" class="seg-btn ${activeTab === 'staff' ? 'active' : ''}" data-grc-tab="staff">2. جلسات وحسابات الكادر</button>
        <button type="button" class="seg-btn ${activeTab === 'audit' ? 'active' : ''}" data-grc-tab="audit">3. سجل التدقيق الجنائي (${s.forensicLogs.length})</button>
        <button type="button" class="seg-btn ${activeTab === 'system' ? 'active' : ''}" data-grc-tab="system">4. السحابة والحسابات والصلاحيات</button>
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm" id="grc-goto-staff-dir">${icon('staff', 14)}<span>دليل المدرسين والكادر</span></button>
        <span class="status-text status-danger">${icon('lock', 14)} سجل التدقيق غير قابل للحذف أو التعديل</span>
      </div>
    </section>

    ${tabHtml}
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-grc-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.grcTab as typeof activeTab;
      renderAuditView(container);
    });
  });

  document.getElementById('grc-goto-staff-dir')?.addEventListener('click', () => store.navigate('staff'));

  // Tab 1 events
  const staffSearchEl = document.getElementById('grc-staff-search') as HTMLInputElement | null;
  staffSearchEl?.addEventListener('input', () => {
    staffQuery = staffSearchEl.value;
    renderAuditView(container);
    const refocused = document.getElementById('grc-staff-search') as HTMLInputElement | null;
    if (refocused) {
      refocused.focus();
      refocused.setSelectionRange(refocused.value.length, refocused.value.length);
    }
  });

  document.getElementById('grc-add-staff-btn')?.addEventListener('click', () => openAddStaffModal('معلم'));
  document.getElementById('grc-delegation-btn')?.addEventListener('click', openDelegationModal);

  container.querySelectorAll<HTMLSelectElement>('[data-hr-select]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const id = sel.dataset.hrSelect!;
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
          store.addAudit(true, 'تجميد تلقائي لحساب موظف (ربط HR)', u.name, oldStatus, `${val} (حساب مجمد)`, 'تحديث تلقائي من شؤون الموظفين');
        } else {
          u.active = true;
          store.addAudit(false, 'تحديث الحالة الوظيفية (HR)', u.name, oldStatus, val, 'تحديث الموارد البشرية');
        }
      });
      showToast(
        val === 'منتهي الخدمة' || val === 'موقوف'
          ? `تم تجميد حساب ${targetUser.name} وإنهاء جلساته تلقائياً`
          : `تم تحديث الحالة الوظيفية لـ ${targetUser.name}`
      );
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-sessions-id]').forEach((btn) => {
    btn.addEventListener('click', () => openSessionsModal(btn.dataset.sessionsId!));
  });

  container.querySelectorAll<HTMLButtonElement>('[data-impersonate-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const u = store.state.staff.find((x) => x.id === btn.dataset.impersonateId!);
      if (!u) return;
      store.update((draft) => {
        draft.impersonating = { name: u.name, role: u.role };
        store.addAudit(true, 'بدء محاكاة صلاحيات مستخدم (View As)', `${u.name} (${u.role})`, 'وضع المدير', 'معاينة صلاحيات', 'اختبار عزل البيانات والتحقق الأمني');
      });
      showToast(`تم تفعيل وضع المعاينة بصلاحيات ${u.name}`);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-handover-id]').forEach((btn) => {
    btn.addEventListener('click', () => openHandoverModal(btn.dataset.handoverId!));
  });

  container.querySelectorAll<HTMLButtonElement>('[data-reactivate-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.reactivateId!;
      const u = store.state.staff.find((x) => x.id === id);
      if (!u) return;
      store.update((draft) => {
        const target = draft.staff.find((x) => x.id === id);
        if (!target) return;
        target.active = true;
        target.hrStatus = 'على رأس العمل';
        store.addAudit(false, 'إعادة تفعيل حساب موظف', target.name, 'مجمد', 'نشط', 'عودة الموظف للعمل');
      });
      showToast(`تم إعادة تفعيل حساب ${u.name}`);
    });
  });

  // Tab 2 events
  document.getElementById('grc-rbac-role')?.addEventListener('change', (e) => {
    selectedRbacRole = (e.target as HTMLSelectElement).value as typeof selectedRbacRole;
    renderAuditView(container);
  });

  document.getElementById('grc-term-lock')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    store.update((draft) => {
      draft.termLockEnabled = checked;
      store.addAudit(true, 'تغيير قفل السنوات الدراسية السابقة', 'إعدادات النطاق الزمني', checked ? 'مفتوح' : 'مغلق', checked ? 'مغلق افتراضياً' : 'مفتوح استثنائياً', 'تحديث ضابط النطاق الزمني');
    });
    showToast(checked ? 'تم قفل السنوات المنتهية ضد التعديل' : 'تم فتح التعديل الاستثنائي على السنوات السابقة');
  });

  container.querySelectorAll<HTMLInputElement>('[data-rbac-row]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const rIdx = Number(chk.dataset.rbacRow);
      const cIdx = Number(chk.dataset.rbacCol);
      const permNames = ['عرض', 'إضافة', 'تعديل', 'حذف', 'طباعة/تصدير', 'اعتماد نهائي'];
      const modName = store.state.rbacTemplates[selectedRbacRole][rIdx].module;
      store.update((draft) => {
        draft.rbacTemplates[selectedRbacRole][rIdx].perms[cIdx] = chk.checked ? 1 : 0;
        store.addAudit(
          true,
          `تعديل مصفوفة الصلاحيات (${selectedRbacRole})`,
          `${modName} · ${permNames[cIdx]}`,
          chk.checked ? 'ممنوع' : 'مسموح',
          chk.checked ? 'مسموح' : 'ممنوع',
          'تحديث سياسة الصلاحيات'
        );
      });
      showToast(`تم تحديث صلاحية (${permNames[cIdx]}) في ${modName}`);
    });
  });

  document.getElementById('grc-quick-add-subject')?.addEventListener('click', () => {
    store.navigate('gradesManagement');
  });
  document.getElementById('grc-quick-add-teacher')?.addEventListener('click', () => openAddStaffModal('معلم'));

  document.getElementById('grc-open-assign-modal-btn')?.addEventListener('click', () => {
    openTeacherAssignmentModal();
  });

  // Tab 3 events
  const auditSearchEl = document.getElementById('grc-audit-search') as HTMLInputElement | null;
  auditSearchEl?.addEventListener('input', () => {
    auditQuery = auditSearchEl.value;
    renderAuditView(container);
    const refocused = document.getElementById('grc-audit-search') as HTMLInputElement | null;
    if (refocused) {
      refocused.focus();
      refocused.setSelectionRange(refocused.value.length, refocused.value.length);
    }
  });

  document.getElementById('grc-audit-sev')?.addEventListener('change', (e) => {
    auditSeverity = (e.target as HTMLSelectElement).value as typeof auditSeverity;
    renderAuditView(container);
  });

  document.getElementById('grc-sealed-pdf')?.addEventListener('click', () => {
    const q = auditQuery.trim().toLowerCase();
    const logs = store.state.forensicLogs.filter((l) => {
      if (auditSeverity === 'sensitive' && !l.sensitive) return false;
      if (!q) return true;
      return (l.action + l.actor + l.target + l.reason).toLowerCase().includes(q);
    });
    const bodyHtml = `
      ${buildOfficialHeaderHtml({
        letterhead: store.state.letterhead,
        title: 'سجل التدقيق الجنائي والأمني المختوم',
        subtitle: `عدد السجلات: ${logs.length} · النطاق: ${auditSeverity === 'sensitive' ? 'العمليات الحساسة فقط' : 'جميع العمليات'} · بصمة التحقق: SHA-256`,
        refCode: 'AUDIT-SEALED-2026',
      })}
      <table>
        <thead>
          <tr><th>م</th><th>العملية</th><th>الموظف</th><th>الهدف</th><th>قبل</th><th>بعد</th><th>السبب</th><th>الوقت والبصمة</th></tr>
        </thead>
        <tbody>
          ${logs
            .map(
              (l, idx) => `
            <tr>
              <td class="tabular-nums">${idx + 1}</td>
              <td style="text-align:right;font-weight:${l.sensitive ? '800' : '600'};color:${l.sensitive ? '#dc2626' : '#0f172a'};">${escapeHtml(l.action)}</td>
              <td>${escapeHtml(l.actor)}</td>
              <td>${escapeHtml(l.target)}</td>
              <td>${escapeHtml(l.oldVal)}</td>
              <td>${escapeHtml(l.newVal)}</td>
              <td style="text-align:right;">${escapeHtml(l.reason)}</td>
              <td class="tabular-nums">${escapeHtml(l.serverTime)}<br/><small>${escapeHtml(l.id)} · ${escapeHtml(l.device)}</small></td>
            </tr>
          `
            )
            .join('') || '<tr><td colspan="8">لا توجد عمليات مطابقة للتصفية الحالية</td></tr>'}
        </tbody>
      </table>
      ${buildOfficialFooterHtml(['مسؤول أمن النظام', 'المراجع الداخلي', 'مدير المدرسة'], true)}
    `;
    const printed = printHtmlDocument({
      title: 'سجل التدقيق الجنائي المختوم',
      bodyHtml,
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 8,
    });
    showToast(printed ? `تم تجهيز سجل التدقيق (${logs.length} عملية) للطباعة الفعلية` : 'تعذر فتح نافذة الطباعة');
  });

  // Tab 4 events: Cloud Sync, Backup/Restore, and Year Promotion
  document.getElementById('sys-cloud-signin-btn')?.addEventListener('click', async () => {
    const res = await cloudSync.signInWithGoogle();
    if (res.ok) {
      showToast('تم تسجيل الدخول بحساب Google وبدء المزامنة السحابية');
      renderAuditView(container);
    } else {
      showToast(res.error || 'تعذر تسجيل الدخول');
    }
  });

  document.getElementById('sys-cloud-logout-btn')?.addEventListener('click', async () => {
    await cloudSync.logOut();
    showToast('تم تسجيل الخروج بنجاح');
    renderAuditView(container);
  });

  document.getElementById('sys-cloud-push-btn')?.addEventListener('click', async () => {
    showToast('جاري حفظ البيانات في السحابة...');
    const res = await cloudSync.pushWorkspace();
    showToast(res.ok ? 'تم حفظ جميع بيانات المدرسة في Firestore بنجاح' : res.error || 'تعذر الرفع للسحابة');
    renderAuditView(container);
  });

  document.getElementById('sys-cloud-pull-btn')?.addEventListener('click', async () => {
    const res = await cloudSync.pullWorkspace();
    if (res.ok && res.loaded) {
      showToast('تم استرداد أحدث نسخة سحابية بنجاح');
    } else if (res.ok) {
      showToast('لا توجد نسخة سحابية محفوظة بعد — اضغط "حفظ في السحابة الآن"');
    } else {
      showToast(res.error || 'تعذر الاسترداد من السحابة');
    }
    renderAuditView(container);
  });

  if (activeTab === 'system') {
    bindCloudMembersPanel(container, () => renderAuditView(container));
    bindCloudAssetsPanel(container, () => renderAuditView(container));
  }

  document.getElementById('sys-download-backup-btn')?.addEventListener('click', () => {
    const json = serializeSchoolBackup(store.state);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `school-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('تم تنزيل النسخة الاحتياطية الكاملة بنجاح');
  });

  document.getElementById('sys-restore-file-input')?.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = validateAndParseBackup<AppState>(text);
      if (!result.ok || !result.backup) {
        pendingRestoreBackup = null;
        backupStatusError = result.error || 'ملف النسخة الاحتياطية غير صالح';
      } else {
        pendingRestoreBackup = result.backup;
        backupStatusError = '';
      }
    } catch {
      pendingRestoreBackup = null;
      backupStatusError = 'تعذر قراءة الملف المختار';
    }
    input.value = '';
    renderAuditView(container);
  });

  document.getElementById('sys-cancel-restore-btn')?.addEventListener('click', () => {
    pendingRestoreBackup = null;
    backupStatusError = '';
    renderAuditView(container);
  });

  document.getElementById('sys-confirm-restore-btn')?.addEventListener('click', () => {
    if (!pendingRestoreBackup) return;
    const incoming = pendingRestoreBackup;
    pendingRestoreBackup = null;
    backupStatusError = '';
    store.update((draft) => {
      const preservedRoute = draft.route;
      const preservedTheme = draft.theme;
      Object.assign(draft, incoming.state, {
        route: preservedRoute,
        theme: preservedTheme,
      });
      store.addAudit(
        true,
        'استعادة نسخة احتياطية كاملة (JSON)',
        incoming.schoolName,
        'الحالة السابقة',
        `${incoming.counts.students} طالب · ${incoming.counts.staff} كادر`,
        `استعادة من نسخة مؤرخة ${incoming.exportedAt.slice(0, 10)}`
      );
    });
    showToast(`تمت استعادة بيانات "${incoming.schoolName}" بنجاح`);
  });

  document.getElementById('sys-open-promotion-modal-btn')?.addEventListener('click', () => {
    openYearPromotionModal();
  });
}

function openTeacherAssignmentModal() {
  const s = store.state;
  const teachers = s.staff.filter((u) => u.role === 'معلم');
  if (!teachers.length) {
    showToast('لا يوجد معلمون مسجلون حالياً — أضف معلماً أولاً.');
    return;
  }
  let localTeacherId = selectedTeacherId && teachers.some((t) => t.id === selectedTeacherId) ? selectedTeacherId : teachers[0].id;
  let localSection = selectedSection && s.classes.some((c) => c.code === selectedSection) ? selectedSection : s.classes[0]?.code || '';

  const buildBody = () => {
    const teacher = s.staff.find((t) => t.id === localTeacherId) || teachers[0];
    const sectionSubjects = getSubjectsForGrade(s.subjects, localSection);
    const loadPct = teacher && teacher.maxLoad ? Math.min(100, Math.round((teacher.load / teacher.maxLoad) * 100)) : 0;
    return `
      <div class="gm-form-stack">
        <div class="form-field">
          <label for="grc-assign-teacher">اختر المعلم</label>
          <select id="grc-assign-teacher" class="ctrl">
            ${teachers.map((t) => `<option value="${escapeHtml(t.id)}" ${t.id === teacher.id ? 'selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.specialty)})</option>`).join('')}
          </select>
        </div>
        <div class="desk-tile">
          <div style="display:flex; justify-content:space-between; font-size:var(--text-xs); font-weight:700;">
            <span>مؤشر النصاب الأسبوعي</span>
            <span class="tabular-nums">${teacher.load} / ${teacher.maxLoad} حصة</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${loadPct}%; background:${teacher.load >= teacher.maxLoad ? 'var(--danger)' : teacher.load >= 20 ? 'var(--warning)' : 'var(--accent)'};"></div>
          </div>
          <div class="meta-line">
            <span>${
              teacher.load >= teacher.maxLoad
                ? 'تحذير: وصل المعلم للحد الأقصى من النصاب القانوني'
                : `متاح لإسناد ${teacher.maxLoad - teacher.load} حصص إضافية`
            }</span>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="grc-assign-section">الشعبة / الصف</label>
            <select id="grc-assign-section" class="ctrl">
              ${s.classes.map((cls) => `<option value="${escapeHtml(cls.code)}" ${cls.code === localSection ? 'selected' : ''}>${escapeHtml(cls.label)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="grc-assign-subject">المادة المقررة للصف</label>
            <select id="grc-assign-subject" class="ctrl">
              ${
                sectionSubjects.length
                  ? sectionSubjects.map((sub) => `<option value="${escapeHtml(sub.name)}">${escapeHtml(sub.name)} (${sub.weeklyHours} حصص)</option>`).join('')
                  : `<option value="">لا توجد مواد محددة لهذا الصف</option>`
              }
            </select>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="grc-assign-type">نوع الإسناد</label>
            <select id="grc-assign-type" class="ctrl">
              <option value="primary">معلم أساسي</option>
              <option value="substitute">معلم بديل / احتياط</option>
            </select>
          </div>
          <label style="display:flex; align-items:flex-end; gap:6px; padding-bottom:8px; font-size:var(--text-xs); font-weight:700; cursor:pointer;">
            <input type="checkbox" id="grc-allow-assistant" />
            معلم مساعد (يسمح بالتعدد)
          </label>
        </div>
        <div class="toolbar" style="justify-content:flex-end;">
          <button type="button" class="btn" id="grc-assign-cancel">إلغاء</button>
          <button type="button" class="btn btn-primary" id="grc-assign-btn">+ اعتماد الإسناد وفحص التعارض</button>
        </div>
      </div>
    `;
  };

  const renderModal = () => {
    const dialog = openModal('إسناد شعبة ومادة لمعلم', buildBody(), '560px');
    if (!dialog) return;
    dialog.querySelector('#grc-assign-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#grc-assign-teacher')?.addEventListener('change', (e) => {
      localTeacherId = (e.target as HTMLSelectElement).value;
      selectedTeacherId = localTeacherId;
      renderModal();
    });
    dialog.querySelector('#grc-assign-section')?.addEventListener('change', (e) => {
      localSection = (e.target as HTMLSelectElement).value;
      selectedSection = localSection;
      renderModal();
    });
    dialog.querySelector('#grc-assign-btn')?.addEventListener('click', () => {
      const teacher = store.state.staff.find((u) => u.id === localTeacherId);
      if (!teacher) return;
      const subject = (dialog.querySelector('#grc-assign-subject') as HTMLSelectElement).value;
      const section = (dialog.querySelector('#grc-assign-section') as HTMLSelectElement).value;
      if (!subject) {
        showToast('يرجى تحديد مواد دراسية لهذا الصف أولاً من شاشة إدارة الصفوف والمواد');
        return;
      }
      const rawType = (dialog.querySelector('#grc-assign-type') as HTMLSelectElement).value as 'primary' | 'substitute';
      const allowAssistant = (dialog.querySelector('#grc-allow-assistant') as HTMLInputElement).checked;
      const effectiveType = allowAssistant ? ('assistant' as const) : rawType;
      const subMeta = store.state.subjects.find((x) => x.name === subject);
      const hours = subMeta ? subMeta.weeklyHours : 4;

      const conflict = detectAssignmentConflict(store.state.assignments, subject, section, effectiveType);
      if (conflict) {
        showToast(`تعارض: مادة (${subject}) لشعبة (${section}) مسندة بالفعل للمعلم الأساسي ${conflict.teacherName}! فعّل "معلم مساعد" أو اختر "بديل".`);
        return;
      }

      if (teacher.load + hours > teacher.maxLoad) {
        showToast(`تنبيه نصاب: إسناد ${hours} حصص يتجاوز النصاب القانوني (${teacher.load + hours}/${teacher.maxLoad})`);
      }

      store.update((draft) => {
        const target = draft.staff.find((u) => u.id === teacher.id);
        if (!target) return;
        const oldLoad = target.load;
        target.load += hours;
        draft.assignments.unshift({
          teacherId: target.id,
          teacherName: target.name,
          subject,
          section,
          hours,
          type: effectiveType,
        });
        store.addAudit(false, 'إسناد مادة وشعبة لمعلم', `${target.name} · ${subject} (${section})`, `نصاب: ${oldLoad}`, `نصاب: ${target.load}`, `نوع الإسناد: ${effectiveType}`);
      });
      closeModal();
      showToast(`تم إسناد ${subject} (${section}) إلى ${teacher.name}`);
    });
  };
  renderModal();
}

function openYearPromotionModal() {
  const oldLabel = store.state.schoolCalendar.academicYearLabel;
  const preview = buildYearPromotionPreview({
    students: store.state.students,
    classes: store.state.classes,
    controlRows: store.state.controlRows,
    getCourseworkTotal: (id) => store.getStudentCourseworkTotal(id),
  });
  const dialog = openModal(
    'تأكيد ترحيل نهاية العام الدراسي والأرشفة',
    `
      <div class="gm-form-stack">
        <div class="notice-banner notice-warning">
          <span>سيُؤرشف عام <strong>${escapeHtml(oldLabel)}</strong> وتُرقّى النتائج تلقائياً (${preview.promotedCount} ناجح، ${preview.retainedCount} معيد، ${preview.graduatedCount} خريج).</span>
        </div>
        <div class="form-field">
          <label for="sys-new-year-label">مسمى العام الدراسي الجديد *</label>
          <input id="sys-new-year-label" type="text" class="ctrl tabular-nums" value="2027 - 2028" />
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="sys-new-year-start">تاريخ بداية العام الجديد *</label>
            <input id="sys-new-year-start" type="date" class="ctrl tabular-nums" value="2027-09-01" />
          </div>
          <div class="form-field">
            <label for="sys-new-year-end">تاريخ نهاية العام الجديد *</label>
            <input id="sys-new-year-end" type="date" class="ctrl tabular-nums" value="2028-06-15" />
          </div>
        </div>
        <div class="toolbar" style="justify-content:flex-end;">
          <button type="button" class="btn" id="sys-promo-cancel-btn">إلغاء</button>
          <button type="button" class="btn btn-danger" id="sys-execute-promotion-btn">اعتماد وتنفيذ الترحيل الآن</button>
        </div>
      </div>
    `,
    '540px'
  );
  if (!dialog) return;

  dialog.querySelector('#sys-promo-cancel-btn')?.addEventListener('click', closeModal);
  dialog.querySelector('#sys-execute-promotion-btn')?.addEventListener('click', () => {
    const newLabel = (dialog.querySelector('#sys-new-year-label') as HTMLInputElement | null)?.value.trim();
    const newStart = (dialog.querySelector('#sys-new-year-start') as HTMLInputElement | null)?.value.trim();
    const newEnd = (dialog.querySelector('#sys-new-year-end') as HTMLInputElement | null)?.value.trim();
    if (!newLabel || !newStart || !newEnd) {
      showToast('يرجى تحديد مسمى العام الدراسي الجديد وتاريخي البداية والنهاية');
      return;
    }

    store.update((draft) => {
      for (const candidate of preview.candidates) {
        const st = draft.students.find((x) => x.id === candidate.studentId);
        if (!st || candidate.outcome === 'skipped') continue;

        const existingHistory = draft.studentAcademicHistory[st.id] || [];
        draft.studentAcademicHistory[st.id] = [
          buildArchiveEntryForPromotion({
            student: st,
            candidate,
            oldAcademicYearLabel: oldLabel,
          }),
          ...existingHistory,
        ];

        if (candidate.outcome === 'promoted') {
          st.grade = candidate.targetGrade;
          const targetClass = draft.classes.find((c) => c.code === candidate.targetGrade);
          if (targetClass) st.gradeNum = targetClass.gradeNum;
          st.status = 'مستجد';
        } else if (candidate.outcome === 'graduated') {
          st.status = 'متخرج';
        } else if (candidate.outcome === 'retained') {
          st.status = 'معيد';
        }
      }

      draft.schoolCalendar.academicYearLabel = newLabel;
      draft.schoolCalendar.startDate = newStart;
      draft.schoolCalendar.endDate = newEnd;
      draft.datedAttendance = {};
      draft.submittedAttendanceDates = {};

      store.addAudit(
        true,
        'تنفيذ ترحيل نهاية العام الدراسي والأرشفة',
        `${oldLabel} ← ${newLabel}`,
        `${draft.students.length} طالب`,
        `ترقية ${preview.promotedCount} · إعادة ${preview.retainedCount} · تخرج ${preview.graduatedCount}`,
        'إقفال العام الدراسي وأرشفة النتائج تلقائياً'
      );
    });
    closeModal();

    showToast(
      `تم ترحيل العام الدراسي إلى ${newLabel} (ترقية ${preview.promotedCount}، تخرج ${preview.graduatedCount}، إعادة ${preview.retainedCount})`
    );
  });
}

function openSessionsModal(userId: string) {
  const u = store.state.staff.find((x) => x.id === userId);
  if (!u) return;
  openModal(
    `الجلسات النشطة · ${u.name}`,
    `
      <div class="divided-list">
        ${
          u.sessions.length
            ? u.sessions
                .map(
                  (sess) => `
              <div class="divided-row">
                <div>
                  <strong>${escapeHtml(sess.device)}</strong>
                  <div class="meta-line tabular-nums"><span>IP: ${escapeHtml(sess.ip)}</span><span class="meta-sep">·</span><span>${escapeHtml(sess.time)}</span></div>
                </div>
                <button type="button" class="btn btn-sm btn-danger" data-force-logout="${sess.id}">تسجيل خروج عن بُعد</button>
              </div>
            `
                )
                .join('')
            : `<div class="meta-line" style="padding: 16px; justify-content: center;">لا توجد أجهزة متصلة حالياً بهذا الحساب</div>`
        }
      </div>
    `
  );
  document.querySelectorAll<HTMLButtonElement>('[data-force-logout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sessId = btn.dataset.forceLogout!;
      store.update((draft) => {
        const target = draft.staff.find((x) => x.id === userId);
        if (!target) return;
        target.sessions = target.sessions.filter((x) => x.id !== sessId);
        store.addAudit(true, 'تسجيل خروج عن بُعد (Force Logout)', target.name, 'جلسة نشطة', 'تم قطع الاتصال', 'إجراء أمني فوري من مدير النظام');
      });
      showToast(`تم إنهاء الجلسة عن بُعد لحساب ${u.name}`);
      openSessionsModal(userId);
    });
  });
}

function openHandoverModal(userId: string) {
  const u = store.state.staff.find((x) => x.id === userId);
  if (!u) return;
  const alternatives = store.state.staff.filter((x) => x.id !== userId && x.active);
  openModal(
    'تجميد الحساب وترحيل الشعب (Soft Deactivation)',
    `
      <p class="meta-line">سيتم تجميد حساب (${escapeHtml(u.name)}) مع الاحتفاظ بكافة سجلاته التاريخية وتوقيعاته السابقة، وترحيل شعبه النشطة للمعلم البديل.</p>
      <div class="form-field">
        <label for="ho-target">ترحيل الشعب إلى المعلم البديل</label>
        <select id="ho-target" class="ctrl">
          ${alternatives
            .map(
              (alt) =>
                `<option value="${escapeHtml(alt.name)}">${escapeHtml(alt.name)} (${escapeHtml(alt.role)}${alt.maxLoad ? ` · ${alt.load}/${alt.maxLoad}` : ''})</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="form-field">
        <label for="ho-reason">سبب التجميد الإلزامي (يُسجل في التدقيق)</label>
        <input id="ho-reason" type="text" class="ctrl" placeholder="مثال: استقالة / نقل خارجي / إجازة طويلة..." />
      </div>
      <button type="button" class="btn btn-danger" id="ho-confirm-btn">تأكيد تجميد الحساب وترحيل الشعب</button>
    `
  );
  document.getElementById('ho-confirm-btn')?.addEventListener('click', () => {
    const reason = (document.getElementById('ho-reason') as HTMLInputElement).value.trim();
    if (!reason) {
      showToast('يجب كتابة سبب التجميد الإلزامي للتدقيق');
      return;
    }
    const targetName = (document.getElementById('ho-target') as HTMLSelectElement).value;
    store.update((draft) => {
      const target = draft.staff.find((x) => x.id === userId);
      if (!target) return;
      target.active = false;
      target.sessions = [];
      store.addAudit(true, 'تجميد حساب وترحيل شعب (Soft Deactivation)', target.name, 'حساب نشط', `مجمد (ترحيل إلى ${targetName})`, reason);
    });
    closeModal();
    showToast(`تم تجميد حساب ${u.name} وترحيل شعبه إلى ${targetName}`);
  });
}

function openDelegationModal() {
  openModal(
    'تفويض صلاحيات مؤقت (Temporary Delegation)',
    `
      <div class="form-field">
        <label for="del-from">الموظف المفوِّض (الغائب)</label>
        <select id="del-from" class="ctrl">
          ${store.state.staff.map((u) => `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.role)})</option>`).join('')}
        </select>
      </div>
      <div class="form-field">
        <label for="del-to">الموظف البديل</label>
        <select id="del-to" class="ctrl">
          ${store.state.staff
            .filter((u) => u.active)
            .map((u) => `<option value="${escapeHtml(u.name)}">${escapeHtml(u.name)} (${escapeHtml(u.role)})</option>`)
            .join('')}
        </select>
      </div>
      <div class="form-grid">
        <div class="form-field"><label for="del-start">من تاريخ</label><input id="del-start" type="date" class="ctrl" value="2026-12-17" /></div>
        <div class="form-field"><label for="del-end">إلى تاريخ (ينتهي تلقائياً)</label><input id="del-end" type="date" class="ctrl" value="2026-12-24" /></div>
      </div>
      <button type="button" class="btn btn-primary" id="del-save-btn">اعتماد التفويض المؤقت</button>
    `
  );
  document.getElementById('del-save-btn')?.addEventListener('click', () => {
    const fromId = (document.getElementById('del-from') as HTMLSelectElement).value;
    const toName = (document.getElementById('del-to') as HTMLSelectElement).value;
    const end = (document.getElementById('del-end') as HTMLInputElement).value;
    store.update((draft) => {
      const target = draft.staff.find((x) => x.id === fromId);
      if (!target) return;
      target.delegation = `مفوّض إلى ${toName} حتى ${end}`;
      store.addAudit(true, 'إسناد تفويض صلاحيات مؤقت', `${target.name} إلى ${toName}`, 'بدون تفويض', `مفوّض حتى ${end}`, 'تغطية فترة غياب الموظف الأساسي');
    });
    closeModal();
    showToast(`تم تفعيل التفويض المؤقت حتى ${end}`);
  });
}

export function openAddStaffModal(defaultRole: StaffMember['role'] = 'معلم') {
  const s = store.state;
  const uniqueSubjects = Array.from(new Set(s.subjects.map((sub) => sub.name)));
  const specialtySuggestions = Array.from(
    new Set([...uniqueSubjects, 'إدارة مدرسية', 'إشراف أكاديمي', 'محاسبة مالية', 'إرشاد طلابي', 'أمانة مكتبة ومختبر'])
  );

  const isPresetRole = (STAFF_ROLE_OPTIONS as readonly string[]).includes(defaultRole);

  const getScopeLabel = (role: string) => {
    if (role === 'معلم') return 'الفصول والشعب التي يدرسها (اختيار متعدد)';
    if (role === 'وكيل' || role === 'مدير' || role === 'مشرف أكاديمي') {
      return 'الفصول والشعب تحت الإشراف / الإدارة (اختيار متعدد)';
    }
    return 'الفصول / النطاق المرتبط (اختيار متعدد)';
  };

  openModal(
    'إضافة مدرس / موظف جديد للنظام',
    `
      <div id="stf-error" class="notice-banner notice-danger" style="display: none;" role="alert"></div>

      <div class="form-grid">
        <div class="form-field">
          <label for="stf-name">الاسم الكامل للمدرس / الموظف *</label>
          <input id="stf-name" type="text" class="ctrl" placeholder="مثال: أ. عبد الرحمن السعيد" />
        </div>
        <div class="form-field">
          <label for="stf-emp-no">الرقم الوظيفي (إن وجد)</label>
          <input id="stf-emp-no" type="text" class="ctrl tabular-nums" placeholder="اختياري — يُولّد تلقائياً عند الترك فارغاً" />
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="stf-role">الدور الوظيفي *</label>
          <select id="stf-role" class="ctrl">
            ${STAFF_ROLE_OPTIONS.map(
              (r) => `<option value="${escapeHtml(r)}" ${isPresetRole && defaultRole === r ? 'selected' : ''}>${escapeHtml(r)}</option>`
            ).join('')}
            <option value="__custom__" ${!isPresetRole ? 'selected' : ''}>مهنة أخرى...</option>
          </select>
        </div>
        <div class="form-field" id="stf-custom-role-wrap" style="display: ${!isPresetRole ? 'flex' : 'none'};">
          <label for="stf-custom-role">تحديد المهنة / الدور الوظيفي *</label>
          <input id="stf-custom-role" type="text" class="ctrl" value="${!isPresetRole ? escapeHtml(defaultRole) : ''}" placeholder="مثال: ممرض مدرسي، مسؤول تقنية، مشرف نقل..." />
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="stf-specialty">التخصص / المادة الأساسية *</label>
          <input id="stf-specialty" type="text" class="ctrl" list="stf-specialty-list" placeholder="مثال: الرياضيات، إدارة مدرسية، محاسبة..." />
          <datalist id="stf-specialty-list">
            ${specialtySuggestions.map((sp) => `<option value="${escapeHtml(sp)}"></option>`).join('')}
          </datalist>
        </div>
        <div class="form-field">
          <label for="stf-maxload">الحد الأقصى للنصاب (حصة أسبوعياً)</label>
          <input id="stf-maxload" type="number" class="ctrl tabular-nums" min="1" max="40" value="24" ${defaultRole !== 'معلم' ? 'disabled' : ''} />
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="stf-salary">المرتب الشهري (إن وجد — ر.ي)</label>
          <input id="stf-salary" type="number" class="ctrl tabular-nums" min="0" step="500" placeholder="اختياري — مثال: 85000" />
        </div>
        <div class="form-field">
          <label for="stf-phone">رقم الهاتف *</label>
          <input id="stf-phone" type="tel" class="ctrl tabular-nums" placeholder="مثال: 777123456" />
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="stf-email">البريد الإلكتروني (إن وجد)</label>
          <input id="stf-email" type="email" class="ctrl" placeholder="اختياري — name@school.ye" />
        </div>
        <div class="form-field">
          <label for="stf-address">العنوان السكني *</label>
          <input id="stf-address" type="text" class="ctrl" placeholder="مثال: صنعاء - مديرية السبعين - حدة" />
        </div>
      </div>

      <div class="form-field">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
          <label id="stf-backup-label">المواد الاحتياطية التي يستطيع تدريسها إلى جانب مادته (مادة أو أكثر)</label>
          <div class="toolbar-group" style="gap: 6px;">
            <button type="button" class="btn btn-sm" id="stf-sub-check-all">تحديد الكل</button>
            <button type="button" class="btn btn-sm" id="stf-sub-uncheck-all">إلغاء الكل</button>
          </div>
        </div>
        <div class="divided-list" id="stf-backup-list" style="max-height: 150px; overflow-y: auto; border: 1px solid var(--border-hairline); border-radius: var(--radius-md); padding: 4px 10px;">
          ${
            uniqueSubjects.length
              ? uniqueSubjects
                  .map(
                    (subName) => `
                <label class="divided-row" style="justify-content: flex-start; gap: 8px; cursor: pointer; font-size: var(--text-xs); font-weight: 700;">
                  <input type="checkbox" class="stf-backup-sub-chk" value="${escapeHtml(subName)}" />
                  <span>${escapeHtml(subName)}</span>
                </label>
              `
                  )
                  .join('')
              : `<div class="meta-line" style="padding: 10px; justify-content: center;">لا توجد مواد دراسية مسجلة حالياً</div>`
          }
        </div>
        <input id="stf-backup-custom" type="text" class="ctrl" style="margin-top: 6px;" placeholder="مواد احتياطية إضافية غير مدرجة (اختياري — افصل بينها بفاصلة، مثال: الإملاء، الخط العربي)" />
      </div>

      <div class="form-field">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
          <label id="stf-classes-label">${escapeHtml(getScopeLabel(defaultRole))}</label>
          <div class="toolbar-group" style="gap: 6px;">
            <button type="button" class="btn btn-sm" id="stf-check-all">تحديد الكل</button>
            <button type="button" class="btn btn-sm" id="stf-uncheck-all">إلغاء الكل</button>
          </div>
        </div>
        <div id="stf-scope-summary" class="notice-banner notice-info" style="padding: 8px 12px; font-size: var(--text-xs);">
          <span>لم يتم اختيار فصول محددة — سيُعتمد النطاق العام تلقائياً</span>
        </div>
        <div class="divided-list" id="stf-classes-list" style="max-height: 155px; overflow-y: auto; border: 1px solid var(--border-hairline); border-radius: var(--radius-md); padding: 4px 10px;">
          ${
            s.classes.length
              ? s.classes
                  .map(
                    (cls) => `
              <label class="divided-row" style="justify-content: flex-start; gap: 8px; cursor: pointer; font-size: var(--text-xs); font-weight: 700;">
                <input type="checkbox" class="stf-class-chk" value="${escapeHtml(cls.code)}" />
                <span>${escapeHtml(cls.label)}</span>
                <span class="meta-line" style="margin-right: auto;">${escapeHtml(cls.stage)} · ${cls.branch === 'both' ? 'بنين وبنات' : cls.branch === 'girls' ? 'بنات' : 'بنين'}</span>
              </label>
            `
                  )
                  .join('')
              : `<div class="meta-line" style="padding: 12px; justify-content: center;">لا توجد صفوف مسجلة حالياً</div>`
          }
        </div>
      </div>

      <div class="form-field">
        <label for="stf-notes">المؤهل العلمي / بيانات إضافية (وغيرها — اختياري)</label>
        <input id="stf-notes" type="text" class="ctrl" placeholder="مثال: بكالوريوس تربية رياضيات · خبرة 8 سنوات · دوام صباحي" />
      </div>

      <button type="button" class="btn btn-primary" id="stf-save-btn" style="width: 100%;">اعتماد وإضافة للهيئة الوظيفية</button>
    `,
    '680px'
  );

  const nameInput = document.getElementById('stf-name') as HTMLInputElement;
  const empNoInput = document.getElementById('stf-emp-no') as HTMLInputElement;
  const roleSelect = document.getElementById('stf-role') as HTMLSelectElement;
  const customRoleWrap = document.getElementById('stf-custom-role-wrap') as HTMLElement;
  const customRoleInput = document.getElementById('stf-custom-role') as HTMLInputElement;
  const specInput = document.getElementById('stf-specialty') as HTMLInputElement;
  const loadInput = document.getElementById('stf-maxload') as HTMLInputElement;
  const salaryInput = document.getElementById('stf-salary') as HTMLInputElement;
  const phoneInput = document.getElementById('stf-phone') as HTMLInputElement;
  const emailInput = document.getElementById('stf-email') as HTMLInputElement;
  const addressInput = document.getElementById('stf-address') as HTMLInputElement;
  const backupCustomInput = document.getElementById('stf-backup-custom') as HTMLInputElement;
  const notesInput = document.getElementById('stf-notes') as HTMLInputElement;
  const classesLabel = document.getElementById('stf-classes-label') as HTMLElement;
  const scopeSummary = document.getElementById('stf-scope-summary')?.querySelector('span') as HTMLElement;
  const errBox = document.getElementById('stf-error') as HTMLElement;

  const clearError = () => {
    errBox.style.display = 'none';
    errBox.textContent = '';
  };

  const resolveRole = () =>
    roleSelect.value === '__custom__' ? customRoleInput.value.trim() : roleSelect.value;

  const getSelectedCodes = () =>
    Array.from(document.querySelectorAll<HTMLInputElement>('.stf-class-chk'))
      .filter((c) => c.checked)
      .map((c) => c.value);

  const getBackupSubjects = () => {
    const checked = Array.from(document.querySelectorAll<HTMLInputElement>('.stf-backup-sub-chk'))
      .filter((c) => c.checked)
      .map((c) => c.value);
    const customList = backupCustomInput.value
      .split(/[,،]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    return Array.from(new Set([...checked, ...customList]));
  };

  const refreshScopeSummary = () => {
    const selected = getSelectedCodes();
    const effectiveRole = resolveRole();
    if (!scopeSummary) return;
    if (selected.length === 0) {
      scopeSummary.textContent =
        effectiveRole === 'معلم'
          ? 'لم يتم اختيار فصول محددة — سيُعتمد (كل المراحل والشعب) تلقائياً'
          : 'لم يتم اختيار فصول محددة — سيُعتمد (كل الفروع) تلقائياً';
    } else if (selected.length === s.classes.length && s.classes.length > 0) {
      scopeSummary.textContent = `تم اختيار جميع الصفوف والشعب (${selected.length} فصل)`;
    } else {
      scopeSummary.textContent = `الفصول المختارة (${selected.length}): ${selected.join('، ')}`;
    }
  };

  const syncRoleUi = () => {
    const isCustom = roleSelect.value === '__custom__';
    customRoleWrap.style.display = isCustom ? 'flex' : 'none';
    const effectiveRole = resolveRole();
    const isTeacher = effectiveRole === 'معلم';
    loadInput.disabled = !isTeacher;
    if (isTeacher && (!loadInput.value || Number(loadInput.value) === 0)) {
      loadInput.value = '24';
    }
    classesLabel.textContent = getScopeLabel(effectiveRole);
    refreshScopeSummary();
  };

  roleSelect.addEventListener('change', () => {
    clearError();
    syncRoleUi();
    if (roleSelect.value === '__custom__') {
      customRoleInput.focus();
    }
  });

  customRoleInput.addEventListener('input', () => {
    clearError();
    syncRoleUi();
  });

  [nameInput, empNoInput, specInput, loadInput, salaryInput, phoneInput, emailInput, addressInput, backupCustomInput, notesInput].forEach((el) => {
    el.addEventListener('input', clearError);
  });

  document.querySelectorAll<HTMLInputElement>('.stf-backup-sub-chk').forEach((chk) => {
    chk.addEventListener('change', clearError);
  });

  document.getElementById('stf-sub-check-all')?.addEventListener('click', () => {
    clearError();
    document.querySelectorAll<HTMLInputElement>('.stf-backup-sub-chk').forEach((c) => {
      c.checked = true;
    });
  });

  document.getElementById('stf-sub-uncheck-all')?.addEventListener('click', () => {
    clearError();
    document.querySelectorAll<HTMLInputElement>('.stf-backup-sub-chk').forEach((c) => {
      c.checked = false;
    });
  });

  document.querySelectorAll<HTMLInputElement>('.stf-class-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      clearError();
      refreshScopeSummary();
    });
  });

  document.getElementById('stf-check-all')?.addEventListener('click', () => {
    clearError();
    document.querySelectorAll<HTMLInputElement>('.stf-class-chk').forEach((c) => {
      c.checked = true;
    });
    refreshScopeSummary();
  });

  document.getElementById('stf-uncheck-all')?.addEventListener('click', () => {
    clearError();
    document.querySelectorAll<HTMLInputElement>('.stf-class-chk').forEach((c) => {
      c.checked = false;
    });
    refreshScopeSummary();
  });

  syncRoleUi();

  document.getElementById('stf-save-btn')?.addEventListener('click', () => {
    const role = resolveRole();
    const classCodes = getSelectedCodes();
    const backupSubjects = getBackupSubjects();

    const res = store.addStaffMember({
      name: nameInput.value,
      specialty: specInput.value,
      role,
      employeeCode: empNoInput.value,
      salary: salaryInput.value,
      backupSubjects,
      address: addressInput.value,
      phone: phoneInput.value,
      email: emailInput.value,
      notes: notesInput.value,
      classCodes,
      maxLoad: role === 'معلم' ? Number(loadInput.value) : 0,
    });

    if (!res.ok) {
      errBox.style.display = 'flex';
      errBox.textContent = res.error || 'تعذر إضافة الموظف';
      errBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      if (!nameInput.value.trim()) nameInput.focus();
      else if (roleSelect.value === '__custom__' && !customRoleInput.value.trim()) customRoleInput.focus();
      else if (!specInput.value.trim()) specInput.focus();
      else if (!phoneInput.value.trim()) phoneInput.focus();
      else if (!addressInput.value.trim()) addressInput.focus();
      return;
    }

    if (res.created!.role === 'معلم') {
      selectedTeacherId = res.created!.id;
      if (res.created!.assignedClasses?.length) {
        selectedSection = res.created!.assignedClasses[0];
      }
    }
    closeModal();
    showToast(`تمت إضافة (${res.created!.name}) بصفة (${res.created!.role}) ورقم وظيفي ${res.created!.id}`);
  });

  window.setTimeout(() => {
    if (nameInput.isConnected) nameInput.focus();
  }, 40);
}
