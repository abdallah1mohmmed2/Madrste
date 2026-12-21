import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFICIAL_TEMPLATE_SPECS,
  buildOfficialTemplateDocument,
  rankWithArabicTies,
} from './officialTemplatesEngine';
import { store, type AppState } from './store';
import type { StudentRecord } from './types';

function makeManyStudents(count: number): StudentRecord[] {
  const base = store.state.students[0];
  return Array.from({ length: count }, (_, idx) => ({
    ...base,
    id: `ST-T${idx + 1}`,
    name: `طالب اختبار رقم ${idx + 1}`,
    gender: idx % 2 === 0 ? 'ذكر' : 'أنثى',
    grade: idx % 2 === 0 ? '2/ث - أ' : '2/ث - ب',
    gradeNum: 11,
    status: 'مستجد',
    seat: 2001 + idx,
    secret: String(5000 + idx),
  }));
}

function withStudents(count: number): AppState {
  return {
    ...store.state,
    students: makeManyStudents(count),
  };
}

test('contains all 18 requested official templates with exact paper sizes and orientations', () => {
  assert.equal(OFFICIAL_TEMPLATE_SPECS.length, 18);
  const byId = new Map(OFFICIAL_TEMPLATE_SPECS.map((t) => [t.id, t]));

  assert.equal(byId.get('half_year_control_sheet')?.paperSize, 'A4');
  assert.equal(byId.get('half_year_control_sheet')?.orientation, 'landscape');
  assert.equal(byId.get('class_master_control_sheet')?.paperSize, 'A3');
  assert.equal(byId.get('class_master_control_sheet')?.orientation, 'landscape');
  assert.equal(byId.get('half_year_student_card')?.paperSize, 'A4');
  assert.equal(byId.get('half_year_student_card')?.orientation, 'portrait');
  assert.equal(byId.get('class_coursework_breakdown')?.paperSize, 'A3');
  assert.equal(byId.get('class_coursework_breakdown')?.orientation, 'landscape');
  assert.equal(byId.get('community_contributions_sheet')?.paperSize, 'A4');
  assert.equal(byId.get('community_contributions_sheet')?.orientation, 'portrait');
  assert.equal(byId.get('proctors_distribution_sheet')?.paperSize, 'A4');
  assert.equal(byId.get('proctors_distribution_sheet')?.orientation, 'landscape');
});

test('half_year_control_sheet paginates at 25 students/page with all 5 mandatory signatories', () => {
  const st = withStudents(28);
  const doc = buildOfficialTemplateDocument(st, 'half_year_control_sheet');
  assert.equal(doc.pageCount, 2);
  assert.equal(doc.paperSize, 'A4');
  assert.equal(doc.orientation, 'landscape');
  for (const sig of ['الكنترول', 'مدير المدرسة', 'المختص', 'رئيس قسم الامتحانات بالمديرية', 'مدير التربية بالمديرية']) {
    assert.match(doc.bodyHtml, new RegExp(sig));
  }
});

test('class_master_control_sheet renders A3 landscape with 30/page, extra header, and both top-10 tables', () => {
  const st = withStudents(35);
  const doc = buildOfficialTemplateDocument(st, 'class_master_control_sheet');
  assert.equal(doc.paperSize, 'A3');
  assert.equal(doc.orientation, 'landscape');
  assert.equal(doc.pageCount, 2);
  assert.match(doc.bodyHtml, /عدد الطلاب \(بدون المستبعدين\)/);
  assert.match(doc.bodyHtml, /عدد القاعات الدراسية/);
  assert.match(doc.bodyHtml, /عدد الطلاب بالقاعة/);
  assert.match(doc.bodyHtml, /جدول الأوائل — نصف العام/);
  assert.match(doc.bodyHtml, /جدول الأوائل — آخر العام/);
});

