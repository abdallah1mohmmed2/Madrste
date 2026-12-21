import { escapeHtml } from './logic';
import type {
  BusRouteRecord,
  BusStudentAssignment,
  CurrencyCode,
  StudentFinanceAccount,
  StudentRecord,
} from './types';

export const TRIP_MODE_LABELS: Record<BusStudentAssignment['tripMode'], string> = {
  both: 'ذهاب وعودة',
  morning: 'ذهاب فقط',
  afternoon: 'عودة فقط',
};

export function getEffectiveBusFee(route: BusRouteRecord, assignment: BusStudentAssignment): number {
  if (typeof assignment.monthlyFeeOverride === 'number' && assignment.monthlyFeeOverride >= 0) {
    return Math.round(assignment.monthlyFeeOverride);
  }
  const base = Math.max(0, Number(route.monthlyFee) || 0);
  if (assignment.tripMode === 'morning' || assignment.tripMode === 'afternoon') {
    return Math.round(base * 0.6);
  }
  return Math.round(base);
}

export function getRouteOccupancy(route: BusRouteRecord): {
  activeCount: number;
  capacity: number;
  remaining: number;
  isFull: boolean;
  projectedMonthlyRevenue: number;
} {
  const active = route.assignments.filter((a) => a.active);
  const cap = Math.max(1, Number(route.capacity) || 1);
  const projectedMonthlyRevenue = active.reduce((sum, a) => sum + getEffectiveBusFee(route, a), 0);
  return {
    activeCount: active.length,
    capacity: cap,
    remaining: Math.max(0, cap - active.length),
    isFull: active.length >= cap,
    projectedMonthlyRevenue,
  };
}

export function findStudentBusRoute(
  routes: BusRouteRecord[],
  studentId: string
): { route: BusRouteRecord; assignment: BusStudentAssignment } | null {
  for (const route of routes) {
    if (!route.active) continue;
    const found = route.assignments.find((a) => a.studentId === studentId && a.active);
    if (found) return { route, assignment: found };
  }
  return null;
}

export interface BusBillingPreviewItem {
  studentId: string;
  studentName: string;
  routeId: string;
  busCode: string;
  routeName: string;
  tripMode: BusStudentAssignment['tripMode'];
  amount: number;
  alreadyBilled: boolean;
}

export function buildBusMonthlyBillingPreview(params: {
  routes: BusRouteRecord[];
  students: StudentRecord[];
  financeAccounts: StudentFinanceAccount[];
  period: string; // YYYY-MM
}): {
  items: BusBillingPreviewItem[];
  toBillCount: number;
  skippedCount: number;
  totalAmount: number;
} {
  const { routes, students, financeAccounts, period } = params;
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const billedTagPrefix = `transport:${period}`;
  const accMap = new Map(financeAccounts.map((a) => [a.studentId, a]));

  const items: BusBillingPreviewItem[] = [];
  for (const route of routes) {
    if (!route.active) continue;
    for (const a of route.assignments) {
      if (!a.active) continue;
      const st = studentMap.get(a.studentId);
      if (!st || st.status === 'مستبعد' || st.status === 'متخرج' || st.status === 'منقول') continue;
      const acc = accMap.get(st.id);
      const alreadyBilled = Boolean(
        acc?.entries.some(
          (e) =>
            !e.voided &&
            e.type === 'fee' &&
            (e.billingBatchId === billedTagPrefix ||
              (e.billingPeriod === period && e.desc.includes('رسوم النقل المدرسي')))
        )
      );
      items.push({
        studentId: st.id,
        studentName: st.name,
        routeId: route.id,
        busCode: route.busCode,
        routeName: route.routeName,
        tripMode: a.tripMode,
        amount: getEffectiveBusFee(route, a),
        alreadyBilled,
      });
    }
  }

  const billable = items.filter((i) => !i.alreadyBilled && i.amount > 0);
  return {
    items,
    toBillCount: billable.length,
    skippedCount: items.length - billable.length,
    totalAmount: billable.reduce((s, i) => s + i.amount, 0),
  };
}

