import type { AccessGroup, AppRole, LoginType } from './rbac.ts';

export interface SessionUser {
  id: number;
  email: string;
  loginType: LoginType;
  displayName: string;
  role: AppRole;
  accessGroups: AccessGroup[];
  mustChangePassword: boolean;
  linkedStaffId: number | null;
  linkedStudentId: number | null;
  active: boolean;
}

export interface SchoolProfileDTO {
  id: number;
  name: string;
  affiliationNo: string;
  board: string;
  address: string;
  phone: string;
  email: string;
  principalName: string;
  academicYear: string;
  attendanceLockHour: number;
}

export interface ClassDTO {
  id: number;
  name: string;
  sortOrder: number;
  monthlyTuitionFee: string;
}

export interface SectionDTO {
  id: number;
  classId: number;
  className: string;
  name: string;
  roomNo: string;
  classTeacherName: string;
  capacity: number;
  studentCount?: number;
}

export interface SubjectDTO {
  id: number;
  code: string;
  name: string;
  maxMarks: number;
  passMarks: number;
}

export interface GradeRuleDTO {
  id: number;
  grade: string;
  minPercent: string;
  maxPercent: string;
  gradePoint: string;
  remark: string;
}

export interface StudentDTO {
  id: number;
  admissionNo: string;
  fullName: string;
  gender: string;
  dob: string;
  bloodGroup: string;
  classId: number;
  className?: string;
  sectionId: number;
  sectionName?: string;
  rollNo: number;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  guardianRelation: string;
  address: string;
  admittedOn: string;
  status: string;
  concessionPercent: string;
  transportRouteId: number | null;
  routeName?: string | null;
}

export interface StaffDTO {
  id: number;
  empCode: string;
  fullName: string;
  department: string;
  designation: string;
  role: string;
  phone: string;
  email: string;
  dob: string;
  qualification: string;
  joinedOn: string;
  basicSalary: string;
  hra: string;
  allowances: string;
  defaultDeductions: string;
  status: string;
}

export interface DashboardSummaryDTO {
  totalStudents: number;
  activeStaff: number;
  todayAttendanceMarked: number;
  todayPresent: number;
  todayAbsent: number;
  todayFeeCollection: number;
  totalMonthCollection: number;
  totalFeeDues: number;
  pendingLeaves: number;
  pendingTCs: number;
  overdueBooks: number;
  recentNotices: Array<{
    id: number;
    title: string;
    body: string;
    targetRole: string;
    publishedBy: string;
    publishedAt: string;
  }>;
  recentPayments: Array<{
    id: number;
    receiptNo: string;
    studentName: string;
    admissionNo: string;
    amount: string;
    paymentMode: string;
    paymentDate: string;
    isReversal: boolean;
  }>;
  classStrength: Array<{
    className: string;
    count: number;
  }>;
  canSeeFinance: boolean;
}
