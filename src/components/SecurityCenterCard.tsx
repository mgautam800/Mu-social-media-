import { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, Laptop, LogOut } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { timeAgo } from '../lib/i18n';
import type { PublicUser } from '../lib/types';

interface SecurityStatus {
  hashing: string;
  bruteForceProtection: string;
  uploadSignatureVerification: string;
  emailVerified: boolean;
  privateAccount: boolean;
  parentalPinEnabled: boolean;
  blockedUsersCount: number;
  activeSessions: number;
  recentEvents: { id: string; action: string; detail: string; createdAt: string }[];
}

interface SessionItem {
  id: string;
  isCurrent: boolean;
  isAdminSession: boolean;
  createdAt: string;
  expiresAt: string;
}

function scorePassword(pw: string): { score: number; label: string; color: string } {
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/[0-9]/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { score, label: 'Weak', color: 'bg-rose-500' };
  if (score === 2) return { score, label: 'Fair', color: 'bg-amber-500' };
  if (score === 3) return { score, label: 'Strong', color: 'bg-cyan-500' };
  return { score, label: 'Very strong', color: 'bg-emerald-500' };
}

export function SecurityCenterCard({
  currentUser,
  onNeedAuth,
  onNotify,
}: {
  currentUser: PublicUser | null;
  onNeedAuth: () => void;
  onNotify: (msg: string) => void;
}) {
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSecurity = async () => {
    if (!currentUser) return;
    try {
      const [st, se] = await Promise.all([
        apiRequest<SecurityStatus>('/api/security/status'),
        apiRequest<{ sessions: SessionItem[] }>('/api/auth/sessions'),
      ]);
      setStatus(st);
      setSessions(se.sessions);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSecurity();
  }, [currentUser]);

  const strength = scorePassword(newPassword);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      onNotify(res.message);
      loadSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  const revokeOthers = async () => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ revoked: number }>('/api/auth/sessions/revoke-all', { method: 'POST' });
    onNotify(`Signed out ${res.revoked} other session(s).`);
    loadSecurity();
  };

  return (
    <section className="rounded-3xl p-6 vyro-glass space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" /> Security Center
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            scrypt password hashing · Brute-force lockout · Magic-byte upload verification · Active sessions
          </p>
        </div>
      </div>

      {/* Live protection summary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-white/[0.05]">
          <p className="text-slate-500 dark:text-slate-400">Password hash</p>
          <p className="font-semibold text-slate-900 dark:text-white mt-0.5">{status?.hashing || 'scrypt + salt'}</p>
        </div>
        <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-white/[0.05]">
          <p className="text-slate-500 dark:text-slate-400">Login shield</p>
          <p className="font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">5 tries / 10m lock</p>
        </div>
        <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-white/[0.05]">
          <p className="text-slate-500 dark:text-slate-400">Active sessions</p>
          <p className="font-mono-num font-semibold text-slate-900 dark:text-white mt-0.5">
            {currentUser ? status?.activeSessions ?? sessions.length : 'Sign in'}
          </p>
        </div>
      </div>

      {currentUser ? (
        <>
          {/* Change Password */}
          <form onSubmit={handleChangePassword} className="space-y-3 pt-3 border-t border-slate-200/70 dark:border-white/10">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-violet-500" /> Rotate password & sign out other devices
            </h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                required
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="px-3.5 py-2 rounded-xl bg-slate-100/80 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
              />
              <input
                required
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New strong password (8+ chars)"
                className="px-3.5 py-2 rounded-xl bg-slate-100/80 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
              />
            </div>

            {newPassword && (
              <div className="space-y-1">
                <div className="flex gap-1 h-1.5">
                  {[1, 2, 3, 4].map((lvl) => (
                    <div
                      key={lvl}
                      className={`flex-1 rounded-full ${lvl <= strength.score ? strength.color : 'bg-slate-200 dark:bg-white/10'}`}
                    />
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Strength: {strength.label}</p>
              </div>
            )}

            {error && <p className="text-xs text-rose-500">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={revokeOthers}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-200/80 dark:bg-white/10 text-xs font-medium text-slate-900 dark:text-white"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign out other devices
              </button>
              <button
                disabled={busy}
                type="submit"
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-60"
              >
                Update Password
              </button>
            </div>
          </form>

          {/* Active Sessions */}
          <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-white/10">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Laptop className="w-4 h-4 text-cyan-500" /> Active sessions
            </h3>
            <div className="divide-y divide-slate-200/60 dark:divide-white/5 text-xs">
              {sessions.map((s) => (
                <div key={s.id} className="py-2 flex items-center justify-between">
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    Session #{s.id} {s.isCurrent ? '· This device' : ''} {s.isAdminSession ? '· Admin' : ''}
                  </span>
                  <span className="text-slate-500">{timeAgo(s.createdAt)}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <button
          onClick={onNeedAuth}
          className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
        >
          Sign in to manage password & active sessions
        </button>
      )}
    </section>
  );
}
