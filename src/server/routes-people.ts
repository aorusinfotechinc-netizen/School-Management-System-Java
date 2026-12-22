import { Router } from 'express';
import { asc, desc, eq, ilike, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  feeInvoices,
  leaveRequests,
  schoolClasses,
  sections,
  staff,
  students,
  transferCertificates,
  transportRoutes,
} from '../db/schema.ts';
import {
  logAudit,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getTodayISO, toMoneyString } from '../shared/rbac.ts';

export const peopleRouter = Router();

// Students list
peopleRouter.get('/students', requireAuth, requirePermission('students', 'view'), async (req, res) => {
  try {
    const q = String(req.query.q ?? '').trim();
    const classId = Number(req.query.classId ?? 0);
    const statusFilter = String(req.query.status ?? '').trim();

    let rows = q
      ? await db
          .select()
          .from(students)
          .where(
            or(
              ilike(students.fullName, `%${q}%`),
              ilike(students.admissionNo, `%${q}%`),
              ilike(students.guardianName, `%${q}%`),
              ilike(students.guardianPhone, `%${q}%`),
            ),
          )
          .orderBy(asc(students.admissionNo))
      : await db.select().from(students).orderBy(asc(students.admissionNo));

    if (classId > 0) rows = rows.filter((r) => r.classId === classId);
    if (statusFilter) rows = rows.filter((r) => r.status === statusFilter);

    const allClasses = await db.select().from(schoolClasses);
    const allSections = await db.select().from(sections);
    const allRoutes = await db.select().from(transportRoutes);
    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));
    const secMap = new Map(allSections.map((s) => [s.id, s.name]));
    const routeMap = new Map(allRoutes.map((r) => [r.id, r.routeName]));

    const enriched = rows.map((stu) => ({
      ...stu,
      className: classMap.get(stu.classId) ?? '',
      sectionName: secMap.get(stu.sectionId) ?? '',
      routeName: stu.transportRouteId ? routeMap.get(stu.transportRouteId) ?? null : null,
    }));
    res.json({ students: enriched });
  } catch (error) {
    console.error('Students fetch error:', error);
    res.status(500).json({ error: 'Unable to load students.' });
  }
});

const studentSchema = z.object({
  fullName: z.string().min(2).max(120),
  gender: z.enum(['Male', 'Female', 'Other']),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  bloodGroup: z.string().min(1).max(6).default('O+'),
  classId: z.coerce.number().int().positive(),
  sectionId: z.coerce.number().int().positive(),
  rollNo: z.coerce.number().int().min(1).max(200).optional(),
  guardianName: z.string().min(2).max(120),
  guardianPhone: z.string().min(7).max(25),
  guardianEmail: z.string().optional().default(''),
  guardianRelation: z.string().min(2).max(30).default('Father'),
  address: z.string().min(4).max(240),
  concessionPercent: z.coerce.number().min(0).max(100).default(0),
  transportRouteId: z.coerce.number().int().positive().nullable().optional(),
});

peopleRouter.post('/students', requireAuth, requirePermission('students', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = studentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid admission form values.' });
      return;
    }

    const existing = await db.select().from(students);
    const maxNum = existing.reduce((acc, s) => {
      const m = s.admissionNo.match(/(\d+)$/);
      return Math.max(acc, m ? Number(m[1]) : 100);
    }, 100);
    const admissionNo = `SD-2026-${String(maxNum + 1).padStart(4, '0')}`;
    const sectionStudents = existing.filter((s) => s.sectionId === parsed.data.sectionId && s.status === 'ACTIVE');
    const rollNo = parsed.data.rollNo ?? sectionStudents.length + 1;

    const [created] = await db
      .insert(students)
      .values({
        admissionNo,
        fullName: parsed.data.fullName.trim(),
        gender: parsed.data.gender,
        dob: parsed.data.dob,
        bloodGroup: parsed.data.bloodGroup,
        classId: parsed.data.classId,
        sectionId: parsed.data.sectionId,
        rollNo,
        guardianName: parsed.data.guardianName.trim(),
        guardianPhone: parsed.data.guardianPhone.trim(),
        guardianEmail: parsed.data.guardianEmail?.trim() ?? '',
        guardianRelation: parsed.data.guardianRelation,
        address: parsed.data.address.trim(),
        admittedOn: getTodayISO(),
        status: 'ACTIVE',
        concessionPercent: toMoneyString(parsed.data.concessionPercent),
        transportRouteId: parsed.data.transportRouteId ?? null,
      })
      .returning();

    await logAudit(req, 'CREATE', 'students', created.admissionNo, `Admitted ${created.fullName}`);
    res.status(201).json({ student: created });
  } catch (error) {
    console.error('Student admission error:', error);
    res.status(500).json({ error: 'Unable to save student admission.' });
  }
});

