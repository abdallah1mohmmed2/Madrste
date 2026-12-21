import { icon } from '../core/icons';
import { getDefaultGradeLabel, escapeHtml } from '../core/logic';
import {
  buildGeneralCommitteeGuideRows,
  canAccessControlSecrets,
  checkSamePeriodRoomConflict,
  resolveStudentGradeNum,
} from '../core/examLogic';
import {
  buildOfficialHeaderHtml,
  downloadPdfDocument,
  printHtmlDocument,
} from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type { ExamDistributionGroup, ExamSortMode } from '../core/types';

export type ExamWizardStep = 1 | 2 | 3 | 4 | 5;
export type ExamOutputKind = 'call_sheet' | 'stickers' | 'secrets_sheet' | 'general_guide';

let activeWizardStep: ExamWizardStep = 1;
let activeOutputKind: ExamOutputKind = 'call_sheet';
let selectedGroupId: string = '';
let selectedOutputCommittee: string = 'all';
let selectedStep3PeriodId: string = '';
let selectedStep1BuildingId: string = '';
let step4PeriodFilter: string = 'all';

const GRADE_CHIP_COLORS = [
  { bg: 'var(--accent-soft)', border: 'var(--accent-ring)', text: 'var(--accent)' },
  { bg: 'var(--success-soft)', border: 'rgba(5, 150, 105, 0.35)', text: 'var(--success)' },
  { bg: 'var(--warning-soft)', border: 'rgba(217, 119, 6, 0.35)', text: 'var(--warning)' },
  { bg: 'var(--purple-soft)', border: 'rgba(109, 40, 217, 0.35)', text: 'var(--purple)' },
];

function gradeTone(gradeNum: number) {
  return GRADE_CHIP_COLORS[Math.abs(gradeNum) % GRADE_CHIP_COLORS.length];
}

export function setExamWizardStep(step: ExamWizardStep) {
  activeWizardStep = step;
}

export function renderExamCommitteesPanel(
  hostContainer: HTMLElement,
  onRefreshParent: () => void
) {
  const s = store.state;
  const ex = s.examControl;
  const isChief = canAccessControlSecrets(s.currentRole);
  const enabledRooms = ex.rooms.filter((r) => {
    const bld = ex.buildings.find((b) => b.id === r.buildingId);
    return r.enabled && (bld ? bld.enabled : true);
  });
  const totalExamSeats = enabledRooms.reduce((acc, r) => acc + r.examCapacity, 0);
  const activeStudents = s.students.filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد');

  if (!selectedStep3PeriodId || !ex.periods.some((p) => p.id === selectedStep3PeriodId)) {
    selectedStep3PeriodId = ex.periods[0]?.id || '';
  }
  const periodGroups = ex.groups.filter((g) => g.periodId === selectedStep3PeriodId);
  if (!selectedGroupId || !periodGroups.some((g) => g.id === selectedGroupId)) {
    selectedGroupId = periodGroups[0]?.id || ex.groups[0]?.id || '';
  }

  const stepperHtml = `
    <div class="surface-card" style="gap: 8px; padding: 10px 14px;">
      <div class="section-head" style="flex-wrap: wrap; gap: 8px;">
        <div>
          <h2 class="section-title">إدارة الاختبارات واللجان</h2>
          <div class="compact-inline-summary tabular-nums">
            <span>${escapeHtml(ex.examTitle)}</span>
            <span class="meta-sep">·</span>
            <span>القاعات: <strong>${enabledRooms.length}</strong> (${totalExamSeats} مقعد)</span>
            <span class="meta-sep">·</span>
            <span>اللجان: <strong>${ex.committees.length}</strong> (${ex.assignments.length} طالب)</span>
          </div>
        </div>
        <button type="button" class="btn btn-sm" id="ex-sync-classes-btn">
          ${icon('refresh', 14)}<span>استيراد الفصول كقاعات</span>
        </button>
      </div>

      <div class="exam-stepper" role="tablist" aria-label="خطوات إدارة الاختبارات واللجان">
        <button type="button" class="seg-btn ${activeWizardStep === 1 ? 'active' : ''}" data-ex-step="1">1. المباني والقاعات</button>
        <button type="button" class="seg-btn ${activeWizardStep === 2 ? 'active' : ''}" data-ex-step="2">2. الفترات الامتحانية</button>
        <button type="button" class="seg-btn ${activeWizardStep === 3 ? 'active' : ''}" data-ex-step="3">3. التوزيع المتساوي (الدمج)</button>
        <button type="button" class="seg-btn ${activeWizardStep === 4 ? 'active' : ''}" data-ex-step="4">4. الجلوس والأرقام السرية</button>
        <button type="button" class="seg-btn ${activeWizardStep === 5 ? 'active' : ''}" data-ex-step="5">5. المخرجات والطباعة</button>
      </div>
    </div>
  `;

  let stepBody = '';
  if (activeWizardStep === 1) {
    stepBody = renderStep1BuildingsRooms();
  } else if (activeWizardStep === 2) {
    stepBody = renderStep2Periods();
  } else if (activeWizardStep === 3) {
    stepBody = renderStep3Distribution(activeStudents.length);
  } else if (activeWizardStep === 4) {
    stepBody = renderStep4SeatsAndSecrets(isChief);
  } else {
    stepBody = renderStep5Outputs(isChief);
  }

  hostContainer.innerHTML = `${stepperHtml}${stepBody}`;

  wireExamCommonEvents(onRefreshParent);
  if (activeWizardStep === 1) wireStep1Events(onRefreshParent);
  else if (activeWizardStep === 2) wireStep2Events(onRefreshParent);
  else if (activeWizardStep === 3) wireStep3Events(onRefreshParent);
  else if (activeWizardStep === 4) wireStep4Events(onRefreshParent);
  else wireStep5Events(onRefreshParent);
}

