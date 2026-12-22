import { Router } from 'express';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  bookLoans,
  books,
  exams,
  feeInvoices,
  gradeRules,
  homework,
  marks,
  messageLogs,
  notices,
  payments,
  schoolClasses,
  sections,
  studentAttendance,
  students,
  subjects,
  transportRoutes,
} from '../db/schema.ts';
import {
  logAudit,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getTodayISO, roundMoney, toMoneyString } from '../shared/rbac.ts';

export const operationsRouter = Router();

// --- Notices & Messaging ---
operationsRouter.get('/notices', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.appUser!.effectiveRole;
    const groups = req.appUser!.accessGroups;
    const rows = await db.select().from(notices).orderBy(desc(notices.publishedAt));
    const allClasses = await db.select().from(schoolClasses);
    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));

    const filtered = rows
      .filter((n) => {
        if (role === 'SUPER_ADMIN' || role === 'PRINCIPAL' || groups.includes('OFFICE_MANAGEMENT')) return true;
        if (n.targetRole === 'ALL') return true;
        if (role === 'PARENT' && n.targetRole === 'PARENT') return true;
        if (role === 'STUDENT' && (n.targetRole === 'STUDENT' || n.targetRole === 'PARENT')) return true;
        if (role === 'TEACHER' && (n.targetRole === 'TEACHER' || n.targetRole === 'STAFF')) return true;
        return false;
      })
      .map((n) => ({
        ...n,
        targetClassName: n.targetClassId ? classMap.get(n.targetClassId) ?? null : 'All Classes',
      }));

    res.json({ notices: filtered });
  } catch (error) {
    console.error('Notices error:', error);
    res.status(500).json({ error: 'Unable to load notices.' });
  }
});

operationsRouter.post('/notices', requireAuth, requirePermission('notices', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        title: z.string().min(3).max(160),
        body: z.string().min(5).max(1500),
        targetRole: z.enum(['ALL', 'PARENT', 'TEACHER', 'STAFF']).default('ALL'),
        targetClassId: z.coerce.number().int().positive().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a notice title and message body.' });
      return;
    }
    const [created] = await db
      .insert(notices)
      .values({
        title: parsed.data.title.trim(),
        body: parsed.data.body.trim(),
        targetRole: parsed.data.targetRole,
        targetClassId: parsed.data.targetClassId ?? null,
        publishedBy: req.appUser!.displayName,
      })
      .returning();
    await logAudit(req, 'CREATE', 'notices', created.title, `Target: ${created.targetRole}`);
    res.status(201).json({ notice: created });
  } catch (error) {
    console.error('Create notice error:', error);
    res.status(500).json({ error: 'Unable to publish notice.' });
  }
});

operationsRouter.get('/messages', requireAuth, requirePermission('notices', 'view'), async (_req, res) => {
  try {
    const rows = await db.select().from(messageLogs).orderBy(desc(messageLogs.createdAt)).limit(60);
    res.json({ logs: rows, smsMode: process.env['SMS_MODE'] ?? 'test' });
  } catch (error) {
    console.error('Messages error:', error);
    res.status(500).json({ error: 'Unable to load delivery log.' });
  }
});

operationsRouter.post('/messages/send', requireAuth, requirePermission('notices', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        channel: z.enum(['SMS', 'EMAIL']),
        templateName: z.enum(['ABSENCE_ALERT', 'FEE_DUE', 'RESULT_PUBLISHED', 'GENERAL_NOTICE']),
        recipientName: z.string().min(2).max(100),
        recipientContact: z.string().min(5).max(120),
        messageBody: z.string().min(5).max(500),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Complete recipient and message fields.' });
      return;
    }
    const [created] = await db
      .insert(messageLogs)
      .values({
        ...parsed.data,
        status: 'LOGGED_TEST',
      })
      .returning();
    await logAudit(req, 'LOG_MESSAGE', 'notices', created.templateName, `${created.channel} to ${created.recipientName} (test mode)`);
    res.status(201).json({ log: created });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Unable to log message.' });
  }
});

