import { cloudAssets, compressImageFileToDataUrl } from '../core/cloudAssets';
import { canWriteAssetKind, formatAssetSizeKb } from '../core/cloudAssetsLogic';
import { cloudSync } from '../core/cloudSync';
import { resolveGradePolicyForStudent } from '../core/gradesConfigRepository';
import { icon } from '../core/icons';
import {
  CURRENCY_SYMBOLS,
  EXEMPTION_CATEGORY_LABELS,
  calcArchiveCompleteness,
  escapeHtml,
  getSchoolMonthHolidayDays,
} from '../core/logic';
import { printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { ROLE_META, store } from '../core/store';
import { getTeacherScopedStudents } from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import {
  buildStudentAcademicTimeline,
  buildStudentAttendanceSummary,
  buildStudentFinancialBreakdown,
  buildStudentProfileDocuments,
  findStudentSiblings,
  getBehaviorSummary,
  getStudentProfileStatusBadge,
} from '../core/studentProfileLogic';
import type { AcademicYearRecord, ArchiveDocStatus, StudentExemptionCategory, StudentRecord } from '../core/types';

type ProfileTabId = 'personal' | 'academic' | 'attendance' | 'behavior' | 'finance' | 'archive';

let activeTab: ProfileTabId = 'personal';
let lastViewedStudentId: string | null = null;
let expandedAcademicIds = new Set<string>();
let attYearFilter = 'all';
let attMonthFilter = 'all';

const TAB_ITEMS: Array<{ id: ProfileTabId; label: string }> = [
  { id: 'personal', label: '1. الشخصية وولي الأمر' },
  { id: 'academic', label: '2. السجل الأكاديمي' },
  { id: 'attendance', label: '3. الحضور والانضباط' },
  { id: 'behavior', label: '4. السجل السلوكي' },
  { id: 'finance', label: '5. الملف المالي' },
  { id: 'archive', label: '6. الأرشيف والوثائق' },
];

function formatStudentAddress(addr?: StudentRecord['address']): string {
  if (!addr) return 'غير محدد';
  const parts = [addr.governorate, addr.district, addr.uzlah, addr.village]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  return parts.length ? parts.join(' · ') : 'غير محدد';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ط';
  if (parts.length === 1) return parts[0].slice(0, 2);
  const firstChar = parts[0][0] || '';
  const lastPart = parts[parts.length - 1];
  const lastChar = lastPart.startsWith('ال') && lastPart.length > 2 ? lastPart[2] : lastPart[0] || '';
  return `${firstChar} ${lastChar}`.trim();
}

function downloadTextArtifact(filename: string, content: string) {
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

export function renderStudentProfileView(container: HTMLElement) {
  const s = store.state;
  const isTeacher = teacherPortalStore.isTeacherMode();
  const teacherIdentity = isTeacher ? teacherPortalStore.getActiveIdentity() : null;
  const availableStudents = teacherIdentity
    ? getTeacherScopedStudents(s.students, teacherIdentity)
    : s.students;

  const student =
    (s.activeStudentProfileId && availableStudents.find((x) => x.id === s.activeStudentProfileId)) ||
    availableStudents[0];

  if (!student) {
    container.innerHTML = `
      <section class="surface-card">
        <div class="section-head">
          <h2 class="section-title">ملف الطالب</h2>
          <button type="button" class="btn btn-sm btn-primary" id="p360-back-empty">${isTeacher ? 'العودة لدفتر الدرجات' : 'العودة لقائمة الطلاب'}</button>
        </div>
        <div class="notice-banner notice-warning">${isTeacher ? 'لا يوجد طلاب ضمن شعبك المسندة لعرضهم حالياً.' : 'لا توجد بيانات طلاب لعرضها حالياً.'}</div>
      </section>
    `;
    document.getElementById('p360-back-empty')?.addEventListener('click', () => store.navigate(isTeacher ? 'gradebook' : 'students'));
    return;
  }

  if (isTeacher && (activeTab === 'finance' || activeTab === 'archive')) {
    activeTab = 'personal';
  }
  const visibleTabs = isTeacher
    ? TAB_ITEMS.filter((t) => t.id !== 'finance' && t.id !== 'archive')
    : TAB_ITEMS;

  if (lastViewedStudentId !== student.id) {
    lastViewedStudentId = student.id;
    expandedAcademicIds = new Set([`AY-CURRENT-${student.id}`]);
    attYearFilter = 'all';
    attMonthFilter = 'all';
  }

  const statusMeta = getStudentProfileStatusBadge(student);
  const siblings = isTeacher
    ? findStudentSiblings(availableStudents, student)
    : findStudentSiblings(s.students, student);
  const holidayDays = getSchoolMonthHolidayDays(s.schoolCalendar, s.selectedAttendanceDate);
  const studentPolicy = resolveGradePolicyForStudent(s, student);
  const attSummary = buildStudentAttendanceSummary({
    student,
    attendanceMap: s.attendance,
    datedAttendance: s.datedAttendance,
    datedNotes: s.datedAttendanceNotes,
    yearFilter: attYearFilter,
    monthFilter: attMonthFilter,
    holidayDays,
  });
  const timeline = buildStudentAcademicTimeline({
    student,
    classes: s.classes,
    subjects: s.subjects,
    gradebookRow: s.gradebookRows.find((r) => r.studentId === student.id),
    controlRow: s.controlRows.find((r) => r.studentId === student.id),
    archivedYears: s.studentAcademicHistory[student.id] || [],
    currentYearLabel: s.schoolCalendar.academicYearLabel,
    controlPolicy: {
      courseworkMax: studentPolicy.controlCourseworkMax,
      examMax: studentPolicy.controlExamMax,
      minPaperPct: studentPolicy.finalPaperMinPct,
      passingPct: studentPolicy.passingPct,
      isMinisterial: studentPolicy.isMinisterial,
    },
  });
  const latestAcademic = timeline.find((y) => y.resultStatus !== 'قيد الدراسة' && y.gpaPct > 0) || timeline[0];
  const finAcc = s.financeAccounts.find((a) => a.studentId === student.id);
  const finBreakdown = buildStudentFinancialBreakdown(
    finAcc?.entries || [],
    finAcc?.currency || s.selectedCurrency
  );
  const behaviors = s.studentBehaviors[student.id] || [];
  const behaviorSum = getBehaviorSummary(behaviors);
  const archiveRec = s.archiveDocs[student.id] || {};
  const profileDocs = buildStudentProfileDocuments(student, archiveRec, behaviors);
  const archiveStats = calcArchiveCompleteness(student, archiveRec);

  const enrollYear = student.enrollmentYear || student.enrolledDate?.slice(0, 4) || '2026';
  const finKpiText =
    finBreakdown.summary.dir === 'alayh'
      ? `عليه ${finBreakdown.summary.absBal.toLocaleString()} ${finBreakdown.currencySymbol}`
      : finBreakdown.summary.dir === 'lahu'
        ? `له ${finBreakdown.summary.absBal.toLocaleString()} ${finBreakdown.currencySymbol}`
        : 'خالص الذمة';
  const finKpiTone =
    finBreakdown.summary.dir === 'alayh'
      ? 'status-danger'
      : finBreakdown.summary.dir === 'lahu'
        ? 'status-success'
        : 'status-info';

  let tabHtml = '';
  if (activeTab === 'personal') {
    const addrText = formatStudentAddress(student.address);
    tabHtml = `
      <section class="bento-equal-2">
        <div class="surface-card">
          <div class="section-head">
            <h3 class="section-title">البيانات الشخصية والعنوان</h3>
            ${
              isTeacher
                ? `<span class="meta-line">للقراءة فقط</span>`
                : `<button type="button" class="btn btn-sm btn-primary" id="p360-edit-personal-btn">تعديل البيانات</button>`
            }
          </div>
          <div class="divided-list">
            <div class="divided-row">
              <span class="meta-line">الاسم الرباعي الكامل</span>
              <strong>${escapeHtml(student.name)}</strong>
            </div>
            <div class="divided-row">
              <span class="meta-line">الجنس / تاريخ ومكان الميلاد</span>
              <span class="tabular-nums"><strong>${escapeHtml(student.gender)}</strong> · ${escapeHtml(student.dob)} (${escapeHtml(student.birthPlace || 'عتمة / ذمار')})</span>
            </div>
            <div class="divided-row">
              <span class="meta-line">الجنسية وسنة الالتحاق</span>
              <span><strong>${escapeHtml(student.nationality || 'يمني')}</strong> · منذ <span class="tabular-nums">${escapeHtml(enrollYear)}</span></span>
            </div>
            <div class="divided-row">
              <span class="meta-line">العنوان التفصيلي</span>
              <span>${escapeHtml(addrText !== 'غير محدد' ? addrText : 'ذمار · مديرية عتمة · المركز')}</span>
            </div>
            <div class="divided-row">
              <span class="meta-line">المدرسة السابقة المنقول منها</span>
              <span>${escapeHtml(student.previousSchool || (student.status === 'وافد' ? 'مدرسة الفجر الأساسية' : 'مسجل بالمدرسة منذ البداية'))}${student.transferDocNo ? ` · رقم وثيقة النقل: <strong class="tabular-nums">${escapeHtml(student.transferDocNo)}</strong>` : ''}</span>
            </div>
            <div class="divided-row">
              <span class="meta-line">فئة الإعفاء والمساهمة</span>
              <span><strong>${escapeHtml(EXEMPTION_CATEGORY_LABELS[student.exemptionCategory || 'none'])}</strong></span>
            </div>
            <div class="divided-row">
              <span class="meta-line">موقع الحفظ في الأرشيف الورقي</span>
              <span>${escapeHtml(student.archiveLocation)}</span>
            </div>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 16px;">
          <div class="surface-card">
            <div class="section-head">
              <h3 class="section-title">بيانات ولي الأمر والإخوة</h3>
              <span class="status-text status-info">${escapeHtml(student.guardianRelation || 'الأب')}</span>
            </div>
            <div class="divided-list">
              <div class="divided-row">
                <span class="meta-line">اسم ولي الأمر</span>
                <strong>${escapeHtml(student.guardianName)}</strong>
              </div>
              <div class="divided-row">
                <span class="meta-line">المهنة وصلة القرابة</span>
                <span>${escapeHtml(student.guardianJob || 'أعمال حرة')} (${escapeHtml(student.guardianRelation || 'الأب')})</span>
              </div>
              <div class="divided-row">
                <span class="meta-line">أرقام التواصل والطوارئ</span>
                <span class="tabular-nums"><strong>${escapeHtml(student.guardianPhone)}</strong> · طوارئ: ${escapeHtml(student.emergencyPhone || student.guardianPhone)}</span>
              </div>
              <div class="divided-row">
                <span class="meta-line">إخوة الطالب المسجلون بالمدرسة</span>
                <div class="toolbar-group">
                  ${
                    siblings.length
                      ? siblings
                          .map(
                            (sib) => `
                          <button type="button" class="btn btn-sm" data-open-student="${escapeHtml(sib.id)}">
                            ${escapeHtml(sib.name)} (${escapeHtml(sib.grade)})
                          </button>
                        `
                          )
                          .join('')
                      : `<span class="meta-line">لا يوجد إخوة مسجلون بنفس رقم الهاتف</span>`
                  }
                </div>
              </div>
            </div>
          </div>

          <div class="surface-card">
            <div class="section-head">
              <h3 class="section-title">الملف الصحي والتنبيهات الطبية</h3>
              <span class="status-text ${student.medical ? 'status-danger' : 'status-success'}">
                فصيلة الدم: ${escapeHtml(student.bloodType || 'O+')}
              </span>
            </div>
            <div class="divided-list">
              <div class="divided-row">
                <span class="meta-line">الحساسية / الأمراض المزمنة</span>
                <strong>${escapeHtml(student.allergies || 'لا توجد حساسية مسجلة')}</strong>
              </div>
              <div class="divided-row">
                <span class="meta-line">ملاحظات طبية للإدارة والمعلمين</span>
                <span class="${student.medical ? 'status-danger' : 'status-muted'}" style="font-weight: 700;">
                  ${escapeHtml(student.medical || 'لا توجد حالات طبية خاصة · وضع صحي مستقر')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  } else if (activeTab === 'academic') {
    tabHtml = `
      <section class="surface-card">
        <div class="section-head">
          <div>
            <h3 class="section-title">الخط الزمني للتاريخ الدراسي والدرجات التراكمية</h3>
            <div class="meta-line"><span>انقر على أي سنة دراسية لعرض كشف درجات المواد التفصيلي أو طباعة شهادتها</span></div>
          </div>
          <span class="status-text status-info tabular-nums">${timeline.length} سنوات دراسية مسجلة</span>
        </div>

        <div class="p360-timeline">
          ${timeline
            .map((yr) => {
              const isOpen = expandedAcademicIds.has(yr.id);
              const tone =
                yr.resultStatus === 'ناجح'
                  ? 'status-success'
                  : yr.resultStatus === 'راسب'
                    ? 'status-danger'
                    : yr.resultStatus === 'مكمل'
                      ? 'status-warning'
                      : 'status-info';
              return `
              <div class="p360-timeline-item">
                <div class="p360-timeline-dot ${tone}" aria-hidden="true"></div>
                <div class="p360-timeline-card">
                  <div class="section-head">
                    <button type="button" class="student-link-btn p360-year-toggle" data-toggle-year="${escapeHtml(yr.id)}" aria-expanded="${isOpen ? 'true' : 'false'}">
                      <span class="tabular-nums" style="font-size: 1rem;">${escapeHtml(yr.academicYear)}</span>
                      <span class="meta-sep">·</span>
                      <span>${escapeHtml(yr.gradeLabel)} (${escapeHtml(yr.sectionCode)})</span>
                    </button>
                    <div class="toolbar-group">
                      <span class="tabular-nums" style="font-weight: 700;">المعدل: ${yr.gpaPct}%</span>
                      <span class="meta-sep">·</span>
                      <span class="status-text ${tone}">${escapeHtml(yr.resultStatus)} (${escapeHtml(yr.rankLabel)})</span>
                      ${
                        !isTeacher
                          ? `<button type="button" class="btn btn-sm" data-print-year-cert="${escapeHtml(yr.id)}">
                              ${icon('print', 14)}
                              <span>طباعة شهادة السنة</span>
                            </button>`
                          : ''
                      }
                    </div>
                  </div>
                  ${
                    isOpen
                      ? `
                    <div class="table-wrap" style="margin-top: 10px;">
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>المادة الدراسية</th>
                            <th style="text-align: center;">الأعمال الشهري (40)</th>
                            <th style="text-align: center;">نصف العام (50)</th>
                            <th style="text-align: center;">النهائي (60)</th>
                            <th style="text-align: center;">المجموع (100)</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${yr.subjects
                            .map(
                              (sub) => `
                            <tr>
                              <td><strong>${escapeHtml(sub.subjectName)}</strong></td>
                              <td style="text-align: center;" class="tabular-nums">${sub.monthlyAvg}</td>
                              <td style="text-align: center;" class="tabular-nums">${sub.midtermScore}</td>
                              <td style="text-align: center;" class="tabular-nums">${sub.finalScore}</td>
                              <td style="text-align: center;" class="tabular-nums">
                                <strong class="${sub.total >= 50 ? 'status-success' : 'status-danger'}">${sub.total} / ${sub.maxTotal}</strong>
                              </td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>
                    </div>
                  `
                      : ''
                  }
                </div>
              </div>
            `;
            })
            .join('')}
        </div>
      </section>
    `;
  } else if (activeTab === 'attendance') {
    const yearsAvail = Array.from(
      new Set([
        '2026',
        ...Object.keys(s.datedAttendance).map((d) => d.slice(0, 4)),
      ])
    ).sort();

    tabHtml = `
      <section class="bento-kpi">
        <div class="kpi-card">
          <div class="kpi-head"><span>أيام الحضور الفعلية</span><span class="status-success">منتظم</span></div>
          <div class="kpi-value tabular-nums status-success">${attSummary.presentDays} يوم</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head"><span>الغياب بعذر مقبول</span><span class="status-info">موثّق</span></div>
          <div class="kpi-value tabular-nums status-info">${attSummary.excusedDays} يوم</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head"><span>الغياب بدون عذر</span><span class="status-danger">تنبيه</span></div>
          <div class="kpi-value tabular-nums status-danger">${attSummary.unexcusedAbsentDays} يوم</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head"><span>التأخر / الخروج المبكر</span><span class="status-warning tabular-nums">خروج: ${attSummary.earlyLeaveCount}</span></div>
          <div class="kpi-value tabular-nums status-warning">${attSummary.lateDays} مرة</div>
        </div>
      </section>

      <section class="surface-card">
        <div class="toolbar">
          <div>
            <h3 class="section-title">السجل اليومي للحضور والانضباط</h3>
            <div class="meta-line"><span>نسبة الانضباط التراكمية: <strong class="tabular-nums">${attSummary.attendancePct}%</strong></span></div>
          </div>
          <div class="toolbar-group">
            <select id="p360-att-year" class="ctrl" aria-label="تصفية السنة">
              <option value="all" ${attYearFilter === 'all' ? 'selected' : ''}>كل السنوات</option>
              ${yearsAvail.map((y) => `<option value="${y}" ${attYearFilter === y ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
            <select id="p360-att-month" class="ctrl" aria-label="تصفية الشهر">
              <option value="all" ${attMonthFilter === 'all' ? 'selected' : ''}>كل الشهور</option>
              ${Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))
                .map((m) => `<option value="${m}" ${attMonthFilter === m ? 'selected' : ''}>شهر ${m}</option>`)
                .join('')}
            </select>
            ${
              !isTeacher || teacherIdentity?.hasAttendanceDuty
                ? `<button type="button" class="btn btn-sm" id="p360-goto-att-btn">فتح دفتر التحضير اليومي</button>`
                : ''
            }
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>حالة اليوم</th>
                <th>تفاصيل وملاحظات المشرف</th>
              </tr>
            </thead>
            <tbody>
              ${
                attSummary.rows.length
                  ? attSummary.rows
                      .map(
                        (r) => `
                      <tr class="${r.code === 'A' ? 'row-alert' : r.code === 'L' ? 'row-warn' : ''}">
                        <td class="tabular-nums"><strong>${escapeHtml(r.dateStr)}</strong></td>
                        <td><span class="status-text status-${r.tone}">${escapeHtml(r.label)}</span></td>
                        <td>${escapeHtml(r.note || '—')}</td>
                      </tr>
                    `
                      )
                      .join('')
                  : `<tr><td colspan="3" style="text-align: center;">لا توجد قيود حضور مطابقة لنطاق الفلتر المحدد</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>
    `;
  } else if (activeTab === 'behavior') {
    tabHtml = `
      <section class="surface-card">
        <div class="section-head">
          <div>
            <h3 class="section-title">السجل السلوكي والتربوي (التميز والانضباط)</h3>
            <div class="meta-line">
              <span class="status-success">نقاط التميز: +${behaviorSum.positivePoints}</span><span class="meta-sep">·</span>
              <span class="status-danger">نقاط المخالفات: -${behaviorSum.disciplinaryPoints}</span><span class="meta-sep">·</span>
              <strong>الصافي: <span class="tabular-nums">${behaviorSum.netPoints >= 0 ? `+${behaviorSum.netPoints}` : behaviorSum.netPoints}</span> نقطة</strong>
            </div>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm btn-primary" id="p360-add-positive-btn">${icon('plus', 14)} <span>إضافة تكريم / نقطة تميز</span></button>
            <button type="button" class="btn btn-sm btn-danger" id="p360-add-disciplinary-btn">${icon('alert', 14)} <span>تسجيل تنبيه / تعهد ولي أمر</span></button>
          </div>
        </div>
      </section>

      <section class="bento-equal-2">
        <div class="surface-card">
          <div class="section-head">
            <h4 class="section-title status-success">الجانب الإيجابي والتكريمات</h4>
            <span class="status-text status-success tabular-nums">${behaviorSum.positive.length} سجل</span>
          </div>
          <div class="divided-list">
            ${
              behaviorSum.positive.length
                ? behaviorSum.positive
                    .map(
                      (b) => `
                    <div class="divided-row">
                      <div>
                        <strong>${escapeHtml(b.title)}</strong>
                        <div class="meta-line">
                          <span>${escapeHtml(b.category)}</span><span class="meta-sep">·</span>
                          <span class="tabular-nums">${escapeHtml(b.date)}</span><span class="meta-sep">·</span>
                          <span>بواسطة: ${escapeHtml(b.recordedBy)}</span>
                        </div>
                        ${b.notes ? `<div class="meta-line">${escapeHtml(b.notes)}</div>` : ''}
                      </div>
                      <span class="status-text status-success tabular-nums">+${b.points} نقطة</span>
                    </div>
                  `
                    )
                    .join('')
                : `<div class="notice-banner">لم تُسجل شهادات تقدير أو نقاط تميز بعد.</div>`
            }
          </div>
        </div>

        <div class="surface-card">
          <div class="section-head">
            <h4 class="section-title status-danger">الجانب الانضباطي والتعهدات</h4>
            <span class="status-text status-danger tabular-nums">${behaviorSum.disciplinary.length} سجل</span>
          </div>
          <div class="divided-list">
            ${
              behaviorSum.disciplinary.length
                ? behaviorSum.disciplinary
                    .map(
                      (b) => `
                    <div class="divided-row">
                      <div>
                        <strong>${escapeHtml(b.title)}</strong>
                        <div class="meta-line">
                          <span>${escapeHtml(b.category)}</span><span class="meta-sep">·</span>
                          <span class="tabular-nums">${escapeHtml(b.date)}</span><span class="meta-sep">·</span>
                          <span>${escapeHtml(b.recordedBy)}</span>
                        </div>
                        ${b.notes ? `<div class="meta-line">${escapeHtml(b.notes)}</div>` : ''}
                      </div>
                      <div style="text-align: left;">
                        <div class="status-text status-danger tabular-nums">-${Math.abs(b.points)} نقطة</div>
                        ${b.guardianSigned ? `<div class="meta-line status-info">تعهد ولي أمر موقّع ✓</div>` : ''}
                      </div>
                    </div>
                  `
                    )
                    .join('')
                : `<div class="notice-banner notice-success">سجل الطالب الانضباطي نظيف تماماً بدون مخالفات.</div>`
            }
          </div>
        </div>
      </section>
    `;
  } else if (activeTab === 'finance') {
    let running = 0;
    const entries = finAcc?.entries || [];
    const sym = finBreakdown.currencySymbol;
    tabHtml = `
      <section class="surface-card">
        <div class="section-head">
          <div>
            <h3 class="section-title">تفصيل الرسوم السنوية وكشف الحساب</h3>
            <div class="meta-line">
              <span>خطة السداد: <strong>${escapeHtml(finAcc?.installments || 'غير محدد')}</strong></span><span class="meta-sep">·</span>
              <span class="${finKpiTone}"><strong>الموقف الصافي: ${escapeHtml(finKpiText)}</strong></span>
            </div>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm btn-primary" id="p360-quick-receipt-btn">${icon('plus', 14)} <span>تحصيل سند قبض سريع</span></button>
            <button type="button" class="btn btn-sm" id="p360-print-ledger-btn">${icon('print', 14)} <span>طباعة كشف الحساب</span></button>
          </div>
        </div>

        <div class="bento-equal-2">
          <div>
            <div class="meta-line" style="font-weight: 700; margin-bottom: 8px;">بنود الرسوم والخصومات السنوية</div>
            <div class="divided-list">
              ${
                finBreakdown.categories.length
                  ? finBreakdown.categories
                      .map(
                        (cat) => `
                      <div class="divided-row">
                        <span>${escapeHtml(cat.category)}</span>
                        <strong class="tabular-nums ${cat.kind === 'discount' ? 'status-success' : ''}">
                          ${cat.kind === 'discount' ? '-' : ''}${cat.amount.toLocaleString()} ${escapeHtml(sym)}
                        </strong>
                      </div>
                    `
                      )
                      .join('')
                  : `<div class="notice-banner">لا توجد قيود رسوم مفروضة على الطالب في العملة الحالية.</div>`
              }
              <div class="divided-row">
                <strong>إجمالي المدفوعات المحصلة فعلياً</strong>
                <strong class="tabular-nums status-success">${finBreakdown.summary.paid.toLocaleString()} ${escapeHtml(sym)}</strong>
              </div>
            </div>
          </div>

          <div class="notice-banner ${finBreakdown.summary.dir === 'zero' ? 'notice-success' : finBreakdown.summary.dir === 'alayh' ? 'notice-warning' : 'notice-info'}" style="align-items: flex-start; flex-direction: column;">
            <strong>ملخص الذمة المالية وبوابة إخلاء الطرف</strong>
            <div>إجمالي المستحق على الطالب: <span class="tabular-nums">${finBreakdown.summary.debit.toLocaleString()} ${escapeHtml(sym)}</span></div>
            <div>إجمالي السداد والإعفاءات: <span class="tabular-nums">${(finBreakdown.summary.paid + finBreakdown.summary.waivers).toLocaleString()} ${escapeHtml(sym)}</span></div>
            <div>الرصيد الصافي النهائي: <strong class="tabular-nums">${escapeHtml(finKpiText)}</strong></div>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>البيان والسند</th>
                <th>عليه</th>
                <th>له</th>
                <th>الرصيد التراكمي</th>
              </tr>
            </thead>
            <tbody>
              ${
                entries.length
                  ? entries
                      .map((e) => {
                        if (!e.voided) running += e.debit - e.credit;
                        const runText =
                          running > 0
                            ? `عليه ${running.toLocaleString()} ${sym}`
                            : running < 0
                              ? `له ${Math.abs(running).toLocaleString()} ${sym}`
                              : 'خالص';
                        return `
                        <tr class="${e.voided ? 'row-void' : ''}">
                          <td class="tabular-nums">${escapeHtml(e.date)}</td>
                          <td><strong>${escapeHtml(e.desc)}</strong></td>
                          <td class="tabular-nums status-danger">${e.debit ? e.debit.toLocaleString() : '—'}</td>
                          <td class="tabular-nums status-success">${e.credit ? e.credit.toLocaleString() : '—'}</td>
                          <td class="tabular-nums"><strong>${escapeHtml(runText)}</strong></td>
                        </tr>
                      `;
                      })
                      .join('')
                  : `<tr><td colspan="5" style="text-align: center;">لا توجد حركات مالية مسجلة حتى الآن</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>
    `;
  } else {
    tabHtml = `
      <section class="surface-card">
        <div class="section-head">
          <div>
            <h3 class="section-title">الأرشيف الرقمي والوثائق المرفقة</h3>
            <div class="meta-line">
              <span>نسبة اكتمال الملف الأساسي: <strong class="tabular-nums">${archiveStats.pct}% (${archiveStats.complete}/${archiveStats.required})</strong></span>
              <span class="meta-sep">·</span>
              <span>الموقع الورقي: ${escapeHtml(student.archiveLocation)}</span>
            </div>
          </div>
          <span class="status-text ${archiveStats.pct === 100 ? 'status-success' : 'status-warning'} tabular-nums">${profileDocs.length} وثيقة في الملف</span>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الوثيقة / المرفق</th>
                <th>التصنيف</th>
                <th>حالة الأصل</th>
                <th>اسم الملف الممسوح</th>
                <th>إجراءات المعاينة والتحميل</th>
              </tr>
            </thead>
            <tbody>
              ${profileDocs
                .map((d) => {
                  const stLabel =
                    d.status === 'ok'
                      ? 'أصل مكتمل'
                      : d.status === 'partial'
                        ? 'صورة / غير مطابقة'
                        : d.status === 'borrowed'
                          ? 'مُعارة لولي الأمر'
                          : 'ناقصة (مطلوبة)';
                  const tone =
                    d.status === 'ok'
                      ? 'status-success'
                      : d.status === 'partial'
                        ? 'status-warning'
                        : d.status === 'borrowed'
                          ? 'status-purple'
                          : 'status-danger';
                  return `
                  <tr>
                    <td>
                      <strong>${escapeHtml(d.label)}</strong>
                      ${d.note ? `<div class="meta-line">${escapeHtml(d.note)}</div>` : ''}
                    </td>
                    <td>${escapeHtml(d.category)}</td>
                    <td><span class="status-text ${tone}">${escapeHtml(stLabel)}${d.verified ? ' · موثّق ✓' : ''}</span></td>
                    <td class="tabular-nums">${escapeHtml(d.scan || 'غير ممسوح ضوئياً')}</td>
                    <td>
                      <div class="toolbar-group">
                        <button type="button" class="btn btn-sm" data-doc-preview="${escapeHtml(d.key)}">${icon('eye', 14)} <span>معاينة</span></button>
                        <button type="button" class="btn btn-sm" data-doc-download="${escapeHtml(d.key)}">تحميل</button>
                        ${
                          !d.key.startsWith('pledge-')
                            ? `<button type="button" class="btn btn-sm btn-primary" data-doc-edit="${escapeHtml(d.key)}">تحديث</button>`
                            : ''
                        }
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
    `;
  }

  container.innerHTML = `
    <div class="student-360-sticky">
      <div class="p360-header-top">
        <div class="p360-identity">
          ${(() => {
            const stuPhoto = cloudAssets.getAsset('student_photo', student.id);
            return `
              <button
                type="button"
                id="p360-photo-btn"
                class="p360-avatar ${student.branch === 'girls' ? 'girls' : ''}"
                style="padding:0; border:2px solid var(--border-hairline); overflow:hidden; cursor:pointer;"
                title="إدارة صورة الطالب ومزامنتها سحابياً"
                aria-label="إدارة صورة الطالب"
              >
                ${
                  stuPhoto
                    ? `<img src="${escapeHtml(stuPhoto.dataUrl)}" alt="${escapeHtml(student.name)}" style="width:100%; height:100%; object-fit:cover; display:block;" />`
                    : escapeHtml(getInitials(student.name))
                }
              </button>
            `;
          })()}
          <div style="min-width: 0;">
            <div class="toolbar-group" style="gap: 10px;">
              <h2 class="section-title" style="font-size: 1.18rem;">${escapeHtml(student.name)}</h2>
              <span class="status-text status-${statusMeta.tone}" title="${escapeHtml(statusMeta.detail)}">
                ● ${escapeHtml(statusMeta.label)} (${escapeHtml(statusMeta.detail)})
              </span>
            </div>
            <div class="meta-line" style="margin-top: 4px;">
              <span>الرقم المدرسي: <strong class="tabular-nums">${escapeHtml(student.id)}</strong></span>
              <span class="meta-sep">·</span>
              <span>الصف والشعبة: <strong>${escapeHtml(student.grade)}</strong></span>
              <span class="meta-sep">·</span>
              <span>سنة الالتحاق: <strong class="tabular-nums">${escapeHtml(enrollYear)}</strong></span>
              ${student.seat ? `<span class="meta-sep">·</span><span>رقم الجلوس: <strong class="tabular-nums">${student.seat}</strong></span>` : ''}
            </div>
          </div>
        </div>

        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="p360-back-btn">
            ${icon('arrowRight', 15)}
            <span>العودة</span>
          </button>
          <button type="button" class="btn btn-sm btn-success" id="p360-contact-btn">
            <span>اتصال / واتساب ولي الأمر</span>
          </button>
          ${
            !isTeacher
              ? `
                <button type="button" class="btn btn-sm btn-primary" id="p360-enrollment-cert-btn">
                  ${icon('print', 14)}
                  <span>إفادة قيد</span>
                </button>
                <button type="button" class="btn btn-sm" id="p360-transfer-btn">
                  <span>نقل لشعبة أخرى</span>
                </button>
              `
              : ''
          }
        </div>
      </div>

      <div class="p360-kpi-strip">
        <div class="p360-kpi-chip">
          <span class="meta-line">نسبة الحضور للعام الحالي</span>
          <strong class="tabular-nums ${attSummary.attendancePct >= 90 ? 'status-success' : attSummary.attendancePct >= 75 ? 'status-warning' : 'status-danger'}">
            ${attSummary.attendancePct}%
          </strong>
        </div>
        <div class="p360-kpi-chip">
          <span class="meta-line">آخر معدل دراسي (${escapeHtml(latestAcademic.academicYear)})</span>
          <strong class="tabular-nums status-info">${latestAcademic.gpaPct}% (${escapeHtml(latestAcademic.resultStatus)})</strong>
        </div>
        ${
          !isTeacher
            ? `
              <div class="p360-kpi-chip">
                <span class="meta-line">الموقف المالي الصافي</span>
                <strong class="tabular-nums ${finKpiTone}">${escapeHtml(finKpiText)}</strong>
              </div>
            `
            : `
              <div class="p360-kpi-chip">
                <span class="meta-line">حالة القيد</span>
                <strong class="status-${statusMeta.tone}">${escapeHtml(statusMeta.label)}</strong>
              </div>
            `
        }
        <div class="p360-kpi-chip">
          <span class="meta-line">الرصيد السلوكي والانضباطي</span>
          <strong class="tabular-nums ${behaviorSum.netPoints >= 0 ? 'status-success' : 'status-danger'}">
            ${behaviorSum.netPoints >= 0 ? `+${behaviorSum.netPoints}` : behaviorSum.netPoints} نقطة
          </strong>
        </div>
      </div>

      <div class="responsive-tab-mobile">
        <select id="p360-tab-select" class="ctrl" style="width:100%;" aria-label="تبويبات ملف الطالب الشامل">
          ${visibleTabs
            .map((t) => `<option value="${t.id}" ${activeTab === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`)
            .join('')}
        </select>
      </div>
      <div class="segmented p360-tabs responsive-tab-desktop" role="tablist" aria-label="تبويبات ملف الطالب الشامل">
        ${visibleTabs.map(
          (t) => `
          <button
            type="button"
            class="seg-btn ${activeTab === t.id ? 'active' : ''}"
            data-p360-tab="${t.id}"
            role="tab"
            aria-selected="${activeTab === t.id ? 'true' : 'false'}"
          >${escapeHtml(t.label)}</button>
        `
        ).join('')}
      </div>
    </div>

    ${tabHtml}
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-p360-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.p360Tab as ProfileTabId;
      renderStudentProfileView(container);
    });
  });
  document.getElementById('p360-tab-select')?.addEventListener('change', (e) => {
    activeTab = (e.target as HTMLSelectElement).value as ProfileTabId;
    renderStudentProfileView(container);
  });

  document.getElementById('p360-back-btn')?.addEventListener('click', () => {
    if (isTeacher) {
      store.navigate('gradebook');
    } else {
      store.closeStudentProfile();
    }
  });
  document.getElementById('p360-photo-btn')?.addEventListener('click', () => openStudentPhotoModal(student, container));
  if (!cloudAssets.getAsset('student_photo', student.id) && cloudSync.snapshot.user) {
    void cloudAssets.fetchAssetFromCloud('student_photo', student.id).then((remote) => {
      const btn = document.getElementById('p360-photo-btn');
      if (remote && btn) {
        btn.innerHTML = `<img src="${escapeHtml(remote.dataUrl)}" alt="${escapeHtml(student.name)}" style="width:100%; height:100%; object-fit:cover; display:block;" />`;
      }
    });
  }
  document.getElementById('p360-contact-btn')?.addEventListener('click', () => openGuardianContactModal(student));
  document.getElementById('p360-enrollment-cert-btn')?.addEventListener('click', () => openEnrollmentCertModal(student));
  document.getElementById('p360-transfer-btn')?.addEventListener('click', () => openTransferSectionModal(student));

  document.getElementById('p360-edit-personal-btn')?.addEventListener('click', () => openEditPersonalHealthModal(student));

  container.querySelectorAll<HTMLButtonElement>('[data-toggle-year]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleYear!;
      if (expandedAcademicIds.has(id)) expandedAcademicIds.delete(id);
      else expandedAcademicIds.add(id);
      renderStudentProfileView(container);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-print-year-cert]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const yr = timeline.find((y) => y.id === btn.dataset.printYearCert);
      if (yr) openYearCertificateModal(student, yr);
    });
  });

  document.getElementById('p360-att-year')?.addEventListener('change', (e) => {
    attYearFilter = (e.target as HTMLSelectElement).value;
    renderStudentProfileView(container);
  });
  document.getElementById('p360-att-month')?.addEventListener('change', (e) => {
    attMonthFilter = (e.target as HTMLSelectElement).value;
    renderStudentProfileView(container);
  });
  document.getElementById('p360-goto-att-btn')?.addEventListener('click', () => store.navigate('attendance'));

  document.getElementById('p360-add-positive-btn')?.addEventListener('click', () => openAddBehaviorModal(student, 'positive'));
  document.getElementById('p360-add-disciplinary-btn')?.addEventListener('click', () => openAddBehaviorModal(student, 'disciplinary'));

  document.getElementById('p360-quick-receipt-btn')?.addEventListener('click', () => openQuickReceiptModal(student));
  document.getElementById('p360-print-ledger-btn')?.addEventListener('click', () => openFinanceStatementPrintModal(student));

  container.querySelectorAll<HTMLButtonElement>('[data-doc-preview]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = profileDocs.find((d) => d.key === btn.dataset.docPreview);
      if (doc) {
        openModal(
          `معاينة الوثيقة · ${doc.label}`,
          `
            <div class="paper-frame">
              <div style="text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px;">
                <strong>${escapeHtml(store.state.letterhead.school)}</strong>
                <div style="font-size: 0.85rem; color: #475569;">نسخة أرشيفية رقمية معتمدة — ${escapeHtml(doc.label)}</div>
              </div>
              <p><strong>اسم الطالب:</strong> ${escapeHtml(student.name)} (${escapeHtml(student.id)})</p>
              <p><strong>الصف والشعبة:</strong> ${escapeHtml(student.grade)}</p>
              <p><strong>التصنيف:</strong> ${escapeHtml(doc.category)} · <strong>النسخة:</strong> ${escapeHtml(doc.copy)}</p>
              <p><strong>معرف المرفق:</strong> ${escapeHtml(doc.scan || 'قيد المسح الضوئي')}</p>
              <p><strong>موقع الحفظ الفعلي:</strong> ${escapeHtml(student.archiveLocation)}</p>
              ${doc.note ? `<p><strong>ملاحظات الأرشفة:</strong> ${escapeHtml(doc.note)}</p>` : ''}
            </div>
          `,
          '660px'
        );
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-doc-download]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = profileDocs.find((d) => d.key === btn.dataset.docDownload);
      if (!doc) return;
      const content = [
        store.state.letterhead.school,
        `ملف الطالب: ${student.name} (${student.id})`,
        `الوثيقة: ${doc.label}`,
        `التصنيف: ${doc.category}`,
        `الحالة: ${doc.copy} (${doc.verified ? 'موثّق' : 'قيد المراجعة'})`,
        `معرف الملف: ${doc.scan || 'غير ممسوح'}`,
        doc.note ? `ملاحظات: ${doc.note}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      downloadTextArtifact(`${student.id}_${doc.key}.txt`, content);
      showToast(`تم تجهيز وتحميل نسخة من (${doc.label})`);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-doc-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.docEdit!;
      const doc = profileDocs.find((d) => d.key === key);
      if (!doc) return;
      openEditArchiveDocModal(student, key, doc.label, doc.status, doc.copy, doc.scan || '', doc.verified);
    });
  });
}

function openStudentPhotoModal(student: StudentRecord, container: HTMLElement) {
  const existing = cloudAssets.getAsset('student_photo', student.id);
  const snap = cloudSync.snapshot;
  const canEdit =
    !teacherPortalStore.isTeacherMode() &&
    (!snap.user ||
      snap.isWorkspaceOwner ||
      canWriteAssetKind(snap.activeRole, 'student_photo'));

  openModal(
    `صورة الطالب: ${student.name}`,
    `
      <div style="display:flex; flex-direction:column; align-items:center; gap:14px;">
        <div class="p360-avatar ${student.branch === 'girls' ? 'girls' : ''}" style="width:136px; height:136px; font-size:2rem; overflow:hidden; border:2px solid var(--border-hairline);">
          ${
            existing
              ? `<img src="${escapeHtml(existing.dataUrl)}" alt="${escapeHtml(student.name)}" style="width:100%; height:100%; object-fit:cover; display:block;" />`
              : escapeHtml(getInitials(student.name))
          }
        </div>
        ${
          existing
            ? `<div class="meta-line"><span>${escapeHtml(formatAssetSizeKb(existing.sizeBytes))}</span><span class="meta-sep">·</span><span>${existing.syncedAt ? 'متزامنة سحابياً' : 'محفوظة محلياً'}</span></div>`
            : `<div class="meta-line">لا توجد صورة شخصية مرفوعة لهذا الطالب بعد.</div>`
        }
        ${
          canEdit
            ? `
              <div style="display:flex; flex-wrap:wrap; gap:8px; justify-content:center;">
                <label class="btn btn-sm btn-primary" for="p360-photo-input" style="cursor:pointer;">اختيار ورفع صورة</label>
                <input type="file" id="p360-photo-input" accept="image/jpeg,image/png,image/webp" style="display:none;" />
                ${existing ? `<button type="button" class="btn btn-sm btn-danger" id="p360-photo-del-btn">حذف الصورة</button>` : ''}
              </div>
              <div class="meta-line">تُقص وتُضغط الصورة تلقائياً (320×320 JPEG) وتُزامن بأمان داخل السحابة.</div>
            `
            : `<div class="meta-line">عرض فقط حسب صلاحيات دورك الحالي.</div>`
        }
      </div>
    `,
    '440px'
  );

  document.getElementById('p360-photo-input')?.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const processed = await compressImageFileToDataUrl(file, {
        maxEdge: 320,
        maxBytes: 45_000,
        initialQuality: 0.82,
        squareCrop: true,
      });
      const res = await cloudAssets.putAsset({
        kind: 'student_photo',
        targetId: student.id,
        fileName: `${student.id}.jpg`,
        dataUrl: processed.dataUrl,
        width: processed.width,
        height: processed.height,
      });
      if (!res.ok) {
        showToast(res.error || 'تعذر حفظ الصورة.');
        return;
      }
      closeModal();
      showToast(res.synced ? 'تم رفع ومزامنة صورة الطالب سحابياً' : 'تم حفظ صورة الطالب محلياً');
      renderStudentProfileView(container);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر معالجة الصورة');
    } finally {
      input.value = '';
    }
  });

  document.getElementById('p360-photo-del-btn')?.addEventListener('click', async () => {
    await cloudAssets.deleteAsset('student_photo', student.id);
    closeModal();
    showToast('تم حذف صورة الطالب');
    renderStudentProfileView(container);
  });
}

function openGuardianContactModal(student: StudentRecord) {
  const digits = (student.guardianPhone || '').replace(/[^\d]/g, '');
  const intlPhone = digits.startsWith('0') ? `967${digits.slice(1)}` : digits;
  const msg = `السلام عليكم ورحمة الله وبركاته، ولي أمر الطالب (${student.name}) بالصف (${student.grade})، نتواصل معكم من إدارة ${store.state.letterhead.school}.`;

  openModal(
    `التواصل مع ولي الأمر · ${student.guardianName}`,
    `
      <div class="divided-list">
        <div class="divided-row">
          <span class="meta-line">ولي الأمر</span>
          <strong>${escapeHtml(student.guardianName)} (${escapeHtml(student.guardianRelation || 'الأب')})</strong>
        </div>
        <div class="divided-row">
          <span class="meta-line">رقم الهاتف الأساسي</span>
          <a href="tel:${escapeHtml(student.guardianPhone)}" class="btn btn-sm btn-primary tabular-nums">${escapeHtml(student.guardianPhone)}</a>
        </div>
        <div class="divided-row">
          <span class="meta-line">رقم الطوارئ</span>
          <span class="tabular-nums">${escapeHtml(student.emergencyPhone || student.guardianPhone)}</span>
        </div>
      </div>
      <div class="form-field">
        <label for="p360-wa-msg">نص رسالة الواتساب الجاهزة</label>
        <textarea id="p360-wa-msg" class="ctrl" rows="3">${escapeHtml(msg)}</textarea>
      </div>
      <div class="toolbar-group">
        <a
          id="p360-wa-link"
          href="https://wa.me/${escapeHtml(intlPhone)}?text=${encodeURIComponent(msg)}"
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn-success"
        >فتح محادثة واتساب</a>
        <button type="button" class="btn" id="p360-copy-phone">نسخ رقم الهاتف</button>
      </div>
    `
  );

  document.getElementById('p360-wa-msg')?.addEventListener('input', (e) => {
    const text = (e.target as HTMLTextAreaElement).value;
    const link = document.getElementById('p360-wa-link') as HTMLAnchorElement | null;
    if (link) {
      link.href = `https://wa.me/${intlPhone}?text=${encodeURIComponent(text)}`;
    }
  });
  document.getElementById('p360-copy-phone')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(student.guardianPhone).catch(() => {});
    showToast(`تم نسخ رقم ولي الأمر (${student.guardianPhone})`);
  });
}

function openEnrollmentCertModal(student: StudentRecord) {
  const lh = store.state.letterhead;
  const statusMeta = getStudentProfileStatusBadge(student);
  const today = new Date().toISOString().slice(0, 10);

  openModal(
    `معاينة وطباعة إفادة قيد رسمية · ${student.name}`,
    `
      <div class="paper-frame">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px;">
          <div style="font-size: 0.78rem; line-height: 1.7;">
            <div>${escapeHtml(lh.right1)}</div>
            <div>${escapeHtml(lh.right2)}</div>
            <div><strong>${escapeHtml(lh.school)}</strong></div>
          </div>
          <div style="text-align: left; font-size: 0.78rem;">
            <div>${escapeHtml(lh.left)}</div>
            <div class="tabular-nums">التاريخ: ${escapeHtml(today)}</div>
          </div>
        </div>
        <h3 style="text-align: center; margin-bottom: 16px; text-decoration: underline;">إفادة قيد طالب رسمية</h3>
        <p style="line-height: 2; font-size: 0.92rem;">
          تشهد إدارة <strong>${escapeHtml(lh.school)}</strong> بأن الطالب/ة <strong>${escapeHtml(student.name)}</strong>
          المسجل برقم مدرسي (<span class="tabular-nums">${escapeHtml(student.id)}</span>) وتاريخ ميلاد (<span class="tabular-nums">${escapeHtml(student.dob)}</span>)،
          مقيد لدينا بالصف <strong>${escapeHtml(student.grade)}</strong> للعام الدراسي ${escapeHtml(store.state.schoolCalendar.academicYearLabel)}
          بحالة قيد: <strong>${escapeHtml(statusMeta.label)} (${escapeHtml(statusMeta.detail)})</strong>.
        </p>
        <p style="line-height: 1.9; font-size: 0.86rem; margin-top: 10px;">
          وقد أُعطيت له هذه الإفادة بناءً على طلب ولي أمره <strong>${escapeHtml(student.guardianName)}</strong> لتقديمها لمن يهمه الأمر دون أدنى مسؤولية مالية أو إدارية على المدرسة.
        </p>
        <div style="display: flex; justify-content: space-between; margin-top: 34px; font-weight: 700; font-size: 0.85rem;">
          <div>شؤون الطلاب والكنترول</div>
          <div>ختم المدرسة</div>
          <div>مدير المدرسة</div>
        </div>
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-primary" id="p360-print-cert-action">${icon('print', 14)} <span>طباعة الإفادة الآن</span></button>
      </div>
    `,
    '760px'
  );

  document.getElementById('p360-print-cert-action')?.addEventListener('click', () => {
    const paperEl = document.querySelector<HTMLElement>('.modal-body .paper-frame');
    store.update(() => {
      store.addAudit(false, 'طباعة إفادة قيد طالب من الملف الشامل', student.name, '—', student.grade, 'إفادة رسمية لولي الأمر');
    });
    const printed = printHtmlDocument({
      title: `إفادة قيد - ${student.name}`,
      bodyHtml: paperEl ? paperEl.outerHTML : `<p>${escapeHtml(student.name)}</p>`,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 12,
    });
    showToast(printed ? `تم تجهيز إفادة قيد (${student.name}) للطباعة الفعلية` : 'تعذر فتح نافذة الطباعة');
  });
}

function openTransferSectionModal(student: StudentRecord) {
  const classes = store.state.classes;
  openModal(
    `نقل الطالب لشعبة أخرى · ${student.name}`,
    `
      <div class="notice-banner">
        <span>الشعبة الحالية: <strong>${escapeHtml(student.grade)}</strong></span>
      </div>
      <div class="form-field">
        <label for="p360-target-class">اختر الشعبة الدراسية الجديدة</label>
        <select id="p360-target-class" class="ctrl">
          ${classes
            .map(
              (c) =>
                `<option value="${escapeHtml(c.code)}" ${c.code === student.grade ? 'selected' : ''}>${escapeHtml(c.label)} (${escapeHtml(c.code)})</option>`
            )
            .join('')}
        </select>
      </div>
      <button type="button" class="btn btn-primary" id="p360-confirm-transfer">تنفيذ النقل وتوثيق التدقيق</button>
    `
  );

  document.getElementById('p360-confirm-transfer')?.addEventListener('click', () => {
    const targetCode = (document.getElementById('p360-target-class') as HTMLSelectElement).value;
    const res = store.transferStudentSection(student.id, targetCode);
    if (!res.ok) {
      showToast(res.error || 'تعذر نقل الطالب');
      return;
    }
    closeModal();
    showToast(`تم نقل (${student.name}) إلى الشعبة (${targetCode})`);
  });
}

function openEditPersonalHealthModal(student: StudentRecord) {
  const addr = student.address || { governorate: 'ذمار', district: 'عتمة', uzlah: '', village: '' };
  openModal(
    `تحديث البيانات الشخصية والصحية · ${student.name}`,
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="ep-birthplace">مكان الميلاد</label>
          <input id="ep-birthplace" type="text" class="ctrl" value="${escapeHtml(student.birthPlace || 'عتمة / ذمار')}" />
        </div>
        <div class="form-field">
          <label for="ep-nat">الجنسية</label>
          <input id="ep-nat" type="text" class="ctrl" value="${escapeHtml(student.nationality || 'يمني')}" />
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="ep-gov">المحافظة</label>
          <input id="ep-gov" type="text" class="ctrl" value="${escapeHtml(addr.governorate)}" />
        </div>
        <div class="form-field">
          <label for="ep-dist">المديرية</label>
          <input id="ep-dist" type="text" class="ctrl" value="${escapeHtml(addr.district)}" />
        </div>
        <div class="form-field">
          <label for="ep-uzlah">العزلة</label>
          <input id="ep-uzlah" type="text" class="ctrl" value="${escapeHtml(addr.uzlah)}" />
        </div>
        <div class="form-field">
          <label for="ep-village">القرية / الحي</label>
          <input id="ep-village" type="text" class="ctrl" value="${escapeHtml(addr.village)}" />
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="ep-phone">هاتف ولي الأمر</label>
          <input id="ep-phone" type="text" class="ctrl tabular-nums" value="${escapeHtml(student.guardianPhone)}" />
        </div>
        <div class="form-field">
          <label for="ep-emerg">رقم الطوارئ</label>
          <input id="ep-emerg" type="text" class="ctrl tabular-nums" value="${escapeHtml(student.emergencyPhone || student.guardianPhone)}" />
        </div>
        <div class="form-field">
          <label for="ep-job">مهنة ولي الأمر</label>
          <input id="ep-job" type="text" class="ctrl" value="${escapeHtml(student.guardianJob || 'أعمال حرة')}" />
        </div>
        <div class="form-field">
          <label for="ep-blood">فصيلة الدم</label>
          <select id="ep-blood" class="ctrl">
            ${['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']
              .map((b) => `<option value="${b}" ${(student.bloodType || 'O+') === b ? 'selected' : ''}>${b}</option>`)
              .join('')}
          </select>
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="ep-exemption">فئة الإعفاء والمساهمة</label>
          <select id="ep-exemption" class="ctrl">
            ${(Object.keys(EXEMPTION_CATEGORY_LABELS) as StudentExemptionCategory[])
              .map((k) => `<option value="${k}" ${(student.exemptionCategory || 'none') === k ? 'selected' : ''}>${escapeHtml(EXEMPTION_CATEGORY_LABELS[k])}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-field">
          <label for="ep-transfer-no">رقم وثيقة النقل (إن وُجدت)</label>
          <input id="ep-transfer-no" type="text" class="ctrl tabular-nums" value="${escapeHtml(student.transferDocNo || '')}" placeholder="مثال: TR-2026-041" />
        </div>
      </div>
      <div class="form-field">
        <label for="ep-allergy">الحساسية / الأمراض المزمنة</label>
        <input id="ep-allergy" type="text" class="ctrl" value="${escapeHtml(student.allergies || '')}" placeholder="مثال: حساسية البنسلين، الربو..." />
      </div>
      <div class="form-field">
        <label for="ep-medical">ملاحظات طبية مهمة للإدارة</label>
        <input id="ep-medical" type="text" class="ctrl" value="${escapeHtml(student.medical || '')}" placeholder="مثال: يحتاج الصف الأمامي، بخاخ ربو..." />
      </div>
      <button type="button" class="btn btn-primary" id="ep-save-btn">حفظ التعديلات</button>
    `,
    '660px'
  );

  document.getElementById('ep-save-btn')?.addEventListener('click', () => {
    store.updateStudentPersonalHealth(student.id, {
      birthPlace: (document.getElementById('ep-birthplace') as HTMLInputElement).value.trim(),
      nationality: (document.getElementById('ep-nat') as HTMLInputElement).value.trim(),
      address: {
        governorate: (document.getElementById('ep-gov') as HTMLInputElement).value.trim(),
        district: (document.getElementById('ep-dist') as HTMLInputElement).value.trim(),
        uzlah: (document.getElementById('ep-uzlah') as HTMLInputElement).value.trim(),
        village: (document.getElementById('ep-village') as HTMLInputElement).value.trim(),
      },
      guardianPhone: (document.getElementById('ep-phone') as HTMLInputElement).value.trim() || student.guardianPhone,
      emergencyPhone: (document.getElementById('ep-emerg') as HTMLInputElement).value.trim(),
      guardianJob: (document.getElementById('ep-job') as HTMLInputElement).value.trim(),
      bloodType: (document.getElementById('ep-blood') as HTMLSelectElement).value,
      exemptionCategory: (document.getElementById('ep-exemption') as HTMLSelectElement).value as StudentExemptionCategory,
      transferDocNo: (document.getElementById('ep-transfer-no') as HTMLInputElement).value.trim(),
      allergies: (document.getElementById('ep-allergy') as HTMLInputElement).value.trim(),
      medical: (document.getElementById('ep-medical') as HTMLInputElement).value.trim(),
    });
    closeModal();
    showToast('تم حفظ البيانات الشخصية والصحية للطالب');
  });
}

function openYearCertificateModal(student: StudentRecord, yr: AcademicYearRecord) {
  const lh = store.state.letterhead;
  openModal(
    `شهادة العام الدراسي ${yr.academicYear} · ${student.name}`,
    `
      <div class="paper-frame">
        <div style="display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px;">
          <div style="font-size: 0.78rem;">
            <div>${escapeHtml(lh.right1)}</div>
            <div><strong>${escapeHtml(lh.school)}</strong></div>
          </div>
          <div style="text-align: left; font-size: 0.78rem;">
            <div>شهادة درجات سنوية</div>
            <div class="tabular-nums">العام: ${escapeHtml(yr.academicYear)}</div>
          </div>
        </div>
        <div style="margin-bottom: 10px; font-size: 0.88rem;">
          <strong>الطالب:</strong> ${escapeHtml(student.name)} (${escapeHtml(student.id)}) ·
          <strong>الصف:</strong> ${escapeHtml(yr.gradeLabel)} (${escapeHtml(yr.sectionCode)}) ·
          <strong>المعدل:</strong> <span class="tabular-nums">${yr.gpaPct}%</span> ·
          <strong>النتيجة:</strong> ${escapeHtml(yr.resultStatus)} (${escapeHtml(yr.rankLabel)})
        </div>
        <table class="paper-table">
          <thead>
            <tr>
              <th>المادة</th>
              <th>الشهري (40)</th>
              <th>الفصلي (50)</th>
              <th>النهائي (60)</th>
              <th>المجموع (100)</th>
            </tr>
          </thead>
          <tbody>
            ${yr.subjects
              .map(
                (s) => `
              <tr>
                <td style="text-align: right;">${escapeHtml(s.subjectName)}</td>
                <td class="tabular-nums">${s.monthlyAvg}</td>
                <td class="tabular-nums">${s.midtermScore}</td>
                <td class="tabular-nums">${s.finalScore}</td>
                <td class="tabular-nums"><strong>${s.total}</strong></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-primary" id="p360-print-yr-now">${icon('print', 14)} <span>طباعة الشهادة</span></button>
    `,
    '760px'
  );
  document.getElementById('p360-print-yr-now')?.addEventListener('click', () => {
    const paperEl = document.querySelector<HTMLElement>('.modal-body .paper-frame');
    const printed = printHtmlDocument({
      title: `شهادة العام ${yr.academicYear} - ${student.name}`,
      bodyHtml: paperEl ? paperEl.outerHTML : `<p>${escapeHtml(student.name)}</p>`,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast(printed ? `تم تجهيز شهادة العام ${yr.academicYear} للطباعة الفعلية` : 'تعذر فتح نافذة الطباعة');
  });
}

function openAddBehaviorModal(student: StudentRecord, kind: 'positive' | 'disciplinary') {
  const actor = ROLE_META[store.state.currentRole].name;
  const today = new Date().toISOString().slice(0, 10);
  openModal(
    kind === 'positive' ? `إضافة تكريم / نقطة تميز · ${student.name}` : `تسجيل ملاحظة / تعهد ولي أمر · ${student.name}`,
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="bh-cat">التصنيف</label>
          <select id="bh-cat" class="ctrl">
            ${
              kind === 'positive'
                ? `
              <option>شهادة تقدير وتفوق</option>
              <option>نشاط ومبادرة</option>
              <option>انضباط ومواظبة</option>
              <option>مسابقة علمية / رياضية</option>
            `
                : `
              <option>تعهد ولي أمر</option>
              <option>تنبيه غياب متكرر</option>
              <option>ملاحظة سلوكية</option>
              <option>إنذار إداري</option>
            `
            }
          </select>
        </div>
        <div class="form-field">
          <label for="bh-points">${kind === 'positive' ? 'نقاط التميز (+)' : 'نقاط الحسم (-)'}</label>
          <input id="bh-points" type="number" class="ctrl tabular-nums" value="${kind === 'positive' ? 10 : 5}" min="1" max="50" />
        </div>
      </div>
      <div class="form-field">
        <label for="bh-title">العنوان / الوصف الموجز</label>
        <input id="bh-title" type="text" class="ctrl" placeholder="${kind === 'positive' ? 'مثال: شهادة شكر لحفظ 5 أجزاء من القرآن' : 'مثال: تعهد بالالتزام بالزي المدرسي'}" />
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="bh-date">التاريخ</label>
          <input id="bh-date" type="date" class="ctrl tabular-nums" value="${today}" />
        </div>
        <div class="form-field">
          <label for="bh-by">المسجّل</label>
          <input id="bh-by" type="text" class="ctrl" value="${escapeHtml(actor)}" />
        </div>
      </div>
      ${
        kind === 'disciplinary'
          ? `
        <label style="display: flex; align-items: center; gap: 8px; font-size: var(--text-xs); font-weight: 700;">
          <input type="checkbox" id="bh-signed" checked />
          إرفاق تعهد خطي موقّع من ولي الأمر (يُدرج تلقائياً في الأرشيف الرقمي)
        </label>
      `
          : ''
      }
      <div class="form-field">
        <label for="bh-notes">ملاحظات إضافية</label>
        <input id="bh-notes" type="text" class="ctrl" placeholder="تفاصيل التوجيه أو الإجراء المتبع..." />
      </div>
      <button type="button" class="btn btn-primary" id="bh-save-btn">حفظ في السجل السلوكي</button>
    `
  );

  document.getElementById('bh-save-btn')?.addEventListener('click', () => {
    const res = store.addStudentBehaviorRecord({
      studentId: student.id,
      kind,
      category: (document.getElementById('bh-cat') as HTMLSelectElement).value,
      title: (document.getElementById('bh-title') as HTMLInputElement).value,
      points: Math.max(1, Number((document.getElementById('bh-points') as HTMLInputElement).value) || 5),
      date: (document.getElementById('bh-date') as HTMLInputElement).value || today,
      recordedBy: (document.getElementById('bh-by') as HTMLInputElement).value.trim() || actor,
      guardianSigned: kind === 'disciplinary' ? Boolean((document.getElementById('bh-signed') as HTMLInputElement)?.checked) : undefined,
      notes: (document.getElementById('bh-notes') as HTMLInputElement).value.trim() || undefined,
    });
    if (!res.ok) {
      showToast(res.error || 'تعذر حفظ السجل السلوكي');
      return;
    }
    closeModal();
    showToast(kind === 'positive' ? 'تمت إضافة شهادة التقدير ونقاط التميز' : 'تم تسجيل الملاحظة وإدراج التعهد في ملف الطالب');
  });
}

function openQuickReceiptModal(student: StudentRecord) {
  const cur = store.state.financeAccounts.find((a) => a.studentId === student.id)?.currency || store.state.selectedCurrency;
  const sym = CURRENCY_SYMBOLS[cur];
  openModal(
    `سند قبض سريع · ${student.name}`,
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="qr-amt">المبلغ المدفوع (${escapeHtml(sym)})</label>
          <input id="qr-amt" type="number" class="ctrl tabular-nums" value="3000" min="1" />
        </div>
        <div class="form-field">
          <label for="qr-box">الصندوق / طريقة السداد</label>
          <select id="qr-box" class="ctrl">
            <option>الصندوق النقدي الرئيسي</option>
            <option>محفظة الكريمي</option>
            <option>تحويل بنكي</option>
          </select>
        </div>
      </div>
      <div class="form-field">
        <label for="qr-desc">بيان الدفعة</label>
        <input id="qr-desc" type="text" class="ctrl" value="دفعة من الرسوم الدراسية والمساهمة" />
      </div>
      <button type="button" class="btn btn-primary" id="qr-save-btn">اعتماد سند القبض وترحيله</button>
    `
  );
  document.getElementById('qr-save-btn')?.addEventListener('click', () => {
    const amt = Number((document.getElementById('qr-amt') as HTMLInputElement).value);
    const box = (document.getElementById('qr-box') as HTMLSelectElement).value;
    const desc = (document.getElementById('qr-desc') as HTMLInputElement).value.trim() || 'سند قبض';
    if (!amt || amt <= 0) {
      showToast('يرجى إدخال مبلغ صحيح أكبر من الصفر');
      return;
    }
    const vNo = Math.floor(4000 + Math.random() * 900);
    const today = new Date().toISOString().slice(0, 10);
    store.update((draft) => {
      let acc = draft.financeAccounts.find((a) => a.studentId === student.id);
      if (!acc) {
        acc = { studentId: student.id, currency: cur, installments: 'حساب مالي نشط', entries: [] };
        draft.financeAccounts.push(acc);
      }
      acc.entries.push({
        id: `V-${vNo}`,
        date: today,
        desc: `سند قبض #${vNo} - ${desc} (${box})`,
        debit: 0,
        credit: amt,
        type: 'payment',
        voided: false,
      });
      store.addAudit(false, `إصدار سند قبض #${vNo} من ملف الطالب`, student.name, '—', `${amt.toLocaleString()} ${sym}`, desc);
    });
    closeModal();
    showToast(`تم ترحيل سند القبض #${vNo} بمبلغ ${amt.toLocaleString()} ${sym}`);
  });
}

