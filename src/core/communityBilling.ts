import { EXEMPTION_CATEGORY_LABELS, normalizeArabic } from './logic';
import type {
  CommunityBillingConfig,
  CommunityExemptionCategoryKey,
  CommunityExemptionRule,
  CurrencyCode,
  FinanceEntry,
  GradeClassRecord,
  StudentFinanceAccount,
  StudentRecord,
} from './types';

export const COMMUNITY_EXEMPTION_KEYS: CommunityExemptionCategoryKey[] = [
  'martyr_child',
  'orphan',
  'teacher_child',
  'social_case',
];

export const ACTIVE_BILLABLE_STATUSES = new Set<StudentRecord['status']>([
  'مستجد',
  'معيد',
  'وافد',
]);

export function createDefaultCommunityBillingConfig(): CommunityBillingConfig {
  return {
    currency: 'YER',
    defaultMonthlyAmount: 2000,
    classFees: {},
    gradeFees: {},
    siblingDiscount: {
      enabled: true,
      minSiblings: 2,
      applyTo: 'from_nth',
      startFromRank: 2,
      mode: 'percent',
      value: 20,
    },
    exemptionRules: {
      martyr_child: { enabled: true, discountPct: 100, includedClassesOnly: [], excludedClasses: [] },
      orphan: { enabled: true, discountPct: 100, includedClassesOnly: [], excludedClasses: [] },
      teacher_child: { enabled: true, discountPct: 50, includedClassesOnly: [], excludedClasses: [] },
      social_case: { enabled: true, discountPct: 50, includedClassesOnly: [], excludedClasses: [] },
    },
    studentOverrides: {},
    autoBillEnabled: false,
    billingDay: 1,
    installmentsCount: 1,
    defaultLabel: 'المساهمة المجتمعية الشهرية',
    lastAutoBilledPeriod: null,
    billedHistory: [],
  };
}

export function mergeCommunityBillingConfig(
  raw: Partial<CommunityBillingConfig> | null | undefined
): CommunityBillingConfig {
  const def = createDefaultCommunityBillingConfig();
  if (!raw || typeof raw !== 'object') return def;

  const mergeExRule = (key: CommunityExemptionCategoryKey): CommunityExemptionRule => {
    const incoming = raw.exemptionRules?.[key];
    return {
      enabled: typeof incoming?.enabled === 'boolean' ? incoming.enabled : def.exemptionRules[key].enabled,
      discountPct: clampPct(incoming?.discountPct ?? def.exemptionRules[key].discountPct),
      includedClassesOnly: Array.isArray(incoming?.includedClassesOnly)
        ? incoming.includedClassesOnly.filter((c) => typeof c === 'string' && c.trim().length > 0)
        : [],
      excludedClasses: Array.isArray(incoming?.excludedClasses)
        ? incoming.excludedClasses.filter((c) => typeof c === 'string' && c.trim().length > 0)
        : [],
    };
  };

  return {
    currency:
      raw.currency === 'YER' || raw.currency === 'SAR' || raw.currency === 'USD'
        ? raw.currency
        : def.currency,
    defaultMonthlyAmount: Math.max(0, Math.round(Number(raw.defaultMonthlyAmount ?? def.defaultMonthlyAmount) || 0)),
    classFees: sanitizeFeeMap(raw.classFees),
    gradeFees: sanitizeFeeMap(raw.gradeFees),
    siblingDiscount: {
      enabled:
        typeof raw.siblingDiscount?.enabled === 'boolean'
          ? raw.siblingDiscount.enabled
          : def.siblingDiscount.enabled,
      minSiblings: Math.max(2, Math.min(20, Math.round(Number(raw.siblingDiscount?.minSiblings ?? def.siblingDiscount.minSiblings) || 2))),
      applyTo: raw.siblingDiscount?.applyTo === 'all' ? 'all' : 'from_nth',
      startFromRank: Math.max(1, Math.min(20, Math.round(Number(raw.siblingDiscount?.startFromRank ?? def.siblingDiscount.startFromRank) || 2))),
      mode: raw.siblingDiscount?.mode === 'fixed' ? 'fixed' : 'percent',
      value: Math.max(0, Number(raw.siblingDiscount?.value ?? def.siblingDiscount.value) || 0),
    },
    exemptionRules: {
      martyr_child: mergeExRule('martyr_child'),
      orphan: mergeExRule('orphan'),
      teacher_child: mergeExRule('teacher_child'),
      social_case: mergeExRule('social_case'),
    },
    studentOverrides:
      raw.studentOverrides && typeof raw.studentOverrides === 'object'
        ? { ...raw.studentOverrides }
        : {},
    autoBillEnabled: Boolean(raw.autoBillEnabled),
    billingDay: Math.max(1, Math.min(28, Math.round(Number(raw.billingDay ?? def.billingDay) || 1))),
    installmentsCount: raw.installmentsCount === 2 ? 2 : 1,
    defaultLabel:
      typeof raw.defaultLabel === 'string' && raw.defaultLabel.trim()
        ? raw.defaultLabel.trim().slice(0, 120)
        : def.defaultLabel,
    lastAutoBilledPeriod:
      typeof raw.lastAutoBilledPeriod === 'string' && /^\d{4}-\d{2}$/.test(raw.lastAutoBilledPeriod)
        ? raw.lastAutoBilledPeriod
        : null,
    billedHistory: Array.isArray(raw.billedHistory) ? raw.billedHistory.slice(0, 100) : [],
  };
}