peopleRouter.put('/students/:id', requireAuth, requirePermission('students', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = studentSchema.partial().extend({
      status: z.enum(['ACTIVE', 'ALUMNI', 'TC_ISSUED']).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid student update details.' });
      return;
    }
    const patch: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.concessionPercent !== undefined) {
      patch.concessionPercent = toMoneyString(parsed.data.concessionPercent);
    }
    const [updated] = await db.update(students).set(patch).where(eq(students.id, id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    await logAudit(req, 'UPDATE', 'students', updated.admissionNo, `Updated record for ${updated.fullName}`);
    res.json({ student: updated });
  } catch (error) {
    console.error('Student update error:', error);
    res.status(500).json({ error: 'Unable to update student record.' });
  }
});

// Promote students to next class
peopleRouter.post('/students/promote', requireAuth, requirePermission('students', 'edit'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        studentIds: z.array(z.coerce.number().int().positive()).min(1),
        targetClassId: z.coerce.number().int().positive(),
        targetSectionId: z.coerce.number().int().positive(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select students and a target class/section.' });
      return;
    }
    for (const sid of parsed.data.studentIds) {
      await db
        .update(students)
        .set({ classId: parsed.data.targetClassId, sectionId: parsed.data.targetSectionId })
        .where(eq(students.id, sid));
    }
    await logAudit(
      req,
      'PROMOTE',
      'students',
      `${parsed.data.studentIds.length} students`,
      `Promoted to class ${parsed.data.targetClassId}`,
    );
    res.json({ promoted: parsed.data.studentIds.length });
  } catch (error) {
    console.error('Promotion error:', error);
    res.status(500).json({ error: 'Unable to promote selected students.' });
  }
});

// Staff
peopleRouter.get('/staff', requireAuth, requirePermission('staff', 'view'), async (_req, res) => {
  try {
    const rows = await db.select().from(staff).orderBy(asc(staff.empCode));
    res.json({ staff: rows });
  } catch (error) {
    console.error('Staff list error:', error);
    res.status(500).json({ error: 'Unable to load staff records.' });
  }
});

const staffSchema = z.object({
  fullName: z.string().min(2).max(120),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  department: z.string().min(2).max(80),
  designation: z.string().min(2).max(80),
  role: z.string().min(2).max(40),
  phone: z.string().min(7).max(25),
  email: z.string().email(),
  qualification: z.string().min(2).max(100),
  basicSalary: z.coerce.number().min(0),
  hra: z.coerce.number().min(0).default(0),
  allowances: z.coerce.number().min(0).default(0),
  defaultDeductions: z.coerce.number().min(0).default(0),
});

peopleRouter.post('/staff', requireAuth, requirePermission('staff', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = staffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid staff record.' });
      return;
    }
    const existing = await db.select().from(staff);
    const empCode = `EMP-${String(existing.length + 1).padStart(3, '0')}`;
    const [created] = await db
      .insert(staff)
      .values({
        empCode,
        fullName: parsed.data.fullName.trim(),
        dob: parsed.data.dob ?? '1985-06-15',
        department: parsed.data.department.trim(),
        designation: parsed.data.designation.trim(),
        role: parsed.data.role,
        phone: parsed.data.phone.trim(),
        email: parsed.data.email.trim(),
        qualification: parsed.data.qualification.trim(),
        joinedOn: getTodayISO(),
        basicSalary: toMoneyString(parsed.data.basicSalary),
        hra: toMoneyString(parsed.data.hra),
        allowances: toMoneyString(parsed.data.allowances),
        defaultDeductions: toMoneyString(parsed.data.defaultDeductions),
        status: 'ACTIVE',
      })
      .returning();
    await logAudit(req, 'CREATE', 'staff', created.empCode, `Added staff member ${created.fullName}`);
    res.status(201).json({ staffMember: created });
  } catch (error) {
    console.error('Create staff error:', error);
    res.status(500).json({ error: 'Unable to create staff record.' });
  }
});

