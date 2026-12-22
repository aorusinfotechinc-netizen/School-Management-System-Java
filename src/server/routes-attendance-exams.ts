import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  exams,
  gradeRules,
  holidays,
  marks,
  schoolClasses,
  schoolProfile,
  sections,
  staff,
  staffAttendance,
  studentAttendance,
  students,
  subjects,
} from '../db/schema.ts';
import {
  logAudit,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getTodayISO, roundMoney, toMoneyString } from '../shared/rbac.ts';

export const attendanceExamsRouter = Router();

// --- Student Attendance ---
attendanceExamsRouter.get('/attendance/students', requireAuth, requirePermission('attendance', 'view'), async (req, res) => {
  try {
    const sectionId = Number(req.query.sectionId ?? 0);
    const date = String(req.query.date ?? getTodayISO());
    if (!sectionId) {
      res.status(400).json({ error: 'Select a class and section.' });
      return;
    }
    const holidayRow = await db
      .select()
      .from(holidays)
      .where(eq(holidays.holidayDate, date))
      .limit(1);

    const secStudents = await db
      .select()
      .from(students)
      .where(and(eq(students.sectionId, sectionId), eq(students.status, 'ACTIVE')))
      .orderBy(asc(students.rollNo));

    const existing = await db
      .select()
      .from(studentAttendance)
      .where(and(eq(studentAttendance.sectionId, sectionId), eq(studentAttendance.attendanceDate, date)));

    const attMap = new Map(existing.map((a) => [a.studentId, a]));

    const records = secStudents.map((stu) => ({
      studentId: stu.id,
      admissionNo: stu.admissionNo,
      rollNo: stu.rollNo,
      fullName: stu.fullName,
      guardianPhone: stu.guardianPhone,
      status: attMap.get(stu.id)?.status ?? 'PRESENT',
      marked: attMap.has(stu.id),
      editReason: attMap.get(stu.id)?.editReason ?? '',
    }));

    const profileRows = await db.select().from(schoolProfile).limit(1);
    const lockHour = profileRows[0]?.attendanceLockHour ?? 16;
    const isPastDate = date < getTodayISO();
    const isLocked =
      isPastDate || (date === getTodayISO() && new Date().getHours() >= lockHour && existing.length > 0);

    res.json({
      date,
      holiday: holidayRow[0] ?? null,
      isLocked,
      lockHour,
      alreadyMarked: existing.length > 0,
      records,
    });
  } catch (error) {
    console.error('Load student attendance error:', error);
    res.status(500).json({ error: 'Unable to load attendance sheet.' });
  }
});

attendanceExamsRouter.post('/attendance/students', requireAuth, requirePermission('attendance', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        sectionId: z.coerce.number().int().positive(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        editReason: z.string().optional().default(''),
        entries: z
          .array(
            z.object({
              studentId: z.coerce.number().int().positive(),
              status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'LEAVE']),
            }),
          )
          .min(1),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid attendance payload.' });
      return;
    }

    const { sectionId, date, editReason, entries } = parsed.data;
    const profileRows = await db.select().from(schoolProfile).limit(1);
    const lockHour = profileRows[0]?.attendanceLockHour ?? 16;
    const existing = await db
      .select()
      .from(studentAttendance)
      .where(and(eq(studentAttendance.sectionId, sectionId), eq(studentAttendance.attendanceDate, date)));

    const isLocked =
      date < getTodayISO() || (date === getTodayISO() && new Date().getHours() >= lockHour && existing.length > 0);

    if (isLocked && editReason.trim().length < 5) {
      res.status(400).json({
        error: 'Attendance is locked for this date. Provide a reason (min 5 characters) to save changes.',
      });
      return;
    }

    await db.transaction(async (tx) => {
      for (const entry of entries) {
        await tx
          .insert(studentAttendance)
          .values({
            studentId: entry.studentId,
            sectionId,
            attendanceDate: date,
            status: entry.status,
            markedBy: req.appUser!.email,
            editReason: editReason.trim() || null,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [studentAttendance.studentId, studentAttendance.attendanceDate],
            set: {
              status: entry.status,
              markedBy: req.appUser!.email,
              editReason: editReason.trim() || null,
              updatedAt: new Date(),
            },
          });
      }
    });

    await logAudit(
      req,
      isLocked ? 'EDIT_LOCKED' : 'SAVE',
      'attendance',
      `SEC-${sectionId}/${date}`,
      `Saved ${entries.length} records${editReason ? ` (Reason: ${editReason})` : ''}`,
    );
    res.json({ saved: entries.length });
  } catch (error) {
    console.error('Save attendance error:', error);
    res.status(500).json({ error: 'Unable to save attendance.' });
  }
});

