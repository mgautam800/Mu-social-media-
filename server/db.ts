import fs from 'node:fs';
import path from 'node:path';
import type { MuDatabase, UserSettings } from './types.ts';

/**
 * Pure-JS atomic transactional JSON store.
 * Chosen specifically for compatibility with Termux (Android / Nothing Phone 1, Node v24)
 * where native addons like better-sqlite3 fail compilation, and designed with a simple
 * readDb()/writeDb() boundary for future migration to PostgreSQL + Redis + S3/CDN.
 */

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'mu-db.json');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

const SUBDIRS = ['videos', 'reels', 'stories', 'avatars', 'chat', 'posts'];

export function ensureStorageDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  for (const dir of SUBDIRS) {
    fs.mkdirSync(path.join(UPLOADS_DIR, dir), { recursive: true });
  }
}

export function defaultUserSettings(): UserSettings {
  return {
    theme: 'dark',
    language: 'en',
    isPrivate: false,
    dataSaver: false,
    autoplay: true,
    notificationsEnabled: true,
    allowStoryReplies: 'everyone',
    hideLikeCounts: false,
    hideShareCounts: false,
    crosspostToNotes: true,
    crosspostToReels: true,
    shareStoriesAuto: false,
    shareLocationInStories: false,
    allowLiveInvites: true,
    showActivityInFriendsFeed: true,
    archiveStoriesAutomatically: true,
    archivePostsAutomatically: false,
    allowMediaDownloads: true,
    saveOriginalPhotos: false,
    autoTranslate: false,
    highQualityUploads: true,
    cellularDataMode: 'standard',
    quietMode: false,
    breakReminders: true,
    tvTheaterMode: false,
    tabletSplitLayout: true,
    adPersonalization: true,
    linkHistoryEnabled: false,
    crossProfileSync: true,
    notificationPrefs: {
      likes: true,
      comments: true,
      follows: true,
      messages: true,
      live: true,
      stories: true,
      system: true,
    },
    accessibility: {
      captionsAlwaysOn: false,
      reducedMotion: false,
      highContrast: false,
      fontScale: 'md',
    },
    connectedApps: [
      {
        id: 'app_mu_web',
        name: 'M&U Web Studio',
        permission: 'Profile & uploads',
        connectedAt: new Date().toISOString(),
      },
    ],
    subscriptions: {
      muOne: false,
      muPlus: false,
      updatedAt: null,
    },
    parentalControls: {
      restrictedMode: false,
      screenTimeLimitMinutes: 120,
      pinEnabled: false,
      pinHash: null,
    },
  };
}

export function normalizeUserSettings(raw?: Partial<UserSettings> | null): UserSettings {
  const base = defaultUserSettings();
  if (!raw) return base;
  return {
    ...base,
    ...raw,
    notificationPrefs: { ...base.notificationPrefs, ...(raw.notificationPrefs || {}) },
    accessibility: { ...base.accessibility, ...(raw.accessibility || {}) },
    connectedApps: Array.isArray(raw.connectedApps) ? raw.connectedApps : base.connectedApps,
    subscriptions: { ...base.subscriptions, ...(raw.subscriptions || {}) },
    parentalControls: { ...base.parentalControls, ...(raw.parentalControls || {}) },
  };
}

