import React, { useEffect, useState } from 'react';
import { Plus, Printer } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatINR, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import { Banner, Field, Modal, PageHeader, Panel, StatusText, TableSkeleton } from './UiPrimitives.tsx';

interface PayslipDTO {
  id: number;
  staffId: number;
  staffName: string;
  empCode: string;
  designation: string;
  department: string;
  basicSalary: string;
  hra: string;
  allowances: string;
  lwpDays: number;
  lwpDeduction: string;
  otherDeductions: string;
  netPay: string;
}

interface PayrollRunDTO {
  id: number;
  monthLabel: string;
  processedBy: string;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  status: string;
  approvedBy: string | null;
  slips: PayslipDTO[];
}

export function PayrollView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [runs, setRuns] = useState<PayrollRunDTO[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showRunModal, setShowRunModal] = useState(false);
  const [monthLabel, setMonthLabel] = useState('2026-12');
  const [printSlip, setPrintSlip] = useState<{ run: PayrollRunDTO; slip: PayslipDTO } | null>(null);

  const canCreate = hasPermission(role, 'payroll', 'create', accessGroups);
  const canApprove = hasPermission(role, 'payroll', 'approve', accessGroups);

  async function loadAll() {
    setLoading(true);
    try {
      const res = await authFetch('/api/payroll');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Access denied.');
      const list: PayrollRunDTO[] = json.runs ?? [];
      setRuns(list);
      if (list.length && !selectedRunId) setSelectedRunId(list[0].id);
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to load payroll.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleRunPayroll(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/payroll/run', {
        method: 'POST',
        body: JSON.stringify({ monthLabel }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not run payroll.');
      setShowRunModal(false);
      setSelectedRunId(json.run.id);
      setBanner({ type: 'success', msg: `Prepared draft payroll for ${monthLabel}.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Run failed.' });
    }
  }

  async function handleApprove(run: PayrollRunDTO) {
    try {
      const res = await authFetch(`/api/payroll/${run.id}/approve`, { method: 'PATCH' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Approval failed.');
      setBanner({ type: 'success', msg: `Approved and marked payroll ${run.monthLabel} as Paid.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  const activeRun = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null;

  return (
    <div>
      <PageHeader
        title="Staff Payroll"
        subtitle="Monthly salary runs, leave-without-pay deductions, approvals, and printable payslips"
        actions={
          canCreate ? (
            <button type="button" onClick={() => setShowRunModal(true)} className="sd-btn-primary">
              <Plus className="w-3.5 h-3.5" />
              Prepare Payroll
            </button>
          ) : null
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <Panel className="p-3">
          <p className="text-[12px] font-semibold text-[#475569] px-1 mb-2">Payroll Months</p>
          <div className="space-y-1">
            {runs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRunId(r.id)}
                className={`w-full text-left px-3 py-2 rounded-[4px] text-[13px] flex items-center justify-between ${
                  activeRun?.id === r.id ? 'bg-[#1F3A5F] text-white' : 'hover:bg-[#F8FAFC] text-[#1E293B]'
                }`}
              >
                <span className="font-mono font-medium">{r.monthLabel}</span>
                <span className={`text-[11px] ${activeRun?.id === r.id ? 'text-slate-200' : 'text-[#64748B]'}`}>{r.status}</span>
              </button>
            ))}
          </div>
        </Panel>

        <Panel className="lg:col-span-3">
          {loading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : activeRun ? (
            <>
              <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#1E293B]">
                    Payroll Run — <span className="font-mono">{activeRun.monthLabel}</span>
                  </h2>
                  <p className="text-[12px] text-[#64748B]">
                    Gross {formatINR(activeRun.totalGross)} · Deductions {formatINR(activeRun.totalDeductions)} · Net {formatINR(activeRun.totalNet)} · <StatusText status={activeRun.status} />
                  </p>
                </div>
                {activeRun.status === 'DRAFT' && canApprove ? (
                  <button type="button" onClick={() => void handleApprove(activeRun)} className="sd-btn-navy">
                    Approve &amp; Mark Paid
                  </button>
                ) : null}
              </div>
              <div className="overflow-x-auto">
                <table className="sd-table">
                  <thead>
                    <tr>
                      <th>Staff</th>
                      <th className="text-right">Basic</th>
                      <th className="text-right">HRA + Allow.</th>
                      <th className="text-right">LWP Ded.</th>
                      <th className="text-right">Other Ded.</th>
                      <th className="text-right">Net Pay</th>
                      <th className="text-right">Payslip</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeRun.slips.map((sl) => (
                      <tr key={sl.id}>
                        <td>
                          <div className="font-medium">{sl.staffName}</div>
                          <div className="text-[11px] text-[#64748B]">{sl.empCode} · {sl.designation}</div>
                        </td>
                        <td className="text-right font-mono tabular-nums">{formatINR(sl.basicSalary)}</td>
                        <td className="text-right font-mono tabular-nums">{formatINR(Number(sl.hra) + Number(sl.allowances))}</td>
                        <td className="text-right font-mono tabular-nums text-[#DC2626]">{formatINR(sl.lwpDeduction)}</td>
                        <td className="text-right font-mono tabular-nums text-[#DC2626]">{formatINR(sl.otherDeductions)}</td>
                        <td className="text-right font-mono tabular-nums font-semibold">{formatINR(sl.netPay)}</td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => setPrintSlip({ run: activeRun, slip: sl })}
                            className="text-[12px] font-medium text-[#2563EB] hover:underline"
                          >
                            Print
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </Panel>
      </div>

      {showRunModal ? (
        <Modal title="Prepare Monthly Payroll" onClose={() => setShowRunModal(false)}>
          <form onSubmit={handleRunPayroll} className="space-y-3.5">
            <Field label="Month (YYYY-MM)" required>
              <input type="month" required className="sd-input font-mono" value={monthLabel} onChange={(e) => setMonthLabel(e.target.value)} />
            </Field>
            <p className="text-[12px] text-[#64748B]">
              Automatically computes gross salary, approved LWP leave deductions, and default deductions for all active staff.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowRunModal(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Create Draft Run</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {printSlip ? (
        <Modal title={`Payslip — ${printSlip.slip.staffName} (${printSlip.run.monthLabel})`} onClose={() => setPrintSlip(null)}>
          <div className="print-surface border border-[#CBD5E1] p-5 rounded-[4px] bg-white">
            <div className="text-center border-b border-[#1F3A5F] pb-2.5 mb-3.5">
              <h3 className="text-[16px] font-semibold text-[#1F3A5F]">Vidyashram Public School</h3>
              <p className="text-[12px] text-[#64748B]">Salary Payslip · {printSlip.run.monthLabel}</p>
            </div>
            <div className="grid grid-cols-2 gap-y-1.5 text-[13px] mb-4">
              <div><span className="text-[#64748B]">Name:</span> <strong>{printSlip.slip.staffName}</strong></div>
              <div><span className="text-[#64748B]">Emp Code:</span> <span className="font-mono">{printSlip.slip.empCode}</span></div>
              <div><span className="text-[#64748B]">Designation:</span> {printSlip.slip.designation}</div>
              <div><span className="text-[#64748B]">Department:</span> {printSlip.slip.department}</div>
            </div>
            <div className="border-t border-b border-[#CBD5E1] py-2 space-y-1.5 text-[13px]">
              <div className="flex justify-between"><span>Basic Salary</span><span className="font-mono tabular-nums">{formatINR(printSlip.slip.basicSalary)}</span></div>
              <div className="flex justify-between"><span>House Rent Allowance (HRA)</span><span className="font-mono tabular-nums">{formatINR(printSlip.slip.hra)}</span></div>
              <div className="flex justify-between"><span>Other Allowances</span><span className="font-mono tabular-nums">{formatINR(printSlip.slip.allowances)}</span></div>
              <div className="flex justify-between text-[#DC2626]"><span>LWP Deduction ({printSlip.slip.lwpDays} days)</span><span className="font-mono tabular-nums">-{formatINR(printSlip.slip.lwpDeduction)}</span></div>
              <div className="flex justify-between text-[#DC2626]"><span>Standard Deductions (PF/TDS)</span><span className="font-mono tabular-nums">-{formatINR(printSlip.slip.otherDeductions)}</span></div>
            </div>
            <div className="pt-3 flex justify-between text-[15px] font-semibold">
              <span>Net Salary Payable</span>
              <span className="font-mono tabular-nums">{formatINR(printSlip.slip.netPay)}</span>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4 no-print">
            <button type="button" onClick={() => setPrintSlip(null)} className="sd-btn-secondary">Close</button>
            <button type="button" onClick={() => window.print()} className="sd-btn-navy">
              <Printer className="w-3.5 h-3.5" />
              Print Payslip
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
