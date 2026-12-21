import { icon } from '../core/icons';
import {
  ARABIC_WEEKDAYS,
  ATTENDANCE_EXAM_DAY,
  buildDailyBellSchedule,
  calcAttendanceStats,
  calcTeacherPerformanceSummary,
  computeCalendarSummary,
  detectTimetableConflict,
  escapeHtml,
  formatHijriDate,
  getDayOfWeek,
  getMonthDaysMeta,
  getSchoolMonthHolidayDays,
  getSubjectsForGrade,
  getWorkDaysFromCalendar,
  isDateHolidayOrWeekend,
} from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  printHtmlDocument,
} from '../core/printEngine';
import { openQuickEntryModal } from '../core/quickEntryModal';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import { getTeacherScopedClasses, getTeacherScopedStudents } from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import type { AttendanceCode, TeacherAttendanceStatus } from '../core/types';

type AttendanceTab = 'rollcall' | 'timetable' | 'calendar' | 'teachers';
type AttendanceDomainMode = 'students' | 'staffAttendance' | 'staffTimetable';

let activeMode: AttendanceDomainMode = 'students';
let activeTab: AttendanceTab = 'rollcall';
let rollcallMode: 'quick' | 'period' | 'monthly' = 'quick';
let selectedClassFilter = 'all';
let selectedPeriodNum = 1;
let timetableViewMode: 'class' | 'teacher' = 'class';
let selectedTimetableTarget = '';

const STATUS_LABELS: Record<AttendanceCode, string> = { P: 'ح', A: 'غ', E: 'ع', L: 'ذ' };
const CYCLE_ORDER: AttendanceCode[] = ['P', 'A', 'E', 'L'];

const TEACHER_STATUS_META: Record<TeacherAttendanceStatus, { label: string; cls: string }> = {
  present: { label: 'حاضر في الموعد', cls: 'status-success' },
  late: { label: 'متأخر', cls: 'status-warning' },
  excused: { label: 'غائب بعذر', cls: 'status-info' },
  absent: { label: 'غائب بدون عذر', cls: 'status-danger' },
  leave: { label: 'إجازة معتمدة', cls: 'status-purple' },
};

export function renderStudentAttendanceView(container: HTMLElement) {
  activeMode = 'students';
  if (activeTab !== 'rollcall' && activeTab !== 'calendar') {
    activeTab = 'rollcall';
  }
  renderAttendanceView(container);
}

export function renderStaffAttendanceView(container: HTMLElement) {
  activeMode = 'staffAttendance';
  activeTab = 'teachers';
  renderAttendanceView(container);
}

export function renderStaffTimetableView(container: HTMLElement) {
  activeMode = 'staffTimetable';
  activeTab = 'timetable';
  renderAttendanceView(container);
}

