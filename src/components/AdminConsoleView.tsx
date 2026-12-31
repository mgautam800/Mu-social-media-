import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldAlert,
  Server,
  HardDrive,
  Users,
  Flag,
  Trash2,
  Check,
  KeyRound,
  Smartphone,
  ArrowLeft,
  Lock,
  Loader2,
  RefreshCw,
  Bell,
  Bug,
  MessageSquareWarning,
  BadgeCheck,
  Sparkles,
  Search,
  Eye,
  Snowflake,
  X,
  CheckCircle2,
  XCircle,
  MessageSquare,
  MessageCircle,
  Pencil,
  EyeOff,
  Save,
  History,
} from 'lucide-react';
import { apiRequest, getAdminToken, setAdminToken } from '../lib/api';
import type { PostItem, PublicUser, ReelItem, StoryItem, VideoItem } from '../lib/types';

interface AdminStatus {
  envConfigured: boolean;
  envPasswordConfigured?: boolean;
  envPinConfigured?: boolean;
  claimed: boolean;
  hasClaimedPassword?: boolean;
  passwordConfigured?: boolean;
  passwordSource?: 'custom' | 'env' | 'none';
  pinConfigured: boolean;
  needsClaim: boolean;
  needsSetup: boolean;
  maskedMobile: string | null;
  smsWebhookConfigured: boolean;
}

interface EnrichedAdminUser extends PublicUser {
  email?: string;
  riskScore: number;
  riskLevel: 'low' | 'medium' | 'high';
  riskFlags: string[];
  commentsCount: number;
  likesCount: number;
  subscriptionsCount: number;
  flaggedCount: number;
  idVerification?: {
    status: 'none' | 'pending' | 'verified' | 'rejected';
    docType?: string;
    fullName?: string;
    last4?: string;
    documentUrl?: string | null;
    note?: string;
    submittedAt?: string;
    reviewedAt?: string | null;
  };
}

interface AdminAlert {
  id: string;
  severity: 'high' | 'critical';
  type: 'adult_content' | 'fake_account' | 'bug' | 'complaint' | 'id_verification';
  userId: string;
  username: string;
  displayName: string;
  contentType?: 'video' | 'reel' | 'post' | 'story';
  contentId?: string;
  contentPreview?: string;
  reason: string;
  engine?: string;
  status: 'open' | 'reviewed' | 'resolved';
  createdAt: string;
}

interface AdminTicket {
  id: string;
  userId: string;
  category: 'support' | 'bug' | 'complaint';
  severity: 'low' | 'medium' | 'high';
  subject: string;
  message: string;
  adminReply?: string | null;
  status: 'open' | 'in_progress' | 'resolved' | 'dismissed';
  createdAt: string;
  user?: PublicUser | null;
}

interface AdminMessageRow {
  id: string;
  conversationId: string;
  conversationName: string;
  isGroup?: boolean;
  senderId: string;
  senderName: string;
  senderUsername: string;
  text: string;
  mediaUrl?: string | null;
  deleted?: boolean;
  editedAt?: string | null;
  createdAt: string;
}

interface AdminCommentRow {
  id: string;
  targetType: 'video' | 'reel' | 'post';
  contentId: string;
  contentTitle: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  text: string;
  hidden?: boolean;
  createdAt: string;
}

interface UserActivityDetail {
  user: EnrichedAdminUser & {
    dateOfBirth?: string | null;
    emailVerified?: boolean;
    ageVerified18Plus?: boolean;
    monetizationEnabled?: boolean;
    membershipPriceInr?: number;
    premiumTier?: 'free' | 'plus' | 'one';
    accountType?: 'personal' | 'creator' | 'business';
    risk?: { score: number; level: string; flags: string[] };
  };
  comments: { id: string; text: string; targetType: string; targetId: string; targetTitle: string; hidden?: boolean; createdAt: string }[];
  likes: { targetType: string; targetId: string; title: string }[];
  subscriptions: { id: string; creatorName: string; tier: string; priceInr: number; status: string }[];
  followers: PublicUser[];
  following: PublicUser[];
  flaggedUploads: { type: 'video' | 'reel' | 'post' | 'story'; id: string; title: string; reason?: string | null }[];
  messages?: {
    id: string;
    conversationId: string;
    conversationName: string;
    text: string;
    mediaUrl?: string | null;
    deleted?: boolean;
    createdAt: string;
  }[];
}

interface AdminOverview {
  metrics: {
    users: number;
    videos: number;
    reels: number;
    stories: number;
    posts: number;
    messages?: number;
    comments?: number;
    liveNow: number;
    openReports: number;
    openAlerts?: number;
    openBugs?: number;
    openComplaints?: number;
    pendingVerifications?: number;
    frozenUsers?: number;
    highRiskUsers?: number;
    onlineSockets: number;
  };
  storage: { uploadsMb: number; dbKb: number; fileCount: number };
  server: { nodeVersion: string; platform: string; memoryMb: number; uptimeSec: number };
  users: EnrichedAdminUser[];
  alerts?: AdminAlert[];
  tickets?: AdminTicket[];
  reports: { id: string; targetType: string; targetId: string; reason: string; status: string; createdAt: string }[];
  videos: VideoItem[];
  reels: ReelItem[];
  posts?: PostItem[];
  stories?: StoryItem[];
  settings: {
    allowRegistrations: boolean;
    maxUploadMb: number;
    maintenanceMode: boolean;
    indianPrivacyNoticeEnabled: boolean;
  };
  auditLogs: { id: string; action: string; detail: string; createdAt: string }[];
}

type AdminTab = 'overview' | 'users' | 'verify' | 'bugs' | 'complaints' | 'messages' | 'comments' | 'content' | 'settings';