// --- Library ---
operationsRouter.get('/library', requireAuth, requirePermission('library', 'view'), async (_req, res) => {
  try {
    const allBooks = await db.select().from(books).orderBy(asc(books.accessionNo));
    const allLoans = await db.select().from(bookLoans).orderBy(desc(bookLoans.issuedOn));
    const allStudents = await db.select().from(students);
    const stuMap = new Map(allStudents.map((s) => [s.id, s]));
    const bookMap = new Map(allBooks.map((b) => [b.id, b]));
    const today = getTodayISO();

    const enrichedLoans = allLoans.map((l) => {
      const stu = stuMap.get(l.studentId);
      const book = bookMap.get(l.bookId);
      let overdueDays = 0;
      if (l.status === 'ISSUED' && l.dueDate < today) {
        overdueDays = Math.max(
          0,
          Math.floor((new Date(today).getTime() - new Date(l.dueDate).getTime()) / (1000 * 60 * 60 * 24)),
        );
      }
      return {
        ...l,
        bookTitle: book?.title ?? '',
        accessionNo: book?.accessionNo ?? '',
        studentName: stu?.fullName ?? '',
        admissionNo: stu?.admissionNo ?? '',
        overdueDays,
        accruedFine: l.status === 'ISSUED' ? overdueDays * 5 : Number(l.fineAmount),
      };
    });

    res.json({ books: allBooks, loans: enrichedLoans });
  } catch (error) {
    console.error('Library fetch error:', error);
    res.status(500).json({ error: 'Unable to load library catalogue.' });
  }
});

operationsRouter.post('/library/books', requireAuth, requirePermission('library', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        accessionNo: z.string().min(3).max(30),
        isbn: z.string().min(3).max(30),
        title: z.string().min(2).max(160),
        author: z.string().min(2).max(120),
        category: z.string().min(2).max(60),
        totalCopies: z.coerce.number().int().min(1).max(200),
        shelfNo: z.string().min(1).max(20),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Complete all book catalogue fields.' });
      return;
    }
    const [created] = await db
      .insert(books)
      .values({
        ...parsed.data,
        accessionNo: parsed.data.accessionNo.trim().toUpperCase(),
        availableCopies: parsed.data.totalCopies,
      })
      .returning();
    await logAudit(req, 'CREATE', 'library', created.accessionNo, `Added book: ${created.title}`);
    res.status(201).json({ book: created });
  } catch (error) {
    console.error('Create book error:', error);
    res.status(400).json({ error: 'Accession number already exists.' });
  }
});

operationsRouter.post('/library/issue', requireAuth, requirePermission('library', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        bookId: z.coerce.number().int().positive(),
        studentId: z.coerce.number().int().positive(),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select book, student, and due date.' });
      return;
    }

    const loan = await db.transaction(async (tx) => {
      const [book] = await tx.select().from(books).where(eq(books.id, parsed.data.bookId)).limit(1);
      if (!book || book.availableCopies < 1) {
        throw new Error('NO_COPIES');
      }
      await tx
        .update(books)
        .set({ availableCopies: book.availableCopies - 1 })
        .where(eq(books.id, book.id));
      const [created] = await tx
        .insert(bookLoans)
        .values({
          bookId: parsed.data.bookId,
          studentId: parsed.data.studentId,
          issuedOn: getTodayISO(),
          dueDate: parsed.data.dueDate,
          status: 'ISSUED',
          fineAmount: '0.00',
        })
        .returning();
      return created;
    });

    await logAudit(req, 'ISSUE_BOOK', 'library', `LOAN-${loan.id}`, `Due ${loan.dueDate}`);
    res.status(201).json({ loan });
  } catch (error) {
    if (error instanceof Error && error.message === 'NO_COPIES') {
      res.status(400).json({ error: 'No copies of this book are currently available.' });
      return;
    }
    console.error('Issue book error:', error);
    res.status(500).json({ error: 'Unable to issue book.' });
  }
});

operationsRouter.post('/library/loans/:id/return', requireAuth, requirePermission('library', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const today = getTodayISO();

    const updated = await db.transaction(async (tx) => {
      const [loan] = await tx.select().from(bookLoans).where(eq(bookLoans.id, id)).limit(1);
      if (!loan || loan.status === 'RETURNED') throw new Error('INVALID_LOAN');
      let fine = 0;
      if (loan.dueDate < today) {
        const overdueDays = Math.floor(
          (new Date(today).getTime() - new Date(loan.dueDate).getTime()) / (1000 * 60 * 60 * 24),
        );
        fine = Math.max(0, overdueDays * 5); // ₹5 per day overdue fine
      }
      const [retLoan] = await tx
        .update(bookLoans)
        .set({ returnedOn: today, fineAmount: toMoneyString(fine), status: 'RETURNED' })
        .where(eq(bookLoans.id, id))
        .returning();

      const [book] = await tx.select().from(books).where(eq(books.id, loan.bookId)).limit(1);
      if (book) {
        await tx
          .update(books)
          .set({ availableCopies: Math.min(book.totalCopies, book.availableCopies + 1) })
          .where(eq(books.id, book.id));
      }
      return retLoan;
    });

    await logAudit(req, 'RETURN_BOOK', 'library', `LOAN-${id}`, `Returned with fine ₹${updated.fineAmount}`);
    res.json({ loan: updated });
  } catch (error) {
    console.error('Return book error:', error);
    res.status(400).json({ error: 'Loan not found or already returned.' });
  }
});

