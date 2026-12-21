import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShuffledMatchingView,
  groupQuestionsForPaper,
  isSafeExamImageSrc,
  renderExamPaperBundleHtml,
  renderExamPaperTemplateHtml,
} from './examPaperTemplates';
import type { ExamPaper } from './types';

function makeSamplePaper(): ExamPaper {
  return {
    id: 'EXP-TEST-1',
    gradeLevelId: 'GRD-9',
    subjectKey: 'science',
    teacherId: 'T-1',
    teacherName: 'أ. محمد العلي',
    type: 'final',
    title: 'اختبار نهاية الفصل الدراسي الأول',
    termLabel: 'الأول',
    durationMinutes: 90,
    maxScore: 30,
    status: 'draft',
    governorate: 'صنعاء',
    directorate: 'معين',
    examRound: 'الأول',
    questions: [
      { id: 'q-tf-1', type: 'true_false', prompt: 'تغلي الماء عند 100 درجة مئوية', marks: 2, correctAnswer: 'صح' },
      { id: 'q-tf-2', type: 'true_false', prompt: 'الأكسجين غاز سام', marks: 2, correctAnswer: 'خطأ' },
      {
        id: 'q-mcq-1',
        type: 'mcq',
        prompt: 'رمز عنصر الحديد هو',
        marks: 4,
        options: ['Fe', 'Au', 'Ag', 'Cu'],
        correctAnswer: 'Fe',
      },
      {
        id: 'q-match-1',
        type: 'matching',
        prompt: '',
        marks: 8,
        matchingPairs: [
          { left: 'الماء', right: 'H2O' },
          { left: 'ملح الطعام', right: 'NaCl' },
          { left: 'الأكسجين', right: 'O2' },
        ],
      },
      {
        id: 'q-blank-1',
        type: 'fill_blank',
        prompt: 'وحدة قياس القوة هي ____ ووحدة الطاقة هي ____.',
        marks: 6,
        blanksAnswers: ['النيوتن', 'الجول'],
      },
      {
        id: 'q-short-1',
        type: 'short_answer',
        prompt: 'عرّف الكثافة واذكر قانونها.',
        marks: 4,
        answerLines: 2,
        correctAnswer: 'الكتلة مقسومة على الحجم',
      },
      {
        id: 'q-essay-1',
        type: 'essay',
        prompt: 'اشرح دورة الماء في الطبيعة.',
        marks: 4,
        answerLines: 4,
      },
    ],
    updatedAt: '2026-12-21',
  };
}

test('buildShuffledMatchingView keeps exact answer mapping and avoids trivial 1-to-1 alignment', () => {
  const view = buildShuffledMatchingView(
    [
      { left: 'A', right: '1' },
      { left: 'B', right: '2' },
      { left: 'C', right: '3' },
    ],
    'seed-1'
  );
  assert.equal(view.leftRows.length, 3);
  assert.equal(view.rightRows.length, 3);

  for (const lr of view.leftRows) {
    const matched = view.rightRows.find((r) => r.number === lr.correctRightNumber);
    assert.ok(matched, 'correctRightNumber must reference a displayed right column row');
    if (lr.left === 'A') assert.equal(matched.right, '1');
    if (lr.left === 'B') assert.equal(matched.right, '2');
    if (lr.left === 'C') assert.equal(matched.right, '3');
  }
  const allIdentity = view.leftRows.every((lr) => lr.index === lr.correctRightNumber);
  assert.equal(allIdentity, false);
});

test('groupQuestionsForPaper orders Yemeni sections and produces reproducible variants across A/B/C', () => {
  const paper = makeSamplePaper();
  const gA = groupQuestionsForPaper(paper, 'A');
  assert.deepEqual(
    gA.map((s) => s.type),
    ['true_false', 'mcq', 'matching', 'fill_blank', 'short_answer', 'essay']
  );

  const gB1 = groupQuestionsForPaper(paper, 'B');
  const gB2 = groupQuestionsForPaper(paper, 'B');
  assert.deepEqual(gB1, gB2);
});

