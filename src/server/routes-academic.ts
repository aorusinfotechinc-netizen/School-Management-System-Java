import { Router } from 'express';
import { and, asc, desc, eq, ilike, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  auditLog,
  bookLoans,
  books,
  exams,
  feeInvoices,
  gradeRules,
  holidays,
  leaveRequests,
  notices,
  payments,
  routineSlots,
  schoolClasses,
  schoolProfile,
  sections,
  staff,
  studentAttendance,
  students,
  subjects,
  transferCertificates,
  transportRoutes,
  userAccessGroups,
  users,
  vouchers,
} from '../db/schema.ts';
import {
  logAudit,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { hashPassword } from './auth-crypto.ts';
import {
  ALL_ACCESS_GROUPS,
  getTodayISO,
  hasPermission,
  roundMoney,
  toMoneyString,
  type AccessGroup,
} from '../shared/rbac.ts';

export const academicRouter = Router();

// Public-to-authenticated session endpoint
academicRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const u = req.appUser!;
  res.json({
    user: {
      id: u.id,
      email: u.email,
      loginType: u.loginType,
      displayName: u.displayName,
      role: u.effectiveRole,
      accessGroups: u.accessGroups,
      mustChangePassword: u.mustChangePassword,
      linkedStaffId: u.linkedStaffId,
      linkedStudentId: u.linkedStudentId,
      active: u.active,
    },
  });
});

// Dashboard summary
academicRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const today = getTodayISO();
    const role = req.appUser!.effectiveRole;

    const allStudents = await db.select().from(students).where(eq(students.status, 'ACTIVE'));
    const allClasses = await db.select().from(schoolClasses).orderBy(asc(schoolClasses.sortOrder));
    const allStaff = await db.select().from(staff).where(eq(staff.status, 'ACTIVE'));
    const todayAtt = await db
      .select()
      .from(studentAttendance)
      .where(eq(studentAttendance.attendanceDate, today));

    const pendingLeavesRows = await db
      .select()
      .from(leaveRequests)
      .where(eq(leaveRequests.status, 'PENDING'));
    const pendingTcRows = await db
      .select()
      .from(transferCertificates)
      .where(eq(transferCertificates.status, 'PENDING'));
    const activeLoans = await db.select().from(bookLoans).where(eq(bookLoans.status, 'ISSUED'));
    const overdueBooks = activeLoans.filter((l) => l.dueDate < today).length;

    const recentNotices = await db
      .select()
      .from(notices)
      .orderBy(desc(notices.publishedAt))
      .limit(5);

    const canSeeFinance = hasPermission(role, 'fees', 'view', req.appUser!.accessGroups);
    let todayFeeCollection = 0;
    let totalMonthCollection = 0;
    let totalFeeDues = 0;
    let recentPayments: Array<{
      id: number;
      receiptNo: string;
      studentName: string;
      admissionNo: string;
      amount: string;
      paymentMode: string;
      paymentDate: string;
      isReversal: boolean;
    }> = [];

    if (canSeeFinance) {
      const monthPrefix = today.slice(0, 7);
      const allPays = await db.select().from(payments).orderBy(desc(payments.createdAt));
      for (const p of allPays) {
        const amt = Number(p.amount);
        if (p.paymentDate === today) {
          todayFeeCollection += p.isReversal ? -amt : amt;
        }
        if (p.paymentDate.startsWith(monthPrefix)) {
          totalMonthCollection += p.isReversal ? -amt : amt;
        }
      }
      const allInvoices = await db.select().from(feeInvoices).where(ne(feeInvoices.status, 'CANCELLED'));
      for (const inv of allInvoices) {
        totalFeeDues += Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount));
      }

      const stuMap = new Map(allStudents.map((s) => [s.id, s]));
      recentPayments = allPays.slice(0, 6).map((p) => {
        const s = stuMap.get(p.studentId);
        return {
          id: p.id,
          receiptNo: p.receiptNo,
          studentName: s?.fullName ?? 'Student',
          admissionNo: s?.admissionNo ?? '—',
          amount: p.amount,
          paymentMode: p.paymentMode,
          paymentDate: p.paymentDate,
          isReversal: p.isReversal,
        };
      });
    }

    const classStrength = allClasses.map((c) => ({
      className: c.name,
      count: allStudents.filter((s) => s.classId === c.id).length,
    }));

    res.json({
      totalStudents: allStudents.length,
      activeStaff: allStaff.length,
      todayAttendanceMarked: todayAtt.length,
      todayPresent: todayAtt.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length,
      todayAbsent: todayAtt.filter((a) => a.status === 'ABSENT').length,
      todayFeeCollection: roundMoney(todayFeeCollection),
      totalMonthCollection: roundMoney(totalMonthCollection),
      totalFeeDues: roundMoney(totalFeeDues),
      pendingLeaves: pendingLeavesRows.length,
      pendingTCs: pendingTcRows.length,
      overdueBooks,
      recentNotices,
      recentPayments,
      classStrength,
      canSeeFinance,
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({ error: 'Unable to load dashboard summary.' });
  }
});

