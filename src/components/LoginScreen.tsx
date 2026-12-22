import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp } from 'lucide-react';
import { setStoredToken } from '../lib/auth-client.ts';
import { LOGIN_TYPES, LOGIN_TYPE_LABELS, type LoginType } from '../shared/rbac.ts';
import type { SessionUser } from '../shared/types.ts';
import { Banner, Field } from './UiPrimitives.tsx';

type FlowStep = 'CREDENTIALS' | 'OTP' | 'RECOVERY' | 'FIND_EMAIL';
type RecoveryStage = 'REQUEST' | 'VERIFY_OLD' | 'CHOOSE' | 'NEW_PASSWORD' | 'NEW_EMAIL_REQUEST' | 'NEW_EMAIL_VERIFY';

const DEMO_ACCOUNTS: Array<{ type: LoginType; label: string; email: string; pass: string }> = [
  { type: 'TEACHER', label: 'Super Admin', email: 'admin@vidyashramjaipur.edu.in', pass: 'Admin@2026' },
  { type: 'TEACHER', label: 'Principal', email: 'principal@vidyashramjaipur.edu.in', pass: 'Principal@2026' },
  { type: 'TEACHER', label: 'Teacher (Teaching only)', email: 'teacher@vidyashramjaipur.edu.in', pass: 'Teacher@2026' },
  { type: 'TEACHER', label: 'Staff (Fees Management)', email: 'accounts@vidyashramjaipur.edu.in', pass: 'Accounts@2026' },
  { type: 'TEACHER', label: 'Staff (Office Management)', email: 'office@vidyashramjaipur.edu.in', pass: 'Office@2026' },
  { type: 'TEACHER', label: 'Staff (Library)', email: 'library@vidyashramjaipur.edu.in', pass: 'Library@2026' },
  { type: 'STUDENT', label: 'Student (Aarav Sharma)', email: 'aarav.sharma@vidyashramjaipur.edu.in', pass: 'Student@2026' },
  { type: 'PARENT', label: 'Parent (Rakesh Sharma)', email: 'rakesh.sharma@mail.com', pass: 'Parent@2026' },
];

