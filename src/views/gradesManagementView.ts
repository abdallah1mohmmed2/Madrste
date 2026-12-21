import {
  BOOK_CONDITION_LABELS,
  EXAM_PROGRESS_LABELS,
  EXAM_STATUS_LABELS,
  EXAM_TYPE_LABELS,
  QUESTION_TYPE_LABELS,
  buildExamPaperPrintHtml,
  computeExamPaperTotalMarks,
  computeGradeExamsProgressMatrix,
  computeGradeTeacherProgress,
  computeGradeTop10HonorRoll,
  getStudentAttendanceSummaryPct,
  sanitizeExternalUrl,
  type ExamProgressState,
} from '../core/academicExpansionLogic';
import { cloudAssets } from '../core/cloudAssets';
import { formatAssetSizeKb } from '../core/cloudAssetsLogic';
import { cloudSync } from '../core/cloudSync';
import {
  GradesConfigRepository,
  YEMENI_CURRICULUM_TEMPLATES,
  YEMENI_GRADING_PRESETS,
  buildGradeSubjectConfigId,
  computeTermBreakdownTotal,
  formatShiftLabel,
  formatStageLabel,
  formatTrackLabel,
  suggestTemplateKeyForGrade,
} from '../core/gradesConfigRepository';
import { icon } from '../core/icons';
import { escapeHtml, formatBranchLabel, getSchoolMonthHolidayDays } from '../core/logic';
import { printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type {
  AcademicBranch,
  ExamPaper,
  GradeAuditCommittee,
  GradeLevel,
  GradeStageKey,
  GradeSubjectConfig,
  GradeTrack,
  Section,
  SectionShift,
  StudentStatus,
} from '../core/types';

type DetailTab =
  | 'sections'
  | 'students'
  | 'subjects'
  | 'teachers'
  | 'examsProgress'
  | 'honorRoll'
  | 'examPapers';

let selectedGradeId: string | null = null;
let activeTab: DetailTab = 'sections';
let stageFilter: 'all' | GradeStageKey = 'all';
let mobileInDetail = false;
let searchQuery = '';

// Filters for the new read-only tabs
let studentSectionFilter = 'all';
let studentStatusFilter: 'all' | StudentStatus = 'all';
let honorPeriod: 'half_year' | 'end_year' = 'half_year';

function pickSelectedGrade(): GradeLevel | null {
  const all = GradesConfigRepository.getAllGradeLevels(store.state);
  if (!all.length) return null;
  if (selectedGradeId && all.some((g) => g.id === selectedGradeId)) {
    return all.find((g) => g.id === selectedGradeId) || null;
  }
  const firstActive = all.find((g) => g.isActive) || all[0];
  selectedGradeId = firstActive.id;
  return firstActive;
}

function progressTone(pct: number): string {
  if (pct >= 80) return 'var(--success)';
  if (pct >= 45) return 'var(--accent)';
  if (pct > 0) return 'var(--warning)';
  return 'var(--border-strong)';
}

function examStateClass(st: ExamProgressState): string {
  if (st === 'locked') return 'status-success';
  if (st === 'pending_approval') return 'status-info';
  if (st === 'in_progress') return 'status-warning';
  return 'meta-line';
}

function openGradeLevelModal(container: HTMLElement, editing?: GradeLevel): void {
  const all = GradesConfigRepository.getAllGradeLevels(store.state);
  const nextOptions = all
    .filter((g) => !editing || g.id !== editing.id)
    .map(
      (g) =>
        `<option value="${escapeHtml(g.id)}" ${editing?.nextGradeId === g.id ? 'selected' : ''}>${escapeHtml(g.name)} (${escapeHtml(formatTrackLabel(g.track))})</option>`
    )
    .join('');

  openModal(
    editing ? `تعديل الصف الدراسي: ${editing.name}` : 'إضافة صف دراسي جديد',
    `
      <form id="gm-grade-form" class="gm-form-stack">
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-g-name">اسم الصف الدراسي</label>
            <input id="gm-g-name" type="text" class="ctrl" required value="${escapeHtml(editing?.name || '')}" placeholder="مثال: الرابع الأساسي" />
          </div>
          <div class="form-field">
            <label for="gm-g-code">رمز الصف المختصر</label>
            <input id="gm-g-code" type="text" class="ctrl" required value="${escapeHtml(editing?.code || '')}" placeholder="مثال: 4/ب أو 2/ث-أدبي" />
          </div>
        </div>
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-g-stage">المرحلة التعليمية</label>
            <select id="gm-g-stage" class="ctrl">
              <option value="basic" ${editing?.stage !== 'secondary' ? 'selected' : ''}>المرحلة الأساسية</option>
              <option value="secondary" ${editing?.stage === 'secondary' ? 'selected' : ''}>المرحلة الثانوية</option>
            </select>
          </div>
          <div class="form-field">
            <label for="gm-g-track">المسار / التخصص</label>
            <select id="gm-g-track" class="ctrl">
              <option value="general" ${!editing || editing.track === 'general' ? 'selected' : ''}>عام</option>
              <option value="scientific" ${editing?.track === 'scientific' ? 'selected' : ''}>علمي</option>
              <option value="literary" ${editing?.track === 'literary' ? 'selected' : ''}>أدبي</option>
            </select>
          </div>
        </div>
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-g-num">المستوى الرقمي (1 – 12)</label>
            <input id="gm-g-num" type="number" min="1" max="12" class="ctrl" required value="${editing?.legacyGradeNum ?? 1}" />
          </div>
          <div class="form-field">
            <label for="gm-g-next">الترحيل السنوي التلقائي إلى</label>
            <select id="gm-g-next" class="ctrl">
              <option value="">نهاية المرحلة / تخرج</option>
              ${nextOptions}
            </select>
          </div>
        </div>
        <div class="form-field">
          <label for="gm-g-preset">نظام توزيع الدرجات الموحّد</label>
          <select id="gm-g-preset" class="ctrl">
            <option value="yemeni_50_50" ${!editing || editing.gradingPreset !== 'final_40_60' ? 'selected' : ''}>${escapeHtml(YEMENI_GRADING_PRESETS.yemeni_50_50.label)}</option>
            <option value="final_40_60" ${editing?.gradingPreset === 'final_40_60' ? 'selected' : ''}>${escapeHtml(YEMENI_GRADING_PRESETS.final_40_60.label)}</option>
          </select>
        </div>
        <label class="gm-check-row">
          <input id="gm-g-ministerial" type="checkbox" ${editing?.isMinisterial ? 'checked' : ''} />
          <span>صف شهادة وزارية (مثل التاسع الأساسي والثالث الثانوي — تُصدّر أعمال السنة لمكتب التربية)</span>
        </label>
        <label class="gm-check-row">
          <input id="gm-g-active" type="checkbox" ${!editing || editing.isActive ? 'checked' : ''} />
          <span>تفعيل هذا الصف ضمن الخطة الحالية والترحيل</span>
        </label>
        <div id="gm-g-error" class="notice-banner notice-danger" style="display:none;"></div>
        <div class="gm-modal-actions">
          <button type="submit" class="btn btn-primary">${editing ? 'حفظ التعديلات' : 'إضافة الصف'}</button>
          <button type="button" class="btn" id="gm-g-cancel">إلغاء</button>
        </div>
      </form>
    `,
    '580px'
  );

  document.getElementById('gm-g-cancel')?.addEventListener('click', closeModal);
  document.getElementById('gm-grade-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const res = store.saveGradeLevel(
      {
        name: (document.getElementById('gm-g-name') as HTMLInputElement).value,
        code: (document.getElementById('gm-g-code') as HTMLInputElement).value,
        stage: (document.getElementById('gm-g-stage') as HTMLSelectElement).value as GradeStageKey,
        track: (document.getElementById('gm-g-track') as HTMLSelectElement).value as GradeTrack,
        legacyGradeNum: Number((document.getElementById('gm-g-num') as HTMLInputElement).value),
        nextGradeId: (document.getElementById('gm-g-next') as HTMLSelectElement).value || null,
        isActive: (document.getElementById('gm-g-active') as HTMLInputElement).checked,
        isMinisterial: (document.getElementById('gm-g-ministerial') as HTMLInputElement).checked,
        gradingPreset: (document.getElementById('gm-g-preset') as HTMLSelectElement).value as 'yemeni_50_50' | 'final_40_60',
      },
      editing?.id
    );
    const errBox = document.getElementById('gm-g-error');
    if (!res.ok) {
      if (errBox) {
        errBox.textContent = res.error || 'تحقق من البيانات المدخلة.';
        errBox.style.display = 'block';
      }
      return;
    }
    if (res.grade) selectedGradeId = res.grade.id;
    closeModal();
    showToast(editing ? 'تم تحديث بيانات الصف الدراسي' : 'تمت إضافة الصف الدراسي الجديد');
    renderGradesManagementView(container);
  });
}