export function renderAttendanceView(container: HTMLElement) {
  const s = store.state;
  const selectedDate = s.selectedAttendanceDate;
  const dateStatus = isDateHolidayOrWeekend(selectedDate, s.schoolCalendar);
  const dow = getDayOfWeek(selectedDate);
  const dayName = dow >= 0 ? ARABIC_WEEKDAYS[dow] : '';
  const bellSchedule = buildDailyBellSchedule(s.periodConfig);
  const workDays = getWorkDaysFromCalendar(s.schoolCalendar);

  const resolvedTab: AttendanceTab =
    activeMode === 'staffAttendance'
      ? 'teachers'
      : activeMode === 'staffTimetable'
        ? 'timetable'
        : activeTab === 'calendar'
          ? 'calendar'
          : 'rollcall';

  let bodyHtml = '';
  let toolbarLeadingHtml = '';

  const isTeacher = teacherPortalStore.isTeacherMode();

  if (activeMode === 'students') {
    toolbarLeadingHtml = isTeacher
      ? `
        <div class="toolbar-group">
          <span class="status-text status-info">${icon('attendance', 15)} التحضير اليومي السريع لشعبتك (${escapeHtml(selectedDate)})</span>
        </div>
      `
      : `
        <div class="segmented" role="tablist" aria-label="أقسام حضور وغياب الطلاب">
          <button type="button" class="seg-btn ${resolvedTab === 'rollcall' ? 'active' : ''}" data-att-tab="rollcall">1. تحضير الطلاب (${escapeHtml(selectedDate)})</button>
          <button type="button" class="seg-btn ${resolvedTab === 'calendar' ? 'active' : ''}" data-att-tab="calendar">2. السنة الدراسية والعطل والإجازات</button>
        </div>
      `;
  } else if (activeMode === 'staffAttendance') {
    toolbarLeadingHtml = `
      <div class="toolbar-group">
        <span class="status-text status-info">${icon('staff', 15)} شؤون المدرسين والكادر · حضور وأداء المعلمين والمناوبة</span>
        <button type="button" class="btn btn-sm" id="att-jump-staff-dir">دليل المدرسين والكادر</button>
        <button type="button" class="btn btn-sm" id="att-jump-staff-tt">الجدول الأسبوعي</button>
      </div>
    `;
  } else {
    toolbarLeadingHtml = `
      <div class="toolbar-group">
        <span class="status-text status-info">${icon('timetable', 15)} شؤون المدرسين والكادر · الجدول الأسبوعي ومدة الحصص</span>
        <button type="button" class="btn btn-sm" id="att-jump-staff-dir">دليل المدرسين والكادر</button>
        <button type="button" class="btn btn-sm" id="att-jump-staff-att">حضور وأداء المدرسين</button>
      </div>
    `;
  }

  if (resolvedTab === 'rollcall') {
    bodyHtml = renderRollcallTab(selectedDate, dayName, dateStatus);
  } else if (resolvedTab === 'timetable') {
    bodyHtml = renderTimetableTab(bellSchedule, workDays);
  } else if (resolvedTab === 'calendar') {
    bodyHtml = renderCalendarTab();
  } else {
    bodyHtml = renderTeachersTab(selectedDate, dayName, dateStatus, workDays);
  }

  container.innerHTML = `
    <section class="toolbar">
      ${toolbarLeadingHtml}
      <div class="meta-line">
        <span>العام الدراسي: <strong>${escapeHtml(s.schoolCalendar.academicYearLabel)}</strong></span>
        <span class="meta-sep">·</span>
        <span class="tabular-nums">${escapeHtml(s.schoolCalendar.startDate)} &larr; ${escapeHtml(s.schoolCalendar.endDate)}</span>
        ${
          s.schoolCalendar.showHijriDates !== false && formatHijriDate(selectedDate)
            ? `<span class="meta-sep">·</span><span>${escapeHtml(formatHijriDate(selectedDate))}</span>`
            : ''
        }
      </div>
    </section>

    ${bodyHtml}
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-att-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.attTab as AttendanceTab;
      renderAttendanceView(container);
    });
  });

  document.getElementById('att-jump-staff-dir')?.addEventListener('click', () => store.navigate('staff'));
  document.getElementById('att-jump-staff-tt')?.addEventListener('click', () => store.navigate('staffTimetable'));
  document.getElementById('att-jump-staff-att')?.addEventListener('click', () => store.navigate('staffAttendance'));

  if (resolvedTab === 'rollcall') {
    wireRollcallEvents(container, selectedDate, dateStatus.isOff);
  } else if (resolvedTab === 'timetable') {
    wireTimetableEvents(container, bellSchedule);
  } else if (resolvedTab === 'calendar') {
    wireCalendarEvents(container);
  } else {
    wireTeachersEvents(container, selectedDate);
  }
}

/* ============================================================================
   TAB 1: STUDENT ATTENDANCE WITH DATE PICKER + DYNAMIC CALENDAR HOLIDAYS
   ============================================================================ */
function renderRollcallTab(
  selectedDate: string,
  dayName: string,
  dateStatus: { isOff: boolean; reason?: string; kind?: string }
): string {
  const s = store.state;
  const isTeacher = teacherPortalStore.isTeacherMode();
  const teacherIdentity = isTeacher ? teacherPortalStore.getActiveIdentity() : null;
  const scopedClasses = teacherIdentity
    ? getTeacherScopedClasses(s.classes, teacherIdentity)
    : s.classes;
  if (selectedClassFilter !== 'all' && !scopedClasses.some((c) => c.code === selectedClassFilter)) {
    selectedClassFilter = 'all';
  }
  const activeStudentsAll = teacherIdentity
    ? getTeacherScopedStudents(s.students, teacherIdentity)
    : s.students.filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد');
  const activeFiltered = activeStudentsAll.filter(
    (st) => selectedClassFilter === 'all' || st.grade === selectedClassFilter
  );

  const consec3: string[] = [];
  const consec5: string[] = [];
  const lateWarns: string[] = [];
  const examAbsentees: string[] = [];

  const holidayDays = getSchoolMonthHolidayDays(s.schoolCalendar, selectedDate);

  for (const st of activeStudentsAll) {
    const rec = s.attendance[st.id]?.records || {};
    const stats = calcAttendanceStats(st, rec, undefined, undefined, holidayDays);
    if (stats.maxConsecA >= 5 || stats.A >= 8) consec5.push(st.name);
    else if (stats.maxConsecA >= 3) consec3.push(st.name);
    if (stats.L >= 3) lateWarns.push(`${st.name} (${stats.L})`);
    if (stats.examAbsent) examAbsentees.push(st.name);
  }

  const isSubmitted =
    Boolean(s.submittedAttendanceDates[selectedDate]) ||
    (selectedDate === '2026-12-16' && s.rollCallSubmitted);

  const yearMonth = selectedDate.slice(0, 7);
  const monthDays = getMonthDaysMeta(yearMonth, s.schoolCalendar);
  const selectedDayNum = Number.parseInt(selectedDate.slice(8, 10), 10);

  return `
    <!-- Rule-Based Escalation Ladder -->
    <section class="bento-3col">
      <div class="surface-card">
        <div class="status-text status-warning">${icon('alert', 15)} مستوى 1 · غياب 3 أيام متصلة</div>
        <div style="font-size: var(--text-sm);">${consec3.length ? escapeHtml(consec3.join('، ')) : 'لا توجد حالات حالياً'}</div>
        ${consec3.length ? `<button type="button" class="btn btn-sm btn-warning" id="att-whatsapp-btn">إرسال استفسار لولي الأمر</button>` : ''}
      </div>

      <div class="surface-card">
        <div class="status-text status-danger">${icon('alert', 15)} مستوى 2 · إنذار أول (5 أيام)</div>
        <div style="font-size: var(--text-sm);">${consec5.length ? escapeHtml(consec5.join('، ')) : 'لا توجد حالات حالياً'}</div>
        ${consec5.length ? `<button type="button" class="btn btn-sm btn-danger" id="att-warn-print-btn">توليد إنذار الانقطاع</button>` : ''}
      </div>

      <div class="surface-card">
        <div class="status-text status-info">${icon('refresh', 15)} التأخر ومزامنة الاختبارات</div>
        <div class="meta-line">
          <span>تأخرات (3+): ${escapeHtml(lateWarns.join('، ') || 'لا يوجد')}</span>
          <span class="meta-sep">·</span>
          <span>غائب اختبار (14/12): ${escapeHtml(examAbsentees.join('، ') || 'لا يوجد')}</span>
        </div>
        <button type="button" class="btn btn-sm" id="att-sync-grades-btn">مزامنة مع دفتر الدرجات</button>
      </div>
    </section>

    <!-- Main Attendance Card with Date Picker -->
    <section class="surface-card">
      <div class="toolbar">
        <div class="toolbar-group">
          <div class="form-field" style="gap: 2px;">
            <label for="att-date-picker">تاريخ التحضير</label>
            <input id="att-date-picker" type="date" class="ctrl tabular-nums" value="${escapeHtml(selectedDate)}" aria-label="اختيار تاريخ التحضير" />
          </div>
          <div class="form-field" style="gap: 2px;">
            <label for="att-class-filter">الفصل / الشعبة</label>
            <select id="att-class-filter" class="ctrl" aria-label="تصفية حسب الفصل">
              <option value="all" ${selectedClassFilter === 'all' ? 'selected' : ''}>${isTeacher ? 'شعبي المسندة' : 'كل الفصول'} (${activeStudentsAll.length})</option>
              ${scopedClasses
                .map((c) => `<option value="${escapeHtml(c.code)}" ${selectedClassFilter === c.code ? 'selected' : ''}>${escapeHtml(c.label)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="segmented" role="tablist" aria-label="نمط عرض الحضور" style="align-self: flex-end;">
            <button type="button" class="seg-btn ${rollcallMode === 'quick' ? 'active' : ''}" id="mode-quick-btn">تحضير اليوم</button>
            <button type="button" class="seg-btn ${rollcallMode === 'period' ? 'active' : ''}" id="mode-period-btn">تحضير الحصة</button>
            <button type="button" class="seg-btn ${rollcallMode === 'monthly' ? 'active' : ''}" id="mode-monthly-btn">كشف الشهر (${escapeHtml(yearMonth)})</button>
          </div>
          ${
            rollcallMode === 'period'
              ? `<div class="form-field" style="gap: 2px;">
                  <label for="att-period-sel">رقم الحصة</label>
                  <select id="att-period-sel" class="ctrl">
                    ${Array.from({ length: Math.max(1, s.periodConfig.periodsPerDay || 7) }, (_, i) => i + 1)
                      .map((p) => `<option value="${p}" ${selectedPeriodNum === p ? 'selected' : ''}>الحصة ${p}</option>`)
                      .join('')}
                  </select>
                </div>`
              : ''
          }
        </div>

        <div class="toolbar-group" style="align-self: flex-end;">
          <button type="button" class="btn btn-sm" id="att-quick-entry-btn">ملف شهر طالب</button>
          <button type="button" class="btn btn-success btn-sm" id="att-mark-all-btn" ${dateStatus.isOff ? 'disabled' : ''}>تحضير الكل كحاضر</button>
          <button type="button" class="btn btn-primary btn-sm" id="att-submit-btn" ${dateStatus.isOff ? 'disabled' : ''}>اعتماد إقرار الرصد</button>
          <button type="button" class="btn btn-warning btn-sm" id="att-gatepass-btn" ${dateStatus.isOff ? 'disabled' : ''}>إذن خروج مبكر</button>
        </div>
      </div>

      ${
        isTeacher
          ? `<div class="notice-banner notice-info" style="padding:10px 14px; font-size:0.9rem;">
              <span>جميع الطلاب <strong>«حاضر»</strong> تلقائياً — اضغط فقط على الطالب الغائب أو المستأذن لتوفير وقت الحصة.</span>
            </div>`
          : ''
      }

      ${
        dateStatus.isOff
          ? `
        <div class="notice-banner notice-warning" id="att-holiday-banner">
          <div>
            <strong>${escapeHtml(dayName)} (${escapeHtml(selectedDate)}) — يوم غير دراسي</strong>
            <div class="meta-line"><span>${escapeHtml(dateStatus.reason || 'إجازة رسمية')} — لا يُسمح برصد تحضير منتظم في هذا التاريخ.</span></div>
          </div>
          ${!isTeacher ? `<button type="button" class="btn btn-sm" id="att-goto-calendar-btn">إدارة العطل والتقويم</button>` : ''}
        </div>
      `
          : `
        <div class="notice-banner ${isSubmitted ? 'notice-success' : 'notice-info'}">
          <div>
            <strong>${escapeHtml(dayName)} · <span class="tabular-nums">${escapeHtml(selectedDate)}</span></strong>
            <span class="meta-sep">·</span>
            <span>${isSubmitted ? 'تم اعتماد إقرار الحضور لهذا اليوم' : 'يوم دوام دراسي نشط — بانتظار اعتماد الإقرار'}</span>
          </div>
          <span class="tabular-nums">${activeFiltered.length} طالب في القائمة</span>
        </div>
      `
      }

      <div class="meta-line" style="padding: 8px 12px; background: var(--surface-subtle); border-radius: var(--radius-sm);">
        <span class="status-success">ح: حاضر</span><span class="meta-sep">·</span>
        <span class="status-danger">غ: غائب بدون عذر</span><span class="meta-sep">·</span>
        <span class="status-info">ع: غائب بعذر</span><span class="meta-sep">·</span>
        <span class="status-warning">ذ: تأخر / إذن خروج</span><span class="meta-sep">·</span>
        <span>يُربط الرصد تلقائياً بتقويم العطل والإجازات</span>
      </div>

      ${
        rollcallMode === 'period'
          ? `
          <div class="notice-banner notice-info" style="margin-bottom:10px;">
            <span><strong>تحضير الحصة ${selectedPeriodNum}</strong> (${escapeHtml(selectedDate)}) — يُحفظ منفصلاً لكل حصة ولا يستبدل التحضير اليومي العام للمدرسة.</span>
          </div>
          <div class="divided-list">
            ${
              activeFiltered.length
                ? activeFiltered
                    .map((st) => {
                      const pKey = `${selectedDate}__${st.grade}__P${selectedPeriodNum}`;
                      const cur: AttendanceCode = s.periodAttendance[pKey]?.[st.id] || 'P';
                      return `
                        <div class="divided-row">
                          <div>
                            <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
                            <div class="meta-line"><span>${escapeHtml(st.grade)}</span><span class="meta-sep">·</span><span>الحصة ${selectedPeriodNum}</span></div>
                          </div>
                          <div class="segmented" role="group" aria-label="حالة حضور الحصة لـ ${escapeHtml(st.name)}">
                            ${CYCLE_ORDER.map(
                              (code) => `<button type="button" class="seg-btn ${cur === code ? 'active' : ''}" data-period-att-st="${escapeHtml(st.id)}" data-period-att-grade="${escapeHtml(st.grade)}" data-period-att-code="${code}">${STATUS_LABELS[code]}</button>`
                            ).join('')}
                          </div>
                        </div>
                      `;
                    })
                    .join('')
                : `<div class="gm-empty-box">لا يوجد طلاب في الشعبة المختارة.</div>`
            }
          </div>
        `
          : rollcallMode === 'quick'
          ? `
          <div class="divided-list">
            ${
              activeFiltered.length
                ? activeFiltered
                    .map((st) => {
                      const rec = s.attendance[st.id]?.records || {};
                      const cur = store.getStudentAttendanceForDate(st.id, selectedDate);
                      const note = s.datedAttendanceNotes[selectedDate]?.[st.id] || '';
                      const stats = calcAttendanceStats(st, rec, undefined, undefined, holidayDays);
                      return `
                <div class="divided-row">
                  <div>
                    <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
                    <div class="meta-line">
                      <span>${escapeHtml(st.grade)}</span><span class="meta-sep">·</span>
                      <span class="tabular-nums">المواظبة: ${stats.pct}%</span><span class="meta-sep">·</span>
                      <span class="tabular-nums ${stats.behaviorScore < 90 ? 'status-danger' : 'status-success'}">السلوك: ${stats.behaviorScore}/100</span>
                      ${note ? `<span class="meta-sep">·</span><span>${escapeHtml(note)}</span>` : ''}
                    </div>
                  </div>
                  <div class="toolbar-group" role="group" aria-label="حالة حضور ${escapeHtml(st.name)} بتاريخ ${escapeHtml(selectedDate)}">
                    <button type="button" class="btn btn-sm ${cur === 'P' ? 'btn-success' : ''}" data-att-id="${st.id}" data-att-code="P" ${dateStatus.isOff ? 'disabled' : ''}>حاضر</button>
                    <button type="button" class="btn btn-sm ${cur === 'A' ? 'btn-danger' : ''}" data-att-id="${st.id}" data-att-code="A" ${dateStatus.isOff ? 'disabled' : ''}>غائب</button>
                    <button type="button" class="btn btn-sm ${cur === 'E' ? 'btn-primary' : ''}" data-att-id="${st.id}" data-att-code="E" ${dateStatus.isOff ? 'disabled' : ''}>بعذر</button>
                    <button type="button" class="btn btn-sm ${cur === 'L' ? 'btn-warning' : ''}" data-att-id="${st.id}" data-att-code="L" ${dateStatus.isOff ? 'disabled' : ''}>تأخر / إذن</button>
                  </div>
                </div>
              `;
                    })
                    .join('')
                : `<div class="meta-line" style="padding: 18px; justify-content: center;">لا يوجد طلاب نشطون في الفصل المختار</div>`
            }
          </div>
        `
          : `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="sticky-right">الطالب</th>
                  ${monthDays
                    .map(
                      (d) =>
                        `<th title="${escapeHtml(d.reason || d.dateStr)}" style="text-align: center; ${
                          d.day === selectedDayNum ? 'background: var(--accent-soft); color: var(--accent);' : ''
                        }">${d.day}${yearMonth === '2026-12' && d.day === ATTENDANCE_EXAM_DAY ? '*' : ''}</th>`
                    )
                    .join('')}
                  <th>ح</th>
                  <th>غ</th>
                  <th>النسبة</th>
                </tr>
              </thead>
              <tbody>
                ${s.students
                  .filter((st) => selectedClassFilter === 'all' || st.grade === selectedClassFilter)
                  .map((st) => {
                    const rec = s.attendance[st.id]?.records || {};
                    const stats = calcAttendanceStats(st, rec, undefined, undefined, holidayDays);
                    const cells = monthDays
                      .map((dm) => {
                        const isOut =
                          yearMonth === '2026-12' &&
                          (dm.day < st.enrolledDay || (st.excludedDay !== null && dm.day >= st.excludedDay));
                        if (dm.isOff || isOut) {
                          return `<td style="text-align: center;"><button type="button" class="matrix-cell-btn" disabled title="${escapeHtml(dm.reason || 'غير متاح')}" aria-label="يوم ${dm.day} غير متاح">—</button></td>`;
                        }
                        const code = store.getStudentAttendanceForDate(st.id, dm.dateStr);
                        const cls =
                          code === 'P' ? 'cell-ok' : code === 'A' ? 'cell-danger' : code === 'E' ? 'cell-info' : 'cell-warn';
                        return `<td style="text-align: center;"><button type="button" class="matrix-cell-btn ${cls}" data-cell-student="${st.id}" data-cell-date="${dm.dateStr}" data-cell-day="${dm.day}" aria-label="${escapeHtml(st.name)} يوم ${dm.day}">${STATUS_LABELS[code]}</button></td>`;
                      })
                      .join('');
                    return `
                    <tr>
                      <td class="sticky-right">
                        <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
                        <div class="meta-line"><span>${escapeHtml(st.status)}</span></div>
                      </td>
                      ${cells}
                      <td class="tabular-nums status-success"><strong>${stats.P}</strong></td>
                      <td class="tabular-nums status-danger"><strong>${stats.A}</strong></td>
                      <td class="tabular-nums"><strong>${stats.pct}%</strong></td>
                    </tr>
                  `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        `
      }
    </section>
  `;
}

function wireRollcallEvents(container: HTMLElement, selectedDate: string, isDateOff: boolean) {
  const s = store.state;
  const activeStudentsAll = s.students.filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد');
  const activeFiltered = activeStudentsAll.filter(
    (st) => selectedClassFilter === 'all' || st.grade === selectedClassFilter
  );

  const datePicker = document.getElementById('att-date-picker') as HTMLInputElement | null;
  datePicker?.addEventListener('change', () => {
    if (!datePicker.value) return;
    store.update((draft) => {
      draft.selectedAttendanceDate = datePicker.value;
    });
  });

  document.getElementById('att-class-filter')?.addEventListener('change', (e) => {
    selectedClassFilter = (e.target as HTMLSelectElement).value;
    renderAttendanceView(container);
  });

  document.getElementById('att-goto-calendar-btn')?.addEventListener('click', () => {
    activeTab = 'calendar';
    renderAttendanceView(container);
  });

  document.getElementById('mode-quick-btn')?.addEventListener('click', () => {
    rollcallMode = 'quick';
    renderAttendanceView(container);
  });
  document.getElementById('mode-period-btn')?.addEventListener('click', () => {
    rollcallMode = 'period';
    renderAttendanceView(container);
  });
  document.getElementById('mode-monthly-btn')?.addEventListener('click', () => {
    rollcallMode = 'monthly';
    renderAttendanceView(container);
  });
  document.getElementById('att-period-sel')?.addEventListener('change', (e) => {
    selectedPeriodNum = Number((e.target as HTMLSelectElement).value) || 1;
    renderAttendanceView(container);
  });
  container.querySelectorAll<HTMLButtonElement>('[data-period-att-st]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isDateOff) {
        showToast('هذا التاريخ يوم عطلة/إجازة رسمية');
        return;
      }
      const sid = btn.dataset.periodAttSt || '';
      const grade = btn.dataset.periodAttGrade || '';
      const code = btn.dataset.periodAttCode as AttendanceCode;
      store.setPeriodAttendanceCode(selectedDate, grade, selectedPeriodNum, sid, code);
      renderAttendanceView(container);
    });
  });

  document.getElementById('att-whatsapp-btn')?.addEventListener('click', () => {
    showToast('تم تجهيز رسالة استفسار واتساب لأولياء أمور الطلاب المتغيبين');
  });
  document.getElementById('att-warn-print-btn')?.addEventListener('click', () => {
    const holidayDays = getSchoolMonthHolidayDays(store.state.schoolCalendar, selectedDate);
    const flagged = activeFiltered
      .map((st) => ({ st, stats: calcAttendanceStats(st, store.state.attendance[st.id]?.records || {}, undefined, undefined, holidayDays) }))
      .filter((x) => x.stats.maxConsecA >= 3);
    const listToPrint = flagged.length ? flagged : activeFiltered.slice(0, 1).map((st) => ({ st, stats: calcAttendanceStats(st, store.state.attendance[st.id]?.records || {}, undefined, undefined, holidayDays) }));
    if (!listToPrint.length) {
      showToast('لا يوجد طلاب في القائمة الحالية لإصدار إنذار');
      return;
    }
    const bodyHtml = listToPrint
      .map(
        ({ st, stats }) => `
        <div class="pd-page-break" style="border:1.5px solid #0f172a;border-radius:8px;padding:18px;margin-bottom:14px;">
          ${buildOfficialHeaderHtml({
            letterhead: store.state.letterhead,
            title: 'إنذار غياب رسمي (انقطاع متواصل عن الدراسة)',
            subtitle: `التاريخ المرجعي: ${selectedDate} · الصف: ${st.grade}`,
            refCode: `WARN-${st.id.toUpperCase()}`,
          })}
          <p style="font-size:0.94rem;line-height:2;margin:16px 0;">
            المكرم ولي أمر الطالب/ة <strong>${escapeHtml(st.name)}</strong> (${escapeHtml(st.id)})، تحية طيبة وبعد:<br/>
            نود إشعاركم بأن نجلَكم قد تجاوز الحد المسموح به للغياب المتواصل بواقع <strong class="tabular-nums">${stats.maxConsecA}</strong> أيام متتالية (نسبة الحضور الحالية: <strong class="tabular-nums">${stats.pct}%</strong>).
            نرجو مراجعة إدارة المدرسة بشكل عاجل خلال 48 ساعة لتقديم العذر الرسمي وتفادي الإجراءات النظامية.
          </p>
          ${buildOfficialFooterHtml(['مراقب الدور', 'وكيل شؤون الطلاب', 'مدير المدرسة'], true)}
        </div>
      `
      )
      .join('');
    printHtmlDocument({
      title: `إنذارات الغياب (${listToPrint.length})`,
      bodyHtml,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 12,
    });
    showToast(`تم تجهيز ${listToPrint.length} إنذار غياب رسمي للطباعة الفعلية`);
  });
  document.getElementById('att-sync-grades-btn')?.addEventListener('click', () => {
    store.navigate('gradebook');
  });

  document.getElementById('att-mark-all-btn')?.addEventListener('click', () => {
    if (isDateOff) return;
    const res = store.markAllPresentForDate(
      selectedDate,
      activeFiltered.map((x) => x.id)
    );
    if (!res.ok) {
      showToast(res.error || 'تعذر التحضير لهذا التاريخ');
      return;
    }
    showToast(`تم تحضير جميع الطلاب كحاضرين بتاريخ ${selectedDate}`);
  });

  document.getElementById('att-submit-btn')?.addEventListener('click', () => {
    if (isDateOff) return;
    store.submitAttendanceDate(selectedDate);
    showToast(`تم اعتماد إقرار الحضور لتاريخ ${selectedDate} وتحديث مركز القيادة`);
  });

  document.getElementById('att-gatepass-btn')?.addEventListener('click', () => openGatePassModal(selectedDate));

  document.getElementById('att-quick-entry-btn')?.addEventListener('click', () => {
    const curState = store.state;
    const yearMonth = selectedDate.slice(0, 7);
    const holidayDays = getSchoolMonthHolidayDays(curState.schoolCalendar, selectedDate);
    const monthDays = getMonthDaysMeta(yearMonth, curState.schoolCalendar);
    const studentsList = curState.students.filter((st) => selectedClassFilter === 'all' || st.grade === selectedClassFilter);
    const qeItems = studentsList.map((st) => ({
      id: st.id,
      label: st.name,
      sublabel: `${st.grade} · ${st.status}`,
      searchText: `${st.id} ${st.grade}`,
      data: st.id,
    }));

    openQuickEntryModal<string>({
      title: `سجل الحضور الشهري السريع (${yearMonth})`,
      items: qeItems,
      searchPlaceholder: 'ابحث باسم الطالب...',
      maxWidth: '680px',
      readOnly: true,
      getHeaderMeta: (item) => {
        const stu = store.state.students.find((x) => x.id === item.data);
        if (!stu) return '';
        const rec = store.state.attendance[stu.id]?.records || {};
        const stats = calcAttendanceStats(stu, rec, undefined, undefined, holidayDays);
        return `<span class="tabular-nums"><strong>${stats.pct}%</strong> · غياب: <strong class="status-danger">${stats.A}</strong></span>`;
      },
      renderBody: (item) => {
        const stu = store.state.students.find((x) => x.id === item.data);
        if (!stu) return '';
        return `
          <div class="meta-line"><span>اضغط على أي يوم للتبديل الفوري: ح (حاضر) ← غ (غائب) ← ع (بعذر) ← ذ (تأخر/إذن).</span></div>
          <div class="qe-days-grid">
            ${monthDays
              .map((dm) => {
                const isOut =
                  yearMonth === '2026-12' &&
                  (dm.day < stu.enrolledDay || (stu.excludedDay !== null && dm.day >= stu.excludedDay));
                if (dm.isOff || isOut) {
                  return `<button type="button" class="qe-day-cell" disabled title="${escapeHtml(dm.reason || 'غير متاح')}"><span>${dm.day}</span><strong>—</strong></button>`;
                }
                const code = store.getStudentAttendanceForDate(stu.id, dm.dateStr);
                const cls =
                  code === 'P' ? 'cell-ok' : code === 'A' ? 'cell-danger' : code === 'E' ? 'cell-info' : 'cell-warn';
                return `<button type="button" class="qe-day-cell ${cls}" data-att-qe-date="${escapeHtml(dm.dateStr)}" title="${escapeHtml(dm.dateStr)}"><span class="tabular-nums">${dm.day}</span><strong>${STATUS_LABELS[code]}</strong></button>`;
              })
              .join('')}
          </div>
        `;
      },
      bindBody: (bodyEl, item, controls) => {
        bodyEl.querySelectorAll<HTMLButtonElement>('[data-att-qe-date]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const cellDate = btn.dataset.attQeDate!;
            const cur = store.getStudentAttendanceForDate(item.data, cellDate);
            const next = CYCLE_ORDER[(CYCLE_ORDER.indexOf(cur) + 1) % CYCLE_ORDER.length];
            store.setStudentAttendanceForDate(item.data, cellDate, next);
            controls.rerenderCurrent();
          });
        });
      },
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-att-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isDateOff) return;
      const id = btn.dataset.attId!;
      const code = btn.dataset.attCode as AttendanceCode;
      store.setStudentAttendanceForDate(id, selectedDate, code);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cell-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const studentId = btn.dataset.cellStudent!;
      const cellDate = btn.dataset.cellDate!;
      const cur = store.getStudentAttendanceForDate(studentId, cellDate);
      const next = CYCLE_ORDER[(CYCLE_ORDER.indexOf(cur) + 1) % CYCLE_ORDER.length];
      store.setStudentAttendanceForDate(studentId, cellDate, next);
    });
  });
}