export function LoginScreen({ onAuthenticated }: { onAuthenticated: (user: SessionUser) => void }) {
  const [loginType, setLoginType] = useState<LoginType>('TEACHER');
  const [step, setStep] = useState<FlowStep>('CREDENTIALS');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpId, setOtpId] = useState<number | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [testOtp, setTestOtp] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [expirySec, setExpirySec] = useState(0);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'success' | 'info'; msg: string } | null>(null);
  const [showDemoList, setShowDemoList] = useState(false);

  // Recovery states
  const [recoveryStage, setRecoveryStage] = useState<RecoveryStage>('REQUEST');
  const [recEmail, setRecEmail] = useState('');
  const [recOtpId, setRecOtpId] = useState<number | null>(null);
  const [recCode, setRecCode] = useState('');
  const [recToken, setRecToken] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recNewEmail, setRecNewEmail] = useState('');
  const [recNewEmailOtpId, setRecNewEmailOtpId] = useState<number | null>(null);
  const [recTestOtp, setRecTestOtp] = useState<string | null>(null);

  // Forgot which Gmail state
  const [lookupId, setLookupId] = useState('');
  const [lookupDob, setLookupDob] = useState('');
  const [lookupResult, setLookupResult] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCooldown((c) => (c > 0 ? c - 1 : 0));
      setExpirySec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  function switchTab(next: LoginType) {
    setLoginType(next);
    setStep('CREDENTIALS');
    setBanner(null);
    setTestOtp(null);
    setOtpCode('');
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginType, email, password }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Sign-in failed.');
      setStoredToken(json.accessToken);
      onAuthenticated(json.user);
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Unable to sign in.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!otpId) return;
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otpId, code: otpCode.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Verification failed.');
      setStoredToken(json.accessToken);
      onAuthenticated(json.user);
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Invalid code.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleResendOtp() {
    if (!otpId || cooldown > 0) return;
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/resend-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otpId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not resend code.');
      setOtpId(json.otpId);
      setCooldown(json.resendAfterSeconds ?? 60);
      setExpirySec(json.expiresInSeconds ?? 300);
      setTestOtp(json.testOtp ?? null);
      setBanner({ type: 'success', msg: 'A fresh 6-digit verification code has been sent.' });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Resend failed.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleFindEmail(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setLookupResult('');
    setBanner(null);
    try {
      const res = await fetch('/api/auth/recovery/find-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginType, identifier: lookupId, dob: lookupDob }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Lookup failed.');
      setLookupResult(json.maskedEmail ? `Registered Gmail: ${json.maskedEmail}` : json.message);
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Lookup failed.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleRecRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/recovery/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginType, email: recEmail }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Request failed.');
      setRecOtpId(json.otpId);
      setRecTestOtp(json.testOtp ?? null);
      setRecCode('');
      setRecoveryStage('VERIFY_OLD');
      setBanner({ type: 'info', msg: json.message });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleRecVerifyOld(e: React.FormEvent) {
    e.preventDefault();
    if (!recOtpId) {
      setBanner({ type: 'error', msg: 'Enter the verification code sent to a registered Gmail.' });
      return;
    }
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/recovery/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otpId: recOtpId, code: recCode.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Invalid code.');
      setRecToken(json.recoveryToken);
      setRecTestOtp(null);
      setRecoveryStage('CHOOSE');
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleRecChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/recovery/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recoveryToken: recToken, newPassword: recNewPassword }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Password update failed.');
      setStep('CREDENTIALS');
      setRecoveryStage('REQUEST');
      setPassword('');
      setBanner({ type: 'success', msg: json.message });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleRecNewEmailRequest(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/recovery/request-new-email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recoveryToken: recToken, newEmail: recNewEmail }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not send OTP to new Gmail.');
      setRecNewEmailOtpId(json.otpId);
      setRecTestOtp(json.testOtp ?? null);
      setRecCode('');
      setRecoveryStage('NEW_EMAIL_VERIFY');
      setBanner({ type: 'info', msg: `Verification code sent to new Gmail ${recNewEmail}.` });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleRecNewEmailConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!recNewEmailOtpId) return;
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/recovery/confirm-new-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recoveryToken: recToken, otpId: recNewEmailOtpId, code: recCode.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not update Gmail.');
      setEmail(recNewEmail);
      setStep('CREDENTIALS');
      setRecoveryStage('REQUEST');
      setBanner({ type: 'success', msg: json.message });
    } catch (err) {
      setBanner({ type: 'error', msg: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setLoading(false);
    }
  }

  const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div className="min-h-screen sd-login-bg flex items-center justify-center p-4 sm:p-6 lg:p-10">
      <div className="w-full max-w-[1120px] grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-stretch">
        {/* Left Bento Column: Brand Hero Tile + Twin Feature Tiles */}
        <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-4">
          <div className="sm:col-span-2 sd-glass-dark p-6 sm:p-7 flex flex-col justify-between text-white">
            <div>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-[13px] flex items-center justify-center bg-gradient-to-b from-white/25 to-white/10 border border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_8px_18px_-6px_rgba(2,12,27,0.5)]">
                  <svg width="24" height="24" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                    <path d="M8 9.5C8 8.67 8.67 8 9.5 8H17C17.83 8 18.5 8.67 18.5 9.5V28C18.5 27.17 17.83 26.5 17 26.5H9.5C8.67 26.5 8 25.83 8 25V9.5Z" stroke="#FFFFFF" strokeWidth="2.3" />
                    <path d="M28 9.5C28 8.67 27.33 8 26.5 8H18.5V26.5H26.5C27.33 26.5 28 25.83 28 25V9.5Z" stroke="#FFFFFF" strokeWidth="2.3" />
                  </svg>
                </div>
                <div>
                  <span className="text-[20px] font-bold tracking-tight block leading-tight">SchoolDesk</span>
                  <span className="text-[12px] text-slate-200/80 block">Vidyashram Public School</span>
                </div>
              </div>

              <h1 className="text-[24px] sm:text-[28px] font-bold leading-tight mt-7 text-balance">
                Role-based sign-in for students, parents, and school staff.
              </h1>
              <p className="text-[13px] text-slate-200/90 mt-3 leading-relaxed">
                Sign in directly with your registered email and password. Server-enforced permissions
                ensure each role only accesses its assigned modules.
              </p>
            </div>
          </div>

          <div className="sd-glass-dark p-5 text-white flex flex-col justify-between">
            <div>
              <p className="text-[13px] font-bold">Access Groups</p>
              <p className="text-[12px] text-slate-200/85 mt-1.5 leading-relaxed">
                Teaching, Fees Management, Office Management, and Library menus are checked on the server per teacher.
              </p>
            </div>
          </div>

          <div className="sd-glass-dark p-5 text-white flex flex-col justify-between">
            <div>
              <p className="text-[13px] font-bold">Account Recovery</p>
              <p className="text-[12px] text-slate-200/85 mt-1.5 leading-relaxed">
                Recover a forgotten Gmail, swap emails via dual OTP, or reset passwords with automatic session sign-out.
              </p>
            </div>
          </div>

          {/* Preset demo accounts bento disclosure for testing all roles & access groups */}
          <div className="sm:col-span-2 sd-glass-dark overflow-hidden text-white">
            <button
              type="button"
              onClick={() => setShowDemoList((v) => !v)}
              className="w-full px-5 py-3 flex items-center justify-between text-[12px] font-semibold text-slate-100 hover:bg-white/10 transition-colors"
            >
              <span>Preset test accounts (click to auto-fill)</span>
              {showDemoList ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showDemoList ? (
              <div className="border-t border-white/15 divide-y divide-white/10 max-h-52 overflow-y-auto">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={`${acc.type}-${acc.email}`}
                    type="button"
                    onClick={() => {
                      setLoginType(acc.type);
                      setEmail(acc.email);
                      setPassword(acc.pass);
                      setStep('CREDENTIALS');
                      setBanner(null);
                    }}
                    className="w-full px-5 py-2.5 text-left text-[12px] hover:bg-white/10 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{acc.label}</div>
                      <div className="font-mono text-[11px] text-slate-200/80 truncate">{acc.email}</div>
                    </div>
                    <span className="font-mono text-[11px] text-sky-200 shrink-0">{acc.pass}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Right Bento Tile: Frosted Glass Frame with High-Contrast Skeuomorphic Form Surface */}
        <div className="lg:col-span-7 sd-glass-dark p-3 sm:p-5 flex items-center">
          <div className="w-full sd-bento-card bg-white/95 p-6 sm:p-8">
            <p className="text-[12px] font-medium text-[#475569]">Academic Year 2026–27 · Secure Sign-In</p>
            <h2 className="text-[22px] font-bold tracking-tight text-[#0F172A] mt-1">
              {step === 'OTP'
                ? 'Enter Verification Code'
                : step === 'RECOVERY'
                  ? 'Account Recovery'
                  : step === 'FIND_EMAIL'
                    ? 'Find Registered Gmail'
                    : LOGIN_TYPE_LABELS[loginType]}
            </h2>

            {/* Recessed skeuomorphic 3-tab segmented switcher */}
            <div className="grid grid-cols-3 gap-1 p-1 sd-well mt-4 mb-5">
              {LOGIN_TYPES.map((lt) => (
                <button
                  key={lt}
                  type="button"
                  onClick={() => switchTab(lt)}
                  className={`py-2 text-[12px] font-semibold rounded-[9px] whitespace-nowrap transition-all ${
                    loginType === lt
                      ? 'bg-gradient-to-b from-[#2D5384] to-[#1F3A5F] text-white border border-[#142842] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_3px_8px_-3px_rgba(15,23,42,0.45)]'
                      : 'text-[#334155] hover:text-[#0F172A]'
                  }`}
                >
                  {lt === 'STUDENT' ? 'Student Login' : lt === 'PARENT' ? 'Parent Login' : 'Teacher Login'}
                </button>
              ))}
            </div>

            {banner ? <Banner type={banner.type} message={banner.msg} onClose={() => setBanner(null)} /> : null}

            {step === 'CREDENTIALS' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                {loginType === 'TEACHER' ? (
                  <p className="text-[12px] text-[#475569]">
                    Super Admin, Principal, teachers, and office staff sign in here.
                  </p>
                ) : null}

                <Field label="Gmail Address" required>
                  <input
                    type="email"
                    required
                    autoFocus
                    className="sd-input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                  />
                </Field>
                <Field label="Password" required>
                  <input
                    type="password"
                    required
                    className="sd-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                  />
                </Field>

                <button type="submit" disabled={loading} className="w-full sd-btn-primary py-2.5 text-[14px]">
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>

                <div className="pt-2 flex items-center justify-between text-[12px]">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('RECOVERY');
                      setRecoveryStage('REQUEST');
                      setRecEmail(email);
                      setBanner(null);
                    }}
                    className="text-[#2563EB] hover:underline font-semibold"
                  >
                    Forgot Gmail / Password
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('FIND_EMAIL');
                      setLookupResult('');
                      setBanner(null);
                    }}
                    className="text-[#475569] hover:text-[#0F172A] font-medium"
                  >
                    Forgot which Gmail?
                  </button>
                </div>
              </form>
            ) : step === 'OTP' ? (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <p className="text-[13px] text-[#334155]">
                  Enter the 6-digit code sent to <strong className="font-mono">{maskedEmail}</strong>.
                  Expires in <strong className="font-mono tabular-nums">{fmtTime(expirySec)}</strong>.
                </p>

                {testOtp ? (
                  <div className="px-3.5 py-2.5 sd-well text-[12px] text-[#1E293B]">
                    Test mode code (no email provider configured):{' '}
                    <span className="font-mono font-bold text-[#1F3A5F] tracking-widest">{testOtp}</span>
                  </div>
                ) : null}

                <Field label="6-Digit OTP" required>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    autoFocus
                    className="sd-input font-mono text-[20px] tracking-[0.35em] text-center"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                  />
                </Field>

                <button type="submit" disabled={loading || otpCode.length !== 6} className="w-full sd-btn-navy py-2.5 text-[14px]">
                  {loading ? 'Verifying...' : 'Verify OTP & Sign In'}
                </button>

                <div className="flex items-center justify-between text-[12px] pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('CREDENTIALS');
                      setBanner(null);
                    }}
                    className="inline-flex items-center gap-1 text-[#475569] hover:text-[#0F172A] font-medium"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={cooldown > 0 || loading}
                    onClick={() => void handleResendOtp()}
                    className="text-[#2563EB] hover:underline font-semibold disabled:text-[#94A3B8] disabled:no-underline"
                  >
                    {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend OTP'}
                  </button>
                </div>
              </form>
            ) : step === 'FIND_EMAIL' ? (
              <form onSubmit={handleFindEmail} className="space-y-4">
                <p className="text-[12px] text-[#475569]">
                  Enter your {loginType === 'TEACHER' ? 'Employee ID' : 'Admission No.'} and date of birth to see a masked version of your registered Gmail.
                </p>
                <Field label={loginType === 'TEACHER' ? 'Employee ID' : 'Admission No.'} required>
                  <input
                    required
                    className="sd-input font-mono"
                    value={lookupId}
                    onChange={(e) => setLookupId(e.target.value)}
                    placeholder={loginType === 'TEACHER' ? 'EMP-002' : 'SD-2026-0101'}
                  />
                </Field>
                <Field label="Date of Birth" required>
                  <input type="date" required className="sd-input" value={lookupDob} onChange={(e) => setLookupDob(e.target.value)} />
                </Field>
                {lookupResult ? (
                  <div className="px-3.5 py-2.5 sd-well text-[13px] font-mono font-semibold text-[#1F3A5F]">
                    {lookupResult}
                  </div>
                ) : null}
                <button type="submit" disabled={loading} className="w-full sd-btn-primary py-2.5">
                  {loading ? 'Checking...' : 'Find Masked Gmail'}
                </button>
                <button type="button" onClick={() => setStep('CREDENTIALS')} className="inline-flex items-center gap-1 text-[12px] text-[#475569] hover:text-[#0F172A] font-medium">
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to sign in
                </button>
              </form>
            ) : (
              /* RECOVERY FLOW */
              <div className="space-y-4">
                {recoveryStage === 'REQUEST' ? (
                  <form onSubmit={handleRecRequestOtp} className="space-y-4">
                    <p className="text-[12px] text-[#475569]">
                      Verify your registered Gmail with a 6-digit OTP to change your Gmail address or reset your password.
                    </p>
                    <Field label="Registered Gmail" required>
                      <input type="email" required className="sd-input" value={recEmail} onChange={(e) => setRecEmail(e.target.value)} />
                    </Field>
                    <button type="submit" disabled={loading} className="w-full sd-btn-primary py-2.5">
                      Send Recovery OTP
                    </button>
                  </form>
                ) : recoveryStage === 'VERIFY_OLD' ? (
                  <form onSubmit={handleRecVerifyOld} className="space-y-4">
                    {recTestOtp ? (
                      <div className="px-3.5 py-2.5 sd-well text-[12px]">
                        Test mode OTP: <strong className="font-mono text-[#1F3A5F]">{recTestOtp}</strong>
                      </div>
                    ) : null}
                    <Field label="6-Digit Recovery OTP" required>
                      <input
                        type="text"
                        maxLength={6}
                        required
                        className="sd-input font-mono text-center tracking-[0.3em]"
                        value={recCode}
                        onChange={(e) => setRecCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      />
                    </Field>
                    <button type="submit" disabled={loading} className="w-full sd-btn-navy py-2.5">
                      Verify Code
                    </button>
                  </form>
                ) : recoveryStage === 'CHOOSE' ? (
                  <div className="space-y-3">
                    <p className="text-[13px] text-[#334155]">Identity verified. Choose an action:</p>
                    <button type="button" onClick={() => setRecoveryStage('NEW_PASSWORD')} className="w-full sd-btn-primary py-2.5">
                      Change Password
                    </button>
                    <button type="button" onClick={() => setRecoveryStage('NEW_EMAIL_REQUEST')} className="w-full sd-btn-secondary py-2.5">
                      Change Gmail Address
                    </button>
                  </div>
                ) : recoveryStage === 'NEW_PASSWORD' ? (
                  <form onSubmit={handleRecChangePassword} className="space-y-4">
                    <Field label="New Password (min 8 characters)" required>
                      <input type="password" minLength={8} required className="sd-input" value={recNewPassword} onChange={(e) => setRecNewPassword(e.target.value)} />
                    </Field>
                    <button type="submit" disabled={loading} className="w-full sd-btn-primary py-2.5">
                      Save New Password
                    </button>
                  </form>
                ) : recoveryStage === 'NEW_EMAIL_REQUEST' ? (
                  <form onSubmit={handleRecNewEmailRequest} className="space-y-4">
                    <Field label="New Gmail Address" required>
                      <input type="email" required className="sd-input" value={recNewEmail} onChange={(e) => setRecNewEmail(e.target.value)} />
                    </Field>
                    <button type="submit" disabled={loading} className="w-full sd-btn-primary py-2.5">
                      Send OTP to New Gmail
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleRecNewEmailConfirm} className="space-y-4">
                    {recTestOtp ? (
                      <div className="px-3.5 py-2.5 sd-well text-[12px]">
                        Test mode OTP (new Gmail): <strong className="font-mono text-[#1F3A5F]">{recTestOtp}</strong>
                      </div>
                    ) : null}
                    <Field label="OTP Sent to New Gmail" required>
                      <input
                        type="text"
                        maxLength={6}
                        required
                        className="sd-input font-mono text-center tracking-[0.3em]"
                        value={recCode}
                        onChange={(e) => setRecCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      />
                    </Field>
                    <button type="submit" disabled={loading} className="w-full sd-btn-navy py-2.5">
                      Confirm New Gmail
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setStep('CREDENTIALS');
                    setRecoveryStage('REQUEST');
                    setBanner(null);
                  }}
                  className="inline-flex items-center gap-1 text-[12px] text-[#475569] hover:text-[#0F172A] font-medium"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to sign in
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
