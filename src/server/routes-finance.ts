import { Router } from 'express';
import { asc, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  feeHeads,
  feeInvoices,
  leaveRequests,
  payments,
  payrollRuns,
  payslips,
  schoolClasses,
  staff,
  students,
  transportRoutes,
  vouchers,
} from '../db/schema.ts';
import {
  logAudit,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getTodayISO, roundMoney, toMoneyString } from '../shared/rbac.ts';

export const financeRouter = Router();

// --- Fee Heads ---
financeRouter.get('/fees/heads', requireAuth, requirePermission('fees', 'view'), async (_req, res) => {
  try {
    const rows = await db.select().from(feeHeads).orderBy(asc(feeHeads.name));
    res.json({ feeHeads: rows });
  } catch (error) {
    console.error('Fee heads error:', error);
    res.status(500).json({ error: 'Unable to load fee heads.' });
  }
});

financeRouter.post('/fees/heads', requireAuth, requirePermission('fees', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        name: z.string().min(2).max(80),
        frequency: z.enum(['Monthly', 'Term', 'Annual', 'One-Time']),
        defaultAmount: z.coerce.number().min(0),
        description: z.string().optional().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid fee head details.' });
      return;
    }
    const [created] = await db
      .insert(feeHeads)
      .values({ ...parsed.data, defaultAmount: toMoneyString(parsed.data.defaultAmount) })
      .returning();
    await logAudit(req, 'CREATE', 'fees', created.name, `Added fee head ₹${created.defaultAmount}`);
    res.status(201).json({ feeHead: created });
  } catch (error) {
    console.error('Create fee head error:', error);
    res.status(400).json({ error: 'Fee head already exists.' });
  }
});

// --- Invoices & Collection ---
financeRouter.get('/fees/invoices', requireAuth, requirePermission('fees', 'view'), async (req, res) => {
  try {
    const statusFilter = String(req.query.status ?? '').trim();
    const rows = await db.select().from(feeInvoices).orderBy(desc(feeInvoices.createdAt));
    const allStudents = await db.select().from(students);
    const allClasses = await db.select().from(schoolClasses);
    const stuMap = new Map(allStudents.map((s) => [s.id, s]));
    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));

    let enriched = rows.map((inv) => {
      const stu = stuMap.get(inv.studentId);
      const balance = roundMoney(Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount)));
      return {
        ...inv,
        studentName: stu?.fullName ?? '',
        admissionNo: stu?.admissionNo ?? '',
        className: stu ? classMap.get(stu.classId) ?? '' : '',
        guardianName: stu?.guardianName ?? '',
        guardianPhone: stu?.guardianPhone ?? '',
        balance,
      };
    });

    if (statusFilter) {
      enriched = enriched.filter((r) => r.status === statusFilter);
    }

    res.json({ invoices: enriched });
  } catch (error) {
    console.error('Invoices error:', error);
    res.status(500).json({ error: 'Unable to load fee invoices.' });
  }
});

