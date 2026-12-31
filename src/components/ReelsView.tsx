import { useEffect, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Repeat2,
  Bookmark,
  Music2,
  ChevronUp,
  ChevronDown,
  Trash2,
  Send,
  X,
  Volume2,
  VolumeX,
  Play,
  RotateCcw,
  Disc3,
  Eye,
  EyeOff,
  Ban,
  ShieldAlert,
  Copy,
  Check,
  Pause,
  Share2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { resolveMediaUrl } from '../lib/storageService';
import { formatCount, timeAgo } from '../lib/i18n';
import type { CommentItem, ConversationItem, PublicUser, ReelItem } from '../lib/types';
import { Avatar, VerifiedIcon, MuImg } from './MediaElements';

const REEL_FILTER_CSS: Record<string, string> = {
  original: 'none',
  vibrant: 'saturate(1.4) contrast(1.08)',
  cinema: 'contrast(1.18) saturate(1.15) brightness(0.95)',
  bw: 'grayscale(1) contrast(1.15)',
  warm: 'sepia(0.28) saturate(1.25) brightness(1.04)',
  cool: 'hue-rotate(12deg) saturate(1.1) brightness(1.02)',
  vintage: 'sepia(0.45) contrast(0.92) brightness(1.05)',
};

export function ReelsView({
  reels,
  currentUser,
  onNeedAuth,
  onRefresh,
  onNotify,
  onRefreshUser,
  initialFilter = 'foryou',
  resetSignal = 0,
}: {
  reels: ReelItem[];
  currentUser: PublicUser | null;
  onNeedAuth: () => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
  onRefreshUser?: () => void;
  initialFilter?: 'foryou' | 'drafts';
  resetSignal?: number;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [showCommentsFor, setShowCommentsFor] = useState<string | null>(null);
  const [showShareFor, setShowShareFor] = useState<ReelItem | null>(null);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [convLoading, setConvLoading] = useState(false);
  const [sendingConvId, setSendingConvId] = useState<string | null>(null);
  const [sentConvIds, setSentConvIds] = useState<Record<string, boolean>>({});
  const [copiedReelId, setCopiedReelId] = useState<string | null>(null);
  const [repostCounts, setRepostCounts] = useState<Record<string, { count: number; active: boolean }>>({});
  const [shareCounts, setShareCounts] = useState<Record<string, number>>({});
  const [commentText, setCommentText] = useState('');
  const [filterMode, setFilterMode] = useState<'foryou' | 'following' | 'drafts'>(initialFilter);
  const [muted, setMuted] = useState(true);
  const [pausedId, setPausedId] = useState<string | null>(null);
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<Record<string, number>>({});
  const [playingTrackReelId, setPlayingTrackReelId] = useState<string | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);

  const toggleReelMusic = (reel: ReelItem) => {
    const url = reel.musicTrack?.previewUrl;
    if (!url) return;
    if (!musicAudioRef.current) musicAudioRef.current = new Audio();
    const audio = musicAudioRef.current;
    if (playingTrackReelId === reel.id) {
      audio.pause();
      setPlayingTrackReelId(null);
      return;
    }
    audio.pause();
    audio.src = url;
    audio.loop = true;
    audio.play().catch(() => setPlayingTrackReelId(null));
    setPlayingTrackReelId(reel.id);
  };

  useEffect(() => {
    return () => {
      if (musicAudioRef.current) {
        musicAudioRef.current.pause();
        musicAudioRef.current.src = '';
      }
    };
  }, []);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const lastTapRef = useRef<{ id: string; time: number }>({ id: '', time: 0 });
  const singleTapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (resetSignal > 0) {
      setFilterMode(initialFilter);
      setActiveIndex(0);
      setShowCommentsFor(null);
      setShowShareFor(null);
      scrollerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [resetSignal, initialFilter]);

  const visible = reels.filter((r) => {
    if (filterMode === 'drafts') return r.status === 'draft' && r.authorId === currentUser?.id;
    if (r.status !== 'published') return false;
    if (filterMode === 'following') return Boolean(r.author?.isFollowing);
    return true;
  });

  // Track active reel smoothly via IntersectionObserver and pause offscreen videos
  useEffect(() => {
    const container = scrollerRef.current;
    if (!container || visible.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const indexAttr = entry.target.getAttribute('data-reel-index');
          if (indexAttr === null) continue;
          const idx = Number(indexAttr);
          const vid = videoRefs.current[idx];
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            setActiveIndex(idx);
            setPausedId(null);
            if (vid) vid.play().catch(() => {});
          } else if (vid) {
            vid.pause();
          }
        }
      },
      { root: container, threshold: [0.25, 0.65, 0.9] }
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [visible.length, filterMode]);

  // Keyboard ArrowUp / ArrowDown navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIndex(Math.min(visible.length - 1, activeIndex + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIndex(Math.max(0, activeIndex - 1));
      } else if (e.key === 'm' || e.key === 'M') {
        setMuted((m) => !m);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, visible.length]);

  const scrollToIndex = (targetIdx: number) => {
    if (visible.length === 0) return;
    const bounded = Math.max(0, Math.min(visible.length - 1, targetIdx));
    setShowCommentsFor(null);
    setShowShareFor(null);
    setActiveIndex(bounded);
    const el = slideRefs.current[bounded];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const toggleLike = async (item: ReelItem) => {
    if (!currentUser) return onNeedAuth();
    await apiRequest(`/api/reels/${item.id}/like`, { method: 'POST' });
    onRefresh();
  };

  // Single tap pauses/plays video; double tap triggers Heart Burst like
  const handleTapMedia = (item: ReelItem, idx: number) => {
    const now = Date.now();
    if (lastTapRef.current.id === item.id && now - lastTapRef.current.time < 270) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      setHeartBurstId(item.id);
      window.setTimeout(() => setHeartBurstId((prev) => (prev === item.id ? null : prev)), 650);
      if (!item.isLiked) toggleLike(item).catch(() => {});
    } else {
      singleTapTimerRef.current = window.setTimeout(() => {
        const vid = videoRefs.current[idx];
        if (vid) {
          if (vid.paused) {
            vid.play().catch(() => {});
            setPausedId(null);
          } else {
            vid.pause();
            setPausedId(item.id);
          }
        }
      }, 240);
    }
    lastTapRef.current = { id: item.id, time: now };
  };

  const toggleSave = async (item: ReelItem) => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ isSaved: boolean }>(`/api/reels/${item.id}/save`, { method: 'POST' });
    onNotify(res.isSaved ? 'Reel saved' : 'Removed from saved');
    onRefresh();
  };

  const toggleRepost = async (item: ReelItem) => {
    if (!currentUser) return onNeedAuth();
    try {
      const res = await apiRequest<{ isReposted: boolean; repostsCount: number }>(
        `/api/reels/${item.id}/repost`,
        { method: 'POST' }
      );
      setRepostCounts((prev) => ({
        ...prev,
        [item.id]: { count: res.repostsCount, active: res.isReposted },
      }));
      onNotify(res.isReposted ? 'Reel reposted' : 'Repost removed');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not repost reel.');
    }
  };

  const recordShare = async (item: ReelItem) => {
    try {
      const res = await apiRequest<{ shares: number }>(`/api/reels/${item.id}/share`, {
        method: 'POST',
      });
      setShareCounts((prev) => ({ ...prev, [item.id]: res.shares }));
      onRefresh();
    } catch {
      // ignore count error when user already shared locally
    }
  };

  const openShareSheet = async (item: ReelItem) => {
    setShowCommentsFor(null);
    setShowShareFor(item);
    setSentConvIds({});
    if (!currentUser) return;
    setConvLoading(true);
    try {
      const list = await apiRequest<ConversationItem[]>('/api/conversations');
      setConversations(list);
    } catch {
      setConversations([]);
    } finally {
      setConvLoading(false);
    }
  };

  const copyReelLink = async (item: ReelItem) => {
    const url = `${window.location.origin}/?reel=${item.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedReelId(item.id);
      window.setTimeout(() => setCopiedReelId((prev) => (prev === item.id ? null : prev)), 2000);
      onNotify('Reel link copied');
      recordShare(item);
    } catch {
      onNotify('Could not copy link');
    }
  };

  const shareViaDevice = async (item: ReelItem) => {
    const url = `${window.location.origin}/?reel=${item.id}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Me&U Reel by ${item.author?.displayName || 'Creator'}`,
          text: item.caption,
          url,
        });
        recordShare(item);
      } catch {
        // user dismissed share sheet
      }
    } else {
      await copyReelLink(item);
    }
  };

  const sendReelToConversation = async (item: ReelItem, conv: ConversationItem) => {
    if (!currentUser) return onNeedAuth();
    setSendingConvId(conv.id);
    try {
      const url = `${window.location.origin}/?reel=${item.id}`;
      await apiRequest(`/api/conversations/${conv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'text',
          text: `Shared a reel by ${item.author?.displayName || 'Creator'}: "${item.caption.slice(0, 90)}" ${url}`,
        }),
      });
      setSentConvIds((prev) => ({ ...prev, [conv.id]: true }));
      onNotify(`Sent reel to ${conv.name}`);
      recordShare(item);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send reel.');
    } finally {
      setSendingConvId(null);
    }
  };

  const follow = async (item: ReelItem) => {
    if (!currentUser) return onNeedAuth();
    if (!item.author) return;
    await apiRequest(`/api/users/${item.author.id}/follow`, { method: 'POST' });
    onRefresh();
  };

  const publishDraft = async (item: ReelItem) => {
    await apiRequest(`/api/reels/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'published' }),
    });
    onNotify('Draft published to Reels feed');
    setFilterMode('foryou');
    setActiveIndex(0);
    onRefresh();
  };

  const deleteReel = async (item: ReelItem) => {
    const res = await apiRequest<{ unfrozen?: boolean }>(`/api/reels/${item.id}`, { method: 'DELETE' });
    onNotify(res.unfrozen ? 'Flagged reel deleted — your account is now unfrozen!' : 'Reel deleted');
    setActiveIndex(0);
    onRefresh();
    if (res.unfrozen) onRefreshUser?.();
  };

  const submitComment = async (e: React.FormEvent, item: ReelItem) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!commentText.trim()) return;
    try {
      await apiRequest(`/api/reels/${item.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text: commentText.trim() }),
      });
      setCommentText('');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not post comment.');
    }
  };

  const toggleHideReelComment = async (item: ReelItem, c: CommentItem) => {
    if (!currentUser) return onNeedAuth();
    try {
      const res = await apiRequest<{ hidden: boolean }>(
        `/api/reels/${item.id}/comments/${c.id}/hide`,
        { method: 'PATCH', body: JSON.stringify({ hidden: !c.hidden }) }
      );
      onNotify(res.hidden ? 'Comment hidden from viewers.' : 'Comment unhidden.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update comment.');
    }
  };

  const deleteReelComment = async (item: ReelItem, c: CommentItem) => {
    if (!currentUser) return onNeedAuth();
    try {
      await apiRequest(`/api/reels/${item.id}/comments/${c.id}`, { method: 'DELETE' });
      onNotify('Comment deleted.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete comment.');
    }
  };

  const blockReelCommenter = async (c: CommentItem) => {
    if (!currentUser) return onNeedAuth();
    try {
      const res = await apiRequest<{ blocked: boolean }>(`/api/users/${c.authorId}/block`, {
        method: 'POST',
      });
      onNotify(
        res.blocked
          ? `${c.author?.displayName || 'User'} blocked and removed from your followers.`
          : `${c.author?.displayName || 'User'} unblocked.`
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not block user.');
    }
  };

  return (
    <div className="flex flex-col lg:flex-row items-center justify-center gap-5 mu-enter -mx-4 sm:mx-0">
      {/* Full-Height Vertical Scroll Feed */}
      <div className="relative w-full sm:max-w-[420px] h-[calc(100dvh-8.25rem)] sm:h-[82vh] sm:min-h-[560px] sm:max-h-[820px] sm:rounded-3xl overflow-hidden bg-black shadow-2xl sm:border border-white/15">
        {/* Floating Translucent Top Switcher  */}
        <div className="absolute top-0 inset-x-0 z-30 pt-3 px-4 pb-6 bg-gradient-to-b from-black/70 via-black/25 to-transparent flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex items-center gap-3 pointer-events-auto">
            {[
              { id: 'following' as const, label: 'Following' },
              { id: 'foryou' as const, label: 'For You' },
              { id: 'drafts' as const, label: 'Drafts' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setFilterMode(item.id);
                  setActiveIndex(0);
                  scrollerRef.current?.scrollTo({ top: 0 });
                }}
                className={`text-sm font-semibold transition-all whitespace-nowrap ${
                  filterMode === item.id
                    ? 'text-white scale-105'
                    : 'text-white/60 hover:text-white/90'
                }`}
              >
                {item.label}
                {filterMode === item.id && (
                  <span className="block h-[2px] mt-0.5 rounded-full bg-gradient-to-r from-violet-400 to-cyan-300" />
                )}
              </button>
            ))}
          </div>

          <button
            onClick={() => setMuted((m) => !m)}
            className="pointer-events-auto w-9 h-9 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center border border-white/15"
            aria-label={muted ? 'Unmute reels' : 'Mute reels'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        {visible.length === 0 ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-white/75 px-8 text-center gap-3">
            <p className="text-sm font-medium">
              {filterMode === 'following'
                ? 'Follow creators to see their reels here.'
                : filterMode === 'drafts'
                  ? 'No saved drafts yet. Create one using (+).'
                  : 'No reels available.'}
            </p>
            {filterMode !== 'foryou' && (
              <button
                onClick={() => setFilterMode('foryou')}
                className="px-4 py-2 rounded-xl mu-accent-bg text-xs font-semibold"
              >
                Switch to For You
              </button>
            )}
          </div>
        ) : (
          <div
            ref={scrollerRef}
            className="w-full h-full overflow-y-auto snap-y snap-mandatory scroll-smooth no-scrollbar overscroll-y-contain"
            aria-label="Full-screen vertical reels scroller"
          >
            {visible.map((reel, idx) => (
              <div
                key={reel.id}
                data-reel-index={idx}
                ref={(el) => { slideRefs.current[idx] = el; }}
                onClick={() => handleTapMedia(reel, idx)}
                className="relative w-full h-full snap-start snap-always shrink-0 overflow-hidden bg-black select-none cursor-pointer"
              >
                {reel.mediaUrl ? (
                  <video
                    ref={(el) => {
                      videoRefs.current[idx] = el;
                      if (el) {
                        el.playbackRate = reel.playbackSpeed || 1;
                        if (typeof reel.originalAudioVolume === 'number') {
                          el.volume = Math.max(0, Math.min(1, reel.originalAudioVolume / 100));
                        }
                      }
                    }}
                    src={idx === activeIndex || Math.abs(idx - activeIndex) === 1 ? resolveMediaUrl(reel.mediaUrl) : undefined}
                    poster={resolveMediaUrl(reel.coverUrl)}
                    muted={muted || Boolean(reel.muteAudio)}
                    loop
                    playsInline
                    preload={idx === activeIndex ? 'auto' : 'none'}
                    onTimeUpdate={(e) => {
                      const v = e.currentTarget;
                      if (v.duration > 0) {
                        setProgressPct((prev) => ({
                          ...prev,
                          [reel.id]: Math.min(100, (v.currentTime / v.duration) * 100),
                        }));
                      }
                    }}
                    className="w-full h-full object-cover"
                    style={{ filter: REEL_FILTER_CSS[reel.filterPreset || 'original'] || 'none' }}
                  />
                ) : (
                  <MuImg
                    src={reel.coverUrl}
                    alt={reel.caption}
                    className="w-full h-full object-cover"
                  />
                )}

                {reel.overlayText && !reel.isAdultFlagged && (
                  <div
                    className="pointer-events-none absolute inset-x-6 top-[28%] z-10 text-center text-lg font-bold drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] break-words"
                    style={{ color: reel.overlayColor || '#FFFFFF' }}
                  >
                    {reel.overlayText}
                  </div>
                )}

                {reel.isAdultFlagged && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute inset-0 z-25 bg-black/75 backdrop-blur-2xl flex flex-col items-center justify-center p-6 text-center text-white gap-3"
                  >
                    <ShieldAlert className="w-10 h-10 text-rose-400" />
                    <p className="text-sm font-semibold">Flagged by Me&amp;U Safety</p>
                    <p className="text-xs text-white/75 max-w-xs">
                      {reel.moderationReason || 'This reel was blurred/blocked for sensitive or adult content.'}
                    </p>
                    {currentUser && (currentUser.id === reel.authorId || currentUser.role === 'admin') && (
                      <button
                        type="button"
                        onClick={() => deleteReel(reel)}
                        className="mt-1 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete to Unfreeze</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/88 via-transparent to-black/20" />

                {/* Pause indicator on tap */}
                {pausedId === reel.id && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
                    <span className="w-16 h-16 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center text-white">
                      <Play className="w-8 h-8 fill-white ml-1" />
                    </span>
                  </div>
                )}

                {/* Double-tap heart burst */}
                {heartBurstId === reel.id && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
                    <Heart className="w-24 h-24 text-pink-500 fill-pink-500 drop-shadow-2xl scale-110 transition-transform" />
                  </div>
                )}

                {/* Draft Banner */}
                {reel.status === 'draft' && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute top-14 left-4 right-4 z-20 flex items-center justify-between bg-black/70 backdrop-blur-md px-3 py-2 rounded-xl text-xs text-white border border-white/15"
                  >
                    <span>Draft · {reel.trimStartSec}s–{reel.trimEndSec}s</span>
                    <button
                      onClick={() => publishDraft(reel)}
                      className="px-3 py-1 rounded-lg bg-violet-600 font-semibold hover:bg-violet-500"
                    >
                      Publish
                    </button>
                  </div>
                )}

                {/* Right Action Rail (Like, Comment, Repost, Send/Share, Save) */}
                {(() => {
                  const repostInfo = repostCounts[reel.id];
                  const isReposted = repostInfo ? repostInfo.active : Boolean(reel.isReposted);
                  const repostsTotal = repostInfo ? repostInfo.count : (reel.reposts?.length || 0);
                  const sharesTotal = shareCounts[reel.id] ?? (reel.shares || 0);
                  return (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-3 bottom-6 z-20 flex flex-col items-center gap-4 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
                    >
                      <button
                        onClick={() => toggleLike(reel)}
                        className="flex flex-col items-center gap-1 transition-transform active:scale-90"
                        aria-label="Like reel"
                      >
                        <Heart
                          className={`w-7 h-7 stroke-[2] transition-colors ${
                            reel.isLiked ? 'text-rose-500 fill-rose-500' : 'text-white'
                          }`}
                        />
                        <span className="text-[11px] font-semibold leading-none font-mono-num">
                          {reel.hideLikeCount
                            ? 'Likes'
                            : reel.likes.length > 0
                              ? formatCount(reel.likes.length)
                              : 'Likes'}
                        </span>
                      </button>

                      <button
                        onClick={() => {
                          setShowShareFor(null);
                          setShowCommentsFor(reel.id);
                        }}
                        className="flex flex-col items-center gap-1 transition-transform active:scale-90"
                        aria-label="Open comments"
                      >
                        <MessageCircle className="w-7 h-7 stroke-[2] text-white" />
                        {reel.comments.length > 0 && (
                          <span className="text-[11px] font-semibold leading-none font-mono-num">
                            {formatCount(reel.comments.length)}
                          </span>
                        )}
                      </button>

                      {reel.allowRepost !== false && (
                        <button
                          onClick={() => toggleRepost(reel)}
                          className="flex flex-col items-center gap-1 transition-transform active:scale-90"
                          aria-label={isReposted ? 'Undo repost' : 'Repost reel'}
                          title={isReposted ? 'Reposted' : 'Repost'}
                        >
                          <Repeat2
                            className={`w-7 h-7 stroke-[2] transition-colors ${
                              isReposted ? 'text-emerald-400' : 'text-white'
                            }`}
                          />
                          <span
                            className={`text-[11px] font-semibold leading-none font-mono-num ${
                              isReposted ? 'text-emerald-300' : 'text-white'
                            }`}
                          >
                            {formatCount(repostsTotal)}
                          </span>
                        </button>
                      )}

                      <button
                        onClick={() => openShareSheet(reel)}
                        className="flex flex-col items-center gap-1 transition-transform active:scale-90"
                        aria-label="Share reel"
                      >
                        <Send className="w-6 h-6 stroke-[2] text-white -rotate-6" />
                        {sharesTotal > 0 && (
                          <span className="text-[11px] font-semibold leading-none font-mono-num">
                            {formatCount(sharesTotal)}
                          </span>
                        )}
                      </button>

                      <button
                        onClick={() => toggleSave(reel)}
                        className="flex flex-col items-center gap-1 transition-transform active:scale-90"
                        aria-label={reel.isSaved ? 'Remove saved reel' : 'Save reel'}
                      >
                        <Bookmark
                          className={`w-7 h-7 stroke-[2] transition-colors ${
                            reel.isSaved ? 'text-white fill-white' : 'text-white'
                          }`}
                        />
                        <span className="text-[11px] font-semibold leading-none font-mono-num">
                          {formatCount(reel.saves.length)}
                        </span>
                      </button>

                      {currentUser?.id === reel.authorId && (
                        <button
                          onClick={() => deleteReel(reel)}
                          className="w-9 h-9 rounded-full flex items-center justify-center bg-rose-600/85 border border-white/20"
                          aria-label="Delete reel"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}

                      {/* Rotating Audio Disc Badge */}
                      <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-violet-600 via-pink-500 to-cyan-500 p-[2px] mt-0.5">
                        <div className="w-full h-full rounded-full bg-black flex items-center justify-center">
                          <Disc3 className={`w-4 h-4 text-white ${idx === activeIndex && pausedId !== reel.id ? 'animate-spin' : ''}`} />
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Bottom Creator & Caption */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute left-4 right-[72px] bottom-6 z-20 text-white space-y-2"
                >
                  <div className="flex items-center gap-2.5">
                    <Avatar user={reel.author} size="sm" />
                    <span className="text-sm font-semibold flex items-center gap-1 truncate">
                      {reel.author?.displayName || 'Creator'}
                      {reel.author?.isVerified && <VerifiedIcon />}
                    </span>
                    {reel.author && reel.author.id !== currentUser?.id && (
                      <button
                        onClick={() => follow(reel)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors shrink-0 border ${
                          reel.author.isFollowing
                            ? 'bg-white/15 border-white/25'
                            : 'bg-violet-600 border-violet-500 hover:bg-violet-500'
                        }`}
                      >
                        {reel.author.isFollowing ? 'Following' : 'Follow'}
                      </button>
                    )}
                  </div>
                  <p className="text-sm leading-snug line-clamp-2">{reel.caption}</p>
                  <p className="text-xs text-cyan-300">{reel.hashtags.join(' ')}</p>
                  {reel.musicTrack?.previewUrl ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleReelMusic(reel);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs text-white/95 hover:bg-black/75 max-w-full"
                    >
                      {playingTrackReelId === reel.id ? (
                        <Pause className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      ) : (
                        <Music2 className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                      )}
                      <span className="truncate">{reel.audioTitle}</span>
                    </button>
                  ) : (
                    <p className="text-xs text-white/80 flex items-center gap-1.5">
                      <Music2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{reel.audioTitle}</span>
                    </p>
                  )}
                </div>

                {/* Bottom Video Progress Scrub Line */}
                <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/20 z-20">
                  <div
                    className="h-full bg-gradient-to-r from-violet-400 via-pink-400 to-cyan-300 transition-[width] duration-150"
                    style={{ width: `${progressPct[reel.id] || 0}%` }}
                  />
                </div>

                {/* Comments Bottom Sheet Drawer */}
                {showCommentsFor === reel.id && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute inset-x-0 bottom-0 h-[62%] z-30 bg-[#120F24]/95 backdrop-blur-2xl rounded-t-3xl p-4 flex flex-col text-white border-t border-white/15 mu-enter"
                  >
                    <div className="flex items-center justify-between pb-3 border-b border-white/10">
                      <span className="text-sm font-semibold">Comments ({reel.comments.length})</span>
                      <button onClick={() => setShowCommentsFor(null)} aria-label="Close comments">
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto py-3 space-y-3 mu-scrollbar">
                      {reel.comments.map((c) => {
                        const isOwner = Boolean(currentUser && (currentUser.id === reel.authorId || currentUser.role === 'admin'));
                        const canDelete = Boolean(isOwner || (currentUser && currentUser.id === c.authorId));
                        const canBlock = Boolean(currentUser && currentUser.id !== c.authorId);
                        return (
                          <div
                            key={c.id}
                            className={`flex items-start gap-2.5 p-2 rounded-xl ${
                              c.hidden ? 'bg-amber-500/15 border border-amber-400/25 opacity-80' : 'bg-white/[0.04]'
                            }`}
                          >
                            <Avatar
                              user={c.author || { displayName: 'User', avatarUrl: '', accentColor: '#7C3AED', isVerified: false }}
                              size="xs"
                            />
                            <div className="min-w-0 flex-1 text-sm">
                              <div className="flex items-center flex-wrap gap-1.5 text-xs">
                                <span className="font-semibold text-white">{c.author?.displayName || 'User'}</span>
                                <span className="text-white/40">{timeAgo(c.createdAt)}</span>
                                {c.hidden && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 text-[10px] font-semibold">
                                    Hidden
                                  </span>
                                )}
                              </div>
                              <p className="text-white/90 break-words mt-0.5">{c.text}</p>
                              {(isOwner || canDelete || canBlock) && (
                                <div className="flex items-center gap-3 mt-1.5 text-[11px] font-medium">
                                  {isOwner && (
                                    <button
                                      type="button"
                                      onClick={() => toggleHideReelComment(reel, c)}
                                      className="inline-flex items-center gap-1 text-amber-300 hover:underline"
                                    >
                                      {c.hidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                                      <span>{c.hidden ? 'Unhide' : 'Hide'}</span>
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button
                                      type="button"
                                      onClick={() => deleteReelComment(reel, c)}
                                      className="inline-flex items-center gap-1 text-rose-400 hover:underline"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>Delete</span>
                                    </button>
                                  )}
                                  {canBlock && (
                                    <button
                                      type="button"
                                      onClick={() => blockReelCommenter(c)}
                                      className="inline-flex items-center gap-1 text-white/60 hover:text-rose-400 hover:underline"
                                    >
                                      <Ban className="w-3 h-3" />
                                      <span>Block</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {reel.comments.length === 0 && (
                        <p className="text-xs text-white/50 text-center py-6">Be the first to comment.</p>
                      )}
                    </div>
                    {reel.allowComments === false ? (
                      <div className="pt-2 text-center text-xs text-white/55 border-t border-white/10">
                        Comments are turned off for this reel.
                      </div>
                    ) : (
                      <form onSubmit={(e) => submitComment(e, reel)} className="flex items-center gap-2 pt-2">
                        <input
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          placeholder="Add comment..."
                          className="flex-1 px-3 py-2 rounded-xl bg-white/10 text-sm text-white placeholder:text-white/50"
                        />
                        <button type="submit" className="w-10 h-10 rounded-xl bg-violet-600 flex items-center justify-center">
                          <Send className="w-4 h-4" />
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Share & Send Bottom Sheet Drawer */}
                {showShareFor?.id === reel.id && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute inset-x-0 bottom-0 max-h-[60%] z-30 bg-[#120F24]/95 backdrop-blur-2xl rounded-t-3xl p-4 flex flex-col gap-3 text-white border-t border-white/15 mu-enter"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-white/10">
                      <span className="text-sm font-semibold">Share Reel</span>
                      <button onClick={() => setShowShareFor(null)} aria-label="Close share sheet">
                        <X className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => copyReelLink(reel)}
                        className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                      >
                        {copiedReelId === reel.id ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                        {copiedReelId === reel.id ? 'Copied' : 'Copy Link'}
                      </button>
                      <button
                        type="button"
                        onClick={() => shareViaDevice(reel)}
                        className="py-2.5 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                      >
                        <Share2 className="w-4 h-4" />
                        Share App
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2 mu-scrollbar">
                      <p className="text-[11px] font-medium text-white/60 uppercase tracking-wider">
                        Send to Me&amp;U Messages
                      </p>
                      {!currentUser ? (
                        <button
                          type="button"
                          onClick={() => {
                            setShowShareFor(null);
                            onNeedAuth();
                          }}
                          className="w-full py-2.5 rounded-xl bg-white/10 text-xs font-semibold text-cyan-300"
                        >
                          Sign in to send to friends
                        </button>
                      ) : convLoading ? (
                        <p className="text-xs text-white/50 py-3 text-center">Loading chats...</p>
                      ) : conversations.length === 0 ? (
                        <p className="text-xs text-white/50 py-3 text-center">No chats yet.</p>
                      ) : (
                        conversations.map((conv) => {
                          const sent = Boolean(sentConvIds[conv.id]);
                          const other = conv.participants.find((p) => p.id !== currentUser.id) || conv.participants[0];
                          return (
                            <div
                              key={conv.id}
                              className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-white/[0.06]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar
                                  user={other || { displayName: conv.name, avatarUrl: '', accentColor: '#7C3AED', isVerified: false }}
                                  size="xs"
                                />
                                <span className="text-xs font-medium truncate">{conv.name}</span>
                              </div>
                              <button
                                type="button"
                                disabled={sendingConvId === conv.id || sent}
                                onClick={() => sendReelToConversation(reel, conv)}
                                className={`px-3 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors ${
                                  sent
                                    ? 'bg-emerald-600/80 text-white'
                                    : 'bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50'
                                }`}
                              >
                                {sent ? 'Sent' : sendingConvId === conv.id ? '...' : 'Send'}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Desktop Smooth Scroll Controls */}
      {visible.length > 0 && (
        <div className="hidden lg:flex flex-col items-center gap-3">
          <button
            disabled={activeIndex === 0}
            onClick={() => scrollToIndex(activeIndex - 1)}
            className="w-11 h-11 rounded-full mu-glass flex items-center justify-center disabled:opacity-35 text-slate-800 dark:text-white hover:scale-105 transition-transform"
            aria-label="Previous reel"
          >
            <ChevronUp className="w-5 h-5" />
          </button>

          <div className="flex flex-col items-center gap-1.5 py-1">
            {visible.map((item, idx) => (
              <button
                key={item.id}
                onClick={() => scrollToIndex(idx)}
                aria-label={`Jump to reel ${idx + 1}`}
                className={`rounded-full transition-all duration-300 ${
                  idx === activeIndex
                    ? 'w-2 h-6 bg-gradient-to-b from-violet-500 to-cyan-400'
                    : 'w-2 h-2 bg-slate-400/50 dark:bg-white/25 hover:bg-violet-400'
                }`}
              />
            ))}
          </div>

          <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
            {activeIndex + 1}/{visible.length}
          </span>

          {activeIndex >= visible.length - 1 ? (
            <button
              onClick={() => scrollToIndex(0)}
              className="w-11 h-11 rounded-full mu-glass flex items-center justify-center mu-accent-text hover:scale-105 transition-transform"
              aria-label="Loop back to first reel"
              title="Back to top"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={() => scrollToIndex(activeIndex + 1)}
              className="w-11 h-11 rounded-full mu-glass flex items-center justify-center text-slate-800 dark:text-white hover:scale-105 transition-transform"
              aria-label="Next reel"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
