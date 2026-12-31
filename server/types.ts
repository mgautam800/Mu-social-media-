export type UserRole = 'user' | 'admin';

export type LanguageCode = 'en' | 'hi';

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

export interface ConnectedAppRecord {
  id: string;
  name: string;
  permission: string;
  connectedAt: string;
}

export interface SubscriptionState {
  muOne: boolean;
  muPlus: boolean;
  updatedAt: string | null;
}

export interface OrderRecord {
  id: string;
  title: string;
  category: 'subscription' | 'membership' | 'ads';
  amountInr: number;
  status: 'paid' | 'pending' | 'refunded';
  createdAt: string;
}

export interface IdVerificationRecord {
  status: 'none' | 'pending' | 'verified' | 'rejected';
  docType?: 'aadhaar' | 'pan' | 'passport' | 'voter_id' | 'driving_license';
  fullName?: string;
  last4?: string;
  documentUrl?: string | null;
  note?: string;
  submittedAt?: string;
  reviewedAt?: string | null;
}

export interface AdminAlertRecord {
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

export interface SupportTicketRecord {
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
  language: LanguageCode;
  isPrivate: boolean;
  dataSaver: boolean;
  autoplay: boolean;
  notificationsEnabled: boolean;
  allowStoryReplies: 'everyone' | 'followers' | 'off';
  hideLikeCounts: boolean;
  hideShareCounts: boolean;
  crosspostToNotes: boolean;
  crosspostToReels: boolean;
  shareStoriesAuto: boolean;
  shareLocationInStories: boolean;
  allowLiveInvites: boolean;
  showActivityInFriendsFeed: boolean;
  archiveStoriesAutomatically: boolean;
  archivePostsAutomatically: boolean;
  allowMediaDownloads: boolean;
  saveOriginalPhotos: boolean;
  autoTranslate: boolean;
  highQualityUploads: boolean;
  cellularDataMode: 'saver' | 'standard' | 'high';
  quietMode: boolean;
  breakReminders: boolean;
  tvTheaterMode: boolean;
  tabletSplitLayout: boolean;
  adPersonalization: boolean;
  linkHistoryEnabled: boolean;
  crossProfileSync: boolean;
  notificationPrefs: NotificationPrefs;
  accessibility: AccessibilitySettings;
  connectedApps: ConnectedAppRecord[];
  subscriptions: SubscriptionState;
  parentalControls: {
    restrictedMode: boolean;
    screenTimeLimitMinutes: number;
    pinEnabled: boolean;
    pinHash: string | null;
  };
}

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  email: string;
  passwordHash: string | null; // null for read-only showcase creator profiles or OAuth/mobile-only accounts
  mobile?: string | null;
  mobileVerified?: boolean;
  authProvider?: 'local' | 'mobile' | 'google' | 'apple';
  providerId?: string | null;
  role: UserRole;
  bio: string;
  avatarUrl: string;
  accentColor: string;
  isVerified: boolean;
  emailVerified: boolean;
  emailVerifyToken: string | null;
  passwordResetToken: string | null;
  passwordResetExpiresAt: number | null;
  suspended: boolean;
  dateOfBirth?: string | null;
  ageVerified18Plus?: boolean;
  frozen?: boolean;
  frozenReason?: string | null;
  frozenContentType?: 'video' | 'reel' | 'post' | 'story' | null;
  frozenContentId?: string | null;
  frozenAt?: string | null;
  idVerification?: IdVerificationRecord;
  createdAt: string;
  followers: string[]; // user IDs
  following: string[]; // user IDs
  blockedUsers: string[]; // user IDs
  closeFriends?: string[]; // user IDs
  accountType?: AccountType;
  orders?: OrderRecord[];
  savedVideoIds: string[];
  savedReelIds: string[];
  watchLaterIds: string[];
  watchHistory: { videoId: string; watchedAt: string; progressSec: number }[];
  settings: UserSettings;
  isCreator: boolean;
  monetizationEnabled: boolean;
  membershipPriceInr: number;
  premiumTier: 'free' | 'plus';
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  accentColor: string;
  isVerified: boolean;
  role: UserRole;
  followersCount: number;
  followingCount: number;
  isFollowing?: boolean;
  isCreator: boolean;
  accountType?: AccountType;
  monetizationEnabled: boolean;
  membershipPriceInr: number;
  premiumTier: 'free' | 'plus';
  suspended: boolean;
  ageVerified18Plus?: boolean;
  frozen?: boolean;
  frozenReason?: string | null;
  frozenContentType?: 'video' | 'reel' | 'post' | 'story' | null;
  frozenContentId?: string | null;
  idVerificationStatus?: 'none' | 'pending' | 'verified' | 'rejected';
  createdAt: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  isAdminSession: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface CommentRecord {
  id: string;
  authorId: string;
  text: string;
  parentId: string | null;
  likes: string[];
  hidden?: boolean;
  createdAt: string;
}

export interface VideoRecord {
  id: string;
  authorId: string;
  title: string;
  description: string;
  category: string;
  thumbnailUrl: string;
  mediaUrl: string | null; // null uses animated poster fallback or real uploaded mp4
  durationSec: number;
  qualities: string[];
  subtitles: { lang: string; label: string; cues: { timeSec: number; text: string }[] }[];
  views: number;
  likes: string[];
  comments: CommentRecord[];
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
  isAdultFlagged?: boolean;
  moderationStatus?: 'safe' | 'blurred' | 'blocked';
  moderationReason?: string | null;
  moderationEngine?: string | null;
  flaggedAt?: string | null;
  createdAt: string;
}

export interface ReelRecord {
  id: string;
  authorId: string;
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
  comments: CommentRecord[];
  isAdultFlagged?: boolean;
  moderationStatus?: 'safe' | 'blurred' | 'blocked';
  moderationReason?: string | null;
  moderationEngine?: string | null;
  flaggedAt?: string | null;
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

export interface StoryRecord {
  id: string;
  authorId: string;
  type: 'photo' | 'video' | 'text';
  caption: string;
  mediaUrl: string | null;
  textBackground: string;
  emojiOverlay: string;
  privacy: 'everyone' | 'followers' | 'close_friends';
  viewers: string[];
  reactions: { userId: string; emoji: string; createdAt: string }[];
  replies: { id: string; userId: string; text: string; createdAt: string }[];
  isAdultFlagged?: boolean;
  moderationStatus?: 'safe' | 'blurred' | 'blocked';
  moderationReason?: string | null;
  moderationEngine?: string | null;
  flaggedAt?: string | null;
  musicTrack?: MusicTrack | null;
  createdAt: string;
  expiresAt: string;
}

export interface HighlightRecord {
  id: string;
  authorId: string;
  title: string;
  coverColor: string;
  storyIds: string[];
  createdAt: string;
}

export interface PostRecord {
  id: string;
  authorId: string;
  text: string;
  imageUrl: string | null;
  pollOptions: { id: string; label: string; votes: string[] }[];
  likes: string[];
  comments: CommentRecord[];
  isAdultFlagged?: boolean;
  moderationStatus?: 'safe' | 'blurred' | 'blocked';
  moderationReason?: string | null;
  moderationEngine?: string | null;
  flaggedAt?: string | null;
  musicTrack?: MusicTrack | null;
  createdAt: string;
}

export interface PlaylistRecord {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  isPrivate: boolean;
  videoIds: string[];
  createdAt: string;
}

export interface ClipRecord {
  id: string;
  videoId: string;
  authorId: string;
  title: string;
  startSec: number;
  endSec: number;
  createdAt: string;
}

export interface MessageRecord {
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

export interface ConversationRecord {
  id: string;
  isGroup: boolean;
  name: string;
  participantIds: string[];
  adminIds?: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LiveStreamRecord {
  id: string;
  hostId: string;
  title: string;
  category: string;
  coverUrl: string;
  status: 'live' | 'ended';
  viewerIds: string[];
  peakViewers: number;
  likesCount: number;
  comments: { id: string; userId: string; displayName: string; text: string; createdAt: string }[];
  streamProtocol: 'WebRTC / HLS-Ready';
  recordingUrl?: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  actorId: string | null;
  type: 'like' | 'comment' | 'follow' | 'message' | 'live' | 'story' | 'membership' | 'system';
  title: string;
  body: string;
  targetType?: string;
  targetId?: string;
  read: boolean;
  createdAt: string;
}

export interface ReportRecord {
  id: string;
  reporterId: string;
  targetType: 'video' | 'reel' | 'story' | 'post' | 'live' | 'user' | 'comment';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolvedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface MembershipRecord {
  id: string;
  memberId: string;
  creatorId: string;
  tier: 'supporter' | 'insider';
  priceInr: number;
  status: 'active' | 'cancelled';
  createdAt: string;
}

export interface PlatformSettings {
  platformName: string;
  allowRegistrations: boolean;
  maxUploadMb: number;
  maintenanceMode: boolean;
  defaultLanguage: LanguageCode;
  indianPrivacyNoticeEnabled: boolean;
  adminClaimedHash: string | null;
  adminPinHash?: string | null;
  adminMobile?: string | null;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface MuDatabase {
  schemaVersion: number;
  users: UserRecord[];
  sessions: SessionRecord[];
  videos: VideoRecord[];
  reels: ReelRecord[];
  stories: StoryRecord[];
  highlights: HighlightRecord[];
  posts: PostRecord[];
  playlists: PlaylistRecord[];
  clips: ClipRecord[];
  conversations: ConversationRecord[];
  messages: MessageRecord[];
  liveStreams: LiveStreamRecord[];
  notifications: NotificationRecord[];
  reports: ReportRecord[];
  memberships: MembershipRecord[];
  supportTickets?: SupportTicketRecord[];
  adminAlerts?: AdminAlertRecord[];
  auditLogs: AuditLogRecord[];
  settings: PlatformSettings;
}
