import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_CLOUD_ASSET_BYTES,
  buildAssetDocId,
  canReadAssetKind,
  canWriteAssetKind,
  estimateDataUrlBytes,
  formatAssetSizeKb,
  sanitizeAssetFileName,
  summarizeAssetStats,
  validateCloudAssetDataUrl,
} from './cloudAssetsLogic';

test('builds deterministic, collision-resistant Firestore asset IDs', () => {
  const id1 = buildAssetDocId('student_photo', 'ST-2041');
  const id2 = buildAssetDocId('student_photo', 'ST-2041');
  const id3 = buildAssetDocId('archive_scan', 'ST-2041__birth_cert');
  const ar1 = buildAssetDocId('cert_template', 'شهادة تفوق 1');
  const ar2 = buildAssetDocId('cert_template', 'شهادة تفوق 2');

  assert.equal(id1, id2);
  assert.notEqual(id1, id3);
  assert.notEqual(ar1, ar2);
  assert.match(id1, /^[a-zA-Z0-9_-]{3,64}$/);
  assert.match(id3, /^[a-zA-Z0-9_-]{3,64}$/);
  assert.match(ar1, /^[a-zA-Z0-9_-]{3,64}$/);
});

test('validates safe image/pdf data URLs and blocks SVG or oversized blobs', () => {
  const goodJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
  const goodPdf = 'data:application/pdf;base64,JVBERi0xLjQKJcfs';
  const badSvg = 'data:image/svg+xml;base64,PHN2Zy8+';
  const badHtml = 'data:text/html;base64,PHNjcmlwdD4=';

  const r1 = validateCloudAssetDataUrl(goodJpeg);
  assert.equal(r1.ok, true);
  assert.equal(r1.mimeType, 'image/jpeg');
  assert.ok(r1.sizeBytes > 0);

  assert.equal(validateCloudAssetDataUrl(goodPdf).ok, true);
  assert.equal(validateCloudAssetDataUrl(badSvg).ok, false);
  assert.equal(validateCloudAssetDataUrl(badHtml).ok, false);

  const hugeBase64 = 'A'.repeat(Math.ceil(((MAX_CLOUD_ASSET_BYTES + 20_000) * 4) / 3));
  const rHuge = validateCloudAssetDataUrl(`data:image/jpeg;base64,${hugeBase64}`);
  assert.equal(rHuge.ok, false);
});

test('enforces role-based read/write boundaries for cloud assets', () => {
  assert.equal(canReadAssetKind('principal', 'archive_scan'), true);
  assert.equal(canWriteAssetKind('principal', 'cert_template'), true);
  assert.equal(canWriteAssetKind('supervisor', 'student_photo'), true);
  assert.equal(canWriteAssetKind('secretary', 'archive_scan'), true);
  assert.equal(canWriteAssetKind('secretary', 'student_photo'), true);
  assert.equal(canWriteAssetKind('secretary', 'cert_template'), false);

  assert.equal(canReadAssetKind('teacher', 'student_photo'), true);
  assert.equal(canReadAssetKind('teacher', 'cert_template'), true);
  assert.equal(canReadAssetKind('teacher', 'teacher_doc'), true);
  assert.equal(canReadAssetKind('teacher', 'archive_scan'), false);
  assert.equal(canWriteAssetKind('teacher', 'teacher_doc'), true);
  assert.equal(canWriteAssetKind('teacher', 'student_photo'), false);
  assert.equal(canWriteAssetKind('accountant', 'teacher_doc'), false);
  assert.match(buildAssetDocId('teacher_doc', 'exam__EXP-1'), /^tdoc_/);

  assert.equal(canReadAssetKind('accountant', 'cert_template'), true);
  assert.equal(canReadAssetKind('accountant', 'archive_scan'), false);
  assert.equal(canWriteAssetKind('accountant', 'archive_scan'), false);
  assert.equal(canReadAssetKind(null, 'cert_template'), false);
});

test('sanitizes filenames, estimates sizes, and summarizes stats', () => {
  assert.equal(sanitizeAssetFileName('شهادة<ميلاد>/../scan.pdf'), 'شهادة_ميلاد_.._scan.pdf');
  assert.equal(estimateDataUrlBytes('data:image/png;base64,iVBORw0K'), 6);
  assert.equal(formatAssetSizeKb(0), '0 ك.ب');
  assert.equal(formatAssetSizeKb(512), '512 بايت');
  assert.equal(formatAssetSizeKb(2048), '2.0 ك.ب');

  const stats = summarizeAssetStats([
    {
      assetId: 'a1',
      kind: 'cert_template',
      targetId: 't1',
      fileName: 't1.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 10_000,
      dataUrl: 'data:image/jpeg;base64,AAAA',
      updatedAt: '2026-12-19T00:00:00Z',
      syncedAt: '2026-12-19T00:00:00Z',
    },
    {
      assetId: 'a2',
      kind: 'student_photo',
      targetId: 's1',
      fileName: 's1.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 5_000,
      dataUrl: 'data:image/jpeg;base64,AAAA',
      updatedAt: '2026-12-19T00:00:00Z',
      syncedAt: null,
    },
  ]);
  assert.equal(stats.certTemplates, 1);
  assert.equal(stats.studentPhotos, 1);
  assert.equal(stats.archiveScans, 0);
  assert.equal(stats.teacherDocs, 0);
  assert.equal(stats.totalCount, 2);
  assert.equal(stats.totalBytes, 15_000);
  assert.equal(stats.syncedCount, 1);
});
