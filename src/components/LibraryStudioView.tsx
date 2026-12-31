import { useEffect, useState } from 'react';
import { Clock, Bookmark, ListVideo, Scissors, Trash2, BarChart3, ShieldCheck, IndianRupee, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCount, formatDuration } from '../lib/i18n';
import type { ClipItem, PlaylistItem, PublicUser, VideoItem } from '../lib/types';
import { MuImg } from './MediaElements';

export function LibraryStudioView({
  mode,
  currentUser,
  onNeedAuth,
  onOpenVideo,
  onNotify,
}: {
  mode: 'library' | 'studio';
  currentUser: PublicUser | null;
  onNeedAuth: () => void;
  onOpenVideo: (video: VideoItem) => void;
  onNotify: (msg: string) => void;
}) {
  const [library, setLibrary] = useState<{
    watchHistory: { videoId: string; watchedAt: string; video: VideoItem }[];
    watchLater: VideoItem[];
    savedVideos: VideoItem[];
    playlists: PlaylistItem[];
    clips: ClipItem[];
  } | null>(null);

  const [studio, setStudio] = useState<{
    totals: {
      followers: number;
      videoViews: number;
      reelViews: number;
      totalViews: number;
      totalLikes: number;
      activeMembers: number;
      membershipRevenueInr: number;
      uploadsCount: number;
    };
    myVideos: VideoItem[];
    copyrightItems: { id: string; title: string; status: string }[];
  } | null>(null);

  const [plTitle, setPlTitle] = useState('');
  const [priceInr, setPriceInr] = useState(currentUser?.membershipPriceInr || 99);
  const [monetized, setMonetized] = useState(Boolean(currentUser?.monetizationEnabled));

  const loadLibrary = () =>
    apiRequest<typeof library>('/api/library')
      .then((res) => setLibrary(res))
      .catch(() => {});

  const loadStudio = () =>
    apiRequest<typeof studio>('/api/studio/analytics')
      .then((res) => setStudio(res))
      .catch(() => {});

  useEffect(() => {
    if (!currentUser) return;
    if (mode === 'library') loadLibrary();
    else loadStudio();
  }, [mode, currentUser]);

  if (!currentUser) {
    return (
      <div className="rounded-3xl p-10 text-center bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
        {mode === 'library' ? <ListVideo className="w-10 h-10 mx-auto mu-accent-text" /> : <BarChart3 className="w-10 h-10 mx-auto text-cyan-500" />}
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
          {mode === 'library' ? 'Your Library & Watch History' : 'Me&U Creator Studio'}
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {mode === 'library'
            ? 'Sign in to access Watch History, Watch Later, Playlists, Clips, and Saved content.'
            : 'Sign in to inspect real channel analytics, copyright status, and membership monetization.'}
        </p>
        <button
          onClick={onNeedAuth}
          className="px-6 py-3 rounded-xl mu-accent-gradient text-sm font-semibold"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  if (mode === 'library') {
    const createPlaylist = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!plTitle.trim()) return;
      await apiRequest('/api/playlists', {
        method: 'POST',
        body: JSON.stringify({ title: plTitle.trim() }),
      });
      setPlTitle('');
      onNotify('Playlist created');
      loadLibrary();
    };

    const clearHistory = async () => {
      await apiRequest('/api/history', { method: 'DELETE' });
      onNotify('Watch history cleared');
      loadLibrary();
    };

    return (
      <div className="space-y-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Library</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">History, Watch Later, Playlists, Clips & Saved items</p>
          </div>
          <button
            onClick={clearHistory}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-xs font-medium text-slate-800 dark:text-white"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear History
          </button>
        </div>

        {/* Watch History */}
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="w-4 h-4 mu-accent-text" /> Watch History ({library?.watchHistory.length || 0})
          </h2>
          {library && library.watchHistory.length > 0 ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {library.watchHistory.map((h) => (
                <button
                  key={h.videoId}
                  onClick={() => onOpenVideo(h.video)}
                  className="text-left rounded-2xl overflow-hidden bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 hover:border-violet-500/40 transition-colors"
                >
                  <div className="aspect-video relative">
                    <MuImg src={h.video.thumbnailUrl} alt={h.video.title} className="w-full h-full object-cover" />
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white text-[11px] font-mono-num">
                      {formatDuration(h.video.durationSec)}
                    </span>
                  </div>
                  <div className="p-3">
                    <p className="text-sm font-medium text-slate-900 dark:text-white line-clamp-1">{h.video.title}</p>
                    <p className="text-xs text-slate-500 mt-1">{formatCount(h.video.views)} views</p>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">Videos you watch appear here automatically.</p>
          )}
        </section>

        {/* Watch Later & Saved */}
        <div className="grid lg:grid-cols-2 gap-6">
          <section className="rounded-3xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-500" /> Watch Later ({library?.watchLater.length || 0})
            </h2>
            {library?.watchLater.map((v) => (
              <button
                key={v.id}
                onClick={() => onOpenVideo(v)}
                className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/5 text-left"
              >
                <MuImg src={v.thumbnailUrl} alt={v.title} className="w-20 h-12 rounded-lg object-cover shrink-0" />
                <p className="text-sm font-medium text-slate-900 dark:text-white line-clamp-1">{v.title}</p>
              </button>
            ))}
            {library?.watchLater.length === 0 && <p className="text-xs text-slate-500">Nothing queued yet.</p>}
          </section>

          <section className="rounded-3xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-pink-500" /> Saved Videos ({library?.savedVideos.length || 0})
            </h2>
            {library?.savedVideos.map((v) => (
              <button
                key={v.id}
                onClick={() => onOpenVideo(v)}
                className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/5 text-left"
              >
                <MuImg src={v.thumbnailUrl} alt={v.title} className="w-20 h-12 rounded-lg object-cover shrink-0" />
                <p className="text-sm font-medium text-slate-900 dark:text-white line-clamp-1">{v.title}</p>
              </button>
            ))}
            {library?.savedVideos.length === 0 && <p className="text-xs text-slate-500">Save videos to revisit them later.</p>}
          </section>
        </div>

        {/* Playlists & Clips */}
        <div className="grid lg:grid-cols-2 gap-6">
          <section className="rounded-3xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <ListVideo className="w-4 h-4 mu-accent-text" /> Playlists
            </h2>
            <form onSubmit={createPlaylist} className="flex gap-2">
              <input
                value={plTitle}
                onChange={(e) => setPlTitle(e.target.value)}
                placeholder="New playlist title..."
                className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
              />
              <button type="submit" className="px-4 py-2 rounded-xl mu-accent-bg text-xs font-medium flex items-center gap-1">
                <Plus className="w-4 h-4" /> Create
              </button>
            </form>
            <div className="space-y-2">
              {library?.playlists.map((pl) => (
                <div key={pl.id} className="flex items-center justify-between gap-2 py-2 border-b border-slate-200 dark:border-white/10 last:border-0 text-sm">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900 dark:text-white truncate block">{pl.title}</span>
                    <span className="text-xs font-mono-num text-slate-500">{pl.videoIds.length} videos</span>
                  </div>
                  {(pl.ownerId === currentUser.id || currentUser.role === 'admin') && (
                    <button
                      onClick={async () => {
                        await apiRequest(`/api/playlists/${pl.id}`, { method: 'DELETE' });
                        onNotify('Playlist deleted');
                        loadLibrary();
                      }}
                      className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-500"
                      aria-label={`Delete playlist ${pl.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-3xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Scissors className="w-4 h-4 text-cyan-500" /> Saved Clips ({library?.clips.length || 0})
            </h2>
            {library?.clips.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/10 last:border-0 text-sm">
                <span className="font-medium text-slate-900 dark:text-white">{c.title}</span>
                <span className="text-xs font-mono-num text-slate-500">{c.startSec}s–{c.endSec}s</span>
              </div>
            ))}
            {library?.clips.length === 0 && <p className="text-xs text-slate-500">Create highlight clips from any video player.</p>}
          </section>
        </div>
      </div>
    );
  }

  // Creator Studio Mode
  const saveMonetization = async () => {
    await apiRequest('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ monetizationEnabled: monetized, membershipPriceInr: Number(priceInr) }),
    });
    onNotify('Creator monetization settings updated.');
    loadStudio();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Creator Studio</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Analytics, copyright checks, channel memberships, and monetization
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Views', value: formatCount(studio?.totals.totalViews || 0) },
          { label: 'Followers', value: formatCount(studio?.totals.followers || 0) },
          { label: 'Total Likes', value: formatCount(studio?.totals.totalLikes || 0) },
          { label: 'Membership Revenue', value: `₹${studio?.totals.membershipRevenueInr || 0}` },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-2xl p-5 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10">
            <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{kpi.value}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Monetization & Memberships */}
        <section className="rounded-3xl p-6 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <IndianRupee className="w-4 h-4 text-emerald-500" /> Channel Memberships & Monetization
          </h2>
          <label className="flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
            <span>Enable channel monetization</span>
            <input
              type="checkbox"
              checked={monetized}
              onChange={(e) => setMonetized(e.target.checked)}
              className="accent-[var(--mu-accent)] w-4 h-4"
            />
          </label>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Monthly membership price (INR)</label>
            <input
              type="number"
              min={29}
              max={9999}
              value={priceInr}
              onChange={(e) => setPriceInr(Number(e.target.value))}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm font-mono-num text-slate-900 dark:text-white"
            />
          </div>
          <button
            onClick={saveMonetization}
            className="px-5 py-2.5 rounded-xl mu-accent-bg text-sm font-medium"
          >
            Save Studio Settings
          </button>
        </section>

        {/* Copyright Management */}
        <section className="rounded-3xl p-6 bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-cyan-500" /> Copyright & Content Checks
          </h2>
          {studio?.copyrightItems.length ? (
            <div className="divide-y divide-slate-200 dark:divide-white/10">
              {studio.copyrightItems.map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between text-sm">
                  <span className="truncate pr-3 text-slate-900 dark:text-white">{item.title}</span>
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium capitalize shrink-0">
                    {item.status.replace('_', ' ')}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Upload your first video to view copyright check results here.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
