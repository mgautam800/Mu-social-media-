import { useEffect, useRef, useState } from 'react';
import { Radio, Users, Heart, Send, Flag, Square } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { timeAgo } from '../lib/i18n';
import type { LiveStreamItem, PublicUser } from '../lib/types';
import { Avatar, VyroImg } from './MediaElements';

interface WsPayload {
  type: string;
  [key: string]: unknown;
}

export function LiveStreamView({
  currentUser,
  wsRef,
  lastWsEvent,
  onNeedAuth,
  onNotify,
}: {
  currentUser: PublicUser | null;
  wsRef: React.RefObject<WebSocket | null>;
  lastWsEvent: WsPayload | null;
  onNeedAuth: () => void;
  onNotify: (msg: string) => void;
}) {
  const [streams, setStreams] = useState<LiveStreamItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [commentText, setCommentText] = useState('');
  const [hostingId, setHostingId] = useState<string | null>(null);
  const hostVideoRef = useRef<HTMLVideoElement | null>(null);
  const hostStreamRef = useRef<MediaStream | null>(null);

  const loadStreams = async () => {
    const data = await apiRequest<LiveStreamItem[]>('/api/live');
    setStreams(data);
    if (!activeId && data.find((s) => s.status === 'live')) {
      setActiveId(data.find((s) => s.status === 'live')!.id);
    }
  };

  useEffect(() => {
    loadStreams().catch(() => {});
  }, []);

  useEffect(() => {
    if (!activeId) return;
    wsRef.current?.send(JSON.stringify({ type: 'live:join', liveId: activeId }));
    return () => {
      wsRef.current?.send(JSON.stringify({ type: 'live:leave', liveId: activeId }));
    };
  }, [activeId]);

  useEffect(() => {
    if (!lastWsEvent) return;
    const t = lastWsEvent.type;
    if (t === 'live:started') loadStreams().catch(() => {});
    if (t === 'live:viewers') {
      const id = String(lastWsEvent.liveId);
      const count = Number(lastWsEvent.viewerCount || 0);
      setStreams((prev) => prev.map((s) => (s.id === id ? { ...s, viewerCount: count } : s)));
    }
    if (t === 'live:comment') {
      const id = String(lastWsEvent.liveId);
      const comment = lastWsEvent.comment as LiveStreamItem['comments'][number];
      setStreams((prev) =>
        prev.map((s) =>
          s.id === id && !s.comments.some((c) => c.id === comment.id)
            ? { ...s, comments: [...s.comments, comment] }
            : s
        )
      );
    }
    if (t === 'live:reaction') {
      const id = String(lastWsEvent.liveId);
      const likesCount = Number(lastWsEvent.likesCount || 0);
      setStreams((prev) => prev.map((s) => (s.id === id ? { ...s, likesCount } : s)));
    }
    if (t === 'live:end') {
      const id = String(lastWsEvent.liveId);
      setStreams((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'ended' } : s)));
      if (hostingId === id) {
        hostStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        hostStreamRef.current = null;
        setHostingId(null);
      }
    }
  }, [lastWsEvent]);

  const startLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!newTitle.trim()) return;
    const created = await apiRequest<LiveStreamItem>('/api/live/start', {
      method: 'POST',
      body: JSON.stringify({ title: newTitle.trim(), category: 'Creator Live' }),
    });
    setNewTitle('');
    setHostingId(created.id);
    setActiveId(created.id);
    await loadStreams();
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      hostStreamRef.current = cam;
      if (hostVideoRef.current) hostVideoRef.current.srcObject = cam;
    } catch {
      onNotify('Live room started (camera preview unavailable on this device).');
    }
  };

  const endLive = async (id: string) => {
    await apiRequest(`/api/live/${id}/end`, { method: 'POST' });
    hostStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    hostStreamRef.current = null;
    setHostingId(null);
    onNotify('Live stream ended.');
    loadStreams().catch(() => {});
  };

  const sendComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!activeId || !commentText.trim()) return;
    wsRef.current?.send(JSON.stringify({ type: 'live:comment', liveId: activeId, text: commentText.trim() }));
    setCommentText('');
  };

  const reactLive = (emoji: string) => {
    if (!activeId) return;
    wsRef.current?.send(JSON.stringify({ type: 'live:reaction', liveId: activeId, emoji }));
  };

  const reportLive = async (id: string) => {
    if (!currentUser) return onNeedAuth();
    await apiRequest('/api/reports', {
      method: 'POST',
      body: JSON.stringify({ targetType: 'live', targetId: id, reason: 'Live moderation review' }),
    });
    onNotify('Live stream reported.');
  };

  const active = streams.find((s) => s.id === activeId) || streams[0] || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Live Streaming</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            WebRTC host preview · WebSocket room comments, viewer count, and reactions
          </p>
        </div>
        <form onSubmit={startLive} className="flex items-center gap-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Title for your live session..."
            className="px-4 py-2.5 rounded-xl bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white w-56 sm:w-64"
          />
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-violet-600 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap"
          >
            <Radio className="w-4 h-4" />
            <span>Go Live</span>
          </button>
        </form>
      </div>

      {active && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Stream Player */}
          <div className="lg:col-span-8 rounded-3xl overflow-hidden bg-black border border-white/10 relative aspect-video lg:aspect-auto lg:min-h-[420px]">
            {hostingId === active.id ? (
              <video ref={hostVideoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
            ) : (
              <VyroImg src={active.coverUrl} alt={active.title} className="w-full h-full object-cover opacity-80" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/45 p-5 flex flex-col justify-between text-white">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  {active.status === 'live' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-600 font-semibold">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                      LIVE
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-black/50 font-mono-num">
                    <Users className="w-3.5 h-3.5" /> {active.viewerCount}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {(hostingId === active.id || currentUser?.id === active.hostId) && active.status === 'live' && (
                    <button
                      onClick={() => endLive(active.id)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-xs font-semibold flex items-center gap-1"
                    >
                      <Square className="w-3 h-3 fill-white" /> End Live
                    </button>
                  )}
                  <button
                    onClick={() => reportLive(active.id)}
                    className="p-2 rounded-lg bg-black/50 hover:bg-black/70"
                    aria-label="Report stream"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-end justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Avatar user={active.host} size="md" />
                  <div>
                    <h2 className="font-display text-xl font-semibold">{active.title}</h2>
                    <p className="text-xs text-white/75">
                      {active.host?.displayName || 'Creator'} · {active.streamProtocol}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => reactLive('❤️')}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-pink-600/90 hover:bg-pink-500 text-xs font-semibold"
                >
                  <Heart className="w-4 h-4 fill-white" />
                  <span className="font-mono-num">{active.likesCount}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Chat Panel */}
          <div className="lg:col-span-4 rounded-3xl bg-white/80 dark:bg-white/[0.045] backdrop-blur-xl border border-slate-200 dark:border-white/10 p-4 flex flex-col max-h-[460px]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white pb-3 border-b border-slate-200 dark:border-white/10">
              Live chat
            </h3>
            <div className="flex-1 overflow-y-auto py-3 space-y-2.5 vyro-scrollbar">
              {active.comments.map((c) => (
                <div key={c.id} className="text-sm">
                  <span className="font-semibold text-violet-600 dark:text-cyan-400 mr-2">{c.displayName}</span>
                  <span className="text-slate-800 dark:text-slate-200">{c.text}</span>
                  <span className="text-[10px] text-slate-400 ml-2">{timeAgo(c.createdAt)}</span>
                </div>
              ))}
              {active.comments.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-8">Say hello in live chat.</p>
              )}
            </div>
            <form onSubmit={sendComment} className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Comment live..."
                className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
              />
              <button type="submit" className="w-10 h-10 rounded-xl bg-violet-600 text-white flex items-center justify-center">
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Other Live Sessions */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {streams.map((s) => (
          <button
            key={s.id}
            onClick={() => setActiveId(s.id)}
            className={`text-left rounded-2xl p-4 border transition-colors ${
              s.id === active?.id
                ? 'bg-violet-600/10 border-violet-500/40'
                : 'bg-white/70 dark:bg-white/[0.04] border-slate-200 dark:border-white/10'
            }`}
          >
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{s.title}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {s.host?.displayName || 'Creator'} · {s.status.toUpperCase()} · {s.viewerCount} viewers
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}
