import { canAccessControlSecrets } from './examLogic';
import {
  ARCHIVE_DOC_KEYS,
  CURRENCY_SYMBOLS,
  calcAccountSummary,
  calcArchiveCompleteness,
  calcAttendanceStats,
  collectMergedAttendanceForMonth,
  evaluateControlExamForGrade,
} from './logic';
import type {
  ArchiveDocsMap,
  AttendanceCode,
  AttendanceRecordMap,
  CommunityDonor,
  CommunityProject,
  ControlExamRow,
  CurrencyCode,
  StudentFinanceAccount,
  StudentRecord,
  TextbookCustodyMap,
  TextbookSubject,
  UserRole,
} from './types';

export type ReportCategoryId =
  | 'official'
  | 'appreciation'
  | 'control'
  | 'stats'
  | 'ops'
  | 'finance'
  | 'staff';

export interface ReportDataset {
  headers: string[];
  rows: Array<Array<string | number>>;
  summaryPairs: Array<{ label: string; value: string; tone?: 'success' | 'danger' | 'info' | 'warning' }>;
  emptyMessage: string;
}

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export function formatTodayDateSlash(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}/${m}/${d}`;
}

export function formatArabicMonthLabel(isoDate?: string | null): string {
  if (isoDate && /^\d{4}-\d{2}/.test(isoDate)) {
    const [y, m] = isoDate.split('-');
    const idx = Number(m) - 1;
    if (idx >= 0 && idx < 12) return `${ARABIC_MONTHS[idx]} ${y}`;
  }
  const now = new Date();
  return `${ARABIC_MONTHS[now.getMonth()]} ${now.getFullYear()}`;
}

export function buildAcademicTermOptions(academicYearLabel: string): Array<{ value: string; label: string }> {
  const year = (academicYearLabel || '').trim() || String(new Date().getFullYear());
  return [
    { value: `نصف العام ${year}`, label: `نصف العام الدراسي (${year})` },
    { value: `الفصل الدراسي الثاني ${year}`, label: `الفصل الدراسي الثاني (${year})` },
    { value: `آخر العام (الختامي) ${year}`, label: `آخر العام الختامي (${year})` },
  ];
}

export function canAccessReportTemplate(
  role: UserRole,
  tpl: { id: string; cat: ReportCategoryId; sensitive: boolean }
): boolean {
  if (role === 'principal' || role === 'supervisor') return true;
  if (role === 'accountant') {
    if (tpl.cat === 'finance' || tpl.id === 't3' || tpl.id === 't1' || tpl.cat === 'stats' || tpl.cat === 'ops') {
      return true;
    }
    return false;
  }
  // Teachers should never access school-wide finance, payroll, or control secrets reports here
  return false;
}

export function canShowSecretControlColumn(role: UserRole): boolean {
  return canAccessControlSecrets(role);
}

/**
 * Returns the real recorded final exam score, or `null` when unrecorded.
 * Never fabricates a fallback score like 45.
 */
export function resolveActualExamScore(
  ctl: ControlExamRow | undefined
): number | 'غ' | 'ع' | null {
  if (!ctl) return null;
  if (ctl.entry1 === 'غ' || ctl.entry1 === 'ع') return ctl.entry1;
  if (typeof ctl.entry1 === 'number' && Number.isFinite(ctl.entry1)) return ctl.entry1;
  return null;
}

export function evaluateControlScoreOrPending(
  coursework: number,
  examScore: number | 'غ' | 'ع' | null,
  policy: {
    courseworkMax: number;
    examMax: number;
    minPaperPct: number;
    passingPct: number;
    isMinisterial: boolean;
  }
): {
  total: number | 'مؤجل' | '—';
  status: string;
  tone: 'success' | 'danger' | 'warning';
  numericTotal: number;
  passed: boolean;
} {
  if (examScore === null) {
    return {
      total: '—',
      status: 'غير مرصود',
      tone: 'warning',
      numericTotal: -1,
      passed: false,
    };
  }
  const ev = evaluateControlExamForGrade(coursework, examScore, policy);
  return {
    total: ev.total,
    status: ev.status,
    tone: ev.tone === 'success' ? 'success' : 'danger',
    numericTotal: ev.numericTotal,
    passed: ev.tone === 'success',
  };
}

export function isBasicStageGrade(gradeCode: string): boolean {
  const num = parseInt(String(gradeCode).match(/\d+/)?.[0] || '0', 10);
  return num >= 1 && num <= 9;
}

export function isSecondaryStageGrade(gradeCode: string): boolean {
  const num = parseInt(String(gradeCode).match(/\d+/)?.[0] || '0', 10);
  return num >= 10 && num <= 12;
}

export function buildFinanceReportDataset(
  tplId: string,
  params: {
    scopedStudents: StudentRecord[];
    financeAccounts: StudentFinanceAccount[];
    communityProjects: CommunityProject[];
    communityDonors: CommunityDonor[];
  }
): ReportDataset {
  const { scopedStudents, financeAccounts, communityProjects, communityDonors } = params;
  const studentMap = new Map(scopedStudents.map((st) => [st.id, st]));

  if (tplId === 'f1') {
    // كشف المحصلات المالية (سندات القبض الفعلية فقط)
    const rows: Array<Array<string | number>> = [];
    const totalsByCurrency: Partial<Record<CurrencyCode, number>> = {};
    for (const acc of financeAccounts) {
      const st = studentMap.get(acc.studentId);
      if (!st) continue;
      for (const e of acc.entries) {
        if (e.voided || e.type !== 'payment' || e.credit <= 0) continue;
        rows.push([
          rows.length + 1,
          e.date,
          st.name,
          st.grade,
          e.desc || 'سند تحصيل',
          e.credit,
          CURRENCY_SYMBOLS[acc.currency],
        ]);
        totalsByCurrency[acc.currency] = (totalsByCurrency[acc.currency] || 0) + e.credit;
      }
    }
    const summaryPairs: ReportDataset['summaryPairs'] = Object.entries(totalsByCurrency).map(([cur, amt]) => ({
      label: `إجمالي المحصل (${CURRENCY_SYMBOLS[cur as CurrencyCode]})`,
      value: `${Number(amt).toLocaleString()} ${CURRENCY_SYMBOLS[cur as CurrencyCode]}`,
      tone: 'success' as const,
    }));
    if (!summaryPairs.length) {
      summaryPairs.push({ label: 'إجمالي السندات المحصلة', value: '0', tone: 'info' });
    }
    return {
      headers: ['م', 'التاريخ', 'اسم الطالب', 'الشعبة', 'البيان', 'المبلغ المحصل', 'العملة'],
      rows,
      summaryPairs,
      emptyMessage: 'لا توجد سندات تحصيل مالية مسجلة ضمن نطاق التصفية الحالي.',
    };
  }

  if (tplId === 'f2') {
    // كشف المساهمات المجتمعية (المشاريع والمانحون الفعليون)
    const rows: Array<Array<string | number>> = [];
    for (const p of communityProjects) {
      rows.push([
        rows.length + 1,
        'مشروع مجتمعي',
        p.name,
        `الهدف: ${p.target.toLocaleString()}`,
        p.collected,
        p.spent,
        p.collected - p.spent,
        CURRENCY_SYMBOLS[p.currency],
      ]);
    }
    for (const d of communityDonors) {
      rows.push([
        rows.length + 1,
        d.kind,
        d.name,
        `${d.project} — ${d.desc}`,
        d.amount,
        0,
        d.amount,
        CURRENCY_SYMBOLS[d.currency],
      ]);
    }
    return {
      headers: ['م', 'التصنيف', 'الجهة / المشروع', 'التفاصيل', 'المحصّل / التبرع', 'المنصرف', 'المتبقي', 'العملة'],
      rows,
      summaryPairs: [
        { label: 'عدد المشاريع', value: String(communityProjects.length), tone: 'info' },
        { label: 'عدد المساهمين', value: String(communityDonors.length), tone: 'success' },
      ],
      emptyMessage: 'لا توجد مشاريع أو مساهمات مجتمعية مسجلة حالياً.',
    };
  }

  if (tplId === 'f4') {
    // خلاصة الصندوق اليومي (Z-Report) — تجميع فعلي حسب نوع العملية واستبعاد الملغاة
    const byType: Record<string, { label: string; debit: number; credit: number; count: number }> = {
      payment: { label: 'سندات قبض وتحصيل', debit: 0, credit: 0, count: 0 },
      fee: { label: 'رسوم مستحقة مقيدة', debit: 0, credit: 0, count: 0 },
      fine: { label: 'غرامات كتب/تأخير', debit: 0, credit: 0, count: 0 },
      waiver: { label: 'إعفاءات وخصومات', debit: 0, credit: 0, count: 0 },
      refund: { label: 'مبالغ مستردة', debit: 0, credit: 0, count: 0 },
      reversal: { label: 'قيود عكسية', debit: 0, credit: 0, count: 0 },
    };
    let voidedCount = 0;
    for (const acc of financeAccounts) {
      if (!studentMap.has(acc.studentId)) continue;
      for (const e of acc.entries) {
        if (e.voided) {
          voidedCount += 1;
          continue;
        }
        const bucket = byType[e.type];
        if (!bucket) continue;
        bucket.debit += e.debit || 0;
        bucket.credit += e.credit || 0;
        bucket.count += 1;
      }
    }
    const rows = Object.values(byType).map((b, i) => [
      i + 1,
      b.label,
      b.count,
      b.debit,
      b.credit,
      b.credit - b.debit,
    ]);
    const netCash = byType.payment.credit - byType.refund.debit;
    return {
      headers: ['م', 'بند الحركة المالية', 'عدد القيود', 'مدين (عليه)', 'دائن (له)', 'الصافي'],
      rows,
      summaryPairs: [
        { label: 'صافي التدفق النقدي (قبض - استرداد)', value: netCash.toLocaleString(), tone: netCash >= 0 ? 'success' : 'danger' },
        { label: 'قيود ملغاة (مستبعدة)', value: String(voidedCount), tone: voidedCount > 0 ? 'warning' : 'info' },
      ],
      emptyMessage: 'لا توجد حركات مالية مسجلة.',
    };
  }

  // f3 — كشف الذمم التفصيلي (له / عليه)
  let debtCount = 0;
  let creditCount = 0;
  const rows = scopedStudents.map((st, idx) => {
    const acc = financeAccounts.find((a) => a.studentId === st.id);
    const sum = acc
      ? calcAccountSummary(acc.entries)
      : { debit: 0, paid: 0, waivers: 0, absBal: 0, dir: 'zero' as const };
    if (sum.dir === 'alayh') debtCount += 1;
    if (sum.dir === 'lahu') creditCount += 1;
    const sym = acc ? CURRENCY_SYMBOLS[acc.currency] : 'ر.ي';
    const dirLabel = sum.dir === 'alayh' ? 'عليه' : sum.dir === 'lahu' ? 'له' : 'خالص';
    return [
      idx + 1,
      st.name,
      st.grade,
      sum.debit,
      sum.paid,
      sum.waivers,
      sum.absBal,
      dirLabel,
      sym,
    ];
  });
  return {
    headers: ['م', 'اسم الطالب', 'الشعبة', 'الاستحقاق', 'المدفوع', 'الإعفاءات', 'الرصيد', 'الحالة (له/عليه)', 'العملة'],
    rows,
    summaryPairs: [
      { label: 'إجمالي الحسابات', value: String(scopedStudents.length), tone: 'info' },
      { label: 'عليهم ذمم', value: String(debtCount), tone: 'danger' },
      { label: 'لهم رصيد', value: String(creditCount), tone: 'success' },
    ],
    emptyMessage: 'لا توجد حسابات مالية مطابقة لنطاق التصفية.',
  };
}

export function buildOpsReportDataset(
  tplId: string,
  params: {
    scopedStudents: StudentRecord[];
    attendance: AttendanceRecordMap;
    datedAttendance: Record<string, Record<string, AttendanceCode>>;
    selectedAttendanceDate: string;
    holidayDays: Set<number>;
    textbookSubjects: TextbookSubject[];
    textbookCustody: TextbookCustodyMap;
    getStudentTextbookFines: (studentId: string) => number;
    archiveDocs: ArchiveDocsMap;
  }
): ReportDataset {
  const {
    scopedStudents,
    attendance,
    datedAttendance,
    selectedAttendanceDate,
    holidayDays,
    textbookSubjects,
    textbookCustody,
    getStudentTextbookFines,
    archiveDocs,
  } = params;

  if (tplId === 'o2') {
    // كشف عُهد الكتب المدرسية
    let totalFines = 0;
    const rows = scopedStudents.map((st, idx) => {
      const cust = textbookCustody[st.id] || {};
      let delivered = 0;
      let returned = 0;
      let damagedOrBackorder = 0;
      for (const sub of textbookSubjects) {
        const status = cust[sub.key];
        if (!status || status === 'none') continue;
        if (status === 'new' || status === 'used') delivered += 1;
        else if (status === 'returned') returned += 1;
        else if (status === 'damaged' || status === 'backorder') damagedOrBackorder += 1;
      }
      const fine = getStudentTextbookFines(st.id);
      totalFines += fine;
      return [
        idx + 1,
        st.name,
        st.grade,
        delivered,
        returned,
        damagedOrBackorder,
        fine,
      ];
    });
    return {
      headers: ['م', 'اسم الطالب', 'الشعبة', 'مُسلّم', 'مُسترجع', 'تالف / ناقص', 'غرامة الكتب (ر.ي)'],
      rows,
      summaryPairs: [
        { label: 'عدد الكتب المقررة', value: String(textbookSubjects.length), tone: 'info' },
        { label: 'إجمالي غرامات الكتب', value: `${totalFines.toLocaleString()} ر.ي`, tone: totalFines > 0 ? 'danger' : 'success' },
      ],
      emptyMessage: 'لا توجد بيانات عُهد كتب ضمن التصفية الحالية.',
    };
  }

  if (tplId === 'o3') {
    // كشف نواقص الأرشيف والملفات
    let incompleteCount = 0;
    const rows = scopedStudents.map((st, idx) => {
      const docs = archiveDocs[st.id] || {};
      const arch = calcArchiveCompleteness(st, docs);
      const missingLabels = ARCHIVE_DOC_KEYS.filter((d) => {
        const rec = docs[d.key];
        return !rec || rec.st === 'missing';
      })
        .slice(0, 6)
        .map((d) => d.label);
      if (arch.pct < 100) incompleteCount += 1;
      return [
        idx + 1,
        st.name,
        st.grade,
        `${arch.pct}%`,
        missingLabels.length ? missingLabels.join('، ') : 'ملف مكتمل',
        st.archiveOverdue ? 'متأخر' : 'ضمن المهلة',
      ];
    });
    return {
      headers: ['م', 'اسم الطالب', 'الشعبة', 'نسبة الاكتمال', 'الوثائق الناقصة', 'حالة المهلة'],
      rows,
      summaryPairs: [
        { label: 'إجمالي الملفات', value: String(scopedStudents.length), tone: 'info' },
        { label: 'ملفات بها نواقص', value: String(incompleteCount), tone: incompleteCount > 0 ? 'warning' : 'success' },
      ],
      emptyMessage: 'لا توجد ملفات طلاب مطابقة لنطاق التصفية.',
    };
  }

  if (tplId === 'o4') {
    // كشف الشهادات السابقة (ش1–ش11)
    const certKeys = ARCHIVE_DOC_KEYS.filter((d) => d.key.startsWith('sh'));
    const headers = ['م', 'اسم الطالب', 'الشعبة', ...certKeys.map((c) => c.key.toUpperCase().replace('SH', 'ش'))];
    const rows = scopedStudents.map((st, idx) => {
      const docs = archiveDocs[st.id] || {};
      return [
        idx + 1,
        st.name,
        st.grade,
        ...certKeys.map((c) => {
          const stVal = docs[c.key]?.st;
          if (!stVal) return '—';
          if (stVal === 'ok') return '✓';
          if (stVal === 'missing') return '✗';
          if (stVal === 'partial') return 'جزئي';
          return 'مُعار';
        }),
      ];
    });
    return {
      headers,
      rows,
      summaryPairs: [{ label: 'إجمالي الطلاب', value: String(scopedStudents.length), tone: 'info' }],
      emptyMessage: 'لا توجد سجلات شهادات سابقة مطابقة للتصفية.',
    };
  }

  // o1 — كشف الغياب الشهري المعتمد
  let alertCount = 0;
  const rows = scopedStudents.map((st, idx) => {
    const merged = collectMergedAttendanceForMonth(
      st.id,
      attendance[st.id]?.records,
      datedAttendance,
      selectedAttendanceDate
    );
    const att = calcAttendanceStats(st, merged, undefined, undefined, holidayDays);
    if (att.maxConsecA >= 3) alertCount += 1;
    return [
      idx + 1,
      st.name,
      st.grade,
      att.P,
      att.A,
      att.E,
      att.L,
      `${att.pct}%`,
      att.maxConsecA >= 3 ? `إنذار (${att.maxConsecA} أيام متواصلة)` : 'منتظم',
    ];
  });
  return {
    headers: ['م', 'اسم الطالب', 'الشعبة', 'حضور', 'غياب', 'عذر', 'تأخر', 'النسبة', 'حالة الانضباط'],
    rows,
    summaryPairs: [
      { label: 'إجمالي الطلاب', value: String(scopedStudents.length), tone: 'info' },
      { label: 'حالات إنذار غياب (≥3 أيام)', value: String(alertCount), tone: alertCount > 0 ? 'danger' : 'success' },
    ],
    emptyMessage: 'لا توجد سجلات حضور مطابقة للتصفية الحالية.',
  };
}

export function buildStatsReportDataset(
  tplId: string,
  scopedStudents: StudentRecord[]
): ReportDataset {
  if (tplId === 's1') {
    // الإحصائية الختامية موزعة حسب الصف / الشعبة (تحترم الفلاتر!)
    const byGrade = new Map<string, { boys: number; girls: number; active: number; isolated: number }>();
    for (const st of scopedStudents) {
      const entry = byGrade.get(st.grade) || { boys: 0, girls: 0, active: 0, isolated: 0 };
      if (st.gender === 'ذكر') entry.boys += 1;
      else entry.girls += 1;
      if (st.status === 'منقول' || st.status === 'مستبعد') entry.isolated += 1;
      else entry.active += 1;
      byGrade.set(st.grade, entry);
    }
    const rows = Array.from(byGrade.entries()).map(([grade, v], idx) => [
      idx + 1,
      grade,
      v.boys,
      v.girls,
      v.active,
      v.isolated,
      v.boys + v.girls,
    ]);
    return {
      headers: ['م', 'الصف / الشعبة', 'ذكور', 'إناث', 'نشطون', 'منقول / مستبعد', 'الإجمالي'],
      rows,
      summaryPairs: [
        { label: 'عدد الشعب الظاهرة', value: String(byGrade.size), tone: 'info' },
        { label: 'إجمالي الطلاب ضمن التصفية', value: String(scopedStudents.length), tone: 'success' },
      ],
      emptyMessage: 'لا توجد بيانات إحصائية ضمن التصفية الحالية.',
    };
  }

  // s2 — إحصائية القيد والنوع (ذكور / إناث) حسب حالة القيد
  const total = scopedStudents.length;
  const statusMap = new Map<string, { boys: number; girls: number }>();
  for (const st of scopedStudents) {
    const entry = statusMap.get(st.status) || { boys: 0, girls: 0 };
    if (st.gender === 'ذكر') entry.boys += 1;
    else entry.girls += 1;
    statusMap.set(st.status, entry);
  }
  const boysTotal = scopedStudents.filter((s) => s.gender === 'ذكر').length;
  const girlsTotal = scopedStudents.filter((s) => s.gender === 'أنثى').length;
  const rows = Array.from(statusMap.entries()).map(([status, v], idx) => {
    const rowSum = v.boys + v.girls;
    const pct = total > 0 ? Math.round((rowSum / total) * 100) : 0;
    return [idx + 1, status, v.boys, v.girls, rowSum, `${pct}%`];
  });
  return {
    headers: ['م', 'حالة القيد', 'ذكور', 'إناث', 'الإجمالي', 'النسبة %'],
    rows,
    summaryPairs: [
      { label: 'إجمالي الذكور', value: String(boysTotal), tone: 'info' },
      { label: 'إجمالي الإناث', value: String(girlsTotal), tone: 'info' },
      { label: 'الإجمالي الكلي', value: String(total), tone: 'success' },
    ],
    emptyMessage: 'لا توجد بيانات قيد ضمن التصفية الحالية.',
  };
}
