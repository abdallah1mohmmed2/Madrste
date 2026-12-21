import {
  BOOK_CONDITION_LABELS,
  sanitizeExternalUrl,
} from '../core/academicExpansionLogic';
import { cloudAssets, readValidatedPdfFile } from '../core/cloudAssets';
import { formatAssetSizeKb } from '../core/cloudAssetsLogic';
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
import type { SubjectBook } from '../core/types';

let filterGradeId = 'all';
let filterSubjectKey = 'all';

function openBookModal(container: HTMLElement, editing?: SubjectBook): void {
  const s = store.state;
  const identity = teacherPortalStore.getActiveIdentity();
  const isTeacher = teacherPortalStore.isTeacherMode();
  const activeGrades = GradesConfigRepository.getActiveGradeLevels(s);
  const gradePool = activeGrades.length ? activeGrades : s.gradeLevels;
  const grades = filterGradeLevelsForTeacher(gradePool, s.sections, identity, isTeacher);
  const subjects = filterSubjectsForTeacher(s.subjectCatalog, identity, isTeacher);
  const bookId = editing?.id || `SBK-${Date.now()}`;
  const defaultGradeId =
    editing?.gradeLevelId || (filterGradeId !== 'all' ? filterGradeId : grades[0]?.id || '');
  const defaultSubKey =
    editing?.subjectKey || (filterSubjectKey !== 'all' ? filterSubjectKey : subjects[0]?.key || 'math');
  let pendingPdfDataUrl = '';
  let pendingPdfFileName = '';

  openModal(
    editing ? `تعديل كتاب / مرجع: ${editing.title}` : 'إضافة كتاب أو مرجع مادة دراسية',
    `
      <form id="sb-form" class="gm-form-stack">
        <div class="gm-form-grid">
          <div class="form-field">
            <label for="sb-grade">الصف الدراسي</label>
            <select id="sb-grade" class="ctrl">
              ${(grades.length ? grades : gradePool)
                .map(
                  (g) => `<option value="${escapeHtml(g.id)}" ${g.id === defaultGradeId ? 'selected' : ''}>${escapeHtml(g.name)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="sb-subject">المادة الدراسية</label>
            <select id="sb-subject" class="ctrl">
              ${(subjects.length ? subjects : s.subjectCatalog)
                .map(
                  (sub) => `<option value="${escapeHtml(sub.key)}" ${sub.key === defaultSubKey ? 'selected' : ''}>${escapeHtml(sub.name)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-field">
          <label for="sb-title">عنوان الكتاب أو المرجع *</label>
          <input id="sb-title" type="text" class="ctrl" required value="${escapeHtml(editing?.title || '')}" placeholder="مثال: كتاب الرياضيات — الجزء الأول" />
        </div>

        <div class="gm-form-grid">
          <div class="form-field">
            <label for="sb-edition">الطبعة / السنة</label>
            <input id="sb-edition" type="text" class="ctrl" value="${escapeHtml(editing?.edition || 'طبعة 2026 / 2027')}" />
          </div>
          <div class="form-field">
            <label for="sb-author">الجهة / المؤلف</label>
            <input id="sb-author" type="text" class="ctrl" value="${escapeHtml(editing?.author || '')}" placeholder="قطاع المناهج / مؤلف خارجي" />
          </div>
        </div>

        <div class="gm-form-grid">
          <div class="form-field">
            <label for="sb-pages">إجمالي الصفحات</label>
            <input id="sb-pages" type="number" min="0" class="ctrl tabular-nums" value="${editing?.totalPages ?? 120}" />
          </div>
          <div class="form-field">
            <label for="sb-units">عدد الوحدات</label>
            <input id="sb-units" type="number" min="0" class="ctrl tabular-nums" value="${editing?.totalUnits ?? 6}" />
          </div>
          <div class="form-field">
            <label for="sb-cond">مرجع الحالة</label>
            <select id="sb-cond" class="ctrl">
              <option value="both" ${!editing || editing.conditionRef === 'both' ? 'selected' : ''}>جديد ومستخدم</option>
              <option value="new" ${editing?.conditionRef === 'new' ? 'selected' : ''}>جديد فقط</option>
              <option value="used" ${editing?.conditionRef === 'used' ? 'selected' : ''}>مستخدم فقط</option>
            </select>
          </div>
        </div>

        <div class="gm-form-grid">
          <div class="form-field">
            <label for="sb-new">عدد النسخ الجديدة</label>
            <input id="sb-new" type="number" min="0" class="ctrl tabular-nums" value="${editing?.newCount ?? 0}" />
          </div>
          <div class="form-field">
            <label for="sb-used">عدد النسخ المستخدمة</label>
            <input id="sb-used" type="number" min="0" class="ctrl tabular-nums" value="${editing?.usedCount ?? 0}" />
          </div>
        </div>

        <div class="gm-breakdown-box">
          <div class="gm-breakdown-title" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span>ملف PDF مرفق (سحابي حتى 350 ك.ب أو رابط خارجي)</span>
            <label class="btn btn-sm" style="cursor:pointer;">
              ${icon('upload', 14)}
              <span>اختيار PDF من الجهاز</span>
              <input type="file" id="sb-pdf-upload" accept="application/pdf" style="display:none;" />
            </label>
          </div>
          <div id="sb-pdf-upload-status" class="meta-line" style="margin-bottom:8px;"></div>
          <div class="gm-form-grid">
            <div class="form-field">
              <label for="sb-pdf-name">اسم ملف PDF / المرجع (اختياري)</label>
              <input id="sb-pdf-name" type="text" class="ctrl" value="${escapeHtml(editing?.pdfFileName || '')}" placeholder="مثال: دليل_المعلم_رياضيات.pdf" />
            </div>
            <div class="form-field">
              <label for="sb-pdf-url">رابط PDF مباشر (اختياري https://)</label>
              <input id="sb-pdf-url" type="url" class="ctrl" value="${escapeHtml(editing?.pdfUrl || '')}" placeholder="https://..." />
            </div>
          </div>
        </div>

        <div class="form-field">
          <label for="sb-notes">ملاحظات</label>
          <textarea id="sb-notes" class="ctrl" rows="2">${escapeHtml(editing?.notes || '')}</textarea>
        </div>

        <div class="gm-modal-actions">
          <button type="submit" class="btn btn-primary">${editing ? 'حفظ التعديلات' : 'إضافة ومزامنة مع إدارة الصفوف'}</button>
          <button type="button" class="btn" id="sb-cancel">إلغاء</button>
        </div>
      </form>
    `,
    '600px'
  );

  document.getElementById('sb-cancel')?.addEventListener('click', closeModal);
  document.getElementById('sb-pdf-upload')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const statusEl = document.getElementById('sb-pdf-upload-status');
    try {
      const processed = await readValidatedPdfFile(file);
      pendingPdfDataUrl = processed.dataUrl;
      pendingPdfFileName = file.name;
      const nameInput = document.getElementById('sb-pdf-name') as HTMLInputElement | null;
      if (nameInput && !nameInput.value.trim()) nameInput.value = file.name;
      if (statusEl) statusEl.textContent = `جاهز للرفع: ${file.name} (${formatAssetSizeKb(processed.sizeBytes)})`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ملف PDF غير صالح أو يتجاوز 350 ك.ب';
      if (statusEl) statusEl.textContent = msg;
      showToast(msg);
    }
  });

  document.getElementById('sb-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const book: SubjectBook = {
      id: bookId,
      gradeLevelId: (document.getElementById('sb-grade') as HTMLSelectElement).value,
      subjectKey: (document.getElementById('sb-subject') as HTMLSelectElement).value,
      title: (document.getElementById('sb-title') as HTMLInputElement).value,
      edition: (document.getElementById('sb-edition') as HTMLInputElement).value,
      author: (document.getElementById('sb-author') as HTMLInputElement).value.trim(),
      totalPages: Number((document.getElementById('sb-pages') as HTMLInputElement).value || 0),
      totalUnits: Number((document.getElementById('sb-units') as HTMLInputElement).value || 0),
      conditionRef: (document.getElementById('sb-cond') as HTMLSelectElement)
        .value as SubjectBook['conditionRef'],
      newCount: Number((document.getElementById('sb-new') as HTMLInputElement).value || 0),
      usedCount: Number((document.getElementById('sb-used') as HTMLInputElement).value || 0),
      pdfFileName: (document.getElementById('sb-pdf-name') as HTMLInputElement).value.trim() || pendingPdfFileName,
      pdfUrl: sanitizeExternalUrl((document.getElementById('sb-pdf-url') as HTMLInputElement).value),
      notes: (document.getElementById('sb-notes') as HTMLTextAreaElement).value.trim(),
      updatedBy: identity.displayName || 'إدارة المدرسة',
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    const res = store.saveSubjectBook(book);
    if (!res.ok) {
      showToast(res.error || 'تعذر حفظ الكتاب.');
      return;
    }
    if (pendingPdfDataUrl) {
      await cloudAssets.putAsset({
        kind: 'teacher_doc',
        targetId: `book__${book.id}`,
        fileName: pendingPdfFileName || book.pdfFileName || `${book.title}.pdf`,
        dataUrl: pendingPdfDataUrl,
        meta: { bookId: book.id, gradeLevelId: book.gradeLevelId, subjectKey: book.subjectKey },
      });
    }
    closeModal();
    showToast('تم حفظ الكتاب ومزامنته تلقائياً مع تبويب «المواد الدراسية» ومخزون الكتب');
    renderSubjectBooksManagerView(container);
  });
}