// Leave Requests
peopleRouter.get('/leaves', requireAuth, requirePermission('staff', 'view'), async (_req, res) => {
  try {
    const rows = await db.select().from(leaveRequests).orderBy(desc(leaveRequests.createdAt));
    const allStaff = await db.select().from(staff);
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));
    const enriched = rows.map((l) => ({
      ...l,
      staffName: staffMap.get(l.staffId)?.fullName ?? 'Staff',
      empCode: staffMap.get(l.staffId)?.empCode ?? '',
      designation: staffMap.get(l.staffId)?.designation ?? '',
    }));
    res.json({ leaves: enriched });
  } catch (error) {
    console.error('Leaves error:', error);
    res.status(500).json({ error: 'Unable to load leave requests.' });
  }
});

peopleRouter.post('/leaves', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        staffId: z.coerce.number().int().positive(),
        leaveType: z.enum(['Casual', 'Medical', 'Earned', 'LWP']),
        fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        reason: z.string().min(3).max(240),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Complete all leave request fields.' });
      return;
    }
    const start = new Date(parsed.data.fromDate);
    const end = new Date(parsed.data.toDate);
    const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);
    const [created] = await db
      .insert(leaveRequests)
      .values({ ...parsed.data, days, status: 'PENDING' })
      .returning();
    await logAudit(req, 'CREATE', 'staff', `LEAVE-${created.id}`, `${parsed.data.leaveType} leave (${days}d)`);
    res.status(201).json({ leave: created });
  } catch (error) {
    console.error('Create leave error:', error);
    res.status(500).json({ error: 'Unable to submit leave request.' });
  }
});

peopleRouter.patch('/leaves/:id', requireAuth, requirePermission('staff', 'approve'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = z.object({ status: z.enum(['APPROVED', 'REJECTED']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    const [updated] = await db
      .update(leaveRequests)
      .set({ status: parsed.data.status, approvedBy: req.appUser!.displayName })
      .where(eq(leaveRequests.id, id))
      .returning();
    await logAudit(req, parsed.data.status, 'staff', `LEAVE-${id}`, `Leave marked ${parsed.data.status}`);
    res.json({ leave: updated });
  } catch (error) {
    console.error('Leave decision error:', error);
    res.status(500).json({ error: 'Unable to update leave status.' });
  }
});

// Transfer Certificates
peopleRouter.get('/transfer-certificates', requireAuth, requirePermission('students', 'view'), async (_req, res) => {
  try {
    const rows = await db.select().from(transferCertificates).orderBy(desc(transferCertificates.createdAt));
    const allStudents = await db.select().from(students);
    const allClasses = await db.select().from(schoolClasses);
    const allInvoices = await db.select().from(feeInvoices).where(ne(feeInvoices.status, 'CANCELLED'));
    const stuMap = new Map(allStudents.map((s) => [s.id, s]));
    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));

    const enriched = rows.map((tc) => {
      const stu = stuMap.get(tc.studentId);
      const pendingDues = allInvoices
        .filter((inv) => inv.studentId === tc.studentId)
        .reduce((sum, inv) => sum + Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount)), 0);
      return {
        ...tc,
        studentName: stu?.fullName ?? '',
        admissionNo: stu?.admissionNo ?? '',
        className: stu ? classMap.get(stu.classId) ?? '' : '',
        guardianName: stu?.guardianName ?? '',
        dob: stu?.dob ?? '',
        admittedOn: stu?.admittedOn ?? '',
        pendingDues,
      };
    });
    res.json({ certificates: enriched });
  } catch (error) {
    console.error('TC fetch error:', error);
    res.status(500).json({ error: 'Unable to load transfer certificates.' });
  }
});

