import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterOmniboxEntities,
  getEntityDomainMeta,
  getStaffCategoryFilterMatch,
  partitionStaffMembers,
  partitionStudents,
} from './entitySeparation';
import type { StaffMember, StudentRecord } from './types';

const sampleStaff: StaffMember[] = [
  {
    id: 'EMP-1',
    name: 'أ. فهد الدوسري',
    specialty: 'رياضيات',
    role: 'معلم',
    scope: 'ثانوي',
    salary: 120000,
    hrStatus: 'على رأس العمل',
    active: true,
    delegation: null,
    load: 18,
    maxLoad: 24,
    sessions: [],
  },
  {
    id: 'EMP-2',
    name: 'أ. أحمد السالم',
    specialty: 'محاسبة',
    role: 'محاسب مالي',
    scope: 'الإدارة',
    salary: 140000,
    hrStatus: 'مجاز',
    active: true,
    delegation: null,
    load: 0,
    maxLoad: 0,
    sessions: [],
  },
  {
    id: 'EMP-3',
    name: 'سعيد الحارس',
    specialty: 'أمن وحراسة',
    role: 'حارس',
    scope: 'المبنى',
    salary: 80000,
    hrStatus: 'موقوف',
    active: false,
    delegation: null,
    load: 0,
    maxLoad: 0,
    sessions: [],
  },
];

const sampleStudents: StudentRecord[] = [
  {
    id: 'ST-1',
    name: 'عمر طارق الحربي',
    gender: 'ذكر',
    dob: '2010-01-01',
    gradeNum: 11,
    grade: '2/ث - أ',
    branch: 'boys',
    status: 'مستجد',
    guardianName: 'طارق الحربي',
    guardianPhone: '777000111',
    medical: 'سليم',
    seat: 101,
    secret: 'S1',
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: 'خزانة أ',
    archiveDeadline: null,
    archiveOverdue: false,
  },
  {
    id: 'ST-2',
    name: 'سارة خالد المري',
    gender: 'أنثى',
    dob: '2010-02-02',
    gradeNum: 11,
    grade: '2/ث - ب',
    branch: 'girls',
    status: 'منقول',
    guardianName: 'خالد المري',
    guardianPhone: '777000222',
    medical: 'سليم',
    seat: null,
    secret: null,
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: 10,
    archiveLocation: 'خزانة ب',
    archiveDeadline: null,
    archiveOverdue: false,
  },
];

test('partitionStaffMembers separates teachers from administrative/support staff cleanly', () => {
  const res = partitionStaffMembers(sampleStaff);
  assert.equal(res.teachers.length, 1);
  assert.equal(res.teachers[0].id, 'EMP-1');
  assert.equal(res.adminAndSupport.length, 2);
  assert.equal(res.activeCount, 1);
  assert.equal(res.onLeaveCount, 1);
  assert.equal(res.suspendedOrEndedCount, 1);
  assert.equal(res.totalMonthlyBaseSalaries, 340000);
  assert.equal(res.teachersTotalLoad, 18);
  assert.equal(res.teachersTotalMaxLoad, 24);
});

test('partitionStudents separates active and isolated students by status and gender', () => {
  const res = partitionStudents(sampleStudents);
  assert.equal(res.active.length, 1);
  assert.equal(res.isolated.length, 1);
  assert.equal(res.boysActive.length, 1);
  assert.equal(res.girlsActive.length, 0);
});

test('filterOmniboxEntities strictly honors students vs staff scope', () => {
  const onlyStudents = filterOmniboxEntities({
    students: sampleStudents,
    staff: sampleStaff,
    query: '',
    scope: 'students',
  });
  assert.equal(onlyStudents.students.length, 2);
  assert.equal(onlyStudents.staff.length, 0);

  const onlyStaff = filterOmniboxEntities({
    students: sampleStudents,
    staff: sampleStaff,
    query: 'محاسب',
    scope: 'staff',
  });
  assert.equal(onlyStaff.students.length, 0);
  assert.equal(onlyStaff.staff.length, 1);
  assert.equal(onlyStaff.staff[0].id, 'EMP-2');
});

test('getEntityDomainMeta maps routes to clear student vs staff domains', () => {
  assert.equal(getEntityDomainMeta('students').domain, 'students');
  assert.equal(getEntityDomainMeta('studentProfile').domain, 'students');
  assert.equal(getEntityDomainMeta('attendance').domain, 'students');
  assert.equal(getEntityDomainMeta('staff').domain, 'staff');
  assert.equal(getEntityDomainMeta('staffProfile').domain, 'staff');
  assert.equal(getEntityDomainMeta('staffAttendance').domain, 'staff');
  assert.equal(getEntityDomainMeta('staffTimetable').domain, 'staff');
  assert.equal(getEntityDomainMeta('audit').domain, 'system');
  assert.equal(getStaffCategoryFilterMatch(sampleStaff[0], 'teachers'), true);
  assert.equal(getStaffCategoryFilterMatch(sampleStaff[1], 'teachers'), false);
  assert.equal(getStaffCategoryFilterMatch(sampleStaff[1], 'admin'), true);
});
