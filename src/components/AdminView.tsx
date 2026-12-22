import React, { useEffect, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/auth-client.ts';
import {
  ACCESS_GROUP_META,
  ALL_ACCESS_GROUPS,
  ROLE_LABELS,
  formatDateShort,
  formatINR,
  hasPermission,
  type AccessGroup,
  type AppRole,
  type LoginType,
} from '../shared/rbac.ts';
import type { ClassDTO, GradeRuleDTO, SchoolProfileDTO, SectionDTO, StudentDTO, SubjectDTO } from '../shared/types.ts';
import { Banner, Field, Modal, PageHeader, Panel, TabBar, TableSkeleton } from './UiPrimitives.tsx';

interface RoutineSlotRow {
  id: number;
  dayOfWeek: string;
  periodNo: number;
  subjectCode: string;
  teacherName: string;
  roomNo: string;
}

interface HolidayRow {
  id: number;
  title: string;
  holidayDate: string;
  category: string;
}

interface UserRow {
  id: number;
  email: string;
  loginType: LoginType;
  displayName: string;
  role: AppRole;
  active: boolean;
  accessGroups: AccessGroup[];
}

interface AuditRow {
  id: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  module: string;
  recordRef: string;
  details: string;
  createdAt: string;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const PERIODS = [1, 2, 3, 4, 5, 6] as const;

export function AdminView({
  role,
  accessGroups = [],
  initialTab = 'users',
}: {
  role: AppRole;
  accessGroups?: AccessGroup[];
  initialTab?: 'profile' | 'academics' | 'routine' | 'holidays' | 'users' | 'audit' | 'backup';
}) {
  const [tab, setTab] = useState<'profile' | 'academics' | 'routine' | 'holidays' | 'users' | 'audit' | 'backup'>(initialTab);
  const [profile, setProfile] = useState<SchoolProfileDTO | null>(null);
  const [classes, setClasses] = useState<ClassDTO[]>([]);
  const [sections, setSections] = useState<SectionDTO[]>([]);
  const [subjects, setSubjects] = useState<SubjectDTO[]>([]);
  const [grades, setGrades] = useState<GradeRuleDTO[]>([]);
  const [students, setStudents] = useState<StudentDTO[]>([]);
  const [routine, setRoutine] = useState<RoutineSlotRow[]>([]);
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);
  const [usersList, setUsersList] = useState<UserRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [routineSectionId, setRoutineSectionId] = useState('');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);

  const [showAddUser, setShowAddUser] = useState(false);
  const [editUser, setEditUser] = useState<UserRow | null>(null);
  const [newUserForm, setNewUserForm] = useState<{
    loginType: LoginType;
    displayName: string;
    email: string;
    password: string;
    accessGroups: AccessGroup[];
    linkedStudentId: string;
  }>({
    loginType: role === 'SUPER_ADMIN' || role === 'PRINCIPAL' ? 'TEACHER' : 'STUDENT',
    displayName: '',
    email: '',
    password: '',
    accessGroups: ['TEACHING'],
    linkedStudentId: '',
  });
  const [editEmail, setEditEmail] = useState('');
  const [editGroups, setEditGroups] = useState<AccessGroup[]>([]);

  const isTopAdmin = role === 'SUPER_ADMIN' || role === 'PRINCIPAL';
  const canEdit = hasPermission(role, 'admin', 'edit', accessGroups);
  const canCreate = hasPermission(role, 'admin', 'create', accessGroups);
  const canViewAudit = hasPermission(role, 'audit', 'view', accessGroups);

  const [slotForm, setSlotForm] = useState({ dayOfWeek: 'Mon', periodNo: '1', subjectId: '', teacherName: 'Rajesh Kulkarni', roomNo: '301' });
  const [holidayForm, setHolidayForm] = useState({ title: '', holidayDate: '', category: 'Public Holiday' });

  async function loadAll() {
    setLoading(true);
    try {
      const [pRes, metaRes, hRes, uRes] = await Promise.all([
        authFetch('/api/profile'),
        authFetch('/api/academics/meta'),
        authFetch('/api/holidays'),
        authFetch('/api/users'),
      ]);
      const [pJson, metaJson, hJson, uJson] = await Promise.all([pRes.json(), metaRes.json(), hRes.json(), uRes.json()]);
      setProfile(pJson.profile);
      setClasses(metaJson.classes ?? []);
      setSections(metaJson.sections ?? []);
      setSubjects(metaJson.subjects ?? []);
      setGrades(metaJson.gradeRules ?? []);
      setHolidays(hJson.holidays ?? []);
      if (uRes.ok) setUsersList(uJson.users ?? []);
      if (!routineSectionId && metaJson.sections?.length) {
        const s10A = metaJson.sections.find((s: SectionDTO) => s.className === 'Class 10' && s.name === 'A') ?? metaJson.sections[0];
        setRoutineSectionId(String(s10A.id));
      }
      if (!slotForm.subjectId && metaJson.subjects?.length) {
        setSlotForm((prev) => ({ ...prev, subjectId: String(metaJson.subjects[0].id) }));
      }
      const stuRes = await authFetch('/api/students');
      if (stuRes.ok) {
        const stuJson = await stuRes.json();
        setStudents(stuJson.students ?? []);
      }
      if (canViewAudit) {
        const aRes = await authFetch('/api/audit-log');
        const aJson = await aRes.json();
        setAuditLogs(aJson.logs ?? []);
      }
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to load settings.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [role]);

  useEffect(() => {
    if (!routineSectionId) return;
    void (async () => {
      const res = await authFetch(`/api/routine?sectionId=${routineSectionId}`);
      const json = await res.json();
      setRoutine(json.slots ?? []);
    })();
  }, [routineSectionId]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    try {
      const res = await authFetch('/api/profile', { method: 'PUT', body: JSON.stringify(profile) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed.');
      setProfile(json.profile);
      setBanner({ type: 'success', msg: 'School profile saved.' });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Save failed.' });
    }
  }

  async function saveRoutineSlot(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await authFetch('/api/routine', {
        method: 'POST',
        body: JSON.stringify({
          sectionId: Number(routineSectionId),
          dayOfWeek: slotForm.dayOfWeek,
          periodNo: Number(slotForm.periodNo),
          subjectId: Number(slotForm.subjectId),
          teacherName: slotForm.teacherName,
          roomNo: slotForm.roomNo,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Clash detected.');
      const rRes = await authFetch(`/api/routine?sectionId=${routineSectionId}`);
      const rJson = await rRes.json();
      setRoutine(rJson.slots ?? []);
      setBanner({ type: 'success', msg: `Assigned ${slotForm.dayOfWeek} Period ${slotForm.periodNo}.` });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Clash blocked.' });
    }
  }

  async function addHoliday(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/holidays', { method: 'POST', body: JSON.stringify(holidayForm) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed.');
      setHolidayForm({ title: '', holidayDate: '', category: 'Public Holiday' });
      setBanner({ type: 'success', msg: 'Holiday added.' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await authFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          loginType: newUserForm.loginType,
          displayName: newUserForm.displayName,
          email: newUserForm.email,
          password: newUserForm.password,
          accessGroups: newUserForm.loginType === 'TEACHER' ? newUserForm.accessGroups : [],
          linkedStudentId: newUserForm.linkedStudentId ? Number(newUserForm.linkedStudentId) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not create account.');
      setShowAddUser(false);
      setNewUserForm({ ...newUserForm, displayName: '', email: '', password: '', linkedStudentId: '' });
      setBanner({ type: 'success', msg: `Created ${json.user.loginType} account for ${json.user.email}.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  async function handleSaveUserEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editUser) return;
    setBanner(null);
    try {
      const res = await authFetch(`/api/users/${editUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          email: editEmail,
          accessGroups: editUser.role === 'TEACHER' ? editGroups : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Update failed.');
      setEditUser(null);
      setBanner({ type: 'success', msg: `Updated account ${json.user.email} and logged change in audit trail.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  async function handleDownloadBackup() {
    setBanner(null);
    try {
      const res = await authFetch('/api/admin/backup');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Backup export failed.');
      const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `schooldesk-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBanner({ type: 'success', msg: 'Backup snapshot downloaded.' });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Backup failed.' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Administration & Access"
        subtitle="Manage accounts, teacher access groups, school setup, clash-free routines, and backups"
        actions={
          tab === 'users' && (isTopAdmin || accessGroups.includes('OFFICE_MANAGEMENT')) ? (
            <button type="button" onClick={() => setShowAddUser(true)} className="sd-btn-primary">
              <Plus className="w-4 h-4" />
              Add Account
            </button>
          ) : null
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <TabBar
        tabs={[
          { id: 'users', label: `Accounts & Groups (${usersList.length})` },
          { id: 'profile', label: 'School Profile' },
          { id: 'academics', label: 'Classes & Subjects' },
          { id: 'routine', label: 'Class Routine' },
          { id: 'holidays', label: 'Holiday Calendar' },
          ...(canViewAudit ? [{ id: 'audit' as const, label: 'Audit Log' }] : []),
          ...(role === 'SUPER_ADMIN' ? [{ id: 'backup' as const, label: 'Backup' }] : []),
        ]}
        active={tab}
        onChange={setTab}
      />

      {loading ? (
        <Panel><TableSkeleton rows={5} cols={4} /></Panel>
      ) : tab === 'users' ? (
        <Panel>
          <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[12px] text-[#475569]">
            Only Super Admin and Principal can add teachers and assign access groups. Principal cannot modify the Super Admin account.
          </div>
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Login Type / Role</th>
                  <th>Gmail</th>
                  <th>Assigned Access Groups</th>
                  {isTopAdmin ? <th className="text-right">Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {usersList.map((u) => {
                  const protectedForPrincipal = u.role === 'SUPER_ADMIN' && role !== 'SUPER_ADMIN';
                  return (
                    <tr key={u.id}>
                      <td className="font-medium">{u.displayName}</td>
                      <td>
                        <span className="font-medium">{ROLE_LABELS[u.role] ?? u.role}</span>
                        <span className="block text-[11px] text-[#64748B]">{u.loginType} Login</span>
                      </td>
                      <td className="font-mono text-[12px]">{u.email}</td>
                      <td className="text-[12px] text-[#334155]">
                        {u.role === 'SUPER_ADMIN'
                          ? 'All access'
                          : u.role === 'PRINCIPAL'
                            ? 'View all · Approve · Manage teachers'
                            : u.accessGroups.length > 0
                              ? u.accessGroups.map((g) => ACCESS_GROUP_META[g]?.label ?? g).join(' · ')
                              : 'Portal only'}
                      </td>
                      {isTopAdmin ? (
                        <td className="text-right">
                          {protectedForPrincipal ? (
                            <span className="text-[11px] text-[#94A3B8]">Protected</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditUser(u);
                                setEditEmail(u.email);
                                setEditGroups(u.accessGroups);
                              }}
                              className="text-[12px] font-medium text-[#2563EB] hover:underline"
                            >
                              {u.role === 'TEACHER' ? 'Edit Groups / Gmail' : 'Reset Gmail'}
                            </button>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : tab === 'profile' && profile ? (
        <Panel className="p-5 max-w-2xl">
          <form onSubmit={saveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="School Name" required>
                <input disabled={!canEdit} className="sd-input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
              </Field>
              <Field label="Affiliation No." required>
                <input disabled={!canEdit} className="sd-input font-mono" value={profile.affiliationNo} onChange={(e) => setProfile({ ...profile, affiliationNo: e.target.value })} />
              </Field>
              <Field label="Board" required>
                <input disabled={!canEdit} className="sd-input" value={profile.board} onChange={(e) => setProfile({ ...profile, board: e.target.value })} />
              </Field>
              <Field label="Academic Year" required>
                <input disabled={!canEdit} className="sd-input font-mono" value={profile.academicYear} onChange={(e) => setProfile({ ...profile, academicYear: e.target.value })} />
              </Field>
              <Field label="Principal Name" required>
                <input disabled={!canEdit} className="sd-input" value={profile.principalName} onChange={(e) => setProfile({ ...profile, principalName: e.target.value })} />
              </Field>
              <Field label="Attendance Lock Hour (24h)">
                <input disabled={!canEdit} type="number" min={8} max={23} className="sd-input font-mono" value={profile.attendanceLockHour} onChange={(e) => setProfile({ ...profile, attendanceLockHour: Number(e.target.value) })} />
              </Field>
              <Field label="Phone" required>
                <input disabled={!canEdit} className="sd-input font-mono" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
              </Field>
              <Field label="Email" required>
                <input disabled={!canEdit} type="email" className="sd-input" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} />
              </Field>
            </div>
            <Field label="Address" required>
              <input disabled={!canEdit} className="sd-input" value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} />
            </Field>
            {canEdit && role === 'SUPER_ADMIN' ? (
              <div className="pt-2 flex justify-end">
                <button type="submit" className="sd-btn-primary">Save School Profile</button>
              </div>
            ) : null}
          </form>
        </Panel>
      ) : tab === 'academics' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel>
            <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">Classes &amp; Tuition Fee</div>
            <table className="sd-table">
              <thead><tr><th>Class</th><th className="text-right">Monthly Tuition</th><th className="text-right">Sections</th></tr></thead>
              <tbody>
                {classes.map((c) => (
                  <tr key={c.id}>
                    <td className="font-medium">{c.name}</td>
                    <td className="text-right font-mono tabular-nums">{formatINR(c.monthlyTuitionFee)}</td>
                    <td className="text-right text-[12px] text-[#64748B]">
                      {sections.filter((s) => s.classId === c.id).map((s) => `${s.name} (Rm ${s.roomNo})`).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <Panel>
            <div className="px-4 py-3 border-b border-[#E2E8F0] font-semibold text-[14px]">Subjects &amp; Grade Bands</div>
            <table className="sd-table">
              <thead><tr><th>Code</th><th>Subject</th><th className="text-right">Max / Pass</th></tr></thead>
              <tbody>
                {subjects.map((s) => (
                  <tr key={s.id}>
                    <td className="font-mono text-[12px]">{s.code}</td>
                    <td className="font-medium">{s.name}</td>
                    <td className="text-right font-mono tabular-nums">{s.maxMarks} / {s.passMarks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-4 py-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC] text-[12px] text-[#475569]">
              Grade Bands: {grades.map((g) => `${g.grade} (${Number(g.minPercent)}–${Number(g.maxPercent)}%)`).join(' · ')}
            </div>
          </Panel>
        </div>
      ) : tab === 'routine' ? (
        <Panel>
          <div className="p-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <select className="sd-input w-auto min-w-[180px]" value={routineSectionId} onChange={(e) => setRoutineSectionId(e.target.value)}>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>{s.className} - {s.name} (Room {s.roomNo})</option>
              ))}
            </select>
            <span className="text-[12px] text-[#64748B]">Server blocks duplicate teacher or room assignments automatically.</span>
          </div>
          {canCreate ? (
            <form onSubmit={saveRoutineSlot} className="p-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-end gap-2">
              <Field label="Day">
                <select className="sd-input w-auto" value={slotForm.dayOfWeek} onChange={(e) => setSlotForm({ ...slotForm, dayOfWeek: e.target.value })}>
                  {DAYS.map((d) => <option key={d}>{d}</option>)}
                </select>
              </Field>
              <Field label="Period">
                <select className="sd-input w-auto" value={slotForm.periodNo} onChange={(e) => setSlotForm({ ...slotForm, periodNo: e.target.value })}>
                  {PERIODS.map((p) => <option key={p} value={p}>P{p}</option>)}
                </select>
              </Field>
              <Field label="Subject">
                <select className="sd-input w-auto" value={slotForm.subjectId} onChange={(e) => setSlotForm({ ...slotForm, subjectId: e.target.value })}>
                  {subjects.map((sub) => <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>)}
                </select>
              </Field>
              <Field label="Teacher">
                <input required className="sd-input w-40" value={slotForm.teacherName} onChange={(e) => setSlotForm({ ...slotForm, teacherName: e.target.value })} />
              </Field>
              <Field label="Room">
                <input required className="sd-input w-24 font-mono" value={slotForm.roomNo} onChange={(e) => setSlotForm({ ...slotForm, roomNo: e.target.value })} />
              </Field>
              <button type="submit" className="sd-btn-primary">Assign Slot</button>
            </form>
          ) : null}
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead><tr><th className="w-20">Day</th>{PERIODS.map((p) => <th key={p} className="text-center">Period {p}</th>)}</tr></thead>
              <tbody>
                {DAYS.map((day) => (
                  <tr key={day}>
                    <td className="font-semibold text-[#1F3A5F]">{day}</td>
                    {PERIODS.map((p) => {
                      const slot = routine.find((r) => r.dayOfWeek === day && r.periodNo === p);
                      return (
                        <td key={p} className="text-center text-[12px] border-l border-[#E2E8F0]">
                          {slot ? (
                            <div>
                              <div className="font-semibold">{slot.subjectCode}</div>
                              <div className="text-[11px] text-[#64748B]">{slot.teacherName}</div>
                              <div className="text-[10px] font-mono text-[#64748B]">Rm {slot.roomNo}</div>
                            </div>
                          ) : <span className="text-[#CBD5E1]">—</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : tab === 'holidays' ? (
        <Panel>
          {canCreate ? (
            <form onSubmit={addHoliday} className="p-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-end gap-2.5">
              <Field label="Holiday Title">
                <input required className="sd-input w-56" value={holidayForm.title} onChange={(e) => setHolidayForm({ ...holidayForm, title: e.target.value })} />
              </Field>
              <Field label="Date">
                <input type="date" required className="sd-input w-auto" value={holidayForm.holidayDate} onChange={(e) => setHolidayForm({ ...holidayForm, holidayDate: e.target.value })} />
              </Field>
              <button type="submit" className="sd-btn-primary">Add Holiday</button>
            </form>
          ) : null}
          <table className="sd-table">
            <thead><tr><th>Date</th><th>Holiday</th><th>Category</th>{role === 'SUPER_ADMIN' ? <th className="text-right">Remove</th> : null}</tr></thead>
            <tbody>
              {holidays.map((h) => (
                <tr key={h.id}>
                  <td className="font-mono text-[12px]">{formatDateShort(h.holidayDate)}</td>
                  <td className="font-medium">{h.title}</td>
                  <td className="text-[#64748B]">{h.category}</td>
                  {role === 'SUPER_ADMIN' ? (
                    <td className="text-right">
                      <button type="button" onClick={async () => { await authFetch(`/api/holidays/${h.id}`, { method: 'DELETE' }); await loadAll(); }} className="text-[#DC2626] p-1">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : tab === 'backup' ? (
        <Panel className="p-5 max-w-xl">
          <h3 className="text-[15px] font-semibold text-[#1E293B]">Database Backup Snapshot</h3>
          <p className="text-[13px] text-[#475569] mt-1.5 leading-relaxed">
            Download a timestamped JSON snapshot of school profile, classes, students, staff, exams, fee invoices, receipts, vouchers, transport routes, library books, and notices. Schedule automated daily pg_dump backups in production.
          </p>
          <button type="button" onClick={() => void handleDownloadBackup()} className="mt-4 sd-btn-navy">
            <Download className="w-4 h-4" />
            Download Backup JSON
          </button>
        </Panel>
      ) : (
        <Panel>
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Module</th><th>Ref</th><th>Details</th></tr></thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap font-mono text-[11px] text-[#64748B]">{new Date(l.createdAt).toLocaleString()}</td>
                    <td>
                      <div className="text-[12px] font-medium">{l.actorEmail}</div>
                      <div className="text-[11px] text-[#64748B]">{l.actorRole}</div>
                    </td>
                    <td className="font-mono text-[11px] font-semibold">{l.action}</td>
                    <td className="text-[12px]">{l.module}</td>
                    <td className="font-mono text-[11px]">{l.recordRef}</td>
                    <td className="text-[12px] text-[#475569]">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {/* Add Account Modal */}
      {showAddUser ? (
        <Modal title="Create User Account" onClose={() => setShowAddUser(false)}>
          <form onSubmit={handleCreateUser} className="space-y-3.5">
            <Field label="Login Type" required>
              <select
                className="sd-input"
                value={newUserForm.loginType}
                onChange={(e) => setNewUserForm({ ...newUserForm, loginType: e.target.value as LoginType })}
              >
                {isTopAdmin ? <option value="TEACHER">Teacher / Staff Login</option> : null}
                <option value="STUDENT">Student Login</option>
                <option value="PARENT">Parent Login</option>
              </select>
            </Field>
            <Field label="Full Name" required>
              <input required className="sd-input" value={newUserForm.displayName} onChange={(e) => setNewUserForm({ ...newUserForm, displayName: e.target.value })} />
            </Field>
            <Field label="Gmail Address" required>
              <input type="email" required className="sd-input" value={newUserForm.email} onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })} />
            </Field>
            <Field label="Password (min 8 chars)" required>
              <input type="password" minLength={8} required className="sd-input" value={newUserForm.password} onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })} />
            </Field>

            {newUserForm.loginType === 'TEACHER' ? (
              <div>
                <span className="block text-[12px] font-medium text-[#334155] mb-1.5">Assign Access Groups *</span>
                <div className="space-y-2 border border-[#E2E8F0] rounded-[4px] p-3">
                  {ALL_ACCESS_GROUPS.map((g) => {
                    const checked = newUserForm.accessGroups.includes(g);
                    return (
                      <label key={g} className="flex items-start gap-2.5 text-[12px]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setNewUserForm((prev) => ({
                              ...prev,
                              accessGroups: e.target.checked
                                ? [...prev.accessGroups, g]
                                : prev.accessGroups.filter((x) => x !== g),
                            }))
                          }
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="text-[#1E293B]">{ACCESS_GROUP_META[g].label}</strong>
                          <span className="block text-[#64748B]">{ACCESS_GROUP_META[g].description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <Field label="Link to Student Record">
                <select className="sd-input" value={newUserForm.linkedStudentId} onChange={(e) => setNewUserForm({ ...newUserForm, linkedStudentId: e.target.value })}>
                  <option value="">Select student</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>{s.admissionNo} — {s.fullName}</option>
                  ))}
                </select>
              </Field>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowAddUser(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Create Account</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Edit Access Groups / Reset Gmail Modal */}
      {editUser ? (
        <Modal title={`Manage Account — ${editUser.displayName}`} onClose={() => setEditUser(null)}>
          <form onSubmit={handleSaveUserEdit} className="space-y-3.5">
            <Field label="Registered Gmail (reset ends all active sessions)" required>
              <input type="email" required className="sd-input font-mono" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
            </Field>
            {editUser.role === 'TEACHER' ? (
              <div>
                <span className="block text-[12px] font-medium text-[#334155] mb-1.5">Access Groups</span>
                <div className="space-y-2 border border-[#E2E8F0] rounded-[4px] p-3">
                  {ALL_ACCESS_GROUPS.map((g) => {
                    const checked = editGroups.includes(g);
                    return (
                      <label key={g} className="flex items-start gap-2.5 text-[12px]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setEditGroups((prev) =>
                              e.target.checked ? [...prev, g] : prev.filter((x) => x !== g),
                            )
                          }
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="text-[#1E293B]">{ACCESS_GROUP_META[g].label}</strong>
                          <span className="block text-[#64748B]">{ACCESS_GROUP_META[g].description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setEditUser(null)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Save Changes</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
