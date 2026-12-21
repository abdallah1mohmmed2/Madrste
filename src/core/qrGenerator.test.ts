import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVerificationPayload,
  computeDocVerificationHash,
  generateQrSvgString,
} from './qrGenerator';

test('computes deterministic verification hash and payload', () => {
  const h1 = computeDocVerificationHash('YS|REF-1|School|Report');
  const h2 = computeDocVerificationHash('YS|REF-1|School|Report');
  const h3 = computeDocVerificationHash('YS|REF-2|School|Report');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.equal(h1.length, 16);

  const payload = buildVerificationPayload({
    refCode: 'REF-T1-2026',
    schoolName: 'مدرسة النور',
    title: 'كشف درجات',
    recordCount: 25,
    dateStr: '2026-12-18',
  });
  assert.match(payload, /REF-T1-2026/);
  assert.match(payload, /N=25/);
  assert.match(payload, /H=/);
});

test('generates real scannable SVG QR markup', async () => {
  const svg = await generateQrSvgString('YS|REF-TEST|H=1234ABCD', 84);
  assert.match(svg, /<svg/);
  assert.match(svg, /<\/svg>/);
  assert.match(svg, /<path/);
});
