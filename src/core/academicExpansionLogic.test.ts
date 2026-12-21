import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyLessonStatusUpdate,
  buildExamPaperPrintHtml,
  buildInitialCurriculumUnits,
  buildInitialExamPapers,
  buildInitialSubjectBooks,
  computeExamPaperTotalMarks,
  computeGradeExamsProgressMatrix,
  computeGradeTeacherProgress,
  computeGradeTop10HonorRoll,
  computeUnitProgress,
  getArabicEstimateLabel,
  sanitizeExternalUrl,
  validateExamPaper,
} from './academicExpansionLogic';
import type {
  CurriculumUnit,
  ExamPaper,
  GradeLevel,
  GradeSubjectConfig,
  Section,
  StaffMember,
  StudentRecord,
  Subject,
  SubjectRecord,
} from './types';

const sampleGrade: GradeLevel = {
  id: 'g7',
  name: 'السابع الأساسي',
  code: '7',
  stage: 'basic',
  track: 'general',
  order: 7,
  isActive: true,
  nextGradeId: null,
  legacyGradeNum: 7,
};

const sampleSections: Section[] = [
  {
    id: 'sec-7a',
    gradeLevelId: 'g7',
    name: 'أ',
    code: '7أ',
    shift: 'morning',
    roomHall: 'قاعة 101',
    capacity: 35,
    homeroomTeacherId: 'stf-1',
    branch: 'boys',
    isActive: true,
  },
];

const sampleCatalog: Subject[] = [
  { key: 'math', name: 'الرياضيات', defaultWeeklyHours: 5, hasTextbook: true, isActive: true },
  { key: 'ar', name: 'اللغة العربية', defaultWeeklyHours: 4, hasTextbook: true, isActive: true },
];

const sampleConfigs: GradeSubjectConfig[] = [
  {
    id: 'cfg-1',
    gradeLevelId: 'g7',
    subjectKey: 'math',
    isActive: true,
    isCountedInTotal: true,
    weeklyHours: 5,
    maxScore: 100,
    minPassingScore: 50,
    term1CourseworkMax: 20,
    term1ExamMax: 30,
    term2CourseworkMax: 20,
    term2ExamMax: 30,
    textbookTitle: 'الرياضيات 7',
    textbookStockNew: 20,
    textbookStockUsed: 10,
  },
  {
    id: 'cfg-2',
    gradeLevelId: 'g7',
    subjectKey: 'ar',
    isActive: true,
    isCountedInTotal: true,
    weeklyHours: 4,
    maxScore: 100,
    minPassingScore: 50,
    term1CourseworkMax: 20,
    term1ExamMax: 30,
    term2CourseworkMax: 20,
    term2ExamMax: 30,
  },
];

const sampleSubjects: SubjectRecord[] = [
  {
    key: 'math',
    name: 'الرياضيات',
    weeklyHours: 5,
    gradeCodes: ['7أ'],
    hasTextbook: true,
    cols: [
      { key: 'm1', label: 'الشهر الأول', max: 20, bulk: true },
      { key: 'm2', label: 'الشهر الثاني', max: 20, bulk: true },
    ],
  },
  {
    key: 'ar',
    name: 'اللغة العربية',
    weeklyHours: 4,
    gradeCodes: ['7أ'],
    hasTextbook: true,
    cols: [{ key: 'm1', label: 'الشهر الأول', max: 20, bulk: true }],
  },
];

const sampleStaff: StaffMember[] = [
  {
    id: 'stf-1',
    name: 'أحمد العلي',
    role: 'معلم',
    specialty: 'الرياضيات',
    scope: '7أ',
    phone: '777000111',
    hrStatus: 'على رأس العمل',
    active: true,
    delegation: null,
    load: 18,
    maxLoad: 24,
    sessions: [],
  },
];

function makeStudent(id: string, name: string, seat: number, status: StudentRecord['status'] = 'مستجد'): StudentRecord {
  return {
    id,
    name,
    gender: 'ذكر',
    dob: '2014-01-01',
    gradeNum: 7,
    grade: '7أ',
    branch: 'boys',
    status,
    guardianName: 'ولي أمر تجريبي',
    guardianPhone: '777111222',
    medical: 'سليم',
    seat,
    secret: null,
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: 'خزانة 1',
    archiveDeadline: null,
    archiveOverdue: false,
  };
}

const sampleStudents: StudentRecord[] = [
  makeStudent('stu-1', 'أمل خالد', 101),
  makeStudent('stu-2', 'باسل عمر', 102),
  makeStudent('stu-3', 'جواد سامي', 103),
  makeStudent('stu-4', 'مستبعد تجريبي', 104, 'مستبعد'),
];

test('sanitizeExternalUrl accepts http/https and rejects javascript or unsafe schemes', () => {
  assert.equal(sanitizeExternalUrl('https://example.com/book.pdf'), 'https://example.com/book.pdf');
  assert.equal(sanitizeExternalUrl('http://school.local/file.pdf'), 'http://school.local/file.pdf');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeExternalUrl('data:text/html,<script>x</script>'), '');
  assert.equal(sanitizeExternalUrl(''), '');
});

