import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Search,
  ChevronRight,
  Bookmark,
  History,
  Activity,
  Bell,
  Clock,
  Tablet,
  Tv,
  Sparkles,
  Diamond,
  RefreshCcw,
  BarChart3,
  SlidersHorizontal,
  CreditCard,
  Lock,
  Star,
  LayoutGrid,
  Ban,
  EyeOff,
  Users,
  HeartOff,
  Smartphone,
  Download,
  Accessibility,
  Languages,
  Wifi,
  AppWindow,
  ShieldCheck,
  Package,
  HelpCircle,
  Bot,
  Shield,
  UserCheck,
  Info,
  AtSign,
  Scissors,
  Infinity as InfinityIcon,
  LogOut,
  UserPlus,
  Send,
  Sun,
  Moon,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Camera,
  Mic,
  Play,
  Film,
  Radio,
  ListVideo,
  MessageCircle,
  Clapperboard,
  Plus,
  Upload,
  ShieldAlert,
  Palette,
} from 'lucide-react';
import { apiRequest, getAuthToken, uploadFileWithProgress } from '../lib/api';
import { formatCount, formatDuration, timeAgo } from '../lib/i18n';
import { MU_THEME_PRESETS, type MuThemePresetId } from '../lib/themes';
import type {
  AccountType,
  AppTab,
  HighlightItem,
  PublicUser,
  ReelItem,
  SettingsSummary,
  StoryItem,
  UserSettings,
  VideoItem,
} from '../lib/types';
import { Avatar, MuImg, VerifiedIcon } from './MediaElements';
import { SecurityCenterCard } from './SecurityCenterCard';

type SubPageId =
  | null
  | 'mu_account'
  | 'saved'
  | 'archive'
  | 'activity'
  | 'notifications'
  | 'time_management'
  | 'tablets'
  | 'tv'
  | 'sub_one'
  | 'sub_plus'
  | 'sub_all'
  | 'pro_dashboard'
  | 'profile_type'
  | 'ads_payments'
  | 'privacy'
  | 'close_friends'
  | 'crossposting'
  | 'blocked'
  | 'story_live_location'
  | 'friends_activity'
  | 'like_share_counts'
  | 'device_permissions'
  | 'archiving_downloading'
  | 'accessibility'
  | 'language'
  | 'data_usage'
  | 'app_websites'
  | 'supervision'
  | 'orders'
  | 'help'
  | 'ai_support'
  | 'privacy_center'
  | 'profile_status'
  | 'about'
  | 'mu_ai'
  | 'more_mu';

interface SettingsRowDef {
  id: string;
  label: string;
  subtitle?: string;
  value?: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string }>;
  accentDot?: boolean;
  onClick: () => void;
  danger?: boolean;
  primaryText?: boolean;
}

interface SettingsSectionDef {
  title: string;
  rows: SettingsRowDef[];
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900 dark:text-white">{label}</p>
        {description && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-violet-600' : 'bg-slate-300 dark:bg-white/15'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
            checked ? 'translate-x-5.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </label>
  );
}