peopleRouter.post('/transfer-certificates', requireAuth, requirePermission('students', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        studentId: z.coerce.number().int().positive(),
        reason: z.string().min(3).max(200),
        remarks: z.string().optional().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select a student and provide a reason.' });
      return;
    }

    const stuInvoices = await db
      .select()
      .from(feeInvoices)
      .where(eq(feeInvoices.studentId, parsed.data.studentId));
    const dues = stuInvoices
      .filter((i) => i.status !== 'CANCELLED')
      .reduce((acc, i) => acc + Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)), 0);

    const existing = await db.select().from(transferCertificates);
    const tcNo = `TC-2026-${String(existing.length + 1).padStart(3, '0')}`;

    const [created] = await db
      .insert(transferCertificates)
      .values({
        tcNo,
        studentId: parsed.data.studentId,
        reason: parsed.data.reason.trim(),
        issuedOn: getTodayISO(),
        duesCleared: dues <= 0,
        status: 'PENDING',
        copyCount: 1,
        remarks: parsed.data.remarks ?? (dues > 0 ? `Pending fee dues: ₹${dues.toFixed(2)}` : 'All dues cleared'),
      })
      .returning();

    await logAudit(req, 'CREATE', 'students', tcNo, `Requested TC (dues cleared: ${dues <= 0})`);
    res.status(201).json({ certificate: created });
  } catch (error) {
    console.error('Create TC error:', error);
    res.status(500).json({ error: 'Unable to create transfer certificate request.' });
  }
});

peopleRouter.patch('/transfer-certificates/:id/approve', requireAuth, requirePermission('students', 'approve'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(transferCertificates).where(eq(transferCertificates.id, id)).limit(1);
    const tc = rows[0];
    if (!tc) {
      res.status(404).json({ error: 'Transfer certificate not found.' });
      return;
    }
    const stuInvoices = await db.select().from(feeInvoices).where(eq(feeInvoices.studentId, tc.studentId));
    const dues = stuInvoices
      .filter((i) => i.status !== 'CANCELLED')
      .reduce((acc, i) => acc + Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)), 0);

    if (dues > 0 && !req.body?.overrideDues) {
      res.status(400).json({
        error: `Cannot issue TC: ₹${dues.toFixed(2)} in fee dues remain unpaid. Clear dues first.`,
      });
      return;
    }

    const [updated] = await db
      .update(transferCertificates)
      .set({
        status: 'ISSUED',
        duesCleared: dues <= 0,
        approvedBy: req.appUser!.displayName,
        issuedOn: getTodayISO(),
      })
      .where(eq(transferCertificates.id, id))
      .returning();

    await db.update(students).set({ status: 'TC_ISSUED' }).where(eq(students.id, tc.studentId));
    await logAudit(req, 'APPROVE', 'students', tc.tcNo, 'Approved and issued transfer certificate');
    res.json({ certificate: updated });
  } catch (error) {
    console.error('TC approve error:', error);
    res.status(500).json({ error: 'Unable to approve transfer certificate.' });
  }
});

peopleRouter.patch('/transfer-certificates/:id/duplicate', requireAuth, requirePermission('students', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(transferCertificates).where(eq(transferCertificates.id, id)).limit(1);
    if (!rows[0]) {
      res.status(404).json({ error: 'Transfer certificate not found.' });
      return;
    }
    const [updated] = await db
      .update(transferCertificates)
      .set({ copyCount: rows[0].copyCount + 1 })
      .where(eq(transferCertificates.id, id))
      .returning();
    await logAudit(req, 'DUPLICATE', 'students', updated.tcNo, `Printed duplicate copy #${updated.copyCount}`);
    res.json({ certificate: updated });
  } catch (error) {
    console.error('TC duplicate error:', error);
    res.status(500).json({ error: 'Unable to mark duplicate copy.' });
  }
});
