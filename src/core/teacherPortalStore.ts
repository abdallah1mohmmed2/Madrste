import { cloudSync } from './cloudSync';
import { store } from './store';
import {
  resolveTeacherIdentity,
  type BehaviorTagKind,
  type TeacherBehaviorEvent,
  type TeacherCurriculumPlan,
  type TeacherIdentity,
  type TeacherLessonLog,
  type TeacherQuickNote,
} from './teacherPortalLogic';

const BASE_STORAGE_KEY = 'ys_teacher_portal_v1';

function buildScopedKey(workspaceId: string | null): string {
  return workspaceId ? `${BASE_STORAGE_KEY}_${workspaceId}` : BASE_STORAGE_KEY;
}

export interface TeacherPortalState {
  lessonLogs: TeacherLessonLog[];
  curriculumPlans: TeacherCurriculumPlan[];
  quickNotes: TeacherQuickNote[];
  behaviorEvents: TeacherBehaviorEvent[];
  allowTermExamEntry: boolean;
  periodAlertsEnabled: boolean;
  lastGsyncAt: string | null;
}

function createInitialTeacherState(): TeacherPortalState {
  return {
    lessonLogs: [
      {
        id: 'LL-1',
        teacherId: 'EMP-129',
        classCode: '2/ث - أ',
        subjectKey: 'math',
        date: '2026-12-14',
        lessonTitle: 'الدوال المثلثية وتطبيقاتها',
        pageRef: 'ص 64 - 68',
        lessonIndex: 9,
        notes: 'حل تمارين 1 إلى 4 جماعياً',
      },
      {
        id: 'LL-2',
        teacherId: 'EMP-129',
        classCode: '1/ث - أ',
        subjectKey: 'math',
        date: '2026-12-15',
        lessonTitle: 'حل المعادلات الخطية بمتغيرين',
        pageRef: 'ص 42 - 46',
        lessonIndex: 7,
      },
    ],
    curriculumPlans: [
      {
        subjectKey: 'math',
        classCode: '2/ث - أ',
        totalLessons: 20,
        expectedLessonNow: 10,
        termLabel: 'الفصل الدراسي الأول',
      },
      {
        subjectKey: 'math',
        classCode: '1/ث - أ',
        totalLessons: 18,
        expectedLessonNow: 9,
        termLabel: 'الفصل الدراسي الأول',
      },
    ],
    quickNotes: [
      {
        id: 'QN-1',
        teacherId: 'EMP-129',
        classCode: '2/ث - أ',
        text: 'اختبار شفهي قصير للطلاب المتعثرين في بداية الحصة القادمة',
        done: false,
        createdAt: '2026-12-16',
      },
      {
        id: 'QN-2',
        teacherId: 'EMP-129',
        classCode: '1/ث - أ',
        text: 'إحضار مسطرة الرسم البياني لشرح الدرس الجديد',
        done: false,
        createdAt: '2026-12-16',
      },
    ],
    behaviorEvents: [
      {
        id: 'BE-1',
        studentId: 'ST-2110',
        classCode: '2/ث - أ',
        subjectKey: 'math',
        kind: 'star',
        date: '2026-12-15',
      },
      {
        id: 'BE-2',
        studentId: 'ST-2041',
        classCode: '2/ث - أ',
        subjectKey: 'math',
        kind: 'missing_hw',
        date: '2026-12-15',
      },
    ],
    allowTermExamEntry: false,
    periodAlertsEnabled: false,
    lastGsyncAt: null,
  };
}

class TeacherPortalStore {
  state: TeacherPortalState;
  private activeScopeKey: string = BASE_STORAGE_KEY;

  constructor() {
    this.state = this.load(BASE_STORAGE_KEY);
  }

  reloadForScope(workspaceId: string | null) {
    const nextKey = buildScopedKey(workspaceId);
    if (nextKey === this.activeScopeKey) return;
    this.activeScopeKey = nextKey;
    this.state = this.load(nextKey);
  }

