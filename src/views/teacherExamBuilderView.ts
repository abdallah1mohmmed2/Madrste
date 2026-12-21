import {
  EXAM_STATUS_LABELS,
  EXAM_TYPE_LABELS,
  QUESTION_TYPE_LABELS,
  buildExamPaperPrintHtml,
  computeExamPaperTotalMarks,
  sanitizeExternalUrl,
} from '../core/academicExpansionLogic';
import {
  cloudAssets,
  compressImageFileToDataUrl,
  readValidatedPdfFile,
} from '../core/cloudAssets';
import { formatAssetSizeKb } from '../core/cloudAssetsLogic';
import { GradesConfigRepository } from '../core/gradesConfigRepository';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import {
  filterGradeLevelsForTeacher,
  filterSubjectsForTeacher,
} from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import type {
  ExamPaper,
  ExamPaperType,
  ExamQuestion,
  ExamQuestionType,
} from '../core/types';

let selectedPaperId: string | null = null;
let draftPaper: ExamPaper | null = null;

function getScopedOptions() {
  const s = store.state;
  const identity = teacherPortalStore.getActiveIdentity();
  const isTeacher = teacherPortalStore.isTeacherMode();
  const allGrades = GradesConfigRepository.getActiveGradeLevels(s);
  const gradePool = allGrades.length ? allGrades : s.gradeLevels;
  const grades = filterGradeLevelsForTeacher(gradePool, s.sections, identity, isTeacher);
  const subjects = filterSubjectsForTeacher(s.subjectCatalog, identity, isTeacher);
  const allowedGradeIds = new Set(grades.map((g) => g.id));
  const allowedSubKeys = new Set(subjects.map((x) => x.key));
  const papers = isTeacher
    ? s.examPapers.filter(
        (p) =>
          p.teacherId === identity.staffId ||
          (allowedGradeIds.has(p.gradeLevelId) && allowedSubKeys.has(p.subjectKey))
      )
    : s.examPapers;
  return { identity, isTeacher, grades, subjects, papers };
}

function createEmptyPaper(): ExamPaper {
  const s = store.state;
  const { identity, grades, subjects } = getScopedOptions();
  const firstGrade = grades[0] || s.gradeLevels[0];
  const firstSub = subjects[0] || s.subjectCatalog[0];

  return {
    id: `EXP-${Date.now()}`,
    gradeLevelId: firstGrade?.id || 'GRD-10',
    subjectKey: firstSub?.key || 'math',
    teacherId: identity.staffId || 'EMP-129',
    teacherName: identity.displayName || 'معلم المادة',
    type: 'monthly',
    title: '',
    termLabel: 'الفصل الدراسي الأول',
    durationMinutes: 45,
    maxScore: 20,
    status: 'draft',
    questions: [],
    updatedAt: new Date().toISOString().slice(0, 10),
  };
}

function clonePaper(p: ExamPaper): ExamPaper {
  return {
    ...p,
    questions: p.questions.map((q) => ({
      ...q,
      options: q.options ? [...q.options] : undefined,
    })),
  };
}

function ensureDraft(): ExamPaper {
  const { papers } = getScopedOptions();
  if (draftPaper) return draftPaper;
  if (selectedPaperId) {
    const found = papers.find((p) => p.id === selectedPaperId);
    if (found) {
      draftPaper = clonePaper(found);
      return draftPaper;
    }
  }
  const existing = papers[0];
  if (existing) {
    selectedPaperId = existing.id;
    draftPaper = clonePaper(existing);
    return draftPaper;
  }
  draftPaper = createEmptyPaper();
  selectedPaperId = draftPaper.id;
  return draftPaper;
}

