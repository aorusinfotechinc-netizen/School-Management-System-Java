import { useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateShort, formatINR } from '../shared/rbac.ts';
import { Banner, EmptyState, PageHeader, Panel, StatusText, TableSkeleton } from './UiPrimitives.tsx';

interface PortalPayload {
  linked: boolean;
  child: {
    id: number;
    admissionNo: string;
    fullName: string;
    className: string;
    sectionName: string;
    rollNo: number;
    classTeacher: string;
    guardianName: string;
  } | null;
  attendance?: {
    percentage: number;
    totalDays: number;
    presentDays: number;
    recent: Array<{ attendanceDate: string; status: string }>;
  };
  results?: Array<{
    examName: string;
    term: string;
    subjects: Array<{ subject: string; obtained: number; maxMarks: number; isAbsent: boolean; remark: string }>;
    total: number;
    maxTotal: number;
    percentage: number;
    grade: string;
  }>;
  invoices?: Array<{
    id: number;
    invoiceNo: string;
    periodLabel: string;
    dueDate: string;
    totalAmount: string;
    paidAmount: string;
    status: string;
  }>;
  homework?: Array<{ id: number; title: string; subjectName: string; instructions: string; dueDate: string }>;
  notices?: Array<{ id: number; title: string; body: string; publishedBy: string; publishedAt: string }>;
  canSwitchChild?: boolean;
  sampleChildren?: Array<{ id: number; fullName: string; admissionNo: string }>;
}

export function ParentPortalView() {
  const [data, setData] = useState<PortalPayload | null>(null);
  const [studentId, setStudentId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load(id?: string) {
    setLoading(true);
    setError('');
    try {
      const qs = id ? `?studentId=${id}` : '';
      const res = await authFetch(`/api/parent-portal${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to load portal.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load portal.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(studentId);
  }, [studentId]);

  if (loading) {
    return (
      <div>
        <PageHeader title="Parent Portal" subtitle="Read-only child attendance, results, fees, homework, and notices" />
        <Panel><TableSkeleton rows={6} cols={4} /></Panel>
      </div>
    );
  }

  if (error) {
    return <Banner type="error" message={error} />;
  }

  if (!data?.linked || !data.child) {
    return (
      <div>
        <PageHeader title="Parent Portal" />
        <Panel>
          <EmptyState
            title="No student linked to this account"
            description="Ask the school office to link your email address to your child's student profile."
          />
        </Panel>
      </div>
    );
  }

  const pendingDues = (data.invoices ?? []).reduce(
    (sum, inv) => sum + Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount)),
    0,
  );

  return (
    <div>
      <PageHeader
        title={`Parent Portal — ${data.child.fullName}`}
        subtitle={`${data.child.className} - ${data.child.sectionName} · Admission No. ${data.child.admissionNo} · Class Teacher: ${data.child.classTeacher}`}
        actions={
          data.canSwitchChild && data.sampleChildren?.length ? (
            <select
              value={studentId || String(data.child.id)}
              onChange={(e) => setStudentId(e.target.value)}
              className="sd-input w-auto"
              aria-label="Preview child record"
            >
              {data.sampleChildren.map((c) => (
                <option key={c.id} value={c.id}>
                  Preview: {c.fullName} ({c.admissionNo})
                </option>
              ))}
            </select>
          ) : null
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <Panel className="p-4">
          <p className="text-[12px] text-[#64748B]">Attendance</p>
          <p className="text-[24px] font-semibold font-mono tabular-nums text-[#1F3A5F] mt-1">
            {data.attendance?.percentage ?? 0}%
          </p>
          <p className="text-[12px] text-[#64748B] mt-1">
            {data.attendance?.presentDays ?? 0} present out of {data.attendance?.totalDays ?? 0} recorded days
          </p>
        </Panel>
        <Panel className="p-4">
          <p className="text-[12px] text-[#64748B]">Published Exam Results</p>
          <p className="text-[24px] font-semibold font-mono tabular-nums text-[#1E293B] mt-1">
            {data.results?.[0] ? `${data.results[0].percentage}%` : '—'}
          </p>
          <p className="text-[12px] text-[#64748B] mt-1">
            {data.results?.[0] ? `Grade ${data.results[0].grade} · ${data.results[0].examName}` : 'No published exams yet'}
          </p>
        </Panel>
        <Panel className="p-4">
          <p className="text-[12px] text-[#64748B]">Pending Fee Dues</p>
          <p className={`text-[24px] font-semibold font-mono tabular-nums mt-1 ${pendingDues > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
            {formatINR(pendingDues)}
          </p>
          <p className="text-[12px] text-[#64748B] mt-1">
            {data.invoices?.length ?? 0} invoice(s) on record
          </p>
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <Panel>
          <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">Published Report Card</div>
          {data.results && data.results.length > 0 && data.results[0].subjects.length > 0 ? (
            <table className="sd-table">
              <thead>
                <tr><th>Subject</th><th className="text-right">Marks</th><th>Remark</th></tr>
              </thead>
              <tbody>
                {data.results[0].subjects.map((sub, i) => (
                  <tr key={i}>
                    <td className="font-medium">{sub.subject}</td>
                    <td className="text-right font-mono tabular-nums">{sub.isAbsent ? 'AB' : `${sub.obtained} / ${sub.maxMarks}`}</td>
                    <td className="text-[#64748B]">{sub.remark}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title="No published marks" description="Results will appear here after the school publishes an examination." />
          )}
        </Panel>

        <Panel>
          <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">Fee Invoices</div>
          <table className="sd-table">
            <thead>
              <tr><th>Invoice</th><th>Period</th><th className="text-right">Total</th><th className="text-right">Paid</th><th>Status</th></tr>
            </thead>
            <tbody>
              {(data.invoices ?? []).map((inv) => (
                <tr key={inv.id}>
                  <td className="font-mono text-[12px]">{inv.invoiceNo}</td>
                  <td>{inv.periodLabel}</td>
                  <td className="text-right font-mono tabular-nums">{formatINR(inv.totalAmount)}</td>
                  <td className="text-right font-mono tabular-nums">{formatINR(inv.paidAmount)}</td>
                  <td><StatusText status={inv.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel>
          <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">Homework</div>
          <div className="divide-y divide-[#E2E8F0]">
            {(data.homework ?? []).length ? (
              (data.homework ?? []).map((h) => (
                <div key={h.id} className="p-3.5">
                  <div className="flex justify-between text-[13px]">
                    <span className="font-semibold">{h.title}</span>
                    <span className="text-[12px] text-[#64748B]">Due {formatDateShort(h.dueDate)}</span>
                  </div>
                  <p className="text-[12px] text-[#475569] mt-0.5">{h.subjectName} — {h.instructions}</p>
                </div>
              ))
            ) : (
              <EmptyState title="No homework assigned" description="Assignments for your child's class will appear here." />
            )}
          </div>
        </Panel>

        <Panel>
          <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">School Notices</div>
          <div className="divide-y divide-[#E2E8F0]">
            {(data.notices ?? []).map((n) => (
              <div key={n.id} className="p-3.5">
                <p className="text-[13px] font-semibold">{n.title}</p>
                <p className="text-[12px] text-[#475569] mt-0.5">{n.body}</p>
                <p className="text-[11px] text-[#64748B] mt-1">{n.publishedBy} · {formatDateShort(n.publishedAt)}</p>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