// Global search across students, staff, and notices
academicRouter.get('/search', requireAuth, async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) {
      res.json({ students: [], staff: [], notices: [] });
      return;
    }
    const pattern = `%${q}%`;
    const role = req.appUser!.effectiveRole;
    const groups = req.appUser!.accessGroups;

    const studentResults =
      role === 'PARENT' || role === 'STUDENT' || !hasPermission(role, 'students', 'view', groups)
        ? []
        : await db
            .select({
              id: students.id,
              admissionNo: students.admissionNo,
              fullName: students.fullName,
              guardianPhone: students.guardianPhone,
              status: students.status,
            })
            .from(students)
            .where(
              or(
                ilike(students.fullName, pattern),
                ilike(students.admissionNo, pattern),
                ilike(students.guardianName, pattern),
              ),
            )
            .limit(6);

    const staffResults = hasPermission(role, 'staff', 'view', groups)
      ? await db
          .select({
            id: staff.id,
            empCode: staff.empCode,
            fullName: staff.fullName,
            designation: staff.designation,
          })
          .from(staff)
          .where(or(ilike(staff.fullName, pattern), ilike(staff.empCode, pattern)))
          .limit(5)
      : [];

    const noticeResults = await db
      .select({ id: notices.id, title: notices.title, targetRole: notices.targetRole })
      .from(notices)
      .where(ilike(notices.title, pattern))
      .limit(5);

    res.json({ students: studentResults, staff: staffResults, notices: noticeResults });
  } catch (error) {
    console.error('Global search error:', error);
    res.status(500).json({ error: 'Search failed.' });
  }
});

// School profile
academicRouter.get('/profile', requireAuth, async (_req, res) => {
  try {
    const rows = await db.select().from(schoolProfile).limit(1);
    res.json({ profile: rows[0] ?? null });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({ error: 'Unable to load school profile.' });
  }
});

const profileSchema = z.object({
  name: z.string().min(2).max(160),
  affiliationNo: z.string().min(1).max(80),
  board: z.string().min(1).max(60),
  address: z.string().min(3).max(240),
  phone: z.string().min(5).max(40),
  email: z.string().email(),
  principalName: z.string().min(2).max(120),
  academicYear: z.string().min(4).max(20),
  attendanceLockHour: z.coerce.number().int().min(8).max(23),
});

academicRouter.put('/profile', requireAuth, requirePermission('admin', 'edit'), async (req: AuthRequest, res) => {
  try {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid school profile fields.' });
      return;
    }
    const existing = await db.select().from(schoolProfile).limit(1);
    let updated;
    if (existing.length > 0) {
      [updated] = await db
        .update(schoolProfile)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(schoolProfile.id, existing[0].id))
        .returning();
    } else {
      [updated] = await db.insert(schoolProfile).values(parsed.data).returning();
    }
    await logAudit(req, 'UPDATE', 'admin', 'school_profile', `Updated school profile for ${parsed.data.academicYear}`);
    res.json({ profile: updated });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Failed to save school profile.' });
  }
});

// Classes, Sections, Subjects
academicRouter.get('/academics/meta', requireAuth, async (_req, res) => {
  try {
    const allClasses = await db.select().from(schoolClasses).orderBy(asc(schoolClasses.sortOrder));
    const allSections = await db.select().from(sections).orderBy(asc(sections.name));
    const allSubjects = await db.select().from(subjects).orderBy(asc(subjects.name));
    const allGrades = await db.select().from(gradeRules).orderBy(desc(gradeRules.minPercent));
    const allStudents = await db.select().from(students).where(eq(students.status, 'ACTIVE'));

    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));
    const enrichedSections = allSections.map((s) => ({
      ...s,
      className: classMap.get(s.classId) ?? '',
      studentCount: allStudents.filter((stu) => stu.sectionId === s.id).length,
    }));

    res.json({
      classes: allClasses,
      sections: enrichedSections,
      subjects: allSubjects,
      gradeRules: allGrades,
    });
  } catch (error) {
    console.error('Academics meta error:', error);
    res.status(500).json({ error: 'Unable to load academic structure.' });
  }
});

