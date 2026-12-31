export type LanguageCode = 'en' | 'hi';

export type AppTab =
  | 'home'
  | 'reels'
  | 'create'
  | 'messages'
  | 'live'
  | 'library'
  | 'studio'
  | 'profile'
  | 'settings'
  | 'admin';

export type AccountType = 'personal' | 'creator' | 'business';

export interface NotificationPrefs {
  likes: boolean;
  comments: boolean;
  follows: boolean;
  messages: boolean;
  live: boolean;
  stories: boolean;
  system: boolean;
}

export interface AccessibilitySettings {
  captionsAlwaysOn: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
  fontScale: 'sm' | 'md' | 'lg';
}

export interface ConnectedAppItem {
  id: string;
  name: string;
  permission: string;
  connectedAt: string;
}

export interface OrderItem {
  id: string;
  title: string;
  category: 'subscription' | 'membership' | 'ads';
  amountInr: number;
  status: 'paid' | 'pending' | 'refunded';
  createdAt: string;
}

export interface SupportTicketItem {
  id: string;
  userId: string;
  category?: 'support' | 'bug' | 'complaint';
  severity?: 'low' | 'medium' | 'high';
  subject: string;
  message: string;
  adminReply?: string | null;
  status: 'open' | 'in_progress' | 'resolved' | 'dismissed';
  createdAt: string;
}

export interface UserSettings {
  theme: 'dark' | 'light';
  themePreset?: 'emerald' | 'ocean' | 'sunset' | 'royal' | 'rose' | 'graphite' | 'custom';
  customAccentColor?: string;
  language: LanguageCode;
  isPrivate: boolean;
  dataSaver: boolean;
  autoplay: boolean;
  notificationsEnabled: boolean;
  allowStoryReplies: 'everyone' | 'followers' | 'off';
  hideLikeCounts?: boolean;
  hideShareCounts?: boolean;
  crosspostToNotes?: boolean;
  crosspostToReels?: boolean;
  shareStoriesAuto?: boolean;
  shareLocationInStories?: boolean;
  allowLiveInvites?: boolean;
  showActivityInFriendsFeed?: boolean;
  archiveStoriesAutomatically?: boolean;
  archivePostsAutomatically?: boolean;
  allowMediaDownloads?: boolean;
  saveOriginalPhotos?: boolean;
  autoTranslate?: boolean;
  highQualityUploads?: boolean;
  cellularDataMode?: 'saver' | 'standard' | 'high';
  quietMode?: boolean;
  breakReminders?: boolean;
  tvTheaterMode?: boolean;
  tabletSplitLayout?: boolean;
  adPersonalization?: boolean;
  linkHistoryEnabled?: boolean;
  crossProfileSync?: boolean;
  notificationPrefs?: NotificationPrefs;
  accessibility?: AccessibilitySettings;
  connectedApps?: ConnectedAppItem[];
  subscriptions?: {
    muOne: boolean;
    muPlus: boolean;
    updatedAt: string | null;
  };
  parentalControls: {
    restrictedMode: boolean;
    screenTimeLimitMinutes: number;
    pinEnabled: boolean;
  };
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  accentColor: string;
  isVerified: boolean;
  role: 'user' | 'admin';
  followersCount: number;
  followingCount: number;
  isFollowing?: boolean;
  isOnline?: boolean;
  isCreator: boolean;
  accountType?: AccountType;
  monetizationEnabled: boolean;
  membershipPriceInr: number;
  premiumTier: 'free' | 'plus';
  suspended: boolean;
  ageVerified18Plus?: boolean;
  frozen?: boolean;
  frozenReason?: string | null;
  frozenContentType?: 'video' | 'reel' | 'post' | null;
  frozenContentId?: string | null;
  idVerificationStatus?: 'none' | 'pending' | 'verified' | 'rejected';
  createdAt: string;
}

export interface SettingsSummary {
  accountType: AccountType;
  email: string;
  emailVerified: boolean;
  maskedMobile: string | null;
  mobileVerified: boolean;
  authProvider: string;
  suspended: boolean;
  reportsAgainstUser: number;
  openReportsSubmitted: number;
  savedVideosCount: number;
  savedReelsCount: number;
  archivedStoriesCount: number;
  highlightsCount: number;
  watchHistoryCount: number;
  likesGivenCount: number;
  commentsCount: number;
  totalViews: number;
  uploadsCount: number;
  activeSessions: number;
  closeFriendIds: string[];
  blockedUserIds: string[];
  orders: OrderItem[];
  supportTickets: SupportTicketItem[];
  subscriptions: {
    muOne: boolean;
    muPlus: boolean;
    updatedAt: string | null;
  };
  activeMembershipsCount: number;
  aiConfigured: boolean;
}

export interface CommentItem {
  id: string;
  authorId: string;
  author?: PublicUser | null;
  text: string;
  parentId: string | null;
  likes: string[];
  hidden?: boolean;
  createdAt: string;
}

