import { cloudSync } from '../core/cloudSync';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { generateQrSvgString } from '../core/qrGenerator';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';
import {
  buildGsyncPacket,
  buildTeacherWhatsAppMessage,
  getTeacherScopedStudents,
  validateGsyncPacket,
} from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import type { StudentRecord } from '../core/types';

function downloadTextFile(filename: string, content: string, mime = 'application/json;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function openTeacherSyncModal() {
  const s = store.state;
  const snap = cloudSync.snapshot;
  const identity = teacherPortalStore.getActiveIdentity();
  const scopedStudents = getTeacherScopedStudents(s.students, identity);
  const scopedIds = new Set(scopedStudents.map((st) => st.id));
  const packet = buildGsyncPacket({
    identity,
    gradebookRows: s.gradebookRows,
    scopedStudentIds: scopedIds,
    datedAttendance: s.datedAttendance,
    lessonLogs: s.teacherLessonLogs,
    behaviorEvents: teacherPortalStore.state.behaviorEvents,
  });

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine && !s.isOffline : true;
  const isSignedIn = Boolean(snap.user);
  const qrPayload = JSON.stringify({
    f: packet.format,
    t: packet.teacherId,
    g: packet.gradebookCount,
    a: packet.attendanceCount,
    l: packet.lessonLogCount,
    b: packet.behaviorCount,
    ts: packet.createdAt.slice(0, 16),
    c: packet.checksum,
  });

  const statusHtml = isSignedIn && isOnline
    ? `<div class="notice-banner notice-success"><span>متصل بالسحابة وجاهز للمزامنة الفورية مع الكنترول.</span></div>`
    : `<div class="notice-banner notice-warning"><span>وضع العمل المحلي (أوفلاين) — يوجد ${s.offlineQueueCount} تعديلات محفوظة على جهازك بانتظار الإرسال.</span></div>`;

  openModal(
    'إرسال التعديلات للكنترول',
    `
      ${statusHtml}

      <div class="divided-list" style="margin-top:10px;">
        <div class="divided-row">
          <div>
            <strong>1. المزامنة عبر الإنترنت (Firebase)</strong>
            <div class="meta-line"><span>${isSignedIn ? 'يرفع درجاتك وحضور شعبك فقط إلى حساب المدرسة' : 'سجّل الدخول بحساب Google المربوط بالمدرسة'}</span></div>
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="tsync-cloud-btn">
            ${isSignedIn ? 'إرسال للسحابة' : 'تسجيل الدخول'}
          </button>
        </div>

        <div class="divided-row" style="flex-direction:column; align-items:stretch; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
            <div>
              <strong>2. النقل المحلي عبر رمز QR (بدون إنترنت)</strong>
              <div class="meta-line"><span>اعرض الرمز لشاشة كمبيوتر الكنترول لنقل الحزمة عبر الشبكة المحلية</span></div>
            </div>
            <button type="button" class="btn btn-sm" id="tsync-qr-btn">عرض رمز QR</button>
          </div>
          <div id="tsync-qr-box" style="display:none; text-align:center; padding:14px; background:var(--surface-subtle); border:1px solid var(--border-hairline); border-radius:var(--radius-md);">
            <div id="tsync-qr-svg" style="display:inline-block; background:#fff; padding:10px; border-radius:10px;"></div>
            <div class="meta-line" style="justify-content:center; margin-top:8px;">
              <span>رمز التحقق:</span>
              <strong class="tabular-nums">${escapeHtml(packet.checksum)}</strong>
              <span class="meta-sep">·</span>
              <span>${packet.gradebookCount} طالب · ${packet.lessonLogCount} درس</span>
            </div>
          </div>
        </div>

        <div class="divided-row">
          <div>
            <strong>3. تصدير ملف المزامنة الصغير (.gsync)</strong>
            <div class="meta-line"><span>ملف خفيف ومحمي ببصمة تحقق (${packet.checksum}) لإرساله للكنترول</span></div>
          </div>
          <button type="button" class="btn btn-sm btn-success" id="tsync-export-btn">
            ${icon('import', 14)}
            <span>تنزيل .gsync</span>
          </button>
        </div>
      </div>

      <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--border-hairline); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <span class="meta-line">
          <span>ملخص الحزمة:</span>
          <span>${packet.gradebookCount} كشف درجات</span><span class="meta-sep">·</span>
          <span>${packet.attendanceCount} سجل حضور</span><span class="meta-sep">·</span>
          <span>${packet.behaviorCount} تقييم سلوكي</span>
        </span>
        <label class="btn btn-sm" style="cursor:pointer;">
          <span>فحص ملف .gsync</span>
          <input type="file" id="tsync-verify-input" accept=".gsync,.json" style="display:none;" />
        </label>
      </div>
    `,
    '580px'
  );

  document.getElementById('tsync-cloud-btn')?.addEventListener('click', async () => {
    if (!cloudSync.snapshot.user) {
      const res = await cloudSync.signInWithGoogle();
      if (res.ok) {
        showToast('تم تسجيل الدخول — اضغط إرسال للسحابة لإكمال المزامنة');
        openTeacherSyncModal();
      } else {
        showToast(res.error || 'تعذر تسجيل الدخول');
      }
      return;
    }
    showToast('جاري إرسال تعديلاتك إلى السحابة...');
    const res = await cloudSync.pushWorkspace();
    if (res.ok) {
      store.update((d) => {
        d.offlineQueueCount = 0;
      });
      closeModal();
      showToast('تم إرسال جميع تعديلاتك بنجاح إلى الكنترول');
    } else {
      showToast(res.error || 'تعذر الإرسال عبر الإنترنت — استخدم QR أو .gsync');
    }
  });

  document.getElementById('tsync-qr-btn')?.addEventListener('click', async () => {
    const box = document.getElementById('tsync-qr-box');
    const target = document.getElementById('tsync-qr-svg');
    if (!box || !target) return;
    box.style.display = 'block';
    try {
      target.innerHTML = await generateQrSvgString(qrPayload, 168);
    } catch {
      target.textContent = 'تعذر توليد رمز QR حالياً.';
    }
  });

  document.getElementById('tsync-export-btn')?.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `teacher_${identity.staffId}_${stamp}.gsync`;
    downloadTextFile(filename, JSON.stringify(packet, null, 2));
    teacherPortalStore.markGsyncExported();
    store.update((d) => {
      d.offlineQueueCount = 0;
    });
    showToast(`تم تنزيل حزمة المزامنة (${filename}) بنجاح`);
  });

  document.getElementById('tsync-verify-input')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = validateGsyncPacket(text);
    if (res.ok && res.packet) {
      showToast(`ملف سليم: ${res.packet.teacherName} (${res.packet.gradebookCount} طالب)`);
    } else {
      showToast(res.error || 'ملف .gsync غير صالح');
    }
  });
}

