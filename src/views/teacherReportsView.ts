import { icon } from '../core/icons';
import {
  ARABIC_WEEKDAYS,
  calcAttendanceStats,
  calcGradebookResult,
  collectMergedAttendanceForMonth,
  escapeHtml,
  getSchoolMonthHolidayDays,
  getWorkDaysFromCalendar,
} from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  downloadCsvExcel,
  printHtmlDocument,
} from '../core/printEngine';
import { showToast } from '../core/shell';
import { store } from '../core/store';
import {
  getTeacherProctoringDuties,
  getTeacherScopedStudents,
  getTeacherScopedSubjects,
  stripSecretStudentFieldsForTeacher,
} from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';

type TeacherReportKey = 'coursework' | 'monthly' | 'attendance' | 'remediation' | 'pacing' | 'schedule';
let activeReport: TeacherReportKey = 'coursework';

export function renderTeacherReportsView(container: HTMLElement) {
  const s = store.state;
  const identity = teacherPortalStore.getActiveIdentity();
  const scopedSubjects = getTeacherScopedSubjects(s.subjects, identity);
  const activeSubject = scopedSubjects[0] || store.getSubjectSchema(s.gradebookSchemaKey);
  const subKey = 'key' in activeSubject ? activeSubject.key : s.gradebookSchemaKey;
  const scopedStudents = getTeacherScopedStudents(s.students, identity).map(
    stripSecretStudentFieldsForTeacher
  );

  const allReportCards: Array<{ id: TeacherReportKey; title: string; desc: string; show: boolean }> = [
    {
      id: 'coursework',
      title: 'كشف أعمال السنة (دفتر الأستاذ)',
      desc: `خاص بمادتك (${activeSubject.name}) وشعبك فقط دون أي أرقام سرية`,
      show: true,
    },
    {
      id: 'monthly',
      title: 'سجل المحصلات الشهرية',
      desc: 'ملخص درجات الشهر الحالي مع مقارنة سريعة بالشهر السابق',
      show: true,
    },
    {
      id: 'attendance',
      title: 'كشف الغياب اليومي والشهري',
      desc: `خاص بطلاب صفك (${identity.homeroomGrade || identity.assignedGrades.join('، ')})`,
      show: identity.hasAttendanceDuty,
    },
    {
      id: 'remediation',
      title: 'كشف المتعثرين وخطة العلاج',
      desc: 'رصد الطلاب دون 60% مع خطة المعالجة المقترحة للمتابعة',
      show: true,
    },
    {
      id: 'pacing',
      title: 'تقرير إنجاز المنهج للوكيل',
      desc: 'ملخص الدروس المنفذة من دفتر التحضير مقارنة بالخطة الفصلية',
      show: true,
    },
    {
      id: 'schedule',
      title: 'جدولي المدرسي وجدول المراقبة',
      desc: 'جدول حصصك الأسبوعي الشخصي مع لجان الاختبارات المكلف بها',
      show: true,
    },
  ];
  const reportCards = allReportCards.filter((c) => c.show);

  if (!reportCards.some((c) => c.id === activeReport)) {
    activeReport = 'coursework';
  }

  let previewRowsHtml = '';
  let tableHeadHtml = '';
  let csvHeaders: string[] = [];
  let csvRows: Array<Array<string | number>> = [];
  let reportTitle = '';

  if (activeReport === 'coursework' || activeReport === 'monthly') {
    reportTitle =
      activeReport === 'coursework'
        ? `كشف أعمال السنة (دفتر الأستاذ) — ${activeSubject.name}`
        : `سجل المحصلات الشهرية — ${activeSubject.name}`;

    tableHeadHtml = `
      <tr>
        <th>الطالب</th>
        <th>الشعبة</th>
        ${activeSubject.cols.map((c) => `<th style="text-align:center;">${escapeHtml(c.label)} / ${c.max}</th>`).join('')}
        <th style="text-align:center;">المحصلة</th>
        <th style="text-align:center;">النسبة</th>
      </tr>
    `;
    csvHeaders = [
      'الطالب',
      'الشعبة',
      ...activeSubject.cols.map((c) => `${c.label} (${c.max})`),
      'المحصلة',
      'النسبة %',
    ];

    previewRowsHtml = scopedStudents
      .map((st) => {
        const gbRow = s.gradebookRows.find((r) => r.studentId === st.id);
        const scores = gbRow?.scores[subKey] || {};
        const res = calcGradebookResult(scores, activeSubject.cols, s.gradebookRounding);
        csvRows.push([
          st.name,
          st.grade,
          ...activeSubject.cols.map((c) => String(scores[c.key] ?? '')),
          res.earned,
          res.pct,
        ]);
        return `
          <tr>
            <td><strong>${escapeHtml(st.name)}</strong></td>
            <td>${escapeHtml(st.grade)}</td>
            ${activeSubject.cols
              .map((c) => `<td style="text-align:center;" class="tabular-nums">${escapeHtml(scores[c.key] ?? '—')}</td>`)
              .join('')}
            <td style="text-align:center;" class="tabular-nums"><strong dir="ltr" style="display:inline-block;">${res.earned} / ${res.max}</strong></td>
            <td style="text-align:center;" class="tabular-nums">${res.pct}%</td>
          </tr>
        `;
      })
      .join('');
  } else if (activeReport === 'attendance') {
    reportTitle = `كشف الغياب اليومي والشهري — ${identity.homeroomGrade || identity.assignedGrades.join('، ')}`;
    tableHeadHtml = `
      <tr>
        <th>الطالب</th>
        <th>الشعبة</th>
        <th style="text-align:center;">حضور</th>
        <th style="text-align:center;">غياب</th>
        <th style="text-align:center;">إذن/عذر</th>
        <th style="text-align:center;">نسبة الانضباط</th>
      </tr>
    `;
    csvHeaders = ['الطالب', 'الشعبة', 'حضور', 'غياب', 'عذر', 'نسبة الانضباط %'];
    const holidayDays = getSchoolMonthHolidayDays(s.schoolCalendar, s.selectedAttendanceDate);
    previewRowsHtml = scopedStudents
      .map((st) => {
        const stats = calcAttendanceStats(
          st,
          collectMergedAttendanceForMonth(st.id, s.attendance[st.id]?.records, s.datedAttendance, s.selectedAttendanceDate),
          undefined,
          undefined,
          holidayDays
        );
        csvRows.push([st.name, st.grade, stats.P, stats.A, stats.E, stats.pct]);
        return `
          <tr>
            <td><strong>${escapeHtml(st.name)}</strong></td>
            <td>${escapeHtml(st.grade)}</td>
            <td style="text-align:center;" class="tabular-nums">${stats.P}</td>
            <td style="text-align:center;" class="tabular-nums ${stats.A >= 3 ? 'status-danger' : ''}">${stats.A}</td>
            <td style="text-align:center;" class="tabular-nums">${stats.E}</td>
            <td style="text-align:center;" class="tabular-nums"><strong>${stats.pct}%</strong></td>
          </tr>
        `;
      })
      .join('');
  } else if (activeReport === 'remediation') {
    reportTitle = `كشف الطلاب المتعثرين وخطة العلاج — ${activeSubject.name}`;
    tableHeadHtml = `
      <tr>
        <th>الطالب</th>
        <th>الشعبة</th>
        <th style="text-align:center;">المحصلة</th>
        <th style="text-align:center;">النسبة</th>
        <th>الخطة العلاجية المقترحة</th>
      </tr>
    `;
    csvHeaders = ['الطالب', 'الشعبة', 'المحصلة', 'النسبة %', 'الخطة العلاجية المقترحة'];
    const atRisk = scopedStudents
      .map((st) => {
        const gbRow = s.gradebookRows.find((r) => r.studentId === st.id);
        const scores = gbRow?.scores[subKey] || {};
        const res = calcGradebookResult(scores, activeSubject.cols, s.gradebookRounding);
        return { st, res };
      })
      .filter((x) => x.res.pct < 60 || x.res.isAtRisk)
      .sort((a, b) => a.res.pct - b.res.pct);

    previewRowsHtml = atRisk
      .map(({ st, res }) => {
        const plan =
          res.pct < 40
            ? 'جلسة تقوية فردية + إشعار ولي الأمر + ورقة عمل أساسية'
            : 'مراجعة أسبوعية في المهارات الأساسية + اختبار تحسين قصير';
        csvRows.push([st.name, st.grade, `${res.earned}/${res.max}`, res.pct, plan]);
        return `
          <tr>
            <td><strong>${escapeHtml(st.name)}</strong></td>
            <td>${escapeHtml(st.grade)}</td>
            <td style="text-align:center;" class="tabular-nums">${res.earned} / ${res.max}</td>
            <td style="text-align:center;" class="tabular-nums status-danger"><strong>${res.pct}%</strong></td>
            <td>${escapeHtml(plan)}</td>
          </tr>
        `;
      })
      .join('');
  } else if (activeReport === 'pacing') {
    reportTitle = `تقرير إنجاز المنهج للوكيل — ${identity.displayName}`;
    tableHeadHtml = `
      <tr>
        <th>التاريخ</th>
        <th>الشعبة</th>
        <th>رقم الدرس</th>
        <th>عنوان الدرس</th>
        <th>الصفحات</th>
      </tr>
    `;
    csvHeaders = ['التاريخ', 'الشعبة', 'رقم الدرس', 'عنوان الدرس', 'الصفحات'];
    const myLogs = s.teacherLessonLogs.filter((l) => l.teacherId === identity.staffId);
    previewRowsHtml = myLogs
      .map((l) => {
        csvRows.push([l.date, l.classCode, l.lessonIndex, l.lessonTitle, l.pageRef]);
        return `
          <tr>
            <td class="tabular-nums">${escapeHtml(l.date)}</td>
            <td>${escapeHtml(l.classCode)}</td>
            <td class="tabular-nums">${l.lessonIndex}</td>
            <td><strong>${escapeHtml(l.lessonTitle)}</strong></td>
            <td>${escapeHtml(l.pageRef)}</td>
          </tr>
        `;
      })
      .join('');
  } else {
    reportTitle = `الجدول المدرسي ومهام المراقبة — ${identity.displayName}`;
    const duties = getTeacherProctoringDuties({
      committees: s.examControl.committees,
      identity,
    });
    const workDays = getWorkDaysFromCalendar(s.schoolCalendar);
    tableHeadHtml = `
      <tr>
        <th>اليوم</th>
        <th>التفاصيل</th>
        <th>الشعبة / القاعة</th>
        <th>الصفة</th>
      </tr>
    `;
    csvHeaders = ['اليوم', 'التفاصيل', 'الشعبة / القاعة', 'الصفة'];
    const slotRows = s.timetable
      .filter((sl) => sl.teacherId === identity.staffId)
      .filter((sl) => workDays.includes(sl.dayIndex))
      .map((sl) => {
        const day = ARABIC_WEEKDAYS[sl.dayIndex] || `يوم ${sl.dayIndex}`;
        csvRows.push([day, `الحصة ${sl.period} — ${sl.subject}`, sl.classCode, 'حصة دراسية']);
        return `
          <tr>
            <td><strong>${escapeHtml(day)}</strong></td>
            <td>الحصة ${sl.period} — ${escapeHtml(sl.subject)}</td>
            <td>${escapeHtml(sl.classCode)}</td>
            <td>حصة دراسية</td>
          </tr>
        `;
      });
    const dutyRows = duties.map((d) => {
      csvRows.push([`${d.dayLabel} (${d.dateStr})`, `${d.periodLabel} — ${d.subjectName}`, `لجنة ${d.committeeNumber} · ${d.roomName}`, d.role]);
      return `
        <tr>
          <td><strong>${escapeHtml(d.dayLabel)} (${escapeHtml(d.dateStr)})</strong></td>
          <td>${escapeHtml(d.periodLabel)} — ${escapeHtml(d.subjectName)}</td>
          <td>لجنة ${d.committeeNumber} · ${escapeHtml(d.roomName)}</td>
          <td>${escapeHtml(d.role)}</td>
        </tr>
      `;
    });
    previewRowsHtml = [...slotRows, ...dutyRows].join('');
  }

  container.innerHTML = `
    <div class="notice-banner notice-info">
      <span>تعرض هذه الصفحة تقارير عملك فقط (دون كشوف الكنترول العامة أو الأرقام السرية أو الشهادات المدرسية أو المالية).</span>
    </div>

    <section class="bento-equal-2" style="gap:12px;">
      ${reportCards
        .map(
          (rc) => `
        <button type="button" class="surface-card" data-tr-pick="${rc.id}" style="text-align:right; cursor:pointer; border-color:${activeReport === rc.id ? 'var(--accent)' : 'var(--border-hairline)'}; background:${activeReport === rc.id ? 'var(--accent-soft)' : 'var(--surface)'};">
          <strong style="font-size:var(--text-base); color:${activeReport === rc.id ? 'var(--accent)' : 'var(--text-primary)'};">${escapeHtml(rc.title)}</strong>
          <div class="meta-line"><span>${escapeHtml(rc.desc)}</span></div>
        </button>
      `
        )
        .join('')}
    </section>

    <section class="surface-card" style="gap:12px;">
      <div class="toolbar">
        <div>
          <h2 class="section-title">${escapeHtml(reportTitle)}</h2>
          <div class="meta-line"><span>إعداد: ${escapeHtml(identity.displayName)}</span></div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-primary btn-sm" id="tr-print-btn">
            ${icon('print', 14)}
            <span>طباعة / PDF</span>
          </button>
          <button type="button" class="btn btn-success btn-sm" id="tr-excel-btn">
            ${icon('import', 14)}
            <span>تصدير Excel</span>
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>${tableHeadHtml}</thead>
          <tbody>
            ${previewRowsHtml || `<tr><td colspan="6" style="text-align:center; color:var(--text-muted); padding:20px;">لا توجد بيانات متاحة لهذا التقرير.</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-tr-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeReport = btn.dataset.trPick as TeacherReportKey;
      renderTeacherReportsView(container);
    });
  });

  document.getElementById('tr-print-btn')?.addEventListener('click', () => {
    const bodyHtml = `
      <div class="print-doc">
        ${buildOfficialHeaderHtml({
          letterhead: s.letterhead,
          title: reportTitle,
          subtitle: `الأستاذ: ${identity.displayName}`,
        })}
        <table>
          <thead>${tableHeadHtml}</thead>
          <tbody>${previewRowsHtml}</tbody>
        </table>
        ${buildOfficialFooterHtml(['توقيع معلم المادة', 'اعتماد وكيل المدرسة'])}
      </div>
    `;
    printHtmlDocument({
      title: reportTitle,
      bodyHtml,
      paperSize: 'A4',
      orientation: activeReport === 'coursework' || activeReport === 'monthly' ? 'landscape' : 'portrait',
    });
  });

  document.getElementById('tr-excel-btn')?.addEventListener('click', () => {
    downloadCsvExcel(`${activeReport}_${identity.staffId}.csv`, csvHeaders, csvRows);
    showToast('تم تصدير ملف Excel بنجاح (دون أي بيانات سرية)');
  });
}
