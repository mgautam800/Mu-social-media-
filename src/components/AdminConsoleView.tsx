import { useEffect, useState } from 'react';
import { ShieldAlert, Server, HardDrive, Users, Flag, Trash2, Check } from 'lucide-react';
import { apiRequest, getAdminToken, setAdminToken } from '../lib/api';
import type { PublicUser, ReelItem, VideoItem } from '../lib/types';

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

export function AdminConsoleView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [status, setStatus] = useState<{ envConfigured: boolean; claimed: boolean; needsClaim: boolean } | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [overview, setOverview] = useState<AdminOverview | null>(null);

  const loadStatusAndData = async () => {
    const st = await apiRequest<typeof status>('/api/admin/status');
    setStatus(st);
    if (getAdminToken()) {
      try {
        const data = await apiRequest<AdminOverview>('/api/admin/overview', {}, true);
        setOverview(data);
      } catch {
        setAdminToken(null);
      }
    }
  };

  useEffect(() => {
    loadStatusAndData().catch(() => {});
  }, []);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const endpoint = status?.needsClaim ? '/api/admin/claim' : '/api/admin/login';
      const res = await apiRequest<{ token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      setAdminToken(res.token);
      setPassword('');
      onNotify(status?.needsClaim ? 'Admin password claimed and unlocked.' : 'Admin session active.');
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open admin console');
    }
  };

  if (!overview) {
    return (
      <div className="max-w-md mx-auto rounded-3xl p-8 bg-white/85 dark:bg-white/[0.045] backdrop-blur-xl border border-slate-200 dark:border-white/10 space-y-5">
        <div className="space-y-1">
          <ShieldAlert className="w-8 h-8 text-violet-500 mb-2" />
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            {status?.needsClaim ? 'Set Up Admin Password' : 'Admin Console Sign In'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {status?.needsClaim
              ? 'First-run setup: claim an admin password (8+ chars) to protect moderation and server settings. It locks once set.'
              : 'Enter the admin password to manage users, reports, content, and storage.'}
          </p>
        </div>

        <form onSubmit={handleAuth} className="space-y-3">
          <input
            required
            minLength={status?.needsClaim ? 8 : 1}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={status?.needsClaim ? 'Choose strong admin password' : 'Admin password'}
            className="w-full px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
          />
          {error && <p className="text-xs text-rose-500">{error}</p>}
          <button type="submit" className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold">
            {status?.needsClaim ? 'Claim Admin Access' : 'Unlock Admin Panel'}
          </button>
        </form>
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
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Admin Console</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Moderation, reports, storage, and server runtime ({overview.server.nodeVersion})
          </p>
        </div>
        <button
          onClick={() => { setAdminToken(null); setOverview(null); }}
          className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-xs font-medium text-slate-900 dark:text-white"
        >
          Lock Panel
        </button>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl p-4 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10">
          <p className="text-xs text-slate-500 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Users</p>
          <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.metrics.users}</p>
        </div>
        <div className="rounded-2xl p-4 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10">
          <p className="text-xs text-slate-500 flex items-center gap-1.5"><Flag className="w-3.5 h-3.5" /> Open Reports</p>
          <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.metrics.openReports}</p>
        </div>
        <div className="rounded-2xl p-4 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10">
          <p className="text-xs text-slate-500 flex items-center gap-1.5"><HardDrive className="w-3.5 h-3.5" /> Uploads Storage</p>
          <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.storage.uploadsMb} MB</p>
        </div>
        <div className="rounded-2xl p-4 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10">
          <p className="text-xs text-slate-500 flex items-center gap-1.5"><Server className="w-3.5 h-3.5" /> Server Memory</p>
          <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.server.memoryMb} MB</p>
        </div>
      </div>

      {/* User Management & Settings */}
      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 rounded-3xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-3 overflow-x-auto">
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

        <section className="lg:col-span-4 rounded-3xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-3">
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

      {/* Reports & Moderation */}
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="rounded-3xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-3">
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

        <section className="rounded-3xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-3">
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