academicRouter.post('/classes', requireAuth, requirePermission('admin', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        name: z.string().min(2).max(40),
        sortOrder: z.coerce.number().int().min(1).max(20),
        monthlyTuitionFee: z.coerce.number().min(0).max(500000),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid class details.' });
      return;
    }
    const [created] = await db
      .insert(schoolClasses)
      .values({
        name: parsed.data.name.trim(),
        sortOrder: parsed.data.sortOrder,
        monthlyTuitionFee: toMoneyString(parsed.data.monthlyTuitionFee),
      })
      .returning();
    await logAudit(req, 'CREATE', 'admin', created.name, `Added class with tuition ₹${created.monthlyTuitionFee}`);
    res.status(201).json({ schoolClass: created });
  } catch (error) {
    console.error('Create class error:', error);
    res.status(400).json({ error: 'Class already exists or data is invalid.' });
  }
});

academicRouter.post('/sections', requireAuth, requirePermission('admin', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        classId: z.coerce.number().int().positive(),
        name: z.string().min(1).max(10),
        roomNo: z.string().min(1).max(20),
        classTeacherName: z.string().min(2).max(100),
        capacity: z.coerce.number().int().min(5).max(100).default(40),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid section details.' });
      return;
    }
    const [created] = await db
      .insert(sections)
      .values({ ...parsed.data, name: parsed.data.name.trim().toUpperCase() })
      .returning();
    await logAudit(req, 'CREATE', 'admin', `${created.classId}-${created.name}`, `Created section in room ${created.roomNo}`);
    res.status(201).json({ section: created });
  } catch (error) {
    console.error('Create section error:', error);
    res.status(400).json({ error: 'Section already exists for this class.' });
  }
});

academicRouter.post('/subjects', requireAuth, requirePermission('admin', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        code: z.string().min(2).max(12),
        name: z.string().min(2).max(80),
        maxMarks: z.coerce.number().int().min(10).max(200).default(100),
        passMarks: z.coerce.number().int().min(1).max(150).default(33),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid subject details.' });
      return;
    }
    if (parsed.data.passMarks >= parsed.data.maxMarks) {
      res.status(400).json({ error: 'Pass marks must be less than maximum marks.' });
      return;
    }
    const [created] = await db
      .insert(subjects)
      .values({ ...parsed.data, code: parsed.data.code.trim().toUpperCase() })
      .returning();
    await logAudit(req, 'CREATE', 'admin', created.code, `Added subject ${created.name}`);
    res.status(201).json({ subject: created });
  } catch (error) {
    console.error('Create subject error:', error);
    res.status(400).json({ error: 'Subject code already exists.' });
  }
});

// Routine slots with teacher & room clash detection
academicRouter.get('/routine', requireAuth, async (req, res) => {
  try {
    const sectionId = Number(req.query.sectionId ?? 0);
    const rows = sectionId
      ? await db.select().from(routineSlots).where(eq(routineSlots.sectionId, sectionId))
      : await db.select().from(routineSlots);
    const allSubjects = await db.select().from(subjects);
    const subMap = new Map(allSubjects.map((s) => [s.id, s]));
    const enriched = rows.map((r) => ({
      ...r,
      subjectName: subMap.get(r.subjectId)?.name ?? '',
      subjectCode: subMap.get(r.subjectId)?.code ?? '',
    }));
    res.json({ slots: enriched });
  } catch (error) {
    console.error('Routine fetch error:', error);
    res.status(500).json({ error: 'Unable to load timetable.' });
  }
});

