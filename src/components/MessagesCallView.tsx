import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Send,
  Phone,
  Video,
  Search,
  Paperclip,
  Mic,
  MicOff,
  VideoOff,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  RefreshCw,
  Reply,
  Trash2,
  Pencil,
  Users,
  Check,
  CheckCheck,
  X,
  FileText,
  Download,
  MapPin,
  Image as ImageIcon,
  Camera,
  ExternalLink,
  Plus,
  Loader2,
  Square,
  ArrowLeft,
} from 'lucide-react';
import { apiRequest, getAuthToken, uploadFileWithProgress } from '../lib/api';
import { timeAgo } from '../lib/i18n';
import type { ConversationItem, MessageItem, PublicUser } from '../lib/types';
import { Avatar } from './MediaElements';

interface WsPayload {
  type: string;
  [key: string]: unknown;
}

interface CallLogItem extends MessageItem {
  conversationName: string;
  peer: PublicUser | null;
  direction: 'incoming' | 'outgoing';
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCallDuration(sec = 0): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function CallAnswerIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path
        fill="currentColor"
        stroke="none"
        d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z"
      />
    </svg>
  );
}

function VideoAnswerIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2.38l4.28 2.57A1 1 0 0 0 21.8 15.33V8.67a1 1 0 0 0-1.52-.86L16 10.38V8a2 2 0 0 0-2-2H4Z" />
    </svg>
  );
}

function CallHangupIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.39.39.39 1.02 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.1-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9Z" />
    </svg>
  );
}