test('student cards paginate 3 per A4 portrait page with dashed cut lines and exact footer modes', () => {
  const st = withStudents(4);
  const halfCard = buildOfficialTemplateDocument(st, 'half_year_student_card');
  assert.equal(halfCard.pageCount, 2);
  assert.match(halfCard.bodyHtml, /ot-dashed-cut/);
  assert.match(halfCard.bodyHtml, /أقل من \(25\) درجة للمادة يعد راسباً/);
  assert.match(halfCard.bodyHtml, /مسؤول الحاسوب/);

  const basicMode1 = buildOfficialTemplateDocument(st, 'end_year_basic_card', { footerMode: 'mode1' });
  const basicMode2 = buildOfficialTemplateDocument(st, 'end_year_basic_card', { footerMode: 'mode2' });
  assert.doesNotMatch(basicMode1.bodyHtml, /رائد الصف/);
  assert.match(basicMode2.bodyHtml, /رائد الصف/);
  assert.match(basicMode2.bodyHtml, /وكيل المدرسة/);
});

test('end_year_secondary_card switches dynamically between science and literary track subjects', () => {
  const sci = buildOfficialTemplateDocument(store.state, 'end_year_secondary_card', { secondaryTrack: 'science' });
  const lit = buildOfficialTemplateDocument(store.state, 'end_year_secondary_card', { secondaryTrack: 'literary' });
  assert.match(sci.bodyHtml, /الفيزياء/);
  assert.match(sci.bodyHtml, /الأحياء/);
  assert.match(lit.bodyHtml, /التاريخ/);
  assert.match(lit.bodyHtml, /الفلسفة والمنطق/);
});

test('community_contributions_sheet uses dual side-by-side layout at 60 students/page', () => {
  const st = withStudents(65);
  const doc = buildOfficialTemplateDocument(st, 'community_contributions_sheet');
  assert.equal(doc.pageCount, 2);
  assert.equal(doc.paperSize, 'A4');
  assert.equal(doc.orientation, 'portrait');
  assert.match(doc.bodyHtml, /ot-split-60/);
});

test('rankWithArabicTies labels tied ranks automatically with مكرر', () => {
  const ranked = rankWithArabicTies(
    [
      { name: 'A', score: 95 },
      { name: 'B', score: 90 },
      { name: 'C', score: 90 },
      { name: 'D', score: 80 },
    ],
    (x) => x.score
  );
  assert.equal(ranked[0].rankLabel, '1');
  assert.equal(ranked[1].rankLabel, '2 مكرر');
  assert.equal(ranked[2].rankLabel, '2 مكرر');
  assert.equal(ranked[3].rankLabel, '4');
});

test('final_statistics_report, timetables, exam rosters, and proctors generate cleanly', () => {
  const stats = buildOfficialTemplateDocument(store.state, 'final_statistics_report');
  assert.match(stats.bodyHtml, /تقدم للامتحانات/);
  assert.match(stats.bodyHtml, /الإجمالي العام للمدرسة/);

  const ttClass = buildOfficialTemplateDocument(store.state, 'weekly_timetable_report', { timetableMode: 'class' });
  const ttTeacher = buildOfficialTemplateDocument(store.state, 'weekly_timetable_report', { timetableMode: 'teacher' });
  assert.match(ttClass.bodyHtml, /الجدول المدرسي الأسبوعي للشعبة/);
  assert.match(ttTeacher.bodyHtml, /الجدول المدرسي الأسبوعي للمعلم/);

  const roster = buildOfficialTemplateDocument(store.state, 'exam_committee_roster');
  assert.ok(roster.pageCount >= 1);
  assert.match(roster.bodyHtml, /توقيع الطالب \(الحضور\)/);

  const proctors = buildOfficialTemplateDocument(store.state, 'proctors_distribution_sheet');
  assert.match(proctors.bodyHtml, /اللجنة \(1\)/);
  assert.match(proctors.bodyHtml, /احتياط:/);

  // Smoke-check every single template builds non-empty HTML & CSV headers
  for (const spec of OFFICIAL_TEMPLATE_SPECS) {
    const doc = buildOfficialTemplateDocument(store.state, spec.id);
    assert.ok(doc.bodyHtml.length > 100, `Expected HTML for ${spec.id}`);
    assert.ok(doc.csvHeaders.length > 0, `Expected CSV headers for ${spec.id}`);
  }
});