/* ============================================================================
   TAB 2: WEEKLY CLASS TIMETABLE & PERIOD DURATION / BELL SCHEDULE
   ============================================================================ */
function renderTimetableTab(
  bellSchedule: ReturnType<typeof buildDailyBellSchedule>,
  workDays: number[]
): string {
  const s = store.state;
  const pCfg = s.periodConfig;
  const teachers = s.staff.filter((u) => u.active && u.role === 'معلم');

  if (timetableViewMode === 'class') {
    if (!selectedTimetableTarget || !s.classes.some((c) => c.code === selectedTimetableTarget)) {
      selectedTimetableTarget = s.classes[0]?.code || '';
    }
  } else {
    if (!selectedTimetableTarget || !teachers.some((t) => t.id === selectedTimetableTarget)) {
      selectedTimetableTarget = teachers[0]?.id || '';
    }
  }

  const periodHeaders = bellSchedule.filter((b) => b.kind === 'period');
  const classSubjects =
    timetableViewMode === 'class' ? getSubjectsForGrade(s.subjects, selectedTimetableTarget) : [];
  const totalScheduledInTarget =
    timetableViewMode === 'class'
      ? s.timetable.filter((slot) => slot.classCode === selectedTimetableTarget).length
      : s.timetable.filter((slot) => slot.teacherId === selectedTimetableTarget).length;

  return `
    <!-- Top Split: Period Duration Settings + Calculated Bell Timeline -->
    <section class="bento-2col">
      <div class="surface-card">
        <div class="toolbar" style="gap:10px;">
          <div>
            <h2 class="section-title">ملخص توقيت اليوم الدراسي والجرس</h2>
            <div class="meta-line"><span>تتحكم هذه الإعدادات بتوقيت الجرس اليومي وجدول الحصص ولوحة المتابعة المباشرة</span></div>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="per-custom-dur-btn">تخصيص مدة حصة</button>
            <button type="button" class="btn btn-primary btn-sm" id="per-edit-modal-btn">تعديل توقيت الدوام</button>
          </div>
        </div>
        <div class="bento-equal-2" style="gap:10px;">
          <div class="desk-tile">
            <span class="meta-line">بداية الدوام</span>
            <strong class="tabular-nums">${escapeHtml(pCfg.firstAssemblyTime)}</strong>
          </div>
          <div class="desk-tile">
            <span class="meta-line">عدد الحصص اليومية</span>
            <strong class="tabular-nums">${pCfg.periodsPerDay} حصص</strong>
          </div>
          <div class="desk-tile">
            <span class="meta-line">مدة الحصة / السماح</span>
            <strong class="tabular-nums">${pCfg.defaultDurationMin} د (سماح ${pCfg.lateGraceMin} د)</strong>
          </div>
          <div class="desk-tile">
            <span class="meta-line">الفسحة المدرسية</span>
            <strong class="tabular-nums">${pCfg.breakAfterPeriod === 0 ? 'بدون فسحة' : `بعد الحصة ${pCfg.breakAfterPeriod} (${pCfg.breakDurationMin} د)`}</strong>
          </div>
        </div>
      </div>

      <div class="surface-card">
        <div class="section-head">
          <h2 class="section-title">جدول التوقيت اليومي المعتمد</h2>
          <span class="status-text status-info tabular-nums">${periodHeaders.length} حصص يومياً</span>
        </div>

        <div class="divided-list">
          ${bellSchedule
            .map(
              (item) => `
            <div class="divided-row" style="${item.kind === 'break' ? 'background: var(--warning-soft); padding: 8px 10px; border-radius: var(--radius-sm);' : ''}">
              <div>
                <strong>${escapeHtml(item.label)}</strong>
                ${
                  item.kind === 'period' && item.periodNumber && pCfg.customDurations[item.periodNumber]
                    ? `<span class="meta-line" style="display:inline; margin-right:6px;">(مخصصة)</span>`
                    : ''
                }
              </div>
              <div class="toolbar-group" style="gap: 10px;">
                <span class="tabular-nums" style="font-size: var(--text-xs); font-weight: 700;">${escapeHtml(item.startTime)} – ${escapeHtml(item.endTime)}</span>
                <span class="status-text status-muted tabular-nums">${item.durationMin} د</span>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </section>

    <!-- Weekly Class Timetable Builder -->
    <section class="surface-card">
      <div class="toolbar">
        <div class="toolbar-group">
          <div class="segmented" role="tablist" aria-label="عرض الجدول الأسبوعي">
            <button type="button" class="seg-btn ${timetableViewMode === 'class' ? 'active' : ''}" id="tt-mode-class">جدول الفصل</button>
            <button type="button" class="seg-btn ${timetableViewMode === 'teacher' ? 'active' : ''}" id="tt-mode-teacher">جدول المعلم</button>
          </div>

          <select id="tt-target-select" class="ctrl" aria-label="اختيار الفصل أو المعلم">
            ${
              timetableViewMode === 'class'
                ? s.classes
                    .map(
                      (c) => `<option value="${escapeHtml(c.code)}" ${c.code === selectedTimetableTarget ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                    )
                    .join('')
                : teachers
                    .map(
                      (t) => `<option value="${t.id}" ${t.id === selectedTimetableTarget ? 'selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.specialty)})</option>`
                    )
                    .join('')
            }
          </select>

          <span class="status-text status-info tabular-nums">المجدول: ${totalScheduledInTarget} حصة أسبوعياً</span>
        </div>

        <div class="toolbar-group">
          ${
            timetableViewMode === 'class'
              ? `<button type="button" class="btn btn-primary btn-sm" id="tt-auto-btn">${icon('refresh', 14)}<span>توزيع تلقائي ذكي للفصل</span></button>`
              : ''
          }
          <button type="button" class="btn btn-sm" id="tt-print-btn">${icon('print', 14)}<span>معاينة طباعة الجدول</span></button>
        </div>
      </div>

      ${
        timetableViewMode === 'class' && classSubjects.length > 0
          ? `<div class="meta-line" style="padding: 8px 12px; background: var(--surface-subtle); border-radius: var(--radius-sm);">
              <span>المواد المقررة للفصل:</span>
              ${classSubjects.map((sub) => `<span><strong>${escapeHtml(sub.name)}</strong> (${sub.weeklyHours})</span>`).join('<span class="meta-sep">·</span>')}
            </div>`
          : ''
      }

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th class="sticky-right">اليوم الدراسي</th>
              ${periodHeaders
                .map(
                  (p) => `
                <th style="text-align: center; min-width: 138px;">
                  <div>${escapeHtml(p.label)}</div>
                  <div class="tabular-nums" style="font-weight: 500; font-size: 0.7rem;">${escapeHtml(p.startTime)} – ${escapeHtml(p.endTime)}</div>
                </th>
              `
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            ${workDays
              .map(
                (dayIdx) => `
              <tr>
                <td class="sticky-right"><strong>${escapeHtml(ARABIC_WEEKDAYS[dayIdx])}</strong></td>
                ${periodHeaders
                  .map((p) => {
                    const pNum = p.periodNumber!;
                    if (timetableViewMode === 'class') {
                      const slot = s.timetable.find(
                        (x) => x.classCode === selectedTimetableTarget && x.dayIndex === dayIdx && x.period === pNum
                      );
                      return `
                        <td style="text-align: center;">
                          <button type="button" class="btn btn-sm" data-tt-cell="1" data-tt-day="${dayIdx}" data-tt-period="${pNum}"
                            style="width: 100%; min-height: 54px; flex-direction: column; gap: 2px; white-space: normal; ${
                              slot ? 'background: var(--accent-soft); border-color: var(--accent-ring);' : 'border-style: dashed; color: var(--text-muted);'
                            }">
                            ${
                              slot
                                ? `<strong>${escapeHtml(slot.subject)}</strong><span style="font-size: 0.7rem; color: var(--text-secondary);">${escapeHtml(slot.teacherName)}</span>`
                                : `<span>+ تعيين حصة</span>`
                            }
                          </button>
                        </td>
                      `;
                    } else {
                      const tSlot = s.timetable.find(
                        (x) => x.teacherId === selectedTimetableTarget && x.dayIndex === dayIdx && x.period === pNum
                      );
                      return `
                        <td style="text-align: center;">
                          <div class="desk-tile" style="min-height: 52px; justify-content: center; ${
                            tSlot ? 'background: var(--success-soft); border-color: rgba(5,150,105,0.25);' : ''
                          }">
                            ${
                              tSlot
                                ? `<strong>${escapeHtml(tSlot.subject)}</strong><span class="meta-line" style="justify-content:center;">فصل ${escapeHtml(tSlot.classCode)}</span>`
                                : `<span class="meta-line" style="justify-content:center;">فراغ (احتياط متاح)</span>`
                            }
                          </div>
                        </td>
                      `;
                    }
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
  `;
}

function wireTimetableEvents(
  container: HTMLElement,
  bellSchedule: ReturnType<typeof buildDailyBellSchedule>
) {
  document.getElementById('per-edit-modal-btn')?.addEventListener('click', openPeriodConfigModal);
  document.getElementById('per-custom-dur-btn')?.addEventListener('click', openCustomPeriodDurationModal);

  document.getElementById('tt-mode-class')?.addEventListener('click', () => {
    timetableViewMode = 'class';
    selectedTimetableTarget = '';
    renderAttendanceView(container);
  });
  document.getElementById('tt-mode-teacher')?.addEventListener('click', () => {
    timetableViewMode = 'teacher';
    selectedTimetableTarget = '';
    renderAttendanceView(container);
  });
  document.getElementById('tt-target-select')?.addEventListener('change', (e) => {
    selectedTimetableTarget = (e.target as HTMLSelectElement).value;
    renderAttendanceView(container);
  });

  document.getElementById('tt-auto-btn')?.addEventListener('click', () => {
    if (!selectedTimetableTarget) return;
    const res = store.autoArrangeTimetableForClass(selectedTimetableTarget);
    if (!res.ok) {
      showToast(res.error || 'تعذر التوزيع التلقائي');
      return;
    }
    if (res.unscheduledSubjects.length > 0) {
      showToast(`تم جدولة ${res.placedCount} حصة، وبقيت حصص لم تُجدول لتعارض/ضيق الوقت: ${res.unscheduledSubjects.join('، ')}`);
    } else {
      showToast(`تم توزيع جدول فصل (${selectedTimetableTarget}) بالكامل (${res.placedCount} حصة) دون تعارض`);
    }
  });

  document.getElementById('tt-print-btn')?.addEventListener('click', () => {
    openTimetablePrintModal(bellSchedule);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-tt-cell]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dayIdx = Number(btn.dataset.ttDay);
      const period = Number(btn.dataset.ttPeriod);
      openTimetableSlotModal(selectedTimetableTarget, dayIdx, period);
    });
  });
}