function createSeedDatabase(): MuDatabase {
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();
  const hoursFromNow = (h: number) => new Date(now + h * 3600 * 1000).toISOString();

  // Generated editorial image paths (saved under /src/assets/images/)
  const imgTokyo = '/src/assets/images/hero_neon_tokyo_1798618021250.jpg';
  const imgStudio = '/src/assets/images/thumb_music_studio_1798618022397.jpg';
  const imgMountain = '/src/assets/images/thumb_mountain_drone_1798618022680.jpg';
  const imgDance = '/src/assets/images/reel_street_dance_1798618022380.jpg';
  const imgCoffee = '/src/assets/images/reel_coffee_craft_1798618022181.jpg';
  const imgRooftop = '/src/assets/images/story_rooftop_dusk_1798618023884.jpg';

  return {
    schemaVersion: 1,
    users: [
      {
        id: 'usr_aarav',
        username: 'aarav.lens',
        displayName: 'Aarav Mehta',
        email: 'aarav@meandyou.app',
        passwordHash: null,
        role: 'user',
        bio: 'Cinematographer & street filmmaker capturing night architecture across Asia.',
        avatarUrl: '',
        accentColor: '#7C3AED',
        isVerified: true,
        emailVerified: true,
        emailVerifyToken: null,
        passwordResetToken: null,
        passwordResetExpiresAt: null,
        suspended: false,
        createdAt: hoursAgo(720),
        followers: ['usr_meera', 'usr_kabir', 'usr_zoya'],
        following: ['usr_meera', 'usr_zoya'],
        blockedUsers: [],
        savedVideoIds: [],
        savedReelIds: [],
        watchLaterIds: [],
        watchHistory: [],
        settings: defaultUserSettings(),
        isCreator: true,
        monetizationEnabled: true,
        membershipPriceInr: 199,
        premiumTier: 'plus',
      },
      {
        id: 'usr_meera',
        username: 'meera.sound',
        displayName: 'Meera Kapoor',
        email: 'meera@meandyou.app',
        passwordHash: null,
        role: 'user',
        bio: 'Independent music producer, analog synth sessions & live loft performances.',
        avatarUrl: '',
        accentColor: '#EC4899',
        isVerified: true,
        emailVerified: true,
        emailVerifyToken: null,
        passwordResetToken: null,
        passwordResetExpiresAt: null,
        suspended: false,
        createdAt: hoursAgo(640),
        followers: ['usr_aarav', 'usr_kabir'],
        following: ['usr_aarav'],
        blockedUsers: [],
        savedVideoIds: [],
        savedReelIds: [],
        watchLaterIds: [],
        watchHistory: [],
        settings: defaultUserSettings(),
        isCreator: true,
        monetizationEnabled: true,
        membershipPriceInr: 149,
        premiumTier: 'plus',
      },
      {
        id: 'usr_kabir',
        username: 'kabir.roams',
        displayName: 'Kabir Verma',
        email: 'kabir@meandyou.app',
        passwordHash: null,
        role: 'user',
        bio: 'High-altitude drone stories from Ladakh, Spiti, and the eastern Himalayas.',
        avatarUrl: '',
        accentColor: '#06B6D4',
        isVerified: true,
        emailVerified: true,
        emailVerifyToken: null,
        passwordResetToken: null,
        passwordResetExpiresAt: null,
        suspended: false,
        createdAt: hoursAgo(500),
        followers: ['usr_aarav', 'usr_zoya'],
        following: ['usr_aarav', 'usr_meera'],
        blockedUsers: [],
        savedVideoIds: [],
        savedReelIds: [],
        watchLaterIds: [],
        watchHistory: [],
        settings: defaultUserSettings(),
        isCreator: true,
        monetizationEnabled: true,
        membershipPriceInr: 99,
        premiumTier: 'free',
      },
      {
        id: 'usr_zoya',
        username: 'zoya.moves',
        displayName: 'Zoya Khan',
        email: 'zoya@meandyou.app',
        passwordHash: null,
        role: 'user',
        bio: 'Choreographer, coffee rituals, and short vertical films made for twilight.',
        avatarUrl: '',
        accentColor: '#A855F7',
        isVerified: true,
        emailVerified: true,
        emailVerifyToken: null,
        passwordResetToken: null,
        passwordResetExpiresAt: null,
        suspended: false,
        createdAt: hoursAgo(420),
        followers: ['usr_aarav', 'usr_kabir'],
        following: ['usr_aarav', 'usr_meera', 'usr_kabir'],
        blockedUsers: [],
        savedVideoIds: [],
        savedReelIds: [],
        watchLaterIds: [],
        watchHistory: [],
        settings: defaultUserSettings(),
        isCreator: true,
        monetizationEnabled: false,
        membershipPriceInr: 129,
        premiumTier: 'plus',
      },
    ],
    sessions: [],
    videos: [
      {
        id: 'vid_glass_city',
        authorId: 'usr_aarav',
        title: 'Midnight Glass: Shooting Blue Hour Skylines Handheld',
        description:
          'A complete breakdown of how I expose rain reflections on glass towers, balance violet twilight tones without artificial neon clipping, and grade handheld 4K footage on a mobile-first pipeline.',
        category: 'Filmmaking',
        thumbnailUrl: imgTokyo,
        mediaUrl: null,
        durationSec: 542,
        qualities: ['1080p', '720p', '480p', '360p'],
        subtitles: [
          {
            lang: 'en',
            label: 'English',
            cues: [
              { timeSec: 0, text: 'Wait twenty minutes after sunset for the glass reflections to balance.' },
              { timeSec: 12, text: 'Lock your white balance around 4300K so midnight indigo stays natural.' },
            ],
          },
          {
            lang: 'hi',
            label: 'हिन्दी',
            cues: [
              { timeSec: 0, text: 'सूर्यास्त के बीस मिनट बाद कांच के प्रतिबिंब सबसे संतुलित दिखते हैं।' },
              { timeSec: 12, text: 'व्हाइट बैलेंस को 4300K पर सेट रखें ताकि आसमान गहरा और प्राकृतिक रहे।' },
            ],
          },
        ],
        views: 12840,
        likes: ['usr_meera', 'usr_kabir', 'usr_zoya'],
        comments: [
          {
            id: 'cmt_1',
            authorId: 'usr_meera',
            text: 'The wet plaza reflection frame at 02:14 is incredible.',
            parentId: null,
            likes: ['usr_aarav'],
            createdAt: hoursAgo(8),
          },
          {
            id: 'cmt_2',
            authorId: 'usr_kabir',
            text: 'Need your color LUT notes for rainy twilight shoots!',
            parentId: null,
            likes: ['usr_zoya'],
            createdAt: hoursAgo(5),
          },
        ],
        copyrightStatus: 'clear',
        monetized: true,
        createdAt: hoursAgo(26),
      },
      {
        id: 'vid_analog_loft',
        authorId: 'usr_meera',
        title: 'Building a Late-Night Track on Analog Synths',
        description:
          'Step inside my studio desk setup for writing ambient basslines, layering room acoustics with condenser mics, and mastering clean dynamics for short-form reels and full videos.',
        category: 'Music',
        thumbnailUrl: imgStudio,
        mediaUrl: null,
        durationSec: 695,
        qualities: ['1080p', '720p', '480p'],
        subtitles: [
          {
            lang: 'en',
            label: 'English',
            cues: [
              { timeSec: 0, text: 'Start with a warm pad texture before locking in the percussion.' },
              { timeSec: 14, text: 'Small wooden acoustic diffusers keep vocal rooms natural.' },
            ],
          },
        ],
        views: 9420,
        likes: ['usr_aarav', 'usr_zoya'],
        comments: [
          {
            id: 'cmt_3',
            authorId: 'usr_zoya',
            text: 'Using this track for our rooftop rehearsal next week.',
            parentId: null,
            likes: ['usr_meera'],
            createdAt: hoursAgo(10),
          },
        ],
        copyrightStatus: 'clear',
        monetized: true,
        createdAt: hoursAgo(42),
      },
      {
        id: 'vid_himalaya_ridge',
        authorId: 'usr_kabir',
        title: 'Above the Cloud Line: First Light Over the Himalayas',
        description:
          'Aerial expedition captured across high-altitude passes during winter twilight. Includes flight safety tips, battery management in sub-zero wind, and wind-noise audio cleanup.',
        category: 'Travel',
        thumbnailUrl: imgMountain,
        mediaUrl: null,
        durationSec: 478,
        qualities: ['1080p', '720p', '480p', '360p'],
        subtitles: [
          {
            lang: 'en',
            label: 'English',
            cues: [
              { timeSec: 0, text: 'Keep drone batteries inside your jacket until thirty seconds before launch.' },
            ],
          },
        ],
        views: 21450,
        likes: ['usr_aarav', 'usr_meera', 'usr_zoya'],
        comments: [
          {
            id: 'cmt_4',
            authorId: 'usr_aarav',
            text: 'That rose-to-indigo horizon gradient looks unreal.',
            parentId: null,
            likes: ['usr_kabir'],
            createdAt: hoursAgo(18),
          },
        ],
        copyrightStatus: 'clear',
        monetized: true,
        createdAt: hoursAgo(65),
      },
    ],
    reels: [
      {
        id: 'reel_twilight_move',
        authorId: 'usr_zoya',
        caption: 'Blue hour choreography outside the glass atrium. One take, zero cuts.',
        hashtags: ['#dance', '#bluehour', '#meandyou'],
        audioTitle: 'Meera Kapoor — Midnight Drift',
        coverUrl: imgDance,
        mediaUrl: null,
        trimStartSec: 0,
        trimEndSec: 28,
        status: 'published',
        likes: ['usr_aarav', 'usr_meera', 'usr_kabir'],
        saves: ['usr_aarav'],
        views: 18900,
        comments: [
          {
            id: 'rcmt_1',
            authorId: 'usr_meera',
            text: 'The beat drop alignment is spotless.',
            parentId: null,
            likes: [],
            createdAt: hoursAgo(4),
          },
        ],
        createdAt: hoursAgo(12),
      },
      {
        id: 'reel_espresso_ritual',
        authorId: 'usr_kabir',
        caption: 'Quiet morning pour-over before packing the camera bag for the mountains.',
        hashtags: ['#coffee', '#morningritual', '#slowliving'],
        audioTitle: 'Original Audio — Cafe Rain',
        coverUrl: imgCoffee,
        mediaUrl: null,
        trimStartSec: 0,
        trimEndSec: 19,
        status: 'published',
        likes: ['usr_aarav', 'usr_zoya'],
        saves: ['usr_meera'],
        views: 11200,
        comments: [],
        createdAt: hoursAgo(16),
      },
      {
        id: 'reel_rooftop_sky',
        authorId: 'usr_aarav',
        caption: 'Golden dusk fading into violet over the city terrace.',
        hashtags: ['#skyline', '#dusk', '#cinematography'],
        audioTitle: 'Aarav Mehta — City Echo',
        coverUrl: imgRooftop,
        mediaUrl: null,
        trimStartSec: 0,
        trimEndSec: 22,
        status: 'published',
        likes: ['usr_meera', 'usr_kabir'],
        saves: [],
        views: 15300,
        comments: [],
        createdAt: hoursAgo(20),
      },
    ],
    stories: [
      {
        id: 'sty_rooftop',
        authorId: 'usr_aarav',
        type: 'photo',
        caption: 'Testing dusk light above the skyline before tonight’s upload.',
        mediaUrl: imgRooftop,
        textBackground: 'linear-gradient(135deg, #2E1065 0%, #4C1D95 50%, #0E7490 100%)',
        emojiOverlay: '',
        privacy: 'everyone',
        viewers: ['usr_meera'],
        reactions: [{ userId: 'usr_meera', emoji: '🔥', createdAt: hoursAgo(2) }],
        replies: [],
        createdAt: hoursAgo(3),
        expiresAt: hoursFromNow(21),
      },
      {
        id: 'sty_studio',
        authorId: 'usr_meera',
        type: 'text',
        caption: 'Dropping a new synth loop pack for creators tonight at 9 PM.',
        mediaUrl: null,
        textBackground: 'linear-gradient(135deg, #4A044E 0%, #6D28D9 55%, #0891B2 100%)',
        emojiOverlay: '',
        privacy: 'everyone',
        viewers: ['usr_aarav', 'usr_zoya'],
        reactions: [],
        replies: [],
        createdAt: hoursAgo(4),
        expiresAt: hoursFromNow(20),
      },
      {
        id: 'sty_coffee',
        authorId: 'usr_kabir',
        type: 'photo',
        caption: 'First pour at 3,200m altitude.',
        mediaUrl: imgCoffee,
        textBackground: 'linear-gradient(135deg, #0F172A 0%, #312E81 100%)',
        emojiOverlay: '',
        privacy: 'followers',
        viewers: [],
        reactions: [],
        replies: [],
        createdAt: hoursAgo(6),
        expiresAt: hoursFromNow(18),
      },
      {
        id: 'sty_dance',
        authorId: 'usr_zoya',
        type: 'photo',
        caption: 'Rehearsal energy before the camera rolls.',
        mediaUrl: imgDance,
        textBackground: 'linear-gradient(135deg, #581C87 0%, #BE185D 100%)',
        emojiOverlay: '',
        privacy: 'everyone',
        viewers: ['usr_aarav'],
        reactions: [],
        replies: [],
        createdAt: hoursAgo(2),
        expiresAt: hoursFromNow(22),
      },
    ],
    highlights: [
      {
        id: 'hl_1',
        authorId: 'usr_aarav',
        title: 'Night Shoots',
        coverColor: '#6D28D9',
        storyIds: ['sty_rooftop'],
        createdAt: hoursAgo(12),
      },
      {
        id: 'hl_2',
        authorId: 'usr_meera',
        title: 'Studio Logs',
        coverColor: '#BE185D',
        storyIds: ['sty_studio'],
        createdAt: hoursAgo(10),
      },
    ],
    posts: [
      {
        id: 'post_poll_1',
        authorId: 'usr_aarav',
        text: 'Which tutorial should I upload next on M&U?',
        imageUrl: null,
        pollOptions: [
          { id: 'opt_1', label: 'Night color grading workflow', votes: ['usr_meera', 'usr_zoya'] },
          { id: 'opt_2', label: 'Handheld stabilization tips', votes: ['usr_kabir'] },
          { id: 'opt_3', label: 'Audio mixing for reels', votes: [] },
        ],
        likes: ['usr_meera', 'usr_kabir'],
        comments: [],
        createdAt: hoursAgo(14),
      },
      {
        id: 'post_photo_2',
        authorId: 'usr_kabir',
        text: 'Early autumn ridge check completed. Uploading the full 1080p cut shortly with Hindi & English subtitles.',
        imageUrl: imgMountain,
        pollOptions: [],
        likes: ['usr_aarav', 'usr_zoya'],
        comments: [
          {
            id: 'pcmt_1',
            authorId: 'usr_aarav',
            text: 'Excited for the full Hindi subtitle cut!',
            parentId: null,
            likes: [],
            createdAt: hoursAgo(11),
          },
        ],
        createdAt: hoursAgo(28),
      },
    ],
    playlists: [
      {
        id: 'pl_featured',
        ownerId: 'usr_aarav',
        title: 'M&U Creator Essentials',
        description: 'Filmmaking, sound design, and aerial cinematography picks.',
        isPrivate: false,
        videoIds: ['vid_glass_city', 'vid_analog_loft', 'vid_himalaya_ridge'],
        createdAt: hoursAgo(48),
      },
    ],
    clips: [
      {
        id: 'clp_1',
        videoId: 'vid_glass_city',
        authorId: 'usr_meera',
        title: 'White balance setting for twilight glass',
        startSec: 12,
        endSec: 42,
        createdAt: hoursAgo(7),
      },
    ],
    conversations: [
      {
        id: 'conv_creators',
        isGroup: true,
        name: 'M&U Creators Lounge',
        participantIds: ['usr_aarav', 'usr_meera', 'usr_kabir', 'usr_zoya'],
        createdBy: 'usr_aarav',
        createdAt: hoursAgo(120),
        updatedAt: hoursAgo(2),
      },
    ],
    messages: [
      {
        id: 'msg_1',
        conversationId: 'conv_creators',
        senderId: 'usr_meera',
        type: 'text',
        text: 'Welcome to the M&U creators lounge! Drop your next reel ideas here.',
        mediaUrl: null,
        replyToId: null,
        forwardedFrom: null,
        reactions: [{ userId: 'usr_aarav', emoji: '✨' }],
        readBy: ['usr_aarav', 'usr_meera', 'usr_kabir'],
        editedAt: null,
        deleted: false,
        createdAt: hoursAgo(5),
      },
      {
        id: 'msg_2',
        conversationId: 'conv_creators',
        senderId: 'usr_zoya',
        type: 'text',
        text: 'Shooting a new rooftop dance cut at sunset tonight.',
        mediaUrl: null,
        replyToId: 'msg_1',
        forwardedFrom: null,
        reactions: [],
        readBy: ['usr_zoya', 'usr_aarav'],
        editedAt: null,
        deleted: false,
        createdAt: hoursAgo(2),
      },
    ],
    liveStreams: [
      {
        id: 'live_studio_night',
        hostId: 'usr_meera',
        title: 'Late-Night Synth Jam & Creator Q&A',
        category: 'Music',
        coverUrl: imgStudio,
        status: 'live',
        viewerIds: ['usr_aarav', 'usr_zoya'],
        peakViewers: 48,
        likesCount: 164,
        comments: [
          {
            id: 'lcmt_1',
            userId: 'usr_aarav',
            displayName: 'Aarav Mehta',
            text: 'Clean bassline tone tonight!',
            createdAt: hoursAgo(1),
          },
        ],
        streamProtocol: 'WebRTC / HLS-Ready',
        startedAt: hoursAgo(1),
        endedAt: null,
      },
    ],
    notifications: [],
    reports: [],
    memberships: [],
    auditLogs: [],
    settings: {
      platformName: 'M&U',
      allowRegistrations: true,
      maxUploadMb: 200,
      maintenanceMode: false,
      defaultLanguage: 'en',
      indianPrivacyNoticeEnabled: true,
      adminClaimedHash: null,
      adminPinHash: null,
      adminMobile: null,
    },
  };
}