// Generate monthly invoices for all active students
financeRouter.post('/fees/invoices/generate', requireAuth, requirePermission('fees', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        periodLabel: z.string().min(3).max(40),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        otherAmount: z.coerce.number().min(0).default(0),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid billing period and due date.' });
      return;
    }

    const activeStudents = await db.select().from(students).where(eq(students.status, 'ACTIVE'));
    const allClasses = await db.select().from(schoolClasses);
    const allRoutes = await db.select().from(transportRoutes);
    const existingInvoices = await db.select().from(feeInvoices);
    const classFeeMap = new Map(allClasses.map((c) => [c.id, Number(c.monthlyTuitionFee)]));
    const routeFeeMap = new Map(allRoutes.map((r) => [r.id, Number(r.monthlyFee)]));

    let seq = existingInvoices.length + 1;
    let createdCount = 0;

    await db.transaction(async (tx) => {
      for (const stu of activeStudents) {
        const alreadyExists = existingInvoices.some(
          (i) => i.studentId === stu.id && i.periodLabel === parsed.data.periodLabel && i.status !== 'CANCELLED',
        );
        if (alreadyExists) continue;

        const tuition = classFeeMap.get(stu.classId) ?? 2500;
        const transport = stu.transportRouteId ? routeFeeMap.get(stu.transportRouteId) ?? 0 : 0;
        const concPct = Number(stu.concessionPercent ?? 0);
        const concession = roundMoney((tuition * concPct) / 100);
        const total = roundMoney(tuition + transport + parsed.data.otherAmount - concession);

        await tx.insert(feeInvoices).values({
          invoiceNo: `INV-2026-${String(seq).padStart(4, '0')}`,
          studentId: stu.id,
          periodLabel: parsed.data.periodLabel.trim(),
          dueDate: parsed.data.dueDate,
          tuitionAmount: toMoneyString(tuition),
          transportAmount: toMoneyString(transport),
          otherAmount: toMoneyString(parsed.data.otherAmount),
          concessionAmount: toMoneyString(concession),
          lateFineAmount: '0.00',
          totalAmount: toMoneyString(total),
          paidAmount: '0.00',
          status: 'UNPAID',
        });
        seq++;
        createdCount++;
      }
    });

    await logAudit(req, 'GENERATE_INVOICES', 'fees', parsed.data.periodLabel, `Generated ${createdCount} invoices`);
    res.status(201).json({ created: createdCount });
  } catch (error) {
    console.error('Generate invoices error:', error);
    res.status(500).json({ error: 'Unable to generate invoices.' });
  }
});

// Collect Fee (transactional, numbered receipt)
financeRouter.post('/fees/collect', requireAuth, requirePermission('fees', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        invoiceId: z.coerce.number().int().positive(),
        amount: z.coerce.number().positive(),
        paymentMode: z.enum(['CASH', 'CHEQUE', 'UPI', 'BANK_TRANSFER']),
        referenceNo: z.string().optional().default(''),
        lateFine: z.coerce.number().min(0).default(0),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid payment amount and mode.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [inv] = await tx.select().from(feeInvoices).where(eq(feeInvoices.id, parsed.data.invoiceId)).limit(1);
      if (!inv || inv.status === 'CANCELLED') {
        throw new Error('INVOICE_NOT_FOUND');
      }
      const newLateFine = roundMoney(Number(inv.lateFineAmount) + parsed.data.lateFine);
      const newTotal = roundMoney(Number(inv.totalAmount) + parsed.data.lateFine);
      const balance = roundMoney(newTotal - Number(inv.paidAmount));
      if (parsed.data.amount > balance + 0.01) {
        throw new Error(`OVERPAYMENT:${balance.toFixed(2)}`);
      }

      const allPays = await tx.select().from(payments);
      const receiptNo = `RCP-2026-${String(allPays.length + 1).padStart(4, '0')}`;

      const [payment] = await tx
        .insert(payments)
        .values({
          receiptNo,
          invoiceId: inv.id,
          studentId: inv.studentId,
          amount: toMoneyString(parsed.data.amount),
          paymentMode: parsed.data.paymentMode,
          referenceNo: parsed.data.referenceNo?.trim() ?? '',
          paymentDate: getTodayISO(),
          collectedBy: req.appUser!.email,
          isReversal: false,
        })
        .returning();

      const newPaid = roundMoney(Number(inv.paidAmount) + parsed.data.amount);
      const newStatus = newPaid >= newTotal - 0.01 ? 'PAID' : 'PARTIAL';

      const [updatedInvoice] = await tx
        .update(feeInvoices)
        .set({
          lateFineAmount: toMoneyString(newLateFine),
          totalAmount: toMoneyString(newTotal),
          paidAmount: toMoneyString(newPaid),
          status: newStatus,
        })
        .where(eq(feeInvoices.id, inv.id))
        .returning();

      return { payment, invoice: updatedInvoice };
    });

    await logAudit(
      req,
      'COLLECT_FEE',
      'fees',
      result.payment.receiptNo,
      `Collected ₹${result.payment.amount} via ${result.payment.paymentMode}`,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'INVOICE_NOT_FOUND') {
        res.status(404).json({ error: 'Invoice not found or already cancelled.' });
        return;
      }
      if (error.message.startsWith('OVERPAYMENT:')) {
        res.status(400).json({ error: `Payment exceeds pending balance (₹${error.message.split(':')[1]}).` });
        return;
      }
    }
    console.error('Collect fee error:', error);
    res.status(500).json({ error: 'Unable to record fee payment.' });
  }
});

