import {
  mapSheetRowsToEtl,
  parseExcelWorkbook,
  type ParsedWorkbookSheet,
} from '../core/excelParser';
import { icon } from '../core/icons';
import {
  escapeHtml,
  findClassByCode,
  toEnglishDigits,
  validateEtlRow,
} from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  downloadCsvExcel,
  printHtmlDocument,
} from '../core/printEngine';
import { showToast } from '../core/shell';
import { store, type AppState } from '../core/store';
import type { EtlImportRow } from '../core/types';

let errorsOnly = false;
let uploadedFileName: string | null = null;
let uploadedSheets: ParsedWorkbookSheet[] = [];
let preBatchSnapshot: {
  students: AppState['students'];
  gradebookRows: AppState['gradebookRows'];
  attendance: AppState['attendance'];
  textbookCustody: AppState['textbookCustody'];
  financeAccounts: AppState['financeAccounts'];
  archiveDocs: AppState['archiveDocs'];
} | null = null;
let lastCommitCounts = { grades: 0, att: 0, books: 0 };

function createDefaultSampleRows(): EtlImportRow[] {
  return [
    { id: 1, rawName: 'عمر طارق الحربي', matchStatus: 'matched', matchedStudentId: 'ST-2041', score: '١٨', absent: '٢', books: 'true', missingAction: 'pending' },
    { id: 2, rawName: 'ياسر علي القحطاني', matchStatus: 'matched', matchedStudentId: 'ST-2110', score: '25', absent: '0', books: 'لم يسلم', missingAction: 'pending' },
    { id: 3, rawName: 'احمد طارق الحربي', matchStatus: 'fuzzy', matchedStudentId: '', score: 'غائب', absent: '-', books: 'لم يسلم', missingAction: 'pending' },
    { id: 4, rawName: 'سالم محمد العتيبي', matchStatus: 'matched', matchedStudentId: 'ST-1990', score: 'معذور', absent: '١', books: 'true', missingAction: 'pending' },
    { id: 5, rawName: 'طارق ناصر السبيعي', matchStatus: 'missing', matchedStudentId: '', score: '16', absent: '0', books: 'true', missingAction: 'pending' },
  ];
}