export function MessagesCallView({
  currentUser,
  users,
  onlineUserIds,
  wsRef,
  lastWsEvent,
  onNeedAuth,
  onNotify,
  onClearCallEvent,
}: {
  currentUser: PublicUser | null;
  users: PublicUser[];
  onlineUserIds: Set<string>;
  wsRef: React.RefObject<WebSocket | null>;
  lastWsEvent: WsPayload | null;
  onNeedAuth: () => void;
  onNotify: (msg: string) => void;
  onClearCallEvent?: () => void;
}) {
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'calls'>('chats');
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [callLogs, setCallLogs] = useState<CallLogItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [draft, setDraft] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageItem | null>(null);
  const [editingMsg, setEditingMsg] = useState<MessageItem | null>(null);
  const [typingName, setTypingName] = useState('');
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedPeers, setSelectedPeers] = useState<string[]>([]);

  // Attachment tray & Upload progress
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);

  // Location Picker Modal
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [locLabel, setLocLabel] = useState('');
  const [locAccuracy, setLocAccuracy] = useState<number | undefined>(undefined);
  const [locBusy, setLocBusy] = useState(false);

  // Voice Note Recorder (MediaRecorder)
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // File input refs
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Real WebRTC Call State
  const [callState, setCallState] = useState<'idle' | 'calling' | 'incoming' | 'connected'>('idle');
  const [callPeer, setCallPeer] = useState<{ id: string; name: string } | null>(null);
  const [callConvId, setCallConvId] = useState<string | null>(null);
  const [callVideo, setCallVideo] = useState(true);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [callDurationSec, setCallDurationSec] = useState(0);
  const callTimerRef = useRef<number | null>(null);
  const callStartedAtRef = useRef<number | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);

  const loadConversations = async () => {
    if (!currentUser) return;
    const list = await apiRequest<ConversationItem[]>('/api/conversations');
    setConversations(list);
    if (!activeId && list[0]) setActiveId(list[0].id);
  };

  const loadCallLogs = async () => {
    if (!currentUser) return;
    try {
      const res = await apiRequest<{ calls: CallLogItem[] }>('/api/calls');
      setCallLogs(res.calls);
    } catch {
      // ignore
    }
  };

  const loadMessages = async (convId: string, q = '') => {
    const query = q ? `?q=${encodeURIComponent(q)}` : '';
    const list = await apiRequest<MessageItem[]>(`/api/conversations/${convId}/messages${query}`);
    setMessages(list);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:read', conversationId: convId }));
    }
  };

  useEffect(() => {
    loadConversations().catch(() => {});
    loadCallLogs().catch(() => {});
  }, [currentUser]);

  useEffect(() => {
    if (activeId && currentUser) {
      loadMessages(activeId, searchQ).catch(() => {});
    }
  }, [activeId, searchQ, currentUser]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeId]);

  useEffect(() => {
    if (callState === 'connected') {
      callStartedAtRef.current = Date.now();
      setCallDurationSec(0);
      callTimerRef.current = window.setInterval(() => {
        if (callStartedAtRef.current) {
          setCallDurationSec(Math.floor((Date.now() - callStartedAtRef.current) / 1000));
        }
      }, 1000);
    } else if (callTimerRef.current) {
      window.clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    return () => {
      if (callTimerRef.current) window.clearInterval(callTimerRef.current);
    };
  }, [callState]);

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [callState, callVideo]);

  // Real-time WebSocket event handling (idempotent updates)
  useEffect(() => {
    if (!lastWsEvent) return;
    const t = lastWsEvent.type;
    if (t === 'chat:message' && lastWsEvent.message) {
      const msg = lastWsEvent.message as MessageItem;
      if (msg.conversationId === activeId) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      }
      if (msg.type === 'call') loadCallLogs().catch(() => {});
      loadConversations().catch(() => {});
    } else if ((t === 'chat:edit' || t === 'chat:delete' || t === 'chat:react') && lastWsEvent.message) {
      const msg = lastWsEvent.message as MessageItem;
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
    } else if (t === 'chat:typing' && lastWsEvent.conversationId === activeId) {
      if (lastWsEvent.userId !== currentUser?.id) {
        setTypingName(lastWsEvent.isTyping ? String(lastWsEvent.displayName || 'Someone') : '');
      }
    } else if (t === 'chat:delivered' && lastWsEvent.conversationId === activeId) {
      const targetUid = String(lastWsEvent.userId || '');
      if (targetUid) {
        setMessages((prev) =>
          prev.map((m) => {
            const cur = Array.isArray(m.deliveredTo) ? m.deliveredTo : [];
            return cur.includes(targetUid) ? m : { ...m, deliveredTo: [...cur, targetUid] };
          })
        );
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
      setCallConvId(lastWsEvent.conversationId ? String(lastWsEvent.conversationId) : activeId);
      setCallVideo(Boolean(lastWsEvent.video));
      pendingOfferRef.current = lastWsEvent.sdp as RTCSessionDescriptionInit;
      setCallState('incoming');
    } else if (t === 'call:answer' && pcRef.current && lastWsEvent.sdp) {
      pcRef.current
        .setRemoteDescription(new RTCSessionDescription(lastWsEvent.sdp as RTCSessionDescriptionInit))
        .catch(() => {});
      setCallState('connected');
    } else if (t === 'call:ice' && pcRef.current && lastWsEvent.candidate) {
      pcRef.current.addIceCandidate(new RTCIceCandidate(lastWsEvent.candidate as RTCIceCandidateInit)).catch(() => {});
    } else if (t === 'call:reject' || t === 'call:end') {
      cleanupCall();
      onNotify(t === 'call:reject' ? 'Call declined' : 'Call ended');
    }
  }, [lastWsEvent]);

  const recordCallMessage = async (
    targetConvId: string | null,
    kind: 'audio' | 'video',
    status: 'missed' | 'declined' | 'ended',
    durationSec = 0
  ) => {
    if (!targetConvId || !currentUser) return;
    try {
      await apiRequest(`/api/conversations/${targetConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'call',
          callInfo: { kind, status, durationSec },
          text:
            status === 'ended'
              ? `${kind === 'video' ? 'Video' : 'Voice'} call · ${formatCallDuration(durationSec)}`
              : `${kind === 'video' ? 'Video' : 'Voice'} call · ${status === 'declined' ? 'Declined' : 'No answer'}`,
        }),
      });
      loadCallLogs().catch(() => {});
    } catch {
      // ignore if conversation unavailable
    }
  };

  const cleanupCall = () => {
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    pendingOfferRef.current = null;
    callStartedAtRef.current = null;
    setCallDurationSec(0);
    setCallState('idle');
    setCallPeer(null);
    setCallConvId(null);
    setMuted(false);
    setCamOff(false);
    onClearCallEvent?.();
  };

  const setupPeerConnection = async (targetUserId: string, withVideo: boolean) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: withVideo ? { facingMode: facing } : false,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;

    let iceServers: RTCIceServer[] = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    try {
      const rtcCfg = await apiRequest<{ iceServers: RTCIceServer[] }>('/api/rtc/config');
      if (Array.isArray(rtcCfg.iceServers) && rtcCfg.iceServers.length > 0) {
        iceServers = rtcCfg.iceServers;
      }
    } catch {
      // Fall back to default public STUN servers
    }

    const pc = new RTCPeerConnection({ iceServers });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    pc.ontrack = (ev) => {
      const remoteStream = ev.streams[0];
      if (!remoteStream) return;
      remoteStreamRef.current = remoteStream;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        remoteAudioRef.current.play().catch(() => {});
      }
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({ type: 'call:ice', targetUserId, candidate: ev.candidate })
        );
      }
    };
    return pc;
  };

  const startCall = async (withVideo: boolean, targetConv?: ConversationItem | null) => {
    const conv = targetConv || conversations.find((c) => c.id === activeId) || null;
    if (!currentUser || !conv) return;
    const target = conv.participants.find((p) => p.id !== currentUser.id);
    if (!target) return onNotify('No recipient available in this conversation.');
    try {
      setCallVideo(withVideo);
      setCallPeer({ id: target.id, name: target.displayName });
      setCallConvId(conv.id);
      setCallState('calling');
      const pc = await setupPeerConnection(target.id, withVideo);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsRef.current?.send(
        JSON.stringify({
          type: 'call:offer',
          targetUserId: target.id,
          conversationId: conv.id,
          video: withVideo,
          sdp: offer,
        })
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
    const wasConnected = callState === 'connected';
    const elapsed = callStartedAtRef.current ? Math.floor((Date.now() - callStartedAtRef.current) / 1000) : 0;
    const targetConvId = callConvId || activeId;
    const isVideo = callVideo;

    if (callPeer && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: `call:${kind}`, targetUserId: callPeer.id }));
    }
    recordCallMessage(
      targetConvId,
      isVideo ? 'video' : 'audio',
      kind === 'reject' ? 'declined' : wasConnected ? 'ended' : 'missed',
      wasConnected ? elapsed : 0
    ).catch(() => {});
    cleanupCall();
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleCamera = () => {
    const next = !camOff;
    setCamOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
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

  // Real Voice Note Recording (MediaRecorder)
  const stopVoiceTimer = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };

  const startVoiceRecording = async () => {
    if (!activeId) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify('Voice recording is not supported on this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSec(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSec((s) => s + 1);
      }, 1000);
    } catch {
      onNotify('Microphone permission is needed to record voice notes.');
    }
  };

  const cancelVoiceRecording = () => {
    stopVoiceTimer();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.onstop = () => {
        mediaRecorderRef.current?.stream?.getTracks().forEach((t) => t.stop());
      };
      mediaRecorderRef.current.stop();
    }
    recordChunksRef.current = [];
    setRecording(false);
    setRecordSec(0);
  };

  const finishAndSendVoiceNote = async () => {
    const rec = mediaRecorderRef.current;
    if (!rec || !activeId) return;
    stopVoiceTimer();
    const duration = recordSec;
    rec.onstop = async () => {
      rec.stream?.getTracks().forEach((t) => t.stop());
      const blob = new Blob(recordChunksRef.current, { type: rec.mimeType || 'audio/webm' });
      const ext = blob.type.includes('mp4') ? 'm4a' : 'webm';
      const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: blob.type || 'audio/webm' });
      setRecording(false);
      setRecordSec(0);
      if (blob.size < 200) return onNotify('Voice note was too short.');
      try {
        setUploadPct(10);
        const uploaded = await uploadFileWithProgress('chat', file, (pct) => setUploadPct(pct));
        await apiRequest(`/api/conversations/${activeId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            type: 'voice',
            text: `Voice note (${formatCallDuration(duration)})`,
            mediaUrl: uploaded.url,
            fileName: file.name,
            fileSize: file.size,
            fileMime: file.type,
          }),
        });
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Failed to upload voice note.');
      } finally {
        setUploadPct(null);
      }
    };
    rec.stop();
  };

  if (!currentUser) {
    return (
      <div className="rounded-3xl p-10 text-center mu-glass space-y-4">
        <Users className="w-10 h-10 mx-auto text-cyan-500" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
          Real-time Chat, Calls, Files &amp; Location
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Sign in for real-time messaging with voice &amp; video calls, voice notes, document sharing, and GPS location pins.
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
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:typing', conversationId: activeId, isTyping: false }));
    }
  };

  const sendAttachment = async (file: File, forceType?: 'file' | 'photo' | 'video' | 'voice') => {
    if (!activeId) return;
    setShowAttachMenu(false);
    setUploadPct(5);
    try {
      const uploaded = await uploadFileWithProgress('chat', file, (pct) => setUploadPct(pct));
      const inferred =
        forceType ||
        (file.type.startsWith('image/')
          ? 'photo'
          : file.type.startsWith('video/')
            ? 'video'
            : file.type.startsWith('audio/')
              ? 'voice'
              : 'file');
      await apiRequest(`/api/conversations/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: inferred,
          text: file.name,
          mediaUrl: uploaded.url,
          fileName: file.name,
          fileSize: file.size,
          fileMime: file.type || 'application/octet-stream',
        }),
      });
      onNotify(`${inferred === 'file' ? 'Document' : 'Media'} sent.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadPct(null);
    }
  };

  const detectCurrentLocation = () => {
    if (!navigator.geolocation) {
      onNotify('GPS location is not supported in this browser. Enter coordinates manually.');
      return;
    }
    setLocBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocLat(pos.coords.latitude.toFixed(6));
        setLocLng(pos.coords.longitude.toFixed(6));
        setLocAccuracy(Math.round(pos.coords.accuracy));
        if (!locLabel) setLocLabel('Current location');
        setLocBusy(false);
      },
      () => {
        setLocBusy(false);
        onNotify('Location access denied. You can allow GPS or type coordinates manually.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const sendLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId) return;
    const lat = Number(locLat);
    const lng = Number(locLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      onNotify('Enter valid latitude (-90..90) and longitude (-180..180).');
      return;
    }
    try {
      await apiRequest(`/api/conversations/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'location',
          text: locLabel.trim() ? `Location: ${locLabel.trim()}` : 'Shared location',
          location: {
            lat,
            lng,
            label: locLabel.trim() || 'Pinned location',
            accuracy: locAccuracy,
          },
        }),
      });
      setShowLocationModal(false);
      setLocLat('');
      setLocLng('');
      setLocLabel('');
      setLocAccuracy(undefined);
      onNotify('Location sent.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send location.');
    }
  };

  const downloadFileSafe = async (mediaUrl: string, fileName: string) => {
    try {
      const token = getAuthToken();
      const res = await fetch(mediaUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fileName || 'attachment';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch {
      onNotify('Could not download file.');
    }
  };

  const createConversation = async () => {
    if (selectedPeers.length === 0) return;
    const isGroup = selectedPeers.length > 1 || Boolean(groupName.trim());
    const conv = await apiRequest<ConversationItem>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ isGroup, name: groupName.trim() || 'Me&U Group', participantIds: selectedPeers }),
    });
    setShowNewGroup(false);
    setGroupName('');
    setSelectedPeers([]);
    await loadConversations();
    setActiveId(conv.id);
    setMobileShowThread(true);
  };

  const msgPreview = (m: MessageItem | null) => {
    if (!m) return 'No messages yet';
    if (m.deleted) return 'Message deleted';
    if (m.type === 'location') return `📍 ${m.location?.label || 'Location'}`;
    if (m.type === 'file') return `📄 ${m.fileName || 'Document'}`;
    if (m.type === 'voice') return '🎤 Voice note';
    if (m.type === 'photo') return '🖼️ Photo';
    if (m.type === 'video') return '🎬 Video';
    if (m.type === 'call') return `📞 ${m.text}`;
    return m.text;
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[72vh]">
        {/* Sidebar: Chats & Calls */}
        <aside
          className={`lg:col-span-4 rounded-3xl mu-glass p-4 flex flex-col gap-3 ${
            mobileShowThread && activeConv ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">Messages</h1>
            <button
              onClick={() => setShowNewGroup(!showNewGroup)}
              className="px-3 py-1.5 rounded-xl mu-accent-bg text-xs font-medium whitespace-nowrap"
            >
              New Chat
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-white/[0.06]">
            {(['chats', 'calls'] as const).map((tabKey) => (
              <button
                key={tabKey}
                onClick={() => {
                  setSidebarTab(tabKey);
                  if (tabKey === 'calls') loadCallLogs();
                }}
                className={`py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  sidebarTab === tabKey
                    ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tabKey === 'chats' ? `Chats (${conversations.length})` : `Calls (${callLogs.length})`}
              </button>
            ))}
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
                {users
                  .filter((u) => u.id !== currentUser.id)
                  .map((u) => (
                    <label key={u.id} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedPeers.includes(u.id)}
                        onChange={() =>
                          setSelectedPeers((prev) =>
                            prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                          )
                        }
                        className="accent-[var(--mu-accent)]"
                      />
                      <span>{u.displayName}</span>
                    </label>
                  ))}
              </div>
              <button onClick={createConversation} className="w-full py-2 rounded-lg mu-accent-bg text-xs font-medium">
                Start Chat
              </button>
            </div>
          )}

          {sidebarTab === 'chats' ? (
            <div className="space-y-1.5 flex-1 overflow-y-auto mu-scrollbar">
              {conversations.map((conv) => {
                const peer = conv.participants.find((p) => p.id !== currentUser.id);
                const title = conv.isGroup ? conv.name : peer?.displayName || 'Direct Message';
                const isOnline = conv.participants.some((p) => p.id !== currentUser.id && onlineUserIds.has(p.id));
                return (
                  <button
                    key={conv.id}
                    onClick={() => {
                      setActiveId(conv.id);
                      setMobileShowThread(true);
                    }}
                    className={`w-full flex items-center gap-3 p-3 rounded-2xl text-left transition-colors ${
                      conv.id === activeId
                        ? 'bg-violet-600/15 dark:bg-violet-500/20 border border-violet-500/30'
                        : 'hover:bg-slate-100 dark:hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <Avatar
                      user={{
                        ...(peer || { displayName: title, avatarUrl: '', accentColor: '#7C3AED', isVerified: false }),
                        isOnline,
                      }}
                      size="sm"
                      showOnline
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{title}</p>
                        {conv.lastMessage && (
                          <span className="text-[11px] font-mono-num text-slate-400 shrink-0">
                            {timeAgo(conv.lastMessage.createdAt)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {msgPreview(conv.lastMessage)}
                      </p>
                    </div>
                    {conv.unreadCount > 0 && (
                      <span className="w-5 h-5 rounded-full bg-emerald-500 text-white text-[10px] font-mono-num flex items-center justify-center shrink-0">
                        {conv.unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1.5 flex-1 overflow-y-auto mu-scrollbar">
              {callLogs.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  No call history yet. Tap Phone or Video in any chat to place a call.
                </p>
              ) : (
                callLogs.map((cl) => {
                  const isMissed = cl.callInfo?.status === 'missed' || cl.callInfo?.status === 'declined';
                  const conv = conversations.find((c) => c.id === cl.conversationId) || null;
                  return (
                    <div
                      key={cl.id}
                      className="flex items-center gap-3 p-3 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/5"
                    >
                      <Avatar
                        user={cl.peer || { displayName: cl.conversationName, avatarUrl: '', accentColor: '#7C3AED', isVerified: false }}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold truncate ${isMissed ? 'text-rose-500' : 'text-slate-900 dark:text-white'}`}>
                          {cl.conversationName}
                        </p>
                        <p className="text-[11px] text-slate-500 flex items-center gap-1">
                          {isMissed ? (
                            <PhoneMissed className="w-3 h-3 text-rose-500" />
                          ) : cl.direction === 'incoming' ? (
                            <PhoneIncoming className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <PhoneOutgoing className="w-3 h-3 text-cyan-500" />
                          )}
                          <span className="truncate">{cl.text} · {timeAgo(cl.createdAt)}</span>
                        </p>
                      </div>
                      <button
                        onClick={() => startCall(cl.callInfo?.kind === 'video', conv)}
                        className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                        aria-label="Call back"
                        title={cl.callInfo?.kind === 'video' ? 'Video call back' : 'Voice call back'}
                      >
                        {cl.callInfo?.kind === 'video' ? (
                          <VideoAnswerIcon className="w-5 h-5" />
                        ) : (
                          <CallAnswerIcon className="w-5 h-5" />
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </aside>

        {/* Chat Thread */}
        <section
          className={`lg:col-span-8 rounded-3xl mu-glass flex flex-col overflow-hidden relative ${
            mobileShowThread && activeConv ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeConv ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 p-8">
              Select a conversation to start messaging, calling, or sharing files &amp; location.
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden w-8 h-8 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center shrink-0"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <Avatar
                    user={{
                      ...(activeConv.participants.find((p) => p.id !== currentUser.id) || {
                        displayName: activeConv.name,
                        avatarUrl: '',
                        accentColor: '#7C3AED',
                        isVerified: false,
                      }),
                      isOnline: activeConv.participants.some((p) => p.id !== currentUser.id && onlineUserIds.has(p.id)),
                    }}
                    size="xs"
                    showOnline
                  />
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                      {activeConv.isGroup
                        ? activeConv.name
                        : activeConv.participants.find((p) => p.id !== currentUser.id)?.displayName || 'Chat'}
                    </h2>
                    <p className="text-[11px] text-emerald-500 dark:text-emerald-400 truncate">
                      {typingName
                        ? `${typingName} is typing...`
                        : activeConv.participants.some((p) => p.id !== currentUser.id && onlineUserIds.has(p.id))
                          ? 'online'
                          : `${activeConv.participants.length} participants`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {showChatSearch ? (
                    <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-white/10">
                      <input
                        autoFocus
                        value={searchQ}
                        onChange={(e) => setSearchQ(e.target.value)}
                        placeholder="Search..."
                        className="w-24 bg-transparent text-xs text-slate-900 dark:text-white outline-none"
                      />
                      <button onClick={() => { setShowChatSearch(false); setSearchQ(''); }}>
                        <X className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setShowChatSearch(true)}
                      className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-700 dark:text-white"
                      aria-label="Search chat"
                    >
                      <Search className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() => startCall(false)}
                    className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                    aria-label="Start voice call"
                    title="Voice call"
                  >
                    <CallAnswerIcon className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    onClick={() => startCall(true)}
                    className="w-10 h-10 rounded-full bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 hover:bg-cyan-600 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                    aria-label="Start video call"
                    title="Video call"
                  >
                    <VideoAnswerIcon className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 mu-scrollbar max-h-[54vh]">
                {messages.map((m) => {
                  const mine = m.senderId === currentUser.id;
                  const sender = userMap.get(m.senderId);
                  const repliedMsg = m.replyToId ? messages.find((x) => x.id === m.replyToId) : null;

                  if (m.type === 'call') {
                    const isMissed = m.callInfo?.status === 'missed' || m.callInfo?.status === 'declined';
                    return (
                      <div key={m.id} className="flex justify-center">
                        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-200/70 dark:bg-white/[0.08] text-xs text-slate-700 dark:text-slate-200">
                          {isMissed ? (
                            <PhoneMissed className="w-3.5 h-3.5 text-rose-500" />
                          ) : m.callInfo?.kind === 'video' ? (
                            <Video className="w-3.5 h-3.5 text-cyan-500" />
                          ) : (
                            <Phone className="w-3.5 h-3.5 text-emerald-500" />
                          )}
                          <span>{m.text}</span>
                          <span className="text-[10px] opacity-60 font-mono-num">{timeAgo(m.createdAt)}</span>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`group max-w-[84%] sm:max-w-[74%] rounded-2xl px-3.5 py-2.5 text-sm space-y-1.5 ${
                          mine
                            ? 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white rounded-br-md'
                            : 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white rounded-bl-md'
                        }`}
                      >
                        {!mine && (
                          <p className="text-[11px] font-semibold opacity-75">{sender?.displayName || 'Member'}</p>
                        )}
                        {repliedMsg && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-black/15 dark:bg-black/30 border-l-2 border-cyan-300 text-[11px] opacity-85 truncate">
                            {msgPreview(repliedMsg)}
                          </div>
                        )}

                        {m.mediaUrl && m.type === 'photo' && (
                          <img
                            src={m.mediaUrl}
                            alt={m.text}
                            referrerPolicy="no-referrer"
                            className="rounded-xl max-h-60 object-cover"
                          />
                        )}
                        {m.mediaUrl && m.type === 'video' && (
                          <video src={m.mediaUrl} controls className="rounded-xl max-h-60" />
                        )}
                        {m.mediaUrl && m.type === 'voice' && (
                          <div className="min-w-[210px]">
                            <audio src={m.mediaUrl} controls className="w-full h-9" />
                          </div>
                        )}

                        {m.mediaUrl && m.type === 'file' && (
                          <div className="flex items-center gap-3 p-2.5 rounded-xl bg-black/15 dark:bg-black/25 min-w-[220px]">
                            <div className="w-10 h-10 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                              <FileText className="w-5 h-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold truncate">{m.fileName || m.text}</p>
                              <p className="text-[10px] opacity-75 font-mono-num">
                                {formatBytes(m.fileSize) || 'Document'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => downloadFileSafe(m.mediaUrl!, m.fileName || 'file')}
                              className="w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 flex items-center justify-center shrink-0"
                              aria-label="Download file"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                          </div>
                        )}

                        {m.type === 'location' && m.location && (
                          <div className="rounded-xl overflow-hidden bg-black/15 dark:bg-black/30 min-w-[230px]">
                            <div className="relative h-24 bg-gradient-to-br from-emerald-600/40 via-cyan-600/35 to-indigo-700/50 flex items-center justify-center">
                              <svg
                                className="absolute inset-0 w-full h-full opacity-25"
                                viewBox="0 0 200 100"
                                preserveAspectRatio="none"
                              >
                                <path d="M0 30 H200 M0 70 H200 M40 0 V100 M100 0 V100 M160 0 V100" stroke="white" strokeWidth="1" fill="none" />
                                <path d="M0 80 Q60 40 120 55 T200 20" stroke="#A5F3FC" strokeWidth="2.5" fill="none" />
                              </svg>
                              <div className="relative z-10 w-10 h-10 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-lg">
                                <MapPin className="w-5 h-5" />
                              </div>
                            </div>
                            <div className="p-2.5 space-y-1.5">
                              <p className="text-xs font-semibold">{m.location.label || 'Shared location'}</p>
                              <p className="text-[10px] font-mono-num opacity-80">
                                {m.location.lat.toFixed(5)}, {m.location.lng.toFixed(5)}
                                {m.location.accuracy ? ` (±${m.location.accuracy}m)` : ''}
                              </p>
                              <a
                                href={`https://www.google.com/maps?q=${encodeURIComponent(`${m.location.lat},${m.location.lng}`)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-[11px] font-semibold"
                              >
                                Open in Maps <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                        )}

                        {m.type !== 'file' && m.type !== 'location' && (
                          <p className={m.deleted ? 'italic opacity-65' : 'break-words'}>{m.text}</p>
                        )}

                        <div className="flex items-center justify-between gap-3 text-[10px] opacity-75 pt-0.5">
                          <span className="font-mono-num">
                            {timeAgo(m.createdAt)} {m.editedAt ? '· edited' : ''}
                          </span>
                          {mine && (
                            m.readBy.length > 1 ? (
                              <CheckCheck className="w-3.5 h-3.5 text-cyan-300" aria-label="Read" />
                            ) : (m.deliveredTo?.length || 0) > 1 ? (
                              <CheckCheck className="w-3.5 h-3.5 text-white/75" aria-label="Delivered" />
                            ) : (
                              <Check className="w-3.5 h-3.5 text-white/60" aria-label="Sent" />
                            )
                          )}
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
                          {['❤️', '👍', '😂'].map((em) => (
                            <button
                              key={em}
                              onClick={() =>
                                apiRequest(`/api/messages/${m.id}/react`, {
                                  method: 'POST',
                                  body: JSON.stringify({ emoji: em }),
                                })
                              }
                              className="text-xs hover:scale-125 transition-transform"
                            >
                              {em}
                            </button>
                          ))}
                          <button onClick={() => setReplyTo(m)} className="hover:opacity-80" aria-label="Reply">
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                          {mine && m.type === 'text' && (
                            <button
                              onClick={() => {
                                setEditingMsg(m);
                                setDraft(m.text);
                              }}
                              className="hover:text-cyan-500"
                              aria-label="Edit"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {mine && (
                            <button
                              onClick={() => apiRequest(`/api/messages/${m.id}`, { method: 'DELETE' })}
                              className="hover:text-rose-500"
                              aria-label="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {/* Upload Progress Strip */}
              {uploadPct !== null && (
                <div className="px-4 py-2 bg-violet-500/10 flex items-center gap-2 text-xs mu-accent-text">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Uploading attachment... {uploadPct}%</span>
                </div>
              )}

              {/* Reply / Edit Banner */}
              {(replyTo || editingMsg) && (
                <div className="px-4 py-2 bg-violet-500/10 text-xs flex items-center justify-between text-slate-700 dark:text-slate-200">
                  <span className="truncate">
                    {editingMsg ? `Editing: ${editingMsg.text}` : `Replying to: ${msgPreview(replyTo)}`}
                  </span>
                  <button
                    onClick={() => {
                      setReplyTo(null);
                      setEditingMsg(null);
                      setDraft('');
                    }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Attachment Tray */}
              {showAttachMenu && (
                <div className="mx-3 mb-2 p-3 rounded-2xl mu-glass-elevated grid grid-cols-4 gap-2 text-center mu-enter">
                  <button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/10"
                  >
                    <span className="w-10 h-10 rounded-full bg-indigo-500 text-white flex items-center justify-center">
                      <FileText className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">Document</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/10"
                  >
                    <span className="w-10 h-10 rounded-full bg-pink-500 text-white flex items-center justify-center">
                      <ImageIcon className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">Gallery</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/10"
                  >
                    <span className="w-10 h-10 rounded-full bg-cyan-500 text-white flex items-center justify-center">
                      <Camera className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowLocationModal(true);
                    }}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/10"
                  >
                    <span className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                      <MapPin className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">Location</span>
                  </button>
                </div>
              )}

              {/* Hidden file inputs */}
              <input
                ref={docInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.json,.zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) sendAttachment(file, 'file');
                }}
              />
              <input
                ref={mediaInputRef}
                type="file"
                accept="image/*,video/*,audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) sendAttachment(file);
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) sendAttachment(file, 'photo');
                }}
              />

              {/* Composer Bar (Text / Voice Note / Attachments) */}
              {recording ? (
                <div className="p-3 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 bg-rose-500/10">
                  <button
                    type="button"
                    onClick={cancelVoiceRecording}
                    className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-500 flex items-center justify-center"
                    aria-label="Cancel voice note"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <div className="flex items-center gap-2 text-sm font-mono-num text-rose-500 font-semibold">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                    <span>Recording {formatCallDuration(recordSec)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={finishAndSendVoiceNote}
                    className="px-4 h-10 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Square className="w-3.5 h-3.5 fill-white" /> Send
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={sendMessage}
                  className="p-3 border-t border-slate-200 dark:border-white/10 flex items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setShowAttachMenu((o) => !o)}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      showAttachMenu
                        ? 'mu-accent-bg'
                        : 'bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                    }`}
                    aria-label="Attach file, media, or location"
                  >
                    {showAttachMenu ? <Plus className="w-4 h-4 rotate-45 transition-transform" /> : <Paperclip className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLocationModal(true)}
                    className="hidden sm:flex w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 items-center justify-center shrink-0"
                    aria-label="Send location"
                    title="Send location"
                  >
                    <MapPin className="w-4 h-4" />
                  </button>
                  <input
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      if (wsRef.current?.readyState === WebSocket.OPEN) {
                        wsRef.current.send(
                          JSON.stringify({
                            type: 'chat:typing',
                            conversationId: activeId,
                            isTyping: e.target.value.length > 0,
                          })
                        );
                      }
                    }}
                    placeholder="Message..."
                    className="flex-1 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 text-sm text-slate-900 dark:text-white"
                  />
                  {draft.trim() ? (
                    <button
                      type="submit"
                      className="w-11 h-11 rounded-xl mu-accent-bg flex items-center justify-center shrink-0"
                      aria-label="Send message"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startVoiceRecording}
                      className="w-11 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shrink-0"
                      aria-label="Record voice note"
                      title="Hold/tap to record voice note"
                    >
                      <Mic className="w-4 h-4" />
                    </button>
                  )}
                </form>
              )}
            </>
          )}
        </section>
      </div>

      {/* Location Share Modal */}
      {showLocationModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={sendLocation}
            className="w-full max-w-md rounded-3xl mu-glass-elevated p-6 space-y-4 mu-enter"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <MapPin className="w-5 h-5 text-emerald-500" /> Share Location
              </h3>
              <button type="button" onClick={() => setShowLocationModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <button
              type="button"
              onClick={detectCurrentLocation}
              disabled={locBusy}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {locBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className="w-4 h-4" />}
              {locBusy ? 'Getting GPS location...' : 'Use My Current GPS Location'}
            </button>

            <input
              value={locLabel}
              onChange={(e) => setLocLabel(e.target.value)}
              placeholder="Place label (e.g. Home, Office, Meetup point)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <input
                value={locLat}
                onChange={(e) => setLocLat(e.target.value)}
                placeholder="Latitude (28.6139)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm font-mono-num text-slate-900 dark:text-white"
              />
              <input
                value={locLng}
                onChange={(e) => setLocLng(e.target.value)}
                placeholder="Longitude (77.2090)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm font-mono-num text-slate-900 dark:text-white"
              />
            </div>

            {locAccuracy && (
              <p className="text-[11px] text-emerald-500 font-mono-num">GPS accuracy: ±{locAccuracy} meters</p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLocationModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-xs font-semibold text-slate-800 dark:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold"
              >
                Send Location Pin
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Real WebRTC Voice & Video Call Modal (Portaled so parent transforms/filters never clip controls) */}
      {callState !== 'idle' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] h-[100dvh] w-screen bg-[#080712] text-white flex flex-col overflow-hidden">
            {/* Hidden audio output ensures normal voice calls always play remote audio */}
            <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

            {/* Top Call Header */}
            <div className="shrink-0 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3 px-5 text-center bg-gradient-to-b from-black/70 to-transparent z-10">
              <p className="text-xs font-semibold tracking-wide text-cyan-400 uppercase">
                Me&amp;U {callVideo ? 'Video Call' : 'Voice Call'}
              </p>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold text-white truncate mt-0.5">
                {callPeer?.name || 'Call'}
              </h3>
              <p className="text-sm font-mono-num text-white/75 mt-1">
                {callState === 'incoming' && (callVideo ? 'Incoming video call...' : 'Incoming voice call...')}
                {callState === 'calling' && 'Ringing...'}
                {callState === 'connected' && formatCallDuration(callDurationSec)}
              </p>
            </div>

            {/* Center Stage (Video PiP or Voice Avatar) */}
            <div className="flex-1 min-h-0 relative px-4 flex items-center justify-center overflow-hidden">
              {callVideo ? (
                <div className="relative w-full h-full max-w-4xl max-h-full rounded-3xl overflow-hidden bg-slate-950 border border-white/10">
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className="w-full h-full object-cover bg-black"
                  />
                  {callState !== 'connected' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-[#130E2A]/80 to-[#080712]/90">
                      <div className="w-24 h-24 rounded-full mu-accent-gradient flex items-center justify-center shadow-2xl animate-pulse">
                        <VideoAnswerIcon className="w-11 h-11 text-white" />
                      </div>
                      <p className="text-sm text-white/80">
                        {callState === 'incoming' ? 'Tap green button to answer' : 'Connecting video...'}
                      </p>
                    </div>
                  )}
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-24 sm:w-36 aspect-[3/4] object-cover rounded-2xl bg-slate-900 border-2 border-white/30 shadow-2xl absolute bottom-3 right-3"
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-5">
                  <div className="relative">
                    {callState === 'incoming' && (
                      <span className="absolute -inset-4 rounded-full bg-emerald-500/25 animate-ping" />
                    )}
                    <div className="relative w-32 h-32 rounded-full bg-gradient-to-tr from-violet-600 via-fuchsia-500 to-cyan-500 flex items-center justify-center shadow-2xl">
                      <CallAnswerIcon className="w-14 h-14 text-white" />
                    </div>
                  </div>
                  <p className="text-sm text-white/75">
                    {callState === 'incoming'
                      ? 'Tap green button to answer'
                      : callState === 'calling'
                        ? 'Waiting for answer...'
                        : 'Voice call connected'}
                  </p>
                </div>
              )}
            </div>

            {/* Pinned Bottom Call Controls Dock (Always Visible) */}
            <div className="shrink-0 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] px-5 bg-gradient-to-t from-black/90 via-[#0C091C]/95 to-transparent">
              {callState === 'incoming' ? (
                <div className="flex items-center justify-center gap-12 sm:gap-20">
                  <div className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      onClick={() => endOrRejectCall('reject')}
                      className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-xl shadow-rose-600/40 ring-4 ring-rose-500/25 flex items-center justify-center shrink-0 transition-transform"
                      aria-label="Decline call"
                      title="Decline / Kaato"
                    >
                      <CallHangupIcon className="w-7 h-7 text-white" />
                    </button>
                    <span className="text-xs font-semibold text-rose-300">Decline</span>
                  </div>

                  <div className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      onClick={acceptCall}
                      className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-white shadow-xl shadow-emerald-500/40 ring-4 ring-emerald-400/30 flex items-center justify-center shrink-0 animate-bounce transition-transform"
                      aria-label="Accept call"
                      title="Accept / Uthao"
                    >
                      {callVideo ? (
                        <VideoAnswerIcon className="w-7 h-7 text-white" />
                      ) : (
                        <CallAnswerIcon className="w-7 h-7 text-white" />
                      )}
                    </button>
                    <span className="text-xs font-semibold text-emerald-300">Accept</span>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-center gap-5 sm:gap-7">
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleMute}
                      className={`w-14 h-14 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        muted ? 'bg-rose-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                      }`}
                      aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                    >
                      {muted ? <MicOff className="w-6 h-6 text-white" /> : <Mic className="w-6 h-6 text-white" />}
                    </button>
                    <span className="text-[11px] font-medium text-white/75">{muted ? 'Unmute' : 'Mute'}</span>
                  </div>

                  {callVideo && (
                    <>
                      <div className="flex flex-col items-center gap-1.5">
                        <button
                          type="button"
                          onClick={toggleCamera}
                          className={`w-14 h-14 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                            camOff ? 'bg-rose-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                          }`}
                          aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                        >
                          {camOff ? <VideoOff className="w-6 h-6 text-white" /> : <Video className="w-6 h-6 text-white" />}
                        </button>
                        <span className="text-[11px] font-medium text-white/75">{camOff ? 'Cam On' : 'Cam Off'}</span>
                      </div>

                      <div className="flex flex-col items-center gap-1.5">
                        <button
                          type="button"
                          onClick={switchCamera}
                          className="w-14 h-14 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 transition-colors"
                          aria-label="Flip camera"
                        >
                          <RefreshCw className="w-6 h-6 text-white" />
                        </button>
                        <span className="text-[11px] font-medium text-white/75">Flip</span>
                      </div>
                    </>
                  )}

                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => endOrRejectCall('end')}
                      className="w-16 h-14 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-xl shadow-rose-600/40 flex items-center justify-center shrink-0 transition-transform"
                      aria-label="End call"
                      title="End call / Kaato"
                    >
                      <CallHangupIcon className="w-7 h-7 text-white" />
                    </button>
                    <span className="text-[11px] font-semibold text-rose-300">End</span>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
