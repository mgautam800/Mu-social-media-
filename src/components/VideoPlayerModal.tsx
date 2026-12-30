import { useEffect, useState } from 'react';
import {
  X,
  Heart,
  Bookmark,
  Clock,
  Share2,
  Flag,
  Scissors,
  Subtitles,
  Play,
  Send,
  Settings2,
  Eye,
  EyeOff,
  Trash2,
  Ban,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCount, formatDuration, timeAgo } from '../lib/i18n';
import type { PublicUser, VideoItem, CommentItem } from '../lib/types';
import { Avatar, VerifiedIcon, MuImg } from './MediaElements';

export function VideoPlayerModal({
  video,
  currentUser,
  onClose,
  onNeedAuth,
  onRefresh,
  onNotify,
}: {
  video: VideoItem;
  currentUser: PublicUser | null;
  onClose: () => void;
  onNeedAuth: () => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}) {
  const [speed, setSpeed] = useState(1);
  const [quality, setQuality] = useState(video.qualities[0] || '1080p');
  const [subtitleLang, setSubtitleLang] = useState<string | null>(
    video.subtitles.length > 0 ? video.subtitles[0].lang : null
  );
  const [isLiked, setIsLiked] = useState(Boolean(video.isLiked));
  const [likesCount, setLikesCount] = useState(video.likes.length);
  const [isSaved, setIsSaved] = useState(Boolean(video.isSaved));
  const [isWatchLater, setIsWatchLater] = useState(Boolean(video.isWatchLater));
  const [isFollowing, setIsFollowing] = useState(Boolean(video.author?.isFollowing));
  const [views, setViews] = useState(video.views);
  const [comments, setComments] = useState<CommentItem[]>(video.comments);
  const [commentText, setCommentText] = useState('');
  const [clipTitle, setClipTitle] = useState('');
  const [showClipBox, setShowClipBox] = useState(false);

  useEffect(() => {
    apiRequest<{ views: number }>(`/api/videos/${video.id}/view`, { method: 'POST' })
      .then((res) => setViews(res.views))
      .catch(() => {});
  }, [video.id]);

  const activeSubtitles = video.subtitles.find((s) => s.lang === subtitleLang);

  const toggleLike = async () => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ isLiked: boolean; likesCount: number }>(`/api/videos/${video.id}/like`, { method: 'POST' });
    setIsLiked(res.isLiked);
    setLikesCount(res.likesCount);
    onRefresh();
  };

  const toggleSave = async () => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ isSaved: boolean }>(`/api/videos/${video.id}/save`, { method: 'POST' });
    setIsSaved(res.isSaved);
    onNotify(res.isSaved ? 'Saved to library' : 'Removed from saved');
    onRefresh();
  };

  const toggleWatchLater = async () => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ isWatchLater: boolean }>(`/api/watch-later/${video.id}`, { method: 'POST' });
    setIsWatchLater(res.isWatchLater);
    onNotify(res.isWatchLater ? 'Added to Watch Later' : 'Removed from Watch Later');
  };

  const toggleFollow = async () => {
    if (!currentUser) return onNeedAuth();
    if (!video.author) return;
    const res = await apiRequest<{ isFollowing: boolean }>(`/api/users/${video.author.id}/follow`, { method: 'POST' });
    setIsFollowing(res.isFollowing);
    onRefresh();
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!commentText.trim()) return;
    try {
      const added = await apiRequest<CommentItem>(`/api/videos/${video.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text: commentText.trim() }),
      });
      setComments((prev) => [...prev, added]);
      setCommentText('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not post comment.');
    }
  };

  const canModerateVideo = Boolean(
    currentUser && (currentUser.id === video.authorId || currentUser.role === 'admin')
  );

  const toggleHideComment = async (c: CommentItem) => {
    if (!currentUser) return onNeedAuth();
    try {
      const res = await apiRequest<{ hidden: boolean }>(
        `/api/videos/${video.id}/comments/${c.id}/hide`,
        { method: 'PATCH', body: JSON.stringify({ hidden: !c.hidden }) }
      );
      setComments((prev) => prev.map((x) => (x.id === c.id ? { ...x, hidden: res.hidden } : x)));
      onNotify(res.hidden ? 'Comment hidden from viewers.' : 'Comment unhidden.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update comment.');
    }
  };

  const deleteComment = async (c: CommentItem) => {
    if (!currentUser) return onNeedAuth();
    try {
      await apiRequest(`/api/videos/${video.id}/comments/${c.id}`, { method: 'DELETE' });
      setComments((prev) => prev.filter((x) => x.id !== c.id));
      onNotify('Comment deleted.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete comment.');
    }
  };

  const blockCommenter = async (c: CommentItem) => {
    if (!currentUser) return onNeedAuth();
    try {
      const res = await apiRequest<{ blocked: boolean }>(`/api/users/${c.authorId}/block`, {
        method: 'POST',
      });
      if (res.blocked) {
        setComments((prev) => prev.filter((x) => x.authorId !== c.authorId));
        onNotify(`${c.author?.displayName || 'User'} blocked and removed from your followers.`);
      } else {
        onNotify(`${c.author?.displayName || 'User'} unblocked.`);
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not block user.');
    }
  };

  const createClip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!clipTitle.trim()) return;
    await apiRequest('/api/clips', {
      method: 'POST',
      body: JSON.stringify({ videoId: video.id, title: clipTitle.trim(), startSec: 10, endSec: 40 }),
    });
    setClipTitle('');
    setShowClipBox(false);
    onNotify('Clip saved to your Library');
  };

  const reportVideo = async () => {
    if (!currentUser) return onNeedAuth();
    await apiRequest('/api/reports', {
      method: 'POST',
      body: JSON.stringify({ targetType: 'video', targetId: video.id, reason: 'Inappropriate content' }),
    });
    onNotify('Report submitted for moderation review.');
  };

  const shareVideo = async () => {
    const shareUrl = `${window.location.origin}/?video=${video.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      onNotify('Link copied to clipboard');
    } catch {
      onNotify(shareUrl);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md overflow-y-auto p-0 sm:p-6">
      <div className="max-w-5xl mx-auto bg-white dark:bg-[#0E0C1D] sm:rounded-3xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-2xl">
        {/* Top bar */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{video.category}</span>
            <span>·</span>
            <span className="font-mono-num">{formatDuration(video.durationSec)}</span>
            <span>·</span>
            <span className="font-mono-num">{quality}</span>
          </div>
          <button
            onClick={onClose}
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-white"
            aria-label="Close player"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Video Viewport */}
        <div className="relative aspect-video bg-black flex items-center justify-center">
          {video.mediaUrl ? (
            <video
              key={video.mediaUrl}
              src={video.mediaUrl}
              poster={video.thumbnailUrl}
              controls
              playsInline
              onPlay={(e) => {
                e.currentTarget.playbackRate = speed;
              }}
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="relative w-full h-full">
              <MuImg src={video.thumbnailUrl} alt={video.title} className="w-full h-full object-cover opacity-85" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex flex-col items-center justify-center text-white p-6 text-center">
                <div className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center mb-3">
                  <Play className="w-7 h-7 fill-white ml-1" />
                </div>
                <p className="text-sm font-medium">Preview poster for creator video</p>
                <p className="text-xs text-white/75 mt-1">Upload an MP4 in Create (+) to stream real video with range seeking.</p>
              </div>
            </div>
          )}

          {/* Subtitle overlay */}
          {activeSubtitles && activeSubtitles.cues[0] && (
            <div className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 max-w-[85%] px-4 py-1.5 rounded-lg bg-black/75 text-white text-sm text-center">
              {activeSubtitles.cues[0].text}
            </div>
          )}
        </div>

        {/* Player Controls & Metadata */}
        <div className="p-4 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-white/10">
            <div className="flex items-center gap-3 text-xs">
              <Settings2 className="w-4 h-4 text-slate-400" />
              <label className="text-slate-500 dark:text-slate-400">Speed</label>
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white font-mono-num"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                  <option key={s} value={s} className="bg-slate-900 text-white">{s}x</option>
                ))}
              </select>
              <label className="text-slate-500 dark:text-slate-400 ml-2">Quality</label>
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white font-mono-num"
              >
                {video.qualities.map((q) => (
                  <option key={q} value={q} className="bg-slate-900 text-white">{q}</option>
                ))}
              </select>
              {video.subtitles.length > 0 && (
                <button
                  onClick={() =>
                    setSubtitleLang((prev) =>
                      prev === null
                        ? video.subtitles[0].lang
                        : video.subtitles[1] && prev === video.subtitles[0].lang
                          ? video.subtitles[1].lang
                          : null
                    )
                  }
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-medium ${
                    subtitleLang ? 'bg-violet-600 text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Subtitles className="w-3.5 h-3.5" />
                  <span>{subtitleLang ? subtitleLang.toUpperCase() : 'CC Off'}</span>
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              {formatCount(views)} views · {timeAgo(video.createdAt)} ago
            </p>
          </div>

          <div className="space-y-4">
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-slate-900 dark:text-white">
              {video.title}
            </h2>

            {/* Creator row + actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Avatar user={video.author} size="md" />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    {video.author?.displayName || 'Creator'}
                    {video.author?.isVerified && <VerifiedIcon />}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    {formatCount(video.author?.followersCount || 0)} followers
                  </p>
                </div>
                {video.author && video.author.id !== currentUser?.id && (
                  <button
                    onClick={toggleFollow}
                    className={`ml-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      isFollowing
                        ? 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-white'
                        : 'bg-violet-600 hover:bg-violet-500 text-white'
                    }`}
                  >
                    {isFollowing ? 'Following' : 'Follow'}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={toggleLike}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    isLiked ? 'bg-pink-600 text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-white' : ''}`} />
                  <span className="font-mono-num">{likesCount}</span>
                </button>
                <button
                  onClick={toggleWatchLater}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    isWatchLater ? 'bg-cyan-600 text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  <span>Later</span>
                </button>
                <button
                  onClick={toggleSave}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    isSaved ? 'bg-violet-600 text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Bookmark className="w-4 h-4" />
                  <span>{isSaved ? 'Saved' : 'Save'}</span>
                </button>
                <button
                  onClick={() => setShowClipBox(!showClipBox)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200"
                >
                  <Scissors className="w-4 h-4" />
                  <span>Clip</span>
                </button>
                <button
                  onClick={shareVideo}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </button>
                <button
                  onClick={reportVideo}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                  aria-label="Report video"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            </div>

            {showClipBox && (
              <form onSubmit={createClip} className="flex items-center gap-2 p-3 rounded-2xl bg-slate-100 dark:bg-white/5">
                <input
                  required
                  value={clipTitle}
                  onChange={(e) => setClipTitle(e.target.value)}
                  placeholder="Name this 30s highlight clip..."
                  className="flex-1 bg-transparent text-sm px-2 text-slate-900 dark:text-white"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-medium">
                  Save Clip
                </button>
              </form>
            )}

            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{video.description}</p>
          </div>

          {/* Comments */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Comments ({comments.length})
            </h3>
            <form onSubmit={submitComment} className="flex items-center gap-2">
              <input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Write a comment..."
                className="flex-1 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium flex items-center gap-1.5"
              >
                <Send className="w-4 h-4" />
                <span>Post</span>
              </button>
            </form>
            <div className="space-y-3">
              {comments.map((c) => {
                const isOwnComment = Boolean(currentUser && currentUser.id === c.authorId);
                const canDelete = Boolean(canModerateVideo || isOwnComment);
                const canBlock = Boolean(currentUser && currentUser.id !== c.authorId);
                return (
                  <div
                    key={c.id}
                    className={`flex items-start gap-3 p-2.5 rounded-2xl transition-colors ${
                      c.hidden ? 'bg-amber-500/10 border border-amber-500/25 opacity-80' : 'hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <Avatar user={c.author || { displayName: 'Viewer', avatarUrl: '', accentColor: '#4F46E5', isVerified: false }} size="xs" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {c.author?.displayName || 'Community Member'}
                        </span>
                        <span>{timeAgo(c.createdAt)}</span>
                        {c.hidden && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 text-[10px] font-semibold">
                            Hidden
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-200 mt-0.5 break-words">{c.text}</p>
                      {(canModerateVideo || canDelete || canBlock) && (
                        <div className="flex items-center gap-3 mt-1.5 text-[11px] font-medium">
                          {canModerateVideo && (
                            <button
                              type="button"
                              onClick={() => toggleHideComment(c)}
                              className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 hover:underline"
                            >
                              {c.hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                              <span>{c.hidden ? 'Unhide' : 'Hide'}</span>
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => deleteComment(c)}
                              className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                          {canBlock && (
                            <button
                              type="button"
                              onClick={() => blockCommenter(c)}
                              className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:underline"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Block</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {comments.length === 0 && (
                <p className="text-sm text-slate-500 dark:text-slate-400">No comments yet. Start the conversation.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
