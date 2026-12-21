import { icon } from '../core/icons';
import { ARABIC_WEEKDAYS, buildDailyBellSchedule, escapeHtml, getWorkDaysFromCalendar } from '../core/logic';
import { printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import {
  buildStaffAttendanceAndLeaves,
  buildStaffEvaluationSummary,
  buildStaffFinanceSummary,
  buildStaffScheduleSummary,
  checkStaffClearanceReadiness,
  getStaffStatusBadge,
} from '../core/staffProfileLogic';
import { store } from '../core/store';
import type {
  StaffCustodyItem,
  StaffDocumentItem,
  StaffEvalItem,
  StaffFinancialLedgerItem,
  StaffLeaveRequest,
  StaffMember,
  StaffPayrollSlip,
} from '../core/types';

type StaffTabId = 'personal' | 'schedule' | 'attendance' | 'finance' | 'evaluation' | 'archive';

let activeTab: StaffTabId = 'personal';
let lastViewedStaffId: string | null = null;
let attMonthFilter = 'all';

function getStaffInitials(name: string): string {
  const cleaned = name
    .replace(/^أ\.\s*/u, '')
    .replace(/^د\.\s*/u, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'م';
  if (parts.length === 1) return parts[0].slice(0, 2);
  const firstChar = parts[0][0] || '';
  const lastPart = parts[parts.length - 1];
  const lastChar = lastPart.startsWith('ال') && lastPart.length > 2 ? lastPart[2] : lastPart[0] || '';
  return `${firstChar} ${lastChar}`.trim();
}

function downloadTextDoc(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderStaffProfileView(container: HTMLElement) {
  const s = store.state;
  const member =
    (s.activeStaffProfileId && s.staff.find((x) => x.id === s.activeStaffProfileId)) ||
    s.staff[0];

  if (!member) {
    container.innerHTML = `
      <section class="surface-card">
        <div class="section-head">
          <h2 class="section-title">ملف الموظف الشامل</h2>
          <button type="button" class="btn btn-sm btn-primary" id="s360-back-empty">العودة لسجل الكادر</button>
        </div>
        <div class="notice-banner notice-warning">لا توجد بيانات موظفين لعرضها حالياً.</div>
      </section>
    `;
    document.getElementById('s360-back-empty')?.addEventListener('click', () => store.navigate('staff'));
    return;
  }

  const evalRec = s.teacherEvals.find((e) => e.teacherId === member.id);
  const scheduleSum = buildStaffScheduleSummary({
    member,
    assignments: s.assignments,
    timetable: s.timetable,
    dailyLogs: s.teacherDailyLogs,
    evalRec,
    pastAssignments: s.staffPastAssignments[member.id] || [],
  });

  if (lastViewedStaffId !== member.id) {
    lastViewedStaffId = member.id;
    attMonthFilter = 'all';
    if (!scheduleSum.isTeacher && activeTab === 'schedule') {
      activeTab = 'personal';
    }
  }
  if (!scheduleSum.isTeacher && activeTab === 'schedule') {
    activeTab = 'personal';
  }

  const statusMeta = getStaffStatusBadge(member);
  const attSummary = buildStaffAttendanceAndLeaves({
    staffId: member.id,
    dailyLogs: s.teacherDailyLogs,
    leaveRequests: s.staffLeaveRequests,
    monthFilter: attMonthFilter,
  });
  const finSummary = buildStaffFinanceSummary({
    member,
    ledger: s.staffFinancialLedger,
    slips: s.staffPayrollSlips,
    substituteBonusTotal: scheduleSum.substituteBonusTotal,
  });
  const evalSummary = buildStaffEvaluationSummary({
    member,
    isTeacher: scheduleSum.isTeacher,
    evalRec,
    evalItems: s.staffEvalsHistory,
    assignments: s.assignments,
    students: s.students,
    subjects: s.subjects,
    gradebookRows: s.gradebookRows,
  });

  const memberDocs = s.staffDocuments.filter((d) => d.staffId === member.id);
  const memberCustody = s.staffCustody.filter((c) => c.staffId === member.id);
  const activeCustodyCount = memberCustody.filter((c) => c.status === 'مسلمة للموظف').length;
  const clearanceCheck = checkStaffClearanceReadiness({
    custodyItems: memberCustody,
    financeSummary: finSummary,
    documents: memberDocs,
  });

  const rawTabs: Array<{ id: StaffTabId; label: string }> = [
    { id: 'personal', label: 'الشخصية والوظيفية' },
    ...(scheduleSum.isTeacher ? [{ id: 'schedule' as StaffTabId, label: 'الجدول والنصاب' }] : []),
    { id: 'attendance', label: 'الحضور والإجازات' },
    { id: 'finance', label: 'المالية والرواتب' },
    { id: 'evaluation', label: 'تقييم الأداء' },
    { id: 'archive', label: 'الأرشيف والعُهد' },
  ];
  const tabItems = rawTabs.map((t, idx) => ({ id: t.id, label: `${idx + 1}. ${t.label}` }));

  const finKpiText =
    finSummary.netDirection === 'lahu'
      ? `له ${finSummary.netAbs.toLocaleString('en-US')} ر.ي`
      : finSummary.netDirection === 'alayh'
        ? `عليه ${finSummary.netAbs.toLocaleString('en-US')} ر.ي`
        : 'متوازن (0 ر.ي)';
  const finKpiTone =
    finSummary.netDirection === 'lahu'
      ? 'status-success'
      : finSummary.netDirection === 'alayh'
        ? 'status-danger'
        : 'status-info';

  let tabHtml = '';

  /* ============================================================================
     TAB 1: PERSONAL, QUALIFICATIONS & CONTRACT DATA
     ============================================================================ */
  if (activeTab === 'personal') {
    tabHtml = `
      <section class="bento-equal-2">
        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">البيانات الشخصية والتواصل</h3>
            <button type="button" class="btn btn-sm btn-primary" id="s360-edit-personal-btn">تعديل البيانات</button>
          </div>
          <div class="divided-list">
            <div class="divided-row">
              <span class="meta-line">الاسم الرباعي الكامل</span>
              <strong>${escapeHtml(member.name)}</strong>
            </div>
            <div class="divided-row">
              <span class="meta-line">رقم الهوية / الجواز</span>
              <strong class="tabular-nums">${escapeHtml(member.nationalId || '0101-1990-00100')}</strong>
            </div>
            <div class="divided-row">
              <span class="meta-line">تاريخ الميلاد</span>
              <span class="tabular-nums">${escapeHtml(member.dob || '1990-01-15')}</span>
            </div>
            <div class="divided-row">
              <span class="meta-line">العنوان التفصيلي</span>
              <span>${escapeHtml(member.address || 'ذمار · مديرية عتمة')}</span>
            </div>
            <div class="divided-row">
              <span class="meta-line">أرقام التواصل والطوارئ</span>
              <span class="tabular-nums"><strong>${escapeHtml(member.phone || '777000111')}</strong> · طوارئ: ${escapeHtml(member.emergencyPhone || member.phone || '777000999')}</span>
            </div>
            <div class="divided-row">
              <span class="meta-line">البريد الإلكتروني</span>
              <span>${escapeHtml(member.email || 'staff@alnoor-school.ye')}</span>
            </div>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 16px;">
          <div class="surface-card">
            <div class="section-head">
              <h3 class="section-title">المؤهلات العلمية والخبرة</h3>
              <span class="status-text status-info">${escapeHtml(member.degree || 'بكالوريوس')}</span>
            </div>
            <div class="divided-list">
              <div class="divided-row">
                <span class="meta-line">الدرجة العلمية</span>
                <strong>${escapeHtml(member.degree || 'بكالوريوس تربوي')}</strong>
              </div>
              <div class="divided-row">
                <span class="meta-line">التخصص الدقيق / المهنة</span>
                <strong>${escapeHtml(member.major || member.specialty)}</strong>
              </div>
              <div class="divided-row">
                <span class="meta-line">سنة التخرج والخبرة السابقة</span>
                <span class="tabular-nums">تخرج ${escapeHtml(member.gradYear || '2018')} · <strong>${member.prevExpYears ?? 4} سنوات خبرة سابقة</strong></span>
              </div>
              ${
                scheduleSum.isTeacher && member.backupSubjects?.length
                  ? `
                <div class="divided-row">
                  <span class="meta-line">المواد الاحتياطية المؤهل لتدريسها</span>
                  <strong>${escapeHtml(member.backupSubjects.join('، '))}</strong>
                </div>
              `
                  : ''
              }
            </div>
          </div>

          <div class="surface-card">
            <div class="section-head">
              <h3 class="section-title">بيانات التعاقد والهيكل الإداري</h3>
              <span class="status-text status-success">${escapeHtml(finSummary.contractType)}</span>
            </div>
            <div class="divided-list">
              <div class="divided-row">
                <span class="meta-line">نوع العقد وتاريخ التعيين</span>
                <span class="tabular-nums"><strong>${escapeHtml(finSummary.contractType)}</strong> · منذ ${escapeHtml(member.hireDate || '2024-09-01')}</span>
              </div>
              <div class="divided-row">
                <span class="meta-line">الفرع التابع له ونطاق العمل</span>
                <span><strong>${escapeHtml(member.branchName || 'فرع البنين')}</strong> · ${escapeHtml(member.scope)}</span>
              </div>
              <div class="divided-row">
                <span class="meta-line">المدير المباشر</span>
                <strong>${escapeHtml(member.directManager || 'أ. عبدالله المنصور (المدير العام)')}</strong>
              </div>
              ${
                member.delegation
                  ? `
                <div class="divided-row">
                  <span class="meta-line">التفويض النشط</span>
                  <span class="status-text status-purple">${escapeHtml(member.delegation)}</span>
                </div>
              `
                  : ''
              }
            </div>
          </div>
        </div>
      </section>
    `;
  }

  /* ============================================================================
     TAB 2: TIMETABLE, WORKLOAD & SUBSTITUTES (TEACHERS ONLY)
     ============================================================================ */
  else if (activeTab === 'schedule' && scheduleSum.isTeacher) {
    const workDays = getWorkDaysFromCalendar(s.schoolCalendar);
    const bellPeriods = buildDailyBellSchedule(s.periodConfig).filter((b) => b.kind === 'period');

    tabHtml = `
      <section class="surface-card">
        <div class="section-head">
          <div>
            <h3 class="section-title">عدّاد حصص الاحتياط (التغطية) وآلية احتسابها</h3>
            <div class="meta-line"><span>تُحتسب تلقائياً من جدول الانتظار وسجل المتابعة اليومي</span></div>
          </div>
          <div class="toolbar-group">
            <select id="s360-sub-mode" class="ctrl" style="min-height: 36px; font-size: var(--text-xs);" aria-label="طريقة احتساب الاحتياط">
              <option value="extra_pay" ${scheduleSum.substitutePayMode === 'extra_pay' ? 'selected' : ''}>احتساب كأجر إضافي (${scheduleSum.substituteExtraRate.toLocaleString('en-US')} ر.ي/حصة)</option>
              <option value="within_load" ${scheduleSum.substitutePayMode === 'within_load' ? 'selected' : ''}>احتساب ضمن النصاب الأسبوعي</option>
            </select>
            <button type="button" class="btn btn-sm btn-primary" id="s360-sub-save-btn">حفظ الإعداد</button>
          </div>
        </div>

        <div class="p360-kpi-strip" style="margin-top: 8px;">
          <div class="p360-kpi-chip">
            <span class="meta-line">النصاب المجدول حالياً</span>
            <strong class="tabular-nums">${scheduleSum.scheduledWeeklyHours} / ${scheduleSum.maxLoad} حصة</strong>
          </div>
          <div class="p360-kpi-chip">
            <span class="meta-line">حصص الاحتياط المغطاة</span>
            <strong class="tabular-nums status-info">${scheduleSum.substituteCount} حصص</strong>
          </div>
          <div class="p360-kpi-chip">
            <span class="meta-line">وضع الاحتساب المعتمد</span>
            <strong>${scheduleSum.substitutePayMode === 'extra_pay' ? 'أجر إضافي مستقل' : 'مشمولة ضمن النصاب'}</strong>
          </div>
          <div class="p360-kpi-chip">
            <span class="meta-line">مستحق تغطية الاحتياط</span>
            <strong class="tabular-nums status-success">${scheduleSum.substituteBonusTotal.toLocaleString('en-US')} ر.ي</strong>
          </div>
        </div>
      </section>

      <section class="surface-card">
        <div class="section-head">
          <h3 class="section-title">الجدول الأسبوعي الشخصي للمعلم (الأيام × الحصص)</h3>
          <span class="status-text status-info tabular-nums">${scheduleSum.scheduledSlots.length} حصص موزعة</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>اليوم</th>
                ${bellPeriods.map((p) => `<th>${escapeHtml(p.label)}<div class="meta-line tabular-nums">${escapeHtml(p.startTime)}</div></th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${workDays
                .map(
                  (dayIdx) => `
                <tr>
                  <td><strong>${escapeHtml(ARABIC_WEEKDAYS[dayIdx])}</strong></td>
                  ${bellPeriods
                    .map((p) => {
                      const pNum = p.periodNumber!;
                      const slot = scheduleSum.scheduledSlots.find((x) => x.dayIndex === dayIdx && x.period === pNum);
                      if (!slot) return `<td><span class="meta-line">—</span></td>`;
                      return `
                        <td>
                          <strong>${escapeHtml(slot.subject)}</strong>
                          <div class="meta-line">${escapeHtml(slot.classCode)}${slot.isSubstitute ? ' · احتياط' : ''}</div>
                        </td>
                      `;
                    })
                    .join('')}
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="bento-equal-2">
        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">المواد والفصول المسندة (العام الحالي)</h3>
            <span class="status-text status-success tabular-nums">${scheduleSum.currentAssignments.length} تكليفات</span>
          </div>
          <div class="divided-list">
            ${
              scheduleSum.currentAssignments.length
                ? scheduleSum.currentAssignments
                    .map(
                      (a) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(a.subject)} · فصل ${escapeHtml(a.section)}</strong>
                      <div class="meta-line"><span>${escapeHtml(a.typeLabel)}</span></div>
                    </div>
                    <span class="status-text status-info tabular-nums">${a.hours} حصص/أسبوع</span>
                  </div>
                `
                    )
                    .join('')
                : `<div class="notice-banner notice-info">لا توجد فصول مسندة في الجدول الحالي بعد.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">أرشيف الأعباء في السنوات السابقة</h3>
            <span class="status-text status-muted tabular-nums">${scheduleSum.pastAssignments.length} سجلات</span>
          </div>
          <div class="divided-list">
            ${
              scheduleSum.pastAssignments.length
                ? scheduleSum.pastAssignments
                    .map(
                      (pa) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(pa.subject)} · ${escapeHtml(pa.section)}</strong>
                      <div class="meta-line"><span>${escapeHtml(pa.academicYear)}</span><span class="meta-sep">·</span><span>${escapeHtml(pa.roleLabel)}</span></div>
                    </div>
                    <span class="tabular-nums meta-line">${pa.hours} حصة</span>
                  </div>
                `
                    )
                    .join('')
                : `<div class="meta-line" style="padding: 16px;">لا توجد تكليفات سنوات سابقة مسجلة في الأرشيف</div>`
            }
          </div>
        </div>
      </section>
    `;
  }

  /* ============================================================================
     TAB 3: ATTENDANCE, TARDINESS & LEAVE BALANCES
     ============================================================================ */
  else if (activeTab === 'attendance') {
    const months = [
      { v: 'all', l: 'كل الأشهر' },
      { v: '12', l: 'ديسمبر (12)' },
      { v: '11', l: 'نوفمبر (11)' },
      { v: '10', l: 'أكتوبر (10)' },
    ];

    tabHtml = `
      <section class="surface-card">
        <div class="section-head">
          <div>
            <h3 class="section-title">ملخص الحضور والانصراف والتأخير (الشهري والسنوي)</h3>
            <div class="meta-line"><span>التزام الشهر: <strong class="tabular-nums">${attSummary.commitmentPct}%</strong></span></div>
          </div>
          <div class="toolbar-group">
            <select id="s360-att-month" class="ctrl" style="min-height: 36px; font-size: var(--text-xs);" aria-label="تصفية حسب الشهر">
              ${months.map((m) => `<option value="${m.v}" ${attMonthFilter === m.v ? 'selected' : ''}>${m.l}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-sm btn-primary" id="s360-add-leave-btn">${icon('plus', 14)}<span>تسجيل طلب إجازة</span></button>
          </div>
        </div>

        <div class="p360-kpi-strip cols-5">
          <div class="p360-kpi-chip"><span class="meta-line">أيام الحضور</span><strong class="tabular-nums status-success">${attSummary.presentDays}</strong></div>
          <div class="p360-kpi-chip"><span class="meta-line">غياب بعذر / إجازة</span><strong class="tabular-nums status-info">${attSummary.excusedAbsentDays}</strong></div>
          <div class="p360-kpi-chip"><span class="meta-line">غياب بدون عذر</span><strong class="tabular-nums status-danger">${attSummary.unexcusedAbsentDays}</strong></div>
          <div class="p360-kpi-chip"><span class="meta-line">إجمالي دقائق التأخير</span><strong class="tabular-nums status-warning">${attSummary.totalLateMinutes} دقيقة</strong></div>
          <div class="p360-kpi-chip"><span class="meta-line">أذونات خروج مبكر</span><strong class="tabular-nums">${attSummary.earlyLeaveCount}</strong></div>
        </div>
      </section>

      <section class="bento-equal-2">
        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">رصيد الإجازات السنوي</h3>
            <span class="status-text status-info tabular-nums">المتبقي الإجمالي: ${attSummary.totalLeavesRemaining} يوم</span>
          </div>
          <div class="divided-list">
            ${attSummary.leaveBalances
              .map((lb) => {
                const usedPct = lb.entitled > 0 ? Math.min(100, Math.round((lb.used / lb.entitled) * 100)) : 0;
                return `
                  <div class="divided-row" style="flex-direction: column; align-items: stretch; gap: 6px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                      <strong>إجازة ${escapeHtml(lb.type)}</strong>
                      <span class="meta-line tabular-nums">
                        الرصيد: ${lb.entitled} · المستهلك: ${lb.used} · <strong class="status-success">المتبقي: ${lb.remaining} يوم</strong>
                      </span>
                    </div>
                    <div class="progress-track"><div class="progress-fill" style="width: ${usedPct}%;"></div></div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">سجل طلبات الإجازات (المعتمدة والمرفوضة)</h3>
            <span class="status-text status-muted tabular-nums">${attSummary.leaveRequests.length} طلبات</span>
          </div>
          <div class="divided-list">
            ${
              attSummary.leaveRequests.length
                ? attSummary.leaveRequests
                    .map((lr) => {
                      const tone = lr.status === 'معتمدة' ? 'status-success' : lr.status === 'مرفوضة' ? 'status-danger' : 'status-warning';
                      return `
                        <div class="divided-row">
                          <div>
                            <strong>إجازة ${escapeHtml(lr.leaveType)} (${lr.days} أيام)</strong>
                            <div class="meta-line tabular-nums">
                              <span>${escapeHtml(lr.startDate)} إلى ${escapeHtml(lr.endDate)}</span>
                              <span class="meta-sep">·</span>
                              <span>${escapeHtml(lr.reason)}</span>
                            </div>
                          </div>
                          <div class="toolbar-group">
                            <span class="status-text ${tone}">${escapeHtml(lr.status)}</span>
                            ${
                              lr.status === 'قيد المراجعة'
                                ? `
                                <button type="button" class="btn btn-sm btn-success" data-leave-act="معتمدة" data-leave-id="${escapeHtml(lr.id)}">اعتماد</button>
                                <button type="button" class="btn btn-sm btn-danger" data-leave-act="مرفوضة" data-leave-id="${escapeHtml(lr.id)}">رفض</button>
                              `
                                : ''
                            }
                          </div>
                        </div>
                      `;
                    })
                    .join('')
                : `<div class="meta-line" style="padding: 16px;">لا توجد طلبات إجازة مسجلة لهذا الموظف</div>`
            }
          </div>
        </div>
      </section>

      <section class="surface-card">
        <div class="section-head">
          <h3 class="section-title">سجل الحضور والانصراف اليومي بالتفصيل</h3>
          <span class="status-text status-muted tabular-nums">${attSummary.rows.length} سجلات</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>الحالة</th>
                <th>وقت الحضور</th>
                <th>التأخر (دقيقة)</th>
                <th>ملاحظات الانضباط والخروج المبكر</th>
              </tr>
            </thead>
            <tbody>
              ${
                attSummary.rows.length
                  ? attSummary.rows
                      .map(
                        (r) => `
                    <tr>
                      <td class="tabular-nums"><strong>${escapeHtml(r.date)}</strong></td>
                      <td><span class="status-text status-${r.tone}">${escapeHtml(r.statusLabel)}</span></td>
                      <td class="tabular-nums">${escapeHtml(r.arrivalTime)}</td>
                      <td class="tabular-nums ${r.lateMinutes > 0 ? 'status-warning' : ''}">${r.lateMinutes > 0 ? `+${r.lateMinutes} د` : '0'}</td>
                      <td>${escapeHtml(r.note)}</td>
                    </tr>
                  `
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align: center; padding: 18px;" class="meta-line">لا توجد قيود حضور مسجلة في النطاق المحدد</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ============================================================================
     TAB 4: FINANCIAL PROFILE, ADVANCES, DEDUCTIONS & PAYSLIPS
     ============================================================================ */
  else if (activeTab === 'finance') {
    tabHtml = `
      <section class="notice-banner ${finSummary.netDirection === 'lahu' ? 'notice-success' : finSummary.netDirection === 'alayh' ? 'notice-danger' : 'notice-info'}">
        <div>
          <strong>صافي الموقف المالي الحالي: ${escapeHtml(finKpiText)}</strong>
          <div class="meta-line">
            <span>الرواتب المستحقة غير المصروفة: ${finSummary.unpaidPayrollTotal.toLocaleString('en-US')} ر.ي</span>
            <span class="meta-sep">·</span>
            <span>السلف القائمة غير المستردة: ${finSummary.outstandingAdvances.toLocaleString('en-US')} ر.ي</span>
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm btn-primary" id="s360-fin-add-btn">${icon('plus', 14)}<span>إضافة سلفة / مكافأة / خصم</span></button>
          <button type="button" class="btn btn-sm" id="s360-fin-edit-sal-btn">تعديل هيكل الراتب</button>
        </div>
      </section>

      <section class="bento-equal-2">
        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">هيكل الراتب والبدلات الثابتة</h3>
            <span class="status-text status-info">${escapeHtml(finSummary.contractType)}</span>
          </div>
          <div class="divided-list">
            <div class="divided-row">
              <span class="meta-line">${finSummary.contractType === 'بنظام الحصة' ? 'أجر الحصة الواحدة' : 'الراتب الأساسي الشهري'}</span>
              <strong class="tabular-nums">${(finSummary.contractType === 'بنظام الحصة' ? finSummary.hourlyRate : finSummary.baseSalary).toLocaleString('en-US')} ر.ي</strong>
            </div>
            <div class="divided-row">
              <span class="meta-line">بدل المواصلات</span>
              <span class="tabular-nums">${finSummary.transportAllowance.toLocaleString('en-US')} ر.ي</span>
            </div>
            <div class="divided-row">
              <span class="meta-line">بدل الإشراف / المسؤولية</span>
              <span class="tabular-nums">${finSummary.supervisionAllowance.toLocaleString('en-US')} ر.ي</span>
            </div>
            <div class="divided-row">
              <span class="meta-line">بدل ريادة الفصل</span>
              <span class="tabular-nums">${finSummary.classLeadershipAllowance.toLocaleString('en-US')} ر.ي</span>
            </div>
            ${
              scheduleSum.isTeacher
                ? `
              <div class="divided-row">
                <span class="meta-line">مستحقات حصص الاحتياط (${scheduleSum.substituteCount} حصص)</span>
                <span class="tabular-nums status-success">+${finSummary.substituteExtraPay.toLocaleString('en-US')} ر.ي</span>
              </div>
            `
                : ''
            }
            <div class="divided-row">
              <strong>إجمالي حزمة الاستحقاق الشهرية</strong>
              <strong class="tabular-nums status-info">${finSummary.grossMonthlyPackage.toLocaleString('en-US')} ر.ي</strong>
            </div>
          </div>
        </div>

        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">قسائم الرواتب الشهرية (Payslips)</h3>
            <span class="status-text status-muted tabular-nums">${finSummary.slips.length} أشهر</span>
          </div>
          <div class="divided-list">
            ${
              finSummary.slips.length
                ? finSummary.slips
                    .map(
                      (sl) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(sl.monthLabel)}</strong>
                      <div class="meta-line tabular-nums">
                        <span>الصافي: <strong>${sl.netPay.toLocaleString('en-US')} ر.ي</strong></span>
                        <span class="meta-sep">·</span>
                        <span class="${sl.status === 'مصروف' ? 'status-success' : 'status-warning'}">${escapeHtml(sl.status)}</span>
                      </div>
                    </div>
                    <div class="toolbar-group">
                      ${
                        sl.status === 'مستحق الصرف'
                          ? `<button type="button" class="btn btn-sm btn-success" data-pay-slip="${escapeHtml(sl.id)}">صرف</button>`
                          : ''
                      }
                      <button type="button" class="btn btn-sm" data-print-slip="${escapeHtml(sl.id)}">
                        ${icon('print', 14)}<span>قسيمة</span>
                      </button>
                    </div>
                  </div>
                `
                    )
                    .join('')
                : `<div class="meta-line" style="padding: 16px;">لا توجد قسائم رواتب مصدرة بعد</div>`
            }
          </div>
        </div>
      </section>

      <section class="surface-card">
        <div class="section-head">
          <h3 class="section-title">كشف السلف والخصومات والمكافآت التفصيلي</h3>
          <span class="status-text status-muted tabular-nums">${finSummary.ledger.length} قيود</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>النوع</th>
                <th>البيان وطريقة الاستقطاع</th>
                <th>المبلغ (ر.ي)</th>
              </tr>
            </thead>
            <tbody>
              ${
                finSummary.ledger.length
                  ? finSummary.ledger
                      .map((entry) => {
                        const kindMeta: Record<StaffFinancialLedgerItem['kind'], { label: string; cls: string }> = {
                          salary: { label: 'راتب مستحق', cls: 'status-success' },
                          advance: { label: 'سلفة منصرفة', cls: 'status-danger' },
                          repayment: { label: 'سداد / استقطاع سلفة', cls: 'status-info' },
                          bonus: { label: 'مكافأة / حافز', cls: 'status-success' },
                          deduction: { label: 'خصم غياب / تأخر', cls: 'status-warning' },
                        };
                        const km = kindMeta[entry.kind];
                        return `
                          <tr>
                            <td class="tabular-nums">${escapeHtml(entry.date)}</td>
                            <td><span class="status-text ${km.cls}">${km.label}</span></td>
                            <td>
                              <strong>${escapeHtml(entry.title)}</strong>
                              ${
                                entry.monthlyInstallment
                                  ? `<div class="meta-line tabular-nums">استقطاع شهري: ${entry.monthlyInstallment.toLocaleString('en-US')} ر.ي</div>`
                                  : ''
                              }
                              ${entry.note ? `<div class="meta-line">${escapeHtml(entry.note)}</div>` : ''}
                            </td>
                            <td class="tabular-nums ${km.cls}"><strong>${entry.amount.toLocaleString('en-US')}</strong></td>
                          </tr>
                        `;
                      })
                      .join('')
                  : `<tr><td colspan="4" style="text-align: center; padding: 18px;" class="meta-line">لا توجد سلف أو حوافز أو خصومات مسجلة</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ============================================================================
     TAB 5: PERFORMANCE, SUPERVISION, TRAININGS & PENALTIES
     ============================================================================ */
  else if (activeTab === 'evaluation') {
    const teacherOnlyHtml = scheduleSum.isTeacher
      ? `
        <section class="surface-card">
          <div class="section-head">
            <div>
              <h3 class="section-title">الزيارات الإشرافية ومؤشر أثر التدريس على الطلاب</h3>
              <div class="meta-line"><span>يُقاس متوسط درجات طلابه تلقائياً من دفتر الدرجات الشهري للفصول المسندة إليه</span></div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="s360-add-eval-btn">${icon('plus', 14)}<span>إضافة تقييم / زيارة / دورة</span></button>
          </div>
          <div class="p360-kpi-strip">
            <div class="p360-kpi-chip">
              <span class="meta-line">إدارة الصف والانضباط</span>
              <strong class="tabular-nums status-success">${evalRec?.deliveryScore ?? evalSummary.overallPct}%</strong>
            </div>
            <div class="p360-kpi-chip">
              <span class="meta-line">الالتزام بالمنهج</span>
              <strong class="tabular-nums status-info">${evalRec?.commitmentScore ?? evalSummary.overallPct}%</strong>
            </div>
            <div class="p360-kpi-chip">
              <span class="meta-line">جودة التحضير الذهني</span>
              <strong class="tabular-nums status-success">${evalRec?.prepScore ?? evalSummary.overallPct}%</strong>
            </div>
            <div class="p360-kpi-chip">
              <span class="meta-line">متوسط نتائج طلابه</span>
              <strong class="tabular-nums ${evalSummary.studentAvgIndex !== null && evalSummary.studentAvgIndex >= 75 ? 'status-success' : 'status-warning'}">
                ${evalSummary.studentAvgIndex !== null ? `${evalSummary.studentAvgIndex}% (${evalSummary.studentEvalSampleSize} طلاب)` : 'قيد التجميع'}
              </strong>
            </div>
          </div>

          <div class="divided-list" style="margin-top: 10px;">
            ${
              evalSummary.supervisionVisits.length
                ? evalSummary.supervisionVisits
                    .map(
                      (v) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(v.title)}</strong>
                      <div class="meta-line">
                        <span class="tabular-nums">${escapeHtml(v.date)}</span>
                        <span class="meta-sep">·</span>
                        <span>${escapeHtml(v.evaluator)}</span>
                        ${v.note ? `<span class="meta-sep">·</span><span>${escapeHtml(v.note)}</span>` : ''}
                      </div>
                    </div>
                    ${v.score !== undefined ? `<span class="status-text status-success tabular-nums">${v.score}%</span>` : ''}
                  </div>
                `
                    )
                    .join('')
                : `<div class="meta-line" style="padding: 12px;">لا توجد زيارات إشرافية مسجلة بعد</div>`
            }
          </div>
        </section>
      `
      : `
        <section class="surface-card">
          <div class="section-head">
            <div>
              <h3 class="section-title">التقييم الإداري الدوري والانضباط الوظيفي</h3>
              <div class="meta-line"><span>ملف خاص بالكادر الإداري والخدمي (التبويب الأكاديمي مخفي تلقائياً)</span></div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="s360-add-eval-btn">${icon('plus', 14)}<span>إضافة تقييم / دورة / تكريم</span></button>
          </div>
          <div class="divided-list">
            ${
              evalSummary.adminEvaluations.length
                ? evalSummary.adminEvaluations
                    .map(
                      (ev) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(ev.title)}</strong>
                      <div class="meta-line">
                        <span class="tabular-nums">${escapeHtml(ev.date)}</span>
                        <span class="meta-sep">·</span>
                        <span>${escapeHtml(ev.evaluator)}</span>
                        ${ev.note ? `<span class="meta-sep">·</span><span>${escapeHtml(ev.note)}</span>` : ''}
                      </div>
                    </div>
                    ${ev.score !== undefined ? `<span class="status-text status-success tabular-nums">${ev.score}%</span>` : ''}
                  </div>
                `
                    )
                    .join('')
                : `<div class="meta-line" style="padding: 12px;">لا توجد تقييمات إدارية مسجلة بعد</div>`
            }
          </div>
        </section>
      `;

    tabHtml = `
      ${teacherOnlyHtml}

      <section class="bento-equal-2">
        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">الدورات التدريبية وكتب الشكر والتكريم</h3>
            <span class="status-text status-success tabular-nums">${evalSummary.trainings.length + evalSummary.appreciations.length} سجل</span>
          </div>
          <div class="divided-list">
            ${
              [...evalSummary.appreciations, ...evalSummary.trainings].length
                ? [...evalSummary.appreciations, ...evalSummary.trainings]
                    .map(
                      (item) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(item.title)}</strong>
                      <div class="meta-line">
                        <span>${item.kind === 'appreciation' ? 'كتاب شكر وتكريم' : 'دورة تدريبية'}</span>
                        <span class="meta-sep">·</span>
                        <span class="tabular-nums">${escapeHtml(item.date)}</span>
                        <span class="meta-sep">·</span>
                        <span>${escapeHtml(item.evaluator)}</span>
                      </div>
                    </div>
                    <span class="status-text ${item.kind === 'appreciation' ? 'status-success' : 'status-info'}">${item.score ? `${item.score}%` : 'معتمد'}</span>
                  </div>
                `
                    )
                    .join('')
                : `<div class="meta-line" style="padding: 14px;">لا توجد دورات أو كتب شكر مسجلة بعد</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">التنبيهات ولفت النظر والجزاءات الإدارية</h3>
            <span class="status-text ${evalSummary.warnings.length ? 'status-danger' : 'status-success'} tabular-nums">${evalSummary.warnings.length}</span>
          </div>
          <div class="divided-list">
            ${
              evalSummary.warnings.length
                ? evalSummary.warnings
                    .map(
                      (w) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(w.title)}</strong>
                      <div class="meta-line">
                        <span class="tabular-nums">${escapeHtml(w.date)}</span>
                        <span class="meta-sep">·</span>
                        <span>${escapeHtml(w.evaluator)}</span>
                        ${w.note ? `<span class="meta-sep">·</span><span>${escapeHtml(w.note)}</span>` : ''}
                      </div>
                    </div>
                    <span class="status-text status-danger">تنبيه إداري</span>
                  </div>
                `
                    )
                    .join('')
                : `<div class="notice-banner notice-success">سجل نظيف تماماً — لا توجد تنبيهات أو جزاءات إدارية مسجلة</div>`
            }
          </div>
        </div>
      </section>
    `;
  }

  /* ============================================================================
     TAB 6: ARCHIVE DOCUMENTS & ASSET CUSTODY (WITH CLEARANCE GATE)
     ============================================================================ */
  else if (activeTab === 'archive') {
    tabHtml = `
      <section class="notice-banner ${clearanceCheck.canClear ? 'notice-success' : 'notice-warning'}">
        <div>
          <strong>بوابة إخلاء الطرف التلقائي: ${clearanceCheck.canClear ? 'الموظف مستوفٍ لشروط إخلاء الطرف' : 'إخلاء الطرف معلّق — توجد عُهد أو التزامات غير مصفّاة'}</strong>
          <div class="meta-line">
            ${
              clearanceCheck.canClear
                ? '<span>تم استرجاع جميع العُهد وتصفية الذمة المالية للموظف</span>'
                : `<span>${escapeHtml(clearanceCheck.blockers.join(' · '))}</span>`
            }
          </div>
        </div>
        <button type="button" class="btn btn-sm ${clearanceCheck.canClear ? 'btn-primary' : 'btn-danger'}" id="s360-tab6-clearance-btn">
          ${member.hrStatus === 'منتهي الخدمة' ? 'ملف مخلى ومغلق' : 'إجراء إخلاء الطرف'}
        </button>
      </section>

      <section class="bento-equal-2">
        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">سجل العُهد والأدوات المسلمة</h3>
            <button type="button" class="btn btn-sm btn-primary" id="s360-add-custody-btn">${icon('plus', 14)}<span>تسليم عُهدة</span></button>
          </div>
          <div class="divided-list">
            ${
              memberCustody.length
                ? memberCustody
                    .map(
                      (c) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(c.itemName)}</strong>
                      <div class="meta-line">
                        <span>${escapeHtml(c.category)}</span>
                        <span class="meta-sep">·</span>
                        <span class="tabular-nums">كود: ${escapeHtml(c.serialOrCode)}</span>
                        <span class="meta-sep">·</span>
                        <span class="tabular-nums">تسليم: ${escapeHtml(c.deliveredDate)}</span>
                        ${c.returnedDate ? `<span class="meta-sep">·</span><span class="tabular-nums status-success">استرجاع: ${escapeHtml(c.returnedDate)}</span>` : ''}
                      </div>
                    </div>
                    <div class="toolbar-group">
                      <span class="status-text ${c.status === 'مسلمة للموظف' ? 'status-warning' : 'status-success'}">${escapeHtml(c.status)}</span>
                      ${
                        c.status === 'مسلمة للموظف'
                          ? `<button type="button" class="btn btn-sm btn-success" data-return-custody="${escapeHtml(c.id)}">استرجاع العُهدة</button>`
                          : ''
                      }
                    </div>
                  </div>
                `
                    )
                    .join('')
                : `<div class="notice-banner notice-info">لا توجد عُهد مسجلة على الموظف حالياً</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">الوثائق والملفات المرفقة</h3>
            <button type="button" class="btn btn-sm" id="s360-add-doc-btn">${icon('plus', 14)}<span>إرفاق وثيقة</span></button>
          </div>
          <div class="divided-list">
            ${
              memberDocs.length
                ? memberDocs
                    .map(
                      (d) => `
                  <div class="divided-row">
                    <div>
                      <strong>${escapeHtml(d.title)}</strong>
                      <div class="meta-line">
                        <span>${escapeHtml(d.docType)}</span>
                        <span class="meta-sep">·</span>
                        <span class="tabular-nums">${escapeHtml(d.uploadedAt)}</span>
                        ${d.fileName ? `<span class="meta-sep">·</span><span>${escapeHtml(d.fileName)}</span>` : ''}
                      </div>
                    </div>
                    <div class="toolbar-group">
                      <span class="status-text ${d.status === 'مكتمل' ? 'status-success' : 'status-warning'}">${escapeHtml(d.status)}</span>
                      <button type="button" class="btn btn-sm" data-view-staff-doc="${escapeHtml(d.id)}">معاينة</button>
                    </div>
                  </div>
                `
                    )
                    .join('')
                : `<div class="meta-line" style="padding: 16px;">لا توجد وثائق مرفقة بعد</div>`
            }
          </div>
        </div>
      </section>
    `;
  }

  /* ============================================================================
     RENDER FULL STICKY TOP CARD + ACTIVE TAB
     ============================================================================ */
  container.innerHTML = `
    <div class="student-360-sticky">
      <div class="p360-header-top">
        <div class="p360-identity">
          <div class="p360-avatar" aria-hidden="true">${escapeHtml(getStaffInitials(member.name))}</div>
          <div style="min-width: 0;">
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px;">
              <h2 class="section-title" style="font-size: var(--text-xl);">${escapeHtml(member.name)}</h2>
              <span class="status-text status-${statusMeta.tone}">${escapeHtml(statusMeta.label)}</span>
            </div>
            <div class="meta-line" style="margin-top: 2px;">
              <span class="tabular-nums">${escapeHtml(member.id)}</span>
              <span class="meta-sep">·</span>
              <span>${escapeHtml(member.role)}${member.specialty ? ` (${escapeHtml(member.specialty)})` : ''}</span>
              <span class="meta-sep">·</span>
              <span class="tabular-nums">التعيين: ${escapeHtml(member.hireDate || '2024-09-01')}</span>
            </div>
          </div>
        </div>

        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="s360-back-btn">
            ${icon('arrowRight', 15)}<span>العودة</span>
          </button>
          <button type="button" class="btn btn-sm" id="s360-contact-btn">اتصال / واتساب</button>
          <button type="button" class="btn btn-sm" id="s360-cert-btn">
            ${icon('print', 14)}<span>شهادة خبرة / تعريف راتب</span>
          </button>
          <button type="button" class="btn btn-sm btn-primary" id="s360-advance-btn">صرف سلفة سريعة</button>
          ${
            member.hrStatus === 'منتهي الخدمة'
              ? `<button type="button" class="btn btn-sm btn-success" id="s360-reactivate-btn">إعادة تفعيل</button>`
              : `<button type="button" class="btn btn-sm btn-danger" id="s360-clearance-btn">إخلاء طرف</button>`
          }
        </div>
      </div>

      <div class="p360-kpi-strip">
        <div class="p360-kpi-chip">
          <span class="meta-line">الالتزام بالدوام (الشهر)</span>
          <strong class="tabular-nums ${attSummary.commitmentPct >= 90 ? 'status-success' : 'status-warning'}">${attSummary.commitmentPct}% (${attSummary.presentDays} حضور)</strong>
        </div>
        ${
          scheduleSum.isTeacher
            ? `
          <div class="p360-kpi-chip">
            <span class="meta-line">النصاب الأسبوعي والاحتياط</span>
            <strong class="tabular-nums status-info">${scheduleSum.scheduledWeeklyHours} / ${scheduleSum.maxLoad} حصة · احتياط ${scheduleSum.substituteCount}</strong>
          </div>
        `
            : `
          <div class="p360-kpi-chip">
            <span class="meta-line">رصيد الإجازات المتبقي</span>
            <strong class="tabular-nums status-info">${attSummary.totalLeavesRemaining} يوم متاح</strong>
          </div>
        `
        }
        <div class="p360-kpi-chip">
          <span class="meta-line">الموقف المالي الصافي</span>
          <strong class="tabular-nums ${finKpiTone}">${escapeHtml(finKpiText)}</strong>
        </div>
        <div class="p360-kpi-chip">
          <span class="meta-line">التقييم العام والعُهد</span>
          <strong class="tabular-nums">${evalSummary.overallPct}% · ${activeCustodyCount} عُهدة مسلمة</strong>
        </div>
      </div>

      <div class="responsive-tab-mobile">
        <select id="s360-tab-select" class="ctrl" style="width:100%;" aria-label="تبويبات ملف الموظف الشامل">
          ${tabItems
            .map((t) => `<option value="${t.id}" ${activeTab === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`)
            .join('')}
        </select>
      </div>
      <div class="segmented p360-tabs responsive-tab-desktop" role="tablist" aria-label="تبويبات ملف الموظف الشامل">
        ${tabItems
          .map(
            (t) => `
          <button
            type="button"
            role="tab"
            class="seg-btn ${activeTab === t.id ? 'active' : ''}"
            aria-selected="${activeTab === t.id ? 'true' : 'false'}"
            data-s360-tab="${t.id}"
          >
            ${escapeHtml(t.label)}
          </button>
        `
          )
          .join('')}
      </div>
    </div>

    ${tabHtml}
  `;

  /* ============================================================================
     EVENT WIRING
     ============================================================================ */
  container.querySelectorAll<HTMLButtonElement>('[data-s360-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.s360Tab as StaffTabId;
      renderStaffProfileView(container);
    });
  });
  document.getElementById('s360-tab-select')?.addEventListener('change', (e) => {
    activeTab = (e.target as HTMLSelectElement).value as StaffTabId;
    renderStaffProfileView(container);
  });

  document.getElementById('s360-back-btn')?.addEventListener('click', () => store.closeStaffProfile());
  document.getElementById('s360-contact-btn')?.addEventListener('click', () => openStaffContactModal(member));
  document.getElementById('s360-cert-btn')?.addEventListener('click', () => openStaffCertificateModal(member, finSummary));
  document.getElementById('s360-advance-btn')?.addEventListener('click', () => openQuickAdvanceModal(member));
  document.getElementById('s360-clearance-btn')?.addEventListener('click', () => openClearanceGateModal(member, container));
  document.getElementById('s360-tab6-clearance-btn')?.addEventListener('click', () => openClearanceGateModal(member, container));
  document.getElementById('s360-reactivate-btn')?.addEventListener('click', () => {
    store.update((draft) => {
      const target = draft.staff.find((u) => u.id === member.id);
      if (!target) return;
      target.hrStatus = 'على رأس العمل';
      target.active = true;
      store.addAudit(false, 'إعادة تفعيل ملف موظف', target.name, 'منتهي الخدمة', 'على رأس العمل', 'عودة للخدمة');
    });
    showToast(`تم إعادة تفعيل ملف ${member.name} على رأس العمل`);
  });

  // Tab 1 events
  document.getElementById('s360-edit-personal-btn')?.addEventListener('click', () => openEditStaffPersonalModal(member));

  // Tab 2 events
  document.getElementById('s360-sub-save-btn')?.addEventListener('click', () => {
    const mode = (document.getElementById('s360-sub-mode') as HTMLSelectElement).value as 'extra_pay' | 'within_load';
    store.setStaffSubstituteMode(member.id, mode, member.substituteExtraRate ?? 1800);
    showToast(mode === 'extra_pay' ? 'تم ضبط احتساب حصص الاحتياط كأجر إضافي' : 'تم إدراج حصص الاحتياط ضمن النصاب الأسبوعي');
  });

  // Tab 3 events
  document.getElementById('s360-att-month')?.addEventListener('change', (e) => {
    attMonthFilter = (e.target as HTMLSelectElement).value;
    renderStaffProfileView(container);
  });
  document.getElementById('s360-add-leave-btn')?.addEventListener('click', () => openAddLeaveModal(member));
  container.querySelectorAll<HTMLButtonElement>('[data-leave-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.leaveId!;
      const status = btn.dataset.leaveAct as StaffLeaveRequest['status'];
      store.updateStaffLeaveStatus(id, status);
      showToast(`تم تحديث حالة طلب الإجازة إلى: ${status}`);
    });
  });

  // Tab 4 events
  document.getElementById('s360-fin-add-btn')?.addEventListener('click', () => openAddStaffFinanceModal(member));
  document.getElementById('s360-fin-edit-sal-btn')?.addEventListener('click', () => openEditSalaryModal(member, finSummary));
  container.querySelectorAll<HTMLButtonElement>('[data-pay-slip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.markPayrollSlipPaid(btn.dataset.paySlip!);
      showToast('تم اعتماد صرف قسيمة الراتب بنجاح');
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-print-slip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slip = finSummary.slips.find((x) => x.id === btn.dataset.printSlip);
      if (slip) openPrintPayslipModal(member, slip);
    });
  });

  // Tab 5 events
  document.getElementById('s360-add-eval-btn')?.addEventListener('click', () => openAddEvalModal(member, scheduleSum.isTeacher));

  // Tab 6 events
  document.getElementById('s360-add-custody-btn')?.addEventListener('click', () => openAddCustodyModal(member));
  document.getElementById('s360-add-doc-btn')?.addEventListener('click', () => openAddStaffDocModal(member));
  container.querySelectorAll<HTMLButtonElement>('[data-return-custody]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.returnStaffCustodyItem(btn.dataset.returnCustody!);
      showToast('تم توثيق استرجاع العُهدة بنجاح وتحديث بوابة إخلاء الطرف');
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-view-staff-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = memberDocs.find((d) => d.id === btn.dataset.viewStaffDoc);
      if (!doc) return;
      openModal(
        `معاينة وثيقة: ${doc.title}`,
        `
          <div class="divided-list">
            <div class="divided-row"><span class="meta-line">الموظف</span><strong>${escapeHtml(member.name)} (${escapeHtml(member.id)})</strong></div>
            <div class="divided-row"><span class="meta-line">التصنيف</span><span>${escapeHtml(doc.docType)}</span></div>
            <div class="divided-row"><span class="meta-line">تاريخ الأرشفة</span><span class="tabular-nums">${escapeHtml(doc.uploadedAt)}</span></div>
            <div class="divided-row"><span class="meta-line">اسم الملف المرفق</span><strong>${escapeHtml(doc.fileName || 'document.pdf')}</strong></div>
          </div>
          <button type="button" class="btn btn-primary" id="s360-dl-doc">تحميل نسخة إلكترونية</button>
        `
      );
      document.getElementById('s360-dl-doc')?.addEventListener('click', () => {
        downloadTextDoc(
          `staff_doc_${member.id}.txt`,
          `${doc.title}\nالموظف: ${member.name} (${member.id})\nالتصنيف: ${doc.docType}\nالتاريخ: ${doc.uploadedAt}`
        );
        showToast('تم تنزيل نسخة الوثيقة بنجاح');
      });
    });
  });
}

