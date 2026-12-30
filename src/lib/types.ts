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

export interface UserSettings {
  theme: 'dark' | 'light';
  language: LanguageCode;
  isPrivate: boolean;
  dataSaver: boolean;
  autoplay: boolean;
  notificationsEnabled: boolean;
  allowStoryReplies: 'everyone' | 'followers' | 'off';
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
  monetizationEnabled: boolean;
  membershipPriceInr: number;
  premiumTier: 'free' | 'plus';
  suspended: boolean;
  createdAt: string;
}

export interface CommentItem {
  id: string;
  authorId: string;
  author?: PublicUser | null;
  text: string;
  parentId: string | null;
  likes: string[];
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
  isLiked?: boolean;
  isSaved?: boolean;
  isWatchLater?: boolean;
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
  likes: string[];
  saves: string[];
  views: number;
  comments: CommentItem[];
  isLiked?: boolean;
  isSaved?: boolean;
  createdAt: string;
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
  type: 'text' | 'photo' | 'video' | 'voice' | 'system';
  text: string;
  mediaUrl: string | null;
  replyToId: string | null;
  forwardedFrom: string | null;
  reactions: { userId: string; emoji: string }[];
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