test('renderExamPaperTemplateHtml renders all 3 templates cleanly, matching table, blanks, and answer key', () => {
  const paper = makeSamplePaper();
  for (const templateId of ['yemeni_geometric', 'yemeni_ribbon', 'yemeni_classic_clean'] as const) {
    const html = renderExamPaperTemplateHtml({
      paper,
      schoolName: 'مدرسة النور',
      gradeName: 'التاسع الأساسي',
      subjectName: 'العلوم',
      academicYear: '2026 / 2027',
      templateId,
      model: 'B',
      answerKey: false,
    });
    assert.ok(html.includes(`data-exam-template="${templateId}"`));
    assert.ok(html.includes('الجمهورية اليمنية'));
    assert.ok(html.includes('العمود (أ)'));
    assert.ok(html.includes('العمود (ب)'));
    assert.ok(html.includes('نموذج (ب)'));
    assert.ok(!html.includes('نموذج الإجابة'));
  }

  const keyHtml = renderExamPaperTemplateHtml({
    paper,
    schoolName: 'مدرسة النور',
    gradeName: 'التاسع الأساسي',
    subjectName: 'العلوم',
    academicYear: '2026 / 2027',
    templateId: 'yemeni_geometric',
    model: 'A',
    answerKey: true,
  });
  assert.ok(keyHtml.includes('نموذج الإجابة'));
  assert.ok(keyHtml.includes('النيوتن'));
  assert.ok(keyHtml.includes('الجول'));
  assert.ok(keyHtml.includes('✓'));
});

test('renderExamPaperTemplateHtml escapes XSS payloads in prompts, pairs, and header fields', () => {
  const paper = makeSamplePaper();
  paper.governorate = '<script>evil()</script>';
  paper.questions = [
    {
      id: 'q-x',
      type: 'matching',
      prompt: '<img src=x onerror=alert(1)>',
      marks: 10,
      matchingPairs: [
        { left: '<b>A</b>', right: '<i>1</i>' },
        { left: 'B', right: '2' },
      ],
    },
  ];
  const html = renderExamPaperTemplateHtml({
    paper,
    schoolName: 'مدرسة <script>x</script>',
    gradeName: 'السابع',
    subjectName: 'العلوم',
    academicYear: '2026',
  });
  assert.ok(!html.includes('<script>evil()'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('isSafeExamImageSrc allows only safe base64 images or https URLs', () => {
  assert.equal(isSafeExamImageSrc('javascript:alert(1)'), null);
  assert.equal(isSafeExamImageSrc('data:text/html;base64,abc'), null);
  assert.equal(isSafeExamImageSrc('http://example.com/a.png'), null);
  assert.ok(isSafeExamImageSrc('https://example.com/diagram.png'));
  assert.ok(isSafeExamImageSrc('data:image/png;base64,AAAA'));
});

test('renderExamPaperTemplateHtml renders formula, image, custom logo, and typography controls', () => {
  const paper = makeSamplePaper();
  paper.questions[0].formulaText = 'E = mc²';
  paper.questions[0].imageDataUrl = 'https://example.com/graph.png';
  const html = renderExamPaperTemplateHtml({
    paper,
    schoolName: 'مدرسة الأمل',
    gradeName: 'الثالث ثانوي',
    subjectName: 'الفيزياء',
    academicYear: '2026 / 2027',
    schoolLogoDataUrl: 'data:image/png;base64,BBBB',
    fontSizePt: 12,
    lineSpacing: 1.4,
  });
  assert.ok(html.includes('E = mc²'));
  assert.ok(html.includes('https://example.com/graph.png'));
  assert.ok(html.includes('ex-school-logo'));
  assert.ok(html.includes('font-size:12px;line-height:1.4;'));
});

test('renderExamPaperBundleHtml outputs all requested models and answer keys in one document', () => {
  const paper = makeSamplePaper();
  const bundle = renderExamPaperBundleHtml({
    paper,
    schoolName: 'مدرسة النور',
    gradeName: 'التاسع',
    subjectName: 'العلوم',
    academicYear: '2026',
    models: ['A', 'B', 'C'],
    includeAnswerKeys: true,
  });
  assert.equal((bundle.match(/class="ex-sheet"/g) || []).length, 6);
  assert.equal((bundle.match(/نموذج الإجابة/g) || []).length, 3);
});