// Receipts list
financeRouter.get('/fees/payments', requireAuth, requirePermission('fees', 'view'), async (_req, res) => {
  try {
    const rows = await db.select().from(payments).orderBy(desc(payments.createdAt));
    const allStudents = await db.select().from(students);
    const allInvoices = await db.select().from(feeInvoices);
    const stuMap = new Map(allStudents.map((s) => [s.id, s]));
    const invMap = new Map(allInvoices.map((i) => [i.id, i]));
    const enriched = rows.map((p) => {
      const stu = stuMap.get(p.studentId);
      const inv = invMap.get(p.invoiceId);
      return {
        ...p,
        studentName: stu?.fullName ?? '',
        admissionNo: stu?.admissionNo ?? '',
        invoiceNo: inv?.invoiceNo ?? '',
        periodLabel: inv?.periodLabel ?? '',
      };
    });
    res.json({ payments: enriched });
  } catch (error) {
    console.error('Payments fetch error:', error);
    res.status(500).json({ error: 'Unable to load receipts.' });
  }
});

// Reverse a receipt (NEVER delete financial records!)
financeRouter.post('/fees/payments/:id/reverse', requireAuth, requirePermission('fees', 'approve'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = z.object({ reason: z.string().min(4).max(200) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a cancellation reason (min 4 characters).' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [orig] = await tx.select().from(payments).where(eq(payments.id, id)).limit(1);
      if (!orig) throw new Error('NOT_FOUND');
      if (orig.isReversal) throw new Error('ALREADY_REVERSAL');
      const existingRev = await tx.select().from(payments).where(eq(payments.reversedPaymentId, orig.id)).limit(1);
      if (existingRev.length > 0) throw new Error('ALREADY_REVERSED');

      const allPays = await tx.select().from(payments);
      const revNo = `REV-2026-${String(allPays.length + 1).padStart(4, '0')}`;

      const [reversal] = await tx
        .insert(payments)
        .values({
          receiptNo: revNo,
          invoiceId: orig.invoiceId,
          studentId: orig.studentId,
          amount: orig.amount,
          paymentMode: orig.paymentMode,
          referenceNo: `REVERSAL OF ${orig.receiptNo}`,
          paymentDate: getTodayISO(),
          collectedBy: req.appUser!.email,
          isReversal: true,
          reversedPaymentId: orig.id,
          reversalReason: parsed.data.reason.trim(),
        })
        .returning();

      const [inv] = await tx.select().from(feeInvoices).where(eq(feeInvoices.id, orig.invoiceId)).limit(1);
      if (inv) {
        const newPaid = roundMoney(Math.max(0, Number(inv.paidAmount) - Number(orig.amount)));
        const newStatus = newPaid <= 0 ? 'UNPAID' : newPaid >= Number(inv.totalAmount) - 0.01 ? 'PAID' : 'PARTIAL';
        await tx
          .update(feeInvoices)
          .set({ paidAmount: toMoneyString(newPaid), status: newStatus })
          .where(eq(feeInvoices.id, inv.id));
      }

      return { reversal, originalReceiptNo: orig.receiptNo };
    });

    await logAudit(
      req,
      'REVERSE_RECEIPT',
      'fees',
      result.reversal.receiptNo,
      `Reversed ${result.originalReceiptNo}: ${parsed.data.reason}`,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Receipt not found.' });
        return;
      }
      if (error.message === 'ALREADY_REVERSAL' || error.message === 'ALREADY_REVERSED') {
        res.status(400).json({ error: 'This receipt has already been reversed.' });
        return;
      }
    }
    console.error('Reverse receipt error:', error);
    res.status(500).json({ error: 'Unable to reverse receipt.' });
  }
});

