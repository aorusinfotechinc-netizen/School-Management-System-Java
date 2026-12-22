import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { downloadCSV, formatDateShort, getTodayISO, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import type { SectionDTO } from '../shared/types.ts';
import { Banner, EmptyState, PageHeader, Panel, StatusText, TabBar, TableSkeleton } from './UiPrimitives.tsx';

interface StudentAttRow {
  studentId: number;
  admissionNo: string;
  rollNo: number;
  fullName: string;
  guardianPhone: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE';
  marked: boolean;
}

interface StaffAttRow {
  staffId: number;
  empCode: string;
  fullName: string;
  designation: string;
  status: 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'LEAVE';
  inTime: string | null;
  outTime: string | null;
}

interface SummaryRow {
  studentId: number;
  admissionNo: string;
  fullName: string;
  className: string;
  sectionName: string;
  totalDays: number;
  presentDays: number;
  absentDays: number;
  percentage: number;
  lowAttendance: boolean;
}

export function AttendanceView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [tab, setTab] = useState<'students' | 'staff' | 'summary'>('students');
  const [sections, setSections] = useState<SectionDTO[]>([]);
  const [sectionId, setSectionId] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [records, setRecords] = useState<StudentAttRow[]>([]);
  const [staffRecords, setStaffRecords] = useState<StaffAttRow[]>([]);
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [isLocked, setIsLocked] = useState(false);
  const [holidayTitle, setHolidayTitle] = useState<string | null>(null);
  const [editReason, setEditReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'success' | 'info'; msg: string } | null>(null);

  const canMark = hasPermission(role, 'attendance', 'create', accessGroups);

  useEffect(() => {
    void (async () => {
      try {
        const res = await authFetch('/api/academics/meta');
        const json = await res.json();
        const secs: SectionDTO[] = json.sections ?? [];
        setSections(secs);
        const sec10A = secs.find((s) => s.className === 'Class 10' && s.name === 'A') ?? secs[0];
        if (sec10A) setSectionId(String(sec10A.id));
      } catch {
        setBanner({ type: 'error', msg: 'Unable to load sections.' });
      }
    })();
  }, []);

  async function loadTab() {
    setLoading(true);
    try {
      if (tab === 'students') {
        if (!sectionId) return;
        const res = await authFetch(`/api/attendance/students?sectionId=${sectionId}&date=${date}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to load attendance.');
        setRecords(json.records ?? []);
        setIsLocked(Boolean(json.isLocked));
        setHolidayTitle(json.holiday?.title ?? null);
      } else if (tab === 'staff') {
        const res = await authFetch(`/api/attendance/staff?date=${date}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to load staff attendance.');
        setStaffRecords(json.records ?? []);
      } else {
        const res = await authFetch('/api/attendance/summary');
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to load summary.');
        setSummary(json.summary ?? []);
      }
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Load failed.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (tab === 'students' && !sectionId) return;
    void loadTab();
  }, [tab, sectionId, date]);

  async function saveStudentAttendance() {
    setSaving(true);
    setBanner(null);
    try {
      const res = await authFetch('/api/attendance/students', {
        method: 'POST',
        body: JSON.stringify({
          sectionId: Number(sectionId),
          date,
          editReason,
          entries: records.map((r) => ({ studentId: r.studentId, status: r.status })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Save failed.');
      setEditReason('');
      setBanner({ type: 'success', msg: `Saved attendance for ${json.saved} students on ${formatDateShort(date)}.` });
      await loadTab();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Could not save attendance.' });
    } finally {
      setSaving(false);
    }
  }

  async function saveStaffAttendance() {
    setSaving(true);
    setBanner(null);
    try {
      const res = await authFetch('/api/attendance/staff', {
        method: 'POST',
        body: JSON.stringify({
          date,
          entries: staffRecords.map((r) => ({
            staffId: r.staffId,
            status: r.status,
            inTime: r.inTime,
            outTime: r.outTime,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Save failed.');
      setBanner({ type: 'success', msg: `Saved staff attendance for ${json.saved} staff members.` });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Could not save.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Attendance"
        subtitle="Daily student register, staff in/out times, and low-attendance tracking"
        actions={
          tab === 'summary' ? (
            <button
              type="button"
              onClick={() =>
                downloadCSV(
                  'schooldesk-attendance-summary.csv',
                  ['Admission No.', 'Name', 'Class', 'Present Days', 'Absent Days', 'Total Days', 'Percentage'],
                  summary.map((s) => [s.admissionNo, s.fullName, `${s.className}-${s.sectionName}`, s.presentDays, s.absentDays, s.totalDays, `${s.percentage}%`]),
                )
              }
              className="sd-btn-secondary"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          ) : null
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <TabBar
        tabs={[
          { id: 'students', label: 'Class Attendance' },
          { id: 'staff', label: 'Staff Attendance' },
          { id: 'summary', label: 'Summary & Low Attendance' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'students' ? (
        <Panel>
          <div className="p-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                className="sd-input w-auto min-w-[180px]"
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.className} - {s.name} ({s.studentCount ?? 0} students)
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="sd-input w-auto"
              />
            </div>

            {canMark ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRecords((prev) => prev.map((r) => ({ ...r, status: 'PRESENT' })))}
                  className="sd-btn-secondary"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  disabled={saving || records.length === 0}
                  onClick={() => void saveStudentAttendance()}
                  className="sd-btn-primary"
                >
                  {saving ? 'Saving...' : 'Save Attendance'}
                </button>
              </div>
            ) : null}
          </div>

          {holidayTitle ? (
            <div className="px-4 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] text-[13px] text-[#92400E]">
              Holiday marked: <strong>{holidayTitle}</strong>. This date is excluded from attendance percentages.
            </div>
          ) : null}

          {isLocked && canMark ? (
            <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center gap-2 text-[12px]">
              <span className="font-medium text-[#334155]">Register locked — reason required for edits:</span>
              <input
                type="text"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Enter reason (e.g. parent submitted medical note)"
                className="sd-input max-w-sm"
              />
            </div>
          ) : null}

          {loading ? (
            <TableSkeleton rows={6} cols={4} />
          ) : records.length === 0 ? (
            <EmptyState title="No active students in this section" description="Select another class/section or admit students first." />
          ) : (
            <div className="overflow-x-auto">
              <table className="sd-table">
                <thead>
                  <tr>
                    <th className="w-16">Roll</th>
                    <th>Admission No.</th>
                    <th>Student Name</th>
                    <th>Guardian Phone</th>
                    <th className="text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((rec) => (
                    <tr key={rec.studentId}>
                      <td className="font-mono tabular-nums">{rec.rollNo}</td>
                      <td className="font-mono text-[12px]">{rec.admissionNo}</td>
                      <td className="font-medium">{rec.fullName}</td>
                      <td className="font-mono text-[12px] text-[#64748B]">{rec.guardianPhone}</td>
                      <td className="text-right">
                        {canMark ? (
                          <div className="inline-flex items-center border border-[#CBD5E1] rounded-[4px] overflow-hidden">
                            {(['PRESENT', 'ABSENT', 'LATE', 'LEAVE'] as const).map((st) => {
                              const active = rec.status === st;
                              const activeClass =
                                st === 'PRESENT'
                                  ? 'bg-[#16A34A] text-white'
                                  : st === 'ABSENT'
                                    ? 'bg-[#DC2626] text-white'
                                    : 'bg-[#D97706] text-white';
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() =>
                                    setRecords((prev) =>
                                      prev.map((x) =>
                                        x.studentId === rec.studentId ? { ...x, status: st } : x,
                                      ),
                                    )
                                  }
                                  className={`px-2.5 py-1 text-[11px] font-medium transition-colors border-r border-[#CBD5E1] last:border-r-0 ${
                                    active ? activeClass : 'bg-white text-[#475569] hover:bg-[#F8FAFC]'
                                  }`}
                                >
                                  {st === 'PRESENT' ? 'P' : st === 'ABSENT' ? 'A' : st === 'LATE' ? 'L' : 'LV'}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <StatusText status={rec.status} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : tab === 'staff' ? (
        <Panel>
          <div className="p-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="sd-input w-auto" />
            {canMark ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveStaffAttendance()}
                className="sd-btn-primary"
              >
                {saving ? 'Saving...' : 'Save Staff Attendance'}
              </button>
            ) : null}
          </div>
          {loading ? (
            <TableSkeleton rows={5} cols={5} />
          ) : (
            <div className="overflow-x-auto">
              <table className="sd-table">
                <thead>
                  <tr>
                    <th>Emp Code</th>
                    <th>Staff Name</th>
                    <th>Status</th>
                    <th>In Time</th>
                    <th>Out Time</th>
                  </tr>
                </thead>
                <tbody>
                  {staffRecords.map((r) => (
                    <tr key={r.staffId}>
                      <td className="font-mono text-[12px]">{r.empCode}</td>
                      <td>
                        <div className="font-medium">{r.fullName}</div>
                        <div className="text-[11px] text-[#64748B]">{r.designation}</div>
                      </td>
                      <td>
                        <select
                          disabled={!canMark}
                          value={r.status}
                          onChange={(e) =>
                            setStaffRecords((prev) =>
                              prev.map((x) =>
                                x.staffId === r.staffId
                                  ? { ...x, status: e.target.value as StaffAttRow['status'] }
                                  : x,
                              ),
                            )
                          }
                          className="sd-input w-auto py-1"
                        >
                          <option value="PRESENT">Present</option>
                          <option value="ABSENT">Absent</option>
                          <option value="HALF_DAY">Half Day</option>
                          <option value="LEAVE">Leave</option>
                        </select>
                      </td>
                      <td>
                        <input
                          type="time"
                          disabled={!canMark}
                          value={r.inTime ?? ''}
                          onChange={(e) =>
                            setStaffRecords((prev) =>
                              prev.map((x) => (x.staffId === r.staffId ? { ...x, inTime: e.target.value } : x)),
                            )
                          }
                          className="sd-input w-auto py-1"
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          disabled={!canMark}
                          value={r.outTime ?? ''}
                          onChange={(e) =>
                            setStaffRecords((prev) =>
                              prev.map((x) => (x.staffId === r.staffId ? { ...x, outTime: e.target.value } : x)),
                            )
                          }
                          className="sd-input w-auto py-1"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : (
        <Panel>
          {loading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : (
            <div className="overflow-x-auto">
              <table className="sd-table">
                <thead>
                  <tr>
                    <th>Admission No.</th>
                    <th>Student</th>
                    <th>Class / Sec</th>
                    <th className="text-right">Present</th>
                    <th className="text-right">Absent</th>
                    <th className="text-right">Recorded Days</th>
                    <th className="text-right">Attendance %</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((row) => (
                    <tr key={row.studentId}>
                      <td className="font-mono text-[12px]">{row.admissionNo}</td>
                      <td className="font-medium">{row.fullName}</td>
                      <td>
                        {row.className} - {row.sectionName}
                      </td>
                      <td className="text-right font-mono tabular-nums">{row.presentDays}</td>
                      <td className="text-right font-mono tabular-nums">{row.absentDays}</td>
                      <td className="text-right font-mono tabular-nums">{row.totalDays}</td>
                      <td
                        className={`text-right font-mono tabular-nums font-semibold ${
                          row.lowAttendance ? 'text-[#DC2626]' : 'text-[#16A34A]'
                        }`}
                      >
                        {row.totalDays > 0 ? `${row.percentage}%` : '—'}
                        {row.lowAttendance ? ' (Low)' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