// Low attendance report (< 75% or all summary) excluding holidays
attendanceExamsRouter.get('/attendance/summary', requireAuth, requirePermission('attendance', 'view'), async (_req, res) => {
  try {
    const allStudents = await db.select().from(students).where(eq(students.status, 'ACTIVE'));
    const allAtt = await db.select().from(studentAttendance);
    const allHolidays = await db.select().from(holidays);
    const holidaySet = new Set(allHolidays.map((h) => h.holidayDate));
    const allClasses = await db.select().from(schoolClasses);
    const allSections = await db.select().from(sections);
    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));
    const secMap = new Map(allSections.map((s) => [s.id, s.name]));

    const rows = allStudents.map((stu) => {
      const stuRecords = allAtt.filter((a) => a.studentId === stu.id && !holidaySet.has(a.attendanceDate));
      const totalDays = stuRecords.length;
      const presentDays = stuRecords.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
      const absentDays = stuRecords.filter((a) => a.status === 'ABSENT').length;
      const percentage = totalDays > 0 ? roundMoney((presentDays / totalDays) * 100) : 100;
      return {
        studentId: stu.id,
        admissionNo: stu.admissionNo,
        fullName: stu.fullName,
        className: classMap.get(stu.classId) ?? '',
        sectionName: secMap.get(stu.sectionId) ?? '',
        totalDays,
        presentDays,
        absentDays,
        percentage,
        lowAttendance: totalDays > 0 && percentage < 75,
      };
    });

    res.json({ summary: rows });
  } catch (error) {
    console.error('Attendance summary error:', error);
    res.status(500).json({ error: 'Unable to calculate attendance summary.' });
  }
});

// Staff attendance
attendanceExamsRouter.get('/attendance/staff', requireAuth, requirePermission('attendance', 'view'), async (req, res) => {
  try {
    const date = String(req.query.date ?? getTodayISO());
    const allStaff = await db.select().from(staff).where(eq(staff.status, 'ACTIVE')).orderBy(asc(staff.empCode));
    const existing = await db.select().from(staffAttendance).where(eq(staffAttendance.attendanceDate, date));
    const map = new Map(existing.map((e) => [e.staffId, e]));
    res.json({
      date,
      records: allStaff.map((st) => ({
        staffId: st.id,
        empCode: st.empCode,
        fullName: st.fullName,
        designation: st.designation,
        status: map.get(st.id)?.status ?? 'PRESENT',
        inTime: map.get(st.id)?.inTime ?? '08:15',
        outTime: map.get(st.id)?.outTime ?? '14:45',
      })),
    });
  } catch (error) {
    console.error('Staff attendance load error:', error);
    res.status(500).json({ error: 'Unable to load staff attendance.' });
  }
});

attendanceExamsRouter.post('/attendance/staff', requireAuth, requirePermission('attendance', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        entries: z.array(
          z.object({
            staffId: z.coerce.number().int().positive(),
            status: z.enum(['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE']),
            inTime: z.string().nullable().optional(),
            outTime: z.string().nullable().optional(),
          }),
        ),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid staff attendance entries.' });
      return;
    }
    await db.transaction(async (tx) => {
      for (const e of parsed.data.entries) {
        await tx
          .insert(staffAttendance)
          .values({
            staffId: e.staffId,
            attendanceDate: parsed.data.date,
            status: e.status,
            inTime: e.inTime ?? null,
            outTime: e.outTime ?? null,
          })
          .onConflictDoUpdate({
            target: [staffAttendance.staffId, staffAttendance.attendanceDate],
            set: { status: e.status, inTime: e.inTime ?? null, outTime: e.outTime ?? null },
          });
      }
    });
    await logAudit(req, 'SAVE', 'attendance', `STAFF/${parsed.data.date}`, `Updated ${parsed.data.entries.length} staff entries`);
    res.json({ saved: parsed.data.entries.length });
  } catch (error) {
    console.error('Save staff attendance error:', error);
    res.status(500).json({ error: 'Unable to save staff attendance.' });
  }
});