let cachedDb: MuDatabase | null = null;

export function readDb(): MuDatabase {
  ensureStorageDirs();
  if (cachedDb) return cachedDb;
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as MuDatabase;
      if (parsed && Array.isArray(parsed.users) && parsed.settings) {
        if (parsed.settings.adminPinHash === undefined) parsed.settings.adminPinHash = null;
        if (parsed.settings.adminMobile === undefined) parsed.settings.adminMobile = null;
        if (!Array.isArray(parsed.supportTickets)) parsed.supportTickets = [];
        for (const u of parsed.users) {
          u.settings = normalizeUserSettings(u.settings);
          if (!Array.isArray(u.closeFriends)) u.closeFriends = [];
          if (!Array.isArray(u.orders)) u.orders = [];
          if (!u.accountType) u.accountType = u.isCreator ? 'creator' : 'personal';
        }
        cachedDb = parsed;
        return cachedDb;
      }
    } catch {
      const backupFile = path.join(DATA_DIR, `mu-db.corrupt-${Date.now()}.json`);
      fs.copyFileSync(DB_FILE, backupFile);
    }
  }
  const seeded = createSeedDatabase();
  writeDb(seeded);
  return seeded;
}

export function writeDb(db: MuDatabase): void {
  ensureStorageDirs();
  cachedDb = db;
  const tempFile = path.join(DATA_DIR, `mu-db.${process.pid}.tmp`);
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempFile, DB_FILE);
}

export function getStorageUsageMb(): { uploadsMb: number; dbKb: number; fileCount: number } {
  ensureStorageDirs();
  let bytes = 0;
  let fileCount = 0;
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        bytes += fs.statSync(full).size;
        fileCount += 1;
      }
    }
  };
  walk(UPLOADS_DIR);
  const dbKb = fs.existsSync(DB_FILE) ? Math.round(fs.statSync(DB_FILE).size / 1024) : 0;
  return {
    uploadsMb: Math.round((bytes / (1024 * 1024)) * 100) / 100,
    dbKb,
    fileCount,
  };
}