/* ============================================================================
   MODALS
   ============================================================================ */
function openStaffContactModal(member: StaffMember) {
  const phone = member.phone || '777000111';
  const cleanDigits = phone.replace(/\D/g, '');
  const waHref = `https://wa.me/967${cleanDigits}`;
  openModal(
    `التواصل مع ${member.name}`,
    `
      <div class="divided-list">
        <div class="divided-row"><span class="meta-line">رقم الهاتف الأساسي</span><strong class="tabular-nums">${escapeHtml(phone)}</strong></div>
        <div class="divided-row"><span class="meta-line">رقم الطوارئ</span><span class="tabular-nums">${escapeHtml(member.emergencyPhone || phone)}</span></div>
        <div class="divided-row"><span class="meta-line">البريد الإلكتروني</span><span>${escapeHtml(member.email || '—')}</span></div>
      </div>
      <div class="form-field">
        <label for="s360-wa-msg">نص رسالة الواتساب</label>
        <textarea id="s360-wa-msg" class="ctrl" rows="3">تحية طيبة ${member.name}، إدارة المدرسة تود التنسيق معكم بخصوص شؤون الدوام والعمل.</textarea>
      </div>
      <div class="toolbar-group">
        <a href="${waHref}" target="_blank" rel="noopener noreferrer" class="btn btn-success" id="s360-open-wa">فتح واتساب</a>
        <a href="tel:${escapeHtml(cleanDigits)}" class="btn btn-primary">اتصال هاتفي</a>
        <button type="button" class="btn" id="s360-copy-phone">نسخ الرقم</button>
      </div>
    `
  );
  document.getElementById('s360-copy-phone')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(phone).catch(() => {});
    showToast(`تم نسخ رقم التواصل ${phone}`);
  });
}