/* ============================================================================
   TAB 3: ACADEMIC YEAR START/END & HOLIDAYS / VACATIONS
   ============================================================================ */
function renderCalendarTab(): string {
  const s = store.state;
  const cal = s.schoolCalendar;
  const summary = computeCalendarSummary(cal);

  return `
    <!-- Calendar KPIs -->
    <section class="bento-kpi">
      <div class="kpi-card">
        <div class="kpi-head"><span>أيام الدوام الفعلية</span><span class="status-text status-success">دوام صافي</span></div>
        <div class="kpi-value tabular-nums">${summary.workingDaysCount} يوم</div>
        <div class="kpi-meta"><span class="status-muted">من أصل ${summary.totalDays} يوم في السنة</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>العطل الأسبوعية</span><span class="status-text status-info">أسبوعي</span></div>
        <div class="kpi-value tabular-nums">${summary.weekendCount} يوم</div>
        <div class="kpi-meta"><span class="status-muted">${cal.weekendDays.map((d) => ARABIC_WEEKDAYS[d]).join('، ') || 'لا يوجد'}</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>العطل الرسمية والإجازات</span><span class="status-text status-warning">مجدولة</span></div>
        <div class="kpi-value tabular-nums">${summary.holidayCount} يوم</div>
        <div class="kpi-meta"><span class="status-muted">${cal.holidays.length} مناسبات / فترات</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>نطاق السنة الدراسية</span><span class="status-text status-purple">التقويم</span></div>
        <div class="kpi-value" style="font-size: var(--text-lg);">${escapeHtml(cal.academicYearLabel)}</div>
        <div class="kpi-meta tabular-nums"><span>${escapeHtml(cal.startDate)}</span><span>${escapeHtml(cal.endDate)}</span></div>
      </div>
    </section>

    <section class="bento-equal-2">
      <!-- Academic Year Start/End & Weekend Settings -->
      <div class="surface-card">
        <div class="toolbar" style="gap:10px;">
          <h2 class="section-title">إعدادات العام الدراسي والعطلة الأسبوعية</h2>
          <button type="button" class="btn btn-primary btn-sm" id="cal-edit-modal-btn">تعديل تقويم العام</button>
        </div>
        <div class="bento-equal-2" style="gap:10px;">
          <div class="desk-tile">
            <span class="meta-line">مسمى العام الدراسي</span>
            <strong class="tabular-nums">${escapeHtml(cal.academicYearLabel)}</strong>
          </div>
          <div class="desk-tile">
            <span class="meta-line">الفترة الرسمية</span>
            <strong class="tabular-nums">${escapeHtml(cal.startDate)} ← ${escapeHtml(cal.endDate)}</strong>
          </div>
          <div class="desk-tile">
            <span class="meta-line">عطلة نهاية الأسبوع</span>
            <strong>${escapeHtml(cal.weekendDays.map((d) => ARABIC_WEEKDAYS[d]).join('، ') || 'غير محدد')}</strong>
          </div>
          <div class="desk-tile">
            <span class="meta-line">التاريخ الهجري بالكشوفات</span>
            <strong>${cal.showHijriDates !== false ? 'مفعّل' : 'مخفي'}</strong>
          </div>
        </div>
      </div>

      <!-- Holidays & Vacations Management -->
      <div class="surface-card">
        <div class="toolbar" style="gap:10px;">
          <div>
            <h2 class="section-title">العطل والإجازات الرسمية (${cal.holidays.length})</h2>
            <span class="meta-line">تُستثنى أيام العطل تلقائياً من حساب الغياب وأيام الدوام</span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="hol-open-add-modal-btn">${icon('plus', 15)}<span>إضافة عطلة</span></button>
        </div>

        <div class="divided-list">
          ${
            cal.holidays.length
              ? cal.holidays
                  .map(
                    (h) => `
              <div class="divided-row">
                <div>
                  <strong>${escapeHtml(h.title)}</strong>
                  <div class="meta-line">
                    <span class="status-warning">${escapeHtml(h.type)}</span>
                    <span class="meta-sep">·</span>
                    <span class="tabular-nums">${escapeHtml(h.startDate)}${h.endDate !== h.startDate ? ` &larr; ${escapeHtml(h.endDate)}` : ''}</span>
                  </div>
                </div>
                <button type="button" class="btn btn-sm btn-danger" data-del-holiday="${h.id}">حذف</button>
              </div>
            `
                  )
                  .join('')
              : `<div class="meta-line" style="padding: 12px; justify-content: center;">لا توجد عطل رسمية مضافة حالياً</div>`
          }
        </div>
      </div>
    </section>
  `;
}