test('computeExamPaperTotalMarks and validateExamPaper enforce matching total and content', () => {
  const validPaper: ExamPaper = {
    id: 'ep-1',
    title: 'اختبار الرياضيات الشهري',
    type: 'monthly',
    status: 'draft',
    gradeLevelId: 'g7',
    subjectKey: 'math',
    termLabel: 'الفصل الأول',
    teacherId: 'stf-1',
    teacherName: 'أحمد العلي',
    maxScore: 20,
    durationMinutes: 45,
    questions: [
      { id: 'q1', type: 'mcq', prompt: 'ناتج 3×4؟', marks: 10, options: ['10', '12', '14', '16'] },
      { id: 'q2', type: 'true_false', prompt: 'الصفر عدد زوجي', marks: 10 },
    ],
    updatedAt: '2026-12-01',
  };

  assert.equal(computeExamPaperTotalMarks(validPaper), 20);
  assert.equal(validateExamPaper(validPaper).ok, true);

  const mismatch = { ...validPaper, maxScore: 30 };
  const mismatchRes = validateExamPaper(mismatch);
  assert.equal(mismatchRes.ok, false);
  assert.match(mismatchRes.error || '', /20/);

  const empty = { ...validPaper, questions: [] };
  assert.equal(validateExamPaper(empty).ok, false);

  const attachmentOnly = { ...validPaper, questions: [], attachmentName: 'exam.pdf' };
  assert.equal(validateExamPaper(attachmentOnly).ok, true);
});

test('buildExamPaperPrintHtml escapes user-supplied HTML safely', () => {
  const paper: ExamPaper = {
    id: 'ep-xss',
    title: 'اختبار <script>alert(1)</script>',
    type: 'midterm',
    status: 'approved',
    gradeLevelId: 'g7',
    subjectKey: 'math',
    termLabel: 'الفصل الأول',
    teacherId: 'stf-1',
    teacherName: 'أحمد <b>العلي</b>',
    maxScore: 10,
    durationMinutes: 60,
    questions: [{ id: 'q1', type: 'essay', prompt: 'عرّف <img src=x onerror=alert(1)>', marks: 10 }],
    updatedAt: '2026-12-01',
  };

  const html = buildExamPaperPrintHtml({
    paper,
    schoolName: 'مدرسة <i>التميز</i>',
    gradeName: 'السابع',
    subjectName: 'الرياضيات',
    academicYear: '2026-2027',
  });

  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('dir="rtl"'));
});

test('applyLessonStatusUpdate computes unit progress and auto-promotes next upcoming lesson', () => {
  const units: CurriculumUnit[] = [
    {
      id: 'u-1',
      gradeLevelId: 'g7',
      subjectKey: 'math',
      unitNumber: 1,
      title: 'الوحدة الأولى',
      description: 'مقدمة',
      lessons: [
        { id: 'l-1', title: 'الدرس الأول', lessonIndex: 1, pageRef: 'ص 1-5', plannedDate: '2026-12-01', status: 'current' },
        { id: 'l-2', title: 'الدرس الثاني', lessonIndex: 2, pageRef: 'ص 6-10', plannedDate: '2026-12-05', status: 'upcoming' },
        { id: 'l-3', title: 'الدرس الثالث', lessonIndex: 3, pageRef: 'ص 11-15', plannedDate: '2026-12-09', status: 'upcoming' },
      ],
    },
  ];

  const updated = applyLessonStatusUpdate(units, 'u-1', 'l-1', {
    status: 'completed',
    taughtDate: '2026-12-10',
    pageRef: 'ص 15',
    notes: 'تم الشرح والتطبيق',
  });

  assert.equal(updated[0].lessons[0].status, 'completed');
  assert.equal(updated[0].lessons[0].pageRef, 'ص 15');
  assert.equal(updated[0].lessons[1].status, 'current');
  assert.equal(updated[0].lessons[2].status, 'upcoming');

  const progress = computeUnitProgress(updated[0]);
  assert.equal(progress.completed, 1);
  assert.equal(progress.total, 3);
  assert.equal(progress.pct, 33);
});

