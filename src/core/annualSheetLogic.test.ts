import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStandaloneAnnualHtmlDocument,
  computeAutoDensityProfile,
  computeColumnWidthsPct,
  createMock25x10Dataset,
  evaluateAnnualStudent,
  getDefaultAnnualConfig,
  getPreviousCertLabels,
  paginateAnnualStudents,
  renderAnnualSheetsHtml,
} from './annualSheetLogic';

describe('Official Yemeni Annual Grade Sheet Engine', () => {
  it('generates 25 students x 10 subjects and paginates strictly at 20 students/page with page-local stats', () => {
    const { subjects, students } = createMock25x10Dataset(10);
    assert.equal(students.length, 25);
    assert.equal(subjects.length, 10);

    const evaluated = students.map((st) => evaluateAnnualStudent(st, subjects));
    const pages = paginateAnnualStudents(evaluated, true, 20, 1);

    assert.equal(pages.length, 2);
    assert.equal(pages[0].sheetNumber, 1);
    assert.equal(pages[1].sheetNumber, 2);
    assert.equal(pages[0].studentsOnPageCount, 20);
    assert.equal(pages[1].studentsOnPageCount, 5);

    // Page 1 has 11 boys pass + 9 girls pass = 20 pass, 0 fail, 0 absent
    assert.deepEqual(pages[0].stats, { pass: 20, fail: 0, absent: 0, total: 20 });
    // Page 2 has 1 girl pass + 1 boy fail + 1 boy absent + 1 girl fail + 1 girl absent = 1 pass, 2 fail, 2 absent
    assert.deepEqual(pages[1].stats, { pass: 1, fail: 2, absent: 2, total: 5 });

    // Check continuation divider on Page 2 for girls_pass
    const p2Dividers = pages[1].rows.filter((r) => r.kind === 'divider');
    assert.equal(p2Dividers.length, 3);
    assert.equal(p2Dividers[0].groupKey, 'girls_pass');
    assert.equal(p2Dividers[0].continued, true);
    assert.equal(p2Dividers[1].groupKey, 'boys_fail');
    assert.equal(p2Dividers[2].groupKey, 'girls_fail');
  });

  it('excludes non-total subjects (e.g. Behavior) from maxTotal and average while still evaluating and rendering them', () => {
    const { subjects, students } = createMock25x10Dataset(10);
    const behaviorSub = subjects.find((s) => s.key === 'behavior');
    assert.ok(behaviorSub);
    assert.equal(behaviorSub.includeInTotal, false);

    const ev = evaluateAnnualStudent(students[0], subjects);
    assert.equal(ev.maxTotal, 900); // 9 included subjects * 100
    assert.ok(typeof ev.subjectCells.behavior.total === 'number');
    assert.ok(ev.grandTotal <= 900);
    assert.equal(ev.averagePct, Math.round((ev.grandTotal / 900) * 1000) / 10);
  });

  it('computes auto-density scaling across 8, 10, and 11+ subjects and preserves >=15% name column width', () => {
    const d8 = computeAutoDensityProfile(8, 'auto', true);
    assert.equal(d8.paperSize, 'A4');
    assert.equal(d8.fontSizePt, 8.5);
    assert.ok(d8.nameColMinPct >= 15);

    const d10 = computeAutoDensityProfile(10, 'auto', true);
    assert.equal(d10.paperSize, 'A4');
    assert.equal(d10.fontSizePt, 7);
    assert.equal(d10.densityMode, 'compact');
    assert.ok(d10.nameColMinPct >= 15);

    const d12 = computeAutoDensityProfile(12, 'auto', true);
    assert.equal(d12.paperSize, 'A3');
    assert.ok(d12.nameColMinPct >= 15);

    const widths = computeColumnWidthsPct(d12, 13, true, true);
    assert.ok(widths.namePct >= 15);
    const totalPct =
      widths.seatPct +
      widths.namePct +
      widths.subCellPct * (13 * 5) +
      widths.totalPct +
      widths.avgPct +
      widths.resPct +
      widths.certPlacePct * 6 +
      widths.certYearPct * 2 +
      widths.notesPct;
    assert.ok(Math.abs(totalPct - 100) < 0.1);
  });

  it('renders flexible logos (including complete removal) and dynamic previous certificate headers', () => {
    const labels8 = getPreviousCertLabels(8);
    assert.match(labels8.prev1Label, /السادس الأساسي/);
    assert.match(labels8.prev2Label, /السابع الأساسي/);

    const { subjects, students } = createMock25x10Dataset(10);
    const cfg = getDefaultAnnualConfig();
    cfg.logos.right.enabled = false;
    cfg.logos.center.enabled = false;
    cfg.logos.left.enabled = false;

    const out = renderAnnualSheetsHtml(cfg, subjects, students, 20);
    assert.equal(out.pages.length, 2);
    assert.ok(!out.html.includes('class="ys-logo-box"'));
    assert.match(out.html, /أقر وأتعهد أنا/);
    assert.match(out.html, /يعتمد مدير عام مكتب التربية/);

    const standalone = buildStandaloneAnnualHtmlDocument(cfg, subjects, students);
    assert.match(standalone, /@page\s*\{\s*size:\s*A4 landscape;/);
    assert.match(standalone, /dir="rtl"/);
  });
});
