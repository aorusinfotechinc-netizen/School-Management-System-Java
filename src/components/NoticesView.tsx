import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateShort, hasPermission, type AccessGroup, type AppRole } from '../shared/rbac.ts';
import type { ClassDTO } from '../shared/types.ts';
import { Banner, Field, Modal, PageHeader, Panel, StatusText, TabBar, TableSkeleton } from './UiPrimitives.tsx';

interface NoticeRow {
  id: number;
  title: string;
  body: string;
  targetRole: string;
  targetClassName: string | null;
  publishedBy: string;
  publishedAt: string;
}

interface MessageLogRow {
  id: number;
  channel: string;
  templateName: string;
  recipientName: string;
  recipientContact: string;
  messageBody: string;
  status: string;
  createdAt: string;
}

const TEMPLATES: Record<string, string> = {
  ABSENCE_ALERT: 'Dear Parent, your ward was marked absent today. Please contact the school office if needed. - Vidyashram',
  FEE_DUE: 'Reminder: Your monthly fee invoice for this period is due. Please remit at the accounts desk or via UPI. - Vidyashram',
  RESULT_PUBLISHED: 'Examination results have been published in the SchoolDesk Parent Portal. Please sign in to view the report card.',
  GENERAL_NOTICE: 'Important notice from Vidyashram Public School. Please check the SchoolDesk notice board for details.',
};

