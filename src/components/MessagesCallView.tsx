import { useEffect, useRef, useState } from 'react';
import {
  Send,
  Phone,
  Video,
  Search,
  Paperclip,
  Mic,
  MicOff,
  VideoOff,
  PhoneOff,
  RefreshCw,
  Reply,
  Trash2,
  Pencil,
  Users,
  CheckCheck,
  X,
} from 'lucide-react';
import { apiRequest, uploadFileWithProgress } from '../lib/api';
import { timeAgo } from '../lib/i18n';
import type { ConversationItem, MessageItem, PublicUser } from '../lib/types';
import { Avatar } from './MediaElements';

interface WsPayload {
  type: string;
  [key: string]: unknown;
}

export function MessagesCallView({
  currentUser,
  users,
  onlineUserIds,
  wsRef,
  lastWsEvent,
  onNeedAuth,
  onNotify,
}: {
  currentUser: PublicUser | null;
  users: PublicUser[];
  onlineUserIds: Set<string>;
  wsRef: React.RefObject<WebSocket | null>;
  lastWsEvent: WsPayload | null;
  onNeedAuth: () => void;
  onNotify: (msg: string) => void;
}) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [draft, setDraft] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [replyTo, setReplyTo] = useState<MessageItem | null>(null);
  const [editingMsg, setEditingMsg] = useState<MessageItem | null>(null);
  const [typingName, setTypingName] = useState('');
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedPeers, setSelectedPeers] = useState<string[]>([]);

  // Real WebRTC Call State
  const [callState, setCallState] = useState<'idle' | 'calling' | 'incoming' | 'connected'>('idle');
  const [callPeer, setCallPeer] = useState<{ id: string; name: string } | null>(null);
  const [callVideo, setCallVideo] = useState(true);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);

  const loadConversations = async () => {
    if (!currentUser) return;
    const list = await apiRequest<ConversationItem[]>('/api/conversations');
    setConversations(list);
    if (!activeId && list[0]) setActiveId(list[0].id);
  };

  const loadMessages = async (convId: string, q = '') => {
    const query = q ? `?q=${encodeURIComponent(q)}` : '';
    const list = await apiRequest<MessageItem[]>(`/api/conversations/${convId}/messages${query}`);
    setMessages(list);
    wsRef.current?.send(JSON.stringify({ type: 'chat:read', conversationId: convId }));
  };

  useEffect(() => {
    loadConversations().catch(() => {});
  }, [currentUser]);

  useEffect(() => {
    if (activeId && currentUser) {
      loadMessages(activeId, searchQ).catch(() => {});
    }
  }, [activeId, searchQ, currentUser]);

  // Real-time WebSocket event handling (idempotent updates)
  useEffect(() => {
    if (!lastWsEvent) return;
    const t = lastWsEvent.type;
    if (t === 'chat:message' && lastWsEvent.message) {
      const msg = lastWsEvent.message as MessageItem;
      if (msg.conversationId === activeId) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      }
      loadConversations().catch(() => {});
    } else if ((t === 'chat:edit' || t === 'chat:delete' || t === 'chat:react') && lastWsEvent.message) {
      const msg = lastWsEvent.message as MessageItem;
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
    } else if (t === 'chat:typing' && lastWsEvent.conversationId === activeId) {
      if (lastWsEvent.userId !== currentUser?.id) {
        setTypingName(lastWsEvent.isTyping ? String(lastWsEvent.displayName || 'Someone') : '');
      }
    } else if (t === 'chat:read' && lastWsEvent.conversationId === activeId) {
      const reader = String(lastWsEvent.userId || '');
      if (reader) {
        setMessages((prev) =>
          prev.map((m) => (m.readBy.includes(reader) ? m : { ...m, readBy: [...m.readBy, reader] }))
        );
      }
    } else if (t === 'call:offer') {
      setCallPeer({ id: String(lastWsEvent.fromUserId), name: String(lastWsEvent.fromDisplayName || 'Caller') });
      setCallVideo(Boolean(lastWsEvent.video));
      pendingOfferRef.current = lastWsEvent.sdp as RTCSessionDescriptionInit;
      setCallState('incoming');
    } else if (t === 'call:answer' && pcRef.current && lastWsEvent.sdp) {
      pcRef.current.setRemoteDescription(new RTCSessionDescription(lastWsEvent.sdp as RTCSessionDescriptionInit)).catch(() => {});
      setCallState('connected');
    } else if (t === 'call:ice' && pcRef.current && lastWsEvent.candidate) {
      pcRef.current.addIceCandidate(new RTCIceCandidate(lastWsEvent.candidate as RTCIceCandidateInit)).catch(() => {});
    } else if (t === 'call:reject' || t === 'call:end') {
      cleanupCall();
      onNotify(t === 'call:reject' ? 'Call declined' : 'Call ended');
    }
  }, [lastWsEvent]);

  const cleanupCall = () => {
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    localStreamRef.current = null;
    pendingOfferRef.current = null;
    setCallState('idle');
    setCallPeer(null);
    setMuted(false);
    setCamOff(false);
  };

  const setupPeerConnection = async (targetUserId: string, withVideo: boolean) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: withVideo ? { facingMode: facing } : false,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    pc.ontrack = (ev) => {
      if (remoteVideoRef.current && ev.streams[0]) {
        remoteVideoRef.current.srcObject = ev.streams[0];
      }
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        wsRef.current?.send(
          JSON.stringify({ type: 'call:ice', targetUserId, candidate: ev.candidate })
        );
      }
    };
    return pc;
  };

  const startCall = async (withVideo: boolean) => {
    if (!currentUser || !activeConv) return;
    const target = activeConv.participants.find((p) => p.id !== currentUser.id);
    if (!target) return onNotify('No recipient available in this conversation.');
    try {
      setCallVideo(withVideo);
      setCallPeer({ id: target.id, name: target.displayName });
      setCallState('calling');
      const pc = await setupPeerConnection(target.id, withVideo);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsRef.current?.send(
        JSON.stringify({ type: 'call:offer', targetUserId: target.id, video: withVideo, sdp: offer })
      );
    } catch {
      cleanupCall();
      onNotify('Camera or microphone permission is required for calling.');
    }
  };

  const acceptCall = async () => {
    if (!callPeer || !pendingOfferRef.current) return;
    try {
      const pc = await setupPeerConnection(callPeer.id, callVideo);
      await pc.setRemoteDescription(new RTCSessionDescription(pendingOfferRef.current));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      wsRef.current?.send(
        JSON.stringify({ type: 'call:answer', targetUserId: callPeer.id, sdp: answer })
      );
      setCallState('connected');
    } catch {
      cleanupCall();
      onNotify('Unable to access microphone/camera for call.');
    }
  };

  const endOrRejectCall = (kind: 'end' | 'reject') => {
    if (callPeer) {
      wsRef.current?.send(JSON.stringify({ type: `call:${kind}`, targetUserId: callPeer.id }));
    }
    cleanupCall();
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
  };

  const toggleCamera = () => {
    const next = !camOff;
    setCamOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !next; });
  };

  const switchCamera = async () => {
    const nextFacing = facing === 'user' ? 'environment' : 'user';
    setFacing(nextFacing);
    if (!localStreamRef.current || !pcRef.current) return;
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextFacing } });
      const newTrack = nextStream.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newTrack) await sender.replaceTrack(newTrack);
      localStreamRef.current.getVideoTracks().forEach((t) => t.stop());
      localStreamRef.current.addTrack(newTrack);
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
    } catch {
      onNotify('No alternate camera available on this device.');
    }
  };

  if (!currentUser) {
    return (
      <div className="rounded-3xl p-10 text-center bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
        <Users className="w-10 h-10 mx-auto text-cyan-500" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">Real-time chat & WebRTC calls</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Sign in to open personal or group chats with typing indicators, read receipts, media uploads, and real audio/video calling.
        </p>
        <button
          onClick={onNeedAuth}
          className="px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 text-white text-sm font-semibold"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const activeConv = conversations.find((c) => c.id === activeId) || null;
  const userMap = new Map(users.map((u) => [u.id, u]));

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId || !draft.trim()) return;
    if (editingMsg) {
      await apiRequest(`/api/messages/${editingMsg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ text: draft.trim() }),
      });
      setEditingMsg(null);
      setDraft('');
      return;
    }
    await apiRequest(`/api/conversations/${activeId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text: draft.trim(), type: 'text', replyToId: replyTo?.id || null }),
    });
    setDraft('');
    setReplyTo(null);
    wsRef.current?.send(JSON.stringify({ type: 'chat:typing', conversationId: activeId, isTyping: false }));
  };

  const sendMedia = async (file: File) => {
    if (!activeId) return;
    const uploaded = await uploadFileWithProgress('chat', file);
    const type = file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'voice' : 'photo';
    await apiRequest(`/api/conversations/${activeId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ type, text: file.name, mediaUrl: uploaded.url }),
    });
  };

  const createConversation = async () => {
    if (selectedPeers.length === 0) return;
    const isGroup = selectedPeers.length > 1 || Boolean(groupName.trim());
    const conv = await apiRequest<ConversationItem>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ isGroup, name: groupName.trim() || 'VYRO Group', participantIds: selectedPeers }),
    });
    setShowNewGroup(false);
    setGroupName('');
    setSelectedPeers([]);
    await loadConversations();
    setActiveId(conv.id);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[72vh]">
        {/* Sidebar: Conversations */}
        <aside className="lg:col-span-4 rounded-3xl bg-white/80 dark:bg-white/[0.04] backdrop-blur-xl border border-slate-200 dark:border-white/10 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">Messages</h1>
            <button
              onClick={() => setShowNewGroup(!showNewGroup)}
              className="px-3 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-medium whitespace-nowrap"
            >
              New Chat
            </button>
          </div>

          {showNewGroup && (
            <div className="p-3 rounded-2xl bg-slate-100 dark:bg-white/5 space-y-2">
              <input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group name (optional)"
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-white/10 text-xs text-slate-900 dark:text-white"
              />
              <div className="max-h-32 overflow-y-auto space-y-1">
                {users.filter((u) => u.id !== currentUser.id).map((u) => (
                  <label key={u.id} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedPeers.includes(u.id)}
                      onChange={() =>
                        setSelectedPeers((prev) => (prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]))
                      }
                      className="accent-violet-600"
                    />
                    <span>{u.displayName}</span>
                  </label>
                ))}
              </div>
              <button onClick={createConversation} className="w-full py-2 rounded-lg bg-violet-600 text-white text-xs font-medium">
                Start Chat
              </button>
            </div>
          )}

          <div className="space-y-1.5 flex-1 overflow-y-auto vyro-scrollbar">
            {conversations.map((conv) => {
              const peer = conv.participants.find((p) => p.id !== currentUser.id);
              const title = conv.isGroup ? conv.name : peer?.displayName || 'Direct Message';
              const isOnline = conv.participants.some((p) => p.id !== currentUser.id && onlineUserIds.has(p.id));
              return (
                <button
                  key={conv.id}
                  onClick={() => setActiveId(conv.id)}
                  className={`w-full flex items-center gap-3 p-3 rounded-2xl text-left transition-colors ${
                    conv.id === activeId
                      ? 'bg-violet-600/15 dark:bg-violet-500/20 border border-violet-500/30'
                      : 'hover:bg-slate-100 dark:hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Avatar user={{ ...(peer || { displayName: title, avatarUrl: '', accentColor: '#7C3AED', isVerified: false }), isOnline }} size="sm" showOnline />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{title}</p>
                      {conv.lastMessage && (
                        <span className="text-[11px] font-mono-num text-slate-400">{timeAgo(conv.lastMessage.createdAt)}</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {conv.lastMessage ? conv.lastMessage.text : 'No messages yet'}
                    </p>
                  </div>
                  {conv.unreadCount > 0 && (
                    <span className="w-5 h-5 rounded-full bg-violet-600 text-white text-[10px] font-mono-num flex items-center justify-center">
                      {conv.unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Chat Thread */}
        <section className="lg:col-span-8 rounded-3xl bg-white/80 dark:bg-white/[0.04] backdrop-blur-xl border border-slate-200 dark:border-white/10 flex flex-col overflow-hidden">
          {!activeConv ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 p-8">
              Select a conversation to start messaging.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-white/10">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white truncate">
                    {activeConv.isGroup
                      ? activeConv.name
                      : activeConv.participants.find((p) => p.id !== currentUser.id)?.displayName || 'Chat'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {typingName ? `${typingName} is typing...` : `${activeConv.participants.length} participants`}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5">
                    <Search className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="Search chat"
                      className="w-24 bg-transparent text-xs text-slate-800 dark:text-white outline-none"
                    />
                  </div>
                  <button
                    onClick={() => startCall(false)}
                    className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-700 dark:text-white hover:bg-violet-600 hover:text-white transition-colors"
                    aria-label="Start audio call"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => startCall(true)}
                    className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-700 dark:text-white hover:bg-cyan-600 hover:text-white transition-colors"
                    aria-label="Start video call"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 vyro-scrollbar max-h-[54vh]">
                {messages.map((m) => {
                  const mine = m.senderId === currentUser.id;
                  const sender = userMap.get(m.senderId);
                  return (
                    <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`group max-w-[82%] rounded-2xl px-4 py-2.5 text-sm space-y-1.5 ${
                          mine
                            ? 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white'
                            : 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white'
                        }`}
                      >
                        {!mine && (
                          <p className="text-[11px] font-semibold opacity-75">{sender?.displayName || 'Member'}</p>
                        )}
                        {m.mediaUrl && m.type === 'photo' && (
                          <img src={m.mediaUrl} alt={m.text} className="rounded-xl max-h-56 object-cover" />
                        )}
                        {m.mediaUrl && m.type === 'video' && (
                          <video src={m.mediaUrl} controls className="rounded-xl max-h-56" />
                        )}
                        {m.mediaUrl && m.type === 'voice' && (
                          <audio src={m.mediaUrl} controls className="max-w-full" />
                        )}
                        <p className={m.deleted ? 'italic opacity-65' : ''}>{m.text}</p>
                        <div className="flex items-center justify-between gap-3 text-[10px] opacity-75 pt-0.5">
                          <span className="font-mono-num">
                            {timeAgo(m.createdAt)} {m.editedAt ? '· edited' : ''}
                          </span>
                          {mine && <CheckCheck className={`w-3.5 h-3.5 ${m.readBy.length > 1 ? 'text-cyan-300' : ''}`} />}
                        </div>
                        {m.reactions.length > 0 && (
                          <div className="flex gap-1 text-xs pt-0.5">
                            {m.reactions.map((r, i) => (
                              <span key={i}>{r.emoji}</span>
                            ))}
                          </div>
                        )}
                      </div>
                      {!m.deleted && (
                        <div className="flex items-center gap-2 mt-1 px-1 text-slate-400">
                          {['❤️', '👍'].map((em) => (
                            <button
                              key={em}
                              onClick={() => apiRequest(`/api/messages/${m.id}/react`, { method: 'POST', body: JSON.stringify({ emoji: em }) })}
                              className="text-xs hover:scale-125 transition-transform"
                            >
                              {em}
                            </button>
                          ))}
                          <button onClick={() => setReplyTo(m)} className="hover:text-violet-500" aria-label="Reply">
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                          {mine && (
                            <>
                              <button onClick={() => { setEditingMsg(m); setDraft(m.text); }} className="hover:text-cyan-500" aria-label="Edit">
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button onClick={() => apiRequest(`/api/messages/${m.id}`, { method: 'DELETE' })} className="hover:text-rose-500" aria-label="Delete">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {(replyTo || editingMsg) && (
                <div className="px-4 py-2 bg-violet-500/10 text-xs flex items-center justify-between text-slate-700 dark:text-slate-200">
                  <span className="truncate">
                    {editingMsg ? `Editing: ${editingMsg.text}` : `Replying to: ${replyTo?.text}`}
                  </span>
                  <button onClick={() => { setReplyTo(null); setEditingMsg(null); setDraft(''); }}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <form onSubmit={sendMessage} className="p-3.5 border-t border-slate-200 dark:border-white/10 flex items-center gap-2">
                <label className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center cursor-pointer text-slate-600 dark:text-slate-300 shrink-0">
                  <Paperclip className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*,video/*,audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) sendMedia(file).catch((err) => onNotify(err.message));
                    }}
                  />
                </label>
                <input
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    wsRef.current?.send(
                      JSON.stringify({ type: 'chat:typing', conversationId: activeId, isTyping: e.target.value.length > 0 })
                    );
                  }}
                  placeholder="Write a message..."
                  className="flex-1 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  className="w-11 h-11 rounded-xl bg-violet-600 hover:bg-violet-500 text-white flex items-center justify-center shrink-0"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* Real WebRTC Call Modal */}
      {callState !== 'idle' && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-lg flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-3xl bg-[#100D22] border border-white/15 overflow-hidden text-white p-6 space-y-5">
            <div className="text-center">
              <p className="text-xs text-cyan-400">WebRTC Signaling · {callVideo ? 'Video Call' : 'Audio Call'}</p>
              <h3 className="font-display text-2xl font-semibold mt-1">{callPeer?.name || 'Call'}</h3>
              <p className="text-xs text-white/60 mt-1">
                {callState === 'incoming' && 'Incoming call...'}
                {callState === 'calling' && 'Ringing via WebSocket signaling...'}
                {callState === 'connected' && 'Connected'}
              </p>
            </div>

            {callVideo && (
              <div className="grid grid-cols-2 gap-3 aspect-video">
                <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover rounded-2xl bg-black" />
                <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover rounded-2xl bg-slate-900" />
              </div>
            )}

            <div className="flex items-center justify-center gap-4">
              {callState === 'incoming' ? (
                <>
                  <button
                    onClick={acceptCall}
                    className="px-6 py-3 rounded-full bg-emerald-600 hover:bg-emerald-500 font-semibold text-sm flex items-center gap-2"
                  >
                    <Phone className="w-4 h-4" /> Accept
                  </button>
                  <button
                    onClick={() => endOrRejectCall('reject')}
                    className="px-6 py-3 rounded-full bg-rose-600 hover:bg-rose-500 font-semibold text-sm flex items-center gap-2"
                  >
                    <PhoneOff className="w-4 h-4" /> Reject
                  </button>
                </>
              ) : (
                <>
                  <button onClick={toggleMute} className="w-12 h-12 rounded-full bg-white/15 flex items-center justify-center" aria-label="Mute">
                    {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  </button>
                  {callVideo && (
                    <>
                      <button onClick={toggleCamera} className="w-12 h-12 rounded-full bg-white/15 flex items-center justify-center" aria-label="Toggle camera">
                        {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                      </button>
                      <button onClick={switchCamera} className="w-12 h-12 rounded-full bg-white/15 flex items-center justify-center" aria-label="Switch camera">
                        <RefreshCw className="w-5 h-5" />
                      </button>
                    </>
                  )}
                  <button onClick={() => endOrRejectCall('end')} className="w-14 h-12 rounded-full bg-rose-600 flex items-center justify-center" aria-label="End call">
                    <PhoneOff className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