function sanitizeFeeMap(input: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const num = Number(v);
    if (k && Number.isFinite(num) && num >= 0) {
      out[k] = Math.round(num);
    }
  }
  return out;
}

function clampPct(n: number): number {
  const val = Number(n);
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val * 100) / 100));
}

export function isBillableStudent(student: StudentRecord): boolean {
  return ACTIVE_BILLABLE_STATUSES.has(student.status);
}

/**
 * Deterministic family key for sibling detection.
 * Prefers normalized guardian phone (last 9 digits when >= 9 digits so 077... matches 96777... and 77...),
 * otherwise falls back to normalized Arabic guardian name.
 */
export function normalizeFamilyKey(student: Pick<StudentRecord, 'guardianPhone' | 'guardianName'>): string {
  const digits = String(student.guardianPhone || '').replace(/\D+/g, '');
  if (digits.length >= 7) {
    const core = digits.length >= 9 ? digits.slice(-9) : digits;
    return `ph:${core}`;
  }
  const name = normalizeArabic(String(student.guardianName || ''));
  if (name.length >= 3) {
    return `nm:${name}`;
  }
  return '';
}

export function buildFamilyGroups(students: StudentRecord[]): Map<string, StudentRecord[]> {
  const groups = new Map<string, StudentRecord[]>();
  for (const st of students) {
    if (!isBillableStudent(st)) continue;
    const key = normalizeFamilyKey(st);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(st);
    else groups.set(key, [st]);
  }
  // Deterministic sibling ordering: earlier enrollment first, then student ID
  for (const list of groups.values()) {
    list.sort((a, b) => {
      const da = a.enrolledDate || '';
      const db = b.enrolledDate || '';
      if (da !== db) return da.localeCompare(db);
      return a.id.localeCompare(b.id);
    });
  }
  return groups;
}

export function resolveBaseMonthlyFee(
  student: Pick<StudentRecord, 'grade'>,
  classes: GradeClassRecord[],
  config: CommunityBillingConfig
): { amount: number; source: 'class' | 'grade' | 'default' } {
  if (Object.prototype.hasOwnProperty.call(config.classFees, student.grade)) {
    const v = config.classFees[student.grade];
    if (Number.isFinite(v) && v >= 0) {
      return { amount: Math.round(v), source: 'class' };
    }
  }
  const cls = classes.find((c) => c.code === student.grade);
  if (cls) {
    const gk = String(cls.gradeNum);
    if (Object.prototype.hasOwnProperty.call(config.gradeFees, gk)) {
      const gv = config.gradeFees[gk];
      if (Number.isFinite(gv) && gv >= 0) {
        return { amount: Math.round(gv), source: 'grade' };
      }
    }
  }
  return { amount: Math.max(0, Math.round(config.defaultMonthlyAmount)), source: 'default' };
}

export function isStudentAlreadyBilledForPeriod(
  account: StudentFinanceAccount | undefined,
  period: string
): boolean {
  if (!account || !period) return false;
  return account.entries.some(
    (e) => !e.voided && e.type === 'fee' && e.billingPeriod === period
  );
}

export function isRuleApplicableToClass(rule: CommunityExemptionRule, classCode: string): boolean {
  if (!rule.enabled || rule.discountPct <= 0) return false;
  if (rule.includedClassesOnly && rule.includedClassesOnly.length > 0) {
    if (!rule.includedClassesOnly.includes(classCode)) return false;
  }
  if (rule.excludedClasses && rule.excludedClasses.length > 0) {
    if (rule.excludedClasses.includes(classCode)) return false;
  }
  return true;
}