function openStaffCertificateModal(member: StaffMember, finSummary: ReturnType<typeof buildStaffFinanceSummary>) {
  const lh = store.state.letterhead;
  let docMode: 'experience' | 'salary' = 'experience';

  const renderBody = () => {
    const isExp = docMode === 'experience';
    const title = isExp ? 'شهادة خبرة وعمل رسمية' : 'خطاب تعريف بالراتب والمستحقات';
    const bodyText = isExp
      ? `تشهد إدارة ${lh.school} بأن الأستاذ/ ${member.name} (الرقم الوظيفي: ${member.id}، هوية رقم: ${member.nationalId || '—'}) يعمل لدينا بوظيفة "${member.role}" (${member.specialty}) منذ تاريخ ${member.hireDate || '2024-09-01'} وحتى تاريخه، وقد أظهر خلال فترة عمله كفاءة وانضباطاً عالياً.`
      : `تشهد إدارة ${lh.school} بأن الأستاذ/ ${member.name} (الرقم الوظيفي: ${member.id}) على رأس العمل بصفة "${member.role}" منذ تاريخ ${member.hireDate || '2024-09-01'}، ويتقاضى راتباً أساسياً قدره ${finSummary.baseSalary.toLocaleString('en-US')} ر.ي بالإضافة إلى بدلات شهرية ثابتة قدرها ${finSummary.allowancesTotal.toLocaleString('en-US')} ر.ي، بإجمالي حزمة شهرية ${finSummary.grossMonthlyPackage.toLocaleString('en-US')} ر.ي.`;

    return `
      <div class="segmented" style="margin-bottom: 12px;">
        <button type="button" class="seg-btn ${isExp ? 'active' : ''}" id="cert-mode-exp">شهادة خبرة</button>
        <button type="button" class="seg-btn ${!isExp ? 'active' : ''}" id="cert-mode-sal">تعريف بالراتب</button>
      </div>
      <div class="paper-frame" style="padding: 20px;">
        <div style="display: flex; justify-content: space-between; font-size: 0.78rem; border-bottom: 1.5px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px;">
          <div><strong>${escapeHtml(lh.right1)}</strong><br>${escapeHtml(lh.school)}</div>
          <div style="text-align: left;"><strong>التاريخ: 2026-12-17</strong><br>الرقم: HR-${escapeHtml(member.id)}</div>
        </div>
        <h3 style="text-align: center; margin-bottom: 12px;">${title}</h3>
        <p style="line-height: 1.9; font-size: 0.92rem;">${escapeHtml(bodyText)}</p>
        <div style="display: flex; justify-content: space-between; margin-top: 24px; font-size: 0.85rem;">
          <div>ختم إدارة المدرسة</div>
          <div>مدير عام المدرسة: أ. عبدالله المنصور</div>
        </div>
      </div>
      <div class="toolbar-group" style="margin-top: 12px;">
        <button type="button" class="btn btn-primary" id="cert-print-btn">${icon('print', 14)}<span>طباعة</span></button>
        <button type="button" class="btn" id="cert-dl-btn">تنزيل نسخة نصية</button>
      </div>
    `;
  };

  const mount = () => {
    openModal(`إصدار وثيقة رسمية · ${member.name}`, renderBody(), '720px');
    document.getElementById('cert-mode-exp')?.addEventListener('click', () => {
      docMode = 'experience';
      mount();
    });
    document.getElementById('cert-mode-sal')?.addEventListener('click', () => {
      docMode = 'salary';
      mount();
    });
    document.getElementById('cert-print-btn')?.addEventListener('click', () => {
      const paperEl = document.querySelector<HTMLElement>('.modal-body .paper-frame');
      const printed = printHtmlDocument({
        title: `${docMode === 'experience' ? 'شهادة خبرة' : 'تعريف بالراتب'} - ${member.name}`,
        bodyHtml: paperEl ? paperEl.outerHTML : `<p>${escapeHtml(member.name)}</p>`,
        paperSize: 'A4',
        orientation: 'portrait',
        marginMm: 14,
      });
      showToast(printed ? `تم إرسال الوثيقة الرسمية (${member.name}) للطباعة الفعلية` : 'تعذر فتح نافذة الطباعة');
    });
    document.getElementById('cert-dl-btn')?.addEventListener('click', () => {
      downloadTextDoc(
        `staff_${docMode}_${member.id}.txt`,
        `${lh.school}\n${docMode === 'experience' ? 'شهادة خبرة' : 'تعريف بالراتب'}\nالاسم: ${member.name}\nالوظيفة: ${member.role}\nالرقم الوظيفي: ${member.id}`
      );
      showToast('تم تنزيل الشهادة بنجاح');
    });
  };
  mount();
}

