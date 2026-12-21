import { escapeHtml } from './logic';
import { registerViewCleanup } from './viewLifecycle';

export type PrintPaperSize = 'A4' | 'A3' | 'A5' | '80mm';
export type PrintOrientation = 'portrait' | 'landscape';

export interface PrintDocumentOptions {
  title: string;
  bodyHtml: string;
  paperSize?: PrintPaperSize;
  orientation?: PrintOrientation;
  marginMm?: number;
  extraCss?: string;
  rawMode?: boolean;
}

export interface OfficialLetterheadInfo {
  right1: string;
  right2: string;
  school: string;
  left: string;
}

export interface PdfPageMetricsMm {
  widthMm: number;
  heightMm: number;
  pxWidth: number;
}

const PRINT_MOUNT_ID = 'ys-unified-print-mount';
const PRINT_STYLE_ID = 'ys-unified-print-style';
const PRINT_IFRAME_ID = 'ys-offscreen-print-frame';
const PRINTING_BODY_CLASS = 'printing-unified-doc';

let activeCleanup: (() => void) | null = null;
let activeFallbackTimer: number | null = null;
let unregisterLifecycle: (() => void) | null = null;

export function getPdfPageMetricsMm(
  paperSize: PrintPaperSize = 'A4',
  orientation: PrintOrientation = 'portrait'
): PdfPageMetricsMm {
  let w = 210;
  let h = 297;
  if (paperSize === 'A3') {
    w = 297;
    h = 420;
  } else if (paperSize === 'A5') {
    w = 148;
    h = 210;
  } else if (paperSize === '80mm') {
    return { widthMm: 80, heightMm: 297, pxWidth: 302 };
  }
  const widthMm = orientation === 'landscape' ? h : w;
  const heightMm = orientation === 'landscape' ? w : h;
  const pxWidth = Math.round((widthMm * 96) / 25.4);
  return { widthMm, heightMm, pxWidth };
}

export function computePdfSliceCount(totalHeightPx: number, pageHeightPx: number): number {
  if (totalHeightPx <= 0 || pageHeightPx <= 0) return 1;
  return Math.max(1, Math.ceil(totalHeightPx / pageHeightPx));
}

export function buildUnifiedPrintBaseCss(options: {
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  marginMm: number;
  extraCss?: string;
}): string {
  const { paperSize, orientation, marginMm, extraCss = '' } = options;
  const pageSizeRule =
    paperSize === '80mm'
      ? `80mm auto`
      : `${paperSize} ${orientation}`;

  const screenAndPrintBase = `
    #${PRINT_MOUNT_ID} {
      display: none;
    }
    .print-doc {
      direction: rtl;
      font-family: "Cairo", "Tahoma", "Arial", sans-serif;
      color: #0f172a;
      background: #ffffff;
      line-height: 1.5;
      box-sizing: border-box;
    }
    .print-doc *,
    .print-doc-raw * {
      box-sizing: border-box;
    }
    .print-doc .pd-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 14px;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .print-doc .pd-title-box {
      text-align: center;
      background: #f1f5f9;
      border: 1px solid #94a3b8;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 12px;
    }
    .print-doc .pd-title-box h1,
    .print-doc .pd-title-box h2,
    .print-doc .pd-title-box h3 {
      margin: 0;
      font-size: 1.05rem;
      color: #0f172a;
    }
    .print-doc .pd-subtitle {
      font-size: 0.76rem;
      color: #334155;
      margin-top: 2px;
    }
    .print-doc table,
    .print-doc .paper-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 0.76rem;
    }
    .print-doc th,
    .print-doc td {
      border: 1px solid #475569;
      padding: 5px 6px;
      text-align: center;
      vertical-align: middle;
    }
    .print-doc th {
      background: #e2e8f0;
      color: #0f172a;
      font-weight: 800;
    }
    .print-doc thead {
      display: table-header-group;
    }
    .print-doc tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .pd-summary {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding: 6px 10px;
      border: 1px solid #94a3b8;
      border-radius: 4px;
      background: #f8fafc;
      font-size: 0.75rem;
      font-weight: 700;
      margin-bottom: 10px;
    }
    .print-doc .pd-footer-sigs {
      display: flex;
      justify-content: space-around;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 22px;
      padding-top: 12px;
      border-top: 1px dashed #64748b;
      font-size: 0.78rem;
      font-weight: 700;
      text-align: center;
      break-inside: avoid;
    }
    .print-doc .pd-sig-line {
      margin-top: 22px;
      color: #64748b;
    }
    .print-doc .pd-page-break {
      page-break-after: always;
      break-after: page;
    }
    .print-doc .pd-page-break:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .print-doc .tabular-nums {
      font-variant-numeric: tabular-nums;
    }
    .print-doc .paper-frame {
      box-shadow: none !important;
      border: none !important;
      padding: 0 !important;
      background: #ffffff !important;
      width: 100% !important;
      max-width: none !important;
      margin: 0 !important;
      page-break-after: auto !important;
      break-after: auto !important;
    }
    @media print {
      @page {
        size: ${pageSizeRule};
        margin: ${marginMm}mm;
      }
      html, body {
        background: #ffffff !important;
        margin: 0 !important;
        padding: 0 !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      body.${PRINTING_BODY_CLASS} > *:not(#${PRINT_MOUNT_ID}) {
        display: none !important;
      }
      body.${PRINTING_BODY_CLASS} #${PRINT_MOUNT_ID} {
        display: block !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
      }
    }
    ${extraCss}
  `;

  return screenAndPrintBase;
}