academicRouter.post('/routine', requireAuth, requirePermission('admin', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        sectionId: z.coerce.number().int().positive(),
        dayOfWeek: z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']),
        periodNo: z.coerce.number().int().min(1).max(8),
        subjectId: z.coerce.number().int().positive(),
        teacherName: z.string().min(2).max(100),
        roomNo: z.string().min(1).max(30),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid timetable slot.' });
      return;
    }

    const { sectionId, dayOfWeek, periodNo, subjectId, teacherName, roomNo } = parsed.data;
    const sameDayPeriod = await db
      .select()
      .from(routineSlots)
      .where(and(eq(routineSlots.dayOfWeek, dayOfWeek), eq(routineSlots.periodNo, periodNo)));

    const teacherClash = sameDayPeriod.find(
      (s) => s.sectionId !== sectionId && s.teacherName.trim().toLowerCase() === teacherName.trim().toLowerCase(),
    );
    if (teacherClash) {
      res.status(409).json({
        error: `Clash blocked: ${teacherName} is already assigned to another section on ${dayOfWeek} Period ${periodNo}.`,
      });
      return;
    }

    const roomClash = sameDayPeriod.find(
      (s) => s.sectionId !== sectionId && s.roomNo.trim().toLowerCase() === roomNo.trim().toLowerCase(),
    );
    if (roomClash) {
      res.status(409).json({
        error: `Clash blocked: Room ${roomNo} is already booked on ${dayOfWeek} Period ${periodNo}.`,
      });
      return;
    }

    const [saved] = await db
      .insert(routineSlots)
      .values({ sectionId, dayOfWeek, periodNo, subjectId, teacherName: teacherName.trim(), roomNo: roomNo.trim() })
      .onConflictDoUpdate({
        target: [routineSlots.sectionId, routineSlots.dayOfWeek, routineSlots.periodNo],
        set: { subjectId, teacherName: teacherName.trim(), roomNo: roomNo.trim() },
      })
      .returning();

    await logAudit(req, 'UPSERT', 'admin', `${dayOfWeek}-P${periodNo}`, `Assigned ${teacherName} in Room ${roomNo}`);
    res.json({ slot: saved });
  } catch (error) {
    console.error('Routine save error:', error);
    res.status(500).json({ error: 'Unable to save timetable slot.' });
  }
});

// Grade rules
academicRouter.put('/grade-rules/:id', requireAuth, requirePermission('admin', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = z
      .object({
        minPercent: z.coerce.number().min(0).max(100),
        maxPercent: z.coerce.number().min(0).max(100),
        gradePoint: z.coerce.number().min(0).max(10),
        remark: z.string().min(2).max(60),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid grade band values.' });
      return;
    }
    const [updated] = await db
      .update(gradeRules)
      .set({
        minPercent: toMoneyString(parsed.data.minPercent),
        maxPercent: toMoneyString(parsed.data.maxPercent),
        gradePoint: parsed.data.gradePoint.toFixed(1),
        remark: parsed.data.remark,
      })
      .where(eq(gradeRules.id, id))
      .returning();
    res.json({ gradeRule: updated });
  } catch (error) {
    console.error('Grade rule update error:', error);
    res.status(500).json({ error: 'Unable to update grade rule.' });
  }
});

// Holidays
academicRouter.get('/holidays', requireAuth, async (_req, res) => {
  try {
    const rows = await db.select().from(holidays).orderBy(asc(holidays.holidayDate));
    res.json({ holidays: rows });
  } catch (error) {
    console.error('Holidays error:', error);
    res.status(500).json({ error: 'Unable to load holiday calendar.' });
  }
});

academicRouter.post('/holidays', requireAuth, requirePermission('admin', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        title: z.string().min(2).max(100),
        holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        category: z.string().min(2).max(40).default('Public Holiday'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid holiday title and date (YYYY-MM-DD).' });
      return;
    }
    const [created] = await db.insert(holidays).values(parsed.data).returning();
    await logAudit(req, 'CREATE', 'attendance', created.holidayDate, `Added holiday: ${created.title}`);
    res.status(201).json({ holiday: created });
  } catch (error) {
    console.error('Create holiday error:', error);
    res.status(400).json({ error: 'A holiday is already marked on this date.' });
  }
});

academicRouter.delete('/holidays/:id', requireAuth, requirePermission('admin', 'delete'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(holidays).where(eq(holidays.id, id));
    await logAudit(req, 'DELETE', 'attendance', String(id), 'Removed holiday from calendar');
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete holiday error:', error);
    res.status(500).json({ error: 'Unable to delete holiday.' });
  }
});

