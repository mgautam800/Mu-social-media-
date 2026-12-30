import { useEffect, useState } from 'react';
import { Sun, Moon, Globe, Shield, Lock, LogOut, Trash2, CheckCircle2, Archive } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCount, t } from '../lib/i18n';
import type { HighlightItem, PublicUser, StoryItem, UserSettings } from '../lib/types';
import { Avatar, VerifiedIcon } from './MediaElements';

export function ProfileSettingsView({
  mode,
  currentUser,
  settings,
  emailVerified,
  onNeedAuth,
  onSettingsChange,
  onProfileUpdated,
  onLogout,
  onNotify,
}: {
  mode: 'profile' | 'settings';
  currentUser: PublicUser | null;
  settings: UserSettings;
  emailVerified: boolean;
  onNeedAuth: () => void;
  onSettingsChange: (next: UserSettings) => void;
  onProfileUpdated: (next: PublicUser) => void;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}) {
  const [displayName, setDisplayName] = useState(currentUser?.displayName || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [archive, setArchive] = useState<{ stories: StoryItem[]; highlights: HighlightItem[] }>({ stories: [], highlights: [] });
  const [hlTitle, setHlTitle] = useState('');
  const [screenTime, setScreenTime] = useState(settings.parentalControls.screenTimeLimitMinutes);
  const [restrictedMode, setRestrictedMode] = useState(settings.parentalControls.restrictedMode);
  const [pin, setPin] = useState('');

  useEffect(() => {
    setDisplayName(currentUser?.displayName || '');
    setBio(currentUser?.bio || '');
    if (currentUser && mode === 'profile') {
      apiRequest<{ stories: StoryItem[]; highlights: HighlightItem[] }>('/api/stories/archive')
        .then(setArchive)
        .catch(() => {});
    }
  }, [currentUser, mode]);

  const updateSetting = async (patch: Partial<UserSettings>) => {
    const next = { ...settings, ...patch };
    onSettingsChange(next);
    if (currentUser) {
      await apiRequest('/api/profile/settings', { method: 'PATCH', body: JSON.stringify(patch) }).catch(() => {});
    }
  };

  if (mode === 'settings') {
    const saveParental = async () => {
      if (!currentUser) return onNeedAuth();
      await apiRequest('/api/parental', {
        method: 'PATCH',
        body: JSON.stringify({ restrictedMode, screenTimeLimitMinutes: screenTime, pin: pin || undefined }),
      });
      setPin('');
      onNotify('Parental controls saved.');
    };

    const deleteAccount = async () => {
      if (!currentUser) return;
      await apiRequest('/api/account', { method: 'DELETE' });
      onLogout();
      onNotify('Account deleted.');
    };

    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">{t(settings.language, 'settings')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t(settings.language, 'privacyNote')}</p>
        </div>

        {/* Appearance & Language */}
        <section className="rounded-3xl p-6 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Appearance & Language</h2>
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-700 dark:text-slate-300 flex items-center gap-2">
              {settings.theme === 'dark' ? <Moon className="w-4 h-4 text-violet-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
              Theme mode
            </span>
            <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5">
              {(['dark', 'light'] as const).map((th) => (
                <button
                  key={th}
                  onClick={() => updateSetting({ theme: th })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${
                    settings.theme === th ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {th}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-700 dark:text-slate-300 flex items-center gap-2">
              <Globe className="w-4 h-4 text-cyan-500" /> {t(settings.language, 'language')}
            </span>
            <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5">
              <button
                onClick={() => updateSetting({ language: 'en' })}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${settings.language === 'en' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}
              >
                English
              </button>
              <button
                onClick={() => updateSetting({ language: 'hi' })}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${settings.language === 'hi' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}
              >
                हिन्दी
              </button>
            </div>
          </div>
        </section>

        {/* Playback & Privacy */}
        <section className="rounded-3xl p-6 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-violet-500" /> Privacy & Playback
          </h2>
          {[
            { label: 'Private account', key: 'isPrivate' as const },
            { label: 'Data saver mode', key: 'dataSaver' as const },
            { label: 'Autoplay videos & reels', key: 'autoplay' as const },
            { label: 'Push & in-app notifications', key: 'notificationsEnabled' as const },
          ].map((row) => (
            <label key={row.key} className="flex items-center justify-between py-1.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <span>{row.label}</span>
              <input
                type="checkbox"
                checked={settings[row.key]}
                onChange={(e) => updateSetting({ [row.key]: e.target.checked })}
                className="accent-violet-600 w-4 h-4"
              />
            </label>
          ))}
        </section>

        {/* Parental Controls */}
        <section className="rounded-3xl p-6 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-cyan-500" /> Parental Controls & Safety
          </h2>
          <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <span>Restricted content filter</span>
            <input
              type="checkbox"
              checked={restrictedMode}
              onChange={(e) => setRestrictedMode(e.target.checked)}
              className="accent-cyan-600 w-4 h-4"
            />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Daily screen time limit (min)</label>
              <input
                type="number"
                min={15}
                max={480}
                value={screenTime}
                onChange={(e) => setScreenTime(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm font-mono-num text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Optional 4–6 digit PIN</label>
              <input
                type="password"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Leave blank to keep"
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>
          <button onClick={saveParental} className="px-5 py-2 rounded-xl bg-cyan-600 text-white text-xs font-semibold">
            Save Parental Controls
          </button>
        </section>

        {currentUser && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button onClick={onLogout} className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-200 dark:bg-white/10 text-sm font-medium text-slate-900 dark:text-white">
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
            <button onClick={deleteAccount} className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600/15 text-rose-500 text-sm font-medium">
              <Trash2 className="w-4 h-4" /> Delete Account
            </button>
          </div>
        )}
      </div>
    );
  }

  // Profile Mode
  if (!currentUser) {
    return (
      <div className="rounded-3xl p-10 text-center bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
        <Avatar user={{ displayName: 'V', avatarUrl: '', accentColor: '#7C3AED', isVerified: false }} size="xl" />
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Your VYRO Identity</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Create an account or sign in to customize your profile, highlights, saved content, and creator tools.
        </p>
        <button
          onClick={onNeedAuth}
          className="px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 text-white text-sm font-semibold"
        >
          Sign In / Create Account
        </button>
      </div>
    );
  }

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiRequest<{ user: PublicUser }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ displayName, bio }),
    });
    onProfileUpdated(res.user);
    onNotify('Profile updated.');
  };

  const verifyEmail = async () => {
    await apiRequest('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({}) });
    onNotify('Email marked as verified.');
  };

  const createHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hlTitle.trim()) return;
    await apiRequest('/api/highlights', {
      method: 'POST',
      body: JSON.stringify({ title: hlTitle.trim(), coverColor: '#7C3AED', storyIds: archive.stories.slice(0, 2).map((s) => s.id) }),
    });
    setHlTitle('');
    onNotify('Highlight created.');
    const refreshed = await apiRequest<{ stories: StoryItem[]; highlights: HighlightItem[] }>('/api/stories/archive');
    setArchive(refreshed);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="rounded-3xl p-6 bg-white/80 dark:bg-white/[0.045] backdrop-blur-xl border border-slate-200 dark:border-white/10 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <Avatar user={currentUser} size="xl" storyRing />
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              {currentUser.displayName}
              {currentUser.isVerified && <VerifiedIcon className="w-5 h-5" />}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">@{currentUser.username}</p>
            <p className="text-sm text-slate-700 dark:text-slate-300 mt-2">{currentUser.bio}</p>
            <div className="flex items-center gap-5 mt-3 text-sm font-mono-num text-slate-600 dark:text-slate-300">
              <span><strong>{formatCount(currentUser.followersCount)}</strong> followers</span>
              <span><strong>{formatCount(currentUser.followingCount)}</strong> following</span>
            </div>
          </div>
          {!emailVerified ? (
            <button onClick={verifyEmail} className="px-4 py-2 rounded-xl bg-cyan-600 text-white text-xs font-semibold shrink-0">
              Verify Email
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-500 font-medium shrink-0">
              <CheckCircle2 className="w-4 h-4" /> Verified Email
            </span>
          )}
        </div>

        <form onSubmit={saveProfile} className="grid sm:grid-cols-2 gap-3 pt-4 border-t border-slate-200 dark:border-white/10">
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Display name"
            className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
          />
          <input
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Short bio"
            className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
          />
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
              Save Profile
            </button>
          </div>
        </form>
      </div>

      {/* Story Highlights & Archive */}
      <section className="rounded-3xl p-6 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Archive className="w-4 h-4 text-violet-500" /> Story Archive & Highlights
        </h2>
        <form onSubmit={createHighlight} className="flex gap-2">
          <input
            value={hlTitle}
            onChange={(e) => setHlTitle(e.target.value)}
            placeholder="New highlight title..."
            className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
            Add Highlight
          </button>
        </form>
        <div className="flex flex-wrap gap-3">
          {archive.highlights.map((h) => (
            <div key={h.id} className="flex flex-col items-center gap-1.5">
              <div className="w-14 h-14 rounded-full border-2 border-violet-500/40" style={{ backgroundColor: h.coverColor }} />
              <span className="text-xs text-slate-600 dark:text-slate-300">{h.title}</span>
            </div>
          ))}
          {archive.highlights.length === 0 && (
            <p className="text-xs text-slate-500">Your saved stories and highlights appear here.</p>
          )}
        </div>
      </section>
    </div>
  );
}
