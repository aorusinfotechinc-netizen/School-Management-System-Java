import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateShort, formatINR, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import type { StudentDTO } from '../shared/types.ts';
import { Banner, Field, Modal, PageHeader, Panel, StatusText, TabBar, TableSkeleton } from './UiPrimitives.tsx';

interface BookRow {
  id: number;
  accessionNo: string;
  isbn: string;
  title: string;
  author: string;
  category: string;
  totalCopies: number;
  availableCopies: number;
  shelfNo: string;
}

interface LoanRow {
  id: number;
  bookTitle: string;
  accessionNo: string;
  studentName: string;
  admissionNo: string;
  issuedOn: string;
  dueDate: string;
  returnedOn: string | null;
  status: string;
  overdueDays: number;
  accruedFine: number;
}

export function LibraryView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [tab, setTab] = useState<'catalogue' | 'loans'>('catalogue');
  const [books, setBooks] = useState<BookRow[]>([]);
  const [loans, setLoans] = useState<LoanRow[]>([]);
  const [students, setStudents] = useState<StudentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showAddBook, setShowAddBook] = useState(false);
  const [showIssue, setShowIssue] = useState(false);

  const canCreate = hasPermission(role, 'library', 'create', accessGroups);
  const canEdit = hasPermission(role, 'library', 'edit', accessGroups);

  const [bookForm, setBookForm] = useState({
    accessionNo: '',
    isbn: '',
    title: '',
    author: '',
    category: 'Science',
    totalCopies: '3',
    shelfNo: 'S-01',
  });

  const defaultDue = () => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  };
  const [issueForm, setIssueForm] = useState({ bookId: '', studentId: '', dueDate: defaultDue() });

  async function loadAll() {
    setLoading(true);
    try {
      const [lRes, sRes] = await Promise.all([authFetch('/api/library'), authFetch('/api/students')]);
      const [lJson, sJson] = await Promise.all([lRes.json(), sRes.json()]);
      if (!lRes.ok) throw new Error(lJson.error ?? 'Failed to load library.');
      setBooks(lJson.books ?? []);
      setLoans(lJson.loans ?? []);
      setStudents(sJson.students ?? []);
      if (!issueForm.bookId && lJson.books?.length) setIssueForm((p) => ({ ...p, bookId: String(lJson.books[0].id) }));
      if (!issueForm.studentId && sJson.students?.length) setIssueForm((p) => ({ ...p, studentId: String(sJson.students[0].id) }));
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to load library.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleAddBook(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/library/books', {
        method: 'POST',
        body: JSON.stringify({ ...bookForm, totalCopies: Number(bookForm.totalCopies) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not add book.');
      setShowAddBook(false);
      setBookForm({ accessionNo: '', isbn: '', title: '', author: '', category: 'Science', totalCopies: '3', shelfNo: 'S-01' });
      setBanner({ type: 'success', msg: `Added "${json.book.title}" to catalogue.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  async function handleIssue(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/library/issue', {
        method: 'POST',
        body: JSON.stringify({ bookId: Number(issueForm.bookId), studentId: Number(issueForm.studentId), dueDate: issueForm.dueDate }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not issue book.');
      setShowIssue(false);
      setBanner({ type: 'success', msg: `Book issued. Due back ${formatDateShort(issueForm.dueDate)}.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  async function handleReturn(loan: LoanRow) {
    try {
      const res = await authFetch(`/api/library/loans/${loan.id}/return`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Return failed.');
      const fineMsg = Number(json.loan.fineAmount) > 0 ? ` Overdue fine recorded: ${formatINR(json.loan.fineAmount)}.` : '';
      setBanner({ type: 'success', msg: `Returned "${loan.bookTitle}".${fineMsg}` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Library"
        subtitle="Book catalogue, issue & return register, and overdue fines (₹5/day)"
        actions={
          canCreate ? (
            <>
              <button type="button" onClick={() => setShowIssue(true)} className="sd-btn-navy">
                Issue Book
              </button>
              <button type="button" onClick={() => setShowAddBook(true)} className="sd-btn-primary">
                <Plus className="w-4 h-4" />
                Add Book
              </button>
            </>
          ) : null
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <TabBar
        tabs={[
          { id: 'catalogue', label: `Book Catalogue (${books.length})` },
          { id: 'loans', label: `Issue & Returns (${loans.length})` },
        ]}
        active={tab}
        onChange={setTab}
      />

      <Panel>
        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : tab === 'catalogue' ? (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Accession No.</th>
                  <th>Title &amp; Author</th>
                  <th>ISBN</th>
                  <th>Category</th>
                  <th>Shelf</th>
                  <th className="text-right">Available / Total</th>
                </tr>
              </thead>
              <tbody>
                {books.map((b) => (
                  <tr key={b.id}>
                    <td className="font-mono text-[12px]">{b.accessionNo}</td>
                    <td>
                      <div className="font-medium">{b.title}</div>
                      <div className="text-[11px] text-[#64748B]">{b.author}</div>
                    </td>
                    <td className="font-mono text-[12px] text-[#64748B]">{b.isbn}</td>
                    <td>{b.category}</td>
                    <td className="font-mono text-[12px]">{b.shelfNo}</td>
                    <td className="text-right font-mono tabular-nums">
                      <span className={b.availableCopies === 0 ? 'text-[#DC2626] font-semibold' : 'text-[#16A34A] font-semibold'}>
                        {b.availableCopies}
                      </span>{' '}
                      / {b.totalCopies}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Book</th>
                  <th>Student</th>
                  <th>Issued</th>
                  <th>Due Date</th>
                  <th className="text-right">Fine</th>
                  <th>Status</th>
                  {canEdit ? <th className="text-right">Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {loans.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <div className="font-medium">{l.bookTitle}</div>
                      <div className="text-[11px] text-[#64748B] font-mono">{l.accessionNo}</div>
                    </td>
                    <td>
                      <div>{l.studentName}</div>
                      <div className="text-[11px] text-[#64748B] font-mono">{l.admissionNo}</div>
                    </td>
                    <td className="whitespace-nowrap text-[#64748B]">{formatDateShort(l.issuedOn)}</td>
                    <td className={`whitespace-nowrap ${l.overdueDays > 0 ? 'text-[#DC2626] font-medium' : ''}`}>
                      {formatDateShort(l.dueDate)}
                      {l.overdueDays > 0 ? <span className="block text-[11px]">{l.overdueDays}d overdue</span> : null}
                    </td>
                    <td className={`text-right font-mono tabular-nums ${l.accruedFine > 0 ? 'text-[#DC2626] font-medium' : ''}`}>
                      {l.accruedFine > 0 ? formatINR(l.accruedFine) : '—'}
                    </td>
                    <td><StatusText status={l.status} /></td>
                    {canEdit ? (
                      <td className="text-right">
                        {l.status === 'ISSUED' ? (
                          <button type="button" onClick={() => void handleReturn(l)} className="text-[12px] font-medium text-[#2563EB] hover:underline">
                            Mark Returned
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#64748B]">{formatDateShort(l.returnedOn)}</span>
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

      {showAddBook ? (
        <Modal title="Add Book to Catalogue" onClose={() => setShowAddBook(false)}>
          <form onSubmit={handleAddBook} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Accession / Barcode No." required>
                <input required className="sd-input font-mono" value={bookForm.accessionNo} onChange={(e) => setBookForm({ ...bookForm, accessionNo: e.target.value })} placeholder="LIB-1007" />
              </Field>
              <Field label="ISBN" required>
                <input required className="sd-input font-mono" value={bookForm.isbn} onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })} />
              </Field>
              <Field label="Title" required>
                <input required className="sd-input" value={bookForm.title} onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })} />
              </Field>
              <Field label="Author" required>
                <input required className="sd-input" value={bookForm.author} onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })} />
              </Field>
              <Field label="Category" required>
                <input required className="sd-input" value={bookForm.category} onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })} />
              </Field>
              <Field label="Shelf No." required>
                <input required className="sd-input font-mono" value={bookForm.shelfNo} onChange={(e) => setBookForm({ ...bookForm, shelfNo: e.target.value })} />
              </Field>
              <Field label="Total Copies" required>
                <input type="number" min="1" required className="sd-input" value={bookForm.totalCopies} onChange={(e) => setBookForm({ ...bookForm, totalCopies: e.target.value })} />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowAddBook(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Save Book</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {showIssue ? (
        <Modal title="Issue Library Book" onClose={() => setShowIssue(false)}>
          <form onSubmit={handleIssue} className="space-y-3.5">
            <Field label="Book" required>
              <select required className="sd-input" value={issueForm.bookId} onChange={(e) => setIssueForm({ ...issueForm, bookId: e.target.value })}>
                {books.filter((b) => b.availableCopies > 0).map((b) => (
                  <option key={b.id} value={b.id}>{b.accessionNo} — {b.title} ({b.availableCopies} left)</option>
                ))}
              </select>
            </Field>
            <Field label="Student" required>
              <select required className="sd-input" value={issueForm.studentId} onChange={(e) => setIssueForm({ ...issueForm, studentId: e.target.value })}>
                {students.filter((s) => s.status === 'ACTIVE').map((s) => (
                  <option key={s.id} value={s.id}>{s.admissionNo} — {s.fullName}</option>
                ))}
              </select>
            </Field>
            <Field label="Return Due Date" required>
              <input type="date" required className="sd-input" value={issueForm.dueDate} onChange={(e) => setIssueForm({ ...issueForm, dueDate: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowIssue(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Issue Book</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