function openYemeniTemplateModal(container: HTMLElement, grade: GradeLevel): void {
  const suggestedKey = suggestTemplateKeyForGrade(grade);
  openModal(
    `تطبيق قالب المنهج اليمني الرسمي — ${grade.name}`,
    `
      <div class="gm-form-stack">
        <div class="notice-banner notice-info">
          <span>اختر خطة المواد الرسمية المعتمدة من وزارة التربية والتعليم لتفعيلها تلقائياً لهذا الصف مع فصل المواد الداخلة في المجموع وغير الداخلة.</span>
        </div>
        <div class="form-field">
          <label for="gm-tpl-select">القالب الرسمي المقترح</label>
          <select id="gm-tpl-select" class="ctrl">
            ${YEMENI_CURRICULUM_TEMPLATES.map(
              (t) => `<option value="${escapeHtml(t.key)}" ${t.key === suggestedKey ? 'selected' : ''}>${escapeHtml(t.label)} (${t.subjects.length} مواد)</option>`
            ).join('')}
          </select>
        </div>
        <div id="gm-tpl-preview" class="gm-empty-box" style="text-align:right;"></div>
        <div class="gm-modal-actions">
          <button type="button" class="btn btn-primary" id="gm-tpl-apply-btn">تطبيق القالب على الصف</button>
          <button type="button" class="btn" id="gm-tpl-cancel-btn">إلغاء</button>
        </div>
      </div>
    `,
    '600px'
  );

  const renderPreview = () => {
    const key = (document.getElementById('gm-tpl-select') as HTMLSelectElement)?.value || suggestedKey;
    const tpl = YEMENI_CURRICULUM_TEMPLATES.find((t) => t.key === key);
    const box = document.getElementById('gm-tpl-preview');
    if (!tpl || !box) return;
    box.innerHTML = `
      <div style="font-weight:800;margin-bottom:4px;">${escapeHtml(tpl.label)}</div>
      <div class="meta-line" style="margin-bottom:8px;"><span>${escapeHtml(tpl.description)}</span></div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${tpl.subjects
          .map(
            (sub) => `<span class="gm-status-inline ${sub.isCountedInTotal ? 'status-success' : 'meta-line'}">${escapeHtml(sub.name)} (${sub.maxScore}${sub.isCountedInTotal ? '' : ' · نشاط'})</span>`
          )
          .join('')}
      </div>
    `;
  };
  renderPreview();
  document.getElementById('gm-tpl-select')?.addEventListener('change', renderPreview);
  document.getElementById('gm-tpl-cancel-btn')?.addEventListener('click', closeModal);
  document.getElementById('gm-tpl-apply-btn')?.addEventListener('click', () => {
    const key = (document.getElementById('gm-tpl-select') as HTMLSelectElement).value;
    const res = store.applyYemeniCurriculumTemplate(grade.id, key);
    closeModal();
    if (res.ok) {
      showToast(`تم تطبيق قالب المنهج اليمني (${res.appliedCount} مادة) بنجاح`);
      renderGradesManagementView(container);
    } else {
      showToast(res.error || 'تعذر تطبيق القالب.');
    }
  });
}

function openSectionModal(container: HTMLElement, grade: GradeLevel, editing?: Section): void {
  const existing = GradesConfigRepository.getSectionsForGrade(store.state, grade.id, true);
  const arabicLetters = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];
  const suggestedName =
    editing?.name ||
    arabicLetters.find((l) => !existing.some((sec) => sec.name === l)) ||
    String(existing.length + 1);
  const suggestedCode = editing?.code || `${grade.code} - ${suggestedName}`;

  const teachers = store.state.staff.filter((m) => m.active);
  const teacherOptions = teachers
    .map(
      (t) =>
        `<option value="${escapeHtml(t.id)}" ${editing?.homeroomTeacherId === t.id ? 'selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.specialty)})</option>`
    )
    .join('');

  openModal(
    editing ? `تعديل الشعبة: ${editing.code}` : `إضافة شعبة جديدة — ${grade.name}`,
    `
      <form id="gm-sec-form" class="gm-form-stack">
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-s-name">اسم الشعبة (أ، ب، ج...)</label>
            <input id="gm-s-name" type="text" class="ctrl" required value="${escapeHtml(suggestedName)}" />
          </div>
          <div class="form-field">
            <label for="gm-s-code">الرمز الموحد للشعبة</label>
            <input id="gm-s-code" type="text" class="ctrl" required value="${escapeHtml(suggestedCode)}" />
          </div>
        </div>
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-s-shift">الفترة الدراسية</label>
            <select id="gm-s-shift" class="ctrl">
              <option value="morning" ${!editing || editing.shift === 'morning' ? 'selected' : ''}>الصباحية</option>
              <option value="evening" ${editing?.shift === 'evening' ? 'selected' : ''}>المسائية</option>
            </select>
          </div>
          <div class="form-field">
            <label for="gm-s-branch">الفرع / الجنس</label>
            <select id="gm-s-branch" class="ctrl">
              <option value="boys" ${!editing || editing.branch === 'boys' ? 'selected' : ''}>بنين</option>
              <option value="girls" ${editing?.branch === 'girls' ? 'selected' : ''}>بنات</option>
              <option value="both" ${editing?.branch === 'both' ? 'selected' : ''}>مختلط</option>
            </select>
          </div>
        </div>
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-s-room">القاعة / الغرفة الدراسية</label>
            <input id="gm-s-room" type="text" class="ctrl" value="${escapeHtml(editing?.roomHall || '')}" placeholder="مثال: مبنى البنين · قاعة 201" />
          </div>
          <div class="form-field">
            <label for="gm-s-cap">السعة الاستيعابية (طالب)</label>
            <input id="gm-s-cap" type="number" min="1" max="200" class="ctrl" required value="${editing?.capacity ?? 35}" />
          </div>
        </div>
        <div class="form-field">
          <label for="gm-s-teacher">رائد الصف</label>
          <select id="gm-s-teacher" class="ctrl">
            <option value="">غير محدد حالياً</option>
            ${teacherOptions}
          </select>
        </div>
        <label class="gm-check-row">
          <input id="gm-s-active" type="checkbox" ${!editing || editing.isActive ? 'checked' : ''} />
          <span>شعبة نشطة ومتاحة للرصد والتوزيع</span>
        </label>
        <div id="gm-s-error" class="notice-banner notice-danger" style="display:none;"></div>
        <div class="gm-modal-actions">
          <button type="submit" class="btn btn-primary">${editing ? 'حفظ التعديلات' : 'إضافة الشعبة'}</button>
          <button type="button" class="btn" id="gm-s-cancel">إلغاء</button>
        </div>
      </form>
    `,
    '560px'
  );

  const nameEl = document.getElementById('gm-s-name') as HTMLInputElement | null;
  const codeEl = document.getElementById('gm-s-code') as HTMLInputElement | null;
  if (!editing && nameEl && codeEl) {
    nameEl.addEventListener('input', () => {
      const clean = nameEl.value.trim();
      codeEl.value = clean ? `${grade.code} - ${clean}` : grade.code;
    });
  }

  document.getElementById('gm-s-cancel')?.addEventListener('click', closeModal);
  document.getElementById('gm-sec-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const res = store.saveSection(
      {
        gradeLevelId: grade.id,
        name: (document.getElementById('gm-s-name') as HTMLInputElement).value,
        code: (document.getElementById('gm-s-code') as HTMLInputElement).value,
        shift: (document.getElementById('gm-s-shift') as HTMLSelectElement).value as SectionShift,
        branch: (document.getElementById('gm-s-branch') as HTMLSelectElement).value as AcademicBranch,
        roomHall: (document.getElementById('gm-s-room') as HTMLInputElement).value,
        capacity: Number((document.getElementById('gm-s-cap') as HTMLInputElement).value),
        homeroomTeacherId: (document.getElementById('gm-s-teacher') as HTMLSelectElement).value || null,
        isActive: (document.getElementById('gm-s-active') as HTMLInputElement).checked,
      },
      editing?.id
    );
    const errBox = document.getElementById('gm-s-error');
    if (!res.ok) {
      if (errBox) {
        errBox.textContent = res.error || 'تعذر حفظ الشعبة.';
        errBox.style.display = 'block';
      }
      return;
    }
    closeModal();
    showToast(editing ? 'تم تحديث بيانات الشعبة وتعميمها على الشاشات' : 'تمت إضافة الشعبة الجديدة');
    renderGradesManagementView(container);
  });
}

function openNewMasterSubjectModal(container: HTMLElement, grade: GradeLevel): void {
  openModal(
    'إضافة مادة جديدة إلى الدليل الموحد',
    `
      <form id="gm-sub-form" class="gm-form-stack">
        <div class="form-field">
          <label for="gm-sub-name">اسم المادة الدراسية</label>
          <input id="gm-sub-name" type="text" class="ctrl" required placeholder="مثال: الأحياء، التاريخ، الجغرافيا، الحاسوب" />
        </div>
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-sub-hours">الحصص الأسبوعية الافتراضية</label>
            <input id="gm-sub-hours" type="number" min="1" max="20" class="ctrl" value="3" />
          </div>
          <label class="gm-check-row" style="align-self:end;padding-bottom:8px;">
            <input id="gm-sub-book" type="checkbox" checked />
            <span>لهذه المادة كتاب مدرسي مقرر</span>
          </label>
        </div>
        <label class="gm-check-row">
          <input id="gm-sub-attach" type="checkbox" checked />
          <span>ربط المادة مباشرة بالصف الحالي (${escapeHtml(grade.name)})</span>
        </label>
        <div id="gm-sub-error" class="notice-banner notice-danger" style="display:none;"></div>
        <div class="gm-modal-actions">
          <button type="submit" class="btn btn-primary">إضافة المادة</button>
          <button type="button" class="btn" id="gm-sub-cancel">إلغاء</button>
        </div>
      </form>
    `,
    '480px'
  );
  document.getElementById('gm-sub-cancel')?.addEventListener('click', closeModal);
  document.getElementById('gm-sub-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const attach = (document.getElementById('gm-sub-attach') as HTMLInputElement).checked;
    const res = store.saveMasterSubject({
      name: (document.getElementById('gm-sub-name') as HTMLInputElement).value,
      defaultWeeklyHours: Number((document.getElementById('gm-sub-hours') as HTMLInputElement).value),
      hasTextbook: (document.getElementById('gm-sub-book') as HTMLInputElement).checked,
      attachToGradeId: attach ? grade.id : undefined,
    });
    const errBox = document.getElementById('gm-sub-error');
    if (!res.ok) {
      if (errBox) {
        errBox.textContent = res.error || 'تعذر إضافة المادة.';
        errBox.style.display = 'block';
      }
      return;
    }
    closeModal();
    showToast('تمت إضافة المادة وتحديث خطة الصف');
    renderGradesManagementView(container);
  });
}