function openQuickAdvanceModal(member: StaffMember) {
  openModal(
    `صرف سلفة سريعة · ${member.name}`,
    `
      <div id="adv-err" class="notice-banner notice-danger" style="display: none;" role="alert"></div>
      <div class="form-grid">
        <div class="form-field">
          <label for="adv-amt">مبلغ السلفة (ر.ي) *</label>
          <input id="adv-amt" type="number" class="ctrl tabular-nums" min="500" step="500" value="15000" />
        </div>
        <div class="form-field">
          <label for="adv-inst">القسط الشهري للاستقطاع (ر.ي)</label>
          <input id="adv-inst" type="number" class="ctrl tabular-nums" min="0" step="500" value="5000" />
        </div>
      </div>
      <div class="form-field">
        <label for="adv-title">البيان / السبب *</label>
        <input id="adv-title" type="text" class="ctrl" value="سلفة مالية سريعة على الراتب" />
      </div>
      <button type="button" class="btn btn-primary" id="adv-save-btn">اعتماد وصرف السلفة الآن</button>
    `
  );
  document.getElementById('adv-save-btn')?.addEventListener('click', () => {
    const amount = Number((document.getElementById('adv-amt') as HTMLInputElement).value);
    const inst = Number((document.getElementById('adv-inst') as HTMLInputElement).value);
    const title = (document.getElementById('adv-title') as HTMLInputElement).value;
    const errEl = document.getElementById('adv-err') as HTMLElement;

    const res = store.addStaffFinanceItem({
      staffId: member.id,
      date: '2026-12-17',
      kind: 'advance',
      title,
      amount,
      monthlyInstallment: inst > 0 ? inst : undefined,
      note: 'صرف سريع من بطاقة الموظف',
    });
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر صرف السلفة';
      return;
    }
    closeModal();
    showToast(`تم صرف سلفة ${amount.toLocaleString('en-US')} ر.ي للموظف ${member.name}`);
  });
}