export interface StudentMonthlyBillRow {
  studentId: string;
  studentName: string;
  grade: string;
  guardianName: string;
  guardianPhone: string;
  exemptionCategory: NonNullable<StudentRecord['exemptionCategory']>;
  baseAmount: number;
  baseSource: 'class' | 'grade' | 'default';
  siblingCount: number;
  siblingRank: number;
  categoryExemptionAmount: number;
  siblingDiscountAmount: number;
  overrideDiscountAmount: number;
  /** Positive fee amount posted to ledger (equals baseAmount, or custom_amount when override increases fee) */
  feeAmount: number;
  totalDiscount: number;
  netDue: number;
  alreadyBilled: boolean;
  isFullyExempt: boolean;
  hasOverride: boolean;
  reasons: string[];
}

export function calculateStudentMonthlyBill(params: {
  student: StudentRecord;
  classes: GradeClassRecord[];
  account: StudentFinanceAccount | undefined;
  familyMembers: StudentRecord[];
  config: CommunityBillingConfig;
  period: string;
}): StudentMonthlyBillRow {
  const { student, classes, account, familyMembers, config, period } = params;
  const base = resolveBaseMonthlyFee(student, classes, config);
  const alreadyBilled = isStudentAlreadyBilledForPeriod(account, period);
  const siblingCount = Math.max(1, familyMembers.length);
  const rankIdx = familyMembers.findIndex((x) => x.id === student.id);
  const siblingRank = rankIdx >= 0 ? rankIdx + 1 : 1;
  const exCat = student.exemptionCategory || 'none';

  const overrideRaw = config.studentOverrides[student.id];
  const override =
    overrideRaw && (!overrideRaw.classScope || overrideRaw.classScope === student.grade)
      ? overrideRaw
      : undefined;

  let feeAmount = base.amount;
  let categoryExemptionAmount = 0;
  let siblingDiscountAmount = 0;
  let overrideDiscountAmount = 0;
  const reasons: string[] = [];

  if (override?.mode === 'exempt_full') {
    overrideDiscountAmount = feeAmount;
    reasons.push(override.reason?.trim() ? `إعفاء خاص: ${override.reason.trim()}` : 'إعفاء خاص كامل');
  } else if (override?.mode === 'custom_amount') {
    const target = Math.max(0, Math.round(override.value));
    if (target < feeAmount) {
      overrideDiscountAmount = feeAmount - target;
      reasons.push(override.reason?.trim() ? `مبلغ مخصص: ${override.reason.trim()}` : `مبلغ مخصص (${target.toLocaleString()})`);
    } else if (target > feeAmount) {
      feeAmount = target;
      reasons.push(override.reason?.trim() ? `مبلغ مخصص: ${override.reason.trim()}` : `مبلغ مخصص (${target.toLocaleString()})`);
    } else {
      reasons.push(override.reason?.trim() ? `مبلغ مخصص: ${override.reason.trim()}` : 'مبلغ مخصص');
    }
  } else {
    let remaining = feeAmount;

    // 1. Category exemption rule (class-aware)
    if (exCat !== 'none') {
      const rule = config.exemptionRules[exCat];
      if (rule && isRuleApplicableToClass(rule, student.grade)) {
        categoryExemptionAmount = Math.min(remaining, Math.round((feeAmount * rule.discountPct) / 100));
        remaining -= categoryExemptionAmount;
        if (categoryExemptionAmount > 0) {
          reasons.push(`إعفاء ${EXEMPTION_CATEGORY_LABELS[exCat]} (${rule.discountPct}%)`);
        }
      }
    }

    // 2. Sibling discount rule (when family meets minSiblings and rank qualifies)
    const sib = config.siblingDiscount;
    if (sib.enabled && remaining > 0 && siblingCount >= sib.minSiblings) {
      const qualifiesRank = sib.applyTo === 'all' || siblingRank >= sib.startFromRank;
      if (qualifiesRank && sib.value > 0) {
        const rawDisc =
          sib.mode === 'percent'
            ? Math.round((remaining * clampPct(sib.value)) / 100)
            : Math.round(sib.value);
        siblingDiscountAmount = Math.min(remaining, Math.max(0, rawDisc));
        remaining -= siblingDiscountAmount;
        if (siblingDiscountAmount > 0) {
          const modeLabel = sib.mode === 'percent' ? `${clampPct(sib.value)}%` : sib.value.toLocaleString();
          reasons.push(`خصم إخوة #${siblingRank}/${siblingCount} (${modeLabel})`);
        }
      }
    }

    // 3. Individual student override (percent / fixed discount)
    if (override && remaining > 0) {
      if (override.mode === 'discount_percent') {
        const pct = clampPct(override.value);
        overrideDiscountAmount = Math.min(remaining, Math.round((remaining * pct) / 100));
        if (overrideDiscountAmount > 0) {
          reasons.push(override.reason?.trim() ? `تخفيض خاص ${pct}%: ${override.reason.trim()}` : `تخفيض خاص (${pct}%)`);
        }
      } else if (override.mode === 'discount_fixed') {
        overrideDiscountAmount = Math.min(remaining, Math.max(0, Math.round(override.value)));
        if (overrideDiscountAmount > 0) {
          reasons.push(override.reason?.trim() ? `تخفيض خاص: ${override.reason.trim()}` : 'تخفيض خاص ثابت');
        }
      }
    }
  }

  const totalDiscount = categoryExemptionAmount + siblingDiscountAmount + overrideDiscountAmount;
  const netDue = Math.max(0, feeAmount - totalDiscount);

  return {
    studentId: student.id,
    studentName: student.name,
    grade: student.grade,
    guardianName: student.guardianName,
    guardianPhone: student.guardianPhone,
    exemptionCategory: exCat,
    baseAmount: base.amount,
    baseSource: base.source,
    siblingCount,
    siblingRank,
    categoryExemptionAmount,
    siblingDiscountAmount,
    overrideDiscountAmount,
    feeAmount,
    totalDiscount,
    netDue,
    alreadyBilled,
    isFullyExempt: netDue === 0 && feeAmount > 0,
    hasOverride: Boolean(override),
    reasons,
  };
}

