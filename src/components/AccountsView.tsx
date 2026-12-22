import React, { useEffect, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { downloadCSV, formatDateShort, formatINR, getTodayISO, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import { Banner, Field, Modal, PageHeader, Panel, TabBar, TableSkeleton } from './UiPrimitives.tsx';

interface LedgerEntry {
  date: string;
  refNo: string;
  type: string;
  particulars: string;
  debit: number;
  credit: number;
}

interface VoucherRow {
  id: number;
  voucherNo: string;
  voucherType: string;
  category: string;
  accountName: string;
  amount: string;
  voucherDate: string;
  partyName: string;
  narration: string;
  createdBy: string;
}

export function AccountsView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [tab, setTab] = useState<'ledger' | 'vouchers'>('ledger');
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [totals, setTotals] = useState({ totalCredit: 0, totalDebit: 0, netBalance: 0, totalFeeDues: 0 });
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showVoucher, setShowVoucher] = useState(false);

  const canCreate = hasPermission(role, 'accounts', 'create', accessGroups);

  const [vForm, setVForm] = useState({
    voucherType: 'EXPENSE',
    category: 'Utilities',
    accountName: 'Electricity & Water',
    amount: '',
    voucherDate: getTodayISO(),
    partyName: '',
    narration: '',
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [lRes, vRes] = await Promise.all([
        authFetch('/api/accounts/ledger'),
        authFetch('/api/accounts/vouchers'),
      ]);
      const [lJson, vJson] = await Promise.all([lRes.json(), vRes.json()]);
      if (!lRes.ok) throw new Error(lJson.error ?? 'Access denied.');
      setEntries(lJson.entries ?? []);
      setTotals(lJson.totals ?? { totalCredit: 0, totalDebit: 0, netBalance: 0, totalFeeDues: 0 });
      setVouchers(vJson.vouchers ?? []);
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to load accounts.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleSaveVoucher(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/accounts/vouchers', {
        method: 'POST',
        body: JSON.stringify({ ...vForm, amount: Number(vForm.amount) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not save voucher.');
      setShowVoucher(false);
      setVForm({ ...vForm, amount: '', partyName: '', narration: '' });
      setBanner({ type: 'success', msg: `Saved voucher ${json.voucher.voucherNo}.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Accounts & Day Book"
        subtitle="Cash book ledger, expense vouchers, and reconciled fee totals"
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                downloadCSV(
                  'schooldesk-daybook.csv',
                  ['Date', 'Ref No.', 'Type', 'Particulars', 'Debit', 'Credit'],
                  entries.map((e) => [e.date, e.refNo, e.type, e.particulars, e.debit, e.credit]),
                )
              }
              className="sd-btn-secondary"
            >
              <Download className="w-3.5 h-3.5" />
              Export Ledger CSV
            </button>
            {canCreate ? (
              <button type="button" onClick={() => setShowVoucher(true)} className="sd-btn-primary">
                <Plus className="w-3.5 h-3.5" />
                New Voucher
              </button>
            ) : null}
          </>
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Panel className="p-3.5">
          <p className="text-[12px] text-[#64748B]">Total Receipts (Credit)</p>
          <p className="text-[20px] font-semibold font-mono tabular-nums text-[#16A34A] mt-0.5">{formatINR(totals.totalCredit)}</p>
        </Panel>
        <Panel className="p-3.5">
          <p className="text-[12px] text-[#64748B]">Total Payments (Debit)</p>
          <p className="text-[20px] font-semibold font-mono tabular-nums text-[#DC2626] mt-0.5">{formatINR(totals.totalDebit)}</p>
        </Panel>
        <Panel className="p-3.5">
          <p className="text-[12px] text-[#64748B]">Net Cash Balance</p>
          <p className="text-[20px] font-semibold font-mono tabular-nums text-[#1F3A5F] mt-0.5">{formatINR(totals.netBalance)}</p>
        </Panel>
        <Panel className="p-3.5">
          <p className="text-[12px] text-[#64748B]">Receivable Fee Dues</p>
          <p className="text-[20px] font-semibold font-mono tabular-nums text-[#D97706] mt-0.5">{formatINR(totals.totalFeeDues)}</p>
        </Panel>
      </div>

      <TabBar
        tabs={[
          { id: 'ledger', label: `Day Book Ledger (${entries.length})` },
          { id: 'vouchers', label: `Vouchers (${vouchers.length})` },
        ]}
        active={tab}
        onChange={setTab}
      />

      <Panel>
        {loading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : tab === 'ledger' ? (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Ref No.</th>
                  <th>Type</th>
                  <th>Particulars</th>
                  <th className="text-right">Debit</th>
                  <th className="text-right">Credit</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e, i) => (
                  <tr key={`${e.refNo}-${i}`}>
                    <td className="whitespace-nowrap text-[#64748B]">{formatDateShort(e.date)}</td>
                    <td className="font-mono text-[12px]">{e.refNo}</td>
                    <td className="text-[12px] font-medium">{e.type}</td>
                    <td>{e.particulars}</td>
                    <td className="text-right font-mono tabular-nums text-[#DC2626]">{e.debit > 0 ? formatINR(e.debit) : '—'}</td>
                    <td className="text-right font-mono tabular-nums text-[#16A34A]">{e.credit > 0 ? formatINR(e.credit) : '—'}</td>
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
                  <th>Voucher No.</th>
                  <th>Type</th>
                  <th>Category / Account</th>
                  <th>Party</th>
                  <th>Date</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {vouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="font-mono text-[12px]">{v.voucherNo}</td>
                    <td className="text-[12px] font-medium">{v.voucherType}</td>
                    <td>
                      <div className="font-medium">{v.category}</div>
                      <div className="text-[11px] text-[#64748B]">{v.accountName}</div>
                    </td>
                    <td>
                      <div>{v.partyName}</div>
                      <div className="text-[11px] text-[#64748B]">{v.narration}</div>
                    </td>
                    <td className="whitespace-nowrap text-[#64748B]">{formatDateShort(v.voucherDate)}</td>
                    <td className={`text-right font-mono tabular-nums font-medium ${v.voucherType === 'RECEIPT' ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                      {formatINR(v.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {showVoucher ? (
        <Modal title="Record Accounting Voucher" onClose={() => setShowVoucher(false)}>
          <form onSubmit={handleSaveVoucher} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Voucher Type" required>
                <select className="sd-input" value={vForm.voucherType} onChange={(e) => setVForm({ ...vForm, voucherType: e.target.value })}>
                  <option value="EXPENSE">Expense</option>
                  <option value="PAYMENT">Payment</option>
                  <option value="RECEIPT">Receipt</option>
                </select>
              </Field>
              <Field label="Date" required>
                <input type="date" required className="sd-input" value={vForm.voucherDate} onChange={(e) => setVForm({ ...vForm, voucherDate: e.target.value })} />
              </Field>
              <Field label="Category" required>
                <input required className="sd-input" value={vForm.category} onChange={(e) => setVForm({ ...vForm, category: e.target.value })} />
              </Field>
              <Field label="Account Head" required>
                <input required className="sd-input" value={vForm.accountName} onChange={(e) => setVForm({ ...vForm, accountName: e.target.value })} />
              </Field>
              <Field label="Amount (₹)" required>
                <input type="number" step="0.01" min="1" required className="sd-input font-mono" value={vForm.amount} onChange={(e) => setVForm({ ...vForm, amount: e.target.value })} />
              </Field>
              <Field label="Party Name" required>
                <input required className="sd-input" value={vForm.partyName} onChange={(e) => setVForm({ ...vForm, partyName: e.target.value })} />
              </Field>
            </div>
            <Field label="Narration" required>
              <input required className="sd-input" value={vForm.narration} onChange={(e) => setVForm({ ...vForm, narration: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowVoucher(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Save Voucher</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
