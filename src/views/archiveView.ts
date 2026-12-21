import {
  cloudAssets,
  compressImageFileToDataUrl,
  readValidatedPdfFile,
} from '../core/cloudAssets';
import { canWriteAssetKind, formatAssetSizeKb } from '../core/cloudAssetsLogic';
import { cloudSync } from '../core/cloudSync';
import {
  ARCHIVE_DOC_KEYS,
  calcArchiveCompleteness,
  escapeHtml,
  isArchiveDocRequired,
} from '../core/logic';
import {
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  printHtmlDocument,
} from '../core/printEngine';
import { openQuickEntryModal } from '../core/quickEntryModal';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import type { ArchiveDocStatus } from '../core/types';

type ArchiveStageFilter = 'all' | 'basic_1_6' | 'basic_7_9' | 'secondary_10_12';
let searchQuery = '';
let stageFilter: ArchiveStageFilter = 'all';
let onlyMissing = false;

function getVisibleArchiveDocs(filter: ArchiveStageFilter) {
  return ARCHIVE_DOC_KEYS.filter((d) => {
    if (!d.key.startsWith('sh')) return true;
    const num = Number.parseInt(d.key.replace('sh', ''), 10);
    if (filter === 'basic_1_6') return num >= 1 && num <= 5;
    if (filter === 'basic_7_9') return num >= 1 && num <= 8;
    if (filter === 'secondary_10_12') return num >= 9 && num <= 11;
    return true;
  });
}

const ICON_MAP: Record<ArchiveDocStatus, { txt: string; cls: string; label: string }> = {
  ok: { txt: 'أصل', cls: 'cell-ok', label: 'أصل موجود ومطابق' },
  partial: { txt: 'صورة', cls: 'cell-warn', label: 'صورة / ناقص جزئياً' },
  missing: { txt: 'ناقص', cls: 'cell-danger', label: 'غير موجود (مطلوب)' },
  borrowed: { txt: 'مُعار', cls: 'cell-purple', label: 'مُعار مؤقتاً (عُهدة)' },
};