export function SettingsActivityHub({
  currentUser,
  users,
  videos,
  reels,
  settings,
  emailVerified,
  onSettingsChange,
  onProfileUpdated,
  onNavigate,
  onNeedAuth,
  onLogout,
  onOpenPrivacy,
  onOpenVideo,
  onNotify,
}: {
  currentUser: PublicUser | null;
  users: PublicUser[];
  videos: VideoItem[];
  reels: ReelItem[];
  settings: UserSettings;
  emailVerified: boolean;
  onSettingsChange: (next: UserSettings) => void;
  onProfileUpdated: (next: PublicUser) => void;
  onNavigate: (tab: AppTab) => void;
  onNeedAuth: () => void;
  onLogout: () => void;
  onOpenPrivacy?: () => void;
  onOpenVideo?: (video: VideoItem) => void;
  onNotify: (msg: string) => void;
}) {
  const [subPage, setSubPage] = useState<SubPageId>(null);
  const [search, setSearch] = useState('');
  const [summary, setSummary] = useState<SettingsSummary | null>(null);
  const [libraryData, setLibraryData] = useState<{
    savedVideos: VideoItem[];
    savedReels: ReelItem[];
    watchHistory: { videoId: string; watchedAt: string; progressSec: number; video: VideoItem | null }[];
  }>({ savedVideos: [], savedReels: [], watchHistory: [] });
  const [archive, setArchive] = useState<{ stories: StoryItem[]; highlights: HighlightItem[] }>({
    stories: [],
    highlights: [],
  });
  const [hlTitle, setHlTitle] = useState('');

  // Account & creator state
  const [displayName, setDisplayName] = useState(currentUser?.displayName || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [monetized, setMonetized] = useState(Boolean(currentUser?.monetizationEnabled));
  const [priceInr, setPriceInr] = useState(currentUser?.membershipPriceInr || 99);

  // Parental controls / supervision
  const [screenTime, setScreenTime] = useState(settings.parentalControls.screenTimeLimitMinutes);
  const [restrictedMode, setRestrictedMode] = useState(settings.parentalControls.restrictedMode);
  const [parentalPin, setParentalPin] = useState('');

  // Device permissions state
  const [permStatus, setPermStatus] = useState<{ camera: string; microphone: string; notifications: string }>({
    camera: 'unknown',
    microphone: 'unknown',
    notifications: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  });

  // Help, Bug Report & Customer Complaint ticket state
  const [ticketCategory, setTicketCategory] = useState<'support' | 'bug' | 'complaint'>('support');
  const [ticketSeverity, setTicketSeverity] = useState<'low' | 'medium' | 'high'>('medium');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketBusy, setTicketBusy] = useState(false);

  // Follower ID Verification state (privacy-safe: stores last 4 chars only)
  const [idVerifyInfo, setIdVerifyInfo] = useState<{
    isVerified: boolean;
    ageVerified18Plus: boolean;
    idVerification: {
      status: 'none' | 'pending' | 'verified' | 'rejected';
      docType?: string;
      fullName?: string;
      last4?: string;
      documentUrl?: string | null;
      note?: string;
      submittedAt?: string | null;
      reviewedAt?: string | null;
    };
  } | null>(null);
  const [idFullName, setIdFullName] = useState('');
  const [idDocType, setIdDocType] = useState<'aadhaar' | 'pan' | 'passport' | 'voter_id' | 'driving_license'>('aadhaar');
  const [idLast4, setIdLast4] = useState('');
  const [idNote, setIdNote] = useState('');
  const [idDocFile, setIdDocFile] = useState<File | null>(null);
  const [idBusy, setIdBusy] = useState(false);

  // AI chat state (shared for both assistant & support modes)
  const [aiMessages, setAiMessages] = useState<{ role: 'user' | 'ai' | 'error'; text: string }[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSupportMessages, setAiSupportMessages] = useState<{ role: 'user' | 'ai' | 'error'; text: string }[]>([]);

  // Privacy delete confirmation toggle (inline, no window.confirm)
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadSummary = useCallback(async () => {
    if (!currentUser) {
      setSummary(null);
      return;
    }
    try {
      const res = await apiRequest<SettingsSummary>('/api/settings/summary');
      setSummary(res);
    } catch {
      // ignore gracefully
    }
  }, [currentUser]);

  const loadLibrary = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await apiRequest<{
        savedVideos: VideoItem[];
        savedReels: ReelItem[];
        watchHistory: { videoId: string; watchedAt: string; progressSec: number; video: VideoItem | null }[];
      }>('/api/library');
      setLibraryData(res);
    } catch {
      // ignore
    }
  }, [currentUser]);

  const loadArchive = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await apiRequest<{ stories: StoryItem[]; highlights: HighlightItem[] }>('/api/stories/archive');
      setArchive(res);
    } catch {
      // ignore
    }
  }, [currentUser]);

  useEffect(() => {
    setDisplayName(currentUser?.displayName || '');
    setBio(currentUser?.bio || '');
    setMonetized(Boolean(currentUser?.monetizationEnabled));
    setPriceInr(currentUser?.membershipPriceInr || 99);
    loadSummary();
  }, [currentUser, loadSummary]);

  useEffect(() => {
    setScreenTime(settings.parentalControls.screenTimeLimitMinutes);
    setRestrictedMode(settings.parentalControls.restrictedMode);
  }, [settings.parentalControls.screenTimeLimitMinutes, settings.parentalControls.restrictedMode]);

  const loadVerification = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await apiRequest<{
        isVerified: boolean;
        ageVerified18Plus: boolean;
        idVerification: {
          status: 'none' | 'pending' | 'verified' | 'rejected';
          docType?: string;
          fullName?: string;
          last4?: string;
          documentUrl?: string | null;
          note?: string;
          submittedAt?: string | null;
          reviewedAt?: string | null;
        };
      }>('/api/verification/me');
      setIdVerifyInfo(res);
    } catch {
      // ignore
    }
  }, [currentUser]);

  useEffect(() => {
    if (subPage === 'saved' || subPage === 'activity') loadLibrary();
    if (subPage === 'archive') loadArchive();
    if (subPage === 'device_permissions') checkDevicePermissions();
    if (subPage === 'profile_status') loadVerification();
  }, [subPage, loadLibrary, loadArchive, loadVerification]);

  const updateSetting = async (patch: Partial<UserSettings>) => {
    const merged: UserSettings = {
      ...settings,
      ...patch,
      notificationPrefs: patch.notificationPrefs
        ? { ...(settings.notificationPrefs || { likes: true, comments: true, follows: true, messages: true, live: true, stories: true, system: true }), ...patch.notificationPrefs }
        : settings.notificationPrefs,
      accessibility: patch.accessibility
        ? { ...(settings.accessibility || { captionsAlwaysOn: false, reducedMotion: false, highContrast: false, fontScale: 'md' }), ...patch.accessibility }
        : settings.accessibility,
    };
    onSettingsChange(merged);
    if (currentUser) {
      try {
        const res = await apiRequest<{ settings: UserSettings }>('/api/profile/settings', {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        onSettingsChange(res.settings);
      } catch {
        onNotify('Could not save setting to server.');
      }
    }
  };

  const checkDevicePermissions = async () => {
    const next = {
      camera: 'prompt',
      microphone: 'prompt',
      notifications: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
    };
    if (navigator.permissions?.query) {
      try {
        const cam = await navigator.permissions.query({ name: 'camera' as PermissionName });
        next.camera = cam.state;
      } catch {
        next.camera = 'unknown';
      }
      try {
        const mic = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        next.microphone = mic.state;
      } catch {
        next.microphone = 'unknown';
      }
    }
    setPermStatus(next);
  };

  const requestMediaPermission = async (kind: 'camera' | 'microphone') => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify(`${kind} API not supported in this browser.`);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(kind === 'camera' ? { video: true } : { audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setPermStatus((p) => ({ ...p, [kind]: 'granted' }));
      onNotify(`${kind === 'camera' ? 'Camera' : 'Microphone'} access granted.`);
    } catch {
      setPermStatus((p) => ({ ...p, [kind]: 'denied' }));
      onNotify(`${kind === 'camera' ? 'Camera' : 'Microphone'} access denied in browser settings.`);
    }
  };

  const requestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') {
      onNotify('Browser notifications are not supported on this device.');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermStatus((p) => ({ ...p, notifications: result }));
      if (result === 'granted') {
        await updateSetting({ notificationsEnabled: true });
        onNotify('Notifications permission enabled.');
      } else {
        onNotify(`Notification permission: ${result}`);
      }
    } catch {
      onNotify('Unable to request notification permission.');
    }
  };

  const toggleCloseFriend = async (targetId: string) => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ closeFriendIds: string[] }>(`/api/users/${targetId}/close-friend`, { method: 'POST' });
    setSummary((prev) => (prev ? { ...prev, closeFriendIds: res.closeFriendIds } : prev));
    onNotify('Close Friends updated.');
  };

  const toggleBlockUser = async (targetId: string) => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ blockedUsers: string[] }>(`/api/users/${targetId}/block`, { method: 'POST' });
    setSummary((prev) => (prev ? { ...prev, blockedUserIds: res.blockedUsers } : prev));
    onNotify('Blocked list updated.');
  };

  const toggleSubscription = async (plan: 'muOne' | 'muPlus') => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{
      subscriptions: UserSettings['subscriptions'];
      orders: SettingsSummary['orders'];
      user: PublicUser;
    }>('/api/subscriptions/toggle', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    });
    onSettingsChange({ ...settings, subscriptions: res.subscriptions });
    onProfileUpdated(res.user);
    setSummary((prev) =>
      prev ? { ...prev, subscriptions: res.subscriptions!, orders: res.orders } : prev
    );
    onNotify(
      res.subscriptions?.[plan]
        ? `${plan === 'muOne' ? 'Me&U One' : 'Me&U Plus'} activated (preview state).`
        : `${plan === 'muOne' ? 'Me&U One' : 'Me&U Plus'} cancelled.`
    );
  };

  const switchAccountType = async (nextType: AccountType) => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ accountType: AccountType; user: PublicUser }>('/api/profile/account-type', {
      method: 'POST',
      body: JSON.stringify({ accountType: nextType }),
    });
    onProfileUpdated(res.user);
    setSummary((prev) => (prev ? { ...prev, accountType: res.accountType } : prev));
    onNotify(`Account switched to ${nextType}.`);
  };

  const saveChannelMonetization = async () => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ user: PublicUser }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ monetizationEnabled: monetized, membershipPriceInr: Number(priceInr) }),
    });
    onProfileUpdated(res.user);
    onNotify('Creator monetization settings saved.');
  };

  const saveAccountDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ user: PublicUser }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ displayName, bio }),
    });
    onProfileUpdated(res.user);
    onNotify('Account details saved.');
  };

  const saveParental = async () => {
    if (!currentUser) return onNeedAuth();
    await apiRequest('/api/parental', {
      method: 'PATCH',
      body: JSON.stringify({ restrictedMode, screenTimeLimitMinutes: screenTime, pin: parentalPin || undefined }),
    });
    setParentalPin('');
    onSettingsChange({
      ...settings,
      parentalControls: {
        ...settings.parentalControls,
        restrictedMode,
        screenTimeLimitMinutes: screenTime,
        pinEnabled: settings.parentalControls.pinEnabled || Boolean(parentalPin),
      },
    });
    onNotify('Supervision & Teen safety controls saved.');
  };

  const removeConnectedApp = async (appId: string) => {
    if (!currentUser) return onNeedAuth();
    const res = await apiRequest<{ connectedApps: UserSettings['connectedApps'] }>(
      `/api/profile/connected-apps/${encodeURIComponent(appId)}/remove`,
      { method: 'POST' }
    );
    onSettingsChange({ ...settings, connectedApps: res.connectedApps });
    onNotify('App permission removed.');
  };

  const submitSupportTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
    setTicketBusy(true);
    try {
      const res = await apiRequest<{ ticket: SettingsSummary['supportTickets'][number] }>('/api/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: ticketCategory,
          severity: ticketSeverity,
          subject: ticketSubject.trim(),
          message: ticketMessage.trim(),
        }),
      });
      setSummary((prev) =>
        prev ? { ...prev, supportTickets: [res.ticket, ...prev.supportTickets] } : prev
      );
      setTicketSubject('');
      setTicketMessage('');
      onNotify(
        ticketCategory === 'bug'
          ? 'Bug report submitted to admin.'
          : ticketCategory === 'complaint'
            ? 'Customer complaint submitted to admin.'
            : 'Support ticket submitted.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send ticket.');
    } finally {
      setTicketBusy(false);
    }
  };

  const submitIdVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    const last4Clean = idLast4.replace(/\s+/g, '').slice(-4).toUpperCase();
    if (!idFullName.trim() || last4Clean.length < 4) {
      onNotify('Enter your full legal name and last 4 characters of your ID.');
      return;
    }
    setIdBusy(true);
    try {
      let documentUrl: string | null = null;
      if (idDocFile) {
        const up = await uploadFileWithProgress('avatars', idDocFile, () => {});
        documentUrl = up.url;
      }
      const res = await apiRequest<{
        idVerification: NonNullable<typeof idVerifyInfo>['idVerification'];
      }>('/api/verification/request', {
        method: 'POST',
        body: JSON.stringify({
          fullName: idFullName.trim(),
          docType: idDocType,
          last4: last4Clean,
          documentUrl,
          note: idNote.trim(),
        }),
      });
      setIdVerifyInfo((prev) =>
        prev
          ? { ...prev, idVerification: res.idVerification }
          : {
              isVerified: Boolean(currentUser.isVerified),
              ageVerified18Plus: Boolean(currentUser.ageVerified18Plus),
              idVerification: res.idVerification,
            }
      );
      setIdDocFile(null);
      setIdLast4('');
      setIdNote('');
      onNotify('ID verification submitted for admin review.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not submit ID verification.');
    } finally {
      setIdBusy(false);
    }
  };

  const downloadMyData = async () => {
    if (!currentUser) return onNeedAuth();
    try {
      const token = getAuthToken();
      const res = await fetch('/api/profile/export', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mu-data-export-${currentUser.username}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('Personal data export downloaded.');
    } catch {
      onNotify('Could not export your data.');
    }
  };

  const sendAiPrompt = async (mode: 'assistant' | 'support', e: React.FormEvent) => {
    e.preventDefault();
    const prompt = aiInput.trim();
    if (!prompt || aiBusy) return;
    const setter = mode === 'support' ? setAiSupportMessages : setAiMessages;
    setter((prev) => [...prev, { role: 'user', text: prompt }]);
    setAiInput('');
    setAiBusy(true);
    try {
      const res = await apiRequest<{ reply: string }>('/api/ai/assist', {
        method: 'POST',
        body: JSON.stringify({ prompt, mode }),
      });
      setter((prev) => [...prev, { role: 'ai', text: res.reply }]);
    } catch (err) {
      setter((prev) => [
        ...prev,
        { role: 'error', text: err instanceof Error ? err.message : 'Me&U AI could not respond.' },
      ]);
    } finally {
      setAiBusy(false);
    }
  };

  const clearHistory = async () => {
    if (!currentUser) return onNeedAuth();
    await apiRequest('/api/history', { method: 'DELETE' });
    setLibraryData((d) => ({ ...d, watchHistory: [] }));
    loadSummary();
    onNotify('Watch history cleared.');
  };

  const createHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return onNeedAuth();
    if (!hlTitle.trim()) return;
    await apiRequest('/api/highlights', {
      method: 'POST',
      body: JSON.stringify({
        title: hlTitle.trim(),
        coverColor: '#7C3AED',
        storyIds: archive.stories.slice(0, 2).map((s) => s.id),
      }),
    });
    setHlTitle('');
    onNotify('Highlight created.');
    loadArchive();
  };

  const deleteAccount = async () => {
    if (!currentUser) return;
    await apiRequest('/api/account', { method: 'DELETE' });
    setConfirmDelete(false);
    onLogout();
    onNotify('Account deleted.');
  };

  const muOneActive = Boolean(settings.subscriptions?.muOne ?? summary?.subscriptions?.muOne);
  const muPlusActive = Boolean(settings.subscriptions?.muPlus ?? summary?.subscriptions?.muPlus);
  const closeFriendIds = summary?.closeFriendIds || [];
  const blockedUserIds = summary?.blockedUserIds || [];
  const notifPrefs = settings.notificationPrefs || {
    likes: true,
    comments: true,
    follows: true,
    messages: true,
    live: true,
    stories: true,
    system: true,
  };
  const accPrefs = settings.accessibility || {
    captionsAlwaysOn: false,
    reducedMotion: false,
    highContrast: false,
    fontScale: 'md' as const,
  };
  const otherUsers = users.filter((u) => u.id !== currentUser?.id);

  // Full Settings & Activity sections mirroring all 4 screenshots (branded exclusively to Me&U)
  const sections: SettingsSectionDef[] = useMemo(
    () => [
      {
        title: 'Your account',
        rows: [
          {
            id: 'mu_account',
            label: 'Me&U Account',
            subtitle: 'Password, security, personal details, cross-profile experiences, ad preferences',
            keywords: 'account password security email mobile theme dark light profile ad',
            icon: InfinityIcon,
            onClick: () => setSubPage('mu_account'),
          },
        ],
      },
      {
        title: 'How you use Me&U',
        rows: [
          {
            id: 'saved',
            label: 'Saved',
            value: summary ? String(summary.savedVideosCount + summary.savedReelsCount) : undefined,
            keywords: 'bookmark saved videos reels collections',
            icon: Bookmark,
            onClick: () => setSubPage('saved'),
          },
          {
            id: 'archive',
            label: 'Archive',
            value: summary ? String(summary.archivedStoriesCount) : undefined,
            keywords: 'stories highlights archive past',
            icon: History,
            onClick: () => setSubPage('archive'),
          },
          {
            id: 'activity',
            label: 'Your activity',
            keywords: 'watch history likes comments time interactions',
            icon: Activity,
            onClick: () => setSubPage('activity'),
          },
          {
            id: 'notifications',
            label: 'Notifications',
            value: settings.notificationsEnabled ? 'On' : 'Paused',
            keywords: 'alerts push likes comments messages live',
            icon: Bell,
            onClick: () => setSubPage('notifications'),
          },
          {
            id: 'time_management',
            label: 'Time management',
            value: `${settings.parentalControls.screenTimeLimitMinutes}m/day`,
            keywords: 'screen time quiet mode break reminder sleep',
            icon: Clock,
            onClick: () => setSubPage('time_management'),
          },
          {
            id: 'tablets',
            label: 'Me&U for tablets',
            value: settings.tabletSplitLayout !== false ? 'Split' : 'Standard',
            keywords: 'ipad tablet layout wide screen',
            icon: Tablet,
            onClick: () => setSubPage('tablets'),
          },
          {
            id: 'tv',
            label: 'Me&U for TV',
            value: settings.tvTheaterMode ? 'Theater' : 'Off',
            keywords: 'television cast large screen cinema theater',
            icon: Tv,
            onClick: () => setSubPage('tv'),
          },
        ],
      },
      {
        title: 'Subscriptions',
        rows: [
          {
            id: 'sub_one',
            label: 'Me&U One',
            value: muOneActive ? 'Subscribed' : 'Not subscribed',
            keywords: 'plan membership billing one',
            icon: Sparkles,
            onClick: () => setSubPage('sub_one'),
          },
          {
            id: 'sub_plus',
            label: 'Me&U Plus',
            value: muPlusActive ? 'Subscribed' : 'Not subscribed',
            keywords: 'verified badge premium plus',
            icon: Diamond,
            onClick: () => setSubPage('sub_plus'),
          },
          {
            id: 'sub_all',
            label: 'All subscriptions',
            keywords: 'manage creator memberships plans billing',
            icon: RefreshCcw,
            onClick: () => setSubPage('sub_all'),
          },
        ],
      },
      {
        title: 'Your insights and tools',
        rows: [
          {
            id: 'pro_dashboard',
            label: 'Professional dashboard',
            keywords: 'analytics studio views followers insights',
            icon: BarChart3,
            onClick: () => setSubPage('pro_dashboard'),
          },
          {
            id: 'profile_type',
            label: 'Profile type and tools',
            value: summary?.accountType ? summary.accountType[0].toUpperCase() + summary.accountType.slice(1) : undefined,
            keywords: 'personal creator business switch monetization',
            icon: SlidersHorizontal,
            onClick: () => setSubPage('profile_type'),
          },
          {
            id: 'ads_payments',
            label: 'Ads payments',
            keywords: 'boost promotion billing ads preferences',
            icon: CreditCard,
            onClick: () => setSubPage('ads_payments'),
          },
        ],
      },
      {
        title: 'Who can see your content',
        rows: [
          {
            id: 'privacy',
            label: 'Profile privacy',
            value: settings.isPrivate ? 'Private' : 'Public',
            keywords: 'public private lock account',
            icon: Lock,
            onClick: () => setSubPage('privacy'),
          },
          {
            id: 'close_friends',
            label: 'Close Friends',
            value: String(closeFriendIds.length),
            keywords: 'star green circle inner friends stories',
            icon: Star,
            onClick: () => setSubPage('close_friends'),
          },
          {
            id: 'crossposting',
            label: 'Crossposting',
            keywords: 'share reels notes stories automatically',
            icon: LayoutGrid,
            onClick: () => setSubPage('crossposting'),
          },
          {
            id: 'blocked',
            label: 'Blocked',
            value: String(blockedUserIds.length),
            keywords: 'unblock mute restrict safety',
            icon: Ban,
            onClick: () => setSubPage('blocked'),
          },
          {
            id: 'story_live_location',
            label: 'Story, live and location',
            keywords: 'replies location live invites hide story',
            icon: EyeOff,
            onClick: () => setSubPage('story_live_location'),
          },
          {
            id: 'friends_activity',
            label: 'Activity in Friends feed',
            value: settings.showActivityInFriendsFeed !== false ? 'On' : 'Off',
            keywords: 'friends feed likes notes visibility',
            icon: Users,
            onClick: () => setSubPage('friends_activity'),
          },
          {
            id: 'like_share_counts',
            label: 'Like and share counts',
            keywords: 'hide likes shares views numbers',
            icon: HeartOff,
            onClick: () => setSubPage('like_share_counts'),
          },
        ],
      },
      {
        title: 'Your app and media',
        rows: [
          {
            id: 'device_permissions',
            label: 'Device permissions',
            keywords: 'camera microphone notifications browser permissions',
            icon: Smartphone,
            onClick: () => setSubPage('device_permissions'),
          },
          {
            id: 'archiving_downloading',
            label: 'Archiving and downloading',
            keywords: 'save original photos download archive stories posts',
            icon: Download,
            onClick: () => setSubPage('archiving_downloading'),
          },
          {
            id: 'accessibility',
            label: 'Accessibility',
            keywords: 'captions contrast font size reduced motion',
            icon: Accessibility,
            onClick: () => setSubPage('accessibility'),
          },
          {
            id: 'language',
            label: 'Language and translations',
            value: settings.language === 'hi' ? 'हिन्दी' : 'English',
            keywords: 'hindi english translate auto caption language',
            icon: Languages,
            onClick: () => setSubPage('language'),
          },
          {
            id: 'data_usage',
            label: 'Data usage and media quality',
            value: settings.dataSaver ? 'Data saver' : 'Standard',
            keywords: 'wifi cellular autoplay hd upload quality',
            icon: Wifi,
            onClick: () => setSubPage('data_usage'),
          },
          {
            id: 'app_websites',
            label: 'App website permissions',
            keywords: 'connected apps oauth link history browser',
            icon: AppWindow,
            onClick: () => setSubPage('app_websites'),
          },
        ],
      },
      {
        title: 'Family Center',
        rows: [
          {
            id: 'supervision',
            label: 'Supervision for Teen Accounts',
            value: settings.parentalControls.restrictedMode ? 'Restricted' : 'Standard',
            keywords: 'parental controls family pin teen safety screen time',
            icon: ShieldCheck,
            onClick: () => setSubPage('supervision'),
          },
        ],
      },
      {
        title: 'Your orders and fundraisers',
        rows: [
          {
            id: 'orders',
            label: 'Orders and payments',
            value: summary?.orders?.length ? String(summary.orders.length) : undefined,
            keywords: 'receipts invoices history purchases payments',
            icon: Package,
            onClick: () => setSubPage('orders'),
          },
        ],
      },
      {
        title: 'More info and support',
        rows: [
          {
            id: 'help',
            label: 'Help',
            keywords: 'support ticket issue contact feedback',
            icon: HelpCircle,
            onClick: () => setSubPage('help'),
          },
          {
            id: 'ai_support',
            label: 'Me&U AI support assistant',
            keywords: 'chatbot help assistant ai',
            icon: Bot,
            accentDot: true,
            onClick: () => setSubPage('ai_support'),
          },
          {
            id: 'privacy_center',
            label: 'Privacy Center',
            keywords: 'policy export download data delete account',
            icon: Shield,
            onClick: () => setSubPage('privacy_center'),
          },
          {
            id: 'profile_status',
            label: 'Profile status',
            value: summary?.suspended ? 'Action needed' : 'Good standing',
            keywords: 'violations strikes reports verification standing',
            icon: UserCheck,
            onClick: () => setSubPage('profile_status'),
          },
          {
            id: 'about',
            label: 'About',
            value: 'v2.4',
            keywords: 'version info terms privacy meandyou',
            icon: Info,
            onClick: () => setSubPage('about'),
          },
        ],
      },
      {
        title: 'Also from Me&U',
        rows: [
          {
            id: 'mu_ai',
            label: 'Me&U AI',
            subtitle: 'Get answers, caption ideas, and creator advice',
            keywords: 'gemini ai assistant prompt captions',
            icon: Bot,
            accentDot: true,
            onClick: () => setSubPage('mu_ai'),
          },
          {
            id: 'notes',
            label: 'Notes',
            subtitle: 'Share ideas and join community conversations',
            keywords: 'threads community posts polls',
            icon: AtSign,
            onClick: () => onNavigate('home'),
          },
          {
            id: 'edits',
            label: 'Edits',
            subtitle: 'Create videos and reels with studio tools',
            keywords: 'video editor reel trim create studio',
            icon: Scissors,
            accentDot: true,
            onClick: () => onNavigate('create'),
          },
          {
            id: 'more_mu',
            label: 'More from Me&U',
            keywords: 'live library messages reels studio',
            icon: InfinityIcon,
            onClick: () => setSubPage('more_mu'),
          },
        ],
      },
      {
        title: 'Login',
        rows: [
          {
            id: 'add_profile',
            label: 'Add profile',
            keywords: 'sign in register switch account google apple mobile',
            icon: UserPlus,
            primaryText: true,
            onClick: onNeedAuth,
          },
          ...(currentUser
            ? [
                {
                  id: 'logout',
                  label: 'Log out',
                  keywords: 'sign out exit session',
                  icon: LogOut,
                  danger: true,
                  onClick: onLogout,
                },
              ]
            : []),
        ],
      },
    ],
    [
      summary,
      settings,
      muOneActive,
      muPlusActive,
      closeFriendIds.length,
      blockedUserIds.length,
      currentUser,
      onNavigate,
      onNeedAuth,
      onLogout,
    ]
  );

  const filteredSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sections;
    return sections
      .map((sec) => ({
        ...sec,
        rows: sec.rows.filter(
          (r) =>
            r.label.toLowerCase().includes(q) ||
            (r.subtitle || '').toLowerCase().includes(q) ||
            (r.keywords || '').toLowerCase().includes(q) ||
            sec.title.toLowerCase().includes(q)
        ),
      }))
      .filter((sec) => sec.rows.length > 0);
  }, [sections, search]);

  const pageTitleMap: Record<Exclude<SubPageId, null>, string> = {
    mu_account: 'Me&U Account',
    saved: 'Saved',
    archive: 'Archive',
    activity: 'Your activity',
    notifications: 'Notifications',
    time_management: 'Time management',
    tablets: 'Me&U for tablets',
    tv: 'Me&U for TV',
    sub_one: 'Me&U One',
    sub_plus: 'Me&U Plus',
    sub_all: 'All subscriptions',
    pro_dashboard: 'Professional dashboard',
    profile_type: 'Profile type and tools',
    ads_payments: 'Ads payments',
    privacy: 'Profile privacy',
    close_friends: 'Close Friends',
    crossposting: 'Crossposting',
    blocked: 'Blocked',
    story_live_location: 'Story, live and location',
    friends_activity: 'Activity in Friends feed',
    like_share_counts: 'Like and share counts',
    device_permissions: 'Device permissions',
    archiving_downloading: 'Archiving and downloading',
    accessibility: 'Accessibility',
    language: 'Language and translations',
    data_usage: 'Data usage and media quality',
    app_websites: 'App website permissions',
    supervision: 'Supervision for Teen Accounts',
    orders: 'Orders and payments',
    help: 'Help',
    ai_support: 'Me&U AI support assistant',
    privacy_center: 'Privacy Center',
    profile_status: 'Profile status',
    about: 'About Me&U',
    mu_ai: 'Me&U AI',
    more_mu: 'More from Me&U',
  };

  const renderAiChat = (mode: 'assistant' | 'support') => {
    const history = mode === 'support' ? aiSupportMessages : aiMessages;
    return (
      <div className="space-y-4">
        <div className="rounded-3xl p-5 mu-glass space-y-3 min-h-[260px] flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-white/10">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5 mu-accent-text" />
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                {mode === 'support' ? 'Me&U AI Support' : 'Me&U AI Assistant'}
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {summary?.aiConfigured === false ? 'Key needed in Secrets' : 'Server AI'}
            </span>
          </div>

          <div className="flex-1 space-y-2.5 max-h-72 overflow-y-auto mu-scrollbar pr-1">
            {history.length === 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                {mode === 'support'
                  ? 'Ask anything about privacy, Close Friends, blocked users, or creator settings (English or Hinglish).'
                  : 'Ask for reel captions, hashtags, video scripts, or creator ideas (English or Hinglish).'}
              </p>
            )}
            {history.map((m, idx) => (
              <div
                key={idx}
                className={`p-3 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'mu-accent-bg ml-8'
                    : m.role === 'error'
                      ? 'bg-rose-500/15 text-rose-500 mr-4'
                      : 'bg-slate-100 dark:bg-white/[0.06] text-slate-900 dark:text-white mr-4'
                }`}
              >
                {m.text}
              </div>
            ))}
            {aiBusy && <p className="text-xs text-slate-400 px-2">Thinking...</p>}
          </div>

          <form onSubmit={(e) => sendAiPrompt(mode, e)} className="flex gap-2 pt-2">
            <input
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder={mode === 'support' ? 'Describe your question...' : 'Ask Me&U AI...'}
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={aiBusy || !aiInput.trim()}
              className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  };

  // Sub-page view
  if (subPage) {
    return (
      <div className="max-w-2xl mx-auto space-y-5 mu-enter">
        <div className="flex items-center gap-3 pb-2 border-b border-slate-200/70 dark:border-white/[0.08]">
          <button
            onClick={() => setSubPage(null)}
            className="w-10 h-10 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-900 dark:text-white"
            aria-label="Back to Settings and activity"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            {pageTitleMap[subPage]}
          </h1>
        </div>

        {subPage === 'mu_account' && (
          <div className="space-y-5">
            <section className="rounded-3xl p-5 mu-glass space-y-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Palette className="w-4 h-4 mu-accent-text" /> Appearance &amp; Theme
                  </h2>
                  <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200/70 dark:border-white/10">
                    {(['light', 'dark'] as const).map((th) => (
                      <button
                        key={th}
                        onClick={() => updateSetting({ theme: th })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize flex items-center gap-1.5 transition-colors ${
                          settings.theme === th ? 'mu-accent-bg shadow-sm' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {th === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                        {th}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {MU_THEME_PRESETS.map((preset) => {
                    const active = (settings.themePreset || 'emerald') === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => updateSetting({ themePreset: preset.id as MuThemePresetId })}
                        className={`p-2.5 rounded-2xl text-left transition-all border ${
                          active
                            ? 'mu-accent-soft font-semibold'
                            : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200/80 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-5 h-5 rounded-full shrink-0 border border-white/60 shadow-sm"
                            style={{ background: `linear-gradient(135deg, ${preset.accent}, ${preset.accentSecondary})` }}
                          />
                          <span className="text-xs text-slate-900 dark:text-white truncate">{preset.name}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 cursor-pointer">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">Custom Theme Color</p>
                    <p className="text-[11px] text-slate-500">Pick any color for your own Me&amp;U theme</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono-num text-[11px] text-slate-500 uppercase">
                      {settings.customAccentColor || '#0D9488'}
                    </span>
                    <input
                      type="color"
                      value={settings.customAccentColor || '#0D9488'}
                      onChange={(e) => updateSetting({ themePreset: 'custom', customAccentColor: e.target.value })}
                      className="w-9 h-9 rounded-lg border border-slate-300 dark:border-white/20 cursor-pointer bg-transparent"
                      aria-label="Choose custom theme color"
                    />
                  </div>
                </label>
              </div>

              {currentUser ? (
                <form onSubmit={saveAccountDetails} className="space-y-3 pt-3 border-t border-slate-200/70 dark:border-white/10">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Signed in as <strong className="text-slate-900 dark:text-white">@{currentUser.username}</strong>
                    {summary?.email ? ` · ${summary.email}` : ''}
                    {summary?.maskedMobile ? ` · ${summary.maskedMobile}` : ''}
                  </div>
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Display name"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
                  />
                  <textarea
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    rows={2}
                    placeholder="Bio"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
                  />
                  <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                    <ToggleRow
                      label="Cross-profile experiences"
                      description="Sync theme, language, and saved preferences across devices."
                      checked={settings.crossProfileSync !== false}
                      onChange={(v) => updateSetting({ crossProfileSync: v })}
                    />
                    <ToggleRow
                      label="Personalized ad preferences"
                      description="Allow Me&U to suggest relevant promotions based on your interests."
                      checked={settings.adPersonalization !== false}
                      onChange={(v) => updateSetting({ adPersonalization: v })}
                    />
                  </div>
                  <button type="submit" className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
                    Save Account Details
                  </button>
                </form>
              ) : (
                <button
                  onClick={onNeedAuth}
                  className="px-5 py-2.5 rounded-xl mu-accent-bg text-xs font-semibold"
                >
                  Sign In to manage personal details
                </button>
              )}
            </section>

            <SecurityCenterCard currentUser={currentUser} onNeedAuth={onNeedAuth} onNotify={onNotify} />
          </div>
        )}

        {subPage === 'saved' && (
          <div className="space-y-4">
            {!currentUser ? (
              <div className="rounded-3xl p-8 mu-glass text-center space-y-3">
                <p className="text-sm text-slate-500">Sign in to view your saved videos and reels.</p>
                <button onClick={onNeedAuth} className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold">Sign In</button>
              </div>
            ) : (
              <>
                <section className="rounded-3xl p-5 mu-glass space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Saved Videos ({libraryData.savedVideos.length})
                  </h2>
                  {libraryData.savedVideos.length === 0 ? (
                    <p className="text-xs text-slate-500">No saved videos yet.</p>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {libraryData.savedVideos.map((v) => (
                        <button
                          key={v.id}
                          onClick={() => onOpenVideo?.(v)}
                          className="rounded-2xl overflow-hidden bg-slate-100 dark:bg-white/[0.04] text-left border border-slate-200/70 dark:border-white/10"
                        >
                          <div className="relative aspect-video">
                            <MuImg src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />
                            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono-num">
                              {formatDuration(v.durationSec)}
                            </span>
                          </div>
                          <p className="p-2.5 text-xs font-medium text-slate-900 dark:text-white line-clamp-1">{v.title}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
                <section className="rounded-3xl p-5 mu-glass space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Saved Reels ({libraryData.savedReels.length})
                  </h2>
                  {libraryData.savedReels.length === 0 ? (
                    <p className="text-xs text-slate-500">No saved reels yet.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {libraryData.savedReels.map((r) => (
                        <button
                          key={r.id}
                          onClick={() => onNavigate('reels')}
                          className="relative aspect-[9/14] rounded-2xl overflow-hidden bg-slate-900 text-left"
                        >
                          <MuImg src={r.coverUrl} alt={r.caption} className="w-full h-full object-cover" />
                          <p className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 text-[11px] text-white line-clamp-1">
                            {r.caption}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {subPage === 'archive' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            {!currentUser ? (
              <div className="text-center py-6 space-y-3">
                <p className="text-sm text-slate-500">Sign in to access your story archive and highlights.</p>
                <button onClick={onNeedAuth} className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold">Sign In</button>
              </div>
            ) : (
              <>
                <form onSubmit={createHighlight} className="flex gap-2">
                  <input
                    value={hlTitle}
                    onChange={(e) => setHlTitle(e.target.value)}
                    placeholder="Create highlight from archive..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
                  />
                  <button type="submit" className="px-4 py-2 rounded-xl mu-accent-bg text-xs font-semibold flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </form>
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Highlights ({archive.highlights.length})</h3>
                  <div className="flex flex-wrap gap-3">
                    {archive.highlights.map((h) => (
                      <div key={h.id} className="flex flex-col items-center gap-1">
                        <div className="w-14 h-14 rounded-full border-2 border-violet-500/40" style={{ backgroundColor: h.coverColor }} />
                        <span className="text-xs text-slate-700 dark:text-slate-300">{h.title}</span>
                      </div>
                    ))}
                    {archive.highlights.length === 0 && <p className="text-xs text-slate-500">No highlights saved yet.</p>}
                  </div>
                </div>
                <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-white/10">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Archived Stories ({archive.stories.length})</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {archive.stories.map((s) => (
                      <div key={s.id} className="rounded-2xl p-3 text-white text-xs min-h-[100px] flex flex-col justify-between" style={{ background: s.textBackground }}>
                        <p className="line-clamp-3">{s.caption || 'Media story'}</p>
                        <span className="text-[10px] opacity-80">{timeAgo(s.createdAt)}</span>
                      </div>
                    ))}
                    {archive.stories.length === 0 && <p className="text-xs text-slate-500 col-span-full">Your archived stories will appear here.</p>}
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {subPage === 'activity' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: 'Watch history', val: summary?.watchHistoryCount ?? libraryData.watchHistory.length },
                { label: 'Likes given', val: summary?.likesGivenCount ?? 0 },
                { label: 'Comments', val: summary?.commentsCount ?? 0 },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl p-4 mu-glass text-center">
                  <p className="font-mono-num text-xl font-bold text-slate-900 dark:text-white">{stat.val}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{stat.label}</p>
                </div>
              ))}
            </div>
            <section className="rounded-3xl p-5 mu-glass space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recently watched</h2>
                {currentUser && libraryData.watchHistory.length > 0 && (
                  <button onClick={clearHistory} className="text-xs text-rose-500 font-medium">Clear history</button>
                )}
              </div>
              {libraryData.watchHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No watch history recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                  {libraryData.watchHistory.map((h) => (
                    <button
                      key={h.videoId}
                      onClick={() => h.video && onOpenVideo?.(h.video)}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left"
                    >
                      <span className="text-sm text-slate-900 dark:text-white truncate">{h.video?.title || h.videoId}</span>
                      <span className="text-[11px] text-slate-500 shrink-0">{timeAgo(h.watchedAt)}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {subPage === 'notifications' && (
          <section className="rounded-3xl p-5 mu-glass divide-y divide-slate-200/60 dark:divide-white/[0.06]">
            <ToggleRow
              label="Pause all notifications"
              description="Temporarily mute Me&U push and in-app alerts."
              checked={!settings.notificationsEnabled}
              onChange={(paused) => updateSetting({ notificationsEnabled: !paused })}
            />
            {(
              [
                ['likes', 'Likes on videos, reels & posts'],
                ['comments', 'Comments and replies'],
                ['follows', 'New followers'],
                ['messages', 'Direct & group messages'],
                ['live', 'Live stream alerts'],
                ['stories', 'Story reactions & replies'],
                ['system', 'Account & security updates'],
              ] as const
            ).map(([key, label]) => (
              <ToggleRow
                key={key}
                label={label}
                checked={Boolean(notifPrefs[key])}
                onChange={(val) => updateSetting({ notificationPrefs: { ...notifPrefs, [key]: val } })}
              />
            ))}
          </section>
        )}

        {subPage === 'time_management' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">Daily time limit (minutes)</label>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={15}
                  max={480}
                  step={15}
                  value={screenTime}
                  onChange={(e) => setScreenTime(Number(e.target.value))}
                  className="flex-1 accent-[var(--mu-accent)]"
                />
                <span className="font-mono-num text-sm font-semibold text-slate-900 dark:text-white w-16 text-right">
                  {screenTime}m
                </span>
              </div>
            </div>
            <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
              <ToggleRow
                label="Quiet mode"
                description="Mute notifications during focus and sleep hours."
                checked={Boolean(settings.quietMode)}
                onChange={(v) => updateSetting({ quietMode: v })}
              />
              <ToggleRow
                label="Take a break reminders"
                description="Show a gentle reminder during long viewing sessions."
                checked={settings.breakReminders !== false}
                onChange={(v) => updateSetting({ breakReminders: v })}
              />
            </div>
            <button onClick={saveParental} className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
              Save Time Limit
            </button>
          </section>
        )}

        {subPage === 'tablets' && (
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Optimize Me&amp;U for widescreen tablets and foldable devices with split navigation and adaptive grids.
            </p>
            <ToggleRow
              label="Split-pane tablet layout"
              description="Keep navigation rail visible alongside feeds on wide displays."
              checked={settings.tabletSplitLayout !== false}
              onChange={(v) => updateSetting({ tabletSplitLayout: v })}
            />
          </section>
        )}

        {subPage === 'tv' && (
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Enable Theater Mode for comfortable viewing on TVs, projectors, and desktop monitors.
            </p>
            <ToggleRow
              label="TV / Theater Mode"
              description="Use wider content framing and higher-contrast media controls."
              checked={Boolean(settings.tvTheaterMode)}
              onChange={(v) => updateSetting({ tvTheaterMode: v })}
            />
          </section>
        )}

        {(subPage === 'sub_one' || subPage === 'sub_plus' || subPage === 'sub_all') && (
          <div className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Note: Live payment gateway billing is not attached yet — activating a plan saves the subscription state and creates a preview receipt inside Orders and payments.
            </p>
            {(subPage === 'sub_one' || subPage === 'sub_all') && (
              <div className="rounded-3xl p-5 mu-glass flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 mu-accent-text" /> Me&amp;U One
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Ad-light viewing, priority uploads &amp; cloud drafts · ₹149/mo</p>
                </div>
                <button
                  onClick={() => toggleSubscription('muOne')}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                    muOneActive ? 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-white' : 'mu-accent-bg'
                  }`}
                >
                  {muOneActive ? 'Cancel Me&U One' : 'Activate Me&U One'}
                </button>
              </div>
            )}
            {(subPage === 'sub_plus' || subPage === 'sub_all') && (
              <div className="rounded-3xl p-5 mu-glass flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Diamond className="w-4 h-4 text-cyan-500" /> Me&amp;U Plus
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Verified badge eligibility, creator analytics &amp; HD streaming · ₹299/mo</p>
                </div>
                <button
                  onClick={() => toggleSubscription('muPlus')}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                    muPlusActive ? 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-white' : 'bg-cyan-600 text-white'
                  }`}
                >
                  {muPlusActive ? 'Cancel Me&U Plus' : 'Activate Me&U Plus'}
                </button>
              </div>
            )}
            {subPage === 'sub_all' && (
              <div className="rounded-3xl p-5 mu-glass flex items-center justify-between text-sm">
                <span className="text-slate-600 dark:text-slate-300">Active creator memberships</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
                  {summary?.activeMembershipsCount ?? 0}
                </span>
              </div>
            )}
          </div>
        )}

        {subPage === 'pro_dashboard' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { label: 'Total views', val: formatCount(summary?.totalViews ?? 0) },
                { label: 'Uploads', val: String(summary?.uploadsCount ?? videos.filter((v) => v.authorId === currentUser?.id).length + reels.filter((r) => r.authorId === currentUser?.id).length) },
                { label: 'Followers', val: formatCount(currentUser?.followersCount ?? 0) },
              ].map((m) => (
                <div key={m.label} className="rounded-2xl p-4 mu-glass">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 dark:text-white mt-1">{m.val}</p>
                </div>
              ))}
            </div>
            <button
              onClick={() => onNavigate('studio')}
              className="w-full py-3 rounded-2xl mu-accent-bg text-sm font-semibold"
            >
              Open Full Creator Studio
            </button>
          </div>
        )}

        {subPage === 'profile_type' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {(['personal', 'creator', 'business'] as const).map((type) => {
                const active = (summary?.accountType || currentUser?.accountType || 'creator') === type;
                return (
                  <button
                    key={type}
                    onClick={() => switchAccountType(type)}
                    className={`py-2.5 rounded-xl text-xs font-semibold capitalize border transition-colors ${
                      active
                        ? 'mu-accent-bg border-violet-500'
                        : 'bg-slate-100 dark:bg-white/[0.05] text-slate-700 dark:text-slate-300 border-transparent'
                    }`}
                  >
                    {type}
                  </button>
                );
              })}
            </div>
            <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-3">
              <ToggleRow
                label="Channel monetization & memberships"
                description="Let followers join paid monthly supporter tiers."
                checked={monetized}
                onChange={setMonetized}
              />
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min={29}
                  max={9999}
                  value={priceInr}
                  onChange={(e) => setPriceInr(Number(e.target.value))}
                  className="w-36 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm font-mono-num text-slate-900 dark:text-white"
                />
                <span className="text-xs text-slate-500">INR / month</span>
                <button onClick={saveChannelMonetization} className="ml-auto px-4 py-2 rounded-xl mu-accent-bg text-xs font-semibold">
                  Save
                </button>
              </div>
            </div>
          </section>
        )}

        {subPage === 'ads_payments' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <ToggleRow
              label="Personalized promotions"
              description="Allow interest-based ad preferences on Me&U."
              checked={settings.adPersonalization !== false}
              onChange={(v) => updateSetting({ adPersonalization: v })}
            />
            <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ad billing history</h3>
              {(summary?.orders || []).filter((o) => o.category === 'ads').length === 0 ? (
                <p className="text-xs text-slate-500">No ad payments yet. Connect a payment gateway before running paid campaigns.</p>
              ) : (
                (summary?.orders || [])
                  .filter((o) => o.category === 'ads')
                  .map((o) => (
                    <div key={o.id} className="flex items-center justify-between text-xs py-2">
                      <span className="text-slate-800 dark:text-slate-200">{o.title}</span>
                      <span className="font-mono-num">₹{o.amountInr}</span>
                    </div>
                  ))
              )}
            </div>
          </section>
        )}

        {subPage === 'privacy' && (
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <ToggleRow
              label="Private profile"
              description="Only approved followers can see your private videos, stories, and reels."
              checked={settings.isPrivate}
              onChange={(v) => updateSetting({ isPrivate: v })}
            />
          </section>
        )}

        {subPage === 'close_friends' && (
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Choose who sees your Close Friends stories ({closeFriendIds.length} selected).
            </p>
            {!currentUser ? (
              <button onClick={onNeedAuth} className="px-4 py-2 rounded-xl mu-accent-bg text-xs font-semibold">Sign In</button>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                {otherUsers.map((u) => {
                  const selected = closeFriendIds.includes(u.id);
                  return (
                    <div key={u.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar user={u} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{u.displayName}</p>
                          <p className="text-xs text-slate-500">@{u.username}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => toggleCloseFriend(u.id)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
                          selected ? 'bg-emerald-500 text-white' : 'bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-white'
                        }`}
                      >
                        {selected ? 'Added' : 'Add'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {subPage === 'crossposting' && (
          <section className="rounded-3xl p-5 mu-glass divide-y divide-slate-200/60 dark:divide-white/[0.06]">
            <ToggleRow
              label="Crosspost reels to Home feed"
              description="Automatically show newly published reels to your followers."
              checked={settings.crosspostToReels !== false}
              onChange={(v) => updateSetting({ crosspostToReels: v })}
            />
            <ToggleRow
              label="Share Notes with followers"
              description="Sync short updates to community conversations."
              checked={settings.crosspostToNotes !== false}
              onChange={(v) => updateSetting({ crosspostToNotes: v })}
            />
            <ToggleRow
              label="Auto-share stories to archive"
              description="Keep a private copy after 24 hours."
              checked={Boolean(settings.shareStoriesAuto)}
              onChange={(v) => updateSetting({ shareStoriesAuto: v })}
            />
          </section>
        )}

        {subPage === 'blocked' && (
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Blocked accounts cannot appear in your feeds ({blockedUserIds.length} blocked).
            </p>
            {!currentUser ? (
              <button onClick={onNeedAuth} className="px-4 py-2 rounded-xl mu-accent-bg text-xs font-semibold">Sign In</button>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                {otherUsers.map((u) => {
                  const isBlocked = blockedUserIds.includes(u.id);
                  return (
                    <div key={u.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar user={u} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{u.displayName}</p>
                          <p className="text-xs text-slate-500">@{u.username}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => toggleBlockUser(u.id)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
                          isBlocked ? 'bg-rose-500 text-white' : 'bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-white'
                        }`}
                      >
                        {isBlocked ? 'Unblock' : 'Block'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {subPage === 'story_live_location' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-white mb-2">Who can reply to your stories</p>
              <div className="grid grid-cols-3 gap-2">
                {(['everyone', 'followers', 'off'] as const).map((opt) => (
                  <button
                    key={opt}
                    onClick={() => updateSetting({ allowStoryReplies: opt })}
                    className={`py-2 rounded-xl text-xs font-semibold capitalize ${
                      settings.allowStoryReplies === opt
                        ? 'mu-accent-bg'
                        : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
            <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
              <ToggleRow
                label="Share approximate location in stories"
                description="Off by default for your privacy."
                checked={Boolean(settings.shareLocationInStories)}
                onChange={(v) => updateSetting({ shareLocationInStories: v })}
              />
              <ToggleRow
                label="Allow Live stream co-host invites"
                checked={settings.allowLiveInvites !== false}
                onChange={(v) => updateSetting({ allowLiveInvites: v })}
              />
            </div>
          </section>
        )}

        {subPage === 'friends_activity' && (
          <section className="rounded-3xl p-5 mu-glass">
            <ToggleRow
              label="Show my likes & notes in Friends feed"
              description="Let mutual followers see reels and videos you interact with."
              checked={settings.showActivityInFriendsFeed !== false}
              onChange={(v) => updateSetting({ showActivityInFriendsFeed: v })}
            />
          </section>
        )}

        {subPage === 'like_share_counts' && (
          <section className="rounded-3xl p-5 mu-glass divide-y divide-slate-200/60 dark:divide-white/[0.06]">
            <ToggleRow
              label="Hide like counts"
              description="Hide total like counts on posts, videos, and reels."
              checked={Boolean(settings.hideLikeCounts)}
              onChange={(v) => updateSetting({ hideLikeCounts: v })}
            />
            <ToggleRow
              label="Hide share counts"
              description="Hide share counts on your published content."
              checked={Boolean(settings.hideShareCounts)}
              onChange={(v) => updateSetting({ hideShareCounts: v })}
            />
          </section>
        )}

        {subPage === 'device_permissions' && (
          <section className="rounded-3xl p-5 mu-glass divide-y divide-slate-200/60 dark:divide-white/[0.06]">
            {[
              { label: 'Camera', status: permStatus.camera, icon: Camera, action: () => requestMediaPermission('camera') },
              { label: 'Microphone', status: permStatus.microphone, icon: Mic, action: () => requestMediaPermission('microphone') },
              { label: 'Notifications', status: permStatus.notifications, icon: Bell, action: requestNotificationPermission },
            ].map(({ label, status, icon: Icon, action }) => (
              <div key={label} className="py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Icon className="w-4 h-4 mu-accent-text" />
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{label}</p>
                    <p className="text-xs text-slate-500 capitalize">Status: {status}</p>
                  </div>
                </div>
                <button
                  onClick={action}
                  className="px-3.5 py-1.5 rounded-xl mu-accent-bg text-xs font-semibold"
                >
                  {status === 'granted' ? 'Recheck' : 'Allow'}
                </button>
              </div>
            ))}
          </section>
        )}

        {subPage === 'archiving_downloading' && (
          <section className="rounded-3xl p-5 mu-glass divide-y divide-slate-200/60 dark:divide-white/[0.06]">
            <ToggleRow
              label="Archive stories automatically"
              checked={settings.archiveStoriesAutomatically !== false}
              onChange={(v) => updateSetting({ archiveStoriesAutomatically: v })}
            />
            <ToggleRow
              label="Archive posts automatically"
              checked={Boolean(settings.archivePostsAutomatically)}
              onChange={(v) => updateSetting({ archivePostsAutomatically: v })}
            />
            <ToggleRow
              label="Allow media downloads"
              checked={settings.allowMediaDownloads !== false}
              onChange={(v) => updateSetting({ allowMediaDownloads: v })}
            />
            <ToggleRow
              label="Save original uploaded photos"
              checked={Boolean(settings.saveOriginalPhotos)}
              onChange={(v) => updateSetting({ saveOriginalPhotos: v })}
            />
          </section>
        )}

        {subPage === 'accessibility' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
              <ToggleRow
                label="Always show captions"
                checked={accPrefs.captionsAlwaysOn}
                onChange={(v) => updateSetting({ accessibility: { ...accPrefs, captionsAlwaysOn: v } })}
              />
              <ToggleRow
                label="Reduce motion & animations"
                checked={accPrefs.reducedMotion}
                onChange={(v) => updateSetting({ accessibility: { ...accPrefs, reducedMotion: v } })}
              />
              <ToggleRow
                label="High contrast mode"
                checked={accPrefs.highContrast}
                onChange={(v) => updateSetting({ accessibility: { ...accPrefs, highContrast: v } })}
              />
            </div>
            <div className="pt-2">
              <p className="text-xs font-medium text-slate-500 mb-2">Text size</p>
              <div className="grid grid-cols-3 gap-2">
                {(['sm', 'md', 'lg'] as const).map((sz) => (
                  <button
                    key={sz}
                    onClick={() => updateSetting({ accessibility: { ...accPrefs, fontScale: sz } })}
                    className={`py-2 rounded-xl text-xs font-semibold ${
                      accPrefs.fontScale === sz
                        ? 'mu-accent-bg'
                        : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {sz === 'sm' ? 'Compact' : sz === 'md' ? 'Default' : 'Large'}
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {subPage === 'language' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'en' as const, label: 'English' },
                { id: 'hi' as const, label: 'हिन्दी (Hindi)' },
              ].map((langOpt) => (
                <button
                  key={langOpt.id}
                  onClick={() => updateSetting({ language: langOpt.id })}
                  className={`py-2.5 rounded-xl text-sm font-semibold ${
                    settings.language === langOpt.id
                      ? 'mu-accent-bg'
                      : 'bg-slate-100 dark:bg-white/[0.06] text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {langOpt.label}
                </button>
              ))}
            </div>
            <ToggleRow
              label="Auto-translate captions & comments"
              checked={Boolean(settings.autoTranslate)}
              onChange={(v) => updateSetting({ autoTranslate: v })}
            />
          </section>
        )}

        {subPage === 'data_usage' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
              <ToggleRow
                label="Data saver mode"
                checked={settings.dataSaver}
                onChange={(v) => updateSetting({ dataSaver: v })}
              />
              <ToggleRow
                label="Autoplay videos & reels"
                checked={settings.autoplay}
                onChange={(v) => updateSetting({ autoplay: v })}
              />
              <ToggleRow
                label="Upload at highest quality"
                checked={settings.highQualityUploads !== false}
                onChange={(v) => updateSetting({ highQualityUploads: v })}
              />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-2">Mobile media quality</p>
              <div className="grid grid-cols-3 gap-2">
                {(['saver', 'standard', 'high'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => updateSetting({ cellularDataMode: m })}
                    className={`py-2 rounded-xl text-xs font-semibold capitalize ${
                      (settings.cellularDataMode || 'standard') === m
                        ? 'mu-accent-bg'
                        : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {subPage === 'app_websites' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <ToggleRow
              label="Save link history"
              description="Keep a private history of external links opened inside Me&U."
              checked={Boolean(settings.linkHistoryEnabled)}
              onChange={(v) => updateSetting({ linkHistoryEnabled: v })}
            />
            <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Connected apps</h3>
              {(settings.connectedApps || []).length === 0 ? (
                <p className="text-xs text-slate-500">No external apps connected.</p>
              ) : (
                (settings.connectedApps || []).map((app) => (
                  <div key={app.id} className="flex items-center justify-between py-2.5 gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">{app.name}</p>
                      <p className="text-xs text-slate-500">{app.permission}</p>
                    </div>
                    <button
                      onClick={() => removeConnectedApp(app.id)}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-rose-500 text-xs font-semibold"
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {subPage === 'supervision' && (
          <section className="rounded-3xl p-5 mu-glass space-y-4">
            <ToggleRow
              label="Restricted content filter"
              description="Filter sensitive videos and comments for teen accounts."
              checked={restrictedMode}
              onChange={setRestrictedMode}
            />
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Daily screen time limit (min)</label>
                <input
                  type="number"
                  min={15}
                  max={480}
                  value={screenTime}
                  onChange={(e) => setScreenTime(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm font-mono-num text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Guardian PIN (4–6 digits)</label>
                <input
                  type="password"
                  maxLength={6}
                  value={parentalPin}
                  onChange={(e) => setParentalPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="Optional"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <button onClick={saveParental} className="px-5 py-2 rounded-xl bg-cyan-600 text-white text-xs font-semibold">
              Save Supervision Controls
            </button>
          </section>
        )}

        {subPage === 'orders' && (
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            {!summary?.orders?.length ? (
              <p className="text-sm text-slate-500">No orders or receipts yet. Activating Me&amp;U One or Me&amp;U Plus records a preview receipt here.</p>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                {summary.orders.map((o) => (
                  <div key={o.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">{o.title}</p>
                      <p className="text-xs text-slate-500">{timeAgo(o.createdAt)} · {o.status}</p>
                    </div>
                    <span className="font-mono-num text-sm font-semibold text-emerald-500">₹{o.amountInr}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {subPage === 'help' && (
          <div className="space-y-4">
            <form onSubmit={submitSupportTicket} className="rounded-3xl p-5 mu-glass space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Support, Bug Report &amp; Complaint Center
              </h2>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'support' as const, label: 'Support' },
                  { id: 'bug' as const, label: 'Bug Report' },
                  { id: 'complaint' as const, label: 'Complaint' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTicketCategory(opt.id)}
                    className={`py-2 rounded-xl text-xs font-semibold transition-colors ${
                      ticketCategory === opt.id
                        ? opt.id === 'bug'
                          ? 'bg-amber-500 text-white'
                          : opt.id === 'complaint'
                            ? 'bg-rose-600 text-white'
                            : 'mu-accent-bg'
                        : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 shrink-0">Priority:</span>
                {(['low', 'medium', 'high'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setTicketSeverity(sev)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                      ticketSeverity === sev
                        ? sev === 'high'
                          ? 'bg-rose-500/20 text-rose-500 border border-rose-500/40'
                          : sev === 'medium'
                            ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                            : 'bg-emerald-500/20 text-emerald-500 border border-emerald-500/40'
                        : 'bg-slate-100 dark:bg-white/[0.05] text-slate-500'
                    }`}
                  >
                    {sev}
                  </button>
                ))}
              </div>
              <input
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                placeholder={
                  ticketCategory === 'bug'
                    ? 'Bug summary (e.g. Call button issue on Android)'
                    : ticketCategory === 'complaint'
                      ? 'Complaint subject (e.g. Harassment, fake account)'
                      : 'Subject (e.g. Account issue, Privacy question)'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
              />
              <textarea
                value={ticketMessage}
                onChange={(e) => setTicketMessage(e.target.value)}
                rows={3}
                placeholder={
                  ticketCategory === 'bug'
                    ? 'Steps to reproduce the bug...'
                    : ticketCategory === 'complaint'
                      ? 'Share full details of your complaint...'
                      : 'Describe how we can help...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={ticketBusy}
                className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold disabled:opacity-60"
              >
                {ticketBusy
                  ? 'Sending...'
                  : ticketCategory === 'bug'
                    ? 'Submit Bug Report'
                    : ticketCategory === 'complaint'
                      ? 'Submit Complaint'
                      : 'Send Support Ticket'}
              </button>
            </form>

            {(summary?.supportTickets || []).length > 0 && (
              <section className="rounded-3xl p-5 mu-glass space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Your Reports &amp; Tickets</h3>
                <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                  {summary!.supportTickets.map((tk) => (
                    <div key={tk.id} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
                          <span>{tk.subject}</span>
                          {tk.category && (
                            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-violet-500/15 mu-accent-text">
                              {tk.category}
                            </span>
                          )}
                        </p>
                        <span className="text-[11px] font-medium capitalize text-emerald-500">{tk.status.replace('_', ' ')}</span>
                      </div>
                      <p className="text-xs text-slate-500">{tk.message}</p>
                      {tk.adminReply && (
                        <p className="text-xs text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 rounded-xl px-2.5 py-1.5 mt-1">
                          <strong>Admin reply:</strong> {tk.adminReply}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {subPage === 'ai_support' && renderAiChat('support')}
        {subPage === 'mu_ai' && renderAiChat('assistant')}

        {subPage === 'privacy_center' && (
          <section className="rounded-3xl p-5 mu-glass space-y-3">
            {onOpenPrivacy && (
              <button
                onClick={onOpenPrivacy}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-slate-100/80 dark:bg-white/[0.05] text-sm font-medium text-slate-900 dark:text-white"
              >
                <span>Read Me&amp;U Privacy Policy (EN / हिन्दी)</span>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
            )}
            <button
              onClick={downloadMyData}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-slate-100/80 dark:bg-white/[0.05] text-sm font-medium text-slate-900 dark:text-white"
            >
              <span>Download a copy of your data (JSON)</span>
              <Download className="w-4 h-4 mu-accent-text" />
            </button>
            {currentUser && (
              <div className="pt-3 border-t border-slate-200/70 dark:border-white/10">
                {!confirmDelete ? (
                  <button
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center gap-2 text-xs font-semibold text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" /> Delete account permanently
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-rose-500/10">
                    <span className="text-xs text-rose-500 font-medium">Confirm permanent account deletion?</span>
                    <div className="flex gap-2">
                      <button onClick={() => setConfirmDelete(false)} className="px-3 py-1 rounded-lg bg-slate-200 dark:bg-white/10 text-xs">
                        Cancel
                      </button>
                      <button onClick={deleteAccount} className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold">
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {subPage === 'profile_status' && (
          <div className="space-y-4">
            <section className="rounded-3xl p-5 mu-glass space-y-3">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-500">
                {currentUser?.frozen ? (
                  <>
                    <ShieldAlert className="w-5 h-5 text-amber-500" />
                    <span className="text-amber-500">Account temporarily frozen</span>
                  </>
                ) : summary?.suspended ? (
                  <>
                    <AlertCircle className="w-5 h-5 text-rose-500" />
                    <span className="text-rose-500">Account restricted</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    <span>Your profile is in good standing</span>
                  </>
                )}
              </div>
              {currentUser?.frozen && (
                <p className="text-xs text-amber-600 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl p-3">
                  {currentUser.frozenReason || 'Please delete your flagged adult/sensitive upload to auto-unfreeze your account.'}
                </p>
              )}
              <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06] text-xs">
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-500">18+ Age verification</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {currentUser?.ageVerified18Plus || idVerifyInfo?.ageVerified18Plus ? 'Verified (18+)' : 'Pending DOB'}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-500">ID verification badge</span>
                  <span className="font-semibold capitalize text-slate-900 dark:text-white">
                    {idVerifyInfo?.isVerified ? 'Verified' : idVerifyInfo?.idVerification.status || currentUser?.idVerificationStatus || 'none'}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-500">Email verification</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{emailVerified || summary?.emailVerified ? 'Verified' : 'Unverified'}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-500">Mobile verification</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{summary?.mobileVerified ? 'Verified' : 'Not linked'}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-500">Community guideline reports against you</span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-white">{summary?.reportsAgainstUser ?? 0}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-500">Active sessions</span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-white">{summary?.activeSessions ?? 0}</span>
                </div>
              </div>
            </section>

            {/* Inbuilt Privacy-Safe Follower ID Verification Form */}
            {currentUser && (
              <section className="rounded-3xl p-5 mu-glass space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 mu-accent-text" />
                    <span>Follower ID Verification</span>
                  </h2>
                  <span
                    className={`text-[11px] font-semibold capitalize px-2.5 py-0.5 rounded-full ${
                      idVerifyInfo?.idVerification.status === 'verified' || currentUser.isVerified
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : idVerifyInfo?.idVerification.status === 'pending'
                          ? 'bg-amber-500/15 text-amber-500'
                          : idVerifyInfo?.idVerification.status === 'rejected'
                            ? 'bg-rose-500/15 text-rose-500'
                            : 'bg-slate-200 dark:bg-white/10 text-slate-500'
                    }`}
                  >
                    {currentUser.isVerified ? 'verified' : idVerifyInfo?.idVerification.status || 'not submitted'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Privacy-safe: Me&amp;U stores only the <strong>last 4 characters</strong> of your ID number (never the full number).
                </p>

                {idVerifyInfo?.idVerification.status === 'pending' && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 text-xs text-amber-600 dark:text-amber-300">
                    Your verification request ({idVerifyInfo.idVerification.docType?.toUpperCase()} ••••{idVerifyInfo.idVerification.last4}) is under admin review.
                  </div>
                )}

                {idVerifyInfo?.idVerification.status === 'rejected' && idVerifyInfo.idVerification.note && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3 text-xs text-rose-500">
                    Rejected: {idVerifyInfo.idVerification.note}
                  </div>
                )}

                {!currentUser.isVerified && idVerifyInfo?.idVerification.status !== 'pending' && (
                  <form onSubmit={submitIdVerification} className="space-y-3 pt-1">
                    <input
                      required
                      value={idFullName}
                      onChange={(e) => setIdFullName(e.target.value)}
                      placeholder="Full legal name (as on ID)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
                    />
                    <div className="grid grid-cols-2 gap-2.5">
                      <select
                        value={idDocType}
                        onChange={(e) => setIdDocType(e.target.value as typeof idDocType)}
                        className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm text-slate-900 dark:text-white"
                      >
                        <option value="aadhaar" className="bg-slate-900 text-white">Aadhaar</option>
                        <option value="pan" className="bg-slate-900 text-white">PAN Card</option>
                        <option value="passport" className="bg-slate-900 text-white">Passport</option>
                        <option value="voter_id" className="bg-slate-900 text-white">Voter ID</option>
                        <option value="driving_license" className="bg-slate-900 text-white">Driving License</option>
                      </select>
                      <input
                        required
                        maxLength={4}
                        value={idLast4}
                        onChange={(e) => setIdLast4(e.target.value.replace(/\s+/g, '').slice(0, 4).toUpperCase())}
                        placeholder="Last 4 digits/chars"
                        className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-sm font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-dashed border-slate-300 dark:border-white/20 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 mu-accent-text" />
                      <span>{idDocFile ? idDocFile.name : 'Upload masked ID photo (optional)'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => setIdDocFile(e.target.files?.[0] || null)}
                      />
                    </label>
                    <input
                      value={idNote}
                      onChange={(e) => setIdNote(e.target.value)}
                      placeholder="Optional note for reviewer"
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={idBusy}
                      className="px-5 py-2 rounded-xl mu-accent-bg text-xs font-semibold disabled:opacity-60"
                    >
                      {idBusy ? 'Submitting...' : 'Submit for Verification'}
                    </button>
                  </form>
                )}
              </section>
            )}
          </div>
        )}

        {subPage === 'about' && (
          <section className="rounded-3xl p-5 mu-glass space-y-5 text-sm text-slate-700 dark:text-slate-300">
            <div className="flex items-center gap-3.5">
              <img
                src="/mu-app-icon.jpg"
                alt="Me&U Primary App Icon"
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-[16px] object-cover shadow-lg shadow-violet-600/25 shrink-0"
              />
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-xl font-bold bg-gradient-to-r from-violet-500 via-pink-500 to-cyan-400 bg-clip-text text-transparent">
                    Me&amp;U
                  </span>
                  <span className="text-xs text-slate-500">Me&amp;U · v2.4</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Official app logo icon — ready for Web, Android APK &amp; GitHub
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-white/[0.04] flex flex-col items-center gap-2">
                <img
                  src="/mu-app-icon.jpg"
                  alt="Me&U Primary Icon"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-[20px] object-cover shadow-md"
                />
                <span className="text-xs font-medium text-slate-900 dark:text-white">Primary Icon</span>
                <a
                  href="/mu-app-icon.jpg"
                  download="mu-app-icon.jpg"
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg mu-accent-bg text-[11px] font-semibold"
                >
                  <Download className="w-3 h-3" /> Download
                </a>
              </div>
              <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-white/[0.04] flex flex-col items-center gap-2">
                <img
                  src="/mu-icon-alt.jpg"
                  alt="Me&U Alternate Icon"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-[20px] object-cover shadow-md"
                />
                <span className="text-xs font-medium text-slate-900 dark:text-white">Alternate Icon</span>
                <a
                  href="/mu-icon-alt.jpg"
                  download="mu-icon-alt.jpg"
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-800 dark:bg-white/15 text-white text-[11px] font-semibold"
                >
                  <Download className="w-3 h-3" /> Download
                </a>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Full-stack social media platform combining videos, reels, stories, community notes, real-time messaging, live streaming, and creator tools.
            </p>
            {onOpenPrivacy && (
              <button onClick={onOpenPrivacy} className="text-xs font-semibold mu-accent-text underline underline-offset-2">
                View Privacy Policy
              </button>
            )}
          </section>
        )}

        {subPage === 'more_mu' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { tab: 'reels' as const, label: 'Reels', icon: Clapperboard },
              { tab: 'live' as const, label: 'Live', icon: Radio },
              { tab: 'messages' as const, label: 'Messages', icon: MessageCircle },
              { tab: 'library' as const, label: 'Library', icon: ListVideo },
              { tab: 'studio' as const, label: 'Creator Studio', icon: BarChart3 },
              { tab: 'create' as const, label: 'Upload Studio', icon: Film },
            ].map(({ tab: target, label, icon: Icon }) => (
              <button
                key={target}
                onClick={() => onNavigate(target)}
                className="rounded-2xl p-4 mu-glass mu-glass-hover flex flex-col items-start gap-2 text-left"
              >
                <Icon className="w-5 h-5 mu-accent-text" />
                <span className="text-sm font-semibold text-slate-900 dark:text-white">{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Main "Settings and activity" directory view matching all 4 screenshots
  return (
    <div className="max-w-2xl mx-auto space-y-5 mu-enter">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => onNavigate('profile')}
          className="w-10 h-10 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-slate-900 dark:text-white"
          aria-label="Back to Profile"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Settings and activity
        </h1>
      </div>

      {/* Live Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search"
          className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-slate-200/70 dark:bg-white/[0.06] border border-transparent focus:border-violet-500/40 text-sm text-slate-900 dark:text-white placeholder:text-slate-500"
        />
      </div>

      {/* Quick Identity Strip */}
      {currentUser && (
        <button
          onClick={() => setSubPage('mu_account')}
          className="w-full rounded-2xl px-4 py-3 mu-glass flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Avatar user={currentUser} size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1 truncate">
                {currentUser.displayName}
                {currentUser.isVerified && <VerifiedIcon />}
              </p>
              <p className="text-xs text-slate-500 truncate">@{currentUser.username}</p>
            </div>
          </div>
          <Play className="w-4 h-4 text-slate-400 shrink-0 hidden" />
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      )}

      {/* Quick Theme & Display Studio */}
      <section className="rounded-3xl p-4 sm:p-5 mu-glass space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 mu-accent-text" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Theme &amp; Display</h2>
          </div>
          <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200/70 dark:border-white/10">
            {(['light', 'dark'] as const).map((th) => (
              <button
                key={th}
                type="button"
                onClick={() => updateSetting({ theme: th })}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize flex items-center gap-1.5 transition-colors ${
                  settings.theme === th ? 'mu-accent-bg shadow-sm' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {th === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                {th}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {MU_THEME_PRESETS.map((preset) => {
            const active = (settings.themePreset || 'emerald') === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => updateSetting({ themePreset: preset.id as MuThemePresetId })}
                className={`p-2 rounded-2xl flex flex-col items-center gap-1.5 border transition-all ${
                  active
                    ? 'mu-accent-soft'
                    : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200/70 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/25'
                }`}
                title={preset.tagline}
              >
                <span
                  className="w-6 h-6 rounded-full shadow-sm border border-white/70"
                  style={{ background: `linear-gradient(135deg, ${preset.accent}, ${preset.accentSecondary})` }}
                />
                <span className="text-[10px] font-medium text-slate-800 dark:text-slate-200 truncate max-w-full">
                  {preset.name.replace('Me&U ', '')}
                </span>
              </button>
            );
          })}
        </div>
        <label className="flex items-center justify-between gap-3 pt-1 border-t border-slate-200/60 dark:border-white/10 cursor-pointer">
          <span className="text-xs text-slate-600 dark:text-slate-300">
            Custom color — apna khud ka theme chuno
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono-num text-[11px] text-slate-500 uppercase">
              {settings.customAccentColor || '#0D9488'}
            </span>
            <input
              type="color"
              value={settings.customAccentColor || '#0D9488'}
              onChange={(e) => updateSetting({ themePreset: 'custom', customAccentColor: e.target.value })}
              className="w-8 h-8 rounded-lg border border-slate-300 dark:border-white/20 cursor-pointer bg-transparent"
              aria-label="Pick any custom theme color"
            />
          </div>
        </label>
      </section>

      {/* Grouped Sections */}
      <div className="space-y-4">
        {filteredSections.map((sec) => (
          <section key={sec.title} className="rounded-3xl mu-glass overflow-hidden">
            <h2 className="px-5 pt-4 pb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {sec.title}
            </h2>
            <div className="divide-y divide-slate-200/50 dark:divide-white/[0.05]">
              {sec.rows.map((row) => {
                const Icon = row.icon;
                return (
                  <button
                    key={row.id}
                    onClick={row.onClick}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-200/40 dark:hover:bg-white/[0.04] transition-colors text-left"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      {!row.danger && !row.primaryText && (
                        <Icon className="w-5 h-5 text-slate-800 dark:text-slate-200 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`text-[15px] font-medium truncate ${
                            row.danger
                              ? 'text-rose-500'
                              : row.primaryText
                                ? 'mu-accent-text'
                                : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {row.label}
                        </p>
                        {row.subtitle && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                            {row.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {row.value && (
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                          {row.value}
                        </span>
                      )}
                      {row.accentDot && (
                        <span className="w-2 h-2 rounded-full bg-violet-500" />
                      )}
                      {!row.danger && !row.primaryText && (
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}

        {filteredSections.length === 0 && (
          <div className="rounded-3xl p-8 mu-glass text-center text-sm text-slate-500">
            No settings matched "{search}".
          </div>
        )}
      </div>

      {/* Discreet Hidden Admin Console Trigger in Settings footer */}
      <div className="pt-4 mt-2 border-t border-slate-200/40 dark:border-white/[0.06] flex items-center justify-between text-[11px] text-slate-400/70 dark:text-slate-500/70">
        <span>Me&amp;U</span>
        <button
          onClick={() => onNavigate('admin')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-200/40 dark:hover:bg-white/[0.05] hover:text-violet-400 transition-colors"
          title="Restricted Console"
          aria-label="Open restricted admin access"
        >
          <Lock className="w-3 h-3" />
          <span>System Access</span>
        </button>
      </div>
    </div>
  );
}