export function getSchoolMonogram(schoolName: string): string {
  const cleaned = schoolName
    .replace(/^(مدرسة|مدارس|مجمع|ثانوية|أساسية|أكاديمية|معهد)\s+/u, '')
    .trim();
  const first = Array.from(cleaned || schoolName.trim())[0];
  return first || 'م';
}

export function buildOfficialHeaderHtml(params: {
  letterhead: OfficialLetterheadInfo;
  title: string;
  subtitle?: string;
  refCode?: string;
  dateStr?: string;
}): string {
  const { letterhead, title, subtitle, refCode, dateStr } = params;
  const dateLabel = dateStr || new Date().toLocaleDateString('ar-YE-u-nu-latn');
  const monogram = getSchoolMonogram(letterhead.school || '');
  return `
    <div class="pd-header">
      <div>
        <div>${escapeHtml(letterhead.right1)}</div>
        <div>${escapeHtml(letterhead.right2)}</div>
        <div style="color:#1d4ed8;">${escapeHtml(letterhead.school)}</div>
      </div>
      <div style="text-align:center;">
        <div style="width:42px;height:42px;border-radius:50%;border:2px solid #1d4ed8;color:#1d4ed8;display:grid;place-items:center;font-weight:800;margin:0 auto 2px;">${escapeHtml(monogram)}</div>
        <div style="font-size:0.65rem;">نموذج رسمي معتمد</div>
      </div>
      <div style="text-align:left;">
        <div>${escapeHtml(letterhead.left)}</div>
        <div class="tabular-nums">التاريخ: ${escapeHtml(dateLabel)}</div>
        ${refCode ? `<div class="tabular-nums">${escapeHtml(refCode)}</div>` : ''}
      </div>
    </div>
    <div class="pd-title-box">
      <h2>${escapeHtml(title)}</h2>
      ${subtitle ? `<div class="pd-subtitle">${escapeHtml(subtitle)}</div>` : ''}
    </div>
  `;
}

