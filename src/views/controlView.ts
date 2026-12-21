import {
  resolveGradePolicyForStudent,
} from '../core/gradesConfigRepository';
import {
  computeTieAwareRanks,
  escapeHtml,
  evaluateControlExamForGrade,
} from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  downloadPdfDocument,
  printHtmlDocument,
} from '../core/printEngine';
import { openQuickEntryModal } from '../core/quickEntryModal';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import {
  mergeGsyncPacketIntoState,
  validateGsyncPacket,
} from '../core/teacherPortalLogic';
import { selectReportTemplatePreset } from './reportsView';
import { renderExamCommitteesPanel } from './examCommitteesPanel';

let controlStep: 1 | 2 | 3 | 4 = 1;
let entryPass: '1' | '2' = '1';
let envelopeManualSum = 155;

export function renderControlView(container: HTMLElement) {
  const s = store.state;
  const isLocked = s.controlLockLevel > 0;

  const defaultClassCode = s.classes[0]?.code || '—';
  const examRows = s.controlRows.map((row) => {
    const st = s.students.find((x) => x.id === row.studentId);
    const cw = store.getStudentCourseworkTotal(row.studentId);
    const policy = resolveGradePolicyForStudent(s, st);
    const ev = evaluateControlExamForGrade(cw, row.entry1, {
      courseworkMax: policy.controlCourseworkMax,
      examMax: policy.controlExamMax,
      minPaperPct: policy.finalPaperMinPct,
      passingPct: policy.passingPct,
      isMinisterial: policy.isMinisterial,
    });
    return {
      row,
      st,
      cw,
      policy,
      ev,
      secret: st?.secret || '0000',
      seat: st?.seat || 0,
      name: st?.name || row.studentId,
      grade: st?.grade || defaultClassCode,
      hasDiff: row.entry1 !== row.entry2,
    };
  });

  const activePolicy = examRows[0]?.policy ?? resolveGradePolicyForStudent(s, undefined);
  const policyMinPaper = Math.ceil((activePolicy.controlExamMax * activePolicy.finalPaperMinPct) / 100);
  const policyFullMax = activePolicy.controlCourseworkMax + activePolicy.controlExamMax;

  const diffCount = examRows.filter((r) => r.hasDiff).length;
  const borderlineCount = examRows.filter((r) => r.ev.isBorderline).length;
  const rankedRows = computeTieAwareRanks(examRows.map((r) => ({ ...r, numericTotal: r.ev.numericTotal })));

  let panelHtml = '';

  if (controlStep === 1) {
    panelHtml = `<div id="ctl-exam-panel-host" style="display: flex; flex-direction: column; gap: 16px;"></div>`;
  } else if (controlStep === 2) {
    let actualSum = 0;
    for (const r of examRows) {
      const v = entryPass === '1' ? r.row.entry1 : r.row.entry2;
      if (typeof v === 'number') actualSum += v;
    }
    const checksumMatch = actualSum === envelopeManualSum;

    panelHtml = `
      <div class="surface-card">
        <div class="notice-banner notice-danger" style="padding: 6px 10px; font-size: 0.78rem;">وضع الرصد الأعمى مفعّل: تم إخفاء أسماء الطلاب وأرقام الجلوس لضمان سرية التصحيح.</div>
        <div class="toolbar">
          <div class="toolbar-group">
            <select id="ctl-pass-select" class="ctrl" aria-label="اختيار جولة الرصد">
              <option value="1" ${entryPass === '1' ? 'selected' : ''}>الرصد الأول (المدخل أ)</option>
              <option value="2" ${entryPass === '2' ? 'selected' : ''}>الرصد الثاني (المدخل ب)</option>
            </select>
            <label for="ctl-env-sum" class="meta-line" style="font-weight: 700;">مجموع المظروف اليدوي:</label>
            <input id="ctl-env-sum" type="number" class="ctrl tabular-nums" style="width: 100px;" value="${envelopeManualSum}" />
          </div>
          <div class="toolbar-group">
            <span class="status-text tabular-nums ${checksumMatch ? 'status-success' : 'status-danger'}">
              ${checksumMatch ? `مطابق لغلاف المظروف (${actualSum} = ${envelopeManualSum})` : `عدم تطابق: المدخل (${actualSum}) ≠ المظروف (${envelopeManualSum})`}
            </span>
            <button type="button" class="btn btn-sm btn-primary" id="ctl-blind-qe-btn" ${isLocked ? 'disabled' : ''}>رصد سري سريع</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الرقم السري (فقط)</th>
                <th>هوية الطالب</th>
                <th>درجة الورقة النهائية (من ${activePolicy.controlExamMax} أو غ / ع)</th>
                <th>حالة الإدخال</th>
              </tr>
            </thead>
            <tbody>
              ${examRows
                .map((r) => {
                  const val = entryPass === '1' ? r.row.entry1 : r.row.entry2;
                  return `
                  <tr>
                    <td class="tabular-nums"><strong>#${escapeHtml(r.secret)}</strong></td>
                    <td><span class="status-danger">مخفي (رصد أعمى)</span></td>
                    <td>
                      <input
                        type="text"
                        class="score-input"
                        data-blind-student="${r.row.studentId}"
                        value="${escapeHtml(val)}"
                        ${isLocked ? 'disabled' : ''}
                        aria-label="درجة الرقم السري ${escapeHtml(r.secret)}"
                      />
                    </td>
                    <td>
                      <div class="toolbar-group">
                        <span class="status-text ${val === 'ع' ? 'status-warning' : val === 'غ' ? 'status-danger' : 'status-success'}">
                          ${val === 'ع' ? 'غائب بعذر (مؤجل)' : val === 'غ' ? 'غائب بدون عذر' : 'مرصود'}
                        </span>
                        ${!isLocked ? `<button type="button" class="btn btn-sm" style="min-height:24px; padding:1px 7px;" data-ctl-blind-qe="${escapeHtml(r.row.studentId)}">إدخال</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (controlStep === 3) {
    panelHtml = `
      <div class="surface-card">
        <div class="toolbar">
          <div class="toolbar-group">
            <span class="status-text ${diffCount ? 'status-danger' : 'status-success'}">${diffCount} اختلاف في الرصد المزدوج</span>
            <span class="meta-sep">·</span>
            <span class="status-text status-warning">${borderlineCount} حالات حدية (48-49)</span>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="ctl-verify-qe-btn">مراجعة وحسم سريع</button>
            <button type="button" class="btn btn-primary btn-sm" id="ctl-unmask-btn" ${s.controlUnmasked ? 'disabled' : ''}>
              ${s.controlUnmasked ? 'تم فك التشفير' : 'اعتماد وفك التشفير'}
            </button>
          </div>
        </div>

        <div class="notice-banner notice-warning" style="padding: 6px 10px; font-size: 0.78rem;">
          المجموع = أعمال السنة (من ${activePolicy.controlCourseworkMax}) + النهائي (من ${activePolicy.controlExamMax}) · النهاية الصغرى: ${policyMinPaper} / ${activePolicy.controlExamMax} (${activePolicy.finalPaperMinPct}%)
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الرقم السري</th>
                <th>الطالب ورقم الجلوس</th>
                <th>الرصد الأول</th>
                <th>الرصد الثاني</th>
                <th>أعمال السنة</th>
                <th>المجموع</th>
                <th>القرار الأكاديمي</th>
              </tr>
            </thead>
            <tbody>
              ${examRows
                .map(
                  (r) => `
                <tr class="${r.hasDiff ? 'row-alert' : r.ev.isBorderline ? 'row-warn' : ''}">
                  <td class="tabular-nums"><strong>#${escapeHtml(r.secret)}</strong></td>
                  <td>
                    ${
                      s.controlUnmasked
                        ? `<button type="button" class="student-link-btn" data-open-student="${escapeHtml(r.row.studentId)}">${escapeHtml(r.name)}</button> <span class="meta-line">(${r.seat})</span>`
                        : `<span class="status-purple">مشفّر حتى الاعتماد</span>`
                    }
                  </td>
                  <td class="tabular-nums"><strong>${escapeHtml(r.row.entry1)}</strong></td>
                  <td class="tabular-nums">
                    <strong>${escapeHtml(r.row.entry2)}</strong>
                    ${
                      r.hasDiff && !isLocked
                        ? `<button type="button" class="btn btn-sm btn-danger" style="margin-right: 6px;" data-resolve-diff="${r.row.studentId}">حسم (${escapeHtml(r.row.entry2)})</button>`
                        : ''
                    }
                  </td>
                  <td class="tabular-nums">${r.cw} / ${r.policy.controlCourseworkMax}</td>
                  <td class="tabular-nums"><strong>${escapeHtml(r.ev.total)}</strong></td>
                  <td>
                    <div class="toolbar-group">
                      <span class="status-text status-${r.ev.tone}">${escapeHtml(r.ev.status)}</span>
                      <button type="button" class="btn btn-sm" style="min-height:24px; padding:1px 7px;" data-ctl-verify-qe="${escapeHtml(r.row.studentId)}">${r.hasDiff && !isLocked ? 'حسم' : 'مراجعة'}</button>
                    </div>
                    ${r.ev.isBorderline ? `<div class="meta-line status-warning">حالة حدية (${r.ev.total})</div>` : ''}
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else {
    const passCount = rankedRows.filter((r) => r.ev.tone === 'success').length;
    const mathRate = rankedRows.length ? Math.round((passCount / rankedRows.length) * 100) : 0;

    panelHtml = `
      <section class="surface-card" style="gap: 10px;">
        <div class="stu-filter-bar" style="padding-bottom: 8px; border-bottom: 1px solid var(--border-hairline);">
          <div class="compact-inline-summary tabular-nums">
            <span class="status-success">نجاح الرياضيات: <strong>${mathRate}%</strong></span>
            <span class="meta-sep">·</span>
            <span class="status-danger">تنبيه جودة الفيزياء: <strong>35%</strong></span>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm btn-primary" id="ctl-lock1-btn" ${s.controlLockLevel >= 1 ? 'disabled' : ''}>1. قفل المادة</button>
            <button type="button" class="btn btn-sm btn-danger" id="ctl-lock2-btn" ${s.controlLockLevel !== 1 ? 'disabled' : ''}>2. القفل النهائي</button>
            ${s.controlLockLevel === 2 ? `<button type="button" class="btn btn-sm btn-warning" id="ctl-unlock-btn">كسر القفل</button>` : ''}
          </div>
        </div>

        <div class="section-head" style="flex-wrap: wrap; gap: 8px;">
          <h2 class="section-title">الشيت العام النهائي والترتيب</h2>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="ctl-goto-midterm-rosters">كشوفات النصفي</button>
            <button type="button" class="btn btn-sm btn-primary" id="ctl-goto-reports">تصدير البياضة الرسمية</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الترتيب</th>
                <th>الطالب ورقم الجلوس</th>
                <th>المجموع النهائي</th>
                <th>النتيجة</th>
                <th>الشهادة النهائية</th>
              </tr>
            </thead>
            <tbody>
              ${rankedRows
                .map(
                  (r) => `
                <tr class="stu-row-compact">
                  <td class="tabular-nums"><strong>${escapeHtml(r.rankLabel)}</strong></td>
                  <td>
                    ${
                      s.controlUnmasked
                        ? `<button type="button" class="student-link-btn" data-open-student="${escapeHtml(r.row.studentId)}">${escapeHtml(r.name)}</button>`
                        : '<strong>مشفّر (فك التشفير بالتبويب 3)</strong>'
                    }
                    <span class="meta-line">(${r.seat})</span>
                  </td>
                  <td class="tabular-nums"><strong>${escapeHtml(r.ev.total)} / ${r.policy.controlCourseworkMax + r.policy.controlExamMax}</strong></td>
                  <td><span class="status-text status-${r.ev.tone}">${escapeHtml(r.ev.status)}</span></td>
                  <td>
                    <button type="button" class="btn btn-sm btn-primary" data-cert-id="${r.row.studentId}" ${s.controlLockLevel < 2 ? 'disabled' : ''}>شهادة QR</button>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  container.innerHTML = `
    <section class="toolbar">
      <div class="segmented" role="tablist" aria-label="مراحل عمل الكنترول">
        <button type="button" class="seg-btn ${controlStep === 1 ? 'active' : ''}" data-ctl-step="1">1. إدارة الاختبارات واللجان</button>
        <button type="button" class="seg-btn ${controlStep === 2 ? 'active' : ''}" data-ctl-step="2">2. الرصد السري</button>
        <button type="button" class="seg-btn ${controlStep === 3 ? 'active' : ''}" data-ctl-step="3">3. التدقيق والتجميع</button>
        <button type="button" class="seg-btn ${controlStep === 4 ? 'active' : ''}" data-ctl-step="4">4. الاعتماد والنتائج</button>
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm" id="ctl-import-gsync-btn">استيراد حزمة معلم (.gsync)</button>
        <span class="status-text ${s.controlLockLevel === 2 ? 'status-danger' : s.controlLockLevel === 1 ? 'status-info' : 'status-warning'}">
          ${s.controlLockLevel === 0 ? 'مفتوح للمراجعة' : s.controlLockLevel === 1 ? 'قفل مستوى 1 (المادة)' : 'قفل نهائي (للقراءة فقط)'}
        </span>
      </div>
    </section>

    ${panelHtml}
  `;

  document.getElementById('ctl-import-gsync-btn')?.addEventListener('click', () => {
    let validatedPacket: ReturnType<typeof validateGsyncPacket>['packet'] | null = null;
    openModal(
      'استيراد حزمة مزامنة معلم (.gsync)',
      `
        <div style="display:flex;flex-direction:column;gap:12px;">
          <div class="meta-line"><span>اختر ملف المزامنة المصدّر من بوابة المعلم للتحقق من بصمة Checksum ودمج الدرجات والحضور وسجل الدروس والسلوك بأمان دون مسح بيانات الصفوف الأخرى.</span></div>
          <label class="btn btn-sm" style="cursor:pointer;align-self:flex-start;">
            <span>اختيار ملف .gsync</span>
            <input type="file" id="ctl-gsync-file" accept=".gsync,.json,application/json" style="display:none;" />
          </label>
          <div id="ctl-gsync-preview" class="notice-banner notice-info" style="display:none;"></div>
          <div id="ctl-gsync-error" class="notice-banner notice-danger" style="display:none;"></div>
          <div class="gm-modal-actions" style="justify-content:flex-end;">
            <button type="button" class="btn" id="ctl-gsync-cancel">إلغاء</button>
            <button type="button" class="btn btn-primary" id="ctl-gsync-merge" disabled>دمج الحزمة في النظام</button>
          </div>
        </div>
      `,
      '560px'
    );
    document.getElementById('ctl-gsync-cancel')?.addEventListener('click', closeModal);
    const mergeBtn = document.getElementById('ctl-gsync-merge') as HTMLButtonElement | null;
    const prevEl = document.getElementById('ctl-gsync-preview');
    const errEl = document.getElementById('ctl-gsync-error');

    document.getElementById('ctl-gsync-file')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const text = await file.text();
      const check = validateGsyncPacket(text);
      if (!check.ok || !check.packet) {
        validatedPacket = null;
        if (mergeBtn) mergeBtn.disabled = true;
        if (prevEl) prevEl.style.display = 'none';
        if (errEl) {
          errEl.textContent = check.error || 'ملف .gsync غير صالح.';
          errEl.style.display = 'block';
        }
        return;
      }
      validatedPacket = check.packet;
      if (errEl) errEl.style.display = 'none';
      if (prevEl) {
        prevEl.innerHTML = `
          <div>
            <strong>حزمة سليمة ✓ — المعلم: ${escapeHtml(validatedPacket.teacherName)}</strong>
            <div class="meta-line">
              <span>صفوف دفتر الدرجات: ${validatedPacket.gradebookCount}</span>
              <span class="meta-sep">·</span>
              <span>سجلات حضور: ${validatedPacket.attendanceCount}</span>
              <span class="meta-sep">·</span>
              <span>سجلات دروس: ${validatedPacket.lessonLogCount}</span>
              <span class="meta-sep">·</span>
              <span>ملاحظات سلوكية: ${validatedPacket.behaviorCount}</span>
            </div>
          </div>
        `;
        prevEl.style.display = 'block';
      }
      if (mergeBtn) mergeBtn.disabled = false;
    });

    mergeBtn?.addEventListener('click', () => {
      if (!validatedPacket) return;
      const cur = store.state;
      const merged = mergeGsyncPacketIntoState({
        packet: validatedPacket,
        existingGradebookRows: cur.gradebookRows,
        existingDatedAttendance: cur.datedAttendance,
        existingLessonLogs: cur.teacherLessonLogs,
        existingBehaviors: cur.studentBehaviors,
        subjects: cur.subjects,
      });
      store.update((draft) => {
        draft.gradebookRows = merged.gradebookRows;
        draft.datedAttendance = merged.datedAttendance;
        draft.teacherLessonLogs = merged.lessonLogs;
        draft.studentBehaviors = merged.studentBehaviors;
        store.addAudit(
          true,
          'استيراد ودمج حزمة معلم (.gsync)',
          validatedPacket!.teacherName,
          '—',
          `درجات: ${merged.summary.updatedGradebookCells} · حضور: ${merged.summary.updatedAttendanceEntries} · دروس: ${merged.summary.addedLessonLogs} · سلوك: ${merged.summary.addedBehaviorRecords}`,
          'تم التحقق من Checksum بنجاح'
        );
      });
      closeModal();
      showToast(
        `تم الدمج بنجاح: ${merged.summary.updatedGradebookCells} درجة، ${merged.summary.updatedAttendanceEntries} حضور، ${merged.summary.addedLessonLogs} درس، ${merged.summary.addedBehaviorRecords} سلوك`
      );
      renderControlView(container);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ctl-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      controlStep = Number(btn.dataset.ctlStep) as 1 | 2 | 3 | 4;
      renderControlView(container);
    });
  });

  if (controlStep === 1) {
    const host = document.getElementById('ctl-exam-panel-host');
    if (host) {
      renderExamCommitteesPanel(host, () => renderControlView(container));
    }
  }

  // Step 2 events
  document.getElementById('ctl-pass-select')?.addEventListener('change', (e) => {
    entryPass = (e.target as HTMLSelectElement).value as '1' | '2';
    renderControlView(container);
  });
  document.getElementById('ctl-env-sum')?.addEventListener('input', (e) => {
    envelopeManualSum = Number((e.target as HTMLInputElement).value) || 0;
    renderControlView(container);
  });
  container.querySelectorAll<HTMLInputElement>('[data-blind-student]').forEach((input) => {
    input.addEventListener('change', () => {
      const id = input.dataset.blindStudent!;
      const raw = input.value.trim();
      let parsed: number | 'غ' | 'ع';
      if (raw === 'غ' || raw === 'ع') {
        parsed = raw;
      } else {
        const rowMeta = examRows.find((r) => r.row.studentId === id);
        const maxScore = rowMeta?.policy.controlExamMax ?? activePolicy.controlExamMax;
        const num = Number(raw);
        if (raw === '' || Number.isNaN(num) || num < 0 || num > maxScore) {
          showToast(`الدرجة المسموحة بين 0 و ${maxScore} أو (غ / ع)`);
          renderControlView(container);
          return;
        }
        parsed = num;
      }
      store.update((draft) => {
        const row = draft.controlRows.find((r) => r.studentId === id);
        if (!row) return;
        if (entryPass === '1') row.entry1 = parsed;
        else row.entry2 = parsed;
      });
    });
  });

  const openBlindQuickEntry = (initialStudentId?: string) => {
    const qeItems = examRows.map((r) => ({
      id: r.row.studentId,
      label: `#${r.secret}`,
      sublabel: `جولة الرصد ${entryPass === '1' ? 'الأولى (أ)' : 'الثانية (ب)'} · هوية مخفية`,
      searchText: `${r.secret}`,
      data: r.row.studentId,
    }));

    openQuickEntryModal<string>({
      title: 'الرصد السري السريع (بالرقم السري فقط)',
      items: qeItems,
      initialId: initialStudentId,
      searchPlaceholder: 'ابحث بالرقم السري فقط...',
      saveLabel: 'حفظ',
      saveNextLabel: 'حفظ والتالي',
      maxWidth: '520px',
      readOnly: isLocked,
      getHeaderMeta: () => {
        let liveSum = 0;
        for (const r of store.state.controlRows) {
          const v = entryPass === '1' ? r.entry1 : r.entry2;
          if (typeof v === 'number') liveSum += v;
        }
        const ok = liveSum === envelopeManualSum;
        return `<span class="status-text tabular-nums ${ok ? 'status-success' : 'status-danger'}">المجموع: ${liveSum} / ${envelopeManualSum}</span>`;
      },
      renderBody: (item) => {
        const meta = examRows.find((r) => r.row.studentId === item.data);
        const maxScore = meta?.policy.controlExamMax ?? activePolicy.controlExamMax;
        const liveRow = store.state.controlRows.find((r) => r.studentId === item.data);
        const val = liveRow ? (entryPass === '1' ? liveRow.entry1 : liveRow.entry2) : '';
        return `
          <div class="qe-field-row" style="grid-template-columns: 1fr auto;">
            <div class="form-field">
              <label for="ctl-qe-score">درجة الورقة النهائية (من ${maxScore} أو غ / ع)</label>
              <input id="ctl-qe-score" type="text" class="ctrl tabular-nums" value="${escapeHtml(val)}" style="text-align:center; font-size:1.1rem; font-weight:800;" ${isLocked ? 'disabled' : ''} />
            </div>
            <div class="qe-chip-group" style="align-self:flex-end; padding-bottom:4px;">
              <button type="button" class="qe-chip is-danger ${val === 'غ' ? 'active' : ''}" data-ctl-qe-chip="غ">غ</button>
              <button type="button" class="qe-chip is-warn ${val === 'ع' ? 'active' : ''}" data-ctl-qe-chip="ع">ع</button>
              <button type="button" class="qe-chip" data-ctl-qe-chip="0">0</button>
            </div>
          </div>
          <div class="meta-line"><span>لا يظهر اسم الطالب أو رقم جلوسه لضمان سرية التصحيح.</span></div>
        `;
      },
      bindBody: (bodyEl) => {
        const inp = bodyEl.querySelector<HTMLInputElement>('#ctl-qe-score');
        inp?.focus();
        inp?.select();
        bodyEl.querySelectorAll<HTMLButtonElement>('[data-ctl-qe-chip]').forEach((chip) => {
          chip.addEventListener('click', () => {
            if (inp) inp.value = chip.dataset.ctlQeChip!;
            bodyEl.querySelectorAll<HTMLButtonElement>('[data-ctl-qe-chip]').forEach((p) => {
              p.classList.toggle('active', p === chip && (chip.dataset.ctlQeChip === 'غ' || chip.dataset.ctlQeChip === 'ع'));
            });
          });
        });
      },
      onSave: (item, bodyEl) => {
        const meta = examRows.find((r) => r.row.studentId === item.data);
        const maxScore = meta?.policy.controlExamMax ?? activePolicy.controlExamMax;
        const raw = (bodyEl.querySelector<HTMLInputElement>('#ctl-qe-score')?.value ?? '').trim();
        let parsed: number | 'غ' | 'ع';
        if (raw === 'غ' || raw === 'ع') {
          parsed = raw;
        } else {
          const num = Number(raw);
          if (raw === '' || Number.isNaN(num) || num < 0 || num > maxScore) {
            return { ok: false, error: `الدرجة المسموحة بين 0 و ${maxScore} أو (غ / ع)` };
          }
          parsed = num;
        }
        store.update((draft) => {
          const row = draft.controlRows.find((r) => r.studentId === item.data);
          if (!row) return;
          if (entryPass === '1') row.entry1 = parsed;
          else row.entry2 = parsed;
        });
        return { ok: true, message: `تم رصد ${parsed} للرقم السري ${item.label}` };
      },
    });
  };

  const openVerifyQuickEntry = (initialStudentId?: string) => {
    const qeItems = examRows.map((r) => ({
      id: r.row.studentId,
      label: s.controlUnmasked ? `${r.name} (#${r.secret})` : `#${r.secret} (مشفّر)`,
      sublabel: s.controlUnmasked ? `رقم الجلوس: ${r.seat}` : 'مراجعة الرصد المزدوج',
      searchText: s.controlUnmasked ? `${r.secret} ${r.seat}` : `${r.secret}`,
      data: r.row.studentId,
    }));

    openQuickEntryModal<string>({
      title: 'مراجعة وحسم اختلافات الرصد المزدوج',
      items: qeItems,
      initialId: initialStudentId,
      searchPlaceholder: s.controlUnmasked ? 'ابحث بالاسم أو الرقم السري...' : 'ابحث بالرقم السري...',
      saveLabel: 'اعتماد وحفظ',
      saveNextLabel: 'اعتماد والتالي',
      maxWidth: '540px',
      readOnly: isLocked,
      renderBody: (item) => {
        const liveRow = store.state.controlRows.find((r) => r.studentId === item.data);
        const meta = examRows.find((r) => r.row.studentId === item.data);
        if (!liveRow || !meta) return '';
        const diff = liveRow.entry1 !== liveRow.entry2;
        return `
          <div class="qe-list-row">
            <span>الرصد الأول (أ)</span>
            <strong class="tabular-nums">${escapeHtml(liveRow.entry1)}</strong>
          </div>
          <div class="qe-list-row">
            <span>الرصد الثاني (ب)</span>
            <strong class="tabular-nums">${escapeHtml(liveRow.entry2)}</strong>
          </div>
          <div class="qe-list-row">
            <span>أعمال السنة</span>
            <strong class="tabular-nums">${meta.cw} / ${meta.policy.controlCourseworkMax}</strong>
          </div>
          ${
            diff && !isLocked
              ? `<div class="form-field">
                  <label for="ctl-qe-resolved">اختر القيمة المعتمدة لحسم الاختلاف</label>
                  <select id="ctl-qe-resolved" class="ctrl">
                    <option value="${escapeHtml(liveRow.entry2)}">اعتماد الرصد الثاني (${escapeHtml(liveRow.entry2)})</option>
                    <option value="${escapeHtml(liveRow.entry1)}">اعتماد الرصد الأول (${escapeHtml(liveRow.entry1)})</option>
                  </select>
                </div>`
              : `<div class="notice-banner notice-success" style="padding:6px 10px; font-size:0.78rem;">الرصدان متطابقان تماماً (${escapeHtml(liveRow.entry1)}).</div>`
          }
        `;
      },
      onSave: (item, bodyEl) => {
        const sel = bodyEl.querySelector<HTMLSelectElement>('#ctl-qe-resolved');
        if (!sel) return { ok: true, message: 'السجل متطابق ولا يحتاج تعديل' };
        const raw = sel.value;
        const parsed: number | 'غ' | 'ع' = raw === 'غ' || raw === 'ع' ? raw : Number(raw);
        store.update((draft) => {
          const row = draft.controlRows.find((r) => r.studentId === item.data);
          if (!row) return;
          const oldVal = `${row.entry1} / ${row.entry2}`;
          row.entry1 = parsed;
          row.entry2 = parsed;
          store.addAudit(true, 'حسم اختلاف الرصد المزدوج', item.label, oldVal, String(parsed), 'مراجعة ورقة الإجابة الأصلية');
        });
        return { ok: true, message: `تم حسم ${item.label} على القيمة (${parsed})` };
      },
    });
  };

  document.getElementById('ctl-blind-qe-btn')?.addEventListener('click', () => openBlindQuickEntry());
  container.querySelectorAll<HTMLButtonElement>('[data-ctl-blind-qe]').forEach((btn) => {
    btn.addEventListener('click', () => openBlindQuickEntry(btn.dataset.ctlBlindQe));
  });
  document.getElementById('ctl-verify-qe-btn')?.addEventListener('click', () => openVerifyQuickEntry());
  container.querySelectorAll<HTMLButtonElement>('[data-ctl-verify-qe]').forEach((btn) => {
    btn.addEventListener('click', () => openVerifyQuickEntry(btn.dataset.ctlVerifyQe));
  });

  // Step 3 events
  container.querySelectorAll<HTMLButtonElement>('[data-resolve-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.resolveDiff!;
      store.update((draft) => {
        const row = draft.controlRows.find((r) => r.studentId === id);
        if (!row) return;
        const oldVal = String(row.entry1);
        row.entry1 = row.entry2;
        store.addAudit(true, 'حسم اختلاف الرصد المزدوج في الكنترول', `رقم سري (${id})`, oldVal, String(row.entry2), 'مراجعة ورقة الإجابة الأصلية');
      });
      showToast('تم حسم الاختلاف وتوثيقه');
    });
  });

  document.getElementById('ctl-unmask-btn')?.addEventListener('click', () => {
    if (diffCount > 0) {
      showToast('لا يمكن فك التشفير قبل حسم كافة اختلافات الرصد المزدوج');
      return;
    }
    store.update((draft) => {
      draft.controlUnmasked = true;
      store.addAudit(true, 'اعتماد وفك تشفير الأرقام السرية للكنترول', 'لجنة (1)', 'مشفّر', 'مكشوف للاعتماد', 'اكتمال المطابقة المزدوجة');
    });
    showToast('تم فك التشفير وربط الأرقام السرية بالأسماء');
  });

  // Step 4 events
  document.getElementById('ctl-lock1-btn')?.addEventListener('click', () => {
    if (!s.controlUnmasked) {
      showToast('يجب فك التشفير في الخطوة (3) قبل قفل المادة');
      return;
    }
    store.update((draft) => {
      draft.controlLockLevel = 1;
      store.addAudit(true, 'قفل مادة الكنترول (مستوى 1)', 'الرياضيات', 'مفتوح', 'مقفل (مستوى 1)', 'اعتماد رئيس لجنة التصحيح');
    });
    showToast('تم قفل المادة من رئيس لجنة التصحيح');
  });

  document.getElementById('ctl-lock2-btn')?.addEventListener('click', () => {
    store.update((draft) => {
      draft.controlLockLevel = 2;
      store.addAudit(true, 'القفل النهائي للصف في الكنترول (مستوى 2)', 'جميع المواد', 'مستوى 1', 'قفل نهائي', 'اعتماد الشهادات والشيت العام');
    });
    showToast('تم القفل النهائي وتفعيل طباعة شهادات QR');
  });

  document.getElementById('ctl-unlock-btn')?.addEventListener('click', () => {
    openModal(
      'بروتوكول كسر القفل الاستثنائي',
      `
        <div class="notice-banner notice-danger">تحذير: كسر القفل يُسجّل في التدقيق الأمني ويُبطل الشهادات المطبوعة مسبقاً.</div>
        <div class="form-field">
          <label for="ctl-unlock-reason">السبب القانوني الإلزامي</label>
          <input id="ctl-unlock-reason" type="text" class="ctrl" placeholder="اكتب السبب القانوني..." />
        </div>
        <button type="button" class="btn btn-danger" id="ctl-unlock-confirm">تأكيد كسر القفل</button>
      `
    );
    document.getElementById('ctl-unlock-confirm')?.addEventListener('click', () => {
      const reason = (document.getElementById('ctl-unlock-reason') as HTMLInputElement).value.trim();
      if (!reason) {
        showToast('يجب إدخال السبب القانوني');
        return;
      }
      store.update((draft) => {
        draft.controlLockLevel = 0;
        store.addAudit(true, 'كسر القفل الاستثنائي للكنترول', 'الشيت العام', 'قفل نهائي', 'مفتوح استثنائياً', reason);
      });
      closeModal();
      showToast('تم كسر القفل وتوثيقه في سجل التدقيق');
    });
  });

  document.getElementById('ctl-goto-midterm-rosters')?.addEventListener('click', () => {
    selectReportTemplatePreset('c6');
    store.navigate('reports');
  });
  document.getElementById('ctl-goto-reports')?.addEventListener('click', () => {
    selectReportTemplatePreset('c7');
    store.navigate('reports');
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cert-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.certId!;
      const item = rankedRows.find((r) => r.row.studentId === id);
      if (!item) return;
      openModal(
        'الشهادة النهائية المعتمدة (QR Verified)',
        `
          <div class="surface-card">
            <h3 style="text-align: center;">شهادة إتمام العام الدراسي 2026-2027</h3>
            <div class="meta-line" style="justify-content: center;">
              <span>${escapeHtml(item.name)}</span><span class="meta-sep">·</span>
              <span>رقم الجلوس: ${item.seat}</span><span class="meta-sep">·</span>
              <span>الترتيب: ${escapeHtml(item.rankLabel)}</span>
            </div>
            <div class="notice-banner notice-${item.ev.tone}">
              الرياضيات: ${item.ev.total} / ${item.policy.controlCourseworkMax + item.policy.controlExamMax} · ${escapeHtml(item.ev.status)}
            </div>
            <div style="text-align: center; font-family: var(--font-mono); font-size: 0.78rem; padding: 8px; border: 1px dashed var(--border-strong); border-radius: 8px;">
              [ QR VERIFIED: ${escapeHtml(id)}-2026 ]
            </div>
          </div>
          <div class="toolbar-group" style="justify-content: flex-end;">
            <button type="button" class="btn" id="cert-pdf-btn">تحميل PDF</button>
            <button type="button" class="btn btn-primary" id="cert-print-btn">طباعة الشهادة</button>
          </div>
        `
      );
      const buildCertBodyHtml = () => {
        const lh = store.state.letterhead;
        const st = store.state.students.find((x) => x.id === id);
        return `
          <div style="border: 2px solid #0f172a; border-radius: 10px; padding: 22px;">
            ${buildOfficialHeaderHtml({
              letterhead: lh,
              title: 'شهادة إتمام العام الدراسي المعتمدة',
              subtitle: `${store.state.schoolCalendar.academicYearLabel} · نسخة رسمية موثقة`,
              refCode: `CERT-${id.toUpperCase()}`,
            })}
            <div class="pd-summary">
              <span>اسم الطالب: <strong>${escapeHtml(item.name)}</strong></span>
              <span>الصف / الشعبة: <strong>${escapeHtml(st?.grade || '—')}</strong></span>
              <span class="tabular-nums">رقم الجلوس: <strong>${escapeHtml(item.seat)}</strong></span>
              <span>الترتيب: <strong>${escapeHtml(item.rankLabel)}</strong></span>
            </div>
            <table>
              <thead>
                <tr><th>المادة</th><th>الدرجة الكلية</th><th>الحالة / القرار</th><th>رمز التحقق</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td>الرياضيات (الكنترول الرئيسي)</td>
                  <td class="tabular-nums"><strong>${escapeHtml(item.ev.total)} / ${policyFullMax}</strong></td>
                  <td style="font-weight:800;">${escapeHtml(item.ev.status)}</td>
                  <td style="font-family:monospace;">QR-${escapeHtml(id)}-2026</td>
                </tr>
              </tbody>
            </table>
            ${buildOfficialFooterHtml(['مربي الصف', 'رئيس الكنترول', 'مدير المدرسة'], true)}
          </div>
        `;
      };
      document.getElementById('cert-print-btn')?.addEventListener('click', () => {
        const printed = printHtmlDocument({
          title: `شهادة الطالب - ${item.name}`,
          bodyHtml: buildCertBodyHtml(),
          paperSize: 'A4',
          orientation: 'portrait',
          marginMm: 12,
        });
        closeModal();
        showToast(printed ? `تم تجهيز شهادة (${item.name}) وفتح نافذة الطباعة` : 'تعذر فتح نافذة الطباعة');
      });
      document.getElementById('cert-pdf-btn')?.addEventListener('click', async () => {
        const ok = await downloadPdfDocument(`شهادة_${item.name}.pdf`, {
          title: `شهادة الطالب - ${item.name}`,
          bodyHtml: buildCertBodyHtml(),
          paperSize: 'A4',
          orientation: 'portrait',
          marginMm: 12,
        });
        showToast(ok ? `تم تنزيل شهادة (${item.name}) بصيغة PDF` : 'تعذر إنشاء ملف PDF');
      });
    });
  });
}