export function renderTeacherExamBuilderView(container: HTMLElement): void {
  const s = store.state;
  const { grades: gradeOptions, subjects: subjectOptions, papers: visiblePapers, isTeacher } = getScopedOptions();
  const paper = ensureDraft();
  const totalMarks = computeExamPaperTotalMarks(paper);
  const diff = paper.maxScore - totalMarks;
  const isBalanced = paper.questions.length > 0 && Math.abs(diff) < 0.01;
  const subName =
    s.subjectCatalog.find((x) => x.key === paper.subjectKey)?.name || paper.subjectKey;
  const gradeName =
    s.gradeLevels.find((g) => g.id === paper.gradeLevelId)?.name || paper.gradeLevelId;
  const attachHref = sanitizeExternalUrl(paper.attachmentUrl);
  const cloudDoc = cloudAssets.getAsset('teacher_doc', `exam__${paper.id}`);

  const statusCls =
    paper.status === 'approved'
      ? 'status-success'
      : paper.status === 'revision_requested'
        ? 'status-danger'
        : paper.status === 'submitted'
          ? 'status-info'
          : 'meta-line';

  const paperSelectOptions = visiblePapers
    .map((p) => {
      const pSub = s.subjectCatalog.find((x) => x.key === p.subjectKey)?.name || p.subjectKey;
      const pGrade = s.gradeLevels.find((g) => g.id === p.gradeLevelId)?.name || '';
      return `<option value="${escapeHtml(p.id)}" ${p.id === paper.id ? 'selected' : ''}>${escapeHtml(p.title || 'اختبار بدون عنوان')} · ${escapeHtml(pSub)} · ${escapeHtml(pGrade)} (${escapeHtml(EXAM_STATUS_LABELS[p.status])})</option>`;
    })
    .join('');

  container.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:14px;">
      <!-- Compact Saved Papers Dropdown Bar -->
      <section class="surface-card" style="padding:12px 16px;" aria-label="أوراق الاختبارات المحفوظة">
        <div class="toolbar" style="align-items:flex-end; gap:12px;">
          <div class="form-field" style="flex:1; min-width:260px;">
            <label for="eb-paper-select">ورقة الاختبار (${visiblePapers.length} ${isTeacher ? '· مقتصرة على صفوفك وموادك' : '· محفوظة'})</label>
            <select id="eb-paper-select" class="ctrl" aria-label="اختيار ورقة اختبار محفوظة">
              ${
                !visiblePapers.length
                  ? `<option value="">— مسودة جديدة (لا توجد أوراق محفوظة) —</option>`
                  : `<option value="__draft__" ${!visiblePapers.some((p) => p.id === paper.id) ? 'selected' : ''}>— مسودة جديدة غير محفوظة —</option>${paperSelectOptions}`
              }
            </select>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="eb-new-paper-btn">
            ${icon('plus', 14)}
            <span>اختبار جديد</span>
          </button>
        </div>
      </section>

      <!-- Full-width Exam builder editor -->
      <section class="surface-card gm-detail-pane" aria-label="محرر ورقة الاختبار">
        <header class="gm-detail-header">
          <div>
            <div class="gm-detail-title-row">
              <h2 class="section-title">إعداد ورقة اختبار رسمية</h2>
              <span class="gm-status-inline ${statusCls}">${escapeHtml(EXAM_STATUS_LABELS[paper.status])}</span>
            </div>
            <div class="meta-line" style="margin-top:4px;">
              <span>المجموع الحالي للأسئلة: <strong class="tabular-nums ${isBalanced ? 'status-success' : paper.questions.length ? 'status-warning' : ''}">${totalMarks} / ${paper.maxScore}</strong></span>
              ${paper.questions.length && !isBalanced ? `<span class="meta-sep">·</span><span class="status-danger">${diff > 0 ? `متبقي ${diff} درجة` : `زيادة ${Math.abs(diff)} درجة`}</span>` : ''}
            </div>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="eb-settings-btn">إعدادات ومرفق الورقة</button>
            <button type="button" class="btn btn-sm" id="eb-print-btn">${icon('print', 14)}<span>تصدير PDF للطباعة</span></button>
            <button type="button" class="btn btn-sm" id="eb-save-draft-btn">حفظ مسودة</button>
            <button type="button" class="btn btn-primary btn-sm" id="eb-submit-btn">إرسال للاعتماد</button>
          </div>
        </header>

        ${
          paper.reviewerNote
            ? `<div class="notice-banner ${paper.status === 'approved' ? 'notice-success' : 'notice-warning'}">
                <span><strong>ملاحظة المراجع (${escapeHtml(paper.reviewedAt || '—')}):</strong> ${escapeHtml(paper.reviewerNote)}</span>
              </div>`
            : ''
        }

        <div class="desk-tile" style="gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${escapeHtml(paper.title || 'اختبار بدون عنوان — اضغط «إعدادات ومرفق الورقة»')}</strong>
              <div class="meta-line">
                <span>${escapeHtml(gradeName)}</span>
                <span class="meta-sep">·</span>
                <span>${escapeHtml(subName)}</span>
                <span class="meta-sep">·</span>
                <span>${escapeHtml(EXAM_TYPE_LABELS[paper.type])}</span>
                <span class="meta-sep">·</span>
                <span>${escapeHtml(paper.termLabel || '—')}</span>
                <span class="meta-sep">·</span>
                <span class="tabular-nums">${paper.durationMinutes} دقيقة</span>
                <span class="meta-sep">·</span>
                <span class="tabular-nums">العظمى: ${paper.maxScore}</span>
              </div>
            </div>
            <button type="button" class="btn btn-sm" id="eb-inline-edit-meta-btn">تعديل البيانات والمرفق</button>
          </div>
          ${
            cloudDoc || paper.attachmentName || attachHref
              ? `<div class="meta-line" style="border-top:1px solid var(--border-hairline); padding-top:6px; gap:10px; flex-wrap:wrap;">
                  ${cloudDoc ? `<span class="status-success">مرفق سحابي: <strong>${escapeHtml(cloudDoc.fileName)}</strong> (${formatAssetSizeKb(cloudDoc.sizeBytes)})</span>` : paper.attachmentName ? `<span>مرفق: <strong>${escapeHtml(paper.attachmentName)}</strong></span>` : ''}
                  ${cloudDoc ? `<a href="${cloudDoc.dataUrl}" download="${escapeHtml(cloudDoc.fileName)}" class="btn btn-sm">تنزيل الملف</a>` : ''}
                  ${attachHref ? `<a href="${escapeHtml(attachHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">معاينة الرابط</a>` : ''}
                </div>`
              : ''
          }
        </div>

        <div class="gm-tab-toolbar" style="margin-top:4px;">
          <strong style="font-size:var(--text-base);">الأسئلة (${paper.questions.length})</strong>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" data-eb-add-q="mcq">${icon('plus', 14)}<span>اختيار من متعدد</span></button>
            <button type="button" class="btn btn-sm" data-eb-add-q="true_false">${icon('plus', 14)}<span>صح / خطأ</span></button>
            <button type="button" class="btn btn-sm" data-eb-add-q="essay">${icon('plus', 14)}<span>مقالي</span></button>
          </div>
        </div>

        <div id="eb-error" class="notice-banner notice-danger" style="display:none;" role="alert"></div>

        <div class="gm-form-stack">
          ${
            !paper.questions.length
              ? `<div class="gm-empty-box">لم تُضف أسئلة بعد. اختر نوع السؤال بالأعلى لإضافته، أو أرفق ملف PDF/Word جاهزاً.</div>`
              : paper.questions
                  .map(
                    (q, idx) => `
                    <article class="gm-question-card" data-q-card="${escapeHtml(q.id)}">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                        <strong>السؤال ${idx + 1} · ${escapeHtml(QUESTION_TYPE_LABELS[q.type])}</strong>
                        <div class="toolbar-group">
                          <label class="gm-inline-field">
                            <span>الدرجة</span>
                            <input type="number" min="0.5" max="100" step="0.5" class="ctrl tabular-nums" style="width:78px;" data-q-marks="${escapeHtml(q.id)}" value="${q.marks}" />
                          </label>
                          <button type="button" class="btn btn-sm btn-danger" data-q-del="${escapeHtml(q.id)}">حذف</button>
                        </div>
                      </div>
                      <textarea class="ctrl" rows="2" data-q-prompt="${escapeHtml(q.id)}" placeholder="اكتب نص السؤال بوضوح...">${escapeHtml(q.prompt)}</textarea>
                      ${
                        q.type === 'mcq'
                          ? `<div class="gm-options-grid">
                              ${(q.options || ['', '', '', ''])
                                .map(
                                  (opt, oIdx) => `
                                  <input type="text" class="ctrl" data-q-opt="${escapeHtml(q.id)}" data-opt-idx="${oIdx}" value="${escapeHtml(opt)}" placeholder="الخيار ${['أ', 'ب', 'ج', 'د'][oIdx] || oIdx + 1}" />
                                `
                                )
                                .join('')}
                            </div>`
                          : ''
                      }
                      ${
                        q.type !== 'essay'
                          ? `<div class="form-field" style="max-width:260px;">
                              <label>الإجابة النموذجية (للمراجعة)</label>
                              ${
                                q.type === 'true_false'
                                  ? `<select class="ctrl" data-q-ans="${escapeHtml(q.id)}">
                                      <option value="صح" ${q.correctAnswer === 'صح' ? 'selected' : ''}>صح</option>
                                      <option value="خطأ" ${q.correctAnswer === 'خطأ' ? 'selected' : ''}>خطأ</option>
                                    </select>`
                                  : `<input type="text" class="ctrl" data-q-ans="${escapeHtml(q.id)}" value="${escapeHtml(q.correctAnswer || '')}" placeholder="مثال: 11" />`
                              }
                            </div>`
                          : ''
                      }
                    </article>
                  `
                  )
                  .join('')
          }
        </div>
      </section>
    </div>
  `;

  const openSettings = () => {
    const curCloudDoc = cloudAssets.getAsset('teacher_doc', `exam__${paper.id}`);
    const curAttachHref = sanitizeExternalUrl(paper.attachmentUrl);
    const dialog = openModal(
      'إعدادات ورقة الاختبار والمرفقات',
      `
        <div class="gm-form-stack">
          <div class="form-field">
            <label for="eb-title">عنوان ورقة الاختبار *</label>
            <input id="eb-title" type="text" class="ctrl" value="${escapeHtml(paper.title)}" placeholder="مثال: الاختبار النصفي لمادة الرياضيات — الأول الثانوي" />
          </div>
          <div class="gm-form-grid">
            <div class="form-field">
              <label for="eb-grade">الصف الدراسي</label>
              <select id="eb-grade" class="ctrl">
                ${gradeOptions.map((g) => `<option value="${escapeHtml(g.id)}" ${paper.gradeLevelId === g.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label for="eb-subject">المادة الدراسية</label>
              <select id="eb-subject" class="ctrl">
                ${(subjectOptions.length ? subjectOptions : s.subjectCatalog).map((sub) => `<option value="${escapeHtml(sub.key)}" ${paper.subjectKey === sub.key ? 'selected' : ''}>${escapeHtml(sub.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label for="eb-type">نوع الاختبار</label>
              <select id="eb-type" class="ctrl">
                <option value="monthly" ${paper.type === 'monthly' ? 'selected' : ''}>شهري</option>
                <option value="midterm" ${paper.type === 'midterm' ? 'selected' : ''}>نصفي (فصل أول)</option>
                <option value="final" ${paper.type === 'final' ? 'selected' : ''}>نهائي (فصل ثاني)</option>
              </select>
            </div>
          </div>
          <div class="gm-form-grid">
            <div class="form-field">
              <label for="eb-term">الفصل الدراسي</label>
              <input id="eb-term" type="text" class="ctrl" value="${escapeHtml(paper.termLabel)}" />
            </div>
            <div class="form-field">
              <label for="eb-duration">المدة (بالدقائق)</label>
              <input id="eb-duration" type="number" min="10" max="300" class="ctrl tabular-nums" value="${paper.durationMinutes}" />
            </div>
            <div class="form-field">
              <label for="eb-max">الدرجة الكلية للاختبار</label>
              <input id="eb-max" type="number" min="1" max="500" class="ctrl tabular-nums" value="${paper.maxScore}" />
            </div>
          </div>
          <div class="gm-breakdown-box">
            <div class="gm-breakdown-title" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <span>رفع/إرفاق ملف أسئلة جاهز (PDF أو صورة حتى 350 ك.ب)</span>
              <label class="btn btn-sm" style="cursor:pointer;">
                ${icon('upload', 14)}
                <span>رفع ملف PDF / صورة</span>
                <input type="file" id="eb-file-upload" accept="application/pdf,image/jpeg,image/png,image/webp" style="display:none;" />
              </label>
            </div>
            ${
              curCloudDoc
                ? `<div class="notice-banner notice-success" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                    <span>مرفق محفوظ: <strong>${escapeHtml(curCloudDoc.fileName)}</strong> (${formatAssetSizeKb(curCloudDoc.sizeBytes)})</span>
                    <button type="button" class="btn btn-sm btn-danger" id="eb-del-upload-btn">حذف المرفق</button>
                  </div>`
                : ''
            }
            <div class="gm-form-grid">
              <div class="form-field">
                <label for="eb-file-name">اسم الملف المرفق</label>
                <input id="eb-file-name" type="text" class="ctrl" value="${escapeHtml(paper.attachmentName || '')}" placeholder="مثال: اختبار_الرياضيات_ف1.pdf" />
              </div>
              <div class="form-field">
                <label for="eb-file-url">رابط خارجي بديل (اختياري https://)</label>
                <input id="eb-file-url" type="url" class="ctrl" value="${escapeHtml(paper.attachmentUrl || '')}" placeholder="https://..." />
                ${curAttachHref ? `<a href="${escapeHtml(curAttachHref)}" target="_blank" rel="noopener noreferrer" class="meta-line">معاينة الرابط الحالي</a>` : ''}
              </div>
            </div>
          </div>
          <div class="toolbar" style="justify-content:flex-end;">
            <button type="button" class="btn" id="eb-meta-cancel-btn">إغلاق</button>
            <button type="button" class="btn btn-primary" id="eb-meta-apply-btn">تطبيق البيانات</button>
          </div>
        </div>
      `,
      '680px'
    );
    if (!dialog) return;
    dialog.querySelector('#eb-meta-cancel-btn')?.addEventListener('click', closeModal);
    dialog.querySelector('#eb-meta-apply-btn')?.addEventListener('click', () => {
      paper.title = (dialog.querySelector('#eb-title') as HTMLInputElement).value;
      paper.gradeLevelId = (dialog.querySelector('#eb-grade') as HTMLSelectElement).value;
      paper.subjectKey = (dialog.querySelector('#eb-subject') as HTMLSelectElement).value;
      paper.type = (dialog.querySelector('#eb-type') as HTMLSelectElement).value as ExamPaperType;
      paper.termLabel = (dialog.querySelector('#eb-term') as HTMLInputElement).value;
      paper.durationMinutes = Number((dialog.querySelector('#eb-duration') as HTMLInputElement).value) || 45;
      paper.maxScore = Number((dialog.querySelector('#eb-max') as HTMLInputElement).value) || 20;
      paper.attachmentName = (dialog.querySelector('#eb-file-name') as HTMLInputElement).value;
      paper.attachmentUrl = (dialog.querySelector('#eb-file-url') as HTMLInputElement).value;
      closeModal();
      renderTeacherExamBuilderView(container);
    });
    dialog.querySelector('#eb-file-upload')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const processed =
          file.type === 'application/pdf'
            ? await readValidatedPdfFile(file)
            : await compressImageFileToDataUrl(file);
        const saved = await cloudAssets.putAsset({
          kind: 'teacher_doc',
          targetId: `exam__${paper.id}`,
          fileName: file.name,
          dataUrl: processed.dataUrl,
          width: processed.width,
          height: processed.height,
          meta: { paperId: paper.id, gradeLevelId: paper.gradeLevelId, subjectKey: paper.subjectKey },
        });
        if (!saved.ok) {
          showToast(saved.error || 'تعذر رفع الملف إلى السحابة.');
          return;
        }
        paper.attachmentName = file.name;
        closeModal();
        showToast(saved.synced ? 'تم رفع ملف الاختبار ومزامنته سحابياً' : 'تم حفظ ملف الاختبار محلياً (سيُرفع عند الاتصال)');
        renderTeacherExamBuilderView(container);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر قراءة الملف المرفق.');
      }
    });
    dialog.querySelector('#eb-del-upload-btn')?.addEventListener('click', async () => {
      await cloudAssets.deleteAsset('teacher_doc', `exam__${paper.id}`);
      paper.attachmentName = '';
      closeModal();
      showToast('تم حذف المرفق السحابي');
      renderTeacherExamBuilderView(container);
    });
  };
  document.getElementById('eb-settings-btn')?.addEventListener('click', openSettings);
  document.getElementById('eb-inline-edit-meta-btn')?.addEventListener('click', openSettings);

  // Question field updates
  container.querySelectorAll<HTMLTextAreaElement>('[data-q-prompt]').forEach((el) => {
    el.addEventListener('input', () => {
      const q = paper.questions.find((x) => x.id === el.dataset.qPrompt);
      if (q) q.prompt = el.value;
    });
  });
  container.querySelectorAll<HTMLInputElement>('[data-q-marks]').forEach((el) => {
    el.addEventListener('change', () => {
      const q = paper.questions.find((x) => x.id === el.dataset.qMarks);
      if (q) {
        q.marks = Math.max(0.5, Number(el.value) || 1);
        renderTeacherExamBuilderView(container);
      }
    });
  });
  container.querySelectorAll<HTMLInputElement>('[data-q-opt]').forEach((el) => {
    el.addEventListener('input', () => {
      const q = paper.questions.find((x) => x.id === el.dataset.qOpt);
      const idx = Number(el.dataset.optIdx);
      if (q && q.options && Number.isFinite(idx)) q.options[idx] = el.value;
    });
  });
  container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-q-ans]').forEach((el) => {
    el.addEventListener('change', () => {
      const q = paper.questions.find((x) => x.id === el.dataset.qAns);
      if (q) q.correctAnswer = el.value;
    });
    el.addEventListener('input', () => {
      const q = paper.questions.find((x) => x.id === el.dataset.qAns);
      if (q) q.correctAnswer = el.value;
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-q-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      paper.questions = paper.questions.filter((q) => q.id !== btn.dataset.qDel);
      renderTeacherExamBuilderView(container);
    });
  });

  // Add question
  container.querySelectorAll<HTMLButtonElement>('[data-eb-add-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.ebAddQ as ExamQuestionType;
      const newQ: ExamQuestion = {
        id: `Q-${Date.now()}`,
        type,
        prompt: '',
        marks: type === 'essay' ? 10 : 5,
        options: type === 'mcq' ? ['', '', '', ''] : undefined,
        correctAnswer: type === 'true_false' ? 'صح' : '',
      };
      paper.questions.push(newQ);
      renderTeacherExamBuilderView(container);
    });
  });

  // Switch / New paper
  document.getElementById('eb-new-paper-btn')?.addEventListener('click', () => {
    draftPaper = createEmptyPaper();
    selectedPaperId = draftPaper.id;
    renderTeacherExamBuilderView(container);
  });
  document.getElementById('eb-paper-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (!val || val === '__draft__') {
      draftPaper = createEmptyPaper();
      selectedPaperId = draftPaper.id;
      renderTeacherExamBuilderView(container);
      return;
    }
    const picked = store.state.examPapers.find((p) => p.id === val);
    if (picked) {
      selectedPaperId = picked.id;
      draftPaper = clonePaper(picked);
      renderTeacherExamBuilderView(container);
    }
  });

  // Save Draft
  document.getElementById('eb-save-draft-btn')?.addEventListener('click', () => {
    const res = store.saveExamPaper(clonePaper(paper), { submitForReview: false });
    const errEl = document.getElementById('eb-error');
    if (!res.ok) {
      if (errEl) {
        errEl.textContent = res.error || 'تحقق من بيانات الاختبار.';
        errEl.style.display = 'block';
      }
      return;
    }
    if (res.paper) {
      draftPaper = clonePaper(res.paper);
      selectedPaperId = res.paper.id;
    }
    showToast('تم حفظ مسودة ورقة الاختبار');
    renderTeacherExamBuilderView(container);
  });



  // Submit to Principal/Control
  document.getElementById('eb-submit-btn')?.addEventListener('click', () => {
    const res = store.saveExamPaper(clonePaper(paper), { submitForReview: true });
    const errEl = document.getElementById('eb-error');
    if (!res.ok) {
      if (errEl) {
        errEl.textContent = res.error || 'تعذر تسليم ورقة الاختبار.';
        errEl.style.display = 'block';
      }
      return;
    }
    if (res.paper) {
      draftPaper = clonePaper(res.paper);
      selectedPaperId = res.paper.id;
      store.submitTeacherRequest({
        teacherId: res.paper.teacherId,
        teacherName: res.paper.teacherName,
        kind: 'exam_revision',
        title: `ورقة اختبار بانتظار الاعتماد: ${res.paper.title}`,
        details: `${gradeName} · ${subName} (${EXAM_TYPE_LABELS[res.paper.type]})`,
        subjectKey: res.paper.subjectKey,
      });
    }
    showToast('تم تسليم ورقة الاختبار إلى تبويب «أسئلة الاختبارات» وإشعار الإدارة');
    renderTeacherExamBuilderView(container);
  });

  // Print PDF sheet
  document.getElementById('eb-print-btn')?.addEventListener('click', () => {
    const printed = printHtmlDocument({
      title: paper.title || 'ورقة اختبار',
      bodyHtml: buildExamPaperPrintHtml({
        paper,
        schoolName: store.state.letterhead.school,
        gradeName,
        subjectName: subName,
        academicYear: store.state.term,
      }),
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 12,
    });
    showToast(printed ? 'تم تجهيز نموذج الاختبار للطباعة PDF' : 'تعذر فتح نافذة الطباعة');
  });
}