function openClearanceGateModal(member: StaffMember, container: HTMLElement) {
  const check = store.checkClearanceForStaff(member.id);
  openModal(
    `بوابة إخلاء الطرف وإنهاء الخدمة · ${member.name}`,
    `
      <div id="clr-err" class="notice-banner notice-danger" style="display: none;" role="alert"></div>
      ${
        check.canClear
          ? `
          <div class="notice-banner notice-success">
            <span>جميع العُهد مسترجعة والموقف المالي مصفّى — يمكن إغلاق الملف وإتمام إخلاء الطرف.</span>
          </div>
          <div class="form-field">
            <label for="clr-reason">سبب إنهاء الخدمة وإخلاء الطرف *</label>
            <input id="clr-reason" type="text" class="ctrl" placeholder="مثال: انتهاء العقد السنوي / استقالة نظامية" />
          </div>
          <button type="button" class="btn btn-danger" id="clr-confirm-btn">تأكيد إخلاء الطرف وإغلاق الملف</button>
        `
          : `
          <div class="notice-banner notice-danger">
            <div>
              <strong>يُمنع إغلاق ملف الموظف قبل تصفية العُهد والموقف المالي:</strong>
              <ul style="margin: 6px 0 0 18px; padding: 0;">
                ${check.blockers.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
              </ul>
            </div>
          </div>
          <div class="toolbar-group">
            ${
              check.unreturnedCustody.length > 0
                ? `<button type="button" class="btn btn-sm btn-primary" id="clr-jump-custody">الانتقال لتبويب العُهد للاسترجاع</button>`
                : ''
            }
            ${
              check.outstandingAdvances > 0 || check.financialDebt > 0
                ? `<button type="button" class="btn btn-sm btn-warning" id="clr-jump-finance">الانتقال للملف المالي لتسوية السلف</button>`
                : ''
            }
          </div>
        `
      }
    `
  );

  document.getElementById('clr-jump-custody')?.addEventListener('click', () => {
    closeModal();
    activeTab = 'archive';
    renderStaffProfileView(container);
  });
  document.getElementById('clr-jump-finance')?.addEventListener('click', () => {
    closeModal();
    activeTab = 'finance';
    renderStaffProfileView(container);
  });
  document.getElementById('clr-confirm-btn')?.addEventListener('click', () => {
    const reason = (document.getElementById('clr-reason') as HTMLInputElement).value;
    const errEl = document.getElementById('clr-err') as HTMLElement;
    const res = store.finalizeStaffClearance(member.id, reason);
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر إخلاء الطرف';
      return;
    }
    closeModal();
    showToast(`تم إتمام إخلاء الطرف وإنهاء خدمة ${member.name} وإغلاق الملف`);
  });
}

