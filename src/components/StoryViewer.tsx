import { useEffect, useRef, useState } from 'react';
import { X, Send, Eye, ChevronLeft, ChevronRight, Lock, Users, Globe, Trash2, ShieldAlert, Music2, Play, Pause } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { timeAgo } from '../lib/i18n';
import type { StoryItem, PublicUser } from '../lib/types';
import { Avatar, MuImg } from './MediaElements';

export function StoryViewer({
  stories,
  initialIndex,
  currentUser,
  onClose,
  onNeedAuth,
  onUpdated,
}: {
  stories: StoryItem[];
  initialIndex: number;
  currentUser: PublicUser | null;
  onClose: () => void;
  onNeedAuth: () => void;
  onUpdated: () => void;
}) {
  const [idx, setIdx] = useState(initialIndex);
  const [reply, setReply] = useState('');
  const [showViewers, setShowViewers] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [musicPlaying, setMusicPlaying] = useState(false);
  const musicRef = useRef<HTMLAudioElement | null>(null);
  const story = stories[idx];

  useEffect(() => {
    if (musicRef.current) {
      musicRef.current.pause();
      musicRef.current.src = '';
    }
    setMusicPlaying(false);
    if (!story || !currentUser) return;
    apiRequest(`/api/stories/${story.id}/view`, { method: 'POST' }).catch(() => {});
  }, [story, currentUser]);

  useEffect(() => {
    return () => {
      if (musicRef.current) {
        musicRef.current.pause();
        musicRef.current.src = '';
      }
    };
  }, []);

  const toggleStoryMusic = () => {
    const url = story?.musicTrack?.previewUrl;
    if (!url) return;
    if (!musicRef.current) musicRef.current = new Audio();
    const audio = musicRef.current;
    if (musicPlaying) {
      audio.pause();
      setMusicPlaying(false);
    } else {
      audio.src = url;
      audio.loop = true;
      audio.play().catch(() => setMusicPlaying(false));
      setMusicPlaying(true);
    }
  };

  if (!story) return null;

  const hoursLeft = Math.max(0, Math.round((new Date(story.expiresAt).getTime() - Date.now()) / 3600000));

  const react = async (emoji: string) => {
    if (!currentUser) return onNeedAuth();
    try {
      await apiRequest(`/api/stories/${story.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      setFeedback(`Sent ${emoji}`);
      setTimeout(() => setFeedback(''), 1600);
      onUpdated();
    } catch {
      // handled silently
    }
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!reply.trim()) return;
    await apiRequest(`/api/stories/${story.id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ text: reply.trim() }),
    });
    setReply('');
    setFeedback('Reply sent');
    setTimeout(() => setFeedback(''), 1600);
    onUpdated();
  };

  const deleteStory = async () => {
    if (!currentUser) return onNeedAuth();
    try {
      await apiRequest(`/api/stories/${story.id}`, { method: 'DELETE' });
      onUpdated();
      onClose();
    } catch {
      setFeedback('Could not delete story');
    }
  };

  const canDelete = Boolean(
    currentUser && (currentUser.id === story.authorId || currentUser.role === 'admin')
  );
  const isBlurred = Boolean(story.isAdultFlagged || story.moderationStatus === 'blurred' || story.moderationStatus === 'blocked');

  return (
    <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-0 sm:p-6">
      <div className="relative w-full h-full sm:max-w-md sm:h-[88vh] sm:rounded-3xl overflow-hidden bg-[#0E0B1E] flex flex-col">
        {/* Background */}
        {story.mediaUrl ? (
          <MuImg
            src={story.mediaUrl}
            alt={story.caption}
            className={`absolute inset-0 w-full h-full object-cover ${isBlurred ? 'blur-2xl scale-105' : ''}`}
          />
        ) : (
          <div className="absolute inset-0" style={{ background: story.textBackground }} />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/85" />
        {isBlurred && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center text-white pointer-events-none">
            <ShieldAlert className="w-10 h-10 text-amber-400 mb-2" />
            <p className="text-sm font-semibold">Content hidden for safety review</p>
            <p className="text-xs text-white/75 mt-1">
              {story.moderationReason || 'This story was flagged by Me&U safety screening.'}
            </p>
          </div>
        )}

        {/* Progress bars */}
        <div className="relative z-10 flex gap-1.5 px-4 pt-4">
          {stories.map((s, i) => (
            <div key={s.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
              <div className={`h-full bg-white transition-all ${i <= idx ? 'w-full' : 'w-0'}`} />
            </div>
          ))}
        </div>

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between px-4 py-3 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar user={story.author} size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{story.author?.displayName || 'Creator'}</p>
              <p className="text-xs text-white/75 flex items-center gap-1.5">
                <span>{timeAgo(story.createdAt)}</span>
                <span>·</span>
                <span>{hoursLeft}h left</span>
                <span>·</span>
                {story.privacy === 'everyone' && <Globe className="w-3 h-3" />}
                {story.privacy === 'followers' && <Users className="w-3 h-3" />}
                {story.privacy === 'close_friends' && <Lock className="w-3 h-3" />}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {canDelete && (
              <button
                onClick={deleteStory}
                className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-rose-600/30 text-rose-300"
                aria-label="Delete story"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/15"
              aria-label="Close story"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation zones */}
        {idx > 0 && (
          <button
            onClick={() => setIdx(idx - 1)}
            className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 text-white flex items-center justify-center hover:bg-black/60"
            aria-label="Previous story"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        {idx < stories.length - 1 && (
          <button
            onClick={() => setIdx(idx + 1)}
            className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 text-white flex items-center justify-center hover:bg-black/60"
            aria-label="Next story"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {/* Text story center */}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-8 text-center text-white">
          {!story.mediaUrl && (
            <p className="font-display text-2xl font-semibold leading-snug">{story.caption}</p>
          )}
          {story.musicTrack?.previewUrl && (
            <button
              type="button"
              onClick={toggleStoryMusic}
              className="mt-4 inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-xs text-white max-w-[260px]"
            >
              {musicPlaying ? (
                <Pause className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              ) : (
                <Play className="w-3.5 h-3.5 text-pink-400 shrink-0" />
              )}
              <Music2 className="w-3.5 h-3.5 text-white/75 shrink-0" />
              <span className="truncate">{story.musicTrack.title} — {story.musicTrack.artist}</span>
            </button>
          )}
          {feedback && (
            <span className="mt-4 text-sm font-medium text-white bg-black/60 px-4 py-1.5 rounded-full">
              {feedback}
            </span>
          )}
        </div>

        {/* Bottom controls */}
        <div className="relative z-10 p-4 space-y-3 text-white">
          {story.mediaUrl && story.caption && (
            <p className="text-sm leading-relaxed text-white/95">{story.caption}</p>
          )}

          <div className="flex items-center justify-between text-xs text-white/80">
            <button
              onClick={() => setShowViewers(!showViewers)}
              className="flex items-center gap-1.5 hover:text-white"
            >
              <Eye className="w-4 h-4" />
              <span className="font-mono-num">{story.viewers.length} viewers</span>
            </button>
            <div className="flex items-center gap-2">
              {['❤️', '🔥', '👏', '😮'].map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => react(emoji)}
                  className="text-lg hover:scale-125 transition-transform"
                  aria-label={`React ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          {showViewers && (
            <div className="p-3 rounded-2xl bg-black/70 text-xs space-y-1">
              <p className="font-semibold">Recent viewers & replies</p>
              <p className="text-white/70">
                {story.viewers.length} views · {story.reactions.length} reactions · {story.replies.length} replies
              </p>
              {story.replies.slice(-3).map((r) => (
                <p key={r.id} className="text-white/90">“{r.text}”</p>
              ))}
            </div>
          )}

          <form onSubmit={sendReply} className="flex items-center gap-2">
            <input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Reply to story..."
              className="flex-1 px-4 py-2.5 rounded-full bg-white/15 backdrop-blur-md text-sm text-white placeholder:text-white/60 border border-white/20"
            />
            <button
              type="submit"
              className="w-11 h-11 rounded-full bg-violet-600 hover:bg-violet-500 flex items-center justify-center shrink-0"
              aria-label="Send reply"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