export function buildOfficialFooterHtml(signatories: string[], showSeal = true): string {
  if (!signatories.length) return '';
  return `
    <div class="pd-footer-sigs">
      ${signatories
        .map(
          (sig) => `
        <div style="min-width:110px;">
          <div>${escapeHtml(sig)}</div>
          <div class="pd-sig-line">________________</div>
          ${showSeal && sig.includes('مدير') ? `<div style="margin-top:4px;font-size:0.68rem;color:#1d4ed8;">الختم الرسمي المعتمد</div>` : ''}
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

export function disposeUnifiedPrint(): void {
  if (activeFallbackTimer !== null) {
    window.clearTimeout(activeFallbackTimer);
    activeFallbackTimer = null;
  }
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  const staleFrame = document.getElementById(PRINT_IFRAME_ID);
  if (staleFrame) staleFrame.remove();
  unregisterLifecycle = null;
}

function createHiddenPrintIframe(widthPx: number, heightPx = 1123): HTMLIFrameElement {
  const existing = document.getElementById(PRINT_IFRAME_ID);
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = PRINT_IFRAME_ID;
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('tabindex', '-1');
  iframe.style.position = 'fixed';
  iframe.style.top = '0';
  iframe.style.right = '-12000px';
  iframe.style.width = `${widthPx}px`;
  iframe.style.height = `${heightPx}px`;
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.background = '#ffffff';
  document.body.appendChild(iframe);
  return iframe;
}

function buildIframeDocHtml(options: PrintDocumentOptions, forPdf = false): string {
  const paperSize = options.paperSize || 'A4';
  const orientation = options.orientation || 'portrait';
  const marginMm = options.marginMm !== undefined ? options.marginMm : paperSize === '80mm' ? 2 : 10;
  const docClass = options.rawMode ? 'print-doc-raw' : 'print-doc';
  const bodyPadding = options.rawMode || forPdf ? '0' : '16px';
  const baseCss = buildUnifiedPrintBaseCss({
    paperSize,
    orientation,
    marginMm,
    extraCss: options.extraCss,
  });

  // Include font link for crisp Arabic shaping in offline-safe manner (fallback: Tahoma/Arial)
  const fontLink =
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? ''
      : '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" />';

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(options.title)}</title>
  ${fontLink}
  <style>
    html, body {
      margin: 0;
      padding: ${bodyPadding};
      background: #ffffff;
      direction: rtl;
      font-family: "Cairo", "Tahoma", "Arial", sans-serif;
      color: #0f172a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    ${baseCss}
    @media print {
      html, body {
        padding: 0 !important;
      }
    }
  </style>
</head>
<body>
  <div class="${docClass}" data-doc-title="${escapeHtml(options.title)}">${options.bodyHtml}</div>
</body>
</html>`;
}

function printViaMainWindowFallback(options: PrintDocumentOptions): boolean {
  const paperSize = options.paperSize || 'A4';
  const orientation = options.orientation || 'portrait';
  const marginMm = options.marginMm !== undefined ? options.marginMm : paperSize === '80mm' ? 2 : 10;

  let styleEl = document.getElementById(PRINT_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = PRINT_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = buildUnifiedPrintBaseCss({
    paperSize,
    orientation,
    marginMm,
    extraCss: options.extraCss,
  });

  let mount = document.getElementById(PRINT_MOUNT_ID);
  if (!mount) {
    mount = document.createElement('div');
    mount.id = PRINT_MOUNT_ID;
    mount.dataset.testid = 'unified-print-mount';
    document.body.appendChild(mount);
  }

  const docClass = options.rawMode ? 'print-doc-raw' : 'print-doc';
  mount.innerHTML = `<div class="${docClass}" data-doc-title="${escapeHtml(options.title)}">${options.bodyHtml}</div>`;

  const prevTitle = document.title;
  document.title = options.title;
  document.body.classList.add(PRINTING_BODY_CLASS);

  const cleanup = () => {
    document.body.classList.remove(PRINTING_BODY_CLASS);
    document.title = prevTitle;
    const activeStyle = document.getElementById(PRINT_STYLE_ID);
    if (activeStyle) activeStyle.remove();
    window.removeEventListener('afterprint', cleanup);
    if (activeFallbackTimer !== null) {
      window.clearTimeout(activeFallbackTimer);
      activeFallbackTimer = null;
    }
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };

  activeCleanup = cleanup;
  unregisterLifecycle = registerViewCleanup(disposeUnifiedPrint);
  window.addEventListener('afterprint', cleanup);

  let printed = false;
  if (typeof window.print === 'function') {
    try {
      window.print();
      printed = true;
    } catch {
      printed = false;
    }
  }
  activeFallbackTimer = window.setTimeout(cleanup, 60000);
  return printed;
}

/**
 * Prints cleanly through a hidden off-screen iframe so the main app UI
 * is NEVER hidden, blanked, or replaced — ONLY the native Windows/Android
 * OS print dialog appears with the formatted document.
 * Falls back safely to the isolated main-window mount if iframe print fails.
 */
export function printHtmlDocument(options: PrintDocumentOptions): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;

  const paperSize = options.paperSize || 'A4';
  const orientation = options.orientation || 'portrait';
  const metrics = getPdfPageMetricsMm(paperSize, orientation);

  disposeUnifiedPrint();
  // Ensure any legacy print-body flags are cleared
  document.body.classList.remove('printing-cert-overlay', 'printing-annual-sheet', 'printing-appreciation-certs');

  let iframe: HTMLIFrameElement | null = null;
  try {
    iframe = createHiddenPrintIframe(metrics.pxWidth);
    const frameDoc = iframe.contentDocument;
    const frameWin = iframe.contentWindow;
    if (!frameDoc || !frameWin || typeof frameWin.print !== 'function') {
      iframe.remove();
      return printViaMainWindowFallback(options);
    }

    const html = buildIframeDocHtml(options, false);
    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();

    const cleanup = () => {
      if (frameWin) {
        try {
          frameWin.removeEventListener('afterprint', cleanup);
        } catch {
          // ignore detached window
        }
      }
      if (iframe && iframe.parentNode) {
        iframe.remove();
      }
      if (activeFallbackTimer !== null) {
        window.clearTimeout(activeFallbackTimer);
        activeFallbackTimer = null;
      }
      if (activeCleanup === cleanup) {
        activeCleanup = null;
      }
    };

    activeCleanup = cleanup;
    unregisterLifecycle = registerViewCleanup(disposeUnifiedPrint);
    try {
      frameWin.addEventListener('afterprint', cleanup);
    } catch {
      // ignore if unsupported
    }

    const firePrint = () => {
      try {
        frameWin.focus();
        frameWin.print();
        return true;
      } catch {
        cleanup();
        return false;
      }
    };

    const imgs = Array.from(frameDoc.querySelectorAll('img')).filter((img) => !img.complete);
    if (imgs.length === 0) {
      const ok = firePrint();
      if (!ok) {
        return printViaMainWindowFallback(options);
      }
      activeFallbackTimer = window.setTimeout(cleanup, 60000);
      return true;
    }

    let triggered = false;
    const triggerOnce = () => {
      if (triggered) return;
      triggered = true;
      const ok = firePrint();
      if (!ok) {
        printViaMainWindowFallback(options);
        return;
      }
      activeFallbackTimer = window.setTimeout(cleanup, 60000);
    };
    let pending = imgs.length;
    const done = () => {
      pending -= 1;
      if (pending <= 0) triggerOnce();
    };
    imgs.forEach((img) => {
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
    window.setTimeout(triggerOnce, 900);
    return true;
  } catch {
    if (iframe && iframe.parentNode) iframe.remove();
    return printViaMainWindowFallback(options);
  }
}

async function waitForIframeAssets(doc: Document, maxWaitMs = 900): Promise<void> {
  const imgs = Array.from(doc.querySelectorAll('img')).filter((img) => !img.complete);
  const imgPromise = Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        })
    )
  );
  const fontsPromise =
    'fonts' in doc && doc.fonts?.ready ? doc.fonts.ready.catch(() => undefined) : Promise.resolve();
  await Promise.race([
    Promise.all([imgPromise, fontsPromise]),
    new Promise<void>((resolve) => window.setTimeout(resolve, maxWaitMs)),
  ]);
}

/**
 * Generates and downloads a real binary .pdf file directly from an isolated
 * off-screen iframe using html2canvas + jsPDF. Preserves full Arabic RTL shaping,
 * tables, QR codes, and exact mm margins without touching the visible screen.
 */
export async function downloadPdfDocument(
  filename: string,
  options: PrintDocumentOptions
): Promise<boolean> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;

  const paperSize = options.paperSize || 'A4';
  const orientation = options.orientation || 'portrait';
  const marginMm = options.rawMode
    ? 0
    : options.marginMm !== undefined
      ? options.marginMm
      : paperSize === '80mm'
        ? 2
        : 8;
  const metrics = getPdfPageMetricsMm(paperSize, orientation);
  const safeName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;

  const iframe = createHiddenPrintIframe(metrics.pxWidth, 1200);
  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ]);

    const frameDoc = iframe.contentDocument;
    if (!frameDoc) throw new Error('Unable to initialize PDF frame');

    frameDoc.open();
    frameDoc.write(buildIframeDocHtml(options, true));
    frameDoc.close();
    await waitForIframeAssets(frameDoc, 1200);

    const rootEl =
      frameDoc.querySelector<HTMLElement>(options.rawMode ? '.print-doc-raw' : '.print-doc') ||
      frameDoc.body;

    // Collect explicit pages when template emits multi-page nodes
    const explicitPages = Array.from(
      rootEl.querySelectorAll<HTMLElement>(
        '.cert-overlay-sheet, .ac-sheet-page, .ys-sheet-page, .ot-page, .pd-page-break'
      )
    ).filter((el) => el.offsetHeight > 0 && el.offsetWidth > 0);

    const contentWidthMm = Math.max(20, metrics.widthMm - marginMm * 2);
    const contentHeightMm = Math.max(20, metrics.heightMm - marginMm * 2);

    const pdfFormat =
      paperSize === '80mm'
        ? [80, 200]
        : (paperSize.toLowerCase() as 'a4' | 'a3' | 'a5');

    if (paperSize === '80mm') {
      const canvas = await html2canvas(rootEl, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      const renderedHeightMm = Math.max(
        60,
        (canvas.height / Math.max(1, canvas.width)) * contentWidthMm + marginMm * 2
      );
      const receiptPdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [80, renderedHeightMm],
      });
      const imgData = canvas.toDataURL('image/png');
      receiptPdf.addImage(
        imgData,
        'PNG',
        marginMm,
        marginMm,
        contentWidthMm,
        renderedHeightMm - marginMm * 2
      );
      triggerBlobDownload(safeName, receiptPdf.output('blob'));
      return true;
    }

    const pdf = new jsPDF({
      orientation,
      unit: 'mm',
      format: pdfFormat,
      compress: true,
    });

    const addCanvasAsSlicedPages = (canvas: HTMLCanvasElement, isFirstGroup: boolean) => {
      const imgWidthMm = contentWidthMm;
      const imgHeightMm = (canvas.height * imgWidthMm) / Math.max(1, canvas.width);
      const pageHeightPx = Math.floor((contentHeightMm * canvas.width) / imgWidthMm);
      const totalSlices = computePdfSliceCount(canvas.height, pageHeightPx);

      if (totalSlices === 1) {
        if (!isFirstGroup) pdf.addPage(pdfFormat, orientation);
        const fittedHeightMm = Math.min(contentHeightMm, imgHeightMm);
        pdf.addImage(
          canvas.toDataURL('image/jpeg', 0.94),
          'JPEG',
          marginMm,
          marginMm,
          imgWidthMm,
          fittedHeightMm
        );
        return;
      }

      for (let i = 0; i < totalSlices; i += 1) {
        if (!(isFirstGroup && i === 0)) pdf.addPage(pdfFormat, orientation);
        const sy = i * pageHeightPx;
        const sh = Math.min(pageHeightPx, canvas.height - sy);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = sh;
        const ctx = sliceCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          ctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);
        }
        const sliceHeightMm = (sh * imgWidthMm) / Math.max(1, canvas.width);
        pdf.addImage(
          sliceCanvas.toDataURL('image/jpeg', 0.94),
          'JPEG',
          marginMm,
          marginMm,
          imgWidthMm,
          sliceHeightMm
        );
      }
    };

    if (explicitPages.length > 0) {
      for (let i = 0; i < explicitPages.length; i += 1) {
        const pageEl = explicitPages[i];
        const canvas = await html2canvas(pageEl, {
          scale: 2,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false,
        });
        addCanvasAsSlicedPages(canvas, i === 0);
      }
    } else {
      const canvas = await html2canvas(rootEl, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      addCanvasAsSlicedPages(canvas, true);
    }

    triggerBlobDownload(safeName, pdf.output('blob'));
    return true;
  } catch {
    return false;
  } finally {
    if (iframe.parentNode) iframe.remove();
  }
}

export function buildStandalonePrintableHtml(options: PrintDocumentOptions): string {
  const paperSize = options.paperSize || 'A4';
  const orientation = options.orientation || 'portrait';
  const marginMm = options.marginMm !== undefined ? options.marginMm : 10;
  const docClass = options.rawMode ? 'print-doc-raw' : 'print-doc';
  const bodyPad = options.rawMode ? '0' : '16px';

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(options.title)}</title>
  <style>
    body { margin: 0; padding: ${bodyPad}; background: #ffffff; direction: rtl; font-family: "Cairo", "Tahoma", "Arial", sans-serif; color: #0f172a; }
    ${buildUnifiedPrintBaseCss({ paperSize, orientation, marginMm, extraCss: options.extraCss })}
  </style>
</head>
<body>
  <div class="${docClass}">${options.bodyHtml}</div>
</body>
</html>`;
}

export function downloadStandaloneHtml(filename: string, options: PrintDocumentOptions): void {
  const html = buildStandalonePrintableHtml(options);
  triggerBlobDownload(filename, new Blob(['\ufeff', html], { type: 'text/html;charset=utf-8' }));
}

export function formatCsvCell(val: string | number | boolean | null | undefined): string {
  const str = String(val ?? '');
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const lines = [
    headers.map(formatCsvCell).join(','),
    ...rows.map((r) => r.map(formatCsvCell).join(',')),
  ];
  return `\ufeff${lines.join('\r\n')}`;
}

export function downloadCsvExcel(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const csv = buildCsvContent(headers, rows);
  const safeName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  triggerBlobDownload(safeName, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
}

export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
