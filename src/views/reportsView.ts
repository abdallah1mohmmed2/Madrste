import { resolveGradePolicyForStudent } from '../core/gradesConfigRepository';
import { icon } from '../core/icons';
import {
  CURRENCY_SYMBOLS,
  buildControlRosterGroups,
  calcAccountSummary,
  calcAttendanceStats,
  collectMergedAttendanceForMonth,
  escapeHtml,
  extractSectionLetter,
  getAvailableSectionLetters,
  getSchoolMonthHolidayDays,
  normalizeArabic,
  type ControlRosterItem,
  type RosterGenderMode,
  type RosterResultFilter,
  type RosterSectionMode,
} from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  downloadCsvExcel,
  downloadPdfDocument,
  downloadStandaloneHtml,
  printHtmlDocument,
} from '../core/printEngine';
import {
  buildAcademicTermOptions,
  buildFinanceReportDataset,
  buildOpsReportDataset,
  buildStatsReportDataset,
  canAccessReportTemplate,
  canShowSecretControlColumn,
  evaluateControlScoreOrPending,
  formatTodayDateSlash,
  isBasicStageGrade,
  isSecondaryStageGrade,
  resolveActualExamScore,
  type ReportDataset,
} from '../core/reportsLogic';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import { registerViewCleanup } from '../core/viewLifecycle';
import { renderAnnualSheetWorkspace } from './annualSheetPanel';
import { renderCertOverlayWorkspace } from './certOverlayPanel';
import { renderOfficialTemplatesWorkspace } from './officialTemplatesPanel';
import { renderAppreciationCertsWorkspace } from './appreciationCertsPanel';

import { isStaffTeacher } from '../core/staffProfileLogic';
import {
  buildVerificationPayload,
  computeDocVerificationHash,
  generateQrSvgString,
} from '../core/qrGenerator';

interface ReportTemplate {
  id: string;
  cat: 'official' | 'appreciation' | 'control' | 'stats' | 'ops' | 'finance' | 'staff';
  name: string;
  layout: 'portrait' | 'landscape';
  sensitive: boolean;
  signatories: string[];
}

const CATEGORIES: Array<{ id: ReportTemplate['cat']; label: string }> = [
  { id: 'official', label: 'القوالب الرسمية (18)' },
  { id: 'appreciation', label: 'شهادات تقديرية' },
  { id: 'control', label: 'الكنترول والنتائج (8)' },
  { id: 'stats', label: 'الإحصاء والتخطيط (2)' },
  { id: 'ops', label: 'الانضباط والخدمات (4)' },
  { id: 'finance', label: 'المالية والرسوم (4)' },
  { id: 'staff', label: 'شؤون المدرسين والكادر (3)' },
];

const TEMPLATES: ReportTemplate[] = [
  { id: 'o18_studio', cat: 'official', name: 'حزمة القوالب الرسمية اليمنية المعتمدة (18 قالباً)', layout: 'landscape', sensitive: true, signatories: ['مدير المدرسة'] },
  { id: 'ap_studio', cat: 'appreciation', name: 'استوديو الشهادات التقديرية (طلاب ومدرسين — قوالب جاهزة ومرفوعة)', layout: 'landscape', sensitive: false, signatories: ['مدير المدرسة'] },
  { id: 'c8', cat: 'control', name: 'شهادة تقييم التلميذ (1-8) — الطباعة بالإحداثيات على الورق الرسمي', layout: 'portrait', sensitive: true, signatories: ['مدير المدرسة'] },
  { id: 'c7', cat: 'control', name: 'كشف رصد درجات أعمال السنة لاختبارات النقل (النموذج الرسمي)', layout: 'landscape', sensitive: true, signatories: ['مدير المدرسة', 'ر.ق. الاختبارات', 'مدير التربية بالمديرية', 'مدير إدارة الاختبارات', 'رئيس شعبة المناهج والتوجيه', 'يعتمد مدير عام مكتب التربية'] },
  { id: 'c6', cat: 'control', name: 'كشف النصفي: الناجح والراسب (حسب الشعبة والنوع)', layout: 'landscape', sensitive: false, signatories: ['مُعد الكشف', 'رئيس الكنترول', 'مدير المدرسة'] },
  { id: 'c1', cat: 'control', name: 'كشف درجات نصف العام', layout: 'landscape', sensitive: true, signatories: ['مُعد الكشف', 'رئيس الكنترول', 'مدير المدرسة'] },
  { id: 'c2', cat: 'control', name: 'كشف درجات آخر العام (البياضة)', layout: 'landscape', sensitive: true, signatories: ['مُعد الكشف', 'رئيس الكنترول', 'وكيل المدرسة', 'مدير المدرسة'] },
  { id: 'c3', cat: 'control', name: 'بطاقة النتيجة الفردية (أساسي)', layout: 'portrait', sensitive: false, signatories: ['مربي الصف', 'رئيس الكنترول', 'مدير المدرسة'] },
  { id: 'c4', cat: 'control', name: 'بطاقة النتيجة الفردية (ثانوي)', layout: 'portrait', sensitive: false, signatories: ['رئيس الكنترول', 'وكيل الثانوي', 'مدير المدرسة'] },
  { id: 'c5', cat: 'control', name: 'كشف الصفوف والأوائل', layout: 'portrait', sensitive: false, signatories: ['رئيس الكنترول', 'مدير المدرسة'] },

  { id: 's1', cat: 'stats', name: 'الإحصائية الختامية للعام الدراسي', layout: 'landscape', sensitive: false, signatories: ['مسؤول الإحصاء', 'مدير المدرسة', 'مندوب مكتب التربية'] },
  { id: 's2', cat: 'stats', name: 'إحصائية القيد والنوع (ذكور/إناث)', layout: 'portrait', sensitive: false, signatories: ['شؤون الطلاب', 'مدير المدرسة'] },

  { id: 'o1', cat: 'ops', name: 'كشف الغياب الشهري المعتمد', layout: 'landscape', sensitive: false, signatories: ['مراقب الدور', 'وكيل شؤون الطلاب'] },
  { id: 'o2', cat: 'ops', name: 'كشف عُهد الكتب المدرسية', layout: 'landscape', sensitive: false, signatories: ['أمين المخزن', 'مدير المدرسة'] },
  { id: 'o3', cat: 'ops', name: 'كشف نواقص الأرشيف والملفات', layout: 'portrait', sensitive: false, signatories: ['أمين السر', 'وكيل المدرسة'] },
  { id: 'o4', cat: 'ops', name: 'كشف الشهادات السابقة (ش1–ش11)', layout: 'landscape', sensitive: false, signatories: ['أمين السر', 'مدير المدرسة'] },

  { id: 'f1', cat: 'finance', name: 'كشف المحصلات المالية', layout: 'portrait', sensitive: true, signatories: ['المحاسب', 'أمين الصندوق', 'مدير المدرسة'] },
  { id: 'f2', cat: 'finance', name: 'كشف المساهمات المجتمعية', layout: 'portrait', sensitive: true, signatories: ['المحاسب', 'رئيس مجلس الآباء', 'مدير المدرسة'] },
  { id: 'f3', cat: 'finance', name: 'كشف الذمم التفصيلي (له / عليه)', layout: 'landscape', sensitive: true, signatories: ['المحاسب المالي', 'المراجع الداخلي', 'مدير المدرسة'] },
  { id: 'f4', cat: 'finance', name: 'خلاصة الصندوق اليومي (Z-Report)', layout: 'portrait', sensitive: true, signatories: ['أمين الصندوق', 'المحاسب', 'مدير المدرسة'] },

  { id: 't1', cat: 'staff', name: 'دليل بيانات المدرسين والمواد الاحتياطية', layout: 'landscape', sensitive: false, signatories: ['شؤون الموظفين', 'وكيل المدرسة', 'مدير المدرسة'] },
  { id: 't2', cat: 'staff', name: 'كشف الأنصبة الأسبوعية والإسناد التدريسي', layout: 'landscape', sensitive: false, signatories: ['مشرف الجدول', 'وكيل المدرسة', 'مدير المدرسة'] },
  { id: 't3', cat: 'staff', name: 'مسير الرواتب والبدلات والسلف للموظفين', layout: 'landscape', sensitive: true, signatories: ['المحاسب المالي', 'المراجع الداخلي', 'مدير المدرسة'] },
];

let activeCat: ReportTemplate['cat'] = 'control';
let selectedTplId = 'c8';
let sectionMode: RosterSectionMode = 'all';
let filterGrade = 'all';
let filterLetter = 'أ';
let genderMode: RosterGenderMode = 'split';
let resultFilter: RosterResultFilter = 'all';
let groupBySection = true;
let filterTerm = '';
let lockMode: 'auto' | 'draft' | 'official' = 'auto';
let showSecret = false;
let showRank = true;
let showPhoto = false;
let excludeIso = true;
let showSeal = true;
let layoutOverride: 'portrait' | 'landscape' = 'landscape';
let reportSettingsOpen = false;
let activeReportMenuCleanup: (() => void) | null = null;

