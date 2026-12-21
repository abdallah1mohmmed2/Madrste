import { isStaffTeacher } from './staffProfileLogic';
import type {
  RouteId,
  StaffMember,
  StudentRecord,
  TeacherAssignment,
  TimetableSlot,
} from './types';

export type OmniboxScope = 'all' | 'students' | 'staff';

export type EntityDomain = 'students' | 'staff' | 'finance' | 'system';

export interface StaffPartitionSummary {
  teachers: StaffMember[];
  adminAndSupport: StaffMember[];
  activeCount: number;
  onLeaveCount: number;
  suspendedOrEndedCount: number;
  totalMonthlyBaseSalaries: number;
  teachersTotalLoad: number;
  teachersTotalMaxLoad: number;
}

export interface StudentPartitionSummary {
  active: StudentRecord[];
  isolated: StudentRecord[];
  boysActive: StudentRecord[];
  girlsActive: StudentRecord[];
}

export function partitionStaffMembers(
  staff: StaffMember[],
  assignments: TeacherAssignment[] = [],
  timetable: TimetableSlot[] = []
): StaffPartitionSummary {
  const teachers: StaffMember[] = [];
  const adminAndSupport: StaffMember[] = [];
  let activeCount = 0;
  let onLeaveCount = 0;
  let suspendedOrEndedCount = 0;
  let totalMonthlyBaseSalaries = 0;
  let teachersTotalLoad = 0;
  let teachersTotalMaxLoad = 0;

  for (const member of staff) {
    const teacher = isStaffTeacher(member, assignments, timetable);
    if (teacher) {
      teachers.push(member);
      teachersTotalLoad += member.load || 0;
      teachersTotalMaxLoad += member.maxLoad || 0;
    } else {
      adminAndSupport.push(member);
    }

    if (member.hrStatus === 'على رأس العمل' && member.active) {
      activeCount++;
    } else if (member.hrStatus === 'مجاز') {
      onLeaveCount++;
    } else {
      suspendedOrEndedCount++;
    }

    if (typeof member.salary === 'number' && Number.isFinite(member.salary)) {
      totalMonthlyBaseSalaries += member.salary;
    }
  }

  return {
    teachers,
    adminAndSupport,
    activeCount,
    onLeaveCount,
    suspendedOrEndedCount,
    totalMonthlyBaseSalaries,
    teachersTotalLoad,
    teachersTotalMaxLoad,
  };
}

export function partitionStudents(students: StudentRecord[]): StudentPartitionSummary {
  const active: StudentRecord[] = [];
  const isolated: StudentRecord[] = [];
  const boysActive: StudentRecord[] = [];
  const girlsActive: StudentRecord[] = [];

  for (const st of students) {
    const isIso = st.status === 'منقول' || st.status === 'مستبعد';
    if (isIso) {
      isolated.push(st);
    } else {
      active.push(st);
      if (st.gender === 'ذكر') boysActive.push(st);
      else girlsActive.push(st);
    }
  }

  return { active, isolated, boysActive, girlsActive };
}

export function filterOmniboxEntities(params: {
  students: StudentRecord[];
  staff: StaffMember[];
  query: string;
  scope: OmniboxScope;
}): { students: StudentRecord[]; staff: StaffMember[] } {
  const term = params.query.trim().toLowerCase();

  const students =
    params.scope === 'staff'
      ? []
      : params.students.filter(
          (s) =>
            !term ||
            s.name.toLowerCase().includes(term) ||
            s.id.toLowerCase().includes(term) ||
            s.grade.toLowerCase().includes(term) ||
            s.guardianPhone.includes(term) ||
            String(s.seat || '').includes(term)
        );

  const staff =
    params.scope === 'students'
      ? []
      : params.staff.filter(
          (u) =>
            !term ||
            u.name.toLowerCase().includes(term) ||
            u.id.toLowerCase().includes(term) ||
            u.role.toLowerCase().includes(term) ||
            u.specialty.toLowerCase().includes(term) ||
            (u.phone || '').includes(term)
        );

  return { students, staff };
}

export function getEntityDomainMeta(route: RouteId): {
  domain: EntityDomain;
  label: string;
} {
  switch (route) {
    case 'students':
    case 'gradesManagement':
    case 'teacherExamBuilder':
    case 'curriculumRoadmap':
    case 'subjectBooks':
    case 'studentProfile':
    case 'attendance':
    case 'parentComms':
    case 'gradebook':
    case 'control':
      return { domain: 'students', label: 'قسم شؤون الطلاب' };
    case 'staff':
    case 'staffProfile':
    case 'staffAttendance':
    case 'staffTimetable':
      return { domain: 'staff', label: 'قسم شؤون المدرسين والكادر' };
    case 'finance':
    case 'transport':
    case 'textbooks':
    case 'archive':
      return { domain: 'finance', label: 'المالية والخدمات والموارد' };
    default:
      return { domain: 'system', label: 'الإدارة والتقارير والحوكمة' };
  }
}

export function getStaffCategoryFilterMatch(
  member: StaffMember,
  filter: 'all' | 'teachers' | 'admin',
  assignments: TeacherAssignment[] = [],
  timetable: TimetableSlot[] = []
): boolean {
  if (filter === 'all') return true;
  const teacher = isStaffTeacher(member, assignments, timetable);
  return filter === 'teachers' ? teacher : !teacher;
}
