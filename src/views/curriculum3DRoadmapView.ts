import {
  LESSON_STATUS_LABELS,
  computeOverallCurriculumProgress,
  computeUnitProgress,
} from '../core/academicExpansionLogic';
import { GradesConfigRepository } from '../core/gradesConfigRepository';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import {
  filterGradeLevelsForTeacher,
  filterSubjectsForTeacher,
} from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import type {
  CurriculumLessonNode,
  CurriculumLessonStatus,
  CurriculumUnit,
} from '../core/types';

let selectedGradeId = '';
let selectedSubjectKey = '';
let is3DMode = true;

function pickFilters(): { gradeId: string; subjectKey: string; grades: typeof store.state.gradeLevels; subjects: typeof store.state.subjectCatalog } {
  const s = store.state;
  const identity = teacherPortalStore.getActiveIdentity();
  const isTeacher = teacherPortalStore.isTeacherMode();
  const activeGrades = GradesConfigRepository.getActiveGradeLevels(s);
  const gradePool = activeGrades.length ? activeGrades : s.gradeLevels;
  const grades = filterGradeLevelsForTeacher(gradePool, s.sections, identity, isTeacher);
  const subjects = filterSubjectsForTeacher(s.subjectCatalog, identity, isTeacher);
  const usableGrades = grades.length ? grades : gradePool;
  const usableSubjects = subjects.length ? subjects : s.subjectCatalog;

  if (!selectedGradeId || !usableGrades.some((g) => g.id === selectedGradeId)) {
    selectedGradeId =
      s.curriculumUnits.find((u) => usableGrades.some((g) => g.id === u.gradeLevelId))?.gradeLevelId ||
      usableGrades[0]?.id ||
      '';
  }
  if (!selectedSubjectKey || !usableSubjects.some((sub) => sub.key === selectedSubjectKey)) {
    selectedSubjectKey =
      s.curriculumUnits.find(
        (u) => u.gradeLevelId === selectedGradeId && usableSubjects.some((sub) => sub.key === u.subjectKey)
      )?.subjectKey ||
      usableSubjects[0]?.key ||
      'math';
  }
  return { gradeId: selectedGradeId, subjectKey: selectedSubjectKey, grades: usableGrades, subjects: usableSubjects };
}