export function openTeacherWhatsAppModal(params: {
  student: StudentRecord;
  kind: 'grade' | 'absence' | 'praise';
  subjectName?: string;
  earned?: number;
  max?: number;
  pct?: number;
  absentDays?: number;
}) {
  const identity = teacherPortalStore.getActiveIdentity();
  const schoolName = store.state.letterhead.school || 'المدرسة';
  let selectedKind = params.kind;
  let customNote = '';

  const renderBody = () => {
    const built = buildTeacherWhatsAppMessage({
      schoolName,
      teacherName: identity.displayName,
      student: params.student,
      kind: selectedKind,
      subjectName: params.subjectName,
      earned: params.earned,
      max: params.max,
      pct: params.pct,
      absentDays: params.absentDays,
      note: customNote,
    });

    const previewEl = document.getElementById('twa-preview');
    const linkEl = document.getElementById('twa-send-link') as HTMLAnchorElement | null;
    if (previewEl) previewEl.textContent = built.text;
    if (linkEl) linkEl.href = built.waUrl;
    return built;
  };

  openModal(
    `رسالة واتساب جاهزة — ${params.student.name}`,
    `
      <div class="segmented" style="margin-bottom:10px;">
        <button type="button" class="seg-btn ${selectedKind === 'grade' ? 'active' : ''}" data-twa-kind="grade">الدرجة الشهرية</button>
        <button type="button" class="seg-btn ${selectedKind === 'absence' ? 'active' : ''}" data-twa-kind="absence">تنبيه غياب</button>
        <button type="button" class="seg-btn ${selectedKind === 'praise' ? 'active' : ''}" data-twa-kind="praise">شكر وتميّز</button>
      </div>
      <div class="form-field">
        <label for="twa-note-input">ملاحظة إضافية من المعلم (اختياري)</label>
        <input id="twa-note-input" type="text" class="ctrl" placeholder="مثال: نرجو متابعة الواجبات المنزلية..." />
      </div>
      <div class="desk-tile" style="margin-top:8px;">
        <div class="meta-line"><span>معاينة الرسالة العربية المنسقة لولي الأمر (${escapeHtml(params.student.guardianPhone || 'بدون رقم مسجل')})</span></div>
        <pre id="twa-preview" style="white-space:pre-wrap; font-family:var(--font-body); font-size:var(--text-sm); line-height:1.8; margin-top:4px; color:var(--text-primary);"></pre>
      </div>
      <div class="toolbar-group" style="margin-top:12px;">
        <a id="twa-send-link" href="#" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-sm">فتح في واتساب</a>
        <button type="button" class="btn btn-sm" id="twa-copy-btn">نسخ نص الرسالة</button>
      </div>
    `,
    '540px'
  );

  renderBody();

  document.querySelectorAll<HTMLButtonElement>('[data-twa-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedKind = btn.dataset.twaKind as 'grade' | 'absence' | 'praise';
      document.querySelectorAll<HTMLButtonElement>('[data-twa-kind]').forEach((b) => {
        b.classList.toggle('active', b.dataset.twaKind === selectedKind);
      });
      renderBody();
    });
  });

  document.getElementById('twa-note-input')?.addEventListener('input', (e) => {
    customNote = (e.target as HTMLInputElement).value;
    renderBody();
  });

  document.getElementById('twa-copy-btn')?.addEventListener('click', () => {
    const { text } = renderBody();
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(
        () => showToast('تم نسخ رسالة ولي الأمر'),
        () => showToast('تعذر النسخ التلقائي — انسخ النص من المعاينة')
      );
    } else {
      showToast('انسخ النص من المعاينة');
    }
  });
}
