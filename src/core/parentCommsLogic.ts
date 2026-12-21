import { escapeHtml } from './logic';
import type {
  AttendanceCode,
  CurrencyCode,
  ParentNoticeKind,
  StudentBehaviorRecord,
  StudentRecord,
} from './types';

export const PARENT_NOTICE_KIND_LABELS: Record<ParentNoticeKind, string> = {
  absence: 'إشعار غياب / تأخر',
  grades: 'ملخص درجات ونتائج',
  finance: 'إشعار مساهمة / رصيد مالي',
  behavior: 'ملاحظة سلوكية / شكر',
  general: 'رسالة عامة لولي الأمر',
};

/**
 * Strips non-digits and normalizes Yemeni/international phone numbers for safe wa.me links.
 * Returns null if the number is empty or too short to be valid.
 */
export function sanitizeWhatsappPhone(raw: string, defaultCountryCode = '967'): string | null {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits || digits.length < 7) return null;
  let normalized = digits;
  if (normalized.startsWith('00')) normalized = normalized.slice(2);
  else if (normalized.startsWith('0') && normalized.length <= 10) {
    normalized = `${defaultCountryCode}${normalized.slice(1)}`;
  } else if (normalized.length === 9 && normalized.startsWith('7')) {
    normalized = `${defaultCountryCode}${normalized}`;
  }
  if (normalized.length < 10 || normalized.length > 15) return null;
  return normalized;
}

export function buildWhatsappHref(phone: string, message: string): string | null {
  const cleaned = sanitizeWhatsappPhone(phone);
  if (!cleaned) return null;
  return `https://wa.me/${cleaned}?text=${encodeURIComponent(message)}`;
}

export function buildParentNoticeMessage(params: {
  kind: ParentNoticeKind;
  schoolName: string;
  student: StudentRecord;
  dateLabel?: string;
  attendanceStatus?: AttendanceCode;
  attendanceSummary?: { present: number; absent: number; excused: number; late: number };
  averageScoreLabel?: string;
  balanceDue?: number;
  currency?: CurrencyCode;
  behaviorNote?: string;
  customText?: string;
}): string {
  const { schoolName, student, kind } = params;
  const guardian = student.guardianName?.trim() || 'ولي الأمر';
  const header = `السلام عليكم ورحمة الله وبركاته، الأخ/الأخت ${guardian} المحترم/ة\nمن إدارة ${schoolName}`;

  if (kind === 'absence') {
    const codeText =
      params.attendanceStatus === 'L'
        ? 'متأخر/ة عن الدوام'
        : params.attendanceStatus === 'E'
          ? 'غائب/ة بعذر'
          : 'غائب/ة';
    const d = params.dateLabel || new Date().toISOString().slice(0, 10);
    const extra = params.attendanceSummary
      ? `\nإجمالي الغياب المسجل: ${params.attendanceSummary.absent} يوم، التأخر: ${params.attendanceSummary.late} يوم.`
      : '';
    return `${header}\nنفيدكم بأن الطالب/ة: ${student.name} (${student.grade}) سُجّل اليوم ${d} كـ «${codeText}».${extra}\nنرجو التواصل معنا عند وجود عذر رسمي، شاكرين تعاونكم.`;
  }

  if (kind === 'grades') {
    const avg = params.averageScoreLabel?.trim() || 'قيد الرصد';
    return `${header}\nنود إطلاعكم على مستوى الطالب/ة: ${student.name} (${student.grade}).\nملخص التحصيل الدراسي: ${avg}.\nمع تمنياتنا لابنكم/ابنتكم بدوام التفوق والنجاح.`;
  }

  if (kind === 'finance') {
    const due = Math.max(0, Math.round(params.balanceDue || 0));
    const cur = params.currency || 'YER';
    if (due <= 0) {
      return `${header}\nنشكر لكم انتظامكم! حساب الطالب/ة: ${student.name} (${student.grade}) مسدد بالكامل ولا توجد عليه متأخرات حالياً.`;
    }
    return `${header}\nنود تذكيركم بأن الرصيد المتبقي للمساهمة المجتمعية/الرسوم على الطالب/ة: ${student.name} (${student.grade}) هو ${due.toLocaleString('en-US')} ${cur}.\nنرجو التكرم بالسداد في أقرب وقت، وجزاكم الله خيراً.`;
  }

  if (kind === 'behavior') {
    const note = params.behaviorNote?.trim() || 'ملاحظة متابعة سلوكية';
    return `${header}\nملاحظة حول الطالب/ة: ${student.name} (${student.grade}):\n${note}\nنثمن متابعتكم المستمرة وتعاونكم مع المدرسة.`;
  }

  const body = params.customText?.trim() || 'نرجو التكرم بمراجعة إدارة المدرسة للاطلاع على مستجدات الطالب/ة.';
  return `${header}\nبخصوص الطالب/ة: ${student.name} (${student.grade}):\n${body}`;
}