function openLessonModal(
  container: HTMLElement,
  unit: CurriculumUnit,
  lesson: CurriculumLessonNode
): void {
  const today = new Date().toISOString().slice(0, 10);
  openModal(
    `الدرس ${lesson.lessonIndex}: ${lesson.title}`,
    `
      <form id="rm-lesson-form" class="gm-form-stack">
        <div class="meta-line">
          <span>الوحدة ${unit.unitNumber}: <strong>${escapeHtml(unit.title)}</strong></span>
          <span class="meta-sep">·</span>
          <span>التاريخ المخطط: <strong class="tabular-nums">${escapeHtml(lesson.plannedDate)}</strong></span>
        </div>

        <div class="gm-form-grid">
          <div class="form-field">
            <label for="rm-l-status">حالة الدرس</label>
            <select id="rm-l-status" class="ctrl">
              <option value="completed" ${lesson.status === 'completed' ? 'selected' : ''}>مكتمل</option>
              <option value="current" ${lesson.status === 'current' ? 'selected' : ''}>الدرس الحالي</option>
              <option value="behind" ${lesson.status === 'behind' ? 'selected' : ''}>متأخر عن الخطة</option>
              <option value="upcoming" ${lesson.status === 'upcoming' ? 'selected' : ''}>قادم</option>
            </select>
          </div>
          <div class="form-field">
            <label for="rm-l-date">تاريخ التدريس الفعلي</label>
            <input id="rm-l-date" type="date" class="ctrl" value="${escapeHtml(lesson.taughtDate || today)}" />
          </div>
        </div>

        <div class="form-field">
          <label for="rm-l-page">الصفحات التي تم الوصول إليها</label>
          <input id="rm-l-page" type="text" class="ctrl" value="${escapeHtml(lesson.pageRef)}" placeholder="مثال: ص 48 - 55" />
        </div>

        <div class="form-field">
          <label for="rm-l-notes">ملاحظات الدرس والتحضير اليومي</label>
          <textarea id="rm-l-notes" class="ctrl" rows="3" placeholder="ملاحظات التفاعل، التمارين المحلولة، أو سبب التأخير...">${escapeHtml(lesson.notes || '')}</textarea>
        </div>

        <div class="gm-modal-actions">
          <button type="submit" class="btn btn-primary">حفظ وتحديث التقدم</button>
          <button type="button" class="btn" id="rm-l-cancel">إلغاء</button>
        </div>
      </form>
    `,
    '540px'
  );

  document.getElementById('rm-l-cancel')?.addEventListener('click', closeModal);
  document.getElementById('rm-lesson-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const status = (document.getElementById('rm-l-status') as HTMLSelectElement)
      .value as CurriculumLessonStatus;
    const taughtDate = (document.getElementById('rm-l-date') as HTMLInputElement).value;
    const pageRef = (document.getElementById('rm-l-page') as HTMLInputElement).value.trim();
    const notes = (document.getElementById('rm-l-notes') as HTMLTextAreaElement).value.trim();

    store.updateCurriculumLesson(unit.id, lesson.id, {
      status,
      taughtDate: status === 'completed' || status === 'current' ? taughtDate : lesson.taughtDate,
      pageRef,
      notes,
    });

    if (status === 'completed') {
      const identity = teacherPortalStore.getActiveIdentity();
      const firstSec = GradesConfigRepository.getSectionsForGrade(
        store.state,
        unit.gradeLevelId,
        true
      )[0];
      teacherPortalStore.addLessonLog({
        teacherId: identity.staffId || 'EMP-129',
        classCode: firstSec?.code || unit.gradeLevelId,
        subjectKey: unit.subjectKey,
        date: taughtDate || today,
        lessonTitle: lesson.title,
        pageRef,
        lessonIndex: lesson.lessonIndex,
        notes,
      });
    }

    closeModal();
    showToast('تم تحديث محطة الدرس في الخريطة التفاعلية وسجل التحضير');
    renderCurriculum3DRoadmapView(container);
  });
}

function openAddUnitModal(container: HTMLElement, gradeId: string, subjectKey: string): void {
  const existingUnits = store.state.curriculumUnits.filter(
    (u) => u.gradeLevelId === gradeId && u.subjectKey === subjectKey
  );
  const nextNum = existingUnits.length + 1;
  const baseIdx = existingUnits.reduce((sum, u) => sum + u.lessons.length, 0);

  openModal(
    'إضافة وحدة دراسية جديدة إلى الخريطة',
    `
      <form id="rm-unit-form" class="gm-form-stack">
        <div class="form-field">
          <label for="rm-u-title">عنوان الوحدة *</label>
          <input id="rm-u-title" type="text" class="ctrl" required placeholder="مثال: الوحدة الثالثة: التكامل وتطبيقاته" />
        </div>
        <div class="form-field">
          <label for="rm-u-desc">وصف مختصر</label>
          <input id="rm-u-desc" type="text" class="ctrl" placeholder="أهداف الوحدة الدراسية والمحاور الرئيسية" />
        </div>
        <div class="form-field">
          <label for="rm-u-lessons">عناوين الدروس (سطر لكل درس)</label>
          <textarea id="rm-u-lessons" class="ctrl" rows="4" required placeholder="الدرس الأول: ...&#10;الدرس الثاني: ...&#10;الدرس الثالث: ..."></textarea>
        </div>
        <div class="gm-modal-actions">
          <button type="submit" class="btn btn-primary">إضافة الوحدة للخريطة</button>
          <button type="button" class="btn" id="rm-u-cancel">إلغاء</button>
        </div>
      </form>
    `,
    '540px'
  );
  document.getElementById('rm-u-cancel')?.addEventListener('click', closeModal);
  document.getElementById('rm-unit-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = (document.getElementById('rm-u-title') as HTMLInputElement).value.trim();
    const description = (document.getElementById('rm-u-desc') as HTMLInputElement).value.trim();
    const lines = (document.getElementById('rm-u-lessons') as HTMLTextAreaElement).value
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (!title || !lines.length) {
      showToast('أدخل عنوان الوحدة ودرساً واحداً على الأقل');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const unit: CurriculumUnit = {
      id: `UNIT-${Date.now()}`,
      gradeLevelId: gradeId,
      subjectKey,
      unitNumber: nextNum,
      title,
      description,
      lessons: lines.map((line, i) => ({
        id: `LSN-${Date.now()}-${i}`,
        lessonIndex: baseIdx + i + 1,
        title: line,
        pageRef: '—',
        plannedDate: today,
        status: i === 0 && !existingUnits.length ? 'current' : 'upcoming',
      })),
    };
    store.saveCurriculumUnit(unit);
    closeModal();
    showToast('تمت إضافة الوحدة الجديدة إلى خريطة المنهج');
    renderCurriculum3DRoadmapView(container);
  });
}