function wireCalendarEvents(_container: HTMLElement) {
  document.getElementById('cal-edit-modal-btn')?.addEventListener('click', openCalendarConfigModal);
  document.getElementById('hol-open-add-modal-btn')?.addEventListener('click', openAddHolidayModal);

  document.querySelectorAll<HTMLButtonElement>('[data-del-holiday]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.removeHoliday(btn.dataset.delHoliday!);
      showToast('تم حذف الإجازة من التقويم المدرسي');
    });
  });
}

function openPeriodConfigModal() {
  const pCfg = store.state.periodConfig;
  const dialog = openModal(
    'تعديل توقيت الدوام والحصص والجرس',
    `
      <div class="gm-form-stack">
        <div id="per-error" class="notice-banner notice-danger" style="display:none;" role="alert"></div>
        <div class="form-grid">
          <div class="form-field">
            <label for="per-start">بداية الدوام (الطابور / الحصة 1)</label>
            <input id="per-start" type="time" class="ctrl tabular-nums" value="${escapeHtml(pCfg.firstAssemblyTime)}" />
          </div>
          <div class="form-field">
            <label for="per-count">عدد الحصص اليومية</label>
            <input id="per-count" type="number" class="ctrl tabular-nums" min="4" max="10" value="${pCfg.periodsPerDay}" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="per-duration">مدة الحصة الافتراضية (دقيقة)</label>
            <input id="per-duration" type="number" class="ctrl tabular-nums" min="20" max="120" value="${pCfg.defaultDurationMin}" />
          </div>
          <div class="form-field">
            <label for="per-grace">فترة السماح لتأخر المعلم (دقيقة)</label>
            <input id="per-grace" type="number" class="ctrl tabular-nums" min="0" max="45" value="${pCfg.lateGraceMin}" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="per-break-after">موضع الفسحة</label>
            <select id="per-break-after" class="ctrl">
              <option value="0" ${pCfg.breakAfterPeriod === 0 ? 'selected' : ''}>بدون فسحة</option>
              ${Array.from({ length: Math.max(1, pCfg.periodsPerDay - 1) }, (_, idx) => idx + 1)
                .map((p) => `<option value="${p}" ${pCfg.breakAfterPeriod === p ? 'selected' : ''}>بعد الحصة ${p}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="per-break-dur">مدة الفسحة (دقيقة)</label>
            <input id="per-break-dur" type="number" class="ctrl tabular-nums" min="0" max="60" value="${pCfg.breakDurationMin}" />
          </div>
        </div>
        <div class="toolbar" style="justify-content:flex-end;">
          <button type="button" class="btn" id="per-cancel-btn">إلغاء</button>
          <button type="button" class="btn btn-primary" id="per-save-btn">حفظ ضبط الحصص والتوقيت</button>
        </div>
      </div>
    `,
    '540px'
  );
  if (!dialog) return;
  dialog.querySelector('#per-cancel-btn')?.addEventListener('click', closeModal);
  dialog.querySelector('#per-save-btn')?.addEventListener('click', () => {
    const start = (dialog.querySelector('#per-start') as HTMLInputElement).value;
    const count = Number((dialog.querySelector('#per-count') as HTMLInputElement).value);
    const dur = Number((dialog.querySelector('#per-duration') as HTMLInputElement).value);
    const grace = Number((dialog.querySelector('#per-grace') as HTMLInputElement).value);
    const breakAfter = Number((dialog.querySelector('#per-break-after') as HTMLSelectElement).value);
    const breakDur = Number((dialog.querySelector('#per-break-dur') as HTMLInputElement).value);
    const errEl = dialog.querySelector('#per-error') as HTMLElement;

    const res = store.updatePeriodConfig({
      ...store.state.periodConfig,
      firstAssemblyTime: start,
      periodsPerDay: count,
      defaultDurationMin: dur,
      lateGraceMin: grace,
      breakAfterPeriod: breakAfter,
      breakDurationMin: breakDur,
    });
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر حفظ إعدادات التوقيت';
      return;
    }
    closeModal();
    showToast('تم حفظ ضبط مدة الحصص وتحديث جرس الدوام تلقائياً');
  });
}

function openCalendarConfigModal() {
  const cal = store.state.schoolCalendar;
  const dialog = openModal(
    'تعديل تقويم السنة الدراسية وأيام العطلة',
    `
      <div class="gm-form-stack">
        <div id="cal-error" class="notice-banner notice-danger" style="display:none;" role="alert"></div>
        <div class="form-field">
          <label for="cal-year-label">مسمى العام الدراسي</label>
          <input id="cal-year-label" type="text" class="ctrl" value="${escapeHtml(cal.academicYearLabel)}" placeholder="مثال: 2026 - 2027" />
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="cal-start">تاريخ بداية الدوام *</label>
            <input id="cal-start" type="date" class="ctrl tabular-nums" value="${escapeHtml(cal.startDate)}" />
          </div>
          <div class="form-field">
            <label for="cal-end">تاريخ نهاية الدوام *</label>
            <input id="cal-end" type="date" class="ctrl tabular-nums" value="${escapeHtml(cal.endDate)}" />
          </div>
        </div>
        <div class="form-field">
          <label>أيام عطلة نهاية الأسبوع</label>
          <div class="toolbar-group" style="gap:6px; flex-wrap:wrap; margin-bottom:6px;">
            <button type="button" class="btn btn-sm" data-cal-preset="5">الجمعة فقط (افتراضي اليمن)</button>
            <button type="button" class="btn btn-sm" data-cal-preset="4,5">الخميس والجمعة</button>
            <button type="button" class="btn btn-sm" data-cal-preset="5,6">الجمعة والسبت</button>
          </div>
          <div class="toolbar-group" style="gap:8px; flex-wrap:wrap; padding:8px 10px; border:1px solid var(--border-hairline); border-radius:var(--radius-md);">
            ${[6, 0, 1, 2, 3, 4, 5]
              .map(
                (dayIdx) => `
              <label style="display:inline-flex; align-items:center; gap:5px; font-size:var(--text-xs); font-weight:700; cursor:pointer;">
                <input type="checkbox" class="cal-weekend-chk" value="${dayIdx}" ${cal.weekendDays.includes(dayIdx) ? 'checked' : ''} />
                <span>${ARABIC_WEEKDAYS[dayIdx]}</span>
              </label>
            `
              )
              .join('')}
          </div>
        </div>
        <label style="display:inline-flex; align-items:center; gap:8px; font-size:var(--text-xs); font-weight:700; cursor:pointer;">
          <input type="checkbox" id="cal-hijri-chk" ${cal.showHijriDates !== false ? 'checked' : ''} />
          <span>إظهار التاريخ الهجري بجانب الميلادي في الكشوفات والتقويم</span>
        </label>
        <div class="toolbar" style="justify-content:flex-end;">
          <button type="button" class="btn" id="cal-cancel-btn">إلغاء</button>
          <button type="button" class="btn btn-primary" id="cal-save-btn">اعتماد تقويم السنة الدراسية</button>
        </div>
      </div>
    `,
    '560px'
  );
  if (!dialog) return;
  dialog.querySelectorAll<HTMLButtonElement>('[data-cal-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const selectedDays = new Set((btn.dataset.calPreset || '5').split(',').map(Number));
      dialog.querySelectorAll<HTMLInputElement>('.cal-weekend-chk').forEach((chk) => {
        chk.checked = selectedDays.has(Number(chk.value));
      });
    });
  });
  dialog.querySelector('#cal-cancel-btn')?.addEventListener('click', closeModal);
  dialog.querySelector('#cal-save-btn')?.addEventListener('click', () => {
    const yearLabel = (dialog.querySelector('#cal-year-label') as HTMLInputElement).value;
    const start = (dialog.querySelector('#cal-start') as HTMLInputElement).value;
    const end = (dialog.querySelector('#cal-end') as HTMLInputElement).value;
    const weekends = Array.from(dialog.querySelectorAll<HTMLInputElement>('.cal-weekend-chk'))
      .filter((c) => c.checked)
      .map((c) => Number(c.value));
    const showHijri = Boolean((dialog.querySelector('#cal-hijri-chk') as HTMLInputElement | null)?.checked);
    const errEl = dialog.querySelector('#cal-error') as HTMLElement;

    const res = store.updateSchoolCalendar(start, end, weekends, yearLabel, showHijri);
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر تحديث التقويم';
      return;
    }
    closeModal();
    showToast('تم حفظ بداية ونهاية السنة الدراسية وأيام العطلة الأسبوعية');
  });
}

function openAddHolidayModal() {
  const s = store.state;
  const dialog = openModal(
    'إضافة عطلة أو إجازة للتقويم المدرسي',
    `
      <div class="gm-form-stack">
        <div id="hol-error" class="notice-banner notice-danger" style="display:none;" role="alert"></div>
        <div class="form-grid">
          <div class="form-field">
            <label for="hol-title">اسم العطلة أو الإجازة *</label>
            <input id="hol-title" type="text" class="ctrl" placeholder="مثال: إجازة عيد الفطر المبارك" />
          </div>
          <div class="form-field">
            <label for="hol-type">تصنيف الإجازة</label>
            <select id="hol-type" class="ctrl">
              <option value="عطلة رسمية">عطلة رسمية</option>
              <option value="إجازة نصف العام">إجازة نصف العام</option>
              <option value="إجازة طارئة / مناسبة">إجازة طارئة / مناسبة</option>
            </select>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="hol-start">من تاريخ *</label>
            <input id="hol-start" type="date" class="ctrl tabular-nums" value="${escapeHtml(s.selectedAttendanceDate)}" />
          </div>
          <div class="form-field">
            <label for="hol-end">إلى تاريخ *</label>
            <input id="hol-end" type="date" class="ctrl tabular-nums" value="${escapeHtml(s.selectedAttendanceDate)}" />
          </div>
        </div>
        <div class="toolbar" style="justify-content:flex-end;">
          <button type="button" class="btn" id="hol-cancel-btn">إلغاء</button>
          <button type="button" class="btn btn-primary" id="hol-add-btn">${icon('plus', 15)}<span>إضافة عطلة</span></button>
        </div>
      </div>
    `,
    '520px'
  );
  if (!dialog) return;
  dialog.querySelector('#hol-cancel-btn')?.addEventListener('click', closeModal);
  dialog.querySelector('#hol-add-btn')?.addEventListener('click', () => {
    const titleEl = dialog.querySelector('#hol-title') as HTMLInputElement;
    const typeEl = dialog.querySelector('#hol-type') as HTMLSelectElement;
    const startEl = dialog.querySelector('#hol-start') as HTMLInputElement;
    const endEl = dialog.querySelector('#hol-end') as HTMLInputElement;
    const errEl = dialog.querySelector('#hol-error') as HTMLElement;

    const res = store.addHoliday({
      title: titleEl.value,
      type: typeEl.value as 'عطلة رسمية' | 'إجازة نصف العام' | 'إجازة طارئة / مناسبة',
      startDate: startEl.value,
      endDate: endEl.value,
    });
    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر إضافة الإجازة';
      return;
    }
    closeModal();
    showToast(`تمت إضافة "${res.created!.title}" إلى التقويم المدرسي`);
  });
}

/* ============================================================================
   TAB 4: TEACHER PERFORMANCE MONITORING, ATTENDANCE & DAILY SCHOOL DUTY
   ============================================================================ */
function renderTeachersTab(
  selectedDate: string,
  dayName: string,
  dateStatus: { isOff: boolean; reason?: string },
  workDays: number[]
): string {
  const s = store.state;
  const teachers = s.staff.filter((u) => u.active && u.role === 'معلم');
  const vacantRooms = s.liveRooms.filter((r) => r.vacant);

  return `
    <section class="surface-card">
      <div class="toolbar">
        <div>
          <h2 class="section-title">مراقبة أداء المعلمين والانضباط اليومي</h2>
          <div class="meta-line">
            <span>تاريخ المتابعة: <strong class="tabular-nums">${escapeHtml(dayName)} · ${escapeHtml(selectedDate)}</strong></span>
            <span class="meta-sep">·</span>
            <span>فترة السماح بالتأخر: <strong class="tabular-nums">${s.periodConfig.lateGraceMin} دقيقة</strong></span>
            ${dateStatus.isOff ? `<span class="meta-sep">·</span><span class="status-warning">${escapeHtml(dateStatus.reason || 'إجازة')}</span>` : ''}
          </div>
        </div>
        <div class="form-field" style="gap: 2px;">
          <label for="tperf-date-picker">تغيير تاريخ المتابعة</label>
          <input id="tperf-date-picker" type="date" class="ctrl tabular-nums" value="${escapeHtml(selectedDate)}" />
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>المعلم والتخصص والنصاب</th>
              <th>حالة الدوام (${escapeHtml(selectedDate)})</th>
              <th>مؤشر الأداء الشامل</th>
              <th>التأخر والاحتياط</th>
              <th>الملاحظات والمتابعة</th>
            </tr>
          </thead>
          <tbody>
            ${teachers
              .map((t) => {
                const evalRec = s.teacherEvals.find((e) => e.teacherId === t.id);
                const scheduledCount = s.timetable.filter((slot) => slot.teacherId === t.id).length;
                const summary = calcTeacherPerformanceSummary(t, evalRec, s.teacherDailyLogs, scheduledCount);
                const dayLog = s.teacherDailyLogs.find((l) => l.date === selectedDate && l.teacherId === t.id);
                const curStatus: TeacherAttendanceStatus = dayLog?.status || 'present';
                const statusMeta = TEACHER_STATUS_META[curStatus];

                return `
                  <tr>
                    <td>
                      <button type="button" class="student-link-btn" data-open-staff="${escapeHtml(t.id)}" title="فتح ملف المدرس الشامل">${escapeHtml(t.name)}</button>
                      <div class="meta-line">
                        <span>${escapeHtml(t.specialty)}</span>
                        <span class="meta-sep">·</span>
                        <span class="tabular-nums">بالجدول: ${scheduledCount} حصة</span>
                      </div>
                      ${
                        t.backupSubjects?.length
                          ? `<div class="meta-line"><span>احتياط: ${escapeHtml(t.backupSubjects.join('، '))}</span></div>`
                          : ''
                      }
                    </td>
                    <td>
                      <div style="display: flex; flex-direction: column; gap: 6px;">
                        <select class="ctrl" style="min-height: 36px; font-size: var(--text-xs);" data-tstatus-id="${t.id}" aria-label="دوام ${escapeHtml(t.name)}">
                          <option value="present" ${curStatus === 'present' ? 'selected' : ''}>حاضر في الموعد</option>
                          <option value="late" ${curStatus === 'late' ? 'selected' : ''}>متأخر</option>
                          <option value="excused" ${curStatus === 'excused' ? 'selected' : ''}>غائب بعذر</option>
                          <option value="absent" ${curStatus === 'absent' ? 'selected' : ''}>غائب بدون عذر</option>
                          <option value="leave" ${curStatus === 'leave' ? 'selected' : ''}>إجازة</option>
                        </select>
                        <div class="meta-line">
                          <span class="${statusMeta.cls}">${statusMeta.label}</span>
                          ${dayLog?.arrivalTime ? `<span class="meta-sep">·</span><span class="tabular-nums">حضور: ${escapeHtml(dayLog.arrivalTime)}</span>` : ''}
                          ${dayLog?.lateMinutes ? `<span class="meta-sep">·</span><span class="status-warning tabular-nums">+${dayLog.lateMinutes} د</span>` : ''}
                        </div>
                      </div>
                    </td>
                    <td style="min-width: 170px;">
                      <div style="display: flex; justify-content: space-between; font-size: var(--text-xs); font-weight: 700; margin-bottom: 4px;">
                        <span class="${summary.overallScore >= 85 ? 'status-success' : 'status-warning'}">${summary.ratingLabel}</span>
                        <span class="tabular-nums">${summary.overallScore}%</span>
                      </div>
                      <div class="progress-track">
                        <div class="progress-fill" style="width: ${summary.overallScore}%; background: ${summary.overallScore >= 85 ? 'var(--success)' : summary.overallScore >= 75 ? 'var(--accent)' : 'var(--warning)'};"></div>
                      </div>
                      <div class="meta-line tabular-nums" style="margin-top: 4px;">
                        <span>تحضير ${summary.prepScore}%</span><span class="meta-sep">·</span>
                        <span>شرح ${summary.deliveryScore}%</span><span class="meta-sep">·</span>
                        <span>انضباط ${summary.attendancePct}%</span>
                      </div>
                    </td>
                    <td>
                      <div class="meta-line tabular-nums">
                        <span>تغطية احتياط: <strong>${summary.substitutesCovered}</strong></span>
                      </div>
                      <div class="meta-line tabular-nums">
                        <span>دقائق التأخر: <strong class="${summary.totalLateMins > 10 ? 'status-danger' : ''}">${summary.totalLateMins} د</strong></span>
                      </div>
                    </td>
                    <td>
                      <div class="meta-line" style="margin-bottom: 6px;"><span>${escapeHtml(evalRec?.supervisorNote || dayLog?.note || 'لا توجد ملاحظات مسجلة')}</span></div>
                      <div class="toolbar-group" style="gap: 6px;">
                        <button type="button" class="btn btn-sm btn-primary" data-eval-teacher="${t.id}">تقييم الحصة / الأداء</button>
                        <button type="button" class="btn btn-sm" data-log-teacher="${t.id}">تفصيل التأخر والدوام</button>
                      </div>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>

    <!-- Other Daily School Operations: Duty Roster & Vacant Cover -->
    <section class="bento-equal-2">
      <div class="surface-card">
        <div class="section-head">
          <h2 class="section-title">جدول المناوبة والإشراف اليومي</h2>
          <button type="button" class="btn btn-sm btn-primary" id="duty-edit-btn">تعيين مشرف مناوب</button>
        </div>

        <div class="divided-list">
          ${workDays
            .map((dayIdx) => {
              const duty = s.dailyDutyRoster.find((d) => d.dayIndex === dayIdx);
              return `
                <div class="divided-row">
                  <div>
                    <strong>${escapeHtml(ARABIC_WEEKDAYS[dayIdx])}</strong>
                    <div class="meta-line"><span>${escapeHtml(duty?.area || 'الإشراف العام والساحة')}</span></div>
                  </div>
                  ${
                    duty
                      ? `<button type="button" class="student-link-btn" data-open-staff="${escapeHtml(duty.supervisorId)}">${escapeHtml(duty.supervisorName)}</button>`
                      : `<span class="status-text status-muted">غير معيّن</span>`
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="surface-card">
        <div class="section-head">
          <h2 class="section-title">تغطية حصص الفراغ والانتظار الآن</h2>
          <span class="status-text ${vacantRooms.length ? 'status-warning' : 'status-success'} tabular-nums">
            ${vacantRooms.length ? `${vacantRooms.length} حصص بحاجة لتغطية` : 'كافة الفصول مغطاة'}
          </span>
        </div>

        <div class="divided-list">
          ${
            vacantRooms.length
              ? vacantRooms
                  .map(
                    (room) => `
              <div class="divided-row">
                <div>
                  <strong>فصل ${escapeHtml(room.name)}</strong>
                  <div class="meta-line"><span>${escapeHtml(room.teacher)}</span></div>
                </div>
                <button type="button" class="btn btn-sm btn-warning" data-cover-room="${escapeHtml(room.name)}">تكليف معلم احتياط</button>
              </div>
            `
                  )
                  .join('')
              : `<div class="notice-banner notice-success">جميع الحصص الجارية مغطاة بالمعلمين حالياً</div>`
          }
        </div>
      </div>
    </section>
  `;
}

function wireTeachersEvents(_container: HTMLElement, selectedDate: string) {
  const datePicker = document.getElementById('tperf-date-picker') as HTMLInputElement | null;
  datePicker?.addEventListener('change', () => {
    if (!datePicker.value) return;
    store.update((draft) => {
      draft.selectedAttendanceDate = datePicker.value;
    });
  });

  document.querySelectorAll<HTMLSelectElement>('[data-tstatus-id]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const teacherId = sel.dataset.tstatusId!;
      const status = sel.value as TeacherAttendanceStatus;
      store.recordTeacherDailyStatus({
        date: selectedDate,
        teacherId,
        status,
        arrivalTime: status === 'present' ? '07:25' : status === 'late' ? '07:45' : undefined,
        lateMinutes: status === 'late' ? 15 : 0,
      });
      showToast(`تم تحديث حالة دوام المعلم لتاريخ ${selectedDate}`);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-eval-teacher]').forEach((btn) => {
    btn.addEventListener('click', () => openTeacherEvalModal(btn.dataset.evalTeacher!, selectedDate));
  });

  document.querySelectorAll<HTMLButtonElement>('[data-log-teacher]').forEach((btn) => {
    btn.addEventListener('click', () => openTeacherDailyLogModal(btn.dataset.logTeacher!, selectedDate));
  });

  document.getElementById('duty-edit-btn')?.addEventListener('click', openDutyModal);

  document.querySelectorAll<HTMLButtonElement>('[data-cover-room]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const roomName = btn.dataset.coverRoom!;
      openCoverRoomModal(roomName);
    });
  });
}

/* ============================================================================
   MODALS: TIMETABLE SLOT, CUSTOM PERIOD DURATION, PRINT PREVIEW, TEACHER EVAL, DUTY, GATE PASS
   ============================================================================ */
function openTimetableSlotModal(classCode: string, dayIndex: number, period: number) {
  const s = store.state;
  const existing = s.timetable.find(
    (x) => x.classCode === classCode && x.dayIndex === dayIndex && x.period === period
  );
  const gradeSubjects = getSubjectsForGrade(s.subjects, classCode);
  const subjectNames = Array.from(
    new Set([...gradeSubjects.map((sub) => sub.name), ...s.subjects.map((sub) => sub.name)])
  );
  const teachers = s.staff.filter((u) => u.active && u.role === 'معلم');

  openModal(
    `تعيين حصة · ${classCode} · ${ARABIC_WEEKDAYS[dayIndex]} (الحصة ${period})`,
    `
      <div id="tt-slot-error" class="notice-banner notice-danger" style="display: none;" role="alert"></div>

      <div class="form-field">
        <label for="tt-slot-subject">المادة الدراسية *</label>
        <select id="tt-slot-subject" class="ctrl">
          ${subjectNames
            .map(
              (subName) =>
                `<option value="${escapeHtml(subName)}" ${existing?.subject === subName ? 'selected' : ''}>${escapeHtml(subName)}</option>`
            )
            .join('')}
        </select>
      </div>

      <div class="form-field">
        <label for="tt-slot-teacher">المعلم المسؤول</label>
        <select id="tt-slot-teacher" class="ctrl">
          <option value="">— غير محدد / بانتظار الإسناد —</option>
          ${teachers
            .map((t) => {
              const conflict = detectTimetableConflict(s.timetable, t.id, dayIndex, period, classCode);
              const suffix = conflict ? ` [مشغول في ${conflict.classCode}]` : ` (${t.specialty})`;
              return `<option value="${t.id}" ${existing?.teacherId === t.id ? 'selected' : ''}>${escapeHtml(t.name)}${escapeHtml(suffix)}</option>`;
            })
            .join('')}
        </select>
      </div>

      <div class="toolbar">
        <button type="button" class="btn btn-primary" id="tt-slot-save">حفظ الحصة</button>
        ${existing ? `<button type="button" class="btn btn-danger" id="tt-slot-clear">إفراغ الحصة</button>` : ''}
      </div>
    `
  );

  document.getElementById('tt-slot-save')?.addEventListener('click', () => {
    const subject = (document.getElementById('tt-slot-subject') as HTMLSelectElement).value;
    const teacherId = (document.getElementById('tt-slot-teacher') as HTMLSelectElement).value;
    const teacher = teachers.find((t) => t.id === teacherId);
    const errEl = document.getElementById('tt-slot-error') as HTMLElement;

    const res = store.setTimetableSlot({
      classCode,
      dayIndex,
      period,
      subject,
      teacherId,
      teacherName: teacher?.name || 'بانتظار إسناد معلم',
    });

    if (!res.ok) {
      errEl.style.display = 'flex';
      errEl.textContent = res.error || 'تعذر حفظ الحصة';
      return;
    }

    closeModal();
    showToast(`تم تعيين (${subject}) للحصة ${period} يوم ${ARABIC_WEEKDAYS[dayIndex]}`);
  });

  document.getElementById('tt-slot-clear')?.addEventListener('click', () => {
    store.clearTimetableSlot(classCode, dayIndex, period);
    closeModal();
    showToast(`تم إفراغ الحصة ${period} ليوم ${ARABIC_WEEKDAYS[dayIndex]}`);
  });
}

function openCustomPeriodDurationModal() {
  const cfg = store.state.periodConfig;
  openModal(
    'تخصيص مدة حصة محددة (دقائق)',
    `
      <p class="meta-line">اترك الحقل على القيمة الافتراضية (${cfg.defaultDurationMin} د) أو خصّص مدة مستقلة لأي حصة (مثال: الحصة الأولى 40 دقيقة للطابور).</p>
      <div class="form-grid">
        ${Array.from({ length: cfg.periodsPerDay }, (_, idx) => idx + 1)
          .map(
            (p) => `
          <div class="form-field">
            <label for="pcd-${p}">مدة الحصة ${p} (دقيقة)</label>
            <input id="pcd-${p}" type="number" class="ctrl tabular-nums" min="15" max="120" value="${cfg.customDurations[p] || cfg.defaultDurationMin}" />
          </div>
        `
          )
          .join('')}
      </div>
      <button type="button" class="btn btn-primary" id="pcd-save-btn">اعتماد المدد المخصصة</button>
    `
  );

  document.getElementById('pcd-save-btn')?.addEventListener('click', () => {
    const custom: Record<number, number> = {};
    for (let p = 1; p <= cfg.periodsPerDay; p++) {
      const val = Number((document.getElementById(`pcd-${p}`) as HTMLInputElement).value);
      if (Number.isFinite(val) && val >= 15 && val <= 120 && val !== cfg.defaultDurationMin) {
        custom[p] = Math.round(val);
      }
    }
    store.updatePeriodConfig({ ...cfg, customDurations: custom });
    closeModal();
    showToast('تم تحديث مدد الحصص المخصصة بنجاح');
  });
}

function openTimetablePrintModal(bellSchedule: ReturnType<typeof buildDailyBellSchedule>) {
  const s = store.state;
  const workDays = getWorkDaysFromCalendar(s.schoolCalendar);
  const periods = bellSchedule.filter((b) => b.kind === 'period');
  const titleLabel =
    timetableViewMode === 'class'
      ? `جدول الحصص الأسبوعي · فصل ${selectedTimetableTarget}`
      : `جدول الحصص الأسبوعي · ${s.staff.find((u) => u.id === selectedTimetableTarget)?.name || ''}`;

  openModal(
    titleLabel,
    `
      <div class="paper-frame landscape" style="padding: 16px;">
        <div style="text-align: center; margin-bottom: 12px;">
          <strong>${escapeHtml(s.letterhead.school)}</strong>
          <div class="meta-line" style="justify-content: center;"><span>${escapeHtml(titleLabel)}</span><span class="meta-sep">·</span><span>${escapeHtml(s.schoolCalendar.academicYearLabel)}</span></div>
        </div>
        <table class="paper-table">
          <thead>
            <tr>
              <th>اليوم</th>
              ${periods.map((p) => `<th>${escapeHtml(p.label)}<br><small>${escapeHtml(p.startTime)}-${escapeHtml(p.endTime)}</small></th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${workDays
              .map(
                (dayIdx) => `
              <tr>
                <td><strong>${escapeHtml(ARABIC_WEEKDAYS[dayIdx])}</strong></td>
                ${periods
                  .map((p) => {
                    const pNum = p.periodNumber!;
                    const slot =
                      timetableViewMode === 'class'
                        ? s.timetable.find((x) => x.classCode === selectedTimetableTarget && x.dayIndex === dayIdx && x.period === pNum)
                        : s.timetable.find((x) => x.teacherId === selectedTimetableTarget && x.dayIndex === dayIdx && x.period === pNum);
                    if (!slot) return `<td>—</td>`;
                    return `<td><strong>${escapeHtml(slot.subject)}</strong><br><small>${escapeHtml(timetableViewMode === 'class' ? slot.teacherName : slot.classCode)}</small></td>`;
                  })
                  .join('')}
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-primary" id="tt-do-print">طباعة / تصدير PDF</button>
    `,
    '860px'
  );
  document.getElementById('tt-do-print')?.addEventListener('click', () => {
    const tableHtml = `
      ${buildOfficialHeaderHtml({
        letterhead: s.letterhead,
        title: titleLabel,
        subtitle: `${s.schoolCalendar.academicYearLabel} · عدد الحصص اليومية: ${periods.length}`,
        refCode: 'TT-WEEKLY',
      })}
      <table>
        <thead>
          <tr>
            <th>اليوم</th>
            ${periods.map((p) => `<th>${escapeHtml(p.label)}<br><small>${escapeHtml(p.startTime)}-${escapeHtml(p.endTime)}</small></th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${workDays
            .map(
              (dayIdx) => `
            <tr>
              <td><strong>${escapeHtml(ARABIC_WEEKDAYS[dayIdx])}</strong></td>
              ${periods
                .map((p) => {
                  const pNum = p.periodNumber!;
                  const slot =
                    timetableViewMode === 'class'
                      ? s.timetable.find((x) => x.classCode === selectedTimetableTarget && x.dayIndex === dayIdx && x.period === pNum)
                      : s.timetable.find((x) => x.teacherId === selectedTimetableTarget && x.dayIndex === dayIdx && x.period === pNum);
                  if (!slot) return `<td>—</td>`;
                  return `<td><strong>${escapeHtml(slot.subject)}</strong><br><small>${escapeHtml(timetableViewMode === 'class' ? slot.teacherName : slot.classCode)}</small></td>`;
                })
                .join('')}
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${buildOfficialFooterHtml(['منسق الجدول الدراسي', 'وكيل المدرسة', 'مدير المدرسة'], true)}
    `;
    const printed = printHtmlDocument({
      title: titleLabel,
      bodyHtml: tableHtml,
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 8,
    });
    closeModal();
    showToast(printed ? 'تم إرسال الجدول الأسبوعي للطباعة الفعلية' : 'تعذر فتح نافذة الطباعة');
  });
}

function openTeacherEvalModal(teacherId: string, selectedDate: string) {
  const teacher = store.state.staff.find((u) => u.id === teacherId);
  if (!teacher) return;
  const existing = store.state.teacherEvals.find((e) => e.teacherId === teacherId);

  openModal(
    `تقييم ومراقبة أداء المعلم · ${teacher.name}`,
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="ev-prep">جودة التحضير والإعداد (0 - 100)</label>
          <input id="ev-prep" type="number" class="ctrl tabular-nums" min="0" max="100" value="${existing?.prepScore ?? 90}" />
        </div>
        <div class="form-field">
          <label for="ev-deliv">كفاءة الشرح والتفاعل (0 - 100)</label>
          <input id="ev-deliv" type="number" class="ctrl tabular-nums" min="0" max="100" value="${existing?.deliveryScore ?? 90}" />
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="ev-commit">الالتزام بوقت الحصة والمنهج (0 - 100)</label>
          <input id="ev-commit" type="number" class="ctrl tabular-nums" min="0" max="100" value="${existing?.commitmentScore ?? 90}" />
        </div>
        <div class="form-field">
          <label for="ev-subs">عدد حصص الاحتياط المغطاة</label>
          <input id="ev-subs" type="number" class="ctrl tabular-nums" min="0" max="50" value="${existing?.substitutesCovered ?? 0}" />
        </div>
      </div>

      <div class="form-field">
        <label for="ev-note">ملاحظات الزيارة الإشرافية / التوصيات</label>
        <input id="ev-note" type="text" class="ctrl" value="${escapeHtml(existing?.supervisorNote || '')}" placeholder="مثال: ضبط ممتاز للصف والتزام بوقت الحصة..." />
      </div>

      <button type="button" class="btn btn-primary" id="ev-save-btn">اعتماد تقييم الأداء</button>
    `
  );

  document.getElementById('ev-save-btn')?.addEventListener('click', () => {
    const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(n) ? n : 90)));
    store.saveTeacherEvaluation({
      teacherId,
      prepScore: clamp(Number((document.getElementById('ev-prep') as HTMLInputElement).value)),
      deliveryScore: clamp(Number((document.getElementById('ev-deliv') as HTMLInputElement).value)),
      commitmentScore: clamp(Number((document.getElementById('ev-commit') as HTMLInputElement).value)),
      substitutesCovered: Math.max(0, Math.round(Number((document.getElementById('ev-subs') as HTMLInputElement).value) || 0)),
      lastEvaluated: selectedDate,
      supervisorNote: (document.getElementById('ev-note') as HTMLInputElement).value.trim(),
    });
    closeModal();
    showToast(`تم تحديث سجل أداء المعلم ${teacher.name}`);
  });
}

function openTeacherDailyLogModal(teacherId: string, selectedDate: string) {
  const teacher = store.state.staff.find((u) => u.id === teacherId);
  if (!teacher) return;
  const existing = store.state.teacherDailyLogs.find((l) => l.date === selectedDate && l.teacherId === teacherId);

  openModal(
    `سجل دوام وتأخر المعلم · ${teacher.name} (${selectedDate})`,
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="tl-status">حالة الدوام</label>
          <select id="tl-status" class="ctrl">
            <option value="present" ${existing?.status === 'present' ? 'selected' : ''}>حاضر في الموعد</option>
            <option value="late" ${existing?.status === 'late' ? 'selected' : ''}>متأخر عن الطابور / الحصة</option>
            <option value="excused" ${existing?.status === 'excused' ? 'selected' : ''}>غائب بعذر</option>
            <option value="absent" ${existing?.status === 'absent' ? 'selected' : ''}>غائب بدون عذر</option>
            <option value="leave" ${existing?.status === 'leave' ? 'selected' : ''}>إجازة معتمدة</option>
          </select>
        </div>
        <div class="form-field">
          <label for="tl-arrival">وقت الحضور الفعلي</label>
          <input id="tl-arrival" type="time" class="ctrl tabular-nums" value="${escapeHtml(existing?.arrivalTime || '07:30')}" />
        </div>
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="tl-late-min">دقائق التأخر (إن وجد)</label>
          <input id="tl-late-min" type="number" class="ctrl tabular-nums" min="0" max="240" value="${existing?.lateMinutes ?? 0}" />
        </div>
        <div class="form-field">
          <label for="tl-delivered">عدد الحصص المنفذة اليوم</label>
          <input id="tl-delivered" type="number" class="ctrl tabular-nums" min="0" max="10" value="${existing?.periodsDelivered ?? 4}" />
        </div>
      </div>

      <div class="form-field">
        <label for="tl-note">ملاحظة الدوام</label>
        <input id="tl-note" type="text" class="ctrl" value="${escapeHtml(existing?.note || '')}" placeholder="مثال: حضر الحصة الأولى في الموعد / عذر طارئ..." />
      </div>

      <button type="button" class="btn btn-primary" id="tl-save-btn">حفظ سجل اليوم للمعلم</button>
    `
  );

  document.getElementById('tl-save-btn')?.addEventListener('click', () => {
    const status = (document.getElementById('tl-status') as HTMLSelectElement).value as TeacherAttendanceStatus;
    store.recordTeacherDailyStatus({
      date: selectedDate,
      teacherId,
      status,
      arrivalTime: (document.getElementById('tl-arrival') as HTMLInputElement).value,
      lateMinutes: Math.max(0, Number((document.getElementById('tl-late-min') as HTMLInputElement).value) || 0),
      periodsDelivered: Math.max(0, Number((document.getElementById('tl-delivered') as HTMLInputElement).value) || 0),
      note: (document.getElementById('tl-note') as HTMLInputElement).value.trim(),
    });
    closeModal();
    showToast(`تم تسجيل دوام ${teacher.name} بتاريخ ${selectedDate}`);
  });
}

function openDutyModal() {
  const s = store.state;
  const workDays = getWorkDaysFromCalendar(s.schoolCalendar);
  const activeStaff = s.staff.filter((u) => u.active);

  openModal(
    'تعيين المشرف المناوب اليومي',
    `
      <div class="form-field">
        <label for="du-day">اليوم الدراسي</label>
        <select id="du-day" class="ctrl">
          ${workDays.map((d) => `<option value="${d}">${ARABIC_WEEKDAYS[d]}</option>`).join('')}
        </select>
      </div>
      <div class="form-field">
        <label for="du-staff">المشرف / المعلم المناوب</label>
        <select id="du-staff" class="ctrl">
          ${activeStaff.map((u) => `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.role)})</option>`).join('')}
        </select>
      </div>
      <div class="form-field">
        <label for="du-area">نطاق المناوبة</label>
        <input id="du-area" type="text" class="ctrl" value="الساحة الرئيسية وبوابة الدخول" />
      </div>
      <button type="button" class="btn btn-primary" id="du-save-btn">اعتماد المناوب</button>
    `
  );

  document.getElementById('du-save-btn')?.addEventListener('click', () => {
    const dayIndex = Number((document.getElementById('du-day') as HTMLSelectElement).value);
    const supervisorId = (document.getElementById('du-staff') as HTMLSelectElement).value;
    const supervisor = activeStaff.find((u) => u.id === supervisorId);
    const area = (document.getElementById('du-area') as HTMLInputElement).value.trim() || 'الإشراف العام';
    if (!supervisor) return;
    store.setDailyDuty({ dayIndex, supervisorId, supervisorName: supervisor.name, area });
    closeModal();
    showToast(`تم تعيين ${supervisor.name} للمناوبة يوم ${ARABIC_WEEKDAYS[dayIndex]}`);
  });
}

function openCoverRoomModal(roomName: string) {
  const teachers = store.state.staff.filter((u) => u.active && u.role === 'معلم');
  openModal(
    `تكليف معلم احتياط · فصل ${roomName}`,
    `
      <div class="form-field">
        <label for="cov-teacher">اختر المعلم الاحتياط (مع المواد الاحتياطية)</label>
        <select id="cov-teacher" class="ctrl">
          ${teachers
            .map(
              (t) =>
                `<option value="${t.id}">${escapeHtml(t.name)} · ${escapeHtml(t.specialty)}${t.backupSubjects?.length ? ` (احتياط: ${escapeHtml(t.backupSubjects.join('، '))})` : ''}</option>`
            )
            .join('')}
        </select>
      </div>
      <button type="button" class="btn btn-primary" id="cov-save-btn">تأكيد تغطية الحصة</button>
    `
  );
  document.getElementById('cov-save-btn')?.addEventListener('click', () => {
    const tId = (document.getElementById('cov-teacher') as HTMLSelectElement).value;
    const t = teachers.find((x) => x.id === tId);
    if (!t) return;
    store.update((draft) => {
      const room = draft.liveRooms.find((r) => r.name === roomName);
      if (room) {
        room.vacant = false;
        room.subject = `حصة احتياط (${t.specialty})`;
        room.teacher = `الاحتياط: ${t.name}`;
      }
      const ev = draft.teacherEvals.find((e) => e.teacherId === t.id);
      if (ev) ev.substitutesCovered++;
      else {
        draft.teacherEvals.push({
          teacherId: t.id,
          prepScore: 90,
          deliveryScore: 90,
          commitmentScore: 90,
          substitutesCovered: 1,
          lastEvaluated: draft.selectedAttendanceDate,
          supervisorNote: 'مبادرة لتغطية حصة انتظار',
        });
      }
      store.addAudit(false, 'تكليف معلم احتياط لحصة شاغرة', `فصل ${roomName}`, 'فراغ / انتظار', t.name, 'تغطية حصة من جدول الاحتياط');
    });
    closeModal();
    showToast(`تم تكليف ${t.name} لتغطية فصل ${roomName}`);
  });
}

function openGatePassModal(selectedDate: string) {
  const active = store.state.students.filter((s) => s.status !== 'منقول' && s.status !== 'مستبعد');
  openModal(
    `إصدار إذن خروج مبكر (${selectedDate})`,
    `
      <div class="form-field">
        <label for="gp-student">الطالب</label>
        <select id="gp-student" class="ctrl">
          ${active.map((st) => `<option value="${st.id}">${escapeHtml(st.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-grid">
        <div class="form-field"><label for="gp-time">ساعة الخروج</label><input id="gp-time" type="time" class="ctrl" value="10:30" /></div>
        <div class="form-field"><label for="gp-receiver">المستلم (ولي الأمر)</label><input id="gp-receiver" type="text" class="ctrl" value="ولي الأمر" /></div>
      </div>
      <div class="form-field"><label for="gp-reason">السبب</label><input id="gp-reason" type="text" class="ctrl" value="موعد طبي" /></div>
      <button type="button" class="btn btn-primary" id="gp-confirm-btn">اعتماد تصريح البوابة</button>
    `
  );
  document.getElementById('gp-confirm-btn')?.addEventListener('click', () => {
    const id = (document.getElementById('gp-student') as HTMLSelectElement).value;
    const time = (document.getElementById('gp-time') as HTMLInputElement).value;
    const receiver = (document.getElementById('gp-receiver') as HTMLInputElement).value;
    const st = store.state.students.find((x) => x.id === id);
    store.setStudentAttendanceForDate(id, selectedDate, 'L', `خروج مبكر (${time}) مع ${receiver}`);
    store.update(() => {
      store.addAudit(false, 'إصدار تصريح خروج مبكر', `${st?.name || id} (${selectedDate})`, 'حاضر', `خروج مبكر (${time})`, receiver);
    });
    closeModal();
    showToast(`تم اعتماد تصريح البوابة للطالب (${st?.name}) بتاريخ ${selectedDate}`);
  });
}