export interface VideoItem {
  id: string;
  authorId: string;
  author: PublicUser | null;
  title: string;
  description: string;
  category: string;
  thumbnailUrl: string;
  mediaUrl: string | null;
  durationSec: number;
  qualities: string[];
  subtitles: { lang: string; label: string; cues: { timeSec: number; text: string }[] }[];
  views: number;
  likes: string[];
  comments: CommentItem[];
  copyrightStatus: 'clear' | 'under_review' | 'attributed';
  monetized: boolean;
  tags?: string[];
  visibility?: 'public' | 'unlisted' | 'private' | 'scheduled';
  scheduledAt?: string | null;
  madeForKids?: boolean;
  ageRestricted?: boolean;
  language?: string;
  commentsMode?: 'all' | 'review' | 'off';
  allowEmbedding?: boolean;
  allowDownloads?: boolean;
  allowRemix?: boolean;
  location?: string | null;
  paidPromotion?: boolean;
  license?: 'standard' | 'creative_commons';
  playlistId?: string | null;
  status?: 'published' | 'draft';
  isLiked?: boolean;
  isSaved?: boolean;
  isWatchLater?: boolean;
  isAdultFlagged?: boolean;
  moderationStatus?: 'safe' | 'blurred' | 'blocked';
  moderationReason?: string | null;
  createdAt: string;
}

export interface ReelItem {
  id: string;
  authorId: string;
  author: PublicUser | null;
  caption: string;
  hashtags: string[];
  audioTitle: string;
  coverUrl: string;
  mediaUrl: string | null;
  trimStartSec: number;
  trimEndSec: number;
  status: 'published' | 'draft';
  privacy?: 'everyone' | 'followers' | 'close_friends' | 'only_me';
  allowComments?: boolean;
  allowDuet?: boolean;
  allowStitch?: boolean;
  allowDownload?: boolean;
  allowRepost?: boolean;
  hideLikeCount?: boolean;
  playbackSpeed?: number;
  filterPreset?: string;
  overlayText?: string | null;
  overlayColor?: string | null;
  location?: string | null;
  taggedUsers?: string[];
  scheduledAt?: string | null;
  originalAudioVolume?: number;
  muteAudio?: boolean;
  likes: string[];
  saves: string[];
  reposts?: string[];
  shares?: number;
  views: number;
  comments: CommentItem[];
  isLiked?: boolean;
  isSaved?: boolean;
  isReposted?: boolean;
  isAdultFlagged?: boolean;
  moderationStatus?: 'safe' | 'blurred' | 'blocked';
  moderationReason?: string | null;
  musicTrack?: MusicTrack | null;
  createdAt: string;
}

export interface MusicTrack {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string | null;
  previewUrl: string;
  durationSec?: number;
  category?: string;
}

export interface StoryItem {
  id: string;
  authorId: string;
  author: PublicUser | null;
  type: 'photo' | 'video' | 'text';
  caption: string;
  mediaUrl: string | null;
  textBackground: string;
  emojiOverlay: string;
  privacy: 'everyone' | 'followers' | 'close_friends';
  viewers: string[];
  reactions: { userId: string; emoji: string; createdAt: string }[];
  replies: { id: string; userId: string; text: string; createdAt: string }[];
  hasViewed?: boolean;
  isAdultFlagged?: boolean;
  moderationStatus?: 'safe' | 'blurred' | 'blocked';
  moderationReason?: string | null;
  musicTrack?: MusicTrack | null;
  createdAt: string;
  expiresAt: string;
}

export interface HighlightItem {
  id: string;
  authorId: string;
  title: string;
  coverColor: string;
  storyIds: string[];
  createdAt: string;
}

export interface PostItem {
  id: string;
  authorId: string;
  author: PublicUser | null;
  text: string;
  imageUrl: string | null;
  pollOptions: { id: string; label: string; votes: string[] }[];
  likes: string[];
  comments: CommentItem[];
  isLiked?: boolean;
  isAdultFlagged?: boolean;
  moderationStatus?: 'safe' | 'blurred' | 'blocked';
  moderationReason?: string | null;
  musicTrack?: MusicTrack | null;
  createdAt: string;
}

export interface PlaylistItem {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  isPrivate: boolean;
  videoIds: string[];
  createdAt: string;
}

export interface ClipItem {
  id: string;
  videoId: string;
  authorId: string;
  title: string;
  startSec: number;
  endSec: number;
  createdAt: string;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  type: 'text' | 'photo' | 'video' | 'voice' | 'file' | 'location' | 'call' | 'system';
  text: string;
  mediaUrl: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  fileMime?: string | null;
  location?: { lat: number; lng: number; label?: string; accuracy?: number } | null;
  callInfo?: { kind: 'audio' | 'video'; status: 'started' | 'missed' | 'declined' | 'ended'; durationSec?: number } | null;
  replyToId: string | null;
  forwardedFrom: string | null;
  reactions: { userId: string; emoji: string }[];
  deliveredTo?: string[];
  readBy: string[];
  editedAt: string | null;
  deleted: boolean;
  createdAt: string;
}

export interface ConversationItem {
  id: string;
  isGroup: boolean;
  name: string;
  participantIds: string[];
  adminIds?: string[];
  createdBy?: string;
  participants: PublicUser[];
  lastMessage: MessageItem | null;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LiveStreamItem {
  id: string;
  hostId: string;
  host: PublicUser | null;
  title: string;
  category: string;
  coverUrl: string;
  status: 'live' | 'ended';
  viewerIds: string[];
  viewerCount: number;
  peakViewers: number;
  likesCount: number;
  comments: { id: string; userId: string; displayName: string; text: string; createdAt: string }[];
  streamProtocol: string;
  recordingUrl?: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface NotificationItem {
  id: string;
  userId: string;
  actorId: string | null;
  type: string;
  title: string;
  body: string;
  targetType?: string;
  targetId?: string;
  read: boolean;
  createdAt: string;
}
