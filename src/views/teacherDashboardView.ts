import { cloudSync } from '../core/cloudSync';
import { icon } from '../core/icons';
import { escapeHtml, getSchoolMonthHolidayDays } from '../core/logic';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import {
  BEHAVIOR_TAGS,
  checkUpcomingPeriodAlert,
  computeCurriculumPacing,
  computeTeacherAnalytics,
  computeTeacherPendingTasks,
  getTeacherScopedClasses,
  getTeacherScopedStudents,
  getTeacherScopedSubjects,
  getTeacherTodaySchedule,
  resolveCurrentBellPeriod,
  summarizeAttendanceAlertsForTeacher,
  type BehaviorTagKind,
} from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import type { TeacherRequestKind } from '../core/types';
import { openTeacherSyncModal, openTeacherWhatsAppModal } from './teacherSyncModal';

type ToolTab = 'pacing' | 'roster' | 'homework' | 'analytics' | 'notes' | 'requests' | 'archive';
let activeToolTab: ToolTab = 'pacing';
let selectedLogClass = '';
let selectedAnalyticsSubjectKey = '';
let selectedHomeworkId = '';
let rosterQuery = '';
let periodAlertTimer: number | null = null;
const firedAlertKeys = new Set<string>();

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.46);
  } catch {
    // AudioContext may be blocked until user gesture
  }
}

function syncPeriodAlertWatcher(enabled: boolean, todayPeriods: ReturnType<typeof getTeacherTodaySchedule>) {
  if (periodAlertTimer !== null) {
    window.clearInterval(periodAlertTimer);
    periodAlertTimer = null;
  }
  if (!enabled || typeof window === 'undefined') return;

  const check = () => {
    if (!teacherPortalStore.state.periodAlertsEnabled) {
      if (periodAlertTimer !== null) {
        window.clearInterval(periodAlertTimer);
        periodAlertTimer = null;
      }
      return;
    }
    const trigger = checkUpcomingPeriodAlert(todayPeriods, new Date(), 5);
    if (trigger && !firedAlertKeys.has(trigger.key)) {
      firedAlertKeys.add(trigger.key);
      playGentleChime();
      showToast(trigger.message);
    }
  };
  check();
  periodAlertTimer = window.setInterval(check, 30_000);
}