export function renderImportView(container: HTMLElement) {
  const s = store.state;
  const step = s.etlStep;

  const validations = s.etlRows.map((row) => ({ row, v: validateEtlRow(row) }));
  const totalCount = validations.length;
  const errCount = validations.filter((x) => x.v.errors.length > 0).length;
  const warnCount = validations.filter((x) => x.v.errors.length === 0 && x.v.warnings.length > 0).length;
  const readyCount = validations.filter((x) => x.v.isReady).length;

  let bodyHtml = '';

  if (step === 1) {
    const classSheets = s.classes.map((c) => `الشعبة ${c.code}`);
    const sheets = uploadedSheets.length > 0 ? uploadedSheets.map((sh) => sh.name) : [...classSheets, 'الكتب والمخزون'];
    bodyHtml = `
      <section class="surface-card">
        <div id="etl-dropzone" style="border: 2px dashed var(--accent-ring); border-radius: var(--radius-lg); background: var(--accent-soft); padding: 28px 18px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px;">
          ${icon('import', 28)}
          <h2 class="section-title">اسحب وأفلت ملف الإكسل هنا (.xls / .xlsx / .csv)</h2>
          <p class="meta-line" style="justify-content: center;">يدعم قراءة ملفات الإكسل الحقيقية وتفكيك الملفات المركبة (درجات + غياب + كتب) ومعالجة الأرقام الهندية</p>
          <input id="etl-file-input" type="file" accept=".xlsx,.xls,.csv" style="display: none;" />
          <div class="toolbar-group" style="margin-top: 6px;">
            <button type="button" class="btn btn-primary" id="etl-pick-file-btn">${icon('import', 15)}<span>اختيار ملف إكسل حقيقي من الجهاز</span></button>
            <button type="button" class="btn" id="etl-load-sample-btn">متابعة بملف تجريبي مركب</button>
            <button type="button" class="btn" id="etl-reset-rows-btn">إعادة ضبط بيانات العينة</button>
          </div>
        </div>

        <div class="notice-banner notice-success">
          <span>${
            uploadedFileName
              ? `تم تحليل الملف الفعلي: <strong>${escapeHtml(uploadedFileName)}</strong> · ${uploadedSheets.length} أوراق عمل · ${totalCount} صفوف جاهزة للفحص`
              : `بيانات العينة الجاهزة للفحص · <strong>كشف_مجمع_درجات_غياب_كتب_2026.xls</strong> · ${totalCount} صفوف`
          }</span>
        </div>

        <div class="bento-equal-2">
          <div class="form-field">
            <label for="etl-sheet-select">منتقي أوراق العمل (Sheet Selector · ${sheets.length})</label>
            <select id="etl-sheet-select" class="ctrl" aria-label="اختيار ورقة العمل من الملف">
              ${sheets
                .map(
                  (sh) => `<option value="${escapeHtml(sh)}" ${s.etlSelectedSheet === sh ? 'selected' : ''}>${escapeHtml(sh)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="form-field">
            <label for="etl-term-select">العام الدراسي والفصل المستهدف</label>
            <select id="etl-term-select" class="ctrl">
              <option value="2026-2" ${s.term === '2026-2' ? 'selected' : ''}>2026-2027 · الفصل الدراسي الثاني (ديسمبر)</option>
              <option value="2026-1" ${s.term === '2026-1' ? 'selected' : ''}>2026-2027 · الفصل الدراسي الأول</option>
            </select>
          </div>
        </div>

        <div class="toolbar" style="padding-top: 10px; border-top: 1px solid var(--border-hairline);">
          <span></span>
          <button type="button" class="btn btn-primary" data-etl-go="2">التالي: ربط الأعمدة والوجهة ${icon('arrowLeft', 15)}</button>
        </div>
      </section>
    `;
  } else if (step === 2) {
    bodyHtml = `
      <section class="surface-card">
        <div class="section-head">
          <div>
            <h2 class="section-title">مطابقة الأعمدة وتوجيه البيانات متعدد الجداول (Multi-Target Routing)</h2>
            <div class="meta-line"><span>الورقة النشطة: ${escapeHtml(s.etlSelectedSheet)}</span></div>
          </div>
          <div class="toolbar-group">
            <select id="etl-template-select" class="ctrl" aria-label="قالب الاستيراد">
              <option>قالب محفوظ: كشف المعلم المجمع (افتراضي)</option>
              <option>قالب محفوظ: كشف الوزارة (.xls)</option>
            </select>
            <button type="button" class="btn btn-sm" id="etl-save-tpl-btn">حفظ كقالب</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>عمود ملف الإكسل (المصدر)</th>
                <th>مثال من البيانات</th>
                <th>الجدول المستهدف (الوجهة)</th>
                <th>حقل النظام المطابق</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>رقم الجلوس</strong></td>
                <td class="tabular-nums">1001</td>
                <td><span class="status-text status-info">سجل الطلاب (المطابقة)</span></td>
                <td><select class="ctrl" aria-label="حقل رقم الجلوس"><option>seat_number (مفتاح مطابقة أول)</option></select></td>
              </tr>
              <tr>
                <td><strong>اسم التلميذ</strong></td>
                <td>عمر طارق الحربي</td>
                <td><span class="status-text status-info">سجل الطلاب (المطابقة)</span></td>
                <td><select class="ctrl" aria-label="حقل اسم الطالب"><option>full_name (مطابقة تطبيع نصي)</option></select></td>
              </tr>
              <tr>
                <td><strong>أعمال السنة (من 20)</strong></td>
                <td class="tabular-nums">١٨ / 25 / غائب</td>
                <td><span class="status-text status-purple">جدول رصد الدرجات</span></td>
                <td><select class="ctrl" aria-label="حقل أعمال السنة"><option>gradebook.written (الحد الأقصى 20)</option></select></td>
              </tr>
              <tr>
                <td><strong>أيام الغياب</strong></td>
                <td class="tabular-nums">٢ / - / معذور</td>
                <td><span class="status-text status-warning">جدول الحضور والغياب</span></td>
                <td><select class="ctrl" aria-label="حقل الغياب"><option>attendance.absent_days</option></select></td>
              </tr>
              <tr>
                <td><strong>استلام الكتب</strong></td>
                <td>مستلم / لم يسلم</td>
                <td><span class="status-text status-success">جدول عُهد الكتب</span></td>
                <td><select class="ctrl" aria-label="حقل الكتب"><option>textbooks.delivered (Boolean)</option></select></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="notice-banner" style="flex-direction: column; align-items: flex-start;">
          <strong>سياسة حل التعارض (عند وجود بيانات مرصودة مسبقاً في النظام)</strong>
          <div class="toolbar-group" style="gap: 16px;">
            <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
              <input type="radio" name="etl-conflict" value="overwrite" ${s.etlConflictPolicy === 'overwrite' ? 'checked' : ''} />
              تحديث الكل (Overwrite)
            </label>
            <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
              <input type="radio" name="etl-conflict" value="blanks" ${s.etlConflictPolicy === 'blanks' ? 'checked' : ''} />
              ملء الفارغ فقط (Fill Blanks Only)
            </label>
            <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
              <input type="radio" name="etl-conflict" value="skip" ${s.etlConflictPolicy === 'skip' ? 'checked' : ''} />
              تخطي المتعارض وعرضه للمراجعة (Skip & Flag)
            </label>
          </div>
        </div>

        <div class="toolbar" style="padding-top: 10px; border-top: 1px solid var(--border-hairline);">
          <button type="button" class="btn" data-etl-go="1">${icon('arrowRight', 15)} السابق</button>
          <button type="button" class="btn btn-primary" data-etl-go="3">التالي: التدقيق والتنظيف (Grid) ${icon('arrowLeft', 15)}</button>
        </div>
      </section>
    `;
  } else if (step === 3) {
    const visibleRows = validations.filter(({ v }) => (!errorsOnly ? true : v.errors.length > 0 || v.warnings.length > 0));

    bodyHtml = `
      <section class="bento-kpi">
        <div class="kpi-card">
          <div class="kpi-head"><span>إجمالي الصفوف</span><span>ملف الإدخال</span></div>
          <div class="kpi-value tabular-nums">${totalCount}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head"><span>جاهز للاستيراد</span><span class="status-success">سليم</span></div>
          <div class="kpi-value tabular-nums status-success">${readyCount}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head"><span>تحذيرات مطابقة</span><span class="status-warning">تأكيد هوية</span></div>
          <div class="kpi-value tabular-nums status-warning">${warnCount}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head"><span>أخطاء حرجة</span><span class="status-danger">تمنع الاعتماد</span></div>
          <div class="kpi-value tabular-nums status-danger">${errCount}</div>
        </div>
      </section>

      <section class="surface-card">
        <div class="toolbar">
          <div class="toolbar-group">
            <strong style="font-size: var(--text-xs); color: var(--text-muted);">منظفات تلقائية بضغطة زر:</strong>
            <button type="button" class="btn btn-sm btn-primary" id="etl-clean-digits">تحويل الأرقام الهندية (١٢٣ &larr; 123)</button>
            <button type="button" class="btn btn-sm btn-warning" id="etl-clean-dict">قاموس الغياب (غائب &larr; ABSENT / - &larr; NULL)</button>
            <button type="button" class="btn btn-sm btn-success" id="etl-clean-books">استبدال "لم يسلم" &larr; false</button>
          </div>
          <label style="display: flex; align-items: center; gap: 6px; font-size: var(--text-xs); font-weight: 700; color: var(--danger); cursor: pointer;">
            <input type="checkbox" id="etl-errors-only" ${errorsOnly ? 'checked' : ''} />
            إظهار الصفوف التي تحتوي أخطاء فقط
          </label>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>الاسم في الملف</th>
                <th>مطابقة هوية الطالب (Entity Resolution)</th>
                <th>أعمال السنة (الحد الأقصى 20)</th>
                <th>أيام الغياب</th>
                <th>استلام الكتب (Boolean)</th>
                <th>حالة الصف</th>
              </tr>
            </thead>
            <tbody>
              ${
                visibleRows.length
                  ? visibleRows
                      .map(({ row, v }) => {
                        const matchedStu = s.students.find((x) => x.id === row.matchedStudentId);
                        let idCell = '';
                        if (row.matchStatus === 'matched' && matchedStu) {
                          idCell = `<span class="status-text status-success">${icon('check', 14)} مطابق: ${escapeHtml(matchedStu.name)} (${escapeHtml(matchedStu.id)})</span>`;
                        } else if (row.matchStatus === 'fuzzy') {
                          idCell = `
                            <select class="ctrl" style="min-height: 36px; border-color: var(--warning);" data-etl-fuzzy="${row.id}" aria-label="تأكيد تطابق الطالب ${escapeHtml(row.rawName)}">
                              <option value="">تشابه محتمل - اختر الطالب...</option>
                              ${s.students
                                .map(
                                  (st) => `
                                <option value="${st.id}" ${row.matchedStudentId === st.id ? 'selected' : ''}>${escapeHtml(st.name)} (${escapeHtml(st.id)})</option>
                              `
                                )
                                .join('')}
                            </select>
                          `;
                        } else {
                          idCell =
                            row.missingAction === 'ignore'
                              ? `<span class="status-text status-warning">تم تجاهل الصف</span>`
                              : row.missingAction === 'create'
                                ? `<span class="status-text status-info">سيتم إنشاء قيد طالب جديد</span>`
                                : `
                                  <div class="toolbar-group" style="gap: 6px;">
                                    <span class="status-text status-danger">غير مسجل</span>
                                    <button type="button" class="btn btn-sm btn-primary" data-etl-missing="${row.id}" data-etl-mact="create">+ قيد جديد</button>
                                    <button type="button" class="btn btn-sm" data-etl-missing="${row.id}" data-etl-mact="ignore">تجاهل</button>
                                  </div>
                                `;
                        }

                        const scErr = v.errors.some((e) => e.includes('الدرجة') || e.includes('الحد الأقصى'));
                        const abErr = v.errors.some((e) => e.includes('غياب'));
                        const bkErr = v.errors.some((e) => e.includes('كتب'));

                        const statusHtml = v.errors.length
                          ? `<span class="status-text status-danger" title="${escapeHtml(v.errors.join(' · '))}">${icon('alert', 14)} ${escapeHtml(v.errors[0])}</span>`
                          : v.warnings.length
                            ? `<span class="status-text status-warning">${icon('alert', 14)} ${escapeHtml(v.warnings[0])}</span>`
                            : `<span class="status-text status-success">${icon('check', 14)} جاهز</span>`;

                        return `
                          <tr class="${v.errors.length ? 'row-alert' : v.warnings.length ? 'row-warn' : ''}">
                            <td class="tabular-nums">${row.id}</td>
                            <td><strong>${escapeHtml(row.rawName)}</strong></td>
                            <td>${idCell}</td>
                            <td>
                              <input type="text" class="ctrl tabular-nums" style="width: 110px; min-height: 36px; border-color: ${scErr ? 'var(--danger)' : 'var(--border-hairline)'};" value="${escapeHtml(row.score)}" data-etl-edit="${row.id}" data-etl-field="score" aria-label="درجة ${escapeHtml(row.rawName)}" />
                            </td>
                            <td>
                              <input type="text" class="ctrl tabular-nums" style="width: 96px; min-height: 36px; border-color: ${abErr ? 'var(--danger)' : 'var(--border-hairline)'};" value="${escapeHtml(row.absent)}" data-etl-edit="${row.id}" data-etl-field="absent" aria-label="غياب ${escapeHtml(row.rawName)}" />
                            </td>
                            <td>
                              <input type="text" class="ctrl tabular-nums" style="width: 96px; min-height: 36px; border-color: ${bkErr ? 'var(--danger)' : 'var(--border-hairline)'};" value="${escapeHtml(row.books)}" data-etl-edit="${row.id}" data-etl-field="books" aria-label="كتب ${escapeHtml(row.rawName)}" />
                            </td>
                            <td>${statusHtml}</td>
                          </tr>
                        `;
                      })
                      .join('')
                  : `<tr><td colspan="7" style="text-align: center; padding: 24px; color: var(--success); font-weight: 700;">لا توجد أي أخطاء أو تحذيرات متبقية!</td></tr>`
              }
            </tbody>
          </table>
        </div>

        <div class="toolbar" style="padding-top: 10px; border-top: 1px solid var(--border-hairline);">
          <button type="button" class="btn" data-etl-go="2">${icon('arrowRight', 15)} السابق</button>
          <div class="toolbar-group">
            <button type="button" class="btn" id="etl-export-rejected-btn">تصدير الصفوف المرفوضة</button>
            <button type="button" class="btn btn-success" id="etl-commit-btn">اعتماد وحفظ ذري (Atomic Transaction)</button>
          </div>
        </div>
      </section>
    `;
  } else {
    const batchId = s.etlLastBatchId || 'BATCH-2026-8841';
    const counts = lastCommitCounts.grades
      ? lastCommitCounts
      : {
          grades: s.etlRows.filter((r) => r.missingAction !== 'ignore').length,
          att: s.etlRows.filter((r) => r.missingAction !== 'ignore').length,
          books: s.etlRows.filter((r) => r.missingAction !== 'ignore').length,
        };

    bodyHtml = `
      <section class="surface-card">
        <div class="notice-banner ${s.etlBatchUndone ? 'notice-danger' : 'notice-success'}">
          <span>
            ${
              s.etlBatchUndone
                ? `تم التراجع عن الدفعة (<strong class="tabular-nums">${escapeHtml(batchId)}</strong>) بالكامل! أُلغي أثر الملف من جداول الدرجات والغياب والكتب ووُثّق في سجل التدقيق.`
                : `تم الاستيراد بنجاح ضمن معاملة ذرية واحدة! · رقم الدفعة: <strong class="tabular-nums">${escapeHtml(batchId)}</strong>`
            }
          </span>
        </div>

        <div class="bento-kpi">
          <div class="kpi-card">
            <div class="kpi-head"><span>درجات محدثة</span><span>دفتر الدرجات</span></div>
            <div class="kpi-value tabular-nums">${s.etlBatchUndone ? 0 : counts.grades}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-head"><span>سجلات حضور</span><span>مزامنة الغياب</span></div>
            <div class="kpi-value tabular-nums">${s.etlBatchUndone ? 0 : counts.att}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-head"><span>عُهد كتب محدثة</span><span>مخزون الكتب</span></div>
            <div class="kpi-value tabular-nums">${s.etlBatchUndone ? 0 : counts.books}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-head"><span>التدقيق الجنائي</span><span class="status-success">موثّق</span></div>
            <div class="kpi-value">${s.etlBatchUndone ? 'تم التراجع' : 'معتمد'}</div>
          </div>
        </div>

        <p class="meta-line">تم ربط الدفعة (${escapeHtml(batchId)}) بسجل التدقيق الجنائي في مركز الحوكمة، ويمكنك التراجع الفوري عن كامل الدفعة دون ترك أثر جزئي.</p>

        <div class="toolbar-group">
          <button type="button" class="btn btn-danger" id="etl-undo-btn" ${s.etlBatchUndone ? 'disabled' : ''}>تراجع عن هذه الدفعة بالكامل (Undo Batch)</button>
          <button type="button" class="btn" id="etl-download-report-btn">تحميل تقرير الدفعة</button>
          <button type="button" class="btn btn-primary" id="etl-new-import-btn">استيراد ملف جديد</button>
        </div>
      </section>
    `;
  }

  container.innerHTML = `
    <section class="bento-kpi">
      <button type="button" class="kpi-card interactive" data-etl-go="1" style="text-align: right; border-color: ${step === 1 ? 'var(--accent)' : 'var(--border-hairline)'}; background: ${step === 1 ? 'var(--accent-soft)' : 'var(--surface)'};">
        <div class="kpi-head"><span>الخطوة 1</span><span class="${step > 1 ? 'status-success' : ''}">${step > 1 ? 'مكتمل' : 'نشط'}</span></div>
        <strong>الرفع واختيار الورقة</strong>
      </button>
      <button type="button" class="kpi-card interactive" data-etl-go="2" style="text-align: right; border-color: ${step === 2 ? 'var(--accent)' : 'var(--border-hairline)'}; background: ${step === 2 ? 'var(--accent-soft)' : 'var(--surface)'};">
        <div class="kpi-head"><span>الخطوة 2</span><span class="${step > 2 ? 'status-success' : ''}">${step > 2 ? 'مكتمل' : step === 2 ? 'نشط' : 'التالي'}</span></div>
        <strong>ربط الأعمدة والوجهة</strong>
      </button>
      <button type="button" class="kpi-card interactive" data-etl-go="3" style="text-align: right; border-color: ${step === 3 ? 'var(--accent)' : 'var(--border-hairline)'}; background: ${step === 3 ? 'var(--accent-soft)' : 'var(--surface)'};">
        <div class="kpi-head"><span>الخطوة 3</span><span class="${errCount === 0 ? 'status-success' : 'status-danger'}">${errCount} أخطاء</span></div>
        <strong>التدقيق والتنظيف (Grid)</strong>
      </button>
      <button type="button" class="kpi-card interactive" data-etl-go="4" style="text-align: right; border-color: ${step === 4 ? 'var(--accent)' : 'var(--border-hairline)'}; background: ${step === 4 ? 'var(--accent-soft)' : 'var(--surface)'};">
        <div class="kpi-head"><span>الخطوة 4</span><span>${s.etlLastBatchId ? 'محفوظ' : 'انتظار'}</span></div>
        <strong>الاعتماد والتراجع الذري</strong>
      </button>
    </section>

    ${bodyHtml}
  `;

  // Navigation between steps
  container.querySelectorAll<HTMLButtonElement>('[data-etl-go]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.dataset.etlGo) as 1 | 2 | 3 | 4;
      store.update((draft) => {
        draft.etlStep = target;
      });
    });
  });

  // Step 1 events
  const handleExcelFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseExcelWorkbook(buffer, file.name);
      if (!parsed.sheets.length) {
        showToast('الملف لا يحتوي على أوراق عمل قابلة للقراءة');
        return;
      }
      uploadedFileName = parsed.fileName;
      uploadedSheets = parsed.sheets;
      const firstSheet = parsed.sheets[0];
      const mapped = mapSheetRowsToEtl(firstSheet.rows, store.state.students);
      if (!mapped.length) {
        showToast('لم يتم العثور على عمود أسماء الطلاب داخل الورقة الأولى — تأكد من وجود عمود "الاسم"');
        return;
      }
      store.update((draft) => {
        draft.etlSelectedSheet = firstSheet.name;
        draft.etlRows = mapped;
        draft.etlLastBatchId = null;
        draft.etlBatchUndone = false;
      });
      showToast(`تمت قراءة (${file.name}) بنجاح — ${mapped.length} صفاً جاهزاً للربط والفحص`);
    } catch {
      showToast('تعذر قراءة الملف — تأكد أنه ملف إكسل أو CSV صالح');
    }
  };

  const fileInput = document.getElementById('etl-file-input') as HTMLInputElement | null;
  document.getElementById('etl-pick-file-btn')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (f) void handleExcelFile(f);
  });

  const dropzone = document.getElementById('etl-dropzone');
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = 'var(--accent)';
  });
  dropzone?.addEventListener('dragleave', () => {
    dropzone.style.borderColor = 'var(--accent-ring)';
  });
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = 'var(--accent-ring)';
    const f = e.dataTransfer?.files?.[0];
    if (f) void handleExcelFile(f);
  });

  document.getElementById('etl-load-sample-btn')?.addEventListener('click', () => {
    store.update((draft) => {
      draft.etlStep = 2;
    });
    showToast('تم تحميل الملف المركب (درجات+غياب+كتب.xls)');
  });

  document.getElementById('etl-reset-rows-btn')?.addEventListener('click', () => {
    uploadedFileName = null;
    uploadedSheets = [];
    store.update((draft) => {
      draft.etlRows = createDefaultSampleRows();
      draft.etlLastBatchId = null;
      draft.etlBatchUndone = false;
    });
    showToast('تمت استعادة بيانات العينة الافتراضية للفحص');
  });

  document.getElementById('etl-sheet-select')?.addEventListener('change', (e) => {
    const sheetName = (e.target as HTMLSelectElement).value;
    const realSheet = uploadedSheets.find((sh) => sh.name === sheetName);
    store.update((draft) => {
      draft.etlSelectedSheet = sheetName;
      if (realSheet) {
        draft.etlRows = mapSheetRowsToEtl(realSheet.rows, draft.students);
      }
    });
    showToast(`تم اختيار ورقة العمل: ${sheetName}`);
  });

  document.getElementById('etl-term-select')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    store.update((draft) => {
      draft.term = val;
    });
  });

  // Step 2 events
  document.getElementById('etl-template-select')?.addEventListener('change', () => {
    showToast('تم تحميل قالب الاستيراد المحفوظ');
  });
  document.getElementById('etl-save-tpl-btn')?.addEventListener('click', () => {
    showToast('تم حفظ ربط الأعمدة كقالب استيراد للأشهر القادمة');
  });
  container.querySelectorAll<HTMLInputElement>('input[name="etl-conflict"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      store.update((draft) => {
        draft.etlConflictPolicy = radio.value as 'overwrite' | 'blanks' | 'skip';
      });
    });
  });

  // Step 3 events
  document.getElementById('etl-clean-digits')?.addEventListener('click', () => {
    store.update((draft) => {
      for (const r of draft.etlRows) {
        r.score = toEnglishDigits(r.score);
        r.absent = toEnglishDigits(r.absent);
      }
    });
    showToast('تم تحويل جميع الأرقام الهندية إلى إنجليزية قياسية');
  });

  document.getElementById('etl-clean-dict')?.addEventListener('click', () => {
    store.update((draft) => {
      for (const r of draft.etlRows) {
        if (r.score === 'غ' || r.score === 'غائب') r.score = 'ABSENT (0)';
        if (r.score === 'م' || r.score === 'معذور') r.score = 'EXCUSED';
        if (r.absent === '-' || r.absent === '/' || r.absent === '') r.absent = 'NULL';
      }
    });
    showToast('تم تطبيق قاموس الغياب (غائب/معذور/-)');
  });

  document.getElementById('etl-clean-books')?.addEventListener('click', () => {
    store.update((draft) => {
      for (const r of draft.etlRows) {
        if (r.books === 'لم يسلم') r.books = 'false';
      }
    });
    showToast('تم استبدال جميع قيم "لم يسلم" إلى false');
  });

  document.getElementById('etl-errors-only')?.addEventListener('change', (e) => {
    errorsOnly = (e.target as HTMLInputElement).checked;
    renderImportView(container);
  });

  container.querySelectorAll<HTMLSelectElement>('[data-etl-fuzzy]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const id = Number(sel.dataset.etlFuzzy);
      const stuId = sel.value;
      if (!stuId) return;
      store.update((draft) => {
        const row = draft.etlRows.find((x) => x.id === id);
        if (row) {
          row.matchedStudentId = stuId;
          row.matchStatus = 'matched';
        }
      });
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-etl-missing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.etlMissing);
      const act = btn.dataset.etlMact as 'create' | 'ignore';
      store.update((draft) => {
        const row = draft.etlRows.find((x) => x.id === id);
        if (row) row.missingAction = act;
      });
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-etl-edit]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const id = Number(inp.dataset.etlEdit);
      const field = inp.dataset.etlField as 'score' | 'absent' | 'books';
      store.update((draft) => {
        const row = draft.etlRows.find((x) => x.id === id);
        if (row) row[field] = inp.value.trim();
      });
    });
  });

  document.getElementById('etl-export-rejected-btn')?.addEventListener('click', () => {
    const rejected = validations.filter((x) => x.v.errors.length > 0 || x.v.warnings.length > 0);
    if (!rejected.length) {
      showToast('لا توجد صفوف مرفوضة أو تحذيرات للتصدير حالياً');
      return;
    }
    downloadCsvExcel(
      `etl-rejected-${new Date().toISOString().slice(0, 10)}.csv`,
      ['رقم الصف', 'الاسم في الملف', 'الدرجة', 'الغياب', 'الكتب', 'أسباب الرفض / التحذير'],
      rejected.map(({ row, v }) => [
        row.id,
        row.rawName,
        row.score,
        row.absent,
        row.books,
        [...v.errors, ...v.warnings].join(' | '),
      ])
    );
    showToast(`تم تنزيل ملف الصفوف المرفوضة (${rejected.length} صف) بنجاح`);
  });

  document.getElementById('etl-commit-btn')?.addEventListener('click', () => {
    if (errCount > 0) {
      showToast(`لا يمكن الحفظ الذري بوجود ${errCount} أخطاء حرجة! استخدم المنظفات التلقائية أولاً.`);
      return;
    }

    const batchId = `BATCH-2026-${Math.floor(8100 + Math.random() * 899)}`;

    // Save deep snapshot for real Atomic Rollback
    preBatchSnapshot = {
      students: JSON.parse(JSON.stringify(store.state.students)),
      gradebookRows: JSON.parse(JSON.stringify(store.state.gradebookRows)),
      attendance: JSON.parse(JSON.stringify(store.state.attendance)),
      textbookCustody: JSON.parse(JSON.stringify(store.state.textbookCustody)),
      financeAccounts: JSON.parse(JSON.stringify(store.state.financeAccounts)),
      archiveDocs: JSON.parse(JSON.stringify(store.state.archiveDocs)),
    };

    let gCount = 0;
    let aCount = 0;
    let bCount = 0;

    store.update((draft) => {
      for (const row of draft.etlRows) {
        if (row.missingAction === 'ignore') continue;

        let targetId = row.matchedStudentId;
        if (row.matchStatus === 'missing' && row.missingAction === 'create') {
          targetId = `ST-${Math.floor(2600 + Math.random() * 300)}`;
          row.matchedStudentId = targetId;
          const sheetCode = draft.etlSelectedSheet.replace(/^الشعبة\s+/, '');
          const matchedCls = findClassByCode(draft.classes, sheetCode) || draft.classes[0];
          const resolvedBranch: 'boys' | 'girls' = matchedCls?.branch === 'girls' ? 'girls' : 'boys';
          draft.students.push({
            id: targetId,
            name: row.rawName,
            gender: resolvedBranch === 'girls' ? 'أنثى' : 'ذكر',
            dob: '2010-05-15',
            gradeNum: matchedCls?.gradeNum ?? 11,
            grade: matchedCls?.code ?? draft.classes[0]?.code ?? '',
            branch: resolvedBranch,
            status: 'مستجد',
            guardianName: `ولي أمر ${row.rawName.split(' ')[1] || row.rawName}`,
            guardianPhone: '0559988776',
            medical: '',
            seat: 1006,
            secret: String(Math.floor(1000 + Math.random() * 8999)),
            revealedSecret: false,
            enrolledDay: 16,
            excludedDay: null,
            archiveLocation: 'خزانة المستجدين · رف 2',
            archiveDeadline: '2026-12-30',
            archiveOverdue: false,
          });
          draft.attendance[targetId] = { records: { 16: 'P' }, notes: {} };
          draft.financeAccounts.push({
            studentId: targetId,
            currency: 'YER',
            installments: 'قسط 1: مستحق',
            entries: [
              { id: `FEE-${Date.now()}`, date: '2026-12-16', desc: 'مساهمة مجتمعية (استيراد ETL)', debit: 10000, credit: 0, type: 'fee', voided: false },
            ],
          });
          draft.textbookCustody[targetId] = { math: 'none', physics: 'none', chem: 'none', arabic: 'none', english: 'none' };
          draft.archiveDocs[targetId] = {
            folder: { st: 'ok', copy: 'أصل', verified: true, scan: null },
            birth: { st: 'missing', copy: 'صورة عادية', verified: false, scan: null },
            health: { st: 'missing', copy: 'صورة عادية', verified: false, scan: null },
          };
        }

        if (!targetId) continue;

        // 1. Update Gradebook written score
        let gbRow = draft.gradebookRows.find((x) => x.studentId === targetId);
        if (!gbRow) {
          gbRow = {
            studentId: targetId,
            prevWritten: 16,
            scores: { math: { written: '', oral: 8, homework: 4, discipline: 4 }, quran: { written: '', oral: 8, discipline: 4 } },
            history: {},
          };
          draft.gradebookRows.push(gbRow);
        }
        const mappedScore =
          row.score === 'ABSENT (0)' ? ('غ' as const) : row.score === 'EXCUSED' ? ('ع' as const) : Number(row.score);
        const curScore = gbRow.scores.math?.written ?? '';
        const shouldWriteScore =
          draft.etlConflictPolicy === 'overwrite' ||
          (draft.etlConflictPolicy === 'blanks' && curScore === '') ||
          (draft.etlConflictPolicy === 'skip' && curScore === '');

        if (shouldWriteScore) {
          if (!gbRow.scores.math) gbRow.scores.math = {};
          gbRow.scores.math.written = mappedScore;
          gbRow.history.written = `رُصد عبر استيراد إكسل (${batchId})`;
          gCount++;
        }

        // 2. Sync Absence count into Attendance notes
        if (row.absent !== 'NULL') {
          const absDays = Number(row.absent);
          if (!draft.attendance[targetId]) draft.attendance[targetId] = { records: {}, notes: {} };
          if (absDays > 0) {
            draft.attendance[targetId].records[15] = 'A';
            draft.attendance[targetId].notes[15] = `محدث من ملف الإكسل (${absDays} أيام غياب)`;
          }
          aCount++;
        }

        // 3. Update Textbooks custody
        if (!draft.textbookCustody[targetId]) {
          draft.textbookCustody[targetId] = { math: 'none', physics: 'none', chem: 'none', arabic: 'none', english: 'none' };
        }
        if (row.books === 'true') {
          draft.textbookCustody[targetId].math = 'new';
          bCount++;
        } else if (row.books === 'false') {
          draft.textbookCustody[targetId].math = 'none';
          bCount++;
        }
      }

      lastCommitCounts = { grades: gCount, att: aCount, books: bCount };
      draft.etlLastBatchId = batchId;
      draft.etlBatchUndone = false;
      draft.etlStep = 4;
      store.addAudit(
        true,
        `استيراد ملف إكسل ذري (${batchId})`,
        draft.etlSelectedSheet,
        'بيانات سابقة',
        `${gCount} درجة · ${aCount} حضور · ${bCount} عهدة`,
        `سياسة التعارض: ${draft.etlConflictPolicy}`
      );
    });
    showToast(`تم الحفظ الذري (${batchId}) وتحديث جداول الدرجات والحضور والكتب`);
  });

  // Step 4 events
  document.getElementById('etl-undo-btn')?.addEventListener('click', () => {
    const batchId = store.state.etlLastBatchId || 'BATCH-2026-8841';
    store.update((draft) => {
      if (preBatchSnapshot) {
        draft.students = preBatchSnapshot.students;
        draft.gradebookRows = preBatchSnapshot.gradebookRows;
        draft.attendance = preBatchSnapshot.attendance;
        draft.textbookCustody = preBatchSnapshot.textbookCustody;
        draft.financeAccounts = preBatchSnapshot.financeAccounts;
        draft.archiveDocs = preBatchSnapshot.archiveDocs;
        preBatchSnapshot = null;
      }
      draft.etlBatchUndone = true;
      store.addAudit(
        true,
        `تراجع ذري عن دفعة الاستيراد (${batchId})`,
        draft.etlSelectedSheet,
        'دفعة مستوردة',
        'تمت استعادة ما قبل الدفعة',
        'تنفيذ Undo Import Batch'
      );
    });
    showToast('تم تنفيذ التراجع الذري الآمن وتوثيقه في سجل التدقيق');
  });

  document.getElementById('etl-download-report-btn')?.addEventListener('click', () => {
    const batchId = store.state.etlLastBatchId || 'BATCH-PREVIEW';
    const bodyHtml = `
      ${buildOfficialHeaderHtml({
        letterhead: store.state.letterhead,
        title: 'تقرير ملخص دفعة الاستيراد الذكي (ETL)',
        subtitle: `رقم الدفعة: ${batchId} · ورقة العمل: ${store.state.etlSelectedSheet}`,
        refCode: batchId,
      })}
      <div class="pd-summary">
        <span class="tabular-nums">إجمالي الصفوف: <strong>${totalCount}</strong></span>
        <span class="tabular-nums">جاهز للاستيراد: <strong>${readyCount}</strong></span>
        <span class="tabular-nums">أخطاء حرجة: <strong>${errCount}</strong></span>
        <span class="tabular-nums">تحذيرات: <strong>${warnCount}</strong></span>
      </div>
      <table>
        <thead><tr><th>م</th><th>الاسم</th><th>الصف المستهدف</th><th>الدرجة</th><th>الغياب</th><th>الكتب</th><th>الحالة</th></tr></thead>
        <tbody>
          ${validations
            .map(
              ({ row, v }, i) => `
            <tr>
              <td class="tabular-nums">${i + 1}</td>
              <td style="text-align:right;">${escapeHtml(row.rawName)}</td>
              <td>${escapeHtml(store.state.etlSelectedSheet)}</td>
              <td class="tabular-nums">${escapeHtml(row.score)}</td>
              <td class="tabular-nums">${escapeHtml(row.absent)}</td>
              <td>${escapeHtml(row.books)}</td>
              <td>${escapeHtml(v.errors.length ? `خطأ: ${v.errors[0]}` : v.warnings.length ? `تحذير: ${v.warnings[0]}` : 'معتمد / جاهز')}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${buildOfficialFooterHtml(['مدخل البيانات', 'وكيل المدرسة', 'مدير المدرسة'], true)}
    `;
    printHtmlDocument({
      title: `تقرير دفعة الاستيراد - ${batchId}`,
      bodyHtml,
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 10,
    });
    showToast(`تم تجهيز تقرير ملخص الدفعة (${batchId}) للطباعة الفعلية`);
  });

  document.getElementById('etl-new-import-btn')?.addEventListener('click', () => {
    store.update((draft) => {
      draft.etlStep = 1;
      draft.etlRows = createDefaultSampleRows();
      draft.etlBatchUndone = false;
    });
  });
}
