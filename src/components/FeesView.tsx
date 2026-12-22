import React, { useEffect, useState } from 'react';
import { Download, Plus, Printer } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { downloadCSV, formatDateShort, formatINR, getTodayISO, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import { Banner, Field, Modal, PageHeader, Panel, StatusText, TabBar, TableSkeleton } from './UiPrimitives.tsx';

interface InvoiceRow {
  id: number;
  invoiceNo: string;
  studentId: number;
  studentName: string;
  admissionNo: string;
  className: string;
  periodLabel: string;
  dueDate: string;
  tuitionAmount: string;
  transportAmount: string;
  concessionAmount: string;
  lateFineAmount: string;
  totalAmount: string;
  paidAmount: string;
  balance: number;
  status: string;
}

interface PaymentRow {
  id: number;
  receiptNo: string;
  invoiceNo: string;
  studentName: string;
  admissionNo: string;
  periodLabel: string;
  amount: string;
  paymentMode: string;
  referenceNo: string;
  paymentDate: string;
  collectedBy: string;
  isReversal: boolean;
  reversalReason: string | null;
}

interface FeeHeadRow {
  id: number;
  name: string;
  frequency: string;
  defaultAmount: string;
  description: string;
}

export function FeesView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [tab, setTab] = useState<'invoices' | 'receipts' | 'heads'>('invoices');
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [heads, setHeads] = useState<FeeHeadRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);

  const [collectInv, setCollectInv] = useState<InvoiceRow | null>(null);
  const [collectForm, setCollectForm] = useState({ amount: '', paymentMode: 'UPI', referenceNo: '', lateFine: '0' });
  const [reversePay, setReversePay] = useState<PaymentRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [printReceipt, setPrintReceipt] = useState<PaymentRow | null>(null);
  const [showGenModal, setShowGenModal] = useState(false);
  const [genForm, setGenForm] = useState({ periodLabel: 'January 2027', dueDate: getTodayISO(), otherAmount: '0' });

  const canCreate = hasPermission(role, 'fees', 'create', accessGroups);
  const canApprove = hasPermission(role, 'fees', 'approve', accessGroups);

  async function loadAll() {
    setLoading(true);
    try {
      const [invRes, payRes, headRes] = await Promise.all([
        authFetch(`/api/fees/invoices${statusFilter ? `?status=${statusFilter}` : ''}`),
        authFetch('/api/fees/payments'),
        authFetch('/api/fees/heads'),
      ]);
      const [invJson, payJson, headJson] = await Promise.all([invRes.json(), payRes.json(), headRes.json()]);
      if (!invRes.ok) throw new Error(invJson.error ?? 'Access denied.');
      setInvoices(invJson.invoices ?? []);
      setPayments(payJson.payments ?? []);
      setHeads(headJson.feeHeads ?? []);
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to load fees.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [statusFilter]);

  async function handleCollect(e: React.FormEvent) {
    e.preventDefault();
    if (!collectInv) return;
    setBanner(null);
    try {
      const res = await authFetch('/api/fees/collect', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: collectInv.id,
          amount: Number(collectForm.amount),
          paymentMode: collectForm.paymentMode,
          referenceNo: collectForm.referenceNo,
          lateFine: Number(collectForm.lateFine || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Payment failed.');
      setCollectInv(null);
      setBanner({ type: 'success', msg: `Collected ${formatINR(json.payment.amount)}. Receipt ${json.payment.receiptNo} generated.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Collection failed.' });
    }
  }

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!reversePay) return;
    setBanner(null);
    try {
      const res = await authFetch(`/api/fees/payments/${reversePay.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Reversal failed.');
      setReversePay(null);
      setReverseReason('');
      setBanner({ type: 'success', msg: `Created reversal entry ${json.reversal.receiptNo} for ${reversePay.receiptNo}.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Reversal failed.' });
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await authFetch('/api/fees/invoices/generate', {
        method: 'POST',
        body: JSON.stringify({
          periodLabel: genForm.periodLabel,
          dueDate: genForm.dueDate,
          otherAmount: Number(genForm.otherAmount || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Generation failed.');
      setShowGenModal(false);
      setBanner({ type: 'success', msg: `Generated ${json.created} invoices for ${genForm.periodLabel}.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Fees & Receipts"
        subtitle="Class-wise billing, fee collection, numbered receipts, and reversals"
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                downloadCSV(
                  'schooldesk-fee-dues.csv',
                  ['Invoice No.', 'Admission No.', 'Student', 'Period', 'Total', 'Paid', 'Balance', 'Status'],
                  invoices.map((i) => [i.invoiceNo, i.admissionNo, i.studentName, i.periodLabel, i.totalAmount, i.paidAmount, i.balance, i.status]),
                )
              }
              className="sd-btn-secondary"
            >
              <Download className="w-3.5 h-3.5" />
              Export Dues CSV
            </button>
            {canCreate ? (
              <button type="button" onClick={() => setShowGenModal(true)} className="sd-btn-navy">
                <Plus className="w-3.5 h-3.5" />
                Generate Monthly Invoices
              </button>
            ) : null}
          </>
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <TabBar
        tabs={[
          { id: 'invoices', label: `Fee Invoices (${invoices.length})` },
          { id: 'receipts', label: `Receipts & Reversals (${payments.length})` },
          { id: 'heads', label: `Fee Heads (${heads.length})` },
        ]}
        active={tab}
        onChange={setTab}
      />

      <Panel>
        {tab === 'invoices' ? (
          <>
            <div className="p-3 border-b border-[#E2E8F0] flex items-center gap-2">
              {['', 'UNPAID', 'PARTIAL', 'PAID'].map((st) => (
                <button
                  key={st || 'ALL'}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-[12px] font-medium rounded-[4px] border ${
                    statusFilter === st
                      ? 'bg-[#1F3A5F] text-white border-[#1F3A5F]'
                      : 'bg-white text-[#475569] border-[#CBD5E1] hover:bg-[#F8FAFC]'
                  }`}
                >
                  {st || 'All'}
                </button>
              ))}
            </div>
            {loading ? (
              <TableSkeleton rows={6} cols={7} />
            ) : (
              <div className="overflow-x-auto">
                <table className="sd-table">
                  <thead>
                    <tr>
                      <th>Invoice No.</th>
                      <th>Student</th>
                      <th>Period</th>
                      <th className="text-right">Total</th>
                      <th className="text-right">Paid</th>
                      <th className="text-right">Balance</th>
                      <th>Status</th>
                      {canCreate ? <th className="text-right">Action</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="font-mono text-[12px]">{inv.invoiceNo}</td>
                        <td>
                          <div className="font-medium">{inv.studentName}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {inv.admissionNo} · {inv.className}
                          </div>
                        </td>
                        <td>
                          <div>{inv.periodLabel}</div>
                          <div className="text-[11px] text-[#64748B]">Due {formatDateShort(inv.dueDate)}</div>
                        </td>
                        <td className="text-right font-mono tabular-nums">{formatINR(inv.totalAmount)}</td>
                        <td className="text-right font-mono tabular-nums text-[#16A34A]">{formatINR(inv.paidAmount)}</td>
                        <td className={`text-right font-mono tabular-nums font-medium ${inv.balance > 0 ? 'text-[#DC2626]' : ''}`}>
                          {formatINR(inv.balance)}
                        </td>
                        <td><StatusText status={inv.status} /></td>
                        {canCreate ? (
                          <td className="text-right">
                            {inv.balance > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setCollectInv(inv);
                                  setCollectForm({
                                    amount: String(inv.balance),
                                    paymentMode: 'UPI',
                                    referenceNo: '',
                                    lateFine: '0',
                                  });
                                }}
                                className="sd-btn-primary py-1 px-2.5 text-[12px]"
                              >
                                Collect Fee
                              </button>
                            ) : (
                              <span className="text-[12px] text-[#64748B]">Settled</span>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : tab === 'receipts' ? (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Receipt No.</th>
                  <th>Student</th>
                  <th>Mode / Ref</th>
                  <th>Date</th>
                  <th className="text-right">Amount</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono text-[12px]">
                      {p.receiptNo}
                      {p.isReversal ? <span className="block text-[11px] text-[#DC2626]">Reversal</span> : null}
                    </td>
                    <td>
                      <div className="font-medium">{p.studentName}</div>
                      <div className="text-[11px] text-[#64748B]">{p.admissionNo} · {p.periodLabel}</div>
                    </td>
                    <td className="text-[12px]">
                      {p.paymentMode}
                      {p.referenceNo ? <span className="block font-mono text-[11px] text-[#64748B]">{p.referenceNo}</span> : null}
                    </td>
                    <td className="whitespace-nowrap text-[#64748B]">{formatDateShort(p.paymentDate)}</td>
                    <td className={`text-right font-mono tabular-nums font-semibold ${p.isReversal ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                      {p.isReversal ? '-' : ''}{formatINR(p.amount)}
                    </td>
                    <td className="text-right space-x-2 whitespace-nowrap">
                      <button type="button" onClick={() => setPrintReceipt(p)} className="text-[12px] font-medium text-[#1F3A5F] hover:underline">
                        Print
                      </button>
                      {!p.isReversal && canApprove ? (
                        <button type="button" onClick={() => setReversePay(p)} className="text-[12px] font-medium text-[#DC2626] hover:underline">
                          Reverse
                        </button>
                      ) : null}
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
                  <th>Fee Head</th>
                  <th>Frequency</th>
                  <th className="text-right">Default Amount</th>
                  <th>Description</th>
                </tr>
              </thead>
              <tbody>
                {heads.map((h) => (
                  <tr key={h.id}>
                    <td className="font-medium">{h.name}</td>
                    <td>{h.frequency}</td>
                    <td className="text-right font-mono tabular-nums">{formatINR(h.defaultAmount)}</td>
                    <td className="text-[#64748B]">{h.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Collect Fee Modal */}
      {collectInv ? (
        <Modal title={`Collect Fee — ${collectInv.studentName}`} onClose={() => setCollectInv(null)}>
          <form onSubmit={handleCollect} className="space-y-3.5">
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-[4px] p-3 text-[13px] grid grid-cols-2 gap-2">
              <div><span className="text-[#64748B]">Invoice:</span> <span className="font-mono">{collectInv.invoiceNo}</span></div>
              <div><span className="text-[#64748B]">Period:</span> {collectInv.periodLabel}</div>
              <div><span className="text-[#64748B]">Pending Balance:</span> <strong className="font-mono text-[#DC2626]">{formatINR(collectInv.balance)}</strong></div>
              <div><span className="text-[#64748B]">Concession:</span> <span className="font-mono">{formatINR(collectInv.concessionAmount)}</span></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount to Collect (₹)" required>
                <input type="number" step="0.01" min="1" required className="sd-input font-mono" value={collectForm.amount} onChange={(e) => setCollectForm({ ...collectForm, amount: e.target.value })} />
              </Field>
              <Field label="Late Fine (₹)">
                <input type="number" step="0.01" min="0" className="sd-input font-mono" value={collectForm.lateFine} onChange={(e) => setCollectForm({ ...collectForm, lateFine: e.target.value })} />
              </Field>
              <Field label="Payment Mode" required>
                <select className="sd-input" value={collectForm.paymentMode} onChange={(e) => setCollectForm({ ...collectForm, paymentMode: e.target.value })}>
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </Field>
              <Field label="Reference / UTR / Cheque No.">
                <input className="sd-input font-mono" value={collectForm.referenceNo} onChange={(e) => setCollectForm({ ...collectForm, referenceNo: e.target.value })} placeholder="Optional for cash" />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setCollectInv(null)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Confirm &amp; Generate Receipt</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Reversal Modal */}
      {reversePay ? (
        <Modal title={`Reverse Receipt — ${reversePay.receiptNo}`} onClose={() => setReversePay(null)}>
          <form onSubmit={handleReverse} className="space-y-3.5">
            <p className="text-[13px] text-[#475569]">
              Financial records are never deleted. Reversing <strong>{reversePay.receiptNo}</strong> ({formatINR(reversePay.amount)}) creates a linked reversal entry and restores the invoice balance.
            </p>
            <Field label="Reason for Cancellation / Reversal" required>
              <input required minLength={4} className="sd-input" value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} placeholder="e.g. Cheque bounced / duplicate entry" />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setReversePay(null)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-danger">Create Reversal Entry</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Generate Monthly Invoices Modal */}
      {showGenModal ? (
        <Modal title="Generate Monthly Fee Invoices" onClose={() => setShowGenModal(false)}>
          <form onSubmit={handleGenerate} className="space-y-3.5">
            <Field label="Billing Period Label" required>
              <input required className="sd-input" value={genForm.periodLabel} onChange={(e) => setGenForm({ ...genForm, periodLabel: e.target.value })} placeholder="e.g. January 2027" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Due Date" required>
                <input type="date" required className="sd-input" value={genForm.dueDate} onChange={(e) => setGenForm({ ...genForm, dueDate: e.target.value })} />
              </Field>
              <Field label="Other Common Fee (₹)">
                <input type="number" min="0" className="sd-input font-mono" value={genForm.otherAmount} onChange={(e) => setGenForm({ ...genForm, otherAmount: e.target.value })} />
              </Field>
            </div>
            <p className="text-[12px] text-[#64748B]">
              Applies class-wise tuition, assigned transport route fee, and each student's concession percentage. Existing invoices for this period are skipped.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowGenModal(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Generate Invoices</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Printable Receipt Modal */}
      {printReceipt ? (
        <Modal title={`Fee Receipt — ${printReceipt.receiptNo}`} onClose={() => setPrintReceipt(null)}>
          <div className="print-surface border border-[#CBD5E1] p-5 rounded-[4px] bg-white">
            <div className="text-center border-b border-[#1F3A5F] pb-2.5 mb-3.5">
              <h3 className="text-[16px] font-semibold text-[#1F3A5F]">Vidyashram Public School</h3>
              <p className="text-[11px] text-[#64748B]">Vaishali Nagar, Jaipur · CBSE/1730492</p>
              <p className="text-[13px] font-semibold mt-1">
                {printReceipt.isReversal ? 'FEE REVERSAL NOTE' : 'OFFICIAL FEE RECEIPT'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-y-2 text-[13px] mb-4">
              <div><span className="text-[#64748B]">Receipt No.:</span> <span className="font-mono font-semibold">{printReceipt.receiptNo}</span></div>
              <div><span className="text-[#64748B]">Date:</span> {formatDateShort(printReceipt.paymentDate)}</div>
              <div><span className="text-[#64748B]">Student:</span> <strong>{printReceipt.studentName}</strong></div>
              <div><span className="text-[#64748B]">Admission No.:</span> <span className="font-mono">{printReceipt.admissionNo}</span></div>
              <div><span className="text-[#64748B]">Invoice:</span> <span className="font-mono">{printReceipt.invoiceNo}</span></div>
              <div><span className="text-[#64748B]">Mode:</span> {printReceipt.paymentMode} {printReceipt.referenceNo ? `(${printReceipt.referenceNo})` : ''}</div>
            </div>
            <div className="border-t border-b border-[#CBD5E1] py-3 flex items-center justify-between text-[15px] font-semibold">
              <span>{printReceipt.isReversal ? 'Reversed Amount' : 'Amount Received'}</span>
              <span className="font-mono tabular-nums">{formatINR(printReceipt.amount)}</span>
            </div>
            {printReceipt.reversalReason ? (
              <p className="text-[12px] text-[#DC2626] mt-2">Reason: {printReceipt.reversalReason}</p>
            ) : null}
            <p className="text-[11px] text-[#64748B] mt-6">Collected by {printReceipt.collectedBy} · Computer generated receipt.</p>
          </div>
          <div className="flex justify-end gap-2 mt-4 no-print">
            <button type="button" onClick={() => setPrintReceipt(null)} className="sd-btn-secondary">Close</button>
            <button type="button" onClick={() => window.print()} className="sd-btn-navy">
              <Printer className="w-3.5 h-3.5" />
              Print Receipt
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