// Users, Access Groups & Admin Gmail Reset
academicRouter.get('/users', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.appUser!;
    const canManage =
      actor.effectiveRole === 'SUPER_ADMIN' ||
      actor.effectiveRole === 'PRINCIPAL' ||
      actor.accessGroups.includes('OFFICE_MANAGEMENT');
    if (!canManage) {
      res.status(403).json({ error: 'Access denied. Only Super Admin, Principal, or Office Management can view accounts.' });
      return;
    }

    const rows = await db.select().from(users).orderBy(asc(users.loginType), asc(users.email));
    const allGroups = await db.select().from(userAccessGroups);
    const enriched = rows
      .filter((r) => {
        if (actor.effectiveRole === 'SUPER_ADMIN' || actor.effectiveRole === 'PRINCIPAL') return true;
        // Office Management only sees Student and Parent accounts
        return r.loginType === 'STUDENT' || r.loginType === 'PARENT';
      })
      .map((u) => ({
        id: u.id,
        email: u.email,
        loginType: u.loginType,
        displayName: u.displayName,
        role: u.role,
        active: u.active,
        mustChangePassword: u.mustChangePassword,
        linkedStaffId: u.linkedStaffId,
        linkedStudentId: u.linkedStudentId,
        accessGroups: allGroups.filter((g) => g.userId === u.id).map((g) => g.groupKey as AccessGroup),
      }));
    res.json({ users: enriched });
  } catch (error) {
    console.error('Users list error:', error);
    res.status(500).json({ error: 'Unable to load users.' });
  }
});

academicRouter.post('/users', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.appUser!;
    const parsed = z
      .object({
        email: z.string().email().transform((v) => v.trim().toLowerCase()),
        loginType: z.enum(['TEACHER', 'STUDENT', 'PARENT']),
        displayName: z.string().min(2).max(120),
        password: z.string().min(8, 'Temporary password must be at least 8 characters.'),
        accessGroups: z.array(z.enum(ALL_ACCESS_GROUPS as [string, ...string[]])).optional().default([]),
        linkedStaffId: z.coerce.number().int().positive().nullable().optional(),
        linkedStudentId: z.coerce.number().int().positive().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid account fields.' });
      return;
    }

    const { email, loginType, displayName, password, accessGroups: groups, linkedStaffId, linkedStudentId } = parsed.data;

    if (loginType === 'TEACHER') {
      if (actor.effectiveRole !== 'SUPER_ADMIN' && actor.effectiveRole !== 'PRINCIPAL') {
        res.status(403).json({ error: 'Only Super Admin or Principal can add teacher/staff accounts.' });
        return;
      }
      if (groups.length === 0) {
        res.status(400).json({ error: 'Assign at least one access group to the teacher/staff account.' });
        return;
      }
    } else {
      const canCreatePortalUser =
        actor.effectiveRole === 'SUPER_ADMIN' ||
        actor.effectiveRole === 'PRINCIPAL' ||
        actor.accessGroups.includes('OFFICE_MANAGEMENT');
      if (!canCreatePortalUser) {
        res.status(403).json({ error: 'Office Management, Principal, or Super Admin access is required.' });
        return;
      }
    }

    const existing = await db
      .select()
      .from(users)
      .where(and(eq(users.email, email), eq(users.loginType, loginType)))
      .limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: `This Gmail is already registered for ${loginType} Login.` });
      return;
    }

    const role = loginType === 'TEACHER' ? 'TEACHER' : loginType;
    const [created] = await db
      .insert(users)
      .values({
        uid: `sd-${loginType.toLowerCase()}-${Date.now()}-${email}`,
        email,
        loginType,
        passwordHash: hashPassword(password),
        displayName: displayName.trim(),
        role,
        mustChangePassword: false,
        linkedStaffId: linkedStaffId ?? null,
        linkedStudentId: linkedStudentId ?? null,
        active: true,
      })
      .returning();

    if (loginType === 'TEACHER' && groups.length > 0) {
      for (const g of groups) {
        await db
          .insert(userAccessGroups)
          .values({ userId: created.id, groupKey: g, assignedBy: actor.email })
          .onConflictDoNothing();
      }
    }

    await logAudit(
      req,
      'CREATE_ACCOUNT',
      'admin',
      `${loginType}:${email}`,
      `Created ${role} account${groups.length ? ` with groups: ${groups.join(', ')}` : ''}`,
    );

    res.status(201).json({
      user: {
        id: created.id,
        email: created.email,
        loginType: created.loginType,
        displayName: created.displayName,
        role: created.role,
        active: created.active,
        mustChangePassword: created.mustChangePassword,
        accessGroups: groups,
      },
    });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ error: 'Unable to create account.' });
  }
});

