import { useEffect, useRef, useState } from 'react';
import {
  Sun,
  Moon,
  Globe,
  Shield,
  Lock,
  LogOut,
  Trash2,
  CheckCircle2,
  Archive,
  MoreVertical,
  BarChart3,
  Film,
  Clapperboard,
  ListVideo,
  Radio,
  Settings,
  Share2,
  IndianRupee,
  Play,
  LogIn,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCount, formatDuration, t } from '../lib/i18n';
import type { AppTab, HighlightItem, PublicUser, ReelItem, StoryItem, UserSettings, VideoItem } from '../lib/types';
import { Avatar, VerifiedIcon, VyroImg } from './MediaElements';
import { SecurityCenterCard } from './SecurityCenterCard';

export function ProfileSettingsView({
  mode,
  currentUser,
  settings,
  emailVerified,
  videos = [],
  reels = [],
  onNeedAuth,
  onSettingsChange,
  onProfileUpdated,
  onLogout,
  onNotify,
  onNavigate,
  onOpenVideo,
  onRefresh,
  onOpenPrivacy,
}: {
  mode: 'profile' | 'settings';
  currentUser: PublicUser | null;
  settings: UserSettings;
  emailVerified: boolean;
  videos?: VideoItem[];
  reels?: ReelItem[];
  onNeedAuth: () => void;
  onSettingsChange: (next: UserSettings) => void;
  onProfileUpdated: (next: PublicUser) => void;
  onLogout: () => void;
  onNotify: (msg: string) => void;
  onNavigate: (tab: AppTab) => void;
  onOpenVideo?: (video: VideoItem) => void;
  onRefresh?: () => void;
  onOpenPrivacy?: () => void;
}) {
  const [displayName, setDisplayName] = useState(currentUser?.displayName || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [archive, setArchive] = useState<{ stories: StoryItem[]; highlights: HighlightItem[] }>({ stories: [], highlights: [] });
  const [hlTitle, setHlTitle] = useState('');
  const [screenTime, setScreenTime] = useState(settings.parentalControls.screenTimeLimitMinutes);
  const [restrictedMode, setRestrictedMode] = useState(settings.parentalControls.restrictedMode);
  const [pin, setPin] = useState('');

  // Creator Channel Controls & 3-Dot Menu
  const [menuOpen, setMenuOpen] = useState(false);
  const [channelTab, setChannelTab] = useState<'videos' | 'reels' | 'highlights' | 'membership'>('videos');
  const [monetized, setMonetized] = useState(Boolean(currentUser?.monetizationEnabled));
  const [priceInr, setPriceInr] = useState(currentUser?.membershipPriceInr || 99);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDisplayName(currentUser?.displayName || '');
    setBio(currentUser?.bio || '');
    setMonetized(Boolean(currentUser?.monetizationEnabled));
    setPriceInr(currentUser?.membershipPriceInr || 99);
    if (currentUser && mode === 'profile') {
      apiRequest<{ stories: StoryItem[]; highlights: HighlightItem[] }>('/api/stories/archive')
        .then(setArchive)
        .catch(() => {});
    }
  }, [currentUser, mode]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const updateSetting = async (patch: Partial<UserSettings>) => {
    const next = { ...settings, ...patch };
    onSettingsChange(next);
    if (currentUser) {
      await apiRequest('/api/profile/settings', { method: 'PATCH', body: JSON.stringify(patch) }).catch(() => {});
    }
  };

  const saveChannelMonetization = async () => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ user: PublicUser }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ monetizationEnabled: monetized, membershipPriceInr: Number(priceInr) }),
    });
    onProfileUpdated(res.user);
    onNotify('Creator channel settings saved.');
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
      <div className="max-w-3xl mx-auto space-y-6 vyro-enter">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">{t(settings.language, 'settings')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(settings.language, 'privacyNote')}{' '}
            {onOpenPrivacy && (
              <button onClick={onOpenPrivacy} className="text-violet-500 underline underline-offset-2 font-medium">
                Read Privacy Policy
              </button>
            )}
          </p>
        </div>

        {/* Built-in Account Login / Logout Panel inside Settings */}
        {!currentUser && (
          <section className="rounded-3xl p-5 vyro-glass flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <LogIn className="w-4 h-4 text-violet-500" /> Account Access
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sign in or create your M&amp;U account to sync settings, security, and creator tools.
              </p>
            </div>
            <button
              onClick={onNeedAuth}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 text-white text-xs font-semibold shrink-0"
            >
              Sign In / Register
            </button>
          </section>
        )}

        {/* Inbuilt Video Creator Channel System inside Settings */}
        <section className="rounded-3xl p-6 vyro-glass space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Film className="w-4 h-4 text-violet-500" /> Video Creator Channel
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Manage uploads, channel studio analytics, memberships, and live streaming.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {[
              { id: 'studio' as const, label: 'Creator Studio', icon: BarChart3 },
              { id: 'create' as const, label: 'Upload Video', icon: Film },
              { id: 'library' as const, label: 'Library & Clips', icon: ListVideo },
              { id: 'live' as const, label: 'Live Stream', icon: Radio },
              { id: 'profile' as const, label: 'My Channel', icon: Clapperboard },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => onNavigate(id)}
                className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-100/80 dark:bg-white/[0.06] hover:bg-violet-600 hover:text-white text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          {currentUser && (
            <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-3">
              <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <span>Enable channel monetization & memberships</span>
                <input
                  type="checkbox"
                  checked={monetized}
                  onChange={(e) => setMonetized(e.target.checked)}
                  className="accent-violet-600 w-4 h-4"
                />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                  <IndianRupee className="w-4 h-4 text-emerald-500" />
                  <input
                    type="number"
                    min={29}
                    max={9999}
                    value={priceInr}
                    onChange={(e) => setPriceInr(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <button
                  onClick={saveChannelMonetization}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
                >
                  Save Channel Plan
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Appearance & Language */}
        <section className="rounded-3xl p-6 vyro-glass space-y-4">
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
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
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${settings.language === 'en' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}
              >
                English
              </button>
              <button
                onClick={() => updateSetting({ language: 'hi' })}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${settings.language === 'hi' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}
              >
                हिन्दी
              </button>
            </div>
          </div>
        </section>

        {/* Playback & Privacy */}
        <section className="rounded-3xl p-6 vyro-glass space-y-3">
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
        <section className="rounded-3xl p-6 vyro-glass space-y-4">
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

        {/* High Security Center */}
        <SecurityCenterCard
          currentUser={currentUser}
          onNeedAuth={onNeedAuth}
          onNotify={onNotify}
        />

        {currentUser && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button onClick={onLogout} className="flex items-center gap-2 px-5 py-2.5 rounded-xl vyro-glass text-sm font-medium text-slate-900 dark:text-white">
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
            <button onClick={deleteAccount} className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600/15 text-rose-500 text-sm font-medium">
              <Trash2 className="w-4 h-4" /> Delete Account
            </button>
          </div>
        )}

        {/* Discreet Hidden Admin Console Trigger inside Settings footer */}
        <div className="pt-4 mt-2 border-t border-slate-200/40 dark:border-white/[0.06] flex items-center justify-between text-[11px] text-slate-400/70 dark:text-slate-500/70">
          <span>M&amp;U · Me and You</span>
          <button
            onClick={() => onNavigate('admin')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-200/40 dark:hover:bg-white/[0.05] hover:text-violet-400 transition-colors"
            title="Restricted Console"
            aria-label="Open restricted admin access"
          >
            <Lock className="w-3 h-3" />
            <span>System Access</span>
          </button>
        </div>
      </div>
    );
  }

  // Profile Mode
  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto rounded-3xl p-10 text-center vyro-glass space-y-4 vyro-enter relative">
        <div ref={menuRef} className="absolute top-4 right-4">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="w-10 h-10 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-white"
            aria-label="Channel options menu"
          >
            <MoreVertical className="w-5 h-5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-12 w-56 rounded-2xl vyro-glass-elevated p-2 z-30 text-left space-y-1 vyro-enter">
              <button onClick={() => { setMenuOpen(false); onNavigate('studio'); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15">
                <BarChart3 className="w-4 h-4 text-violet-500" /> Creator Channel Studio
              </button>
              <button onClick={() => { setMenuOpen(false); onNavigate('library'); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15">
                <ListVideo className="w-4 h-4 text-cyan-500" /> Watch Library
              </button>
              <button onClick={() => { setMenuOpen(false); onNavigate('settings'); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15">
                <Settings className="w-4 h-4 text-slate-500" /> Settings
              </button>
              <button onClick={() => { setMenuOpen(false); onNeedAuth(); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-violet-600 dark:text-cyan-400 hover:bg-violet-600/15">
                <LogIn className="w-4 h-4" /> Sign In / Register
              </button>
            </div>
          )}
        </div>
        <Avatar user={{ displayName: 'V', avatarUrl: '', accentColor: '#7C3AED', isVerified: false }} size="xl" />
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Your M&amp;U Channel</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Sign in to launch your video creator channel, upload videos & reels, track studio analytics, and manage highlights.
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

  const myVideos = videos.filter((v) => v.authorId === currentUser.id);
  const myReels = reels.filter((r) => r.authorId === currentUser.id);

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

  const deleteMyVideo = async (videoId: string) => {
    await apiRequest(`/api/videos/${videoId}`, { method: 'DELETE' });
    onNotify('Video removed from channel.');
    onRefresh?.();
  };

  const shareChannel = () => {
    const url = `${window.location.origin}/?channel=${currentUser.username}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    onNotify('Channel link copied');
    setMenuOpen(false);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 vyro-enter">
      {/* Profile & Channel Header Card with 3-Dot Menu */}
      <div className="relative rounded-3xl p-6 vyro-glass space-y-5">
        <div ref={menuRef} className="absolute top-4 right-4 z-20">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="w-10 h-10 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-white transition-colors"
            aria-label="Open creator channel options"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-12 w-60 rounded-2xl vyro-glass-elevated p-2 z-30 space-y-1 vyro-enter">
              <p className="px-3 pt-1.5 pb-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Creator Channel & Menu
              </p>
              <button
                onClick={() => { setMenuOpen(false); onNavigate('studio'); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
              >
                <BarChart3 className="w-4 h-4 text-violet-500" /> Creator Studio & Analytics
              </button>
              <button
                onClick={() => { setMenuOpen(false); onNavigate('create'); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
              >
                <Film className="w-4 h-4 text-cyan-500" /> Upload Video / Reel
              </button>
              <button
                onClick={() => { setMenuOpen(false); setChannelTab('membership'); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
              >
                <IndianRupee className="w-4 h-4 text-emerald-500" /> Memberships & Monetization
              </button>
              <button
                onClick={() => { setMenuOpen(false); onNavigate('live'); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
              >
                <Radio className="w-4 h-4 text-pink-500" /> Go Live
              </button>
              <button
                onClick={() => { setMenuOpen(false); onNavigate('library'); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
              >
                <ListVideo className="w-4 h-4 text-indigo-500" /> Library & Watch Later
              </button>
              <button
                onClick={shareChannel}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
              >
                <Share2 className="w-4 h-4 text-slate-500" /> Share Channel Link
              </button>
              <div className="my-1 border-t border-slate-200 dark:border-white/10" />
              <button
                onClick={() => { setMenuOpen(false); onNavigate('settings'); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
              >
                <Settings className="w-4 h-4 text-slate-400" /> Settings & Security
              </button>
              {onOpenPrivacy && (
                <button
                  onClick={() => { setMenuOpen(false); onOpenPrivacy(); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
                >
                  <Shield className="w-4 h-4 text-emerald-500" /> Privacy Policy (M&amp;U)
                </button>
              )}
              <button
                onClick={() => { setMenuOpen(false); onLogout(); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-500 hover:bg-rose-500/10 transition-colors"
              >
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-5 pr-10">
          <Avatar user={currentUser} size="xl" storyRing />
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              {currentUser.displayName}
              {currentUser.isVerified && <VerifiedIcon className="w-5 h-5" />}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">@{currentUser.username} · Creator Channel</p>
            <p className="text-sm text-slate-700 dark:text-slate-300 mt-2">{currentUser.bio}</p>
            <div className="flex flex-wrap items-center gap-5 mt-3 text-sm font-mono-num text-slate-600 dark:text-slate-300">
              <span><strong>{formatCount(currentUser.followersCount)}</strong> followers</span>
              <span><strong>{formatCount(currentUser.followingCount)}</strong> following</span>
              <span><strong>{myVideos.length}</strong> videos</span>
              <span><strong>{myReels.length}</strong> reels</span>
            </div>
          </div>
          {!emailVerified ? (
            <button onClick={verifyEmail} className="px-4 py-2 rounded-xl bg-cyan-600 text-white text-xs font-semibold shrink-0">
              Verify Email
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-500 font-medium shrink-0">
              <CheckCircle2 className="w-4 h-4" /> Verified
            </span>
          )}
        </div>

        <form onSubmit={saveProfile} className="grid sm:grid-cols-2 gap-3 pt-4 border-t border-slate-200/70 dark:border-white/10">
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Channel / display name"
            className="px-3.5 py-2.5 rounded-xl bg-slate-100/80 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
          />
          <input
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Channel bio"
            className="px-3.5 py-2.5 rounded-xl bg-slate-100/80 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
          />
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-semibold transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onNavigate('studio')}
                className="px-4 py-2 rounded-xl bg-slate-200/70 dark:bg-white/10 text-slate-800 dark:text-white text-xs font-semibold"
              >
                Open Studio
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">
                Save Channel
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Inbuilt Creator Channel Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl vyro-glass w-fit overflow-x-auto no-scrollbar">
        {[
          { id: 'videos' as const, label: `Videos (${myVideos.length})` },
          { id: 'reels' as const, label: `Reels (${myReels.length})` },
          { id: 'highlights' as const, label: 'Highlights' },
          { id: 'membership' as const, label: 'Channel Plan' },
        ].map((tabItem) => (
          <button
            key={tabItem.id}
            onClick={() => setChannelTab(tabItem.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              channelTab === tabItem.id ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {channelTab === 'videos' && (
        <section className="space-y-4">
          {myVideos.length === 0 ? (
            <div className="rounded-3xl p-8 text-center vyro-glass space-y-3">
              <Film className="w-8 h-8 mx-auto text-violet-500 opacity-75" />
              <p className="text-sm text-slate-600 dark:text-slate-300">No videos uploaded to your channel yet.</p>
              <button onClick={() => onNavigate('create')} className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                Upload First Video
              </button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {myVideos.map((v) => (
                <article key={v.id} className="rounded-2xl overflow-hidden vyro-glass vyro-glass-hover">
                  <button onClick={() => onOpenVideo?.(v)} className="relative block w-full aspect-video bg-slate-900">
                    <VyroImg src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono-num">
                      {formatDuration(v.durationSec)}
                    </span>
                    <span className="absolute inset-0 flex items-center justify-center opacity-0 hover:opacity-100 bg-black/30 transition-opacity text-white">
                      <Play className="w-7 h-7 fill-white" />
                    </span>
                  </button>
                  <div className="p-3 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white line-clamp-1">{v.title}</p>
                      <p className="text-xs text-slate-500 font-mono-num">{formatCount(v.views)} views</p>
                    </div>
                    <button onClick={() => deleteMyVideo(v.id)} className="text-rose-500 p-1" aria-label="Delete video">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {channelTab === 'reels' && (
        <section className="space-y-4">
          {myReels.length === 0 ? (
            <div className="rounded-3xl p-8 text-center vyro-glass space-y-3">
              <Clapperboard className="w-8 h-8 mx-auto text-pink-500 opacity-75" />
              <p className="text-sm text-slate-600 dark:text-slate-300">No reels posted on your channel yet.</p>
              <button onClick={() => onNavigate('create')} className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                Create Reel
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {myReels.map((r) => (
                <button
                  key={r.id}
                  onClick={() => onNavigate('reels')}
                  className="relative aspect-[9/14] rounded-2xl overflow-hidden bg-slate-900 border border-white/10 text-left"
                >
                  <VyroImg src={r.coverUrl} alt={r.caption} className="w-full h-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 text-white">
                    <p className="text-xs line-clamp-1">{r.caption}</p>
                    <p className="text-[10px] opacity-75 font-mono-num">{r.status} · {r.likes.length} likes</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {channelTab === 'highlights' && (
        <section className="rounded-3xl p-6 vyro-glass space-y-4">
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
      )}

      {channelTab === 'membership' && (
        <section className="rounded-3xl p-6 vyro-glass space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <IndianRupee className="w-4 h-4 text-emerald-500" /> Channel Memberships & Monetization
          </h2>
          <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <span>Enable paid channel memberships</span>
            <input
              type="checkbox"
              checked={monetized}
              onChange={(e) => setMonetized(e.target.checked)}
              className="accent-violet-600 w-4 h-4"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="number"
              min={29}
              max={9999}
              value={priceInr}
              onChange={(e) => setPriceInr(Number(e.target.value))}
              className="w-40 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm font-mono-num text-slate-900 dark:text-white"
            />
            <span className="text-xs text-slate-500">INR / month supporter tier</span>
            <button onClick={saveChannelMonetization} className="ml-auto px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
              Save Plan
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