// --- Exams & Results ---
attendanceExamsRouter.get('/exams', requireAuth, async (_req, res) => {
  try {
    const rows = await db.select().from(exams).orderBy(desc(exams.startDate));
    res.json({ exams: rows });
  } catch (error) {
    console.error('Exams fetch error:', error);
    res.status(500).json({ error: 'Unable to load exams.' });
  }
});

attendanceExamsRouter.post('/exams', requireAuth, requirePermission('exams', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        name: z.string().min(2).max(120),
        term: z.string().min(2).max(40),
        academicYear: z.string().min(4).max(20).default('2026-27'),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        weightage: z.coerce.number().int().min(1).max(100).default(50),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid exam details.' });
      return;
    }
    const [created] = await db.insert(exams).values({ ...parsed.data, stage: 'DRAFT' }).returning();
    await logAudit(req, 'CREATE', 'exams', created.name, 'Created draft exam');
    res.status(201).json({ exam: created });
  } catch (error) {
    console.error('Create exam error:', error);
    res.status(500).json({ error: 'Unable to create exam.' });
  }
});

attendanceExamsRouter.patch('/exams/:id/stage', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = z.object({ stage: z.enum(['DRAFT', 'VERIFIED', 'PUBLISHED']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid exam stage.' });
      return;
    }
    const role = req.appUser!.effectiveRole;
    if (parsed.data.stage === 'PUBLISHED' && !['SUPER_ADMIN', 'PRINCIPAL'].includes(role)) {
      res.status(403).json({ error: 'Only Principal or Super Admin can publish exam results.' });
      return;
    }
    const [updated] = await db
      .update(exams)
      .set({ stage: parsed.data.stage })
      .where(eq(exams.id, id))
      .returning();
    await logAudit(req, 'STAGE', 'exams', updated?.name ?? String(id), `Stage changed to ${parsed.data.stage}`);
    res.json({ exam: updated });
  } catch (error) {
    console.error('Exam stage update error:', error);
    res.status(500).json({ error: 'Unable to update exam stage.' });
  }
});

// Grid marks fetch + automatic rank & grade computation
attendanceExamsRouter.get('/marks', requireAuth, async (req, res) => {
  try {
    const examId = Number(req.query.examId ?? 0);
    const sectionId = Number(req.query.sectionId ?? 0);
    if (!examId || !sectionId) {
      res.status(400).json({ error: 'Select an exam and section.' });
      return;
    }
    const [examRow] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    const secStudents = await db
      .select()
      .from(students)
      .where(and(eq(students.sectionId, sectionId), eq(students.status, 'ACTIVE')))
      .orderBy(asc(students.rollNo));
    const allSubjects = await db.select().from(subjects).orderBy(asc(subjects.code));
    const allGrades = await db.select().from(gradeRules).orderBy(desc(gradeRules.minPercent));
    const existingMarks = await db.select().from(marks).where(eq(marks.examId, examId));
    const allAtt = await db.select().from(studentAttendance).where(eq(studentAttendance.sectionId, sectionId));

    const findGrade = (pct: number) => {
      for (const g of allGrades) {
        if (pct >= Number(g.minPercent) && pct <= Number(g.maxPercent)) return g;
      }
      return allGrades[allGrades.length - 1] ?? { grade: 'E', gradePoint: '0.0', remark: 'Needs Improvement' };
    };

    const grid = secStudents.map((stu) => {
      const stuMarks: Record<number, { obtained: number; maxMarks: number; isAbsent: boolean; remark: string }> = {};
      let totalObtained = 0;
      let totalMax = 0;
      let hasAny = false;
      for (const sub of allSubjects) {
        const m = existingMarks.find((x) => x.studentId === stu.id && x.subjectId === sub.id);
        if (m) {
          hasAny = true;
          const val = m.isAbsent ? 0 : Number(m.marksObtained);
          stuMarks[sub.id] = { obtained: val, maxMarks: m.maxMarks, isAbsent: m.isAbsent, remark: m.remark };
          totalObtained += val;
          totalMax += m.maxMarks;
        }
      }
      const percentage = totalMax > 0 ? roundMoney((totalObtained / totalMax) * 100) : 0;
      const gradeInfo = findGrade(percentage);
      const stuAtt = allAtt.filter((a) => a.studentId === stu.id);
      const attPct =
        stuAtt.length > 0
          ? roundMoney(
              (stuAtt.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length / stuAtt.length) * 100,
            )
          : 100;

      return {
        studentId: stu.id,
        admissionNo: stu.admissionNo,
        rollNo: stu.rollNo,
        fullName: stu.fullName,
        guardianName: stu.guardianName,
        dob: stu.dob,
        marks: stuMarks,
        totalObtained: roundMoney(totalObtained),
        totalMax,
        percentage,
        grade: hasAny ? gradeInfo.grade : '—',
        remark: hasAny ? gradeInfo.remark : 'Pending',
        hasMarks: hasAny,
        attendancePct: attPct,
        rank: 0,
      };
    });

    // Assign rank for students with marks
    const ranked = [...grid].filter((r) => r.hasMarks).sort((a, b) => b.percentage - a.percentage);
    ranked.forEach((item, idx) => {
      const target = grid.find((g) => g.studentId === item.studentId);
      if (target) target.rank = idx + 1;
    });

    res.json({ exam: examRow ?? null, subjects: allSubjects, rows: grid });
  } catch (error) {
    console.error('Marks grid error:', error);
    res.status(500).json({ error: 'Unable to load marks grid.' });
  }
});

