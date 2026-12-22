import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLog,
  bookLoans,
  books,
  exams,
  feeHeads,
  feeInvoices,
  gradeRules,
  holidays,
  homework,
  leaveRequests,
  marks,
  messageLogs,
  notices,
  payments,
  payrollRuns,
  payslips,
  routineSlots,
  schoolClasses,
  schoolProfile,
  sections,
  staff,
  staffAttendance,
  studentAttendance,
  students,
  subjects,
  transferCertificates,
  transportRoutes,
  vouchers,
} from './schema.ts';
import { getTodayISO, roundMoney, toMoneyString } from '../shared/rbac.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeedIfNeeded().catch((err) => {
    seedPromise = null;
    console.error('Seed check failed:', err);
  });
  return seedPromise;
}

function daysOffsetISO(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function runSeedIfNeeded(): Promise<void> {
  const existing = await db.select({ value: count() }).from(schoolProfile);
  if (Number(existing[0]?.value ?? 0) > 0) {
    return;
  }

  const today = getTodayISO();
  const yesterday = daysOffsetISO(-1);
  const twoDaysAgo = daysOffsetISO(-2);

  await db.insert(schoolProfile).values({
    name: 'Vidyashram Public School',
    affiliationNo: 'CBSE/1730492',
    board: 'CBSE',
    address: 'Plot 14, Institutional Area, Vaishali Nagar, Jaipur 302021',
    phone: '+91 141 235 4410',
    email: 'office@vidyashramjaipur.edu.in',
    principalName: 'Dr. Anjali Deshmukh',
    academicYear: '2026-27',
    attendanceLockHour: 16,
  });

  // Grade bands
  await db.insert(gradeRules).values([
    { grade: 'A1', minPercent: '91.00', maxPercent: '100.00', gradePoint: '10.0', remark: 'Outstanding' },
    { grade: 'A2', minPercent: '81.00', maxPercent: '90.99', gradePoint: '9.0', remark: 'Excellent' },
    { grade: 'B1', minPercent: '71.00', maxPercent: '80.99', gradePoint: '8.0', remark: 'Very Good' },
    { grade: 'B2', minPercent: '61.00', maxPercent: '70.99', gradePoint: '7.0', remark: 'Good' },
    { grade: 'C1', minPercent: '51.00', maxPercent: '60.99', gradePoint: '6.0', remark: 'Satisfactory' },
    { grade: 'C2', minPercent: '41.00', maxPercent: '50.99', gradePoint: '5.0', remark: 'Average' },
    { grade: 'D', minPercent: '33.00', maxPercent: '40.99', gradePoint: '4.0', remark: 'Pass' },
    { grade: 'E', minPercent: '0.00', maxPercent: '32.99', gradePoint: '0.0', remark: 'Needs Improvement' },
  ]);

  // Classes
  const classRows = await db
    .insert(schoolClasses)
    .values([
      { name: 'Class 6', sortOrder: 6, monthlyTuitionFee: '2400.00' },
      { name: 'Class 7', sortOrder: 7, monthlyTuitionFee: '2600.00' },
      { name: 'Class 8', sortOrder: 8, monthlyTuitionFee: '2800.00' },
      { name: 'Class 9', sortOrder: 9, monthlyTuitionFee: '3200.00' },
      { name: 'Class 10', sortOrder: 10, monthlyTuitionFee: '3600.00' },
    ])
    .returning();

  const classByName = new Map(classRows.map((c) => [c.name, c]));

  // Sections
  const sectionRows = await db
    .insert(sections)
    .values([
      { classId: classByName.get('Class 6')!.id, name: 'A', roomNo: '101', classTeacherName: 'Meenakshi Iyer', capacity: 40 },
      { classId: classByName.get('Class 7')!.id, name: 'A', roomNo: '102', classTeacherName: 'Rajesh Kulkarni', capacity: 40 },
      { classId: classByName.get('Class 8')!.id, name: 'A', roomNo: '201', classTeacherName: 'Sunita Sharma', capacity: 40 },
      { classId: classByName.get('Class 8')!.id, name: 'B', roomNo: '202', classTeacherName: 'Vikram Rathore', capacity: 40 },
      { classId: classByName.get('Class 9')!.id, name: 'A', roomNo: '203', classTeacherName: 'Kavita Nair', capacity: 40 },
      { classId: classByName.get('Class 9')!.id, name: 'B', roomNo: '204', classTeacherName: 'Harish Verma', capacity: 40 },
      { classId: classByName.get('Class 10')!.id, name: 'A', roomNo: '301', classTeacherName: 'Rajesh Kulkarni', capacity: 40 },
      { classId: classByName.get('Class 10')!.id, name: 'B', roomNo: '302', classTeacherName: 'Meenakshi Iyer', capacity: 40 },
    ])
    .returning();

  const secKey = (cName: string, sName: string) =>
    sectionRows.find((s) => s.classId === classByName.get(cName)!.id && s.name === sName)!;

  // Subjects
  const subjectRows = await db
    .insert(subjects)
    .values([
      { code: 'ENG', name: 'English', maxMarks: 100, passMarks: 33 },
      { code: 'MAT', name: 'Mathematics', maxMarks: 100, passMarks: 33 },
      { code: 'SCI', name: 'Science', maxMarks: 100, passMarks: 33 },
      { code: 'SST', name: 'Social Studies', maxMarks: 100, passMarks: 33 },
      { code: 'HIN', name: 'Hindi', maxMarks: 100, passMarks: 33 },
      { code: 'CSC', name: 'Computer Science', maxMarks: 100, passMarks: 33 },
    ])
    .returning();

  const subByCode = new Map(subjectRows.map((s) => [s.code, s]));

  // Routine for Class 10-A
  const sec10A = secKey('Class 10', 'A');
  const sec9A = secKey('Class 9', 'A');
  await db.insert(routineSlots).values([
    { sectionId: sec10A.id, dayOfWeek: 'Mon', periodNo: 1, subjectId: subByCode.get('MAT')!.id, teacherName: 'Rajesh Kulkarni', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Mon', periodNo: 2, subjectId: subByCode.get('SCI')!.id, teacherName: 'Kavita Nair', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Mon', periodNo: 3, subjectId: subByCode.get('ENG')!.id, teacherName: 'Meenakshi Iyer', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Mon', periodNo: 4, subjectId: subByCode.get('SST')!.id, teacherName: 'Sunita Sharma', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Tue', periodNo: 1, subjectId: subByCode.get('ENG')!.id, teacherName: 'Meenakshi Iyer', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Tue', periodNo: 2, subjectId: subByCode.get('MAT')!.id, teacherName: 'Rajesh Kulkarni', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Tue', periodNo: 3, subjectId: subByCode.get('CSC')!.id, teacherName: 'Vikram Rathore', roomNo: 'Lab-1' },
    { sectionId: sec10A.id, dayOfWeek: 'Tue', periodNo: 4, subjectId: subByCode.get('HIN')!.id, teacherName: 'Harish Verma', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Wed', periodNo: 1, subjectId: subByCode.get('SCI')!.id, teacherName: 'Kavita Nair', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Wed', periodNo: 2, subjectId: subByCode.get('SST')!.id, teacherName: 'Sunita Sharma', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Wed', periodNo: 3, subjectId: subByCode.get('MAT')!.id, teacherName: 'Rajesh Kulkarni', roomNo: '301' },
    { sectionId: sec10A.id, dayOfWeek: 'Wed', periodNo: 4, subjectId: subByCode.get('ENG')!.id, teacherName: 'Meenakshi Iyer', roomNo: '301' },
    { sectionId: sec9A.id, dayOfWeek: 'Mon', periodNo: 1, subjectId: subByCode.get('SCI')!.id, teacherName: 'Kavita Nair', roomNo: '203' },
    { sectionId: sec9A.id, dayOfWeek: 'Mon', periodNo: 2, subjectId: subByCode.get('MAT')!.id, teacherName: 'Rajesh Kulkarni', roomNo: '203' },
    { sectionId: sec9A.id, dayOfWeek: 'Mon', periodNo: 3, subjectId: subByCode.get('HIN')!.id, teacherName: 'Harish Verma', roomNo: '203' },
  ]);

  // Transport routes
  const routeRows = await db
    .insert(transportRoutes)
    .values([
      {
        routeCode: 'RT-01',
        routeName: 'Vaishali Nagar Loop',
        driverName: 'Mahendra Singh',
        driverPhone: '98290 44112',
        vehicleNo: 'RJ-14-PC-2041',
        stops: 'Amrapali Circle, Chitrakoot, Nursery Circle, School Campus',
        monthlyFee: '950.00',
      },
      {
        routeCode: 'RT-02',
        routeName: 'Malviya Nagar Express',
        driverName: 'Ramesh Choudhary',
        driverPhone: '98290 55218',
        vehicleNo: 'RJ-14-PC-3189',
        stops: 'Gaurav Tower, Calgiri Hospital, JLN Marg, School Campus',
        monthlyFee: '1200.00',
      },
      {
        routeCode: 'RT-03',
        routeName: 'Civil Lines Shuttle',
        driverName: 'Dinesh Yadav',
        driverPhone: '98290 66304',
        vehicleNo: 'RJ-14-PC-4092',
        stops: 'Sodala Metro, Civil Lines Crossing, C-Scheme, School Campus',
        monthlyFee: '850.00',
      },
    ])
    .returning();

  // Staff
  const staffRows = await db
    .insert(staff)
    .values([
      { empCode: 'EMP-001', fullName: 'Dr. Anjali Deshmukh', department: 'Administration', designation: 'Principal', role: 'PRINCIPAL', phone: '98290 11001', email: 'principal@vidyashramjaipur.edu.in', qualification: 'Ph.D., M.Ed.', joinedOn: '2016-04-01', basicSalary: '72000.00', hra: '14400.00', allowances: '8000.00', defaultDeductions: '6400.00', status: 'ACTIVE' },
      { empCode: 'EMP-002', fullName: 'Rajesh Kulkarni', department: 'Mathematics', designation: 'Senior PGT Teacher', role: 'TEACHER', phone: '98290 11002', email: 'r.kulkarni@vidyashramjaipur.edu.in', qualification: 'M.Sc. Maths, B.Ed.', joinedOn: '2018-07-10', basicSalary: '48000.00', hra: '9600.00', allowances: '4000.00', defaultDeductions: '4200.00', status: 'ACTIVE' },
      { empCode: 'EMP-003', fullName: 'Kavita Nair', department: 'Science', designation: 'PGT Physics', role: 'TEACHER', phone: '98290 11003', email: 'k.nair@vidyashramjaipur.edu.in', qualification: 'M.Sc. Physics, B.Ed.', joinedOn: '2019-06-15', basicSalary: '46000.00', hra: '9200.00', allowances: '3500.00', defaultDeductions: '3900.00', status: 'ACTIVE' },
      { empCode: 'EMP-004', fullName: 'Meenakshi Iyer', department: 'English', designation: 'TGT English', role: 'TEACHER', phone: '98290 11004', email: 'm.iyer@vidyashramjaipur.edu.in', qualification: 'M.A. English, B.Ed.', joinedOn: '2020-04-06', basicSalary: '40000.00', hra: '8000.00', allowances: '3000.00', defaultDeductions: '3400.00', status: 'ACTIVE' },
      { empCode: 'EMP-005', fullName: 'Sunita Sharma', department: 'Humanities', designation: 'TGT Social Studies', role: 'TEACHER', phone: '98290 11005', email: 's.sharma@vidyashramjaipur.edu.in', qualification: 'M.A. History, B.Ed.', joinedOn: '2021-04-01', basicSalary: '38000.00', hra: '7600.00', allowances: '2500.00', defaultDeductions: '3100.00', status: 'ACTIVE' },
      { empCode: 'EMP-006', fullName: 'Vikram Rathore', department: 'Computer Science', designation: 'Computer Instructor', role: 'TEACHER', phone: '98290 11006', email: 'v.rathore@vidyashramjaipur.edu.in', qualification: 'MCA', joinedOn: '2021-08-01', basicSalary: '39000.00', hra: '7800.00', allowances: '3000.00', defaultDeductions: '3200.00', status: 'ACTIVE' },
      { empCode: 'EMP-007', fullName: 'Sanjay Agrawal', department: 'Accounts', designation: 'Senior Accountant', role: 'ACCOUNTANT', phone: '98290 11007', email: 'accounts@vidyashramjaipur.edu.in', qualification: 'M.Com., Tally', joinedOn: '2017-05-12', basicSalary: '42000.00', hra: '8400.00', allowances: '3000.00', defaultDeductions: '3600.00', status: 'ACTIVE' },
      { empCode: 'EMP-008', fullName: 'Neha Joshi', department: 'Administration', designation: 'Office Clerk', role: 'OFFICE_CLERK', phone: '98290 11008', email: 'clerk@vidyashramjaipur.edu.in', qualification: 'B.Com.', joinedOn: '2022-04-01', basicSalary: '26000.00', hra: '5200.00', allowances: '1800.00', defaultDeductions: '2100.00', status: 'ACTIVE' },
      { empCode: 'EMP-009', fullName: 'Harish Verma', department: 'Languages', designation: 'TGT Hindi', role: 'TEACHER', phone: '98290 11009', email: 'h.verma@vidyashramjaipur.edu.in', qualification: 'M.A. Hindi, B.Ed.', joinedOn: '2019-07-01', basicSalary: '37000.00', hra: '7400.00', allowances: '2000.00', defaultDeductions: '2900.00', status: 'ACTIVE' },
      { empCode: 'EMP-010', fullName: 'Pradeep Mishra', department: 'Library', designation: 'Librarian', role: 'LIBRARIAN', phone: '98290 11010', email: 'library@vidyashramjaipur.edu.in', qualification: 'M.Lib.Sc.', joinedOn: '2020-07-15', basicSalary: '31000.00', hra: '6200.00', allowances: '2000.00', defaultDeductions: '2500.00', status: 'ACTIVE' },
    ])
    .returning();

  // Students (18 realistic records)
  const studentSeedData = [
    { adm: 'SD-2026-0101', name: 'Aarav Sharma', gender: 'Male', dob: '2011-04-12', blood: 'B+', cls: 'Class 10', sec: 'A', roll: 1, gName: 'Rakesh Sharma', gPhone: '98291 20101', gEmail: 'rakesh.sharma@mail.com', rel: 'Father', addr: '42 Chitrakoot Scheme, Jaipur', conc: '0.00', route: routeRows[0].id },
    { adm: 'SD-2026-0102', name: 'Ananya Verma', gender: 'Female', dob: '2011-08-23', blood: 'O+', cls: 'Class 10', sec: 'A', roll: 2, gName: 'Deepak Verma', gPhone: '98291 20102', gEmail: 'deepak.verma@mail.com', rel: 'Father', addr: '18 Malviya Nagar, Sector 4', conc: '10.00', route: routeRows[1].id },
    { adm: 'SD-2026-0103', name: 'Rohan Mehta', gender: 'Male', dob: '2011-01-30', blood: 'A+', cls: 'Class 10', sec: 'A', roll: 3, gName: 'Sandeep Mehta', gPhone: '98291 20103', gEmail: 's.mehta@mail.com', rel: 'Father', addr: '7 Civil Lines, Jaipur', conc: '0.00', route: routeRows[2].id },
    { adm: 'SD-2026-0104', name: 'Priya Singh', gender: 'Female', dob: '2011-06-15', blood: 'AB+', cls: 'Class 10', sec: 'A', roll: 4, gName: 'Manoj Singh', gPhone: '98291 20104', gEmail: 'manoj.singh@mail.com', rel: 'Father', addr: '103 Vaishali Nagar', conc: '0.00', route: routeRows[0].id },
    { adm: 'SD-2026-0105', name: 'Kabir Malhotra', gender: 'Male', dob: '2011-11-05', blood: 'O-', cls: 'Class 10', sec: 'A', roll: 5, gName: 'Alok Malhotra', gPhone: '98291 20105', gEmail: 'alok.m@mail.com', rel: 'Father', addr: '55 C-Scheme, Jaipur', conc: '0.00', route: null },
    { adm: 'SD-2026-0106', name: 'Diya Agarwal', gender: 'Female', dob: '2011-09-19', blood: 'B+', cls: 'Class 10', sec: 'A', roll: 6, gName: 'Pankaj Agarwal', gPhone: '98291 20106', gEmail: 'pankaj.a@mail.com', rel: 'Father', addr: '29 Mansarovar, Sector 2', conc: '0.00', route: routeRows[1].id },
    { adm: 'SD-2026-0107', name: 'Ishaan Gupta', gender: 'Male', dob: '2012-03-08', blood: 'A+', cls: 'Class 9', sec: 'A', roll: 1, gName: 'Amit Gupta', gPhone: '98291 20107', gEmail: 'amit.gupta@mail.com', rel: 'Father', addr: '64 Nursery Circle, Vaishali', conc: '0.00', route: routeRows[0].id },
    { adm: 'SD-2026-0108', name: 'Saanvi Joshi', gender: 'Female', dob: '2012-07-14', blood: 'O+', cls: 'Class 9', sec: 'A', roll: 2, gName: 'Rekha Joshi', gPhone: '98291 20108', gEmail: 'rekha.j@mail.com', rel: 'Mother', addr: '12 Sodala, Jaipur', conc: '15.00', route: routeRows[2].id },
    { adm: 'SD-2026-0109', name: 'Vivaan Patel', gender: 'Male', dob: '2012-10-22', blood: 'B-', cls: 'Class 9', sec: 'A', roll: 3, gName: 'Nitin Patel', gPhone: '98291 20109', gEmail: 'nitin.p@mail.com', rel: 'Father', addr: '88 JLN Marg, Jaipur', conc: '0.00', route: routeRows[1].id },
    { adm: 'SD-2026-0110', name: 'Meera Nair', gender: 'Female', dob: '2012-02-11', blood: 'A+', cls: 'Class 9', sec: 'A', roll: 4, gName: 'Suresh Nair', gPhone: '98291 20110', gEmail: 'suresh.n@mail.com', rel: 'Father', addr: '91 Bapu Nagar, Jaipur', conc: '0.00', route: null },
    { adm: 'SD-2026-0111', name: 'Arjun Rathore', gender: 'Male', dob: '2012-05-27', blood: 'O+', cls: 'Class 9', sec: 'B', roll: 1, gName: 'Devendra Rathore', gPhone: '98291 20111', gEmail: 'dev.r@mail.com', rel: 'Father', addr: '19 Khatipura Road, Jaipur', conc: '0.00', route: routeRows[0].id },
    { adm: 'SD-2026-0112', name: 'Tanvi Saxena', gender: 'Female', dob: '2013-01-17', blood: 'AB+', cls: 'Class 8', sec: 'A', roll: 1, gName: 'Prashant Saxena', gPhone: '98291 20112', gEmail: 'p.saxena@mail.com', rel: 'Father', addr: '77 Shyam Nagar, Jaipur', conc: '0.00', route: routeRows[2].id },
    { adm: 'SD-2026-0113', name: 'Aditya Tiwari', gender: 'Male', dob: '2013-09-03', blood: 'B+', cls: 'Class 8', sec: 'A', roll: 2, gName: 'Vinod Tiwari', gPhone: '98291 20113', gEmail: 'vinod.t@mail.com', rel: 'Father', addr: '33 Gopalpura, Jaipur', conc: '0.00', route: routeRows[1].id },
    { adm: 'SD-2026-0114', name: 'Kavya Jain', gender: 'Female', dob: '2013-12-19', blood: 'O+', cls: 'Class 8', sec: 'B', roll: 1, gName: 'Rishabh Jain', gPhone: '98291 20114', gEmail: 'rishabh.j@mail.com', rel: 'Father', addr: '48 Tonk Road, Jaipur', conc: '5.00', route: null },
    { adm: 'SD-2026-0115', name: 'Siddharth Rao', gender: 'Male', dob: '2014-04-28', blood: 'A+', cls: 'Class 7', sec: 'A', roll: 1, gName: 'Kishore Rao', gPhone: '98291 20115', gEmail: 'k.rao@mail.com', rel: 'Father', addr: '15 Raja Park, Jaipur', conc: '0.00', route: routeRows[1].id },
    { adm: 'SD-2026-0116', name: 'Nandini Bose', gender: 'Female', dob: '2014-08-06', blood: 'B+', cls: 'Class 7', sec: 'A', roll: 2, gName: 'Subhash Bose', gPhone: '98291 20116', gEmail: 's.bose@mail.com', rel: 'Father', addr: '62 Banipark, Jaipur', conc: '0.00', route: routeRows[2].id },
    { adm: 'SD-2026-0117', name: 'Devansh Kapoor', gender: 'Male', dob: '2015-03-14', blood: 'O+', cls: 'Class 6', sec: 'A', roll: 1, gName: 'Gaurav Kapoor', gPhone: '98291 20117', gEmail: 'g.kapoor@mail.com', rel: 'Father', addr: '21 Vaishali Nagar', conc: '0.00', route: routeRows[0].id },
    { adm: 'SD-2026-0118', name: 'Aanya Mishra', gender: 'Female', dob: '2015-10-09', blood: 'A-', cls: 'Class 6', sec: 'A', roll: 2, gName: 'Anil Mishra', gPhone: '98291 20118', gEmail: 'a.mishra@mail.com', rel: 'Father', addr: '36 Vidyadhar Nagar', conc: '0.00', route: null },
  ];

  const insertedStudents = await db
    .insert(students)
    .values(
      studentSeedData.map((s) => ({
        admissionNo: s.adm,
        fullName: s.name,
        gender: s.gender,
        dob: s.dob,
        bloodGroup: s.blood,
        classId: classByName.get(s.cls)!.id,
        sectionId: secKey(s.cls, s.sec).id,
        rollNo: s.roll,
        guardianName: s.gName,
        guardianPhone: s.gPhone,
        guardianEmail: s.gEmail,
        guardianRelation: s.rel,
        address: s.addr,
        admittedOn: '2024-04-02',
        status: 'ACTIVE',
        concessionPercent: s.conc,
        transportRouteId: s.route,
      })),
    )
    .returning();

  // Holidays
  await db.insert(holidays).values([
    { title: 'Republic Day', holidayDate: '2026-01-26', category: 'National Holiday' },
    { title: 'Holi', holidayDate: '2026-03-04', category: 'Festival' },
    { title: 'Independence Day', holidayDate: '2026-08-15', category: 'National Holiday' },
    { title: 'Gandhi Jayanti', holidayDate: '2026-10-02', category: 'National Holiday' },
    { title: 'Diwali Break', holidayDate: '2026-11-09', category: 'Festival' },
    { title: 'Christmas Day', holidayDate: '2026-12-25', category: 'Public Holiday' },
  ]);

  // Student attendance (past 2 days + today for Class 10-A and 9-A)
  const attValues: Array<typeof studentAttendance.$inferInsert> = [];
  for (const stu of insertedStudents.slice(0, 10)) {
    attValues.push({
      studentId: stu.id,
      sectionId: stu.sectionId,
      attendanceDate: twoDaysAgo,
      status: stu.rollNo === 3 ? 'ABSENT' : 'PRESENT',
      markedBy: 'r.kulkarni@vidyashramjaipur.edu.in',
    });
    attValues.push({
      studentId: stu.id,
      sectionId: stu.sectionId,
      attendanceDate: yesterday,
      status: stu.rollNo === 5 ? 'LEAVE' : stu.rollNo === 3 ? 'ABSENT' : 'PRESENT',
      markedBy: 'r.kulkarni@vidyashramjaipur.edu.in',
    });
    attValues.push({
      studentId: stu.id,
      sectionId: stu.sectionId,
      attendanceDate: today,
      status: stu.rollNo === 4 ? 'ABSENT' : stu.rollNo === 2 ? 'LATE' : 'PRESENT',
      markedBy: 'r.kulkarni@vidyashramjaipur.edu.in',
    });
  }
  await db.insert(studentAttendance).values(attValues);

  // Staff attendance for today
  await db.insert(staffAttendance).values(
    staffRows.map((st, idx) => ({
      staffId: st.id,
      attendanceDate: today,
      status: idx === 4 ? 'LEAVE' : 'PRESENT',
      inTime: idx === 4 ? null : '08:10',
      outTime: idx === 4 ? null : '14:40',
    })),
  );

  // Leave requests
  await db.insert(leaveRequests).values([
    { staffId: staffRows[4].id, leaveType: 'Casual', fromDate: today, toDate: daysOffsetISO(1), days: 2, reason: 'Family function out of station', status: 'PENDING' },
    { staffId: staffRows[8].id, leaveType: 'Medical', fromDate: daysOffsetISO(3), toDate: daysOffsetISO(4), days: 2, reason: 'Dental surgery recovery', status: 'PENDING' },
    { staffId: staffRows[2].id, leaveType: 'Casual', fromDate: daysOffsetISO(-10), toDate: daysOffsetISO(-10), days: 1, reason: 'Personal work', status: 'APPROVED', approvedBy: 'Dr. Anjali Deshmukh' },
  ]);

  // Exams & marks
  const [midTerm, unitTest] = await db
    .insert(exams)
    .values([
      { name: 'Mid-Term Examination 2026', term: 'Term 1', academicYear: '2026-27', startDate: '2026-09-14', endDate: '2026-09-25', stage: 'PUBLISHED', weightage: 50 },
      { name: 'Unit Test II', term: 'Term 2', academicYear: '2026-27', startDate: '2026-12-10', endDate: '2026-12-16', stage: 'DRAFT', weightage: 20 },
    ])
    .returning();

  const marksRows: Array<typeof marks.$inferInsert> = [];
  const scoreGrid = [
    [92, 88, 95, 89, 86],
    [85, 79, 82, 91, 88],
    [68, 72, 65, 70, 74],
    [76, 84, 79, 81, 77],
    [54, 49, 58, 62, 60],
    [90, 94, 91, 88, 92],
  ];
  const coreSubjects = ['ENG', 'MAT', 'SCI', 'SST', 'HIN'];
  for (let i = 0; i < 6; i++) {
    const stu = insertedStudents[i];
    for (let j = 0; j < coreSubjects.length; j++) {
      const sub = subByCode.get(coreSubjects[j])!;
      marksRows.push({
        examId: midTerm.id,
        studentId: stu.id,
        subjectId: sub.id,
        marksObtained: toMoneyString(scoreGrid[i][j]),
        maxMarks: 100,
        isAbsent: false,
        remark: scoreGrid[i][j] >= 85 ? 'Commendable' : scoreGrid[i][j] >= 60 ? 'Consistent' : 'Practice needed',
        updatedBy: 'r.kulkarni@vidyashramjaipur.edu.in',
      });
    }
  }
  await db.insert(marks).values(marksRows);

  // Fee Heads
  await db.insert(feeHeads).values([
    { name: 'Tuition Fee', frequency: 'Monthly', defaultAmount: '3200.00', description: 'Class-wise academic instruction fee' },
    { name: 'Transport Fee', frequency: 'Monthly', defaultAmount: '950.00', description: 'Route-wise school bus charges' },
    { name: 'Computer & Science Lab', frequency: 'Term', defaultAmount: '1200.00', description: 'Practical lab upkeep and consumables' },
    { name: 'Examination Fee', frequency: 'Term', defaultAmount: '850.00', description: 'Term exam papers, admit card and evaluation' },
    { name: 'Annual Activity Fee', frequency: 'Annual', defaultAmount: '2500.00', description: 'Sports day, library & annual cultural events' },
  ]);

  // Invoices & Payments
  const routeFeeMap = new Map(routeRows.map((r) => [r.id, Number(r.monthlyFee)]));
  const classFeeMap = new Map(classRows.map((c) => [c.id, Number(c.monthlyTuitionFee)]));

  let receiptCounter = 1;
  for (let idx = 0; idx < insertedStudents.length; idx++) {
    const stu = insertedStudents[idx];
    const tuition = classFeeMap.get(stu.classId) ?? 2800;
    const transport = stu.transportRouteId ? routeFeeMap.get(stu.transportRouteId) ?? 0 : 0;
    const concPct = Number(stu.concessionPercent ?? 0);
    const concession = roundMoney((tuition * concPct) / 100);
    const lateFine = idx % 5 === 4 ? 150 : 0;
    const total = roundMoney(tuition + transport - concession + lateFine);
    const invNo = `INV-2026-${String(idx + 1).padStart(4, '0')}`;

    const mode = idx % 3 === 0 ? 'PAID' : idx % 3 === 1 ? 'PARTIAL' : 'UNPAID';
    const paid = mode === 'PAID' ? total : mode === 'PARTIAL' ? roundMoney(total * 0.5) : 0;

    const [inv] = await db
      .insert(feeInvoices)
      .values({
        invoiceNo: invNo,
        studentId: stu.id,
        periodLabel: 'December 2026',
        dueDate: '2026-12-15',
        tuitionAmount: toMoneyString(tuition),
        transportAmount: toMoneyString(transport),
        otherAmount: '0.00',
        concessionAmount: toMoneyString(concession),
        lateFineAmount: toMoneyString(lateFine),
        totalAmount: toMoneyString(total),
        paidAmount: toMoneyString(paid),
        status: mode,
      })
      .returning();

    if (paid > 0) {
      const payMode = idx % 4 === 0 ? 'UPI' : idx % 4 === 1 ? 'CASH' : idx % 4 === 2 ? 'BANK_TRANSFER' : 'CHEQUE';
      await db.insert(payments).values({
        receiptNo: `RCP-2026-${String(receiptCounter).padStart(4, '0')}`,
        invoiceId: inv.id,
        studentId: stu.id,
        amount: toMoneyString(paid),
        paymentMode: payMode,
        referenceNo: payMode === 'CASH' ? '' : payMode === 'UPI' ? `UTR${440100 + idx}` : `REF${880100 + idx}`,
        paymentDate: idx < 4 ? today : yesterday,
        collectedBy: 'accounts@vidyashramjaipur.edu.in',
        isReversal: false,
      });
      receiptCounter++;
    }
  }

  // Vouchers
  await db.insert(vouchers).values([
    { voucherNo: 'VCH-2026-0001', voucherType: 'EXPENSE', category: 'Utilities', accountName: 'Electricity & Water', amount: '18450.00', voucherDate: twoDaysAgo, partyName: 'Jaipur Vidyut Vitran Nigam', narration: 'November electricity bill for campus buildings', createdBy: 'accounts@vidyashramjaipur.edu.in' },
    { voucherNo: 'VCH-2026-0002', voucherType: 'EXPENSE', category: 'Transport Fuel', accountName: 'Diesel & Fleet Maintenance', amount: '12600.00', voucherDate: yesterday, partyName: 'Bharat Petroleum Station', narration: 'Diesel refill for school buses RT-01 to RT-03', createdBy: 'accounts@vidyashramjaipur.edu.in' },
    { voucherNo: 'VCH-2026-0003', voucherType: 'PAYMENT', category: 'Stationery & Lab', accountName: 'Academic Supplies', amount: '6250.00', voucherDate: today, partyName: 'Saraswati Lab Suppliers', narration: 'Physics lab reagents and glassware', createdBy: 'accounts@vidyashramjaipur.edu.in' },
    { voucherNo: 'VCH-2026-0004', voucherType: 'RECEIPT', category: 'Miscellaneous Income', accountName: 'Prospectus & Forms', amount: '4500.00', voucherDate: today, partyName: 'Admission Counter', narration: 'Sale of 15 admission prospectus booklets', createdBy: 'accounts@vidyashramjaipur.edu.in' },
  ]);

  // One prior payroll run (November 2026)
  let totalGross = 0;
  let totalDeductions = 0;
  let totalNet = 0;
  const slipItems = staffRows.map((st) => {
    const basic = Number(st.basicSalary);
    const hra = Number(st.hra);
    const allow = Number(st.allowances);
    const ded = Number(st.defaultDeductions);
    const gross = basic + hra + allow;
    const net = gross - ded;
    totalGross += gross;
    totalDeductions += ded;
    totalNet += net;
    return {
      staffId: st.id,
      basicSalary: toMoneyString(basic),
      hra: toMoneyString(hra),
      allowances: toMoneyString(allow),
      lwpDays: 0,
      lwpDeduction: '0.00',
      otherDeductions: toMoneyString(ded),
      netPay: toMoneyString(net),
    };
  });

  const [novRun] = await db
    .insert(payrollRuns)
    .values({
      monthLabel: '2026-11',
      processedBy: 'accounts@vidyashramjaipur.edu.in',
      totalGross: toMoneyString(totalGross),
      totalDeductions: toMoneyString(totalDeductions),
      totalNet: toMoneyString(totalNet),
      status: 'PAID',
      approvedBy: 'Dr. Anjali Deshmukh',
    })
    .returning();

  await db.insert(payslips).values(slipItems.map((item) => ({ ...item, runId: novRun.id })));

  // Transfer certificate (1 pending)
  await db.insert(transferCertificates).values({
    tcNo: 'TC-2026-001',
    studentId: insertedStudents[13].id,
    reason: 'Parent transferred to Pune',
    issuedOn: today,
    duesCleared: false,
    status: 'PENDING',
    copyCount: 1,
    remarks: 'Pending clearance of December fee balance',
  });

  // Notices
  await db.insert(notices).values([
    {
      title: 'Winter Vacation Schedule 2026–27',
      body: 'School will remain closed for winter break from 25 December 2026 to 5 January 2027. Classes resume on Wednesday, 6 January 2027 at 8:30 AM sharp.',
      targetRole: 'ALL',
      publishedBy: 'Dr. Anjali Deshmukh',
    },
    {
      title: 'Class 10 Pre-Board Timetable Released',
      body: 'Pre-Board examinations for Class 10 begin on 11 January 2027. Admit cards will be issued by class teachers after Term 2 fee clearance.',
      targetRole: 'PARENT',
      targetClassId: classByName.get('Class 10')!.id,
      publishedBy: 'Rajesh Kulkarni',
    },
    {
      title: 'Faculty Review Meeting — Friday 2:50 PM',
      body: 'All teaching staff are requested to attend the Term 2 syllabus completion review in the Conference Room after school hours.',
      targetRole: 'TEACHER',
      publishedBy: 'Dr. Anjali Deshmukh',
    },
    {
      title: 'Fee Submission Reminder for December 2026',
      body: 'Parents who have not cleared the December monthly fee instalment are requested to remit it at the accounts counter or via UPI to avoid late fee charges.',
      targetRole: 'PARENT',
      publishedBy: 'Sanjay Agrawal',
    },
  ]);

  // Message Logs (SMS test mode)
  await db.insert(messageLogs).values([
    { channel: 'SMS', templateName: 'ABSENCE_ALERT', recipientName: 'Manoj Singh', recipientContact: '98291 20104', messageBody: 'Dear Parent, Priya Singh (Class 10-A) was marked absent today. Please contact the school office if needed. - Vidyashram', status: 'LOGGED_TEST' },
    { channel: 'SMS', templateName: 'FEE_DUE', recipientName: 'Sandeep Mehta', recipientContact: '98291 20103', messageBody: 'Reminder: December 2026 fee invoice for Rohan Mehta (SD-2026-0103) is due. Kindly clear at the accounts desk. - Vidyashram', status: 'LOGGED_TEST' },
    { channel: 'EMAIL', templateName: 'RESULT_PUBLISHED', recipientName: 'Rakesh Sharma', recipientContact: 'rakesh.sharma@mail.com', messageBody: 'Mid-Term Examination 2026 results for Aarav Sharma are now published in the SchoolDesk Parent Portal.', status: 'LOGGED_TEST' },
  ]);

  // Library books & loans
  const bookRows = await db
    .insert(books)
    .values([
      { accessionNo: 'LIB-1001', isbn: '978-81-7450-634-4', title: 'Concepts of Physics Vol. 1', author: 'H. C. Verma', category: 'Science', totalCopies: 6, availableCopies: 4, shelfNo: 'S-12' },
      { accessionNo: 'LIB-1002', isbn: '978-0-14-342412-3', title: 'Wings of Fire', author: 'A. P. J. Abdul Kalam', category: 'Biography', totalCopies: 5, availableCopies: 4, shelfNo: 'B-04' },
      { accessionNo: 'LIB-1003', isbn: '978-81-291-1530-0', title: 'Malgudi Days', author: 'R. K. Narayan', category: 'Literature', totalCopies: 4, availableCopies: 4, shelfNo: 'L-08' },
      { accessionNo: 'LIB-1004', isbn: '978-81-7450-988-8', title: 'Mathematics Class 10 Reference', author: 'R. D. Sharma', category: 'Mathematics', totalCopies: 8, availableCopies: 7, shelfNo: 'M-02' },
      { accessionNo: 'LIB-1005', isbn: '978-0-19-947261-1', title: 'India After Gandhi', author: 'Ramachandra Guha', category: 'History', totalCopies: 3, availableCopies: 3, shelfNo: 'H-05' },
      { accessionNo: 'LIB-1006', isbn: '978-0-262-03384-8', title: 'Python Programming for Beginners', author: 'Sumita Arora', category: 'Computer Science', totalCopies: 5, availableCopies: 5, shelfNo: 'C-01' },
    ])
    .returning();

  await db.insert(bookLoans).values([
    { bookId: bookRows[0].id, studentId: insertedStudents[0].id, issuedOn: daysOffsetISO(-20), dueDate: daysOffsetISO(-6), status: 'ISSUED', fineAmount: '0.00' }, // overdue!
    { bookId: bookRows[0].id, studentId: insertedStudents[1].id, issuedOn: daysOffsetISO(-5), dueDate: daysOffsetISO(9), status: 'ISSUED', fineAmount: '0.00' },
    { bookId: bookRows[1].id, studentId: insertedStudents[6].id, issuedOn: daysOffsetISO(-4), dueDate: daysOffsetISO(10), status: 'ISSUED', fineAmount: '0.00' },
    { bookId: bookRows[3].id, studentId: insertedStudents[2].id, issuedOn: daysOffsetISO(-3), dueDate: daysOffsetISO(11), status: 'ISSUED', fineAmount: '0.00' },
  ]);

  // Homework
  await db.insert(homework).values([
    { sectionId: sec10A.id, subjectId: subByCode.get('MAT')!.id, title: 'Quadratic Equations Exercise 4.3', instructions: 'Solve questions 1 to 10 in your fair notebook. Show complete discriminant steps.', dueDate: daysOffsetISO(2), assignedBy: 'Rajesh Kulkarni' },
    { sectionId: sec10A.id, subjectId: subByCode.get('SCI')!.id, title: 'Ray Diagrams for Concave Mirrors', instructions: 'Draw neat labelled ray diagrams for all six object positions.', dueDate: daysOffsetISO(3), assignedBy: 'Kavita Nair' },
    { sectionId: sec10A.id, subjectId: subByCode.get('ENG')!.id, title: 'Formal Letter to Editor', instructions: 'Write a 150-word letter on rainwater harvesting in residential colonies.', dueDate: daysOffsetISO(4), assignedBy: 'Meenakshi Iyer' },
    { sectionId: sec9A.id, subjectId: subByCode.get('SCI')!.id, title: 'Laws of Motion Numericals', instructions: 'Complete page 128 back-exercise problems 1 to 6.', dueDate: daysOffsetISO(2), assignedBy: 'Kavita Nair' },
  ]);

  await db.insert(auditLog).values([
    { actorEmail: 'system@vidyashramjaipur.edu.in', actorRole: 'SYSTEM', action: 'SEED', module: 'admin', recordRef: '2026-27', details: 'Initialized academic year 2026-27 with classes, staff, students, fee heads and sample transactions.' },
    { actorEmail: 'r.kulkarni@vidyashramjaipur.edu.in', actorRole: 'TEACHER', action: 'PUBLISH', module: 'exams', recordRef: 'Mid-Term 2026', details: 'Published Term 1 Mid-Term examination marks for Class 10-A.' },
    { actorEmail: 'accounts@vidyashramjaipur.edu.in', actorRole: 'ACCOUNTANT', action: 'APPROVE', module: 'payroll', recordRef: '2026-11', details: 'Processed and disbursed November 2026 staff payroll.' },
  ]);
}