  private load(storageKey: string): TeacherPortalState {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return createInitialTeacherState();
      }
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return createInitialTeacherState();
      const parsed = JSON.parse(raw) as Partial<TeacherPortalState>;
      const fallback = createInitialTeacherState();
      return {
        lessonLogs: Array.isArray(parsed.lessonLogs) ? parsed.lessonLogs : fallback.lessonLogs,
        curriculumPlans: Array.isArray(parsed.curriculumPlans)
          ? parsed.curriculumPlans
          : fallback.curriculumPlans,
        quickNotes: Array.isArray(parsed.quickNotes) ? parsed.quickNotes : fallback.quickNotes,
        behaviorEvents: Array.isArray(parsed.behaviorEvents)
          ? parsed.behaviorEvents
          : fallback.behaviorEvents,
        allowTermExamEntry: Boolean(parsed.allowTermExamEntry),
        periodAlertsEnabled: Boolean(parsed.periodAlertsEnabled),
        lastGsyncAt: typeof parsed.lastGsyncAt === 'string' ? parsed.lastGsyncAt : null,
      };
    } catch {
      return createInitialTeacherState();
    }
  }

  private persist() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(this.activeScopeKey, JSON.stringify(this.state));
      }
    } catch {
      // Ignore quota restrictions
    }
  }

  isTeacherMode(): boolean {
    const snap = cloudSync.snapshot;
    if (snap.user && !snap.isWorkspaceOwner && snap.activeRole === 'teacher') {
      return true;
    }
    return store.state.currentRole === 'teacher';
  }

  private resolveAllowTermExamEntry(activeUid?: string, activeStaffId?: string): boolean {
    const map = store.state.teacherSettings || {};
    if (activeUid && map[activeUid]) {
      return Boolean(map[activeUid].allowTermExamEntry);
    }
    if (activeStaffId && map[activeStaffId]) {
      return Boolean(map[activeStaffId].allowTermExamEntry);
    }
    return Boolean(this.state.allowTermExamEntry);
  }

  getActiveIdentity(): TeacherIdentity {
    const snap = cloudSync.snapshot;
    const activeMember = snap.user ? snap.activeMember : null;
    const impersonatingName = store.state.impersonating?.name || null;
    const baseIdentity = resolveTeacherIdentity({
      staff: store.state.staff,
      assignments: store.state.assignments,
      activeMember,
      impersonatingName,
      allowTermExamEntry: false,
    });
    const allowed = this.resolveAllowTermExamEntry(activeMember?.uid, baseIdentity.staffId);
    return {
      ...baseIdentity,
      allowTermExamEntry: allowed,
    };
  }

  getSyncedLessonLogs(): TeacherLessonLog[] {
    return store.state.teacherLessonLogs;
  }

  getSyncedQuickNotes(): TeacherQuickNote[] {
    return store.state.teacherNotes;
  }

  addLessonLog(entry: Omit<TeacherLessonLog, 'id'>): TeacherLessonLog {
    const item = store.saveTeacherLessonLog(entry);
    this.state.lessonLogs = [...store.state.teacherLessonLogs];
    this.persist();
    return item;
  }

  deleteLessonLog(id: string) {
    store.deleteTeacherLessonLog(id);
    this.state.lessonLogs = [...store.state.teacherLessonLogs];
    this.persist();
  }

  getOrCreatePlan(subjectKey: string, classCode: string): TeacherCurriculumPlan {
    const found = this.state.curriculumPlans.find(
      (p) => p.subjectKey === subjectKey && p.classCode === classCode
    );
    const cls = store.state.classes.find((c) => c.code === classCode);
    const gradeLevelIds = cls
      ? new Set(store.state.gradeLevels.filter((g) => g.legacyGradeNum === cls.gradeNum).map((g) => g.id))
      : null;
    const bySubject = store.state.curriculumUnits.filter((u) => u.subjectKey === subjectKey);
    const byGrade =
      gradeLevelIds && gradeLevelIds.size > 0
        ? bySubject.filter((u) => gradeLevelIds.has(u.gradeLevelId))
        : [];
    const matchingUnits = byGrade.length > 0 ? byGrade : bySubject;
    const rawTotal = matchingUnits.reduce(
      (sum, u) => sum + (Array.isArray(u.lessons) ? u.lessons.length : 0),
      0
    );
    const derivedTotal = rawTotal > 0 ? rawTotal : 20;
    const derivedCompleted = matchingUnits.reduce(
      (sum, u) =>
        sum + (Array.isArray(u.lessons) ? u.lessons.filter((l) => l.status === 'completed').length : 0),
      0
    );
    const hasLiveLessons = rawTotal > 0;
    if (found) {
      return {
        ...found,
        totalLessons: hasLiveLessons ? derivedTotal : found.totalLessons,
        expectedLessonNow: hasLiveLessons
          ? Math.max(derivedCompleted, found.expectedLessonNow)
          : found.expectedLessonNow,
      };
    }
    return {
      subjectKey,
      classCode,
      totalLessons: derivedTotal,
      expectedLessonNow: Math.max(1, derivedCompleted || 8),
      termLabel: 'الفصل الدراسي الأول',
    };
  }

  updatePlan(plan: TeacherCurriculumPlan) {
    const idx = this.state.curriculumPlans.findIndex(
      (p) => p.subjectKey === plan.subjectKey && p.classCode === plan.classCode
    );
    if (idx >= 0) {
      this.state.curriculumPlans[idx] = plan;
    } else {
      this.state.curriculumPlans.push(plan);
    }
    this.persist();
  }

  addQuickNote(teacherId: string, classCode: string, text: string): TeacherQuickNote {
    const item = store.saveTeacherNote(teacherId, classCode, text);
    this.state.quickNotes = [...store.state.teacherNotes];
    this.persist();
    return item;
  }

  toggleQuickNote(id: string) {
    store.toggleTeacherNote(id);
    this.state.quickNotes = [...store.state.teacherNotes];
    this.persist();
  }

  deleteQuickNote(id: string) {
    store.deleteTeacherNote(id);
    this.state.quickNotes = [...store.state.teacherNotes];
    this.persist();
  }

  recordBehaviorTag(params: {
    studentId: string;
    classCode: string;
    subjectKey: string;
    kind: BehaviorTagKind;
    date?: string;
    note?: string;
  }): TeacherBehaviorEvent {
    const dateStr = params.date || store.state.selectedAttendanceDate;
    const ev: TeacherBehaviorEvent = {
      id: `BE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      studentId: params.studentId,
      classCode: params.classCode,
      subjectKey: params.subjectKey,
      kind: params.kind,
      date: dateStr,
      note: params.note,
    };
    this.state.behaviorEvents.unshift(ev);
    this.persist();

    // Mirror into official studentBehaviors (cloud-synced and visible on Student Profile)
    const identity = this.getActiveIdentity();
    const subjectName =
      store.state.subjects.find((s) => s.key === params.subjectKey)?.name || params.subjectKey;
    const labelMap: Record<BehaviorTagKind, { title: string; kind: 'positive' | 'disciplinary'; category: string; points: number }> = {
      star: {
        title: `مشاركة وتفاعل متميز في حصة ${subjectName}`,
        kind: 'positive',
        category: 'مشاركة وتميّز صفي',
        points: 2,
      },
      forgot_book: {
        title: `نسيان الكتاب المدرسي لمادة ${subjectName}`,
        kind: 'disciplinary',
        category: 'انضباط ومستلزمات',
        points: 1,
      },
      missing_hw: {
        title: `عدم إنجاز الواجب المنزلي لمادة ${subjectName}`,
        kind: 'disciplinary',
        category: 'متابعة الواجبات',
        points: 1,
      },
      noise: {
        title: `ملاحظة سلوكية / تشتيت أثناء حصة ${subjectName}`,
        kind: 'disciplinary',
        category: 'سلوك صفي',
        points: 2,
      },
    };
    const meta = labelMap[params.kind];
    store.addStudentBehaviorRecord({
      studentId: params.studentId,
      kind: meta.kind,
      category: meta.category,
      title: meta.title,
      points: meta.points,
      date: dateStr,
      recordedBy: identity.displayName,
      notes: params.note || `شعبة ${params.classCode}`,
    });

    return ev;
  }

  getStudentTagCounts(studentId: string, subjectKey: string): Record<BehaviorTagKind, number> {
    const counts: Record<BehaviorTagKind, number> = {
      star: 0,
      forgot_book: 0,
      noise: 0,
      missing_hw: 0,
    };
    const official = store.state.studentBehaviors[studentId] || [];
    const subjectName =
      store.state.subjects.find((s) => s.key === subjectKey)?.name || '';
    for (const rec of official) {
      if (subjectName && rec.title && !rec.title.includes(subjectName) && !rec.notes?.includes(subjectKey)) {
        continue;
      }
      if (rec.title.includes('نسيان الكتاب')) counts.forgot_book += 1;
      else if (rec.title.includes('الواجب')) counts.missing_hw += 1;
      else if (rec.title.includes('سلوكية') || rec.title.includes('تشتيت')) counts.noise += 1;
      else if (rec.kind === 'positive') counts.star += 1;
    }
    return counts;
  }

  setPeriodAlerts(enabled: boolean) {
    this.state.periodAlertsEnabled = enabled;
    this.persist();
  }

  markGsyncExported() {
    this.state.lastGsyncAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
      hour: '2-digit',
      minute: '2-digit',
    });
    this.persist();
  }
}

export const teacherPortalStore = new TeacherPortalStore();