attendanceExamsRouter.post('/marks', requireAuth, requirePermission('exams', 'edit'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        examId: z.coerce.number().int().positive(),
        entries: z
          .array(
            z.object({
              studentId: z.coerce.number().int().positive(),
              subjectId: z.coerce.number().int().positive(),
              marksObtained: z.coerce.number().min(0).max(200),
              maxMarks: z.coerce.number().int().min(10).max(200).default(100),
              isAbsent: z.boolean().default(false),
              remark: z.string().optional().default(''),
            }),
          )
          .min(1),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid marks entry values.' });
      return;
    }

    const [examRow] = await db.select().from(exams).where(eq(exams.id, parsed.data.examId)).limit(1);
    if (!examRow) {
      res.status(404).json({ error: 'Exam not found.' });
      return;
    }
    if (examRow.stage === 'PUBLISHED' && !['SUPER_ADMIN', 'PRINCIPAL'].includes(req.appUser!.effectiveRole)) {
      res.status(403).json({
        error: 'Published marks are locked. Principal or Super Admin approval is required to modify them.',
      });
      return;
    }

    for (const e of parsed.data.entries) {
      if (!e.isAbsent && e.marksObtained > e.maxMarks) {
        res.status(400).json({
          error: `Marks obtained (${e.marksObtained}) cannot exceed maximum marks (${e.maxMarks}).`,
        });
        return;
      }
    }

    await db.transaction(async (tx) => {
      for (const e of parsed.data.entries) {
        await tx
          .insert(marks)
          .values({
            examId: parsed.data.examId,
            studentId: e.studentId,
            subjectId: e.subjectId,
            marksObtained: toMoneyString(e.isAbsent ? 0 : e.marksObtained),
            maxMarks: e.maxMarks,
            isAbsent: e.isAbsent,
            remark: e.remark ?? '',
            updatedBy: req.appUser!.email,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [marks.examId, marks.studentId, marks.subjectId],
            set: {
              marksObtained: toMoneyString(e.isAbsent ? 0 : e.marksObtained),
              maxMarks: e.maxMarks,
              isAbsent: e.isAbsent,
              remark: e.remark ?? '',
              updatedBy: req.appUser!.email,
              updatedAt: new Date(),
            },
          });
      }
    });

    await logAudit(req, 'SAVE_MARKS', 'exams', examRow.name, `Saved ${parsed.data.entries.length} mark entries`);
    res.json({ saved: parsed.data.entries.length });
  } catch (error) {
    console.error('Marks save error:', error);
    res.status(500).json({ error: 'Unable to save marks.' });
  }
});
