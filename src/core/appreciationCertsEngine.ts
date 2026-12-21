import { escapeHtml } from './logic';
import { isStaffTeacher } from './staffProfileLogic';
import type { AppState } from './store';

export type CertAudience = 'student' | 'teacher';
export type CertOrientation = 'landscape' | 'portrait';
export type CertTextAlign = 'right' | 'center' | 'left';
export type CertPhotoShape = 'circle' | 'rounded' | 'square' | 'portrait';
export type CertBgFit = 'contain' | 'cover' | 'fill';
export type CertUploadPreset = 'full' | 'preprinted';
export type CertBuiltInThemeId =
  | 'classic-gold'
  | 'emerald-heritage'
  | 'academic-royal'
  | 'modern-minimal';

export type CertFieldKey =
  | 'header'
  | 'title'
  | 'subtitle'
  | 'recipientLabel'
  | 'recipientName'
  | 'recipientMeta'
  | 'body'
  | 'date'
  | 'sigRight'
  | 'sigLeft'
  | 'recipientPhoto';

export interface CertFieldLayout {
  key: CertFieldKey;
  label: string;
  xPct: number; // center X % (0..100) from left
  yPct: number; // center Y % (0..100) from top
  widthPct: number; // box width % (6..96)
  fontSizePt: number;
  color: string;
  align: CertTextAlign;
  bold: boolean;
  visible: boolean;
  photoShape?: CertPhotoShape;
  photoBorderWidthPx?: number;
}

export interface CertTextContent {
  headerLine: string;
  title: string;
  subtitle: string;
  recipientLabel: string;
  body: string;
  dateText: string;
  sigRightTitle: string;
  sigRightName: string;
  sigLeftTitle: string;
  sigLeftName: string;
}

export interface CertRecipient {
  id: string;
  audience: CertAudience;
  name: string;
  meta: string;
  gradeOrDept: string;
  sectionOrRole: string;
  metricText: string;
  photoDataUrl?: string;
}

export interface BuiltInCertTemplate {
  id: CertBuiltInThemeId;
  kind: 'builtin';
  name: string;
  subtitle: string;
  orientation: CertOrientation;
  accentColor: string;
  secondaryColor: string;
  paperBg: string;
  defaultColors: Partial<Record<CertFieldKey, string>>;
}

export interface CustomCertTemplate {
  id: string;
  kind: 'custom';
  name: string;
  audienceHint: CertAudience | 'both';
  orientation: CertOrientation;
  imageDataUrl: string;
  printBackground: boolean;
  bgFit?: CertBgFit;
  createdAt: string;
  fields?: Partial<Record<CertFieldKey, Partial<CertFieldLayout>>>;
}

export type AnyCertTemplate = BuiltInCertTemplate | CustomCertTemplate;

export const BUILT_IN_CERT_TEMPLATES: BuiltInCertTemplate[] = [
  {
    id: 'classic-gold',
    kind: 'builtin',
    name: 'إطار كلاسيكي ذهبي',
    subtitle: 'أزرق ملكي مع زخرفة ذهبية',
    orientation: 'landscape',
    accentColor: '#b48a2c',
    secondaryColor: '#163052',
    paperBg: '#fffdf7',
    defaultColors: {
      header: '#475569',
      title: '#163052',
      subtitle: '#9a741d',
      recipientLabel: '#475569',
      recipientName: '#163052',
      recipientMeta: '#334155',
      body: '#1e293b',
      date: '#475569',
      sigRight: '#163052',
      sigLeft: '#163052',
    },
  },
  {
    id: 'emerald-heritage',
    kind: 'builtin',
    name: 'إطار تراثي زمردي',
    subtitle: 'أخضر رسمي مع زوايا هندسية',
    orientation: 'landscape',
    accentColor: '#0f5c4d',
    secondaryColor: '#b48a2c',
    paperBg: '#fcfffd',
    defaultColors: {
      header: '#334155',
      title: '#0f5c4d',
      subtitle: '#9a741d',
      recipientLabel: '#475569',
      recipientName: '#0d4a3e',
      recipientMeta: '#334155',
      body: '#1f2937',
      date: '#475569',
      sigRight: '#0f5c4d',
      sigLeft: '#0f5c4d',
    },
  },
  {
    id: 'academic-royal',
    kind: 'builtin',
    name: 'إطار أكاديمي أزرق',
    subtitle: 'طابع مؤسسي للتفوق والتميز',
    orientation: 'landscape',
    accentColor: '#1d4ed8',
    secondaryColor: '#0f172a',
    paperBg: '#f9fbff',
    defaultColors: {
      header: '#475569',
      title: '#1e3a8a',
      subtitle: '#1d4ed8',
      recipientLabel: '#475569',
      recipientName: '#0f172a',
      recipientMeta: '#334155',
      body: '#1e293b',
      date: '#475569',
      sigRight: '#1e3a8a',
      sigLeft: '#1e3a8a',
    },
  },
  {
    id: 'modern-minimal',
    kind: 'builtin',
    name: 'تصميم عصري هادئ',
    subtitle: 'خطوط نظيفة وبسيطة للطباعة',
    orientation: 'portrait',
    accentColor: '#334155',
    secondaryColor: '#b45309',
    paperBg: '#ffffff',
    defaultColors: {
      header: '#64748b',
      title: '#0f172a',
      subtitle: '#b45309',
      recipientLabel: '#64748b',
      recipientName: '#0f172a',
      recipientMeta: '#475569',
      body: '#1e293b',
      date: '#64748b',
      sigRight: '#0f172a',
      sigLeft: '#0f172a',
    },
  },
];