function openEditStaffPersonalModal(member: StaffMember) {
  openModal(
    `تعديل البيانات الشخصية والتعاقدية · ${member.name}`,
    `
      <div class="form-grid">
        <div class="form-field"><label for="ed-id">رقم الهوية / الجواز</label><input id="ed-id" type="text" class="ctrl tabular-nums" value="${escapeHtml(member.nationalId || '')}" /></div>
        <div class="form-field"><label for="ed-dob">تاريخ الميلاد</label><input id="ed-dob" type="date" class="ctrl tabular-nums" value="${escapeHtml(member.dob || '1990-01-15')}" /></div>
      </div>
      <div class="form-grid">
        <div class="form-field"><label for="ed-phone">رقم الهاتف</label><input id="ed-phone" type="tel" class="ctrl tabular-nums" value="${escapeHtml(member.phone || '')}" /></div>
        <div class="form-field"><label for="ed-ephone">هاتف الطوارئ</label><input id="ed-ephone" type="tel" class="ctrl tabular-nums" value="${escapeHtml(member.emergencyPhone || '')}" /></div>
      </div>
      <div class="form-grid">
        <div class="form-field"><label for="ed-addr">العنوان</label><input id="ed-addr" type="text" class="ctrl" value="${escapeHtml(member.address || '')}" /></div>
        <div class="form-field"><label for="ed-email">البريد الإلكتروني</label><input id="ed-email" type="email" class="ctrl" value="${escapeHtml(member.email || '')}" /></div>
      </div>
      <div class="form-grid">
        <div class="form-field"><label for="ed-deg">الدرجة العلمية</label><input id="ed-deg" type="text" class="ctrl" value="${escapeHtml(member.degree || 'بكالوريوس')}" /></div>
        <div class="form-field"><label for="ed-major">التخصص الدقيق</label><input id="ed-major" type="text" class="ctrl" value="${escapeHtml(member.major || member.specialty)}" /></div>
      </div>
      <div class="form-grid">
        <div class="form-field"><label for="ed-grad">سنة التخرج</label><input id="ed-grad" type="text" class="ctrl tabular-nums" value="${escapeHtml(member.gradYear || '2018')}" /></div>
        <div class="form-field"><label for="ed-exp">سنوات الخبرة السابقة</label><input id="ed-exp" type="number" class="ctrl tabular-nums" min="0" value="${member.prevExpYears ?? 4}" /></div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="ed-contract">نوع العقد</label>
          <select id="ed-contract" class="ctrl">
            <option value="شهري ثابت" ${(member.contractType || 'شهري ثابت') === 'شهري ثابت' ? 'selected' : ''}>شهري ثابت</option>
            <option value="بنظام الحصة" ${member.contractType === 'بنظام الحصة' ? 'selected' : ''}>بنظام الحصة</option>
            <option value="موسمي" ${member.contractType === 'موسمي' ? 'selected' : ''}>موسمي</option>
          </select>
        </div>
        <div class="form-field"><label for="ed-branch">الفرع التابع له</label><input id="ed-branch" type="text" class="ctrl" value="${escapeHtml(member.branchName || 'فرع البنين')}" /></div>
      </div>
      <div class="form-field"><label for="ed-mgr">المدير المباشر</label><input id="ed-mgr" type="text" class="ctrl" value="${escapeHtml(member.directManager || 'أ. عبدالله المنصور')}" /></div>
      <button type="button" class="btn btn-primary" id="ed-save-btn">حفظ التعديلات</button>
    `,
    '640px'
  );
  document.getElementById('ed-save-btn')?.addEventListener('click', () => {
    store.updateStaffPersonalContract(member.id, {
      nationalId: (document.getElementById('ed-id') as HTMLInputElement).value.trim(),
      dob: (document.getElementById('ed-dob') as HTMLInputElement).value,
      phone: (document.getElementById('ed-phone') as HTMLInputElement).value.trim(),
      emergencyPhone: (document.getElementById('ed-ephone') as HTMLInputElement).value.trim(),
      address: (document.getElementById('ed-addr') as HTMLInputElement).value.trim(),
      email: (document.getElementById('ed-email') as HTMLInputElement).value.trim(),
      degree: (document.getElementById('ed-deg') as HTMLInputElement).value.trim(),
      major: (document.getElementById('ed-major') as HTMLInputElement).value.trim(),
      gradYear: (document.getElementById('ed-grad') as HTMLInputElement).value.trim(),
      prevExpYears: Number((document.getElementById('ed-exp') as HTMLInputElement).value) || 0,
      contractType: (document.getElementById('ed-contract') as HTMLSelectElement).value as StaffMember['contractType'],
      branchName: (document.getElementById('ed-branch') as HTMLInputElement).value.trim(),
      directManager: (document.getElementById('ed-mgr') as HTMLInputElement).value.trim(),
    });
    closeModal();
    showToast('تم حفظ تحديثات الملف الشخصي والتعاقدي');
  });
}