test('custom print layout overrides paginate rows, cards, columns, and styling accurately', () => {
  const st28 = withStudents(28);
  const customRows = buildOfficialTemplateDocument(st28, 'half_year_control_sheet', {
    rowsPerPage: 10,
    paperSizeOverride: 'A3',
    orientationOverride: 'portrait',
    marginMm: 12,
    fontScalePct: 85,
    rowPaddingPx: 6,
    showPageNumbers: false,
    repeatHeaderOnPages: false,
  });
  assert.equal(customRows.pageCount, 3);
  assert.equal(customRows.paperSize, 'A3');
  assert.equal(customRows.orientation, 'portrait');
  assert.equal(customRows.marginMm, 12);
  assert.equal(customRows.effectiveLayout.rowsPerPage, 10);
  assert.match(customRows.extraCss, /--ot-scale:\s*0\.85;/);
  assert.match(customRows.extraCss, /padding:\s*6px 7px;/);
  assert.doesNotMatch(customRows.bodyHtml, /ot-page-num/);
  // Header should appear only on page 1 when repeatHeaderOnPages is false
  const headerMatches = customRows.bodyHtml.match(/class="pd-header"/g) || [];
  assert.equal(headerMatches.length, 1);

  const st5 = withStudents(5);
  const cards2 = buildOfficialTemplateDocument(st5, 'half_year_student_card', {
    cardsPerPage: 2,
    showCutLines: false,
  });
  assert.equal(cards2.pageCount, 3);
  assert.doesNotMatch(cards2.bodyHtml, /ot-dashed-cut/);

  const cards4Grid = buildOfficialTemplateDocument(st5, 'half_year_student_card', {
    cardsPerPage: 4,
    cardColumns: 2,
  });
  assert.equal(cards4Grid.pageCount, 2);
  assert.match(cards4Grid.bodyHtml, /ot-cards-grid-2/);

  const st32 = withStudents(32);
  const split1 = buildOfficialTemplateDocument(st32, 'community_contributions_sheet', {
    rowsPerPage: 15,
    splitColumns: 1,
  });
  const split2 = buildOfficialTemplateDocument(st32, 'community_contributions_sheet', {
    rowsPerPage: 15,
    splitColumns: 2,
  });
  assert.equal(split1.pageCount, 3);
  assert.doesNotMatch(split1.bodyHtml, /ot-split-60/);
  assert.equal(split2.pageCount, 2);
  assert.match(split2.bodyHtml, /ot-split-60/);
});

test('supports exact manual student selection, deterministic sorting, and maxRecords limit', () => {
  const st = withStudents(12);
  const subset = [st.students[4].id, st.students[1].id, st.students[7].id];
  const exactDoc = buildOfficialTemplateDocument(st, 'half_year_control_sheet', {
    selectedStudentIds: subset,
    sortBy: 'default',
  });
  assert.equal(exactDoc.recordCount, 3);
  assert.match(exactDoc.bodyHtml, new RegExp(st.students[4].name));
  assert.match(exactDoc.bodyHtml, new RegExp(st.students[1].name));
  assert.doesNotMatch(exactDoc.bodyHtml, new RegExp(st.students[0].name));

  const limitedDoc = buildOfficialTemplateDocument(st, 'half_year_control_sheet', {
    sortBy: 'alpha',
    maxRecords: 4,
  });
  assert.equal(limitedDoc.recordCount, 4);

  const emptyDoc = buildOfficialTemplateDocument(st, 'half_year_control_sheet', {
    selectedStudentIds: [],
  });
  assert.equal(emptyDoc.recordCount, 0);
});