export function renderTeacherDashboardView(container: HTMLElement) {
  const s = store.state;
  const snap = cloudSync.snapshot;
  const identity = teacherPortalStore.getActiveIdentity();
  const scopedClasses = getTeacherScopedClasses(s.classes, identity);
  const scopedSubjects = getTeacherScopedSubjects(s.subjects, identity);
  const scopedStudents = getTeacherScopedStudents(s.students, identity);

  if (!selectedLogClass || !scopedClasses.some((c) => c.code === selectedLogClass)) {
    selectedLogClass = scopedClasses[0]?.code || identity.assignedGrades[0] || s.classes[0]?.code || '';
  }
  if (!selectedAnalyticsSubjectKey || !scopedSubjects.some((sub) => sub.key === selectedAnalyticsSubjectKey)) {
    selectedAnalyticsSubjectKey = scopedSubjects[0]?.key || s.gradebookSchemaKey;
  }

  const activeSubject =
    scopedSubjects.find((sub) => sub.key === selectedAnalyticsSubjectKey) ||
    scopedSubjects[0] ||
    store.getSubjectSchema(s.gradebookSchemaKey);
  const activeSubjectRecord = 'key' in activeSubject ? activeSubject : s.subjects[0];

  const nowClock = resolveCurrentBellPeriod(s.periodConfig, new Date());
  const todayPeriods = getTeacherTodaySchedule({
    timetable: s.timetable,
    classes: s.classes,
    periodConfig: s.periodConfig,
    identity,
    dayIndex: nowClock.dayIndex,
    currentPeriodNumber: nowClock.currentPeriodNumber,
  });
  syncPeriodAlertWatcher(teacherPortalStore.state.periodAlertsEnabled, todayPeriods);

  const currentPeriod = todayPeriods.find((p) => p.state === 'current') || todayPeriods[0];
  const nextPeriod = todayPeriods.find((p) => p.state === 'next') || todayPeriods[1];

  const pendingTasks = computeTeacherPendingTasks({
    identity,
    students: s.students,
    gradebookRows: s.gradebookRows,
    subjects: s.subjects,
    rounding: s.gradebookRounding,
    selectedDate: s.selectedAttendanceDate,
    submittedAttendanceDates: s.submittedAttendanceDates,
    offlineQueueCount: s.offlineQueueCount,
    gradebookWorkflow: s.gradebookWorkflow,
  });

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine && !s.isOffline : true;
  const syncTone =
    s.offlineQueueCount > 0 || !isOnline
      ? 'warning'
      : snap.user
        ? 'success'
        : 'info';
  const syncTitle =
    s.offlineQueueCount > 0
      ? `أوفلاين — ${s.offlineQueueCount} تعديلات بانتظار الإرسال`
      : !isOnline
        ? 'وضع أوفلاين — الحفظ محلي آمن'
        : snap.user && snap.status === 'synced'
          ? 'متصل — تمت المزامنة'
          : 'جاهز للعمل أوفلاين ومزامنة الكنترول';

  const holidayDays = getSchoolMonthHolidayDays(s.schoolCalendar, s.selectedAttendanceDate);
  const absenceAlerts = identity.hasAttendanceDuty
    ? summarizeAttendanceAlertsForTeacher(scopedStudents, s.attendance, holidayDays).slice(0, 3)
    : [];

  // Optional tool tab content (Progressive Disclosure)
  let toolBodyHtml = '';

  if (activeToolTab === 'pacing') {
    const classLogs = s.teacherLessonLogs.filter(
      (l) => l.classCode === selectedLogClass && l.subjectKey === activeSubjectRecord.key
    );
    const plan = teacherPortalStore.getOrCreatePlan(activeSubjectRecord.key, selectedLogClass);
    const pacing = computeCurriculumPacing(plan, classLogs);
    const latestLog = classLogs[0];
    const pacingCls =
      pacing.status === 'ahead'
        ? 'status-success'
        : pacing.status === 'behind'
          ? 'status-danger'
          : 'status-info';

    toolBodyHtml = `
      <div class="desk-tile" style="gap:12px;">
        <div class="toolbar" style="gap:10px;">
          <div class="toolbar-group" style="gap:10px; flex-wrap:wrap;">
            <strong>مؤشر إنجاز المنهج (${escapeHtml(activeSubjectRecord.name)})</strong>
            <select id="td-lesson-class" class="ctrl" style="max-width:190px;" aria-label="اختيار الشعبة لمتابعة المنهج">
              ${scopedClasses
                .map(
                  (c) => `<option value="${escapeHtml(c.code)}" ${c.code === selectedLogClass ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                )
                .join('')}
            </select>
            <span class="status-text ${pacingCls}">${escapeHtml(pacing.label)}</span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="td-open-lesson-modal-btn">${icon('plus', 14)}<span>تسجيل درس جديد</span></button>
        </div>
        <div class="progress-track" style="height:10px;">
          <div class="progress-fill" style="width:${pacing.progressPct}%; background:${pacing.status === 'behind' ? 'var(--danger)' : pacing.status === 'ahead' ? 'var(--success)' : 'var(--accent)'};"></div>
        </div>
        <div class="meta-line" style="justify-content:space-between;">
          <span>المنجز: <strong>${pacing.loggedCount} / ${pacing.totalLessons} درس (${pacing.progressPct}%)</strong></span>
          <span>المخطط اليوم: <strong>الدرس ${pacing.expectedNow}</strong></span>
        </div>
        ${
          latestLog
            ? `<div class="notice-banner notice-info">
                <div>
                  <strong>آخر درس مسجل: ${escapeHtml(latestLog.lessonTitle)}</strong>
                  <div class="meta-line"><span>${escapeHtml(latestLog.pageRef)}</span><span class="meta-sep">·</span><span>${escapeHtml(latestLog.date)}</span></div>
                </div>
              </div>`
            : `<div class="meta-line">لم تسجل بعد أين وصلت مع هذه الشعبة. اضغط «تسجيل درس جديد» للبدء.</div>`
        }
        <div class="divided-list">
          ${classLogs
            .slice(0, 8)
            .map(
              (l) => `
            <div class="divided-row">
              <div>
                <strong>درس ${l.lessonIndex}: ${escapeHtml(l.lessonTitle)}</strong>
                <div class="meta-line"><span>${escapeHtml(l.pageRef)}</span><span class="meta-sep">·</span><span>${escapeHtml(l.date)}</span></div>
              </div>
              <button type="button" class="btn btn-sm btn-danger" data-del-lesson="${escapeHtml(l.id)}">حذف</button>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
      ${(() => {
        const subjectUnits = (s.curriculumUnits || []).filter((u) => u.subjectKey === activeSubjectRecord.key);
        const allNodes = subjectUnits.flatMap((u) => u.lessons || []);
        const doneCount = allNodes.filter((n) => n.status === 'completed').length;
        const behindCount = allNodes.filter((n) => n.status === 'behind').length;
        const currentCount = allNodes.filter((n) => n.status === 'current').length;
        const pct = allNodes.length ? Math.round((doneCount / allNodes.length) * 100) : 0;
        return `
          <div class="notice-banner notice-info" style="margin-top: 12px; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
            <div>
              <strong>خلاصة خطة المنهج الموحّدة (${escapeHtml(activeSubjectRecord.name)}):</strong>
              <div class="meta-line">
                <span class="tabular-nums">المنجز: ${doneCount}/${allNodes.length} (${pct}%)</span>
                <span class="meta-sep">·</span>
                <span class="tabular-nums">قيد التدريس: ${currentCount}</span>
                <span class="meta-sep">·</span>
                <span class="tabular-nums ${behindCount ? 'status-danger' : 'status-success'}">متأخر: ${behindCount}</span>
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="td-pacing-roadmap-btn">فتح خريطة المنهج التفاعلية (3D)</button>
          </div>
        `;
      })()}
    `;
  } else if (activeToolTab === 'analytics') {
    const analytics = computeTeacherAnalytics({
      students: s.students,
      gradebookRows: s.gradebookRows,
      subject: activeSubjectRecord,
      rounding: s.gradebookRounding,
      identity,
    });

    toolBodyHtml = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div class="toolbar">
          <div class="toolbar-group">
            <select id="td-analytics-sub" class="ctrl" aria-label="اختيار المادة للتحليل">
              ${scopedSubjects
                .map(
                  (sub) => `<option value="${escapeHtml(sub.key)}" ${sub.key === activeSubjectRecord.key ? 'selected' : ''}>${escapeHtml(sub.name)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="meta-line">
            <span>إجمالي طلابك: <strong>${analytics.totalStudents}</strong></span>
            <span class="meta-sep">·</span>
            <span>متوسط الدرجات: <strong>${analytics.overallAvgPct}%</strong></span>
            <span class="meta-sep">·</span>
            <span>نسبة النجاح: <strong class="${analytics.overallPassRate >= 75 ? 'status-success' : 'status-warning'}">${analytics.overallPassRate}%</strong></span>
          </div>
        </div>

        <div class="bento-equal-2" style="gap:14px;">
          <div class="desk-tile" style="gap:10px;">
            <strong>مقارنة مستوى الشعب في ${escapeHtml(activeSubjectRecord.name)}</strong>
            ${
              analytics.sections.length
                ? analytics.sections
                    .map(
                      (sec) => `
                  <div style="display:flex; flex-direction:column; gap:4px;">
                    <div style="display:flex; justify-content:space-between; font-size:var(--text-sm);">
                      <strong>${escapeHtml(sec.classCode)} (${sec.studentCount} طالب)</strong>
                      <span>${sec.avgEarned} / ${sec.maxTotal} (${sec.avgPct}%) ${sec.deltaFromPrevMonth !== 0 ? `<small class="${sec.deltaFromPrevMonth > 0 ? 'status-success' : 'status-danger'}">${sec.deltaFromPrevMonth > 0 ? `+${sec.deltaFromPrevMonth}` : sec.deltaFromPrevMonth}</small>` : ''}</span>
                    </div>
                    <div class="progress-track">
                      <div class="progress-fill" style="width:${sec.avgPct}%; background:${sec.avgPct >= 75 ? 'var(--success)' : sec.avgPct >= 50 ? 'var(--accent)' : 'var(--danger)'};"></div>
                    </div>
                  </div>
                `
                    )
                    .join('')
                : `<div class="meta-line">لا توجد درجات مرصودة للمقارنة بعد.</div>`
            }
          </div>

          <div class="desk-tile" style="gap:10px;">
            <strong>متابعة المتعثرين والمتفوقين</strong>
            ${
              analytics.allAtRisk.length
                ? `<div class="meta-line status-danger"><strong>بحاجة لمتابعة (${analytics.allAtRisk.length}):</strong></div>
                   <div class="divided-list">
                     ${analytics.allAtRisk
                       .slice(0, 4)
                       .map(
                         (st) => `
                       <div class="divided-row">
                         <span>${escapeHtml(st.name)} · ${escapeHtml(st.grade)} (<strong class="status-danger">${st.pct}%</strong>)</span>
                         <button type="button" class="btn btn-sm btn-warning" data-twa-student="${escapeHtml(st.studentId)}" data-twa-mode="grade">واتساب</button>
                       </div>
                     `
                       )
                       .join('')}
                   </div>`
                : `<div class="meta-line status-success">لا يوجد طلاب متعثرون حالياً في هذه المادة.</div>`
            }
            ${
              analytics.allTop.length
                ? `<div class="meta-line status-success" style="margin-top:6px;"><strong>المتفوقون (${analytics.allTop.length}):</strong></div>
                   <div class="divided-list">
                     ${analytics.allTop
                       .slice(0, 4)
                       .map(
                         (st) => `
                       <div class="divided-row">
                         <span>${escapeHtml(st.name)} · ${escapeHtml(st.grade)} (<strong class="status-success">${st.pct}%</strong>)</span>
                         <button type="button" class="btn btn-sm btn-success" data-twa-student="${escapeHtml(st.studentId)}" data-twa-mode="praise">شكر واتساب</button>
                       </div>
                     `
                       )
                       .join('')}
                   </div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;
  } else if (activeToolTab === 'roster') {
    const q = rosterQuery.trim().toLowerCase();
    const rosterStudents = scopedStudents.filter((st) => {
      if (selectedLogClass && st.grade !== selectedLogClass) return false;
      if (q && !st.name.toLowerCase().includes(q) && !st.id.toLowerCase().includes(q)) return false;
      return true;
    });
    toolBodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div class="toolbar">
          <div class="toolbar-group">
            <select id="td-roster-class" class="ctrl" aria-label="اختيار الشعبة">
              ${scopedClasses
                .map((c) => `<option value="${escapeHtml(c.code)}" ${c.code === selectedLogClass ? 'selected' : ''}>${escapeHtml(c.label)}</option>`)
                .join('')}
            </select>
            <input id="td-roster-search" type="search" class="ctrl" value="${escapeHtml(rosterQuery)}" placeholder="بحث باسم الطالب أو رقمه..." />
          </div>
          <div class="meta-line"><span>العدد: <strong class="tabular-nums">${rosterStudents.length}</strong> طالب</span></div>
        </div>
        ${
          !rosterStudents.length
            ? `<div class="gm-empty-box">لا يوجد طلاب مطابقون للتصفية الحالية.</div>`
            : `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>الطالب</th>
                      <th>رقم الجلوس</th>
                      <th>ملاحظات سلوكية سريعة (تُحفظ بالملف الرسمي)</th>
                      <th>إجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rosterStudents
                      .map((st) => {
                        const counts = teacherPortalStore.getStudentTagCounts(st.id, activeSubjectRecord.key);
                        return `
                          <tr>
                            <td>
                              <strong>${escapeHtml(st.name)}</strong>
                              <div class="meta-line"><span>${escapeHtml(st.grade)}</span><span class="meta-sep">·</span><span>${escapeHtml(st.guardianPhone || '—')}</span></div>
                            </td>
                            <td class="tabular-nums">${st.seat ?? '—'}</td>
                            <td>
                              <div class="toolbar-group" style="gap:4px;">
                                ${BEHAVIOR_TAGS.map(
                                  (tag) => `
                                    <button type="button" class="btn btn-sm ${tag.tone === 'success' ? 'btn-success' : tag.tone === 'danger' ? 'btn-danger' : ''}" data-td-tag="${tag.kind}" data-td-sid="${escapeHtml(st.id)}" title="${escapeHtml(tag.label)}">
                                      ${escapeHtml(tag.shortLabel)}${counts[tag.kind] ? ` (${counts[tag.kind]})` : ''}
                                    </button>
                                  `
                                ).join('')}
                              </div>
                            </td>
                            <td>
                              <div class="toolbar-group" style="gap:4px;">
                                <button type="button" class="btn btn-sm" data-td-open-student="${escapeHtml(st.id)}">الملف</button>
                                <button type="button" class="btn btn-sm btn-warning" data-twa-student="${escapeHtml(st.id)}" data-twa-mode="grade">واتساب</button>
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;
  } else if (activeToolTab === 'homework') {
    const classHw = s.teacherHomework.filter(
      (h) => h.classCode === selectedLogClass && h.subjectKey === activeSubjectRecord.key
    );
    if (!selectedHomeworkId || !classHw.some((h) => h.id === selectedHomeworkId)) {
      selectedHomeworkId = classHw[0]?.id || '';
    }
    const activeHw = classHw.find((h) => h.id === selectedHomeworkId) || null;
    const classStudents = scopedStudents.filter((st) => st.grade === selectedLogClass);
    toolBodyHtml = `
      <div class="bento-equal-2" style="gap:16px;">
        <div class="desk-tile" style="gap:10px;">
          <div class="toolbar" style="gap:8px; flex-wrap:wrap;">
            <div class="toolbar-group" style="gap:8px;">
              <strong>الواجبات والاختبارات القصيرة</strong>
              <select id="td-hw-class" class="ctrl" style="max-width:160px;" aria-label="اختيار الشعبة للواجبات">
                ${scopedClasses.map((c) => `<option value="${escapeHtml(c.code)}" ${c.code === selectedLogClass ? 'selected' : ''}>${escapeHtml(c.code)}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="td-open-hw-modal-btn">${icon('plus', 14)}<span>إضافة واجب / قصير</span></button>
          </div>
          <div class="divided-list">
            ${
              classHw.length
                ? classHw
                    .map(
                      (h) => `
                    <div class="divided-row" style="align-items:center;">
                      <button type="button" class="btn btn-sm ${h.id === selectedHomeworkId ? 'btn-primary' : ''}" data-pick-hw="${escapeHtml(h.id)}" style="text-align:right; flex:1; justify-content:space-between;">
                        <span>${h.kind === 'quiz' ? 'قصير' : 'واجب'}: ${escapeHtml(h.title)}</span>
                        <span class="tabular-nums">${h.completedStudentIds.length}/${classStudents.length}</span>
                      </button>
                      <button type="button" class="btn btn-sm btn-danger" data-del-hw="${escapeHtml(h.id)}">حذف</button>
                    </div>
                  `
                    )
                    .join('')
                : `<div class="meta-line">لا توجد واجبات مسجلة لهذه الشعبة بعد.</div>`
            }
          </div>
        </div>
        <div class="desk-tile" style="gap:10px;">
          <strong>${activeHw ? `متابعة تسليم: ${escapeHtml(activeHw.title)}` : 'اختر واجباً لتحديد المسلمّين'}</strong>
          <div class="meta-line"><span>يُحدّث تلقائياً عمود «الواجبات» في دفتر الدرجات عند التأشير.</span></div>
          ${
            activeHw && classStudents.length
              ? `<div class="divided-list" style="max-height:260px; overflow-y:auto;">
                  ${classStudents
                    .map((st) => {
                      const done = activeHw.completedStudentIds.includes(st.id);
                      return `
                        <label class="divided-row" style="cursor:pointer;">
                          <span style="display:flex;align-items:center;gap:8px;">
                            <input type="checkbox" data-toggle-hw-st="${escapeHtml(st.id)}" ${done ? 'checked' : ''} />
                            <strong>${escapeHtml(st.name)}</strong>
                          </span>
                          <span class="status-text ${done ? 'status-success' : 'meta-line'}">${done ? 'مسلّم' : 'غير مسلّم'}</span>
                        </label>
                      `;
                    })
                    .join('')}
                </div>`
              : `<div class="meta-line">أضف واجباً أو اختر واجباً من القائمة للبدء.</div>`
          }
        </div>
      </div>
    `;
  } else if (activeToolTab === 'requests') {
    const myRequests = s.teacherRequests.filter((r) => r.teacherId === identity.staffId);
    const revisionPapers = s.examPapers.filter(
      (p) => p.teacherId === identity.staffId && p.status === 'revision_requested'
    );
    const kindLabels: Record<TeacherRequestKind, string> = {
      leave: 'طلب إجازة',
      gradebook_unlock: 'طلب فتح تعديل الدرجات',
      exam_revision: 'إشعار اختبار',
      substitute: 'إشعار حصة احتياط',
    };
    toolBodyHtml = `
      <div class="desk-tile" style="gap:12px;">
        <div class="toolbar" style="gap:10px;">
          <strong>سجل طلباتي وإشعارات المراجعة (${myRequests.length})</strong>
          <button type="button" class="btn btn-primary btn-sm" id="td-open-req-modal-btn">${icon('plus', 14)}<span>تقديم طلب جديد للإدارة</span></button>
        </div>
        ${
          revisionPapers.length
            ? `<div class="notice-banner notice-warning">
                <div>
                  <strong>أوراق اختبار مطلوب تعديلها (${revisionPapers.length}):</strong>
                  ${revisionPapers.map((p) => `<div class="meta-line"><span>${escapeHtml(p.title)} — ${escapeHtml(p.reviewerNote || 'راجع التوزيع')}</span></div>`).join('')}
                </div>
              </div>`
            : ''
        }
        <div class="divided-list">
          ${
            myRequests.length
              ? myRequests
                  .slice(0, 12)
                  .map(
                    (r) => `
                  <div class="divided-row" style="flex-direction:column; align-items:stretch; gap:4px;">
                    <div style="display:flex; justify-content:space-between; gap:8px;">
                      <strong>${escapeHtml(r.title)}</strong>
                      <span class="status-text ${r.status === 'approved' ? 'status-success' : r.status === 'rejected' ? 'status-danger' : 'status-warning'}">
                        ${r.status === 'approved' ? 'معتمد' : r.status === 'rejected' ? 'مرفوض' : 'قيد المراجعة'}
                      </span>
                    </div>
                    <div class="meta-line"><span>${escapeHtml(kindLabels[r.kind])}</span><span class="meta-sep">·</span><span>${escapeHtml(r.targetDate || r.createdAt)}</span></div>
                    ${r.adminNote ? `<div class="meta-line status-info"><span>رد الإدارة: ${escapeHtml(r.adminNote)}</span></div>` : ''}
                  </div>
                `
                  )
                  .join('')
              : `<div class="meta-line">لا توجد طلبات مرسلة حالياً. اضغط «تقديم طلب جديد للإدارة» للبدء.</div>`
          }
        </div>
      </div>
    `;
  } else if (activeToolTab === 'notes') {
    const notes = s.teacherNotes.filter((n) => n.teacherId === identity.staffId);
    toolBodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div class="toolbar" style="gap:10px;">
          <strong>تذكيراتي السريعة (${notes.length})</strong>
          <button type="button" class="btn btn-primary btn-sm" id="td-open-note-modal-btn">${icon('plus', 14)}<span>إضافة تذكير</span></button>
        </div>

        <div class="divided-list">
          ${
            notes.length
              ? notes
                  .map(
                    (n) => `
                <div class="divided-row">
                  <label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1;">
                    <input type="checkbox" data-toggle-note="${escapeHtml(n.id)}" ${n.done ? 'checked' : ''} />
                    <span style="${n.done ? 'text-decoration:line-through; color:var(--text-muted);' : ''}">
                      <strong>${escapeHtml(n.classCode)}:</strong> ${escapeHtml(n.text)}
                    </span>
                  </label>
                  <button type="button" class="btn btn-sm btn-danger" data-del-note="${escapeHtml(n.id)}">حذف</button>
                </div>
              `
                  )
                  .join('')
              : `<div class="meta-line" style="padding:12px 0;">لا توجد تذكيرات سريعة بعد.</div>`
          }
        </div>
      </div>
    `;
  } else {
    const past = s.staffPastAssignments[identity.staffId] || [];
    toolBodyHtml = `
      <div class="desk-tile" style="gap:10px;">
        <div class="section-head">
          <strong>أرشيفي الشخصي للسنوات الدراسية الماضية (للقراءة فقط)</strong>
          <span class="meta-line">${past.length} سجلات مؤرشفة</span>
        </div>
        ${
          past.length
            ? `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>العام الدراسي</th>
                      <th>المادة</th>
                      <th>الشعبة / الصف</th>
                      <th>النصاب</th>
                      <th>الصفة</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${past
                      .map(
                        (p) => `
                      <tr>
                        <td>${escapeHtml(p.academicYear)}</td>
                        <td><strong>${escapeHtml(p.subject)}</strong></td>
                        <td>${escapeHtml(p.section)}</td>
                        <td class="tabular-nums">${p.hours} حصة</td>
                        <td>${escapeHtml(p.roleLabel)}</td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : `<div class="meta-line">لا توجد سجلات سنوات سابقة محفوظة لهذا الحساب بعد.</div>`
        }
      </div>
    `;
  }

  container.innerHTML = `
    <!-- Clean Teacher Identity Header -->
    <section class="surface-card" style="padding:16px 20px;">
      <div class="toolbar">
        <div>
          <strong style="font-size:var(--text-lg);">مرحباً، ${escapeHtml(identity.displayName)}</strong>
          <div class="meta-line">
            <span>المواد المسندة: <strong>${escapeHtml(identity.assignedSubjects.join('، ') || identity.specialty)}</strong></span>
            <span class="meta-sep">·</span>
            <span>الشعب: <strong>${escapeHtml(identity.assignedGrades.join('، ') || 'الكل')}</strong></span>
            ${identity.isHomeroom ? `<span class="meta-sep">·</span><span class="status-info">رائد صف ${escapeHtml(identity.homeroomGrade || '')}</span>` : ''}
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="td-period-alert-btn" aria-pressed="${teacherPortalStore.state.periodAlertsEnabled}">
            ${icon('alert', 14)}
            <span>منبه الحصص: ${teacherPortalStore.state.periodAlertsEnabled ? 'مفعّل' : 'مغلق'}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- Primary 3 Cards (Simple, Actionable, Uncluttered) -->
    <section class="bento-3col">
      <div class="surface-card" style="gap:10px;">
        <div class="section-head" style="flex-wrap:nowrap; gap:8px;">
          <h2 class="section-title" style="font-size:1.05rem;">جدول حصصي اليوم</h2>
          <button type="button" class="btn btn-sm" style="white-space:nowrap; flex-shrink:0;" id="td-go-schedule">الجدول الكامل</button>
        </div>
        ${nowClock.isWeekend ? `<div class="meta-line status-info">عطلة نهاية الأسبوع (الخميس/الجمعة) — عرض جدول بداية الأسبوع القادم.</div>` : ''}
        ${
          currentPeriod
            ? `<div class="notice-banner notice-info">
                <div>
                  <strong>${nowClock.isWithinSchoolHours ? 'الحصة الحالية' : 'الحصة القادمة'}: ${escapeHtml(currentPeriod.subject)} — ${escapeHtml(currentPeriod.classCode)}</strong>
                  <div class="meta-line"><span>${escapeHtml(currentPeriod.startTime)} – ${escapeHtml(currentPeriod.endTime)}</span><span class="meta-sep">·</span><span>${escapeHtml(currentPeriod.location)}</span></div>
                </div>
              </div>`
            : `<div class="meta-line">لا توجد حصة جارية الآن.</div>`
        }
        ${
          nextPeriod
            ? `<div class="divided-row" style="padding:4px 0;">
                <div>
                  <strong>الحصة القادمة: ${escapeHtml(nextPeriod.subject)} (${escapeHtml(nextPeriod.classCode)})</strong>
                  <div class="meta-line"><span>${escapeHtml(nextPeriod.startTime)} – ${escapeHtml(nextPeriod.endTime)}</span><span class="meta-sep">·</span><span>${escapeHtml(nextPeriod.location)}</span></div>
                </div>
              </div>`
            : `<div class="meta-line">لا توجد حصص إضافية متبقية اليوم.</div>`
        }
      </div>

      <div class="surface-card" style="gap:10px;">
        <div class="section-head" style="flex-wrap:nowrap; gap:8px;">
          <h2 class="section-title" style="font-size:1.05rem;">المهام المعلقة</h2>
          <span class="status-text ${pendingTasks.length ? 'status-warning' : 'status-success'}" style="white-space:nowrap; flex-shrink:0;">
            ${pendingTasks.length === 0 ? 'كل شيء مكتمل' : pendingTasks.length === 1 ? 'مهمة واحدة' : `${pendingTasks.length} مهام`}
          </span>
        </div>
        ${
          pendingTasks.length
            ? `<div class="divided-list">
                ${pendingTasks
                  .map(
                    (t) => `
                  <div class="divided-row" style="flex-wrap:nowrap; gap:10px; align-items:center;">
                    <div style="flex:1; min-width:0;">
                      <strong>${escapeHtml(t.title)}</strong>
                      <div class="meta-line"><span>${escapeHtml(t.subtitle)}</span></div>
                    </div>
                    <button type="button" class="btn btn-sm ${t.severity === 'danger' ? 'btn-danger' : 'btn-primary'}" style="white-space:nowrap; flex-shrink:0;" data-td-task-route="${t.route}">فتح</button>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : `<div class="notice-banner notice-success"><span>ممتاز! جميع درجاتك وحضور اليوم مكتملة ومحدثة.</span></div>`
        }
        ${
          absenceAlerts.length
            ? `<div class="meta-line status-warning" style="margin-top:4px;">
                <span>تنبيه غياب متكرر: ${escapeHtml(absenceAlerts.map((a) => `${a.name} (${a.streak} أيام)`).join('، '))}</span>
              </div>`
            : ''
        }
      </div>

      <div class="surface-card" style="gap:10px;">
        <div class="section-head" style="flex-wrap:nowrap; gap:8px;">
          <h2 class="section-title" style="font-size:1.05rem;">حالة المزامنة</h2>
          <span class="status-text status-${syncTone}" style="white-space:nowrap; flex-shrink:0;">
            ${s.offlineQueueCount > 0 || !isOnline ? 'أوفلاين' : 'متصل'}
          </span>
        </div>
        <div class="notice-banner notice-${syncTone}">
          <span>${escapeHtml(syncTitle)}</span>
        </div>
        <div class="meta-line">
          <span>يدعم الإرسال عبر الإنترنت (Firebase)، رمز QR المحلي، أو ملف .gsync.</span>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-primary btn-sm" id="td-sync-card-btn">مزامنة الآن</button>
          <button type="button" class="btn btn-sm" id="td-go-gradebook">دفتر الدرجات</button>
          ${identity.hasAttendanceDuty ? `<button type="button" class="btn btn-sm" id="td-go-att">تحضير اليوم</button>` : ''}
        </div>
      </div>
    </section>

    <section class="surface-card" style="gap:10px;">
      <div class="section-head" style="flex-wrap:wrap; gap:8px;">
        <div>
          <h2 class="section-title" style="font-size:1.05rem;">بوابة الإعداد الأكاديمي والمناهج</h2>
          <div class="meta-line"><span>إعداد أوراق الاختبارات، متابعة خريطة المنهج التفاعلية (3D)، وإدارة مراجع وكتب المواد</span></div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-primary btn-sm" id="td-goto-exams">إعداد الاختبارات</button>
          <button type="button" class="btn btn-sm" id="td-goto-roadmap">خريطة المنهج 3D</button>
          <button type="button" class="btn btn-sm" id="td-goto-books">الكتب والمراجع</button>
        </div>
      </div>
    </section>

    <!-- Optional Everyday Teacher Tools (Progressive Disclosure Tabs) -->
    <section class="surface-card" style="gap:14px;">
      <div class="toolbar" style="padding-bottom:10px; border-bottom:1px solid var(--border-hairline);">
        <div>
          <h2 class="section-title">أدوات الأستاذ اليومية</h2>
          <div class="meta-line"><span>إضافات اختيارية لتوفير وقتك داخل الفصل — جميعها تعمل بدون إنترنت</span></div>
        </div>
        <div class="responsive-tab-mobile" style="width:100%;">
          <select id="td-tab-select" class="ctrl" style="width:100%;" aria-label="أدوات المعلم الإضافية">
            <option value="pacing" ${activeToolTab === 'pacing' ? 'selected' : ''}>أين وصلنا والمنهج</option>
            <option value="roster" ${activeToolTab === 'roster' ? 'selected' : ''}>طلابي</option>
            <option value="homework" ${activeToolTab === 'homework' ? 'selected' : ''}>الواجبات والقصيرة</option>
            <option value="analytics" ${activeToolTab === 'analytics' ? 'selected' : ''}>تحليل أداء شعبي</option>
            <option value="notes" ${activeToolTab === 'notes' ? 'selected' : ''}>تذكيرات سريعة</option>
            <option value="requests" ${activeToolTab === 'requests' ? 'selected' : ''}>الطلبات والإجازات</option>
            <option value="archive" ${activeToolTab === 'archive' ? 'selected' : ''}>أرشيفي الشخصي</option>
          </select>
        </div>
        <div class="segmented responsive-tab-desktop" role="tablist" aria-label="أدوات المعلم الإضافية" style="flex-wrap:wrap;">
          <button type="button" class="seg-btn ${activeToolTab === 'pacing' ? 'active' : ''}" data-td-tab="pacing">أين وصلنا والمنهج</button>
          <button type="button" class="seg-btn ${activeToolTab === 'roster' ? 'active' : ''}" data-td-tab="roster">طلابي</button>
          <button type="button" class="seg-btn ${activeToolTab === 'homework' ? 'active' : ''}" data-td-tab="homework">الواجبات والقصيرة</button>
          <button type="button" class="seg-btn ${activeToolTab === 'analytics' ? 'active' : ''}" data-td-tab="analytics">تحليل أداء شعبي</button>
          <button type="button" class="seg-btn ${activeToolTab === 'notes' ? 'active' : ''}" data-td-tab="notes">تذكيرات سريعة</button>
          <button type="button" class="seg-btn ${activeToolTab === 'requests' ? 'active' : ''}" data-td-tab="requests">الطلبات والإجازات</button>
          <button type="button" class="seg-btn ${activeToolTab === 'archive' ? 'active' : ''}" data-td-tab="archive">أرشيفي الشخصي</button>
        </div>
      </div>
      ${toolBodyHtml}
    </section>
  `;

  // Wire primary actions
  document.getElementById('td-sync-card-btn')?.addEventListener('click', openTeacherSyncModal);
  document.getElementById('td-go-schedule')?.addEventListener('click', () => store.navigate('staffTimetable'));
  document.getElementById('td-go-gradebook')?.addEventListener('click', () => store.navigate('gradebook'));
  document.getElementById('td-go-att')?.addEventListener('click', () => store.navigate('attendance'));
  document.getElementById('td-goto-exams')?.addEventListener('click', () => store.navigate('teacherExamBuilder'));
  document.getElementById('td-goto-roadmap')?.addEventListener('click', () => store.navigate('curriculumRoadmap'));
  document.getElementById('td-pacing-roadmap-btn')?.addEventListener('click', () => store.navigate('curriculumRoadmap'));
  document.getElementById('td-goto-books')?.addEventListener('click', () => store.navigate('subjectBooks'));

  document.getElementById('td-period-alert-btn')?.addEventListener('click', () => {
    const next = !teacherPortalStore.state.periodAlertsEnabled;
    teacherPortalStore.setPeriodAlerts(next);
    showToast(
      next
        ? 'تم تفعيل منبه الحصص الذكي (تنبيه قبل نهاية الحصة بـ 5 دقائق وقبل التالية)'
        : 'تم إيقاف منبه الحصص'
    );
    renderTeacherDashboardView(container);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-td-task-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = btn.dataset.tdTaskRoute!;
      if (r === 'sync') openTeacherSyncModal();
      else if (r === 'gradebook') store.navigate('gradebook');
      else if (r === 'attendance') store.navigate('attendance');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-td-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeToolTab = btn.dataset.tdTab as ToolTab;
      renderTeacherDashboardView(container);
    });
  });
  document.getElementById('td-tab-select')?.addEventListener('change', (e) => {
    activeToolTab = (e.target as HTMLSelectElement).value as ToolTab;
    renderTeacherDashboardView(container);
  });

  // Wire Lesson Log & Pacing
  document.getElementById('td-lesson-class')?.addEventListener('change', (e) => {
    selectedLogClass = (e.target as HTMLSelectElement).value;
    renderTeacherDashboardView(container);
  });

  document.getElementById('td-open-lesson-modal-btn')?.addEventListener('click', () => {
    const classLogs = s.teacherLessonLogs.filter(
      (l) => l.classCode === selectedLogClass && l.subjectKey === activeSubjectRecord.key
    );
    const plan = teacherPortalStore.getOrCreatePlan(activeSubjectRecord.key, selectedLogClass);
    const pacing = computeCurriculumPacing(plan, classLogs);
    const dialog = openModal(
      'تسجيل درس جديد في دفتر التحضير',
      `
        <form id="td-lesson-modal-form" class="gm-form-stack">
          <div class="form-field">
            <label for="td-lesson-modal-class">الشعبة</label>
            <select id="td-lesson-modal-class" class="ctrl">
              ${scopedClasses
                .map(
                  (c) => `<option value="${escapeHtml(c.code)}" ${c.code === selectedLogClass ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="td-lesson-modal-title">عنوان الدرس اليوم *</label>
            <input id="td-lesson-modal-title" type="text" class="ctrl" placeholder="مثال: المتجهات في المستوى" required />
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="td-lesson-modal-page">رقم الصفحة</label>
              <input id="td-lesson-modal-page" type="text" class="ctrl" placeholder="ص 70 - 74" />
            </div>
            <div class="form-field">
              <label for="td-lesson-modal-idx">رقم الدرس بالخطة</label>
              <input id="td-lesson-modal-idx" type="number" class="ctrl tabular-nums" min="1" max="${plan.totalLessons}" value="${Math.min(plan.totalLessons, pacing.loggedCount + 1)}" />
            </div>
          </div>
          <div class="toolbar" style="justify-content:flex-end;">
            <button type="button" class="btn" id="td-lesson-modal-cancel">إلغاء</button>
            <button type="submit" class="btn btn-primary">حفظ في دفتر التحضير</button>
          </div>
        </form>
      `,
      '500px'
    );
    if (!dialog) return;
    dialog.querySelector('#td-lesson-modal-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#td-lesson-modal-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const classCode = (dialog.querySelector('#td-lesson-modal-class') as HTMLSelectElement).value;
      const lessonTitle = (dialog.querySelector('#td-lesson-modal-title') as HTMLInputElement).value.trim();
      const pageRef = (dialog.querySelector('#td-lesson-modal-page') as HTMLInputElement).value.trim() || '—';
      const lessonIndex = Number((dialog.querySelector('#td-lesson-modal-idx') as HTMLInputElement).value) || 1;
      if (!lessonTitle) return;
      teacherPortalStore.addLessonLog({
        teacherId: identity.staffId,
        classCode,
        subjectKey: activeSubjectRecord.key,
        date: s.selectedAttendanceDate,
        lessonTitle,
        pageRef,
        lessonIndex,
      });
      selectedLogClass = classCode;
      closeModal();
      showToast('تم حفظ الدرس وتحديث مؤشر إنجاز المنهج');
      renderTeacherDashboardView(container);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-del-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      teacherPortalStore.deleteLessonLog(btn.dataset.delLesson!);
      renderTeacherDashboardView(container);
    });
  });

  // Wire Analytics
  document.getElementById('td-analytics-sub')?.addEventListener('change', (e) => {
    selectedAnalyticsSubjectKey = (e.target as HTMLSelectElement).value;
    renderTeacherDashboardView(container);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-twa-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = s.students.find((x) => x.id === btn.dataset.twaStudent);
      if (!st) return;
      const mode = btn.dataset.twaMode as 'grade' | 'praise';
      openTeacherWhatsAppModal({
        student: st,
        kind: mode,
        subjectName: activeSubjectRecord.name,
      });
    });
  });

  // Wire Quick Notes
  document.getElementById('td-open-note-modal-btn')?.addEventListener('click', () => {
    const dialog = openModal(
      'إضافة تذكير سريع',
      `
        <form id="td-note-modal-form" class="gm-form-stack">
          <div class="form-field">
            <label for="td-note-modal-class">الشعبة</label>
            <select id="td-note-modal-class" class="ctrl">
              ${scopedClasses
                .map(
                  (c) => `<option value="${escapeHtml(c.code)}" ${c.code === selectedLogClass ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="td-note-modal-text">نص التذكير *</label>
            <textarea id="td-note-modal-text" class="ctrl" rows="3" placeholder="مثال: غداً اختبار شفهي قصير لشعبة ب أو إحضار وسيلة تعليمية..." required></textarea>
          </div>
          <div class="toolbar" style="justify-content:flex-end;">
            <button type="button" class="btn" id="td-note-modal-cancel">إلغاء</button>
            <button type="submit" class="btn btn-primary">حفظ التذكير</button>
          </div>
        </form>
      `,
      '460px'
    );
    if (!dialog) return;
    dialog.querySelector('#td-note-modal-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#td-note-modal-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const cls = (dialog.querySelector('#td-note-modal-class') as HTMLSelectElement).value;
      const text = (dialog.querySelector('#td-note-modal-text') as HTMLTextAreaElement).value.trim();
      if (!text) return;
      teacherPortalStore.addQuickNote(identity.staffId, cls, text);
      closeModal();
      showToast('تمت إضافة التذكير السريع');
      renderTeacherDashboardView(container);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-toggle-note]').forEach((chk) => {
    chk.addEventListener('change', () => {
      teacherPortalStore.toggleQuickNote(chk.dataset.toggleNote!);
      renderTeacherDashboardView(container);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-del-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      teacherPortalStore.deleteQuickNote(btn.dataset.delNote!);
      renderTeacherDashboardView(container);
    });
  });

  // Wire My Students Roster
  document.getElementById('td-roster-class')?.addEventListener('change', (e) => {
    selectedLogClass = (e.target as HTMLSelectElement).value;
    renderTeacherDashboardView(container);
  });
  document.getElementById('td-roster-search')?.addEventListener('input', (e) => {
    rosterQuery = (e.target as HTMLInputElement).value;
    renderTeacherDashboardView(container);
  });
  container.querySelectorAll<HTMLButtonElement>('[data-td-open-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.openStudentProfile(btn.dataset.tdOpenStudent || '');
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-td-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.tdSid || '';
      const kind = btn.dataset.tdTag as BehaviorTagKind;
      const st = s.students.find((x) => x.id === sid);
      if (!st) return;
      teacherPortalStore.recordBehaviorTag({
        studentId: sid,
        classCode: st.grade,
        subjectKey: activeSubjectRecord.key,
        kind,
      });
      showToast('تم تسجيل الملاحظة السلوكية وإضافتها للملف الرسمي للطالب');
      renderTeacherDashboardView(container);
    });
  });

  // Wire Homework & Quizzes
  document.getElementById('td-hw-class')?.addEventListener('change', (e) => {
    selectedLogClass = (e.target as HTMLSelectElement).value;
    renderTeacherDashboardView(container);
  });
  document.getElementById('td-open-hw-modal-btn')?.addEventListener('click', () => {
    const dialog = openModal(
      'إضافة واجب أو اختبار قصير',
      `
        <form id="td-hw-modal-form" class="gm-form-stack">
          <div class="form-field">
            <label for="td-hw-modal-title">عنوان الواجب أو الاختبار القصير *</label>
            <input id="td-hw-modal-title" type="text" class="ctrl" placeholder="مثال: حل تمارين الوحدة الثانية ص 42" required />
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="td-hw-modal-kind">النوع</label>
              <select id="td-hw-modal-kind" class="ctrl">
                <option value="homework">واجب منزلي</option>
                <option value="quiz">اختبار قصير</option>
              </select>
            </div>
            <div class="form-field">
              <label for="td-hw-modal-due">تاريخ الاستحقاق</label>
              <input id="td-hw-modal-due" type="date" class="ctrl tabular-nums" value="${escapeHtml(s.selectedAttendanceDate)}" />
            </div>
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="td-hw-modal-class">الشعبة</label>
              <select id="td-hw-modal-class" class="ctrl">
                ${scopedClasses
                  .map(
                    (c) => `<option value="${escapeHtml(c.code)}" ${c.code === selectedLogClass ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="form-field">
              <label for="td-hw-modal-max">الدرجة العظمى</label>
              <input id="td-hw-modal-max" type="number" min="1" max="100" class="ctrl tabular-nums" value="10" />
            </div>
          </div>
          <div class="toolbar" style="justify-content:flex-end;">
            <button type="button" class="btn" id="td-hw-modal-cancel">إلغاء</button>
            <button type="submit" class="btn btn-primary">إضافة ومزامنة</button>
          </div>
        </form>
      `,
      '500px'
    );
    if (!dialog) return;
    dialog.querySelector('#td-hw-modal-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#td-hw-modal-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = (dialog.querySelector('#td-hw-modal-title') as HTMLInputElement).value.trim();
      const kind = (dialog.querySelector('#td-hw-modal-kind') as HTMLSelectElement).value as 'homework' | 'quiz';
      const dueDate = (dialog.querySelector('#td-hw-modal-due') as HTMLInputElement).value;
      const classCode = (dialog.querySelector('#td-hw-modal-class') as HTMLSelectElement).value;
      const maxPoints = Number((dialog.querySelector('#td-hw-modal-max') as HTMLInputElement).value) || 10;
      if (!title) return;
      const saved = store.saveTeacherHomework({
        teacherId: identity.staffId,
        classCode,
        subjectKey: activeSubjectRecord.key,
        kind,
        title,
        dueDate,
        maxPoints,
        completedStudentIds: [],
      });
      selectedLogClass = classCode;
      selectedHomeworkId = saved.id;
      closeModal();
      showToast('تم إضافة الواجب بنجاح');
      renderTeacherDashboardView(container);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-pick-hw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedHomeworkId = btn.dataset.pickHw || '';
      renderTeacherDashboardView(container);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-del-hw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteTeacherHomework(btn.dataset.delHw || '');
      renderTeacherDashboardView(container);
    });
  });
  container.querySelectorAll<HTMLInputElement>('[data-toggle-hw-st]').forEach((chk) => {
    chk.addEventListener('change', () => {
      if (!selectedHomeworkId) return;
      store.toggleHomeworkStudentCompletion(selectedHomeworkId, chk.dataset.toggleHwSt || '', true);
      showToast('تم تحديث التسليم ومزامنة درجة الواجب بدفتر الدرجات');
      renderTeacherDashboardView(container);
    });
  });

  document.getElementById('td-open-req-modal-btn')?.addEventListener('click', () => {
    const dialog = openModal(
      'تقديم طلب للإدارة المدرسية',
      `
        <form id="td-req-modal-form" class="gm-form-stack">
          <div class="form-field">
            <label for="td-req-modal-kind">نوع الطلب</label>
            <select id="td-req-modal-kind" class="ctrl">
              <option value="leave">طلب إجازة (مرضية / طارئة / اعتيادية)</option>
              <option value="gradebook_unlock">طلب فتح قفل تعديل الدرجات</option>
              <option value="substitute">اعتذار / ترتيب حصة احتياط</option>
            </select>
          </div>
          <div class="form-field">
            <label for="td-req-modal-title">عنوان الطلب *</label>
            <input id="td-req-modal-title" type="text" class="ctrl" required placeholder="مثال: إجازة طارئة ليوم الأحد" />
          </div>
          <div class="form-field">
            <label for="td-req-modal-date">التاريخ المعني</label>
            <input id="td-req-modal-date" type="date" class="ctrl tabular-nums" value="${escapeHtml(s.selectedAttendanceDate)}" />
          </div>
          <div class="form-field">
            <label for="td-req-modal-details">التفاصيل والسبب</label>
            <textarea id="td-req-modal-details" class="ctrl" rows="3" placeholder="اكتب السبب أو الملاحظة للإدارة..."></textarea>
          </div>
          <div class="toolbar" style="justify-content:flex-end;">
            <button type="button" class="btn" id="td-req-modal-cancel">إلغاء</button>
            <button type="submit" class="btn btn-primary">إرسال الطلب للإدارة</button>
          </div>
        </form>
      `,
      '500px'
    );
    if (!dialog) return;
    dialog.querySelector('#td-req-modal-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#td-req-modal-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const kind = (dialog.querySelector('#td-req-modal-kind') as HTMLSelectElement).value as TeacherRequestKind;
      const title = (dialog.querySelector('#td-req-modal-title') as HTMLInputElement).value.trim();
      const targetDate = (dialog.querySelector('#td-req-modal-date') as HTMLInputElement).value;
      const details = (dialog.querySelector('#td-req-modal-details') as HTMLTextAreaElement).value.trim();
      const res = store.submitTeacherRequest({
        teacherId: identity.staffId,
        teacherName: identity.displayName,
        kind,
        title,
        details,
        targetDate,
        classCode: selectedLogClass,
        subjectKey: activeSubjectRecord.key,
      });
      if (!res.ok) {
        showToast(res.error || 'تعذر إرسال الطلب');
        return;
      }
      closeModal();
      showToast('تم إرسال الطلب إلى إدارة المدرسة بنجاح');
      renderTeacherDashboardView(container);
    });
  });
}