function openFinanceStatementPrintModal(student: StudentRecord) {
  const acc = store.state.financeAccounts.find((a) => a.studentId === student.id);
  const sym = CURRENCY_SYMBOLS[acc?.currency || store.state.selectedCurrency];
  const entries = acc?.entries || [];
  let running = 0;

  openModal(
    `كشف حساب مالي للطباعة · ${student.name}`,
    `
      <div class="paper-frame">
        <div style="text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px;">
          <strong>${escapeHtml(store.state.letterhead.school)}</strong>
          <div>كشف حساب مالي تفصيلي للطالب: ${escapeHtml(student.name)} (${escapeHtml(student.id)})</div>
        </div>
        <table class="paper-table">
          <thead>
            <tr><th>التاريخ</th><th>البيان</th><th>عليه</th><th>له</th><th>الرصيد</th></tr>
          </thead>
          <tbody>
            ${entries
              .filter((e) => !e.voided)
              .map((e) => {
                running += e.debit - e.credit;
                return `
                <tr>
                  <td class="tabular-nums">${escapeHtml(e.date)}</td>
                  <td style="text-align: right;">${escapeHtml(e.desc)}</td>
                  <td class="tabular-nums">${e.debit ? e.debit.toLocaleString() : '—'}</td>
                  <td class="tabular-nums">${e.credit ? e.credit.toLocaleString() : '—'}</td>
                  <td class="tabular-nums">${running > 0 ? `عليه ${running.toLocaleString()}` : running < 0 ? `له ${Math.abs(running).toLocaleString()}` : 'خالص'} ${escapeHtml(sym)}</td>
                </tr>
              `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-primary" id="p360-print-fin-now">${icon('print', 14)} <span>طباعة الكشف</span></button>
    `,
    '760px'
  );
  document.getElementById('p360-print-fin-now')?.addEventListener('click', () => {
    const paperEl = document.querySelector<HTMLElement>('.modal-body .paper-frame');
    const printed = printHtmlDocument({
      title: `كشف حساب مالي - ${student.name}`,
      bodyHtml: paperEl ? paperEl.outerHTML : `<p>${escapeHtml(student.name)}</p>`,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast(printed ? `تم تجهيز كشف الحساب المالي لـ (${student.name}) للطباعة الفعلية` : 'تعذر فتح نافذة الطباعة');
  });
}

function openEditArchiveDocModal(
  student: StudentRecord,
  docKey: string,
  docLabel: string,
  curStatus: ArchiveDocStatus,
  curCopy: string,
  curScan: string,
  curVerified: boolean
) {
  openModal(
    `تحديث الوثيقة · ${docLabel}`,
    `
      <div class="form-grid">
        <div class="form-field">
          <label for="ed-st">حالة الوثيقة</label>
          <select id="ed-st" class="ctrl">
            <option value="ok" ${curStatus === 'ok' ? 'selected' : ''}>أصل مكتمل ومطابق</option>
            <option value="partial" ${curStatus === 'partial' ? 'selected' : ''}>صورة / غير مطابقة</option>
            <option value="borrowed" ${curStatus === 'borrowed' ? 'selected' : ''}>مُعارة مؤقتاً لولي الأمر</option>
            <option value="missing" ${curStatus === 'missing' ? 'selected' : ''}>ناقصة (غير مرفقة)</option>
          </select>
        </div>
        <div class="form-field">
          <label for="ed-copy">نوع النسخة</label>
          <input id="ed-copy" type="text" class="ctrl" value="${escapeHtml(curCopy === 'غير مرفق' ? 'أصل' : curCopy)}" />
        </div>
      </div>
      <div class="form-field">
        <label for="ed-scan">اسم ملف المسح الضوئي (PDF / JPG)</label>
        <input id="ed-scan" type="text" class="ctrl" value="${escapeHtml(curScan || `${docKey}_${student.id}.pdf`)}" />
      </div>
      <label style="display: flex; align-items: center; gap: 8px; font-size: var(--text-xs); font-weight: 700;">
        <input type="checkbox" id="ed-verified" ${curVerified ? 'checked' : ''} />
        اعتماد وتوثيق المطابقة من سكرتارية الأرشيف
      </label>
      <button type="button" class="btn btn-primary" id="ed-save-btn">حفظ في الأرشيف الرقمي</button>
    `
  );

  document.getElementById('ed-save-btn')?.addEventListener('click', () => {
    const stVal = (document.getElementById('ed-st') as HTMLSelectElement).value as ArchiveDocStatus;
    const copyVal = (document.getElementById('ed-copy') as HTMLInputElement).value.trim() || 'أصل';
    const scanVal = (document.getElementById('ed-scan') as HTMLInputElement).value.trim() || null;
    const verifiedVal = Boolean((document.getElementById('ed-verified') as HTMLInputElement).checked);
    store.update((draft) => {
      if (!draft.archiveDocs[student.id]) draft.archiveDocs[student.id] = {};
      draft.archiveDocs[student.id][docKey] = {
        st: stVal,
        copy: copyVal,
        verified: verifiedVal,
        scan: scanVal,
      };
      store.addAudit(false, 'تحديث وثيقة في ملف الطالب الشامل', `${student.name} · ${docLabel}`, curStatus, stVal, 'تحديث الأرشيف الرقمي');
    });
    closeModal();
    showToast(`تم تحديث حالة (${docLabel}) وحفظها في الأرشيف`);
  });
}
