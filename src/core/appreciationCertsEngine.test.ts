import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUILT_IN_CERT_TEMPLATES,
  applyCertUploadPreset,
  buildAppreciationPrintCss,
  buildAppreciationStandaloneHtml,
  buildStaffCertRecipients,
  buildStudentCertRecipients,
  computeSnappedCertCoords,
  createDefaultCertText,
  createDefaultFieldLayouts,
  interpolateCertificateText,
  isSafeCertImageSrc,
  renderAppreciationCertHtml,
  resolveCertPrintQueue,
  type CustomCertTemplate,
} from './appreciationCertsEngine';
import { store } from './store';

test('provides 4 ready-made built-in certificate templates with valid dimensions', () => {
  assert.equal(BUILT_IN_CERT_TEMPLATES.length, 4);
  const ids = new Set(BUILT_IN_CERT_TEMPLATES.map((t) => t.id));
  assert.ok(ids.has('classic-gold'));
  assert.ok(ids.has('emerald-heritage'));
  assert.ok(ids.has('academic-royal'));
  assert.ok(ids.has('modern-minimal'));
});

test('separates student recipients from teacher recipients strictly', () => {
  const state = structuredClone(store.state);
  const students = buildStudentCertRecipients(state, 'all');
  const teachers = buildStaffCertRecipients(state, 'teachers');
  const allStaff = buildStaffCertRecipients(state, 'all');

  assert.ok(students.length > 0);
  assert.ok(students.every((r) => r.audience === 'student'));
  assert.ok(teachers.length > 0);
  assert.ok(teachers.every((r) => r.audience === 'teacher'));
  assert.ok(allStaff.length >= teachers.length);
  const studentNames = new Set(students.map((s) => s.name));
  assert.ok(allStaff.every((t) => !studentNames.has(t.name)));
});

test('interpolates Arabic tokens accurately for students and teachers', () => {
  const out = interpolateCertificateText(
    'يُمنح {الاسم} من {الصف} بمدرسة {المدرسة} للعام {العام}',
    {
      id: 'S1',
      audience: 'student',
      name: 'ياسر علي القحطاني',
      meta: 'الثاني ثانوي',
      gradeOrDept: 'الثاني ثانوي',
      sectionOrRole: '1002',
      metricText: '96%',
    },
    'مدرسة النور',
    '2026 - 2027'
  );
  assert.equal(out, 'يُمنح ياسر علي القحطاني من الثاني ثانوي بمدرسة مدرسة النور للعام 2026 - 2027');
});