// --- Transport ---
operationsRouter.get('/transport', requireAuth, async (_req, res) => {
  try {
    const routes = await db.select().from(transportRoutes).orderBy(asc(transportRoutes.routeCode));
    const allStudents = await db.select().from(students).where(eq(students.status, 'ACTIVE'));
    const enriched = routes.map((r) => ({
      ...r,
      studentCount: allStudents.filter((s) => s.transportRouteId === r.id).length,
    }));
    res.json({ routes: enriched });
  } catch (error) {
    console.error('Transport fetch error:', error);
    res.status(500).json({ error: 'Unable to load transport routes.' });
  }
});

operationsRouter.post('/transport', requireAuth, requirePermission('transport', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        routeCode: z.string().min(2).max(20),
        routeName: z.string().min(2).max(100),
        driverName: z.string().min(2).max(100),
        driverPhone: z.string().min(7).max(25),
        vehicleNo: z.string().min(4).max(30),
        stops: z.string().min(3).max(300),
        monthlyFee: z.coerce.number().min(0),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Complete all transport route fields.' });
      return;
    }
    const [created] = await db
      .insert(transportRoutes)
      .values({
        ...parsed.data,
        routeCode: parsed.data.routeCode.trim().toUpperCase(),
        monthlyFee: toMoneyString(parsed.data.monthlyFee),
      })
      .returning();
    await logAudit(req, 'CREATE', 'transport', created.routeCode, `Added route ${created.routeName}`);
    res.status(201).json({ route: created });
  } catch (error) {
    console.error('Create route error:', error);
    res.status(400).json({ error: 'Route code already exists.' });
  }
});

// --- Homework ---
operationsRouter.get('/homework', requireAuth, async (req, res) => {
  try {
    const sectionId = Number(req.query.sectionId ?? 0);
    const rows = sectionId
      ? await db.select().from(homework).where(eq(homework.sectionId, sectionId)).orderBy(desc(homework.createdAt))
      : await db.select().from(homework).orderBy(desc(homework.createdAt));
    const allSections = await db.select().from(sections);
    const allClasses = await db.select().from(schoolClasses);
    const allSubjects = await db.select().from(subjects);
    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));
    const secMap = new Map(allSections.map((s) => [s.id, s]));
    const subMap = new Map(allSubjects.map((s) => [s.id, s.name]));

    const enriched = rows.map((h) => {
      const sec = secMap.get(h.sectionId);
      return {
        ...h,
        classSection: sec ? `${classMap.get(sec.classId) ?? ''} - ${sec.name}` : '',
        subjectName: subMap.get(h.subjectId) ?? '',
      };
    });
    res.json({ homework: enriched });
  } catch (error) {
    console.error('Homework error:', error);
    res.status(500).json({ error: 'Unable to load homework assignments.' });
  }
});

operationsRouter.post('/homework', requireAuth, requirePermission('homework', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        sectionId: z.coerce.number().int().positive(),
        subjectId: z.coerce.number().int().positive(),
        title: z.string().min(2).max(160),
        instructions: z.string().min(4).max(1000),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Complete all homework fields.' });
      return;
    }
    const [created] = await db
      .insert(homework)
      .values({ ...parsed.data, assignedBy: req.appUser!.displayName })
      .returning();
    await logAudit(req, 'CREATE', 'homework', created.title, `Due ${created.dueDate}`);
    res.status(201).json({ homework: created });
  } catch (error) {
    console.error('Create homework error:', error);
    res.status(500).json({ error: 'Unable to assign homework.' });
  }
});

