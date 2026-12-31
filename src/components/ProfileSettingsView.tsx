import { useEffect, useRef, useState } from 'react';
import {
  Shield,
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
import { formatCount, formatDuration } from '../lib/i18n';
import type { AppTab, HighlightItem, PublicUser, ReelItem, StoryItem, UserSettings, VideoItem } from '../lib/types';
import { Avatar, VerifiedIcon, MuImg } from './MediaElements';
import { SettingsActivityHub } from './SettingsActivityHub';
import { FollowListModal } from './FollowListModal';

export function ProfileSettingsView({
  mode,
  currentUser,
  users = [],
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
  users?: PublicUser[];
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

  // Creator Channel Controls & 3-Dot Menu
  const [menuOpen, setMenuOpen] = useState(false);
  const [channelTab, setChannelTab] = useState<'videos' | 'reels' | 'highlights' | 'membership'>('videos');
  const [monetized, setMonetized] = useState(Boolean(currentUser?.monetizationEnabled));
  const [priceInr, setPriceInr] = useState(currentUser?.membershipPriceInr || 99);
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following' | null>(null);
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
    return (
      <SettingsActivityHub
        currentUser={currentUser}
        users={users}
        videos={videos}
        reels={reels}
        settings={settings}
        emailVerified={emailVerified}
        onSettingsChange={onSettingsChange}
        onProfileUpdated={onProfileUpdated}
        onNavigate={onNavigate}
        onNeedAuth={onNeedAuth}
        onLogout={onLogout}
        onOpenPrivacy={onOpenPrivacy}
        onOpenVideo={onOpenVideo}
        onNotify={onNotify}
      />
    );
  }

  // Profile Mode
  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto rounded-3xl p-10 text-center mu-glass space-y-4 mu-enter relative">
        <div ref={menuRef} className="absolute top-4 right-4">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="w-10 h-10 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-white"
            aria-label="Channel options menu"
          >
            <MoreVertical className="w-5 h-5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-12 w-56 rounded-2xl mu-glass-elevated p-2 z-30 text-left space-y-1 mu-enter">
              <button onClick={() => { setMenuOpen(false); onNavigate('studio'); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15">
                <BarChart3 className="w-4 h-4 mu-accent-text" /> Creator Channel Studio
              </button>
              <button onClick={() => { setMenuOpen(false); onNavigate('library'); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15">
                <ListVideo className="w-4 h-4 text-cyan-500" /> Watch Library
              </button>
              <button onClick={() => { setMenuOpen(false); onNavigate('settings'); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15">
                <Settings className="w-4 h-4 text-slate-500" /> Settings
              </button>
              <button onClick={() => { setMenuOpen(false); onNeedAuth(); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium mu-accent-text hover:bg-violet-600/15">
                <LogIn className="w-4 h-4" /> Sign In / Register
              </button>
            </div>
          )}
        </div>
        <Avatar user={{ displayName: 'V', avatarUrl: '', accentColor: '#7C3AED', isVerified: false }} size="xl" />
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Your Me&amp;U Channel</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Sign in to launch your video creator channel, upload videos & reels, track studio analytics, and manage highlights.
        </p>
        <button
          onClick={onNeedAuth}
          className="px-6 py-3 rounded-xl mu-accent-gradient text-sm font-semibold"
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
    <div className="max-w-4xl mx-auto space-y-6 mu-enter">
      {/* Profile & Channel Header Card with 3-Dot Menu */}
      <div className="relative rounded-3xl p-6 mu-glass space-y-5">
        <div ref={menuRef} className="absolute top-4 right-4 z-20">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="w-10 h-10 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-700 dark:text-white transition-colors"
            aria-label="Open creator channel options"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-12 w-60 rounded-2xl mu-glass-elevated p-2 z-30 space-y-1 mu-enter">
              <p className="px-3 pt-1.5 pb-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Creator Channel & Menu
              </p>
              <button
                onClick={() => { setMenuOpen(false); onNavigate('studio'); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-white hover:bg-violet-600/15 transition-colors"
              >
                <BarChart3 className="w-4 h-4 mu-accent-text" /> Creator Studio & Analytics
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
                  <Shield className="w-4 h-4 text-emerald-500" /> Privacy Policy (Me&amp;U)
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
            <div className="flex flex-wrap items-center gap-4 mt-3 text-sm font-mono-num text-slate-600 dark:text-slate-300">
              <button
                type="button"
                onClick={() => setFollowModalTab('followers')}
                className="px-2 py-1 -ml-2 rounded-lg hover:bg-violet-500/15 hover:text-violet-600 dark:hover:text-cyan-300 transition-colors"
              >
                <strong>{formatCount(currentUser.followersCount)}</strong> followers
              </button>
              <button
                type="button"
                onClick={() => setFollowModalTab('following')}
                className="px-2 py-1 rounded-lg hover:bg-violet-500/15 hover:text-violet-600 dark:hover:text-cyan-300 transition-colors"
              >
                <strong>{formatCount(currentUser.followingCount)}</strong> following
              </button>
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
              <button type="submit" className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
                Save Channel
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Inbuilt Creator Channel Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl mu-glass w-fit overflow-x-auto no-scrollbar">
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
              channelTab === tabItem.id ? 'mu-accent-bg' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {channelTab === 'videos' && (
        <section className="space-y-4">
          {myVideos.length === 0 ? (
            <div className="rounded-3xl p-8 text-center mu-glass space-y-3">
              <Film className="w-8 h-8 mx-auto mu-accent-text opacity-75" />
              <p className="text-sm text-slate-600 dark:text-slate-300">No videos uploaded to your channel yet.</p>
              <button onClick={() => onNavigate('create')} className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
                Upload First Video
              </button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {myVideos.map((v) => (
                <article key={v.id} className="rounded-2xl overflow-hidden mu-glass mu-glass-hover">
                  <button onClick={() => onOpenVideo?.(v)} className="relative block w-full aspect-video bg-slate-900">
                    <MuImg src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />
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
            <div className="rounded-3xl p-8 text-center mu-glass space-y-3">
              <Clapperboard className="w-8 h-8 mx-auto text-pink-500 opacity-75" />
              <p className="text-sm text-slate-600 dark:text-slate-300">No reels posted on your channel yet.</p>
              <button onClick={() => onNavigate('create')} className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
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
                  <MuImg src={r.coverUrl} alt={r.caption} className="w-full h-full object-cover" />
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
        <section className="rounded-3xl p-6 mu-glass space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Archive className="w-4 h-4 mu-accent-text" /> Story Archive & Highlights
          </h2>
          <form onSubmit={createHighlight} className="flex gap-2">
            <input
              value={hlTitle}
              onChange={(e) => setHlTitle(e.target.value)}
              placeholder="New highlight title..."
              className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
            />
            <button type="submit" className="px-4 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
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
        <section className="rounded-3xl p-6 mu-glass space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <IndianRupee className="w-4 h-4 text-emerald-500" /> Channel Memberships & Monetization
          </h2>
          <label className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <span>Enable paid channel memberships</span>
            <input
              type="checkbox"
              checked={monetized}
              onChange={(e) => setMonetized(e.target.checked)}
              className="accent-[var(--mu-accent)] w-4 h-4"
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
            <button onClick={saveChannelMonetization} className="ml-auto px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
              Save Plan
            </button>
          </div>
        </section>
      )}
      {followModalTab && (
        <FollowListModal
          targetUser={currentUser}
          initialTab={followModalTab}
          currentUser={currentUser}
          onClose={() => setFollowModalTab(null)}
          onNeedAuth={onNeedAuth}
          onNotify={onNotify}
          onChanged={() => {
            onRefresh?.();
            apiRequest<{ user: PublicUser }>('/api/auth/me')
              .then((res) => { if (res.user) onProfileUpdated(res.user); })
              .catch(() => {});
          }}
        />
      )}
    </div>
  );
}
