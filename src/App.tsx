import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Home,
  Clapperboard,
  Plus,
  MessageCircle,
  User,
  Radio,
  ListVideo,
  BarChart3,
  Settings,
  Search,
  Bell,
  Sun,
  Moon,
  Play,
  Heart,
  X,
  LogIn,
  LogOut,
  Eye,
  EyeOff,
  Trash2,
  Ban,
  Send,
} from 'lucide-react';
import { apiRequest, getAdminToken, getAuthToken, getWebSocketUrl, setAdminToken, setAuthToken } from './lib/api';
import { formatCount, formatDuration, t, timeAgo } from './lib/i18n';
import type {
  AppTab,
  CommentItem,
  NotificationItem,
  PostItem,
  PublicUser,
  ReelItem,
  StoryItem,
  UserSettings,
  VideoItem,
} from './lib/types';
import { Avatar, VerifiedIcon, MuImg } from './components/MediaElements';
import { AuthModal } from './components/AuthModal';
import { StoryViewer } from './components/StoryViewer';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { ReelsView } from './components/ReelsView';
import { CreateStudioView } from './components/CreateStudioView';
import { MessagesCallView } from './components/MessagesCallView';
import { LiveStreamView } from './components/LiveStreamView';
import { LibraryStudioView } from './components/LibraryStudioView';
import { ProfileSettingsView } from './components/ProfileSettingsView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { PrivacyPolicyModal } from './components/PrivacyPolicyModal';

const DEFAULT_SETTINGS: UserSettings = {
  theme: 'dark',
  language: 'en',
  isPrivate: false,
  dataSaver: false,
  autoplay: true,
  notificationsEnabled: true,
  allowStoryReplies: 'everyone',
  parentalControls: {
    restrictedMode: false,
    screenTimeLimitMinutes: 120,
    pinEnabled: false,
  },
};