function openSubjectScoreModal(
  container: HTMLElement,
  grade: GradeLevel,
  subjectName: string,
  cfg: GradeSubjectConfig
): void {
  openModal(
    `توزيع درجات مادة: ${subjectName} — ${grade.name}`,
    `
      <form id="gm-cfg-form" class="gm-form-stack">
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-c-max">النهاية العظمى السنوية</label>
            <input id="gm-c-max" type="number" min="1" max="1000" class="ctrl" value="${cfg.maxScore}" />
          </div>
          <div class="form-field">
            <label for="gm-c-pass">درجة النجاح الصغرى</label>
            <input id="gm-c-pass" type="number" min="0" max="1000" class="ctrl" value="${cfg.minPassingScore}" />
          </div>
          <div class="form-field">
            <label for="gm-c-hrs">الحصص الأسبوعية</label>
            <input id="gm-c-hrs" type="number" min="0" max="30" class="ctrl" value="${cfg.weeklyHours}" />
          </div>
        </div>
        <div class="gm-breakdown-box">
          <div class="gm-breakdown-title">توزيع الفصل الأول</div>
          <div class="gm-form-grid">
            <div class="form-field">
              <label for="gm-c-t1cw">أعمال الفصل الأول</label>
              <input id="gm-c-t1cw" type="number" min="0" max="500" class="ctrl" value="${cfg.term1CourseworkMax}" />
            </div>
            <div class="form-field">
              <label for="gm-c-t1ex">اختبار الفصل الأول</label>
              <input id="gm-c-t1ex" type="number" min="0" max="500" class="ctrl" value="${cfg.term1ExamMax}" />
            </div>
          </div>
        </div>
        <div class="gm-breakdown-box">
          <div class="gm-breakdown-title">توزيع الفصل الثاني</div>
          <div class="gm-form-grid">
            <div class="form-field">
              <label for="gm-c-t2cw">أعمال الفصل الثاني</label>
              <input id="gm-c-t2cw" type="number" min="0" max="500" class="ctrl" value="${cfg.term2CourseworkMax}" />
            </div>
            <div class="form-field">
              <label for="gm-c-t2ex">اختبار الفصل الثاني</label>
              <input id="gm-c-t2ex" type="number" min="0" max="500" class="ctrl" value="${cfg.term2ExamMax}" />
            </div>
          </div>
        </div>
        <div class="meta-line" id="gm-c-sum-preview"></div>
        <label class="gm-check-row">
          <input id="gm-c-counted" type="checkbox" ${cfg.isCountedInTotal ? 'checked' : ''} />
          <span>مادة داخلة في المجموع الكلي والنسبة المئوية</span>
        </label>
        <div id="gm-c-error" class="notice-banner notice-danger" style="display:none;"></div>
        <div class="gm-modal-actions">
          <button type="submit" class="btn btn-primary">حفظ توزيع الدرجات</button>
          <button type="button" class="btn" id="gm-c-cancel">إلغاء</button>
        </div>
      </form>
    `,
    '580px'
  );

  const updatePreview = () => {
    const max = Number((document.getElementById('gm-c-max') as HTMLInputElement).value || 0);
    const t1 =
      Number((document.getElementById('gm-c-t1cw') as HTMLInputElement).value || 0) +
      Number((document.getElementById('gm-c-t1ex') as HTMLInputElement).value || 0);
    const t2 =
      Number((document.getElementById('gm-c-t2cw') as HTMLInputElement).value || 0) +
      Number((document.getElementById('gm-c-t2ex') as HTMLInputElement).value || 0);
    const sum = t1 + t2;
    const el = document.getElementById('gm-c-sum-preview');
    if (el) {
      el.innerHTML = `مجموع الفصلين: <strong class="tabular-nums ${sum === max ? 'status-success' : 'status-danger'}">${sum} / ${max}</strong> · الفصل الأول: ${t1} · الفصل الثاني: ${t2}`;
    }
  };
  ['gm-c-max', 'gm-c-t1cw', 'gm-c-t1ex', 'gm-c-t2cw', 'gm-c-t2ex'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', updatePreview);
  });
  updatePreview();

  document.getElementById('gm-c-cancel')?.addEventListener('click', closeModal);
  document.getElementById('gm-cfg-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const res = store.saveGradeSubjectConfig({
      ...cfg,
      maxScore: Number((document.getElementById('gm-c-max') as HTMLInputElement).value),
      minPassingScore: Number((document.getElementById('gm-c-pass') as HTMLInputElement).value),
      weeklyHours: Number((document.getElementById('gm-c-hrs') as HTMLInputElement).value),
      term1CourseworkMax: Number((document.getElementById('gm-c-t1cw') as HTMLInputElement).value),
      term1ExamMax: Number((document.getElementById('gm-c-t1ex') as HTMLInputElement).value),
      term2CourseworkMax: Number((document.getElementById('gm-c-t2cw') as HTMLInputElement).value),
      term2ExamMax: Number((document.getElementById('gm-c-t2ex') as HTMLInputElement).value),
      isCountedInTotal: (document.getElementById('gm-c-counted') as HTMLInputElement).checked,
    });
    const errBox = document.getElementById('gm-c-error');
    if (!res.ok) {
      if (errBox) {
        errBox.textContent = res.error || 'تعذر حفظ التوزيع.';
        errBox.style.display = 'block';
      }
      return;
    }
    closeModal();
    showToast('تم تحديث توزيع الدرجات وتعميمه تلقائياً على دفتر الرصد والتقارير');
    renderGradesManagementView(container);
  });
}

function openCommitteeModal(container: HTMLElement, grade: GradeLevel): void {
  const s = store.state;
  const current: GradeAuditCommittee = s.gradeAuditCommittees[grade.id] || {
    gradeLevelId: grade.id,
    chairName: '',
    reviewerIds: [],
    approvalStatus: 'draft',
    lastReviewedAt: null,
    notes: '',
  };
  const reviewerSet = new Set(current.reviewerIds);
  openModal(
    `لجنة التدقيق والمراجعة — ${grade.name}`,
    `
      <form id="gm-committee-form" class="gm-form-stack">
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="gm-com-chair">رئيس اللجنة</label>
            <input id="gm-com-chair" type="text" class="ctrl" value="${escapeHtml(current.chairName)}" placeholder="اسم رئيس اللجنة" />
          </div>
          <div class="form-field">
            <label for="gm-com-status">حالة اعتماد الخطة</label>
            <select id="gm-com-status" class="ctrl">
              <option value="draft" ${current.approvalStatus === 'draft' ? 'selected' : ''}>مسودة</option>
              <option value="reviewed" ${current.approvalStatus === 'reviewed' ? 'selected' : ''}>تمت المراجعة</option>
              <option value="approved" ${current.approvalStatus === 'approved' ? 'selected' : ''}>معتمد رسمياً</option>
            </select>
          </div>
        </div>
        <div class="form-field">
          <label>أعضاء اللجنة من الكادر</label>
          <div class="gm-reviewer-grid">
            ${s.staff
              .filter((m) => m.active)
              .map(
                (m) => `
                  <label class="gm-reviewer-chip">
                    <input type="checkbox" data-com-member="${escapeHtml(m.id)}" ${reviewerSet.has(m.id) ? 'checked' : ''} />
                    <span>${escapeHtml(m.name)}</span>
                  </label>
                `
              )
              .join('')}
          </div>
        </div>
        <div class="form-field">
          <label for="gm-com-notes">ملاحظات اللجنة</label>
          <textarea id="gm-com-notes" class="ctrl" rows="3">${escapeHtml(current.notes)}</textarea>
        </div>
        <div class="gm-modal-actions">
          <button type="submit" class="btn btn-primary">حفظ اللجنة</button>
          <button type="button" class="btn" id="gm-com-cancel">إلغاء</button>
        </div>
      </form>
    `,
    '560px'
  );
  document.getElementById('gm-com-cancel')?.addEventListener('click', closeModal);
  document.getElementById('gm-committee-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const reviewerIds = Array.from(
      document.querySelectorAll<HTMLInputElement>('[data-com-member]:checked')
    ).map((el) => el.dataset.comMember || '');
    store.saveGradeCommittee({
      gradeLevelId: grade.id,
      chairName: (document.getElementById('gm-com-chair') as HTMLInputElement).value.trim(),
      reviewerIds,
      approvalStatus: (document.getElementById('gm-com-status') as HTMLSelectElement)
        .value as GradeAuditCommittee['approvalStatus'],
      lastReviewedAt: new Date().toISOString().slice(0, 10),
      notes: (document.getElementById('gm-com-notes') as HTMLTextAreaElement).value.trim(),
    });
    closeModal();
    showToast('تم حفظ بيانات لجنة التدقيق والمراجعة');
    renderGradesManagementView(container);
  });
}

