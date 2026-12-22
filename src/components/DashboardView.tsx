import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarCheck2,
  ChevronRight,
  IndianRupee,
  Users,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateShort, formatINR, hasPermission, type AccessGroup, type AppModule, type AppRole } from '../shared/rbac.ts';
import type { DashboardSummaryDTO } from '../shared/types.ts';
import { Banner, PageHeader, Panel, TableSkeleton } from './UiPrimitives.tsx';

interface DashboardData extends DashboardSummaryDTO {
  canSeeFinance: boolean;
}

export function DashboardView({
  role,
  accessGroups = [],
  onNavigate,
}: {
  role: AppRole;
  accessGroups?: AccessGroup[];
  onNavigate: (mod: AppModule) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/dashboard');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to load dashboard.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [role]);

  if (loading) {
    return (
      <div>
        <PageHeader title="Dashboard" subtitle="Daily school overview and pending actions" />
        <Panel>
          <TableSkeleton rows={6} cols={4} />
        </Panel>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div>
        <PageHeader title="Dashboard" />
        <Banner type="error" message={error || 'Unable to load data.'} />
      </div>
    );
  }

  const maxStrength = Math.max(1, ...data.classStrength.map((c) => c.count));
  const attPct =
    data.todayAttendanceMarked > 0
      ? Math.round((data.todayPresent / data.todayAttendanceMarked) * 100)
      : 0;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="Vidyashram Public School · Academic Year 2026–27"
        actions={
          <>
            {hasPermission(role, 'students', 'create', accessGroups) ? (
              <button type="button" onClick={() => onNavigate('students')} className="sd-btn-navy">
                New Admission
              </button>
            ) : null}
            {hasPermission(role, 'fees', 'create', accessGroups) ? (
              <button type="button" onClick={() => onNavigate('fees')} className="sd-btn-primary">
                Collect Fee
              </button>
            ) : null}
            {hasPermission(role, 'attendance', 'create', accessGroups) ? (
              <button type="button" onClick={() => onNavigate('attendance')} className="sd-btn-secondary">
                Mark Attendance
              </button>
            ) : null}
          </>
        }
      />

      {/* Asymmetric 12-column Bento Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4">
        {/* Bento Row 1: 4 tactile KPI tiles */}
        <Panel className="lg:col-span-3 p-4 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[12px] font-medium text-[#475569]">Active Students</p>
              <p className="text-[28px] font-bold text-[#0F172A] mt-1 font-mono tabular-nums leading-none">
                {data.totalStudents}
              </p>
            </div>
            <div className="w-10 h-10 sd-icon-emboss flex items-center justify-center text-[#1F3A5F] shrink-0">
              <Users className="w-4.5 h-4.5" />
            </div>
          </div>
          <p className="text-[12px] text-[#475569] mt-3 tabular-nums">{data.activeStaff} active staff</p>
        </Panel>

        <Panel className="lg:col-span-3 p-4 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[12px] font-medium text-[#475569]">Today&apos;s Attendance</p>
              <p className="text-[28px] font-bold text-[#0F172A] mt-1 font-mono tabular-nums leading-none">
                {data.todayAttendanceMarked > 0 ? `${attPct}%` : '—'}
              </p>
            </div>
            <div className="w-10 h-10 sd-icon-emboss flex items-center justify-center text-[#2563EB] shrink-0">
              <CalendarCheck2 className="w-4.5 h-4.5" />
            </div>
          </div>
          <p className="text-[12px] text-[#475569] mt-3 tabular-nums">
            {data.todayPresent} present · {data.todayAbsent} absent
          </p>
        </Panel>

        {data.canSeeFinance ? (
          <>
            <Panel className="lg:col-span-3 p-4 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[12px] font-medium text-[#475569]">Fee Collection (Today)</p>
                  <p className="text-[24px] font-bold text-[#15803D] mt-1 font-mono tabular-nums leading-none">
                    {formatINR(data.todayFeeCollection)}
                  </p>
                </div>
                <div className="w-10 h-10 sd-icon-emboss flex items-center justify-center text-[#15803D] shrink-0">
                  <IndianRupee className="w-4.5 h-4.5" />
                </div>
              </div>
              <p className="text-[12px] text-[#475569] mt-3 font-mono tabular-nums">
                Month: {formatINR(data.totalMonthCollection)}
              </p>
            </Panel>

            <Panel className="lg:col-span-3 p-4 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[12px] font-medium text-[#475569]">Pending Fee Dues</p>
                  <p className="text-[24px] font-bold text-[#B91C1C] mt-1 font-mono tabular-nums leading-none">
                    {formatINR(data.totalFeeDues)}
                  </p>
                </div>
                <div className="w-10 h-10 sd-icon-emboss flex items-center justify-center text-[#B91C1C] shrink-0">
                  <AlertCircle className="w-4.5 h-4.5" />
                </div>
              </div>
              <p className="text-[12px] text-[#475569] mt-3 tabular-nums">
                {data.pendingLeaves} leave · {data.pendingTCs} TC pending
              </p>
            </Panel>
          </>
        ) : (
          <>
            <Panel className="lg:col-span-3 p-4 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[12px] font-medium text-[#475569]">Pending Approvals</p>
                  <p className="text-[28px] font-bold text-[#0F172A] mt-1 font-mono tabular-nums leading-none">
                    {data.pendingLeaves + data.pendingTCs}
                  </p>
                </div>
                <div className="w-10 h-10 sd-icon-emboss flex items-center justify-center text-[#1F3A5F] shrink-0">
                  <AlertCircle className="w-4.5 h-4.5" />
                </div>
              </div>
              <p className="text-[12px] text-[#475569] mt-3 tabular-nums">
                {data.pendingLeaves} leave · {data.pendingTCs} TC
              </p>
            </Panel>

            <Panel className="lg:col-span-3 p-4 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[12px] font-medium text-[#475569]">Overdue Library Books</p>
                  <p className="text-[28px] font-bold text-[#B45309] mt-1 font-mono tabular-nums leading-none">
                    {data.overdueBooks}
                  </p>
                </div>
                <div className="w-10 h-10 sd-icon-emboss flex items-center justify-center text-[#B45309] shrink-0">
                  <BookOpen className="w-4.5 h-4.5" />
                </div>
              </div>
              <p className="text-[12px] text-[#475569] mt-3">Across active loans</p>
            </Panel>
          </>
        )}

        {/* Bento Row 2: Wide Class Strength Meter + Pending Actions Queue */}
        <Panel className="sm:col-span-2 lg:col-span-8 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[15px] font-bold text-[#0F172A]">Class-wise Student Strength</h2>
            <span className="text-[12px] font-medium text-[#475569] font-mono tabular-nums">
              Total {data.totalStudents} students
            </span>
          </div>
          <div className="space-y-3">
            {data.classStrength.map((c) => {
              const widthPct = Math.max(5, Math.round((c.count / maxStrength) * 100));
              return (
                <div key={c.className} className="grid grid-cols-[84px_1fr_44px] items-center gap-3 text-[13px]">
                  <span className="font-semibold text-[#1E293B] truncate">{c.className}</span>
                  <div className="h-4 sd-track overflow-hidden p-[1px]">
                    <div className="h-full sd-bar-fill transition-all" style={{ width: `${widthPct}%` }} />
                  </div>
                  <span className="text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                    {c.count}
                  </span>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel className="sm:col-span-2 lg:col-span-4 p-5">
          <h2 className="text-[15px] font-bold text-[#0F172A] mb-3.5">Pending Actions</h2>
          <div className="space-y-2.5 text-[13px]">
            <button
              type="button"
              onClick={() => onNavigate('staff')}
              disabled={!hasPermission(role, 'staff', 'view', accessGroups)}
              className="w-full px-3.5 py-2.5 rounded-[12px] bg-gradient-to-b from-white/95 to-[#EDF2F8]/90 border border-white shadow-[inset_0_1px_0_#FFFFFF,0_2px_6px_-3px_rgba(15,23,42,0.14)] flex items-center justify-between text-left hover:border-blue-300/80 active:translate-y-[1px] transition-all disabled:opacity-55"
            >
              <span className="font-medium text-[#1E293B]">Staff leave requests</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums text-[#0F172A]">
                {data.pendingLeaves}
                <ChevronRight className="w-3.5 h-3.5 text-[#64748B]" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('students')}
              disabled={!hasPermission(role, 'students', 'view', accessGroups)}
              className="w-full px-3.5 py-2.5 rounded-[12px] bg-gradient-to-b from-white/95 to-[#EDF2F8]/90 border border-white shadow-[inset_0_1px_0_#FFFFFF,0_2px_6px_-3px_rgba(15,23,42,0.14)] flex items-center justify-between text-left hover:border-blue-300/80 active:translate-y-[1px] transition-all disabled:opacity-55"
            >
              <span className="font-medium text-[#1E293B]">Transfer certificates</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums text-[#0F172A]">
                {data.pendingTCs}
                <ChevronRight className="w-3.5 h-3.5 text-[#64748B]" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('library')}
              disabled={!hasPermission(role, 'library', 'view', accessGroups)}
              className="w-full px-3.5 py-2.5 rounded-[12px] bg-gradient-to-b from-white/95 to-[#EDF2F8]/90 border border-white shadow-[inset_0_1px_0_#FFFFFF,0_2px_6px_-3px_rgba(15,23,42,0.14)] flex items-center justify-between text-left hover:border-blue-300/80 active:translate-y-[1px] transition-all disabled:opacity-55"
            >
              <span className="font-medium text-[#1E293B]">Overdue library books</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums text-[#B45309]">
                {data.overdueBooks}
                <ChevronRight className="w-3.5 h-3.5 text-[#64748B]" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              disabled={!hasPermission(role, 'attendance', 'view', accessGroups)}
              className="w-full px-3.5 py-2.5 rounded-[12px] bg-gradient-to-b from-white/95 to-[#EDF2F8]/90 border border-white shadow-[inset_0_1px_0_#FFFFFF,0_2px_6px_-3px_rgba(15,23,42,0.14)] flex items-center justify-between text-left hover:border-blue-300/80 active:translate-y-[1px] transition-all disabled:opacity-55"
            >
              <span className="font-medium text-[#1E293B]">Attendance entries today</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums text-[#0F172A]">
                {data.todayAttendanceMarked}
                <ChevronRight className="w-3.5 h-3.5 text-[#64748B]" />
              </span>
            </button>
          </div>
        </Panel>

        {/* Bento Row 3: Recent Fee Receipts + Latest Notices */}
        {data.canSeeFinance ? (
          <Panel className="sm:col-span-2 lg:col-span-7">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200/70">
              <h2 className="text-[15px] font-bold text-[#0F172A]">Recent Fee Receipts</h2>
              {hasPermission(role, 'fees', 'view', accessGroups) ? (
                <button
                  type="button"
                  onClick={() => onNavigate('fees')}
                  className="text-[12px] font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                >
                  Open Fees
                </button>
              ) : null}
            </div>
            <div className="overflow-x-auto">
              <table className="sd-table">
                <thead>
                  <tr>
                    <th>Receipt No.</th>
                    <th>Student</th>
                    <th>Date</th>
                    <th className="text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="font-mono text-[12px]">{p.receiptNo}</td>
                      <td>
                        <div className="font-semibold">{p.studentName}</div>
                        <div className="text-[11px] text-[#475569]">
                          {p.admissionNo} · {p.paymentMode}
                        </div>
                      </td>
                      <td className="text-[#475569] whitespace-nowrap">
                        {formatDateShort(p.paymentDate)}
                      </td>
                      <td
                        className={`text-right font-mono tabular-nums font-semibold ${
                          p.isReversal ? 'text-[#B91C1C]' : 'text-[#15803D]'
                        }`}
                      >
                        {p.isReversal ? '-' : ''}
                        {formatINR(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        ) : null}

        <Panel className={`sm:col-span-2 ${data.canSeeFinance ? 'lg:col-span-5' : 'lg:col-span-12'}`}>
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200/70">
            <h2 className="text-[15px] font-bold text-[#0F172A]">Latest Notices</h2>
            <button
              type="button"
              onClick={() => onNavigate('notices')}
              className="text-[12px] font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
            >
              View All
            </button>
          </div>
          <div className="divide-y divide-slate-200/70">
            {data.recentNotices.map((n) => (
              <div key={n.id} className="px-5 py-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[13px] font-semibold text-[#0F172A]">{n.title}</p>
                  <span className="text-[11px] font-medium text-[#475569] whitespace-nowrap shrink-0">
                    {n.targetRole}
                  </span>
                </div>
                <p className="text-[12px] text-[#334155] mt-1 line-clamp-2">{n.body}</p>
                <p className="text-[11px] text-[#475569] mt-1">
                  {n.publishedBy} · {formatDateShort(n.publishedAt)}
                </p>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