export function renderSubjectBooksManagerView(container: HTMLElement): void {
  const s = store.state;
  const identity = teacherPortalStore.getActiveIdentity();
  const isTeacher = teacherPortalStore.isTeacherMode();
  const activeGrades = GradesConfigRepository.getActiveGradeLevels(s);
  const gradePool = activeGrades.length ? activeGrades : s.gradeLevels;
  const grades = filterGradeLevelsForTeacher(gradePool, s.sections, identity, isTeacher);
  const subjects = filterSubjectsForTeacher(s.subjectCatalog, identity, isTeacher);
  const allowedGradeIds = new Set(grades.map((g) => g.id));
  const allowedSubKeys = new Set(subjects.map((x) => x.key));
  const gradeById = new Map(s.gradeLevels.map((g) => [g.id, g.name]));
  const subByKey = new Map(s.subjectCatalog.map((x) => [x.key, x.name]));

  const filtered = s.subjectBooks.filter((b) => {
    if (isTeacher && (!allowedGradeIds.has(b.gradeLevelId) || !allowedSubKeys.has(b.subjectKey))) return false;
    if (filterGradeId !== 'all' && b.gradeLevelId !== filterGradeId) return false;
    if (filterSubjectKey !== 'all' && b.subjectKey !== filterSubjectKey) return false;
    return true;
  });

  container.innerHTML = `
    <section class="surface-card">
      <div class="toolbar">
        <div class="toolbar-group">
          <select id="sb-filter-grade" class="ctrl" aria-label="تصفية حسب الصف">
            <option value="all" ${filterGradeId === 'all' ? 'selected' : ''}>${isTeacher ? 'صفوفي المسندة' : 'كل الصفوف'}</option>
            ${grades
              .map(
                (g) => `<option value="${escapeHtml(g.id)}" ${filterGradeId === g.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`
              )
              .join('')}
          </select>
          <select id="sb-filter-sub" class="ctrl" aria-label="تصفية حسب المادة">
            <option value="all" ${filterSubjectKey === 'all' ? 'selected' : ''}>${isTeacher ? 'موادي المسندة' : 'كل المواد'}</option>
            ${subjects
              .map(
                (sub) => `<option value="${escapeHtml(sub.key)}" ${filterSubjectKey === sub.key ? 'selected' : ''}>${escapeHtml(sub.name)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-primary btn-sm" id="sb-add-btn">
            ${icon('plus', 14)}
            <span>إضافة كتاب / مرجع PDF</span>
          </button>
        </div>
      </div>

      <div class="meta-line" style="margin-bottom:12px;">
        <span>الكتب والمراجع المرفقة تُزامن تلقائياً مع تبويب «3. المواد الدراسية» داخل إدارة الصفوف ومخزون الكتب · الإجمالي: <strong class="tabular-nums">${filtered.length}</strong></span>
      </div>

      ${
        !filtered.length
          ? `<div class="gm-empty-box">لا توجد كتب أو مراجع مطابقة للتصفية الحالية.</div>`
          : `
            <div class="gm-books-grid">
              ${filtered
                .map((b) => {
                  const href = sanitizeExternalUrl(b.pdfUrl);
                  const cloudPdf = cloudAssets.getAsset('teacher_doc', `book__${b.id}`);
                  return `
                    <article class="gm-book-card">
                      <div>
                        <strong style="font-size:0.96rem;">${escapeHtml(b.title)}</strong>
                        <div class="meta-line" style="margin-top:4px;">
                          <span>${escapeHtml(gradeById.get(b.gradeLevelId) || b.gradeLevelId)}</span>
                          <span class="meta-sep">·</span>
                          <span>${escapeHtml(subByKey.get(b.subjectKey) || b.subjectKey)}</span>
                        </div>
                        <div class="meta-line" style="margin-top:4px;">
                          <span>${escapeHtml(b.edition)}</span>
                          <span class="meta-sep">·</span>
                          <span class="tabular-nums">${b.totalPages} صفحة</span>
                          <span class="meta-sep">·</span>
                          <span class="tabular-nums">${b.totalUnits} وحدات</span>
                        </div>
                        <div class="meta-line" style="margin-top:4px;">
                          <span>${escapeHtml(BOOK_CONDITION_LABELS[b.conditionRef])}</span>
                          <span class="meta-sep">·</span>
                          <span class="tabular-nums">جديد: ${b.newCount} · مستخدم: ${b.usedCount}</span>
                        </div>
                        ${
                          cloudPdf || b.pdfFileName || href
                            ? `<div class="meta-line" style="margin-top:6px;">
                                <span>مرجع PDF: ${escapeHtml(cloudPdf?.fileName || b.pdfFileName || 'رابط مباشر')}</span>
                                ${cloudPdf ? `<span class="meta-sep">·</span><a href="${cloudPdf.dataUrl}" download="${escapeHtml(cloudPdf.fileName)}">تنزيل (${formatAssetSizeKb(cloudPdf.sizeBytes)})</a>` : href ? `<span class="meta-sep">·</span><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">فتح PDF</a>` : ''}
                              </div>`
                            : ''
                        }
                      </div>
                      <div class="toolbar-group" style="justify-content:flex-end;">
                        <button type="button" class="btn btn-sm" data-sb-edit="${escapeHtml(b.id)}">تعديل</button>
                        <button type="button" class="btn btn-sm btn-danger" data-sb-del="${escapeHtml(b.id)}">حذف</button>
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

  document.getElementById('sb-filter-grade')?.addEventListener('change', (e) => {
    filterGradeId = (e.target as HTMLSelectElement).value;
    renderSubjectBooksManagerView(container);
  });
  document.getElementById('sb-filter-sub')?.addEventListener('change', (e) => {
    filterSubjectKey = (e.target as HTMLSelectElement).value;
    renderSubjectBooksManagerView(container);
  });
  document.getElementById('sb-add-btn')?.addEventListener('click', () => openBookModal(container));
  container.querySelectorAll<HTMLButtonElement>('[data-sb-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const book = store.state.subjectBooks.find((x) => x.id === btn.dataset.sbEdit);
      if (book) openBookModal(container, book);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-sb-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteSubjectBook(btn.dataset.sbDel || '');
      showToast('تم حذف الكتاب / المرجع');
      renderSubjectBooksManagerView(container);
    });
  });
}