// --- Vouchers & Day Book (Accounts) ---
financeRouter.get('/accounts/vouchers', requireAuth, requirePermission('accounts', 'view'), async (_req, res) => {
  try {
    const rows = await db.select().from(vouchers).orderBy(desc(vouchers.voucherDate), desc(vouchers.id));
    res.json({ vouchers: rows });
  } catch (error) {
    console.error('Vouchers fetch error:', error);
    res.status(500).json({ error: 'Unable to load vouchers.' });
  }
});

financeRouter.post('/accounts/vouchers', requireAuth, requirePermission('accounts', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        voucherType: z.enum(['RECEIPT', 'PAYMENT', 'EXPENSE']),
        category: z.string().min(2).max(80),
        accountName: z.string().min(2).max(80),
        amount: z.coerce.number().positive(),
        voucherDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        partyName: z.string().min(2).max(120),
        narration: z.string().min(3).max(240),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid voucher entry.' });
      return;
    }
    const existing = await db.select().from(vouchers);
    const voucherNo = `VCH-2026-${String(existing.length + 1).padStart(4, '0')}`;
    const [created] = await db
      .insert(vouchers)
      .values({
        voucherNo,
        ...parsed.data,
        amount: toMoneyString(parsed.data.amount),
        createdBy: req.appUser!.email,
      })
      .returning();
    await logAudit(req, 'CREATE', 'accounts', voucherNo, `${parsed.data.voucherType} ₹${created.amount} (${parsed.data.partyName})`);
    res.status(201).json({ voucher: created });
  } catch (error) {
    console.error('Create voucher error:', error);
    res.status(500).json({ error: 'Unable to save voucher.' });
  }
});

financeRouter.get('/accounts/ledger', requireAuth, requirePermission('accounts', 'view'), async (_req, res) => {
  try {
    const allPays = await db.select().from(payments);
    const allVouchers = await db.select().from(vouchers);
    const allStudents = await db.select().from(students);
    const allInvoices = await db.select().from(feeInvoices).where(ne(feeInvoices.status, 'CANCELLED'));
    const stuMap = new Map(allStudents.map((s) => [s.id, s]));

    const entries: Array<{
      date: string;
      refNo: string;
      type: string;
      particulars: string;
      debit: number;
      credit: number;
    }> = [];

    for (const p of allPays) {
      const stu = stuMap.get(p.studentId);
      const amt = Number(p.amount);
      entries.push({
        date: p.paymentDate,
        refNo: p.receiptNo,
        type: p.isReversal ? 'FEE REVERSAL' : `FEE (${p.paymentMode})`,
        particulars: `${stu?.fullName ?? 'Student'} (${stu?.admissionNo ?? ''})${p.isReversal ? ` — ${p.reversalReason}` : ''}`,
        debit: p.isReversal ? amt : 0,
        credit: p.isReversal ? 0 : amt,
      });
    }

    for (const v of allVouchers) {
      const amt = Number(v.amount);
      const isInflow = v.voucherType === 'RECEIPT';
      entries.push({
        date: v.voucherDate,
        refNo: v.voucherNo,
        type: v.voucherType,
        particulars: `${v.category}: ${v.partyName} — ${v.narration}`,
        debit: isInflow ? 0 : amt,
        credit: isInflow ? amt : 0,
      });
    }

    entries.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.refNo < b.refNo ? 1 : -1));

    const totalCredit = roundMoney(entries.reduce((s, e) => s + e.credit, 0));
    const totalDebit = roundMoney(entries.reduce((s, e) => s + e.debit, 0));
    const totalFeeDues = roundMoney(
      allInvoices.reduce((s, i) => s + Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)), 0),
    );

    res.json({
      entries,
      totals: {
        totalCredit,
        totalDebit,
        netBalance: roundMoney(totalCredit - totalDebit),
        totalFeeDues,
      },
    });
  } catch (error) {
    console.error('Ledger fetch error:', error);
    res.status(500).json({ error: 'Unable to load day book ledger.' });
  }
});