const requestedTeacherDocs = new Set<string>();
function fetchTeacherDocIfMissing(targetId: string, onLoaded: () => void): void {
  if (!cloudSync.snapshot.user || cloudAssets.getAsset('teacher_doc', targetId)) return;
  if (requestedTeacherDocs.has(targetId)) return;
  requestedTeacherDocs.add(targetId);
  void cloudAssets.fetchAssetFromCloud('teacher_doc', targetId).then((rec) => {
    if (rec) onLoaded();
  });
}

function openExamReviewModal(container: HTMLElement, paper: ExamPaper, grade: GradeLevel): void {
  const subjectName =
    store.state.subjectCatalog.find((s) => s.key === paper.subjectKey)?.name || paper.subjectKey;
  const totalMarks = computeExamPaperTotalMarks(paper);
  const attachHref = sanitizeExternalUrl(paper.attachmentUrl);
  const cloudDoc = cloudAssets.getAsset('teacher_doc', `exam__${paper.id}`);
  if (!cloudDoc) {
    fetchTeacherDocIfMissing(`exam__${paper.id}`, () => {
      openExamReviewModal(container, paper, grade);
    });
  }

  openModal(
    `مراجعة أسئلة الاختبار: ${paper.title}`,
    `
      <div class="gm-form-stack">
        <div class="meta-line">
          <span>المادة: <strong>${escapeHtml(subjectName)}</strong></span>
          <span class="meta-sep">·</span>
          <span>النوع: <strong>${escapeHtml(EXAM_TYPE_LABELS[paper.type])}</strong></span>
          <span class="meta-sep">·</span>
          <span>الزمن: <strong class="tabular-nums">${paper.durationMinutes} دقيقة</strong></span>
          <span class="meta-sep">·</span>
          <span>الدرجة: <strong class="tabular-nums">${paper.questions.length ? totalMarks : paper.maxScore} / ${paper.maxScore}</strong></span>
        </div>

        ${
          cloudDoc
            ? `<div class="notice-banner notice-success" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <span>مرفق سحابي: <strong>${escapeHtml(cloudDoc.fileName)}</strong> (${formatAssetSizeKb(cloudDoc.sizeBytes)})</span>
                <a href="${cloudDoc.dataUrl}" download="${escapeHtml(cloudDoc.fileName)}" class="btn btn-sm">تنزيل الملف</a>
              </div>`
            : paper.attachmentName || attachHref
              ? `<div class="notice-banner notice-info">
                  <span>مرفق: <strong>${escapeHtml(paper.attachmentName || 'ملف أسئلة خارجي')}</strong>
                    ${attachHref ? ` — <a href="${escapeHtml(attachHref)}" target="_blank" rel="noopener noreferrer">فتح الرابط</a>` : ''}
                  </span>
                </div>`
              : ''
        }

        <div class="gm-form-stack" style="max-height:260px;overflow-y:auto;">
          ${
            paper.questions.length
              ? paper.questions
                  .map(
                    (q, idx) => `
                  <div class="gm-question-card">
                    <div style="display:flex;justify-content:space-between;gap:10px;">
                      <strong>س${idx + 1}: ${escapeHtml(q.prompt)}</strong>
                      <span class="tabular-nums" style="white-space:nowrap;font-weight:700;">${q.marks} درجات</span>
                    </div>
                    <div class="meta-line">${escapeHtml(QUESTION_TYPE_LABELS[q.type])}${q.correctAnswer ? ` · الإجابة النموذجية: ${escapeHtml(q.correctAnswer)}` : ''}${q.blanksAnswers?.length ? ` · الفراغات: ${escapeHtml(q.blanksAnswers.join('، '))}` : ''}</div>
                    ${
                      q.options?.length
                        ? `<div class="meta-line">${q.options.map((o, i) => `(${['أ', 'ب', 'ج', 'د'][i] || i + 1}) ${escapeHtml(o)}`).join(' · ')}</div>`
                        : ''
                    }
                    ${
                      q.matchingPairs?.length
                        ? `<div class="meta-line">${q.matchingPairs.map((p) => `${escapeHtml(p.left)} ⇄ ${escapeHtml(p.right)}`).join(' · ')}</div>`
                        : ''
                    }
                  </div>
                `
                  )
                  .join('')
              : `<div class="gm-empty-box">لا توجد أسئلة نصية مضافة — تعتمد الورقة على المرفق الخارجي.</div>`
          }
        </div>

        <div class="form-field">
          <label for="gm-exam-note">ملاحظات المراجع / رئيس الكنترول</label>
          <textarea id="gm-exam-note" class="ctrl" rows="2" placeholder="سبب طلب التعديل أو توجيه للطباعة...">${escapeHtml(paper.reviewerNote || '')}</textarea>
        </div>

        <div class="gm-modal-actions" style="justify-content:space-between;">
          <button type="button" class="btn btn-sm" id="gm-exam-print-btn">${icon('print', 14)}<span>معاينة طباعة PDF</span></button>
          <div class="toolbar-group">
            <button type="button" class="btn btn-warning btn-sm" id="gm-exam-revise-btn">طلب تعديل</button>
            <button type="button" class="btn btn-success btn-sm" id="gm-exam-approve-btn">اعتماد للطباعة</button>
          </div>
        </div>
      </div>
    `,
    '680px'
  );

  document.getElementById('gm-exam-print-btn')?.addEventListener('click', () => {
    const printed = printHtmlDocument({
      title: paper.title,
      bodyHtml: buildExamPaperPrintHtml({
        paper,
        schoolName: store.state.letterhead.school,
        gradeName: grade.name,
        subjectName,
        academicYear: store.state.term,
      }),
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 12,
    });
    showToast(printed ? 'تم تجهيز ورقة الاختبار للطباعة PDF' : 'تعذر فتح نافذة الطباعة');
  });

  document.getElementById('gm-exam-approve-btn')?.addEventListener('click', () => {
    const note = (document.getElementById('gm-exam-note') as HTMLTextAreaElement)?.value || '';
    store.reviewExamPaper(paper.id, 'approved', note);
    closeModal();
    showToast('تم اعتماد ورقة الاختبار للطباعة');
    renderGradesManagementView(container);
  });

  document.getElementById('gm-exam-revise-btn')?.addEventListener('click', () => {
    const note = (document.getElementById('gm-exam-note') as HTMLTextAreaElement)?.value || '';
    store.reviewExamPaper(paper.id, 'revision_requested', note || 'يرجى مراجعة توزيع الدرجات وصياغة الأسئلة.');
    closeModal();
    showToast('تم إرسال ملاحظة التعديل إلى معلم المادة');
    renderGradesManagementView(container);
  });
}

