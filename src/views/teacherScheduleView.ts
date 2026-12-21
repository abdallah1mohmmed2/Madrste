import { icon } from '../core/icons';
import {
  ARABIC_WEEKDAYS,
  buildDailyBellSchedule,
  escapeHtml,
  getWorkDaysFromCalendar,
} from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  downloadPdfDocument,
  printHtmlDocument,
} from '../core/printEngine';
import { showToast } from '../core/shell';
import { store } from '../core/store';
import { teacherPortalStore } from '../core/teacherPortalStore';
import {
  getTeacherProctoringDuties,
  normalizeArabicSafe,
} from './teacherScheduleHelpers';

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

  const buildSchedulePrintHtml = () => {
    const weeklyRows = workDays
      .map((dayIdx) => {
        const dayLabel = ARABIC_WEEKDAYS[dayIdx] || `يوم ${dayIdx}`;
        const cells = bellPeriods
          .map((p) => {
            const slot = mySlots.find((sl) => sl.dayIndex === dayIdx && sl.period === p.periodNumber);
            if (!slot) return `<td>—</td>`;
            const cls = s.classes.find((c) => c.code === slot.classCode);
            const room = cls?.location ? cls.location.split('·').pop()?.trim() || '' : '';
            return `<td><strong>${escapeHtml(slot.classCode)}</strong><br/><span>${escapeHtml(slot.subject)}</span>${room ? `<br/><small>${escapeHtml(room)}</small>` : ''}</td>`;
          })
          .join('');
        return `<tr><td><strong>${escapeHtml(dayLabel)}</strong></td>${cells}</tr>`;
      })
      .join('');

    const dutiesSection = duties.length
      ? `
        <h3 style="margin:14px 0 6px;font-size:0.9rem;">مهام المراقبة المكلف بها — ${escapeHtml(s.examControl.examTitle)}</h3>
        <table>
          <thead>
            <tr>
              <th>اللجنة</th>
              <th>اليوم</th>
              <th>التاريخ</th>
              <th>الفترة</th>
              <th>المبنى / القاعة</th>
              <th>المادة / المهمة</th>
              <th>الدور</th>
            </tr>
          </thead>
          <tbody>
            ${duties
              .map(
                (d) => `
              <tr>
                <td class="tabular-nums">${d.committeeNumber}</td>
                <td>${escapeHtml(d.dayLabel)}</td>
                <td class="tabular-nums">${escapeHtml(d.dateStr)}</td>
                <td>${escapeHtml(d.periodLabel)}</td>
                <td>${escapeHtml(d.buildingName)} · ${escapeHtml(d.roomName)}</td>
                <td>${escapeHtml(d.subjectName)}</td>
                <td><strong>${escapeHtml(d.role)}</strong></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `
      : `<p style="margin-top:12px;font-size:0.78rem;color:#475569;">لا توجد مهام مراقبة مسندة حالياً.</p>`;

    return `
      ${buildOfficialHeaderHtml({
        letterhead: s.letterhead,
        title: `الجدول الأسبوعي ومهام المراقبة — ${identity.displayName}`,
        subtitle: `إجمالي الحصص المسندة: ${mySlots.length} · مهام المراقبة: ${duties.length}`,
        refCode: 'TCH-SCHED-2026',
      })}
      <table>
        <thead>
          <tr>
            <th>اليوم / الحصة</th>
            ${bellPeriods
              .map(
                (p) =>
                  `<th>${escapeHtml(p.label)}<br/><small style="font-weight:400;">${escapeHtml(p.startTime)}</small></th>`
              )
              .join('')}
          </tr>
        </thead>
        <tbody>${weeklyRows}</tbody>
      </table>
      ${dutiesSection}
      ${buildOfficialFooterHtml(['المعلم', 'وكيل المدرسة', 'مدير المدرسة'], true)}
    `;
  };

  container.innerHTML = `
    <section class="surface-card" style="gap:10px;">
      <div class="section-head" style="flex-wrap:wrap; gap:8px;">
        <div>
          <h2 class="section-title">جدولي الأسبوعي الشخصي</h2>
          <div class="compact-inline-summary">
            <span>${escapeHtml(identity.displayName)}</span>
            <span class="meta-sep">·</span>
            <span>الحصص المسندة: <strong class="tabular-nums">${mySlots.length}</strong></span>
            ${mySlots.length === 0 ? `<span class="meta-sep">·</span><span class="status-warning">لم تُسند حصص في الجدول بعد</span>` : ''}
            <span class="meta-sep">·</span>
            <span>المراقبة: <strong class="tabular-nums">${duties.length}</strong></span>
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm btn-primary" id="ts-print-btn">${icon('print', 14)}<span>طباعة جدولي</span></button>
          <button type="button" class="btn btn-sm" id="ts-pdf-btn">${icon('import', 14)}<span>تحميل PDF</span></button>
        </div>
      </div>

      <div class="table-wrap stu-desktop-table">
        <table class="data-table ts-table">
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
                      const room = cls?.location ? cls.location.split('·').pop()?.trim() || '' : '';
                      return `
                        <td style="text-align:center;">
                          <div class="ts-slot-card">
                            <strong>${escapeHtml(slot.classCode)}</strong>
                            <span>${escapeHtml(slot.subject)}</span>
                            ${room ? `<div class="meta-line" style="justify-content:center;"><span>${escapeHtml(room)}</span></div>` : ''}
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

      <div class="stu-mobile-list" aria-label="الجدول الأسبوعي للجوال">
        ${workDays
          .map((dayIdx) => {
            const dayLabel = ARABIC_WEEKDAYS[dayIdx] || `يوم ${dayIdx}`;
            const daySlots = bellPeriods
              .map((p) => ({
                period: p,
                slot: mySlots.find((sl) => sl.dayIndex === dayIdx && sl.period === p.periodNumber),
              }))
              .filter((x) => Boolean(x.slot));
            return `
              <div class="stu-mobile-row">
                <div class="stu-mobile-head">
                  <strong>${escapeHtml(dayLabel)}</strong>
                  <span class="meta-line tabular-nums">${daySlots.length ? `${daySlots.length} حصص` : 'بدون حصص'}</span>
                </div>
                ${
                  daySlots.length
                    ? `<div class="tb-mobile-grid">
                        ${daySlots
                          .map(
                            ({ period, slot }) => `
                          <div class="ts-slot-card">
                            <strong>${escapeHtml(period.label)} · ${escapeHtml(slot!.classCode)}</strong>
                            <span>${escapeHtml(slot!.subject)} (${escapeHtml(period.startTime)})</span>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                    : ''
                }
              </div>
            `;
          })
          .join('')}
      </div>
    </section>

    <section class="surface-card" style="gap:10px;">
      <div class="section-head" style="flex-wrap:wrap; gap:8px;">
        <div>
          <h2 class="section-title">مهام المراقبة المكلف بها</h2>
          <div class="meta-line"><span>${escapeHtml(s.examControl.examTitle)}</span></div>
        </div>
        <span class="status-text status-info">${duties.length === 1 ? 'مهمة واحدة' : `${duties.length} مهام`}</span>
      </div>

      ${
        duties.length
          ? `<div class="bento-equal-2" style="gap:8px;">
              ${duties
                .map(
                  (d) => `
                <div class="desk-tile" style="gap:4px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <strong>لجنة ${d.committeeNumber} — ${escapeHtml(d.dayLabel)}</strong>
                    <span class="status-text ${d.role === 'أساسي' ? 'status-success' : 'status-warning'}">${escapeHtml(d.role)}</span>
                  </div>
                  <div class="compact-inline-summary">
                    <span class="tabular-nums">${escapeHtml(d.dateStr)}</span>
                    <span class="meta-sep">·</span>
                    <span>${escapeHtml(d.periodLabel)}</span>
                    <span class="meta-sep">·</span>
                    <span>${escapeHtml(d.buildingName)} / ${escapeHtml(d.roomName)}</span>
                  </div>
                  <div class="meta-line"><span>المادة / المهمة: <strong>${escapeHtml(d.subjectName)}</strong></span></div>
                </div>
              `
                )
                .join('')}
            </div>`
          : `<div class="meta-line"><span>لا توجد مهام مراقبة مسندة لك حالياً.</span></div>`
      }
    </section>
  `;

  document.getElementById('ts-print-btn')?.addEventListener('click', () => {
    const printed = printHtmlDocument({
      title: `جدول ${identity.displayName}`,
      bodyHtml: buildSchedulePrintHtml(),
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 8,
    });
    showToast(
      printed
        ? 'تم تجهيز جدولك الشخصي ومهام المراقبة وفتح نافذة الطباعة'
        : 'تعذر فتح نافذة الطباعة'
    );
  });

  document.getElementById('ts-pdf-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('ts-pdf-btn') as HTMLButtonElement | null;
    if (btn) btn.disabled = true;
    try {
      const ok = await downloadPdfDocument(`جدول_${identity.displayName}.pdf`, {
        title: `جدول ${identity.displayName}`,
        bodyHtml: buildSchedulePrintHtml(),
        paperSize: 'A4',
        orientation: 'landscape',
        marginMm: 8,
      });
      showToast(ok ? 'تم تنزيل جدولك الشخصي بصيغة PDF' : 'تعذر إنشاء ملف PDF');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}