export function renderBusManifestPrintHtml(params: {
  schoolName: string;
  route: BusRouteRecord;
  students: StudentRecord[];
  currency: CurrencyCode;
}): string {
  const { schoolName, route, students, currency } = params;
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const active = route.assignments.filter((a) => a.active);
  const rowsHtml = active.length
    ? active
        .map((a, i) => {
          const st = studentMap.get(a.studentId);
          return `
        <tr>
          <td style="border:1px solid #0f172a;padding:5px 7px;text-align:center;">${i + 1}</td>
          <td style="border:1px solid #0f172a;padding:5px 7px;font-weight:700;">${escapeHtml(st?.name || a.studentId)}</td>
          <td style="border:1px solid #0f172a;padding:5px 7px;text-align:center;">${escapeHtml(st?.grade || '—')}</td>
          <td style="border:1px solid #0f172a;padding:5px 7px;">${escapeHtml(a.stopName || '—')}</td>
          <td style="border:1px solid #0f172a;padding:5px 7px;text-align:center;">${escapeHtml(TRIP_MODE_LABELS[a.tripMode])}</td>
          <td style="border:1px solid #0f172a;padding:5px 7px;text-align:center;">${escapeHtml(st?.guardianPhone || '—')}</td>
          <td style="border:1px solid #0f172a;padding:5px 7px;text-align:center;">${getEffectiveBusFee(route, a).toLocaleString('en-US')} ${escapeHtml(currency)}</td>
        </tr>`;
        })
        .join('')
    : `<tr><td colspan="7" style="border:1px solid #0f172a;padding:12px;text-align:center;">لا يوجد طلاب مسجلون في هذا المسار حالياً</td></tr>`;

  return `
    <div dir="rtl" style="font-family:'Cairo','Tajawal',Tahoma,sans-serif;border:2px double #0f172a;padding:18px;color:#0f172a;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1.5px solid #0f172a;padding-bottom:8px;margin-bottom:12px;">
        <div>
          <div style="font-size:15px;font-weight:800;">${escapeHtml(schoolName)} — كشف ركاب الحافلة الرسمي</div>
          <div style="font-size:12px;">خط السير: <strong>${escapeHtml(route.busCode)} — ${escapeHtml(route.routeName)}</strong> · رقم اللوحة: ${escapeHtml(route.plateNumber || '—')}</div>
        </div>
        <div style="text-align:left;font-size:11.5px;">
          <div>السائق: <strong>${escapeHtml(route.driverName)}</strong> (${escapeHtml(route.driverPhone || '—')})</div>
          <div>المشرف/ة: ${escapeHtml(route.supervisorName || '—')} · الأوقات: ${escapeHtml(route.morningTime)} / ${escapeHtml(route.afternoonTime)}</div>
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="border:1px solid #0f172a;padding:6px;">م</th>
            <th style="border:1px solid #0f172a;padding:6px;text-align:right;">اسم الطالب/ة</th>
            <th style="border:1px solid #0f172a;padding:6px;">الصف</th>
            <th style="border:1px solid #0f172a;padding:6px;text-align:right;">نقطة التجمع</th>
            <th style="border:1px solid #0f172a;padding:6px;">نوع الرحلة</th>
            <th style="border:1px solid #0f172a;padding:6px;">هاتف ولي الأمر</th>
            <th style="border:1px solid #0f172a;padding:6px;">الرسوم/شهر</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div style="display:flex;justify-content:space-between;margin-top:16px;font-size:12px;font-weight:700;">
        <div>إجمالي الركاب: ${active.length} / ${route.capacity}</div>
        <div>توقيع السائق: ........................</div>
        <div>توقيع مسؤول الحركة: ........................</div>
      </div>
    </div>
  `;
}