function renderStep1BuildingsRooms(): string {
  const s = store.state;
  const ex = s.examControl;

  const selectedBld =
    ex.buildings.find((b) => b.id === selectedStep1BuildingId) || ex.buildings[0];
  if (selectedBld) selectedStep1BuildingId = selectedBld.id;
  const buildingSelectOptions = ex.buildings
    .map((b) => {
      const bRooms = ex.rooms.filter((r) => r.buildingId === b.id);
      const openRooms = bRooms.filter((r) => r.enabled);
      const openSeats = openRooms.reduce((sum, r) => sum + r.examCapacity, 0);
      return `<option value="${b.id}" ${b.id === selectedBld?.id ? 'selected' : ''}>${escapeHtml(b.name)} — ${b.enabled ? 'مفتوح للجان' : 'مستبعد'} (${openRooms.length}/${bRooms.length} قاعة · ${openSeats} مقعد)</option>`;
    })
    .join('');

  const roomsRows = ex.rooms
    .map((r) => {
      const bld = ex.buildings.find((b) => b.id === r.buildingId);
      const effectiveOpen = r.enabled && (bld ? bld.enabled : true);
      return `
        <tr style="${effectiveOpen ? '' : 'opacity: 0.58;'}">
          <td style="text-align: center;">
            <input type="checkbox" data-rm-enable="${r.id}" ${r.enabled ? 'checked' : ''} aria-label="تفعيل ${escapeHtml(r.name)} للاختبارات" />
          </td>
          <td style="min-width: 155px;">
            <strong>${escapeHtml(r.name)}</strong>
            <div class="meta-line">${r.sourceClassId ? `مستورد من فصل (${escapeHtml(r.code)})` : 'قاعة إضافية مخصصة'}</div>
          </td>
          <td>
            <select class="ctrl" data-rm-bld="${r.id}" aria-label="مبنى ${escapeHtml(r.name)}">
              ${ex.buildings
                .map((b) => `<option value="${b.id}" ${b.id === r.buildingId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`)
                .join('')}
            </select>
          </td>
          <td>
            <input type="text" class="ctrl" style="min-width: 115px;" data-rm-floor="${r.id}" value="${escapeHtml(r.floor)}" aria-label="طابق ${escapeHtml(r.name)}" />
          </td>
          <td class="tabular-nums">${r.regularCapacity} طالب</td>
          <td>
            <input type="number" class="score-input" min="4" max="60" data-rm-cap="${r.id}" value="${r.examCapacity}" aria-label="السعة الامتحانية لقاعة ${escapeHtml(r.name)}" />
          </td>
          <td>
            <input type="number" class="score-input" min="1" max="6" data-rm-cols="${r.id}" value="${r.columnsCount}" aria-label="أعمدة قاعة ${escapeHtml(r.name)}" />
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="surface-card">
      <div class="section-head">
        <div>
          <h3 class="section-title">الخطوة 1: هيكل المباني والقاعات الامتحانية (مستوردة من الفصول 1–12)</h3>
          <div class="meta-line">حدد المباني والقاعات المفتوحة لهذا الاختبار، واضبط السعة الامتحانية للتباعد (مثلاً: الفصل يسع 35 عادياً ويُفتح لـ 20 مقعد اختبار).</div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="ex-add-bld-btn">${icon('plus', 14)}<span>إضافة مبنى</span></button>
          <button type="button" class="btn btn-sm btn-primary" id="ex-add-room-btn">${icon('plus', 14)}<span>إضافة قاعة مستقلة</span></button>
        </div>
      </div>

      ${
        ex.buildings.length
          ? `<div class="toolbar" style="background: var(--surface-subtle); border: 1px solid var(--border-hairline); border-radius: var(--radius-md); padding: 10px 12px; align-items: flex-end;">
              <div class="form-field" style="flex: 1; min-width: 240px;">
                <label for="ex-bld-select">حالة المباني للجان (${ex.buildings.length})</label>
                <select id="ex-bld-select" class="ctrl" aria-label="اختيار المبنى لتفعيله أو استبعاده">
                  ${buildingSelectOptions}
                </select>
              </div>
              <button type="button" class="btn btn-sm ${selectedBld?.enabled ? 'btn-warning' : 'btn-success'}" id="ex-bld-toggle-btn">
                <span>${selectedBld?.enabled ? 'استبعاد المبنى المحدد' : 'تفعيل المبنى المحدد'}</span>
              </button>
            </div>`
          : ''
      }

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>فتح للجان</th>
              <th>القاعة / الفصل المصدر</th>
              <th>المبنى</th>
              <th>الطابق</th>
              <th>السعة العادية</th>
              <th>سعة الاختبار (التباعد)</th>
              <th>عدد الأعمدة</th>
            </tr>
          </thead>
          <tbody>${roomsRows}</tbody>
        </table>
      </div>

      <div style="display: flex; justify-content: flex-end;">
        <button type="button" class="btn btn-primary" id="ex-next-step2">التالي: إدارة الفترات الامتحانية</button>
      </div>
    </section>
  `;
}

function renderStep2Periods(): string {
  const ex = store.state.examControl;

  const periodRows = ex.periods
    .map((p) => {
      const pGroups = ex.groups.filter((g) => g.periodId === p.id);
      const pComms = ex.committees.filter((c) => c.periodId === p.id);
      const pStudents = ex.assignments.filter((a) => a.periodId === p.id);
      const usedRoomNames = Array.from(
        new Set(
          pGroups.flatMap((g) =>
            g.roomIds
              .map((rid) => ex.rooms.find((r) => r.id === rid)?.name || '')
              .filter(Boolean)
          )
        )
      );
      return `
        <tr>
          <td>
            <strong>${escapeHtml(p.name)}</strong>
            <div class="meta-line">${escapeHtml(p.shiftLabel)}</div>
          </td>
          <td class="tabular-nums" style="white-space:nowrap;">${escapeHtml(p.startTime)} – ${escapeHtml(p.endTime)}<div class="meta-line">${escapeHtml(p.examDate)}</div></td>
          <td class="tabular-nums" style="white-space:nowrap;">${pGroups.length} مجموعات · ${pComms.length} لجان · ${pStudents.length} طالب</td>
          <td>${usedRoomNames.length ? escapeHtml(usedRoomNames.join('، ')) : '<span class="meta-line">لم تُربط قاعات بعد</span>'}</td>
          <td style="text-align:left; white-space:nowrap;">
            <button type="button" class="btn btn-sm btn-primary" data-goto-period="${p.id}">إدارة التوزيع</button>
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="surface-card">
      <div class="section-head">
        <div>
          <h3 class="section-title">الخطوة 2: إدارة الفترات الامتحانية وإعادة استغلال نفس المباني</h3>
          <div class="meta-line">تتيح الفترات (صباحي / فترة ثانية) استغلال نفس المباني والقاعات لأكثر من مرحلة في اليوم نفسه دون أي تعارض في القاعات.</div>
        </div>
        <button type="button" class="btn btn-sm btn-primary" id="ex-add-period-btn">${icon('plus', 14)}<span>إضافة فترة امتحانية</span></button>
      </div>

      <div class="notice-banner notice-info">
        مثال الاستغلال المزدوج: يمكن توزيع طلاب الصفوف الأساسية (1–6) داخل (المبنى أ) في الفترة الأولى، ثم إعادة استخدام نفس قاعات (المبنى أ) للصفوف (7–9) أو المرحلة الثانوية في الفترة الثانية!
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>الفترة الامتحانية</th>
              <th>التوقيت والتاريخ</th>
              <th>التوزيع الحالي</th>
              <th>القاعات المخصصة</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${periodRows || '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">لا توجد فترات امتحانية مضافة بعد.</td></tr>'}
          </tbody>
        </table>
      </div>

      <div style="display: flex; justify-content: flex-end;">
        <button type="button" class="btn btn-primary" id="ex-next-step3">التالي: محرك التوزيع المتساوي (الدمج)</button>
      </div>
    </section>
  `;
}

function renderStep3Distribution(totalActiveStudents: number): string {
  const s = store.state;
  const ex = s.examControl;
  const activePeriod = ex.periods.find((p) => p.id === selectedStep3PeriodId) || ex.periods[0];
  const groupsInPeriod = ex.groups.filter((g) => g.periodId === activePeriod?.id);
  const currentGroup: ExamDistributionGroup | undefined =
    groupsInPeriod.find((g) => g.id === selectedGroupId) || groupsInPeriod[0];

  // Collect all grade numbers either having students or existing classes (or 1..12)
  const gradeCounts = new Map<number, number>();
  for (const st of s.students) {
    if (st.status === 'منقول' || st.status === 'مستبعد') continue;
    const g = resolveStudentGradeNum(st, s.classes);
    gradeCounts.set(g, (gradeCounts.get(g) || 0) + 1);
  }
  for (const cls of s.classes) {
    if (!gradeCounts.has(cls.gradeNum)) gradeCounts.set(cls.gradeNum, 0);
  }
  const availableGrades = Array.from(gradeCounts.keys()).sort((a, b) => a - b);

  const enabledBuildingsSet = new Set(ex.buildings.filter((b) => b.enabled).map((b) => b.id));
  const candidateRooms = ex.rooms.filter((r) => r.enabled && enabledBuildingsSet.has(r.buildingId));

  const selectedRoomCap = currentGroup
    ? candidateRooms
        .filter((r) => currentGroup.roomIds.includes(r.id))
        .reduce((sum, r) => sum + r.examCapacity, 0)
    : 0;
  const selectedStudentsCount = currentGroup
    ? s.students.filter((st) => {
        if (currentGroup.excludeIsolated && (st.status === 'منقول' || st.status === 'مستبعد')) return false;
        if (currentGroup.genderMode === 'boys' && st.gender !== 'ذكر') return false;
        if (currentGroup.genderMode === 'girls' && st.gender !== 'أنثى') return false;
        return currentGroup.gradeNums.includes(resolveStudentGradeNum(st, s.classes));
      }).length
    : 0;

  const groupCommittees = currentGroup
    ? ex.committees.filter((c) => c.groupId === currentGroup.id && c.periodId === currentGroup.periodId)
    : [];

  const committeesPreviewHtml = groupCommittees.length
    ? groupCommittees
        .map((c) => {
          const members = ex.assignments
            .filter((a) => a.committeeNumber === c.committeeNumber && a.periodId === c.periodId)
            .sort((a, b) => a.deskIndex - b.deskIndex);
          const quotaText = c.gradeBreakdown
            .map((g) => `${g.gradeLabel}: ${g.count}`)
            .join(' + ');
          return `
            <div class="surface-card" style="gap: 10px;">
              <div class="section-head">
                <div>
                  <h4 class="section-title">لجنة (${c.committeeNumber}) — ${escapeHtml(c.roomName)}</h4>
                  <div class="meta-line">
                    <span>${escapeHtml(c.buildingName)}</span><span class="meta-sep">·</span>
                    <span>${escapeHtml(c.floor)}</span><span class="meta-sep">·</span>
                    <span class="tabular-nums">الموزعون: ${c.assignedCount} / ${c.examCapacity} مقعد (${c.columnsCount} أعمدة متناوبة)</span>
                  </div>
                </div>
                <span class="status-text status-info">${escapeHtml(quotaText)}</span>
              </div>

              <div class="exam-columns-grid" style="grid-template-columns: repeat(${c.columnsCount}, minmax(0, 1fr));">
                ${members
                  .map((m) => {
                    const tone = gradeTone(m.gradeNum);
                    return `
                      <div class="desk-tile" style="background: ${tone.bg}; border-color: ${tone.border}; padding: 9px 10px;">
                        <div style="display: flex; justify-content: space-between; font-size: 0.72rem; font-weight: 700; color: ${tone.text};">
                          <span>مقعد ${m.deskIndex} (عمود ${m.colIndex})</span>
                          <span class="tabular-nums">جلوس ${m.seatNumber}</span>
                        </div>
                        <div style="font-weight: 700; font-size: 0.84rem;">${escapeHtml(m.studentName)}</div>
                        <div class="meta-line" style="color: ${tone.text};">
                          <span>${escapeHtml(getDefaultGradeLabel(m.gradeNum))}</span>
                          <span class="meta-sep">·</span>
                          <span>${escapeHtml(m.gradeCode)}</span>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          `;
        })
        .join('')
    : `<div class="notice-banner notice-warning">لم يتم تشغيل التوزيع لهذه المجموعة بعد — اضغط "توزيع تلقائي متساوي واعتماد اللجان" لتوليد المقاعد المتناوبة.</div>`;

  return `
    <section class="surface-card">
      <div class="section-head">
        <div>
          <h3 class="section-title">الخطوة 3: محرك التوزيع التلقائي المتساوي (Round-Robin + تناوب الأعمدة لمنع الغش)</h3>
          <div class="meta-line">إجمالي الطلاب النشطين بالمدرسة: ${totalActiveStudents} طالب · يقسّم المحرك سعة اللجنة بالتساوي على الصفوف المختارة ويرتبهم بالتناوب في الأعمدة.</div>
        </div>
        <button type="button" class="btn btn-sm" id="ex-new-group-btn">${icon('plus', 14)}<span>مجموعة توزيع جديدة</span></button>
      </div>

      <div class="toolbar">
        <div class="toolbar-group">
          <div class="form-field">
            <label for="ex-step3-period">الفترة الامتحانية</label>
            <select id="ex-step3-period" class="ctrl">
              ${ex.periods.map((p) => `<option value="${p.id}" ${p.id === activePeriod?.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="ex-step3-group">مجموعة التوزيع</label>
            <select id="ex-step3-group" class="ctrl">
              ${groupsInPeriod.map((g) => `<option value="${g.id}" ${g.id === currentGroup?.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
              ${groupsInPeriod.length === 0 ? `<option value="">لا توجد مجموعات في هذه الفترة</option>` : ''}
            </select>
          </div>
        </div>
        ${
          currentGroup
            ? `<div class="toolbar-group">
                <button type="button" class="btn btn-primary" id="ex-run-dist-btn">توزيع تلقائي متساوي واعتماد اللجان</button>
              </div>`
            : ''
        }
      </div>

      ${
        currentGroup
          ? `
        <div class="desk-tile" style="gap:8px;">
          <div class="toolbar" style="gap:8px; flex-wrap:wrap;">
            <div>
              <strong>${escapeHtml(currentGroup.name)}</strong>
              <div class="meta-line">
                <span>الفرز: <strong>${currentGroup.sortMode === 'alpha' ? 'أبجدياً' : currentGroup.sortMode === 'seat_asc' ? 'برقم الجلوس' : 'عشوائياً'}</strong></span>
                <span class="meta-sep">·</span>
                <span>النوع: <strong>${currentGroup.genderMode === 'all' ? 'الجميع' : currentGroup.genderMode === 'boys' ? 'بنين' : 'بنات'}</strong></span>
                <span class="meta-sep">·</span>
                <span>${currentGroup.mergeSections ? 'دمج الشعب مفعّل' : 'الشعب مفصولة'}</span>
              </div>
              <div class="meta-line">
                <span>الصفوف المشاركة: <strong>${escapeHtml(currentGroup.gradeNums.map((g) => getDefaultGradeLabel(g)).join('، ') || 'غير محدد')}</strong></span>
                <span class="meta-sep">·</span>
                <span>القاعات: <strong class="tabular-nums">${currentGroup.roomIds.length}</strong> قاعة</span>
              </div>
            </div>
            <button type="button" class="btn btn-sm" id="ex-edit-group-modal-btn">تعديل إعدادات المجموعة</button>
          </div>
        </div>

        <div class="notice-banner ${selectedRoomCap >= selectedStudentsCount ? 'notice-success' : 'notice-danger'}">
          <span>
            الطلاب المستهدفون: <strong class="tabular-nums">${selectedStudentsCount}</strong> طالب
            <span class="meta-sep">·</span>
            سعة القاعات المختارة: <strong class="tabular-nums">${selectedRoomCap}</strong> مقعد
          </span>
          <span class="tabular-nums">
            ${
              currentGroup.gradeNums.length > 0
                ? `حصة التوزيع المتساوي التقديرية: ~${Math.floor(24 / Math.max(1, currentGroup.gradeNums.length))} لكل صف في قاعة من 24 مقعد`
                : ''
            }
          </span>
        </div>

        <div style="display: flex; flex-direction: column; gap: 14px;">
          ${committeesPreviewHtml}
        </div>
      `
          : `<div class="notice-banner notice-info">أنشئ مجموعة توزيع جديدة لهذه الفترة للبدء في دمج الصفوف داخل القاعات.</div>`
      }

      <div style="display: flex; justify-content: flex-end;">
        <button type="button" class="btn btn-primary" id="ex-next-step4">التالي: أرقام الجلوس والأرقام السرية</button>
      </div>
    </section>
  `;
}

function renderStep4SeatsAndSecrets(isChief: boolean): string {
  const s = store.state;
  const ex = s.examControl;

  const activeGradesSet = new Set<number>();
  for (const st of s.students) {
    activeGradesSet.add(resolveStudentGradeNum(st, s.classes));
  }
  for (const g of [4, 5, 6, 10, 11, 12]) activeGradesSet.add(g);
  const gradesList = Array.from(activeGradesSet).sort((a, b) => a - b);

  const periodsOptions = ex.periods
    .map((p) => `<option value="${p.id}" ${p.id === step4PeriodFilter ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
    .join('');

  const rows = ex.assignments
    .filter((a) => step4PeriodFilter === 'all' || a.periodId === step4PeriodFilter)
    .sort((a, b) => a.seatNumber - b.seatNumber);

  const sampleSubjects = s.subjects.slice(0, 3);

  return `
    <section class="surface-card">
      <div class="section-head">
        <div>
          <h3 class="section-title">الخطوة 4: التوليد التلقائي لأرقام الجلوس والأرقام السرية (الكنترول)</h3>
          <div class="meta-line">حدد بداية نطاق أرقام الجلوس لكل صف (مثال: الرابع 4001، الخامس 5001، الثالث ثانوي 12001) وأعد الترقيم أو التشفير قبل الطباعة.</div>
        </div>
        <label style="display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-weight: 700;">
          <input id="ex-per-subject-chk" type="checkbox" ${ex.perSubjectSecret ? 'checked' : ''} />
          <span>رقم سري مستقل لكل مادة (للاختبارات النهائية)</span>
        </label>
      </div>

      <div class="desk-tile" style="gap:8px;">
        <div class="toolbar" style="gap:8px; flex-wrap:wrap;">
          <div class="meta-line" style="flex-wrap:wrap; gap:8px;">
            <strong>نطاقات بداية أرقام الجلوس:</strong>
            ${gradesList
              .map(
                (g) => `<span>${escapeHtml(getDefaultGradeLabel(g))}: <strong class="tabular-nums">${ex.seatRangeStarts[g] || g * 1000 + 1}</strong></span>`
              )
              .join('<span class="meta-sep">·</span>')}
          </div>
          <button type="button" class="btn btn-sm" id="ex-edit-seat-ranges-btn">ضبط نطاقات أرقام الجلوس</button>
        </div>
      </div>

      <div class="toolbar">
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm btn-primary" id="ex-regen-seats-btn">توليد / إعادة ترقيم الجلوس</button>
          <button type="button" class="btn btn-sm" id="ex-regen-secrets-btn" ${!isChief ? 'disabled' : ''}>توليد أرقام سرية عشوائية</button>
          <button type="button" class="btn btn-sm btn-success" id="ex-regen-both-btn" ${!isChief ? 'disabled' : ''}>توليد الجلوس + السري معاً</button>
        </div>
        <div class="toolbar-group">
          <select id="ex-step4-period" class="ctrl" aria-label="تصفية جدول الأرقام حسب الفترة">
            <option value="all" ${step4PeriodFilter === 'all' ? 'selected' : ''}>كل الفترات (${ex.assignments.length})</option>
            ${periodsOptions}
          </select>
        </div>
      </div>

      ${
        isChief
          ? `<div class="notice-banner notice-success" style="padding: 6px 10px; font-size: 0.78rem;">صلاحية رئيس الكنترول نشطة (${escapeHtml(s.currentRole === 'principal' ? 'المدير العام' : 'المشرف الأكاديمي')}): جدول الأرقام السرية مفتوح للمراجعة والاعتماد.</div>`
          : `<div class="notice-banner notice-danger" id="ex-secret-lock-banner" style="padding: 6px 10px; font-size: 0.78rem;">جدول الأرقام السرية محمي بصلاحية "رئيس الكنترول" فقط.</div>`
      }

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>رقم الجلوس</th>
              <th>الاسم (محمي في التصحيح)</th>
              <th>الصف</th>
              <th>اللجنة والمقعد</th>
              <th>الرقم السري الموحد</th>
              ${ex.perSubjectSecret ? sampleSubjects.map((sub) => `<th>سري: ${escapeHtml(sub.name)}</th>`).join('') : ''}
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (r) => `
                  <tr>
                    <td class="tabular-nums"><strong>${isChief ? r.seatNumber : '••••'}</strong></td>
                    <td>${isChief ? `<strong>${escapeHtml(r.studentName)}</strong>` : '<span class="status-danger">مخفي (صلاحية رئيس الكنترول)</span>'}</td>
                    <td>${escapeHtml(getDefaultGradeLabel(r.gradeNum))}</td>
                    <td class="tabular-nums">لجنة ${r.committeeNumber} · مقعد ${r.deskIndex}</td>
                    <td class="tabular-nums"><strong>${isChief ? `#${escapeHtml(r.secretCode)}` : '••••'}</strong></td>
                    ${
                      ex.perSubjectSecret
                        ? sampleSubjects
                            .map((sub) => `<td class="tabular-nums">${isChief ? escapeHtml(r.subjectSecrets?.[sub.key] || r.secretCode) : '••••'}</td>`)
                            .join('')
                        : ''
                    }
                  </tr>
                `
                    )
                    .join('')
                : `<tr><td colspan="6" style="text-align: center; padding: 18px;">لا توجد بيانات توزيع بعد؛ نفّذ الخطوة 3 أولاً.</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <div style="display: flex; justify-content: flex-end;">
        <button type="button" class="btn btn-primary" id="ex-next-step5">التالي: المخرجات التلقائية والطباعة</button>
      </div>
    </section>
  `;
}

function renderStep5Outputs(isChief: boolean): string {
  const s = store.state;
  const ex = s.examControl;
  const lh = s.letterhead;

  const commFilterOptions = ex.committees
    .map((c) => {
      const p = ex.periods.find((x) => x.id === c.periodId);
      return `<option value="${c.periodId}::${c.committeeNumber}" ${
        selectedOutputCommittee === `${c.periodId}::${c.committeeNumber}` ? 'selected' : ''
      }>لجنة (${c.committeeNumber}) · ${escapeHtml(c.roomName)} (${escapeHtml(p?.shiftLabel || '')})</option>`;
    })
    .join('');

  const filteredComms =
    selectedOutputCommittee === 'all'
      ? ex.committees
      : ex.committees.filter((c) => `${c.periodId}::${c.committeeNumber}` === selectedOutputCommittee);

  let paperHtml = '';

  if (ex.committees.length === 0) {
    paperHtml = `<div class="notice-banner notice-warning">لم يتم اعتماد أي توزيع لجان بعد؛ ارجع للخطوة 3 لتشغيل التوزيع المتساوي أولاً.</div>`;
  } else if (activeOutputKind === 'call_sheet') {
    paperHtml = filteredComms
      .map((c) => {
        const p = ex.periods.find((x) => x.id === c.periodId);
        const members = ex.assignments
          .filter((a) => a.committeeNumber === c.committeeNumber && a.periodId === c.periodId)
          .sort((a, b) => a.gradeNum - b.gradeNum || a.seatNumber - b.seatNumber);
        return `
          <div class="paper-frame" style="margin-bottom: 18px;">
            <div style="display: flex; justify-content: space-between; font-size: 0.78rem; border-bottom: 2px solid #0f172a; padding-bottom: 8px;">
              <div><div>${escapeHtml(lh.right1)}</div><div>${escapeHtml(lh.right2)}</div></div>
              <div style="text-align: center;"><strong>${escapeHtml(lh.school)}</strong><div>كشف مناداة لجنة اختبار</div></div>
              <div style="text-align: left;"><div>${escapeHtml(lh.left)}</div><div>${escapeHtml(p?.name || '')}</div></div>
            </div>
            <div class="meta-line" style="justify-content: center; margin-top: 10px; color: #0f172a; font-weight: 700;">
              <span>لجنة رقم (${c.committeeNumber})</span><span class="meta-sep">·</span>
              <span>${escapeHtml(c.roomName)}</span><span class="meta-sep">·</span>
              <span>${escapeHtml(c.buildingName)} (${escapeHtml(c.floor)})</span><span class="meta-sep">·</span>
              <span class="tabular-nums">${escapeHtml(p?.startTime || '')} – ${escapeHtml(p?.endTime || '')}</span>
            </div>
            <table class="paper-table">
              <thead>
                <tr>
                  <th>م</th>
                  <th>رقم المقعد</th>
                  <th>رقم الجلوس</th>
                  <th>اسم الطالب</th>
                  <th>الصف والشعبة</th>
                  <th>توقيع الحضور</th>
                </tr>
              </thead>
              <tbody>
                ${members
                  .map(
                    (m, idx) => `
                  <tr>
                    <td class="tabular-nums">${idx + 1}</td>
                    <td class="tabular-nums">${m.deskIndex}</td>
                    <td class="tabular-nums"><strong>${m.seatNumber}</strong></td>
                    <td style="text-align: right;"><strong>${escapeHtml(m.studentName)}</strong></td>
                    <td>${escapeHtml(getDefaultGradeLabel(m.gradeNum))} (${escapeHtml(m.gradeCode)})</td>
                    <td></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
            <div style="display: flex; justify-content: space-between; font-size: 0.78rem; margin-top: 18px;">
              <span>رئيس اللجنة والملاحظ: ....................</span>
              <span>رئيس الكنترول: ....................</span>
              <span>مدير المدرسة: ....................</span>
            </div>
          </div>
        `;
      })
      .join('');
  } else if (activeOutputKind === 'stickers') {
    const members = ex.assignments
      .filter((a) => selectedOutputCommittee === 'all' || `${a.periodId}::${a.committeeNumber}` === selectedOutputCommittee)
      .sort((a, b) => a.committeeNumber - b.committeeNumber || a.deskIndex - b.deskIndex);
    paperHtml = `
      <div class="paper-frame landscape">
        <div style="text-align: center; font-weight: 700; margin-bottom: 12px; border-bottom: 1px solid #cbd5e1; padding-bottom: 8px;">
          ملصقات طاولات ومقاعد الطلاب (Stickers) — جاهزة للقص واللصق
        </div>
        <div class="sticker-grid">
          ${members
            .map(
              (m) => `
            <div class="sticker-card">
              <div style="display: flex; justify-content: space-between; font-size: 0.72rem; color: #475569; font-weight: 700;">
                <span>لجنة (${m.committeeNumber})</span>
                <span class="tabular-nums">مقعد #${m.deskIndex}</span>
              </div>
              <div style="font-size: 0.92rem; font-weight: 700; color: #0f172a;">${escapeHtml(m.studentName)}</div>
              <div style="font-size: 0.76rem; color: #334155;">${escapeHtml(getDefaultGradeLabel(m.gradeNum))} · ${escapeHtml(m.gradeCode)}</div>
              <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px dashed #94a3b8; padding-top: 4px; margin-top: 2px;">
                <span style="font-size: 0.72rem;">${escapeHtml(m.buildingName)}</span>
                <strong class="tabular-nums" style="font-size: 0.95rem;">جلوس: ${m.seatNumber}</strong>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  } else if (activeOutputKind === 'secrets_sheet') {
    if (!isChief) {
      paperHtml = `
        <div class="notice-banner notice-danger">
          ممنوع الوصول: كشف الأرقام السرية (سري للغاية) محصور بصلاحية "رئيس الكنترول" أو "مدير المدرسة" فقط.
        </div>
      `;
    } else {
      const members = ex.assignments
        .filter((a) => selectedOutputCommittee === 'all' || `${a.periodId}::${a.committeeNumber}` === selectedOutputCommittee)
        .sort((a, b) => a.seatNumber - b.seatNumber);
      const subCols = s.subjects.slice(0, 3);
      paperHtml = `
        <div class="paper-frame">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #991b1b; padding-bottom: 8px; color: #991b1b;">
            <strong>سري للغاية — خاص برئيس الكنترول فقط</strong>
            <span>${escapeHtml(lh.school)}</span>
          </div>
          <table class="paper-table">
            <thead>
              <tr>
                <th>اللجنة</th>
                <th>رقم الجلوس</th>
                <th>اسم الطالب</th>
                <th>الصف</th>
                <th>الرقم السري الأساسي</th>
                ${ex.perSubjectSecret ? subCols.map((sub) => `<th>${escapeHtml(sub.name)}</th>`).join('') : ''}
              </tr>
            </thead>
            <tbody>
              ${members
                .map(
                  (m) => `
                <tr>
                  <td class="tabular-nums">${m.committeeNumber}</td>
                  <td class="tabular-nums"><strong>${m.seatNumber}</strong></td>
                  <td style="text-align: right;">${escapeHtml(m.studentName)}</td>
                  <td>${escapeHtml(getDefaultGradeLabel(m.gradeNum))}</td>
                  <td class="tabular-nums"><strong>#${escapeHtml(m.secretCode)}</strong></td>
                  ${
                    ex.perSubjectSecret
                      ? subCols.map((sub) => `<td class="tabular-nums">${escapeHtml(m.subjectSecrets?.[sub.key] || m.secretCode)}</td>`).join('')
                      : ''
                  }
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }
  } else {
    const guideRows = buildGeneralCommitteeGuideRows(ex.committees, ex.periods);
    paperHtml = `
      <div class="paper-frame landscape">
        <div style="display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 8px;">
          <div><strong>${escapeHtml(lh.school)}</strong><div>دليل اللجان العام (لوحة الإعلانات بساحة المدرسة)</div></div>
          <div style="text-align: left;"><div>${escapeHtml(lh.left)}</div><div>${escapeHtml(ex.examTitle)}</div></div>
        </div>
        <table class="paper-table">
          <thead>
            <tr>
              <th>رقم اللجنة</th>
              <th>القاعة والمبنى</th>
              <th>الفترة الامتحانية</th>
              <th>الصفوف المدمجة</th>
              <th>نطاق أرقام الجلوس (من ← إلى)</th>
              <th>العدد</th>
            </tr>
          </thead>
          <tbody>
            ${guideRows
              .map(
                (r) => `
              <tr>
                <td class="tabular-nums"><strong>لجنة ${r.committeeNumber}</strong></td>
                <td>${escapeHtml(r.roomName)} · ${escapeHtml(r.buildingName)} (${escapeHtml(r.floor)})</td>
                <td>${escapeHtml(r.periodName)}</td>
                <td>${escapeHtml(r.gradesSummary)}</td>
                <td class="tabular-nums" style="text-align: right;"><strong>${escapeHtml(r.seatRangeText)}</strong></td>
                <td class="tabular-nums" style="white-space: nowrap;">${r.assignedCount} / ${r.examCapacity}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  return `
    <section class="surface-card">
      <div class="section-head" style="flex-wrap: wrap; gap: 8px;">
        <div>
          <h3 class="section-title">الخطوة 5: المخرجات التلقائية للطباعة</h3>
          <div class="meta-line">اختر المخرج الرسمي واللجنة ثم اطبع أو حمّل ملف PDF مباشرة.</div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="ex-pdf-output-btn">${icon('import', 14)}<span>تحميل PDF</span></button>
          <button type="button" class="btn btn-sm btn-primary" id="ex-print-output-btn">${icon('print', 14)}<span>طباعة</span></button>
        </div>
      </div>

      <div class="toolbar" style="align-items: flex-end;">
        <div class="toolbar-group" style="flex-wrap: wrap;">
          <div class="form-field" style="min-width: 240px;">
            <label for="ex-out-select">نوع المخرج الرسمي للطباعة</label>
            <select id="ex-out-select" class="ctrl" aria-label="أنواع مخرجات اللجان">
              <option value="call_sheet" ${activeOutputKind === 'call_sheet' ? 'selected' : ''}>كشف المناداة لكل لجنة</option>
              <option value="stickers" ${activeOutputKind === 'stickers' ? 'selected' : ''}>ملصقات المقاعد (Stickers)</option>
              <option value="secrets_sheet" ${activeOutputKind === 'secrets_sheet' ? 'selected' : ''}>كشف الأرقام السرية (سري للغاية)</option>
              <option value="general_guide" ${activeOutputKind === 'general_guide' ? 'selected' : ''}>دليل اللجان العام</option>
            </select>
          </div>

          ${
            activeOutputKind !== 'general_guide'
              ? `<div class="form-field" style="min-width: 220px;">
                  <label for="ex-out-comm-filter">اللجنة</label>
                  <select id="ex-out-comm-filter" class="ctrl" aria-label="اختيار اللجنة للطباعة">
                    <option value="all" ${selectedOutputCommittee === 'all' ? 'selected' : ''}>جميع اللجان المعتمدة (${ex.committees.length})</option>
                    ${commFilterOptions}
                  </select>
                </div>`
              : ''
          }
        </div>
      </div>

      <div id="ex-printable-area">${paperHtml}</div>
    </section>
  `;
}

function wireExamCommonEvents(onRefreshParent: () => void) {
  document.querySelectorAll<HTMLButtonElement>('[data-ex-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeWizardStep = Number(btn.dataset.exStep) as ExamWizardStep;
      onRefreshParent();
    });
  });

  document.getElementById('ex-sync-classes-btn')?.addEventListener('click', () => {
    const count = store.syncExamRoomsFromClasses();
    showToast(`تم استيراد ومزامنة ${count} قاعة اختبار من هيكل الفصول (1–12)`);
  });
}

function wireStep1Events(onRefreshParent: () => void) {
  const bldSelect = document.getElementById('ex-bld-select') as HTMLSelectElement | null;
  const bldToggleBtn = document.getElementById('ex-bld-toggle-btn') as HTMLButtonElement | null;
  const syncBldBtn = () => {
    if (!bldSelect || !bldToggleBtn) return;
    const b = store.state.examControl.buildings.find((x) => x.id === bldSelect.value);
    if (!b) return;
    bldToggleBtn.classList.toggle('btn-warning', b.enabled);
    bldToggleBtn.classList.toggle('btn-success', !b.enabled);
    const span = bldToggleBtn.querySelector('span');
    if (span) span.textContent = b.enabled ? 'استبعاد المبنى المحدد' : 'تفعيل المبنى المحدد';
  };
  bldSelect?.addEventListener('change', () => {
    selectedStep1BuildingId = bldSelect.value;
    syncBldBtn();
  });
  bldToggleBtn?.addEventListener('click', () => {
    if (!bldSelect?.value) return;
    selectedStep1BuildingId = bldSelect.value;
    const b = store.state.examControl.buildings.find((x) => x.id === bldSelect.value);
    if (!b) return;
    const next = !b.enabled;
    store.toggleExamBuilding(b.id, next);
    showToast(next ? 'تم تفعيل المبنى وقاعاته للجان' : 'تم استبعاد المبنى وقاعاته من اللجان');
  });

  document.querySelectorAll<HTMLInputElement>('[data-rm-enable]').forEach((chk) => {
    chk.addEventListener('change', () => {
      store.updateExamRoom(chk.dataset.rmEnable!, { enabled: chk.checked });
    });
  });

  document.querySelectorAll<HTMLSelectElement>('[data-rm-bld]').forEach((sel) => {
    sel.addEventListener('change', () => {
      store.updateExamRoom(sel.dataset.rmBld!, { buildingId: sel.value });
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-rm-floor]').forEach((inp) => {
    inp.addEventListener('change', () => {
      store.updateExamRoom(inp.dataset.rmFloor!, { floor: inp.value.trim() || 'الدور الأرضي' });
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-rm-cap]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const res = store.updateExamRoom(inp.dataset.rmCap!, { examCapacity: Number(inp.value) });
      if (!res.ok) showToast(res.error || 'سعة غير صالحة');
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-rm-cols]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const res = store.updateExamRoom(inp.dataset.rmCols!, { columnsCount: Number(inp.value) });
      if (!res.ok) showToast(res.error || 'عدد أعمدة غير صالح');
    });
  });

  document.getElementById('ex-add-bld-btn')?.addEventListener('click', () => {
    openModal(
      'إضافة مبنى اختبارات جديد',
      `
        <div class="form-field">
          <label for="ex-new-bld-name">اسم المبنى</label>
          <input id="ex-new-bld-name" type="text" class="ctrl" placeholder="مثال: المبنى د - الملحق التعليمي" />
        </div>
        <div class="form-field">
          <label for="ex-new-bld-scope">نطاق المبنى</label>
          <select id="ex-new-bld-scope" class="ctrl">
            <option value="boys">فرع البنين</option>
            <option value="girls">فرع البنات</option>
            <option value="mixed">مشترك / متعدد المراحل</option>
          </select>
        </div>
        <button type="button" class="btn btn-primary" id="ex-save-bld-btn">حفظ المبنى</button>
      `
    );
    document.getElementById('ex-save-bld-btn')?.addEventListener('click', () => {
      const name = (document.getElementById('ex-new-bld-name') as HTMLInputElement).value;
      const scope = (document.getElementById('ex-new-bld-scope') as HTMLSelectElement).value as 'boys' | 'girls' | 'mixed';
      const res = store.addExamBuilding(name, scope);
      if (!res.ok) {
        showToast(res.error || 'تعذر إضافة المبنى');
        return;
      }
      closeModal();
      showToast(`تمت إضافة "${res.created?.name}"`);
    });
  });

  document.getElementById('ex-add-room-btn')?.addEventListener('click', () => {
    const blds = store.state.examControl.buildings;
    openModal(
      'إضافة قاعة اختبار مستقلة',
      `
        <div class="form-grid">
          <div class="form-field">
            <label for="ex-nr-name">اسم القاعة</label>
            <input id="ex-nr-name" type="text" class="ctrl" placeholder="مثال: قاعة المكتبة الكبرى" />
          </div>
          <div class="form-field">
            <label for="ex-nr-bld">المبنى</label>
            <select id="ex-nr-bld" class="ctrl">
              ${blds.map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="ex-nr-floor">الطابق</label>
            <input id="ex-nr-floor" type="text" class="ctrl" value="الدور الأرضي" />
          </div>
          <div class="form-field">
            <label for="ex-nr-cap">السعة الامتحانية (التباعد)</label>
            <input id="ex-nr-cap" type="number" class="ctrl tabular-nums" value="24" min="4" max="60" />
          </div>
        </div>
        <button type="button" class="btn btn-primary" id="ex-save-nr-btn">إضافة القاعة</button>
      `
    );
    document.getElementById('ex-save-nr-btn')?.addEventListener('click', () => {
      const res = store.addExamRoom({
        name: (document.getElementById('ex-nr-name') as HTMLInputElement).value,
        buildingId: (document.getElementById('ex-nr-bld') as HTMLSelectElement).value,
        floor: (document.getElementById('ex-nr-floor') as HTMLInputElement).value,
        regularCapacity: 35,
        examCapacity: Number((document.getElementById('ex-nr-cap') as HTMLInputElement).value),
        columnsCount: 3,
      });
      if (!res.ok) {
        showToast(res.error || 'تعذر إضافة القاعة');
        return;
      }
      closeModal();
      showToast('تمت إضافة قاعة الاختبار وتفعيلها');
    });
  });

  document.getElementById('ex-next-step2')?.addEventListener('click', () => {
    activeWizardStep = 2;
    onRefreshParent();
  });
}

function wireStep2Events(onRefreshParent: () => void) {
  document.querySelectorAll<HTMLButtonElement>('[data-goto-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedStep3PeriodId = btn.dataset.gotoPeriod!;
      activeWizardStep = 3;
      onRefreshParent();
    });
  });

  document.getElementById('ex-add-period-btn')?.addEventListener('click', () => {
    openModal(
      'إضافة فترة امتحانية جديدة',
      `
        <div class="form-grid">
          <div class="form-field">
            <label for="ex-np-name">اسم الفترة</label>
            <input id="ex-np-name" type="text" class="ctrl" placeholder="مثال: الفترة الثالثة (ظهري)" />
          </div>
          <div class="form-field">
            <label for="ex-np-shift">التصنيف</label>
            <input id="ex-np-shift" type="text" class="ctrl" value="فترة مسائية" />
          </div>
          <div class="form-field">
            <label for="ex-np-start">من الساعة</label>
            <input id="ex-np-start" type="time" class="ctrl tabular-nums" value="13:00" />
          </div>
          <div class="form-field">
            <label for="ex-np-end">إلى الساعة</label>
            <input id="ex-np-end" type="time" class="ctrl tabular-nums" value="15:00" />
          </div>
        </div>
        <button type="button" class="btn btn-primary" id="ex-save-np-btn">حفظ الفترة الامتحانية</button>
      `
    );
    document.getElementById('ex-save-np-btn')?.addEventListener('click', () => {
      const res = store.addExamPeriod({
        name: (document.getElementById('ex-np-name') as HTMLInputElement).value,
        shiftLabel: (document.getElementById('ex-np-shift') as HTMLInputElement).value,
        startTime: (document.getElementById('ex-np-start') as HTMLInputElement).value,
        endTime: (document.getElementById('ex-np-end') as HTMLInputElement).value,
        examDate: new Date().toISOString().slice(0, 10),
      });
      if (!res.ok) {
        showToast(res.error || 'تعذر حفظ الفترة');
        return;
      }
      if (res.created) selectedStep3PeriodId = res.created.id;
      closeModal();
      showToast(`تمت إضافة "${res.created?.name}"`);
    });
  });

  document.getElementById('ex-next-step3')?.addEventListener('click', () => {
    activeWizardStep = 3;
    onRefreshParent();
  });
}

function wireStep3Events(onRefreshParent: () => void) {
  const ex = store.state.examControl;
  const activeGroup = ex.groups.find((g) => g.id === selectedGroupId);

  document.getElementById('ex-step3-period')?.addEventListener('change', (e) => {
    selectedStep3PeriodId = (e.target as HTMLSelectElement).value;
    selectedGroupId = '';
    onRefreshParent();
  });

  document.getElementById('ex-step3-group')?.addEventListener('change', (e) => {
    selectedGroupId = (e.target as HTMLSelectElement).value;
    onRefreshParent();
  });

  document.getElementById('ex-edit-group-modal-btn')?.addEventListener('click', () => {
    if (!activeGroup) return;
    const period = ex.periods.find((p) => p.id === activeGroup.periodId) || ex.periods[0];
    const availableGrades = Array.from(new Set(store.state.students.map((st) => st.gradeNum))).sort((a, b) => a - b);
    const gradeCounts = new Map<number, number>();
    for (const st of store.state.students) {
      if (st.status === 'منقول' || st.status === 'مستبعد') continue;
      gradeCounts.set(st.gradeNum, (gradeCounts.get(st.gradeNum) || 0) + 1);
    }
    const candidateRooms = ex.rooms.filter((r) => r.enabled);
    const dialog = openModal(
      `تعديل إعدادات مجموعة التوزيع: ${activeGroup.name}`,
      `
        <div class="gm-form-stack">
          <div class="form-grid">
            <div class="form-field">
              <label for="ex-grp-name">اسم مجموعة التوزيع</label>
              <input id="ex-grp-name" type="text" class="ctrl" value="${escapeHtml(activeGroup.name)}" />
            </div>
            <div class="form-field">
              <label for="ex-grp-sort">آلية سحب وفرز الطلاب</label>
              <select id="ex-grp-sort" class="ctrl">
                <option value="alpha" ${activeGroup.sortMode === 'alpha' ? 'selected' : ''}>حسب الاسم أبجدياً</option>
                <option value="seat_asc" ${activeGroup.sortMode === 'seat_asc' ? 'selected' : ''}>حسب رقم الجلوس (تصاعدياً)</option>
                <option value="random" ${activeGroup.sortMode === 'random' ? 'selected' : ''}>عشوائياً (لمزيد من التمويه)</option>
              </select>
            </div>
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="ex-grp-gender">نطاق النوع (بنين / بنات)</label>
              <select id="ex-grp-gender" class="ctrl">
                <option value="all" ${activeGroup.genderMode === 'all' ? 'selected' : ''}>الجميع (دمج البنين والبنات / حسب الصف)</option>
                <option value="boys" ${activeGroup.genderMode === 'boys' ? 'selected' : ''}>طلاب البنين فقط</option>
                <option value="girls" ${activeGroup.genderMode === 'girls' ? 'selected' : ''}>طالبات البنات فقط</option>
              </select>
            </div>
            <label style="display:flex; align-items:flex-end; gap:8px; padding-bottom:8px; cursor:pointer; font-size:0.85rem;">
              <input id="ex-grp-merge-sec" type="checkbox" ${activeGroup.mergeSections ? 'checked' : ''} />
              <span>دمج الشعب (أ، ب، ...) أثناء الفرز الأبجدي</span>
            </label>
          </div>
          <div>
            <div class="meta-line" style="margin-bottom:6px;"><strong>الصفوف المشاركة في الدمج:</strong></div>
            <div class="toolbar-group" style="flex-wrap:wrap;">
              ${availableGrades
                .map((g) => {
                  const checked = activeGroup.gradeNums.includes(g);
                  const cnt = gradeCounts.get(g) || 0;
                  return `
                    <label style="display:inline-flex; align-items:center; gap:6px; padding:6px 10px; border-radius:var(--radius-sm); border:1px solid var(--border-hairline); background:var(--surface); cursor:pointer;">
                      <input type="checkbox" data-grp-grade="${g}" ${checked ? 'checked' : ''} />
                      <span>${escapeHtml(getDefaultGradeLabel(g))}</span>
                      <span class="meta-line tabular-nums">(${cnt})</span>
                    </label>
                  `;
                })
                .join('')}
            </div>
          </div>
          <div>
            <div class="meta-line" style="margin-bottom:6px;"><strong>القاعات المخصصة (${escapeHtml(period?.name || '')}):</strong></div>
            <div class="toolbar-group" style="flex-wrap:wrap; max-height:180px; overflow-y:auto;">
              ${candidateRooms
                .map((r) => {
                  const checked = activeGroup.roomIds.includes(r.id);
                  const conflict = checkSamePeriodRoomConflict(ex.groups, activeGroup.periodId, activeGroup.id, r.id);
                  return `
                    <label style="display:inline-flex; align-items:center; gap:6px; padding:6px 10px; border-radius:var(--radius-sm); border:1px solid ${conflict ? 'var(--warning)' : 'var(--border-hairline)'}; background:var(--surface); cursor:pointer;">
                      <input type="checkbox" data-grp-room="${r.id}" ${checked ? 'checked' : ''} />
                      <span>${escapeHtml(r.name)} (${r.examCapacity})</span>
                      ${conflict ? `<span class="status-warning" style="font-size:0.72rem;">مستخدمة</span>` : ''}
                    </label>
                  `;
                })
                .join('')}
            </div>
          </div>
          <div class="toolbar" style="justify-content:flex-end;">
            <button type="button" class="btn" id="ex-grp-cancel-btn">إلغاء</button>
            <button type="button" class="btn btn-primary" id="ex-grp-save-btn">حفظ إعدادات المجموعة</button>
          </div>
        </div>
      `,
      '680px'
    );
    if (!dialog) return;
    dialog.querySelector('#ex-grp-cancel-btn')?.addEventListener('click', closeModal);
    dialog.querySelector('#ex-grp-save-btn')?.addEventListener('click', () => {
      const name = (dialog.querySelector('#ex-grp-name') as HTMLInputElement).value.trim() || activeGroup.name;
      const sortMode = (dialog.querySelector('#ex-grp-sort') as HTMLSelectElement).value as ExamSortMode;
      const genderMode = (dialog.querySelector('#ex-grp-gender') as HTMLSelectElement).value as 'all' | 'boys' | 'girls';
      const mergeSections = (dialog.querySelector('#ex-grp-merge-sec') as HTMLInputElement).checked;
      const gradeNums = Array.from(dialog.querySelectorAll<HTMLInputElement>('[data-grp-grade]:checked')).map((c) => Number(c.dataset.grpGrade));
      const roomIds = Array.from(dialog.querySelectorAll<HTMLInputElement>('[data-grp-room]:checked')).map((c) => c.dataset.grpRoom!);
      store.saveExamDistributionGroup({
        ...activeGroup,
        name,
        sortMode,
        genderMode,
        mergeSections,
        gradeNums,
        roomIds,
      });
      closeModal();
      showToast('تم تحديث إعدادات مجموعة التوزيع');
      onRefreshParent();
    });
  });

  document.getElementById('ex-new-group-btn')?.addEventListener('click', () => {
    const newId = `GRP-${Date.now()}`;
    const period = ex.periods.find((p) => p.id === selectedStep3PeriodId) || ex.periods[0];
    const defaultRooms = ex.rooms.filter((r) => r.enabled).slice(0, 3).map((r) => r.id);
    const res = store.saveExamDistributionGroup({
      id: newId,
      name: `مجموعة دمج جديدة (${period?.shiftLabel || 'فترة'})`,
      periodId: period?.id || 'PER-1',
      gradeNums: [11, 12],
      roomIds: defaultRooms,
      sortMode: 'alpha',
      mergeSections: true,
      genderMode: 'all',
      excludeIsolated: true,
    });
    if (res.ok) {
      selectedGroupId = newId;
      showToast('تم إنشاء مجموعة توزيع جديدة');
    } else {
      showToast(res.error || 'تعذر إنشاء المجموعة');
    }
  });

  document.getElementById('ex-run-dist-btn')?.addEventListener('click', () => {
    if (!activeGroup) return;
    const res = store.runExamDistribution(activeGroup.id);
    if (!res.ok) {
      showToast(res.error || 'تعذر إتمام التوزيع');
      return;
    }
    const warn = res.unplacedCount > 0 ? ` (تنبيه: بقي ${res.unplacedCount} طالب بدون مقعد لامتلاء القاعات)` : '';
    showToast(`تم التوزيع المتساوي لـ ${res.placedCount} طالب بنمط الأعمدة المانع للغش${warn}`);
  });

  document.getElementById('ex-next-step4')?.addEventListener('click', () => {
    activeWizardStep = 4;
    onRefreshParent();
  });
}

function wireStep4Events(onRefreshParent: () => void) {
  document.getElementById('ex-edit-seat-ranges-btn')?.addEventListener('click', () => {
    const ex = store.state.examControl;
    const gradesList = Array.from(new Set(store.state.students.map((st) => st.gradeNum))).sort((a, b) => a - b);
    const dialog = openModal(
      'ضبط بداية نطاقات أرقام الجلوس لكل صف',
      `
        <div class="gm-form-stack">
          <div class="meta-line">حدد أول رقم جلوس لكل صف دراسي (مثال: الرابع 4001، الخامس 5001، الثالث ثانوي 12001).</div>
          <div class="form-grid" style="grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));">
            ${gradesList
              .map(
                (g) => `
              <div class="form-field">
                <label for="seat-rng-${g}">${escapeHtml(getDefaultGradeLabel(g))}</label>
                <input id="seat-rng-${g}" type="number" min="1" class="ctrl tabular-nums" data-seat-start-grade="${g}" value="${ex.seatRangeStarts[g] || g * 1000 + 1}" />
              </div>
            `
              )
              .join('')}
          </div>
          <div class="toolbar" style="justify-content:flex-end;">
            <button type="button" class="btn" id="ex-rng-cancel-btn">إلغاء</button>
            <button type="button" class="btn btn-primary" id="ex-rng-save-btn">حفظ النطاقات</button>
          </div>
        </div>
      `,
      '620px'
    );
    if (!dialog) return;
    dialog.querySelector('#ex-rng-cancel-btn')?.addEventListener('click', closeModal);
    dialog.querySelector('#ex-rng-save-btn')?.addEventListener('click', () => {
      const next: Record<number, number> = {};
      dialog.querySelectorAll<HTMLInputElement>('[data-seat-start-grade]').forEach((inp) => {
        const g = Number(inp.dataset.seatStartGrade);
        const val = Number(inp.value);
        if (Number.isFinite(val) && val >= 1) next[g] = Math.round(val);
      });
      store.updateSeatRangeStarts(next);
      closeModal();
      showToast('تم حفظ نطاقات بداية أرقام الجلوس');
      onRefreshParent();
    });
  });

  document.getElementById('ex-per-subject-chk')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    store.regenerateExamSeatsAndSecrets({
      perSubjectSecret: checked,
      regenerateSecrets: canAccessControlSecrets(store.state.currentRole),
    });
    showToast(checked ? 'تم تفعيل رقم سري مستقل لكل مادة' : 'تم اعتماد الرقم السري الموحد للطالب');
  });

  document.getElementById('ex-regen-seats-btn')?.addEventListener('click', () => {
    const res = store.regenerateExamSeatsAndSecrets({ regenerateSeats: true });
    showToast(`تم إعادة ترقيم أرقام الجلوس لـ ${res.totalUpdated} طالب حسب نطاق كل صف`);
  });

  document.getElementById('ex-regen-secrets-btn')?.addEventListener('click', () => {
    const res = store.regenerateExamSeatsAndSecrets({ regenerateSecrets: true });
    showToast(`تم توليد أرقام سرية عشوائية جديدة لـ ${res.totalUpdated} طالب`);
  });

  document.getElementById('ex-regen-both-btn')?.addEventListener('click', () => {
    const res = store.regenerateExamSeatsAndSecrets({ regenerateSeats: true, regenerateSecrets: true });
    showToast(`تم إعادة توليد أرقام الجلوس والأرقام السرية لـ ${res.totalUpdated} طالب`);
  });

  document.getElementById('ex-step4-period')?.addEventListener('change', (e) => {
    step4PeriodFilter = (e.target as HTMLSelectElement).value;
    onRefreshParent();
  });

  document.getElementById('ex-next-step5')?.addEventListener('click', () => {
    activeWizardStep = 5;
    onRefreshParent();
  });
}

function wireStep5Events(onRefreshParent: () => void) {
  document.getElementById('ex-out-select')?.addEventListener('change', (e) => {
    activeOutputKind = (e.target as HTMLSelectElement).value as ExamOutputKind;
    onRefreshParent();
  });

  document.getElementById('ex-out-comm-filter')?.addEventListener('change', (e) => {
    selectedOutputCommittee = (e.target as HTMLSelectElement).value;
    onRefreshParent();
  });

  const buildStep5Doc = () => {
    const area = document.getElementById('ex-printable-area');
    const outputTitles: Record<ExamOutputKind, string> = {
      call_sheet: 'كشف المناداة والتوقيع للجان الاختبارات',
      stickers: 'ملصقات أرقام الجلوس للجان',
      secrets_sheet: 'كشف الأرقام السرية (للكنتـرول فقط)',
      general_guide: 'الدليل العام لتوزيع اللجان والقاعات',
    };
    const orientation: 'portrait' | 'landscape' =
      activeOutputKind === 'general_guide' || activeOutputKind === 'secrets_sheet' ? 'landscape' : 'portrait';
    const bodyHtml = area
      ? `
        ${buildOfficialHeaderHtml({
          letterhead: store.state.letterhead,
          title: outputTitles[activeOutputKind],
          subtitle: selectedOutputCommittee === 'all' ? 'جميع اللجان المعتمدة' : `اللجنة: ${selectedOutputCommittee}`,
          refCode: `EXAM-${activeOutputKind.toUpperCase()}`,
        })}
        ${area.innerHTML}
      `
      : `<div style="padding:20px;text-align:center;">لا توجد بيانات معروضة للطباعة حالياً.</div>`;
    return { title: outputTitles[activeOutputKind], bodyHtml, orientation };
  };

  document.getElementById('ex-print-output-btn')?.addEventListener('click', () => {
    const { title, bodyHtml, orientation } = buildStep5Doc();
    const printed = printHtmlDocument({
      title,
      bodyHtml,
      paperSize: 'A4',
      orientation,
      marginMm: 8,
    });
    showToast(printed ? `تم تجهيز (${title}) وفتح نافذة الطباعة` : 'تعذر فتح نافذة الطباعة');
  });

  document.getElementById('ex-pdf-output-btn')?.addEventListener('click', async () => {
    const { title, bodyHtml, orientation } = buildStep5Doc();
    const ok = await downloadPdfDocument(`لجان_${activeOutputKind}.pdf`, {
      title,
      bodyHtml,
      paperSize: 'A4',
      orientation,
      marginMm: 8,
    });
    showToast(ok ? `تم تنزيل (${title}) بصيغة PDF` : 'تعذر إنشاء ملف PDF');
  });
}