export const CERT_FIELD_LABELS: Record<CertFieldKey, string> = {
  header: 'الترويسة (المدرسة والوزارة)',
  title: 'عنوان الشهادة',
  subtitle: 'سطر المناسبة',
  recipientLabel: 'عبارة التقديم',
  recipientName: 'الاسم الكامل للمكرَّم',
  recipientMeta: 'الصف / التخصص',
  body: 'نص الشكر والتقدير',
  date: 'تاريخ الإصدار',
  sigRight: 'التوقيع الأيمن',
  sigLeft: 'التوقيع الأيسر',
  recipientPhoto: 'صورة المكرَّم (الطالب / المعلم)',
};

export function isSafeCertImageSrc(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export interface CertSnapResult {
  xPct: number;
  yPct: number;
  snappedX: boolean;
  snappedY: boolean;
}

export function computeSnappedCertCoords(
  rawX: number,
  rawY: number,
  snapEnabled: boolean,
  threshold = 1.6
): CertSnapResult {
  let x = Math.max(4, Math.min(96, rawX));
  let y = Math.max(4, Math.min(96, rawY));
  let snappedX = false;
  let snappedY = false;

  if (snapEnabled) {
    if (Math.abs(x - 50) <= threshold) {
      x = 50;
      snappedX = true;
    }
    if (Math.abs(y - 50) <= threshold) {
      y = 50;
      snappedY = true;
    }
  }

  return {
    xPct: Math.round(x * 2) / 2,
    yPct: Math.round(y * 2) / 2,
    snappedX,
    snappedY,
  };
}

export function applyCertUploadPreset(
  orientation: CertOrientation,
  preset: CertUploadPreset
): Partial<Record<CertFieldKey, Partial<CertFieldLayout>>> {
  const base = createDefaultFieldLayouts(orientation);
  if (preset === 'full') return {};
  const keepVisible = new Set<CertFieldKey>(['recipientName', 'recipientMeta', 'body']);
  const out: Partial<Record<CertFieldKey, Partial<CertFieldLayout>>> = {};
  (Object.keys(base) as CertFieldKey[]).forEach((k) => {
    out[k] = {
      ...base[k],
      visible: keepVisible.has(k),
    };
  });
  return out;
}

export function createDefaultFieldLayouts(
  orientation: CertOrientation,
  defaultColors: Partial<Record<CertFieldKey, string>> = {}
): Record<CertFieldKey, CertFieldLayout> {
  const isPort = orientation === 'portrait';
  const c = (k: CertFieldKey, fallback: string) => defaultColors[k] || fallback;
  return {
    header: {
      key: 'header',
      label: CERT_FIELD_LABELS.header,
      xPct: 50,
      yPct: isPort ? 12 : 14,
      widthPct: 78,
      fontSizePt: isPort ? 10 : 10.5,
      color: c('header', '#475569'),
      align: 'center',
      bold: true,
      visible: true,
    },
    title: {
      key: 'title',
      label: CERT_FIELD_LABELS.title,
      xPct: 50,
      yPct: isPort ? 22 : 26,
      widthPct: 80,
      fontSizePt: isPort ? 26 : 30,
      color: c('title', '#163052'),
      align: 'center',
      bold: true,
      visible: true,
    },
    subtitle: {
      key: 'subtitle',
      label: CERT_FIELD_LABELS.subtitle,
      xPct: 50,
      yPct: isPort ? 28.5 : 34.5,
      widthPct: 76,
      fontSizePt: isPort ? 12.5 : 13.5,
      color: c('subtitle', '#9a741d'),
      align: 'center',
      bold: true,
      visible: true,
    },
    recipientLabel: {
      key: 'recipientLabel',
      label: CERT_FIELD_LABELS.recipientLabel,
      xPct: 50,
      yPct: isPort ? 37 : 43.5,
      widthPct: 72,
      fontSizePt: isPort ? 11.5 : 12,
      color: c('recipientLabel', '#475569'),
      align: 'center',
      bold: false,
      visible: true,
    },
    recipientName: {
      key: 'recipientName',
      label: CERT_FIELD_LABELS.recipientName,
      xPct: 50,
      yPct: isPort ? 44 : 52,
      widthPct: 78,
      fontSizePt: isPort ? 22 : 24,
      color: c('recipientName', '#0f172a'),
      align: 'center',
      bold: true,
      visible: true,
    },
    recipientMeta: {
      key: 'recipientMeta',
      label: CERT_FIELD_LABELS.recipientMeta,
      xPct: 50,
      yPct: isPort ? 49.5 : 59,
      widthPct: 72,
      fontSizePt: isPort ? 11 : 11.5,
      color: c('recipientMeta', '#334155'),
      align: 'center',
      bold: true,
      visible: true,
    },
    body: {
      key: 'body',
      label: CERT_FIELD_LABELS.body,
      xPct: 50,
      yPct: isPort ? 60 : 69,
      widthPct: isPort ? 78 : 74,
      fontSizePt: isPort ? 12.5 : 13,
      color: c('body', '#1e293b'),
      align: 'center',
      bold: false,
      visible: true,
    },
    date: {
      key: 'date',
      label: CERT_FIELD_LABELS.date,
      xPct: 50,
      yPct: isPort ? 71 : 78.5,
      widthPct: 60,
      fontSizePt: isPort ? 10 : 10.5,
      color: c('date', '#475569'),
      align: 'center',
      bold: false,
      visible: true,
    },
    sigRight: {
      key: 'sigRight',
      label: CERT_FIELD_LABELS.sigRight,
      xPct: isPort ? 74 : 76,
      yPct: isPort ? 83 : 86,
      widthPct: 30,
      fontSizePt: isPort ? 10.5 : 11,
      color: c('sigRight', '#163052'),
      align: 'center',
      bold: true,
      visible: true,
    },
    sigLeft: {
      key: 'sigLeft',
      label: CERT_FIELD_LABELS.sigLeft,
      xPct: isPort ? 26 : 24,
      yPct: isPort ? 83 : 86,
      widthPct: 30,
      fontSizePt: isPort ? 10.5 : 11,
      color: c('sigLeft', '#163052'),
      align: 'center',
      bold: true,
      visible: true,
    },
    recipientPhoto: {
      key: 'recipientPhoto',
      label: CERT_FIELD_LABELS.recipientPhoto,
      xPct: isPort ? 18 : 14.5,
      yPct: isPort ? 20 : 27,
      widthPct: isPort ? 15 : 11,
      fontSizePt: 11,
      color: c('title', '#b48a2c'),
      align: 'center',
      bold: true,
      visible: false,
      photoShape: 'rounded',
      photoBorderWidthPx: 3,
    },
  };
}

export function createDefaultCertText(
  audience: CertAudience,
  schoolName = 'مدرسة النور النموذجية الأساسية والثانوية',
  academicYear = '2026 - 2027م',
  headerRight = 'الجمهورية اليمنية · وزارة التربية والتعليم'
): CertTextContent {
  const todayStr = new Date().toLocaleDateString('ar-YE', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  if (audience === 'teacher') {
    return {
      headerLine: `${headerRight} · ${schoolName}`,
      title: 'شهادة شكر وتقدير',
      subtitle: `تقديراً للجهود التربوية والتعليمية خلال العام الدراسي ${academicYear}`,
      recipientLabel: 'تُمنح هذه الشهادة بكل فخر واعتزاز إلى الأستاذ/ـة',
      body: 'تقديراً وعرفاناً لإخلاصه وتميزه في أداء رسالته التربوية، وما بذله من جهد مخلص في خدمة العملية التعليمية والارتقاء بمستوى الطلاب في {المدرسة}، متمنين له دوام التوفيق والسداد.',
      dateText: `حُرّرت في: ${todayStr}`,
      sigRightTitle: 'وكيل المدرسة',
      sigRightName: '................',
      sigLeftTitle: 'مدير المدرسة',
      sigLeftName: '................',
    };
  }
  return {
    headerLine: `${headerRight} · ${schoolName}`,
    title: 'شهادة شكر وتقدير',
    subtitle: `بمناسبة التفوق الدراسي والانضباط السلوكي للعام الدراسي ${academicYear}`,
    recipientLabel: 'تتشرف إدارة المدرسة بمنح هذه الشهادة للطالب/ـة',
    body: 'تقديراً لتفوقه العلمي، واجتهاده المستمر، والتزامه الأخلاقي المشرف خلال العام الدراسي {العام} في {المدرسة}، سائلين الله له دوام التميز والنجاح في مسيرته التعليمية.',
    dateText: `حُرّرت في: ${todayStr}`,
    sigRightTitle: 'رائد الصف / الكنترول',
    sigRightName: '................',
    sigLeftTitle: 'مدير المدرسة',
    sigLeftName: '................',
  };
}

export function buildStudentCertRecipients(
  state: AppState,
  classFilter = 'all'
): CertRecipient[] {
  return state.students
    .filter((st) => st.status !== 'منقول' && st.status !== 'مستبعد')
    .filter((st) => classFilter === 'all' || st.grade === classFilter)
    .map((st) => {
      const cls = state.classes.find((c) => c.code === st.grade);
      const classLabel = cls ? cls.label : st.grade;
      const ctl = state.controlRows.find((r) => r.studentId === st.id);
      const avgText = ctl ? `${ctl.entry1}` : '';
      return {
        id: st.id,
        audience: 'student' as const,
        name: st.name,
        meta: classLabel,
        gradeOrDept: classLabel,
        sectionOrRole: st.seat ? `رقم الجلوس: ${st.seat}` : `الرقم: ${st.id}`,
        metricText: avgText,
      };
    });
}

export function buildStaffCertRecipients(
  state: AppState,
  staffScope: 'teachers' | 'all' = 'teachers'
): CertRecipient[] {
  return state.staff
    .filter((u) => {
      if (staffScope === 'all') return true;
      return isStaffTeacher(u, state.assignments, state.timetable);
    })
    .map((u) => ({
      id: u.id,
      audience: 'teacher' as const,
      name: u.name,
      meta: [u.role, u.specialty].filter(Boolean).join(' · '),
      gradeOrDept: u.specialty || u.role,
      sectionOrRole: u.role,
      metricText: u.id,
    }));
}

export type CertPrintSortMode = 'default' | 'alpha' | 'group';

export interface CertPrintSelectionOptions {
  selectedIds?: string[] | null;
  sortBy?: CertPrintSortMode;
  limitCount?: number | null;
  copiesPerRecipient?: number;
}

export function resolveCertPrintQueue(
  pool: CertRecipient[],
  options: CertPrintSelectionOptions = {}
): { unique: CertRecipient[]; expanded: CertRecipient[]; copies: number } {
  let list = [...pool];

  if (Array.isArray(options.selectedIds)) {
    const order = new Map<string, number>();
    options.selectedIds.forEach((id, i) => order.set(id, i));
    list = list.filter((r) => order.has(r.id));
    if (!options.sortBy || options.sortBy === 'default') {
      list.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    }
  }

  if (options.sortBy === 'alpha') {
    list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  } else if (options.sortBy === 'group') {
    list.sort((a, b) => {
      const grp = a.gradeOrDept.localeCompare(b.gradeOrDept, 'ar');
      return grp !== 0 ? grp : a.name.localeCompare(b.name, 'ar');
    });
  }

  if (typeof options.limitCount === 'number' && options.limitCount > 0) {
    list = list.slice(0, Math.floor(options.limitCount));
  }

  const copies = Math.max(1, Math.min(10, Math.floor(options.copiesPerRecipient || 1)));
  const expanded: CertRecipient[] = [];
  list.forEach((r) => {
    for (let i = 0; i < copies; i++) {
      expanded.push(r);
    }
  });

  return { unique: list, expanded, copies };
}

export function interpolateCertificateText(
  templateText: string,
  recipient: CertRecipient,
  schoolName: string,
  academicYear: string
): string {
  return templateText
    .replaceAll('{الاسم}', recipient.name)
    .replaceAll('{الصف}', recipient.gradeOrDept)
    .replaceAll('{التخصص}', recipient.gradeOrDept)
    .replaceAll('{الدور}', recipient.sectionOrRole)
    .replaceAll('{المعدل}', recipient.metricText || '—')
    .replaceAll('{المدرسة}', schoolName)
    .replaceAll('{العام}', academicYear);
}

export function getCertPageDimensionsMm(orientation: CertOrientation): { w: number; h: number } {
  return orientation === 'portrait' ? { w: 210, h: 297 } : { w: 297, h: 210 };
}

function buildBuiltInFrameSvg(tpl: BuiltInCertTemplate): string {
  const { w, h } = getCertPageDimensionsMm(tpl.orientation);
  const vw = w * 4;
  const vh = h * 4;
  const a = tpl.accentColor;
  const s = tpl.secondaryColor;

  if (tpl.id === 'classic-gold') {
    return `
      <svg class="ac-frame-svg" viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="none" aria-hidden="true">
        <rect x="0" y="0" width="${vw}" height="${vh}" fill="${tpl.paperBg}" />
        <rect x="26" y="26" width="${vw - 52}" height="${vh - 52}" fill="none" stroke="${s}" stroke-width="10" />
        <rect x="44" y="44" width="${vw - 88}" height="${vh - 88}" fill="none" stroke="${a}" stroke-width="3.5" />
        <rect x="54" y="54" width="${vw - 108}" height="${vh - 108}" fill="none" stroke="${a}" stroke-width="1" stroke-dasharray="6 4" />
        <path d="M26 26 L124 26 L26 124 Z" fill="${s}" opacity="0.92"/>
        <path d="M${vw - 26} 26 L${vw - 124} 26 L${vw - 26} 124 Z" fill="${s}" opacity="0.92"/>
        <path d="M26 ${vh - 26} L124 ${vh - 26} L26 ${vh - 124} Z" fill="${s}" opacity="0.92"/>
        <path d="M${vw - 26} ${vh - 26} L${vw - 124} ${vh - 26} L${vw - 26} ${vh - 124} Z" fill="${s}" opacity="0.92"/>
        <path d="M40 40 L92 40 L40 92 Z" fill="${a}" opacity="0.85"/>
        <path d="M${vw - 40} 40 L${vw - 92} 40 L${vw - 40} 92 Z" fill="${a}" opacity="0.85"/>
        <path d="M40 ${vh - 40} L92 ${vh - 40} L40 ${vh - 92} Z" fill="${a}" opacity="0.85"/>
        <path d="M${vw - 40} ${vh - 40} L${vw - 92} ${vh - 40} L${vw - 40} ${vh - 92} Z" fill="${a}" opacity="0.85"/>
        <circle cx="${vw / 2}" cy="44" r="10" fill="${a}" />
        <circle cx="${vw / 2}" cy="${vh - 44}" r="10" fill="${a}" />
      </svg>
    `;
  }

  if (tpl.id === 'emerald-heritage') {
    return `
      <svg class="ac-frame-svg" viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="none" aria-hidden="true">
        <rect x="0" y="0" width="${vw}" height="${vh}" fill="${tpl.paperBg}" />
        <rect x="28" y="28" width="${vw - 56}" height="${vh - 56}" fill="none" stroke="${a}" stroke-width="8" />
        <rect x="46" y="46" width="${vw - 92}" height="${vh - 92}" fill="none" stroke="${s}" stroke-width="2.5" />
        <rect x="34" y="34" width="52" height="52" fill="none" stroke="${s}" stroke-width="2.5" />
        <rect x="${vw - 86}" y="34" width="52" height="52" fill="none" stroke="${s}" stroke-width="2.5" />
        <rect x="34" y="${vh - 86}" width="52" height="52" fill="none" stroke="${s}" stroke-width="2.5" />
        <rect x="${vw - 86}" y="${vh - 86}" width="52" height="52" fill="none" stroke="${s}" stroke-width="2.5" />
        <rect x="44" y="44" width="32" height="32" fill="${a}" opacity="0.16" />
        <rect x="${vw - 76}" y="44" width="32" height="32" fill="${a}" opacity="0.16" />
        <rect x="44" y="${vh - 76}" width="32" height="32" fill="${a}" opacity="0.16" />
        <rect x="${vw - 76}" y="${vh - 76}" width="32" height="32" fill="${a}" opacity="0.16" />
        <line x1="${vw / 2 - 140}" y1="62" x2="${vw / 2 + 140}" y2="62" stroke="${s}" stroke-width="2" />
        <line x1="${vw / 2 - 140}" y1="${vh - 62}" x2="${vw / 2 + 140}" y2="${vh - 62}" stroke="${s}" stroke-width="2" />
      </svg>
    `;
  }

  if (tpl.id === 'academic-royal') {
    return `
      <svg class="ac-frame-svg" viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="none" aria-hidden="true">
        <rect x="0" y="0" width="${vw}" height="${vh}" fill="${tpl.paperBg}" />
        <rect x="0" y="0" width="22" height="${vh}" fill="${s}" />
        <rect x="22" y="0" width="8" height="${vh}" fill="${a}" />
        <rect x="${vw - 22}" y="0" width="22" height="${vh}" fill="${s}" />
        <rect x="${vw - 30}" y="0" width="8" height="${vh}" fill="${a}" />
        <rect x="46" y="34" width="${vw - 92}" height="${vh - 68}" fill="none" stroke="${a}" stroke-width="2.5" opacity="0.55" />
        <rect x="56" y="44" width="${vw - 112}" height="${vh - 88}" fill="none" stroke="${s}" stroke-width="1" opacity="0.35" />
        <circle cx="${vw / 2}" cy="${vh - 96}" r="42" fill="none" stroke="${a}" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.45" />
      </svg>
    `;
  }

  // modern-minimal
  return `
    <svg class="ac-frame-svg" viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="none" aria-hidden="true">
      <rect x="0" y="0" width="${vw}" height="${vh}" fill="${tpl.paperBg}" />
      <rect x="34" y="34" width="${vw - 68}" height="${vh - 68}" fill="none" stroke="#cbd5e1" stroke-width="2" />
      <rect x="48" y="48" width="${vw - 96}" height="${vh - 96}" fill="none" stroke="${a}" stroke-width="1.5" opacity="0.55" />
      <line x1="${vw / 2 - 90}" y1="88" x2="${vw / 2 + 90}" y2="88" stroke="${s}" stroke-width="4" stroke-linecap="round" />
      <line x1="${vw / 2 - 90}" y1="${vh - 88}" x2="${vw / 2 + 90}" y2="${vh - 88}" stroke="${s}" stroke-width="4" stroke-linecap="round" />
    </svg>
  `;
}

export function buildAppreciationPrintCss(
  orientation: CertOrientation,
  printBackground: boolean,
  includePrintRules = true
): string {
  const { w, h } = getCertPageDimensionsMm(orientation);
  const pageRule = includePrintRules
    ? `@page {
      size: A4 ${orientation};
      margin: 0;
    }`
    : '';
  return `
    ${pageRule}
    .ac-sheet {
      position: relative;
      width: ${w}mm;
      height: ${h}mm;
      background: #ffffff;
      direction: rtl;
      font-family: 'Cairo', 'Tajawal', 'Segoe UI', sans-serif;
      overflow: hidden;
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .ac-bg-layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 0;
    }
    .ac-frame-svg,
    .ac-custom-bg-img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: contain;
    }
    .ac-custom-bg-img.fit-cover {
      object-fit: cover;
    }
    .ac-custom-bg-img.fit-fill {
      object-fit: fill;
    }
    .ac-guide-grid {
      position: absolute;
      inset: 0;
      z-index: 1;
      pointer-events: none;
      background-image:
        linear-gradient(to right, rgba(29, 78, 216, 0.14) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(29, 78, 216, 0.14) 1px, transparent 1px);
      background-size: 10% 10%;
    }
    .ac-guide-grid::before {
      content: '';
      position: absolute;
      top: 0;
      bottom: 0;
      left: 50%;
      border-left: 1.5px dashed rgba(29, 78, 216, 0.42);
    }
    .ac-guide-grid::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      top: 50%;
      border-top: 1.5px dashed rgba(29, 78, 216, 0.42);
    }
    .ac-snap-line-x,
    .ac-snap-line-y {
      position: absolute;
      z-index: 4;
      pointer-events: none;
      display: none;
    }
    .ac-snap-line-x {
      top: 0;
      bottom: 0;
      left: 50%;
      border-left: 1.5px solid #dc2626;
    }
    .ac-snap-line-y {
      left: 0;
      right: 0;
      top: 50%;
      border-top: 1.5px solid #dc2626;
    }
    .ac-snap-line-x.active,
    .ac-snap-line-y.active {
      display: block;
    }
    .ac-field {
      position: absolute;
      transform: translate(-50%, -50%);
      z-index: 2;
      line-height: 1.5;
      white-space: pre-line;
      word-break: break-word;
      box-sizing: border-box;
      padding: 2px 6px;
      user-select: none;
      touch-action: none;
    }
    .ac-field.editable {
      cursor: move;
      border-radius: 4px;
      border: 1px dashed rgba(29, 78, 216, 0.18);
      transition: border-color 0.15s, background-color 0.15s;
    }
    .ac-field.editable:hover {
      border-color: rgba(29, 78, 216, 0.65);
      background: rgba(29, 78, 216, 0.05);
    }
    .ac-field.selected {
      border-color: #1d4ed8 !important;
      background: rgba(29, 78, 216, 0.08) !important;
      z-index: 3;
    }
    .ac-resize-handle {
      position: absolute;
      left: -6px;
      bottom: -6px;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: #1d4ed8;
      border: 2px solid #ffffff;
      box-shadow: 0 1px 4px rgba(15, 23, 42, 0.35);
      cursor: nwse-resize;
      z-index: 5;
      touch-action: none;
    }
    .ac-photo-field {
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .ac-photo-frame {
      width: 100%;
      aspect-ratio: 1 / 1;
      overflow: hidden;
      background: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.12);
    }
    .ac-photo-frame.shape-circle {
      border-radius: 50%;
    }
    .ac-photo-frame.shape-rounded {
      border-radius: 12px;
    }
    .ac-photo-frame.shape-square {
      border-radius: 2px;
    }
    .ac-photo-frame.shape-portrait {
      aspect-ratio: 3 / 4;
      border-radius: 10px;
    }
    .ac-photo-frame img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center top;
      display: block;
    }
    .ac-photo-placeholder {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      color: #475569;
      background: rgba(241, 245, 249, 0.92);
      font-size: 8.5pt;
      font-weight: 700;
      text-align: center;
      padding: 8px;
      box-sizing: border-box;
      border-radius: inherit;
    }
    .ac-sig-line {
      display: block;
      margin: 8px auto 0;
      width: 68%;
      border-top: 1px solid currentColor;
      opacity: 0.45;
    }
    .ac-sig-name {
      display: block;
      margin-top: 4px;
      font-weight: 600;
      font-size: 0.88em;
      opacity: 0.85;
    }
    .ac-sheet-page {
      page-break-after: always;
      break-after: page;
    }
    .ac-sheet-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    ${
      includePrintRules
        ? `@media print {
      .ac-field.editable,
      .ac-field.selected {
        border-color: transparent !important;
        background: transparent !important;
      }
      .ac-guide-grid,
      .ac-snap-line-x,
      .ac-snap-line-y,
      .ac-resize-handle,
      .ac-photo-placeholder {
        display: none !important;
      }
      ${printBackground ? '' : '.ac-bg-layer { display: none !important; }'}
    }`
        : ''
    }
  `;
}

export interface RenderCertOptions {
  template: AnyCertTemplate;
  fields: Record<CertFieldKey, CertFieldLayout>;
  text: CertTextContent;
  recipient: CertRecipient;
  schoolName: string;
  academicYear: string;
  interactive?: boolean;
  selectedField?: CertFieldKey;
  bgOpacity?: number;
  showGuides?: boolean;
  recipientPhotoMap?: Record<string, string>;
}

export function renderAppreciationCertHtml(opts: RenderCertOptions): string {
  const { template, fields, text, recipient, schoolName, academicYear } = opts;
  const opacity = opts.bgOpacity ?? 1;
  const bgFit: CertBgFit = template.kind === 'custom' ? (template.bgFit || 'contain') : 'cover';
  const fitClass = bgFit === 'cover' ? 'fit-cover' : bgFit === 'fill' ? 'fit-fill' : 'fit-contain';

  const bgHtml =
    template.kind === 'custom'
      ? `<div class="ac-bg-layer" style="opacity:${opacity};"><img class="ac-custom-bg-img ${fitClass}" src="${escapeHtml(isSafeCertImageSrc(template.imageDataUrl) || template.imageDataUrl)}" alt="${escapeHtml(template.name)}" /></div>`
      : `<div class="ac-bg-layer" style="opacity:${opacity};">${buildBuiltInFrameSvg(template)}</div>`;

  const guidesHtml = opts.interactive
    ? `${opts.showGuides ? '<div class="ac-guide-grid" aria-hidden="true"></div>' : ''}<div class="ac-snap-line-x" id="ac-snap-line-x" aria-hidden="true"></div><div class="ac-snap-line-y" id="ac-snap-line-y" aria-hidden="true"></div>`
    : '';

  const resolvedPhotoSrc = isSafeCertImageSrc(
    recipient.photoDataUrl || opts.recipientPhotoMap?.[recipient.id]
  );

  const valueFor = (k: CertFieldKey): string => {
    switch (k) {
      case 'header':
        return escapeHtml(interpolateCertificateText(text.headerLine, recipient, schoolName, academicYear));
      case 'title':
        return escapeHtml(interpolateCertificateText(text.title, recipient, schoolName, academicYear));
      case 'subtitle':
        return escapeHtml(interpolateCertificateText(text.subtitle, recipient, schoolName, academicYear));
      case 'recipientLabel':
        return escapeHtml(interpolateCertificateText(text.recipientLabel, recipient, schoolName, academicYear));
      case 'recipientName':
        return escapeHtml(recipient.name);
      case 'recipientMeta':
        return escapeHtml(recipient.meta || recipient.gradeOrDept);
      case 'body':
        return escapeHtml(interpolateCertificateText(text.body, recipient, schoolName, academicYear));
      case 'date':
        return escapeHtml(interpolateCertificateText(text.dateText, recipient, schoolName, academicYear));
      case 'sigRight':
        return `${escapeHtml(text.sigRightTitle)}<span class="ac-sig-line"></span><span class="ac-sig-name">${escapeHtml(text.sigRightName)}</span>`;
      case 'sigLeft':
        return `${escapeHtml(text.sigLeftTitle)}<span class="ac-sig-line"></span><span class="ac-sig-name">${escapeHtml(text.sigLeftName)}</span>`;
      case 'recipientPhoto':
        return '';
    }
  };

  const fieldsHtml = (Object.keys(fields) as CertFieldKey[])
    .filter((k) => fields[k]?.visible)
    .map((k) => {
      const f = fields[k];
      const isSelected = Boolean(opts.interactive && opts.selectedField === k);
      const handleHtml = isSelected ? '<span class="ac-resize-handle" data-ac-resize="1" title="اسحب لتغيير الحجم"></span>' : '';

      if (k === 'recipientPhoto') {
        if (!resolvedPhotoSrc && !opts.interactive) return '';
        const classes = ['ac-field', 'ac-photo-field'];
        if (opts.interactive) classes.push('editable');
        if (isSelected) classes.push('selected');
        const shape = f.photoShape || 'rounded';
        const borderW = f.bold ? Math.max(1, Math.min(10, Number(f.photoBorderWidthPx ?? 3))) : 0;
        const borderCss = borderW > 0 ? `border:${borderW}px solid ${escapeHtml(f.color)};` : 'border:none;box-shadow:none;';
        const style = [
          `left:${f.xPct}%`,
          `top:${f.yPct}%`,
          `width:${f.widthPct}%`,
        ].join(';');
        const inner = resolvedPhotoSrc
          ? `<img src="${escapeHtml(resolvedPhotoSrc)}" alt="${escapeHtml(recipient.name)}" />`
          : `<div class="ac-photo-placeholder"><span>صورة المكرَّم</span><span style="font-size:7.5pt;font-weight:500;">ارفع صورة من الإعدادات</span></div>`;
        return `<div class="${classes.join(' ')}" data-ac-field="${k}" style="${style}"><div class="ac-photo-frame shape-${shape}" style="${borderCss}">${inner}</div>${handleHtml}</div>`;
      }

      const classes = ['ac-field'];
      if (opts.interactive) classes.push('editable');
      if (isSelected) classes.push('selected');
      const style = [
        `left:${f.xPct}%`,
        `top:${f.yPct}%`,
        `width:${f.widthPct}%`,
        `font-size:${f.fontSizePt}pt`,
        `color:${f.color}`,
        `text-align:${f.align}`,
        `font-weight:${f.bold ? 800 : 500}`,
      ].join(';');
      return `<div class="${classes.join(' ')}" data-ac-field="${k}" style="${style}">${valueFor(k)}${handleHtml}</div>`;
    })
    .join('');

  return `<div class="ac-sheet ac-sheet-page" data-ac-recipient="${escapeHtml(recipient.id)}">${bgHtml}${guidesHtml}${fieldsHtml}</div>`;
}

export function buildAppreciationStandaloneHtml(
  opts: Omit<RenderCertOptions, 'interactive' | 'selectedField' | 'recipient' | 'showGuides'>,
  recipients: CertRecipient[],
  docTitle: string
): string {
  const printBg = opts.template.kind === 'custom' ? opts.template.printBackground : true;
  const css = buildAppreciationPrintCss(opts.template.orientation, printBg);
  const pages = recipients
    .map((r) => renderAppreciationCertHtml({ ...opts, recipient: r, interactive: false, bgOpacity: 1 }))
    .join('\n');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>
    html, body { margin: 0; padding: 0; background: #e2e8f0; font-family: 'Cairo', sans-serif; }
    .ac-sheet-page { margin: 12px auto; box-shadow: 0 8px 24px rgba(15,23,42,.18); }
    @media print {
      html, body { background: #fff; }
      .ac-sheet-page { margin: 0; box-shadow: none; }
    }
    ${css}
  </style>
</head>
<body>
${pages}
</body>
</html>`;
}
