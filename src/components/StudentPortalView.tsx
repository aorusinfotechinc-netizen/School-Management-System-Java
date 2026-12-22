import { useEffect, useState } from 'react';
import { authFetch } from '../lib/auth-client.ts';
import { formatDateShort, formatINR } from '../shared/rbac.ts';
import { Banner, EmptyState, PageHeader, Panel, StatusText, TableSkeleton } from './UiPrimitives.tsx';

interface StudentPortalPayload {
  linked: boolean;
  student: {
    id: number;
    admissionNo: string;
    fullName: string;
    className: string;
    sectionName: string;
    rollNo: number;
    classTeacher: string;
  } | null;
  attendance?: { percentage: number; totalDays: number; presentDays: number };
  results?: Array<{
    examName: string;
    term: string;
    subjects: Array<{ subject: string; obtained: number; maxMarks: number; isAbsent: boolean; remark: string }>;
    percentage: number;
    grade: string;
  }>;
  invoices?: Array<{ id: number; invoiceNo: string; periodLabel: string; totalAmount: string; paidAmount: string; status: string }>;
  homework?: Array<{ id: number; title: string; subjectName: string; instructions: string; dueDate: string }>;
  libraryLoans?: Array<{ id: number; bookTitle: string; accessionNo: string; dueDate: string; status: string; overdueDays: number; fine: number }>;
  notices?: Array<{ id: number; title: string; body: string; publishedBy: string; publishedAt: string }>;
}

export function StudentPortalView() {
  const [data, setData] = useState<StudentPortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const res = await authFetch('/api/student-portal');
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to load student portal.');
        setData(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load student portal.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div>
        <PageHeader title="Student Portal" />
        <Panel><TableSkeleton rows={6} cols={4} /></Panel>
      </div>
    );
  }
  if (error) return <Banner type="error" message={error} />;
  if (!data?.linked || !data.student) {
    return (
      <Panel>
        <EmptyState
          title="No student record linked"
          description="Contact the school office to link this Gmail to your admission record."
        />
      </Panel>
    );
  }

  const pendingDues = (data.invoices ?? []).reduce(
    (sum, i) => sum + Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)),
    0,
  );

  return (
    <div>
      <PageHeader
        title={`Student Portal — ${data.student.fullName}`}
        subtitle={`${data.student.className} - ${data.student.sectionName} · Admission No. ${data.student.admissionNo} · Roll ${data.student.rollNo}`}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Panel className="p-4">
          <p className="text-[12px] text-[#64748B]">Attendance</p>
          <p className="text-[22px] font-semibold font-mono tabular-nums text-[#1F3A5F] mt-1">
            {data.attendance?.percentage ?? 0}%
          </p>
        </Panel>
        <Panel className="p-4">
          <p className="text-[12px] text-[#64748B]">Latest Result</p>
          <p className="text-[22px] font-semibold font-mono tabular-nums mt-1">
            {data.results?.[0] ? `${data.results[0].percentage}% (${data.results[0].grade})` : '—'}
          </p>
        </Panel>
        <Panel className="p-4">
          <p className="text-[12px] text-[#64748B]">Pending Fees</p>
          <p className={`text-[22px] font-semibold font-mono tabular-nums mt-1 ${pendingDues > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
            {formatINR(pendingDues)}
          </p>
        </Panel>
        <Panel className="p-4">
          <p className="text-[12px] text-[#64748B]">Library Books</p>
          <p className="text-[22px] font-semibold font-mono tabular-nums mt-1">
            {(data.libraryLoans ?? []).filter((l) => l.status === 'ISSUED').length}
          </p>
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <Panel>
          <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">Published Marks</div>
          {data.results?.[0]?.subjects.length ? (
            <table className="sd-table">
              <thead><tr><th>Subject</th><th className="text-right">Marks</th><th>Remark</th></tr></thead>
              <tbody>
                {data.results[0].subjects.map((sub, idx) => (
                  <tr key={idx}>
                    <td className="font-medium">{sub.subject}</td>
                    <td className="text-right font-mono tabular-nums">{sub.isAbsent ? 'AB' : `${sub.obtained}/${sub.maxMarks}`}</td>
                    <td className="text-[#64748B]">{sub.remark}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title="No published results yet" description="Results appear once approved and published." />
          )}
        </Panel>

        <Panel>
          <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">My Library Books</div>
          {(data.libraryLoans ?? []).length ? (
            <table className="sd-table">
              <thead><tr><th>Book</th><th>Due Date</th><th className="text-right">Fine</th><th>Status</th></tr></thead>
              <tbody>
                {(data.libraryLoans ?? []).map((l) => (
                  <tr key={l.id}>
                    <td>
                      <div className="font-medium">{l.bookTitle}</div>
                      <div className="font-mono text-[11px] text-[#64748B]">{l.accessionNo}</div>
                    </td>
                    <td className={l.overdueDays > 0 ? 'text-[#DC2626] font-medium' : ''}>{formatDateShort(l.dueDate)}</td>
                    <td className="text-right font-mono tabular-nums">{l.fine > 0 ? formatINR(l.fine) : '—'}</td>
                    <td><StatusText status={l.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title="No books borrowed" description="Books issued to your admission number appear here." />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel>
          <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">Homework</div>
          <div className="divide-y divide-[#E2E8F0]">
            {(data.homework ?? []).map((h) => (
              <div key={h.id} className="p-3.5">
                <div className="flex justify-between text-[13px]">
                  <span className="font-semibold">{h.title}</span>
                  <span className="text-[12px] text-[#64748B]">Due {formatDateShort(h.dueDate)}</span>
                </div>
                <p className="text-[12px] text-[#475569] mt-0.5">{h.subjectName} — {h.instructions}</p>
              </div>
            ))}
          </div>
        </Panel>

        <Panel>
          <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">School Notices</div>
          <div className="divide-y divide-[#E2E8F0]">
            {(data.notices ?? []).map((n) => (
              <div key={n.id} className="p-3.5">
                <p className="text-[13px] font-semibold">{n.title}</p>
                <p className="text-[12px] text-[#475569] mt-0.5">{n.body}</p>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