export function AdminConsoleView({
  onNotify,
  onBackToSettings,
  wsRef,
  lastWsEvent,
}: {
  onNotify: (msg: string) => void;
  onBackToSettings?: () => void;
  wsRef?: React.RefObject<WebSocket | null>;
  lastWsEvent?: { type: string; [key: string]: unknown } | null;
}) {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Setup state (first-run PIN + mobile + optional admin password)
  const [setupPin, setSetupPin] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  const [setupMobile, setSetupMobile] = useState('');
  const [setupPassword, setSetupPassword] = useState('');

  // Dual Unlock state: Access PIN + Admin Password (required gate)
  const [unlockMode, setUnlockMode] = useState<'pin_password' | 'pin_otp'>('pin_password');
  const [adminPassword, setAdminPassword] = useState('');
  const [step, setStep] = useState<'credentials' | 'otp'>('credentials');
  const [pin, setPin] = useState('');
  const [mobile, setMobile] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [maskedTarget, setMaskedTarget] = useState<string | null>(null);
  const [showPinInput, setShowPinInput] = useState(false);
  const [showPwInput, setShowPwInput] = useState(false);
  const [showNextPw, setShowNextPw] = useState(false);

  // Rotate PIN / Mobile / Password inside unlocked console
  const [nextPin, setNextPin] = useState('');
  const [nextMobile, setNextMobile] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [updateMsg, setUpdateMsg] = useState('');

  // Upgraded Console Tabs & Moderation State
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'high_risk' | 'frozen' | 'suspended' | 'id_pending' | 'verified' | 'flagged'>('all');
  const [inspectingUser, setInspectingUser] = useState<UserActivityDetail | null>(null);
  const [inspectError, setInspectError] = useState('');
  const [inspectBusy, setInspectBusy] = useState(false);
  const [inspectListTab, setInspectListTab] = useState<'activity' | 'followers' | 'following' | 'messages' | 'edit'>('activity');
  const [editUserDraft, setEditUserDraft] = useState<{
    displayName: string;
    bio: string;
    isVerified: boolean;
    emailVerified: boolean;
    ageVerified18Plus: boolean;
    monetizationEnabled: boolean;
    membershipPriceInr: number;
    premiumTier: 'free' | 'plus' | 'one';
    accountType: 'personal' | 'creator' | 'business';
  } | null>(null);
  const [userSaveBusy, setUserSaveBusy] = useState(false);

  const [adminMessages, setAdminMessages] = useState<AdminMessageRow[]>([]);
  const [msgSearch, setMsgSearch] = useState('');
  const [msgBusy, setMsgBusy] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');

  const [adminComments, setAdminComments] = useState<AdminCommentRow[]>([]);
  const [commentSearch, setCommentSearch] = useState('');
  const [commentHiddenOnly, setCommentHiddenOnly] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [editingCommentKey, setEditingCommentKey] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');

  const [contentEditTarget, setContentEditTarget] = useState<{
    type: 'video' | 'reel' | 'post' | 'story';
    id: string;
    text: string;
    description: string;
    moderationStatus: 'safe' | 'blurred' | 'blocked';
    visibility: string;
  } | null>(null);
  const [contentSaveBusy, setContentSaveBusy] = useState(false);

  const [aiReport, setAiReport] = useState<{ engine: string; summary: string; recommendedActions: string[] } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [verifyNotes, setVerifyNotes] = useState<Record<string, string>>({});
  const [popupAlert, setPopupAlert] = useState<AdminAlert | null>(null);

  const loadStatusAndData = async () => {
    const st = await apiRequest<AdminStatus>('/api/admin/status');
    setStatus(st);
    const tok = getAdminToken();
    if (tok) {
      try {
        const data = await apiRequest<AdminOverview>('/api/admin/overview', {}, true);
        setOverview(data);
        if (wsRef?.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'admin:auth', token: tok }));
        }
      } catch {
        setAdminToken(null);
        setOverview(null);
      }
    }
  };

  useEffect(() => {
    loadStatusAndData().catch(() => {});
  }, []);

  useEffect(() => {
    if (!lastWsEvent || !overview) return;
    if (lastWsEvent.type === 'admin:alert' && lastWsEvent.alert) {
      const incoming = lastWsEvent.alert as AdminAlert;
      setPopupAlert(incoming);
      loadStatusAndData().catch(() => {});
    }
  }, [lastWsEvent]);

  const fetchAdminMessages = async (q = msgSearch) => {
    if (!getAdminToken()) return;
    setMsgBusy(true);
    try {
      const data = await apiRequest<{ messages: AdminMessageRow[] }>(
        `/api/admin/messages?q=${encodeURIComponent(q.trim())}`,
        {},
        true
      );
      setAdminMessages(data.messages || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load messages.');
    } finally {
      setMsgBusy(false);
    }
  };

  const fetchAdminComments = async (q = commentSearch, hiddenOnly = commentHiddenOnly) => {
    if (!getAdminToken()) return;
    setCommentBusy(true);
    try {
      const data = await apiRequest<{ comments: AdminCommentRow[] }>(
        `/api/admin/comments?q=${encodeURIComponent(q.trim())}&hidden=${hiddenOnly ? 'true' : 'false'}`,
        {},
        true
      );
      setAdminComments(data.comments || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load comments.');
    } finally {
      setCommentBusy(false);
    }
  };

  useEffect(() => {
    if (!overview) return;
    if (activeTab === 'messages') fetchAdminMessages(msgSearch).catch(() => {});
    if (activeTab === 'comments') fetchAdminComments(commentSearch, commentHiddenOnly).catch(() => {});
  }, [activeTab, Boolean(overview)]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    const cleanPin = setupPin.replace(/\D/g, '');
    if (cleanPin.length < 4 || cleanPin.length > 8) {
      setError('Admin PIN must be 4 to 8 numeric digits (6 digits recommended).');
      return;
    }
    if (cleanPin !== setupPinConfirm.replace(/\D/g, '')) {
      setError('PIN entries do not match.');
      return;
    }
    if (!status?.envPasswordConfigured && (!setupPassword || setupPassword.length < 8)) {
      setError('Admin password is required (minimum 8 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; maskedMobile: string | null }>('/api/admin/setup-pin', {
        method: 'POST',
        body: JSON.stringify({
          pin: cleanPin,
          mobile: setupMobile.trim() || undefined,
          password: setupPassword || undefined,
        }),
      });
      setAdminToken(res.token);
      setSetupPin('');
      setSetupPinConfirm('');
      setSetupMobile('');
      setSetupPassword('');
      onNotify(`Admin Access PIN + Password configured.`);
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Admin credentials.');
    } finally {
      setBusy(false);
    }
  };

  const loginWithPinAndPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    const cleanPin = pin.replace(/\D/g, '');
    if (status?.pinConfigured && !cleanPin) {
      setError('Please enter your Access PIN Code.');
      return;
    }
    if (status?.passwordConfigured && !adminPassword) {
      setError('Please enter your Admin Password.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ pin: cleanPin, password: adminPassword }),
      });
      setAdminToken(res.token);
      setPin('');
      setAdminPassword('');
      onNotify('Admin Console unlocked.');
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect Access PIN or Admin Password.');
    } finally {
      setBusy(false);
    }
  };

  const requestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const res = await apiRequest<{
        challengeId: string;
        maskedMobile: string;
        expiresInSec: number;
        smsDelivery: 'sms_webhook' | 'preview';
        previewOtp?: string;
      }>('/api/admin/otp/request', {
        method: 'POST',
        body: JSON.stringify({ pin: pin.replace(/\D/g, ''), mobile }),
      });
      setChallengeId(res.challengeId);
      setMaskedTarget(res.maskedMobile);
      setPreviewOtp(res.previewOtp || null);
      setOtp('');
      setStep('otp');
      if (res.smsDelivery === 'sms_webhook') {
        setInfo(`6-digit OTP sent via SMS to ${res.maskedMobile}. Valid for 5 minutes.`);
      } else {
        setInfo(`6-digit OTP generated for ${res.maskedMobile}. Live SMS gateway is not connected yet — use the preview code below.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect Admin PIN or mobile number.');
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/admin/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, otp: otp.replace(/\D/g, '') }),
      });
      setAdminToken(res.token);
      setPin('');
      setOtp('');
      setPreviewOtp(null);
      setStep('credentials');
      onNotify('Admin Console unlocked via PIN + Mobile OTP.');
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleLockConsole = async () => {
    try {
      if (getAdminToken()) {
        await apiRequest('/api/admin/logout', { method: 'POST' }, true);
      }
    } catch {
      // clear locally even if network fails
    }
    setAdminToken(null);
    setOverview(null);
    setStep('credentials');
    setPreviewOtp(null);
    setOtp('');
    setPin('');
    setUpdateMsg('');
    onNotify('Admin Console locked.');
  };

  const updateAdminSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setUpdateMsg('');
    const cleanPin = nextPin.replace(/\D/g, '');
    const cleanMobile = nextMobile.trim();
    const cleanPassword = nextPassword;
    if (!cleanPin && !cleanMobile && !cleanPassword) {
      setError('Enter a new PIN, mobile number, or admin password to update.');
      return;
    }
    if (cleanPin && (cleanPin.length < 4 || cleanPin.length > 8)) {
      setError('New PIN must be 4 to 8 numeric digits.');
      return;
    }
    if (cleanPassword && cleanPassword.length < 8) {
      setError('New admin password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ maskedMobile: string; passwordSource?: 'custom' | 'env' | 'none' }>(
        '/api/admin/security/update',
        {
          method: 'POST',
          body: JSON.stringify({
            pin: cleanPin || undefined,
            mobile: cleanMobile || undefined,
            password: cleanPassword || undefined,
          }),
        },
        true
      );
      setNextPin('');
      setNextMobile('');
      setNextPassword('');
      const msg = cleanPassword
        ? 'New Admin Password saved! Now you can unlock with Access PIN + this new password.'
        : `Admin access updated (${res.maskedMobile}).`;
      setUpdateMsg(msg);
      onNotify(msg);
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Admin access.');
    } finally {
      setBusy(false);
    }
  };

  const revertToEnvPassword = async () => {
    setError('');
    setUpdateMsg('');
    setBusy(true);
    try {
      await apiRequest('/api/admin/security/update', { method: 'POST', body: JSON.stringify({ clearCustomPassword: true }) }, true);
      setUpdateMsg('Reverted to MU_ADMIN_PASSWORD environment secret.');
      onNotify('Reverted to environment secret password.');
      await loadStatusAndData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revert password.');
    } finally {
      setBusy(false);
    }
  };

  if (!overview) {
    return (
      <div className="max-w-md mx-auto space-y-4 mu-enter">
        {onBackToSettings && (
          <button
            onClick={onBackToSettings}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:opacity-80 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Settings
          </button>
        )}

        <div className="rounded-3xl p-7 mu-glass-elevated space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2.5 mb-1">
                <div className="w-10 h-10 rounded-2xl mu-accent-soft mu-accent-text flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <span className="mu-brand-wordmark text-2xl leading-none">
                  Me<span className="mu-brand-amp">&amp;</span>U
                </span>
              </div>
              <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
                {status?.needsSetup ? 'Set Up Admin Access' : 'Admin Console'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {status?.needsSetup
                  ? 'Create your numeric Access PIN and Admin Password to secure the console.'
                  : unlockMode === 'pin_password'
                    ? 'Unlock securely using your Access PIN + Admin Password.'
                    : step === 'credentials'
                      ? `Enter your Access PIN and registered mobile number${status?.maskedMobile ? ` (${status.maskedMobile})` : ''} to get a 6-digit OTP.`
                      : `Enter the 6-digit OTP sent to ${maskedTarget || status?.maskedMobile || 'your mobile number'}.`}
              </p>
            </div>
          </div>

          {!status?.needsSetup && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setUnlockMode('pin_password');
                  setStep('credentials');
                  setError('');
                  setInfo('');
                }}
                className={`py-2 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                  unlockMode === 'pin_password'
                    ? 'mu-accent-bg shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Lock className="w-3.5 h-3.5" /> PIN + Password
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnlockMode('pin_otp');
                  setStep('credentials');
                  setError('');
                  setInfo('');
                }}
                className={`py-2 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                  unlockMode === 'pin_otp'
                    ? 'mu-accent-bg shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> PIN + Mobile OTP
              </button>
            </div>
          )}

          {status?.needsSetup ? (
            <form onSubmit={handleSetup} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Access PIN Code (4–8 numeric digits)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={setupPin}
                    onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter numeric PIN"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm tracking-widest font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Confirm Access PIN
                </label>
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={setupPinConfirm}
                  onChange={(e) => setSetupPinConfirm(e.target.value.replace(/\D/g, ''))}
                  placeholder="Re-enter PIN"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm tracking-widest font-mono-num text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Admin Password (required, min 8 chars)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required={!status?.envPasswordConfigured}
                    type="password"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Create strong admin password"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Admin Mobile Number (optional, for alerts)
                </label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={setupMobile}
                    onChange={(e) => setSetupMobile(e.target.value)}
                    placeholder="+91 9876543210"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

              <button
                disabled={busy}
                type="submit"
                className="w-full py-2.5 rounded-xl mu-accent-gradient text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Save PIN &amp; Password
              </button>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                Stored hashed on server with scrypt. Locks automatically after setup.
              </p>
            </form>
          ) : unlockMode === 'pin_password' ? (
            <form onSubmit={loginWithPinAndPassword} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Access PIN Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required={Boolean(status?.pinConfigured)}
                    type={showPinInput ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter numeric Access PIN"
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm tracking-widest font-mono-num text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPinInput((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    aria-label={showPinInput ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showPinInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Admin Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required={Boolean(status?.passwordConfigured)}
                    type={showPwInput ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Enter Admin Password"
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwInput((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    aria-label={showPwInput ? 'Hide password' : 'Show password'}
                  >
                    {showPwInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-400 font-medium">
                  {error}
                </div>
              )}

              <button
                disabled={busy}
                type="submit"
                className="w-full py-2.5 rounded-xl mu-accent-bg text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Unlock Admin Console
              </button>

              <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  Active: {status?.passwordSource === 'custom' ? 'Custom password' : 'Environment secret'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setUnlockMode('pin_otp');
                    setStep('credentials');
                    setError('');
                  }}
                  className="mu-accent-text font-semibold hover:underline"
                >
                  Forgot password? Use OTP
                </button>
              </div>
            </form>
          ) : step === 'credentials' ? (
            <form onSubmit={requestOtp} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Admin PIN Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter Admin PIN"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm tracking-widest font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Registered Mobile Number
                </label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder={status?.maskedMobile || 'Enter mobile number'}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

              <button
                disabled={busy}
                type="submit"
                className="w-full py-2.5 rounded-xl mu-accent-bg text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Verify PIN &amp; Send OTP
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-3">
              {info && (
                <div className="rounded-xl p-3 bg-cyan-500/10 border border-cyan-500/20 text-xs text-cyan-700 dark:text-cyan-300 space-y-1.5">
                  <p>{info}</p>
                  {previewOtp && (
                    <p className="font-mono-num text-sm font-bold tracking-[0.25em] text-slate-900 dark:text-white">
                      OTP: {previewOtp}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  6-Digit Mobile OTP
                </label>
                <input
                  required
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="• • • • • •"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-center text-lg tracking-[0.35em] font-mono-num text-slate-900 dark:text-white"
                />
              </div>

              {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

              <button
                disabled={busy || otp.length !== 6}
                type="submit"
                className="w-full py-2.5 rounded-xl mu-accent-gradient text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Verify OTP &amp; Unlock
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => { setStep('credentials'); setError(''); setPreviewOtp(null); }}
                  className="text-slate-500 hover:opacity-80"
                >
                  Change PIN / Mobile
                </button>
                <button
                  type="button"
                  onClick={() => requestOtp()}
                  className="mu-accent-text inline-flex items-center gap-1 hover:underline"
                >
                  <RefreshCw className="w-3 h-3" /> Resend OTP
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const suspendUser = async (id: string) => {
    await apiRequest(`/api/admin/users/${id}/suspend`, { method: 'POST' }, true);
    onNotify('User suspension status updated.');
    loadStatusAndData().catch(() => {});
    if (inspectingUser?.user.id === id) setInspectingUser(null);
  };

  const freezeUser = async (id: string, frozen: boolean) => {
    await apiRequest(`/api/admin/users/${id}/freeze`, { method: 'POST', body: JSON.stringify({ frozen }) }, true);
    onNotify(frozen ? 'Account frozen.' : 'Account unfrozen.');
    loadStatusAndData().catch(() => {});
    if (inspectingUser?.user.id === id) {
      inspectUser(id).catch(() => {});
    }
  };

  const deleteFakeUser = async (u: { id: string; username: string }) => {
    try {
      await apiRequest(`/api/admin/users/${u.id}`, { method: 'DELETE' }, true);
      onNotify(`Removed account @${u.username}.`);
      setInspectingUser(null);
      loadStatusAndData().catch(() => {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete account.');
    }
  };

  const inspectUser = async (id: string) => {
    setInspectBusy(true);
    setInspectError('');
    setInspectListTab('activity');
    try {
      const data = await apiRequest<UserActivityDetail>(`/api/admin/users/${id}/activity`, {}, true);
      setInspectingUser(data);
      setEditUserDraft({
        displayName: data.user.displayName || '',
        bio: data.user.bio || '',
        isVerified: Boolean(data.user.isVerified),
        emailVerified: Boolean(data.user.emailVerified),
        ageVerified18Plus: Boolean(data.user.ageVerified18Plus),
        monetizationEnabled: Boolean(data.user.monetizationEnabled),
        membershipPriceInr: Number(data.user.membershipPriceInr || 0),
        premiumTier: data.user.premiumTier || 'free',
        accountType: data.user.accountType || (data.user.isCreator ? 'creator' : 'personal'),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load user profile.';
      setInspectError(msg);
      onNotify(msg);
    } finally {
      setInspectBusy(false);
    }
  };

  const saveUserEdits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingUser || !editUserDraft) return;
    setUserSaveBusy(true);
    try {
      await apiRequest(
        `/api/admin/users/${inspectingUser.user.id}`,
        { method: 'PATCH', body: JSON.stringify(editUserDraft) },
        true
      );
      onNotify(`Saved changes for @${inspectingUser.user.username}.`);
      await Promise.all([loadStatusAndData(), inspectUser(inspectingUser.user.id)]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save user changes.');
    } finally {
      setUserSaveBusy(false);
    }
  };

  const saveAdminMessageEdit = async (id: string) => {
    const text = editingMsgText.trim();
    if (!text) return;
    try {
      await apiRequest(`/api/admin/messages/${id}`, { method: 'PATCH', body: JSON.stringify({ text }) }, true);
      setEditingMsgId(null);
      setEditingMsgText('');
      onNotify('Message updated.');
      await fetchAdminMessages(msgSearch);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update message.');
    }
  };

  const toggleCensorMessage = async (id: string, deleted: boolean) => {
    try {
      await apiRequest(`/api/admin/messages/${id}`, { method: 'PATCH', body: JSON.stringify({ deleted }) }, true);
      onNotify(deleted ? 'Message removed by moderation.' : 'Message restored.');
      await fetchAdminMessages(msgSearch);
      if (inspectingUser) inspectUser(inspectingUser.user.id).catch(() => {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to moderate message.');
    }
  };

  const deleteAdminMessage = async (id: string) => {
    try {
      await apiRequest(`/api/admin/messages/${id}`, { method: 'DELETE' }, true);
      onNotify('Message permanently deleted.');
      await fetchAdminMessages(msgSearch);
      loadStatusAndData().catch(() => {});
      if (inspectingUser) inspectUser(inspectingUser.user.id).catch(() => {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  const saveAdminCommentEdit = async (row: { targetType: string; contentId: string; id: string }) => {
    const text = editingCommentText.trim();
    if (!text) return;
    try {
      await apiRequest(
        `/api/admin/comments/${row.targetType}/${row.contentId}/${row.id}`,
        { method: 'PATCH', body: JSON.stringify({ text }) },
        true
      );
      setEditingCommentKey(null);
      setEditingCommentText('');
      onNotify('Comment updated.');
      await fetchAdminComments(commentSearch, commentHiddenOnly);
      if (inspectingUser) inspectUser(inspectingUser.user.id).catch(() => {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update comment.');
    }
  };

  const toggleHideAdminComment = async (row: { targetType: string; contentId: string; id: string; hidden?: boolean }) => {
    try {
      await apiRequest(
        `/api/admin/comments/${row.targetType}/${row.contentId}/${row.id}`,
        { method: 'PATCH', body: JSON.stringify({ hidden: !row.hidden }) },
        true
      );
      onNotify(row.hidden ? 'Comment unhidden.' : 'Comment hidden.');
      if (activeTab === 'comments') await fetchAdminComments(commentSearch, commentHiddenOnly);
      if (inspectingUser) inspectUser(inspectingUser.user.id).catch(() => {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update comment visibility.');
    }
  };

  const deleteAdminComment = async (row: { targetType: string; contentId: string; id: string }) => {
    try {
      await apiRequest(`/api/admin/comments/${row.targetType}/${row.contentId}/${row.id}`, { method: 'DELETE' }, true);
      onNotify('Comment deleted.');
      if (activeTab === 'comments') await fetchAdminComments(commentSearch, commentHiddenOnly);
      loadStatusAndData().catch(() => {});
      if (inspectingUser) inspectUser(inspectingUser.user.id).catch(() => {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete comment.');
    }
  };

  const saveContentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contentEditTarget) return;
    setContentSaveBusy(true);
    try {
      const payload: Record<string, string> = { moderationStatus: contentEditTarget.moderationStatus };
      if (contentEditTarget.type === 'video') {
        payload.title = contentEditTarget.text;
        payload.description = contentEditTarget.description;
        payload.visibility = contentEditTarget.visibility;
      } else if (contentEditTarget.type === 'reel') {
        payload.caption = contentEditTarget.text;
        payload.privacy = contentEditTarget.visibility;
      } else if (contentEditTarget.type === 'post') {
        payload.text = contentEditTarget.text;
      } else {
        payload.caption = contentEditTarget.text;
      }
      await apiRequest(
        `/api/admin/content/${contentEditTarget.type}/${contentEditTarget.id}`,
        { method: 'PATCH', body: JSON.stringify(payload) },
        true
      );
      onNotify(`${contentEditTarget.type.toUpperCase()} updated.`);
      setContentEditTarget(null);
      await loadStatusAndData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save content changes.');
    } finally {
      setContentSaveBusy(false);
    }
  };

  const runAiScan = async () => {
    setAiBusy(true);
    try {
      const res = await apiRequest<{ engine: string; summary: string; recommendedActions: string[] }>(
        '/api/admin/ai/analyze-users',
        { method: 'POST' },
        true
      );
      setAiReport(res);
      onNotify('AI risk scan complete.');
    } catch {
      onNotify('AI analysis failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const reviewVerification = async (userId: string, decision: 'verified' | 'rejected') => {
    await apiRequest(
      `/api/admin/verifications/${userId}/review`,
      { method: 'POST', body: JSON.stringify({ decision, note: verifyNotes[userId] || '' }) },
      true
    );
    onNotify(decision === 'verified' ? 'ID approved — badge granted.' : 'ID verification rejected.');
    loadStatusAndData().catch(() => {});
  };

  const updateTicket = async (id: string, statusVal: AdminTicket['status']) => {
    await apiRequest(
      `/api/admin/tickets/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status: statusVal, adminReply: replyDrafts[id] || undefined }),
      },
      true
    );
    onNotify('Ticket updated and user notified.');
    setReplyDrafts((prev) => ({ ...prev, [id]: '' }));
    loadStatusAndData().catch(() => {});
  };

  const resolveAlert = async (id: string) => {
    await apiRequest(`/api/admin/alerts/${id}/resolve`, { method: 'POST', body: JSON.stringify({ status: 'resolved' }) }, true);
    if (popupAlert?.id === id) setPopupAlert(null);
    loadStatusAndData().catch(() => {});
  };

  const resolveReport = async (id: string) => {
    await apiRequest(`/api/admin/reports/${id}/resolve`, { method: 'POST', body: JSON.stringify({ status: 'resolved' }) }, true);
    onNotify('Report resolved.');
    loadStatusAndData().catch(() => {});
  };

  const deleteContent = async (type: 'video' | 'reel' | 'post' | 'story', id: string) => {
    const res = await apiRequest<{ unfrozen?: boolean }>(`/api/admin/content/${type}/${id}`, { method: 'DELETE' }, true);
    onNotify(res.unfrozen ? 'Flagged content removed — user auto-unfrozen.' : 'Content removed.');
    loadStatusAndData().catch(() => {});
  };

  const toggleSetting = async (key: keyof AdminOverview['settings'], val: boolean) => {
    await apiRequest('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ [key]: val }) }, true);
    loadStatusAndData().catch(() => {});
  };

  const alerts = overview.alerts || [];
  const openAlerts = alerts.filter((a) => a.status === 'open');
  const tickets = overview.tickets || [];
  const bugTickets = tickets.filter((t) => t.category === 'bug');
  const complaintTickets = tickets.filter((t) => t.category === 'complaint');
  const verificationUsers = overview.users.filter((u) => (u.idVerification?.status || 'none') !== 'none');

  const filteredUsers = overview.users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    const matchText =
      !q ||
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q);
    if (!matchText) return false;
    if (userFilter === 'high_risk') return u.riskLevel === 'high' || u.riskScore >= 50;
    if (userFilter === 'frozen') return Boolean(u.frozen);
    if (userFilter === 'suspended') return Boolean(u.suspended);
    if (userFilter === 'id_pending') return u.idVerification?.status === 'pending';
    if (userFilter === 'verified') return Boolean(u.isVerified);
    if (userFilter === 'flagged') return u.flaggedCount > 0;
    return true;
  });

  const flaggedVideos = overview.videos.filter((v) => v.isAdultFlagged);
  const flaggedReels = overview.reels.filter((r) => r.isAdultFlagged);
  const flaggedPosts = (overview.posts || []).filter((p) => p.isAdultFlagged);
  const flaggedStories = (overview.stories || []).filter((s) => s.isAdultFlagged);
  const totalFlaggedCount = flaggedVideos.length + flaggedReels.length + flaggedPosts.length + flaggedStories.length;

  const tabItems: { id: AdminTab; label: string; badge?: number }[] = [
    { id: 'overview', label: 'Overview & Alerts', badge: openAlerts.length },
    { id: 'users', label: 'Users & AI Filter', badge: overview.metrics.highRiskUsers || 0 },
    { id: 'verify', label: 'ID Verify', badge: overview.metrics.pendingVerifications || 0 },
    { id: 'messages', label: 'Messages', badge: overview.metrics.messages || 0 },
    { id: 'comments', label: 'Comments', badge: overview.metrics.comments || 0 },
    { id: 'bugs', label: 'Bugs', badge: overview.metrics.openBugs || 0 },
    { id: 'complaints', label: 'Complaints', badge: overview.metrics.openComplaints || 0 },
    { id: 'content', label: 'Content & Reports', badge: totalFlaggedCount + overview.metrics.openReports },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <div className="space-y-5 mu-enter">
      {/* Real-time Admin Popup Alert (portaled outside mu-enter transform container) */}
      {popupAlert &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-3xl bg-[#1A0E1A] border border-rose-500/50 text-white p-6 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-full bg-rose-600/25 text-rose-400 flex items-center justify-center animate-pulse">
                    <Bell className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-rose-400">
                      Live Safety Alert · {popupAlert.type.replace('_', ' ')}
                    </p>
                    <h3 className="font-display text-lg font-semibold">
                      {popupAlert.displayName} (@{popupAlert.username})
                    </h3>
                  </div>
                </div>
                <button onClick={() => setPopupAlert(null)} className="text-white/60 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
              {popupAlert.contentPreview && (
                <p className="text-xs bg-white/10 rounded-xl p-3 font-mono-num">
                  “{popupAlert.contentPreview}”
                </p>
              )}
              <p className="text-xs text-rose-200 leading-relaxed">{popupAlert.reason}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                {popupAlert.contentType && popupAlert.contentId && (
                  <button
                    onClick={async () => {
                      await deleteContent(popupAlert.contentType!, popupAlert.contentId!);
                      setPopupAlert(null);
                    }}
                    className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold"
                  >
                    Delete Flagged Content
                  </button>
                )}
                <button
                  onClick={() => resolveAlert(popupAlert.id)}
                  className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold"
                >
                  Mark Reviewed
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* User Activity Inspector Modal (portaled to document.body so it always opens centered on screen) */}
      {(inspectingUser || inspectBusy) &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => {
              if (!inspectBusy) setInspectingUser(null);
            }}
            className="fixed inset-0 z-[9990] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[88vh] overflow-y-auto mu-scrollbar rounded-3xl bg-white dark:bg-[#120F24] border border-slate-200 dark:border-white/15 p-6 space-y-5 shadow-2xl"
            >
              {inspectBusy && !inspectingUser ? (
                <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-300">
                  <Loader2 className="w-6 h-6 animate-spin mu-accent-text" />
                  <p className="text-xs font-medium">Loading user profile &amp; activity...</p>
                </div>
              ) : inspectingUser ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        {inspectingUser.user.displayName}
                        {inspectingUser.user.isVerified && <BadgeCheck className="w-5 h-5 text-cyan-400" />}
                        <span className="text-sm font-normal text-slate-500">@{inspectingUser.user.username}</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {inspectingUser.user.email} · Risk Score:{' '}
                        <span className={`font-semibold ${inspectingUser.user.risk?.level === 'high' ? 'text-rose-500' : 'text-emerald-500'}`}>
                          {inspectingUser.user.risk?.score ?? 0}/100
                        </span>{' '}
                        · DOB: {inspectingUser.user.dateOfBirth || 'Not set'} · ID:{' '}
                        {inspectingUser.user.idVerification?.status || 'none'}
                      </p>
                      {inspectingUser.user.bio && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{inspectingUser.user.bio}</p>
                      )}
                    </div>
                    <button
                      onClick={() => setInspectingUser(null)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10"
                      aria-label="Close user inspector"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {inspectingUser.user.risk?.flags && inspectingUser.user.risk.flags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {inspectingUser.user.risk.flags.map((f) => (
                        <span key={f} className="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-500 text-[11px] font-medium">
                          {f}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => freezeUser(inspectingUser.user.id, !inspectingUser.user.frozen)}
                      className="px-3.5 py-1.5 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Snowflake className="w-3.5 h-3.5" /> {inspectingUser.user.frozen ? 'Unfreeze' : 'Freeze Account'}
                    </button>
                    <button
                      onClick={() => suspendUser(inspectingUser.user.id)}
                      className="px-3.5 py-1.5 rounded-xl bg-rose-500/20 text-rose-500 text-xs font-semibold"
                    >
                      {inspectingUser.user.suspended ? 'Restore Account' : 'Suspend Account'}
                    </button>
                    {inspectingUser.user.role !== 'admin' && (
                      <button
                        onClick={() => deleteFakeUser(inspectingUser.user)}
                        className="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove Fake User
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                    <button
                      type="button"
                      onClick={() => setInspectListTab('activity')}
                      className={`p-2.5 rounded-2xl transition-colors ${inspectListTab === 'activity' ? 'bg-violet-600/20 ring-1 ring-violet-500' : 'bg-slate-100 dark:bg-white/5'}`}
                    >
                      <p className="text-[11px] text-slate-500">Activity</p>
                      <p className="text-base font-mono-num font-semibold text-slate-900 dark:text-white">
                        {inspectingUser.comments.length}C / {inspectingUser.likes.length}L
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectListTab('messages')}
                      className={`p-2.5 rounded-2xl transition-colors ${inspectListTab === 'messages' ? 'bg-violet-600/20 ring-1 ring-violet-500' : 'bg-slate-100 dark:bg-white/5 hover:bg-violet-500/10'}`}
                    >
                      <p className="text-[11px] text-slate-500">Messages</p>
                      <p className="text-base font-mono-num font-semibold text-slate-900 dark:text-white">
                        {(inspectingUser.messages || []).length}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectListTab('followers')}
                      className={`p-2.5 rounded-2xl transition-colors ${inspectListTab === 'followers' ? 'bg-violet-600/20 ring-1 ring-violet-500' : 'bg-slate-100 dark:bg-white/5 hover:bg-violet-500/10'}`}
                    >
                      <p className="text-[11px] text-slate-500">Followers</p>
                      <p className="text-base font-mono-num font-semibold text-slate-900 dark:text-white">{inspectingUser.followers.length}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectListTab('following')}
                      className={`p-2.5 rounded-2xl transition-colors ${inspectListTab === 'following' ? 'bg-violet-600/20 ring-1 ring-violet-500' : 'bg-slate-100 dark:bg-white/5 hover:bg-violet-500/10'}`}
                    >
                      <p className="text-[11px] text-slate-500">Following</p>
                      <p className="text-base font-mono-num font-semibold text-slate-900 dark:text-white">{inspectingUser.following.length}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectListTab('edit')}
                      className={`p-2.5 rounded-2xl transition-colors ${inspectListTab === 'edit' ? 'bg-cyan-600/20 ring-1 ring-cyan-500' : 'bg-slate-100 dark:bg-white/5 hover:bg-cyan-500/10'}`}
                    >
                      <p className="text-[11px] text-cyan-500 font-semibold">Edit User</p>
                      <Pencil className="w-4 h-4 mx-auto mt-0.5 text-cyan-500" />
                    </button>
                  </div>

                  {inspectListTab === 'edit' && editUserDraft && (
                    <form onSubmit={saveUserEdits} className="space-y-3 rounded-2xl bg-slate-100/70 dark:bg-white/[0.04] p-4 text-xs">
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Display Name</label>
                          <input
                            value={editUserDraft.displayName}
                            onChange={(e) => setEditUserDraft((d) => (d ? { ...d, displayName: e.target.value } : d))}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-white/10 text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Account Type</label>
                          <select
                            value={editUserDraft.accountType}
                            onChange={(e) =>
                              setEditUserDraft((d) =>
                                d ? { ...d, accountType: e.target.value as 'personal' | 'creator' | 'business' } : d
                              )
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#1C1736] text-slate-900 dark:text-white"
                          >
                            <option value="personal">Personal</option>
                            <option value="creator">Creator</option>
                            <option value="business">Business</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">Bio</label>
                        <textarea
                          rows={2}
                          value={editUserDraft.bio}
                          onChange={(e) => setEditUserDraft((d) => (d ? { ...d, bio: e.target.value } : d))}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-white/10 text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Premium Tier</label>
                          <select
                            value={editUserDraft.premiumTier}
                            onChange={(e) =>
                              setEditUserDraft((d) =>
                                d ? { ...d, premiumTier: e.target.value as 'free' | 'plus' | 'one' } : d
                              )
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#1C1736] text-slate-900 dark:text-white"
                          >
                            <option value="free">Free</option>
                            <option value="plus">Plus</option>
                            <option value="one">One</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Membership Price (INR)</label>
                          <input
                            type="number"
                            min={0}
                            value={editUserDraft.membershipPriceInr}
                            onChange={(e) =>
                              setEditUserDraft((d) => (d ? { ...d, membershipPriceInr: Number(e.target.value || 0) } : d))
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-white/10 text-slate-900 dark:text-white font-mono-num"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {(
                          [
                            ['isVerified', 'Blue Verified Badge'],
                            ['emailVerified', 'Email Verified'],
                            ['ageVerified18Plus', '18+ Age Verified'],
                            ['monetizationEnabled', 'Monetization Enabled'],
                          ] as const
                        ).map(([k, lbl]) => (
                          <label key={k} className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={editUserDraft[k]}
                              onChange={(e) => setEditUserDraft((d) => (d ? { ...d, [k]: e.target.checked } : d))}
                              className="accent-[var(--mu-accent)] w-4 h-4"
                            />
                            <span>{lbl}</span>
                          </label>
                        ))}
                      </div>
                      <div className="flex justify-end pt-1">
                        <button
                          disabled={userSaveBusy}
                          type="submit"
                          className="px-4 py-2 rounded-xl mu-accent-gradient font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          {userSaveBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                          Save User Changes
                        </button>
                      </div>
                    </form>
                  )}

                  {inspectListTab === 'messages' && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-slate-500 uppercase">
                        Recent Sent Messages ({(inspectingUser.messages || []).length})
                      </h4>
                      <div className="max-h-60 overflow-y-auto space-y-1.5 mu-scrollbar">
                        {(inspectingUser.messages || []).map((m) => (
                          <div key={m.id} className="p-2.5 rounded-xl bg-slate-100 dark:bg-white/5 flex items-start justify-between gap-2 text-xs">
                            <div className="min-w-0 flex-1">
                              <p className={`text-slate-900 dark:text-white ${m.deleted ? 'italic opacity-60' : ''}`}>{m.text}</p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {m.conversationName} · {new Date(m.createdAt).toLocaleString()}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleCensorMessage(m.id, !m.deleted)}
                                className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-500 font-semibold"
                              >
                                {m.deleted ? 'Restore' : 'Censor'}
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteAdminMessage(m.id)}
                                className="px-2 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-semibold"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        ))}
                        {(inspectingUser.messages || []).length === 0 && (
                          <p className="text-xs text-slate-500">No messages sent by this user.</p>
                        )}
                      </div>
                    </div>
                  )}

                  {inspectListTab === 'followers' && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-slate-500 uppercase">Followers ({inspectingUser.followers.length})</h4>
                      <div className="max-h-60 overflow-y-auto space-y-1.5 mu-scrollbar">
                        {inspectingUser.followers.map((fu) => (
                          <button
                            key={fu.id}
                            type="button"
                            onClick={() => inspectUser(fu.id)}
                            className="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-violet-500/10 flex items-center justify-between text-xs text-left"
                          >
                            <span className="font-semibold text-slate-900 dark:text-white">{fu.displayName} <span className="font-normal text-slate-400">@{fu.username}</span></span>
                            <span className="mu-accent-text font-medium">Open Profile →</span>
                          </button>
                        ))}
                        {inspectingUser.followers.length === 0 && <p className="text-xs text-slate-500">No followers yet.</p>}
                      </div>
                    </div>
                  )}

                  {inspectListTab === 'following' && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-slate-500 uppercase">Following ({inspectingUser.following.length})</h4>
                      <div className="max-h-60 overflow-y-auto space-y-1.5 mu-scrollbar">
                        {inspectingUser.following.map((fu) => (
                          <button
                            key={fu.id}
                            type="button"
                            onClick={() => inspectUser(fu.id)}
                            className="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-violet-500/10 flex items-center justify-between text-xs text-left"
                          >
                            <span className="font-semibold text-slate-900 dark:text-white">{fu.displayName} <span className="font-normal text-slate-400">@{fu.username}</span></span>
                            <span className="mu-accent-text font-medium">Open Profile →</span>
                          </button>
                        ))}
                        {inspectingUser.following.length === 0 && <p className="text-xs text-slate-500">Not following anyone yet.</p>}
                      </div>
                    </div>
                  )}

                  {inspectListTab === 'activity' && (
                    <>
                      {inspectingUser.flaggedUploads.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-xs font-semibold text-rose-500 uppercase">Flagged Adult Uploads</h4>
                          {inspectingUser.flaggedUploads.map((f) => (
                            <div key={f.id} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-2 text-xs">
                              <div>
                                <p className="font-semibold text-slate-900 dark:text-white">{f.type.toUpperCase()}: {f.title}</p>
                                <p className="text-rose-400">{f.reason}</p>
                              </div>
                              <button
                                onClick={async () => {
                                  await deleteContent(f.type, f.id);
                                  inspectUser(inspectingUser.user.id).catch(() => {});
                                }}
                                className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold shrink-0"
                              >
                                Delete
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold text-slate-500 uppercase">All Comments ({inspectingUser.comments.length})</h4>
                        <div className="max-h-52 overflow-y-auto space-y-1.5 mu-scrollbar">
                          {inspectingUser.comments.map((c) => (
                            <div key={c.id} className="p-2.5 rounded-xl bg-slate-100 dark:bg-white/5 flex items-start justify-between gap-2 text-xs">
                              <div className="min-w-0 flex-1">
                                <p className={`text-slate-900 dark:text-white ${c.hidden ? 'opacity-60 italic' : ''}`}>{c.text}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  on {c.targetType}: {c.targetTitle} {c.hidden ? '· Hidden' : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => toggleHideAdminComment({ targetType: c.targetType, contentId: c.targetId, id: c.id, hidden: c.hidden })}
                                  className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-500 font-semibold"
                                >
                                  {c.hidden ? 'Unhide' : 'Hide'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteAdminComment({ targetType: c.targetType, contentId: c.targetId, id: c.id })}
                                  className="px-2 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-semibold"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          ))}
                          {inspectingUser.comments.length === 0 && <p className="text-xs text-slate-500">No comments by this user.</p>}
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <h4 className="text-xs font-semibold text-slate-500 uppercase">Likes ({inspectingUser.likes.length})</h4>
                          <div className="max-h-36 overflow-y-auto space-y-1 mu-scrollbar">
                            {inspectingUser.likes.map((l, i) => (
                              <p key={i} className="text-xs text-slate-700 dark:text-slate-300 truncate">
                                • [{l.targetType}] {l.title}
                              </p>
                            ))}
                            {inspectingUser.likes.length === 0 && <p className="text-xs text-slate-500">No likes yet.</p>}
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <h4 className="text-xs font-semibold text-slate-500 uppercase">Subscriptions ({inspectingUser.subscriptions.length})</h4>
                          <div className="max-h-36 overflow-y-auto space-y-1 mu-scrollbar">
                            {inspectingUser.subscriptions.map((s) => (
                              <p key={s.id} className="text-xs text-slate-700 dark:text-slate-300">
                                • {s.creatorName} ({s.tier}, ₹{s.priceInr}, {s.status})
                              </p>
                            ))}
                            {inspectingUser.subscriptions.length === 0 && <p className="text-xs text-slate-500">No subscriptions.</p>}
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </>
              ) : null}
            </div>
          </div>,
          document.body
        )}

      {/* Edit Content Modal (Video / Reel / Post / Story) */}
      {contentEditTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setContentEditTarget(null)}
            className="fixed inset-0 z-[9995] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <form
              onSubmit={saveContentEdit}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#120F24] border border-slate-200 dark:border-white/15 p-6 space-y-4 shadow-2xl text-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white capitalize">
                  Edit {contentEditTarget.type}
                </h3>
                <button type="button" onClick={() => setContentEditTarget(null)} className="text-slate-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  {contentEditTarget.type === 'video' ? 'Title' : contentEditTarget.type === 'post' ? 'Post Text' : 'Caption'}
                </label>
                <textarea
                  rows={3}
                  value={contentEditTarget.text}
                  onChange={(e) => setContentEditTarget((c) => (c ? { ...c, text: e.target.value } : c))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white"
                />
              </div>
              {contentEditTarget.type === 'video' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={contentEditTarget.description}
                    onChange={(e) => setContentEditTarget((c) => (c ? { ...c, description: e.target.value } : c))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white"
                  />
                </div>
              )}
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Moderation Status</label>
                  <select
                    value={contentEditTarget.moderationStatus}
                    onChange={(e) =>
                      setContentEditTarget((c) =>
                        c ? { ...c, moderationStatus: e.target.value as 'safe' | 'blurred' | 'blocked' } : c
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#1C1736] text-slate-900 dark:text-white"
                  >
                    <option value="safe">Safe (Visible)</option>
                    <option value="blurred">Blurred (18+ Shield)</option>
                    <option value="blocked">Blocked (Hidden)</option>
                  </select>
                </div>
                {(contentEditTarget.type === 'video' || contentEditTarget.type === 'reel') && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {contentEditTarget.type === 'video' ? 'Visibility' : 'Privacy'}
                    </label>
                    <select
                      value={contentEditTarget.visibility}
                      onChange={(e) => setContentEditTarget((c) => (c ? { ...c, visibility: e.target.value } : c))}
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#1C1736] text-slate-900 dark:text-white"
                    >
                      {contentEditTarget.type === 'video' ? (
                        <>
                          <option value="public">Public</option>
                          <option value="unlisted">Unlisted</option>
                          <option value="private">Private</option>
                          <option value="scheduled">Scheduled</option>
                        </>
                      ) : (
                        <>
                          <option value="everyone">Everyone</option>
                          <option value="followers">Followers</option>
                          <option value="close_friends">Close Friends</option>
                          <option value="only_me">Only Me</option>
                        </>
                      )}
                    </select>
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setContentEditTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300 font-semibold"
                >
                  Cancel
                </button>
                <button
                  disabled={contentSaveBusy}
                  type="submit"
                  className="px-4 py-2 rounded-xl mu-accent-bg font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {contentSaveBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save Changes
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {inspectError && (
        <div className="rounded-xl p-3 bg-rose-500/15 border border-rose-500/30 text-xs text-rose-500 flex items-center justify-between">
          <span>{inspectError}</span>
          <button onClick={() => setInspectError('')}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Me&amp;U Admin Console
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            18+ Safety Shield · Follower Activity · ID Verify · Bugs &amp; Complaints ({overview.server.nodeVersion})
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => loadStatusAndData().catch(() => {})}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl mu-glass text-xs font-medium text-slate-800 dark:text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {onBackToSettings && (
            <button
              onClick={onBackToSettings}
              className="px-4 py-2 rounded-xl mu-glass text-xs font-medium text-slate-800 dark:text-white"
            >
              Settings
            </button>
          )}
          <button
            onClick={handleLockConsole}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 text-rose-500 text-xs font-semibold transition-colors"
          >
            <Lock className="w-3.5 h-3.5" /> Lock &amp; Sign Out
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {tabItems.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
              activeTab === t.id
                ? 'mu-accent-bg'
                : 'mu-glass text-slate-700 dark:text-slate-300 hover:border-violet-500/40'
            }`}
          >
            <span>{t.label}</span>
            {t.badge !== undefined && t.badge > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-num ${
                  activeTab === t.id ? 'bg-white/25 text-white' : 'bg-rose-500 text-white'
                }`}
              >
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB: OVERVIEW & ALERTS */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl p-4 mu-glass">
              <p className="text-xs text-slate-500 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Total Users</p>
              <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">{overview.metrics.users}</p>
            </div>
            <div className="rounded-2xl p-4 mu-glass">
              <p className="text-xs text-rose-500 flex items-center gap-1.5"><Bell className="w-3.5 h-3.5" /> Open Safety Alerts</p>
              <p className="font-mono-num text-2xl font-semibold text-rose-500 mt-1">{openAlerts.length}</p>
            </div>
            <div className="rounded-2xl p-4 mu-glass">
              <p className="text-xs text-amber-500 flex items-center gap-1.5"><Snowflake className="w-3.5 h-3.5" /> Frozen / High-Risk</p>
              <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">
                {overview.metrics.frozenUsers || 0} / {overview.metrics.highRiskUsers || 0}
              </p>
            </div>
            <div className="rounded-2xl p-4 mu-glass">
              <p className="text-xs text-cyan-500 flex items-center gap-1.5"><BadgeCheck className="w-3.5 h-3.5" /> ID Pending</p>
              <p className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-white mt-1">
                {overview.metrics.pendingVerifications || 0}
              </p>
            </div>
          </div>

          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-rose-500" /> Instant Alerts Feed
            </h2>
            <div className="space-y-2">
              {alerts.map((a) => (
                <div
                  key={a.id}
                  className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
                    a.status === 'open'
                      ? 'bg-rose-500/10 border-rose-500/30'
                      : 'bg-slate-100/60 dark:bg-white/[0.03] border-slate-200 dark:border-white/10 opacity-75'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      [{a.type.toUpperCase()}] {a.displayName} (@{a.username})
                      {a.engine ? <span className="text-[10px] text-slate-400 ml-2">{a.engine}</span> : null}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5">{a.reason}</p>
                    {a.contentPreview && <p className="text-[11px] text-slate-400 mt-0.5 truncate">Preview: “{a.contentPreview}”</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {a.contentType && a.contentId && (
                      <button
                        onClick={() => deleteContent(a.contentType!, a.contentId!)}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold"
                      >
                        Delete Content
                      </button>
                    )}
                    {a.status === 'open' && (
                      <button
                        onClick={() => resolveAlert(a.id)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {alerts.length === 0 && <p className="text-xs text-slate-500">No safety alerts yet. AI shield is watching all uploads.</p>}
            </div>
          </section>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl p-4 mu-glass">
              <p className="text-xs text-slate-500 flex items-center gap-1.5"><HardDrive className="w-3.5 h-3.5" /> Uploads Storage</p>
              <p className="font-mono-num text-xl font-semibold text-slate-900 dark:text-white mt-1">{overview.storage.uploadsMb} MB ({overview.storage.fileCount} files)</p>
            </div>
            <div className="rounded-2xl p-4 mu-glass">
              <p className="text-xs text-slate-500 flex items-center gap-1.5"><Server className="w-3.5 h-3.5" /> Server Memory</p>
              <p className="font-mono-num text-xl font-semibold text-slate-900 dark:text-white mt-1">{overview.server.memoryMb} MB · {overview.metrics.onlineSockets} online</p>
            </div>
            <div className="rounded-2xl p-4 mu-glass">
              <p className="text-xs text-slate-500 flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5" /> Chat Messages</p>
              <p className="font-mono-num text-xl font-semibold text-slate-900 dark:text-white mt-1">{overview.metrics.messages ?? 0}</p>
            </div>
            <div className="rounded-2xl p-4 mu-glass">
              <p className="text-xs text-slate-500 flex items-center gap-1.5"><MessageCircle className="w-3.5 h-3.5" /> Comments</p>
              <p className="font-mono-num text-xl font-semibold text-slate-900 dark:text-white mt-1">{overview.metrics.comments ?? 0}</p>
            </div>
          </div>

          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-500" /> Admin Audit Log
            </h2>
            <div className="max-h-56 overflow-y-auto space-y-1.5 mu-scrollbar text-xs">
              {overview.auditLogs.slice(0, 20).map((log) => (
                <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-slate-200/60 dark:border-white/5">
                  <span className="text-slate-800 dark:text-slate-200">
                    <span className="font-mono-num font-semibold mu-accent-text">{log.action}</span> · {log.detail}
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono-num">{new Date(log.createdAt).toLocaleString()}</span>
                </div>
              ))}
              {overview.auditLogs.length === 0 && <p className="text-slate-500">No audit entries yet.</p>}
            </div>
          </section>
        </div>
      )}

      {/* TAB: USERS & AI FILTER */}
      {activeTab === 'users' && (
        <section className="rounded-3xl p-5 mu-glass space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, @username, or email..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <button
              disabled={aiBusy}
              onClick={runAiScan}
              className="px-4 py-2 rounded-xl mu-accent-gradient text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              AI Fake Account Scan
            </button>
          </div>

          {aiReport && (
            <div className="p-4 rounded-2xl bg-violet-500/10 border border-violet-500/25 space-y-2 text-xs">
              <p className="font-semibold mu-accent-text">
                AI Analysis ({aiReport.engine === 'gemini' ? 'Gemini AI' : 'Smart Risk Rules'})
              </p>
              <p className="text-slate-700 dark:text-slate-200">{aiReport.summary}</p>
              <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                {aiReport.recommendedActions.map((act, i) => <li key={i}>{act}</li>)}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All'],
                ['high_risk', 'High Risk / Fake'],
                ['flagged', 'Adult Flagged'],
                ['frozen', 'Frozen'],
                ['suspended', 'Suspended'],
                ['id_pending', 'ID Pending'],
                ['verified', 'ID Verified'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setUserFilter(k)}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold ${
                  userFilter === k ? 'mu-accent-bg' : 'bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[700px]">
              <thead className="text-slate-500 border-b border-slate-200 dark:border-white/10">
                <tr>
                  <th className="text-left py-2">User</th>
                  <th className="text-center py-2">AI Risk</th>
                  <th className="text-center py-2">Activity (C/L/S)</th>
                  <th className="text-center py-2">Followers</th>
                  <th className="text-center py-2">Status</th>
                  <th className="text-right py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => inspectUser(u.id)}
                        className="text-left group"
                      >
                        <p className="font-semibold text-slate-900 dark:text-white group-hover:opacity-80 flex items-center gap-1 transition-colors">
                          {u.displayName}
                          {u.isVerified && <BadgeCheck className="w-3.5 h-3.5 text-cyan-400" />}
                        </p>
                        <p className="text-[11px] text-slate-400">@{u.username}</p>
                      </button>
                    </td>
                    <td className="py-2.5 text-center font-mono-num">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          u.riskLevel === 'high'
                            ? 'bg-rose-500/20 text-rose-500'
                            : u.riskLevel === 'medium'
                              ? 'bg-amber-500/20 text-amber-500'
                              : 'bg-emerald-500/20 text-emerald-500'
                        }`}
                      >
                        {u.riskScore}
                      </span>
                    </td>
                    <td className="py-2.5 text-center font-mono-num text-slate-600 dark:text-slate-300">
                      {u.commentsCount} / {u.likesCount} / {u.subscriptionsCount}
                    </td>
                    <td className="py-2.5 text-center font-mono-num text-slate-600 dark:text-slate-300">
                      {u.followersCount}
                    </td>
                    <td className="py-2.5 text-center space-x-1">
                      {u.suspended ? (
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-500 font-semibold">Suspended</span>
                      ) : u.frozen ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-500 font-semibold">Frozen</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-semibold">Active</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        disabled={inspectBusy}
                        onClick={() => inspectUser(u.id)}
                        className="px-2 py-1 rounded-lg bg-violet-500/15 mu-accent-text font-semibold inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" /> Inspect
                      </button>
                      <button
                        onClick={() => freezeUser(u.id, !u.frozen)}
                        className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 font-semibold"
                      >
                        {u.frozen ? 'Unfreeze' : 'Freeze'}
                      </button>
                      <button
                        onClick={() => suspendUser(u.id)}
                        className="px-2 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-semibold"
                      >
                        {u.suspended ? 'Restore' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB: ID VERIFICATION */}
      {activeTab === 'verify' && (
        <section className="rounded-3xl p-5 mu-glass space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <BadgeCheck className="w-4 h-4 text-cyan-500" /> Follower ID Verification Queue
          </h2>
          {verificationUsers.map((u) => (
            <div key={u.id} className="p-4 rounded-2xl bg-slate-100/70 dark:bg-white/[0.04] space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {u.idVerification?.fullName || u.displayName} (@{u.username})
                  </p>
                  <p className="text-slate-500">
                    {u.idVerification?.docType?.toUpperCase()} · ••••{u.idVerification?.last4 || '----'} · Status:{' '}
                    <span className="font-semibold capitalize">{u.idVerification?.status}</span>
                  </p>
                </div>
                {u.idVerification?.documentUrl && (
                  <a
                    href={u.idVerification.documentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-semibold"
                  >
                    View ID Doc
                  </a>
                )}
              </div>
              {u.idVerification?.status === 'pending' && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={verifyNotes[u.id] || ''}
                    onChange={(e) => setVerifyNotes((p) => ({ ...p, [u.id]: e.target.value }))}
                    placeholder="Optional admin note..."
                    className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg bg-white dark:bg-white/10 text-slate-900 dark:text-white"
                  />
                  <button
                    onClick={() => reviewVerification(u.id, 'verified')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    onClick={() => reviewVerification(u.id, 'rejected')}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              )}
            </div>
          ))}
          {verificationUsers.length === 0 && (
            <p className="text-xs text-slate-500 py-6 text-center">No ID verification requests yet.</p>
          )}
        </section>
      )}

      {/* TAB: BUGS & TAB: COMPLAINTS */}
      {(activeTab === 'bugs' || activeTab === 'complaints') && (
        <section className="rounded-3xl p-5 mu-glass space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            {activeTab === 'bugs' ? (
              <><Bug className="w-4 h-4 text-amber-500" /> Bug Reports ({bugTickets.length})</>
            ) : (
              <><MessageSquareWarning className="w-4 h-4 text-rose-500" /> Customer Complaints ({complaintTickets.length})</>
            )}
          </h2>
          {(activeTab === 'bugs' ? bugTickets : complaintTickets).map((t) => (
            <div key={t.id} className="p-4 rounded-2xl bg-slate-100/70 dark:bg-white/[0.04] space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">
                  {t.subject}{' '}
                  <span className="text-slate-400 font-normal">by @{t.user?.username || t.userId}</span>
                </p>
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-500 font-semibold uppercase text-[10px]">
                    {t.severity}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-violet-500/20 mu-accent-text font-semibold uppercase text-[10px]">
                    {t.status}
                  </span>
                </div>
              </div>
              <p className="text-slate-700 dark:text-slate-300">{t.message}</p>
              {t.adminReply && (
                <p className="text-emerald-600 dark:text-emerald-400">Reply: {t.adminReply}</p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  value={replyDrafts[t.id] || ''}
                  onChange={(e) => setReplyDrafts((p) => ({ ...p, [t.id]: e.target.value }))}
                  placeholder="Write admin reply..."
                  className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg bg-white dark:bg-white/10 text-slate-900 dark:text-white"
                />
                <button
                  onClick={() => updateTicket(t.id, 'in_progress')}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-500 font-semibold"
                >
                  In Progress
                </button>
                <button
                  onClick={() => updateTicket(t.id, 'resolved')}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                >
                  Resolve
                </button>
              </div>
            </div>
          ))}
          {(activeTab === 'bugs' ? bugTickets : complaintTickets).length === 0 && (
            <p className="text-xs text-slate-500 py-6 text-center">
              No {activeTab === 'bugs' ? 'bug reports' : 'customer complaints'} submitted yet.
            </p>
          )}
        </section>
      )}

      {/* TAB: MESSAGES MODERATION */}
      {activeTab === 'messages' && (
        <section className="rounded-3xl p-5 mu-glass space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-4 h-4 mu-accent-text" /> All Chat Messages ({adminMessages.length})
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchAdminMessages(msgSearch).catch(() => {});
              }}
              className="flex items-center gap-2 flex-1 max-w-sm"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="Search message or @username..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-2 rounded-xl mu-accent-bg text-xs font-semibold"
              >
                Search
              </button>
            </form>
          </div>
          {msgBusy ? (
            <div className="py-10 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin mu-accent-text" /></div>
          ) : (
            <div className="space-y-2 max-h-[60vh] overflow-y-auto mu-scrollbar">
              {adminMessages.map((m) => (
                <div key={m.id} className="p-3 rounded-2xl bg-slate-100/70 dark:bg-white/[0.04] space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {m.senderName} <span className="font-normal text-slate-400">@{m.senderUsername}</span>{' '}
                      <span className="text-[11px] font-normal mu-accent-text">· {m.conversationName}</span>
                    </p>
                    <span className="text-[11px] text-slate-400 font-mono-num">{new Date(m.createdAt).toLocaleString()}</span>
                  </div>
                  {editingMsgId === m.id ? (
                    <div className="flex gap-2">
                      <input
                        value={editingMsgText}
                        onChange={(e) => setEditingMsgText(e.target.value)}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-white/10 text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => saveAdminMessageEdit(m.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMsgId(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-300 dark:bg-white/10 text-slate-700 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <p className={`text-slate-800 dark:text-slate-200 ${m.deleted ? 'italic opacity-60' : ''}`}>
                      {m.text}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(m.id);
                        setEditingMsgText(m.text);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-semibold inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCensorMessage(m.id, !m.deleted)}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 font-semibold"
                    >
                      {m.deleted ? 'Restore' : 'Censor'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteAdminMessage(m.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-semibold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> Delete
                    </button>
                  </div>
                </div>
              ))}
              {adminMessages.length === 0 && (
                <p className="text-xs text-slate-500 py-8 text-center">No matching chat messages found.</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB: COMMENTS MODERATION */}
      {activeTab === 'comments' && (
        <section className="rounded-3xl p-5 mu-glass space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-cyan-500" /> All Comments ({adminComments.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={commentHiddenOnly}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setCommentHiddenOnly(next);
                    fetchAdminComments(commentSearch, next).catch(() => {});
                  }}
                  className="accent-[var(--mu-accent)] w-3.5 h-3.5"
                />
                Hidden only
              </label>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  fetchAdminComments(commentSearch, commentHiddenOnly).catch(() => {});
                }}
                className="flex items-center gap-2"
              >
                <input
                  value={commentSearch}
                  onChange={(e) => setCommentSearch(e.target.value)}
                  placeholder="Search comment or @user..."
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-xs text-slate-900 dark:text-white"
                />
                <button type="submit" className="px-3 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
                  Search
                </button>
              </form>
            </div>
          </div>
          {commentBusy ? (
            <div className="py-10 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin mu-accent-text" /></div>
          ) : (
            <div className="space-y-2 max-h-[60vh] overflow-y-auto mu-scrollbar">
              {adminComments.map((c) => {
                const key = `${c.targetType}:${c.contentId}:${c.id}`;
                return (
                  <div key={key} className="p-3 rounded-2xl bg-slate-100/70 dark:bg-white/[0.04] space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {c.authorName} <span className="font-normal text-slate-400">@{c.authorUsername}</span>{' '}
                        <span className="text-[11px] font-normal mu-accent-text">
                          on [{c.targetType}] {c.contentTitle}
                        </span>
                      </p>
                      <span className="text-[11px] text-slate-400 font-mono-num">
                        {c.hidden ? 'HIDDEN · ' : ''}{new Date(c.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {editingCommentKey === key ? (
                      <div className="flex gap-2">
                        <input
                          value={editingCommentText}
                          onChange={(e) => setEditingCommentText(e.target.value)}
                          className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-white/10 text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => saveAdminCommentEdit(c)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCommentKey(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-300 dark:bg-white/10 text-slate-700 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <p className={`text-slate-800 dark:text-slate-200 ${c.hidden ? 'opacity-60 italic' : ''}`}>{c.text}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCommentKey(key);
                          setEditingCommentText(c.text);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-semibold inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleHideAdminComment(c)}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 font-semibold inline-flex items-center gap-1"
                      >
                        <EyeOff className="w-3 h-3" /> {c.hidden ? 'Unhide' : 'Hide'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAdminComment(c)}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-semibold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
              {adminComments.length === 0 && (
                <p className="text-xs text-slate-500 py-8 text-center">No matching comments found.</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB: CONTENT & REPORTS */}
      {activeTab === 'content' && (
        <div className="space-y-6">
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <h2 className="text-base font-semibold text-rose-500">
              Adult / Safety Flagged Content ({totalFlaggedCount})
            </h2>
            {flaggedVideos.map((v) => (
              <div key={v.id} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white truncate">VIDEO [{v.moderationStatus}]: {v.title}</p>
                  <p className="text-rose-400">{v.moderationReason}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() =>
                      setContentEditTarget({
                        type: 'video',
                        id: v.id,
                        text: v.title,
                        description: v.description || '',
                        moderationStatus: (v.moderationStatus as 'safe' | 'blurred' | 'blocked') || 'blurred',
                        visibility: v.visibility || 'public',
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 text-cyan-500 font-semibold"
                  >
                    Edit
                  </button>
                  <button onClick={() => deleteContent('video', v.id)} className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold">
                    Delete
                  </button>
                </div>
              </div>
            ))}
            {flaggedReels.map((r) => (
              <div key={r.id} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white truncate">REEL [{r.moderationStatus}]: {r.caption}</p>
                  <p className="text-rose-400">{r.moderationReason}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() =>
                      setContentEditTarget({
                        type: 'reel',
                        id: r.id,
                        text: r.caption || '',
                        description: '',
                        moderationStatus: (r.moderationStatus as 'safe' | 'blurred' | 'blocked') || 'blurred',
                        visibility: r.privacy || 'everyone',
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 text-cyan-500 font-semibold"
                  >
                    Edit
                  </button>
                  <button onClick={() => deleteContent('reel', r.id)} className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold">
                    Delete
                  </button>
                </div>
              </div>
            ))}
            {flaggedPosts.map((p) => (
              <div key={p.id} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white truncate">POST [{p.moderationStatus}]: {p.text}</p>
                  <p className="text-rose-400">{p.moderationReason}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() =>
                      setContentEditTarget({
                        type: 'post',
                        id: p.id,
                        text: p.text || '',
                        description: '',
                        moderationStatus: (p.moderationStatus as 'safe' | 'blurred' | 'blocked') || 'blurred',
                        visibility: 'public',
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 text-cyan-500 font-semibold"
                  >
                    Edit
                  </button>
                  <button onClick={() => deleteContent('post', p.id)} className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold">
                    Delete
                  </button>
                </div>
              </div>
            ))}
            {flaggedStories.map((s) => (
              <div key={s.id} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white truncate">STORY [{s.moderationStatus}]: {s.caption || '(Media Story)'}</p>
                  <p className="text-rose-400">{s.moderationReason}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() =>
                      setContentEditTarget({
                        type: 'story',
                        id: s.id,
                        text: s.caption || '',
                        description: '',
                        moderationStatus: (s.moderationStatus as 'safe' | 'blurred' | 'blocked') || 'blurred',
                        visibility: s.privacy || 'everyone',
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 text-cyan-500 font-semibold"
                  >
                    Edit
                  </button>
                  <button onClick={() => deleteContent('story', s.id)} className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold">
                    Delete
                  </button>
                </div>
              </div>
            ))}
            {totalFlaggedCount === 0 && (
              <p className="text-xs text-slate-500">All uploaded content is currently clean.</p>
            )}
          </section>

          <div className="grid lg:grid-cols-2 gap-6">
            <section className="rounded-3xl p-5 mu-glass space-y-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Reports Queue</h2>
              {overview.reports.map((r) => (
                <div key={r.id} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/10 text-sm">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white">{r.reason}</p>
                    <p className="text-xs text-slate-500">{r.targetType} · {r.status}</p>
                  </div>
                  {r.status === 'open' && (
                    <button onClick={() => resolveReport(r.id)} className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Resolve
                    </button>
                  )}
                </div>
              ))}
              {overview.reports.length === 0 && <p className="text-xs text-slate-500">No reports submitted.</p>}
            </section>

            <section className="rounded-3xl p-5 mu-glass space-y-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Recent Videos ({overview.videos.length})</h2>
              {overview.videos.slice(0, 6).map((v) => (
                <div key={v.id} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/10 text-xs gap-2">
                  <span className="truncate pr-2 text-slate-900 dark:text-white">{v.title}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() =>
                        setContentEditTarget({
                          type: 'video',
                          id: v.id,
                          text: v.title,
                          description: v.description || '',
                          moderationStatus: (v.moderationStatus as 'safe' | 'blurred' | 'blocked') || 'safe',
                          visibility: v.visibility || 'public',
                        })
                      }
                      className="text-cyan-500 p-1.5"
                      aria-label="Edit video"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => deleteContent('video', v.id)} className="text-rose-500 p-1.5" aria-label="Remove video">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </section>

            <section className="rounded-3xl p-5 mu-glass space-y-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Recent Reels ({overview.reels.length})</h2>
              {overview.reels.slice(0, 6).map((r) => (
                <div key={r.id} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/10 text-xs gap-2">
                  <span className="truncate pr-2 text-slate-900 dark:text-white">{r.caption || '(Untitled Reel)'}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() =>
                        setContentEditTarget({
                          type: 'reel',
                          id: r.id,
                          text: r.caption || '',
                          description: '',
                          moderationStatus: (r.moderationStatus as 'safe' | 'blurred' | 'blocked') || 'safe',
                          visibility: r.privacy || 'everyone',
                        })
                      }
                      className="text-cyan-500 p-1.5"
                      aria-label="Edit reel"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => deleteContent('reel', r.id)} className="text-rose-500 p-1.5" aria-label="Remove reel">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </section>

            <section className="rounded-3xl p-5 mu-glass space-y-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Recent Stories &amp; Posts ({(overview.stories || []).length} / {(overview.posts || []).length})
              </h2>
              {(overview.stories || []).slice(0, 4).map((s) => (
                <div key={s.id} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/10 text-xs gap-2">
                  <span className="truncate pr-2 text-slate-900 dark:text-white">
                    <span className="mu-accent-text font-semibold">[STORY]</span> {s.caption || '(Media Story)'}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() =>
                        setContentEditTarget({
                          type: 'story',
                          id: s.id,
                          text: s.caption || '',
                          description: '',
                          moderationStatus: (s.moderationStatus as 'safe' | 'blurred' | 'blocked') || 'safe',
                          visibility: s.privacy || 'everyone',
                        })
                      }
                      className="text-cyan-500 p-1.5"
                      aria-label="Edit story"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => deleteContent('story', s.id)} className="text-rose-500 p-1.5" aria-label="Remove story">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {(overview.posts || []).slice(0, 4).map((p) => (
                <div key={p.id} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/10 text-xs gap-2">
                  <span className="truncate pr-2 text-slate-900 dark:text-white">
                    <span className="text-cyan-500 font-semibold">[POST]</span> {p.text}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() =>
                        setContentEditTarget({
                          type: 'post',
                          id: p.id,
                          text: p.text || '',
                          description: '',
                          moderationStatus: (p.moderationStatus as 'safe' | 'blurred' | 'blocked') || 'safe',
                          visibility: 'public',
                        })
                      }
                      className="text-cyan-500 p-1.5"
                      aria-label="Edit post"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => deleteContent('post', p.id)} className="text-rose-500 p-1.5" aria-label="Remove post">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </div>
        </div>
      )}

      {/* TAB: SETTINGS & PIN/OTP */}
      {activeTab === 'settings' && (
        <div className="space-y-6">
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Platform Settings</h2>
            {[
              { key: 'allowRegistrations' as const, label: 'Allow registrations (18+ enforced)' },
              { key: 'maintenanceMode' as const, label: 'Maintenance mode' },
              { key: 'indianPrivacyNoticeEnabled' as const, label: 'Indian privacy notice' },
            ].map((s) => (
              <label key={s.key} className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <span>{s.label}</span>
                <input
                  type="checkbox"
                  checked={overview.settings[s.key]}
                  onChange={(e) => toggleSetting(s.key, e.target.checked)}
                  className="accent-[var(--mu-accent)] w-4 h-4"
                />
              </label>
            ))}
          </section>

          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 mu-accent-text" /> Admin PIN, Password &amp; Mobile OTP Settings
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unlock modes: PIN + Password OR PIN + Mobile OTP · OTP mobile: {status?.maskedMobile || 'Not set'} · Active password:{' '}
                <strong className="text-slate-800 dark:text-white">
                  {status?.passwordSource === 'custom'
                    ? 'Custom password (set in console, scrypt-hashed)'
                    : status?.passwordSource === 'env'
                      ? 'MU_ADMIN_PASSWORD secret'
                      : 'Not set'}
                </strong>{' '}
                · SMS Gateway:{' '}
                {status?.smsWebhookConfigured ? 'Webhook connected' : 'Preview mode'}
              </p>
            </div>
            <form onSubmit={updateAdminSecurity} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              {!status?.envPinConfigured && (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={nextPin}
                  onChange={(e) => setNextPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="New PIN (4–8 digits)"
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-mono-num text-slate-900 dark:text-white"
                />
              )}
              {!status?.envPinConfigured && (
                <input
                  type="tel"
                  value={nextMobile}
                  onChange={(e) => setNextMobile(e.target.value)}
                  placeholder="New OTP mobile number"
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-mono-num text-slate-900 dark:text-white"
                />
              )}
              <div className="relative sm:col-span-2 lg:col-span-2">
                <input
                  type={showNextPw ? 'text' : 'password'}
                  value={nextPassword}
                  onChange={(e) => setNextPassword(e.target.value)}
                  placeholder="Set / Reset Admin Password (min 8 chars)"
                  className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowNextPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  aria-label={showNextPw ? 'Hide new password' : 'Show new password'}
                >
                  {showNextPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                disabled={busy}
                type="submit"
                className="px-4 py-2 rounded-xl mu-accent-bg text-xs font-semibold disabled:opacity-60"
              >
                Save New Password
              </button>
              {status?.passwordSource === 'custom' && status?.envPasswordConfigured && (
                <button
                  disabled={busy}
                  type="button"
                  onClick={revertToEnvPassword}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-slate-200 text-xs font-semibold disabled:opacity-60"
                >
                  Use Env Secret Instead
                </button>
              )}
            </form>
            {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
            {updateMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{updateMsg}</p>}
          </section>
        </div>
      )}
    </div>
  );
}