export function renderParentPortalCardHtml(params: {
  schoolName: string;
  academicYear: string;
  student: StudentRecord;
  attendanceSummary: { present: number; absent: number; excused: number; late: number };
  subjectScores: Array<{ subjectName: string; total: number; maxTotal: number }>;
  balanceDue: number;
  currency: CurrencyCode;
  behaviors: StudentBehaviorRecord[];
  busLine?: string;
}): string {
  const { schoolName, academicYear, student, attendanceSummary, subjectScores, balanceDue, currency, behaviors, busLine } = params;
  const scoreRows = subjectScores.length
    ? subjectScores
        .map(
          (s) => `
      <tr>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;">${escapeHtml(s.subjectName)}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;text-align:center;font-weight:700;"><span dir="ltr">${s.total} / ${s.maxTotal}</span></td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="2" style="border:1px solid #cbd5e1;padding:8px;text-align:center;color:#64748b;">لم تُرصد درجات نهائية بعد</td></tr>`;

  const behaviorHtml = behaviors.length
    ? behaviors
        .slice(0, 4)
        .map(
          (b) => `<div style="padding:4px 8px;border-right:3px solid ${b.kind === 'positive' ? '#059669' : '#d97706'};background:#f8fafc;margin-bottom:4px;font-size:12px;">
            <strong>${escapeHtml(b.title)}</strong> <span style="color:#64748b;">(${escapeHtml(b.date)})</span>
          </div>`
        )
        .join('')
    : `<div style="color:#64748b;font-size:12px;">لا توجد ملاحظات مسجلة.</div>`;

  return `
    <div dir="rtl" style="font-family:'Cairo','Tajawal',Tahoma,sans-serif;border:2px double #0f172a;padding:18px 22px;background:#fff;color:#0f172a;max-width:760px;margin:0 auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1.5px solid #0f172a;padding-bottom:10px;margin-bottom:12px;">
        <div>
          <div style="font-size:16px;font-weight:800;">${escapeHtml(schoolName)}</div>
          <div style="font-size:12px;color:#475569;">بطاقة متابعة ولي الأمر · العام الدراسي ${escapeHtml(academicYear)}</div>
        </div>
        <div style="text-align:left;font-size:11.5px;color:#475569;">
          <div>تاريخ الإصدار: ${new Date().toISOString().slice(0, 10)}</div>
          <div>${busLine ? `الحافلة: <strong>${escapeHtml(busLine)}</strong>` : 'مواصلات: ذاتي'}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;background:#f8fafc;border:1px solid #cbd5e1;padding:10px;border-radius:6px;margin-bottom:12px;font-size:12.5px;">
        <div><span style="color:#64748b;">الطالب/ة:</span> <strong>${escapeHtml(student.name)}</strong></div>
        <div><span style="color:#64748b;">الصف/الشعبة:</span> <strong>${escapeHtml(student.grade)}</strong></div>
        <div><span style="color:#64748b;">ولي الأمر:</span> <strong>${escapeHtml(student.guardianName || '—')}</strong></div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:12px;text-align:center;">
        <div style="border:1px solid #cbd5e1;padding:7px;border-radius:6px;"><div style="font-size:11px;color:#64748b;">حضور</div><div style="font-weight:800;color:#059669;">${attendanceSummary.present}</div></div>
        <div style="border:1px solid #cbd5e1;padding:7px;border-radius:6px;"><div style="font-size:11px;color:#64748b;">غياب</div><div style="font-weight:800;color:#dc2626;">${attendanceSummary.absent}</div></div>
        <div style="border:1px solid #cbd5e1;padding:7px;border-radius:6px;"><div style="font-size:11px;color:#64748b;">تأخر</div><div style="font-weight:800;color:#d97706;">${attendanceSummary.late}</div></div>
        <div style="border:1px solid #cbd5e1;padding:7px;border-radius:6px;"><div style="font-size:11px;color:#64748b;">الرصيد المتبقي</div><div style="font-weight:800;color:${balanceDue > 0 ? '#b91c1c' : '#059669'};">${Math.max(0, Math.round(balanceDue)).toLocaleString('en-US')} ${escapeHtml(currency)}</div></div>
      </div>

      <div style="font-weight:800;font-size:13px;margin-bottom:5px;">ملخص الدرجات</div>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:12px;">
        <thead><tr style="background:#f1f5f9;"><th style="border:1px solid #cbd5e1;padding:6px 10px;text-align:right;">المادة</th><th style="border:1px solid #cbd5e1;padding:6px 10px;">الدرجة</th></tr></thead>
        <tbody>${scoreRows}</tbody>
      </table>

      <div style="font-weight:800;font-size:13px;margin-bottom:5px;">الملاحظات السلوكية والتقديرية</div>
      ${behaviorHtml}
    </div>
  `;
}
