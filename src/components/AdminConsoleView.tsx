import { useEffect, useState } from 'react';
import {
  ShieldAlert,
  Server,
  HardDrive,
  Users,
  Flag,
  Trash2,
  Check,
  KeyRound,
  Smartphone,
  ArrowLeft,
  Lock,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { apiRequest, getAdminToken, setAdminToken } from '../lib/api';
import type { PublicUser, ReelItem, VideoItem } from '../lib/types';

interface AdminStatus {
  envConfigured: boolean;
  envPasswordConfigured?: boolean;
  envPinConfigured?: boolean;
  claimed: boolean;
  pinConfigured: boolean;
  needsClaim: boolean;
  needsSetup: boolean;
  maskedMobile: string | null;
  smsWebhookConfigured: boolean;
}

interface AdminOverview {
  metrics: {
    users: number;
    videos: number;
    reels: number;
    stories: number;
    posts: number;
    liveNow: number;
    openReports: number;
    onlineSockets: number;
  };
  storage: { uploadsMb: number; dbKb: number; fileCount: number };
  server: { nodeVersion: string; platform: string; memoryMb: number; uptimeSec: number };
  users: PublicUser[];
  reports: { id: string; targetType: string; targetId: string; reason: string; status: string; createdAt: string }[];
  videos: VideoItem[];
  reels: ReelItem[];
  settings: {
    allowRegistrations: boolean;
    maxUploadMb: number;
    maintenanceMode: boolean;
    indianPrivacyNoticeEnabled: boolean;
  };
  auditLogs: { id: string; action: string; detail: string; createdAt: string }[];
}

export function AdminConsoleView({
  onNotify,
  onBackToSettings,
}: {
  onNotify: (msg: string) => void;
  onBackToSettings?: () => void;
}) {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Setup state (first-run PIN + mobile registration)
  const [setupPin, setSetupPin] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  const [setupMobile, setSetupMobile] = useState('');

  // Two-step Unlock state (PIN + Mobile OTP)
  const [step, setStep] = useState<'credentials' | 'otp'>('credentials');
  const [pin, setPin] = useState('');
  const [mobile, setMobile] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [maskedTarget, setMaskedTarget] = useState<string | null>(null);

  // Rotate PIN / Mobile inside unlocked console
  const [nextPin, setNextPin] = useState('');
  const [nextMobile, setNextMobile] = useState('');
  const [updateMsg, setUpdateMsg] = useState('');

  const loadStatusAndData = async () => {
    const st = await apiRequest<AdminStatus>('/api/admin/status');
    setStatus(st);
    if (getAdminToken()) {
      try {
        const data = await apiRequest<AdminOverview>('/api/admin/overview', {}, true);
        setOverview(data);
      } catch {
        setAdminToken(null);
        setOverview(null);
      }
    }
  };

  useEffect(() => {
    loadStatusAndData().catch(() => {});
  }, []);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    const cleanPin = setupPin.replace(/\D/g, '');
    if (cleanPin.length < 4 || cleanPin.length > 8) {
      setError('Admin PIN must be 4 to 8 numeric digits (6 digits recommended).');
      return;
    }
    if (cleanPin !== setupPinConfirm.replace(/\D/g, '')) {
      setError('PIN entries do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; maskedMobile: string }>('/api/admin/setup-pin', {
        method: 'POST',
        body: JSON.stringify({ pin: cleanPin, mobile: setupMobile }),
      });
      setAdminToken(res.token);
      setSetupPin('');
      setSetupPinConfirm('');
      setSetupMobile('');
      onNotify(`Admin PIN & mobile (${res.maskedMobile}) configured.`);
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Admin PIN.');
    } finally {
      setBusy(false);
    }
  };

  const requestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const res = await apiRequest<{
        challengeId: string;
        maskedMobile: string;
        expiresInSec: number;
        smsDelivery: 'sms_webhook' | 'preview';
        previewOtp?: string;
      }>('/api/admin/otp/request', {
        method: 'POST',
        body: JSON.stringify({ pin: pin.replace(/\D/g, ''), mobile }),
      });
      setChallengeId(res.challengeId);
      setMaskedTarget(res.maskedMobile);
      setPreviewOtp(res.previewOtp || null);
      setOtp('');
      setStep('otp');
      if (res.smsDelivery === 'sms_webhook') {
        setInfo(`6-digit OTP sent via SMS to ${res.maskedMobile}. Valid for 5 minutes.`);
      } else {
        setInfo(`6-digit OTP generated for ${res.maskedMobile}. Live SMS gateway is not connected yet — use the preview code below.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect Admin PIN or mobile number.');
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/admin/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, otp: otp.replace(/\D/g, '') }),
      });
      setAdminToken(res.token);
      setPin('');
      setOtp('');
      setPreviewOtp(null);
      setStep('credentials');
      onNotify('Admin Console unlocked via PIN + Mobile OTP.');
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleLockConsole = async () => {
    try {
      if (getAdminToken()) {
        await apiRequest('/api/admin/logout', { method: 'POST' }, true);
      }
    } catch {
      // clear locally even if network fails
    }
    setAdminToken(null);
    setOverview(null);
    setStep('credentials');
    setPreviewOtp(null);
    setOtp('');
    setPin('');
    setUpdateMsg('');
    onNotify('Admin Console locked.');
  };

  const updateAdminSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setUpdateMsg('');
    const cleanPin = nextPin.replace(/\D/g, '');
    const cleanMobile = nextMobile.trim();
    if (!cleanPin && !cleanMobile) {
      setError('Enter a new PIN and/or mobile number to update.');
      return;
    }
    if (cleanPin && (cleanPin.length < 4 || cleanPin.length > 8)) {
      setError('New PIN must be 4 to 8 numeric digits.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ maskedMobile: string }>(
        '/api/admin/security/update',
        {
          method: 'POST',
          body: JSON.stringify({
            pin: cleanPin || undefined,
            mobile: cleanMobile || undefined,
          }),
        },
        true
      );
      setNextPin('');
      setNextMobile('');
      const msg = `Admin access updated (${res.maskedMobile}). Use the new PIN/mobile on next unlock.`;
      setUpdateMsg(msg);
      onNotify(msg);
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Admin PIN.');
    } finally {
      setBusy(false);
    }
  };

  if (!overview) {
    return (
      <div className="max-w-md mx-auto space-y-4 vyro-enter">
        {onBackToSettings && (
          <button
            onClick={onBackToSettings}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-violet-500 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Settings
          </button>
        )}

        <div className="rounded-3xl p-7 vyro-glass-elevated space-y-5">
          <div className="space-y-1.5">
            <div className="w-11 h-11 rounded-2xl bg-violet-600/15 text-violet-500 flex items-center justify-center mb-2">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
              {status?.needsSetup ? 'Set Up Admin PIN & Mobile' : 'Restricted Admin Access'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {status?.needsSetup
                ? 'First-time setup: register your Admin PIN (6 digits recommended, 4–8 digits accepted) and mobile number for 2-step OTP verification.'
                : step === 'credentials'
                  ? `Enter your Admin PIN and registered mobile number${status?.maskedMobile ? ` (${status.maskedMobile})` : ''} to receive a 6-digit OTP.`
                  : `Enter the 6-digit OTP generated for ${maskedTarget || status?.maskedMobile || 'your mobile number'}.`}
            </p>
          </div>

          {status?.needsSetup ? (
            <form onSubmit={handleSetup} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Admin PIN (4–8 digits, 6 recommended)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={setupPin}
                    onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter numeric PIN"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm tracking-widest font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Confirm Admin PIN
                </label>
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={setupPinConfirm}
                  onChange={(e) => setSetupPinConfirm(e.target.value.replace(/\D/g, ''))}
                  placeholder="Re-enter PIN"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm tracking-widest font-mono-num text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Admin Mobile Number (for OTP)
                </label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="tel"
                    value={setupMobile}
                    onChange={(e) => setSetupMobile(e.target.value)}
                    placeholder="+91 9876543210"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

              <button
                disabled={busy}
                type="submit"
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Save PIN &amp; Open Admin Console
              </button>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                Stored hashed on server with scrypt. Locks automatically after setup.
              </p>
            </form>
          ) : step === 'credentials' ? (
            <form onSubmit={requestOtp} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Admin PIN Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter Admin PIN"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm tracking-widest font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Registered Mobile Number
                </label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder={status?.maskedMobile || 'Enter mobile number'}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

              <button
                disabled={busy}
                type="submit"
                className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Verify PIN &amp; Send OTP
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-3">
              {info && (
                <div className="rounded-xl p-3 bg-cyan-500/10 border border-cyan-500/20 text-xs text-cyan-700 dark:text-cyan-300 space-y-1.5">
                  <p>{info}</p>
                  {previewOtp && (
                    <p className="font-mono-num text-sm font-bold tracking-[0.25em] text-slate-900 dark:text-white">
                      OTP: {previewOtp}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  6-Digit Mobile OTP
                </label>
                <input
                  required
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="• • • • • •"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-center text-lg tracking-[0.35em] font-mono-num text-slate-900 dark:text-white"
                />
              </div>

              {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

              <button
                disabled={busy || otp.length !== 6}
                type="submit"
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Verify OTP &amp; Unlock
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => { setStep('credentials'); setError(''); setPreviewOtp(null); }}
                  className="text-slate-500 hover:text-violet-500"
                >
                  Change PIN / Mobile
                </button>
                <button
                  type="button"
                  onClick={() => requestOtp()}
                  className="text-violet-500 inline-flex items-center gap-1 hover:underline"
                >
                  <RefreshCw className="w-3 h-3" /> Resend OTP
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const suspendUser = async (id: string) => {
    await apiRequest(`/api/admin/users/${id}/suspend`, { method: 'POST' }, true);
    onNotify('User suspension status updated.');
    loadStatusAndData().catch(() => {});
  };

  const resolveReport = async (id: string) => {
    await apiRequest(`/api/admin/reports/${id}/resolve`, { method: 'POST', body: JSON.stringify({ status: 'resolved' }) }, true);
    onNotify('Report resolved.');
    loadStatusAndData().catch(() => {});
  };

  const deleteContent = async (type: 'video' | 'reel', id: string) => {
    await apiRequest(`/api/admin/content/${type}/${id}`, { method: 'DELETE' }, true);
    onNotify('Content removed.');
    loadStatusAndData().catch(() => {});
  };

  const toggleSetting = async (key: keyof AdminOverview['settings'], val: boolean) => {
    await apiRequest('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ [key]: val }) }, true);
    loadStatusAndData().catch(() => {});
  };

  return (
    <div className="space-y-6 vyro-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Admin Console</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Moderation, reports, storage, and server runtime ({overview.server.nodeVersion})
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onBackToSettings && (
            <button
              onClick={onBackToSettings}
              className="px-4 py-2 rounded-xl vyro-glass text-xs font-medium text-slate-800 dark:text-white"
            >
              Settings
            </button>
          )}
          <button
            onClick={handleLockConsole}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 text-rose-500 text-xs font-semibold transition-colors"
          >
            <Lock className="w-3.5 h-3.5" /> Lock &amp; Sign Out
          </button>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl p-4 vyro-glass">
          <p className="text-xs text-slate-500 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Users</p>
          <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.metrics.users}</p>
        </div>
        <div className="rounded-2xl p-4 vyro-glass">
          <p className="text-xs text-slate-500 flex items-center gap-1.5"><Flag className="w-3.5 h-3.5" /> Open Reports</p>
          <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.metrics.openReports}</p>
        </div>
        <div className="rounded-2xl p-4 vyro-glass">
          <p className="text-xs text-slate-500 flex items-center gap-1.5"><HardDrive className="w-3.5 h-3.5" /> Uploads Storage</p>
          <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.storage.uploadsMb} MB</p>
        </div>
        <div className="rounded-2xl p-4 vyro-glass">
          <p className="text-xs text-slate-500 flex items-center gap-1.5"><Server className="w-3.5 h-3.5" /> Server Memory</p>
          <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.server.memoryMb} MB</p>
        </div>
      </div>

      {/* User Management & Settings */}
      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 rounded-3xl p-5 vyro-glass space-y-3 overflow-x-auto">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">User Management</h2>
          <table className="w-full text-sm min-w-[460px]">
            <thead className="text-xs text-slate-500 border-b border-slate-200 dark:border-white/10">
              <tr>
                <th className="text-left py-2">User</th>
                <th className="text-right py-2">Followers</th>
                <th className="text-right py-2">Status</th>
                <th className="text-right py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
              {overview.users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 text-slate-900 dark:text-white">{u.displayName} <span className="text-xs text-slate-400">@{u.username}</span></td>
                  <td className="py-2.5 text-right font-mono-num text-slate-600 dark:text-slate-300">{u.followersCount}</td>
                  <td className="py-2.5 text-right text-xs">{u.suspended ? 'Suspended' : 'Active'}</td>
                  <td className="py-2.5 text-right">
                    <button onClick={() => suspendUser(u.id)} className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-white/10 text-xs">
                      {u.suspended ? 'Restore' : 'Suspend'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="lg:col-span-4 rounded-3xl p-5 vyro-glass space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Platform Settings</h2>
          {[
            { key: 'allowRegistrations' as const, label: 'Allow registrations' },
            { key: 'maintenanceMode' as const, label: 'Maintenance mode' },
            { key: 'indianPrivacyNoticeEnabled' as const, label: 'Indian privacy notice' },
          ].map((s) => (
            <label key={s.key} className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <span>{s.label}</span>
              <input
                type="checkbox"
                checked={overview.settings[s.key]}
                onChange={(e) => toggleSetting(s.key, e.target.checked)}
                className="accent-violet-600 w-4 h-4"
              />
            </label>
          ))}
        </section>
      </div>

      {/* Rotate Admin PIN & OTP Mobile */}
      <section className="rounded-3xl p-5 vyro-glass space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-violet-500" /> Admin PIN &amp; Mobile OTP Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current OTP mobile: {status?.maskedMobile || 'Not set'} · SMS Gateway:{' '}
              {status?.smsWebhookConfigured ? 'Webhook connected' : 'Preview mode (configure MU_SMS_WEBHOOK_URL for live SMS)'}
            </p>
          </div>
        </div>
        {!status?.envPinConfigured && (
          <form onSubmit={updateAdminSecurity} className="grid sm:grid-cols-3 gap-3 pt-1">
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={nextPin}
              onChange={(e) => setNextPin(e.target.value.replace(/\D/g, ''))}
              placeholder="New PIN (4–8 digits)"
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm font-mono-num text-slate-900 dark:text-white"
            />
            <input
              type="tel"
              value={nextMobile}
              onChange={(e) => setNextMobile(e.target.value)}
              placeholder="New OTP mobile number"
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm font-mono-num text-slate-900 dark:text-white"
            />
            <button
              disabled={busy}
              type="submit"
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold disabled:opacity-60"
            >
              Update Admin Access
            </button>
          </form>
        )}
        {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
        {updateMsg && <p className="text-xs text-emerald-500 font-medium">{updateMsg}</p>}
      </section>

      {/* Reports & Moderation */}
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="rounded-3xl p-5 vyro-glass space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Reports Queue</h2>
          {overview.reports.map((r) => (
            <div key={r.id} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/10 text-sm">
              <div>
                <p className="font-medium text-slate-900 dark:text-white">{r.reason}</p>
                <p className="text-xs text-slate-500">{r.targetType} · {r.status}</p>
              </div>
              {r.status === 'open' && (
                <button onClick={() => resolveReport(r.id)} className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" /> Resolve
                </button>
              )}
            </div>
          ))}
          {overview.reports.length === 0 && <p className="text-xs text-slate-500">No reports submitted.</p>}
        </section>

        <section className="rounded-3xl p-5 vyro-glass space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Content Moderation</h2>
          {overview.videos.slice(0, 5).map((v) => (
            <div key={v.id} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/10 text-sm">
              <span className="truncate pr-2 text-slate-900 dark:text-white">{v.title}</span>
              <button onClick={() => deleteContent('video', v.id)} className="text-rose-500 p-1.5" aria-label="Remove video">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
