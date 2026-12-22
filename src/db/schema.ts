import {
  boolean,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Access & School Setup
export const schoolProfile = pgTable('school_profile', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  affiliationNo: text('affiliation_no').notNull(),
  board: text('board').notNull(),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  principalName: text('principal_name').notNull(),
  academicYear: text('academic_year').notNull(),
  attendanceLockHour: integer('attendance_lock_hour').notNull().default(16),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Unique account identifier
    email: text('email').notNull(),
    loginType: text('login_type').notNull().default('TEACHER'), // TEACHER | STUDENT | PARENT
    passwordHash: text('password_hash').notNull().default(''),
    displayName: text('display_name').notNull(),
    role: text('role').notNull().default('PARENT'), // SUPER_ADMIN | PRINCIPAL | TEACHER | STUDENT | PARENT
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until'),
    tokenVersion: integer('token_version').notNull().default(1),
    linkedStaffId: integer('linked_staff_id'),
    linkedStudentId: integer('linked_student_id'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [uniqueIndex('users_email_login_type_idx').on(table.email, table.loginType)],
);

export const accessGroups = pgTable('access_groups', {
  id: serial('id').primaryKey(),
  groupKey: text('group_key').notNull().unique(), // TEACHING | FEES_MANAGEMENT | OFFICE_MANAGEMENT | LIBRARY
  name: text('name').notNull(),
  description: text('description').notNull(),
});

export const userAccessGroups = pgTable(
  'user_access_groups',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupKey: text('group_key').notNull(), // TEACHING | FEES_MANAGEMENT | OFFICE_MANAGEMENT | LIBRARY
    assignedBy: text('assigned_by').notNull().default('system'),
    assignedAt: timestamp('assigned_at').defaultNow(),
  },
  (table) => [uniqueIndex('user_access_groups_unique_idx').on(table.userId, table.groupKey)],
);

export const otpCodes = pgTable('otp_codes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  loginType: text('login_type').notNull(), // TEACHER | STUDENT | PARENT
  purpose: text('purpose').notNull(), // LOGIN | RECOVERY_VERIFY | NEW_EMAIL_VERIFY
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  attempts: integer('attempts').notNull().default(0),
  consumedAt: timestamp('consumed_at'),
  lastSentAt: timestamp('last_sent_at').notNull().defaultNow(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  module: text('module').notNull(),
  recordRef: text('record_ref').notNull(),
  details: text('details').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// 2. Academic Setup
export const schoolClasses = pgTable('school_classes', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  sortOrder: integer('sort_order').notNull().default(1),
  monthlyTuitionFee: numeric('monthly_tuition_fee', { precision: 12, scale: 2 }).notNull().default('2500.00'),
});

export const sections = pgTable(
  'sections',
  {
    id: serial('id').primaryKey(),
    classId: integer('class_id')
      .notNull()
      .references(() => schoolClasses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    roomNo: text('room_no').notNull(),
    classTeacherName: text('class_teacher_name').notNull(),
    capacity: integer('capacity').notNull().default(40),
  },
  (table) => [uniqueIndex('sections_class_name_idx').on(table.classId, table.name)],
);

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  maxMarks: integer('max_marks').notNull().default(100),
  passMarks: integer('pass_marks').notNull().default(33),
});

export const routineSlots = pgTable(
  'routine_slots',
  {
    id: serial('id').primaryKey(),
    sectionId: integer('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'cascade' }),
    dayOfWeek: text('day_of_week').notNull(), // Mon | Tue | Wed | Thu | Fri | Sat
    periodNo: integer('period_no').notNull(), // 1..6
    subjectId: integer('subject_id')
      .notNull()
      .references(() => subjects.id),
    teacherName: text('teacher_name').notNull(),
    roomNo: text('room_no').notNull(),
  },
  (table) => [
    uniqueIndex('routine_section_day_period_idx').on(
      table.sectionId,
      table.dayOfWeek,
      table.periodNo,
    ),
  ],
);

export const gradeRules = pgTable('grade_rules', {
  id: serial('id').primaryKey(),
  grade: text('grade').notNull().unique(),
  minPercent: numeric('min_percent', { precision: 5, scale: 2 }).notNull(),
  maxPercent: numeric('max_percent', { precision: 5, scale: 2 }).notNull(),
  gradePoint: numeric('grade_point', { precision: 4, scale: 1 }).notNull(),
  remark: text('remark').notNull(),
});

// 3. Transport (referenced by students)
export const transportRoutes = pgTable('transport_routes', {
  id: serial('id').primaryKey(),
  routeCode: text('route_code').notNull().unique(),
  routeName: text('route_name').notNull(),
  driverName: text('driver_name').notNull(),
  driverPhone: text('driver_phone').notNull(),
  vehicleNo: text('vehicle_no').notNull(),
  stops: text('stops').notNull(),
  monthlyFee: numeric('monthly_fee', { precision: 12, scale: 2 }).notNull().default('900.00'),
});

// 4. People (PIMS)
export const students = pgTable('students', {
  id: serial('id').primaryKey(),
  admissionNo: text('admission_no').notNull().unique(),
  fullName: text('full_name').notNull(),
  gender: text('gender').notNull(),
  dob: text('dob').notNull(),
  bloodGroup: text('blood_group').notNull().default('O+'),
  classId: integer('class_id')
    .notNull()
    .references(() => schoolClasses.id),
  sectionId: integer('section_id')
    .notNull()
    .references(() => sections.id),
  rollNo: integer('roll_no').notNull().default(1),
  guardianName: text('guardian_name').notNull(),
  guardianPhone: text('guardian_phone').notNull(),
  guardianEmail: text('guardian_email').notNull().default(''),
  guardianRelation: text('guardian_relation').notNull().default('Father'),
  address: text('address').notNull(),
  admittedOn: text('admitted_on').notNull(),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | ALUMNI | TC_ISSUED
  concessionPercent: numeric('concession_percent', { precision: 5, scale: 2 }).notNull().default('0.00'),
  transportRouteId: integer('transport_route_id').references(() => transportRoutes.id),
  createdAt: timestamp('created_at').defaultNow(),
});

export const staff = pgTable('staff', {
  id: serial('id').primaryKey(),
  empCode: text('emp_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  department: text('department').notNull(),
  designation: text('designation').notNull(),
  role: text('role').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  dob: text('dob').notNull().default('1985-06-15'),
  qualification: text('qualification').notNull(),
  joinedOn: text('joined_on').notNull(),
  basicSalary: numeric('basic_salary', { precision: 12, scale: 2 }).notNull(),
  hra: numeric('hra', { precision: 12, scale: 2 }).notNull().default('0.00'),
  allowances: numeric('allowances', { precision: 12, scale: 2 }).notNull().default('0.00'),
  defaultDeductions: numeric('default_deductions', { precision: 12, scale: 2 }).notNull().default('0.00'),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | ON_LEAVE | INACTIVE
  createdAt: timestamp('created_at').defaultNow(),
});

export const leaveRequests = pgTable('leave_requests', {
  id: serial('id').primaryKey(),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id, { onDelete: 'cascade' }),
  leaveType: text('leave_type').notNull(), // Casual | Medical | Earned | LWP
  fromDate: text('from_date').notNull(),
  toDate: text('to_date').notNull(),
  days: integer('days').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED
  approvedBy: text('approved_by'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const transferCertificates = pgTable('transfer_certificates', {
  id: serial('id').primaryKey(),
  tcNo: text('tc_no').notNull().unique(),
  studentId: integer('student_id')
    .notNull()
    .references(() => students.id),
  reason: text('reason').notNull(),
  issuedOn: text('issued_on').notNull(),
  duesCleared: boolean('dues_cleared').notNull().default(false),
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | ISSUED
  approvedBy: text('approved_by'),
  copyCount: integer('copy_count').notNull().default(1),
  remarks: text('remarks').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

// 5. Attendance & Calendar
export const holidays = pgTable('holidays', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  holidayDate: text('holiday_date').notNull().unique(), // YYYY-MM-DD
  category: text('category').notNull().default('Public Holiday'),
});

export const studentAttendance = pgTable(
  'student_attendance',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    sectionId: integer('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'cascade' }),
    attendanceDate: text('attendance_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull(), // PRESENT | ABSENT | LATE | LEAVE
    markedBy: text('marked_by').notNull(),
    editReason: text('edit_reason'),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('student_attendance_unique_idx').on(table.studentId, table.attendanceDate),
  ],
);

export const staffAttendance = pgTable(
  'staff_attendance',
  {
    id: serial('id').primaryKey(),
    staffId: integer('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    attendanceDate: text('attendance_date').notNull(),
    status: text('status').notNull(), // PRESENT | ABSENT | HALF_DAY | LEAVE
    inTime: text('in_time').default('08:15'),
    outTime: text('out_time').default('14:45'),
  },
  (table) => [uniqueIndex('staff_attendance_unique_idx').on(table.staffId, table.attendanceDate)],
);

// 6. Exams & Results
export const exams = pgTable('exams', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  term: text('term').notNull(),
  academicYear: text('academic_year').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  stage: text('stage').notNull().default('DRAFT'), // DRAFT | VERIFIED | PUBLISHED
  weightage: integer('weightage').notNull().default(100),
});

export const marks = pgTable(
  'marks',
  {
    id: serial('id').primaryKey(),
    examId: integer('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    marksObtained: numeric('marks_obtained', { precision: 6, scale: 2 }).notNull().default('0.00'),
    maxMarks: integer('max_marks').notNull().default(100),
    isAbsent: boolean('is_absent').notNull().default(false),
    remark: text('remark').notNull().default(''),
    updatedBy: text('updated_by').notNull(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('marks_exam_student_subject_idx').on(
      table.examId,
      table.studentId,
      table.subjectId,
    ),
  ],
);

// 7. Fees, Accounts & Payroll
export const feeHeads = pgTable('fee_heads', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  frequency: text('frequency').notNull(), // Monthly | Term | Annual | One-Time
  defaultAmount: numeric('default_amount', { precision: 12, scale: 2 }).notNull(),
  description: text('description').notNull().default(''),
});

export const feeInvoices = pgTable('fee_invoices', {
  id: serial('id').primaryKey(),
  invoiceNo: text('invoice_no').notNull().unique(),
  studentId: integer('student_id')
    .notNull()
    .references(() => students.id),
  periodLabel: text('period_label').notNull(),
  dueDate: text('due_date').notNull(),
  tuitionAmount: numeric('tuition_amount', { precision: 12, scale: 2 }).notNull(),
  transportAmount: numeric('transport_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  otherAmount: numeric('other_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  concessionAmount: numeric('concession_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  lateFineAmount: numeric('late_fine_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  status: text('status').notNull().default('UNPAID'), // UNPAID | PARTIAL | PAID | CANCELLED
  createdAt: timestamp('created_at').defaultNow(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  receiptNo: text('receipt_no').notNull().unique(),
  invoiceId: integer('invoice_id')
    .notNull()
    .references(() => feeInvoices.id),
  studentId: integer('student_id')
    .notNull()
    .references(() => students.id),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  paymentMode: text('payment_mode').notNull(), // CASH | CHEQUE | UPI | BANK_TRANSFER
  referenceNo: text('reference_no').notNull().default(''),
  paymentDate: text('payment_date').notNull(),
  collectedBy: text('collected_by').notNull(),
  isReversal: boolean('is_reversal').notNull().default(false),
  reversedPaymentId: integer('reversed_payment_id'),
  reversalReason: text('reversal_reason'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const vouchers = pgTable('vouchers', {
  id: serial('id').primaryKey(),
  voucherNo: text('voucher_no').notNull().unique(),
  voucherType: text('voucher_type').notNull(), // RECEIPT | PAYMENT | EXPENSE
  category: text('category').notNull(),
  accountName: text('account_name').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  voucherDate: text('voucher_date').notNull(),
  partyName: text('party_name').notNull(),
  narration: text('narration').notNull(),
  createdBy: text('created_by').notNull(),
  isReversal: boolean('is_reversal').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

export const payrollRuns = pgTable('payroll_runs', {
  id: serial('id').primaryKey(),
  monthLabel: text('month_label').notNull().unique(), // YYYY-MM
  processedBy: text('processed_by').notNull(),
  totalGross: numeric('total_gross', { precision: 12, scale: 2 }).notNull(),
  totalDeductions: numeric('total_deductions', { precision: 12, scale: 2 }).notNull(),
  totalNet: numeric('total_net', { precision: 12, scale: 2 }).notNull(),
  status: text('status').notNull().default('DRAFT'), // DRAFT | APPROVED | PAID
  approvedBy: text('approved_by'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const payslips = pgTable('payslips', {
  id: serial('id').primaryKey(),
  runId: integer('run_id')
    .notNull()
    .references(() => payrollRuns.id, { onDelete: 'cascade' }),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  basicSalary: numeric('basic_salary', { precision: 12, scale: 2 }).notNull(),
  hra: numeric('hra', { precision: 12, scale: 2 }).notNull(),
  allowances: numeric('allowances', { precision: 12, scale: 2 }).notNull(),
  lwpDays: integer('lwp_days').notNull().default(0),
  lwpDeduction: numeric('lwp_deduction', { precision: 12, scale: 2 }).notNull().default('0.00'),
  otherDeductions: numeric('other_deductions', { precision: 12, scale: 2 }).notNull().default('0.00'),
  netPay: numeric('net_pay', { precision: 12, scale: 2 }).notNull(),
});

// 8. Communication & Supporting Modules
export const notices = pgTable('notices', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  targetRole: text('target_role').notNull().default('ALL'), // ALL | PARENT | TEACHER | STAFF
  targetClassId: integer('target_class_id').references(() => schoolClasses.id),
  publishedBy: text('published_by').notNull(),
  publishedAt: timestamp('published_at').defaultNow(),
});

export const messageLogs = pgTable('message_logs', {
  id: serial('id').primaryKey(),
  channel: text('channel').notNull(), // SMS | EMAIL
  templateName: text('template_name').notNull(),
  recipientName: text('recipient_name').notNull(),
  recipientContact: text('recipient_contact').notNull(),
  messageBody: text('message_body').notNull(),
  status: text('status').notNull().default('LOGGED_TEST'), // LOGGED_TEST | SENT
  createdAt: timestamp('created_at').defaultNow(),
});

export const books = pgTable('books', {
  id: serial('id').primaryKey(),
  accessionNo: text('accession_no').notNull().unique(),
  isbn: text('isbn').notNull(),
  title: text('title').notNull(),
  author: text('author').notNull(),
  category: text('category').notNull(),
  totalCopies: integer('total_copies').notNull().default(1),
  availableCopies: integer('available_copies').notNull().default(1),
  shelfNo: text('shelf_no').notNull(),
});

export const bookLoans = pgTable('book_loans', {
  id: serial('id').primaryKey(),
  bookId: integer('book_id')
    .notNull()
    .references(() => books.id),
  studentId: integer('student_id')
    .notNull()
    .references(() => students.id),
  issuedOn: text('issued_on').notNull(),
  dueDate: text('due_date').notNull(),
  returnedOn: text('returned_on'),
  fineAmount: numeric('fine_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  status: text('status').notNull().default('ISSUED'), // ISSUED | RETURNED
});

export const homework = pgTable('homework', {
  id: serial('id').primaryKey(),
  sectionId: integer('section_id')
    .notNull()
    .references(() => sections.id, { onDelete: 'cascade' }),
  subjectId: integer('subject_id')
    .notNull()
    .references(() => subjects.id),
  title: text('title').notNull(),
  instructions: text('instructions').notNull(),
  dueDate: text('due_date').notNull(),
  assignedBy: text('assigned_by').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});
