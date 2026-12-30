import { useEffect, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Bookmark,
  Share2,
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
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCount, timeAgo } from '../lib/i18n';
import type { CommentItem, PublicUser, ReelItem } from '../lib/types';
import { Avatar, VerifiedIcon, MuImg } from './MediaElements';

export function ReelsView({
  reels,
  currentUser,
  onNeedAuth,
  onRefresh,
  onNotify,
}: {
  reels: ReelItem[];
  currentUser: PublicUser | null;
  onNeedAuth: () => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [showCommentsFor, setShowCommentsFor] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [filterMode, setFilterMode] = useState<'foryou' | 'following' | 'drafts'>('foryou');
  const [muted, setMuted] = useState(true);
  const [pausedId, setPausedId] = useState<string | null>(null);
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<Record<string, number>>({});

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const lastTapRef = useRef<{ id: string; time: number }>({ id: '', time: 0 });
  const singleTapTimerRef = useRef<number | null>(null);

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

  // Keyboard ArrowUp / ArrowDown navigation (TikTok / Reels desktop feel)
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
    setActiveIndex(bounded);
    const el = slideRefs.current[bounded];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const toggleLike = async (item: ReelItem) => {
    if (!currentUser) return onNeedAuth();
    await apiRequest(`/api/reels/${item.id}/like`, { method: 'POST' });
    onRefresh();
  };

  // Single tap pauses/plays video; double tap triggers Instagram-style Heart Burst like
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
    await apiRequest(`/api/reels/${item.id}`, { method: 'DELETE' });
    onNotify('Reel deleted');
    setActiveIndex(0);
    onRefresh();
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
      {/* Instagram / TikTok Style Full-Height Vertical Scroll Feed */}
      <div className="relative w-full sm:max-w-[420px] h-[calc(100dvh-8.25rem)] sm:h-[82vh] sm:min-h-[560px] sm:max-h-[820px] sm:rounded-3xl overflow-hidden bg-black shadow-2xl sm:border border-white/15">
        {/* Floating Translucent Top Switcher (Instagram/TikTok style) */}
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
                className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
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
                    ref={(el) => { videoRefs.current[idx] = el; }}
                    src={reel.mediaUrl}
                    poster={reel.coverUrl}
                    muted={muted}
                    loop
                    playsInline
                    preload={Math.abs(idx - activeIndex) <= 1 ? 'auto' : 'none'}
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
                  />
                ) : (
                  <MuImg src={reel.coverUrl} alt={reel.caption} className="w-full h-full object-cover" />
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

                {/* TikTok / Instagram Right Engagement Stack */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-3 bottom-6 z-20 flex flex-col items-center gap-4 text-white"
                >
                  <button onClick={() => toggleLike(reel)} className="flex flex-col items-center gap-1">
                    <span
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-xl border border-white/15 transition-transform active:scale-90 ${
                        reel.isLiked ? 'bg-pink-600' : 'bg-black/45'
                      }`}
                    >
                      <Heart className={`w-5 h-5 ${reel.isLiked ? 'fill-white' : ''}`} />
                    </span>
                    <span className="text-[11px] font-mono-num">{formatCount(reel.likes.length)}</span>
                  </button>

                  <button onClick={() => setShowCommentsFor(reel.id)} className="flex flex-col items-center gap-1">
                    <span className="w-11 h-11 rounded-full flex items-center justify-center bg-black/45 backdrop-blur-xl border border-white/15 transition-transform active:scale-90">
                      <MessageCircle className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-mono-num">{reel.comments.length}</span>
                  </button>

                  <button onClick={() => toggleSave(reel)} className="flex flex-col items-center gap-1">
                    <span
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-xl border border-white/15 transition-transform active:scale-90 ${
                        reel.isSaved ? 'bg-violet-600' : 'bg-black/45'
                      }`}
                    >
                      <Bookmark className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-mono-num">{reel.saves.length}</span>
                  </button>

                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(`${window.location.origin}/?reel=${reel.id}`).catch(() => {});
                      onNotify('Reel link copied');
                    }}
                    className="w-11 h-11 rounded-full flex items-center justify-center bg-black/45 backdrop-blur-xl border border-white/15 transition-transform active:scale-90"
                    aria-label="Share reel"
                  >
                    <Share2 className="w-5 h-5" />
                  </button>

                  {currentUser?.id === reel.authorId && (
                    <button
                      onClick={() => deleteReel(reel)}
                      className="w-11 h-11 rounded-full flex items-center justify-center bg-rose-600/85 border border-white/15"
                      aria-label="Delete reel"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}

                  {/* Rotating Audio Disc Badge */}
                  <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-violet-600 via-pink-500 to-cyan-500 p-[2px] mt-1">
                    <div className="w-full h-full rounded-full bg-black flex items-center justify-center">
                      <Disc3 className={`w-5 h-5 text-white ${idx === activeIndex && pausedId !== reel.id ? 'animate-spin' : ''}`} />
                    </div>
                  </div>
                </div>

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
                  <p className="text-xs text-white/80 flex items-center gap-1.5">
                    <Music2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{reel.audioTitle}</span>
                  </p>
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
              className="w-11 h-11 rounded-full mu-glass flex items-center justify-center text-violet-500 hover:scale-105 transition-transform"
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