// --- Parent Portal (read-only child-scoped view) ---
operationsRouter.get('/parent-portal', requireAuth, async (req: AuthRequest, res) => {
  try {
    const u = req.appUser!;
    const allStudents = await db.select().from(students).orderBy(asc(students.admissionNo));
    let child =
      (u.linkedStudentId ? allStudents.find((s) => s.id === u.linkedStudentId) : null) ??
      allStudents.find((s) => s.guardianEmail.toLowerCase() === u.email.toLowerCase());

    // Super Admin previewing Parent Portal sees the first active student with complete records
    if (!child && u.actualRole === 'SUPER_ADMIN') {
      const requestedId = Number(req.query.studentId ?? 0);
      child = (requestedId ? allStudents.find((s) => s.id === requestedId) : null) ?? allStudents[0];
    }

    if (!child) {
      res.json({ linked: false, child: null });
      return;
    }

    const [cls] = await db.select().from(schoolClasses).where(eq(schoolClasses.id, child.classId)).limit(1);
    const [sec] = await db.select().from(sections).where(eq(sections.id, child.sectionId)).limit(1);
    const attRows = await db
      .select()
      .from(studentAttendance)
      .where(eq(studentAttendance.studentId, child.id))
      .orderBy(desc(studentAttendance.attendanceDate));

    const presentCount = attRows.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
    const attPct = attRows.length > 0 ? roundMoney((presentCount / attRows.length) * 100) : 100;

    const publishedExams = await db.select().from(exams).where(eq(exams.stage, 'PUBLISHED'));
    const allMarks = await db.select().from(marks).where(eq(marks.studentId, child.id));
    const allSubjects = await db.select().from(subjects);
    const allGrades = await db.select().from(gradeRules).orderBy(desc(gradeRules.minPercent));
    const subMap = new Map(allSubjects.map((s) => [s.id, s.name]));

    const findGrade = (pct: number) =>
      allGrades.find((g) => pct >= Number(g.minPercent) && pct <= Number(g.maxPercent))?.grade ?? 'E';

    const results = publishedExams.map((ex) => {
      const exMarks = allMarks
        .filter((m) => m.examId === ex.id)
        .map((m) => ({
          subject: subMap.get(m.subjectId) ?? '',
          obtained: m.isAbsent ? 0 : Number(m.marksObtained),
          maxMarks: m.maxMarks,
          isAbsent: m.isAbsent,
          remark: m.remark,
        }));
      const total = exMarks.reduce((s, m) => s + m.obtained, 0);
      const maxTotal = exMarks.reduce((s, m) => s + m.maxMarks, 0);
      const pct = maxTotal > 0 ? roundMoney((total / maxTotal) * 100) : 0;
      return {
        examName: ex.name,
        term: ex.term,
        subjects: exMarks,
        total,
        maxTotal,
        percentage: pct,
        grade: exMarks.length > 0 ? findGrade(pct) : '—',
      };
    });

    const invoices = await db
      .select()
      .from(feeInvoices)
      .where(eq(feeInvoices.studentId, child.id))
      .orderBy(desc(feeInvoices.createdAt));

    const childPayments = await db
      .select()
      .from(payments)
      .where(eq(payments.studentId, child.id))
      .orderBy(desc(payments.createdAt));

    const childHomework = await db
      .select()
      .from(homework)
      .where(eq(homework.sectionId, child.sectionId))
      .orderBy(desc(homework.createdAt));

    const allNotices = await db.select().from(notices).orderBy(desc(notices.publishedAt));
    const parentNotices = allNotices.filter(
      (n) =>
        (n.targetRole === 'ALL' || n.targetRole === 'PARENT') &&
        (!n.targetClassId || n.targetClassId === child!.classId),
    );

    res.json({
      linked: true,
      child: {
        ...child,
        className: cls?.name ?? '',
        sectionName: sec?.name ?? '',
        classTeacher: sec?.classTeacherName ?? '',
      },
      attendance: { percentage: attPct, totalDays: attRows.length, presentDays: presentCount, recent: attRows.slice(0, 10) },
      results,
      invoices,
      payments: childPayments,
      homework: childHomework.map((h) => ({ ...h, subjectName: subMap.get(h.subjectId) ?? '' })),
      notices: parentNotices.slice(0, 6),
      canSwitchChild: u.actualRole === 'SUPER_ADMIN',
      sampleChildren:
        u.actualRole === 'SUPER_ADMIN'
          ? allStudents.slice(0, 8).map((s) => ({ id: s.id, fullName: s.fullName, admissionNo: s.admissionNo }))
          : [],
    });
  } catch (error) {
    console.error('Parent portal error:', error);
    res.status(500).json({ error: 'Unable to load parent portal.' });
  }
});

