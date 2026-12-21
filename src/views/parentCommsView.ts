import { icon } from '../core/icons';
import { calcAccountSummary, calcGradebookResult, escapeHtml } from '../core/logic';
import {
  PARENT_NOTICE_KIND_LABELS,
  buildParentNoticeMessage,
  buildWhatsappHref,
  renderParentPortalCardHtml,
  sanitizeWhatsappPhone,
} from '../core/parentCommsLogic';
import { downloadPdfDocument, printHtmlDocument } from '../core/printEngine';
import { openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import { teacherPortalStore } from '../core/teacherPortalStore';
import { findStudentBusRoute } from '../core/transportLogic';
import type { ParentNoticeKind, StudentRecord } from '../core/types';

let selectedGradeFilter = '';
let selectedStudentId = '';
let selectedKind: ParentNoticeKind = 'absence';

function getStudentAttendanceSummary(studentId: string) {
  const rec = store.state.attendance[studentId]?.records || {};
  const vals = Object.values(rec);
  return {
    present: vals.filter((v) => v === 'P').length,
    absent: vals.filter((v) => v === 'A').length,
    excused: vals.filter((v) => v === 'E').length,
    late: vals.filter((v) => v === 'L').length,
  };
}

function getStudentScoresList(studentId: string) {
  const s = store.state;
  const gbRow = s.gradebookRows.find((r) => r.studentId === studentId);
  if (!gbRow) return [];
  const out: Array<{ subjectName: string; total: number; maxTotal: number }> = [];
  for (const sub of s.subjects) {
    const scores = gbRow.scores[sub.key];
    if (!scores) continue;
    const res = calcGradebookResult(scores, sub.cols, s.gradebookRounding);
    out.push({ subjectName: sub.name, total: res.earned, maxTotal: res.max });
  }
  return out;
}

function getStudentBalance(studentId: string) {
  const acc = store.state.financeAccounts.find((a) => a.studentId === studentId);
  if (!acc) return { balanceDue: 0, currency: store.state.selectedCurrency || 'YER' };
  const sum = calcAccountSummary(acc.entries);
  return { balanceDue: sum.dir === 'alayh' ? sum.absBal : 0, currency: acc.currency };
}

export function renderParentCommsView(container: HTMLElement): void {
  const s = store.state;
  const isTeacher = teacherPortalStore.isTeacherMode();
  const identity = teacherPortalStore.getActiveIdentity();

  const activeStudents = s.students.filter((st) => st.status !== 'مستبعد' && st.status !== 'متخرج');
  const grades = Array.from(new Set(activeStudents.map((st) => st.grade))).sort();
  if (selectedGradeFilter && !grades.includes(selectedGradeFilter)) selectedGradeFilter = '';

  const filteredStudents = selectedGradeFilter
    ? activeStudents.filter((st) => st.grade === selectedGradeFilter)
    : activeStudents;

  let student: StudentRecord | undefined =
    filteredStudents.find((st) => st.id === selectedStudentId) || filteredStudents[0];
  if (student) selectedStudentId = student.id;

  const attSummary = student ? getStudentAttendanceSummary(student.id) : { present: 0, absent: 0, excused: 0, late: 0 };
  const scoresList = student ? getStudentScoresList(student.id) : [];
  const finInfo = student ? getStudentBalance(student.id) : { balanceDue: 0, currency: s.selectedCurrency || 'YER' };
  const behaviors = student ? s.studentBehaviors[student.id] || [] : [];
  const avgLabel = scoresList.length
    ? scoresList.map((sc) => `${sc.subjectName}: ${sc.total}/${sc.maxTotal}`).join(' | ')
    : 'لم تُرصد درجات بعد';

  const generatedMessage = student
    ? buildParentNoticeMessage({
        kind: selectedKind,
        schoolName: s.letterhead.school,
        student,
        attendanceSummary: attSummary,
        averageScoreLabel: avgLabel,
        balanceDue: finInfo.balanceDue,
        currency: finInfo.currency,
        behaviorNote: behaviors[0] ? `${behaviors[0].title} (${behaviors[0].date})` : undefined,
      })
    : '';

  const phoneClean = student ? sanitizeWhatsappPhone(student.guardianPhone) : null;
  const waHref = student ? buildWhatsappHref(student.guardianPhone, generatedMessage) : null;
  const notices = (s.parentNotices || []).slice(0, 40);

  container.innerHTML = `
    <div class="page-stack">
      <section class="desk-tile" style="gap:10px;">
        <div class="toolbar" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <h2 class="section-title">التواصل مع أولياء الأمور وبوابة المتابعة</h2>
            <div class="meta-line">إرسال إشعارات جاهزة عبر واتساب للغياب والدرجات والمساهمة الشهرية مع بطاقة متابعة قابلة للطباعة.</div>
          </div>
          <div class="toolbar-group" style="gap:6px;">
            <button type="button" class="btn btn-sm" id="pc-preview-card-btn" ${!student ? 'disabled' : ''}>${icon('print', 14)}<span>بطاقة ولي الأمر</span></button>
          </div>
        </div>

        <div class="gm-form-grid" style="grid-template-columns:1fr 1.4fr 1fr;">
          <div class="form-field">
            <label for="pc-grade-filter">تصفية بالصف / الشعبة</label>
            <select id="pc-grade-filter" class="ctrl">
              <option value="">كل الصفوف (${activeStudents.length})</option>
              ${grades.map((g) => `<option value="${escapeHtml(g)}" ${selectedGradeFilter === g ? 'selected' : ''}>${escapeHtml(g)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="pc-student-select">الطالب / الطالبة</label>
            <select id="pc-student-select" class="ctrl">
              ${filteredStudents.map((st) => `<option value="${escapeHtml(st.id)}" ${student?.id === st.id ? 'selected' : ''}>${escapeHtml(st.name)} · ${escapeHtml(st.grade)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="pc-kind-select">نوع الإشعار</label>
            <select id="pc-kind-select" class="ctrl">
              ${(Object.keys(PARENT_NOTICE_KIND_LABELS) as ParentNoticeKind[])
                .filter((k) => !(isTeacher && k === 'finance'))
                .map((k) => `<option value="${k}" ${selectedKind === k ? 'selected' : ''}>${escapeHtml(PARENT_NOTICE_KIND_LABELS[k])}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        ${
          student
            ? `
          <div class="gm-breakdown-box" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;padding:10px;">
            <div><span class="meta-line">ولي الأمر:</span> <strong>${escapeHtml(student.guardianName || '—')}</strong></div>
            <div><span class="meta-line">رقم الهاتف:</span> <strong class="tabular-nums">${escapeHtml(student.guardianPhone || 'غير مسجل')}</strong> ${!phoneClean ? `<span class="status-warning" style="font-size:0.78rem;">(تحقق من الرقم)</span>` : ''}</div>
            <div><span class="meta-line">الغياب/التأخر:</span> <strong class="tabular-nums">${attSummary.absent} غياب · ${attSummary.late} تأخر</strong></div>
            ${!isTeacher ? `<div><span class="meta-line">الرصيد المتبقي:</span> <strong class="tabular-nums ${finInfo.balanceDue > 0 ? 'status-danger' : 'status-success'}">${finInfo.balanceDue.toLocaleString('en-US')} ${escapeHtml(finInfo.currency)}</strong></div>` : ''}
          </div>

          <div class="form-field">
            <label for="pc-message-box">نص الرسالة (قابل للتعديل قبل الإرسال)</label>
            <textarea id="pc-message-box" class="ctrl" rows="5" style="line-height:1.65;">${escapeHtml(generatedMessage)}</textarea>
          </div>

          <div class="toolbar" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <span class="meta-line">يتم توثيق كل إشعار في سجل التواصل المشترك أدناه.</span>
            <div class="toolbar-group" style="gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm" id="pc-copy-btn">نسخ النص</button>
              <a id="pc-wa-link" class="btn btn-primary btn-sm" ${waHref ? `href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer"` : 'aria-disabled="true" style="opacity:0.55;pointer-events:none;"'}>فتح في واتساب</a>
            </div>
          </div>
        `
            : `<div class="gm-empty-box">لا يوجد طلاب مطابقون للبحث الحالي.</div>`
        }
      </section>

      <section class="desk-tile" style="gap:8px;">
        <div class="toolbar" style="justify-content:space-between;align-items:center;">
          <strong>سجل الإشعارات والتواصل (${(s.parentNotices || []).length})</strong>
        </div>
        <div style="overflow:auto;">
          <table class="data-table" style="width:100%;">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>الطالب/ة</th>
                <th>النوع</th>
                <th>ولي الأمر</th>
                <th>بواسطة</th>
                <th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              ${
                notices.length
                  ? notices
                      .map(
                        (n) => `
                  <tr>
                    <td class="tabular-nums">${escapeHtml(n.createdAt.slice(0, 10))}</td>
                    <td><strong>${escapeHtml(n.studentName)}</strong></td>
                    <td>${escapeHtml(PARENT_NOTICE_KIND_LABELS[n.kind])}</td>
                    <td>${escapeHtml(n.guardianName || '—')} <span class="meta-line tabular-nums">${escapeHtml(n.guardianPhone || '')}</span></td>
                    <td>${escapeHtml(n.teacherName)}</td>
                    <td><button type="button" class="btn btn-sm btn-danger" style="min-height:26px;padding:1px 8px;" data-pc-del="${escapeHtml(n.id)}">حذف</button></td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;padding:14px;" class="meta-line">لم يتم توثيق أي إشعارات بعد.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;

  document.getElementById('pc-grade-filter')?.addEventListener('change', (e) => {
    selectedGradeFilter = (e.target as HTMLSelectElement).value;
    selectedStudentId = '';
    renderParentCommsView(container);
  });
  document.getElementById('pc-student-select')?.addEventListener('change', (e) => {
    selectedStudentId = (e.target as HTMLSelectElement).value;
    renderParentCommsView(container);
  });
  document.getElementById('pc-kind-select')?.addEventListener('change', (e) => {
    selectedKind = (e.target as HTMLSelectElement).value as ParentNoticeKind;
    renderParentCommsView(container);
  });

  const msgBox = document.getElementById('pc-message-box') as HTMLTextAreaElement | null;
  const waLink = document.getElementById('pc-wa-link') as HTMLAnchorElement | null;
  msgBox?.addEventListener('input', () => {
    if (!student || !waLink) return;
    const href = buildWhatsappHref(student.guardianPhone, msgBox.value);
    if (href) {
      waLink.href = href;
      waLink.removeAttribute('aria-disabled');
      waLink.style.opacity = '1';
      waLink.style.pointerEvents = 'auto';
    }
  });

  document.getElementById('pc-copy-btn')?.addEventListener('click', async () => {
    if (!student || !msgBox) return;
    try {
      await navigator.clipboard.writeText(msgBox.value);
    } catch {
      msgBox.select();
    }
    store.logParentNotice({
      studentId: student.id,
      studentName: student.name,
      guardianName: student.guardianName || '',
      guardianPhone: student.guardianPhone || '',
      kind: selectedKind,
      title: PARENT_NOTICE_KIND_LABELS[selectedKind],
      message: msgBox.value,
      channel: 'copy',
      teacherId: identity.staffId,
      teacherName: identity.displayName || 'الإدارة',
    });
    showToast('تم نسخ رسالة ولي الأمر وتوثيقها في السجل');
    renderParentCommsView(container);
  });

  waLink?.addEventListener('click', () => {
    if (!student || !msgBox) return;
    store.logParentNotice({
      studentId: student.id,
      studentName: student.name,
      guardianName: student.guardianName || '',
      guardianPhone: student.guardianPhone || '',
      kind: selectedKind,
      title: PARENT_NOTICE_KIND_LABELS[selectedKind],
      message: msgBox.value,
      channel: 'whatsapp',
      teacherId: identity.staffId,
      teacherName: identity.displayName || 'الإدارة',
    });
    showToast('تم توثيق إشعار واتساب وفتح المحادثة');
  });

  document.getElementById('pc-preview-card-btn')?.addEventListener('click', () => {
    if (!student) return;
    const busMatch = findStudentBusRoute(s.busRoutes || [], student.id);
    const cardHtml = renderParentPortalCardHtml({
      schoolName: s.letterhead.school,
      academicYear: s.term,
      student,
      attendanceSummary: attSummary,
      subjectScores: scoresList,
      balanceDue: isTeacher ? 0 : finInfo.balanceDue,
      currency: finInfo.currency,
      behaviors,
      busLine: busMatch ? `${busMatch.route.busCode} - ${busMatch.assignment.stopName}` : undefined,
    });
    const dialog = openModal(
      `بطاقة متابعة ولي الأمر · ${student.name}`,
      `
        <div class="gm-form-stack" style="gap:10px;">
          <div style="max-height:66vh;overflow:auto;background:#e2e8f0;padding:10px;border-radius:var(--radius-sm);">${cardHtml}</div>
          <div class="toolbar" style="justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-sm" id="pc-card-pdf">${icon('import', 14)}<span>تحميل PDF</span></button>
            <button type="button" class="btn btn-sm btn-primary" id="pc-card-print">${icon('print', 14)}<span>طباعة البطاقة</span></button>
          </div>
        </div>
      `,
      '840px'
    );
    if (!dialog) return;
    dialog.querySelector('#pc-card-print')?.addEventListener('click', () => {
      printHtmlDocument({ title: `بطاقة ولي الأمر - ${student.name}`, bodyHtml: cardHtml, paperSize: 'A4', orientation: 'portrait', marginMm: 10 });
    });
    dialog.querySelector('#pc-card-pdf')?.addEventListener('click', async () => {
      const ok = await downloadPdfDocument(`بطاقة_${student.name}.pdf`, {
        title: `بطاقة ولي الأمر - ${student.name}`,
        bodyHtml: cardHtml,
        paperSize: 'A4',
        orientation: 'portrait',
        marginMm: 10,
      });
      showToast(ok ? 'تم تنزيل بطاقة ولي الأمر PDF' : 'تعذر إنشاء ملف PDF');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-pc-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteParentNotice(btn.dataset.pcDel || '');
      showToast('تم حذف السجل');
      renderParentCommsView(container);
    });
  });
}