function renderReportDatasetTableHtml(ds: ReportDataset): string {
  const summaryHtml = ds.summaryPairs.length
    ? `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:6px 10px; margin-bottom:10px; border:1px solid #cbd5e1; border-radius:6px; background:#f8fafc; font-size:0.74rem; font-weight:700;">
        ${ds.summaryPairs
          .map((p) => {
            const color =
              p.tone === 'success'
                ? '#059669'
                : p.tone === 'danger'
                  ? '#dc2626'
                  : p.tone === 'warning'
                    ? '#b45309'
                    : '#1d4ed8';
            return `<span class="tabular-nums" style="color:${color};">${escapeHtml(p.label)}: ${escapeHtml(p.value)}</span>`;
          })
          .join('')}
      </div>`
    : '';
  const bodyHtml = ds.rows.length
    ? ds.rows
        .map(
          (row) => `
        <tr>
          ${row
            .map((cell, idx) => {
              const str = typeof cell === 'number' ? cell.toLocaleString('en-US') : String(cell);
              const align = idx === 1 || idx === 2 ? 'style="text-align:right;"' : '';
              return `<td class="tabular-nums" ${align}>${escapeHtml(str)}</td>`;
            })
            .join('')}
        </tr>`
        )
        .join('')
    : `<tr><td colspan="${ds.headers.length}" style="text-align:center; padding:18px; color:#64748b;">${escapeHtml(ds.emptyMessage)}</td></tr>`;

  return `
    ${summaryHtml}
    <table class="paper-table">
      <thead>
        <tr>${ds.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
      </thead>
      <tbody>${bodyHtml}</tbody>
    </table>
  `;
}

export function selectReportTemplatePreset(tplId: string) {
  const found = TEMPLATES.find((t) => t.id === tplId);
  if (!found) return;
  activeCat = found.cat;
  selectedTplId = found.id;
  layoutOverride = found.layout;
  if (tplId === 'c6') {
    filterTerm = `نصف العام ${store.state.schoolCalendar.academicYearLabel}`;
    groupBySection = true;
    if (genderMode === 'all') genderMode = 'split';
  }
}