export interface BatchBillingPreview {
  period: string;
  rows: StudentMonthlyBillRow[];
  totalStudents: number;
  eligibleCount: number;
  alreadyBilledCount: number;
  exemptCount: number;
  discountedCount: number;
  grossTotal: number;
  discountTotal: number;
  netTotal: number;
}

export function previewBatchCommunityBilling(params: {
  students: StudentRecord[];
  classes: GradeClassRecord[];
  financeAccounts: StudentFinanceAccount[];
  config: CommunityBillingConfig;
  period: string;
  /** Empty or 'all' means all active billable students */
  classCodes?: string[];
}): BatchBillingPreview {
  const { students, classes, financeAccounts, config, period, classCodes } = params;
  const familyGroups = buildFamilyGroups(students);
  const classSet = classCodes && classCodes.length > 0 ? new Set(classCodes) : null;
  const accountsByStudent = new Map<string, StudentFinanceAccount>();
  for (const a of financeAccounts) {
    if (a.currency === config.currency) {
      accountsByStudent.set(a.studentId, a);
    }
  }

  const targets = students
    .filter((st) => isBillableStudent(st))
    .filter((st) => (!classSet ? true : classSet.has(st.grade)))
    .sort((a, b) => {
      if (a.grade !== b.grade) return a.grade.localeCompare(b.grade, 'ar');
      return a.name.localeCompare(b.name, 'ar');
    });

  const rows: StudentMonthlyBillRow[] = targets.map((student) => {
    const fKey = normalizeFamilyKey(student);
    const familyMembers = fKey ? familyGroups.get(fKey) || [student] : [student];
    return calculateStudentMonthlyBill({
      student,
      classes,
      account: accountsByStudent.get(student.id),
      familyMembers,
      config,
      period,
    });
  });

  let eligibleCount = 0;
  let alreadyBilledCount = 0;
  let exemptCount = 0;
  let discountedCount = 0;
  let grossTotal = 0;
  let discountTotal = 0;
  let netTotal = 0;

  for (const r of rows) {
    if (r.alreadyBilled) {
      alreadyBilledCount++;
      continue;
    }
    eligibleCount++;
    grossTotal += r.feeAmount;
    discountTotal += r.totalDiscount;
    netTotal += r.netDue;
    if (r.isFullyExempt) exemptCount++;
    else if (r.totalDiscount > 0) discountedCount++;
  }

  return {
    period,
    rows,
    totalStudents: rows.length,
    eligibleCount,
    alreadyBilledCount,
    exemptCount,
    discountedCount,
    grossTotal,
    discountTotal,
    netTotal,
  };
}

