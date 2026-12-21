import { QUESTION_TYPE_LABELS } from '../core/academicExpansionLogic';
import {
  EXAM_MODEL_LABELS,
  EXAM_TEMPLATE_LIST,
  renderExamPaperBundleHtml,
} from '../core/examPaperTemplates';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { downloadPdfDocument, printHtmlDocument } from '../core/printEngine';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type {
  ExamModelCode,
  ExamPaper,
  ExamQuestion,
  ExamQuestionType,
  ExamTemplateId,
  GradeLevel,
  QuestionBankItem,
  Subject,
} from '../core/types';

export function openQuestionBankModal(params: {
  paper: ExamPaper;
  grades: GradeLevel[];
  subjects: Subject[];
  onImport: (imported: ExamQuestion[]) => void;
}): void {
  const { paper, grades, subjects, onImport } = params;
  let filterSub = paper.subjectKey || '';
  let filterGrade = '';
  let filterType: ExamQuestionType | '' = '';
  let search = '';
  const selectedIds = new Set<string>();

  const dialog = openModal(
    'بنك الأسئلة المشترك',
    `
      <div class="gm-form-stack" style="gap:10px;">
        <div class="gm-form-grid" style="grid-template-columns:1.4fr 1fr 1fr 1fr;">
          <input id="qb-search" type="search" class="ctrl" placeholder="ابحث في نص السؤال أو الوسوم..." />
          <select id="qb-sub" class="ctrl">
            <option value="">كل المواد</option>
            ${subjects.map((sb) => `<option value="${escapeHtml(sb.key)}" ${filterSub === sb.key ? 'selected' : ''}>${escapeHtml(sb.name)}</option>`).join('')}
          </select>
          <select id="qb-grade" class="ctrl">
            <option value="">كل الصفوف</option>
            ${grades.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`).join('')}
          </select>
          <select id="qb-type" class="ctrl">
            <option value="">كل الأنواع</option>
            ${(Object.keys(QUESTION_TYPE_LABELS) as ExamQuestionType[]).map((t) => `<option value="${t}">${escapeHtml(QUESTION_TYPE_LABELS[t])}</option>`).join('')}
          </select>
        </div>

        <div id="qb-list" style="max-height:46vh;overflow:auto;display:flex;flex-direction:column;gap:8px;"></div>

        <div class="toolbar" style="justify-content:space-between;align-items:center;border-top:1px solid var(--border-hairline);padding-top:8px;">
          <span id="qb-count" class="meta-line">المحدد: 0 سؤال</span>
          <div class="toolbar-group" style="gap:6px;">
            <button type="button" class="btn" id="qb-close-btn">إغلاق</button>
            <button type="button" class="btn btn-primary" id="qb-import-btn">استيراد المحدد للورقة</button>
          </div>
        </div>
      </div>
    `,
    '780px'
  );
  if (!dialog) return;

  const listEl = dialog.querySelector<HTMLElement>('#qb-list');
  const countEl = dialog.querySelector<HTMLElement>('#qb-count');

  const updateCount = () => {
    if (countEl) countEl.textContent = `المحدد: ${selectedIds.size} سؤال`;
  };

  const renderList = () => {
    if (!listEl) return;
    const bank = store.state.questionBank || [];
    const qLower = search.trim().toLowerCase();
    const filtered = bank.filter((item) => {
      if (filterSub && item.subjectKey !== filterSub) return false;
      if (filterGrade && item.gradeLevelId !== filterGrade) return false;
      if (filterType && item.type !== filterType) return false;
      if (qLower) {
        const hay = `${item.prompt} ${(item.tags || []).join(' ')} ${item.formulaText || ''}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="gm-empty-box">لا توجد أسئلة مطابقة في البنك حالياً. يمكنك حفظ أي سؤال مباشرة من نافذة إضافة/تعديل السؤال أو عبر زر «حفظ بالبنك».</div>`;
      return;
    }

    const gradeNameMap = new Map(grades.map((g) => [g.id, g.name]));
    const subNameMap = new Map(subjects.map((sb) => [sb.key, sb.name]));

    listEl.innerHTML = filtered
      .map((item: QuestionBankItem) => {
        const checked = selectedIds.has(item.id) ? 'checked' : '';
        return `
          <div class="gm-question-card" style="padding:9px 11px;gap:4px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <label style="display:inline-flex;align-items:center;gap:7px;cursor:pointer;font-weight:700;font-size:0.86rem;">
                <input type="checkbox" class="qb-check" data-qb-id="${escapeHtml(item.id)}" ${checked} />
                <span>${escapeHtml(QUESTION_TYPE_LABELS[item.type])} · ${item.marks} درجة</span>
              </label>
              <div class="toolbar-group" style="gap:6px;align-items:center;">
                <span class="meta-line">${escapeHtml(subNameMap.get(item.subjectKey) || item.subjectKey)} · ${escapeHtml(gradeNameMap.get(item.gradeLevelId) || 'عام')}</span>
                <button type="button" class="btn btn-sm btn-danger" style="min-height:26px;padding:1px 7px;" data-qb-del="${escapeHtml(item.id)}">حذف</button>
              </div>
            </div>
            <div style="font-size:0.88rem;">${escapeHtml(item.prompt || (item.type === 'matching' ? `سؤال وصل (${item.matchingPairs?.length || 0} أزواج)` : '—'))}</div>
            ${item.formulaText ? `<div dir="ltr" style="font-family:serif;font-size:0.85rem;color:var(--text-secondary);">${escapeHtml(item.formulaText)}</div>` : ''}
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll<HTMLInputElement>('.qb-check').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = chk.dataset.qbId || '';
        if (chk.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        updateCount();
      });
    });
    listEl.querySelectorAll<HTMLButtonElement>('[data-qb-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.qbDel || '';
        store.deleteQuestionBankItem(id);
        selectedIds.delete(id);
        updateCount();
        renderList();
        showToast('تم حذف السؤال من البنك');
      });
    });
  };

  renderList();
  dialog.querySelector('#qb-search')?.addEventListener('input', (e) => {
    search = (e.target as HTMLInputElement).value;
    renderList();
  });
  dialog.querySelector('#qb-sub')?.addEventListener('change', (e) => {
    filterSub = (e.target as HTMLSelectElement).value;
    renderList();
  });
  dialog.querySelector('#qb-grade')?.addEventListener('change', (e) => {
    filterGrade = (e.target as HTMLSelectElement).value;
    renderList();
  });
  dialog.querySelector('#qb-type')?.addEventListener('change', (e) => {
    filterType = (e.target as HTMLSelectElement).value as ExamQuestionType | '';
    renderList();
  });
  dialog.querySelector('#qb-close-btn')?.addEventListener('click', closeModal);
  dialog.querySelector('#qb-import-btn')?.addEventListener('click', () => {
    if (!selectedIds.size) {
      showToast('حدد سؤالاً واحداً على الأقل للاستيراد.');
      return;
    }
    const bank = store.state.questionBank || [];
    const imported: ExamQuestion[] = bank
      .filter((b) => selectedIds.has(b.id))
      .map((b, idx) => ({
        id: `Q-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        type: b.type,
        prompt: b.prompt,
        marks: b.marks,
        options: b.options ? [...b.options] : undefined,
        correctAnswer: b.correctAnswer,
        matchingPairs: b.matchingPairs ? b.matchingPairs.map((p) => ({ ...p })) : undefined,
        blanksAnswers: b.blanksAnswers ? [...b.blanksAnswers] : undefined,
        answerLines: b.answerLines,
        imageDataUrl: b.imageDataUrl,
        formulaText: b.formulaText,
      }));
    closeModal();
    onImport(imported);
  });
}

export function openDuplicateExamModal(params: {
  paper: ExamPaper;
  grades: GradeLevel[];
  subjects: Subject[];
  onDuplicated: (cloned: ExamPaper) => void;
}): void {
  const { paper, grades, subjects, onDuplicated } = params;
  const dialog = openModal(
    'نسخ ورقة الاختبار لفصل أو مادة أخرى',
    `
      <div class="gm-form-stack" style="gap:10px;">
        <div id="dup-err" class="notice-banner notice-danger" style="display:none;"></div>
        <div class="form-field">
          <label for="dup-title">عنوان النسخة الجديدة *</label>
          <input id="dup-title" type="text" class="ctrl" value="${escapeHtml(`${paper.title || 'اختبار'} (نسخة)`)}" />
        </div>
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="dup-grade">الصف الدراسي</label>
            <select id="dup-grade" class="ctrl">
              ${grades.map((g) => `<option value="${escapeHtml(g.id)}" ${paper.gradeLevelId === g.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="dup-sub">المادة الدراسية</label>
            <select id="dup-sub" class="ctrl">
              ${subjects.map((sb) => `<option value="${escapeHtml(sb.key)}" ${paper.subjectKey === sb.key ? 'selected' : ''}>${escapeHtml(sb.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="dup-sec">الشعبة الجديدة</label>
            <input id="dup-sec" type="text" class="ctrl" value="${escapeHtml(paper.sectionLabel || '')}" placeholder="مثال: ب" />
          </div>
        </div>
        <div class="toolbar" style="justify-content:flex-end;gap:8px;">
          <button type="button" class="btn" id="dup-cancel">إلغاء</button>
          <button type="button" class="btn btn-primary" id="dup-confirm">إنشاء النسخة</button>
        </div>
      </div>
    `,
    '560px'
  );
  if (!dialog) return;

  dialog.querySelector('#dup-cancel')?.addEventListener('click', closeModal);
  dialog.querySelector('#dup-confirm')?.addEventListener('click', () => {
    const res = store.duplicateExamPaper(paper.id, {
      title: (dialog.querySelector('#dup-title') as HTMLInputElement).value,
      gradeLevelId: (dialog.querySelector('#dup-grade') as HTMLSelectElement).value,
      subjectKey: (dialog.querySelector('#dup-sub') as HTMLSelectElement).value,
      sectionLabel: (dialog.querySelector('#dup-sec') as HTMLInputElement).value,
    });
    if (!res.ok || !res.paper) {
      const err = dialog.querySelector<HTMLElement>('#dup-err');
      if (err) {
        err.textContent = res.error || 'تعذر النسخ (احفظ الورقة كمسودة أولاً).';
        err.style.display = 'block';
      }
      return;
    }
    closeModal();
    onDuplicated(res.paper);
    showToast(`تم نسخ الاختبار بنجاح: ${res.paper.title}`);
  });
}

export function openBatchModelsPrintModal(params: {
  paper: ExamPaper;
  schoolName: string;
  gradeName: string;
  subjectName: string;
  academicYear: string;
}): void {
  const { paper, schoolName, gradeName, subjectName, academicYear } = params;
  const templateIdInit: ExamTemplateId = paper.templateId || 'yemeni_geometric';
  const fontInit = paper.fontSizePt || 13.5;
  const lineInit = paper.lineSpacing || 1.55;

  const dialog = openModal(
    'طباعة وتحميل جميع النماذج دفعة واحدة',
    `
      <div class="gm-form-stack" style="gap:12px;">
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="bm-template">قالب الطباعة</label>
            <select id="bm-template" class="ctrl">
              ${EXAM_TEMPLATE_LIST.map((t) => `<option value="${t.id}" ${templateIdInit === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="bm-font">حجم الخط (px)</label>
            <input id="bm-font" type="number" min="10" max="17" step="0.5" class="ctrl tabular-nums" value="${fontInit}" />
          </div>
          <div class="form-field">
            <label for="bm-line">تباعد السطور</label>
            <input id="bm-line" type="number" min="1.2" max="2.0" step="0.05" class="ctrl tabular-nums" value="${lineInit}" />
          </div>
        </div>

        <div class="desk-tile" style="gap:8px;">
          <strong>النماذج المطلوب تضمينها في الملف:</strong>
          <div style="display:flex;flex-wrap:wrap;gap:14px;">
            ${(['A', 'B', 'C'] as ExamModelCode[])
              .map(
                (m) => `
              <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" class="bm-model" value="${m}" checked />
                <span>${escapeHtml(EXAM_MODEL_LABELS[m])}</span>
              </label>`
              )
              .join('')}
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:700;color:var(--accent-primary);">
              <input type="checkbox" id="bm-keys" checked />
              <span>إرفاق نموذج الإجابة لكل نموذج</span>
            </label>
          </div>
          <div id="bm-summary" class="meta-line">إجمالي الصفحات المتوقعة: 6 صفحات (أ/ب/ج + نماذج الإجابة)</div>
        </div>

        <div class="toolbar" style="justify-content:flex-end;gap:8px;">
          <button type="button" class="btn" id="bm-cancel">إغلاق</button>
          <button type="button" class="btn" id="bm-pdf-btn">${icon('import', 14)}<span>تحميل PDF موحد</span></button>
          <button type="button" class="btn btn-primary" id="bm-print-btn">${icon('print', 14)}<span>طباعة الكل</span></button>
        </div>
      </div>
    `,
    '600px'
  );
  if (!dialog) return;

  const getOpts = () => {
    const templateId = (dialog.querySelector('#bm-template') as HTMLSelectElement).value as ExamTemplateId;
    const fontSizePt = Number((dialog.querySelector('#bm-font') as HTMLInputElement).value) || 13.5;
    const lineSpacing = Number((dialog.querySelector('#bm-line') as HTMLInputElement).value) || 1.55;
    const models = Array.from(dialog.querySelectorAll<HTMLInputElement>('.bm-model:checked')).map(
      (el) => el.value as ExamModelCode
    );
    const includeAnswerKeys = (dialog.querySelector('#bm-keys') as HTMLInputElement).checked;
    return { templateId, fontSizePt, lineSpacing, models, includeAnswerKeys };
  };

  const refreshSummary = () => {
    const { models, includeAnswerKeys } = getOpts();
    const pages = models.length * (includeAnswerKeys ? 2 : 1);
    const sumEl = dialog.querySelector('#bm-summary');
    if (sumEl) sumEl.textContent = `إجمالي النماذج/الصفحات الأساسية: ${pages} ورقة`;
  };
  dialog.querySelectorAll('.bm-model, #bm-keys').forEach((el) => el.addEventListener('change', refreshSummary));
  dialog.querySelector('#bm-cancel')?.addEventListener('click', closeModal);

  const buildBundle = () => {
    const opts = getOpts();
    paper.templateId = opts.templateId;
    paper.fontSizePt = opts.fontSizePt;
    paper.lineSpacing = opts.lineSpacing;
    return {
      opts,
      html: renderExamPaperBundleHtml({
        paper,
        schoolName,
        gradeName,
        subjectName,
        academicYear,
        templateId: opts.templateId,
        models: opts.models,
        includeAnswerKeys: opts.includeAnswerKeys,
        schoolLogoDataUrl: store.state.letterhead.logoDataUrl,
        fontSizePt: opts.fontSizePt,
        lineSpacing: opts.lineSpacing,
      }),
    };
  };

  dialog.querySelector('#bm-print-btn')?.addEventListener('click', () => {
    const { opts, html } = buildBundle();
    if (!opts.models.length) {
      showToast('اختر نموذجاً واحداً على الأقل.');
      return;
    }
    const ok = printHtmlDocument({
      title: `${paper.title || 'اختبار'} - حزمة النماذج`,
      bodyHtml: html,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 8,
    });
    showToast(ok ? 'تم تجهيز حزمة النماذج للطباعة' : 'تعذر فتح نافذة الطباعة');
  });

  dialog.querySelector('#bm-pdf-btn')?.addEventListener('click', async () => {
    const { opts, html } = buildBundle();
    if (!opts.models.length) {
      showToast('اختر نموذجاً واحداً على الأقل.');
      return;
    }
    const ok = await downloadPdfDocument(`${paper.title || 'اختبار'}_حزمة_النماذج.pdf`, {
      title: `${paper.title || 'اختبار'} - حزمة النماذج`,
      bodyHtml: html,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 8,
    });
    showToast(ok ? 'تم تحميل ملف PDF الموحد لجميع النماذج' : 'تعذر إنشاء ملف PDF');
  });
}

export function openQuickGradingModal(params: {
  paper: ExamPaper;
  gradeName: string;
  subjectName: string;
}): void {
  const { paper, gradeName, subjectName } = params;
  const s = store.state;
  const targetGrade = s.gradeLevels.find((g) => g.id === paper.gradeLevelId);
  const matchingStudents = s.students.filter(
    (st) =>
      st.status !== 'مستبعد' &&
      st.status !== 'منقول' &&
      (targetGrade ? st.gradeNum === targetGrade.legacyGradeNum : true)
  );
  const subj = s.subjects.find((x) => x.key === paper.subjectKey);
  const colOptions = subj?.cols?.length
    ? subj.cols
    : [
        { key: 'hw', label: 'واجبات', max: 10, bulk: true },
        { key: 'quiz', label: 'اختبار قصير / شهري', max: 20, bulk: true },
        { key: 'final', label: 'اختبار نهائي', max: 50, bulk: true },
      ];
  const defaultColKey = paper.type === 'final' ? colOptions[colOptions.length - 1].key : colOptions[0]?.key || 'quiz';

  const dialog = openModal(
    `رصد درجات الاختبار مباشرة · ${paper.title || subjectName}`,
    `
      <div class="gm-form-stack" style="gap:10px;">
        <div class="gm-form-grid" style="grid-template-columns:1fr 1fr;">
          <div class="form-field">
            <label for="qg-col">عمود دفتر الدرجات المستهدف (${escapeHtml(subjectName)})</label>
            <select id="qg-col" class="ctrl">
              ${colOptions.map((c) => `<option value="${escapeHtml(c.key)}" ${c.key === defaultColKey ? 'selected' : ''}>${escapeHtml(c.label)} (العظمى: ${c.max})</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label>الصف المستهدف</label>
            <input type="text" class="ctrl" value="${escapeHtml(gradeName)} (${matchingStudents.length} طالب)" disabled />
          </div>
        </div>

        <div style="max-height:46vh;overflow:auto;border:1px solid var(--border-hairline);border-radius:var(--radius-sm);">
          <table class="data-table" style="width:100%;">
            <thead>
              <tr>
                <th>الطالب/ة</th>
                <th>الشعبة</th>
                <th style="width:140px;">الدرجة (من ${paper.maxScore})</th>
              </tr>
            </thead>
            <tbody>
              ${
                matchingStudents.length
                  ? matchingStudents
                      .map(
                        (st) => `
                  <tr>
                    <td><strong>${escapeHtml(st.name)}</strong></td>
                    <td>${escapeHtml(st.grade)}</td>
                    <td><input type="number" min="0" max="${paper.maxScore}" step="0.5" class="ctrl tabular-nums qg-score" data-st-id="${escapeHtml(st.id)}" placeholder="—" style="min-height:32px;padding:3px 8px;" /></td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="3" style="text-align:center;padding:14px;">لا يوجد طلاب مسجلون في هذا الصف.</td></tr>`
              }
            </tbody>
          </table>
        </div>

        <div class="toolbar" style="justify-content:flex-end;gap:8px;">
          <button type="button" class="btn" id="qg-cancel">إغلاق</button>
          <button type="button" class="btn btn-primary" id="qg-save">حفظ الدرجات في الدفتر</button>
        </div>
      </div>
    `,
    '680px'
  );
  if (!dialog) return;

  const colSelect = dialog.querySelector<HTMLSelectElement>('#qg-col');
  const preload = () => {
    const colKey = colSelect?.value || defaultColKey;
    dialog.querySelectorAll<HTMLInputElement>('.qg-score').forEach((inp) => {
      const sid = inp.dataset.stId || '';
      const row = store.state.gradebookRows.find((r) => r.studentId === sid);
      const val = row?.scores?.[paper.subjectKey]?.[colKey];
      inp.value = typeof val === 'number' ? String(val) : '';
    });
  };
  preload();
  colSelect?.addEventListener('change', preload);
  dialog.querySelector('#qg-cancel')?.addEventListener('click', closeModal);
  dialog.querySelector('#qg-save')?.addEventListener('click', () => {
    const colKey = colSelect?.value || defaultColKey;
    let savedCount = 0;
    dialog.querySelectorAll<HTMLInputElement>('.qg-score').forEach((inp) => {
      const sid = inp.dataset.stId || '';
      const raw = inp.value.trim();
      if (raw === '') return;
      const num = Math.max(0, Math.min(paper.maxScore, Number(raw)));
      if (!Number.isFinite(num)) return;
      store.setGradebookCell(sid, colKey, num, paper.subjectKey);
      savedCount++;
    });
    closeModal();
    showToast(`تم رصد وحفظ ${savedCount} درجة في دفتر درجات ${subjectName}`);
  });
}