// --- Payroll ---
financeRouter.get('/payroll', requireAuth, requirePermission('payroll', 'view'), async (_req, res) => {
  try {
    const runs = await db.select().from(payrollRuns).orderBy(desc(payrollRuns.monthLabel));
    const slips = await db.select().from(payslips);
    const allStaff = await db.select().from(staff);
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    const enrichedRuns = runs.map((r) => ({
      ...r,
      slips: slips
        .filter((sl) => sl.runId === r.id)
        .map((sl) => ({
          ...sl,
          staffName: staffMap.get(sl.staffId)?.fullName ?? '',
          empCode: staffMap.get(sl.staffId)?.empCode ?? '',
          designation: staffMap.get(sl.staffId)?.designation ?? '',
          department: staffMap.get(sl.staffId)?.department ?? '',
        })),
    }));
    res.json({ runs: enrichedRuns });
  } catch (error) {
    console.error('Payroll fetch error:', error);
    res.status(500).json({ error: 'Unable to load payroll runs.' });
  }
});

financeRouter.post('/payroll/run', requireAuth, requirePermission('payroll', 'create'), async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ monthLabel: z.string().regex(/^\d{4}-\d{2}$/) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter payroll month as YYYY-MM.' });
      return;
    }

    const activeStaff = await db.select().from(staff).where(eq(staff.status, 'ACTIVE'));
    const approvedLwp = await db.select().from(leaveRequests).where(eq(leaveRequests.status, 'APPROVED'));

    let totalGross = 0;
    let totalDeductions = 0;
    let totalNet = 0;

    const slipRows = activeStaff.map((st) => {
      const basic = Number(st.basicSalary);
      const hra = Number(st.hra);
      const allow = Number(st.allowances);
      const defDed = Number(st.defaultDeductions);
      const lwpDays = approvedLwp
        .filter(
          (l) =>
            l.staffId === st.id &&
            l.leaveType === 'LWP' &&
            l.fromDate.startsWith(parsed.data.monthLabel),
        )
        .reduce((s, l) => s + l.days, 0);
      const lwpDed = roundMoney((basic / 30) * lwpDays);
      const gross = roundMoney(basic + hra + allow);
      const totalDed = roundMoney(defDed + lwpDed);
      const net = roundMoney(Math.max(0, gross - totalDed));

      totalGross += gross;
      totalDeductions += totalDed;
      totalNet += net;

      return {
        staffId: st.id,
        basicSalary: toMoneyString(basic),
        hra: toMoneyString(hra),
        allowances: toMoneyString(allow),
        lwpDays,
        lwpDeduction: toMoneyString(lwpDed),
        otherDeductions: toMoneyString(defDed),
        netPay: toMoneyString(net),
      };
    });

    const run = await db.transaction(async (tx) => {
      const [createdRun] = await tx
        .insert(payrollRuns)
        .values({
          monthLabel: parsed.data.monthLabel,
          processedBy: req.appUser!.email,
          totalGross: toMoneyString(totalGross),
          totalDeductions: toMoneyString(totalDeductions),
          totalNet: toMoneyString(totalNet),
          status: 'DRAFT',
        })
        .returning();
      await tx.insert(payslips).values(slipRows.map((s) => ({ ...s, runId: createdRun.id })));
      return createdRun;
    });

    await logAudit(req, 'RUN_PAYROLL', 'payroll', run.monthLabel, `Prepared draft payroll for ${slipRows.length} staff`);
    res.status(201).json({ run });
  } catch (error) {
    console.error('Payroll run error:', error);
    res.status(400).json({ error: 'Payroll for this month already exists.' });
  }
});

financeRouter.patch('/payroll/:id/approve', requireAuth, requirePermission('payroll', 'approve'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [updated] = await db
      .update(payrollRuns)
      .set({ status: 'PAID', approvedBy: req.appUser!.displayName })
      .where(eq(payrollRuns.id, id))
      .returning();
    await logAudit(req, 'APPROVE_PAYROLL', 'payroll', updated?.monthLabel ?? String(id), `Approved and marked paid ₹${updated?.totalNet}`);
    res.json({ run: updated });
  } catch (error) {
    console.error('Payroll approve error:', error);
    res.status(500).json({ error: 'Unable to approve payroll.' });
  }
});