export function renderReportsView(container: HTMLElement) {
  const s = store.state;
  const userRole = s.currentRole;
  const allowSecretColumn = canShowSecretControlColumn(userRole);
  const effectiveShowSecret = allowSecretColumn && showSecret;

  const accessibleTemplates = TEMPLATES.filter((t) => canAccessReportTemplate(userRole, t));
  const accessibleCategories = CATEGORIES.filter((c) => accessibleTemplates.some((t) => t.cat === c.id));

  if (!accessibleTemplates.length) {
    container.innerHTML = `
      <section class="surface-card">
        <div class="notice-banner notice-warning">
          <span><strong>صلاحية محدودة:</strong> مركز التقارير الإدارية والكنترول مخصص لمدير النظام والمشرف والمحاسب فقط. استخدم صفحة «تقارير المعلم» الخاصة بصفوفك وموادك.</span>
        </div>
      </section>
    `;
    return;
  }

  if (!filterTerm) filterTerm = `نصف العام ${s.schoolCalendar.academicYearLabel}`;
  const holidayDays = getSchoolMonthHolidayDays(s.schoolCalendar, s.selectedAttendanceDate);
  const defaultPolicy = resolveGradePolicyForStudent(
    s,
    filterGrade !== 'all' ? { grade: filterGrade } : s.students[0]
  );

  let tpl = accessibleTemplates.find((t) => t.id === selectedTplId);
  if (!tpl) {
    tpl = accessibleTemplates[0];
    selectedTplId = tpl.id;
    activeCat = tpl.cat;
    layoutOverride = tpl.layout;
  } else {
    activeCat = tpl.cat;
  }

  const isDraft = lockMode === 'draft' || (lockMode === 'auto' && s.controlLockLevel < 2);
  const lh = s.letterhead;
  const todaySlash = formatTodayDateSlash();
  const refCode = `REF-${tpl.id.toUpperCase()}-${new Date().getFullYear()}`;
  const termOptions = buildAcademicTermOptions(s.schoolCalendar.academicYearLabel);

  const availableLetters = getAvailableSectionLetters(s.classes);
  if (availableLetters.length > 0 && !availableLetters.some((l) => normalizeArabic(l) === normalizeArabic(filterLetter))) {
    filterLetter = availableLetters[0];
  }
  if (sectionMode === 'single' && (filterGrade === 'all' || !s.classes.some((c) => c.code === filterGrade))) {
    filterGrade = s.classes[0]?.code || 'all';
  }

  // Live filtered students from shared store (applies section & gender filters across templates)
  const scopedStudents = s.students.filter((st) => {
    if (excludeIso && (st.status === 'منقول' || st.status === 'مستبعد')) return false;
    if (sectionMode === 'single' && filterGrade !== 'all' && st.grade !== filterGrade) return false;
    if (sectionMode === 'letter' && filterLetter) {
      if (normalizeArabic(extractSectionLetter(st.grade)) !== normalizeArabic(filterLetter)) return false;
    }
    if (genderMode === 'boys' && st.gender !== 'ذكر') return false;
    if (genderMode === 'girls' && st.gender !== 'أنثى') return false;
    return true;
  });

  const sectionScopeLabel =
    sectionMode === 'single' && filterGrade !== 'all'
      ? `شعبة ${filterGrade}`
      : sectionMode === 'letter'
        ? `شعبة (${filterLetter}) في جميع الفصول`
        : 'جميع الصفوف والشعب';

  const genderScopeLabel =
    genderMode === 'split'
      ? 'الذكور لحالهم والإناث لحالهم'
      : genderMode === 'boys'
        ? 'الذكور فقط (بنين)'
        : genderMode === 'girls'
          ? 'الإناث فقط (بنات)'
          : 'مختلط (بنين وبنات)';

  const resultScopeLabel =
    resultFilter === 'pass' ? 'الناجحون فقط' : resultFilter === 'fail' ? 'الراسبون والمُكملون فقط' : 'الناجح والراسب';

  // Build live paper body & matching CSV dataset by category and exact template ID
  let paperTableHtml = '';
  let activeDataset: ReportDataset | null = null;

  if (tpl.cat === 'finance') {
    activeDataset = buildFinanceReportDataset(tpl.id, {
      scopedStudents,
      financeAccounts: s.financeAccounts,
      communityProjects: s.communityProjects,
      communityDonors: s.communityDonors,
    });
    paperTableHtml = renderReportDatasetTableHtml(activeDataset);
  } else if (tpl.cat === 'ops') {
    activeDataset = buildOpsReportDataset(tpl.id, {
      scopedStudents,
      attendance: s.attendance,
      datedAttendance: s.datedAttendance,
      selectedAttendanceDate: s.selectedAttendanceDate,
      holidayDays,
      textbookSubjects: s.textbookSubjects,
      textbookCustody: s.textbookCustody,
      getStudentTextbookFines: (id) => store.getStudentTextbookFines(id),
      archiveDocs: s.archiveDocs,
    });
    paperTableHtml = renderReportDatasetTableHtml(activeDataset);
  } else if (tpl.cat === 'stats') {
    activeDataset = buildStatsReportDataset(tpl.id, scopedStudents);
    paperTableHtml = renderReportDatasetTableHtml(activeDataset);
  } else if (tpl.cat === 'staff') {
    if (tpl.id === 't2') {
      const teachers = s.staff.filter((u) => isStaffTeacher(u, s.assignments, s.timetable));
      const rows = teachers.map((u, idx) => {
        const assigned = s.assignments.filter((a) => a.teacherId === u.id);
        const subjectsList = assigned.length
          ? assigned.map((a) => `${a.subject} (${a.section} · ${a.hours}ح)`).join('، ')
          : u.specialty;
        return `
          <tr>
            <td class="tabular-nums">${idx + 1}</td>
            <td style="text-align:right;"><strong>${escapeHtml(u.name)}</strong></td>
            <td class="tabular-nums">${escapeHtml(u.id)}</td>
            <td>${escapeHtml(u.specialty)}</td>
            <td style="text-align:right;">${escapeHtml(subjectsList)}</td>
            <td class="tabular-nums">${u.load} / ${u.maxLoad}</td>
            <td>${escapeHtml(u.hrStatus)}</td>
          </tr>
        `;
      });
      paperTableHtml = `
        <table class="paper-table">
          <thead>
            <tr><th>م</th><th>اسم المدرس</th><th>الرقم الوظيفي</th><th>التخصص الأساسي</th><th>الإسناد التدريسي والفصول</th><th>النصاب</th><th>الحالة</th></tr>
          </thead>
          <tbody>${rows.join('') || '<tr><td colspan="7">لا يوجد معلمون مسجلون</td></tr>'}</tbody>
        </table>
      `;
    } else if (tpl.id === 't3') {
      const rows = s.staff.map((u, idx) => {
        const slip = s.staffPayrollSlips.find((p) => p.staffId === u.id);
        const base = slip ? slip.basePay : (u.salary ?? 0);
        const allow = slip ? slip.allowancesTotal + slip.substitutePay + slip.bonuses : 0;
        const ded = slip ? slip.deductions + slip.advanceInstallment : 0;
        const net = slip ? slip.netPay : base;
        return `
          <tr>
            <td class="tabular-nums">${idx + 1}</td>
            <td style="text-align:right;"><strong>${escapeHtml(u.name)}</strong></td>
            <td>${escapeHtml(u.role)}</td>
            <td class="tabular-nums">${base.toLocaleString('en-US')}</td>
            <td class="tabular-nums">${allow.toLocaleString('en-US')}</td>
            <td class="tabular-nums">${ded.toLocaleString('en-US')}</td>
            <td class="tabular-nums"><strong>${net.toLocaleString('en-US')} ر.ي</strong></td>
            <td>${slip ? escapeHtml(slip.status) : 'مسودة'}</td>
          </tr>
        `;
      });
      paperTableHtml = `
        <table class="paper-table">
          <thead>
            <tr><th>م</th><th>الاسم الكامل</th><th>الدور الوظيفي</th><th>الراتب الأساسي</th><th>البدلات</th><th>الخصم والسلف</th><th>الصافي المستحق</th><th>حالة الصرف</th></tr>
          </thead>
          <tbody>${rows.join('') || '<tr><td colspan="8">لا توجد سجلات موظفين</td></tr>'}</tbody>
        </table>
      `;
    } else {
      const rows = s.staff.map((u, idx) => {
        const teacher = isStaffTeacher(u, s.assignments, s.timetable);
        return `
          <tr>
            <td class="tabular-nums">${idx + 1}</td>
            <td style="text-align:right;"><strong>${escapeHtml(u.name)}</strong></td>
            <td class="tabular-nums">${escapeHtml(u.id)}</td>
            <td>${teacher ? 'معلم / مدرس' : 'إداري / مساند'}</td>
            <td>${escapeHtml(u.role)}</td>
            <td>${escapeHtml(u.specialty)}</td>
            <td>${escapeHtml((u.backupSubjects || []).join('، ') || '—')}</td>
            <td class="tabular-nums">${escapeHtml(u.phone || '—')}</td>
            <td>${escapeHtml(u.hrStatus)}</td>
          </tr>
        `;
      });
      paperTableHtml = `
        <table class="paper-table">
          <thead>
            <tr><th>م</th><th>الاسم الكامل</th><th>الرقم الوظيفي</th><th>التصنيف</th><th>الدور</th><th>التخصص</th><th>مواد الاحتياط</th><th>الهاتف</th><th>الحالة</th></tr>
          </thead>
          <tbody>${rows.join('') || '<tr><td colspan="9">لا توجد سجلات كادر</td></tr>'}</tbody>
        </table>
      `;
    }
  } else {
    const rosterBaseStudents = s.students.filter((st) => {
      if (excludeIso && (st.status === 'منقول' || st.status === 'مستبعد')) return false;
      if (tpl.id === 'c3' && !isBasicStageGrade(st.grade)) return false;
      if (tpl.id === 'c4' && !isSecondaryStageGrade(st.grade)) return false;
      return true;
    });
    const rosterItems: ControlRosterItem[] = rosterBaseStudents.map((st) => {
      const ctl = s.controlRows.find((r) => r.studentId === st.id);
      const cw = store.getStudentCourseworkTotal(st.id);
      const actualExam = resolveActualExamScore(ctl);
      const policy = resolveGradePolicyForStudent(s, st);
      const ev = evaluateControlScoreOrPending(cw, actualExam, {
        courseworkMax: policy.controlCourseworkMax,
        examMax: policy.controlExamMax,
        minPaperPct: policy.finalPaperMinPct,
        passingPct: policy.passingPct,
        isMinisterial: policy.isMinisterial,
      });
      const isIsolated = st.status === 'منقول' || st.status === 'مستبعد';
      return {
        student: st,
        coursework: cw,
        finalScore: actualExam === null ? '—' : actualExam,
        total: ev.total,
        status: ev.status,
        tone: ev.tone,
        numericTotal: isIsolated ? -2 : ev.numericTotal,
        isIsolated,
        passed: !isIsolated && ev.passed,
      };
    });

    if (tpl.id === 'c5') {
      rosterItems.sort((a, b) => b.numericTotal - a.numericTotal);
    }

    const groups = buildControlRosterGroups(rosterItems, {
      sectionMode,
      singleGradeCode: filterGrade,
      sectionLetter: filterLetter,
      genderMode,
      resultFilter,
      groupBySection: tpl.id === 'c5' ? false : groupBySection,
    });

    const totalCount = groups.reduce((acc, g) => acc + g.items.length, 0);
    const totalPass = groups.reduce((acc, g) => acc + g.passCount, 0);
    const totalFail = groups.reduce((acc, g) => acc + g.failCount, 0);
    const pendingCount = groups.reduce(
      (acc, g) => acc + g.items.filter((i) => !i.isIsolated && i.status === 'غير مرصود').length,
      0
    );
    const passPct = totalCount > 0 ? Math.round((totalPass / totalCount) * 100) : 0;

    const summaryBar = `
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding: 6px 10px; margin-bottom: 10px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; font-size: 0.74rem; font-weight: 700;">
        <span class="tabular-nums">إجمالي الكشف: ${totalCount} طالب/ة</span>
        <span class="tabular-nums" style="color: #059669;">الناجحون: ${totalPass}</span>
        <span class="tabular-nums" style="color: #dc2626;">الراسبون / المكملون: ${totalFail}</span>
        ${pendingCount > 0 ? `<span class="tabular-nums" style="color: #b45309;">غير مرصود: ${pendingCount}</span>` : ''}
        <span class="tabular-nums" style="color: #1d4ed8;">نسبة النجاح: ${passPct}%</span>
      </div>
    `;

    const groupsHtml = groups
      .map((grp) => {
        const displayItems =
          tpl.id === 'c5'
            ? [...grp.items].sort((a, b) => b.numericTotal - a.numericTotal)
            : grp.items;
        const rowsHtml = displayItems
          .map((item, idx) => {
            const st = item.student;
            const isPending = !item.isIsolated && item.status === 'غير مرصود';
            const resColor = item.isIsolated
              ? '#64748b'
              : isPending
                ? '#b45309'
                : item.passed
                  ? '#059669'
                  : '#dc2626';
            const resWord = item.isIsolated
              ? st.status
              : isPending
                ? 'غير مرصود'
                : item.passed
                  ? 'ناجح'
                  : 'راسب / مكمل';
            const rankText = tpl.id === 'c5' && item.numericTotal >= 0 ? `المركز ${idx + 1}` : item.rankLabel || '';
            const detailDecision = item.isIsolated
              ? escapeHtml(st.status)
              : showRank && rankText
                ? `${escapeHtml(rankText)} · ${escapeHtml(item.status)}`
                : escapeHtml(item.status);
            return `
              <tr style="${item.isIsolated ? 'background:#fef2f2;' : ''}">
                <td class="tabular-nums">${idx + 1}</td>
                ${showPhoto ? '<td>صورة</td>' : ''}
                <td style="text-align:right;"><strong>${escapeHtml(st.name)}</strong></td>
                <td class="tabular-nums">${escapeHtml(st.grade)}</td>
                <td>${st.gender === 'ذكر' ? 'ذكر' : 'أنثى'}</td>
                <td class="tabular-nums">${st.seat || '—'}</td>
                ${effectiveShowSecret ? `<td class="tabular-nums" style="color:#dc2626;font-weight:700;">${st.secret ? `#${escapeHtml(st.secret)}` : '—'}</td>` : ''}
                <td class="tabular-nums">${item.isIsolated ? '—' : item.coursework}</td>
                <td class="tabular-nums">${item.isIsolated ? '—' : escapeHtml(item.finalScore)}</td>
                <td class="tabular-nums"><strong>${item.isIsolated ? '—' : escapeHtml(item.total)}</strong></td>
                <td style="color:${resColor}; font-weight:700;">${resWord} <span style="font-weight:500; font-size:0.68rem;">(${detailDecision})</span></td>
              </tr>
            `;
          })
          .join('');

        return `
          <div style="margin-bottom: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; background: #e2e8f0; color: #0f172a; padding: 5px 10px; border-radius: 4px 4px 0 0; font-size: 0.76rem; font-weight: 800;">
              <span>${escapeHtml(grp.title)}</span>
              <span class="tabular-nums">العدد: ${grp.items.length} · ناجح: ${grp.passCount} · راسب: ${grp.failCount}</span>
            </div>
            <table class="paper-table" style="margin-top: 0;">
              <thead>
                <tr>
                  <th>م</th>
                  ${showPhoto ? '<th>الصورة</th>' : ''}
                  <th>اسم الطالب</th>
                  <th>الصف / الشعبة</th>
                  <th>النوع</th>
                  <th>الجلوس</th>
                  ${effectiveShowSecret ? '<th style="background:#fef2f2;color:#dc2626;">السري</th>' : ''}
                  <th>أعمال (${defaultPolicy.controlCourseworkMax})</th>
                  <th>الاختبار (${defaultPolicy.controlExamMax})</th>
                  <th>المجموع</th>
                  <th>${showRank || tpl.id === 'c5' ? 'النتيجة والترتيب' : 'النتيجة'}</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `;
      })
      .join('');

    paperTableHtml =
      summaryBar +
      (groupsHtml ||
        `<div style="text-align:center; padding: 20px; border: 1px dashed #94a3b8; border-radius: 6px; color: #475569; font-size: 0.82rem;">لا يوجد طلاب مطابقون لمعايير التصفية الحالية (${escapeHtml(sectionScopeLabel)} · ${escapeHtml(genderScopeLabel)} · ${escapeHtml(resultScopeLabel)})</div>`);
  }

  const sigsHtml = tpl.signatories
    .map(
      (sig) => `
      <div style="text-align: center; min-width: 110px;">
        <div style="font-weight: 700; font-size: 0.78rem;">${escapeHtml(sig)}</div>
        <div style="margin-top: 16px; color: #64748b;">___________</div>
        ${!isDraft && showSeal && sig.includes('مدير') ? `<div style="margin-top: 4px; font-size: 0.7rem; font-weight: 700; color: #1d4ed8;">الختم الرسمي المعتمد</div>` : ''}
      </div>
    `
    )
    .join('');



  const sectionDetailControl =
    sectionMode === 'single'
      ? `
        <div class="form-field">
          <label for="rep-grade">تحديد الشعبة الواحدة</label>
          <select id="rep-grade" class="ctrl">
            ${s.classes
              .map(
                (cls) =>
                  `<option value="${escapeHtml(cls.code)}" ${filterGrade === cls.code ? 'selected' : ''}>${escapeHtml(cls.label)}</option>`
              )
              .join('')}
          </select>
        </div>
      `
      : sectionMode === 'letter'
        ? `
          <div class="form-field">
            <label for="rep-letter">حرف الشعبة (أ / ب / ج)</label>
            <select id="rep-letter" class="ctrl">
              ${(availableLetters.length ? availableLetters : ['أ', 'ب'])
                .map(
                  (ltr) =>
                    `<option value="${escapeHtml(ltr)}" ${normalizeArabic(filterLetter) === normalizeArabic(ltr) ? 'selected' : ''}>شعبة (${escapeHtml(ltr)}) فقط</option>`
                )
                .join('')}
            </select>
          </div>
        `
        : `
          <div class="form-field">
            <label for="rep-term">الفترة الدراسية</label>
            <select id="rep-term" class="ctrl">
              ${termOptions
                .map(
                  (opt) =>
                    `<option value="${escapeHtml(opt.value)}" ${filterTerm === opt.value || (opt.value.includes('نصف') && filterTerm.includes('نصف')) || (opt.value.includes('الثاني') && filterTerm.includes('الثاني')) || (opt.value.includes('آخر') && filterTerm.includes('آخر')) ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                )
                .join('')}
            </select>
          </div>
        `;

  container.innerHTML = `
    <!-- Compact Linked Dropdowns for Report Category & Template -->
    <section class="surface-card ys-no-print" style="padding: 10px 14px;">
      <div class="toolbar" style="align-items: flex-end; gap: 8px;">
        <div class="toolbar-group" style="flex: 1; min-width: 240px; flex-wrap: wrap;">
          <div class="form-field" style="min-width: 210px;">
            <label for="rep-cat-select">فئة التقرير الرسمي</label>
            <select id="rep-cat-select" class="ctrl" aria-label="فئة التقارير الرسمية">
              ${accessibleCategories
                .map(
                  (c) => `<option value="${c.id}" ${activeCat === c.id ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                )
                .join('')}
            </select>
          </div>
          ${
            activeCat === 'official' || activeCat === 'appreciation'
              ? ''
              : `<div class="form-field" style="flex: 1; min-width: 260px;">
                  <label for="rep-tpl-select">القالب المطلوب</label>
                  <select id="rep-tpl-select" class="ctrl" aria-label="اختيار قالب التقرير">
                    ${accessibleTemplates
                      .filter((t) => t.cat === activeCat)
                      .map(
                        (t) =>
                          `<option value="${t.id}" ${selectedTplId === t.id ? 'selected' : ''}>${escapeHtml(t.name)} (${t.layout === 'landscape' ? 'أفقي' : 'عمودي'}${t.sensitive ? ' · حساس' : ''})</option>`
                      )
                      .join('')}
                  </select>
                </div>`
          }
        </div>
        <div class="toolbar-group" style="gap: 6px; flex-wrap: nowrap;">
          <button type="button" class="btn btn-sm" id="rep-history-btn">${icon('archive', 14)}<span>الأرشيف (${s.reportHistory.length})</span></button>
          <button type="button" class="btn btn-sm btn-primary" id="rep-letterhead-btn">إدارة الترويسة</button>
        </div>
      </div>
    </section>

    <!-- Split Workspace OR Dedicated Multi-Page Yemeni Official Sheet OR Coordinate Overlay OR 18 Official Templates Studio OR Appreciation Certificates -->
    ${
      activeCat === 'official'
        ? `<div id="rep-official-host" style="display: flex; flex-direction: column; gap: 16px;"></div>`
        : activeCat === 'appreciation'
          ? `<div id="rep-appreciation-host" style="display: flex; flex-direction: column; gap: 16px;"></div>`
          : tpl.id === 'c8'
            ? `<div id="rep-cert-overlay-host" style="display: flex; flex-direction: column; gap: 16px;"></div>`
            : tpl.id === 'c7'
              ? `<div id="rep-annual-sheet-host" style="display: flex; flex-direction: column; gap: 16px;"></div>`
              : `<section class="ot-studio">
      <div class="ot-deck-card">
        <div class="ot-command-bar">
          <div class="ot-command-title">
            <strong>${escapeHtml(tpl.name)}</strong>
            <div class="meta-line">
              <span>${layoutOverride === 'landscape' ? 'A4 / A3 أفقي' : 'A4 عمودي'}</span>
              <span class="meta-sep">·</span>
              <span>${tpl.cat === 'staff' ? `${s.staff.length} سجل كادر` : `${scopedStudents.length} طالب`}</span>
              <span class="meta-sep">·</span>
              <span class="tabular-nums" id="rep-header-hash">التحقق الرقمي: ...</span>
              <span class="meta-sep">·</span>
              <span class="status-text ${isDraft ? 'status-warning' : 'status-success'}">${isDraft ? 'مسودة للمراجعة' : 'معتمد نهائياً'}</span>
            </div>
          </div>
          <div class="ot-command-actions">
            <button type="button" class="btn btn-sm" id="rep-toggle-settings">
              ${icon('control', 14)}<span>${reportSettingsOpen ? 'إخفاء الإعدادات' : 'إعدادات التقرير'}</span>
            </button>
            <button type="button" class="btn btn-sm" id="rep-download-pdf">
              ${icon('import', 14)}<span>تحميل PDF</span>
            </button>
            <button type="button" class="btn btn-sm btn-primary" id="rep-export-pdf">
              ${icon('print', 14)}<span>طباعة</span>
            </button>
            <div class="stu-more-wrap">
              <button type="button" class="btn btn-sm" id="rep-more-btn" aria-haspopup="true" aria-expanded="false">
                <span>المزيد</span>${icon('chevronDown', 13)}
              </button>
              <div class="stu-more-menu" id="rep-more-menu" role="menu">
                <button type="button" class="stu-more-item" id="rep-export-excel" role="menuitem">تصدير Excel CSV</button>
                <button type="button" class="stu-more-item" id="rep-share-btn" role="menuitem">تنزيل نسخة HTML</button>
                ${
                  tpl.cat === 'control'
                    ? `<button type="button" class="stu-more-item" id="rep-batch-pdf" role="menuitem">طباعة دفعة بطاقات النتائج</button>`
                    : ''
                }
              </div>
            </div>
          </div>
        </div>

        ${
          reportSettingsOpen
            ? tpl.cat === 'staff'
              ? `<div class="ot-settings-drawer">
                  <div class="ot-settings-col">
                    <div class="ot-col-head"><span class="ot-col-title">نطاق التقرير</span></div>
                    <div class="meta-line"><span>يعرض هذا التقرير بيانات المعلمين والموظفين فقط (${s.staff.length} سجل) بمعزل عن كشوف الطلاب.</span></div>
                  </div>
                  <div class="ot-settings-col">
                    <div class="ot-col-head"><span class="ot-col-title">الاعتماد واتجاه الورق</span></div>
                    <div class="form-grid">
                      <div class="form-field">
                        <label for="rep-lock">حالة الاعتماد</label>
                        <select id="rep-lock" class="ctrl">
                          <option value="auto" ${lockMode === 'auto' ? 'selected' : ''}>تلقائي</option>
                          <option value="draft" ${lockMode === 'draft' ? 'selected' : ''}>مسودة للمراجعة</option>
                          <option value="official" ${lockMode === 'official' ? 'selected' : ''}>معتمد رسمياً + QR</option>
                        </select>
                      </div>
                      <div class="form-field">
                        <label for="rep-layout">اتجاه الورق</label>
                        <select id="rep-layout" class="ctrl">
                          <option value="portrait" ${layoutOverride === 'portrait' ? 'selected' : ''}>A4 عمودي</option>
                          <option value="landscape" ${layoutOverride === 'landscape' ? 'selected' : ''}>A4 / A3 أفقي</option>
                        </select>
                      </div>
                    </div>
                  </div>
                  <div class="ot-settings-col">
                    <div class="ot-col-head"><span class="ot-col-title">الختم والتوقيعات</span></div>
                    <label class="ot-toggle-label">
                      <input type="checkbox" id="rep-tg-seal" ${showSeal ? 'checked' : ''} />
                      تضمين الختم الرسمي والتوقيعات
                    </label>
                  </div>
                </div>`
              : `<div class="ot-settings-drawer">
                  <div class="ot-settings-col">
                    <div class="ot-col-head"><span class="ot-col-title">نطاق الشعب والفترة</span></div>
                    <div class="form-grid">
                      <div class="form-field">
                        <label for="rep-section-mode">نطاق الشعب</label>
                        <select id="rep-section-mode" class="ctrl">
                          <option value="all" ${sectionMode === 'all' ? 'selected' : ''}>كل الصفوف والشعب</option>
                          <option value="single" ${sectionMode === 'single' ? 'selected' : ''}>شعبة واحدة محددة</option>
                          <option value="letter" ${sectionMode === 'letter' ? 'selected' : ''}>حسب الشعبة (أ / ب)</option>
                        </select>
                      </div>
                      ${sectionDetailControl}
                    </div>
                    ${
                      sectionMode !== 'all'
                        ? `<div class="form-field">
                            <label for="rep-term">الفترة الدراسية</label>
                            <select id="rep-term" class="ctrl">
                              ${termOptions
                                .map(
                                  (opt) =>
                                    `<option value="${escapeHtml(opt.value)}" ${filterTerm === opt.value || (opt.value.includes('نصف') && filterTerm.includes('نصف')) || (opt.value.includes('الثاني') && filterTerm.includes('الثاني')) || (opt.value.includes('آخر') && filterTerm.includes('آخر')) ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                                )
                                .join('')}
                            </select>
                          </div>`
                        : ''
                    }
                  </div>
                  <div class="ot-settings-col">
                    <div class="ot-col-head"><span class="ot-col-title">الفرز والاعتماد والورق</span></div>
                    <div class="form-grid">
                      <div class="form-field">
                        <label for="rep-gender">فصل النوع</label>
                        <select id="rep-gender" class="ctrl">
                          <option value="split" ${genderMode === 'split' ? 'selected' : ''}>فصل الذكور والإناث</option>
                          <option value="boys" ${genderMode === 'boys' ? 'selected' : ''}>الذكور فقط (بنين)</option>
                          <option value="girls" ${genderMode === 'girls' ? 'selected' : ''}>الإناث فقط (بنات)</option>
                          <option value="all" ${genderMode === 'all' ? 'selected' : ''}>مختلط (الكل معاً)</option>
                        </select>
                      </div>
                      <div class="form-field">
                        <label for="rep-result">حالة النتيجة</label>
                        <select id="rep-result" class="ctrl">
                          <option value="all" ${resultFilter === 'all' ? 'selected' : ''}>الناجح والراسب</option>
                          <option value="pass" ${resultFilter === 'pass' ? 'selected' : ''}>الناجحون فقط</option>
                          <option value="fail" ${resultFilter === 'fail' ? 'selected' : ''}>الراسبون فقط</option>
                        </select>
                      </div>
                      <div class="form-field">
                        <label for="rep-lock">حالة الاعتماد</label>
                        <select id="rep-lock" class="ctrl">
                          <option value="auto" ${lockMode === 'auto' ? 'selected' : ''}>تلقائي (${s.controlLockLevel >= 2 ? 'مقفل' : 'مسودة'})</option>
                          <option value="draft" ${lockMode === 'draft' ? 'selected' : ''}>مسودة للمراجعة</option>
                          <option value="official" ${lockMode === 'official' ? 'selected' : ''}>معتمد رسمياً + QR</option>
                        </select>
                      </div>
                      <div class="form-field">
                        <label for="rep-layout">اتجاه الورق</label>
                        <select id="rep-layout" class="ctrl">
                          <option value="portrait" ${layoutOverride === 'portrait' ? 'selected' : ''}>A4 عمودي</option>
                          <option value="landscape" ${layoutOverride === 'landscape' ? 'selected' : ''}>A4 / A3 أفقي</option>
                        </select>
                      </div>
                    </div>
                  </div>
                  <div class="ot-settings-col">
                    <div class="ot-col-head"><span class="ot-col-title">خيارات العرض والخصوصية</span></div>
                    <div style="display: grid; gap: 6px;">
                      <label class="ot-toggle-label">
                        <input type="checkbox" id="rep-tg-groupby" ${groupBySection ? 'checked' : ''} />
                        فصل كل شعبة في جدول مستقل
                      </label>
                      ${
                        allowSecretColumn && tpl.cat === 'control'
                          ? `<label class="ot-toggle-label">
                              <input type="checkbox" id="rep-tg-secret" ${showSecret ? 'checked' : ''} />
                              إظهار الرقم السري (حساس)
                            </label>`
                          : ''
                      }
                      <label class="ot-toggle-label">
                        <input type="checkbox" id="rep-tg-rank" ${showRank ? 'checked' : ''} />
                        إظهار ترتيب الطالب
                      </label>
                      <label class="ot-toggle-label">
                        <input type="checkbox" id="rep-tg-photo" ${showPhoto ? 'checked' : ''} />
                        إظهار صورة الطالب
                      </label>
                      <label class="ot-toggle-label">
                        <input type="checkbox" id="rep-tg-iso" ${excludeIso ? 'checked' : ''} />
                        استبعاد المنقولين والمستبعدين
                      </label>
                      <label class="ot-toggle-label">
                        <input type="checkbox" id="rep-tg-seal" ${showSeal ? 'checked' : ''} />
                        تضمين الختم والتوقيعات
                      </label>
                    </div>
                  </div>
                </div>`
            : ''
        }
      </div>

      <div class="ot-stage-canvas">
        <div class="paper-frame-scroll">
        <div class="paper-frame ${layoutOverride === 'landscape' ? 'landscape' : ''}">
          ${
            isDraft
              ? `<div style="position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none;"><span style="transform: rotate(-22deg); font-size: 1.55rem; font-weight: 800; color: rgba(220, 38, 38, 0.16); border: 3px solid rgba(220, 38, 38, 0.2); padding: 8px 20px; border-radius: 10px;">مسودة للمراجعة - غير معتمدة</span></div>`
              : ''
          }
          ${buildOfficialHeaderHtml({
            letterhead: lh,
            title: tpl.name,
            subtitle:
              tpl.cat === 'staff'
                ? `قسم شؤون المدرسين والكادر · إجمالي السجلات: ${s.staff.length} · ${filterTerm}`
                : `${sectionScopeLabel} · ${genderScopeLabel} · ${resultScopeLabel} · ${filterTerm}`,
            refCode,
            dateStr: todaySlash,
          })}

          ${paperTableHtml}

          <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; margin-top: 18px; padding-top: 10px; border-top: 1px dashed #94a3b8;">
            <div style="flex: 1; display: flex; justify-content: space-around; flex-wrap: wrap; gap: 10px;">
              ${sigsHtml}
            </div>
            <div style="border: 1.5px solid #0f172a; border-radius: 6px; padding: 5px 8px; text-align: center; font-size: 0.62rem; font-weight: 700; min-width: 96px; background: #ffffff;">
              <div id="rep-qr-slot" style="width: 68px; height: 68px; margin: 0 auto 2px; display: grid; place-items: center;"></div>
              <div>QR تحقق رقمي</div>
              <div class="tabular-nums" id="rep-qr-hash" style="color: #475569;">...</div>
            </div>
          </div>
        </div>
        </div>
      </div>
    </section>`
    }
  `;

  if (activeCat === 'official') {
    const offHost = document.getElementById('rep-official-host');
    if (offHost) renderOfficialTemplatesWorkspace(offHost);
  } else if (activeCat === 'appreciation') {
    const apHost = document.getElementById('rep-appreciation-host');
    if (apHost) {
      renderAppreciationCertsWorkspace(apHost, (summary) => {
        const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
        store.update((draft) => {
          draft.reportHistory.unshift({
            name: 'شهادات تقديرية',
            scope: summary,
            security: 'قياسي · طباعة',
            date: `اليوم ${now}`,
          });
          store.addAudit(false, 'طباعة شهادات تقديرية', 'شهادات تقديرية', '—', summary, 'مركز التقارير الرسمية');
        });
      });
    }
  } else if (tpl.id === 'c8') {
    const certHost = document.getElementById('rep-cert-overlay-host');
    if (certHost) {
      renderCertOverlayWorkspace(certHost, (summary) => {
        const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
        store.update((draft) => {
          draft.reportHistory.unshift({
            name: tpl.name,
            scope: summary,
            security: 'طباعة بالإحداثيات · رسمي',
            date: `اليوم ${now}`,
          });
          store.addAudit(true, 'طباعة شهادة بالإحداثيات المطلقة', tpl.name, '—', summary, 'مركز التقارير الرسمية');
        });
      });
    }
  } else if (tpl.id === 'c7') {
    const annualHost = document.getElementById('rep-annual-sheet-host');
    if (annualHost) {
      renderAnnualSheetWorkspace(annualHost, (summary) => {
        const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
        store.update((draft) => {
          draft.reportHistory.unshift({
            name: tpl.name,
            scope: summary,
            security: 'معتمد رسمياً · تدقيق',
            date: `اليوم ${now}`,
          });
          store.addAudit(true, 'تصدير / طباعة كشف رصد أعمال السنة الرسمي', tpl.name, '—', summary, 'مركز التقارير الرسمية');
        });
      });
    }
  }
  let qrReadyPromise: Promise<void> = Promise.resolve();
  if (tpl.cat !== 'official' && tpl.cat !== 'appreciation' && tpl.id !== 'c7' && tpl.id !== 'c8') {
    const qrSlot = document.getElementById('rep-qr-slot');
    const qrHashEl = document.getElementById('rep-qr-hash');
    if (qrSlot) {
      const payload = buildVerificationPayload({
        refCode,
        schoolName: lh.school,
        title: tpl.name,
        recordCount: tpl.cat === 'staff' ? s.staff.length : scopedStudents.length,
      });
      const fullHash = computeDocVerificationHash(payload);
      const shortHash = fullHash.slice(0, 8);
      if (qrHashEl) qrHashEl.textContent = `HASH:${shortHash}`;
      const headerHashEl = document.getElementById('rep-header-hash');
      if (headerHashEl) headerHashEl.textContent = `التحقق: ${shortHash}…${fullHash.slice(-4)}`;
      qrReadyPromise = generateQrSvgString(payload, 68).then((svg) => {
        if (qrSlot.isConnected) {
          qrSlot.innerHTML = svg;
        }
      });
    }
  }

  document.getElementById('rep-cat-select')?.addEventListener('change', (e) => {
    activeCat = (e.target as HTMLSelectElement).value as ReportTemplate['cat'];
    const first = accessibleTemplates.find((t) => t.cat === activeCat);
    if (first) selectReportTemplatePreset(first.id);
    renderReportsView(container);
  });

  document.getElementById('rep-tpl-select')?.addEventListener('change', (e) => {
    selectReportTemplatePreset((e.target as HTMLSelectElement).value);
    renderReportsView(container);
  });

  document.getElementById('rep-section-mode')?.addEventListener('change', (e) => {
    sectionMode = (e.target as HTMLSelectElement).value as RosterSectionMode;
    if (sectionMode === 'single' && (filterGrade === 'all' || !s.classes.some((c) => c.code === filterGrade))) {
      filterGrade = s.classes[0]?.code || 'all';
    }
    renderReportsView(container);
  });
  document.getElementById('rep-grade')?.addEventListener('change', (e) => {
    filterGrade = (e.target as HTMLSelectElement).value;
    renderReportsView(container);
  });
  document.getElementById('rep-letter')?.addEventListener('change', (e) => {
    filterLetter = (e.target as HTMLSelectElement).value;
    renderReportsView(container);
  });
  document.getElementById('rep-gender')?.addEventListener('change', (e) => {
    genderMode = (e.target as HTMLSelectElement).value as RosterGenderMode;
    renderReportsView(container);
  });
  document.getElementById('rep-result')?.addEventListener('change', (e) => {
    resultFilter = (e.target as HTMLSelectElement).value as RosterResultFilter;
    renderReportsView(container);
  });
  document.getElementById('rep-term')?.addEventListener('change', (e) => {
    filterTerm = (e.target as HTMLSelectElement).value;
    renderReportsView(container);
  });
  document.getElementById('rep-lock')?.addEventListener('change', (e) => {
    lockMode = (e.target as HTMLSelectElement).value as typeof lockMode;
    renderReportsView(container);
  });
  document.getElementById('rep-layout')?.addEventListener('change', (e) => {
    layoutOverride = (e.target as HTMLSelectElement).value as typeof layoutOverride;
    renderReportsView(container);
  });

  document.getElementById('rep-tg-groupby')?.addEventListener('change', (e) => {
    groupBySection = (e.target as HTMLInputElement).checked;
    renderReportsView(container);
  });
  document.getElementById('rep-tg-secret')?.addEventListener('change', (e) => {
    showSecret = (e.target as HTMLInputElement).checked;
    renderReportsView(container);
  });
  document.getElementById('rep-tg-rank')?.addEventListener('change', (e) => {
    showRank = (e.target as HTMLInputElement).checked;
    renderReportsView(container);
  });
  document.getElementById('rep-tg-photo')?.addEventListener('change', (e) => {
    showPhoto = (e.target as HTMLInputElement).checked;
    renderReportsView(container);
  });
  document.getElementById('rep-tg-iso')?.addEventListener('change', (e) => {
    excludeIso = (e.target as HTMLInputElement).checked;
    renderReportsView(container);
  });
  document.getElementById('rep-tg-seal')?.addEventListener('change', (e) => {
    showSeal = (e.target as HTMLInputElement).checked;
    renderReportsView(container);
  });

  document.getElementById('rep-letterhead-btn')?.addEventListener('click', openLetterheadModal);
  document.getElementById('rep-toggle-settings')?.addEventListener('click', () => {
    reportSettingsOpen = !reportSettingsOpen;
    renderReportsView(container);
  });

  if (activeReportMenuCleanup) {
    activeReportMenuCleanup();
    activeReportMenuCleanup = null;
  }
  const repMoreBtn = document.getElementById('rep-more-btn');
  const repMoreMenu = document.getElementById('rep-more-menu');
  if (repMoreBtn && repMoreMenu) {
    const closeMenu = () => {
      repMoreMenu.classList.remove('open');
      repMoreBtn.setAttribute('aria-expanded', 'false');
    };
    const onBtnClick = (e: Event) => {
      e.stopPropagation();
      const willOpen = !repMoreMenu.classList.contains('open');
      repMoreMenu.classList.toggle('open', willOpen);
      repMoreBtn.setAttribute('aria-expanded', String(willOpen));
    };
    const onDocClick = (e: Event) => {
      if (!repMoreMenu.contains(e.target as Node) && !repMoreBtn.contains(e.target as Node)) {
        closeMenu();
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    repMoreBtn.addEventListener('click', onBtnClick);
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onEsc);
    repMoreMenu.querySelectorAll('button').forEach((b) => b.addEventListener('click', closeMenu));
    activeReportMenuCleanup = () => {
      repMoreBtn.removeEventListener('click', onBtnClick);
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
    registerViewCleanup(activeReportMenuCleanup);
  }

  const buildCurrentPaperHtml = () => {
    const frameEl = container.querySelector<HTMLElement>('.paper-frame');
    if (frameEl) {
      return frameEl.outerHTML;
    }
    return `
      ${buildOfficialHeaderHtml({
        letterhead: lh,
        title: tpl.name,
        subtitle: `${sectionScopeLabel} · ${genderScopeLabel} · ${resultScopeLabel} · ${filterTerm}`,
        refCode,
        dateStr: todaySlash,
      })}
      ${paperTableHtml}
      ${buildOfficialFooterHtml(tpl.signatories, showSeal && !isDraft)}
    `;
  };

  const buildCurrentPaperHtmlReady = async () => {
    await Promise.race([
      qrReadyPromise.catch(() => undefined),
      new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
    ]);
    return buildCurrentPaperHtml();
  };

  const buildBatchResultCardsHtml = () => {
    if (scopedStudents.length === 0) {
      return `<div style="padding:20px;text-align:center;">لا يوجد طلاب مطابقون لمعايير التصفية الحالية.</div>`;
    }
    return scopedStudents
      .map((st, idx) => {
        const ctl = s.controlRows.find((r) => r.studentId === st.id);
        const cw = store.getStudentCourseworkTotal(st.id);
        const actualExam = resolveActualExamScore(ctl);
        const policy = resolveGradePolicyForStudent(s, st);
        const ev = evaluateControlScoreOrPending(cw, actualExam, {
          courseworkMax: policy.controlCourseworkMax,
          examMax: policy.controlExamMax,
          minPaperPct: policy.finalPaperMinPct,
          passingPct: policy.passingPct,
          isMinisterial: policy.isMinisterial,
        });
        const finalScore = actualExam === null ? 'غير مرصود' : actualExam;
        const att = calcAttendanceStats(
          st,
          collectMergedAttendanceForMonth(st.id, s.attendance[st.id]?.records, s.datedAttendance, s.selectedAttendanceDate),
          undefined,
          undefined,
          holidayDays
        );
        const acc = s.financeAccounts.find((a) => a.studentId === st.id);
        const sum = acc ? calcAccountSummary(acc.entries) : { debit: 0, paid: 0, waivers: 0, absBal: 0, dir: 'zero' as const };
        const sym = acc ? CURRENCY_SYMBOLS[acc.currency] : 'ر.ي';
        const finLabel =
          sum.dir === 'alayh'
            ? `عليه ${sum.absBal.toLocaleString()} ${sym}`
            : sum.dir === 'lahu'
              ? `له ${sum.absBal.toLocaleString()} ${sym}`
              : 'خالص الذمة';
        return `
          <div class="pd-page-break" style="border:1.5px solid #0f172a;border-radius:8px;padding:18px;margin-bottom:14px;">
            ${buildOfficialHeaderHtml({
              letterhead: lh,
              title: 'بطاقة نتيجة الطالب الرسمية',
              subtitle: `${filterTerm} · بطاقة رقم ${idx + 1} من ${scopedStudents.length}`,
              refCode: `CARD-${st.id.toUpperCase()}`,
            })}
            <div class="pd-summary">
              <span>الطالب: <strong>${escapeHtml(st.name)}</strong></span>
              <span>الصف / الشعبة: <strong>${escapeHtml(st.grade)}</strong></span>
              <span class="tabular-nums">رقم الجلوس: <strong>${escapeHtml(st.seat || '—')}</strong></span>
              <span>النوع: <strong>${escapeHtml(st.gender)}</strong></span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>أعمال السنة (${policy.controlCourseworkMax})</th>
                  <th>الاختبار النهائي (${policy.controlExamMax})</th>
                  <th>المجموع الكلي (${policy.controlCourseworkMax + policy.controlExamMax})</th>
                  <th>النتيجة / القرار</th>
                  <th>نسبة الحضور</th>
                  <th>الموقف المالي</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="tabular-nums">${cw}</td>
                  <td class="tabular-nums">${escapeHtml(finalScore)}</td>
                  <td class="tabular-nums"><strong>${escapeHtml(ev.total)}</strong></td>
                  <td style="font-weight:800;color:${ev.tone === 'success' ? '#059669' : '#dc2626'};">${escapeHtml(ev.status)}</td>
                  <td class="tabular-nums">${att.pct}%</td>
                  <td>${escapeHtml(finLabel)}</td>
                </tr>
              </tbody>
            </table>
            <div style="margin-top:12px;font-size:0.78rem;color:#334155;">
              ملاحظات الحالة: ${escapeHtml(st.status)}${att.maxConsecA >= 3 ? ` · تنبيه غياب متواصل (${att.maxConsecA} أيام)` : ' · سجل منتظم'}
            </div>
            ${buildOfficialFooterHtml(['مربي الصف', 'رئيس الكنترول', 'مدير المدرسة'], showSeal && !isDraft)}
          </div>
        `;
      })
      .join('');
  };

  const buildLiveExportDataset = (): { headers: string[]; rows: Array<Array<string | number>> } => {
    if (activeDataset) {
      return { headers: activeDataset.headers, rows: activeDataset.rows };
    }
    if (tpl.cat === 'staff') {
      if (tpl.id === 't2') {
        const teachers = s.staff.filter((u) => isStaffTeacher(u, s.assignments, s.timetable));
        return {
          headers: ['م', 'اسم المدرس', 'الرقم الوظيفي', 'التخصص الأساسي', 'الإسناد التدريسي', 'النصاب الحالي', 'الحد الأقصى', 'الحالة'],
          rows: teachers.map((u, idx) => {
            const assigned = s.assignments.filter((a) => a.teacherId === u.id);
            const subjectsList = assigned.length
              ? assigned.map((a) => `${a.subject} (${a.section} - ${a.hours}ح)`).join('، ')
              : u.specialty;
            return [idx + 1, u.name, u.id, u.specialty, subjectsList, u.load, u.maxLoad, u.hrStatus];
          }),
        };
      }
      if (tpl.id === 't3') {
        return {
          headers: ['م', 'الاسم الكامل', 'الرقم الوظيفي', 'الدور', 'الراتب الأساسي', 'البدلات', 'الخصومات والسلف', 'الصافي المستحق', 'حالة الصرف'],
          rows: s.staff.map((u, idx) => {
            const slip = s.staffPayrollSlips.find((p) => p.staffId === u.id);
            const base = slip ? slip.basePay : (u.salary ?? 0);
            const allow = slip ? slip.allowancesTotal + slip.substitutePay + slip.bonuses : 0;
            const ded = slip ? slip.deductions + slip.advanceInstallment : 0;
            const net = slip ? slip.netPay : base;
            return [idx + 1, u.name, u.id, u.role, base, allow, ded, net, slip ? slip.status : 'مسودة'];
          }),
        };
      }
      return {
        headers: ['م', 'الاسم الكامل', 'الرقم الوظيفي', 'التصنيف', 'الدور', 'التخصص', 'مواد الاحتياط', 'الهاتف', 'البريد', 'الحالة الوظيفية'],
        rows: s.staff.map((u, idx) => [
          idx + 1,
          u.name,
          u.id,
          isStaffTeacher(u, s.assignments, s.timetable) ? 'معلم / مدرس' : 'إداري / مساند',
          u.role,
          u.specialty,
          (u.backupSubjects || []).join('، '),
          u.phone || '',
          u.email || '',
          u.hrStatus,
        ]),
      };
    }
    const controlExportStudents = scopedStudents.filter((st) => {
      if (tpl.id === 'c3' && !isBasicStageGrade(st.grade)) return false;
      if (tpl.id === 'c4' && !isSecondaryStageGrade(st.grade)) return false;
      return true;
    });
    const exportRows = controlExportStudents.map((st) => {
      const ctl = s.controlRows.find((r) => r.studentId === st.id);
      const cw = store.getStudentCourseworkTotal(st.id);
      const actualExam = resolveActualExamScore(ctl);
      const policy = resolveGradePolicyForStudent(s, st);
      const ev = evaluateControlScoreOrPending(cw, actualExam, {
        courseworkMax: policy.controlCourseworkMax,
        examMax: policy.controlExamMax,
        minPaperPct: policy.finalPaperMinPct,
        passingPct: policy.passingPct,
        isMinisterial: policy.isMinisterial,
      });
      return { st, cw, actualExam, ev };
    });
    if (tpl.id === 'c5') {
      exportRows.sort((a, b) => b.ev.numericTotal - a.ev.numericTotal);
    }
    return {
      headers: effectiveShowSecret
        ? ['م', 'اسم الطالب', 'الصف', 'النوع', 'رقم الجلوس', 'الرقم السري', 'أعمال السنة', 'الاختبار', 'المجموع', 'النتيجة']
        : ['م', 'اسم الطالب', 'الصف', 'النوع', 'رقم الجلوس', 'أعمال السنة', 'الاختبار', 'المجموع', 'النتيجة'],
      rows: exportRows.map(({ st, cw, actualExam, ev }, idx) => {
        const examCell = actualExam === null ? 'غير مرصود' : actualExam;
        return effectiveShowSecret
          ? [idx + 1, st.name, st.grade, st.gender, st.seat || '', st.secret || '', cw, examCell, ev.total, ev.status]
          : [idx + 1, st.name, st.grade, st.gender, st.seat || '', cw, examCell, ev.total, ev.status];
      }),
    };
  };

  document.getElementById('rep-export-pdf')?.addEventListener('click', async () => {
    const isSensitive = tpl.sensitive || effectiveShowSecret;
    const secLabel = isSensitive ? 'حساس (موثّق بالتدقيق)' : isDraft ? 'مسودة للمراجعة' : 'معتمد رسمياً + QR';
    const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
    const bodyHtml = await buildCurrentPaperHtmlReady();
    const printed = printHtmlDocument({
      title: tpl.name,
      bodyHtml,
      paperSize: 'A4',
      orientation: layoutOverride,
      marginMm: 10,
    });
    store.update((draft) => {
      draft.reportHistory.unshift({
        name: tpl.name,
        scope:
          tpl.cat === 'staff'
            ? `شؤون المدرسين والكادر · ${s.staff.length} سجل · PDF`
            : `${sectionScopeLabel} · ${genderScopeLabel} · ${scopedStudents.length} سجل · PDF`,
        security: secLabel,
        date: `اليوم ${now}`,
        templateId: tpl.id,
        format: 'pdf',
      });
      if (isSensitive) {
        store.addAudit(true, 'تجهيز تقرير رسمي حساس للطباعة', tpl.name, '—', secLabel, effectiveShowSecret ? 'تضمين الأرقام السرية' : 'تقرير مالي/كنترول');
      }
    });
    showToast(printed ? `تم تجهيز (${tpl.name}) وفتح نافذة الطباعة` : `تعذر فتح نافذة الطباعة؛ استخدم زر «تحميل ملف PDF مباشر»`);
  });

  document.getElementById('rep-download-pdf')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const prevText = btn.textContent || 'تحميل ملف PDF مباشر';
    btn.disabled = true;
    btn.textContent = 'جاري تجهيز ملف PDF...';
    const isSensitive = tpl.sensitive || effectiveShowSecret;
    const secLabel = isSensitive ? 'حساس (موثّق بالتدقيق)' : isDraft ? 'مسودة للمراجعة' : 'معتمد رسمياً + QR';
    try {
      const bodyHtml = await buildCurrentPaperHtmlReady();
      const ok = await downloadPdfDocument(`report-${tpl.id}-${new Date().toISOString().slice(0, 10)}.pdf`, {
        title: tpl.name,
        bodyHtml,
        paperSize: 'A4',
        orientation: layoutOverride,
        marginMm: 8,
      });
      if (ok) {
        const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
        store.update((draft) => {
          draft.reportHistory.unshift({
            name: `${tpl.name} (PDF)`,
            scope:
              tpl.cat === 'staff'
                ? `شؤون المدرسين والكادر · ${s.staff.length} سجل · PDF مباشر`
                : `${sectionScopeLabel} · ${genderScopeLabel} · ${scopedStudents.length} سجل · PDF مباشر`,
            security: secLabel,
            date: `اليوم ${now}`,
            templateId: tpl.id,
            format: 'pdf',
          });
          if (isSensitive) {
            store.addAudit(true, 'تحميل ملف PDF رسمي حساس', tpl.name, '—', secLabel, 'تصدير PDF مباشر');
          }
        });
        showToast(`تم تنزيل ملف PDF من (${tpl.name}) بنجاح`);
      } else {
        showToast('تعذر توليد ملف PDF — جرّب زر «تنزيل نسخة HTML».');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  });

  document.getElementById('rep-batch-pdf')?.addEventListener('click', () => {
    const batchHtml = buildBatchResultCardsHtml();
    const count = scopedStudents.length;
    const printed = printHtmlDocument({
      title: `دفعة بطاقات النتائج (${count} طلاب)`,
      bodyHtml: batchHtml,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
    store.update((draft) => {
      draft.reportHistory.unshift({
        name: `دفعة بطاقات النتائج المدمجة (${count} طلاب)`,
        scope: `${count} صفحة · ${sectionScopeLabel}`,
        security: isDraft ? 'مسودة للمراجعة' : 'معتمد رسمياً + QR',
        date: `اليوم ${now}`,
        templateId: tpl.id,
        format: 'batch',
      });
      store.addAudit(false, 'توليد دفعة PDF مدمجة', sectionScopeLabel, '—', `${count} صفحة`, 'طباعة شهادات مجمعة');
    });
    showToast(printed ? `تم تجهيز دفعة (${count}) بطاقة نتيجة وفتح نافذة الطباعة` : 'تعذر فتح نافذة الطباعة في المتصفح');
  });

  document.getElementById('rep-export-excel')?.addEventListener('click', () => {
    const ds = buildLiveExportDataset();
    openModal(
      'تصدير بيانات Excel (ملف CSV UTF-8 BOM)',
      `
        <div class="divided-list" style="font-size: var(--text-sm);">
          <div class="divided-row"><span>عدد السجلات الحية المصدّرة</span><strong class="tabular-nums">${ds.rows.length}</strong></div>
          <div class="divided-row"><span>عدد الأعمدة</span><strong class="tabular-nums">${ds.headers.length}</strong></div>
          <label class="divided-row" style="justify-content: flex-start; gap: 8px;"><input type="checkbox" checked disabled /> ترميز UTF-8 BOM لعرض العربية بشكل سليم في Excel</label>
        </div>
        <button type="button" class="btn btn-success" id="rep-excel-go">تنزيل ملف CSV للفتح في Excel</button>
      `
    );
    document.getElementById('rep-excel-go')?.addEventListener('click', () => {
      downloadCsvExcel(`report-${tpl.id}-${new Date().toISOString().slice(0, 10)}.csv`, ds.headers, ds.rows);
      const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
      store.update((draft) => {
        draft.reportHistory.unshift({
          name: `${tpl.name} (CSV)`,
          scope: `${ds.rows.length} سجل · UTF-8 BOM`,
          security: tpl.sensitive ? 'حساس (موثّق بالتدقيق)' : 'تبادل رسمي',
          date: `اليوم ${now}`,
          templateId: tpl.id,
          format: 'csv',
        });
        if (tpl.sensitive) {
          store.addAudit(true, 'تصدير CSV رسمي حساس', tpl.name, '—', `${ds.rows.length} سجل`, 'تصدير كشوف رسمية');
        }
      });
      closeModal();
      showToast(`تم تنزيل ملف (${tpl.name}) بنجاح (${ds.rows.length} سجل)`);
    });
  });

  document.getElementById('rep-share-btn')?.addEventListener('click', async () => {
    const bodyHtml = await buildCurrentPaperHtmlReady();
    downloadStandaloneHtml(`report-${tpl.id}-${new Date().toISOString().slice(0, 10)}.html`, {
      title: tpl.name,
      bodyHtml,
      paperSize: 'A4',
      orientation: layoutOverride,
      marginMm: 10,
    });
    const now = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
    store.update((draft) => {
      draft.reportHistory.unshift({
        name: `${tpl.name} (HTML)`,
        scope: `${sectionScopeLabel} · HTML`,
        security: tpl.sensitive ? 'حساس (موثّق بالتدقيق)' : 'تبادل رسمي',
        date: `اليوم ${now}`,
        templateId: tpl.id,
        format: 'html',
      });
    });
    showToast(`تم تنزيل نسخة HTML مستقلة من (${tpl.name}) جاهزة للطباعة والمشاركة`);
  });

  const handleReprintByIdx = (idx: number) => {
    const item = store.state.reportHistory[idx];
    if (!item) return;
    const matched =
      (item.templateId && accessibleTemplates.find((t) => t.id === item.templateId)) ||
      accessibleTemplates.find((t) => item.name.includes(t.name));
    if (!matched) {
      showToast('هذا السجل يتبع قالباً خارجياً أو غير متاح لصلاحيتك الحالية — اختره يدوياً من القائمة.');
      return;
    }
    if (item.format === 'batch') {
      selectReportTemplatePreset(matched.id);
      renderReportsView(container);
      const printed = printHtmlDocument({
        title: item.name,
        bodyHtml: buildBatchResultCardsHtml(),
        paperSize: 'A4',
        orientation: 'portrait',
        marginMm: 10,
      });
      showToast(printed ? `تم تجهيز (${item.name}) وفتح نافذة الطباعة` : 'تعذر فتح نافذة الطباعة');
      return;
    }
    if (matched.id === 'c7' || matched.id === 'c8' || matched.cat === 'official' || matched.cat === 'appreciation') {
      selectReportTemplatePreset(matched.id);
      renderReportsView(container);
      showToast(`تم فتح (${matched.name}) — اضغط زر الطباعة داخل الاستوديو الخاص به.`);
      return;
    }
    const needsSwitch = selectedTplId !== matched.id;
    const reprintOrientation = needsSwitch ? matched.layout : layoutOverride;
    if (needsSwitch) {
      selectReportTemplatePreset(matched.id);
      renderReportsView(container);
    }
    window.requestAnimationFrame(async () => {
      const body = needsSwitch
        ? container.querySelector<HTMLElement>('.paper-frame')?.outerHTML || buildCurrentPaperHtml()
        : await buildCurrentPaperHtmlReady();
      const printed = printHtmlDocument({
        title: matched.name,
        bodyHtml: body,
        paperSize: 'A4',
        orientation: reprintOrientation,
        marginMm: 10,
      });
      showToast(printed ? `تم تجهيز (${matched.name}) وفتح نافذة الطباعة` : 'تعذر فتح نافذة الطباعة');
    });
  };

  document.getElementById('rep-history-btn')?.addEventListener('click', () => {
    const history = store.state.reportHistory;
    openModal(
      `أرشيف التقارير المُصدّرة (${history.length})`,
      history.length === 0
        ? `<div class="empty-state">لا توجد تقارير مُصدّرة بعد.</div>`
        : `
          <div class="meta-line" style="margin-bottom: 8px;">
            <span class="status-text status-danger">التصدير الحساس يُوثّق تلقائياً في سجل التدقيق</span>
          </div>
          <div class="table-wrap" style="max-height: 420px; overflow-y: auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>اسم التقرير</th>
                  <th>النطاق والصيغة</th>
                  <th>الحالة الأمنية</th>
                  <th>تاريخ التوليد</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                ${history
                  .map(
                    (h, idx) => `
                  <tr class="stu-row-compact">
                    <td><strong>${escapeHtml(h.name)}</strong></td>
                    <td>${escapeHtml(h.scope)}</td>
                    <td><span class="status-text ${h.security.includes('حساس') ? 'status-danger' : h.security.includes('مسودة') ? 'status-warning' : 'status-success'}">${escapeHtml(h.security)}</span></td>
                    <td class="tabular-nums">${escapeHtml(h.date)}</td>
                    <td><button type="button" class="btn btn-sm" data-modal-reprint-idx="${idx}">إعادة طباعة</button></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `,
      '760px'
    );
    document.querySelectorAll<HTMLButtonElement>('[data-modal-reprint-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.modalReprintIdx);
        closeModal();
        handleReprintByIdx(idx);
      });
    });
  });
}

