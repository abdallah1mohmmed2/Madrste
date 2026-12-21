import { partitionStaffMembers } from '../core/entitySeparation';
import { icon } from '../core/icons';
import {
  CURRENCY_SYMBOLS,
  GRADEBOOK_SCHEMAS,
  buildDailyBellSchedule,
  calcAccountSummary,
  calcAttendanceStats,
  collectMergedAttendanceForMonth,
  escapeHtml,
  getSchoolMonthHolidayDays,
} from '../core/logic';
import { showToast } from '../core/shell';
import { ROLE_META, store } from '../core/store';
import type { RouteId, UserRole } from '../core/types';

export function renderDashboardView(container: HTMLElement) {
  const s = store.state;
  const scopeStudents = s.students.filter((st) => {
    if (s.scope === 'boys') return st.branch === 'boys';
    if (s.scope === 'girls') return st.branch === 'girls';
    if (s.scope === 'high') return st.grade.includes('ث');
    return true;
  });

  // Compute live Attendance KPI from shared attendance store
  const activeStudents = scopeStudents.filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد');
  let presentToday = 0;
  let absentToday = 0;
  let excusedToday = 0;
  const criticalAbsenceStudents: Array<{ id: string; name: string; grade: string; phone: string; streak: number }> = [];

  const holidayDays = getSchoolMonthHolidayDays(s.schoolCalendar, s.selectedAttendanceDate);

  for (const st of activeStudents) {
    const rec = collectMergedAttendanceForMonth(
      st.id,
      s.attendance[st.id]?.records,
      s.datedAttendance,
      s.selectedAttendanceDate
    );
    const todayCode = store.getStudentAttendanceForDate(st.id, s.selectedAttendanceDate);
    if (todayCode === 'A') absentToday++;
    else if (todayCode === 'E') excusedToday++;
    else presentToday++;

    const stats = calcAttendanceStats(st, rec, undefined, undefined, holidayDays);
    if (stats.maxConsecA >= 3) {
      criticalAbsenceStudents.push({
        id: st.id,
        name: st.name,
        grade: st.grade,
        phone: st.guardianPhone,
        streak: stats.maxConsecA,
      });
    }
  }

  const totalActive = activeStudents.length || 1;
  const attPct = ((presentToday / totalActive) * 100).toFixed(1);

  // Compute live Finance KPI (YER default for summary)
  const cur = s.selectedCurrency;
  const sym = CURRENCY_SYMBOLS[cur];
  let totalAlayh = 0;
  let totalLahu = 0;
  let totalCollected = 0;
  for (const acc of s.financeAccounts) {
    if (acc.currency !== cur) continue;
    const sum = calcAccountSummary(acc.entries);
    if (sum.dir === 'alayh') totalAlayh += sum.absBal;
    if (sum.dir === 'lahu') totalLahu += sum.absBal;
    totalCollected += sum.paid;
  }

  // Compute Gradebook completion %
  const cols = store.getSubjectSchema(s.gradebookSchemaKey).cols;
  let totalGbCells = 0;
  let filledGbCells = 0;
  for (const row of s.gradebookRows) {
    const map = row.scores[s.gradebookSchemaKey] || {};
    for (const c of cols) {
      totalGbCells++;
      if (map[c.key] !== '' && map[c.key] !== undefined) filledGbCells++;
    }
  }
  const gbCompletion = totalGbCells ? Math.round((filledGbCells / totalGbCells) * 100) : 100;

  const visibleApprovals = s.pendingApprovals.filter((p) => p.roles.includes(s.currentRole));
  const vacantRooms = s.liveRooms.filter((r) => r.vacant).length;
  const staffPart = partitionStaffMembers(s.staff, s.assignments, s.timetable);

  const roleInfo = ROLE_META[s.currentRole];

  const quickActions: Array<{ label: string; route: RouteId; iconName: Parameters<typeof icon>[0] }> = [
    { label: 'سجل الطلاب والصفوف', route: 'students', iconName: 'students' },
    { label: 'حضور وغياب الطلاب', route: 'attendance', iconName: 'attendance' },
    { label: 'دليل المدرسين والكادر', route: 'staff', iconName: 'staff' },
    { label: 'حضور وأداء المدرسين', route: 'staffAttendance', iconName: 'attendance' },
    { label: 'الجدول الأسبوعي للمدرسين', route: 'staffTimetable', iconName: 'timetable' },
    { label: 'التدقيق والأمن (GRC)', route: 'audit', iconName: 'audit' },
  ];

  const bellItems = buildDailyBellSchedule(s.periodConfig);
  const period3 = bellItems.find((b) => b.kind === 'period' && b.periodNumber === 3) || bellItems[0];
  const breakItem = bellItems.find((b) => b.kind === 'break');
  const isDateSubmitted =
    Boolean(s.submittedAttendanceDates[s.selectedAttendanceDate]) ||
    (s.selectedAttendanceDate === '2026-12-16' && s.rollCallSubmitted);

  container.innerHTML = `
    <!-- Context Bar (Role, Term, Scope, Offline Sync) -->
    <section class="surface-card" style="padding: 14px 18px;">
      <div class="toolbar">
        <div>
          <strong style="font-size: var(--text-base);">${escapeHtml(roleInfo.name)}</strong>
          <div class="meta-line">
            <span>${escapeHtml(roleInfo.label)}</span>
            <span class="meta-sep">·</span>
            <span>السجل النشط: ${activeStudents.length} طالب</span>
            <span class="meta-sep">·</span>
            <span>${isDateSubmitted ? `تم اعتماد تحضير (${s.selectedAttendanceDate})` : `تحضير (${s.selectedAttendanceDate}) بانتظار الاعتماد`}</span>
          </div>
        </div>

        <div class="toolbar-group">
          <select id="dash-role-select" class="ctrl" aria-label="تبديل الدور">
            <option value="principal" ${s.currentRole === 'principal' ? 'selected' : ''}>الدور: المدير العام</option>
            <option value="supervisor" ${s.currentRole === 'supervisor' ? 'selected' : ''}>الدور: المشرف الأكاديمي</option>
            <option value="accountant" ${s.currentRole === 'accountant' ? 'selected' : ''}>الدور: المحاسب المالي</option>
            <option value="teacher" ${s.currentRole === 'teacher' ? 'selected' : ''}>الدور: المعلم</option>
          </select>

          <select id="dash-scope-select" class="ctrl" aria-label="تحديد النطاق">
            <option value="all" ${s.scope === 'all' ? 'selected' : ''}>النطاق: كل الفروع</option>
            <option value="boys" ${s.scope === 'boys' ? 'selected' : ''}>فرع البنين</option>
            <option value="girls" ${s.scope === 'girls' ? 'selected' : ''}>فرع البنات</option>
            <option value="high" ${s.scope === 'high' ? 'selected' : ''}>المرحلة الثانوية</option>
          </select>

          <button type="button" class="btn ${s.isOffline ? 'btn-warning' : ''}" id="dash-sync-btn">
            ${icon('wifi', 15)}
            <span>${s.isOffline ? `دون اتصال (${s.offlineQueueCount} معلقة)` : 'متصل · مزامنة فورية'}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- Separated Student Summary Block -->
    <section class="surface-card" style="padding: 16px 18px;">
      <div class="section-head" style="margin-bottom: 12px;">
        <div>
          <h2 class="section-title">${icon('students', 17)} ملخص شؤون الطلاب</h2>
          <div class="meta-line"><span>بيانات الطلاب والحضور والدرجات والذمم المالية بمعزل عن الكادر التعليمي</span></div>
        </div>
        <button type="button" class="btn btn-sm btn-primary" data-nav="students">فتح سجل الطلاب</button>
      </div>
      <div class="bento-kpi">
        <div class="kpi-card interactive" data-nav="students" role="button" tabindex="0">
          <div class="kpi-head">
            <span>الطلاب المقيدون النشطون</span>
            <span class="status-text status-info">طلاب</span>
          </div>
          <div class="kpi-value tabular-nums">${activeStudents.length} طالب</div>
          <div class="kpi-meta">
            <span class="status-muted">إجمالي النطاق: ${scopeStudents.length}</span>
          </div>
        </div>

        <div class="kpi-card interactive" data-nav="attendance" role="button" tabindex="0">
          <div class="kpi-head">
            <span>نسبة حضور الطلاب اليوم</span>
            <span class="status-text status-success">${icon('check', 14)} مباشر</span>
          </div>
          <div class="kpi-value tabular-nums">${attPct}%</div>
          <div class="kpi-meta">
            <span class="status-success">حاضر: ${presentToday}</span>
            <span class="status-danger">غائب: ${absentToday} (${excusedToday} بعذر)</span>
          </div>
        </div>

        <div class="kpi-card interactive" data-nav="gradebook" role="button" tabindex="0">
          <div class="kpi-head">
            <span>اكتمال رصد درجات الطلاب</span>
            <span class="status-text ${gbCompletion === 100 ? 'status-success' : 'status-warning'}">${gbCompletion === 100 ? 'مكتمل' : 'قيد الرصد'}</span>
          </div>
          <div class="kpi-value tabular-nums">${gbCompletion}%</div>
          <div class="progress-track"><div class="progress-fill" style="width: ${gbCompletion}%;"></div></div>
        </div>

        <div class="kpi-card interactive" data-nav="finance" role="button" tabindex="0">
          <div class="kpi-head">
            <span>رسوم وذمم الطلاب (${escapeHtml(cur)})</span>
            <span class="status-text status-info">له / عليه</span>
          </div>
          <div class="kpi-value tabular-nums">${totalCollected.toLocaleString()} ${escapeHtml(sym)}</div>
          <div class="kpi-meta">
            <span class="status-success">له: ${totalLahu.toLocaleString()}</span>
            <span class="status-danger">عليه: ${totalAlayh.toLocaleString()}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- Separated Teachers & Staff Summary Block -->
    <section class="surface-card" style="padding: 16px 18px;">
      <div class="section-head" style="margin-bottom: 12px;">
        <div>
          <h2 class="section-title">${icon('staff', 17)} ملخص شؤون المدرسين والكادر</h2>
          <div class="meta-line"><span>بيانات المعلمين والموظفين والأنصبة والحصص الجارية مستقلة عن بيانات الطلاب</span></div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" data-nav="staffAttendance">حضور وأداء المدرسين</button>
          <button type="button" class="btn btn-sm" data-nav="staffTimetable">الجدول الأسبوعي</button>
          <button type="button" class="btn btn-sm btn-primary" data-nav="staff">دليل المدرسين والكادر</button>
        </div>
      </div>
      <div class="bento-kpi">
        <div class="kpi-card interactive" data-nav="staff" role="button" tabindex="0">
          <div class="kpi-head">
            <span>المعلمون والمدرسون</span>
            <span class="status-text status-info">كادر تعليمي</span>
          </div>
          <div class="kpi-value tabular-nums">${staffPart.teachers.length} مدرس</div>
          <div class="kpi-meta">
            <span class="status-muted">النصاب المسند: ${staffPart.teachersTotalLoad} / ${staffPart.teachersTotalMaxLoad}</span>
          </div>
        </div>

        <div class="kpi-card interactive" data-nav="staff" role="button" tabindex="0">
          <div class="kpi-head">
            <span>الإداريون والمساندون</span>
            <span class="status-text status-purple">إداري / خدمات</span>
          </div>
          <div class="kpi-value tabular-nums">${staffPart.adminAndSupport.length} موظف</div>
          <div class="kpi-meta">
            <span class="status-muted">مستقلون عن الجداول الصفية</span>
          </div>
        </div>

        <div class="kpi-card interactive" data-nav="staffAttendance" role="button" tabindex="0">
          <div class="kpi-head">
            <span>الحالة الوظيفية للكادر</span>
            <span class="status-text ${staffPart.suspendedOrEndedCount ? 'status-warning' : 'status-success'}">HR</span>
          </div>
          <div class="kpi-value tabular-nums">${staffPart.activeCount} / ${s.staff.length} نشط</div>
          <div class="kpi-meta">
            <span class="status-warning">مجاز: ${staffPart.onLeaveCount}</span>
            <span class="${staffPart.suspendedOrEndedCount ? 'status-danger' : 'status-muted'}">موقوف/منتهي: ${staffPart.suspendedOrEndedCount}</span>
          </div>
        </div>

        <div class="kpi-card interactive" data-nav="staffTimetable" role="button" tabindex="0">
          <div class="kpi-head">
            <span>الحصص الجارية (الحصة 3)</span>
            <span class="status-text ${vacantRooms ? 'status-warning' : 'status-success'}">${vacantRooms ? `${vacantRooms} انتظار` : 'مغطى بالكامل'}</span>
          </div>
          <div class="kpi-value tabular-nums">${s.liveRooms.length - vacantRooms} / ${s.liveRooms.length} فصل</div>
          <div class="kpi-meta">
            <span class="status-muted">التدقيق الجنائي: ${s.forensicLogs.length}</span>
            <span class="${vacantRooms ? 'status-danger' : 'status-success'}">انتظار: ${vacantRooms}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- Actionable Exceptions & Approvals (Bento 3 Columns) -->
    <section class="surface-card">
      <div class="section-head">
        <div>
          <h2 class="section-title">التنبيهات والقرارات العاجلة</h2>
          <div class="meta-line">
            <span>مرتبطة لحظياً بسجل الحضور، الدرجات، والذمم</span>
          </div>
        </div>
        <span class="status-text status-danger">${icon('alert', 15)} ${criticalAbsenceStudents.length + visibleApprovals.length + s.teacherRequests.filter((r) => r.status === 'pending').length} بنود للمعالجة</span>
      </div>

      <div class="bento-3col">
        <!-- Column 1: Critical Absences -->
        <div class="divided-list">
          <div class="meta-line" style="padding-bottom: 8px; font-weight: 700; color: var(--text-primary);">غياب حرج (3+ أيام متصلة)</div>
          ${
            criticalAbsenceStudents.length
              ? criticalAbsenceStudents
                  .map(
                    (st) => `
                  <div class="divided-row">
                    <div>
                      <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
                      <div class="meta-line">
                        <span>${escapeHtml(st.grade)}</span><span class="meta-sep">·</span>
                        <span class="status-danger">${st.streak} أيام متصلة</span>
                      </div>
                    </div>
                    <button type="button" class="btn btn-sm btn-primary" data-resolve-absence="${st.id}">فتح الحضور</button>
                  </div>
                `
                  )
                  .join('')
              : `<div class="notice-banner notice-success">لا توجد حالات غياب متصلة حرجة حالياً</div>`
          }
        </div>

        <!-- Column 2: Pending Approvals -->
        <div class="divided-list">
          <div class="meta-line" style="padding-bottom: 8px; font-weight: 700; color: var(--text-primary);">معاملات تنتظر الاعتماد</div>
          ${
            visibleApprovals.length
              ? visibleApprovals
                  .map(
                    (ap) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(ap.title)}</strong>
                      <div class="meta-line">
                        <span>${escapeHtml(ap.category)}</span><span class="meta-sep">·</span>
                        <span>${escapeHtml(ap.sub)}</span>
                      </div>
                    </div>
                    <div class="toolbar-group">
                      <button type="button" class="btn btn-sm btn-success" data-approve-id="${ap.id}">اعتماد</button>
                      <button type="button" class="btn btn-sm btn-danger" data-reject-id="${ap.id}">رفض</button>
                    </div>
                  </div>
                `
                  )
                  .join('')
              : `<div class="notice-banner notice-success">تمت معالجة كافة المعاملات المعلقة</div>`
          }
          ${
            (s.currentRole === 'principal' || s.currentRole === 'supervisor') &&
            s.teacherRequests.some((r) => r.status === 'pending')
              ? `
                <div class="meta-line" style="padding: 10px 0 4px; font-weight: 700; color: var(--text-primary); border-top: 1px solid var(--border-hairline); margin-top: 6px;">
                  طلبات وإشعارات المعلمين (${s.teacherRequests.filter((r) => r.status === 'pending').length})
                </div>
                ${s.teacherRequests
                  .filter((r) => r.status === 'pending')
                  .slice(0, 4)
                  .map(
                    (req) => `
                      <div class="divided-row">
                        <div>
                          <strong>${escapeHtml(req.title)}</strong>
                          <div class="meta-line">
                            <span>${escapeHtml(req.teacherName)}</span>
                            <span class="meta-sep">·</span>
                            <span>${escapeHtml(req.targetDate || req.createdAt)}</span>
                          </div>
                        </div>
                        <div class="toolbar-group">
                          <button type="button" class="btn btn-sm btn-success" data-trq-approve="${escapeHtml(req.id)}">اعتماد</button>
                          <button type="button" class="btn btn-sm btn-danger" data-trq-reject="${escapeHtml(req.id)}">رفض</button>
                        </div>
                      </div>
                    `
                  )
                  .join('')}
              `
              : ''
          }
        </div>

        <!-- Column 3: Gradebook & Roll Call Deadlines -->
        <div class="divided-list">
          <div class="meta-line" style="padding-bottom: 8px; font-weight: 700; color: var(--text-primary);">المواعيد والإغلاق</div>
          <div class="divided-row">
            <div style="width: 100%;">
              <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                <strong>رصد درجات الشهر الثاني</strong>
                <span class="tabular-nums status-warning">${gbCompletion}%</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width: ${gbCompletion}%;"></div></div>
            </div>
          </div>
          <div class="divided-row">
            <div>
              <strong>إقرار الحضور اليومي (${escapeHtml(s.selectedAttendanceDate)})</strong>
              <div class="meta-line"><span>${isDateSubmitted ? 'مُعتمد ومرسل للإدارة' : 'بانتظار اعتماد مشرف الدور'}</span></div>
            </div>
            <button type="button" class="btn btn-sm" data-nav="attendance">مراجعة</button>
          </div>
        </div>
      </div>
    </section>

    <!-- Bottom Bento Split: Live Classrooms + Quick Actions & Mini Audit Trail -->
    <section class="bento-2col">
      <div class="surface-card">
        <div class="section-head">
          <div>
            <h2 class="section-title">خريطة الحصص الجارية الآن</h2>
            <div class="meta-line">
              <span>${period3 ? `${escapeHtml(period3.label)} (${escapeHtml(period3.startTime)} - ${escapeHtml(period3.endTime)})` : 'الحصة الثالثة'}</span>
              <span class="meta-sep">·</span>
              <span>${breakItem ? `الفسحة (${escapeHtml(breakItem.startTime)} - ${escapeHtml(breakItem.endTime)})` : `مدة الحصة: ${s.periodConfig.defaultDurationMin} د`}</span>
            </div>
          </div>
          <span class="status-text status-info">مباشر</span>
        </div>

        <div class="seating-grid">
          ${s.liveRooms
            .map((room, idx) => {
              const matchedStaff = s.staff.find(
                (u) => room.teacher.includes(u.name) || u.name.includes(room.teacher.replace('المعلم غائب (', '').replace(')', '').trim())
              );
              return `
            <div class="desk-tile" style="${room.vacant ? 'background: var(--danger-soft); border-color: rgba(220,38,38,0.25);' : ''}">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <strong>فصل ${escapeHtml(room.name)}</strong>
                <span class="status-text ${room.vacant ? 'status-danger' : 'status-success'}">${room.vacant ? 'انتظار' : 'منتظم'}</span>
              </div>
              <div class="meta-line"><span>${escapeHtml(room.subject)}</span></div>
              <div class="meta-line">
                ${
                  matchedStaff
                    ? `<button type="button" class="student-link-btn" style="font-size: var(--text-xs);" data-open-staff="${escapeHtml(matchedStaff.id)}">${escapeHtml(room.teacher)}</button>`
                    : `<span>${escapeHtml(room.teacher)}</span>`
                }
              </div>
              ${
                room.vacant
                  ? `<button type="button" class="btn btn-sm btn-danger" data-assign-room="${idx}" style="margin-top: 6px;">تكليف احتياط</button>`
                  : ''
              }
            </div>
          `;
            })
            .join('')}
        </div>
      </div>

      <div class="surface-card">
        <div class="section-head">
          <h2 class="section-title">وصول سريع وسجل الرقابة</h2>
          <button type="button" class="btn btn-sm" data-nav="audit">السجل الكامل</button>
        </div>

        <div class="bento-equal-2" style="gap: 8px;">
          ${quickActions
            .map(
              (qa) => `
            <button type="button" class="btn" data-nav="${qa.route}" style="justify-content: flex-start;">
              ${icon(qa.iconName, 16)}
              <span>${escapeHtml(qa.label)}</span>
            </button>
          `
            )
            .join('')}
        </div>

        <div class="divided-list" style="margin-top: 6px;">
          <div class="meta-line" style="padding-bottom: 6px; font-weight: 700; color: var(--text-primary);">أحدث قيود التدقيق الجنائي</div>
          ${s.forensicLogs
            .slice(0, 4)
            .map(
              (log) => `
            <div class="divided-row">
              <div>
                <div style="font-size: var(--text-xs); font-weight: 700;">${escapeHtml(log.action)}</div>
                <div class="meta-line">
                  <span>${escapeHtml(log.target)}</span>
                  <span class="meta-sep">·</span>
                  <span>${escapeHtml(log.deviceTime)}</span>
                </div>
              </div>
              <span class="status-text ${log.sensitive ? 'status-danger' : 'status-success'}">${log.sensitive ? 'حساس' : 'قياسي'}</span>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </section>
  `;

  // Wire listeners
  document.getElementById('dash-role-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value as UserRole;
    store.update((draft) => {
      draft.currentRole = val;
    });
    showToast(`تم التبديل إلى صلاحية: ${ROLE_META[val].label}`);
  });

  document.getElementById('dash-scope-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value as typeof s.scope;
    store.update((draft) => {
      draft.scope = val;
    });
  });

  document.getElementById('dash-sync-btn')?.addEventListener('click', () => {
    const wasOffline = store.state.isOffline;
    const pending = store.state.offlineQueueCount;
    store.update((draft) => {
      draft.isOffline = !wasOffline;
      if (wasOffline) draft.offlineQueueCount = 0;
    });
    showToast(wasOffline ? `تمت مزامنة ${pending} عمليات مع السيرفر` : 'تم تفعيل العمل دون اتصال (حفظ محلي)');
  });

  container.querySelectorAll<HTMLElement>('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = el.dataset.nav as RouteId;
      store.navigate(target);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-resolve-absence]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.navigate('attendance');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-approve-id], [data-reject-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const isApprove = Boolean(btn.dataset.approveId);
      const id = Number(btn.dataset.approveId || btn.dataset.rejectId);
      const item = store.state.pendingApprovals.find((p) => p.id === id);
      if (!item) return;
      store.update((draft) => {
        draft.pendingApprovals = draft.pendingApprovals.filter((p) => p.id !== id);
        store.addAudit(
          false,
          isApprove ? 'اعتماد معاملة معلقة' : 'رفض معاملة معلقة',
          item.title,
          'معلقة',
          isApprove ? 'معتمدة' : 'مرفوضة',
          'إجراء من مركز القيادة'
        );
      });
      showToast(`تم ${isApprove ? 'اعتماد' : 'رفض'} المعاملة وتوثيقها في التدقيق`);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-trq-approve], [data-trq-reject]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const isApprove = Boolean(btn.dataset.trqApprove);
      const id = btn.dataset.trqApprove || btn.dataset.trqReject || '';
      if (!id) return;
      store.resolveTeacherRequest(
        id,
        isApprove ? 'approved' : 'rejected',
        isApprove ? 'تمت الموافقة من لوحة الإدارة' : 'يرجى التنسيق مع الوكيل / الإدارة',
        store.state.currentRole === 'principal' ? 'المدير العام' : 'المشرف الأكاديمي'
      );
      showToast(isApprove ? 'تم اعتماد طلب المعلم وإشعاره' : 'تم رفض طلب المعلم وإشعاره');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-assign-room]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.assignRoom);
      const roomName = store.state.liveRooms[idx]?.name || '';
      store.update((draft) => {
        const room = draft.liveRooms[idx];
        if (!room) return;
        room.vacant = false;
        room.subject = 'حصة انتظار (مغطاة)';
        room.teacher = 'الاحتياط: أ. طارق السبيعي';
        store.addAudit(false, 'تكليف معلم احتياط', `فصل ${room.name}`, 'فراغ/انتظار', 'أ. طارق السبيعي', 'تغطية حصة جارية');
      });
      showToast(`تم تكليف معلم احتياط لفصل ${roomName}`);
    });
  });
}