function openAddLeaveModal(member: StaffMember) {
  openModal(
    `تسجيل طلب إجازة · ${member.name}`,
    `
      <div id="lv-err" class="notice-banner notice-danger" style="display: none;" role="alert"></div>
      <div class="form-grid">
        <div class="form-field">
          <label for="lv-type">نوع الإجازة</label>
          <select id="lv-type" class="ctrl">
            <option value="سنوية">سنوية</option>
            <option value="مرضية">مرضية</option>
            <option value="طارئة">طارئة</option>
          </select>
        </div>
        <div class="form-field">
          <label for="lv-status">حالة الطلب</label>
          <select id="lv-status" class="ctrl">
            <option value="معتمدة">معتمدة مباشرة</option>
            <option value="قيد المراجعة">قيد المراجعة</option>
            <option value="مرفوضة">مرفوضة</option>
          </select>
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field"><label for="lv-start">من تاريخ</label><input id="lv-start" type="date" class="ctrl tabular-nums" value="2026-12-18" /></div>
        <div class="form-field"><label for="lv-end">إلى تاريخ</label><input id="lv-end" type="date" class="ctrl tabular-nums" value="2026-12-19" /></div>
      </div>
      <div class="form-field"><label for="lv-days">عدد الأيام</label><input id="lv-days" type="number" class="ctrl tabular-nums" min="1" max="30" value="2" /></div>
      <div class="form-field"><label for="lv-reason">سبب الإجازة *</label><input id="lv-reason" type="text" class="ctrl" placeholder="مثال: ظرف عائلي / تقرير طبي" /></div>
      <button type="button" class="btn btn-primary" id="lv-save-btn">اعتماد وتسجيل الإجازة</button>
    `
  );
  document.getElementById('lv-save-btn')?.addEventListener('click', () => {
    const errEl = document.getElementById('lv-err') as HTMLElement;
    const res = store.addStaffLeaveRequest({
      staffId: member.id,
      leaveType: (document.getElementById('lv-type') as HTMLSelectElement).value as StaffLeaveRequest['leaveType'],
      status: (document.getElementById('lv-status') as HTMLSelectElement).value as StaffLeaveRequest['status'],
      startDate: (document.getElementById('lv-start') as HTMLInputElement).value,
      endDate: (document.getElementById('lv-end') as HTMLInputElement).value,
      days: Number((document.getElementById('lv-days') as HTMLInputElement).value),
      reason: (document.getElementById('lv-reason') as HTMLInputElement).value,
    });
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر تسجيل الإجازة';
      return;
    }
    closeModal();
    showToast('تم تسجيل طلب الإجازة وتحديث رصيد الإجازات');
  });
}

function openAddStaffFinanceModal(member: StaffMember) {
  openModal(
    `تسجيل حركة مالية · ${member.name}`,
    `
      <div id="sfin-err" class="notice-banner notice-danger" style="display: none;" role="alert"></div>
      <div class="form-grid">
        <div class="form-field">
          <label for="sfin-kind">نوع الحركة</label>
          <select id="sfin-kind" class="ctrl">
            <option value="advance">صرف سلفة</option>
            <option value="repayment">سداد قسط سلفة</option>
            <option value="bonus">مكافأة / حافز</option>
            <option value="deduction">خصم تأخر / غياب</option>
          </select>
        </div>
        <div class="form-field">
          <label for="sfin-amt">المبلغ (ر.ي) *</label>
          <input id="sfin-amt" type="number" class="ctrl tabular-nums" min="100" step="500" value="10000" />
        </div>
      </div>
      <div class="form-field"><label for="sfin-title">البيان التفصيلي *</label><input id="sfin-title" type="text" class="ctrl" placeholder="مثال: مكافأة إشراف نشاط أو سداد سلفة" /></div>
      <button type="button" class="btn btn-primary" id="sfin-save-btn">ترحيل الحركة المالية</button>
    `
  );
  document.getElementById('sfin-save-btn')?.addEventListener('click', () => {
    const errEl = document.getElementById('sfin-err') as HTMLElement;
    const res = store.addStaffFinanceItem({
      staffId: member.id,
      date: '2026-12-17',
      kind: (document.getElementById('sfin-kind') as HTMLSelectElement).value as StaffFinancialLedgerItem['kind'],
      amount: Number((document.getElementById('sfin-amt') as HTMLInputElement).value),
      title: (document.getElementById('sfin-title') as HTMLInputElement).value,
    });
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر تسجيل الحركة';
      return;
    }
    closeModal();
    showToast('تم ترحيل الحركة المالية وتحديث الرصيد الصافي');
  });
}