test('computeGradeTop10HonorRoll handles tied ranks with مكرر and Arabic estimates', () => {
  assert.equal(getArabicEstimateLabel(95), 'ممتاز');
  assert.equal(getArabicEstimateLabel(82), 'جيد جداً');
  assert.equal(getArabicEstimateLabel(70), 'جيد');
  assert.equal(getArabicEstimateLabel(55), 'مقبول');
  assert.equal(getArabicEstimateLabel(40), 'ضعيف / راسب');

  const honor = computeGradeTop10HonorRoll(
    {
      sections: sampleSections,
      students: sampleStudents,
      gradeSubjectConfigs: sampleConfigs,
      subjects: sampleSubjects,
      gradebookRows: [
        { studentId: 'stu-1', prevWritten: 0, scores: { math: { m1: 18, m2: 18 }, ar: { m1: 18 } }, history: {} },
        { studentId: 'stu-2', prevWritten: 0, scores: { math: { m1: 18, m2: 18 }, ar: { m1: 18 } }, history: {} },
        { studentId: 'stu-3', prevWritten: 0, scores: { math: { m1: 10, m2: 10 }, ar: { m1: 10 } }, history: {} },
        { studentId: 'stu-4', prevWritten: 0, scores: { math: { m1: 20, m2: 20 }, ar: { m1: 20 } }, history: {} },
      ],
      gradebookRounding: 'exact',
      controlRows: [],
    },
    sampleGrade,
    'half_year'
  );

  assert.equal(honor.length, 3);
  assert.equal(honor[0].rank, 1);
  assert.equal(honor[0].isTied, true);
  assert.equal(honor[0].rankLabel, 'الأول مكرر');
  assert.equal(honor[1].rank, 1);
  assert.equal(honor[1].rankLabel, 'الأول مكرر');
  assert.equal(honor[2].rank, 3);
  assert.equal(honor[2].isTied, false);
  assert.equal(honor[2].rankLabel, 'الثالث');
  assert.equal(honor[0].estimate, 'ممتاز');
});

test('computeGradeTeacherProgress and computeGradeExamsProgressMatrix reflect live state', () => {
  const teacherRows = computeGradeTeacherProgress(
    {
      sections: sampleSections,
      students: sampleStudents,
      staff: sampleStaff,
      assignments: [
        { teacherId: 'stf-1', teacherName: 'أحمد العلي', section: '7أ', subject: 'الرياضيات', hours: 5, type: 'primary' },
      ],
      subjects: sampleSubjects,
      subjectCatalog: sampleCatalog,
      gradebookRows: [{ studentId: 'stu-1', prevWritten: 0, scores: { math: { m1: 20, m2: '' } }, history: {} }],
      attendance: {
        'stu-1': { records: { 1: 'P' }, notes: {} },
        'stu-2': { records: { 1: 'A' }, notes: {} },
      },
      curriculumUnits: [
        {
          id: 'cu-1',
          gradeLevelId: 'g7',
          subjectKey: 'math',
          unitNumber: 1,
          title: 'الوحدة 1',
          description: '',
          lessons: [
            { id: 'l1', title: '1', lessonIndex: 1, pageRef: 'ص 1', plannedDate: '2026-12-01', status: 'completed' },
            { id: 'l2', title: '2', lessonIndex: 2, pageRef: 'ص 5', plannedDate: '2026-12-05', status: 'current' },
          ],
        },
      ],
      teacherDailyLogs: [],
    },
    sampleGrade
  );

  assert.equal(teacherRows.length, 1);
  assert.equal(teacherRows[0].isHomeroom, true);
  assert.equal(teacherRows[0].gradeEntryPct, 50);
  assert.equal(teacherRows[0].curriculumPct, 50);
  assert.equal(teacherRows[0].attendancePct, 50);

  const matrix = computeGradeExamsProgressMatrix(
    {
      sections: sampleSections,
      students: sampleStudents,
      subjectCatalog: sampleCatalog,
      gradeSubjectConfigs: sampleConfigs,
      subjects: sampleSubjects,
      gradebookRows: [{ studentId: 'stu-1', prevWritten: 0, scores: { math: { m1: 20 } }, history: {} }],
      gradebookWorkflow: 'draft',
      controlRows: [],
      controlLockLevel: 0,
      examPapers: [
        {
          id: 'ep-a',
          title: 'نصفي رياضيات',
          type: 'midterm',
          status: 'approved',
          gradeLevelId: 'g7',
          subjectKey: 'math',
          termLabel: 'الفصل الأول',
          teacherId: 'stf-1',
          teacherName: 'أحمد العلي',
          maxScore: 50,
          durationMinutes: 60,
          questions: [],
          attachmentName: 'midterm.pdf',
          updatedAt: '2026-12-01',
        },
      ],
    },
    sampleGrade
  );

  const mathRow = matrix.find((r) => r.subjectKey === 'math');
  assert.ok(mathRow);
  assert.equal(mathRow.monthly, 'in_progress');
  assert.equal(mathRow.midterm, 'locked');
  assert.equal(mathRow.final, 'not_started');
});

test('starter seeders generate valid linked exam papers, curriculum units, and subject books', () => {
  const papers = buildInitialExamPapers({
    gradeLevels: [sampleGrade],
    subjectCatalog: sampleCatalog,
    staff: sampleStaff,
  });
  const units = buildInitialCurriculumUnits({
    gradeLevels: [sampleGrade],
    subjectCatalog: sampleCatalog,
  });
  const books = buildInitialSubjectBooks({
    gradeLevels: [sampleGrade],
    gradeSubjectConfigs: sampleConfigs,
    subjectCatalog: sampleCatalog,
  });

  assert.ok(papers.length > 0);
  assert.ok(units.length > 0);
  assert.ok(books.length > 0);
  assert.equal(papers[0].gradeLevelId, 'g7');
  assert.equal(units[0].gradeLevelId, 'g7');
  assert.equal(books[0].gradeLevelId, 'g7');
});