export function NoticesView({ role, accessGroups = [] }: { role: AppRole; accessGroups?: AccessGroup[] }) {
  const [tab, setTab] = useState<'notices' | 'messages'>('notices');
  const [notices, setNotices] = useState<NoticeRow[]>([]);
  const [logs, setLogs] = useState<MessageLogRow[]>([]);
  const [classes, setClasses] = useState<ClassDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showNotice, setShowNotice] = useState(false);
  const [showMsg, setShowMsg] = useState(false);

  const canCreate = hasPermission(role, 'notices', 'create', accessGroups);

  const [noticeForm, setNoticeForm] = useState({ title: '', body: '', targetRole: 'ALL', targetClassId: '' });
  const [msgForm, setMsgForm] = useState({
    channel: 'SMS',
    templateName: 'FEE_DUE',
    recipientName: '',
    recipientContact: '',
    messageBody: TEMPLATES.FEE_DUE,
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [nRes, mRes, metaRes] = await Promise.all([
        authFetch('/api/notices'),
        authFetch('/api/messages'),
        authFetch('/api/academics/meta'),
      ]);
      const [nJson, mJson, metaJson] = await Promise.all([nRes.json(), mRes.json(), metaRes.json()]);
      setNotices(nJson.notices ?? []);
      setLogs(mJson.logs ?? []);
      setClasses(metaJson.classes ?? []);
    } catch {
      setBanner({ type: 'error', msg: 'Unable to load notices.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [role]);

  async function handlePublishNotice(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/notices', {
        method: 'POST',
        body: JSON.stringify({
          title: noticeForm.title,
          body: noticeForm.body,
          targetRole: noticeForm.targetRole,
          targetClassId: noticeForm.targetClassId ? Number(noticeForm.targetClassId) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed.');
      setShowNotice(false);
      setNoticeForm({ title: '', body: '', targetRole: 'ALL', targetClassId: '' });
      setBanner({ type: 'success', msg: 'Notice published.' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/messages/send', {
        method: 'POST',
        body: JSON.stringify(msgForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed.');
      setShowMsg(false);
      setMsgForm({ ...msgForm, recipientName: '', recipientContact: '' });
      setBanner({ type: 'success', msg: `Logged ${msgForm.channel} message in test mode.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Notices & Communication"
        subtitle="Role- and class-targeted notices with SMS/Email template delivery log (test mode)"
        actions={
          canCreate ? (
            tab === 'notices' ? (
              <button type="button" onClick={() => setShowNotice(true)} className="sd-btn-primary">
                <Plus className="w-4 h-4" />
                Publish Notice
              </button>
            ) : (
              <button type="button" onClick={() => setShowMsg(true)} className="sd-btn-primary">
                <Plus className="w-4 h-4" />
                Log Template Message
              </button>
            )
          ) : null
        }
      />

      {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

      <TabBar
        tabs={[
          { id: 'notices', label: `Notice Board (${notices.length})` },
          { id: 'messages', label: `SMS & Email Log (${logs.length})` },
        ]}
        active={tab}
        onChange={setTab}
      />

      <Panel>
        {loading ? (
          <TableSkeleton rows={5} cols={4} />
        ) : tab === 'notices' ? (
          <div className="divide-y divide-[#E2E8F0]">
            {notices.map((n) => (
              <div key={n.id} className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-[#1E293B]">{n.title}</h3>
                  <span className="text-[12px] text-[#64748B]">
                    Audience: {n.targetRole} · {n.targetClassName ?? 'All Classes'}
                  </span>
                </div>
                <p className="text-[13px] text-[#334155] mt-1.5 leading-relaxed">{n.body}</p>
                <p className="text-[11px] text-[#64748B] mt-2">
                  Published by {n.publishedBy} · {formatDateShort(n.publishedAt)}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="sd-table">
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Template</th>
                  <th>Recipient</th>
                  <th>Message Body</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="font-medium text-[12px]">{l.channel}</td>
                    <td className="font-mono text-[11px]">{l.templateName}</td>
                    <td>
                      <div className="font-medium">{l.recipientName}</div>
                      <div className="text-[11px] text-[#64748B] font-mono">{l.recipientContact}</div>
                    </td>
                    <td className="max-w-md text-[12px] text-[#334155]">{l.messageBody}</td>
                    <td><StatusText status={l.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {showNotice ? (
        <Modal title="Publish Notice" onClose={() => setShowNotice(false)}>
          <form onSubmit={handlePublishNotice} className="space-y-3.5">
            <Field label="Notice Title" required>
              <input required className="sd-input" value={noticeForm.title} onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Target Audience">
                <select className="sd-input" value={noticeForm.targetRole} onChange={(e) => setNoticeForm({ ...noticeForm, targetRole: e.target.value })}>
                  <option value="ALL">All Users</option>
                  <option value="STUDENT">Students</option>
                  <option value="PARENT">Parents</option>
                  <option value="TEACHER">Teachers</option>
                  <option value="STAFF">All Staff</option>
                </select>
              </Field>
              <Field label="Target Class (optional)">
                <select className="sd-input" value={noticeForm.targetClassId} onChange={(e) => setNoticeForm({ ...noticeForm, targetClassId: e.target.value })}>
                  <option value="">All Classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Message Body" required>
              <textarea required rows={4} className="sd-input" value={noticeForm.body} onChange={(e) => setNoticeForm({ ...noticeForm, body: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowNotice(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Publish</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {showMsg ? (
        <Modal title="Send Template Message (Test Mode)" onClose={() => setShowMsg(false)}>
          <form onSubmit={handleSendMessage} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Channel">
                <select className="sd-input" value={msgForm.channel} onChange={(e) => setMsgForm({ ...msgForm, channel: e.target.value })}>
                  <option value="SMS">SMS</option>
                  <option value="EMAIL">Email</option>
                </select>
              </Field>
              <Field label="Template">
                <select
                  className="sd-input"
                  value={msgForm.templateName}
                  onChange={(e) => setMsgForm({ ...msgForm, templateName: e.target.value, messageBody: TEMPLATES[e.target.value] ?? '' })}
                >
                  <option value="ABSENCE_ALERT">Absence Alert</option>
                  <option value="FEE_DUE">Fee Due Reminder</option>
                  <option value="RESULT_PUBLISHED">Result Published</option>
                  <option value="GENERAL_NOTICE">General Notice</option>
                </select>
              </Field>
              <Field label="Recipient Name" required>
                <input required className="sd-input" value={msgForm.recipientName} onChange={(e) => setMsgForm({ ...msgForm, recipientName: e.target.value })} />
              </Field>
              <Field label="Phone / Email" required>
                <input required className="sd-input" value={msgForm.recipientContact} onChange={(e) => setMsgForm({ ...msgForm, recipientContact: e.target.value })} />
              </Field>
            </div>
            <Field label="Message Text" required>
              <textarea required rows={3} className="sd-input" value={msgForm.messageBody} onChange={(e) => setMsgForm({ ...msgForm, messageBody: e.target.value })} />
            </Field>
            <p className="text-[12px] text-[#64748B]">
              SMS provider is in test mode: messages are saved to the delivery log without sending external SMS.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowMsg(false)} className="sd-btn-secondary">Cancel</button>
              <button type="submit" className="sd-btn-primary">Log Message</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