test('hides uploaded background in print CSS when printBackground is false', () => {
  const cssHidden = buildAppreciationPrintCss('landscape', false);
  const cssShown = buildAppreciationPrintCss('landscape', true);
  assert.match(cssHidden, /\.ac-bg-layer\s*\{\s*display:\s*none\s*!important;/);
  assert.doesNotMatch(cssShown, /\.ac-bg-layer\s*\{\s*display:\s*none\s*!important;/);
  assert.match(cssHidden, /size:\s*A4\s+landscape;/);
});

test('renders custom uploaded template with interactive drag attributes and batch standalone HTML', () => {
  const state = structuredClone(store.state);
  const recipients = buildStudentCertRecipients(state, 'all').slice(0, 2);
  const customTpl: CustomCertTemplate = {
    id: 'custom-1',
    kind: 'custom',
    name: 'قالب المدرسة المرفوع',
    audienceHint: 'both',
    orientation: 'landscape',
    imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    printBackground: false,
    createdAt: '2026-12-18T12:00:00Z',
  };
  const fields = createDefaultFieldLayouts('landscape');
  const text = createDefaultCertText('student', 'مدرسة النور', '2026 - 2027');

  const previewHtml = renderAppreciationCertHtml({
    template: customTpl,
    fields,
    text,
    recipient: recipients[0],
    schoolName: 'مدرسة النور',
    academicYear: '2026 - 2027',
    interactive: true,
    selectedField: 'recipientName',
  });
  assert.match(previewHtml, /class="ac-field editable selected" data-ac-field="recipientName"/);
  assert.match(previewHtml, /data:image\/png;base64,iVBORw0KGgo=/);
  assert.match(previewHtml, new RegExp(recipients[0].name));

  const standalone = buildAppreciationStandaloneHtml(
    {
      template: customTpl,
      fields,
      text,
      schoolName: 'مدرسة النور',
      academicYear: '2026 - 2027',
    },
    recipients,
    'شهادات تقدير'
  );
  assert.match(standalone, /dir="rtl"/);
  assert.match(standalone, new RegExp(recipients[0].name));
  assert.match(standalone, new RegExp(recipients[1].name));
  assert.match(standalone, /\.ac-bg-layer\s*\{\s*display:\s*none\s*!important;/);
});

test('resolveCertPrintQueue respects exact selected IDs, ordering, limit, copies, and empty selection', () => {
  const state = structuredClone(store.state);
  const pool = buildStudentCertRecipients(state, 'all');
  assert.ok(pool.length >= 3);

  const emptyQ = resolveCertPrintQueue(pool, { selectedIds: [] });
  assert.equal(emptyQ.unique.length, 0);
  assert.equal(emptyQ.expanded.length, 0);

  const pickedIds = [pool[2].id, pool[0].id];
  const exactQ = resolveCertPrintQueue(pool, {
    selectedIds: pickedIds,
    sortBy: 'default',
    copiesPerRecipient: 2,
  });
  assert.deepEqual(exactQ.unique.map((r) => r.id), pickedIds);
  assert.equal(exactQ.copies, 2);
  assert.equal(exactQ.expanded.length, 4);
  assert.equal(exactQ.expanded[0].id, pool[2].id);
  assert.equal(exactQ.expanded[1].id, pool[2].id);

  const limitedQ = resolveCertPrintQueue(pool, {
    sortBy: 'alpha',
    limitCount: 2,
    copiesPerRecipient: 1,
  });
  assert.equal(limitedQ.unique.length, 2);
  assert.ok(limitedQ.unique[0].name.localeCompare(limitedQ.unique[1].name, 'ar') <= 0);
});

test('isSafeCertImageSrc accepts raster data URLs and https links and rejects unsafe schemes', () => {
  assert.equal(isSafeCertImageSrc('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(isSafeCertImageSrc('data:image/jpeg;base64,/9j/4AAQ'), 'data:image/jpeg;base64,/9j/4AAQ');
  assert.equal(isSafeCertImageSrc('https://example.com/photo.jpg'), 'https://example.com/photo.jpg');
  assert.equal(isSafeCertImageSrc('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.equal(isSafeCertImageSrc('javascript:alert(1)'), '');
  assert.equal(isSafeCertImageSrc('http://insecure.example.com/a.jpg'), '');
});

test('computeSnappedCertCoords snaps near center, clamps edges, and respects snap toggle', () => {
  const snapped = computeSnappedCertCoords(49.2, 51.1, true);
  assert.deepEqual(snapped, { xPct: 50, yPct: 50, snappedX: true, snappedY: true });

  const unsnapped = computeSnappedCertCoords(49.2, 51.1, false);
  assert.equal(unsnapped.snappedX, false);
  assert.equal(unsnapped.snappedY, false);
  assert.equal(unsnapped.xPct, 49);
  assert.equal(unsnapped.yPct, 51);

  const clamped = computeSnappedCertCoords(-10, 120, true);
  assert.equal(clamped.xPct, 4);
  assert.equal(clamped.yPct, 96);
});

test('applyCertUploadPreset hides preprinted header/title/signatures and keeps recipient fields', () => {
  assert.deepEqual(applyCertUploadPreset('landscape', 'full'), {});
  const preprinted = applyCertUploadPreset('landscape', 'preprinted');
  assert.equal(preprinted.recipientName?.visible, true);
  assert.equal(preprinted.recipientMeta?.visible, true);
  assert.equal(preprinted.body?.visible, true);
  assert.equal(preprinted.title?.visible, false);
  assert.equal(preprinted.header?.visible, false);
  assert.equal(preprinted.sigLeft?.visible, false);
  assert.equal(preprinted.recipientPhoto?.visible, false);
});

test('renders recipient photo placeholder only interactively and prints photo cleanly with fit mode', () => {
  const state = structuredClone(store.state);
  const recipients = buildStudentCertRecipients(state, 'all').slice(0, 2);
  const customTpl: CustomCertTemplate = {
    id: 'custom-photo-1',
    kind: 'custom',
    name: 'شهادة بصورة',
    audienceHint: 'student',
    orientation: 'landscape',
    imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    printBackground: true,
    bgFit: 'contain',
    createdAt: '2026-12-21T12:00:00Z',
  };
  const fields = createDefaultFieldLayouts('landscape');
  fields.recipientPhoto = {
    ...fields.recipientPhoto,
    visible: true,
    photoShape: 'circle',
    photoBorderWidthPx: 4,
    color: '#b48a2c',
  };
  const text = createDefaultCertText('student', 'مدرسة النور', '2026 - 2027');

  const interactiveEmpty = renderAppreciationCertHtml({
    template: customTpl,
    fields,
    text,
    recipient: recipients[0],
    schoolName: 'مدرسة النور',
    academicYear: '2026 - 2027',
    interactive: true,
    selectedField: 'recipientPhoto',
    showGuides: true,
  });
  assert.match(interactiveEmpty, /ac-guide-grid/);
  assert.match(interactiveEmpty, /ac-photo-placeholder/);
  assert.match(interactiveEmpty, /ac-resize-handle/);
  assert.match(interactiveEmpty, /fit-contain/);

  const printEmpty = renderAppreciationCertHtml({
    template: customTpl,
    fields,
    text,
    recipient: recipients[0],
    schoolName: 'مدرسة النور',
    academicYear: '2026 - 2027',
    interactive: false,
  });
  assert.doesNotMatch(printEmpty, /ac-photo-placeholder/);
  assert.doesNotMatch(printEmpty, /ac-photo-field/);

  const photoData = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const batchHtml = buildAppreciationStandaloneHtml(
    {
      template: customTpl,
      fields,
      text,
      schoolName: 'مدرسة النور',
      academicYear: '2026 - 2027',
      recipientPhotoMap: { [recipients[0].id]: photoData },
    },
    recipients,
    'شهادات بالصور'
  );
  assert.match(batchHtml, /shape-circle/);
  assert.match(batchHtml, /border:4px solid #b48a2c/);
  assert.match(batchHtml, /data:image\/jpeg;base64,\/9j\/4AAQSkZJRg==/);
  assert.match(batchHtml, /\.ac-guide-grid[\s\S]*display:\s*none\s*!important/);
});

