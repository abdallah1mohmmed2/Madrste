import QRCode from 'qrcode';

export function computeDocVerificationHash(payload: string): string {
  // Deterministic 32-bit FNV-1a double hash rendered as compact hex verification tag
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `${hex1}${hex2}`;
}

export function buildVerificationPayload(params: {
  refCode: string;
  schoolName: string;
  title: string;
  recordCount: number;
  dateStr?: string;
}): string {
  const datePart = params.dateStr || new Date().toISOString().slice(0, 10);
  const raw = `YS|${params.refCode}|${params.schoolName}|${params.title}|N=${params.recordCount}|${datePart}`;
  const hash = computeDocVerificationHash(raw).slice(0, 8);
  return `${raw}|H=${hash}`;
}

export async function generateQrSvgString(text: string, widthPx = 92): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    width: widthPx,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

export async function generateQrDataUrl(text: string, widthPx = 128): Promise<string> {
  return QRCode.toDataURL(text, {
    width: widthPx,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}