function openLetterheadModal() {
  const lh = store.state.letterhead;
  openModal(
    'إدارة الترويسة الرسمية الموحدة (تُحقن في 21 قالباً)',
    `
      <div class="form-field"><label for="lh-r1">الوزارة / الجهة العليا</label><input id="lh-r1" type="text" class="ctrl" value="${escapeHtml(lh.right1)}" /></div>
      <div class="form-field"><label for="lh-r2">مكتب التربية والمديرية</label><input id="lh-r2" type="text" class="ctrl" value="${escapeHtml(lh.right2)}" /></div>
      <div class="form-field"><label for="lh-sch">اسم المدرسة</label><input id="lh-sch" type="text" class="ctrl" value="${escapeHtml(lh.school)}" /></div>
      <div class="form-field"><label for="lh-left">العام الدراسي / المرجع</label><input id="lh-left" type="text" class="ctrl" value="${escapeHtml(lh.left)}" /></div>
      <button type="button" class="btn btn-primary" id="lh-save-btn">حفظ وتعميم الترويسة على جميع القوالب</button>
    `
  );
  document.getElementById('lh-save-btn')?.addEventListener('click', () => {
    const right1 = (document.getElementById('lh-r1') as HTMLInputElement).value.trim();
    const right2 = (document.getElementById('lh-r2') as HTMLInputElement).value.trim();
    const school = (document.getElementById('lh-sch') as HTMLInputElement).value.trim();
    const left = (document.getElementById('lh-left') as HTMLInputElement).value.trim();
    if (!school) {
      showToast('يجب إدخال اسم المدرسة');
      return;
    }
    store.update((draft) => {
      draft.letterhead = { ...draft.letterhead, right1, right2, school, left };
      store.addAudit(false, 'تحديث الترويسة الرسمية الموحدة', school, '—', 'تعميم على 21 قالباً', 'إعدادات مركز التقارير');
    });
    closeModal();
    showToast('تم تحديث الترويسة الرسمية وحقنها في جميع القوالب الـ 21');
  });
}
