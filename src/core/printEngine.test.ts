import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsvContent,
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  buildStandalonePrintableHtml,
  buildUnifiedPrintBaseCss,
} from './printEngine';

test('buildUnifiedPrintBaseCss isolates #ys-unified-print-mount and enforces requested page orientation', () => {
  const css = buildUnifiedPrintBaseCss({
    paperSize: 'A4',
    orientation: 'landscape',
    marginMm: 8,
  });
  assert.ok(css.includes('size: A4 landscape;'));
  assert.ok(css.includes('margin: 8mm;'));
  assert.ok(css.includes('body.printing-unified-doc > *:not(#ys-unified-print-mount)'));
  assert.ok(css.includes('display: none !important;'));
});

test('buildCsvContent outputs UTF-8 BOM and safely escapes Arabic text, commas, and quotes', () => {
  const csv = buildCsvContent(
    ['الاسم', 'الصف', 'ملاحظات'],
    [['عمر "طارق" الحربي', '2/ث - أ', 'ملاحظة, مهمة']]
  );
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes('"الاسم","الصف","ملاحظات"'));
  assert.ok(csv.includes('"عمر ""طارق"" الحربي"'));
  assert.ok(csv.includes('"ملاحظة, مهمة"'));
});

test('official header/footer and standalone HTML inject real school letterhead and signatories', () => {
  const header = buildOfficialHeaderHtml({
    letterhead: {
      right1: 'الجمهورية اليمنية',
      right2: 'مكتب التربية - صنعاء',
      school: 'مدارس النور النموذجية',
      left: '2026 - 2027',
    },
    title: 'كشف الطلاب',
    subtitle: 'الشعبة أ',
  });
  assert.ok(header.includes('مدارس النور النموذجية'));
  assert.ok(header.includes('كشف الطلاب'));
  assert.ok(header.includes('الشعبة أ'));

  const footer = buildOfficialFooterHtml(['رئيس الكنترول', 'مدير المدرسة'], true);
  assert.ok(footer.includes('رئيس الكنترول'));
  assert.ok(footer.includes('الختم الرسمي المعتمد'));

  const doc = buildStandalonePrintableHtml({
    title: 'تقرير رسمي',
    bodyHtml: header + footer,
    paperSize: '80mm',
    orientation: 'portrait',
    marginMm: 2,
  });
  assert.ok(doc.includes('dir="rtl"'));
  assert.ok(doc.includes('size: 80mm auto;'));
  assert.ok(doc.includes('مدارس النور النموذجية'));
  assert.equal((doc.match(/@page\s*\{/g) || []).length, 1);
});

test('live studio preview CSS omits global @page rules while print CSS preserves them', async () => {
  const { buildCertOverlayPrintStyles } = await import('./certOverlayLogic');
  const { buildAppreciationPrintCss } = await import('./appreciationCertsEngine');

  const overlayScreen = buildCertOverlayPrintStyles({ includePrintRules: false });
  assert.ok(!overlayScreen.includes('@page'));
  assert.ok(!overlayScreen.includes('width: 210mm !important'));
  const overlayPrint = buildCertOverlayPrintStyles({ includePrintRules: true });
  assert.ok(overlayPrint.includes('@page'));

  const appScreen = buildAppreciationPrintCss('landscape', true, false);
  assert.ok(!appScreen.includes('@page'));
  assert.ok(!appScreen.includes('@media print'));
  const appPrint = buildAppreciationPrintCss('landscape', true, true);
  assert.ok(appPrint.includes('size: A4 landscape;'));

  const baseCss = buildUnifiedPrintBaseCss({ paperSize: 'A4', orientation: 'portrait', marginMm: 10 });
  assert.ok(baseCss.includes('page-break-after: auto !important;'));
  assert.ok(baseCss.includes('padding: 0 !important;'));
});

test('getPdfPageMetricsMm and computePdfSliceCount compute accurate sizes for A4, A3, and 80mm', async () => {
  const { computePdfSliceCount, getPdfPageMetricsMm } = await import('./printEngine');

  const a4p = getPdfPageMetricsMm('A4', 'portrait');
  assert.equal(a4p.widthMm, 210);
  assert.equal(a4p.heightMm, 297);
  assert.ok(a4p.pxWidth >= 790 && a4p.pxWidth <= 800);

  const a3l = getPdfPageMetricsMm('A3', 'landscape');
  assert.equal(a3l.widthMm, 420);
  assert.equal(a3l.heightMm, 297);

  const thermal = getPdfPageMetricsMm('80mm', 'portrait');
  assert.equal(thermal.widthMm, 80);
  assert.equal(thermal.pxWidth, 302);

  assert.equal(computePdfSliceCount(800, 1000), 1);
  assert.equal(computePdfSliceCount(2100, 1000), 3);

  const rawDoc = buildStandalonePrintableHtml({
    title: 'raw',
    bodyHtml: '<div>exact</div>',
    paperSize: 'A4',
    orientation: 'portrait',
    marginMm: 0,
    rawMode: true,
  });
  assert.ok(rawDoc.includes('class="print-doc-raw"'));
  assert.ok(rawDoc.includes('padding: 0;'));
});