export function buildMonthlyBillingEntries(params: {
  row: StudentMonthlyBillRow;
  period: string;
  billDate: string;
  batchId: string;
  label: string;
  installmentsCount: 1 | 2;
  idSeed?: string;
}): FinanceEntry[] {
  const { row, period, billDate, batchId, label, installmentsCount } = params;
  const seed = params.idSeed || `${Date.now()}-${row.studentId}`;
  const entries: FinanceEntry[] = [];

  if (row.feeAmount > 0) {
    if (installmentsCount === 2 && row.feeAmount >= 2) {
      const part1 = Math.ceil(row.feeAmount / 2);
      const part2 = row.feeAmount - part1;
      entries.push({
        id: `MCF1-${seed}`,
        date: billDate,
        desc: `${label} (${period} · قسط 1/2)`,
        debit: part1,
        credit: 0,
        type: 'fee',
        voided: false,
        billingPeriod: period,
        billingBatchId: batchId,
        billingKind: 'base',
      });
      entries.push({
        id: `MCF2-${seed}`,
        date: billDate,
        desc: `${label} (${period} · قسط 2/2)`,
        debit: part2,
        credit: 0,
        type: 'fee',
        voided: false,
        billingPeriod: period,
        billingBatchId: batchId,
        billingKind: 'base',
      });
    } else {
      entries.push({
        id: `MCF-${seed}`,
        date: billDate,
        desc: `${label} (${period})`,
        debit: row.feeAmount,
        credit: 0,
        type: 'fee',
        voided: false,
        billingPeriod: period,
        billingBatchId: batchId,
        billingKind: 'base',
      });
    }
  }

  if (row.categoryExemptionAmount > 0) {
    const catLabel = EXEMPTION_CATEGORY_LABELS[row.exemptionCategory] || 'إعفاء فئة';
    entries.push({
      id: `MCC-${seed}`,
      date: billDate,
      desc: `إعفاء ${catLabel} (${period})`,
      debit: 0,
      credit: row.categoryExemptionAmount,
      type: 'waiver',
      voided: false,
      billingPeriod: period,
      billingBatchId: batchId,
      billingKind: 'category_exemption',
    });
  }

  if (row.siblingDiscountAmount > 0) {
    entries.push({
      id: `MCS-${seed}`,
      date: billDate,
      desc: `خصم إخوة #${row.siblingRank}/${row.siblingCount} (${period})`,
      debit: 0,
      credit: row.siblingDiscountAmount,
      type: 'waiver',
      voided: false,
      billingPeriod: period,
      billingBatchId: batchId,
      billingKind: 'sibling_discount',
    });
  }

  if (row.overrideDiscountAmount > 0) {
    entries.push({
      id: `MCO-${seed}`,
      date: billDate,
      desc: `تخفيض / إعفاء خاص (${period})`,
      debit: 0,
      credit: row.overrideDiscountAmount,
      type: 'waiver',
      voided: false,
      billingPeriod: period,
      billingBatchId: batchId,
      billingKind: 'student_override',
    });
  }

  return entries;
}

export function shouldRunAutoMonthlyBilling(
  config: CommunityBillingConfig,
  todayIso: string
): { due: boolean; period: string } {
  const period = /^\d{4}-\d{2}/.test(todayIso) ? todayIso.slice(0, 7) : '';
  if (!config.autoBillEnabled || !period) {
    return { due: false, period };
  }
  const day = Number.parseInt(todayIso.slice(8, 10), 10) || 1;
  if (day < config.billingDay) {
    return { due: false, period };
  }
  if (config.lastAutoBilledPeriod === period) {
    return { due: false, period };
  }
  return { due: true, period };
}

export function calcPeriodCollectionSummary(
  financeAccounts: StudentFinanceAccount[],
  period: string,
  currency: CurrencyCode
): {
  billed: number;
  waivers: number;
  netExpected: number;
  billedStudentsCount: number;
  paidInPeriod: number;
  collectionPct: number;
} {
  let billed = 0;
  let waivers = 0;
  let paidInPeriod = 0;
  let billedStudentsCount = 0;

  for (const acc of financeAccounts) {
    if (acc.currency !== currency) continue;
    let studentHasPeriodFee = false;
    for (const e of acc.entries) {
      if (e.voided) continue;
      if (e.billingPeriod === period) {
        if (e.type === 'fee') {
          billed += e.debit;
          studentHasPeriodFee = true;
        } else if (e.type === 'waiver') {
          waivers += e.credit;
        }
      }
      if (e.type === 'payment' && e.date.startsWith(period)) {
        paidInPeriod += e.credit;
      }
    }
    if (studentHasPeriodFee) billedStudentsCount++;
  }

  const netExpected = Math.max(0, billed - waivers);
  const collectionPct = netExpected > 0 ? Math.min(100, Math.round((paidInPeriod / netExpected) * 100)) : 100;

  return { billed, waivers, netExpected, billedStudentsCount, paidInPeriod, collectionPct };
}
