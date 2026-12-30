import { useState } from 'react';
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
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCount, timeAgo } from '../lib/i18n';
import type { PublicUser, ReelItem } from '../lib/types';
import { Avatar, VerifiedIcon, VyroImg } from './MediaElements';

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
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [filterMode, setFilterMode] = useState<'published' | 'drafts'>('published');

  const visible = reels.filter((r) =>
    filterMode === 'drafts' ? r.status === 'draft' && r.authorId === currentUser?.id : r.status === 'published'
  );
  const reel = visible[Math.min(activeIndex, Math.max(0, visible.length - 1))];

  const step = (delta: number) => {
    setShowComments(false);
    setActiveIndex((prev) => Math.max(0, Math.min(visible.length - 1, prev + delta)));
  };

  const toggleLike = async (item: ReelItem) => {
    if (!currentUser) return onNeedAuth();
    await apiRequest(`/api/reels/${item.id}/like`, { method: 'POST' });
    onRefresh();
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
    setFilterMode('published');
    onRefresh();
  };

  const deleteReel = async (item: ReelItem) => {
    await apiRequest(`/api/reels/${item.id}`, { method: 'DELETE' });
    onNotify('Reel deleted');
    setActiveIndex(0);
    onRefresh();
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!reel || !commentText.trim()) return;
    await apiRequest(`/api/reels/${reel.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text: commentText.trim() }),
    });
    setCommentText('');
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Reels</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Vertical short films · Swipe or use controls to jump
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-white/5">
          <button
            onClick={() => { setFilterMode('published'); setActiveIndex(0); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              filterMode === 'published'
                ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            For You
          </button>
          <button
            onClick={() => { setFilterMode('drafts'); setActiveIndex(0); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              filterMode === 'drafts'
                ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Drafts
          </button>
        </div>
      </div>

      {!reel ? (
        <div className="rounded-3xl p-12 text-center bg-white/70 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {filterMode === 'drafts' ? 'No saved reel drafts yet. Save one from Create (+).' : 'No reels available.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6">
          {/* Vertical Reel Frame */}
          <div className="relative w-full max-w-[390px] h-[68vh] min-h-[480px] max-h-[700px] rounded-3xl overflow-hidden bg-black shadow-2xl border border-white/10">
            {reel.mediaUrl ? (
              <video
                key={reel.id}
                src={reel.mediaUrl}
                poster={reel.coverUrl}
                controls
                autoPlay
                loop
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <VyroImg src={reel.coverUrl} alt={reel.caption} className="w-full h-full object-cover" />
            )}

            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30" />

            {/* Draft banner */}
            {reel.status === 'draft' && (
              <div className="absolute top-4 left-4 right-4 flex items-center justify-between bg-black/70 px-3 py-2 rounded-xl text-xs text-white">
                <span>Saved Draft · {reel.trimStartSec}s–{reel.trimEndSec}s</span>
                <button
                  onClick={() => publishDraft(reel)}
                  className="px-3 py-1 rounded-lg bg-violet-600 font-semibold hover:bg-violet-500"
                >
                  Publish
                </button>
              </div>
            )}

            {/* Right Action Rail */}
            <div className="absolute right-3 bottom-24 flex flex-col items-center gap-4 text-white">
              <button onClick={() => toggleLike(reel)} className="flex flex-col items-center gap-1">
                <span className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md ${reel.isLiked ? 'bg-pink-600' : 'bg-black/45'}`}>
                  <Heart className={`w-5 h-5 ${reel.isLiked ? 'fill-white' : ''}`} />
                </span>
                <span className="text-[11px] font-mono-num">{formatCount(reel.likes.length)}</span>
              </button>
              <button onClick={() => setShowComments(!showComments)} className="flex flex-col items-center gap-1">
                <span className="w-11 h-11 rounded-full flex items-center justify-center bg-black/45 backdrop-blur-md">
                  <MessageCircle className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-mono-num">{reel.comments.length}</span>
              </button>
              <button onClick={() => toggleSave(reel)} className="flex flex-col items-center gap-1">
                <span className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md ${reel.isSaved ? 'bg-violet-600' : 'bg-black/45'}`}>
                  <Bookmark className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-mono-num">{reel.saves.length}</span>
              </button>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}/?reel=${reel.id}`).catch(() => {});
                  onNotify('Reel link copied');
                }}
                className="w-11 h-11 rounded-full flex items-center justify-center bg-black/45 backdrop-blur-md"
                aria-label="Share reel"
              >
                <Share2 className="w-5 h-5" />
              </button>
              {currentUser?.id === reel.authorId && (
                <button
                  onClick={() => deleteReel(reel)}
                  className="w-11 h-11 rounded-full flex items-center justify-center bg-rose-600/80"
                  aria-label="Delete reel"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Bottom Creator & Caption */}
            <div className="absolute left-4 right-16 bottom-5 text-white space-y-2">
              <div className="flex items-center gap-2.5">
                <Avatar user={reel.author} size="sm" />
                <span className="text-sm font-semibold flex items-center gap-1">
                  {reel.author?.displayName || 'Creator'}
                  {reel.author?.isVerified && <VerifiedIcon />}
                </span>
                {reel.author && reel.author.id !== currentUser?.id && (
                  <button
                    onClick={() => follow(reel)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                      reel.author.isFollowing ? 'bg-white/20' : 'bg-violet-600'
                    }`}
                  >
                    {reel.author.isFollowing ? 'Following' : 'Follow'}
                  </button>
                )}
              </div>
              <p className="text-sm leading-snug line-clamp-2">{reel.caption}</p>
              <p className="text-xs text-cyan-300">{reel.hashtags.join(' ')}</p>
              <p className="text-xs text-white/80 flex items-center gap-1.5">
                <Music2 className="w-3.5 h-3.5" />
                <span className="truncate">{reel.audioTitle}</span>
              </p>
            </div>

            {/* Comments Drawer */}
            {showComments && (
              <div className="absolute inset-x-0 bottom-0 h-[60%] bg-[#120F24]/95 backdrop-blur-xl rounded-t-3xl p-4 flex flex-col text-white border-t border-white/15">
                <div className="flex items-center justify-between pb-3 border-b border-white/10">
                  <span className="text-sm font-semibold">Comments ({reel.comments.length})</span>
                  <button onClick={() => setShowComments(false)} aria-label="Close comments">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto py-3 space-y-3 vyro-scrollbar">
                  {reel.comments.map((c) => (
                    <div key={c.id} className="text-sm">
                      <span className="font-semibold mr-2">{c.author?.displayName || 'User'}</span>
                      <span className="text-white/80">{c.text}</span>
                      <span className="text-xs text-white/40 ml-2">{timeAgo(c.createdAt)}</span>
                    </div>
                  ))}
                  {reel.comments.length === 0 && (
                    <p className="text-xs text-white/50 text-center py-6">Be the first to comment.</p>
                  )}
                </div>
                <form onSubmit={submitComment} className="flex items-center gap-2 pt-2">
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

          {/* Side Controls / Queue Preview */}
          <div className="flex lg:flex-col items-center gap-3">
            <button
              disabled={activeIndex === 0}
              onClick={() => step(-1)}
              className="w-11 h-11 rounded-full bg-white dark:bg-white/10 border border-slate-200 dark:border-white/10 flex items-center justify-center disabled:opacity-35 text-slate-800 dark:text-white"
              aria-label="Previous reel"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
              {activeIndex + 1} / {visible.length}
            </span>
            <button
              disabled={activeIndex >= visible.length - 1}
              onClick={() => step(1)}
              className="w-11 h-11 rounded-full bg-white dark:bg-white/10 border border-slate-200 dark:border-white/10 flex items-center justify-center disabled:opacity-35 text-slate-800 dark:text-white"
              aria-label="Next reel"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
