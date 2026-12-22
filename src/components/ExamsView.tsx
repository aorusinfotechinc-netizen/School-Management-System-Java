import React, { useEffect, useState } from 'react';
import { Plus, Printer } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateShort, getTodayISO, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import type { SectionDTO, SubjectDTO } from '../shared/types.ts';
import { Banner, Field, Modal, PageHeader, Panel, StatusText, TableSkeleton } from './UiPrimitives.tsx';

interface ExamDTO {
  id: number;
  name: string;
  term: string;
  academicYear: string;
  startDate: string;
  endDate: string;
  stage: 'DRAFT' | 'VERIFIED' | 'PUBLISHED';
  weightage: number;
}

interface MarksGridRow {
  studentId: number;
  admissionNo: string;
  rollNo: number;
  fullName: string;
  guardianName: string;
  dob: string;
  marks: Record<number, { obtained: number; maxMarks: number; isAbsent: boolean; remark: string }>;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade: string;
  remark: string;
  hasMarks: boolean;
  attendancePct: number;
  rank: number;
}

export function ExamsView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [exams, setExams] = useState<ExamDTO[]>([]);
  const [sections, setSections] = useState<SectionDTO[]>([]);
  const [subjects, setSubjects] = useState<SubjectDTO[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [rows, setRows] = useState<MarksGridRow[]>([]);
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [activeExam, setActiveExam] = useState<ExamDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showNewExam, setShowNewExam] = useState(false);
  const [reportCardRow, setReportCardRow] = useState<MarksGridRow | null>(null);

  const [examForm, setExamForm] = useState({
    name: '',
    term: 'Term 2',
    academicYear: '2026-27',
    startDate: getTodayISO(),
    endDate: getTodayISO(),
    weightage: '30',
  });

  const canCreate = hasPermission(role, 'exams', 'create', accessGroups);
  const canEdit = hasPermission(role, 'exams', 'edit', accessGroups);
  const canApprove = hasPermission(role, 'exams', 'approve', accessGroups);

  useEffect(() => {
    void (async () => {
      try {
        const [exRes, metaRes] = await Promise.all([authFetch('/api/exams'), authFetch('/api/academics/meta')]);
        const [exJson, metaJson] = await Promise.all([exRes.json(), metaRes.json()]);
        const exList: ExamDTO[] = exJson.exams ?? [];
        const secs: SectionDTO[] = metaJson.sections ?? [];
        setExams(exList);
        setSections(secs);
        setSubjects(metaJson.subjects ?? []);
        if (exList.length) setSelectedExamId(String(exList[0].id));
        const sec10A = secs.find((s) => s.className === 'Class 10' && s.name === 'A') ?? secs[0];
        if (sec10A) setSelectedSectionId(String(sec10A.id));
      } catch {
        setBanner({ type: 'error', msg: 'Unable to load exams.' });
      }
    })();
  }, []);

  async function loadGrid() {
    if (!selectedExamId || !selectedSectionId) return;
    setLoading(true);
    try {
      const res = await authFetch(`/api/marks?examId=${selectedExamId}&sectionId=${selectedSectionId}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to load marks.');
      setActiveExam(json.exam);
      setRows(json.rows ?? []);
      setSubjects(json.subjects ?? []);
      const initial: Record<string, string> = {};
      for (const r of json.rows ?? []) {
        for (const sub of json.subjects ?? []) {
          const val = r.marks[sub.id];
          if (val !== undefined) {
            initial[`${r.studentId}-${sub.id}`] = val.isAbsent ? 'AB' : String(val.obtained);
          }
        }
      }
      setDraftScores(initial);
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to load marks grid.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadGrid();
  }, [selectedExamId, selectedSectionId]);

  async function handleSaveMarks() {
    if (!selectedExamId) return;
    setSaving(true);
    setBanner(null);
    try {
      const entries: Array<{
        studentId: number;
        subjectId: number;
        marksObtained: number;
        maxMarks: number;
        isAbsent: boolean;
      }> = [];

      for (const r of rows) {
        for (const sub of subjects) {
          const raw = (draftScores[`${r.studentId}-${sub.id}`] ?? '').trim().toUpperCase();
          if (raw === '') continue;
          if (raw === 'AB') {
            entries.push({ studentId: r.studentId, subjectId: sub.id, marksObtained: 0, maxMarks: sub.maxMarks, isAbsent: true });
          } else {
            const num = Number(raw);
            if (Number.isNaN(num) || num < 0 || num > sub.maxMarks) {
              throw new Error(`Invalid marks "${raw}" for ${r.fullName} in ${sub.name}. Allowed: 0–${sub.maxMarks} or AB.`);
            }
            entries.push({ studentId: r.studentId, subjectId: sub.id, marksObtained: num, maxMarks: sub.maxMarks, isAbsent: false });
          }
        }
      }

      if (entries.length === 0) throw new Error('Enter at least one mark before saving.');

      const res = await authFetch('/api/marks', {
        method: 'POST',
        body: JSON.stringify({ examId: Number(selectedExamId), entries }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Save failed.');
      setBanner({ type: 'success', msg: `Saved ${json.saved} mark entries and recalculated totals, grades, and ranks.` });
      await loadGrid();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to save marks.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleStageChange(stage: 'DRAFT' | 'VERIFIED' | 'PUBLISHED') {
    if (!activeExam) return;
    setBanner(null);
    try {
      const res = await authFetch(`/api/exams/${activeExam.id}/stage`, {
        method: 'PATCH',
        body: JSON.stringify({ stage }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not update stage.');
      setExams((prev) => prev.map((e) => (e.id === activeExam.id ? json.exam : e)));
      setActiveExam(json.exam);
      setBanner({ type: 'success', msg: `${activeExam.name} moved to ${stage}.` });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Stage update failed.' });
    }
  }

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/exams', {
        method: 'POST',
        body: JSON.stringify({ ...examForm, weightage: Number(examForm.weightage) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not create exam.');
      setShowNewExam(false);
      setExams((prev) => [json.exam, ...prev]);
      setSelectedExamId(String(json.exam.id));
      setBanner({ type: 'success', msg: `Created draft exam "${json.exam.name}".` });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Create failed.' });
    }
  }

  const isPublished = activeExam?.stage === 'PUBLISHED';
  const editable = (canEdit && !isPublished) || (canApprove && isPublished);
  const currentSec = sections.find((s) => String(s.id) === selectedSectionId);

  return (
    <div>
      <PageHeader
        title="Exams & Results"
        subtitle="Grid marks entry, grade calculation, stage workflow, and printable report cards"
        actions={
          <>
            {canCreate ? (
              <button type="button" onClick={() => setShowNewExam(true)} className="sd-btn-secondary">
                <Plus className="w-3.5 h-3.5" />
                New Exam
              </button>
            ) : null}
            {editable ? (
              <button type="button" disabled={saving} onClick={() => void handleSaveMarks()} className="sd-btn-primary">
                {saving ? 'Saving...' : 'Save Marks'}
              </button>
            ) : null}
          </>
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <Panel className="mb-4">
        <div className="p-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="sd-input w-auto min-w-[230px]"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.stage})
                </option>
              ))}
            </select>
            <select
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              className="sd-input w-auto min-w-[160px]"
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.className} - {s.name}
                </option>
              ))}
            </select>
          </div>

          {activeExam ? (
            <div className="flex items-center gap-3 text-[12px]">
              <span>
                Stage: <StatusText status={activeExam.stage} />
              </span>
              {activeExam.stage === 'DRAFT' && canEdit ? (
                <button type="button" onClick={() => void handleStageChange('VERIFIED')} className="sd-btn-secondary py-1">
                  Mark Verified
                </button>
              ) : null}
              {activeExam.stage !== 'PUBLISHED' && canApprove ? (
                <button type="button" onClick={() => void handleStageChange('PUBLISHED')} className="sd-btn-navy py-1">
                  Publish Results
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <p className="px-4 py-2 text-[12px] text-[#64748B] bg-[#F8FAFC] border-b border-[#E2E8F0]">
          Enter numeric marks (0–100) or <strong>AB</strong> for absent. Use Tab to move across cells.
          {isPublished && !canApprove ? ' Published marks are locked for editing without Principal approval.' : ''}
        </p>

        {loading ? (
          <TableSkeleton rows={6} cols={8} />
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th className="w-12">Roll</th>
                  <th>Student</th>
                  {subjects.map((sub) => (
                    <th key={sub.id} className="text-center w-20">
                      {sub.code}
                    </th>
                  ))}
                  <th className="text-right">Total</th>
                  <th className="text-right">%</th>
                  <th className="text-center">Grade</th>
                  <th className="text-center">Rank</th>
                  <th className="text-right">Report Card</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.studentId}>
                    <td className="font-mono tabular-nums">{r.rollNo}</td>
                    <td>
                      <div className="font-medium whitespace-nowrap">{r.fullName}</div>
                      <div className="text-[11px] text-[#64748B]">{r.admissionNo}</div>
                    </td>
                    {subjects.map((sub) => {
                      const key = `${r.studentId}-${sub.id}`;
                      return (
                        <td key={sub.id} className="p-1.5 text-center">
                          <input
                            type="text"
                            disabled={!editable}
                            value={draftScores[key] ?? ''}
                            onChange={(e) => setDraftScores((prev) => ({ ...prev, [key]: e.target.value }))}
                            className="w-14 text-center font-mono tabular-nums text-[12px] border border-[#CBD5E1] rounded-[3px] py-1 focus:border-[#2563EB] focus:outline-none disabled:bg-[#F1F5F9]"
                            aria-label={`${r.fullName} ${sub.name}`}
                          />
                        </td>
                      );
                    })}
                    <td className="text-right font-mono tabular-nums font-medium">
                      {r.hasMarks ? `${r.totalObtained}/${r.totalMax}` : '—'}
                    </td>
                    <td className="text-right font-mono tabular-nums">
                      {r.hasMarks ? `${r.percentage}%` : '—'}
                    </td>
                    <td className="text-center font-semibold">
                      {r.hasMarks ? <StatusText status={r.grade} /> : '—'}
                    </td>
                    <td className="text-center font-mono tabular-nums">{r.rank > 0 ? `#${r.rank}` : '—'}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        disabled={!r.hasMarks}
                        onClick={() => setReportCardRow(r)}
                        className="text-[12px] font-medium text-[#2563EB] hover:underline disabled:opacity-40"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {showNewExam ? (
        <Modal title="Create Exam Schedule" onClose={() => setShowNewExam(false)}>
          <form onSubmit={handleCreateExam} className="space-y-3.5">
            <Field label="Exam Name" required>
              <input required className="sd-input" value={examForm.name} onChange={(e) => setExamForm({ ...examForm, name: e.target.value })} placeholder="e.g. Annual Examination 2027" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Term" required>
                <select className="sd-input" value={examForm.term} onChange={(e) => setExamForm({ ...examForm, term: e.target.value })}>
                  <option>Term 1</option>
                  <option>Term 2</option>
                  <option>Final</option>
                </select>
              </Field>
              <Field label="Weightage (%)" required>
                <input type="number" min={1} max={100} required className="sd-input" value={examForm.weightage} onChange={(e) => setExamForm({ ...examForm, weightage: e.target.value })} />
              </Field>
              <Field label="Start Date" required>
                <input type="date" required className="sd-input" value={examForm.startDate} onChange={(e) => setExamForm({ ...examForm, startDate: e.target.value })} />
              </Field>
              <Field label="End Date" required>
                <input type="date" required className="sd-input" value={examForm.endDate} onChange={(e) => setExamForm({ ...examForm, endDate: e.target.value })} />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowNewExam(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Create Exam</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {reportCardRow && activeExam ? (
        <Modal title={`Report Card — ${reportCardRow.fullName}`} onClose={() => setReportCardRow(null)} widthClass="max-w-2xl">
          <div className="print-surface border border-[#CBD5E1] p-6 rounded-[4px] bg-white">
            <div className="text-center border-b border-[#1F3A5F] pb-3 mb-4">
              <h3 className="text-[18px] font-semibold text-[#1F3A5F]">Vidyashram Public School</h3>
              <p className="text-[12px] text-[#64748B]">CBSE Affiliation No. CBSE/1730492 · Academic Year {activeExam.academicYear}</p>
              <p className="text-[14px] font-semibold mt-1.5 text-[#1E293B]">
                Statement of Marks — {activeExam.name}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-y-1.5 text-[13px] mb-4">
              <div><span className="text-[#64748B]">Student Name:</span> <strong>{reportCardRow.fullName}</strong></div>
              <div><span className="text-[#64748B]">Admission No.:</span> <span className="font-mono">{reportCardRow.admissionNo}</span></div>
              <div><span className="text-[#64748B]">Class / Section:</span> {currentSec?.className} - {currentSec?.name}</div>
              <div><span className="text-[#64748B]">Roll No.:</span> <span className="font-mono">{reportCardRow.rollNo}</span></div>
              <div><span className="text-[#64748B]">Guardian:</span> {reportCardRow.guardianName}</div>
              <div><span className="text-[#64748B]">Date of Birth:</span> {formatDateShort(reportCardRow.dob)}</div>
            </div>

            <table className="sd-table border border-[#CBD5E1] mb-4">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th className="text-right">Max Marks</th>
                  <th className="text-right">Marks Obtained</th>
                  <th>Remark</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((sub) => {
                  const m = reportCardRow.marks[sub.id];
                  if (!m) return null;
                  return (
                    <tr key={sub.id}>
                      <td className="font-medium">{sub.name}</td>
                      <td className="text-right font-mono tabular-nums">{m.maxMarks}</td>
                      <td className="text-right font-mono tabular-nums font-semibold">
                        {m.isAbsent ? 'AB' : m.obtained}
                      </td>
                      <td className="text-[#475569]">{m.remark || (m.obtained >= sub.passMarks ? 'Pass' : 'Needs Effort')}</td>
                    </tr>
                  );
                })}
                <tr className="bg-[#F8FAFC] font-semibold">
                  <td>Grand Total</td>
                  <td className="text-right font-mono tabular-nums">{reportCardRow.totalMax}</td>
                  <td className="text-right font-mono tabular-nums">{reportCardRow.totalObtained}</td>
                  <td>{reportCardRow.percentage}% · Grade {reportCardRow.grade}</td>
                </tr>
              </tbody>
            </table>

            <div className="grid grid-cols-3 gap-3 text-[12px] border border-[#E2E8F0] p-3 rounded-[4px] mb-8">
              <div><span className="text-[#64748B]">Attendance:</span> <strong className="font-mono">{reportCardRow.attendancePct}%</strong></div>
              <div><span className="text-[#64748B]">Class Rank:</span> <strong className="font-mono">{reportCardRow.rank > 0 ? `#${reportCardRow.rank}` : '—'}</strong></div>
              <div><span className="text-[#64748B]">Overall Remark:</span> <strong>{reportCardRow.remark}</strong></div>
            </div>

            <div className="flex justify-between text-[12px] text-[#475569] pt-4">
              <div>Class Teacher Signature</div>
              <div>Parent Signature</div>
              <div>Principal Signature</div>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4 no-print">
            <button type="button" onClick={() => setReportCardRow(null)} className="sd-btn-secondary">Close</button>
            <button type="button" onClick={() => window.print()} className="sd-btn-navy">
              <Printer className="w-3.5 h-3.5" />
              Print Report Card
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
