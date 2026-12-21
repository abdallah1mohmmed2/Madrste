import {
  filterGradebookRowsForMember,
  filterStudentsForMember,
} from '../core/cloudRbac';
import { cloudSync } from '../core/cloudSync';
import { GradesConfigRepository } from '../core/gradesConfigRepository';
import { icon } from '../core/icons';
import {
  calcAttendanceStats,
  calcGradebookResult,
  escapeHtml,
  getSchoolMonthHolidayDays,
  getSubjectsForGrade,
} from '../core/logic';
import { openQuickEntryModal } from '../core/quickEntryModal';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import {
  BEHAVIOR_TAGS,
  getTeacherScopedClasses,
  getTeacherScopedStudents,
  getTeacherScopedSubjects,
  parseArabicVoiceScoreEntry,
  type BehaviorTagKind,
} from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import type { GradeCellValue } from '../core/types';
import { registerViewCleanup } from '../core/viewLifecycle';
import { selectReportTemplatePreset } from './reportsView';
import { openTeacherWhatsAppModal } from './teacherSyncModal';

let gradeFilter = 'all';
let activeMenuCleanup: (() => void) | null = null;

export function renderGradebookView(container: HTMLElement) {
  if (activeMenuCleanup) {
    activeMenuCleanup();
    activeMenuCleanup = null;
  }

  const s = store.state;
  const isTeacher = teacherPortalStore.isTeacherMode();
  const teacherIdentity = isTeacher ? teacherPortalStore.getActiveIdentity() : null;
  const activeMember = cloudSync.snapshot.user ? cloudSync.snapshot.activeMember : null;
  const isScopedTeacher =
    Boolean(teacherIdentity?.isScoped) ||
    (activeMember?.role === 'teacher' && activeMember.assignedGrades.length > 0);
  const scopedClasses = teacherIdentity
    ? getTeacherScopedClasses(s.classes, teacherIdentity)
    : isScopedTeacher && activeMember
      ? s.classes.filter((c) => activeMember.assignedGrades.includes(c.code))
      : s.classes;
  const scopedStudents = teacherIdentity
    ? getTeacherScopedStudents(s.students, teacherIdentity)
    : filterStudentsForMember(s.students, activeMember);
  const allowedStudentIdSet = new Set(scopedStudents.map((st) => st.id));
  const scopedGradebookRows = teacherIdentity
    ? s.gradebookRows.filter((r) => allowedStudentIdSet.has(r.studentId))
    : filterGradebookRowsForMember(s.gradebookRows, s.students, activeMember);

  if (gradeFilter !== 'all' && !scopedClasses.some((c) => c.code === gradeFilter)) {
    gradeFilter = 'all';
  }
  const gradeScopedSubjects =
    gradeFilter === 'all'
      ? s.subjects
      : GradesConfigRepository.getSubjectRecordsForSectionCode(s, gradeFilter);
  const availableSubjects = teacherIdentity
    ? getTeacherScopedSubjects(gradeScopedSubjects, teacherIdentity, gradeFilter)
    : gradeFilter === 'all'
      ? getSubjectsForGrade(s.subjects, gradeFilter)
      : gradeScopedSubjects;
  const schema =
    availableSubjects.find((sub) => sub.key === s.gradebookSchemaKey) ||
    availableSubjects[0] ||
    store.getSubjectSchema(s.gradebookSchemaKey);
  const activeSchemaKey = 'key' in schema ? schema.key : s.gradebookSchemaKey;
  const isLocked =
    s.gradebookWorkflow === 'locked' ||
    (isTeacher && s.gradebookWorkflow === 'submitted');

  let totalCells = 0;
  let filledCells = 0;
  let sumEarned = 0;
  let topVal = -1;
  let riskCount = 0;
  let makeupCount = 0;

  const visibleGbRows = scopedGradebookRows.filter((row) => {
    if (gradeFilter === 'all') return true;
    const st = scopedStudents.find((x) => x.id === row.studentId);
    return st?.grade === gradeFilter;
  });

  const holidayDays = getSchoolMonthHolidayDays(s.schoolCalendar, s.selectedAttendanceDate);

  const enrichedRows = visibleGbRows.map((row) => {
    const st = scopedStudents.find((x) => x.id === row.studentId);
    const scores = row.scores[activeSchemaKey] || {};
    const res = calcGradebookResult(scores, schema.cols, s.gradebookRounding);
    const attRec = s.attendance[row.studentId]?.records || {};
    const attStats = st ? calcAttendanceStats(st, attRec, undefined, undefined, holidayDays) : { pct: 100, examAbsent: false };

    for (const c of schema.cols) {
      totalCells++;
      if (scores[c.key] !== '' && scores[c.key] !== undefined) filledCells++;
    }
    sumEarned += res.earned;
    if (res.earned > topVal) {
      topVal = res.earned;
    }
    if (res.isAtRisk) riskCount++;
    if (res.hasMakeup) makeupCount++;

    return { row, st, scores, res, attStats };
  });

  const compPct = totalCells ? Math.round((filledCells / totalCells) * 100) : 100;
  const avgEarned = enrichedRows.length ? (sumEarned / enrichedRows.length).toFixed(1) : '0.0';
  const fullMax = schema.cols.reduce((acc, c) => acc + c.max, 0);

  let primaryWorkflowBtn = '';
  if (s.gradebookWorkflow === 'draft') {
    primaryWorkflowBtn = `<button type="button" class="btn btn-primary btn-sm" id="gb-submit-btn">إرسال للاعتماد</button>`;
  } else if (!isTeacher && s.gradebookWorkflow === 'submitted') {
    primaryWorkflowBtn = `<button type="button" class="btn btn-danger btn-sm" id="gb-lock-btn">قفل الكنترول النهائي</button>`;
  } else if (!isTeacher && isLocked) {
    primaryWorkflowBtn = `<button type="button" class="btn btn-warning btn-sm" id="gb-unlock-btn">طلب فتح تعديل</button>`;
  }

  container.innerHTML = `
    ${
      isScopedTeacher
        ? `<div class="notice-banner notice-info" style="padding: 6px 10px; font-size: 0.78rem; margin-bottom: 6px;">
            <span>نطاق رصد المعلم: ${escapeHtml(teacherIdentity?.assignedGrades.join('، ') || activeMember?.assignedGrades.join('، ') || '')}.${isTeacher && !teacherIdentity?.allowTermExamEntry ? ' يقتصر الرصد على أعمال السنة والمحصلات الشهرية.' : ''}</span>
          </div>`
        : ''
    }
    ${
      isTeacher && isLocked
        ? `<div class="notice-banner notice-warning" style="padding: 6px 10px; font-size: 0.78rem; margin-bottom: 6px;">
            <span>الكشف مُعتمد وهو الآن <strong>للقراءة فقط</strong> — لتعديل أي درجة اطلب فتحه من الكنترول.</span>
          </div>`
        : ''
    }

    <section class="surface-card" style="gap: 10px;">
      <div class="stu-filter-bar" style="padding-bottom: 8px; border-bottom: 1px solid var(--border-hairline);">
        <div class="segmented" aria-label="حالة اعتماد دفتر الدرجات">
          <span class="seg-btn ${s.gradebookWorkflow === 'draft' ? 'active' : ''}">1. مسودة</span>
          <span class="seg-btn ${s.gradebookWorkflow === 'submitted' ? 'active' : ''}">2. مُعتمد</span>
          <span class="seg-btn ${s.gradebookWorkflow === 'locked' ? 'active' : ''}">3. مقفل</span>
        </div>
        <div class="compact-inline-summary tabular-nums">
          <span>إنجاز: <strong>${compPct}%</strong> (${filledCells}/${totalCells})</span>
          <span class="meta-sep">·</span>
          <span>متوسط: <strong>${avgEarned}/${fullMax}</strong></span>
          <span class="meta-sep">·</span>
          <span>أعلى: <strong>${topVal > 0 ? topVal : 0}</strong></span>
          <span class="meta-sep">·</span>
          <span class="${riskCount > 0 ? 'status-danger' : ''}">متعثرون: <strong>${riskCount}</strong>${makeupCount ? ` (ع: ${makeupCount})` : ''}</span>
        </div>
      </div>

      <div class="stu-toolbar">
        <div class="stu-toolbar-start">
          <select id="gb-grade-select" class="ctrl" aria-label="تصفية الصف الدراسي">
            <option value="all" ${gradeFilter === 'all' ? 'selected' : ''}>${isScopedTeacher ? 'الصفوف المسندة' : 'كل الصفوف'} (${availableSubjects.length} مواد)</option>
            ${scopedClasses
              .map((cls) => {
                const subCnt = GradesConfigRepository.getSubjectRecordsForSectionCode(s, cls.code).length;
                return `<option value="${escapeHtml(cls.code)}" ${gradeFilter === cls.code ? 'selected' : ''}>${escapeHtml(cls.label)} (${subCnt} مواد)</option>`;
              })
              .join('')}
          </select>
          <select id="gb-schema-select" class="ctrl" aria-label="اختيار المادة">
            ${
              availableSubjects.length
                ? availableSubjects
                    .map((sub) => {
                      const breakdown = sub.cols.map((c) => `${c.label} ${c.max}`).join(' · ');
                      return `<option value="${escapeHtml(sub.key)}" ${activeSchemaKey === sub.key ? 'selected' : ''}>${escapeHtml(sub.name)} (${escapeHtml(breakdown)})</option>`;
                    })
                    .join('')
                : `<option value="">لا توجد مواد محددة لهذا الصف</option>`
            }
          </select>
        </div>
        <div class="stu-toolbar-end">
          <button type="button" class="btn btn-sm btn-primary" id="gb-quick-entry-btn">
            ${icon(isLocked ? 'eye' : 'plus', 14)}
            <span>${isLocked ? 'استعراض سريع' : 'رصد سريع'}</span>
          </button>
          ${primaryWorkflowBtn}
          <div class="stu-more-wrap">
            <button type="button" class="btn btn-sm" id="gb-more-btn" aria-haspopup="true" aria-expanded="false">
              <span>المزيد</span>
              ${icon('chevronDown', 13)}
            </button>
            <div class="stu-more-menu" id="gb-more-menu" role="menu">
              ${
                !isLocked
                  ? `<button type="button" class="stu-more-item" id="gb-voice-btn" role="menuitem">${icon('upload', 14)}<span>رصد صوتي / إملاء سريع</span></button>
                     <button type="button" class="stu-more-item" id="gb-sync-att-btn" role="menuitem">${icon('refresh', 14)}<span>سحب المواظبة من الحضور</span></button>`
                  : ''
              }
              ${
                isTeacher
                  ? `<button type="button" class="stu-more-item" id="gb-teacher-report-btn" role="menuitem">${icon('print', 14)}<span>تقرير أعمالي</span></button>`
                  : `<button type="button" class="stu-more-item" id="gb-annual-sheet-btn" role="menuitem">${icon('print', 14)}<span>كشف أعمال السنة الرسمي</span></button>
                     <button type="button" class="stu-more-item" id="gb-manage-subjects-btn" role="menuitem">${icon('textbooks', 14)}<span>إدارة الصفوف والمواد</span></button>
                     <div class="stu-more-field">
                       <label for="gb-rounding-select">سياسة جبر الكسور</label>
                       <select id="gb-rounding-select" class="ctrl" aria-label="سياسة الجبر">
                         <option value="ceil" ${s.gradebookRounding === 'ceil' ? 'selected' : ''}>جبر للأعلى (14.5 → 15)</option>
                         <option value="exact" ${s.gradebookRounding === 'exact' ? 'selected' : ''}>إبقاء الكسور عشرية</option>
                       </select>
                     </div>`
              }
            </div>
          </div>
        </div>
      </div>

      <div class="meta-line compact-legend">
        <span>Enter أو الأسهم للتنقل الرأسي</span><span class="meta-sep">·</span>
        <span class="status-danger">غ: غائب (=0)</span><span class="meta-sep">·</span>
        <span class="status-warning">ع: بعذر (تعويضي)</span><span class="meta-sep">·</span>
        <span class="status-purple">م: معفى</span>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th class="sticky-right">الطالب ومزامنة الحضور</th>
              <th>الشهر السابق</th>
              ${schema.cols
                .map(
                  (c) => `
                <th style="text-align: center;">
                  <div>${escapeHtml(c.label)} / ${c.max}</div>
                  ${
                    c.bulk && !isLocked
                      ? `<button type="button" class="btn btn-sm" style="min-height: 22px; padding: 1px 7px; margin-top: 3px;" data-bulk-col="${c.key}" data-bulk-max="${c.max}">الكل ${c.max}</button>`
                      : ''
                  }
                </th>
              `
                )
                .join('')}
              <th class="sticky-left">المحصلة النهائية</th>
            </tr>
          </thead>
          <tbody>
            ${enrichedRows
              .map(({ row, st, scores, res, attStats }, rIdx) => {
                const name = st?.name || row.studentId;
                const writtenNum = Number(scores.written);
                const suddenDrop = !Number.isNaN(writtenNum) && scores.written !== '' && row.prevWritten - writtenNum >= 8;

                return `
                <tr class="stu-row-compact ${res.isAtRisk ? 'row-alert' : ''}">
                  <td class="sticky-right">
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                      <button type="button" class="student-link-btn" data-open-student="${escapeHtml(row.studentId)}">${escapeHtml(name)}</button>
                      <button type="button" class="btn btn-sm" style="min-height:22px; padding:1px 6px; font-size:0.72rem;" data-gb-qe-student="${escapeHtml(row.studentId)}">${isLocked ? 'عرض' : 'رصد'}</button>
                    </div>
                    <div class="meta-line">
                      <span class="tabular-nums">حضور الشهر: ${attStats.pct}%</span>
                      ${attStats.examAbsent ? `<span class="meta-sep">·</span><span class="status-danger">غاب يوم الاختبار</span>` : ''}
                      ${suddenDrop ? `<span class="meta-sep">·</span><span class="status-warning">هبوط مفاجئ</span>` : ''}
                    </div>
                    ${
                      !isLocked
                        ? (() => {
                            const tagCounts = teacherPortalStore.getStudentTagCounts(row.studentId, activeSchemaKey);
                            return `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">
                              ${BEHAVIOR_TAGS.map((t) => {
                                const cnt = tagCounts[t.kind] || 0;
                                return `<button type="button" class="btn btn-sm" style="min-height:22px; padding:1px 6px; font-size:0.72rem;" data-btag-student="${escapeHtml(row.studentId)}" data-btag-class="${escapeHtml(st?.grade || '')}" data-btag-kind="${t.kind}" title="${escapeHtml(t.label)}">${escapeHtml(t.shortLabel)}${cnt > 0 ? ` (${cnt})` : ''}</button>`;
                              }).join('')}
                            </div>`;
                          })()
                        : ''
                    }
                  </td>
                  <td class="tabular-nums">${row.prevWritten} / 20</td>
                  ${schema.cols
                    .map((c, cIdx) => {
                      const val = scores[c.key] ?? '';
                      const hist = row.history[c.key];
                      const styleTint =
                        val === 'غ'
                          ? 'border-color: var(--danger); color: var(--danger);'
                          : val === 'ع'
                            ? 'border-color: var(--warning); color: var(--warning);'
                            : val === 'م'
                              ? 'border-color: var(--purple); color: var(--purple);'
                              : '';
                      return `
                      <td style="text-align: center;">
                        <input
                          type="text"
                          class="score-input"
                          style="${styleTint}"
                          data-gb-row="${rIdx}"
                          data-gb-col="${cIdx}"
                          data-gb-student="${row.studentId}"
                          data-gb-key="${c.key}"
                          data-gb-max="${c.max}"
                          value="${escapeHtml(val)}"
                          placeholder="—"
                          ${isLocked ? 'disabled' : ''}
                          aria-label="${escapeHtml(name)} - ${escapeHtml(c.label)}"
                          title="${hist ? escapeHtml(hist) : ''}"
                        />
                      </td>
                    `;
                    })
                    .join('')}
                  <td class="sticky-left" style="text-align: center;">
                    <strong class="tabular-nums ${res.isAtRisk ? 'status-danger' : ''}" dir="ltr" style="display:inline-block;">${res.earned} / ${res.max}</strong>
                    <div class="meta-line" style="justify-content: center;">
                      ${
                        res.hasMakeup
                          ? `<span class="status-warning">تعويضي (ع)</span>`
                          : `<span class="${res.isAtRisk ? 'status-danger' : 'status-success'} tabular-nums">${res.pct}%</span>`
                      }
                      <button type="button" class="btn btn-sm" style="min-height: 24px; padding: 1px 6px;" data-slip-student="${row.studentId}">إشعار</button>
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

  // More dropdown toggle & outside click / Escape cleanup
  const moreBtn = document.getElementById('gb-more-btn');
  const moreMenu = document.getElementById('gb-more-menu');
  const closeMoreMenu = () => {
    moreMenu?.classList.remove('open');
    moreBtn?.setAttribute('aria-expanded', 'false');
  };
  moreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = !moreMenu?.classList.contains('open');
    moreMenu?.classList.toggle('open', willOpen);
    moreBtn.setAttribute('aria-expanded', String(willOpen));
  });
  moreMenu?.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('select, label, .stu-more-field')) {
      e.stopPropagation();
    }
  });
  const onDocClick = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (!moreMenu?.contains(target) && !moreBtn?.contains(target)) {
      closeMoreMenu();
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeMoreMenu();
  };
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKeyDown);
  const unregister = registerViewCleanup(() => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKeyDown);
  });
  activeMenuCleanup = () => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKeyDown);
    unregister();
  };

  document.getElementById('gb-grade-select')?.addEventListener('change', (e) => {
    gradeFilter = (e.target as HTMLSelectElement).value;
    const validSubs =
      gradeFilter === 'all'
        ? getSubjectsForGrade(store.state.subjects, gradeFilter)
        : GradesConfigRepository.getSubjectRecordsForSectionCode(store.state, gradeFilter);
    if (validSubs.length && !validSubs.some((x) => x.key === store.state.gradebookSchemaKey)) {
      store.update((draft) => {
        draft.gradebookSchemaKey = validSubs[0].key;
      });
    } else {
      renderGradebookView(container);
    }
  });

  document.getElementById('gb-schema-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (!val) return;
    store.update((draft) => {
      draft.gradebookSchemaKey = val;
    });
  });

  document.getElementById('gb-annual-sheet-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    selectReportTemplatePreset('c7');
    store.navigate('reports');
  });

  document.getElementById('gb-teacher-report-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    store.navigate('reports');
  });

  // 1-tap behavior & participation tags
  container.querySelectorAll<HTMLButtonElement>('[data-btag-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const studentId = btn.dataset.btagStudent!;
      const classCode = btn.dataset.btagClass || '';
      const kind = btn.dataset.btagKind as BehaviorTagKind;
      const meta = BEHAVIOR_TAGS.find((t) => t.kind === kind);
      teacherPortalStore.recordBehaviorTag({
        studentId,
        classCode,
        subjectKey: activeSchemaKey,
        kind,
      });
      store.update((draft) => {
        draft.offlineQueueCount += 1;
        const row = draft.gradebookRows.find((r) => r.studentId === studentId);
        if (row && meta) {
          if (!row.scores[activeSchemaKey]) row.scores[activeSchemaKey] = {};
          const discCol = schema.cols.find((c) => c.key === 'discipline');
          if (discCol) {
            const cur = Number(row.scores[activeSchemaKey].discipline);
            const base = Number.isNaN(cur) || row.scores[activeSchemaKey].discipline === '' ? discCol.max : cur;
            row.scores[activeSchemaKey].discipline = Math.max(0, Math.min(discCol.max, Math.round((base + meta.delta) * 2) / 2));
          }
        }
      });
      showToast(`تم تسجيل "${meta?.label || ''}" وتحديث رصيد المواظبة`);
    });
  });

  // Voice Quick-Entry / Arabic Dictation modal
  document.getElementById('gb-voice-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    const defaultCol = schema.cols[0];
    openModal(
      'الرصد الصوتي والإملاء السريع للدرجات',
      `
        <div class="form-field">
          <label for="gb-voice-col">العمود المستهدف</label>
          <select id="gb-voice-col" class="ctrl">
            ${schema.cols.map((c) => `<option value="${escapeHtml(c.key)}" data-max="${c.max}">${escapeHtml(c.label)} (من ${c.max})</option>`).join('')}
          </select>
        </div>
        <div class="form-field">
          <label for="gb-voice-text">انطق أو اكتب مثال: "عمر طارق ثمانية عشر" أو "1001 غائب"</label>
          <div style="display:flex; gap:8px;">
            <input id="gb-voice-text" type="text" class="ctrl" style="flex:1;" placeholder="مثال: ياسر علي 19 ونص" />
            <button type="button" class="btn btn-primary btn-sm" id="gb-voice-mic-btn">تسجيل صوتي</button>
          </div>
        </div>
        <div id="gb-voice-preview" class="meta-line" style="min-height:24px;"></div>
        <div class="toolbar-group" style="margin-top:8px;">
          <button type="button" class="btn btn-success btn-sm" id="gb-voice-apply-btn" disabled>اعتماد وتطبيق الدرجة</button>
        </div>
      `,
      '520px'
    );

    const colSel = document.getElementById('gb-voice-col') as HTMLSelectElement | null;
    const textInput = document.getElementById('gb-voice-text') as HTMLInputElement | null;
    const previewEl = document.getElementById('gb-voice-preview');
    const applyBtn = document.getElementById('gb-voice-apply-btn') as HTMLButtonElement | null;
    const micBtn = document.getElementById('gb-voice-mic-btn');
    let pending: { studentId: string; colKey: string; value: GradeCellValue; name: string } | null = null;

    const evaluate = () => {
      if (!colSel || !textInput || !previewEl || !applyBtn) return;
      const opt = colSel.selectedOptions[0];
      const maxVal = Number(opt?.dataset.max || defaultCol.max);
      const res = parseArabicVoiceScoreEntry(textInput.value, scopedStudents, maxVal);
      if (res.ok && res.studentId && res.value !== undefined) {
        pending = { studentId: res.studentId, colKey: colSel.value, value: res.value, name: res.studentName || '' };
        previewEl.className = 'status-text status-success';
        previewEl.textContent = `المطابقة: ${res.studentName} ← الدرجة: ${res.value} / ${maxVal}`;
        applyBtn.disabled = false;
      } else {
        pending = null;
        previewEl.className = 'meta-line status-warning';
        previewEl.textContent = textInput.value.trim() ? res.error || '' : '';
        applyBtn.disabled = true;
      }
    };

    textInput?.addEventListener('input', evaluate);
    colSel?.addEventListener('change', evaluate);

    micBtn?.addEventListener('click', () => {
      const win = window as unknown as {
        SpeechRecognition?: new () => { lang: string; interimResults: boolean; maxAlternatives: number; onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: () => void; start: () => void };
        webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; maxAlternatives: number; onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: () => void; start: () => void };
      };
      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechCtor) {
        showToast('متصفحك لا يدعم الميكروفون مباشرة — يمكنك الكتابة السريعة في الحقل أعلاه');
        textInput?.focus();
        return;
      }
      const recog = new SpeechCtor();
      recog.lang = 'ar-SA';
      recog.interimResults = false;
      recog.maxAlternatives = 1;
      showToast('جاري الاستماع... انطق اسم الطالب والدرجة');
      recog.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (textInput) textInput.value = transcript;
        evaluate();
      };
      recog.onerror = () => {
        showToast('تعذر التقاط الصوت — تأكد من صلاحية الميكروفون أو اكتب النص');
      };
      recog.start();
    });

    applyBtn?.addEventListener('click', () => {
      if (!pending) return;
      const p = pending;
      store.update((draft) => {
        draft.offlineQueueCount += 1;
        const row = draft.gradebookRows.find((r) => r.studentId === p.studentId);
        if (!row) return;
        if (!row.scores[activeSchemaKey]) row.scores[activeSchemaKey] = {};
        row.scores[activeSchemaKey][p.colKey] = p.value;
        row.history[p.colKey] = `رصد سريع بالإملاء (${p.value})`;
      });
      closeModal();
      showToast(`تم رصد ${p.value} للطالب ${p.name}`);
    });
  });

  document.getElementById('gb-manage-subjects-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    store.navigate('gradesManagement');
  });

  document.getElementById('gb-rounding-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value as 'ceil' | 'exact';
    closeMoreMenu();
    store.update((draft) => {
      draft.gradebookRounding = val;
    });
  });

  document.getElementById('gb-sync-att-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    store.update((draft) => {
      const dynHolidays = getSchoolMonthHolidayDays(draft.schoolCalendar, draft.selectedAttendanceDate);
      for (const row of draft.gradebookRows) {
        const st = draft.students.find((x) => x.id === row.studentId);
        const rec = draft.attendance[row.studentId]?.records || {};
        const stats = st ? calcAttendanceStats(st, rec, undefined, undefined, dynHolidays) : { pct: 100 };
        const disc = Math.round(((stats.pct / 100) * 5) * 2) / 2;
        if (!row.scores[activeSchemaKey]) row.scores[activeSchemaKey] = {};
        row.scores[activeSchemaKey].discipline = disc;
      }
      store.addAudit(false, 'سحب درجات المواظبة من دفتر الحضور', schema.name, '—', 'تحديث آلي', 'مزامنة الحضور الشهري');
    });
    showToast('تم احتساب وسحب درجات المواظبة من سجل الحضور');
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bulk-col]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colKey = btn.dataset.bulkCol!;
      const max = Number(btn.dataset.bulkMax);
      store.update((draft) => {
        for (const row of draft.gradebookRows) {
          if (!row.scores[activeSchemaKey]) row.scores[activeSchemaKey] = {};
          const map = row.scores[activeSchemaKey];
          if (map[colKey] !== 'م') map[colKey] = max;
        }
      });
      showToast(`تم منح الدرجة الكاملة (${max}) لجميع الطلاب`);
    });
  });

  container.querySelectorAll<HTMLInputElement>('.score-input').forEach((input) => {
    input.addEventListener('change', () => {
      const studentId = input.dataset.gbStudent!;
      const colKey = input.dataset.gbKey!;
      const max = Number(input.dataset.gbMax);
      const raw = input.value.trim();

      let parsed: GradeCellValue;
      if (raw === '' || raw === 'غ' || raw === 'ع' || raw === 'م') {
        parsed = raw;
      } else {
        const num = Number(raw);
        if (Number.isNaN(num) || num < 0 || num > max) {
          showToast(`القيمة المسموحة بين 0 و ${max} أو الرموز (غ، ع، م)`);
          renderGradebookView(container);
          return;
        }
        parsed = num;
      }

      store.update((draft) => {
        const row = draft.gradebookRows.find((r) => r.studentId === studentId);
        if (!row) return;
        if (!row.scores[activeSchemaKey]) row.scores[activeSchemaKey] = {};
        const oldVal = row.scores[activeSchemaKey][colKey];
        row.scores[activeSchemaKey][colKey] = parsed;
        if (oldVal !== '' && oldVal !== parsed) {
          row.history[colKey] = `عُدلت من (${oldVal}) إلى (${parsed})`;
        }
      });
    });

    input.addEventListener('keydown', (e) => {
      const r = Number(input.dataset.gbRow);
      const c = Number(input.dataset.gbCol);
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = container.querySelector<HTMLInputElement>(`[data-gb-row="${r + 1}"][data-gb-col="${c}"]`);
        next?.focus();
        next?.select();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = container.querySelector<HTMLInputElement>(`[data-gb-row="${r - 1}"][data-gb-col="${c}"]`);
        prev?.focus();
        prev?.select();
      }
    });
  });

  document.getElementById('gb-submit-btn')?.addEventListener('click', () => {
    const hasEmpty = enrichedRows.some((r) => r.res.hasEmpty);
    if (hasEmpty) {
      showToast('لا يمكن الاعتماد مع وجود خلايا فارغة غير مرصودة');
      return;
    }
    store.update((draft) => {
      draft.gradebookWorkflow = 'submitted';
      store.addAudit(false, 'اعتماد دفتر الدرجات الشهري', schema.name, 'مسودة', 'مُعتمد من المعلم', 'اكتمال الرصد');
    });
    showToast('تم إرسال الكشف للاعتماد');
  });

  document.getElementById('gb-lock-btn')?.addEventListener('click', () => {
    store.update((draft) => {
      draft.gradebookWorkflow = 'locked';
      store.addAudit(true, 'قفل دفتر الدرجات الشهري نهائياً', schema.name, 'مُعتمد', 'مقفل', 'قفل الكنترول');
    });
    showToast('تم قفل الكشف نهائياً');
  });

  document.getElementById('gb-unlock-btn')?.addEventListener('click', () => {
    openModal(
      'طلب فتح تعديل كشف مقفل',
      `
        <div class="form-field">
          <label for="gb-unlock-reason">سبب التعديل الإلزامي</label>
          <input id="gb-unlock-reason" type="text" class="ctrl" placeholder="إعادة تصحيح سؤال..." />
        </div>
        <button type="button" class="btn btn-primary" id="gb-unlock-confirm">تأكيد فتح التعديل</button>
      `
    );
    document.getElementById('gb-unlock-confirm')?.addEventListener('click', () => {
      const reason = (document.getElementById('gb-unlock-reason') as HTMLInputElement).value.trim();
      if (!reason) {
        showToast('يجب إدخال السبب الإلزامي');
        return;
      }
      store.update((draft) => {
        draft.gradebookWorkflow = 'draft';
        store.addAudit(true, 'فتح تعديل دفتر درجات مقفل', schema.name, 'مقفل', 'مفتوح للمراجعة', reason);
      });
      closeModal();
      showToast('تم فك القفل وتوثيق السبب في سجل التدقيق');
    });
  });

  const openGradebookQuickEntry = (initialStudentId?: string) => {
    const qeItems = enrichedRows.map((it) => ({
      id: it.row.studentId,
      label: it.st?.name || it.row.studentId,
      sublabel: `${it.st?.grade || '—'} · حضور ${it.attStats.pct}%`,
      searchText: `${it.row.studentId} ${it.st?.seat || ''}`,
      data: it.row.studentId,
    }));

    openQuickEntryModal<string>({
      title: `${isLocked ? 'استعراض' : 'رصد'} درجات: ${schema.name}`,
      items: qeItems,
      initialId: initialStudentId,
      searchPlaceholder: 'ابحث باسم الطالب أو رقم الجلوس...',
      saveLabel: 'حفظ',
      saveNextLabel: 'حفظ والتالي',
      readOnly: isLocked,
      getHeaderMeta: (item) => {
        const liveRow = store.state.gradebookRows.find((r) => r.studentId === item.data);
        const liveScores = liveRow?.scores[activeSchemaKey] || {};
        const liveRes = calcGradebookResult(liveScores, schema.cols, store.state.gradebookRounding);
        return `<strong class="tabular-nums ${liveRes.isAtRisk ? 'status-danger' : 'status-success'}" id="gb-qe-live-total">${liveRes.earned} / ${liveRes.max} (${liveRes.pct}%)</strong>`;
      },
      renderBody: (item) => {
        const liveRow = store.state.gradebookRows.find((r) => r.studentId === item.data);
        const liveScores = liveRow?.scores[activeSchemaKey] || {};
        const fieldsHtml = schema.cols
          .map((c) => {
            const val = liveScores[c.key] ?? '';
            return `
              <div class="qe-field-row" data-qe-col-wrap="${escapeHtml(c.key)}" data-qe-max="${c.max}">
                <div>
                  <strong style="font-size:var(--text-sm);">${escapeHtml(c.label)}</strong>
                  <div class="meta-line tabular-nums">من ${c.max}</div>
                </div>
                <input
                  type="text"
                  class="ctrl tabular-nums"
                  style="min-height:34px; text-align:center;"
                  data-qe-score-input="${escapeHtml(c.key)}"
                  value="${escapeHtml(val)}"
                  placeholder="—"
                  ${isLocked ? 'disabled' : ''}
                  aria-label="${escapeHtml(c.label)}"
                />
                <div class="qe-chip-group">
                  ${
                    !isLocked
                      ? `
                        <button type="button" class="qe-chip" data-qe-set-col="${escapeHtml(c.key)}" data-qe-set-val="${c.max}" title="الدرجة الكاملة">${c.max}</button>
                        <button type="button" class="qe-chip is-danger ${val === 'غ' ? 'active' : ''}" data-qe-set-col="${escapeHtml(c.key)}" data-qe-set-val="غ" title="غائب">غ</button>
                        <button type="button" class="qe-chip is-warn ${val === 'ع' ? 'active' : ''}" data-qe-set-col="${escapeHtml(c.key)}" data-qe-set-val="ع" title="بعذر">ع</button>
                        <button type="button" class="qe-chip ${val === 'م' ? 'active' : ''}" data-qe-set-col="${escapeHtml(c.key)}" data-qe-set-val="م" title="معفى">م</button>
                      `
                      : ''
                  }
                </div>
              </div>
            `;
          })
          .join('');

        const tagCounts = teacherPortalStore.getStudentTagCounts(item.data, activeSchemaKey);
        const stObj = scopedStudents.find((x) => x.id === item.data);
        const tagsHtml = !isLocked
          ? `
            <div style="display:flex; flex-direction:column; gap:4px; padding-top:4px;">
              <span class="meta-line">وسوم سريعة (تُحدّث المواظبة):</span>
              <div class="qe-chip-group">
                ${BEHAVIOR_TAGS.map((t) => {
                  const cnt = tagCounts[t.kind] || 0;
                  return `<button type="button" class="btn btn-sm" style="min-height:26px; padding:2px 8px; font-size:0.74rem;" data-qe-btag="${t.kind}" data-qe-class="${escapeHtml(stObj?.grade || '')}">${escapeHtml(t.shortLabel)}${cnt > 0 ? ` (${cnt})` : ''}</button>`;
                }).join('')}
              </div>
            </div>
          `
          : '';

        return `${fieldsHtml}${tagsHtml}`;
      },
      bindBody: (bodyEl, item, controls) => {
        const updateLivePreview = () => {
          const tempScores: Record<string, GradeCellValue> = {};
          bodyEl.querySelectorAll<HTMLInputElement>('[data-qe-score-input]').forEach((inp) => {
            const raw = inp.value.trim();
            if (raw === '' || raw === 'غ' || raw === 'ع' || raw === 'م') {
              tempScores[inp.dataset.qeScoreInput!] = raw;
            } else {
              const n = Number(raw);
              if (!Number.isNaN(n)) tempScores[inp.dataset.qeScoreInput!] = n;
            }
          });
          const res = calcGradebookResult(tempScores, schema.cols, store.state.gradebookRounding);
          const totalEl = document.getElementById('gb-qe-live-total');
          if (totalEl) {
            totalEl.textContent = `${res.earned} / ${res.max} (${res.pct}%)`;
            totalEl.className = `tabular-nums ${res.isAtRisk ? 'status-danger' : 'status-success'}`;
          }
        };

        bodyEl.querySelectorAll<HTMLInputElement>('[data-qe-score-input]').forEach((inp) => {
          inp.addEventListener('input', updateLivePreview);
        });

        bodyEl.querySelectorAll<HTMLButtonElement>('[data-qe-set-col]').forEach((chip) => {
          chip.addEventListener('click', () => {
            const colKey = chip.dataset.qeSetCol!;
            const val = chip.dataset.qeSetVal!;
            const inp = bodyEl.querySelector<HTMLInputElement>(`[data-qe-score-input="${colKey}"]`);
            if (inp) inp.value = val;
            bodyEl.querySelectorAll<HTMLButtonElement>(`[data-qe-set-col="${colKey}"]`).forEach((p) => {
              p.classList.toggle('active', p.dataset.qeSetVal === val && (val === 'غ' || val === 'ع' || val === 'م'));
            });
            updateLivePreview();
          });
        });

        bodyEl.querySelectorAll<HTMLButtonElement>('[data-qe-btag]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const kind = btn.dataset.qeBtag as BehaviorTagKind;
            const meta = BEHAVIOR_TAGS.find((t) => t.kind === kind);
            teacherPortalStore.recordBehaviorTag({
              studentId: item.data,
              classCode: btn.dataset.qeClass || '',
              subjectKey: activeSchemaKey,
              kind,
            });
            store.update((draft) => {
              draft.offlineQueueCount += 1;
              const row = draft.gradebookRows.find((r) => r.studentId === item.data);
              if (row && meta) {
                if (!row.scores[activeSchemaKey]) row.scores[activeSchemaKey] = {};
                const discCol = schema.cols.find((c) => c.key === 'discipline');
                if (discCol) {
                  const cur = Number(row.scores[activeSchemaKey].discipline);
                  const base = Number.isNaN(cur) || row.scores[activeSchemaKey].discipline === '' ? discCol.max : cur;
                  row.scores[activeSchemaKey].discipline = Math.max(0, Math.min(discCol.max, Math.round((base + meta.delta) * 2) / 2));
                }
              }
            });
            controls.rerenderCurrent();
            controls.setNotice(`تم تسجيل "${meta?.label || ''}"`, 'success');
          });
        });
      },
      onSave: (item, bodyEl) => {
        const parsedMap: Record<string, GradeCellValue> = {};
        for (const c of schema.cols) {
          const inp = bodyEl.querySelector<HTMLInputElement>(`[data-qe-score-input="${c.key}"]`);
          const raw = (inp?.value ?? '').trim();
          if (raw === '' || raw === 'غ' || raw === 'ع' || raw === 'م') {
            parsedMap[c.key] = raw;
          } else {
            const num = Number(raw);
            if (Number.isNaN(num) || num < 0 || num > c.max) {
              return { ok: false, error: `قيمة "${c.label}" يجب أن تكون بين 0 و ${c.max} أو (غ، ع، م)` };
            }
            parsedMap[c.key] = num;
          }
        }
        store.update((draft) => {
          const row = draft.gradebookRows.find((r) => r.studentId === item.data);
          if (!row) return;
          if (!row.scores[activeSchemaKey]) row.scores[activeSchemaKey] = {};
          for (const c of schema.cols) {
            const oldVal = row.scores[activeSchemaKey][c.key];
            const nextVal = parsedMap[c.key];
            row.scores[activeSchemaKey][c.key] = nextVal;
            if (oldVal !== '' && oldVal !== nextVal) {
              row.history[c.key] = `عُدلت من (${oldVal}) إلى (${nextVal})`;
            }
          }
        });
        return { ok: true, message: `تم حفظ درجات ${item.label}` };
      },
    });
  };

  document.getElementById('gb-quick-entry-btn')?.addEventListener('click', () => {
    openGradebookQuickEntry();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-gb-qe-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openGradebookQuickEntry(btn.dataset.gbQeStudent);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-slip-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.slipStudent!;
      const item = enrichedRows.find((x) => x.row.studentId === id);
      if (!item || !item.st) return;
      openTeacherWhatsAppModal({
        student: item.st,
        kind: item.res.isAtRisk ? 'grade' : item.res.pct >= 85 ? 'praise' : 'grade',
        subjectName: schema.name,
        earned: item.res.earned,
        max: item.res.max,
        pct: item.res.pct,
      });
    });
  });
}