// --- Student Portal (read-only strictly own data including library books) ---
operationsRouter.get('/student-portal', requireAuth, async (req: AuthRequest, res) => {
  try {
    const u = req.appUser!;
    if (u.effectiveRole !== 'STUDENT' && u.effectiveRole !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Student portal is restricted to student accounts.' });
      return;
    }

    const allStudents = await db.select().from(students).orderBy(asc(students.admissionNo));
    let stu = u.linkedStudentId ? allStudents.find((s) => s.id === u.linkedStudentId) : null;
    if (!stu && u.effectiveRole === 'SUPER_ADMIN') {
      const requestedId = Number(req.query.studentId ?? 0);
      stu = (requestedId ? allStudents.find((s) => s.id === requestedId) : null) ?? allStudents[0];
    }

    if (!stu) {
      res.json({ linked: false, student: null });
      return;
    }

    const [cls] = await db.select().from(schoolClasses).where(eq(schoolClasses.id, stu.classId)).limit(1);
    const [sec] = await db.select().from(sections).where(eq(sections.id, stu.sectionId)).limit(1);
    const attRows = await db
      .select()
      .from(studentAttendance)
      .where(eq(studentAttendance.studentId, stu.id))
      .orderBy(desc(studentAttendance.attendanceDate));

    const presentCount = attRows.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
    const attPct = attRows.length > 0 ? roundMoney((presentCount / attRows.length) * 100) : 100;

    const publishedExams = await db.select().from(exams).where(eq(exams.stage, 'PUBLISHED'));
    const allMarks = await db.select().from(marks).where(eq(marks.studentId, stu.id));
    const allSubjects = await db.select().from(subjects);
    const allGrades = await db.select().from(gradeRules).orderBy(desc(gradeRules.minPercent));
    const subMap = new Map(allSubjects.map((s) => [s.id, s.name]));
    const findGrade = (pct: number) =>
      allGrades.find((g) => pct >= Number(g.minPercent) && pct <= Number(g.maxPercent))?.grade ?? 'E';

    const results = publishedExams.map((ex) => {
      const exMarks = allMarks
        .filter((m) => m.examId === ex.id)
        .map((m) => ({
          subject: subMap.get(m.subjectId) ?? '',
          obtained: m.isAbsent ? 0 : Number(m.marksObtained),
          maxMarks: m.maxMarks,
          isAbsent: m.isAbsent,
          remark: m.remark,
        }));
      const total = exMarks.reduce((s, m) => s + m.obtained, 0);
      const maxTotal = exMarks.reduce((s, m) => s + m.maxMarks, 0);
      const pct = maxTotal > 0 ? roundMoney((total / maxTotal) * 100) : 0;
      return {
        examName: ex.name,
        term: ex.term,
        subjects: exMarks,
        total,
        maxTotal,
        percentage: pct,
        grade: exMarks.length > 0 ? findGrade(pct) : '—',
      };
    });

    const invoices = await db
      .select()
      .from(feeInvoices)
      .where(eq(feeInvoices.studentId, stu.id))
      .orderBy(desc(feeInvoices.createdAt));

    const stuHomework = await db
      .select()
      .from(homework)
      .where(eq(homework.sectionId, stu.sectionId))
      .orderBy(desc(homework.createdAt));

    const myLoans = await db.select().from(bookLoans).where(eq(bookLoans.studentId, stu.id));
    const allBooks = await db.select().from(books);
    const bookMap = new Map(allBooks.map((b) => [b.id, b]));
    const today = getTodayISO();

    const libraryLoans = myLoans.map((l) => {
      const bk = bookMap.get(l.bookId);
      const overdueDays =
        l.status === 'ISSUED' && l.dueDate < today
          ? Math.max(0, Math.floor((new Date(today).getTime() - new Date(l.dueDate).getTime()) / 86_400_000))
          : 0;
      return {
        id: l.id,
        bookTitle: bk?.title ?? 'Book',
        accessionNo: bk?.accessionNo ?? '',
        issuedOn: l.issuedOn,
        dueDate: l.dueDate,
        returnedOn: l.returnedOn,
        status: l.status,
        overdueDays,
        fine: l.status === 'ISSUED' ? overdueDays * 5 : Number(l.fineAmount),
      };
    });

    const allNotices = await db.select().from(notices).orderBy(desc(notices.publishedAt));
    const stuNotices = allNotices.filter(
      (n) =>
        (n.targetRole === 'ALL' || n.targetRole === 'STUDENT' || n.targetRole === 'PARENT') &&
        (!n.targetClassId || n.targetClassId === stu!.classId),
    );

    res.json({
      linked: true,
      student: {
        ...stu,
        className: cls?.name ?? '',
        sectionName: sec?.name ?? '',
        classTeacher: sec?.classTeacherName ?? '',
      },
      attendance: { percentage: attPct, totalDays: attRows.length, presentDays: presentCount, recent: attRows.slice(0, 10) },
      results,
      invoices,
      homework: stuHomework.map((h) => ({ ...h, subjectName: subMap.get(h.subjectId) ?? '' })),
      libraryLoans,
      notices: stuNotices.slice(0, 6),
    });
  } catch (error) {
    console.error('Student portal error:', error);
    res.status(500).json({ error: 'Unable to load student portal.' });
  }
});