academicRouter.patch('/users/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.appUser!;
    if (actor.effectiveRole !== 'SUPER_ADMIN' && actor.effectiveRole !== 'PRINCIPAL') {
      res.status(403).json({ error: 'Only Super Admin or Principal can modify accounts or access groups.' });
      return;
    }

    const id = Number(req.params.id);
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    // PRD v1.2 Rule: The Principal cannot change the Super Admin account.
    if (target.role === 'SUPER_ADMIN' && actor.effectiveRole !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'The Principal cannot modify the Super Admin account.' });
      return;
    }

    const parsed = z
      .object({
        email: z.string().email().transform((v) => v.trim().toLowerCase()).optional(),
        active: z.boolean().optional(),
        accessGroups: z.array(z.enum(ALL_ACCESS_GROUPS as [string, ...string[]])).optional(),
        linkedStudentId: z.number().int().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update payload.' });
      return;
    }

    const patch: Record<string, unknown> = {};
    if (parsed.data.active !== undefined) patch.active = parsed.data.active;
    if (parsed.data.linkedStudentId !== undefined) patch.linkedStudentId = parsed.data.linkedStudentId;
    if (parsed.data.email && parsed.data.email !== target.email) {
      patch.email = parsed.data.email;
      patch.tokenVersion = target.tokenVersion + 1; // end all sessions on Gmail change
    }

    const [updated] =
      Object.keys(patch).length > 0
        ? await db.update(users).set(patch).where(eq(users.id, id)).returning()
        : [target];

    if (parsed.data.accessGroups && target.role === 'TEACHER') {
      await db.delete(userAccessGroups).where(eq(userAccessGroups.userId, id));
      for (const gk of parsed.data.accessGroups) {
        await db
          .insert(userAccessGroups)
          .values({ userId: id, groupKey: gk, assignedBy: actor.email })
          .onConflictDoNothing();
      }
    }

    await logAudit(
      req,
      'UPDATE_ACCOUNT',
      'admin',
      updated.email,
      `Modified account${parsed.data.email ? ` (Gmail reset from ${target.email} to ${updated.email})` : ''}${parsed.data.accessGroups ? ` groups=${parsed.data.accessGroups.join(',')}` : ''}`,
    );

    const groups = await db.select().from(userAccessGroups).where(eq(userAccessGroups.userId, id));
    res.json({
      user: {
        id: updated.id,
        email: updated.email,
        loginType: updated.loginType,
        displayName: updated.displayName,
        role: updated.role,
        active: updated.active,
        accessGroups: groups.map((g) => g.groupKey),
      },
    });
  } catch (error) {
    console.error('User update error:', error);
    res.status(400).json({ error: 'Unable to update user (check if Gmail is already in use for this login type).' });
  }
});

// Backup snapshot export (Super Admin only)
academicRouter.get('/admin/backup', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.appUser!.effectiveRole !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Only Super Admin can download database backups.' });
      return;
    }
    const [
      prof,
      cls,
      secs,
      subs,
      stus,
      stf,
      ex,
      invs,
      pays,
      vchs,
      rts,
      bks,
      nts,
    ] = await Promise.all([
      db.select().from(schoolProfile),
      db.select().from(schoolClasses),
      db.select().from(sections),
      db.select().from(subjects),
      db.select().from(students),
      db.select().from(staff),
      db.select().from(exams),
      db.select().from(feeInvoices),
      db.select().from(payments),
      db.select().from(vouchers),
      db.select().from(transportRoutes),
      db.select().from(books),
      db.select().from(notices),
    ]);

    await logAudit(req, 'BACKUP_EXPORT', 'admin', getTodayISO(), 'Downloaded JSON database backup snapshot');

    res.json({
      exportedAt: new Date().toISOString(),
      schemaVersion: '1.2',
      tables: {
        school_profile: prof,
        school_classes: cls,
        sections: secs,
        subjects: subs,
        students: stus,
        staff: stf,
        exams: ex,
        fee_invoices: invs,
        payments: pays,
        vouchers: vchs,
        transport_routes: rts,
        books: bks,
        notices: nts,
      },
    });
  } catch (error) {
    console.error('Backup export error:', error);
    res.status(500).json({ error: 'Unable to generate backup snapshot.' });
  }
});

// Audit log
academicRouter.get('/audit-log', requireAuth, requirePermission('audit', 'view'), async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(20, Number(req.query.limit ?? 80)));
    const rows = await db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(limit);
    res.json({ logs: rows });
  } catch (error) {
    console.error('Audit log fetch error:', error);
    res.status(500).json({ error: 'Unable to load audit log.' });
  }
});
