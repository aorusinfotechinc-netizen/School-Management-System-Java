import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateShort, formatINR, getTodayISO, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import type { StaffDTO } from '../shared/types.ts';
import { Banner, Field, Modal, PageHeader, Panel, StatusText, TabBar, TableSkeleton } from './UiPrimitives.tsx';

interface LeaveRow {
  id: number;
  staffId: number;
  staffName: string;
  empCode: string;
  designation: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: string;
  approvedBy: string | null;
}

export function StaffView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [tab, setTab] = useState<'directory' | 'leaves'>('directory');
  const [staffList, setStaffList] = useState<StaffDTO[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);

  const canCreate = hasPermission(role, 'staff', 'create', accessGroups);
  const canApprove = hasPermission(role, 'staff', 'approve', accessGroups);

  const [staffForm, setStaffForm] = useState({
    fullName: '',
    dob: '1988-05-15',
    department: 'Mathematics',
    designation: 'TGT Teacher',
    role: 'TEACHER',
    phone: '',
    email: '',
    qualification: 'M.Sc., B.Ed.',
    basicSalary: '35000',
    hra: '7000',
    allowances: '2500',
    defaultDeductions: '3000',
  });

  const [leaveForm, setLeaveForm] = useState({
    staffId: '',
    leaveType: 'Casual',
    fromDate: getTodayISO(),
    toDate: getTodayISO(),
    reason: '',
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [sRes, lRes] = await Promise.all([authFetch('/api/staff'), authFetch('/api/leaves')]);
      const [sJson, lJson] = await Promise.all([sRes.json(), lRes.json()]);
      if (!sRes.ok) throw new Error(sJson.error ?? 'Failed to load staff.');
      setStaffList(sJson.staff ?? []);
      setLeaves(lJson.leaves ?? []);
      if (!leaveForm.staffId && sJson.staff?.length) {
        setLeaveForm((p) => ({ ...p, staffId: String(sJson.staff[0].id) }));
      }
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to load staff records.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify({
          ...staffForm,
          basicSalary: Number(staffForm.basicSalary),
          hra: Number(staffForm.hra),
          allowances: Number(staffForm.allowances),
          defaultDeductions: Number(staffForm.defaultDeductions),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to add staff.');
      setShowAddStaff(false);
      setBanner({ type: 'success', msg: `Added ${json.staffMember.fullName} (${json.staffMember.empCode}).` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Save failed.' });
    }
  }

  async function handleLeaveSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/leaves', {
        method: 'POST',
        body: JSON.stringify({ ...leaveForm, staffId: Number(leaveForm.staffId) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to submit leave.');
      setShowLeaveModal(false);
      setBanner({ type: 'success', msg: 'Leave request submitted for approval.' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Submit failed.' });
    }
  }

  async function handleLeaveDecision(id: number, status: 'APPROVED' | 'REJECTED') {
    try {
      const res = await authFetch(`/api/leaves/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Action failed.');
      setBanner({ type: 'success', msg: `Leave request ${status.toLowerCase()}.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Decision failed.' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Staff & Leave Management"
        subtitle="Faculty directory, salary structures, and leave approvals"
        actions={
          tab === 'directory' && canCreate ? (
            <button type="button" onClick={() => setShowAddStaff(true)} className="sd-btn-primary">
              <Plus className="w-4 h-4" />
              Add Staff
            </button>
          ) : tab === 'leaves' ? (
            <button type="button" onClick={() => setShowLeaveModal(true)} className="sd-btn-primary">
              <Plus className="w-4 h-4" />
              Submit Leave
            </button>
          ) : null
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <TabBar
        tabs={[
          { id: 'directory', label: `Staff Directory (${staffList.length})` },
          { id: 'leaves', label: `Leave Requests (${leaves.length})` },
        ]}
        active={tab}
        onChange={setTab}
      />

      <Panel>
        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : tab === 'directory' ? (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Emp Code</th>
                  <th>Name &amp; Qualification</th>
                  <th>Department</th>
                  <th>Phone</th>
                  <th className="text-right">Monthly Gross</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {staffList.map((st) => {
                  const gross = Number(st.basicSalary) + Number(st.hra) + Number(st.allowances);
                  return (
                    <tr key={st.id}>
                      <td className="font-mono text-[12px]">{st.empCode}</td>
                      <td>
                        <div className="font-medium">{st.fullName}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {st.designation} · {st.qualification}
                        </div>
                      </td>
                      <td>{st.department}</td>
                      <td className="font-mono text-[12px]">{st.phone}</td>
                      <td className="text-right font-mono tabular-nums">{formatINR(gross)}</td>
                      <td>
                        <StatusText status={st.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Staff Member</th>
                  <th>Type</th>
                  <th>Dates</th>
                  <th className="text-right">Days</th>
                  <th>Reason</th>
                  <th>Status</th>
                  {canApprove ? <th className="text-right">Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {leaves.map((lv) => (
                  <tr key={lv.id}>
                    <td>
                      <div className="font-medium">{lv.staffName}</div>
                      <div className="text-[11px] text-[#64748B]">{lv.empCode}</div>
                    </td>
                    <td>{lv.leaveType}</td>
                    <td className="whitespace-nowrap">
                      {formatDateShort(lv.fromDate)} – {formatDateShort(lv.toDate)}
                    </td>
                    <td className="text-right font-mono tabular-nums">{lv.days}</td>
                    <td className="max-w-xs">{lv.reason}</td>
                    <td>
                      <StatusText status={lv.status} />
                    </td>
                    {canApprove ? (
                      <td className="text-right whitespace-nowrap space-x-2">
                        {lv.status === 'PENDING' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleLeaveDecision(lv.id, 'APPROVED')}
                              className="text-[12px] font-medium text-[#16A34A] hover:underline"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleLeaveDecision(lv.id, 'REJECTED')}
                              className="text-[12px] font-medium text-[#DC2626] hover:underline"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] text-[#64748B]">{lv.approvedBy ?? '—'}</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {showAddStaff ? (
        <Modal title="Add Staff Member" onClose={() => setShowAddStaff(false)} widthClass="max-w-xl">
          <form onSubmit={handleAddStaff} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Full Name" required>
                <input required className="sd-input" value={staffForm.fullName} onChange={(e) => setStaffForm({ ...staffForm, fullName: e.target.value })} />
              </Field>
              <Field label="Email" required>
                <input type="email" required className="sd-input" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} />
              </Field>
              <Field label="Phone" required>
                <input required className="sd-input" value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} />
              </Field>
              <Field label="Date of Birth">
                <input type="date" className="sd-input" value={staffForm.dob} onChange={(e) => setStaffForm({ ...staffForm, dob: e.target.value })} />
              </Field>
              <Field label="Department" required>
                <input required className="sd-input" value={staffForm.department} onChange={(e) => setStaffForm({ ...staffForm, department: e.target.value })} />
              </Field>
              <Field label="Designation" required>
                <input required className="sd-input" value={staffForm.designation} onChange={(e) => setStaffForm({ ...staffForm, designation: e.target.value })} />
              </Field>
              <Field label="Qualification" required>
                <input required className="sd-input" value={staffForm.qualification} onChange={(e) => setStaffForm({ ...staffForm, qualification: e.target.value })} />
              </Field>
              <Field label="Basic Salary (₹)" required>
                <input type="number" min={0} required className="sd-input" value={staffForm.basicSalary} onChange={(e) => setStaffForm({ ...staffForm, basicSalary: e.target.value })} />
              </Field>
              <Field label="HRA (₹)">
                <input type="number" min={0} className="sd-input" value={staffForm.hra} onChange={(e) => setStaffForm({ ...staffForm, hra: e.target.value })} />
              </Field>
              <Field label="Allowances (₹)">
                <input type="number" min={0} className="sd-input" value={staffForm.allowances} onChange={(e) => setStaffForm({ ...staffForm, allowances: e.target.value })} />
              </Field>
              <Field label="Default Deductions (₹)">
                <input type="number" min={0} className="sd-input" value={staffForm.defaultDeductions} onChange={(e) => setStaffForm({ ...staffForm, defaultDeductions: e.target.value })} />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowAddStaff(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Save Staff</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {showLeaveModal ? (
        <Modal title="Submit Leave Request" onClose={() => setShowLeaveModal(false)}>
          <form onSubmit={handleLeaveSubmit} className="space-y-3.5">
            <Field label="Staff Member" required>
              <select required className="sd-input" value={leaveForm.staffId} onChange={(e) => setLeaveForm({ ...leaveForm, staffId: e.target.value })}>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.empCode} — {s.fullName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Leave Type" required>
              <select className="sd-input" value={leaveForm.leaveType} onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}>
                <option value="Casual">Casual</option>
                <option value="Medical">Medical</option>
                <option value="Earned">Earned</option>
                <option value="LWP">LWP (Leave Without Pay)</option>
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From Date" required>
                <input type="date" required className="sd-input" value={leaveForm.fromDate} onChange={(e) => setLeaveForm({ ...leaveForm, fromDate: e.target.value })} />
              </Field>
              <Field label="To Date" required>
                <input type="date" required className="sd-input" value={leaveForm.toDate} onChange={(e) => setLeaveForm({ ...leaveForm, toDate: e.target.value })} />
              </Field>
            </div>
            <Field label="Reason" required>
              <input required className="sd-input" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowLeaveModal(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Submit Request</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