export function renderArchiveView(container: HTMLElement) {
  const s = store.state;
  let totalPct = 0;
  let overdueCount = 0;
  let borrowedCount = 0;

  for (const st of s.students) {
    const docs = s.archiveDocs[st.id] || {};
    totalPct += calcArchiveCompleteness(st, docs).pct;
    if (st.archiveOverdue) overdueCount++;
    for (const d of Object.values(docs)) {
      if (d.st === 'borrowed') borrowedCount++;
    }
  }

  const avgPct = s.students.length ? Math.round(totalPct / s.students.length) : 100;

  const visibleDocKeys = getVisibleArchiveDocs(stageFilter);

  const filtered = s.students.filter((st) => {
    const docs = s.archiveDocs[st.id] || {};
    const stats = calcArchiveCompleteness(st, docs);
    if (stageFilter === 'basic_1_6' && st.gradeNum > 6) return false;
    if (stageFilter === 'basic_7_9' && (st.gradeNum < 7 || st.gradeNum > 9)) return false;
    if (stageFilter === 'secondary_10_12' && st.gradeNum < 10) return false;
    if (onlyMissing && stats.pct === 100) return false;
    if (searchQuery.trim() && !(st.name + st.id + st.archiveLocation).toLowerCase().includes(searchQuery.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  container.innerHTML = `
    <section class="bento-kpi">
      <div class="kpi-card">
        <div class="kpi-head"><span>اكتمال الأرشيف العام</span><span class="tabular-nums">${avgPct}%</span></div>
        <div class="kpi-value tabular-nums">${avgPct}%</div>
        <div class="progress-track"><div class="progress-fill" style="width: ${avgPct}%;"></div></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>منتهية مهلة الاستكمال</span><span class="status-danger">مُقيّد</span></div>
        <div class="kpi-value tabular-nums status-danger">${overdueCount} طالب</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>وثائق مُعارة مؤقتاً</span><span class="status-warning">عُهدة ورقية</span></div>
        <div class="kpi-value tabular-nums status-warning">${borrowedCount} وثيقة</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span>تقارير الجرد</span></div>
        <div class="toolbar-group" style="margin-top: 4px;">
          <button type="button" class="btn btn-sm btn-primary" id="ar-missing-report">كشف النواقص</button>
          <button type="button" class="btn btn-sm" id="ar-shelf-report">جرد الخزائن</button>
        </div>
      </div>
    </section>

    <section class="surface-card">
      <div class="toolbar">
        <div class="toolbar-group">
          <input id="ar-search" type="search" class="ctrl" style="min-width: 220px;" value="${escapeHtml(searchQuery)}" placeholder="بحث باسم الطالب أو موقع الخزانة..." aria-label="بحث في الأرشيف" />
          <select id="ar-grade-filter" class="ctrl" aria-label="تصفية المرحلة الدراسية">
            <option value="all" ${stageFilter === 'all' ? 'selected' : ''}>كل المراحل (ش1–ش11)</option>
            <option value="basic_1_6" ${stageFilter === 'basic_1_6' ? 'selected' : ''}>الأساسي 1–6 (ش1–ش5)</option>
            <option value="basic_7_9" ${stageFilter === 'basic_7_9' ? 'selected' : ''}>الأساسي الأعلى 7–9 (ش1–ش8)</option>
            <option value="secondary_10_12" ${stageFilter === 'secondary_10_12' ? 'selected' : ''}>الثانوي 10–12 (ش9–ش11)</option>
          </select>
          <label style="display: flex; align-items: center; gap: 6px; font-size: var(--text-xs); font-weight: 700;">
            <input type="checkbox" id="ar-only-missing" ${onlyMissing ? 'checked' : ''} />
            ذوو النواقص فقط
          </label>
        </div>
        <button type="button" class="btn btn-sm btn-primary" id="ar-quick-entry-btn">مراجعة ملفات سريعة</button>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th class="sticky-right">الطالب وموقع الخزانة</th>
              ${visibleDocKeys.map((d) => {
                const shortLabel = d.key.startsWith('sh')
                  ? d.key.replace('sh', 'ش')
                  : d.label.replace('شهادة ', '');
                return `<th style="text-align: center;" title="${escapeHtml(d.label)}">${escapeHtml(shortLabel)}</th>`;
              }).join('')}
              <th>الاكتمال</th>
              <th>إجراءات</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((st) => {
                const docs = s.archiveDocs[st.id] || {};
                const stats = calcArchiveCompleteness(st, docs);
                return `
                <tr>
                  <td class="sticky-right">
                    <button type="button" class="student-link-btn" data-open-student="${escapeHtml(st.id)}">${escapeHtml(st.name)}</button>
                    <div class="meta-line">
                      <span>${escapeHtml(st.status === 'وافد' && st.isTransferredRepeater ? 'وافد · راسب (معيد)' : st.status)}</span><span class="meta-sep">·</span>
                      <span>${escapeHtml(st.archiveLocation)}</span>
                    </div>
                  </td>
                  ${visibleDocKeys.map((d) => {
                    if (!isArchiveDocRequired(st, d.key)) {
                      return `<td style="text-align: center;"><button type="button" class="matrix-cell-btn" disabled title="غير مطلوب لهذا الصف" aria-label="${escapeHtml(d.label)} غير مطلوب">—</button></td>`;
                    }
                    const rec = docs[d.key] || { st: 'missing' as const, copy: 'صورة عادية', verified: false, scan: null };
                    const cfg = ICON_MAP[rec.st];
                    return `
                      <td style="text-align: center;">
                        <button type="button" class="matrix-cell-btn ${cfg.cls}" data-ar-stu="${st.id}" data-ar-doc="${d.key}" title="${escapeHtml(d.label)}: ${escapeHtml(cfg.label)}">${cfg.txt}${rec.verified ? ' ✓' : ''}</button>
                      </td>
                    `;
                  }).join('')}
                  <td>
                    <strong class="tabular-nums ${stats.pct === 100 ? 'status-success' : st.archiveOverdue ? 'status-danger' : 'status-warning'}">${stats.pct}% (${stats.complete}/${stats.required})</strong>
                    ${st.archiveOverdue ? `<div class="meta-line status-danger">انتهت المهلة</div>` : ''}
                  </td>
                  <td>
                    <div class="toolbar-group">
                      <button type="button" class="btn btn-sm" data-ar-qe="${escapeHtml(st.id)}">كل الوثائق</button>
                      ${stats.missingList.length ? `<button type="button" class="btn btn-sm btn-warning" data-ar-notify="${st.id}">إشعار نواقص</button>` : ''}
                      ${st.status === 'منقول' ? `<button type="button" class="btn btn-sm btn-primary" data-ar-handover="${st.id}">سند تسليم</button>` : ''}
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

  const searchEl = document.getElementById('ar-search') as HTMLInputElement | null;
  searchEl?.addEventListener('input', () => {
    searchQuery = searchEl.value;
    renderArchiveView(container);
    const refocused = document.getElementById('ar-search') as HTMLInputElement | null;
    if (refocused) {
      refocused.focus();
      refocused.setSelectionRange(refocused.value.length, refocused.value.length);
    }
  });

  document.getElementById('ar-grade-filter')?.addEventListener('change', (e) => {
    stageFilter = (e.target as HTMLSelectElement).value as ArchiveStageFilter;
    renderArchiveView(container);
  });

  document.getElementById('ar-only-missing')?.addEventListener('change', (e) => {
    onlyMissing = (e.target as HTMLInputElement).checked;
    renderArchiveView(container);
  });

  const openArchiveQuickEntry = (initialStudentId?: string) => {
    const qeItems = filtered.map((st) => ({
      id: st.id,
      label: st.name,
      sublabel: `${st.grade} · ${st.archiveLocation}`,
      searchText: `${st.id} ${st.archiveLocation}`,
      data: st.id,
    }));

    openQuickEntryModal<string>({
      title: 'مراجعة كل وثائق الطالب (الأرشيف)',
      items: qeItems,
      initialId: initialStudentId,
      searchPlaceholder: 'ابحث باسم الطالب أو رقم الخزانة...',
      saveLabel: 'حفظ الوثائق',
      saveNextLabel: 'حفظ والتالي',
      maxWidth: '720px',
      getHeaderMeta: (item) => {
        const stu = store.state.students.find((x) => x.id === item.data);
        if (!stu) return '';
        const stats = calcArchiveCompleteness(stu, store.state.archiveDocs[stu.id] || {});
        return `<strong class="tabular-nums ${stats.pct === 100 ? 'status-success' : 'status-warning'}">الاكتمال: ${stats.pct}% (${stats.complete}/${stats.required})</strong>`;
      },
      renderBody: (item) => {
        const stu = store.state.students.find((x) => x.id === item.data);
        if (!stu) return '';
        const docs = store.state.archiveDocs[stu.id] || {};
        const reqDocs = ARCHIVE_DOC_KEYS.filter((d) => isArchiveDocRequired(stu, d.key));
        if (!reqDocs.length) {
          return `<div class="meta-line">لا توجد وثائق مطلوبة لهذا الصف.</div>`;
        }
        return reqDocs
          .map((d) => {
            const rec = docs[d.key] || { st: 'missing' as ArchiveDocStatus, copy: 'صورة عادية', verified: false, scan: null };
            return `
              <div class="qe-list-row" data-ar-qe-doc="${escapeHtml(d.key)}">
                <strong style="font-size:var(--text-sm); min-width:140px;">${escapeHtml(d.label)}</strong>
                <div class="toolbar-group" style="flex-wrap:wrap;">
                  <select class="ctrl" style="min-height:32px; font-size:0.78rem;" data-ar-qe-st="${escapeHtml(d.key)}">
                    <option value="ok" ${rec.st === 'ok' ? 'selected' : ''}>أصل موجود</option>
                    <option value="partial" ${rec.st === 'partial' ? 'selected' : ''}>صورة فقط / ناقص</option>
                    <option value="missing" ${rec.st === 'missing' ? 'selected' : ''}>غير موجود</option>
                    <option value="borrowed" ${rec.st === 'borrowed' ? 'selected' : ''}>مُعار مؤقتاً</option>
                  </select>
                  <select class="ctrl" style="min-height:32px; font-size:0.78rem;" data-ar-qe-copy="${escapeHtml(d.key)}">
                    <option value="أصل" ${rec.copy === 'أصل' ? 'selected' : ''}>أصل</option>
                    <option value="صورة طبق الأصل" ${rec.copy === 'صورة طبق الأصل' ? 'selected' : ''}>طبق الأصل</option>
                    <option value="صورة عادية" ${rec.copy === 'صورة عادية' ? 'selected' : ''}>صورة</option>
                  </select>
                  <label style="display:inline-flex; align-items:center; gap:4px; font-size:0.78rem; font-weight:600; cursor:pointer;">
                    <input type="checkbox" data-ar-qe-ver="${escapeHtml(d.key)}" ${rec.verified ? 'checked' : ''} />
                    <span>مُطابق</span>
                  </label>
                </div>
              </div>
            `;
          })
          .join('');
      },
      onSave: (item, bodyEl) => {
        const stu = store.state.students.find((x) => x.id === item.data);
        if (!stu) return { ok: false, error: 'تعذر العثور على الطالب' };
        const reqDocs = ARCHIVE_DOC_KEYS.filter((d) => isArchiveDocRequired(stu, d.key));
        store.update((draft) => {
          if (!draft.archiveDocs[stu.id]) draft.archiveDocs[stu.id] = {};
          for (const d of reqDocs) {
            const stSel = bodyEl.querySelector<HTMLSelectElement>(`[data-ar-qe-st="${d.key}"]`);
            const copySel = bodyEl.querySelector<HTMLSelectElement>(`[data-ar-qe-copy="${d.key}"]`);
            const verChk = bodyEl.querySelector<HTMLInputElement>(`[data-ar-qe-ver="${d.key}"]`);
            if (!stSel) continue;
            const prev = draft.archiveDocs[stu.id][d.key];
            draft.archiveDocs[stu.id][d.key] = {
              ...(prev || { scan: null }),
              st: stSel.value as ArchiveDocStatus,
              copy: copySel?.value || prev?.copy || 'أصل',
              verified: Boolean(verChk?.checked),
              scan: prev?.scan ?? null,
            };
          }
          const targetStu = draft.students.find((x) => x.id === stu.id);
          if (targetStu && calcArchiveCompleteness(targetStu, draft.archiveDocs[stu.id]).pct === 100) {
            targetStu.archiveOverdue = false;
          }
        });
        return { ok: true, message: `تم تحديث وثائق (${stu.name})` };
      },
    });
  };

  document.getElementById('ar-quick-entry-btn')?.addEventListener('click', () => openArchiveQuickEntry());
  container.querySelectorAll<HTMLButtonElement>('[data-ar-qe]').forEach((btn) => {
    btn.addEventListener('click', () => openArchiveQuickEntry(btn.dataset.arQe));
  });

  document.getElementById('ar-missing-report')?.addEventListener('click', () => {
    const missingRows = filtered
      .map((st) => ({ st, stats: calcArchiveCompleteness(st, store.state.archiveDocs[st.id] || {}) }))
      .filter((x) => x.stats.missingList.length > 0);
    const bodyHtml = `
      ${buildOfficialHeaderHtml({
        letterhead: store.state.letterhead,
        title: 'كشف نواقص الأرشيف والملفات الطلابية',
        subtitle: `إجمالي الملفات الناقصة: ${missingRows.length} ملفاً`,
        refCode: 'AR-MISS-2026',
      })}
      <table>
        <thead><tr><th>م</th><th>اسم الطالب</th><th>الصف</th><th>موقع الحفظ</th><th>نسبة الاكتمال</th><th>الوثائق الناقصة</th></tr></thead>
        <tbody>
          ${
            missingRows
              .map(
                (x, i) => `
              <tr>
                <td class="tabular-nums">${i + 1}</td>
                <td style="text-align:right;"><strong>${escapeHtml(x.st.name)}</strong></td>
                <td>${escapeHtml(x.st.grade)}</td>
                <td>${escapeHtml(x.st.archiveLocation)}</td>
                <td class="tabular-nums">${x.stats.pct}%</td>
                <td style="text-align:right;">${escapeHtml(x.stats.missingList.join('، '))}</td>
              </tr>
            `
              )
              .join('') || '<tr><td colspan="6">جميع الملفات مكتملة 100%</td></tr>'
          }
        </tbody>
      </table>
      ${buildOfficialFooterHtml(['أمين السر', 'وكيل المدرسة', 'مدير المدرسة'], true)}
    `;
    printHtmlDocument({
      title: 'كشف نواقص الأرشيف',
      bodyHtml,
      paperSize: 'A4',
      orientation: 'landscape',
      marginMm: 10,
    });
    showToast(`تم تجهيز كشف نواقص الأرشيف (${missingRows.length} حالة) للطباعة`);
  });

  document.getElementById('ar-shelf-report')?.addEventListener('click', () => {
    const bodyHtml = `
      ${buildOfficialHeaderHtml({
        letterhead: store.state.letterhead,
        title: 'تقرير الجرد المكاني للخزائن والرفوف',
        subtitle: `إجمالي الملفات المجرودة: ${filtered.length} · متوسط الاكتمال: ${avgPct}%`,
        refCode: 'AR-SHELF-2026',
      })}
      <table>
        <thead><tr><th>م</th><th>اسم الطالب</th><th>الرقم الأكاديمي</th><th>موقع الخزانة / الرف</th><th>حالة القيد</th><th>الاكتمال</th></tr></thead>
        <tbody>
          ${filtered
            .map((st, i) => {
              const stats = calcArchiveCompleteness(st, store.state.archiveDocs[st.id] || {});
              return `
                <tr>
                  <td class="tabular-nums">${i + 1}</td>
                  <td style="text-align:right;"><strong>${escapeHtml(st.name)}</strong></td>
                  <td class="tabular-nums">${escapeHtml(st.id)}</td>
                  <td>${escapeHtml(st.archiveLocation)}</td>
                  <td>${escapeHtml(st.status)}</td>
                  <td class="tabular-nums">${stats.pct}%</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
      ${buildOfficialFooterHtml(['أمين السر', 'مدير المدرسة'], true)}
    `;
    printHtmlDocument({
      title: 'الجرد المكاني للخزائن والرفوف',
      bodyHtml,
      paperSize: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    });
    showToast(`تم تجهيز تقرير الجرد المكاني (${filtered.length} ملف) للطباعة`);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ar-stu]').forEach((btn) => {
    btn.addEventListener('click', () => openDocInspector(btn.dataset.arStu!, btn.dataset.arDoc!));
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ar-notify]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = store.state.students.find((x) => x.id === btn.dataset.arNotify!);
      if (!st) return;
      const stats = calcArchiveCompleteness(st, store.state.archiveDocs[st.id] || {});
      openModal(
        'إشعار نواقص الأرشيف لولي الأمر',
        `
          <textarea class="ctrl" rows="5" style="width: 100%;">السلام عليكم ولي أمر الطالب ${escapeHtml(st.name)}، يرجى استكمال الوثائق التالية: ${escapeHtml(stats.missingList.join('، '))}</textarea>
          <button type="button" class="btn btn-success" id="ar-send-wa">إرسال عبر واتساب</button>
        `
      );
      document.getElementById('ar-send-wa')?.addEventListener('click', () => {
        closeModal();
        showToast(`تم إرسال إشعار النواقص لولي أمر ${st.name}`);
      });
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ar-handover]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = store.state.students.find((x) => x.id === btn.dataset.arHandover!);
      if (!st) return;
      openModal(
        'سند تسليم ملف وإخلاء طرف',
        `
          <div class="surface-card">
            <p>أقر أنا ولي أمر الطالب <strong>${escapeHtml(st.name)}</strong> (${escapeHtml(st.id)}) بأنني استلمت كامل أصول الوثائق المحفوظة في (${escapeHtml(st.archiveLocation)}).</p>
          </div>
          <button type="button" class="btn btn-primary" id="ar-handover-print">طباعة السند للتوقيع</button>
        `
      );
      document.getElementById('ar-handover-print')?.addEventListener('click', () => {
        const docs = store.state.archiveDocs[st.id] || {};
        const docList = ARCHIVE_DOC_KEYS.filter((d) => docs[d.key]?.st === 'ok' || docs[d.key]?.st === 'partial').map((d) => d.label);
        const bodyHtml = `
          ${buildOfficialHeaderHtml({
            letterhead: store.state.letterhead,
            title: 'سند تسليم ملف طالب وإخلاء طرف',
            subtitle: `الموقع الأرشيفي: ${st.archiveLocation}`,
            refCode: `HO-${st.id.toUpperCase()}`,
          })}
          <p style="font-size:0.95rem;line-height:2;margin:18px 0;">
            أقر أنا ولي أمر الطالب/ة <strong>${escapeHtml(st.name)}</strong> المسجل برقم مدرسي (<span class="tabular-nums">${escapeHtml(st.id)}</span>) في الصف <strong>${escapeHtml(st.grade)}</strong>،
            بأنني استلمت كامل أصول الوثائق المحفوظة في الأرشيف (${escapeHtml(st.archiveLocation)}) وتخلي المدرسة مسؤوليتها من تاريخ الاستلام.
          </p>
          <div style="padding:10px 14px;border:1px solid #94a3b8;border-radius:6px;background:#f8fafc;font-size:0.82rem;">
            <strong>الوثائق المُسلّمة:</strong> ${escapeHtml(docList.length ? docList.join('، ') : 'بحسب سجل الأرشيف المرفق')}
          </div>
          ${buildOfficialFooterHtml(['توقيع ولي الأمر المستلم', 'أمين السر', 'مدير المدرسة'], true)}
        `;
        printHtmlDocument({
          title: `سند تسليم ملف - ${st.name}`,
          bodyHtml,
          paperSize: 'A4',
          orientation: 'portrait',
          marginMm: 12,
        });
        closeModal();
        showToast(`تم تجهيز سند تسليم ملف (${st.name}) للطباعة الفعلية`);
      });
    });
  });
}

function openDocInspector(studentId: string, docKey: string) {
  const st = store.state.students.find((x) => x.id === studentId);
  const dLabel = ARCHIVE_DOC_KEYS.find((d) => d.key === docKey)?.label || docKey;
  if (!st) return;
  const rec = store.state.archiveDocs[studentId]?.[docKey] || {
    st: 'missing' as ArchiveDocStatus,
    copy: 'أصل',
    verified: false,
    scan: null,
  };
  const targetId = `${studentId}__${docKey}`;
  const attached = cloudAssets.getAsset('archive_scan', targetId);
  const snap = cloudSync.snapshot;
  const canEditScan =
    !snap.user ||
    snap.isWorkspaceOwner ||
    canWriteAssetKind(snap.activeRole, 'archive_scan');

  const renderPreviewMarkup = (asset: typeof attached) => {
    if (!asset) {
      return `<div class="meta-line" style="padding:10px 0;">لا توجد نسخة ضوئية مرفوعة بعد لهذا المستند.</div>`;
    }
    const syncNote = asset.syncedAt ? 'متزامن سحابياً' : 'محفوظ محلياً (يُرفع عند المزامنة)';
    if (asset.mimeType === 'application/pdf') {
      return `
        <div class="divided-row" style="padding:8px 0;">
          <div>
            <strong>${escapeHtml(asset.fileName)}</strong>
            <div class="meta-line"><span>PDF · ${escapeHtml(formatAssetSizeKb(asset.sizeBytes))}</span><span class="meta-sep">·</span><span>${syncNote}</span></div>
          </div>
          <a class="btn btn-sm" href="${escapeHtml(asset.dataUrl)}" download="${escapeHtml(asset.fileName)}">تنزيل PDF</a>
        </div>
      `;
    }
    return `
      <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px;">
        <img src="${escapeHtml(asset.dataUrl)}" alt="${escapeHtml(dLabel)}" style="max-width:100%; max-height:220px; object-fit:contain; border-radius:8px; border:1px solid var(--border-hairline); background:var(--surface-subtle);" />
        <div class="meta-line">
          <span>${escapeHtml(asset.fileName)}</span>
          <span class="meta-sep">·</span>
          <span>${escapeHtml(formatAssetSizeKb(asset.sizeBytes))}</span>
          <span class="meta-sep">·</span>
          <span>${syncNote}</span>
        </div>
      </div>
    `;
  };

  openModal(
    `إدارة الوثيقة: ${dLabel}`,
    `
      <div class="meta-line"><span>الطالب: ${escapeHtml(st.name)}</span><span class="meta-sep">·</span><span>${escapeHtml(st.archiveLocation)}</span></div>
      <div class="form-grid">
        <div class="form-field">
          <label for="dm-status">حالة الوثيقة</label>
          <select id="dm-status" class="ctrl">
            <option value="ok" ${rec.st === 'ok' ? 'selected' : ''}>أصل موجود</option>
            <option value="partial" ${rec.st === 'partial' ? 'selected' : ''}>صورة فقط / ناقص</option>
            <option value="missing" ${rec.st === 'missing' ? 'selected' : ''}>غير موجود</option>
            <option value="borrowed" ${rec.st === 'borrowed' ? 'selected' : ''}>مُعار مؤقتاً</option>
          </select>
        </div>
        <div class="form-field">
          <label for="dm-copy">نوع النسخة</label>
          <select id="dm-copy" class="ctrl">
            <option value="أصل" ${rec.copy === 'أصل' ? 'selected' : ''}>أصل رسمي</option>
            <option value="صورة طبق الأصل" ${rec.copy === 'صورة طبق الأصل' ? 'selected' : ''}>صورة طبق الأصل</option>
            <option value="صورة عادية" ${rec.copy === 'صورة عادية' ? 'selected' : ''}>صورة عادية</option>
          </select>
        </div>
      </div>
      <div id="dm-borrow-fields" class="form-grid" style="display: ${rec.st === 'borrowed' ? 'grid' : 'none'};">
        <div class="form-field"><label for="dm-borrow-note">المستلم والغرض</label><input id="dm-borrow-note" type="text" class="ctrl" value="${escapeHtml(rec.borrowNote || '')}" /></div>
        <div class="form-field"><label for="dm-return-date">تاريخ الإرجاع</label><input id="dm-return-date" type="date" class="ctrl" value="${escapeHtml(rec.returnDate || '2026-12-23')}" /></div>
      </div>
      <div class="desk-tile" style="gap:8px; margin-top:4px;">
        <div class="section-head">
          <strong style="font-size:var(--text-sm);">النسخة الممسوحة ضوئياً (مزامنة سحابية)</strong>
          ${
            canEditScan
              ? `<div class="toolbar-group">
                  <label class="btn btn-sm" for="dm-scan-input" style="cursor:pointer;">رفع صورة / PDF</label>
                  <input type="file" id="dm-scan-input" accept="image/jpeg,image/png,image/webp,application/pdf" style="display:none;" />
                  ${attached ? `<button type="button" class="btn btn-sm btn-danger" id="dm-scan-delete-btn">حذف المرفق</button>` : ''}
                </div>`
              : ''
          }
        </div>
        <div id="dm-scan-preview">${renderPreviewMarkup(attached)}</div>
        <div class="meta-line"><span>تُضغط الصور تلقائياً (الحد الأقصى 350 كيلوبايت لملف PDF) وتُزامن بأمان داخل Firestore.</span></div>
      </div>
      <label style="display: flex; align-items: center; gap: 8px; font-size: var(--text-sm); font-weight: 600;">
        <input type="checkbox" id="dm-verified" ${rec.verified ? 'checked' : ''} />
        اعتماد ومطابقة أمين السر (مُطابق للأصل)
      </label>
      <button type="button" class="btn btn-primary" id="dm-save-btn">حفظ تحديث الوثيقة</button>
    `
  );

  // Lazy-fetch cloud scan when signed in and not cached yet
  if (!attached && snap.user) {
    void cloudAssets.fetchAssetFromCloud('archive_scan', targetId).then((remote) => {
      const box = document.getElementById('dm-scan-preview');
      if (remote && box) box.innerHTML = renderPreviewMarkup(remote);
    });
  }

  document.getElementById('dm-scan-input')?.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const processed =
        file.type === 'application/pdf'
          ? await readValidatedPdfFile(file)
          : await compressImageFileToDataUrl(file, {
              maxEdge: 1280,
              maxBytes: 320_000,
              initialQuality: 0.78,
            });
      const res = await cloudAssets.putAsset({
        kind: 'archive_scan',
        targetId,
        fileName: file.name,
        dataUrl: processed.dataUrl,
        width: processed.width,
        height: processed.height,
      });
      if (!res.ok) {
        showToast(res.error || 'تعذر حفظ المرفق.');
        return;
      }
      store.update((draft) => {
        if (!draft.archiveDocs[studentId]) draft.archiveDocs[studentId] = {};
        draft.archiveDocs[studentId][docKey] = {
          ...(draft.archiveDocs[studentId][docKey] || rec),
          st: draft.archiveDocs[studentId][docKey]?.st === 'missing' ? 'ok' : (draft.archiveDocs[studentId][docKey]?.st || 'ok'),
          scan: res.record?.fileName || file.name,
        };
      });
      showToast(res.synced ? 'تم رفع ومزامنة النسخة الضوئية سحابياً بنجاح' : 'تم حفظ النسخة الضوئية محلياً وستُرفع عند المزامنة');
      openDocInspector(studentId, docKey);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر معالجة الملف المحدد');
    } finally {
      input.value = '';
    }
  });

  document.getElementById('dm-scan-delete-btn')?.addEventListener('click', async () => {
    await cloudAssets.deleteAsset('archive_scan', targetId);
    showToast('تم حذف النسخة الضوئية من الجهاز والسحابة');
    openDocInspector(studentId, docKey);
  });

  const stSelect = document.getElementById('dm-status') as HTMLSelectElement;
  const borrowBox = document.getElementById('dm-borrow-fields') as HTMLElement;
  stSelect.addEventListener('change', () => {
    borrowBox.style.display = stSelect.value === 'borrowed' ? 'grid' : 'none';
  });

  document.getElementById('dm-save-btn')?.addEventListener('click', () => {
    const currentScan = cloudAssets.getAsset('archive_scan', targetId);
    store.update((draft) => {
      if (!draft.archiveDocs[studentId]) draft.archiveDocs[studentId] = {};
      draft.archiveDocs[studentId][docKey] = {
        st: stSelect.value as ArchiveDocStatus,
        copy: (document.getElementById('dm-copy') as HTMLSelectElement).value,
        verified: (document.getElementById('dm-verified') as HTMLInputElement).checked,
        scan: currentScan?.fileName || rec.scan || `${docKey}_${studentId}.pdf`,
        borrowNote: (document.getElementById('dm-borrow-note') as HTMLInputElement).value,
        returnDate: (document.getElementById('dm-return-date') as HTMLInputElement).value,
      };
      const stu = draft.students.find((x) => x.id === studentId);
      if (stu && calcArchiveCompleteness(stu, draft.archiveDocs[studentId]).pct === 100) {
        stu.archiveOverdue = false;
      }
    });
    closeModal();
    showToast(`تم تحديث وثيقة (${dLabel})`);
  });
}
