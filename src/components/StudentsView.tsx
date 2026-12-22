import React, { useEffect, useState } from 'react';
import { Download, Plus, Printer } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { downloadCSV, formatDateShort, formatINR, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import type { ClassDTO, SectionDTO, StudentDTO } from '../shared/types.ts';
import {
  Banner,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Panel,
  StatusText,
  TabBar,
  TableSkeleton,
} from './UiPrimitives.tsx';

interface RouteOption {
  id: number;
  routeCode: string;
  routeName: string;
  monthlyFee: string;
}

interface TCRow {
  id: number;
  tcNo: string;
  studentId: number;
  studentName: string;
  admissionNo: string;
  className: string;
  guardianName: string;
  dob: string;
  admittedOn: string;
  reason: string;
  issuedOn: string;
  duesCleared: boolean;
  status: string;
  approvedBy: string | null;
  copyCount: number;
  remarks: string;
  pendingDues: number;
}

export function StudentsView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [tab, setTab] = useState<'students' | 'tc'>('students');
  const [students, setStudents] = useState<StudentDTO[]>([]);
  const [tcs, setTcs] = useState<TCRow[]>([]);
  const [classes, setClasses] = useState<ClassDTO[]>([]);
  const [sections, setSections] = useState<SectionDTO[]>([]);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Modals
  const [showAdmit, setShowAdmit] = useState(false);
  const [editStudent, setEditStudent] = useState<StudentDTO | null>(null);
  const [showPromote, setShowPromote] = useState(false);
  const [showTcModal, setShowTcModal] = useState(false);
  const [printTc, setPrintTc] = useState<TCRow | null>(null);

  const canCreate = hasPermission(role, 'students', 'create', accessGroups);
  const canEdit = hasPermission(role, 'students', 'edit', accessGroups);
  const canApprove = hasPermission(role, 'students', 'approve', accessGroups);

  const [form, setForm] = useState({
    fullName: '',
    gender: 'Male',
    dob: '2012-05-15',
    bloodGroup: 'O+',
    classId: '',
    sectionId: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    guardianRelation: 'Father',
    address: '',
    concessionPercent: '0',
    transportRouteId: '',
  });

  const [promoteForm, setPromoteForm] = useState({ targetClassId: '', targetSectionId: '' });
  const [tcForm, setTcForm] = useState({ studentId: '', reason: '', remarks: '' });

  async function loadAll() {
    setLoading(true);
    try {
      const [metaRes, stuRes, routeRes, tcRes] = await Promise.all([
        authFetch('/api/academics/meta'),
        authFetch(`/api/students?q=${encodeURIComponent(search)}&classId=${classFilter}`),
        authFetch('/api/transport'),
        authFetch('/api/transfer-certificates'),
      ]);
      const [metaJson, stuJson, routeJson, tcJson] = await Promise.all([
        metaRes.json(),
        stuRes.json(),
        routeRes.json(),
        tcRes.json(),
      ]);
      if (!stuRes.ok) throw new Error(stuJson.error ?? 'Failed to load students.');
      setClasses(metaJson.classes ?? []);
      setSections(metaJson.sections ?? []);
      setStudents(stuJson.students ?? []);
      setRoutes(routeJson.routes ?? []);
      setTcs(tcJson.certificates ?? []);
      if (!form.classId && metaJson.classes?.length) {
        const cId = String(metaJson.classes[0].id);
        const firstSec = metaJson.sections.find((s: SectionDTO) => String(s.classId) === cId);
        setForm((prev) => ({
          ...prev,
          classId: cId,
          sectionId: firstSec ? String(firstSec.id) : '',
        }));
      }
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to load records.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [classFilter]);

  async function handleSaveStudent(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const payload = {
        ...form,
        classId: Number(form.classId),
        sectionId: Number(form.sectionId),
        concessionPercent: Number(form.concessionPercent || 0),
        transportRouteId: form.transportRouteId ? Number(form.transportRouteId) : null,
      };
      const res = await authFetch(editStudent ? `/api/students/${editStudent.id}` : '/api/students', {
        method: editStudent ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not save student.');
      setShowAdmit(false);
      setEditStudent(null);
      setBanner({
        type: 'success',
        msg: editStudent
          ? `Updated record for ${json.student.fullName}.`
          : `Admitted ${json.student.fullName} with Admission No. ${json.student.admissionNo}.`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Save failed.' });
    }
  }

  async function handlePromote(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await authFetch('/api/students/promote', {
        method: 'POST',
        body: JSON.stringify({
          studentIds: selectedIds,
          targetClassId: Number(promoteForm.targetClassId),
          targetSectionId: Number(promoteForm.targetSectionId),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Promotion failed.');
      setShowPromote(false);
      setSelectedIds([]);
      setBanner({ type: 'success', msg: `Promoted ${json.promoted} selected student(s).` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Promotion failed.' });
    }
  }

  async function handleRequestTC(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await authFetch('/api/transfer-certificates', {
        method: 'POST',
        body: JSON.stringify({
          studentId: Number(tcForm.studentId),
          reason: tcForm.reason,
          remarks: tcForm.remarks,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not submit TC request.');
      setShowTcModal(false);
      setTcForm({ studentId: '', reason: '', remarks: '' });
      setBanner({ type: 'success', msg: `Transfer certificate request ${json.certificate.tcNo} created.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Request failed.' });
    }
  }

  async function handleApproveTC(tc: TCRow) {
    setBanner(null);
    try {
      const res = await authFetch(`/api/transfer-certificates/${tc.id}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not approve TC.');
      setBanner({ type: 'success', msg: `Transfer certificate ${tc.tcNo} approved and issued.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Approval blocked.' });
    }
  }

  async function handleDuplicateTC(tc: TCRow) {
    setBanner(null);
    try {
      const res = await authFetch(`/api/transfer-certificates/${tc.id}/duplicate`, {
        method: 'PATCH',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not mark duplicate.');
      await loadAll();
      setPrintTc({ ...tc, copyCount: json.certificate.copyCount });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  function openNewAdmission() {
    setEditStudent(null);
    const defaultClass = classes[0];
    const defaultSec = defaultClass ? sections.find((s) => s.classId === defaultClass.id) : undefined;
    setForm({
      fullName: '',
      gender: 'Male',
      dob: '2012-05-15',
      bloodGroup: 'O+',
      classId: defaultClass ? String(defaultClass.id) : '',
      sectionId: defaultSec ? String(defaultSec.id) : '',
      guardianName: '',
      guardianPhone: '',
      guardianEmail: '',
      guardianRelation: 'Father',
      address: '',
      concessionPercent: '0',
      transportRouteId: '',
    });
    setShowAdmit(true);
  }

  function openEdit(stu: StudentDTO) {
    setEditStudent(stu);
    setForm({
      fullName: stu.fullName,
      gender: stu.gender,
      dob: stu.dob,
      bloodGroup: stu.bloodGroup,
      classId: String(stu.classId),
      sectionId: String(stu.sectionId),
      guardianName: stu.guardianName,
      guardianPhone: stu.guardianPhone,
      guardianEmail: stu.guardianEmail,
      guardianRelation: stu.guardianRelation,
      address: stu.address,
      concessionPercent: String(stu.concessionPercent),
      transportRouteId: stu.transportRouteId ? String(stu.transportRouteId) : '',
    });
    setShowAdmit(true);
  }

  const sectionsForSelectedClass = sections.filter((s) => String(s.classId) === form.classId);

  return (
    <div>
      <PageHeader
        title="Students & Transfer Certificates"
        subtitle="Admissions register, class promotion, and TC approvals"
        actions={
          tab === 'students' ? (
            <>
              <button
                type="button"
                onClick={() =>
                  downloadCSV(
                    'schooldesk-students.csv',
                    ['Admission No.', 'Student Name', 'Class', 'Section', 'Roll', 'Guardian', 'Phone', 'Status'],
                    students.map((s) => [
                      s.admissionNo,
                      s.fullName,
                      s.className,
                      s.sectionName,
                      s.rollNo,
                      s.guardianName,
                      s.guardianPhone,
                      s.status,
                    ]),
                  )
                }
                className="sd-btn-secondary"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              {canEdit && selectedIds.length > 0 ? (
                <button type="button" onClick={() => setShowPromote(true)} className="sd-btn-secondary">
                  Promote ({selectedIds.length})
                </button>
              ) : null}
              {canCreate ? (
                <button type="button" onClick={openNewAdmission} className="sd-btn-primary">
                  <Plus className="w-4 h-4" />
                  New Admission
                </button>
              ) : null}
            </>
          ) : canCreate ? (
            <button type="button" onClick={() => setShowTcModal(true)} className="sd-btn-primary">
              <Plus className="w-4 h-4" />
              Request TC
            </button>
          ) : null
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <TabBar
        tabs={[
          { id: 'students', label: `Student Register (${students.length})` },
          { id: 'tc', label: `Transfer Certificates (${tcs.length})` },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'students' ? (
        <Panel>
          <div className="p-3 border-b border-[#E2E8F0] flex flex-wrap items-center gap-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadAll();
              }}
              className="flex items-center gap-2 flex-1 min-w-[220px]"
            >
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by Admission No., name, or guardian phone"
                className="sd-input max-w-sm"
              />
              <button type="submit" className="sd-btn-secondary">
                Search
              </button>
            </form>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="sd-input w-auto min-w-[140px]"
            >
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : students.length === 0 ? (
            <EmptyState
              title="No matching students"
              description="Adjust your search filter or admit a new student to begin."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="sd-table">
                <thead>
                  <tr>
                    {canEdit ? <th className="w-9" /> : null}
                    <th>Admission No.</th>
                    <th>Student Name</th>
                    <th>Class / Sec</th>
                    <th>Guardian</th>
                    <th>Transport</th>
                    <th>Status</th>
                    {canEdit ? <th className="text-right">Action</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {students.map((stu) => (
                    <tr key={stu.id}>
                      {canEdit ? (
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(stu.id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, stu.id]
                                  : prev.filter((id) => id !== stu.id),
                              )
                            }
                            aria-label={`Select ${stu.fullName}`}
                          />
                        </td>
                      ) : null}
                      <td className="font-mono text-[12px]">{stu.admissionNo}</td>
                      <td>
                        <div className="font-medium text-[#1E293B]">{stu.fullName}</div>
                        <div className="text-[11px] text-[#64748B]">
                          Roll {stu.rollNo} · {stu.gender} · {stu.bloodGroup}
                        </div>
                      </td>
                      <td>
                        {stu.className} - {stu.sectionName}
                      </td>
                      <td>
                        <div>{stu.guardianName}</div>
                        <div className="text-[11px] text-[#64748B] font-mono">
                          {stu.guardianPhone}
                        </div>
                      </td>
                      <td className="text-[12px] text-[#475569]">{stu.routeName ?? 'Self'}</td>
                      <td>
                        <StatusText status={stu.status} />
                      </td>
                      {canEdit ? (
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => openEdit(stu)}
                            className="text-[12px] font-medium text-[#2563EB] hover:underline"
                          >
                            Edit
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : (
        <Panel>
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>TC No.</th>
                  <th>Student</th>
                  <th>Reason</th>
                  <th className="text-right">Pending Dues</th>
                  <th>Status</th>
                  <th>Copies</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {tcs.map((tc) => (
                  <tr key={tc.id}>
                    <td className="font-mono text-[12px]">{tc.tcNo}</td>
                    <td>
                      <div className="font-medium">{tc.studentName}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {tc.admissionNo} · {tc.className}
                      </div>
                    </td>
                    <td>{tc.reason}</td>
                    <td
                      className={`text-right font-mono tabular-nums ${
                        tc.pendingDues > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                      }`}
                    >
                      {tc.pendingDues > 0 ? formatINR(tc.pendingDues) : 'Cleared'}
                    </td>
                    <td>
                      <StatusText status={tc.status} />
                    </td>
                    <td className="font-mono tabular-nums">
                      {tc.copyCount}
                      {tc.copyCount > 1 ? ' (Dup)' : ''}
                    </td>
                    <td className="text-right space-x-2 whitespace-nowrap">
                      {tc.status === 'PENDING' && canApprove ? (
                        <button
                          type="button"
                          onClick={() => void handleApproveTC(tc)}
                          className="text-[12px] font-medium text-[#2563EB] hover:underline"
                        >
                          Approve &amp; Issue
                        </button>
                      ) : null}
                      {tc.status === 'ISSUED' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setPrintTc(tc)}
                            className="text-[12px] font-medium text-[#1F3A5F] hover:underline"
                          >
                            Print
                          </button>
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => void handleDuplicateTC(tc)}
                              className="text-[12px] font-medium text-[#64748B] hover:text-[#1E293B]"
                            >
                              Issue Duplicate
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {/* Admission / Edit Modal */}
      {showAdmit ? (
        <Modal
          title={editStudent ? `Edit Student — ${editStudent.admissionNo}` : 'New Student Admission'}
          onClose={() => {
            setShowAdmit(false);
            setEditStudent(null);
          }}
          widthClass="max-w-2xl"
        >
          <form onSubmit={handleSaveStudent} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Student Full Name" required>
                <input
                  required
                  className="sd-input"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                />
              </Field>
              <Field label="Date of Birth" required>
                <input
                  type="date"
                  required
                  className="sd-input"
                  value={form.dob}
                  onChange={(e) => setForm({ ...form, dob: e.target.value })}
                />
              </Field>
              <Field label="Gender" required>
                <select
                  className="sd-input"
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                >
                  <option>Male</option>
                  <option>Female</option>
                  <option>Other</option>
                </select>
              </Field>
              <Field label="Blood Group">
                <select
                  className="sd-input"
                  value={form.bloodGroup}
                  onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                >
                  {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              </Field>
              <Field label="Class" required>
                <select
                  required
                  className="sd-input"
                  value={form.classId}
                  onChange={(e) => {
                    const cId = e.target.value;
                    const firstSec = sections.find((s) => String(s.classId) === cId);
                    setForm({ ...form, classId: cId, sectionId: firstSec ? String(firstSec.id) : '' });
                  }}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Section" required>
                <select
                  required
                  className="sd-input"
                  value={form.sectionId}
                  onChange={(e) => setForm({ ...form, sectionId: e.target.value })}
                >
                  {sectionsForSelectedClass.map((s) => (
                    <option key={s.id} value={s.id}>
                      Section {s.name} (Room {s.roomNo})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Guardian Name" required>
                <input
                  required
                  className="sd-input"
                  value={form.guardianName}
                  onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                />
              </Field>
              <Field label="Guardian Phone" required>
                <input
                  required
                  className="sd-input"
                  value={form.guardianPhone}
                  onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                />
              </Field>
              <Field label="Guardian Email">
                <input
                  type="email"
                  className="sd-input"
                  value={form.guardianEmail}
                  onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })}
                />
              </Field>
              <Field label="Transport Route">
                <select
                  className="sd-input"
                  value={form.transportRouteId}
                  onChange={(e) => setForm({ ...form, transportRouteId: e.target.value })}
                >
                  <option value="">No school bus</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.routeCode} — {r.routeName} ({formatINR(r.monthlyFee)}/mo)
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Tuition Concession (%)">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  className="sd-input"
                  value={form.concessionPercent}
                  onChange={(e) => setForm({ ...form, concessionPercent: e.target.value })}
                />
              </Field>
              <Field label="Relation">
                <select
                  className="sd-input"
                  value={form.guardianRelation}
                  onChange={(e) => setForm({ ...form, guardianRelation: e.target.value })}
                >
                  <option>Father</option>
                  <option>Mother</option>
                  <option>Guardian</option>
                </select>
              </Field>
            </div>
            <Field label="Residential Address" required>
              <input
                required
                className="sd-input"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => {
                  setShowAdmit(false);
                  setEditStudent(null);
                }}
                className="sd-btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" className="sd-btn-primary">
                {editStudent ? 'Save Changes' : 'Complete Admission'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Promote Modal */}
      {showPromote ? (
        <Modal title={`Promote ${selectedIds.length} Student(s)`} onClose={() => setShowPromote(false)}>
          <form onSubmit={handlePromote} className="space-y-4">
            <Field label="Target Class" required>
              <select
                required
                className="sd-input"
                value={promoteForm.targetClassId}
                onChange={(e) => {
                  const cId = e.target.value;
                  const first = sections.find((s) => String(s.classId) === cId);
                  setPromoteForm({ targetClassId: cId, targetSectionId: first ? String(first.id) : '' });
                }}
              >
                <option value="">Select class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Target Section" required>
              <select
                required
                className="sd-input"
                value={promoteForm.targetSectionId}
                onChange={(e) => setPromoteForm({ ...promoteForm, targetSectionId: e.target.value })}
              >
                <option value="">Select section</option>
                {sections
                  .filter((s) => String(s.classId) === promoteForm.targetClassId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      Section {s.name}
                    </option>
                  ))}
              </select>
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowPromote(false)} className="sd-btn-secondary">
                Cancel
              </button>
              <button type="submit" className="sd-btn-primary">
                Promote Students
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* TC Request Modal */}
      {showTcModal ? (
        <Modal title="Request Transfer Certificate" onClose={() => setShowTcModal(false)}>
          <form onSubmit={handleRequestTC} className="space-y-4">
            <Field label="Student" required>
              <select
                required
                className="sd-input"
                value={tcForm.studentId}
                onChange={(e) => setTcForm({ ...tcForm, studentId: e.target.value })}
              >
                <option value="">Select active student</option>
                {students
                  .filter((s) => s.status === 'ACTIVE')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.admissionNo} — {s.fullName} ({s.className})
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Reason for Leaving" required>
              <input
                required
                className="sd-input"
                value={tcForm.reason}
                onChange={(e) => setTcForm({ ...tcForm, reason: e.target.value })}
                placeholder="e.g. Parent transferred to another city"
              />
            </Field>
            <Field label="Office Remarks">
              <input
                className="sd-input"
                value={tcForm.remarks}
                onChange={(e) => setTcForm({ ...tcForm, remarks: e.target.value })}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowTcModal(false)} className="sd-btn-secondary">
                Cancel
              </button>
              <button type="submit" className="sd-btn-primary">
                Submit Request
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Printable TC Dialog */}
      {printTc ? (
        <Modal title={`Transfer Certificate — ${printTc.tcNo}`} onClose={() => setPrintTc(null)} widthClass="max-w-2xl">
          <div className="print-surface border border-[#CBD5E1] p-6 rounded-[4px] bg-white">
            <div className="text-center border-b border-[#1F3A5F] pb-3 mb-4">
              <h3 className="text-[18px] font-semibold text-[#1F3A5F]">Vidyashram Public School</h3>
              <p className="text-[12px] text-[#64748B]">CBSE Affiliation No. CBSE/1730492 · Vaishali Nagar, Jaipur</p>
              <p className="text-[14px] font-semibold mt-2 text-[#1E293B]">
                TRANSFER CERTIFICATE{printTc.copyCount > 1 ? ` — DUPLICATE COPY #${printTc.copyCount}` : ''}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-y-2.5 text-[13px]">
              <div><span className="text-[#64748B]">Serial No.:</span> <span className="font-mono font-semibold">{printTc.tcNo}</span></div>
              <div><span className="text-[#64748B]">Admission No.:</span> <span className="font-mono">{printTc.admissionNo}</span></div>
              <div><span className="text-[#64748B]">Student Name:</span> <span className="font-medium">{printTc.studentName}</span></div>
              <div><span className="text-[#64748B]">Guardian Name:</span> {printTc.guardianName}</div>
              <div><span className="text-[#64748B]">Date of Birth:</span> {formatDateShort(printTc.dob)}</div>
              <div><span className="text-[#64748B]">Class Last Attended:</span> {printTc.className}</div>
              <div><span className="text-[#64748B]">Date of Admission:</span> {formatDateShort(printTc.admittedOn)}</div>
              <div><span className="text-[#64748B]">Date of Issue:</span> {formatDateShort(printTc.issuedOn)}</div>
              <div className="col-span-2"><span className="text-[#64748B]">Reason for Leaving:</span> {printTc.reason}</div>
              <div className="col-span-2"><span className="text-[#64748B]">Fee Dues Status:</span> {printTc.duesCleared ? 'Cleared' : 'Pending'}</div>
            </div>
            <div className="mt-10 flex justify-between text-[12px] text-[#475569] pt-6">
              <div>Office Clerk Signature</div>
              <div>Principal Signature ({printTc.approvedBy ?? 'Dr. Anjali Deshmukh'})</div>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4 no-print">
            <button type="button" onClick={() => setPrintTc(null)} className="sd-btn-secondary">
              Close
            </button>
            <button type="button" onClick={() => window.print()} className="sd-btn-navy">
              <Printer className="w-3.5 h-3.5" />
              Print Certificate
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
