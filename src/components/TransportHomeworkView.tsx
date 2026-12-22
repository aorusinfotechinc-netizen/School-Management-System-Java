import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateShort, formatINR, getTodayISO, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import type { SectionDTO, SubjectDTO } from '../shared/types.ts';
import { Banner, Field, Modal, PageHeader, Panel, TableSkeleton } from './UiPrimitives.tsx';

interface RouteRow {
  id: number;
  routeCode: string;
  routeName: string;
  driverName: string;
  driverPhone: string;
  vehicleNo: string;
  stops: string;
  monthlyFee: string;
  studentCount: number;
}

export function TransportView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    routeCode: '',
    routeName: '',
    driverName: '',
    driverPhone: '',
    vehicleNo: '',
    stops: '',
    monthlyFee: '950',
  });

  const canCreate = hasPermission(role, 'transport', 'create', accessGroups);

  async function loadAll() {
    setLoading(true);
    try {
      const res = await authFetch('/api/transport');
      const json = await res.json();
      setRoutes(json.routes ?? []);
    } catch {
      setBanner({ type: 'error', msg: 'Unable to load transport routes.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/transport', {
        method: 'POST',
        body: JSON.stringify({ ...form, monthlyFee: Number(form.monthlyFee) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed.');
      setShowAdd(false);
      setForm({ routeCode: '', routeName: '', driverName: '', driverPhone: '', vehicleNo: '', stops: '', monthlyFee: '950' });
      setBanner({ type: 'success', msg: `Added route ${json.route.routeCode}.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Transport"
        subtitle="School bus routes, stops, driver contacts, and monthly transport fees"
        actions={
          canCreate ? (
            <button type="button" onClick={() => setShowAdd(true)} className="sd-btn-primary">
              <Plus className="w-4 h-4" />
              Add Route
            </button>
          ) : null
        }
      />
      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}
      <Panel>
        {loading ? (
          <TableSkeleton rows={4} cols={6} />
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Route Name</th>
                  <th>Vehicle / Driver</th>
                  <th>Stops</th>
                  <th className="text-right">Students</th>
                  <th className="text-right">Monthly Fee</th>
                </tr>
              </thead>
              <tbody>
                {routes.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-[12px] font-medium">{r.routeCode}</td>
                    <td className="font-medium">{r.routeName}</td>
                    <td>
                      <div>{r.driverName}</div>
                      <div className="text-[11px] text-[#64748B] font-mono">{r.vehicleNo} · {r.driverPhone}</div>
                    </td>
                    <td className="max-w-sm text-[12px] text-[#475569]">{r.stops}</td>
                    <td className="text-right font-mono tabular-nums">{r.studentCount}</td>
                    <td className="text-right font-mono tabular-nums font-medium">{formatINR(r.monthlyFee)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {showAdd ? (
        <Modal title="Add Transport Route" onClose={() => setShowAdd(false)}>
          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Route Code" required>
                <input required className="sd-input font-mono" value={form.routeCode} onChange={(e) => setForm({ ...form, routeCode: e.target.value })} placeholder="RT-04" />
              </Field>
              <Field label="Monthly Fee (₹)" required>
                <input type="number" min="0" required className="sd-input font-mono" value={form.monthlyFee} onChange={(e) => setForm({ ...form, monthlyFee: e.target.value })} />
              </Field>
              <Field label="Route Name" required>
                <input required className="sd-input" value={form.routeName} onChange={(e) => setForm({ ...form, routeName: e.target.value })} />
              </Field>
              <Field label="Vehicle No." required>
                <input required className="sd-input font-mono" value={form.vehicleNo} onChange={(e) => setForm({ ...form, vehicleNo: e.target.value })} />
              </Field>
              <Field label="Driver Name" required>
                <input required className="sd-input" value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} />
              </Field>
              <Field label="Driver Phone" required>
                <input required className="sd-input font-mono" value={form.driverPhone} onChange={(e) => setForm({ ...form, driverPhone: e.target.value })} />
              </Field>
            </div>
            <Field label="Stops (comma separated)" required>
              <input required className="sd-input" value={form.stops} onChange={(e) => setForm({ ...form, stops: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowAdd(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Save Route</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

interface HomeworkRow {
  id: number;
  classSection: string;
  subjectName: string;
  title: string;
  instructions: string;
  dueDate: string;
  assignedBy: string;
}

export function HomeworkView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [list, setList] = useState<HomeworkRow[]>([]);
  const [sections, setSections] = useState<SectionDTO[]>([]);
  const [subjects, setSubjects] = useState<SubjectDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ sectionId: '', subjectId: '', title: '', instructions: '', dueDate: getTodayISO() });

  const canCreate = hasPermission(role, 'homework', 'create', accessGroups);

  async function loadAll() {
    setLoading(true);
    try {
      const [hRes, metaRes] = await Promise.all([authFetch('/api/homework'), authFetch('/api/academics/meta')]);
      const [hJson, metaJson] = await Promise.all([hRes.json(), metaRes.json()]);
      setList(hJson.homework ?? []);
      setSections(metaJson.sections ?? []);
      setSubjects(metaJson.subjects ?? []);
      if (!form.sectionId && metaJson.sections?.length) setForm((p) => ({ ...p, sectionId: String(metaJson.sections[0].id) }));
      if (!form.subjectId && metaJson.subjects?.length) setForm((p) => ({ ...p, subjectId: String(metaJson.subjects[0].id) }));
    } catch {
      setBanner({ type: 'error', msg: 'Unable to load homework.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/homework', {
        method: 'POST',
        body: JSON.stringify({ ...form, sectionId: Number(form.sectionId), subjectId: Number(form.subjectId) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed.');
      setShowAdd(false);
      setForm({ ...form, title: '', instructions: '' });
      setBanner({ type: 'success', msg: 'Homework assigned.' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Homework"
        subtitle="Daily class assignments and study instructions"
        actions={
          canCreate ? (
            <button type="button" onClick={() => setShowAdd(true)} className="sd-btn-primary">
              <Plus className="w-4 h-4" />
              Assign Homework
            </button>
          ) : null
        }
      />
      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}
      <Panel>
        {loading ? (
          <TableSkeleton rows={4} cols={5} />
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Class / Sec</th>
                  <th>Subject</th>
                  <th>Assignment</th>
                  <th>Due Date</th>
                  <th>Assigned By</th>
                </tr>
              </thead>
              <tbody>
                {list.map((h) => (
                  <tr key={h.id}>
                    <td className="font-medium whitespace-nowrap">{h.classSection}</td>
                    <td>{h.subjectName}</td>
                    <td>
                      <div className="font-medium">{h.title}</div>
                      <div className="text-[12px] text-[#64748B]">{h.instructions}</div>
                    </td>
                    <td className="whitespace-nowrap">{formatDateShort(h.dueDate)}</td>
                    <td className="text-[#475569]">{h.assignedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {showAdd ? (
        <Modal title="Assign Homework" onClose={() => setShowAdd(false)}>
          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Class & Section" required>
                <select className="sd-input" value={form.sectionId} onChange={(e) => setForm({ ...form, sectionId: e.target.value })}>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>{s.className} - {s.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Subject" required>
                <select className="sd-input" value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
                  {subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>{sub.name}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Title" required>
              <input required className="sd-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label="Instructions" required>
              <textarea required rows={3} className="sd-input" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
            </Field>
            <Field label="Due Date" required>
              <input type="date" required className="sd-input" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowAdd(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Assign</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