function renderGradeListGroup(stage: GradeStageKey, grades: GradeLevel[], activeId: string | null): string {
  if (!grades.length) return '';
  return `
    <div class="gm-stage-group">
      <div class="gm-stage-heading">${escapeHtml(formatStageLabel(stage))}</div>
      <div class="gm-grade-items">
        ${grades
          .map((g, idx) => {
            const secs = GradesConfigRepository.getSectionsForGrade(store.state, g.id, true);
            const subs = GradesConfigRepository.getSubjectConfigsForGrade(store.state, g.id, true);
            const isSelected = g.id === activeId;
            return `
              <div class="gm-grade-item ${isSelected ? 'active' : ''} ${g.isActive ? '' : 'is-disabled'}" data-select-grade="${escapeHtml(g.id)}" role="button" tabindex="0">
                <div class="gm-grade-item-main">
                  <div class="gm-grade-item-title">
                    <strong>${escapeHtml(g.name)}</strong>
                    <span class="gm-mini-tag gm-track-${escapeHtml(g.track)}">${escapeHtml(formatTrackLabel(g.track))}</span>
                    ${g.isMinisterial ? `<span class="gm-mini-tag status-warning">وزارية</span>` : ''}
                  </div>
                  <div class="meta-line">
                    <span>${secs.length} شعب</span>
                    <span class="meta-sep">·</span>
                    <span>${subs.length} مواد</span>
                    ${!g.isActive ? `<span class="meta-sep">·</span><span class="status-warning">معطّل</span>` : ''}
                  </div>
                </div>
                <div class="gm-order-btns" data-no-select="1">
                  <button type="button" class="gm-icon-btn" data-move-grade="${escapeHtml(g.id)}" data-move-dir="up" aria-label="تحريك للأعلى" ${idx === 0 ? 'disabled' : ''}>↑</button>
                  <button type="button" class="gm-icon-btn" data-move-grade="${escapeHtml(g.id)}" data-move-dir="down" aria-label="تحريك للأسفل" ${idx === grades.length - 1 ? 'disabled' : ''}>↓</button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

/* =========================== TAB 1: SECTIONS =========================== */
function renderSectionsTab(grade: GradeLevel): string {
  const sections = GradesConfigRepository.getSectionsForGrade(store.state, grade.id, true);
  const staffById = new Map(store.state.staff.map((m) => [m.id, m]));
  const totalCap = sections.filter((sec) => sec.isActive).reduce((a, b) => a + b.capacity, 0);
  const totalEnrolled = sections.reduce(
    (a, sec) => a + store.state.students.filter((st) => st.grade === sec.code).length,
    0
  );

  return `
    <div class="gm-tab-toolbar">
      <div class="meta-line">
        <span>إجمالي الشعب: <strong class="tabular-nums">${sections.length}</strong></span>
        <span class="meta-sep">·</span>
        <span>المقيدون / السعة: <strong class="tabular-nums">${totalEnrolled} / ${totalCap}</strong></span>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="gm-add-section-btn">
        ${icon('plus', 14)}
        <span>إضافة شعبة</span>
      </button>
    </div>
    ${
      !sections.length
        ? `<div class="gm-empty-box">لا توجد شعب مضافة تحت (${escapeHtml(grade.name)}) بعد. اضغط «إضافة شعبة» للبدء.</div>`
        : `
          <div class="gm-section-grid">
            ${sections
              .map((sec) => {
                const enrolled = store.state.students.filter((st) => st.grade === sec.code).length;
                const pct = sec.capacity > 0 ? Math.min(100, Math.round((enrolled / sec.capacity) * 100)) : 0;
                const homeroom = sec.homeroomTeacherId ? staffById.get(sec.homeroomTeacherId) : null;
                return `
                  <article class="gm-section-card ${sec.isActive ? '' : 'is-disabled'}">
                    <div class="gm-section-head">
                      <div>
                        <strong class="gm-section-code">${escapeHtml(sec.code)}</strong>
                        <div class="meta-line">
                          <span>شعبة ${escapeHtml(sec.name)}</span>
                          <span class="meta-sep">·</span>
                          <span>${escapeHtml(formatShiftLabel(sec.shift))}</span>
                          <span class="meta-sep">·</span>
                          <span>${escapeHtml(formatBranchLabel(sec.branch))}</span>
                        </div>
                      </div>
                      <div class="toolbar-group">
                        <button type="button" class="btn btn-sm" data-edit-section="${escapeHtml(sec.id)}">تعديل</button>
                        <button type="button" class="btn btn-sm btn-danger" data-del-section="${escapeHtml(sec.id)}">حذف</button>
                      </div>
                    </div>
                    <div class="gm-section-details">
                      <div class="meta-line"><span>القاعة: <strong>${escapeHtml(sec.roomHall || 'غير محددة')}</strong></span></div>
                      <div class="meta-line"><span>رائد الصف: <strong>${escapeHtml(homeroom?.name || 'غير معيّن')}</strong></span></div>
                    </div>
                    <div>
                      <div class="gm-cap-label">
                        <span>الإشغال الاستيعابي</span>
                        <span class="tabular-nums">${enrolled} / ${sec.capacity} (${pct}%)</span>
                      </div>
                      <div class="progress-track">
                        <div class="progress-fill" style="width:${pct}%;background:${pct >= 95 ? 'var(--danger)' : pct >= 80 ? 'var(--warning)' : 'var(--accent)'};"></div>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
    }
  `;
}

/* =========================== TAB 2: STUDENTS (READ-ONLY) =========================== */
function renderStudentsTab(grade: GradeLevel): string {
  const s = store.state;
  const sections = GradesConfigRepository.getSectionsForGrade(s, grade.id, true);
  const secCodes = new Set(sections.map((x) => x.code));
  if (studentSectionFilter !== 'all' && !secCodes.has(studentSectionFilter)) {
    studentSectionFilter = 'all';
  }
  const allGradeStudents = s.students.filter((st) => secCodes.has(st.grade));
  const filtered = allGradeStudents.filter((st) => {
    if (studentSectionFilter !== 'all' && st.grade !== studentSectionFilter) return false;
    if (studentStatusFilter !== 'all' && st.status !== studentStatusFilter) return false;
    return true;
  });

  const statuses: Array<'all' | StudentStatus> = ['all', 'مستجد', 'معيد', 'وافد', 'منقول', 'مستبعد'];

  return `
    <div class="gm-tab-toolbar">
      <div class="toolbar-group">
        <select id="gm-stu-sec-filter" class="ctrl" aria-label="تصفية حسب الشعبة">
          <option value="all" ${studentSectionFilter === 'all' ? 'selected' : ''}>كل الشعب (${sections.length})</option>
          ${sections
            .map(
              (sec) =>
                `<option value="${escapeHtml(sec.code)}" ${studentSectionFilter === sec.code ? 'selected' : ''}>شعبة ${escapeHtml(sec.name)} (${escapeHtml(sec.code)})</option>`
            )
            .join('')}
        </select>
        <select id="gm-stu-status-filter" class="ctrl" aria-label="تصفية حسب حالة القيد">
          ${statuses
            .map(
              (st) =>
                `<option value="${st}" ${studentStatusFilter === st ? 'selected' : ''}>${st === 'all' ? 'كل حالات القيد' : st}</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="meta-line">
        <span>عرض للقراءة فقط · العدد: <strong class="tabular-nums">${filtered.length} / ${allGradeStudents.length}</strong></span>
      </div>
    </div>

    ${
      !filtered.length
        ? `<div class="gm-empty-box">لا يوجد طلاب مطابقون للتصفية داخل (${escapeHtml(grade.name)}).</div>`
        : `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>الطالب</th>
                  <th>الشعبة</th>
                  <th>حالة القيد</th>
                  <th>رقم الجلوس</th>
                  <th>نسبة الحضور</th>
                  <th>الملف</th>
                </tr>
              </thead>
              <tbody>
                ${(() => {
                  const dynHolidays = getSchoolMonthHolidayDays(s.schoolCalendar, s.selectedAttendanceDate);
                  return filtered
                  .map((st) => {
                    const attPct = getStudentAttendanceSummaryPct(st, s.attendance, dynHolidays);
                    const statusCls =
                      st.status === 'مستجد'
                        ? 'status-success'
                        : st.status === 'مستبعد' || st.status === 'منقول'
                          ? 'status-danger'
                          : 'status-warning';
                    return `
                      <tr>
                        <td>
                          <strong>${escapeHtml(st.name)}</strong>
                          <div class="meta-line"><span class="tabular-nums">${escapeHtml(st.id)}</span></div>
                        </td>
                        <td>${escapeHtml(st.grade)}</td>
                        <td><span class="gm-status-inline ${statusCls}">${escapeHtml(st.status)}</span></td>
                        <td class="tabular-nums">${st.seat ?? '—'}</td>
                        <td class="tabular-nums">
                          <span class="${attPct >= 85 ? 'status-success' : attPct >= 70 ? 'status-warning' : 'status-danger'}">${attPct}%</span>
                        </td>
                        <td>
                          <button type="button" class="btn btn-sm" data-open-student="${escapeHtml(st.id)}">فتح الملف</button>
                        </td>
                      </tr>
                    `;
                  })
                  .join('');
                })()}
              </tbody>
            </table>
          </div>
        `
    }
  `;
}

/* =========================== TAB 3: SUBJECTS & BOOKS =========================== */
function renderSubjectsTab(grade: GradeLevel): string {
  const s = store.state;
  const cfgs = GradesConfigRepository.getSubjectConfigsForGrade(s, grade.id, false);
  const cfgByKey = new Map(cfgs.map((c) => [c.subjectKey, c]));
  const totalCountedMax = GradesConfigRepository.getTotalMaxScoreForGrade(s, grade.id);
  const activeCount = cfgs.filter((c) => c.isActive).length;
  const totalWeeklyHours = cfgs
    .filter((c) => c.isActive)
    .reduce((acc, c) => acc + Number(c.weeklyHours || 0), 0);

  return `
    <div class="gm-tab-toolbar">
      <div class="meta-line">
        <span>المواد المفعلة: <strong class="tabular-nums">${activeCount}</strong></span>
        <span class="meta-sep">·</span>
        <span>الحصص: <strong class="tabular-nums">${totalWeeklyHours}</strong></span>
        <span class="meta-sep">·</span>
        <span>المجموع المحتسب: <strong class="tabular-nums">${totalCountedMax}</strong></span>
      </div>
      <div class="toolbar-group">
        <select id="gm-grade-preset-select" class="ctrl" aria-label="توحيد توزيع درجات الصف">
          <option value="yemeni_50_50" ${grade.gradingPreset !== 'final_40_60' ? 'selected' : ''}>توزيع: نقل يمني 50+50</option>
          <option value="final_40_60" ${grade.gradingPreset === 'final_40_60' ? 'selected' : ''}>توزيع: أعمال + نهائي 40+60</option>
        </select>
        <button type="button" class="btn btn-sm" id="gm-apply-tpl-btn">قالب المنهج اليمني</button>
        <button type="button" class="btn btn-sm" id="gm-goto-books-mgr">${icon('textbooks', 14)}<span>مراجع الكتب PDF</span></button>
        <button type="button" class="btn btn-primary btn-sm" id="gm-add-subject-btn">
          ${icon('plus', 14)}
          <span>مادة جديدة للدليل</span>
        </button>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:46px;">مفعل</th>
            <th>المادة الدراسية والكتب المرفقة</th>
            <th>الحصص</th>
            <th>العظمى / الصغرى</th>
            <th>ف1 / ف2</th>
            <th>بالمجموع</th>
            <th>ضبط</th>
          </tr>
        </thead>
        <tbody>
          ${s.subjectCatalog
            .map((sub) => {
              const cfg = cfgByKey.get(sub.key);
              const isAttached = Boolean(cfg?.isActive);
              const displayCfg: GradeSubjectConfig = cfg || {
                id: buildGradeSubjectConfigId(grade.id, sub.key),
                gradeLevelId: grade.id,
                subjectKey: sub.key,
                isActive: false,
                weeklyHours: sub.defaultWeeklyHours,
                maxScore: 100,
                minPassingScore: 50,
                term1CourseworkMax: 20,
                term1ExamMax: 30,
                term2CourseworkMax: 20,
                term2ExamMax: 30,
                isCountedInTotal: true,
              };
              const breakdownSum = computeTermBreakdownTotal(displayCfg);
              const attachedBooks = s.subjectBooks.filter(
                (b) => b.gradeLevelId === grade.id && b.subjectKey === sub.key
              );
              return `
                <tr class="${isAttached ? '' : 'gm-row-muted'}">
                  <td style="text-align:center;">
                    <input type="checkbox" data-toggle-sub="${escapeHtml(sub.key)}" ${isAttached ? 'checked' : ''} aria-label="تفعيل مادة ${escapeHtml(sub.name)}" />
                  </td>
                  <td>
                    <strong>${escapeHtml(sub.name)}</strong>
                    ${
                      attachedBooks.length
                        ? attachedBooks
                            .map((b) => {
                              const href = sanitizeExternalUrl(b.pdfUrl);
                              const cloudPdf = cloudAssets.getAsset('teacher_doc', `book__${b.id}`);
                              if (!cloudPdf) {
                                fetchTeacherDocIfMissing(`book__${b.id}`, () => {
                                  const root = document.getElementById('gm-detail-panel');
                                  if (root) renderGradesManagementView(root);
                                });
                              }
                              return `<div class="meta-line">
                                <span>${escapeHtml(b.title)}</span>
                                <span class="meta-sep">·</span>
                                <span>${escapeHtml(BOOK_CONDITION_LABELS[b.conditionRef])}</span>
                                ${cloudPdf ? `<span class="meta-sep">·</span><a href="${cloudPdf.dataUrl}" download="${escapeHtml(cloudPdf.fileName)}">تنزيل PDF</a>` : href ? `<span class="meta-sep">·</span><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">PDF</a>` : ''}
                              </div>`;
                            })
                            .join('')
                        : sub.hasTextbook
                          ? `<div class="meta-line"><span>لا يوجد مرجع مرفق بعد</span></div>`
                          : ''
                    }
                  </td>
                  <td class="tabular-nums">${displayCfg.weeklyHours}</td>
                  <td class="tabular-nums">${displayCfg.maxScore} / ${displayCfg.minPassingScore}</td>
                  <td class="tabular-nums">(${displayCfg.term1CourseworkMax}+${displayCfg.term1ExamMax}) / (${displayCfg.term2CourseworkMax}+${displayCfg.term2ExamMax})</td>
                  <td>
                    <span class="gm-status-inline ${displayCfg.isCountedInTotal ? 'status-success' : 'status-warning'}">
                      ${displayCfg.isCountedInTotal ? 'يُحتسب' : 'اختياري'}
                    </span>
                  </td>
                  <td>
                    <button type="button" class="btn btn-sm" data-edit-sub-cfg="${escapeHtml(sub.key)}" ${!isAttached ? 'disabled' : ''}>
                      توزيع الدرجات
                    </button>
                    ${breakdownSum !== displayCfg.maxScore ? `<div class="meta-line status-danger">غير متطابق</div>` : ''}
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

/* =========================== TAB 4: TEACHERS & PROGRESS =========================== */
function renderTeachersTab(grade: GradeLevel): string {
  const rows = computeGradeTeacherProgress(store.state, grade);
  if (!rows.length) {
    return `<div class="gm-empty-box">لا يوجد معلمون مسندون إلى شعب (${escapeHtml(grade.name)}) حالياً. أضف رائد صف من تبويب «الشعب» أو أسند معلماً من شاشة الحوكمة.</div>`;
  }

  return `
    <div class="gm-tab-toolbar">
      <div class="meta-line"><span>متابعة فورية لإنجاز المعلمين المسندين لصف (${escapeHtml(grade.name)}) · العدد: <strong class="tabular-nums">${rows.length}</strong></span></div>
    </div>
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>المعلم والمواد</th>
            <th>الشعب</th>
            <th>رصد الدرجات</th>
            <th>تقدم المنهج</th>
            <th>إدخال الحضور</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) => `
              <tr>
                <td>
                  <strong>${escapeHtml(r.teacherName)}</strong>
                  <div class="meta-line">
                    <span>${escapeHtml(r.subjects.join('، ') || r.specialty)}</span>
                    ${r.isHomeroom ? `<span class="meta-sep">·</span><span class="status-info">رائد صف</span>` : ''}
                  </div>
                </td>
                <td>${escapeHtml(r.sections.join('، '))}</td>
                <td>
                  <div class="gm-progress-cell">
                    <div class="gm-progress-meta"><span>إدخال</span><strong class="tabular-nums">${r.gradeEntryPct}%</strong></div>
                    <div class="progress-track"><div class="progress-fill" style="width:${r.gradeEntryPct}%;background:${progressTone(r.gradeEntryPct)};"></div></div>
                  </div>
                </td>
                <td>
                  <div class="gm-progress-cell">
                    <div class="gm-progress-meta"><span>المنهج</span><strong class="tabular-nums">${r.curriculumPct}%</strong></div>
                    <div class="progress-track"><div class="progress-fill" style="width:${r.curriculumPct}%;background:${progressTone(r.curriculumPct)};"></div></div>
                    <div class="meta-line"><span>سجلات التحضير المزامنة: <strong class="tabular-nums">${store.state.teacherLessonLogs.filter((l) => l.teacherId === r.teacherId).length}</strong></span></div>
                  </div>
                </td>
                <td>
                  <div class="gm-progress-cell">
                    <div class="gm-progress-meta"><span>التحضير</span><strong class="tabular-nums">${r.attendancePct}%</strong></div>
                    <div class="progress-track"><div class="progress-fill" style="width:${r.attendancePct}%;background:${progressTone(r.attendancePct)};"></div></div>
                  </div>
                </td>
              </tr>
            `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

/* =========================== TAB 5: EXAMS PROGRESS =========================== */
function renderExamsProgressTab(grade: GradeLevel): string {
  const rows = computeGradeExamsProgressMatrix(store.state, grade);
  if (!rows.length) {
    return `<div class="gm-empty-box">فعّل مواد دراسية لهذا الصف لعرض مصفوفة تقدم الاختبارات.</div>`;
  }

  return `
    <div class="gm-tab-toolbar">
      <div class="meta-line"><span>حالة الرصد والاعتماد للاختبارات الشهرية والنصفية والنهائية (مشتقة مباشرةً من دفتر الدرجات والكنترول وأوراق الاختبارات).</span></div>
    </div>
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>المادة الدراسية</th>
            <th>الاختبار الشهري</th>
            <th>الاختبار النصفي</th>
            <th>الاختبار النهائي</th>
            <th>إنجاز الرصد الشهري</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) => `
              <tr>
                <td><strong>${escapeHtml(r.subjectName)}</strong></td>
                <td><span class="gm-status-inline ${examStateClass(r.monthly)}">${escapeHtml(EXAM_PROGRESS_LABELS[r.monthly])}</span></td>
                <td><span class="gm-status-inline ${examStateClass(r.midterm)}">${escapeHtml(EXAM_PROGRESS_LABELS[r.midterm])}</span></td>
                <td><span class="gm-status-inline ${examStateClass(r.final)}">${escapeHtml(EXAM_PROGRESS_LABELS[r.final])}</span></td>
                <td>
                  <div class="gm-progress-cell">
                    <div class="gm-progress-meta"><span>الخلايا</span><strong class="tabular-nums">${r.monthlyFilledPct}%</strong></div>
                    <div class="progress-track"><div class="progress-fill" style="width:${r.monthlyFilledPct}%;background:${progressTone(r.monthlyFilledPct)};"></div></div>
                  </div>
                </td>
              </tr>
            `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

/* =========================== TAB 6: TOP 10 HONOR ROLL =========================== */
function renderHonorRollTab(grade: GradeLevel): string {
  const entries = computeGradeTop10HonorRoll(store.state, grade, honorPeriod);

  return `
    <div class="gm-tab-toolbar">
      <div class="segmented" role="tablist" aria-label="فترة احتساب أوائل الصف">
        <button type="button" class="seg-btn ${honorPeriod === 'half_year' ? 'active' : ''}" data-honor-period="half_year">نصف العام</button>
        <button type="button" class="seg-btn ${honorPeriod === 'end_year' ? 'active' : ''}" data-honor-period="end_year">نهاية العام</button>
      </div>
      <div class="meta-line"><span>يُعالج الترتيب التشاركي تلقائياً بلفظ «مكرر» عند تساوي النسب المئوية.</span></div>
    </div>

    ${
      !entries.length
        ? `<div class="gm-empty-box">لا توجد نتائج طلاب مرصودة بعد داخل (${escapeHtml(grade.name)}).</div>`
        : `
          <div class="gm-honor-grid">
            ${entries
              .map(
                (entry) => `
                <article class="gm-honor-row ${entry.rank <= 3 ? 'is-top3' : ''}">
                  <div>
                    <div class="gm-honor-rank">${escapeHtml(entry.rankLabel)}</div>
                    <button type="button" class="student-link-btn" data-open-student="${escapeHtml(entry.studentId)}">
                      ${escapeHtml(entry.studentName)}
                    </button>
                    <div class="meta-line">
                      <span>${escapeHtml(entry.sectionCode)}</span>
                      <span class="meta-sep">·</span>
                      <span>${escapeHtml(entry.estimate)}</span>
                    </div>
                  </div>
                  <div class="gm-honor-score">
                    <div style="font-size:1.1rem;font-weight:800;" class="tabular-nums">${entry.pct}%</div>
                    <div class="meta-line tabular-nums">${entry.earned} / ${entry.maxPossible}</div>
                  </div>
                </article>
              `
              )
              .join('')}
          </div>
        `
    }
  `;
}

/* =========================== TAB 7: SUBMITTED EXAM PAPERS =========================== */
function renderExamPapersTab(grade: GradeLevel): string {
  const s = store.state;
  const papers = s.examPapers.filter((p) => p.gradeLevelId === grade.id);
  const subByKey = new Map(s.subjectCatalog.map((x) => [x.key, x.name]));

  return `
    <div class="gm-tab-toolbar">
      <div class="meta-line"><span>أوراق الأسئلة المسلّمة من معلمي المادة للمراجعة والاعتماد قبل الطباعة: <strong class="tabular-nums">${papers.length}</strong></span></div>
      <button type="button" class="btn btn-sm" id="gm-goto-exam-builder">${icon('plus', 14)}<span>فتح منشئ الاختبارات</span></button>
    </div>

    ${
      !papers.length
        ? `<div class="gm-empty-box">لم تُسلّم أوراق اختبار لصف (${escapeHtml(grade.name)}) بعد. يمكن للمعلم إعداد وتسليم الورقة من «إعداد الاختبارات».</div>`
        : `
          <div class="gm-form-stack">
            ${papers
              .map((p) => {
                const subName = subByKey.get(p.subjectKey) || p.subjectKey;
                const totalMarks = computeExamPaperTotalMarks(p);
                const cloudDoc = cloudAssets.getAsset('teacher_doc', `exam__${p.id}`);
                if (!cloudDoc) {
                  fetchTeacherDocIfMissing(`exam__${p.id}`, () => {
                    const root = document.getElementById('gm-detail-panel');
                    if (root) renderGradesManagementView(root);
                  });
                }
                const statusCls =
                  p.status === 'approved'
                    ? 'status-success'
                    : p.status === 'revision_requested'
                      ? 'status-danger'
                      : p.status === 'submitted'
                        ? 'status-info'
                        : 'meta-line';
                return `
                  <article class="gm-exam-card">
                    <div class="gm-exam-card-head">
                      <div>
                        <strong>${escapeHtml(p.title)}</strong>
                        <div class="meta-line">
                          <span>${escapeHtml(subName)}</span>
                          <span class="meta-sep">·</span>
                          <span>${escapeHtml(EXAM_TYPE_LABELS[p.type])}</span>
                          <span class="meta-sep">·</span>
                          <span>المعلم: ${escapeHtml(p.teacherName)}</span>
                          <span class="meta-sep">·</span>
                          <span class="tabular-nums">${p.questions.length} أسئلة (${p.questions.length ? totalMarks : p.maxScore}/${p.maxScore})</span>
                          ${cloudDoc ? `<span class="meta-sep">·</span><a href="${cloudDoc.dataUrl}" download="${escapeHtml(cloudDoc.fileName)}">مرفق PDF</a>` : ''}
                        </div>
                      </div>
                      <div class="toolbar-group">
                        <span class="gm-status-inline ${statusCls}">${escapeHtml(EXAM_STATUS_LABELS[p.status])}</span>
                        <button type="button" class="btn btn-primary btn-sm" data-review-exam="${escapeHtml(p.id)}">مراجعة واعتماد</button>
                      </div>
                    </div>
                    ${
                      p.reviewerNote
                        ? `<div class="meta-line"><strong>ملاحظة المراجعة:</strong> ${escapeHtml(p.reviewerNote)}</div>`
                        : ''
                    }
                  </article>
                `;
              })
              .join('')}
          </div>
        `
    }
  `;
}

export function renderGradesManagementView(container: HTMLElement): void {
  const s = store.state;
  const allGrades = GradesConfigRepository.getAllGradeLevels(s);
  const selected = pickSelectedGrade();
  const q = searchQuery.trim().toLowerCase();

  const visibleGrades = allGrades.filter((g) => {
    if (stageFilter !== 'all' && g.stage !== stageFilter) return false;
    if (q && !g.name.toLowerCase().includes(q) && !g.code.toLowerCase().includes(q)) return false;
    return true;
  });
  const basicGrades = visibleGrades.filter((g) => g.stage === 'basic');
  const secondaryGrades = visibleGrades.filter((g) => g.stage === 'secondary');

  const nextGrade = selected ? GradesConfigRepository.getNextGradeForRollover(s, selected.id) : null;
  const totalCountedMax = selected
    ? GradesConfigRepository.getTotalMaxScoreForGrade(s, selected.id)
    : 0;
  const pendingPapersCount = selected
    ? s.examPapers.filter((p) => p.gradeLevelId === selected.id && p.status === 'submitted').length
    : 0;

  let tabContentHtml = '';
  if (selected) {
    if (activeTab === 'sections') tabContentHtml = renderSectionsTab(selected);
    else if (activeTab === 'students') tabContentHtml = renderStudentsTab(selected);
    else if (activeTab === 'subjects') tabContentHtml = renderSubjectsTab(selected);
    else if (activeTab === 'teachers') tabContentHtml = renderTeachersTab(selected);
    else if (activeTab === 'examsProgress') tabContentHtml = renderExamsProgressTab(selected);
    else if (activeTab === 'honorRoll') tabContentHtml = renderHonorRollTab(selected);
    else tabContentHtml = renderExamPapersTab(selected);
  }

  container.innerHTML = `
    <div class="gm-workspace ${mobileInDetail ? 'is-mobile-detail' : ''}">
      <aside class="surface-card gm-master-pane" aria-label="سلم الصفوف الدراسية">
        <div class="gm-master-head">
          <div>
            <h2 class="section-title" style="font-size: var(--text-base);">سلم الصفوف (${allGrades.length})</h2>
            <div class="meta-line"><span>${allGrades.filter((g) => g.isActive).length} مفعّل · الأساسي والثانوي</span></div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="gm-add-grade-btn">
            ${icon('plus', 14)}
            <span>صف جديد</span>
          </button>
        </div>

        <input type="search" id="gm-search-input" class="ctrl" value="${escapeHtml(searchQuery)}" placeholder="بحث في الصفوف..." aria-label="بحث في الصفوف الدراسية" />

        <select id="gm-stage-filter" class="ctrl" aria-label="تصفية حسب المرحلة الدراسية">
          <option value="all" ${stageFilter === 'all' ? 'selected' : ''}>كل المراحل (${allGrades.length})</option>
          <option value="basic" ${stageFilter === 'basic' ? 'selected' : ''}>التعليم الأساسي</option>
          <option value="secondary" ${stageFilter === 'secondary' ? 'selected' : ''}>التعليم الثانوي</option>
        </select>

        <div class="gm-grades-scroll">
          ${renderGradeListGroup('basic', basicGrades, selected?.id || null)}
          ${renderGradeListGroup('secondary', secondaryGrades, selected?.id || null)}
          ${!visibleGrades.length ? `<div class="gm-empty-box">لا توجد صفوف مطابقة للبحث.</div>` : ''}
        </div>
      </aside>

      <section class="surface-card gm-detail-pane" aria-label="تفاصيل الصف الدراسي المحدد">
        ${
          !selected
            ? `<div class="gm-empty-box">اختر صفاً دراسياً من القائمة أو أضف صفاً جديداً للبدء.</div>`
            : `
              <div class="responsive-tab-mobile" style="margin-bottom: 8px;">
                <div style="display:flex; gap:8px; align-items:center;">
                  <select id="gm-mobile-grade-select" class="ctrl" style="flex:1;" aria-label="اختيار الصف الدراسي">
                    ${allGrades
                      .map(
                        (g) =>
                          `<option value="${escapeHtml(g.id)}" ${g.id === selected.id ? 'selected' : ''}>${escapeHtml(g.name)} (${escapeHtml(formatStageLabel(g.stage))})</option>`
                      )
                      .join('')}
                  </select>
                  <button type="button" class="btn btn-sm" id="gm-mobile-back-btn">القائمة</button>
                </div>
              </div>

              <header class="gm-detail-header">
                <div>
                  <div class="gm-detail-title-row">
                    <h2 class="section-title">${escapeHtml(selected.name)}</h2>
                    <span class="gm-mini-tag gm-track-${escapeHtml(selected.track)}">${escapeHtml(formatTrackLabel(selected.track))}</span>
                    ${selected.isMinisterial ? `<span class="gm-status-inline status-warning">شهادة وزارية</span>` : ''}
                    <span class="gm-status-inline ${selected.isActive ? 'status-success' : 'status-warning'}">
                      ${selected.isActive ? 'مفعّل' : 'معطّل'}
                    </span>
                  </div>
                  <div class="meta-line" style="margin-top:4px;">
                    <span>${escapeHtml(formatStageLabel(selected.stage))}</span>
                    <span class="meta-sep">·</span>
                    <span>الرمز: <strong class="tabular-nums">${escapeHtml(selected.code)}</strong></span>
                    <span class="meta-sep">·</span>
                    <span>الترحيل إلى: <strong>${escapeHtml(nextGrade ? nextGrade.name : 'تخرج')}</strong></span>
                    <span class="meta-sep">·</span>
                    <span>المجموع: <strong class="tabular-nums">${totalCountedMax}</strong></span>
                  </div>
                </div>
                <div class="toolbar-group">
                  <button type="button" class="btn btn-sm" id="gm-committee-btn">لجنة التدقيق</button>
                  <button type="button" class="btn btn-sm" id="gm-edit-grade-btn">تعديل</button>
                  <button type="button" class="btn btn-sm ${selected.isActive ? 'btn-warning' : 'btn-success'}" id="gm-toggle-grade-btn">
                    ${selected.isActive ? 'تعطيل' : 'تفعيل'}
                  </button>
                  <button type="button" class="btn btn-sm btn-danger" id="gm-del-grade-btn">حذف</button>
                </div>
              </header>
              ${
                selected.isMinisterial
                  ? `<div class="notice-banner notice-warning" style="margin-top:4px;">
                      <span><strong>صف شهادة وزارية (${escapeHtml(selected.name)}):</strong> تُرفع كشوفات أعمال السنة إلى مكتب التربية والتعليم للمطابقة، ويلزم التحقق من الاسم الرباعي ومحل الميلاد والشهادة السابقة وأرقام الجلوس قبل الاعتماد.</span>
                    </div>`
                  : ''
              }

              <div class="responsive-tab-mobile">
                <select id="gm-tab-select" class="ctrl" style="width:100%;" aria-label="تبويبات الصف الدراسي السبعة">
                  <option value="sections" ${activeTab === 'sections' ? 'selected' : ''}>1. الشعب والسعة</option>
                  <option value="students" ${activeTab === 'students' ? 'selected' : ''}>2. الطلاب</option>
                  <option value="subjects" ${activeTab === 'subjects' ? 'selected' : ''}>3. المواد الدراسية</option>
                  <option value="teachers" ${activeTab === 'teachers' ? 'selected' : ''}>4. المدرسون وتقدمهم</option>
                  <option value="examsProgress" ${activeTab === 'examsProgress' ? 'selected' : ''}>5. تقدم الاختبارات</option>
                  <option value="honorRoll" ${activeTab === 'honorRoll' ? 'selected' : ''}>6. أوائل الصف</option>
                  <option value="examPapers" ${activeTab === 'examPapers' ? 'selected' : ''}>7. أسئلة الاختبارات${pendingPapersCount ? ` (${pendingPapersCount})` : ''}</option>
                </select>
              </div>
              <nav class="gm-tabs-bar responsive-tab-desktop" aria-label="تبويبات الصف الدراسي السبعة">
                <button type="button" class="gm-tab-btn ${activeTab === 'sections' ? 'active' : ''}" data-gm-tab="sections">1. الشعب والسعة</button>
                <button type="button" class="gm-tab-btn ${activeTab === 'students' ? 'active' : ''}" data-gm-tab="students">2. الطلاب</button>
                <button type="button" class="gm-tab-btn ${activeTab === 'subjects' ? 'active' : ''}" data-gm-tab="subjects">3. المواد الدراسية</button>
                <button type="button" class="gm-tab-btn ${activeTab === 'teachers' ? 'active' : ''}" data-gm-tab="teachers">4. المدرسون وتقدمهم</button>
                <button type="button" class="gm-tab-btn ${activeTab === 'examsProgress' ? 'active' : ''}" data-gm-tab="examsProgress">5. تقدم الاختبارات</button>
                <button type="button" class="gm-tab-btn ${activeTab === 'honorRoll' ? 'active' : ''}" data-gm-tab="honorRoll">6. أوائل الصف</button>
                <button type="button" class="gm-tab-btn ${activeTab === 'examPapers' ? 'active' : ''}" data-gm-tab="examPapers">7. أسئلة الاختبارات${pendingPapersCount ? ` (${pendingPapersCount})` : ''}</button>
              </nav>

              <div class="gm-tab-body">
                ${tabContentHtml}
              </div>
            `
        }
      </section>
    </div>
  `;

  // Master panel bindings
  document.getElementById('gm-add-grade-btn')?.addEventListener('click', () => openGradeLevelModal(container));
  document.getElementById('gm-search-input')?.addEventListener('input', (e) => {
    searchQuery = (e.target as HTMLInputElement).value;
    renderGradesManagementView(container);
  });
  document.getElementById('gm-stage-filter')?.addEventListener('change', (e) => {
    stageFilter = (e.target as HTMLSelectElement).value as typeof stageFilter;
    renderGradesManagementView(container);
  });
  document.getElementById('gm-mobile-grade-select')?.addEventListener('change', (e) => {
    selectedGradeId = (e.target as HTMLSelectElement).value || null;
    studentSectionFilter = 'all';
    mobileInDetail = true;
    renderGradesManagementView(container);
  });
  container.querySelectorAll<HTMLElement>('[data-select-grade]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement)?.closest('[data-no-select]')) return;
      selectedGradeId = el.dataset.selectGrade || null;
      studentSectionFilter = 'all';
      mobileInDetail = true;
      renderGradesManagementView(container);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-move-grade]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      store.reorderGradeLevel(btn.dataset.moveGrade || '', btn.dataset.moveDir as 'up' | 'down');
      renderGradesManagementView(container);
    });
  });
  document.getElementById('gm-mobile-back-btn')?.addEventListener('click', () => {
    mobileInDetail = false;
    renderGradesManagementView(container);
  });

  if (!selected) return;

  // Detail header bindings
  document.getElementById('gm-committee-btn')?.addEventListener('click', () => openCommitteeModal(container, selected));
  document.getElementById('gm-edit-grade-btn')?.addEventListener('click', () => openGradeLevelModal(container, selected));
  document.getElementById('gm-toggle-grade-btn')?.addEventListener('click', () => {
    store.toggleGradeLevelActive(selected.id);
    showToast(selected.isActive ? 'تم تعطيل الصف الدراسي' : 'تم تفعيل الصف الدراسي');
    renderGradesManagementView(container);
  });
  document.getElementById('gm-del-grade-btn')?.addEventListener('click', () => {
    const res = store.deleteGradeLevel(selected.id);
    if (!res.ok) {
      showToast(res.error || 'تعذر حذف الصف.');
      return;
    }
    selectedGradeId = null;
    mobileInDetail = false;
    showToast('تم حذف الصف الدراسي');
    renderGradesManagementView(container);
  });

  // Tab switching
  container.querySelectorAll<HTMLButtonElement>('[data-gm-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.gmTab as DetailTab;
      renderGradesManagementView(container);
    });
  });
  document.getElementById('gm-tab-select')?.addEventListener('change', (e) => {
    activeTab = (e.target as HTMLSelectElement).value as DetailTab;
    renderGradesManagementView(container);
  });

  // Tab 1: Sections
  document.getElementById('gm-add-section-btn')?.addEventListener('click', () => openSectionModal(container, selected));
  container.querySelectorAll<HTMLButtonElement>('[data-edit-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sec = store.state.sections.find((x) => x.id === btn.dataset.editSection);
      if (sec) openSectionModal(container, selected, sec);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-del-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = store.deleteSection(btn.dataset.delSection || '');
      if (!res.ok) {
        showToast(res.error || 'تعذر حذف الشعبة.');
        return;
      }
      showToast('تم حذف الشعبة بنجاح');
      renderGradesManagementView(container);
    });
  });

  // Tab 2: Students
  document.getElementById('gm-stu-sec-filter')?.addEventListener('change', (e) => {
    studentSectionFilter = (e.target as HTMLSelectElement).value;
    renderGradesManagementView(container);
  });
  document.getElementById('gm-stu-status-filter')?.addEventListener('change', (e) => {
    studentStatusFilter = (e.target as HTMLSelectElement).value as typeof studentStatusFilter;
    renderGradesManagementView(container);
  });

  // Tab 3: Subjects & Books
  document.getElementById('gm-apply-tpl-btn')?.addEventListener('click', () => openYemeniTemplateModal(container, selected));
  document.getElementById('gm-grade-preset-select')?.addEventListener('change', (e) => {
    const presetKey = (e.target as HTMLSelectElement).value as 'yemeni_50_50' | 'final_40_60';
    store.applyGradeGradingPreset(selected.id, presetKey);
    showToast('تم توحيد توزيع درجات جميع مواد الصف');
    renderGradesManagementView(container);
  });
  document.getElementById('gm-goto-books-mgr')?.addEventListener('click', () => store.navigate('subjectBooks'));
  document.getElementById('gm-add-subject-btn')?.addEventListener('click', () => openNewMasterSubjectModal(container, selected));
  container.querySelectorAll<HTMLInputElement>('[data-toggle-sub]').forEach((chk) => {
    chk.addEventListener('change', () => {
      store.toggleSubjectInGrade(selected.id, chk.dataset.toggleSub || '');
      showToast('تم تحديث المواد المرتبطة بالصف');
      renderGradesManagementView(container);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-edit-sub-cfg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const subKey = btn.dataset.editSubCfg || '';
      const sub = store.state.subjectCatalog.find((x) => x.key === subKey);
      const cfg = store.state.gradeSubjectConfigs.find(
        (c) => c.gradeLevelId === selected.id && c.subjectKey === subKey
      );
      if (sub && cfg) openSubjectScoreModal(container, selected, sub.name, cfg);
    });
  });

  // Tab 6: Honor roll period toggle
  container.querySelectorAll<HTMLButtonElement>('[data-honor-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      honorPeriod = btn.dataset.honorPeriod as typeof honorPeriod;
      renderGradesManagementView(container);
    });
  });

  // Tab 7: Exam Papers Review
  document.getElementById('gm-goto-exam-builder')?.addEventListener('click', () => store.navigate('teacherExamBuilder'));
  container.querySelectorAll<HTMLButtonElement>('[data-review-exam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const paper = store.state.examPapers.find((p) => p.id === btn.dataset.reviewExam);
      if (paper) openExamReviewModal(container, paper, selected);
    });
  });
}
