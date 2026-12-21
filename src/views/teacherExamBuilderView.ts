import {
  EXAM_STATUS_LABELS,
  EXAM_TYPE_LABELS,
  QUESTION_TYPE_LABELS,
  buildExamPaperPrintHtml,
  computeExamPaperTotalMarks,
  sanitizeExternalUrl,
} from '../core/academicExpansionLogic';
import {
  EXAM_MODEL_LABELS,
  EXAM_TEMPLATE_LIST,
} from '../core/examPaperTemplates';
import {
  cloudAssets,
  compressImageFileToDataUrl,
  readValidatedPdfFile,
} from '../core/cloudAssets';
import { formatAssetSizeKb } from '../core/cloudAssetsLogic';
import { GradesConfigRepository } from '../core/gradesConfigRepository';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { downloadPdfDocument, printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import {
  filterGradeLevelsForTeacher,
  filterSubjectsForTeacher,
} from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import type {
  ExamMatchingPair,
  ExamModelCode,
  ExamPaper,
  ExamPaperType,
  ExamQuestion,
  ExamQuestionType,
  ExamTemplateId,
} from '../core/types';
import { registerViewCleanup } from '../core/viewLifecycle';
import {
  openBatchModelsPrintModal,
  openDuplicateExamModal,
  openQuestionBankModal,
  openQuickGradingModal,
} from './examBuilderExtras';

let selectedPaperId: string | null = null;
let draftPaper: ExamPaper | null = null;
let activeMenuCleanup: (() => void) | null = null;
let activePreviewModel: ExamModelCode = 'A';
let activePreviewAnswerKey = false;

const ARABIC_OPT_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ'];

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
    termLabel: 'الأول',
    durationMinutes: 45,
    maxScore: 20,
    status: 'draft',
    templateId: 'yemeni_geometric',
    examRound: 'الأول',
    examDate: new Date().toISOString().slice(0, 10),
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
      matchingPairs: q.matchingPairs ? q.matchingPairs.map((m) => ({ ...m })) : undefined,
      blanksAnswers: q.blanksAnswers ? [...q.blanksAnswers] : undefined,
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

function renderQuestionPreviewSummary(q: ExamQuestion): string {
  if (q.type === 'mcq') {
    const opts = (q.options || []).filter((o) => o.trim());
    if (!opts.length) return '';
    return `<div class="meta-line" style="font-size:0.78rem;flex-wrap:wrap;">${opts
      .map((opt, idx) => {
        const isRight = q.correctAnswer && opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
        return `<span class="${isRight ? 'status-success' : ''}">(${ARABIC_OPT_LETTERS[idx] || idx + 1}) ${escapeHtml(opt)}${isRight ? ' ✓' : ''}</span>`;
      })
      .join(' <span class="meta-sep">·</span> ')}</div>`;
  }
  if (q.type === 'true_false') {
    return `<div class="meta-line" style="font-size:0.78rem;"><span>الإجابة النموذجية: <strong class="status-success">${escapeHtml(q.correctAnswer || 'صح')}</strong></span></div>`;
  }
  if (q.type === 'matching') {
    const pairs = (q.matchingPairs || []).filter((p) => p.left.trim() || p.right.trim());
    return `<div class="meta-line" style="font-size:0.78rem;flex-wrap:wrap;"><span>${pairs.length} أزواج: ${pairs
      .slice(0, 3)
      .map((p) => `${escapeHtml(p.left)} ⇄ ${escapeHtml(p.right)}`)
      .join(' · ')}${pairs.length > 3 ? ' …' : ''}</span></div>`;
  }
  if (q.type === 'fill_blank') {
    const ans = (q.blanksAnswers || []).filter((x) => x.trim());
    return ans.length
      ? `<div class="meta-line" style="font-size:0.78rem;"><span>إجابات الفراغات: <strong class="status-success">${escapeHtml(ans.join('، '))}</strong></span></div>`
      : '';
  }
  const lines = q.answerLines || (q.type === 'short_answer' ? 2 : 4);
  return `<div class="meta-line" style="font-size:0.78rem;"><span>مساحة الإجابة: ${lines} أسطر منقطة${q.correctAnswer?.trim() ? ` · إجابة استرشادية محفوظة` : ''}</span></div>`;
}

export function renderTeacherExamBuilderView(container: HTMLElement): void {
  if (activeMenuCleanup) {
    activeMenuCleanup();
    activeMenuCleanup = null;
  }
  const s = store.state;
  const { grades: gradeOptions, subjects: subjectOptions, papers: visiblePapers, isTeacher } = getScopedOptions();
  const paper = ensureDraft();
  const activeTemplate: ExamTemplateId = paper.templateId || 'yemeni_geometric';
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
    <div style="display:flex; flex-direction:column; gap:10px;">
      <!-- Compact Saved Papers Bar -->
      <section class="surface-card" style="padding:10px 14px;" aria-label="أوراق الاختبارات المحفوظة">
        <div class="stu-toolbar">
          <div class="stu-toolbar-start">
            <select id="eb-paper-select" class="ctrl" style="flex:1 1 240px;" aria-label="اختيار ورقة اختبار محفوظة">
              ${
                !visiblePapers.length
                  ? `<option value="">— مسودة جديدة (لا توجد أوراق محفوظة) —</option>`
                  : `<option value="__draft__" ${!visiblePapers.some((p) => p.id === paper.id) ? 'selected' : ''}>— مسودة جديدة غير محفوظة —</option>${paperSelectOptions}`
              }
            </select>
          </div>
          <div class="stu-toolbar-end">
            <span class="meta-line tabular-nums">${visiblePapers.length} ورقة${isTeacher ? ' (موادك)' : ''}</span>
            <button type="button" class="btn btn-primary btn-sm" id="eb-new-paper-btn">
              ${icon('plus', 14)}
              <span>اختبار جديد</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Full-width Exam builder editor -->
      <section class="surface-card gm-detail-pane" style="gap:10px;" aria-label="محرر ورقة الاختبار">
        <header class="gm-detail-header" style="flex-wrap:wrap; gap:8px;">
          <div>
            <div class="gm-detail-title-row">
              <h2 class="section-title">إعداد ورقة اختبار</h2>
              <span class="gm-status-inline ${statusCls}">${escapeHtml(EXAM_STATUS_LABELS[paper.status])}</span>
            </div>
            <div class="compact-inline-summary">
              <span>مجموع الأسئلة: <strong class="tabular-nums ${isBalanced ? 'status-success' : paper.questions.length ? 'status-warning' : ''}">${totalMarks}/${paper.maxScore}</strong></span>
              ${paper.questions.length && !isBalanced ? `<span class="meta-sep">·</span><span class="status-danger">${diff > 0 ? `متبقي ${diff}` : `زيادة ${Math.abs(diff)}`}</span>` : ''}
            </div>
          </div>
          <div class="toolbar-group" style="flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="eb-preview-btn">${icon('eye', 14)}<span>معاينة الورقة</span></button>
            <button type="button" class="btn btn-sm" id="eb-save-draft-btn">حفظ مسودة</button>
            <button type="button" class="btn btn-primary btn-sm" id="eb-submit-btn">إرسال للاعتماد</button>
            <div class="stu-more-wrap">
              <button type="button" class="btn btn-sm" id="eb-more-btn" aria-haspopup="true" aria-expanded="false">
                <span>المزيد</span>
                ${icon('chevronDown', 13)}
              </button>
              <div class="stu-more-menu" id="eb-more-menu" role="menu">
                <button type="button" class="stu-more-item" id="eb-settings-btn" role="menuitem">${icon('archive', 14)}<span>بيانات الورقة والترويسة</span></button>
                <button type="button" class="stu-more-item" id="eb-batch-print-btn" role="menuitem">${icon('print', 14)}<span>طباعة جميع النماذج (أ/ب/ج)</span></button>
                <button type="button" class="stu-more-item" id="eb-quick-grade-btn" role="menuitem">${icon('gradebook', 14)}<span>رصد درجات الاختبار بالدفتر</span></button>
                <button type="button" class="stu-more-item" id="eb-dup-paper-btn" role="menuitem">${icon('plus', 14)}<span>نسخ الاختبار لفصل آخر</span></button>
                <button type="button" class="stu-more-item" id="eb-print-btn" role="menuitem">${icon('print', 14)}<span>طباعة النموذج الحالي</span></button>
                <button type="button" class="stu-more-item" id="eb-pdf-btn" role="menuitem">${icon('import', 14)}<span>تحميل PDF مباشر</span></button>
              </div>
            </div>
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
              <strong>${escapeHtml(paper.title || 'اختبار بدون عنوان — اضغط «تعديل الترويسة والمرفق»')}</strong>
              <div class="meta-line" style="flex-wrap:wrap;">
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
            <button type="button" class="btn btn-sm" id="eb-inline-edit-meta-btn">تعديل الترويسة والمرفق</button>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; border-top:1px solid var(--border-hairline); padding-top:8px;">
            <label class="gm-inline-field">
              <span>قالب الطباعة</span>
              <select id="eb-template-select" class="ctrl" style="min-height:32px;padding:3px 8px;font-size:0.82rem;">
                ${EXAM_TEMPLATE_LIST.map(
                  (t) => `<option value="${t.id}" ${activeTemplate === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`
                ).join('')}
              </select>
            </label>
            <label class="gm-inline-field">
              <span>النموذج</span>
              <select id="eb-model-select" class="ctrl" style="min-height:32px;padding:3px 8px;font-size:0.82rem;">
                ${(['A', 'B', 'C'] as ExamModelCode[]).map(
                  (m) => `<option value="${m}" ${activePreviewModel === m ? 'selected' : ''}>${escapeHtml(EXAM_MODEL_LABELS[m])}</option>`
                ).join('')}
              </select>
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.82rem;cursor:pointer;">
              <input type="checkbox" id="eb-key-toggle" ${activePreviewAnswerKey ? 'checked' : ''} />
              <span>طباعة نموذج الإجابة</span>
            </label>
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

        <!-- Add question modal triggers (never expands page inline) -->
        <div class="gm-tab-toolbar" style="margin-top:4px;flex-wrap:wrap;gap:8px;">
          <strong style="font-size:var(--text-base);">الأسئلة (${paper.questions.length})</strong>
          <div class="toolbar-group" style="flex-wrap:wrap;gap:5px;">
            <button type="button" class="btn btn-sm" data-eb-add-q="true_false">${icon('plus', 13)}<span>صح / خطأ</span></button>
            <button type="button" class="btn btn-sm" data-eb-add-q="mcq">${icon('plus', 13)}<span>اختيار متعدد</span></button>
            <button type="button" class="btn btn-sm" data-eb-add-q="matching">${icon('plus', 13)}<span>سؤال الوصل</span></button>
            <button type="button" class="btn btn-sm" data-eb-add-q="fill_blank">${icon('plus', 13)}<span>أكمل الفراغ</span></button>
            <button type="button" class="btn btn-sm" data-eb-add-q="short_answer">${icon('plus', 13)}<span>إجابة قصيرة</span></button>
            <button type="button" class="btn btn-sm" data-eb-add-q="essay">${icon('plus', 13)}<span>مقالي</span></button>
            <button type="button" class="btn btn-sm" id="eb-open-bank-btn" style="border-color:var(--accent-primary);color:var(--accent-primary);">${icon('archive', 13)}<span>من بنك الأسئلة (${(store.state.questionBank || []).length})</span></button>
          </div>
        </div>

        <div id="eb-error" class="notice-banner notice-danger" style="display:none;" role="alert"></div>

        <!-- Compact read-only question cards -->
        <div class="gm-form-stack">
          ${
            !paper.questions.length
              ? `<div class="gm-empty-box">لم تُضف أسئلة بعد. اضغط أي نوع سؤال بالأعلى لفتح نافذة إضافة السؤال، أو أرفق ملف PDF/صورة جاهزاً.</div>`
              : paper.questions
                  .map(
                    (q, idx) => `
                    <article class="gm-question-card" data-q-card="${escapeHtml(q.id)}" style="gap:6px;padding:10px 12px;">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;flex:1;">
                          <strong style="font-size:0.86rem;">س${idx + 1} · ${escapeHtml(QUESTION_TYPE_LABELS[q.type])}</strong>
                          <span class="meta-line tabular-nums">(${q.marks} درجة)</span>
                        </div>
                        <div class="toolbar-group" style="gap:4px;">
                          <button type="button" class="btn btn-sm" style="min-height:28px;padding:2px 7px;" data-q-bank="${escapeHtml(q.id)}" title="حفظ السؤال في بنك الأسئلة">حفظ بالبنك</button>
                          <button type="button" class="btn btn-sm" style="min-height:28px;padding:2px 7px;" data-q-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="تحريك لأعلى" aria-label="تحريك لأعلى">↑</button>
                          <button type="button" class="btn btn-sm" style="min-height:28px;padding:2px 7px;" data-q-down="${idx}" ${idx === paper.questions.length - 1 ? 'disabled' : ''} title="تحريك لأسفل" aria-label="تحريك لأسفل">↓</button>
                          <button type="button" class="btn btn-sm" style="min-height:28px;padding:2px 9px;" data-q-edit="${escapeHtml(q.id)}">تعديل</button>
                          <button type="button" class="btn btn-sm btn-danger" style="min-height:28px;padding:2px 9px;" data-q-del="${escapeHtml(q.id)}">حذف</button>
                        </div>
                      </div>
                      <div style="font-size:0.9rem;font-weight:500;">${escapeHtml(q.prompt || (q.type === 'matching' ? 'صل من العمود (أ) ما يناسبه من العمود (ب)' : '—'))}</div>
                      ${q.formulaText ? `<div dir="ltr" style="display:inline-block;padding:2px 8px;background:var(--bg-subtle);border:1px solid var(--border-hairline);border-radius:4px;font-family:serif;font-size:0.86rem;">${escapeHtml(q.formulaText)}</div>` : ''}
                      ${q.imageDataUrl ? `<div class="meta-line">🖼 يحتوي على صورة مرفقة</div>` : ''}
                      ${renderQuestionPreviewSummary(q)}
                    </article>
                  `
                  )
                  .join('')
          }
        </div>
      </section>
    </div>
  `;

  const buildExamPrintBody = (overrideTemplate?: ExamTemplateId, overrideModel?: ExamModelCode, overrideKey?: boolean) =>
    buildExamPaperPrintHtml({
      paper,
      schoolName: s.letterhead.school,
      gradeName,
      subjectName: subName,
      academicYear: s.term,
      templateId: overrideTemplate || paper.templateId || 'yemeni_geometric',
      model: overrideModel || activePreviewModel,
      answerKey: overrideKey ?? activePreviewAnswerKey,
      schoolLogoDataUrl: s.letterhead.logoDataUrl,
      fontSizePt: paper.fontSizePt,
      lineSpacing: paper.lineSpacing,
    });

  const openQuestionFormModal = (qType: ExamQuestionType, existing?: ExamQuestion) => {
    const isEdit = Boolean(existing);
    const defaultMarks = existing?.marks ?? (qType === 'essay' ? 6 : qType === 'matching' ? 6 : qType === 'fill_blank' ? 3 : 2);
    const initPrompt = existing?.prompt || '';
    const initOpts = existing?.options?.length ? [...existing.options] : ['', '', ''];
    const initAns = existing?.correctAnswer || (qType === 'true_false' ? 'صح' : '');
    const initPairs: ExamMatchingPair[] = existing?.matchingPairs?.length
      ? existing.matchingPairs.map((m) => ({ ...m }))
      : [
          { left: '', right: '' },
          { left: '', right: '' },
          { left: '', right: '' },
          { left: '', right: '' },
        ];
    const initBlanks = (existing?.blanksAnswers || []).join('، ');
    const initLines = existing?.answerLines ?? (qType === 'short_answer' ? 2 : 4);

    let typeFieldsHtml = '';

    if (qType === 'true_false') {
      typeFieldsHtml = `
        <div class="form-field">
          <label>الإجابة الصحيحة</label>
          <div style="display:flex;gap:16px;padding-top:4px;">
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
              <input type="radio" name="qf-tf" value="صح" ${initAns !== 'خطأ' ? 'checked' : ''} />
              <span class="status-success">✓ صح</span>
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
              <input type="radio" name="qf-tf" value="خطأ" ${initAns === 'خطأ' ? 'checked' : ''} />
              <span class="status-danger">✗ خطأ</span>
            </label>
          </div>
        </div>
      `;
    } else if (qType === 'mcq') {
      typeFieldsHtml = `
        <div class="form-field">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label>الخيارات (حدد الخيار الصحيح لنموذج الإجابة)</label>
            <button type="button" class="btn btn-sm" id="qf-add-opt-btn" style="min-height:28px;padding:2px 8px;">+ خيار</button>
          </div>
          <div id="qf-opts-wrap" style="display:flex;flex-direction:column;gap:6px;">
            ${initOpts
              .map(
                (opt, oi) => `
                <div class="qf-opt-row" style="display:flex;align-items:center;gap:8px;">
                  <input type="radio" name="qf-mcq-correct" value="${oi}" ${initAns && opt.trim() === initAns.trim() ? 'checked' : ''} title="الإجابة الصحيحة" />
                  <input type="text" class="ctrl qf-opt-input" value="${escapeHtml(opt)}" placeholder="الخيار (${ARABIC_OPT_LETTERS[oi] || oi + 1})" />
                  <button type="button" class="btn btn-sm btn-danger qf-del-opt" style="min-height:32px;padding:2px 8px;" aria-label="حذف خيار">×</button>
                </div>
              `
              )
              .join('')}
          </div>
        </div>
      `;
    } else if (qType === 'matching') {
      typeFieldsHtml = `
        <div class="form-field">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label>أزواج الوصل (العمود (ب) يُخلط تلقائياً عند الطباعة)</label>
            <button type="button" class="btn btn-sm" id="qf-add-pair-btn" style="min-height:28px;padding:2px 8px;">+ صف وصل</button>
          </div>
          <div id="qf-pairs-wrap" style="display:flex;flex-direction:column;gap:6px;">
            ${initPairs
              .map(
                (p, pi) => `
                <div class="qf-pair-row" style="display:grid;grid-template-columns:1fr 1fr auto;gap:6px;align-items:center;">
                  <input type="text" class="ctrl qf-pair-left" value="${escapeHtml(p.left)}" placeholder="العمود (أ) - ${pi + 1}" />
                  <input type="text" class="ctrl qf-pair-right" value="${escapeHtml(p.right)}" placeholder="المقابل في (ب)" />
                  <button type="button" class="btn btn-sm btn-danger qf-del-pair" style="min-height:32px;padding:2px 8px;" aria-label="حذف صف">×</button>
                </div>
              `
              )
              .join('')}
          </div>
        </div>
      `;
    } else if (qType === 'fill_blank') {
      typeFieldsHtml = `
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="qf-insert-blank-btn">+ إدراج فراغ (____)</button>
          <span class="meta-line" style="font-size:0.75rem;">يتحول تلقائياً إلى خط منقط في ورقة الطباعة</span>
        </div>
        <div class="form-field">
          <label for="qf-blanks-ans">إجابات الفراغات بالترتيب (مفصولة بفاصلة «،» — لنموذج الإجابة)</label>
          <input id="qf-blanks-ans" type="text" class="ctrl" value="${escapeHtml(initBlanks)}" placeholder="مثال: النيوتن، الجول" />
        </div>
      `;
    } else {
      typeFieldsHtml = `
        <div class="form-grid">
          <div class="form-field">
            <label for="qf-lines">عدد أسطر الإجابة المنقطة في الورقة</label>
            <input id="qf-lines" type="number" min="1" max="12" class="ctrl tabular-nums" value="${initLines}" />
          </div>
          <div class="form-field">
            <label for="qf-model-ans">الإجابة النموذجية (اختياري للمعلم)</label>
            <input id="qf-model-ans" type="text" class="ctrl" value="${escapeHtml(initAns)}" placeholder="تظهر في نموذج الإجابة فقط" />
          </div>
        </div>
      `;
    }

    const dialog = openModal(
      `${isEdit ? 'تعديل سؤال' : 'إضافة سؤال جديد'} · ${QUESTION_TYPE_LABELS[qType]}`,
      `
        <div class="gm-form-stack" style="gap:10px;">
          <div id="qf-error" class="notice-banner notice-danger" style="display:none;" role="alert"></div>
          <div class="form-grid" style="grid-template-columns:1fr 110px;">
            <div class="form-field">
              <label for="qf-prompt">${qType === 'matching' ? 'تعليمة السؤال (اختياري)' : 'نص السؤال / العبارة *'}</label>
              <textarea id="qf-prompt" class="ctrl" rows="2" placeholder="${
                qType === 'fill_blank'
                  ? 'مثال: عاصمة الجمهورية اليمنية هي ____.'
                  : qType === 'matching'
                    ? 'صل من العمود (أ) ما يناسبه من العمود (ب)'
                    : 'اكتب نص السؤال بوضوح...'
              }">${escapeHtml(initPrompt)}</textarea>
            </div>
            <div class="form-field">
              <label for="qf-marks">الدرجة *</label>
              <input id="qf-marks" type="number" min="0.5" max="100" step="0.5" class="ctrl tabular-nums" value="${defaultMarks}" />
            </div>
          </div>

          ${typeFieldsHtml}

          <div class="gm-breakdown-box" style="padding:8px 10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
              <strong style="font-size:0.82rem;">معادلة رياضية / صورة توضيحية (اختياري)</strong>
              <label class="btn btn-sm" style="cursor:pointer;min-height:28px;padding:2px 8px;">
                ${icon('upload', 12)}<span>رفع صورة</span>
                <input type="file" id="qf-img-upload" accept="image/png,image/jpeg,image/webp" style="display:none;" />
              </label>
            </div>
            <input id="qf-formula" type="text" dir="ltr" class="ctrl" value="${escapeHtml(existing?.formulaText || '')}" placeholder="مثال: x² + 2x - 8 = 0  أو  H₂O + CO₂" style="font-family:serif;" />
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;">
              ${['÷', '×', '±', '√', '∑', 'π', '≠', '≤', '≥', '²', '³', '½', '°', '→', 'Δ']
                .map((sym) => `<button type="button" class="btn btn-sm qf-sym" data-sym="${sym}" style="min-height:24px;padding:1px 6px;font-size:0.82rem;">${sym}</button>`)
                .join('')}
            </div>
            <div id="qf-img-preview" style="margin-top:6px;display:${existing?.imageDataUrl ? 'flex' : 'none'};align-items:center;gap:8px;">
              <img id="qf-img-el" src="${escapeHtml(existing?.imageDataUrl || '')}" alt="معاينة الصورة" style="max-height:56px;border:1px solid var(--border-hairline);border-radius:4px;" />
              <button type="button" class="btn btn-sm btn-danger" id="qf-img-remove" style="min-height:26px;padding:2px 8px;">إزالة الصورة</button>
            </div>
            <input type="hidden" id="qf-img-data" value="${escapeHtml(existing?.imageDataUrl || '')}" />
          </div>

          <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.83rem;cursor:pointer;">
            <input type="checkbox" id="qf-save-bank" ${!isEdit ? '' : ''} />
            <span>حفظ نسخة من هذا السؤال في «بنك الأسئلة» لإعادة استخدامه</span>
          </label>

          <div class="toolbar" style="justify-content:flex-end;gap:8px;margin-top:4px;">
            <button type="button" class="btn" id="qf-cancel-btn">إلغاء</button>
            ${!isEdit ? `<button type="button" class="btn" id="qf-save-more-btn">حفظ وإضافة آخر</button>` : ''}
            <button type="button" class="btn btn-primary" id="qf-save-btn">${isEdit ? 'حفظ التعديلات' : 'إضافة للورقة'}</button>
          </div>
        </div>
      `,
      '660px'
    );
    if (!dialog) return;

    dialog.querySelectorAll<HTMLButtonElement>('.qf-sym').forEach((b) => {
      b.addEventListener('click', () => {
        const inp = dialog.querySelector<HTMLInputElement>('#qf-formula');
        if (!inp) return;
        const start = inp.selectionStart ?? inp.value.length;
        const end = inp.selectionEnd ?? inp.value.length;
        inp.value = `${inp.value.slice(0, start)}${b.dataset.sym || ''}${inp.value.slice(end)}`;
        inp.focus();
      });
    });

    dialog.querySelector('#qf-img-upload')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const processed = await compressImageFileToDataUrl(file);
        const hidden = dialog.querySelector<HTMLInputElement>('#qf-img-data');
        const prev = dialog.querySelector<HTMLElement>('#qf-img-preview');
        const imgEl = dialog.querySelector<HTMLImageElement>('#qf-img-el');
        if (hidden) hidden.value = processed.dataUrl;
        if (imgEl) imgEl.src = processed.dataUrl;
        if (prev) prev.style.display = 'flex';
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر ضغط الصورة.');
      }
    });
    dialog.querySelector('#qf-img-remove')?.addEventListener('click', () => {
      const hidden = dialog.querySelector<HTMLInputElement>('#qf-img-data');
      const prev = dialog.querySelector<HTMLElement>('#qf-img-preview');
      if (hidden) hidden.value = '';
      if (prev) prev.style.display = 'none';
    });

    dialog.querySelector('#qf-cancel-btn')?.addEventListener('click', closeModal);
    dialog.querySelector('#qf-prompt')?.addEventListener('keydown', () => {
      const err = dialog.querySelector<HTMLElement>('#qf-error');
      if (err) err.style.display = 'none';
    });

    // Dynamic MCQ option rows
    const optsWrap = dialog.querySelector<HTMLElement>('#qf-opts-wrap');
    const bindOptDelete = () => {
      optsWrap?.querySelectorAll<HTMLButtonElement>('.qf-del-opt').forEach((b) => {
        b.onclick = () => {
          if ((optsWrap.querySelectorAll('.qf-opt-row').length || 0) <= 2) return;
          b.closest('.qf-opt-row')?.remove();
        };
      });
    };
    bindOptDelete();
    dialog.querySelector('#qf-add-opt-btn')?.addEventListener('click', () => {
      if (!optsWrap) return;
      const idx = optsWrap.querySelectorAll('.qf-opt-row').length;
      if (idx >= 5) return;
      const row = document.createElement('div');
      row.className = 'qf-opt-row';
      row.style.cssText = 'display:flex;align-items:center;gap:8px;';
      row.innerHTML = `
        <input type="radio" name="qf-mcq-correct" value="${idx}" title="الإجابة الصحيحة" />
        <input type="text" class="ctrl qf-opt-input" placeholder="الخيار (${ARABIC_OPT_LETTERS[idx] || idx + 1})" />
        <button type="button" class="btn btn-sm btn-danger qf-del-opt" style="min-height:32px;padding:2px 8px;" aria-label="حذف خيار">×</button>
      `;
      optsWrap.appendChild(row);
      bindOptDelete();
    });

    // Dynamic Matching rows
    const pairsWrap = dialog.querySelector<HTMLElement>('#qf-pairs-wrap');
    const bindPairDelete = () => {
      pairsWrap?.querySelectorAll<HTMLButtonElement>('.qf-del-pair').forEach((b) => {
        b.onclick = () => {
          if ((pairsWrap.querySelectorAll('.qf-pair-row').length || 0) <= 2) return;
          b.closest('.qf-pair-row')?.remove();
        };
      });
    };
    bindPairDelete();
    dialog.querySelector('#qf-add-pair-btn')?.addEventListener('click', () => {
      if (!pairsWrap) return;
      const idx = pairsWrap.querySelectorAll('.qf-pair-row').length;
      const row = document.createElement('div');
      row.className = 'qf-pair-row';
      row.style.cssText = 'display:grid;grid-template-columns:1fr 1fr auto;gap:6px;align-items:center;';
      row.innerHTML = `
        <input type="text" class="ctrl qf-pair-left" placeholder="العمود (أ) - ${idx + 1}" />
        <input type="text" class="ctrl qf-pair-right" placeholder="المقابل في (ب)" />
        <button type="button" class="btn btn-sm btn-danger qf-del-pair" style="min-height:32px;padding:2px 8px;" aria-label="حذف صف">×</button>
      `;
      pairsWrap.appendChild(row);
      bindPairDelete();
    });

    // Insert blank token button
    dialog.querySelector('#qf-insert-blank-btn')?.addEventListener('click', () => {
      const ta = dialog.querySelector<HTMLTextAreaElement>('#qf-prompt');
      if (!ta) return;
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      ta.value = `${ta.value.slice(0, start)} ____ ${ta.value.slice(end)}`;
      ta.focus();
    });

    const saveQuestion = (addAnother: boolean) => {
      const errEl = dialog.querySelector<HTMLElement>('#qf-error');
      const showErr = (msg: string) => {
        if (errEl) {
          errEl.textContent = msg;
          errEl.style.display = 'block';
        }
      };

      const prompt = (dialog.querySelector('#qf-prompt') as HTMLTextAreaElement).value.trim();
      const marks = Math.max(0.5, Number((dialog.querySelector('#qf-marks') as HTMLInputElement).value) || 0);
      if (qType !== 'matching' && !prompt) {
        showErr('يرجى كتابة نص السؤال قبل الحفظ.');
        return;
      }

      const nextQ: ExamQuestion = {
        id: existing?.id || `Q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: qType,
        prompt,
        marks,
      };

      if (qType === 'true_false') {
        const checked = dialog.querySelector<HTMLInputElement>('input[name="qf-tf"]:checked');
        nextQ.correctAnswer = checked?.value === 'خطأ' ? 'خطأ' : 'صح';
      } else if (qType === 'mcq') {
        const rows = Array.from(dialog.querySelectorAll<HTMLElement>('.qf-opt-row'));
        const opts: string[] = [];
        let correctAns = '';
        rows.forEach((row) => {
          const val = row.querySelector<HTMLInputElement>('.qf-opt-input')?.value.trim() || '';
          const isChecked = row.querySelector<HTMLInputElement>('input[name="qf-mcq-correct"]')?.checked ?? false;
          if (val) {
            opts.push(val);
            if (isChecked) correctAns = val;
          }
        });
        if (opts.length < 2) {
          showErr('أضف خيارين على الأقل لسؤال الاختيار من متعدد.');
          return;
        }
        nextQ.options = opts;
        nextQ.correctAnswer = correctAns;
      } else if (qType === 'matching') {
        const pairs: ExamMatchingPair[] = [];
        dialog.querySelectorAll<HTMLElement>('.qf-pair-row').forEach((row) => {
          const left = row.querySelector<HTMLInputElement>('.qf-pair-left')?.value.trim() || '';
          const right = row.querySelector<HTMLInputElement>('.qf-pair-right')?.value.trim() || '';
          if (left && right) pairs.push({ left, right });
        });
        if (pairs.length < 2) {
          showErr('أدخل زوجين مكتملين على الأقل في العمود (أ) والعمود (ب).');
          return;
        }
        nextQ.matchingPairs = pairs;
      } else if (qType === 'fill_blank') {
        const rawAns = (dialog.querySelector('#qf-blanks-ans') as HTMLInputElement)?.value || '';
        nextQ.blanksAnswers = rawAns
          .split(/[،,]+/)
          .map((x) => x.trim())
          .filter(Boolean);
      } else {
        nextQ.answerLines = Math.max(1, Math.min(12, Number((dialog.querySelector('#qf-lines') as HTMLInputElement)?.value) || 2));
        nextQ.correctAnswer = (dialog.querySelector('#qf-model-ans') as HTMLInputElement)?.value.trim() || '';
      }

      const formulaText = (dialog.querySelector('#qf-formula') as HTMLInputElement)?.value.trim() || '';
      const imageDataUrl = (dialog.querySelector('#qf-img-data') as HTMLInputElement)?.value.trim() || '';
      if (formulaText) nextQ.formulaText = formulaText;
      if (imageDataUrl) nextQ.imageDataUrl = imageDataUrl;

      if (existing) {
        const idx = paper.questions.findIndex((x) => x.id === existing.id);
        if (idx >= 0) paper.questions[idx] = nextQ;
      } else {
        paper.questions.push(nextQ);
      }

      if ((dialog.querySelector('#qf-save-bank') as HTMLInputElement)?.checked) {
        store.upsertQuestionBankItem({
          ...nextQ,
          id: `QB-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          gradeLevelId: paper.gradeLevelId,
          subjectKey: paper.subjectKey,
          teacherId: paper.teacherId,
          teacherName: paper.teacherName,
          createdAt: new Date().toISOString().slice(0, 10),
        });
      }

      closeModal();
      renderTeacherExamBuilderView(container);
      showToast(existing ? 'تم تحديث السؤال' : `تمت إضافة سؤال (${QUESTION_TYPE_LABELS[qType]})`);
      if (addAnother) {
        openQuestionFormModal(qType);
      }
    };

    dialog.querySelector('#qf-save-btn')?.addEventListener('click', () => saveQuestion(false));
    dialog.querySelector('#qf-save-more-btn')?.addEventListener('click', () => saveQuestion(true));
  };

  const openPreviewModal = () => {
    let pvTemplate: ExamTemplateId = paper.templateId || 'yemeni_geometric';
    let pvModel: ExamModelCode = activePreviewModel;
    let pvKey: boolean = activePreviewAnswerKey;

    const dialog = openModal(
      'معاينة ورقة الاختبار الرسمية',
      `
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;">
            <div class="toolbar-group" style="flex-wrap:wrap;gap:6px;">
              <select id="pv-template" class="ctrl" style="min-height:32px;padding:3px 8px;font-size:0.82rem;">
                ${EXAM_TEMPLATE_LIST.map((t) => `<option value="${t.id}" ${pvTemplate === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
              </select>
              <select id="pv-model" class="ctrl" style="min-height:32px;padding:3px 8px;font-size:0.82rem;">
                ${(['A', 'B', 'C'] as ExamModelCode[]).map((m) => `<option value="${m}" ${pvModel === m ? 'selected' : ''}>${escapeHtml(EXAM_MODEL_LABELS[m])}</option>`).join('')}
              </select>
              <label style="display:inline-flex;align-items:center;gap:5px;font-size:0.82rem;cursor:pointer;">
                <input type="checkbox" id="pv-key" ${pvKey ? 'checked' : ''} />
                <span>نموذج الإجابة</span>
              </label>
            </div>
            <div class="toolbar-group" style="gap:6px;">
              <button type="button" class="btn btn-sm" id="pv-pdf-btn">${icon('import', 14)}<span>تحميل PDF</span></button>
              <button type="button" class="btn btn-sm btn-primary" id="pv-print-btn">${icon('print', 14)}<span>طباعة</span></button>
            </div>
          </div>
          <div id="pv-sheet-host" style="max-height:70vh;overflow:auto;background:#cbd5e1;padding:12px;border-radius:var(--radius-sm);">
            <div style="max-width:794px;margin:0 auto;box-shadow:0 8px 24px rgba(15,23,42,0.18);">
              ${buildExamPrintBody(pvTemplate, pvModel, pvKey)}
            </div>
          </div>
        </div>
      `,
      '920px'
    );
    if (!dialog) return;

    const refreshPreview = () => {
      const host = dialog.querySelector('#pv-sheet-host');
      if (host) {
        host.innerHTML = `<div style="max-width:794px;margin:0 auto;box-shadow:0 8px 24px rgba(15,23,42,0.18);">${buildExamPrintBody(pvTemplate, pvModel, pvKey)}</div>`;
      }
      paper.templateId = pvTemplate;
      activePreviewModel = pvModel;
      activePreviewAnswerKey = pvKey;
    };

    dialog.querySelector('#pv-template')?.addEventListener('change', (e) => {
      pvTemplate = (e.target as HTMLSelectElement).value as ExamTemplateId;
      refreshPreview();
    });
    dialog.querySelector('#pv-model')?.addEventListener('change', (e) => {
      pvModel = (e.target as HTMLSelectElement).value as ExamModelCode;
      refreshPreview();
    });
    dialog.querySelector('#pv-key')?.addEventListener('change', (e) => {
      pvKey = (e.target as HTMLInputElement).checked;
      refreshPreview();
    });
    dialog.querySelector('#pv-print-btn')?.addEventListener('click', () => {
      const ok = printHtmlDocument({
        title: `${paper.title || 'ورقة اختبار'} - ${EXAM_MODEL_LABELS[pvModel]}`,
        bodyHtml: buildExamPrintBody(pvTemplate, pvModel, pvKey),
        paperSize: 'A4',
        orientation: 'portrait',
        marginMm: 8,
      });
      showToast(ok ? 'تم تجهيز نموذج الاختبار وفتح نافذة الطباعة' : 'تعذر فتح نافذة الطباعة');
    });
    dialog.querySelector('#pv-pdf-btn')?.addEventListener('click', async () => {
      const ok = await downloadPdfDocument(`${paper.title || 'ورقة_اختبار'}_${pvModel}${pvKey ? '_اجابة' : ''}.pdf`, {
        title: `${paper.title || 'ورقة اختبار'} - ${EXAM_MODEL_LABELS[pvModel]}`,
        bodyHtml: buildExamPrintBody(pvTemplate, pvModel, pvKey),
        paperSize: 'A4',
        orientation: 'portrait',
        marginMm: 8,
      });
      showToast(ok ? 'تم تنزيل نموذج الاختبار بصيغة PDF' : 'تعذر إنشاء ملف PDF');
    });
  };

  const openSettings = () => {
    const curCloudDoc = cloudAssets.getAsset('teacher_doc', `exam__${paper.id}`);
    const curAttachHref = sanitizeExternalUrl(paper.attachmentUrl);
    const dialog = openModal(
      'بيانات ورقة الاختبار والترويسة الرسمية',
      `
        <div class="gm-form-stack">
          <div class="form-field">
            <label for="eb-title">عنوان ورقة الاختبار *</label>
            <input id="eb-title" type="text" class="ctrl" value="${escapeHtml(paper.title)}" placeholder="مثال: اختبار نهاية الفصل الدراسي الأول" />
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
              <label for="eb-max">الدرجة الكلية</label>
              <input id="eb-max" type="number" min="1" max="500" class="ctrl tabular-nums" value="${paper.maxScore}" />
            </div>
          </div>

          <div class="gm-breakdown-box">
            <div class="gm-breakdown-title" style="margin-bottom:8px;">بيانات الترويسة اليمنية في ورقة الطباعة</div>
            <div class="gm-form-grid">
              <div class="form-field">
                <label for="eb-gov">مكتب التربية بمحافظة</label>
                <input id="eb-gov" type="text" class="ctrl" value="${escapeHtml(paper.governorate || '')}" placeholder="مثال: أمانة العاصمة / تعز / إب" />
              </div>
              <div class="form-field">
                <label for="eb-dir">إدارة التربية بمديرية</label>
                <input id="eb-dir" type="text" class="ctrl" value="${escapeHtml(paper.directorate || '')}" placeholder="مثال: معين / التحرير" />
              </div>
              <div class="form-field">
                <label for="eb-round">الدور</label>
                <input id="eb-round" type="text" class="ctrl" value="${escapeHtml(paper.examRound || 'الأول')}" />
              </div>
            </div>
            <div class="gm-form-grid">
              <div class="form-field">
                <label for="eb-date">تاريخ الاختبار</label>
                <input id="eb-date" type="date" class="ctrl" value="${escapeHtml(paper.examDate || '')}" />
              </div>
              <div class="form-field">
                <label for="eb-section">الشعبة (اختياري)</label>
                <input id="eb-section" type="text" class="ctrl" value="${escapeHtml(paper.sectionLabel || '')}" placeholder="أ / ب / جميع الشعب" />
              </div>
              <div class="form-field">
                <label for="eb-principal">اسم مدير المدرسة</label>
                <input id="eb-principal" type="text" class="ctrl" value="${escapeHtml(paper.principalName || '')}" placeholder="اختياري للتوقيع" />
              </div>
            </div>
            <div class="gm-form-grid">
              <div class="form-field">
                <label for="eb-inst">عبارة التوجيه</label>
                <input id="eb-inst" type="text" class="ctrl" value="${escapeHtml(paper.instructionLine || '')}" placeholder="« استعن بالله وأجب عن جميع الأسئلة الآتية »" />
              </div>
              <div class="form-field">
                <label for="eb-closing">عبارة الختام</label>
                <input id="eb-closing" type="text" class="ctrl" value="${escapeHtml(paper.closingLine || '')}" placeholder="انتهت الأسئلة .. مع تمنياتنا لكم بالتوفيق والنجاح" />
              </div>
            </div>
            <div class="gm-form-grid" style="margin-top:6px;">
              <div class="form-field">
                <label for="eb-font-pt">حجم خط الورقة (px)</label>
                <input id="eb-font-pt" type="number" min="10" max="17" step="0.5" class="ctrl tabular-nums" value="${paper.fontSizePt || 13.5}" />
              </div>
              <div class="form-field">
                <label for="eb-line-sp">تباعد السطور</label>
                <input id="eb-line-sp" type="number" min="1.2" max="2.0" step="0.05" class="ctrl tabular-nums" value="${paper.lineSpacing || 1.55}" />
              </div>
              <div class="form-field" style="justify-content:center;">
                <label>شعار المدرسة المخصص</label>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <label class="btn btn-sm" style="cursor:pointer;">
                    ${icon('upload', 13)}<span>رفع شعار</span>
                    <input type="file" id="eb-logo-upload" accept="image/png,image/jpeg,image/webp" style="display:none;" />
                  </label>
                  ${s.letterhead.logoDataUrl ? `<button type="button" class="btn btn-sm btn-danger" id="eb-logo-clear">إزالة</button>` : `<span class="meta-line">الافتراضي: شعار الجمهورية</span>`}
                </div>
              </div>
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
      '760px'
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
      paper.governorate = (dialog.querySelector('#eb-gov') as HTMLInputElement).value.trim();
      paper.directorate = (dialog.querySelector('#eb-dir') as HTMLInputElement).value.trim();
      paper.examRound = (dialog.querySelector('#eb-round') as HTMLInputElement).value.trim();
      paper.examDate = (dialog.querySelector('#eb-date') as HTMLInputElement).value;
      paper.sectionLabel = (dialog.querySelector('#eb-section') as HTMLInputElement).value.trim();
      paper.principalName = (dialog.querySelector('#eb-principal') as HTMLInputElement).value.trim();
      paper.instructionLine = (dialog.querySelector('#eb-inst') as HTMLInputElement).value.trim();
      paper.closingLine = (dialog.querySelector('#eb-closing') as HTMLInputElement).value.trim();
      paper.fontSizePt = Number((dialog.querySelector('#eb-font-pt') as HTMLInputElement).value) || 13.5;
      paper.lineSpacing = Number((dialog.querySelector('#eb-line-sp') as HTMLInputElement).value) || 1.55;
      paper.attachmentName = (dialog.querySelector('#eb-file-name') as HTMLInputElement).value;
      paper.attachmentUrl = (dialog.querySelector('#eb-file-url') as HTMLInputElement).value;
      closeModal();
      renderTeacherExamBuilderView(container);
    });
    dialog.querySelector('#eb-logo-upload')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const processed = await compressImageFileToDataUrl(file);
        store.setSchoolLogo(processed.dataUrl);
        showToast('تم حفظ شعار المدرسة المخصص للطباعة');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر قراءة صورة الشعار.');
      }
    });
    dialog.querySelector('#eb-logo-clear')?.addEventListener('click', () => {
      store.setSchoolLogo(undefined);
      showToast('تمت استعادة الشعار الرسمي الافتراضي');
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

  // More dropdown toggle & cleanup
  const moreBtn = document.getElementById('eb-more-btn');
  const moreMenu = document.getElementById('eb-more-menu');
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

  document.getElementById('eb-settings-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    openSettings();
  });
  document.getElementById('eb-batch-print-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    openBatchModelsPrintModal({
      paper,
      schoolName: s.letterhead.school,
      gradeName,
      subjectName: subName,
      academicYear: s.term,
    });
  });
  document.getElementById('eb-quick-grade-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    openQuickGradingModal({ paper, gradeName, subjectName: subName });
  });
  document.getElementById('eb-dup-paper-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    openDuplicateExamModal({
      paper,
      grades: gradeOptions,
      subjects: subjectOptions.length ? subjectOptions : s.subjectCatalog,
      onDuplicated: (cloned) => {
        selectedPaperId = cloned.id;
        draftPaper = clonePaper(cloned);
        renderTeacherExamBuilderView(container);
      },
    });
  });
  document.getElementById('eb-open-bank-btn')?.addEventListener('click', () => {
    openQuestionBankModal({
      paper,
      grades: gradeOptions,
      subjects: subjectOptions.length ? subjectOptions : s.subjectCatalog,
      onImport: (imported) => {
        paper.questions.push(...imported);
        renderTeacherExamBuilderView(container);
        showToast(`تم استيراد ${imported.length} سؤال من بنك الأسئلة`);
      },
    });
  });
  document.getElementById('eb-inline-edit-meta-btn')?.addEventListener('click', openSettings);
  document.getElementById('eb-preview-btn')?.addEventListener('click', openPreviewModal);

  document.getElementById('eb-template-select')?.addEventListener('change', (e) => {
    paper.templateId = (e.target as HTMLSelectElement).value as ExamTemplateId;
    showToast('تم تغيير قالب الورقة — اضغط «معاينة الورقة» أو «طباعة»');
  });
  document.getElementById('eb-model-select')?.addEventListener('change', (e) => {
    activePreviewModel = (e.target as HTMLSelectElement).value as ExamModelCode;
  });
  document.getElementById('eb-key-toggle')?.addEventListener('change', (e) => {
    activePreviewAnswerKey = (e.target as HTMLInputElement).checked;
  });

  // Add question -> ALWAYS opens modal form
  container.querySelectorAll<HTMLButtonElement>('[data-eb-add-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qType = btn.dataset.ebAddQ as ExamQuestionType;
      openQuestionFormModal(qType);
    });
  });

  // Save single question to Question Bank / Edit / Reorder / Delete existing questions
  container.querySelectorAll<HTMLButtonElement>('[data-q-bank]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = paper.questions.find((x) => x.id === btn.dataset.qBank);
      if (!q) return;
      const res = store.upsertQuestionBankItem({
        ...q,
        id: `QB-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        gradeLevelId: paper.gradeLevelId,
        subjectKey: paper.subjectKey,
        teacherId: paper.teacherId,
        teacherName: paper.teacherName,
        createdAt: new Date().toISOString().slice(0, 10),
      });
      if (res.ok) {
        showToast('تم حفظ السؤال في بنك الأسئلة المشترك');
        renderTeacherExamBuilderView(container);
      } else {
        showToast(res.error || 'تعذر الحفظ بالبنك');
      }
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-q-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = paper.questions.find((x) => x.id === btn.dataset.qEdit);
      if (q) openQuestionFormModal(q.type, q);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-q-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      paper.questions = paper.questions.filter((q) => q.id !== btn.dataset.qDel);
      renderTeacherExamBuilderView(container);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-q-up]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.qUp);
      if (idx > 0 && idx < paper.questions.length) {
        [paper.questions[idx - 1], paper.questions[idx]] = [paper.questions[idx], paper.questions[idx - 1]];
        renderTeacherExamBuilderView(container);
      }
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-q-down]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.qDown);
      if (idx >= 0 && idx < paper.questions.length - 1) {
        [paper.questions[idx], paper.questions[idx + 1]] = [paper.questions[idx + 1], paper.questions[idx]];
        renderTeacherExamBuilderView(container);
      }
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

  // Print sheet
  document.getElementById('eb-print-btn')?.addEventListener('click', () => {
    closeMoreMenu();
    const printed = printHtmlDocument({
      title: `${paper.title || 'ورقة اختبار'} - ${EXAM_MODEL_LABELS[activePreviewModel]}`,
      bodyHtml: buildExamPrintBody(),
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 8,
    });
    showToast(printed ? 'تم تجهيز نموذج الاختبار وفتح نافذة الطباعة' : 'تعذر فتح نافذة الطباعة');
  });

  // Direct PDF download
  document.getElementById('eb-pdf-btn')?.addEventListener('click', async () => {
    closeMoreMenu();
    const ok = await downloadPdfDocument(
      `${paper.title || 'ورقة_اختبار'}_${activePreviewModel}${activePreviewAnswerKey ? '_اجابة' : ''}.pdf`,
      {
        title: `${paper.title || 'ورقة اختبار'} - ${EXAM_MODEL_LABELS[activePreviewModel]}`,
        bodyHtml: buildExamPrintBody(),
        paperSize: 'A4',
        orientation: 'portrait',
        marginMm: 8,
      }
    );
    showToast(ok ? 'تم تنزيل نموذج الاختبار بصيغة PDF' : 'تعذر إنشاء ملف PDF');
  });
}