export default function App() {
  const [tab, setTab] = useState<AppTab>('home');
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [showAuth, setShowAuth] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [toast, setToast] = useState('');

  // Feed data
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [reels, setReels] = useState<ReelItem[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);

  // Filters & Search
  const [feedFilter, setFeedFilter] = useState<'all' | 'following' | 'trending'>('all');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    users: PublicUser[];
    videos: VideoItem[];
    reels: ReelItem[];
  } | null>(null);

  // Active Modals
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [storyViewerIndex, setStoryViewerIndex] = useState<number | null>(null);

  // Real-time WebSocket state
  const wsRef = useRef<WebSocket | null>(null);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [lastWsEvent, setLastWsEvent] = useState<{ type: string; [key: string]: unknown } | null>(null);
  const [incomingCallBanner, setIncomingCallBanner] = useState<{
    fromUserId: string;
    fromDisplayName: string;
    video: boolean;
  } | null>(null);
  const tabRef = useRef<AppTab>(tab);
  useEffect(() => {
    tabRef.current = tab;
    if (tab === 'messages') setIncomingCallBanner(null);
  }, [tab]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 2800);
  }, []);

  // Sync Tailwind v4 class-based dark mode & accessibility preferences
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', settings.theme === 'dark');
    root.classList.toggle('mu-high-contrast', Boolean(settings.accessibility?.highContrast));
    root.classList.toggle('mu-reduced-motion', Boolean(settings.accessibility?.reducedMotion));
    const fs = settings.accessibility?.fontScale || 'md';
    root.style.fontSize = fs === 'sm' ? '14px' : fs === 'lg' ? '18px' : '16px';
  }, [settings.theme, settings.accessibility]);

  const loadFeeds = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (categoryFilter !== 'All') qs.set('category', categoryFilter);
      if (feedFilter !== 'all') qs.set('feed', feedFilter);
      const [uRes, vRes, rRes, sRes, pRes] = await Promise.all([
        apiRequest<PublicUser[]>('/api/users'),
        apiRequest<VideoItem[]>(`/api/videos?${qs.toString()}`),
        apiRequest<ReelItem[]>(`/api/reels?drafts=${currentUser ? 'true' : 'false'}`),
        apiRequest<StoryItem[]>('/api/stories'),
        apiRequest<PostItem[]>('/api/posts'),
      ]);
      setUsers(uRes);
      setVideos(vRes);
      setReels(rRes);
      setStories(sRes);
      setPosts(pRes);
    } catch {
      // handled gracefully
    }
  }, [categoryFilter, feedFilter, currentUser]);

  const loadNotifications = useCallback(async () => {
    if (!currentUser) return;
    try {
      const list = await apiRequest<NotificationItem[]>('/api/notifications');
      setNotifications(list);
    } catch {
      // ignore
    }
  }, [currentUser]);

  useEffect(() => {
    loadFeeds();
  }, [loadFeeds]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  // Connect real WebSocket server with auto-reconnect
  useEffect(() => {
    let closedByEffect = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closedByEffect) return;
      const ws = new WebSocket(getWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        const token = getAuthToken();
        if (token) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
      };

      ws.onmessage = (ev) => {
        try {
          const payload = JSON.parse(ev.data) as { type: string; [key: string]: unknown };
          if (payload.type === 'ws:connected' || payload.type === 'presence:update' || payload.type === 'auth:ok') {
            if (Array.isArray(payload.onlineUserIds)) {
              setOnlineUserIds(new Set(payload.onlineUserIds as string[]));
            }
          }
          if (payload.type === 'notification:new' && payload.notification) {
            const notif = payload.notification as NotificationItem;
            setNotifications((prev) => (prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]));
          }
          if (payload.type === 'call:offer' && tabRef.current !== 'messages') {
            setIncomingCallBanner({
              fromUserId: String(payload.fromUserId || ''),
              fromDisplayName: String(payload.fromDisplayName || 'Caller'),
              video: Boolean(payload.video),
            });
          } else if (payload.type === 'call:end' || payload.type === 'call:reject') {
            setIncomingCallBanner(null);
          }
          setLastWsEvent(payload);
        } catch {
          // ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!closedByEffect) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      closedByEffect = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  // Authenticate existing WebSocket whenever user signs in
  useEffect(() => {
    const token = getAuthToken();
    if (token && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'auth', token }));
    }
  }, [currentUser]);

  // Global search
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      apiRequest<{ users: PublicUser[]; videos: VideoItem[]; reels: ReelItem[] }>(
        `/api/search?q=${encodeURIComponent(searchQuery.trim())}`
      )
        .then(setSearchResults)
        .catch(() => {});
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    try {
      if (getAdminToken()) {
        await apiRequest('/api/admin/logout', { method: 'POST' }, true);
      }
    } catch {
      // ignore
    }
    setAuthToken(null);
    setAdminToken(null);
    setCurrentUser(null);
    setNotifications([]);
    setTab('home');
    notify('Signed out');
  };

  const toggleFollowCreator = async (creatorId: string) => {
    if (!currentUser) {
      setShowAuth(true);
      return;
    }
    await apiRequest(`/api/users/${creatorId}/follow`, { method: 'POST' });
    loadFeeds();
  };

  const votePoll = async (postId: string, optionId: string) => {
    if (!currentUser) {
      setShowAuth(true);
      return;
    }
    const res = await apiRequest<{ pollOptions: PostItem['pollOptions'] }>(`/api/posts/${postId}/vote`, {
      method: 'POST',
      body: JSON.stringify({ optionId }),
    });
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, pollOptions: res.pollOptions } : p)));
  };

  const likePost = async (postId: string) => {
    if (!currentUser) {
      setShowAuth(true);
      return;
    }
    await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    loadFeeds();
  };

  const [openPostCommentsId, setOpenPostCommentsId] = useState<string | null>(null);
  const [postCommentText, setPostCommentText] = useState('');

  const submitPostComment = async (e: React.FormEvent, postId: string) => {
    e.preventDefault();
    if (!currentUser) return setShowAuth(true);
    if (!postCommentText.trim()) return;
    try {
      await apiRequest(`/api/posts/${postId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text: postCommentText.trim() }),
      });
      setPostCommentText('');
      loadFeeds();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not post comment.');
    }
  };

  const toggleHidePostComment = async (postId: string, c: CommentItem) => {
    if (!currentUser) return setShowAuth(true);
    try {
      const res = await apiRequest<{ hidden: boolean }>(
        `/api/posts/${postId}/comments/${c.id}/hide`,
        { method: 'PATCH', body: JSON.stringify({ hidden: !c.hidden }) }
      );
      notify(res.hidden ? 'Comment hidden from viewers.' : 'Comment unhidden.');
      loadFeeds();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update comment.');
    }
  };

  const deletePostComment = async (postId: string, c: CommentItem) => {
    if (!currentUser) return setShowAuth(true);
    try {
      await apiRequest(`/api/posts/${postId}/comments/${c.id}`, { method: 'DELETE' });
      notify('Comment deleted.');
      loadFeeds();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete comment.');
    }
  };

  const blockPostCommenter = async (c: CommentItem) => {
    if (!currentUser) return setShowAuth(true);
    try {
      const res = await apiRequest<{ blocked: boolean }>(`/api/users/${c.authorId}/block`, {
        method: 'POST',
      });
      notify(
        res.blocked
          ? `${c.author?.displayName || 'User'} blocked and removed from your followers.`
          : `${c.author?.displayName || 'User'} unblocked.`
      );
      loadFeeds();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not block user.');
    }
  };

  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const lang = settings.language;

  const desktopNav: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'home', label: t(lang, 'home'), icon: Home },
    { id: 'reels', label: t(lang, 'reels'), icon: Clapperboard },
    { id: 'create', label: t(lang, 'create'), icon: Plus },
    { id: 'messages', label: t(lang, 'messages'), icon: MessageCircle },
    { id: 'live', label: t(lang, 'live'), icon: Radio },
    { id: 'library', label: t(lang, 'library'), icon: ListVideo },
    { id: 'studio', label: t(lang, 'studio'), icon: BarChart3 },
    { id: 'profile', label: t(lang, 'profile'), icon: User },
    { id: 'settings', label: t(lang, 'settings'), icon: Settings },
  ];

  // Exactly 5 bottom navigation tabs on mobile as requested
  const mobileBottomNav: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'home', label: t(lang, 'home'), icon: Home },
    { id: 'reels', label: t(lang, 'reels'), icon: Clapperboard },
    { id: 'create', label: t(lang, 'create'), icon: Plus },
    { id: 'messages', label: t(lang, 'messages'), icon: MessageCircle },
    { id: 'profile', label: t(lang, 'profile'), icon: User },
  ];

  return (
    <div
      className={`min-h-screen transition-colors ${
        settings.theme === 'dark'
          ? 'bg-[#080712] text-[#F4F3FA] mu-ambient-dark'
          : 'bg-[#F6F5FA] text-[#11101B] mu-ambient-light'
      }`}
    >
      {/* Desktop Left Rail */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col border-r border-slate-200/80 dark:border-white/[0.08] bg-white/75 dark:bg-[#0B0919]/80 backdrop-blur-xl px-4 py-5 z-30">
        <button
          onClick={() => setTab('home')}
          className="flex items-center gap-3 text-left px-2 mb-6 whitespace-nowrap shrink-0"
        >
          <img
            src="/mu-app-icon.jpg"
            alt="M&U Logo"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-[12px] object-cover shadow-md shadow-violet-600/25 shrink-0"
          />
          <span className="min-w-0">
            <span className="block font-display text-xl font-bold leading-tight tracking-tight bg-gradient-to-r from-violet-500 via-pink-500 to-cyan-400 bg-clip-text text-transparent">
              M&amp;U
            </span>
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Me and You
            </span>
          </span>
        </button>

        <nav className="flex-1 space-y-1">
          {desktopNav.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-violet-600/20 via-fuchsia-600/10 to-cyan-500/10 text-violet-700 dark:text-white border border-violet-500/30'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-white/[0.05] hover:text-slate-900 dark:hover:text-white border border-transparent'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-slate-200 dark:border-white/[0.08] space-y-2.5 px-2">
          {currentUser ? (
            <button
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-semibold transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          ) : (
            <button
              onClick={() => setShowAuth(true)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 text-white text-xs font-semibold transition-opacity hover:opacity-95"
            >
              <LogIn className="w-3.5 h-3.5" /> {t(lang, 'signIn')}
            </button>
          )}
          <div className="flex items-center justify-between">
            <button
              onClick={() => setSettings((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }))}
              className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300"
              aria-label="Toggle theme"
            >
              {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={() => setSettings((s) => ({ ...s, language: s.language === 'en' ? 'hi' : 'en' }))}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300"
            >
              {settings.language === 'en' ? 'हिन्दी' : 'EN'}
            </button>
          </div>
          <button
            onClick={() => setShowPrivacy(true)}
            className="w-full text-left text-[11px] text-slate-500 dark:text-slate-400 hover:text-violet-500 transition-colors"
          >
            {settings.language === 'hi' ? 'गोपनीयता नीति (Privacy)' : 'Privacy Policy'}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="lg:pl-60 flex flex-col min-h-screen">
        {/* Clean Top Bar (3 zones: brand/title, search, primary action) */}
        <header className="sticky top-0 z-20 h-14 px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-slate-200/80 dark:border-white/[0.08] bg-white/80 dark:bg-[#080712]/80 backdrop-blur-xl">
          <button
            onClick={() => setTab('home')}
            className="lg:hidden flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <img
              src="/mu-app-icon.jpg"
              alt="M&U Logo"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-[10px] object-cover shadow-sm shrink-0"
            />
            <span className="font-display text-lg font-bold tracking-tight bg-gradient-to-r from-violet-500 via-pink-500 to-cyan-400 bg-clip-text text-transparent">
              M&amp;U
            </span>
          </button>

          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
              className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-transparent focus:border-violet-500/50 text-sm text-slate-900 dark:text-white placeholder:text-slate-500"
            />
            {searchResults && (
              <div className="absolute left-0 right-0 top-11 rounded-2xl bg-white dark:bg-[#120F24] border border-slate-200 dark:border-white/10 shadow-2xl p-3 space-y-2 z-40 max-h-80 overflow-y-auto">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-medium text-slate-500">Search results</span>
                  <button onClick={() => setSearchQuery('')} aria-label="Clear search">
                    <X className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </div>
                {searchResults.videos.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => { setActiveVideo(v); setSearchQuery(''); }}
                    className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/5 text-sm text-slate-900 dark:text-white truncate"
                  >
                    {v.title}
                  </button>
                ))}
                {searchResults.users.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => { setTab('profile'); setSearchQuery(''); }}
                    className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/5 text-xs text-slate-600 dark:text-slate-300"
                  >
                    @{u.username} · {u.displayName}
                  </button>
                ))}
                {searchResults.videos.length === 0 && searchResults.users.length === 0 && (
                  <p className="text-xs text-slate-500 px-2 py-2">No matching items.</p>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowNotifs(!showNotifs)}
              className="relative w-10 h-10 rounded-xl flex items-center justify-center hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
              aria-label="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifs > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-pink-500" />
              )}
            </button>
            {currentUser ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button onClick={() => setTab('profile')} className="shrink-0" aria-label="Open profile">
                  <Avatar user={currentUser} size="xs" />
                </button>
                <button
                  onClick={handleLogout}
                  className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-rose-500/15 text-slate-600 dark:text-slate-300 hover:text-rose-500 transition-colors"
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuth(true)}
                className="px-4 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {t(lang, 'signIn')}
              </button>
            )}
          </div>
        </header>

        {/* Notifications Popover */}
        {showNotifs && (
          <div className="fixed right-4 top-16 z-40 w-80 max-w-[92vw] rounded-2xl bg-white dark:bg-[#120F24] border border-slate-200 dark:border-white/10 shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">Notifications</span>
              {currentUser && unreadNotifs > 0 && (
                <button
                  onClick={() => {
                    apiRequest('/api/notifications/read', { method: 'POST' }).then(loadNotifications);
                  }}
                  className="text-xs text-violet-500"
                >
                  Mark read
                </button>
              )}
            </div>
            <div className="max-h-64 overflow-y-auto space-y-2 mu-scrollbar">
              {notifications.map((n) => (
                <div key={n.id} className={`p-2.5 rounded-xl text-xs ${n.read ? 'opacity-65' : 'bg-violet-500/10'}`}>
                  <p className="font-semibold text-slate-900 dark:text-white">{n.title}</p>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5">{n.body}</p>
                </div>
              ))}
              {notifications.length === 0 && (
                <p className="text-xs text-slate-500 py-4 text-center">No notifications yet.</p>
              )}
            </div>
          </div>
        )}

        {/* Active View */}
        <main className={`flex-1 w-full ${settings.tvTheaterMode ? 'max-w-[1600px]' : 'max-w-7xl'} mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10`}>
          {tab === 'home' && (
            <div className="space-y-8">
              {/* Quick Sub-navigation row for mobile access to Live / Library / Studio / Admin */}
              <div className="flex lg:hidden items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {[
                  { id: 'live' as const, label: t(lang, 'live') },
                  { id: 'library' as const, label: t(lang, 'library') },
                  { id: 'studio' as const, label: t(lang, 'studio') },
                  { id: 'settings' as const, label: t(lang, 'settings') },
                ].map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setTab(item.id)}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white/80 dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Stories Rail */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {t(lang, 'stories')}
                  </h2>
                  <button onClick={() => setTab('create')} className="text-xs font-medium text-violet-600 dark:text-cyan-400">
                    {t(lang, 'addStory')}
                  </button>
                </div>
                <div className="flex items-center gap-4 overflow-x-auto no-scrollbar py-1">
                  <button onClick={() => setTab('create')} className="flex flex-col items-center gap-1.5 shrink-0">
                    <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-violet-600 to-cyan-500 flex items-center justify-center text-white">
                      <Plus className="w-6 h-6" />
                    </div>
                    <span className="text-xs text-slate-600 dark:text-slate-300 max-w-16 truncate">Your story</span>
                  </button>
                  {stories.map((s, idx) => (
                    <button
                      key={s.id}
                      onClick={() => setStoryViewerIndex(idx)}
                      className="flex flex-col items-center gap-1.5 shrink-0"
                    >
                      <Avatar user={s.author} size="lg" storyRing viewed={s.hasViewed} />
                      <span className="text-xs text-slate-700 dark:text-slate-300 max-w-[70px] truncate">
                        {s.author?.displayName.split(' ')[0] || 'Creator'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Feed & Category Filter Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-white/[0.05]">
                  {(['all', 'following', 'trending'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setFeedFilter(f)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                        feedFilter === f
                          ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {['All', 'Filmmaking', 'Music', 'Travel', 'Tech'].map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        categoryFilter === cat
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Recommended Videos */}
              <section className="space-y-4">
                <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  {feedFilter === 'following' ? t(lang, 'followingFeed') : t(lang, 'recommendedVideos')}
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {videos.map((v) => (
                    <article
                      key={v.id}
                      onClick={() => setActiveVideo(v)}
                      className="group cursor-pointer rounded-3xl overflow-hidden mu-glass mu-glass-hover"
                    >
                      <div className="relative aspect-video overflow-hidden bg-slate-900">
                        <MuImg
                          src={v.thumbnailUrl}
                          alt={v.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          fallbackLabel={v.title}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <div className="w-12 h-12 rounded-full bg-white/25 backdrop-blur-md flex items-center justify-center text-white">
                            <Play className="w-5 h-5 fill-white ml-0.5" />
                          </div>
                        </div>
                        <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/75 text-white text-[11px] font-mono-num">
                          {formatDuration(v.durationSec)}
                        </span>
                      </div>
                      <div className="p-4 flex gap-3">
                        <Avatar user={v.author} size="sm" />
                        <div className="min-w-0 space-y-1">
                          <h3 className="text-[15px] font-semibold leading-snug text-slate-900 dark:text-white line-clamp-2">
                            {v.title}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                            <span>{v.author?.displayName || 'Creator'}</span>
                            {v.author?.isVerified && <VerifiedIcon />}
                            <span>·</span>
                            <span className="font-mono-num">{formatCount(v.views)} views</span>
                            <span>·</span>
                            <span>{timeAgo(v.createdAt)}</span>
                          </p>
                        </div>
                      </div>
                    </article>
                  ))}
                  {videos.length === 0 && (
                    <p className="text-sm text-slate-500 col-span-full">{t(lang, 'noContent')}</p>
                  )}
                </div>
              </section>

              {/* Recommended Reels Preview */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                    {t(lang, 'recommendedReels')}
                  </h2>
                  <button onClick={() => setTab('reels')} className="text-xs font-medium text-violet-600 dark:text-cyan-400">
                    Open Reels
                  </button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {reels.filter((r) => r.status === 'published').slice(0, 4).map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setTab('reels')}
                      className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-slate-900 text-left border border-white/10"
                    >
                      <MuImg
                        src={r.coverUrl}
                        alt={r.caption}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent p-3 flex flex-col justify-end text-white">
                        <p className="text-xs font-medium line-clamp-2">{r.caption}</p>
                        <p className="text-[11px] text-white/75 font-mono-num mt-1">
                          {formatCount(r.views)} views · {r.likes.length} likes
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Trending Creators + Community Posts Split */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-5 space-y-3">
                  <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                    {t(lang, 'trendingCreators')}
                  </h2>
                  <div className="divide-y divide-slate-200/70 dark:divide-white/[0.08] rounded-3xl mu-glass px-4">
                    {users.slice(0, 4).map((u) => (
                      <div key={u.id} className="py-3.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar user={{ ...u, isOnline: onlineUserIds.has(u.id) }} size="sm" showOnline />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1 truncate">
                              {u.displayName} {u.isVerified && <VerifiedIcon />}
                            </p>
                            <p className="text-xs text-slate-500 font-mono-num">
                              @{u.username} · {formatCount(u.followersCount)}
                            </p>
                          </div>
                        </div>
                        {u.id !== currentUser?.id && (
                          <button
                            onClick={() => toggleFollowCreator(u.id)}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors ${
                              u.isFollowing
                                ? 'bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-white'
                                : 'bg-violet-600 text-white hover:bg-violet-500'
                            }`}
                          >
                            {u.isFollowing ? t(lang, 'following') : t(lang, 'follow')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                <section className="lg:col-span-7 space-y-3">
                  <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                    {t(lang, 'communityPosts')}
                  </h2>
                  <div className="space-y-4">
                    {posts.map((p) => {
                      const totalVotes = p.pollOptions.reduce((sum, o) => sum + o.votes.length, 0);
                      return (
                        <article
                          key={p.id}
                          className="rounded-3xl p-5 mu-glass space-y-3"
                        >
                          <div className="flex items-center gap-3">
                            <Avatar user={p.author} size="sm" />
                            <div>
                              <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1">
                                {p.author?.displayName || 'Creator'} {p.author?.isVerified && <VerifiedIcon />}
                              </p>
                              <p className="text-xs text-slate-500">{timeAgo(p.createdAt)}</p>
                            </div>
                          </div>
                          <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">{p.text}</p>
                          {p.imageUrl && (
                            <MuImg src={p.imageUrl} alt="Community post" className="w-full max-h-72 object-cover rounded-2xl" />
                          )}
                          {p.pollOptions.length > 0 && (
                            <div className="space-y-2 pt-1">
                              {p.pollOptions.map((opt) => {
                                const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
                                return (
                                  <button
                                    key={opt.id}
                                    onClick={() => votePoll(p.id, opt.id)}
                                    className="relative w-full text-left px-3.5 py-2.5 rounded-xl overflow-hidden bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-900 dark:text-white flex items-center justify-between"
                                  >
                                    <span
                                      className="absolute inset-y-0 left-0 bg-violet-500/20 transition-all"
                                      style={{ width: `${pct}%` }}
                                    />
                                    <span className="relative z-10">{opt.label}</span>
                                    <span className="relative z-10 font-mono-num text-slate-500 dark:text-slate-300">{pct}%</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          <div className="pt-1 flex items-center gap-4 text-xs text-slate-500">
                            <button onClick={() => likePost(p.id)} className="flex items-center gap-1 hover:text-pink-500">
                              <Heart className={`w-4 h-4 ${p.isLiked ? 'fill-pink-500 text-pink-500' : ''}`} />
                              <span className="font-mono-num">{p.likes.length}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setOpenPostCommentsId((cur) => (cur === p.id ? null : p.id))}
                              className="flex items-center gap-1 hover:text-violet-500"
                            >
                              <MessageCircle className="w-4 h-4" />
                              <span>{p.comments.length} comments</span>
                            </button>
                          </div>
                          {openPostCommentsId === p.id && (
                            <div className="pt-3 mt-2 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
                              <div className="space-y-2 max-h-60 overflow-y-auto mu-scrollbar">
                                {p.comments.map((c) => {
                                  const isOwner = Boolean(currentUser && (currentUser.id === p.authorId || currentUser.role === 'admin'));
                                  const canDelete = Boolean(isOwner || (currentUser && currentUser.id === c.authorId));
                                  const canBlock = Boolean(currentUser && currentUser.id !== c.authorId);
                                  return (
                                    <div
                                      key={c.id}
                                      className={`flex items-start gap-2.5 p-2 rounded-xl text-xs ${
                                        c.hidden ? 'bg-amber-500/10 border border-amber-500/25' : 'bg-slate-100/70 dark:bg-white/[0.04]'
                                      }`}
                                    >
                                      <Avatar
                                        user={c.author || { displayName: 'Viewer', avatarUrl: '', accentColor: '#7C3AED', isVerified: false }}
                                        size="xs"
                                      />
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center flex-wrap gap-1.5">
                                          <span className="font-semibold text-slate-900 dark:text-white">
                                            {c.author?.displayName || 'Member'}
                                          </span>
                                          <span className="text-slate-400">{timeAgo(c.createdAt)}</span>
                                          {c.hidden && (
                                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 text-[10px] font-semibold">
                                              Hidden
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-slate-700 dark:text-slate-200 mt-0.5 break-words">{c.text}</p>
                                        {(isOwner || canDelete || canBlock) && (
                                          <div className="flex items-center gap-3 mt-1.5 text-[11px] font-medium">
                                            {isOwner && (
                                              <button
                                                type="button"
                                                onClick={() => toggleHidePostComment(p.id, c)}
                                                className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 hover:underline"
                                              >
                                                {c.hidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                                                <span>{c.hidden ? 'Unhide' : 'Hide'}</span>
                                              </button>
                                            )}
                                            {canDelete && (
                                              <button
                                                type="button"
                                                onClick={() => deletePostComment(p.id, c)}
                                                className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline"
                                              >
                                                <Trash2 className="w-3 h-3" />
                                                <span>Delete</span>
                                              </button>
                                            )}
                                            {canBlock && (
                                              <button
                                                type="button"
                                                onClick={() => blockPostCommenter(c)}
                                                className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:underline"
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
                                {p.comments.length === 0 && (
                                  <p className="text-xs text-slate-500 text-center py-2">No comments yet.</p>
                                )}
                              </div>
                              <form onSubmit={(e) => submitPostComment(e, p.id)} className="flex items-center gap-2">
                                <input
                                  value={postCommentText}
                                  onChange={(e) => setPostCommentText(e.target.value)}
                                  placeholder="Write a comment..."
                                  className="flex-1 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 text-xs text-slate-900 dark:text-white"
                                />
                                <button
                                  type="submit"
                                  className="px-3 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-medium inline-flex items-center gap-1"
                                >
                                  <Send className="w-3 h-3" /> Post
                                </button>
                              </form>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>
          )}

          {tab === 'reels' && (
            <ReelsView
              reels={reels}
              currentUser={currentUser}
              onNeedAuth={() => setShowAuth(true)}
              onRefresh={loadFeeds}
              onNotify={notify}
            />
          )}

          {tab === 'create' && (
            <CreateStudioView
              currentUser={currentUser}
              onNeedAuth={() => setShowAuth(true)}
              onCreated={(nextTab) => {
                loadFeeds();
                setTab(nextTab);
              }}
              onNotify={notify}
            />
          )}

          {tab === 'messages' && (
            <MessagesCallView
              currentUser={currentUser}
              users={users}
              onlineUserIds={onlineUserIds}
              wsRef={wsRef}
              lastWsEvent={lastWsEvent}
              onNeedAuth={() => setShowAuth(true)}
              onNotify={notify}
              onClearCallEvent={() =>
                setLastWsEvent((prev) => (prev?.type === 'call:offer' ? null : prev))
              }
            />
          )}

          {tab === 'live' && (
            <LiveStreamView
              currentUser={currentUser}
              wsRef={wsRef}
              lastWsEvent={lastWsEvent}
              onNeedAuth={() => setShowAuth(true)}
              onNotify={notify}
            />
          )}

          {(tab === 'library' || tab === 'studio') && (
            <LibraryStudioView
              mode={tab}
              currentUser={currentUser}
              onNeedAuth={() => setShowAuth(true)}
              onOpenVideo={setActiveVideo}
              onNotify={notify}
            />
          )}

          {(tab === 'profile' || tab === 'settings') && (
            <ProfileSettingsView
              mode={tab}
              currentUser={currentUser}
              users={users}
              settings={settings}
              emailVerified={emailVerified}
              videos={videos}
              reels={reels}
              onNeedAuth={() => setShowAuth(true)}
              onSettingsChange={setSettings}
              onProfileUpdated={setCurrentUser}
              onLogout={handleLogout}
              onNotify={notify}
              onNavigate={setTab}
              onOpenVideo={setActiveVideo}
              onRefresh={loadFeeds}
              onOpenPrivacy={() => setShowPrivacy(true)}
            />
          )}

          {tab === 'admin' && (
            <AdminConsoleView
              onNotify={notify}
              onBackToSettings={() => setTab('settings')}
            />
          )}
        </main>
      </div>

      {/* Fixed 5-Tab Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 px-2 grid grid-cols-5 items-center border-t border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#0B0919]/92 backdrop-blur-xl">
        {mobileBottomNav.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          const isCreate = id === 'create';
          return (
            <button
              key={id}
              onClick={() => setTab(id)}
              className="flex flex-col items-center justify-center min-h-[44px] gap-0.5"
              aria-label={label}
            >
              {isCreate ? (
                <span className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-violet-600 via-pink-500 to-cyan-500 text-white flex items-center justify-center shadow-lg">
                  <Icon className="w-5 h-5" />
                </span>
              ) : (
                <>
                  <Icon className={`w-5 h-5 ${active ? 'text-violet-600 dark:text-cyan-400' : 'text-slate-500 dark:text-slate-400'}`} />
                  <span className={`text-[10px] font-medium ${active ? 'text-violet-600 dark:text-cyan-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    {label}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onOpenPrivacy={() => setShowPrivacy(true)}
          onSuccess={(payload) => {
            setCurrentUser(payload.user);
            setSettings(payload.settings);
            setEmailVerified(payload.emailVerified);
            setShowAuth(false);
            notify(`Welcome, ${payload.user.displayName}`);
            loadFeeds();
            loadNotifications();
          }}
        />
      )}

      {activeVideo && (
        <VideoPlayerModal
          video={activeVideo}
          currentUser={currentUser}
          onClose={() => setActiveVideo(null)}
          onNeedAuth={() => setShowAuth(true)}
          onRefresh={loadFeeds}
          onNotify={notify}
        />
      )}

      {storyViewerIndex !== null && stories.length > 0 && (
        <StoryViewer
          stories={stories}
          initialIndex={storyViewerIndex}
          currentUser={currentUser}
          onClose={() => setStoryViewerIndex(null)}
          onNeedAuth={() => setShowAuth(true)}
          onUpdated={loadFeeds}
        />
      )}

      {showPrivacy && (
        <PrivacyPolicyModal
          language={settings.language}
          onToggleLanguage={() => setSettings((s) => ({ ...s, language: s.language === 'en' ? 'hi' : 'en' }))}
          onClose={() => setShowPrivacy(false)}
        />
      )}

      {/* Incoming Call Banner (when on another tab) */}
      {incomingCallBanner && tab !== 'messages' && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[9998] w-[92vw] max-w-md rounded-2xl bg-[#110E24]/95 border border-white/15 text-white shadow-2xl px-4 py-3 flex items-center justify-between gap-3 backdrop-blur-xl">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-cyan-400">
              Incoming {incomingCallBanner.video ? 'Video' : 'Voice'} Call
            </p>
            <p className="text-sm font-semibold truncate">{incomingCallBanner.fromDisplayName}</p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (wsRef.current?.readyState === WebSocket.OPEN) {
                  wsRef.current.send(
                    JSON.stringify({ type: 'call:reject', targetUserId: incomingCallBanner.fromUserId })
                  );
                }
                setIncomingCallBanner(null);
                setLastWsEvent(null);
              }}
              className="w-11 h-11 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shrink-0"
              aria-label="Decline call"
              title="Decline / Kaato"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5" aria-hidden="true">
                <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.39.39.39 1.02 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.1-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9Z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => {
                setIncomingCallBanner(null);
                setTab('messages');
              }}
              className="w-11 h-11 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shrink-0 animate-pulse"
              aria-label="Open call"
              title="Open & Answer"
            >
              {incomingCallBanner.video ? (
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5" aria-hidden="true">
                  <path d="M4 6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2.38l4.28 2.57A1 1 0 0 0 21.8 15.33V8.67a1 1 0 0 0-1.52-.86L16 10.38V8a2 2 0 0 0-2-2H4Z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5" aria-hidden="true">
                  <path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z" />
                </svg>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Subtle Toast */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-2xl bg-slate-900/95 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
