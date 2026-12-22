import React, { useState } from 'react';
import { authFetch, setStoredToken } from '../lib/auth-client.ts';
import { Banner, Field, Modal } from './UiPrimitives.tsx';

export function ChangePasswordModal({
  forced,
  onClose,
  onUpdated,
}: {
  forced: boolean;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword !== confirm) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not update password.');
      if (json.accessToken) setStoredToken(json.accessToken);
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={forced ? 'First Login — Change Temporary Password' : 'Change Password'}
      onClose={forced ? () => {} : onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {forced ? (
          <p className="text-[13px] text-[#475569]">
            You signed in with a temporary password. Please set a new password (at least 8 characters) to continue.
          </p>
        ) : null}
        {error ? <Banner type="error" message={error} onClose={() => setError('')} /> : null}
        <Field label="Current Password" required>
          <input type="password" required className="sd-input" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        </Field>
        <Field label="New Password (min 8 chars)" required>
          <input type="password" minLength={8} required className="sd-input" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        </Field>
        <Field label="Confirm New Password" required>
          <input type="password" minLength={8} required className="sd-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
          {!forced ? (
            <button type="button" onClick={onClose} className="sd-btn-secondary">
              Cancel
            </button>
          ) : null}
          <button type="submit" disabled={saving} className="sd-btn-primary">
            {saving ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