function openEditSalaryModal(member: StaffMember, fin: ReturnType<typeof buildStaffFinanceSummary>) {
  openModal(
    `تعديل هيكل الراتب والبدلات · ${member.name}`,
    `
      <div class="form-grid">
        <div class="form-field"><label for="sal-base">الراتب الأساسي (ر.ي)</label><input id="sal-base" type="number" class="ctrl tabular-nums" min="0" step="1000" value="${fin.baseSalary}" /></div>
        <div class="form-field"><label for="sal-trans">بدل المواصلات (ر.ي)</label><input id="sal-trans" type="number" class="ctrl tabular-nums" min="0" step="500" value="${fin.transportAllowance}" /></div>
      </div>
      <div class="form-grid">
        <div class="form-field"><label for="sal-sup">بدل الإشراف (ر.ي)</label><input id="sal-sup" type="number" class="ctrl tabular-nums" min="0" step="500" value="${fin.supervisionAllowance}" /></div>
        <div class="form-field"><label for="sal-lead">بدل ريادة الفصل (ر.ي)</label><input id="sal-lead" type="number" class="ctrl tabular-nums" min="0" step="500" value="${fin.classLeadershipAllowance}" /></div>
      </div>
      <button type="button" class="btn btn-primary" id="sal-save-btn">اعتماد هيكل الراتب</button>
    `
  );
  document.getElementById('sal-save-btn')?.addEventListener('click', () => {
    store.updateStaffPersonalContract(member.id, {
      salary: Number((document.getElementById('sal-base') as HTMLInputElement).value) || 0,
      allowances: {
        transport: Number((document.getElementById('sal-trans') as HTMLInputElement).value) || 0,
        supervision: Number((document.getElementById('sal-sup') as HTMLInputElement).value) || 0,
        classLeadership: Number((document.getElementById('sal-lead') as HTMLInputElement).value) || 0,
      },
    });
    closeModal();
    showToast('تم تحديث هيكل الراتب والبدلات بنجاح');
  });
}

function openPrintPayslipModal(member: StaffMember, slip: StaffPayrollSlip) {
  const lh = store.state.letterhead;
  openModal(
    `قسيمة راتب شهر ${slip.monthLabel}`,
    `
      <div class="paper-frame" style="padding: 18px;">
        <div style="display: flex; justify-content: space-between; border-bottom: 1.5px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px;">
          <div><strong>${escapeHtml(lh.school)}</strong><br><small>قسيمة راتب رسمية</small></div>
          <div style="text-align: left;"><strong>${escapeHtml(slip.monthLabel)}</strong><br><small>${escapeHtml(member.name)} (${escapeHtml(member.id)})</small></div>
        </div>
        <table class="paper-table">
          <tbody>
            <tr><th>الراتب الأساسي</th><td class="tabular-nums">${slip.basePay.toLocaleString('en-US')} ر.ي</td></tr>
            <tr><th>إجمالي البدلات الثابتة</th><td class="tabular-nums">${slip.allowancesTotal.toLocaleString('en-US')} ر.ي</td></tr>
            <tr><th>بدل حصص الاحتياط</th><td class="tabular-nums">${slip.substitutePay.toLocaleString('en-US')} ر.ي</td></tr>
            <tr><th>المكافآت والحوافز</th><td class="tabular-nums">${slip.bonuses.toLocaleString('en-US')} ر.ي</td></tr>
            <tr><th>الخصومات</th><td class="tabular-nums">-${slip.deductions.toLocaleString('en-US')} ر.ي</td></tr>
            <tr><th>قسط استقطاع السلف</th><td class="tabular-nums">-${slip.advanceInstallment.toLocaleString('en-US')} ر.ي</td></tr>
            <tr><th>صافي الراتب المستحق</th><td class="tabular-nums"><strong>${slip.netPay.toLocaleString('en-US')} ر.ي (${escapeHtml(slip.status)})</strong></td></tr>
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-primary" id="ps-print-btn" style="margin-top: 10px;">${icon('print', 14)}<span>طباعة القسيمة</span></button>
    `,
    '660px'
  );
  document.getElementById('ps-print-btn')?.addEventListener('click', () => {
    const paperEl = document.querySelector<HTMLElement>('.modal-body .paper-frame');
    const printed = printHtmlDocument({
      title: `قسيمة راتب ${slip.monthLabel} - ${member.name}`,
      bodyHtml: paperEl ? paperEl.outerHTML : `<p>${escapeHtml(member.name)}</p>`,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 12,
    });
    showToast(printed ? `تم إرسال قسيمة راتب (${member.name}) للطباعة الفعلية` : 'تعذر فتح نافذة الطباعة');
  });
}

function openAddEvalModal(member: StaffMember, isTeacher: boolean) {
  openModal(
    `إضافة تقييم / دورة / تكريم / تنبيه · ${member.name}`,
    `
      <div id="ev-err" class="notice-banner notice-danger" style="display: none;" role="alert"></div>
      <div class="form-grid">
        <div class="form-field">
          <label for="ev-kind">نوع السجل</label>
          <select id="ev-kind" class="ctrl">
            ${isTeacher ? '<option value="supervision">زيارة إشرافية صفية</option>' : ''}
            <option value="admin_eval">تقييم إداري دوري</option>
            <option value="training">دورة تدريبية</option>
            <option value="appreciation">كتاب شكر وتكريم</option>
            <option value="warning">تنبيه / لفت نظر إداري</option>
          </select>
        </div>
        <div class="form-field"><label for="ev-score">الدرجة / النسبة (إن وجدت)</label><input id="ev-score" type="number" class="ctrl tabular-nums" min="0" max="100" value="95" /></div>
      </div>
      <div class="form-field"><label for="ev-title">العنوان / الموضوع *</label><input id="ev-title" type="text" class="ctrl" placeholder="مثال: زيارة إشرافية أو شهادة تقدير" /></div>
      <div class="form-field"><label for="ev-note">ملاحظات المقيم</label><input id="ev-note" type="text" class="ctrl" placeholder="اختياري" /></div>
      <button type="button" class="btn btn-primary" id="ev-save-btn">حفظ في ملف الأداء</button>
    `
  );
  document.getElementById('ev-save-btn')?.addEventListener('click', () => {
    const errEl = document.getElementById('ev-err') as HTMLElement;
    const scoreVal = Number((document.getElementById('ev-score') as HTMLInputElement).value);
    const kind = (document.getElementById('ev-kind') as HTMLSelectElement).value as StaffEvalItem['kind'];
    const res = store.addStaffEvalEntry({
      staffId: member.id,
      date: '2026-12-17',
      kind,
      title: (document.getElementById('ev-title') as HTMLInputElement).value,
      evaluator: 'أ. عبدالله المنصور (الإدارة)',
      score: kind === 'warning' || kind === 'appreciation' ? undefined : scoreVal,
      note: (document.getElementById('ev-note') as HTMLInputElement).value.trim() || undefined,
    });
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر الحفظ';
      return;
    }
    closeModal();
    showToast('تمت إضافة السجل إلى ملف الأداء والإشراف');
  });
}

function openAddCustodyModal(member: StaffMember) {
  openModal(
    `تسليم عُهدة جديدة · ${member.name}`,
    `
      <div id="cu-err" class="notice-banner notice-danger" style="display: none;" role="alert"></div>
      <div class="form-grid">
        <div class="form-field">
          <label for="cu-cat">تصنيف العُهدة</label>
          <select id="cu-cat" class="ctrl">
            <option value="مفاتيح">مفاتيح</option>
            <option value="جهاز لوحي / لابتوب">جهاز لوحي / لابتوب</option>
            <option value="كتب معلم">كتب معلم</option>
            <option value="أدوات مختبر">أدوات مختبر</option>
            <option value="عهدة إدارية">عهدة إدارية</option>
          </select>
        </div>
        <div class="form-field"><label for="cu-code">الرقم التسلسلي / الكود</label><input id="cu-code" type="text" class="ctrl tabular-nums" placeholder="مثال: KEY-304" /></div>
      </div>
      <div class="form-field"><label for="cu-name">وصف العُهدة المسلمة *</label><input id="cu-name" type="text" class="ctrl" placeholder="مثال: مفتاح معمل الحاسوب + جهاز عرض" /></div>
      <button type="button" class="btn btn-primary" id="cu-save-btn">تسليم وتوثيق العُهدة</button>
    `
  );
  document.getElementById('cu-save-btn')?.addEventListener('click', () => {
    const errEl = document.getElementById('cu-err') as HTMLElement;
    const res = store.addStaffCustodyItem({
      staffId: member.id,
      category: (document.getElementById('cu-cat') as HTMLSelectElement).value as StaffCustodyItem['category'],
      serialOrCode: (document.getElementById('cu-code') as HTMLInputElement).value,
      itemName: (document.getElementById('cu-name') as HTMLInputElement).value,
      deliveredDate: '2026-12-17',
    });
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر التسليم';
      return;
    }
    closeModal();
    showToast('تم تسليم العُهدة وتقييدها على الموظف لإخلاء الطرف');
  });
}

function openAddStaffDocModal(member: StaffMember) {
  openModal(
    `إرفاق وثيقة توظيف · ${member.name}`,
    `
      <div id="sd-err" class="notice-banner notice-danger" style="display: none;" role="alert"></div>
      <div class="form-field">
        <label for="sd-type">نوع الوثيقة</label>
        <select id="sd-type" class="ctrl">
          <option value="هوية / جواز">هوية / جواز</option>
          <option value="شهادة جامعية">شهادة جامعية</option>
          <option value="عقد العمل الموقع">عقد العمل الموقع</option>
          <option value="السيرة الذاتية">السيرة الذاتية</option>
          <option value="شهادة خبرة">شهادة خبرة</option>
        </select>
      </div>
      <div class="form-field"><label for="sd-title">مسمى الوثيقة *</label><input id="sd-title" type="text" class="ctrl" placeholder="مثال: شهادة خبرة مصدقة من مدرسة سابقة" /></div>
      <div class="form-field"><label for="sd-file">اسم الملف المرفق</label><input id="sd-file" type="text" class="ctrl" value="staff_document_2026.pdf" /></div>
      <button type="button" class="btn btn-primary" id="sd-save-btn">أرشفة الوثيقة</button>
    `
  );
  document.getElementById('sd-save-btn')?.addEventListener('click', () => {
    const errEl = document.getElementById('sd-err') as HTMLElement;
    const res = store.addStaffDocument({
      staffId: member.id,
      docType: (document.getElementById('sd-type') as HTMLSelectElement).value as StaffDocumentItem['docType'],
      title: (document.getElementById('sd-title') as HTMLInputElement).value,
      status: 'مكتمل',
      uploadedAt: '2026-12-17',
      fileName: (document.getElementById('sd-file') as HTMLInputElement).value.trim() || 'doc.pdf',
    });
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر الإرفاق';
      return;
    }
    closeModal();
    showToast('تم إرفاق الوثيقة في أرشيف الموظف بنجاح');
  });
}