export function renderCurriculum3DRoadmapView(container: HTMLElement): void {
  const s = store.state;
  const { gradeId, subjectKey, grades, subjects } = pickFilters();

  const units = s.curriculumUnits
    .filter((u) => u.gradeLevelId === gradeId && u.subjectKey === subjectKey)
    .sort((a, b) => a.unitNumber - b.unitNumber);
  const overall = computeOverallCurriculumProgress(units);

  container.innerHTML = `
    <section class="surface-card">
      <div class="toolbar">
        <div class="toolbar-group">
          <select id="rm-grade-sel" class="ctrl" aria-label="اختيار الصف الدراسي">
            ${grades
              .map(
                (g) => `<option value="${escapeHtml(g.id)}" ${g.id === gradeId ? 'selected' : ''}>${escapeHtml(g.name)}</option>`
              )
              .join('')}
          </select>
          <select id="rm-subject-sel" class="ctrl" aria-label="اختيار المادة الدراسية">
            ${subjects
              .map(
                (sub) => `<option value="${escapeHtml(sub.key)}" ${sub.key === subjectKey ? 'selected' : ''}>${escapeHtml(sub.name)}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="toolbar-group">
          <div class="segmented" aria-label="زاوية عرض الخريطة">
            <button type="button" class="seg-btn ${is3DMode ? 'active' : ''}" data-rm-view="3d">عرض 3D مجسم</button>
            <button type="button" class="seg-btn ${!is3DMode ? 'active' : ''}" data-rm-view="flat">عرض مسطح</button>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="rm-add-unit-btn">
            ${icon('plus', 14)}
            <span>وحدة جديدة</span>
          </button>
        </div>
      </div>

      <div class="bento-kpi">
        <div class="kpi-card">
          <div class="kpi-head"><span>الإنجاز العام للمنهج</span><span class="tabular-nums">${overall.completed} / ${overall.total}</span></div>
          <div class="kpi-value tabular-nums">${overall.pct}%</div>
          <div class="progress-track"><div class="progress-fill" style="width:${overall.pct}%;background:${overall.pct >= 75 ? 'var(--success)' : 'var(--accent)'};"></div></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head"><span>الوحدات الدراسية</span></div>
          <div class="kpi-value tabular-nums">${units.length}</div>
          <div class="meta-line"><span>اضغط على أي محطة لتحديث التقدم</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head"><span>دروس متأخرة عن الخطة</span></div>
          <div class="kpi-value tabular-nums ${overall.behind > 0 ? 'status-warning' : 'status-success'}">${overall.behind}</div>
          <div class="meta-line"><span>${overall.behind > 0 ? 'تحتاج حصة تعويضية' : 'الخطة منتظمة'}</span></div>
        </div>
      </div>

      <div class="rm-legend" aria-label="مفتاح حالات الدروس">
        <span class="rm-legend-item"><span class="rm-legend-swatch" style="background:#059669;"></span>مكتمل</span>
        <span class="rm-legend-item"><span class="rm-legend-swatch" style="background:#2563eb;"></span>الدرس الحالي</span>
        <span class="rm-legend-item"><span class="rm-legend-swatch" style="background:#d97706;"></span>متأخر عن الخطة</span>
        <span class="rm-legend-item"><span class="rm-legend-swatch" style="background:#64748b;"></span>قادم</span>
      </div>
    </section>

    <section class="rm-stage-wrap ${is3DMode ? 'is-3d' : ''}" aria-label="خريطة تقدم الخطة الدراسية ثلاثية الأبعاد">
      ${
        !units.length
          ? `<div class="gm-empty-box">لا توجد وحدات دراسية مضافة لهذا الصف والمادة بعد. اضغط «وحدة جديدة» لإنشاء مسار المنهج.</div>`
          : `
            <div class="rm-perspective-viewport">
              ${units
                .map((unit) => {
                  const p = computeUnitProgress(unit);
                  return `
                    <article class="rm-unit-board">
                      <div class="rm-unit-header">
                        <div>
                          <strong style="font-size:1.05rem;">${escapeHtml(unit.title)}</strong>
                          ${unit.description ? `<div class="meta-line">${escapeHtml(unit.description)}</div>` : ''}
                        </div>
                        <div class="meta-line">
                          <span>الإنجاز: <strong class="tabular-nums">${p.completed}/${p.total} (${p.pct}%)</strong></span>
                          ${p.behind ? `<span class="meta-sep">·</span><span class="status-warning">${p.behind} متأخر</span>` : ''}
                        </div>
                      </div>

                      <div class="rm-track">
                        ${unit.lessons
                          .map(
                            (lsn) => `
                            <button
                              type="button"
                              class="rm-node is-${lsn.status}"
                              data-rm-unit="${escapeHtml(unit.id)}"
                              data-rm-lesson="${escapeHtml(lsn.id)}"
                              title="${escapeHtml(lsn.title)} — ${escapeHtml(LESSON_STATUS_LABELS[lsn.status])}"
                            >
                              <div style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                                <span class="rm-node-index tabular-nums">${lsn.lessonIndex}</span>
                                <span style="font-size:0.72rem;font-weight:700;">${escapeHtml(LESSON_STATUS_LABELS[lsn.status])}</span>
                              </div>
                              <div class="rm-node-title">${escapeHtml(lsn.title)}</div>
                              <div class="rm-node-meta">
                                <span>${escapeHtml(lsn.pageRef)}</span>
                                <span class="tabular-nums">${escapeHtml(lsn.taughtDate || lsn.plannedDate)}</span>
                              </div>
                            </button>
                          `
                          )
                          .join('')}
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>
          `
      }
    </section>
  `;

  document.getElementById('rm-grade-sel')?.addEventListener('change', (e) => {
    selectedGradeId = (e.target as HTMLSelectElement).value;
    renderCurriculum3DRoadmapView(container);
  });
  document.getElementById('rm-subject-sel')?.addEventListener('change', (e) => {
    selectedSubjectKey = (e.target as HTMLSelectElement).value;
    renderCurriculum3DRoadmapView(container);
  });
  container.querySelectorAll<HTMLButtonElement>('[data-rm-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      is3DMode = btn.dataset.rmView === '3d';
      renderCurriculum3DRoadmapView(container);
    });
  });
  document.getElementById('rm-add-unit-btn')?.addEventListener('click', () => {
    openAddUnitModal(container, gradeId, subjectKey);
  });
  container.querySelectorAll<HTMLButtonElement>('[data-rm-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const unit = store.state.curriculumUnits.find((u) => u.id === btn.dataset.rmUnit);
      const lesson = unit?.lessons.find((l) => l.id === btn.dataset.rmLesson);
      if (unit && lesson) openLessonModal(container, unit, lesson);
    });
  });
}
