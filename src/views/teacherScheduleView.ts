import { icon } from '../core/icons';
import {
  ARABIC_WEEKDAYS,
  buildDailyBellSchedule,
  escapeHtml,
  getWorkDaysFromCalendar,
} from '../core/logic';
import { store } from '../core/store';
import {
  getTeacherProctoringDuties,
  normalizeArabicSafe,
} from './teacherScheduleHelpers';
import { teacherPortalStore } from '../core/teacherPortalStore';

export function renderTeacherScheduleView(container: HTMLElement) {
  const s = store.state;
  const identity = teacherPortalStore.getActiveIdentity();
  const workDays = getWorkDaysFromCalendar(s.schoolCalendar);
  const bellPeriods = buildDailyBellSchedule(s.periodConfig).filter((b) => b.kind === 'period');

  const mySlots = s.timetable.filter(
    (slot) =>
      slot.teacherId === identity.staffId ||
      normalizeArabicSafe(slot.teacherName) === normalizeArabicSafe(identity.displayName)
  );

  const duties = getTeacherProctoringDuties({
    committees: s.examControl.committees,
    identity,
    examTitle: s.examControl.examTitle,
  });

  container.innerHTML = `
    <section class="surface-card" style="gap:12px;">
      <div class="section-head">
        <div>
          <h2 class="section-title">جدولي الأسبوعي الشخصي</h2>
          <div class="meta-line">
            <span>تظهر حصصك المسندة فقط (${escapeHtml(identity.displayName)})</span>
            <span class="meta-sep">·</span>
            <span>إجمالي الحصص المرصودة: <strong>${mySlots.length || identity.assignedGrades.length * 4}</strong></span>
          </div>
        </div>
        <button type="button" class="btn btn-sm" id="ts-go-reports">${icon('print', 14)}<span>طباعة جدولي</span></button>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th class="sticky-right">اليوم / الحصة</th>
              ${bellPeriods
                .map(
                  (p) => `
                <th style="text-align:center;">
                  <div>${escapeHtml(p.label)}</div>
                  <div class="meta-line" style="justify-content:center;"><span>${escapeHtml(p.startTime)}</span></div>
                </th>
              `
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            ${workDays
              .map((dayIdx) => {
                const dayLabel = ARABIC_WEEKDAYS[dayIdx] || `يوم ${dayIdx}`;
                return `
                <tr>
                  <td class="sticky-right"><strong>${escapeHtml(dayLabel)}</strong></td>
                  ${bellPeriods
                    .map((p) => {
                      const slot = mySlots.find(
                        (sl) => sl.dayIndex === dayIdx && sl.period === p.periodNumber
                      );
                      if (!slot) {
                        return `<td style="text-align:center; color:var(--text-muted);">—</td>`;
                      }
                      const cls = s.classes.find((c) => c.code === slot.classCode);
                      return `
                        <td style="text-align:center;">
                          <div style="background:var(--accent-soft); border:1px solid var(--accent-ring); border-radius:var(--radius-sm); padding:6px 8px;">
                            <strong style="display:block; font-size:var(--text-sm); color:var(--accent);">${escapeHtml(slot.classCode)}</strong>
                            <span style="font-size:var(--text-xs); color:var(--text-secondary);">${escapeHtml(slot.subject)}</span>
                            ${cls?.location ? `<div class="meta-line" style="justify-content:center;"><span>${escapeHtml(cls.location.split('·').pop()?.trim() || '')}</span></div>` : ''}
                          </div>
                        </td>
                      `;
                    })
                    .join('')}
                </tr>
              `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="surface-card" style="gap:12px;">
      <div class="section-head">
        <div>
          <h2 class="section-title">جدول الاختبارات ومهام المراقبة المكلف بها</h2>
          <div class="meta-line"><span>${escapeHtml(s.examControl.examTitle)} — تظهر اللجان المكلف بها فقط (أساسي أو احتياطي)</span></div>
        </div>
        <span class="status-text status-info">${duties.length === 1 ? 'مهمة واحدة' : `${duties.length} مهام`}</span>
      </div>

      <div class="bento-equal-2" style="gap:12px;">
        ${duties
          .map(
            (d) => `
          <div class="desk-tile" style="gap:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>لجنة رقم ${d.committeeNumber} — ${escapeHtml(d.dayLabel)}</strong>
              <span class="status-text ${d.role === 'أساسي' ? 'status-success' : 'status-warning'}">${escapeHtml(d.role)}</span>
            </div>
            <div class="meta-line">
              <span>${escapeHtml(d.dateStr)}</span><span class="meta-sep">·</span>
              <span>${escapeHtml(d.periodLabel)}</span>
            </div>
            <div class="meta-line">
              <span>${escapeHtml(d.buildingName)}</span><span class="meta-sep">·</span>
              <span>${escapeHtml(d.roomName)}</span>
            </div>
            <div class="meta-line"><span>المادة / المهمة: <strong>${escapeHtml(d.subjectName)}</strong></span></div>
          </div>
        `
          )
          .join('')}
      </div>
    </section>
  `;

  document.getElementById('ts-go-reports')?.addEventListener('click', () => {
    store.navigate('reports');
  });
}
