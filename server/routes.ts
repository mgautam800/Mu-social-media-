import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import { readDb, writeDb, defaultUserSettings, normalizeUserSettings, getStorageUsageMb } from './db.ts';
import type { AdminAlertRecord, CommentRecord, MuDatabase, MusicTrack, UserRecord } from './types.ts';
import {
  analyzeUsersWithAi,
  calculateAgeYears,
  computeFakeAccountRisk,
  isAdult18Plus,
  screenContentForAdultSafety,
  type SafetyDecision,
} from './moderation.ts';
import {
  UPLOADS_ROOT,
  ALLOWED_UPLOAD_CATEGORIES,
  hashPassword,
  verifyPassword,
  verifyEnvAdminPassword,
  verifyEnvAdminPin,
  isValidAdminPin,
  normalizeMobile,
  maskMobile,
  safeEqualStrings,
  generateSixDigitOtp,
  dispatchAdminSmsOtp,
  generateId,
  generateToken,
  sanitizeText,
  isSafeMediaUrl,
  resolveSafeUploadPath,
  deleteStoredMediaFile,
  toPublicUser,
  attachOptionalAuth,
  requireAuth,
  requireAdmin,
  createSession,
  revokeSession,
  rateLimit,
  logAudit,
  checkLoginLockout,
  recordLoginFailure,
  clearLoginFailures,
  isStrongPassword,
  verifyUploadedFileSignature,
  type AuthedRequest,
} from './security.ts';
import {
  broadcastToAll,
  broadcastToAdmins,
  broadcastToConversation,
  broadcastToLiveRoom,
  broadcastToUser,
  getOnlineUserIds,
} from './ws.ts';

const ALLOWED_MIME_PREFIXES = ['video/', 'image/', 'audio/'];
const ALLOWED_CHAT_DOC_EXTS = ['.pdf', '.txt', '.csv', '.json', '.zip', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'];
const ALLOWED_CHAT_DOC_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/octet-stream',
]);

function isBlockedBetween(a: UserRecord | undefined | null, b: UserRecord | undefined | null): boolean {
  if (!a || !b) return false;
  return a.blockedUsers.includes(b.id) || b.blockedUsers.includes(a.id);
}

function serializeComments(
  comments: CommentRecord[],
  userMap: Map<string, UserRecord>,
  viewer: UserRecord | null | undefined,
  ownerId: string
) {
  const viewerId = viewer?.id || null;
  const canModerate = Boolean(viewer && (viewer.id === ownerId || viewer.role === 'admin'));
  return comments
    .filter((c) => {
      if (c.hidden && !canModerate) return false;
      if (viewer && viewer.role !== 'admin') {
        const author = userMap.get(c.authorId);
        if (viewer.blockedUsers.includes(c.authorId)) return false;
        if (author && author.blockedUsers.includes(viewer.id)) return false;
      }
      return true;
    })
    .map((c) => {
      const author = userMap.get(c.authorId);
      return {
        ...c,
        hidden: Boolean(c.hidden),
        author: author ? toPublicUser(author, viewerId) : null,
      };
    });
}

function sanitizeMusicTrack(raw: unknown): MusicTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const previewUrl = String(obj.previewUrl || '').trim();
  const title = sanitizeText(obj.title, 120);
  const artist = sanitizeText(obj.artist, 120);
  const trackId = sanitizeText(obj.trackId, 60);
  if (!title || !artist || !trackId) return null;
  try {
    const parsed = new URL(previewUrl);
    if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.apple.com')) return null;
  } catch {
    return null;
  }
  let artworkUrl: string | null = null;
  if (typeof obj.artworkUrl === 'string' && obj.artworkUrl.trim()) {
    try {
      const art = new URL(obj.artworkUrl.trim());
      if (art.protocol === 'https:' && (art.hostname.endsWith('.mzstatic.com') || art.hostname.endsWith('.apple.com'))) {
        artworkUrl = art.toString();
      }
    } catch {
      artworkUrl = null;
    }
  }
  const durRaw = Number(obj.durationSec);
  return {
    trackId,
    title,
    artist,
    album: sanitizeText(obj.album, 120) || undefined,
    artworkUrl,
    previewUrl,
    durationSec: Number.isFinite(durRaw) && durRaw > 0 ? Math.min(90, Math.round(durRaw)) : 30,
    category: sanitizeText(obj.category, 30) || undefined,
  };
}

const musicSearchCache = new Map<string, { expiresAt: number; tracks: MusicTrack[] }>();
const MUSIC_CATEGORY_TERMS: Record<string, string> = {
  trending: 'bollywood hits 2024 2025 hindi',
  bollywood: 'arijit singh shreya ghoshal bollywood hindi',
  punjabi: 'diljit dosanjh karan aujla ap dhillon punjabi',
  haryanvi: 'haryanvi dj songs sapna choudhary',
  bhojpuri: 'bhojpuri hit songs pawan singh khesari lal',
  south: 'anirudh tamil telugu hindi dubbed hits',
  bhakti: 'hanuman chalisa shiv bhajan krishna bhakti',
  lofi: 'hindi lofi chill slow reverb',
  indie: 'indian indie prateek kuhad anuv jain',
};

function recordAdminAlert(
  db: MuDatabase,
  payload: Omit<AdminAlertRecord, 'id' | 'status' | 'createdAt'>
): AdminAlertRecord {
  if (!Array.isArray(db.adminAlerts)) db.adminAlerts = [];
  const alert: AdminAlertRecord = {
    id: generateId('alrt'),
    ...payload,
    status: 'open',
    createdAt: new Date().toISOString(),
  };
  db.adminAlerts.unshift(alert);
  if (db.adminAlerts.length > 200) db.adminAlerts = db.adminAlerts.slice(0, 200);
  return alert;
}

function tryAutoUnfreezeUser(db: MuDatabase, userId: string): boolean {
  const user = db.users.find((u) => u.id === userId);
  if (!user || !user.frozen) return false;
  const remainingFlagged =
    db.videos.filter((v) => v.authorId === userId && v.isAdultFlagged).length +
    db.reels.filter((r) => r.authorId === userId && r.isAdultFlagged).length +
    db.posts.filter((p) => p.authorId === userId && p.isAdultFlagged).length +
    db.stories.filter((s) => s.authorId === userId && s.isAdultFlagged).length;
  if (remainingFlagged > 0) return false;
  user.frozen = false;
  user.frozenReason = null;
  user.frozenContentType = null;
  user.frozenContentId = null;
  user.frozenAt = null;
  if (Array.isArray(db.adminAlerts)) {
    for (const a of db.adminAlerts) {
      if (a.userId === userId && a.type === 'adult_content' && a.status === 'open') {
        a.status = 'resolved';
      }
    }
  }
  return true;
}

function applyAdultModerationFlag(
  db: MuDatabase,
  author: UserRecord,
  contentType: 'video' | 'reel' | 'post' | 'story',
  contentId: string,
  preview: string,
  decision: SafetyDecision
): AdminAlertRecord | null {
  if (!decision.isAdultFlagged) return null;
  author.frozen = true;
  author.frozenReason = decision.reason;
  author.frozenContentType = contentType;
  author.frozenContentId = contentId;
  author.frozenAt = new Date().toISOString();
  const alert = recordAdminAlert(db, {
    severity: decision.moderationStatus === 'blocked' ? 'critical' : 'high',
    type: 'adult_content',
    userId: author.id,
    username: author.username,
    displayName: author.displayName,
    contentType,
    contentId,
    contentPreview: preview.slice(0, 140),
    reason: decision.reason,
    engine: decision.engine,
  });
  return alert;
}

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const rawCat = String(req.params.category || req.body?.category || 'videos');
    const category = ALLOWED_UPLOAD_CATEGORIES.has(rawCat) ? rawCat : 'videos';
    const dest = path.resolve(UPLOADS_ROOT, category);
    fs.mkdirSync(dest, { recursive: true });
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
    const allowedExts = [
      '.mp4', '.webm', '.mov', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp3', '.ogg', '.wav', '.m4a',
      ...ALLOWED_CHAT_DOC_EXTS,
    ];
    const safeExt = allowedExts.includes(ext) ? ext : '.bin';
    cb(null, `${Date.now()}-${generateToken(6)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const isMedia = ALLOWED_MIME_PREFIXES.some((prefix) => file.mimetype.startsWith(prefix));
    const cat = String(req.params.category || req.body?.category || '');
    const ext = path.extname(file.originalname || '').toLowerCase();
    const isChatDoc =
      cat === 'chat' &&
      ALLOWED_CHAT_DOC_EXTS.includes(ext) &&
      (ALLOWED_CHAT_DOC_MIMES.has(file.mimetype) || file.mimetype.startsWith('text/'));
    if (!isMedia && !isChatDoc) {
      cb(new Error('Only media files or safe chat documents (PDF, Office, TXT, CSV, ZIP) are allowed.'));
      return;
    }
    cb(null, true);
  },
});

function pushNotification(
  userId: string,
  actorId: string | null,
  type: 'like' | 'comment' | 'follow' | 'message' | 'live' | 'story' | 'membership' | 'system',
  title: string,
  body: string,
  targetType?: string,
  targetId?: string
) {
  if (actorId && userId === actorId) return;
  const db = readDb();
  const notif = {
    id: generateId('ntf'),
    userId,
    actorId,
    type,
    title,
    body,
    targetType,
    targetId,
    read: false,
    createdAt: new Date().toISOString(),
  };
  db.notifications.unshift(notif);
  if (db.notifications.length > 500) db.notifications = db.notifications.slice(0, 500);
  writeDb(db);
  broadcastToUser(userId, { type: 'notification:new', notification: notif });
}

function getUserMap() {
  const db = readDb();
  return new Map(db.users.map((u) => [u.id, u]));
}

export function createApiRouter() {
  const router = express.Router();

  // Health & Environment diagnostics (compatible with Termux verification)
  router.get('/health', (_req, res) => {
    const db = readDb();
    const storageInfo = getStorageUsageMb();
    const uploadsEnabled = String(process.env.MU_ENABLE_UPLOADS ?? 'true').toLowerCase() !== 'false';
    const maxImageMb = Math.max(1, Number(process.env.MAX_IMAGE_UPLOAD_MB || 5));
    const maxVideoMb = Math.max(1, Number(process.env.MAX_VIDEO_UPLOAD_MB || 30));
    const mem = process.memoryUsage();
    res.json({
      status: 'ok',
      platform: db.settings.platformName,
      nodeVersion: process.version,
      databaseEngine: 'mu-atomic-json (Termux-compatible, Postgres-ready adapter)',
      onlineUsers: getOnlineUserIds().length,
      uploadsEnabled,
      mediaCdnConfigured: Boolean(String(process.env.MEDIA_CDN_BASE_URL || '').trim()),
      uploadLimits: { maxImageMb, maxVideoMb, maxVideoDurationSec: 60 },
      uptimeSec: Math.round(process.uptime()),
      memoryUsageMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      counts: {
        users: db.users.length,
        videos: db.videos.length,
        reels: db.reels.length,
        stories: db.stories.filter((s) => new Date(s.expiresAt).getTime() > Date.now()).length,
        liveNow: db.liveStreams.filter((l) => l.status === 'live').length,
      },
      storage: storageInfo,
      timestamp: new Date().toISOString(),
    });
  });

  // Safe non-secret runtime feature flags & media limits for web/mobile clients
  router.get('/config/runtime', (_req, res) => {
    const uploadsEnabled = String(process.env.MU_ENABLE_UPLOADS ?? 'true').toLowerCase() !== 'false';
    const maxImageMb = Math.max(1, Number(process.env.MAX_IMAGE_UPLOAD_MB || 5));
    const maxVideoMb = Math.max(1, Number(process.env.MAX_VIDEO_UPLOAD_MB || 30));
    const maxVideoDurationSec = Math.max(60, Number(process.env.MAX_VIDEO_DURATION_SEC || 600));
    const cdnRaw = String(process.env.MEDIA_CDN_BASE_URL || '').trim().replace(/\/+$/, '');
    const turnConfigured = Boolean(process.env.TURN_SERVER_URL?.trim());
    const emailWebhookConfigured = Boolean(process.env.MU_EMAIL_WEBHOOK_URL?.trim());
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({
      uploadsEnabled,
      mediaCdnBaseUrl: cdnRaw || null,
      maxImageMb,
      maxVideoMb,
      maxVideoDurationSec,
      turnConfigured,
      emailWebhookConfigured,
    });
  });

  // Authenticated WebRTC ICE server config (keeps TURN credentials behind auth)
  router.get('/rtc/config', requireAuth, (_req: AuthedRequest, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    const turnUrl = String(process.env.TURN_SERVER_URL || '').trim();
    const turnUser = String(process.env.TURN_SERVER_USERNAME || '').trim();
    const turnCred = String(process.env.TURN_SERVER_CREDENTIAL || '').trim();
    if (turnUrl) {
      const entry: { urls: string; username?: string; credential?: string } = { urls: turnUrl };
      if (turnUser) entry.username = turnUser;
      if (turnCred) entry.credential = turnCred;
      iceServers.push(entry);
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ iceServers, turnConfigured: Boolean(turnUrl) });
  });

  // Real Indian Music Library proxy (Apple iTunes Search API, country=IN, zero piracy, 30s official previews)
  router.get('/music/search', rateLimit(60_000, 45, 'music_search'), async (req, res) => {
    const categoryRaw = sanitizeText(req.query.category, 30).toLowerCase() || 'trending';
    const userQuery = sanitizeText(req.query.q, 80);
    const searchTerm = userQuery || MUSIC_CATEGORY_TERMS[categoryRaw] || MUSIC_CATEGORY_TERMS.trending;
    const cacheKey = `${categoryRaw}:${searchTerm.toLowerCase()}`;
    const cached = musicSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ tracks: cached.tracks, category: categoryRaw, query: userQuery });
      return;
    }
    try {
      const apiUrl = new URL('https://itunes.apple.com/search');
      apiUrl.searchParams.set('term', searchTerm);
      apiUrl.searchParams.set('country', 'IN');
      apiUrl.searchParams.set('media', 'music');
      apiUrl.searchParams.set('entity', 'song');
      apiUrl.searchParams.set('limit', '25');

      const upstream = await fetch(apiUrl.toString(), {
        headers: { Accept: 'application/json' },
      });
      if (!upstream.ok) {
        res.status(502).json({ error: 'Indian music library temporarily unavailable.' });
        return;
      }
      const data = (await upstream.json()) as { results?: Array<Record<string, unknown>> };
      const tracks: MusicTrack[] = (data.results || [])
        .map((item) => {
          const previewUrl = String(item.previewUrl || '').trim();
          const title = sanitizeText(item.trackName, 120);
          const artist = sanitizeText(item.artistName, 120);
          const trackId = String(item.trackId || '').trim();
          if (!previewUrl || !title || !artist || !trackId) return null;
          const art100 = String(item.artworkUrl100 || item.artworkUrl60 || '').trim();
          const artworkUrl = art100 ? art100.replace('100x100bb', '200x200bb') : null;
          return {
            trackId,
            title,
            artist,
            album: sanitizeText(item.collectionName, 120) || undefined,
            artworkUrl,
            previewUrl,
            durationSec: 30,
            category: categoryRaw,
          } as MusicTrack;
        })
        .filter((x): x is MusicTrack => Boolean(x));

      musicSearchCache.set(cacheKey, { tracks, expiresAt: Date.now() + 10 * 60 * 1000 });
      if (musicSearchCache.size > 100) {
        const firstKey = musicSearchCache.keys().next().value;
        if (firstKey) musicSearchCache.delete(firstKey);
      }
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ tracks, category: categoryRaw, query: userQuery });
    } catch {
      res.status(502).json({ error: 'Could not reach music library service. Try again shortly.' });
    }
  });

  // Safe media streaming with HTTP Range support (for MP4 video seeking)
  router.get('/media/:category/:filename', (req, res) => {
    const { category, filename } = req.params;
    const resolved = resolveSafeUploadPath(category, filename);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Media file not found' });
      return;
    }
    const stat = fs.statSync(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.ogg': 'audio/ogg',
      '.m4a': 'audio/mp4',
      '.pdf': 'application/pdf',
      '.txt': 'text/plain; charset=utf-8',
      '.csv': 'text/csv; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.zip': 'application/zip',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.xls': 'application/vnd.ms-excel',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.ppt': 'application/vnd.ms-powerpoint',
      '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    };
    const contentType = mimeMap[ext] || 'application/octet-stream';
    const isDoc = ALLOWED_CHAT_DOC_EXTS.includes(ext);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Cache-Control',
      category === 'chat' ? 'private, max-age=3600' : 'public, max-age=31536000, immutable'
    );
    if (isDoc) {
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(resolved)}"`);
    }
    const range = req.headers.range;
    if (range && contentType.startsWith('video/')) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Number.parseInt(parts[0], 10);
      const end = parts[1] ? Number.parseInt(parts[1], 10) : stat.size - 1;
      if (Number.isNaN(start) || start >= stat.size || end >= stat.size) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', end - start + 1);
      res.setHeader('Content-Type', contentType);
      fs.createReadStream(resolved, { start, end }).pipe(res);
      return;
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', stat.size);
    fs.createReadStream(resolved).pipe(res);
  });

  // Generic authenticated file upload endpoint
  router.post(
    '/uploads/:category',
    requireAuth,
    rateLimit(60_000, 30, 'upload'),
    (req: AuthedRequest, res: Response) => {
      const uploadsEnabled = String(process.env.MU_ENABLE_UPLOADS ?? 'true').toLowerCase() !== 'false';
      if (!uploadsEnabled) {
        res.status(503).json({ error: 'Uploads are temporarily paused by platform administrators.' });
        return;
      }
      const category = String(req.params.category || 'videos');
      if (!ALLOWED_UPLOAD_CATEGORIES.has(category)) {
        res.status(400).json({ error: 'Invalid upload category.' });
        return;
      }
      upload.single('file')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err.message || 'Upload failed.' });
          return;
        }
        if (!req.file) {
          res.status(400).json({ error: 'No file selected.' });
          return;
        }
        // Magic-byte verification blocks renamed/spoofed executables
        if (!verifyUploadedFileSignature(req.file.path, category === 'chat')) {
          try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
          res.status(400).json({ error: 'File content does not match an allowed format.' });
          return;
        }
        // Server-side billing & bandwidth size caps (images: 5 MB, videos: 30 MB default)
        const maxImageBytes = Math.max(1, Number(process.env.MAX_IMAGE_UPLOAD_MB || 5)) * 1024 * 1024;
        const maxVideoBytes = Math.max(1, Number(process.env.MAX_VIDEO_UPLOAD_MB || 30)) * 1024 * 1024;
        const isImg = req.file.mimetype.startsWith('image/');
        const isVid = req.file.mimetype.startsWith('video/');
        if (category !== 'chat' && isImg && req.file.size > maxImageBytes) {
          try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
          res.status(413).json({
            error: `Image exceeds max allowed size of ${Math.round(maxImageBytes / (1024 * 1024))} MB.`,
          });
          return;
        }
        if (category !== 'chat' && isVid && req.file.size > maxVideoBytes) {
          try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
          res.status(413).json({
            error: `Video exceeds max allowed size of ${Math.round(maxVideoBytes / (1024 * 1024))} MB.`,
          });
          return;
        }
        res.status(201).json({
          url: `/api/media/${category}/${req.file.filename}`,
          filename: req.file.filename,
          mimeType: req.file.mimetype,
          size: req.file.size,
        });
      });
    }
  );

  // ---------------- AUTHENTICATION ----------------
  router.post('/auth/register', rateLimit(60_000, 12, 'register'), (req, res) => {
    const db = readDb();
    if (!db.settings.allowRegistrations) {
      res.status(403).json({ error: 'Registrations are currently paused by admin.' });
      return;
    }
    const username = sanitizeText(req.body?.username, 30).toLowerCase().replace(/[^a-z0-9._]/g, '');
    const displayName = sanitizeText(req.body?.displayName, 50);
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const password = String(req.body?.password || '');

    if (username.length < 3) {
      res.status(400).json({ error: 'Username must be at least 3 characters (letters, numbers, dot, underscore).' });
      return;
    }
    if (!displayName) {
      res.status(400).json({ error: 'Display name is required.' });
      return;
    }
    if (!email.includes('@') || !email.includes('.')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }
    if (db.users.some((u) => u.username === username)) {
      res.status(409).json({ error: 'This username is already taken.' });
      return;
    }
    if (db.users.some((u) => u.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const rawDob = sanitizeText(req.body?.dateOfBirth, 20);
    if (!rawDob || calculateAgeYears(rawDob) === null) {
      res.status(400).json({ error: 'Please enter a valid Date of Birth (YYYY-MM-DD). Me&U is strictly 18+.' });
      return;
    }
    if (!isAdult18Plus(rawDob)) {
      res.status(403).json({ error: 'Me&U is strictly for users 18 years and older. Underage accounts are not allowed.' });
      return;
    }

    const verifyToken = generateToken(16);
    const palette = ['#0D9488', '#0284C7', '#C2410C', '#0F766E', '#4338CA'];
    const accentColor = palette[db.users.length % palette.length];
    const newUser = {
      id: generateId('usr'),
      username,
      displayName,
      email,
      passwordHash: hashPassword(password),
      role: 'user' as const,
      bio: sanitizeText(req.body?.bio, 240) || 'Creating and exploring on Me&U.',
      avatarUrl: '',
      accentColor,
      isVerified: false,
      emailVerified: false,
      emailVerifyToken: verifyToken,
      passwordResetToken: null,
      passwordResetExpiresAt: null,
      suspended: false,
      dateOfBirth: rawDob,
      ageVerified18Plus: true,
      frozen: false,
      frozenReason: null,
      frozenContentType: null,
      frozenContentId: null,
      frozenAt: null,
      idVerification: { status: 'none' as const },
      createdAt: new Date().toISOString(),
      followers: [],
      following: ['usr_aarav', 'usr_meera'],
      blockedUsers: [],
      savedVideoIds: [],
      savedReelIds: [],
      watchLaterIds: [],
      watchHistory: [],
      settings: defaultUserSettings(),
      isCreator: true,
      monetizationEnabled: false,
      membershipPriceInr: 99,
      premiumTier: 'free' as const,
    };
    db.users.push(newUser);
    // Also add new user to the featured creators lounge conversation so they can test real chat right away
    const lounge = db.conversations.find((c) => c.id === 'conv_creators');
    if (lounge && !lounge.participantIds.includes(newUser.id)) {
      lounge.participantIds.push(newUser.id);
    }
    // Welcome notification
    db.notifications.unshift({
      id: generateId('ntf'),
      userId: newUser.id,
      actorId: null,
      type: 'system',
      title: 'Welcome to Me&U',
      body: 'Your account is active. Verify your email from Profile Settings anytime.',
      read: false,
      createdAt: new Date().toISOString(),
    });
    writeDb(db);
    const token = createSession(newUser.id, false);
    res.status(201).json({
      token,
      user: toPublicUser(newUser, newUser.id),
      settings: newUser.settings,
      emailVerified: newUser.emailVerified,
      verificationPreviewToken: verifyToken,
    });
  });

  router.post('/auth/login', rateLimit(60_000, 20, 'login'), (req, res) => {
    const identifier = sanitizeText(req.body?.identifier || req.body?.email || req.body?.username, 120).toLowerCase();
    const password = String(req.body?.password || '');
    const lockKey = `${req.ip || 'ip'}:${identifier || 'anon'}`;
    const lockedSec = checkLoginLockout(lockKey);
    if (lockedSec > 0) {
      res.status(429).json({
        error: `Too many failed sign-in attempts. Locked for ${Math.ceil(lockedSec / 60)} min.`,
      });
      return;
    }
    const db = readDb();
    const user = db.users.find((u) => u.email === identifier || u.username === identifier);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      const fail = recordLoginFailure(lockKey);
      res.status(fail.locked ? 429 : 401).json({
        error: fail.locked
          ? 'Account sign-in temporarily locked for 10 minutes due to repeated failures.'
          : `Invalid username/email or password. (${fail.remaining} attempts left)`,
      });
      return;
    }
    if (user.suspended) {
      res.status(403).json({ error: 'This account has been suspended by moderation.' });
      return;
    }
    clearLoginFailures(lockKey);
    const token = createSession(user.id, user.role === 'admin');
    logAudit(user.id, 'auth:login', `Signed in (${user.username})`);
    res.json({
      token,
      user: toPublicUser(user, user.id),
      settings: user.settings,
      emailVerified: user.emailVerified,
      email: user.email,
    });
  });

  router.post('/auth/change-password', requireAuth, rateLimit(60_000, 8, 'change_pw'), (req: AuthedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const db = readDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) return res.status(404).json({ error: 'Account not found.' });
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const strength = isStrongPassword(newPassword);
    if (!strength.ok) {
      res.status(400).json({ error: strength.reason });
      return;
    }
    user.passwordHash = hashPassword(newPassword);
    // Revoke all other sessions except the active one
    db.sessions = db.sessions.filter((s) => s.userId !== user.id || s.token === req.authToken);
    writeDb(db);
    logAudit(user.id, 'auth:password_changed', 'Password rotated and other sessions revoked.');
    res.json({ ok: true, message: 'Password updated and other devices signed out.' });
  });

  router.get('/auth/sessions', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const now = Date.now();
    const active = db.sessions
      .filter((s) => s.userId === req.authUser!.id && s.expiresAt > now)
      .map((s) => ({
        id: s.token.slice(0, 8),
        isCurrent: s.token === req.authToken,
        isAdminSession: s.isAdminSession,
        createdAt: new Date(s.createdAt).toISOString(),
        expiresAt: new Date(s.expiresAt).toISOString(),
      }));
    res.json({ sessions: active });
  });

  router.post('/auth/sessions/revoke-all', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const before = db.sessions.length;
    db.sessions = db.sessions.filter((s) => s.userId !== req.authUser!.id || s.token === req.authToken);
    const revoked = Math.max(0, before - db.sessions.length);
    writeDb(db);
    logAudit(req.authUser!.id, 'auth:sessions_revoked', `Revoked ${revoked} other active session(s).`);
    res.json({ ok: true, revoked });
  });

  router.get('/security/status', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const user = req.authUser!;
    const now = Date.now();
    const activeSessions = db.sessions.filter((s) => s.userId === user.id && s.expiresAt > now).length;
    const recentEvents = db.auditLogs.filter((a) => a.actorId === user.id).slice(0, 6);
    res.json({
      hashing: 'scrypt + 16-byte salt',
      bruteForceProtection: 'Active (5 tries / 10m lock)',
      uploadSignatureVerification: 'Magic-byte inspection active',
      emailVerified: user.emailVerified,
      privateAccount: user.settings.isPrivate,
      parentalPinEnabled: user.settings.parentalControls.pinEnabled,
      blockedUsersCount: user.blockedUsers.length,
      activeSessions,
      recentEvents,
    });
  });

  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    db.sessions = db.sessions.filter((s) => s.token !== req.authToken);
    writeDb(db);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    res.json({
      user: toPublicUser(user, user.id),
      email: user.email,
      emailVerified: user.emailVerified,
      settings: user.settings,
      savedVideoIds: user.savedVideoIds,
      savedReelIds: user.savedReelIds,
      watchLaterIds: user.watchLaterIds,
      blockedUsers: user.blockedUsers,
      isAdminSession: Boolean(req.isAdminSession || user.role === 'admin'),
    });
  });

  router.post('/auth/verify-email', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const code = sanitizeText(req.body?.token, 120);
    if (code && user.emailVerifyToken && code !== user.emailVerifyToken) {
      res.status(400).json({ error: 'Verification code does not match.' });
      return;
    }
    user.emailVerified = true;
    user.emailVerifyToken = null;
    writeDb(db);
    res.json({ emailVerified: true });
  });

  router.post('/auth/forgot-password', rateLimit(60_000, 10, 'forgot'), async (req, res) => {
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const genericMsg = 'If an account matches that email, password reset instructions have been sent.';
    if (!email || !email.includes('@')) {
      res.json({ ok: true, message: genericMsg, emailDelivered: false });
      return;
    }
    const db = readDb();
    const user = db.users.find((u) => u.email === email && u.passwordHash !== null);
    if (!user) {
      res.json({ ok: true, message: genericMsg, emailDelivered: false });
      return;
    }
    const resetToken = generateToken(16);
    user.passwordResetToken = hashPassword(resetToken);
    user.passwordResetExpiresAt = Date.now() + 30 * 60 * 1000;
    writeDb(db);

    let emailDelivered = false;
    const webhookRaw = String(process.env.MU_EMAIL_WEBHOOK_URL || '').trim();
    if (webhookRaw) {
      try {
        const parsed = new URL(webhookRaw);
        const host = parsed.hostname.toLowerCase();
        const isPrivate =
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '::1' ||
          host === '169.254.169.254' ||
          /^10\./.test(host) ||
          /^192\.168\./.test(host) ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(host);
        if (parsed.protocol === 'https:' && !isPrivate) {
          const resp = await fetch(parsed.toString(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: user.email,
              subject: 'Me&U Password Reset Code',
              resetToken,
              expiresMinutes: 30,
            }),
          });
          emailDelivered = resp.ok;
        }
      } catch {
        emailDelivered = false;
      }
    }
    // Never return raw reset tokens in API responses to prevent account takeover.
    res.json({
      ok: true,
      emailDelivered,
      message: emailDelivered
        ? genericMsg
        : `${genericMsg} (Configure MU_EMAIL_WEBHOOK_URL in server secrets to deliver real reset emails.)`,
    });
  });

  router.post('/auth/reset-password', rateLimit(60_000, 10, 'reset'), (req, res) => {
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const token = sanitizeText(req.body?.token, 120);
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    const db = readDb();
    const user = db.users.find(
      (u) =>
        u.email === email &&
        u.passwordResetToken &&
        u.passwordResetExpiresAt &&
        u.passwordResetExpiresAt > Date.now() &&
        verifyPassword(token, u.passwordResetToken)
    );
    if (!user) {
      res.status(400).json({ error: 'Invalid or expired recovery token.' });
      return;
    }
    user.passwordHash = hashPassword(newPassword);
    user.passwordResetToken = null;
    user.passwordResetExpiresAt = null;
    writeDb(db);
    res.json({ ok: true, message: 'Password updated. You can now sign in.' });
  });

  // ---------------- USERS & PROFILES ----------------
  router.get('/users', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const viewerId = req.authUser?.id || null;
    const online = new Set(getOnlineUserIds());
    res.json(
      db.users.map((u) => ({
        ...toPublicUser(u, viewerId),
        isOnline: online.has(u.id),
      }))
    );
  });

  router.get('/users/:username', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.username === req.params.username.toLowerCase());
    if (!user) {
      res.status(404).json({ error: 'Creator profile not found.' });
      return;
    }
    const viewerId = req.authUser?.id || null;
    const videos = db.videos.filter((v) => v.authorId === user.id);
    const reels = db.reels.filter((r) => r.authorId === user.id && (r.status === 'published' || r.authorId === viewerId));
    const posts = db.posts.filter((p) => p.authorId === user.id);
    const highlights = db.highlights.filter((h) => h.authorId === user.id);
    res.json({
      profile: toPublicUser(user, viewerId),
      stats: {
        videos: videos.length,
        reels: reels.length,
        posts: posts.length,
        totalViews: videos.reduce((acc, v) => acc + v.views, 0) + reels.reduce((acc, r) => acc + r.views, 0),
      },
      videos,
      reels,
      posts,
      highlights,
    });
  });

  router.patch('/profile', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (typeof req.body?.displayName === 'string') {
      const next = sanitizeText(req.body.displayName, 50);
      if (next) user.displayName = next;
    }
    if (typeof req.body?.bio === 'string') {
      user.bio = sanitizeText(req.body.bio, 260);
    }
    if (typeof req.body?.avatarUrl === 'string' && isSafeMediaUrl(req.body.avatarUrl)) {
      user.avatarUrl = req.body.avatarUrl;
    }
    if (typeof req.body?.membershipPriceInr === 'number' && req.body.membershipPriceInr >= 29) {
      user.membershipPriceInr = Math.min(9999, Math.round(req.body.membershipPriceInr));
    }
    if (typeof req.body?.monetizationEnabled === 'boolean') {
      user.monetizationEnabled = req.body.monetizationEnabled;
    }
    writeDb(db);
    res.json({ user: toPublicUser(user, user.id) });
  });

  router.patch('/profile/settings', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    user.settings = normalizeUserSettings(user.settings);
    const patch = req.body || {};
    if (patch.theme === 'dark' || patch.theme === 'light') user.settings.theme = patch.theme;
    if (patch.language === 'en' || patch.language === 'hi') user.settings.language = patch.language;
    const boolKeys = [
      'isPrivate',
      'dataSaver',
      'autoplay',
      'notificationsEnabled',
      'hideLikeCounts',
      'hideShareCounts',
      'crosspostToNotes',
      'crosspostToReels',
      'shareStoriesAuto',
      'shareLocationInStories',
      'allowLiveInvites',
      'showActivityInFriendsFeed',
      'archiveStoriesAutomatically',
      'archivePostsAutomatically',
      'allowMediaDownloads',
      'saveOriginalPhotos',
      'autoTranslate',
      'highQualityUploads',
      'quietMode',
      'breakReminders',
      'tvTheaterMode',
      'tabletSplitLayout',
      'adPersonalization',
      'linkHistoryEnabled',
      'crossProfileSync',
    ] as const;
    for (const k of boolKeys) {
      if (typeof patch[k] === 'boolean') {
        user.settings[k] = patch[k];
      }
    }
    if (['everyone', 'followers', 'off'].includes(patch.allowStoryReplies)) {
      user.settings.allowStoryReplies = patch.allowStoryReplies;
    }
    if (['saver', 'standard', 'high'].includes(patch.cellularDataMode)) {
      user.settings.cellularDataMode = patch.cellularDataMode;
    }
    if (patch.notificationPrefs && typeof patch.notificationPrefs === 'object') {
      const np = patch.notificationPrefs;
      const npKeys = ['likes', 'comments', 'follows', 'messages', 'live', 'stories', 'system'] as const;
      for (const nk of npKeys) {
        if (typeof np[nk] === 'boolean') user.settings.notificationPrefs[nk] = np[nk];
      }
    }
    if (patch.accessibility && typeof patch.accessibility === 'object') {
      const ac = patch.accessibility;
      if (typeof ac.captionsAlwaysOn === 'boolean') user.settings.accessibility.captionsAlwaysOn = ac.captionsAlwaysOn;
      if (typeof ac.reducedMotion === 'boolean') user.settings.accessibility.reducedMotion = ac.reducedMotion;
      if (typeof ac.highContrast === 'boolean') user.settings.accessibility.highContrast = ac.highContrast;
      if (['sm', 'md', 'lg'].includes(ac.fontScale)) user.settings.accessibility.fontScale = ac.fontScale;
    }
    writeDb(db);
    res.json({ settings: user.settings });
  });

  // Aggregated real summary for Settings & Activity hub
  router.get('/settings/summary', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    user.settings = normalizeUserSettings(user.settings);
    const uid = user.id;
    const now = Date.now();

    const myVideos = db.videos.filter((v) => v.authorId === uid);
    const myReels = db.reels.filter((r) => r.authorId === uid);
    const likesGivenCount =
      db.videos.filter((v) => v.likes.includes(uid)).length +
      db.reels.filter((r) => r.likes.includes(uid)).length +
      db.posts.filter((p) => p.likes.includes(uid)).length;
    const commentsCount =
      db.videos.reduce((s, v) => s + v.comments.filter((c) => c.authorId === uid).length, 0) +
      db.reels.reduce((s, r) => s + r.comments.filter((c) => c.authorId === uid).length, 0) +
      db.posts.reduce((s, p) => s + p.comments.filter((c) => c.authorId === uid).length, 0);
    const totalViews = myVideos.reduce((s, v) => s + v.views, 0) + myReels.reduce((s, r) => s + r.views, 0);

    const reportsAgainstUser = db.reports.filter(
      (r) => (r.targetType === 'user' && r.targetId === uid) || (r.status === 'open' && myVideos.some((v) => v.id === r.targetId))
    ).length;
    const openReportsSubmitted = db.reports.filter((r) => r.reporterId === uid && r.status === 'open').length;
    const activeMembershipsCount = db.memberships.filter((m) => m.memberId === uid && m.status === 'active').length;
    const activeSessions = db.sessions.filter((s) => s.userId === uid && s.expiresAt > now).length;
    const supportTickets = (db.supportTickets || []).filter((t) => t.userId === uid).slice(0, 20);

    res.json({
      accountType: user.accountType || (user.isCreator ? 'creator' : 'personal'),
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      maskedMobile: user.mobile ? maskMobile(user.mobile) : null,
      mobileVerified: Boolean(user.mobileVerified),
      authProvider: user.authProvider || 'local',
      suspended: Boolean(user.suspended),
      reportsAgainstUser,
      openReportsSubmitted,
      savedVideosCount: user.savedVideoIds.length,
      savedReelsCount: user.savedReelIds.length,
      archivedStoriesCount: db.stories.filter((s) => s.authorId === uid).length,
      highlightsCount: db.highlights.filter((h) => h.authorId === uid).length,
      watchHistoryCount: user.watchHistory.length,
      likesGivenCount,
      commentsCount,
      totalViews,
      uploadsCount: myVideos.length + myReels.length,
      activeSessions,
      closeFriendIds: user.closeFriends || [],
      blockedUserIds: user.blockedUsers || [],
      orders: (user.orders || []).slice(0, 30),
      supportTickets,
      subscriptions: user.settings.subscriptions,
      activeMembershipsCount,
      aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    });
  });

  // Toggle Close Friends list
  router.post('/users/:id/close-friend', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const targetId = req.params.id;
    if (targetId === me.id) return res.status(400).json({ error: 'You cannot add yourself to Close Friends.' });
    if (!db.users.some((u) => u.id === targetId)) return res.status(404).json({ error: 'User not found.' });
    if (!Array.isArray(me.closeFriends)) me.closeFriends = [];
    const exists = me.closeFriends.includes(targetId);
    me.closeFriends = exists ? me.closeFriends.filter((id) => id !== targetId) : [...me.closeFriends, targetId];
    writeDb(db);
    res.json({ isCloseFriend: !exists, closeFriendIds: me.closeFriends });
  });

  // Switch Profile Type (personal / creator / business)
  router.post('/profile/account-type', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const nextType = req.body?.accountType;
    if (!['personal', 'creator', 'business'].includes(nextType)) {
      res.status(400).json({ error: 'Invalid account type.' });
      return;
    }
    me.accountType = nextType;
    me.isCreator = nextType !== 'personal';
    writeDb(db);
    res.json({ accountType: me.accountType, user: toPublicUser(me, me.id) });
  });

  // Toggle M&U One / M&U Plus subscriptions (records order receipt in account history)
  router.post('/subscriptions/toggle', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    me.settings = normalizeUserSettings(me.settings);
    const rawPlan = req.body?.plan;
    if (rawPlan !== 'muOne' && rawPlan !== 'muPlus') {
      res.status(400).json({ error: 'Invalid subscription plan.' });
      return;
    }
    const plan: 'muOne' | 'muPlus' = rawPlan;
    const nextActive = !me.settings.subscriptions[plan];
    me.settings.subscriptions[plan] = nextActive;
    me.settings.subscriptions.updatedAt = new Date().toISOString();
    if (plan === 'muPlus') {
      me.premiumTier = nextActive ? 'plus' : 'free';
    }
    if (nextActive) {
      if (!Array.isArray(me.orders)) me.orders = [];
      me.orders.unshift({
        id: generateId('ord'),
        title: plan === 'muOne' ? 'Me&U One Monthly (Preview State)' : 'Me&U Plus Monthly (Preview State)',
        category: 'subscription',
        amountInr: plan === 'muOne' ? 149 : 299,
        status: 'paid',
        createdAt: new Date().toISOString(),
      });
    }
    writeDb(db);
    logAudit(me.id, 'subscription:toggle', `${plan}=${nextActive}`);
    res.json({
      subscriptions: me.settings.subscriptions,
      orders: me.orders || [],
      user: toPublicUser(me, me.id),
    });
  });

  // Remove a connected app/website permission
  router.post('/profile/connected-apps/:id/remove', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    me.settings = normalizeUserSettings(me.settings);
    me.settings.connectedApps = me.settings.connectedApps.filter((a) => a.id !== req.params.id);
    writeDb(db);
    res.json({ connectedApps: me.settings.connectedApps });
  });

  // Support, Bug Reports & Customer Complaints
  router.get('/support/tickets', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const list = (db.supportTickets || []).filter((t) => t.userId === req.authUser!.id);
    res.json({ tickets: list });
  });

  router.post('/support/tickets', requireAuth, rateLimit(60_000, 10, 'support_ticket'), (req: AuthedRequest, res) => {
    const subject = sanitizeText(req.body?.subject, 120);
    const message = sanitizeText(req.body?.message, 1500);
    const rawCat = String(req.body?.category || 'support');
    const category: 'support' | 'bug' | 'complaint' =
      rawCat === 'bug' || rawCat === 'complaint' ? rawCat : 'support';
    const rawSev = String(req.body?.severity || 'medium');
    const severity: 'low' | 'medium' | 'high' =
      rawSev === 'low' || rawSev === 'high' ? rawSev : 'medium';
    if (!subject || !message) {
      res.status(400).json({ error: 'Subject and message are required.' });
      return;
    }
    const db = readDb();
    if (!Array.isArray(db.supportTickets)) db.supportTickets = [];
    const ticket = {
      id: generateId('tkt'),
      userId: req.authUser!.id,
      category,
      severity,
      subject,
      message,
      adminReply: null,
      status: 'open' as const,
      createdAt: new Date().toISOString(),
    };
    db.supportTickets.unshift(ticket);
    if (category === 'bug' || category === 'complaint') {
      const alert = recordAdminAlert(db, {
        severity: severity === 'high' ? 'critical' : 'high',
        type: category,
        userId: req.authUser!.id,
        username: req.authUser!.username,
        displayName: req.authUser!.displayName,
        contentPreview: subject,
        reason: `${category === 'bug' ? 'Bug report' : 'Customer complaint'}: ${message.slice(0, 120)}`,
      });
      broadcastToAdmins({ type: 'admin:alert', alert });
    }
    writeDb(db);
    res.status(201).json({ ticket });
  });

  // Inbuilt Follower / Creator ID Verification Request (stores last 4 digits only for privacy)
  router.get('/verification/me', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    res.json({
      isVerified: me.isVerified,
      ageVerified18Plus: Boolean(me.ageVerified18Plus),
      idVerification: me.idVerification || { status: 'none' },
    });
  });

  router.post('/verification/request', requireAuth, rateLimit(60_000, 6, 'id_verify'), (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const fullName = sanitizeText(req.body?.fullName, 100);
    const rawDocType = String(req.body?.docType || 'aadhaar');
    const allowedDocTypes = ['aadhaar', 'pan', 'passport', 'voter_id', 'driving_license'] as const;
    const docType = allowedDocTypes.includes(rawDocType as (typeof allowedDocTypes)[number])
      ? (rawDocType as (typeof allowedDocTypes)[number])
      : 'aadhaar';
    const rawLast4 = String(req.body?.last4 || '').replace(/\s+/g, '').slice(-4).toUpperCase();
    const documentUrl = isSafeMediaUrl(req.body?.documentUrl) ? req.body.documentUrl : null;
    if (!fullName || rawLast4.length < 4) {
      res.status(400).json({ error: 'Full legal name and last 4 characters of your ID are required.' });
      return;
    }
    me.idVerification = {
      status: 'pending',
      docType,
      fullName,
      last4: rawLast4,
      documentUrl,
      note: sanitizeText(req.body?.note, 240),
      submittedAt: new Date().toISOString(),
      reviewedAt: null,
    };
    const alert = recordAdminAlert(db, {
      severity: 'high',
      type: 'id_verification',
      userId: me.id,
      username: me.username,
      displayName: me.displayName,
      reason: `ID verification submitted (${docType.toUpperCase()} ••••${rawLast4})`,
    });
    writeDb(db);
    broadcastToAdmins({ type: 'admin:alert', alert });
    res.status(201).json({ ok: true, idVerification: me.idVerification });
  });

  // Downloadable Personal Data Export (Privacy Center)
  router.get('/profile/export', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const payload = {
      exportedAt: new Date().toISOString(),
      platform: 'Me&U',
      account: {
        id: me.id,
        username: me.username,
        displayName: me.displayName,
        email: me.email,
        emailVerified: me.emailVerified,
        maskedMobile: me.mobile ? maskMobile(me.mobile) : null,
        bio: me.bio,
        accountType: me.accountType || 'creator',
        createdAt: me.createdAt,
      },
      settings: normalizeUserSettings(me.settings),
      followersCount: me.followers.length,
      followingCount: me.following.length,
      closeFriendsCount: (me.closeFriends || []).length,
      blockedUsersCount: me.blockedUsers.length,
      videos: db.videos.filter((v) => v.authorId === me.id),
      reels: db.reels.filter((r) => r.authorId === me.id),
      stories: db.stories.filter((s) => s.authorId === me.id),
      posts: db.posts.filter((p) => p.authorId === me.id),
      orders: me.orders || [],
      supportTickets: (db.supportTickets || []).filter((t) => t.userId === me.id),
      watchHistory: me.watchHistory,
    };
    res.setHeader('Content-Disposition', `attachment; filename="mu-data-export-${me.username}.json"`);
    res.json(payload);
  });

  // Server-side Me&U AI & AI Support Assistant (powered by Gemini Interactions API)
  router.post('/ai/assist', attachOptionalAuth, rateLimit(60_000, 20, 'ai_assist'), async (req: AuthedRequest, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'Me&U AI is not configured yet. Please add GEMINI_API_KEY in AI Studio Settings > Secrets.',
      });
      return;
    }
    const prompt = sanitizeText(req.body?.prompt, 1200);
    const mode = req.body?.mode === 'support' ? 'support' : 'assistant';
    if (!prompt) {
      res.status(400).json({ error: 'Please type a question or message.' });
      return;
    }
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const systemInstruction =
        mode === 'support'
          ? 'You are Me&U AI Support Assistant for the Me&U social media app. Help users concisely with account privacy, Close Friends, blocked users, notifications, creator tools, subscriptions, data export, and reporting issues. Answer in the same language the user writes in (English or Hindi/Hinglish). Never ask for passwords, OTPs, or API keys.'
          : 'You are Me&U AI, a friendly creative assistant inside the Me&U social media platform. Give concise, helpful answers for reel captions, video ideas, hashtags, titles, and everyday questions. Answer in the same language the user uses (English or Hindi/Hinglish).';
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: systemInstruction,
        store: false,
      });
      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({ error: 'AI returned an empty response. Please try again.' });
        return;
      }
      res.json({ reply, mode });
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Unable to reach Me&U AI right now.';
      const bodyStr = String((err as { body?: unknown })?.body || '');
      if (raw.includes('API_KEY_INVALID') || bodyStr.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || bodyStr.includes('PERMISSION_DENIED')) {
        res.status(503).json({
          error: 'Please check or select a valid Gemini API key in AI Studio Settings > Secrets to use Me&U AI.',
        });
        return;
      }
      res.status(502).json({ error: raw });
    }
  });

  router.post('/users/:id/follow', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    const target = db.users.find((u) => u.id === req.params.id);
    if (!me || !target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (me.id === target.id) {
      res.status(400).json({ error: 'You cannot follow yourself.' });
      return;
    }
    const already = target.followers.includes(me.id);
    if (already) {
      target.followers = target.followers.filter((id) => id !== me.id);
      me.following = me.following.filter((id) => id !== target.id);
    } else {
      target.followers.push(me.id);
      if (!me.following.includes(target.id)) me.following.push(target.id);
      pushNotification(target.id, me.id, 'follow', 'New follower', `${me.displayName} started following you.`, 'user', me.id);
    }
    writeDb(db);
    res.json({ isFollowing: !already, followersCount: target.followers.length });
  });

  router.get('/users/:id/followers', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const viewerId = req.authUser?.id || null;
    const list = (target.followers || [])
      .map((id) => userMap.get(id))
      .filter((u): u is UserRecord => Boolean(u))
      .map((u) => toPublicUser(u, viewerId));
    res.json(list);
  });

  router.get('/users/:id/following', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const viewerId = req.authUser?.id || null;
    const list = (target.following || [])
      .map((id) => userMap.get(id))
      .filter((u): u is UserRecord => Boolean(u))
      .map((u) => toPublicUser(u, viewerId));
    res.json(list);
  });

  router.delete('/users/:id/followers/:followerId', requireAuth, (req: AuthedRequest, res) => {
    if (req.params.id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Not allowed to remove followers from this account.' });
      return;
    }
    const db = readDb();
    const target = db.users.find((u) => u.id === req.params.id);
    const follower = db.users.find((u) => u.id === req.params.followerId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    target.followers = (target.followers || []).filter((id) => id !== req.params.followerId);
    if (follower) {
      follower.following = (follower.following || []).filter((id) => id !== target.id);
    }
    writeDb(db);
    res.json({ ok: true, followersCount: target.followers.length });
  });

  router.post('/users/:id/block', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const targetId = String(req.params.id || '');
    if (targetId === me.id) {
      return res.status(400).json({ error: 'You cannot block your own account.' });
    }
    const target = db.users.find((u) => u.id === targetId);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const isBlocked = me.blockedUsers.includes(targetId);
    if (isBlocked) {
      me.blockedUsers = me.blockedUsers.filter((id) => id !== targetId);
    } else {
      me.blockedUsers = [...me.blockedUsers, targetId];
      // Blocking removes follow relationships both ways
      me.followers = me.followers.filter((id) => id !== targetId);
      me.following = me.following.filter((id) => id !== targetId);
      target.followers = target.followers.filter((id) => id !== me.id);
      target.following = target.following.filter((id) => id !== me.id);
    }
    writeDb(db);
    res.json({ blocked: !isBlocked, blockedUsers: me.blockedUsers });
  });

  router.delete('/account', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userId = req.authUser!.id;
    db.users = db.users.filter((u) => u.id !== userId);
    db.sessions = db.sessions.filter((s) => s.userId !== userId);
    db.videos = db.videos.filter((v) => v.authorId !== userId);
    db.reels = db.reels.filter((r) => r.authorId !== userId);
    db.stories = db.stories.filter((s) => s.authorId !== userId);
    db.posts = db.posts.filter((p) => p.authorId !== userId);
    if (Array.isArray(db.supportTickets)) {
      db.supportTickets = db.supportTickets.filter((t) => t.userId !== userId);
    }
    writeDb(db);
    res.json({ ok: true, message: 'Account and owned content deleted.' });
  });

  // ---------------- VIDEOS (LONG VIDEO FEATURES) ----------------
  router.get('/videos', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const viewer = req.authUser;
    const category = sanitizeText(req.query.category, 40);
    const feed = sanitizeText(req.query.feed, 20);
    let list = db.videos.filter((v) => {
      const isOwnerOrAdmin = Boolean(viewer && (viewer.id === v.authorId || viewer.role === 'admin'));
      if (v.moderationStatus === 'blocked' && !isOwnerOrAdmin) return false;
      if (v.status === 'draft' && !isOwnerOrAdmin) return false;
      if ((v.visibility === 'private' || v.visibility === 'unlisted' || v.visibility === 'scheduled') && !isOwnerOrAdmin) {
        return false;
      }
      return true;
    });
    if (viewer && viewer.blockedUsers.length > 0) {
      list = list.filter((v) => !viewer.blockedUsers.includes(v.authorId));
    }
    if (category && category !== 'All') {
      list = list.filter((v) => v.category.toLowerCase() === category.toLowerCase());
    }
    if (feed === 'following' && viewer) {
      list = list.filter((v) => viewer.following.includes(v.authorId) || v.authorId === viewer.id);
    }
    if (feed === 'trending') {
      list.sort((a, b) => b.views - a.views);
    } else {
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    const totalCount = list.length;
    const rawLimit = Number.parseInt(String(req.query.limit || ''), 10);
    const rawOffset = Math.max(0, Number.parseInt(String(req.query.offset || '0'), 10) || 0);
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      const clamped = Math.min(50, rawLimit);
      list = list.slice(rawOffset, rawOffset + clamped);
      res.setHeader('X-Total-Count', String(totalCount));
      res.setHeader('X-Has-More', String(rawOffset + clamped < totalCount));
    }
    res.json(
      list.map((v) => {
        const author = userMap.get(v.authorId);
        return {
          ...v,
          author: author ? toPublicUser(author, viewer?.id || null) : null,
          comments: serializeComments(v.comments, userMap, viewer, v.authorId),
          isLiked: viewer ? v.likes.includes(viewer.id) : false,
          isSaved: viewer ? viewer.savedVideoIds.includes(v.id) : false,
          isWatchLater: viewer ? viewer.watchLaterIds.includes(v.id) : false,
        };
      })
    );
  });

  router.post('/videos', requireAuth, rateLimit(60_000, 15, 'create_video'), async (req: AuthedRequest, res) => {
    const title = sanitizeText(req.body?.title, 120);
    if (!title) {
      res.status(400).json({ error: 'Video title is required.' });
      return;
    }
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    if (me.frozen) {
      res.status(403).json({
        error: 'Your account is temporarily frozen due to flagged content. Delete the flagged upload to restore access.',
      });
      return;
    }
    const description = sanitizeText(req.body?.description, 5000);
    const mediaUrl = isSafeMediaUrl(req.body?.mediaUrl) ? req.body.mediaUrl : null;
    const thumbnailUrl = isSafeMediaUrl(req.body?.thumbnailUrl)
      ? req.body.thumbnailUrl
      : '/src/assets/images/hero_neon_tokyo_1798618021250.jpg';
    const rawTags: string[] = Array.isArray(req.body?.tags)
      ? req.body.tags.map((t: unknown) => sanitizeText(t, 40)).filter(Boolean)
      : typeof req.body?.tags === 'string'
        ? req.body.tags
            .split(/[,\n]+/)
            .map((t: string) => sanitizeText(t.replace(/^#/, ''), 40))
            .filter(Boolean)
        : [];
    const tags: string[] = Array.from(new Set(rawTags)).slice(0, 20);
    const allowedVis = ['public', 'unlisted', 'private', 'scheduled'] as const;
    const visibility = allowedVis.includes(req.body?.visibility) ? req.body.visibility : 'public';
    const scheduledAt =
      visibility === 'scheduled' && typeof req.body?.scheduledAt === 'string' && req.body.scheduledAt.trim()
        ? req.body.scheduledAt.trim().slice(0, 40)
        : null;
    const allowedComments = ['all', 'review', 'off'] as const;
    const commentsMode = allowedComments.includes(req.body?.commentsMode) ? req.body.commentsMode : 'all';
    const license = req.body?.license === 'creative_commons' ? ('creative_commons' as const) : ('standard' as const);
    const status = req.body?.status === 'draft' ? ('draft' as const) : ('published' as const);
    const playlistId = sanitizeText(req.body?.playlistId, 60) || null;
    const captionCue = sanitizeText(req.body?.subtitleText, 240);
    const videoLang = sanitizeText(req.body?.language, 24) || 'Hindi';
    const subtitles = captionCue
      ? [{ lang: videoLang.toLowerCase().slice(0, 8), label: videoLang, cues: [{ timeSec: 0, text: captionCue }] }]
      : [];

    const decision = await screenContentForAdultSafety({
      title,
      description,
      hashtags: tags,
      filename: mediaUrl || '',
    });
    const video = {
      id: generateId('vid'),
      authorId: me.id,
      title,
      description,
      category: sanitizeText(req.body?.category, 40) || 'Filmmaking',
      thumbnailUrl,
      mediaUrl,
      durationSec: Number.isFinite(Number(req.body?.durationSec)) ? Math.max(1, Math.round(Number(req.body.durationSec))) : 60,
      qualities: mediaUrl ? ['1080p', '720p', '480p'] : ['1080p', '720p'],
      subtitles,
      views: 0,
      likes: [],
      comments: [],
      copyrightStatus: 'clear' as const,
      monetized: typeof req.body?.monetized === 'boolean' ? req.body.monetized : Boolean(me.monetizationEnabled),
      tags,
      visibility,
      scheduledAt,
      madeForKids: Boolean(req.body?.madeForKids),
      ageRestricted: Boolean(req.body?.ageRestricted),
      language: videoLang,
      commentsMode,
      allowEmbedding: req.body?.allowEmbedding !== false,
      allowDownloads: req.body?.allowDownloads !== false,
      allowRemix: req.body?.allowRemix !== false,
      location: sanitizeText(req.body?.location, 80) || null,
      paidPromotion: Boolean(req.body?.paidPromotion),
      license,
      playlistId,
      status,
      isAdultFlagged: decision.isAdultFlagged,
      moderationStatus: decision.moderationStatus,
      moderationReason: decision.isAdultFlagged ? decision.reason : null,
      moderationEngine: decision.engine,
      flaggedAt: decision.isAdultFlagged ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
    };
    db.videos.unshift(video);
    if (playlistId) {
      const pl = db.playlists.find((p) => p.id === playlistId && p.ownerId === me.id);
      if (pl && !pl.videoIds.includes(video.id)) {
        pl.videoIds.unshift(video.id);
      }
    }
    const alert = applyAdultModerationFlag(db, me, 'video', video.id, title, decision);
    writeDb(db);
    if (alert) {
      pushNotification(
        me.id,
        null,
        'system',
        'Account temporarily frozen',
        `Your video "${title}" was flagged for adult/safety review. Delete it to automatically unfreeze your account.`,
        'video',
        video.id
      );
      logAudit('safety_ai', 'content:flagged:video', `${me.username} frozen after uploading "${title}" (${decision.engine})`);
      broadcastToAdmins({ type: 'admin:alert', alert });
    }
    res.status(201).json({
      ...video,
      author: toPublicUser(me, me.id),
      isLiked: false,
      isSaved: false,
      isWatchLater: false,
      moderationAlert: alert ? decision.reason : null,
      accountFrozen: Boolean(me.frozen),
    });
  });

  router.patch('/videos/:id', requireAuth, async (req: AuthedRequest, res) => {
    const db = readDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    if (video.authorId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not allowed to edit this video.' });
    }
    if (typeof req.body?.title === 'string') {
      const nextTitle = sanitizeText(req.body.title, 100);
      if (!nextTitle) return res.status(400).json({ error: 'Video title cannot be empty.' });
      video.title = nextTitle;
    }
    if (typeof req.body?.description === 'string') {
      video.description = sanitizeText(req.body.description, 5000);
    }
    if (typeof req.body?.category === 'string') {
      video.category = sanitizeText(req.body.category, 40) || video.category;
    }
    if (isSafeMediaUrl(req.body?.thumbnailUrl)) {
      video.thumbnailUrl = req.body.thumbnailUrl;
    }
    if (Array.isArray(req.body?.tags) || typeof req.body?.tags === 'string') {
      const rawTags: string[] = Array.isArray(req.body?.tags)
        ? req.body.tags.map((t: unknown) => sanitizeText(t, 40)).filter(Boolean)
        : req.body.tags
            .split(/[,\n]+/)
            .map((t: string) => sanitizeText(t.replace(/^#/, ''), 40))
            .filter(Boolean);
      video.tags = Array.from(new Set(rawTags)).slice(0, 20);
    }
    const allowedVis = ['public', 'unlisted', 'private', 'scheduled'] as const;
    if (allowedVis.includes(req.body?.visibility)) {
      video.visibility = req.body.visibility;
      video.scheduledAt =
        req.body.visibility === 'scheduled' && typeof req.body?.scheduledAt === 'string' && req.body.scheduledAt.trim()
          ? req.body.scheduledAt.trim().slice(0, 40)
          : null;
    }
    const allowedComments = ['all', 'review', 'off'] as const;
    if (allowedComments.includes(req.body?.commentsMode)) video.commentsMode = req.body.commentsMode;
    if (req.body?.license === 'creative_commons' || req.body?.license === 'standard') video.license = req.body.license;
    if (typeof req.body?.language === 'string') video.language = sanitizeText(req.body.language, 24) || video.language;
    if (typeof req.body?.location === 'string') video.location = sanitizeText(req.body.location, 80) || null;
    if (typeof req.body?.madeForKids === 'boolean') video.madeForKids = req.body.madeForKids;
    if (typeof req.body?.ageRestricted === 'boolean') video.ageRestricted = req.body.ageRestricted;
    if (typeof req.body?.allowEmbedding === 'boolean') video.allowEmbedding = req.body.allowEmbedding;
    if (typeof req.body?.allowDownloads === 'boolean') video.allowDownloads = req.body.allowDownloads;
    if (typeof req.body?.allowRemix === 'boolean') video.allowRemix = req.body.allowRemix;
    if (typeof req.body?.paidPromotion === 'boolean') video.paidPromotion = req.body.paidPromotion;
    if (typeof req.body?.monetized === 'boolean') video.monetized = req.body.monetized;
    if (req.body?.status === 'draft' || req.body?.status === 'published') video.status = req.body.status;

    const decision = await screenContentForAdultSafety({
      title: video.title,
      description: video.description,
      hashtags: video.tags || [],
      filename: video.mediaUrl || '',
    });
    video.isAdultFlagged = decision.isAdultFlagged;
    video.moderationStatus = decision.moderationStatus;
    video.moderationReason = decision.isAdultFlagged ? decision.reason : null;
    video.moderationEngine = decision.engine;
    if (decision.isAdultFlagged) video.flaggedAt = new Date().toISOString();

    const owner = db.users.find((u) => u.id === video.authorId);
    const alert = owner ? applyAdultModerationFlag(db, owner, 'video', video.id, video.title, decision) : null;
    writeDb(db);
    if (alert) broadcastToAdmins({ type: 'admin:alert', alert });
    const me = db.users.find((u) => u.id === req.authUser!.id);
    res.json({
      ...video,
      author: owner ? toPublicUser(owner, req.authUser!.id) : null,
      isLiked: video.likes.includes(req.authUser!.id),
      isSaved: me ? me.savedVideoIds.includes(video.id) : false,
      isWatchLater: me ? me.watchLaterIds.includes(video.id) : false,
    });
  });

  router.delete('/videos/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    if (video.authorId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not allowed to delete this video.' });
    }
    db.videos = db.videos.filter((v) => v.id !== video.id);
    const mediaDeleted = deleteStoredMediaFile(video.mediaUrl);
    const unfrozen = tryAutoUnfreezeUser(db, video.authorId);
    writeDb(db);
    if (unfrozen) {
      pushNotification(
        video.authorId,
        null,
        'system',
        'Account unfrozen',
        'Flagged content has been removed and your Me&U account access is restored.'
      );
    }
    res.json({ ok: true, unfrozen, mediaDeleted });
  });

  router.post('/videos/:id/view', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    video.views += 1;
    if (req.authUser) {
      const me = db.users.find((u) => u.id === req.authUser!.id);
      if (me) {
        me.watchHistory = [
          { videoId: video.id, watchedAt: new Date().toISOString(), progressSec: Number(req.body?.progressSec) || 0 },
          ...me.watchHistory.filter((h) => h.videoId !== video.id),
        ].slice(0, 100);
      }
    }
    writeDb(db);
    res.json({ views: video.views });
  });

  router.post('/videos/:id/like', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    const uid = req.authUser!.id;
    const liked = video.likes.includes(uid);
    video.likes = liked ? video.likes.filter((id) => id !== uid) : [...video.likes, uid];
    writeDb(db);
    if (!liked) {
      pushNotification(video.authorId, uid, 'like', 'Video liked', `${req.authUser!.displayName} liked "${video.title}"`, 'video', video.id);
    }
    res.json({ isLiked: !liked, likesCount: video.likes.length });
  });

  router.post('/videos/:id/save', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const id = req.params.id;
    const saved = me.savedVideoIds.includes(id);
    me.savedVideoIds = saved ? me.savedVideoIds.filter((x) => x !== id) : [id, ...me.savedVideoIds];
    writeDb(db);
    res.json({ isSaved: !saved });
  });

  router.post('/watch-later/:videoId', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const vid = req.params.videoId;
    const exists = me.watchLaterIds.includes(vid);
    me.watchLaterIds = exists ? me.watchLaterIds.filter((x) => x !== vid) : [vid, ...me.watchLaterIds];
    writeDb(db);
    res.json({ isWatchLater: !exists });
  });

  router.get('/library', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const byId = new Map(db.videos.map((v) => [v.id, v]));
    const reelById = new Map(db.reels.map((r) => [r.id, r]));
    res.json({
      watchHistory: me.watchHistory.map((h) => ({ ...h, video: byId.get(h.videoId) || null })).filter((x) => x.video),
      watchLater: me.watchLaterIds.map((id) => byId.get(id)).filter(Boolean),
      savedVideos: me.savedVideoIds.map((id) => byId.get(id)).filter(Boolean),
      savedReels: me.savedReelIds.map((id) => reelById.get(id)).filter(Boolean),
      playlists: db.playlists.filter((p) => p.ownerId === me.id || !p.isPrivate),
      clips: db.clips.filter((c) => c.authorId === me.id),
    });
  });

  router.delete('/history', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (me) {
      me.watchHistory = [];
      writeDb(db);
    }
    res.json({ ok: true });
  });

  router.post('/playlists', requireAuth, (req: AuthedRequest, res) => {
    const title = sanitizeText(req.body?.title, 80);
    if (!title) return res.status(400).json({ error: 'Playlist title required.' });
    const db = readDb();
    const playlist = {
      id: generateId('pl'),
      ownerId: req.authUser!.id,
      title,
      description: sanitizeText(req.body?.description, 240),
      isPrivate: Boolean(req.body?.isPrivate),
      videoIds: Array.isArray(req.body?.videoIds) ? req.body.videoIds.filter((x: unknown) => typeof x === 'string') : [],
      createdAt: new Date().toISOString(),
    };
    db.playlists.unshift(playlist);
    writeDb(db);
    res.status(201).json(playlist);
  });

  router.post('/playlists/:id/items', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const pl = db.playlists.find((p) => p.id === req.params.id && p.ownerId === req.authUser!.id);
    if (!pl) return res.status(404).json({ error: 'Playlist not found.' });
    const videoId = sanitizeText(req.body?.videoId, 80);
    if (videoId && !pl.videoIds.includes(videoId)) pl.videoIds.push(videoId);
    writeDb(db);
    res.json(pl);
  });

  router.delete('/playlists/:id/items/:videoId', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const pl = db.playlists.find((p) => p.id === req.params.id && p.ownerId === req.authUser!.id);
    if (!pl) return res.status(404).json({ error: 'Playlist not found.' });
    pl.videoIds = pl.videoIds.filter((id) => id !== req.params.videoId);
    writeDb(db);
    res.json(pl);
  });

  router.delete('/playlists/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const pl = db.playlists.find((p) => p.id === req.params.id);
    if (!pl) return res.status(404).json({ error: 'Playlist not found.' });
    if (pl.ownerId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not allowed to delete this playlist.' });
    }
    db.playlists = db.playlists.filter((p) => p.id !== pl.id);
    writeDb(db);
    res.json({ ok: true });
  });

  router.post('/clips', requireAuth, (req: AuthedRequest, res) => {
    const videoId = sanitizeText(req.body?.videoId, 80);
    const title = sanitizeText(req.body?.title, 100);
    if (!videoId || !title) return res.status(400).json({ error: 'Clip title and video are required.' });
    const db = readDb();
    const clip = {
      id: generateId('clp'),
      videoId,
      authorId: req.authUser!.id,
      title,
      startSec: Math.max(0, Math.round(Number(req.body?.startSec) || 0)),
      endSec: Math.max(5, Math.round(Number(req.body?.endSec) || 30)),
      createdAt: new Date().toISOString(),
    };
    db.clips.unshift(clip);
    writeDb(db);
    res.status(201).json(clip);
  });

  router.post('/videos/:id/comments', requireAuth, (req: AuthedRequest, res) => {
    const text = sanitizeText(req.body?.text, 600);
    if (!text) return res.status(400).json({ error: 'Comment cannot be empty.' });
    const db = readDb();
    if (req.authUser!.frozen) {
      return res.status(403).json({ error: 'Your account is temporarily frozen. Remove your flagged content to restore commenting.' });
    }
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    const owner = db.users.find((u) => u.id === video.authorId);
    if (isBlockedBetween(owner, req.authUser)) {
      return res.status(403).json({ error: 'You cannot comment on this video.' });
    }
    const comment: CommentRecord = {
      id: generateId('cmt'),
      authorId: req.authUser!.id,
      text,
      parentId: req.body?.parentId ? sanitizeText(req.body.parentId, 80) : null,
      likes: [],
      hidden: false,
      createdAt: new Date().toISOString(),
    };
    video.comments.push(comment);
    writeDb(db);
    pushNotification(video.authorId, req.authUser!.id, 'comment', 'New comment', `${req.authUser!.displayName}: ${text.slice(0, 60)}`, 'video', video.id);
    res.status(201).json({
      ...comment,
      author: toPublicUser(req.authUser!, req.authUser!.id),
    });
  });

  router.patch('/videos/:id/comments/:commentId/hide', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    const isOwner = video.authorId === req.authUser!.id;
    if (!isOwner && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Only the creator can hide or unhide comments.' });
    }
    const comment = video.comments.find((c) => c.id === req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    comment.hidden = typeof req.body?.hidden === 'boolean' ? req.body.hidden : !comment.hidden;
    writeDb(db);
    res.json({ ok: true, id: comment.id, hidden: Boolean(comment.hidden) });
  });

  router.delete('/videos/:id/comments/:commentId', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    const comment = video.comments.find((c) => c.id === req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    const allowed =
      video.authorId === req.authUser!.id ||
      comment.authorId === req.authUser!.id ||
      req.authUser!.role === 'admin';
    if (!allowed) return res.status(403).json({ error: 'Not allowed to delete this comment.' });
    video.comments = video.comments.filter((c) => c.id !== comment.id);
    writeDb(db);
    res.json({ ok: true, id: comment.id });
  });

  // ---------------- REELS (SHORT VIDEO FEATURES) ----------------
  router.get('/reels', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const viewer = req.authUser;
    const includeDrafts = req.query.drafts === 'true' && viewer;
    let list = db.reels.filter((r) => {
      const isOwnerOrAdmin = Boolean(viewer && (viewer.id === r.authorId || viewer.role === 'admin'));
      if (r.moderationStatus === 'blocked' && !isOwnerOrAdmin) return false;
      if (r.status === 'draft') {
        return Boolean(includeDrafts && isOwnerOrAdmin);
      }
      if (!isOwnerOrAdmin) {
        if (r.privacy === 'only_me') return false;
        if (r.privacy === 'followers' && (!viewer || !viewer.following.includes(r.authorId))) return false;
        if (r.privacy === 'close_friends') {
          const author = userMap.get(r.authorId);
          if (!viewer || !author?.closeFriends?.includes(viewer.id)) return false;
        }
      }
      return true;
    });
    if (viewer && viewer.blockedUsers.length > 0) {
      list = list.filter((r) => !viewer.blockedUsers.includes(r.authorId));
    }
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const totalCount = list.length;
    const rawLimit = Number.parseInt(String(req.query.limit || ''), 10);
    const rawOffset = Math.max(0, Number.parseInt(String(req.query.offset || '0'), 10) || 0);
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      const clamped = Math.min(50, rawLimit);
      list = list.slice(rawOffset, rawOffset + clamped);
      res.setHeader('X-Total-Count', String(totalCount));
      res.setHeader('X-Has-More', String(rawOffset + clamped < totalCount));
    }
    res.json(
      list.map((r) => {
        const author = userMap.get(r.authorId);
        return {
          ...r,
          reposts: r.reposts || [],
          shares: r.shares || 0,
          author: author ? toPublicUser(author, viewer?.id || null) : null,
          comments: serializeComments(r.comments, userMap, viewer, r.authorId),
          isLiked: viewer ? r.likes.includes(viewer.id) : false,
          isSaved: viewer ? viewer.savedReelIds.includes(r.id) : false,
          isReposted: viewer ? (r.reposts || []).includes(viewer.id) : false,
        };
      })
    );
  });

  router.post('/reels', requireAuth, async (req: AuthedRequest, res) => {
    const caption = sanitizeText(req.body?.caption, 500);
    if (!caption) return res.status(400).json({ error: 'Caption is required for a reel.' });
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    if (me.frozen) {
      return res.status(403).json({
        error: 'Your account is temporarily frozen due to flagged content. Delete the flagged upload to restore access.',
      });
    }
    const rawTags: string = typeof req.body?.hashtags === 'string' ? req.body.hashtags : '';
    const hashtags = rawTags
      .split(/[\s,]+/)
      .map((t: string) => (t.startsWith('#') ? t : t ? `#${t}` : ''))
      .filter(Boolean)
      .slice(0, 12);
    const mediaUrl = isSafeMediaUrl(req.body?.mediaUrl) ? req.body.mediaUrl : null;
    const decision = await screenContentForAdultSafety({
      caption,
      hashtags,
      filename: mediaUrl || '',
    });
    const allowedReelPrivacy = ['everyone', 'followers', 'close_friends', 'only_me'] as const;
    const privacy = allowedReelPrivacy.includes(req.body?.privacy) ? req.body.privacy : 'everyone';
    const rawTagged: string[] = typeof req.body?.taggedUsers === 'string'
      ? req.body.taggedUsers.split(/[,\s]+/).map((s: string) => sanitizeText(s.replace(/^@/, ''), 32)).filter(Boolean)
      : Array.isArray(req.body?.taggedUsers)
        ? req.body.taggedUsers.map((s: unknown) => sanitizeText(s, 32)).filter(Boolean)
        : [];
    const allowedFilters = ['original', 'vibrant', 'cinema', 'bw', 'warm', 'cool', 'vintage'];
    const filterPreset = allowedFilters.includes(req.body?.filterPreset) ? req.body.filterPreset : 'original';
    const speedRaw = Number(req.body?.playbackSpeed);
    const playbackSpeed = [0.5, 0.75, 1, 1.25, 1.5, 2].includes(speedRaw) ? speedRaw : 1;
    const volRaw = Number(req.body?.originalAudioVolume);
    const originalAudioVolume = Number.isFinite(volRaw) ? Math.max(0, Math.min(100, Math.round(volRaw))) : 100;

    const musicTrack = sanitizeMusicTrack(req.body?.musicTrack);
    const reel = {
      id: generateId('reel'),
      authorId: me.id,
      caption,
      hashtags,
      audioTitle:
        sanitizeText(req.body?.audioTitle, 80) ||
        (musicTrack ? `${musicTrack.title} — ${musicTrack.artist}`.slice(0, 80) : `Original Audio — ${me.displayName}`),
      musicTrack,
      coverUrl: isSafeMediaUrl(req.body?.coverUrl)
        ? req.body.coverUrl
        : '/src/assets/images/reel_street_dance_1798618022380.jpg',
      mediaUrl,
      trimStartSec: Math.max(0, Number(req.body?.trimStartSec) || 0),
      trimEndSec: Math.max(3, Number(req.body?.trimEndSec) || 30),
      status: req.body?.status === 'draft' ? ('draft' as const) : ('published' as const),
      privacy,
      allowComments: req.body?.allowComments !== false,
      allowDuet: req.body?.allowDuet !== false,
      allowStitch: req.body?.allowStitch !== false,
      allowDownload: req.body?.allowDownload !== false,
      allowRepost: req.body?.allowRepost !== false,
      hideLikeCount: Boolean(req.body?.hideLikeCount),
      playbackSpeed,
      filterPreset,
      overlayText: sanitizeText(req.body?.overlayText, 120) || null,
      overlayColor: /^#[0-9a-fA-F]{3,8}$/.test(String(req.body?.overlayColor || '')) ? String(req.body.overlayColor) : '#FFFFFF',
      location: sanitizeText(req.body?.location, 80) || null,
      taggedUsers: Array.from(new Set(rawTagged)).slice(0, 10),
      scheduledAt: typeof req.body?.scheduledAt === 'string' && req.body.scheduledAt.trim() ? req.body.scheduledAt.trim().slice(0, 40) : null,
      originalAudioVolume,
      muteAudio: Boolean(req.body?.muteAudio),
      likes: [],
      saves: [],
      reposts: [],
      shares: 0,
      views: 0,
      comments: [],
      isAdultFlagged: decision.isAdultFlagged,
      moderationStatus: decision.moderationStatus,
      moderationReason: decision.isAdultFlagged ? decision.reason : null,
      moderationEngine: decision.engine,
      flaggedAt: decision.isAdultFlagged ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
    };
    db.reels.unshift(reel);
    const alert = applyAdultModerationFlag(db, me, 'reel', reel.id, caption, decision);
    writeDb(db);
    if (alert) {
      pushNotification(
        me.id,
        null,
        'system',
        'Account temporarily frozen',
        `Your reel was flagged for adult/safety review. Delete it to automatically unfreeze your account.`,
        'reel',
        reel.id
      );
      logAudit('safety_ai', 'content:flagged:reel', `${me.username} frozen after uploading reel (${decision.engine})`);
      broadcastToAdmins({ type: 'admin:alert', alert });
    }
    res.status(201).json({
      ...reel,
      author: toPublicUser(me, me.id),
      isLiked: false,
      isSaved: false,
      isReposted: false,
      moderationAlert: alert ? decision.reason : null,
      accountFrozen: Boolean(me.frozen),
    });
  });

  router.patch('/reels/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
    if (reel.authorId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not allowed.' });
    }
    if (req.body?.status === 'published' || req.body?.status === 'draft') reel.status = req.body.status;
    if (typeof req.body?.caption === 'string') reel.caption = sanitizeText(req.body.caption, 500);
    writeDb(db);
    res.json(reel);
  });

  router.delete('/reels/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
    if (reel.authorId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not allowed.' });
    }
    db.reels = db.reels.filter((r) => r.id !== reel.id);
    const mediaDeleted = deleteStoredMediaFile(reel.mediaUrl);
    const unfrozen = tryAutoUnfreezeUser(db, reel.authorId);
    writeDb(db);
    if (unfrozen) {
      pushNotification(
        reel.authorId,
        null,
        'system',
        'Account unfrozen',
        'Flagged content has been removed and your Me&U account access is restored.'
      );
    }
    res.json({ ok: true, unfrozen, mediaDeleted });
  });

  router.post('/reels/:id/like', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
    const uid = req.authUser!.id;
    const liked = reel.likes.includes(uid);
    reel.likes = liked ? reel.likes.filter((x) => x !== uid) : [...reel.likes, uid];
    writeDb(db);
    res.json({ isLiked: !liked, likesCount: reel.likes.length });
  });

  router.post('/reels/:id/save', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!me || !reel) return res.status(404).json({ error: 'Reel not found.' });
    const saved = me.savedReelIds.includes(reel.id);
    me.savedReelIds = saved ? me.savedReelIds.filter((x) => x !== reel.id) : [reel.id, ...me.savedReelIds];
    reel.saves = saved ? reel.saves.filter((x) => x !== me.id) : [...reel.saves, me.id];
    writeDb(db);
    res.json({ isSaved: !saved });
  });

  router.post('/reels/:id/repost', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
    const uid = req.authUser!.id;
    const current = Array.isArray(reel.reposts) ? reel.reposts : [];
    const reposted = current.includes(uid);
    reel.reposts = reposted ? current.filter((x) => x !== uid) : [...current, uid];
    writeDb(db);
    res.json({ isReposted: !reposted, repostsCount: reel.reposts.length });
  });

  router.post('/reels/:id/share', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
    reel.shares = (Number(reel.shares) || 0) + 1;
    writeDb(db);
    res.json({ shares: reel.shares });
  });

  router.post('/reels/:id/comments', requireAuth, (req: AuthedRequest, res) => {
    const text = sanitizeText(req.body?.text, 400);
    if (!text) return res.status(400).json({ error: 'Comment required.' });
    const db = readDb();
    if (req.authUser!.frozen) {
      return res.status(403).json({ error: 'Your account is temporarily frozen. Remove your flagged content to restore commenting.' });
    }
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
    if (reel.allowComments === false) {
      return res.status(403).json({ error: 'Comments are turned off for this reel.' });
    }
    const owner = db.users.find((u) => u.id === reel.authorId);
    if (isBlockedBetween(owner, req.authUser)) {
      return res.status(403).json({ error: 'You cannot comment on this reel.' });
    }
    const comment: CommentRecord = {
      id: generateId('rcmt'),
      authorId: req.authUser!.id,
      text,
      parentId: null,
      likes: [],
      hidden: false,
      createdAt: new Date().toISOString(),
    };
    reel.comments.push(comment);
    writeDb(db);
    res.status(201).json({ ...comment, author: toPublicUser(req.authUser!, req.authUser!.id) });
  });

  router.patch('/reels/:id/comments/:commentId/hide', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
    const isOwner = reel.authorId === req.authUser!.id;
    if (!isOwner && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Only the creator can hide or unhide comments.' });
    }
    const comment = reel.comments.find((c) => c.id === req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    comment.hidden = typeof req.body?.hidden === 'boolean' ? req.body.hidden : !comment.hidden;
    writeDb(db);
    res.json({ ok: true, id: comment.id, hidden: Boolean(comment.hidden) });
  });

  router.delete('/reels/:id/comments/:commentId', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
    const comment = reel.comments.find((c) => c.id === req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    const allowed =
      reel.authorId === req.authUser!.id ||
      comment.authorId === req.authUser!.id ||
      req.authUser!.role === 'admin';
    if (!allowed) return res.status(403).json({ error: 'Not allowed to delete this comment.' });
    reel.comments = reel.comments.filter((c) => c.id !== comment.id);
    writeDb(db);
    res.json({ ok: true, id: comment.id });
  });

  // ---------------- STORIES (24H STATUS FEATURES) ----------------
  router.get('/stories', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const now = Date.now();
    const viewerId = req.authUser?.id || null;
    const isAdmin = req.authUser?.role === 'admin';
    const active = db.stories.filter((s) => {
      if (new Date(s.expiresAt).getTime() <= now) return false;
      const author = userMap.get(s.authorId);
      if (author && isBlockedBetween(author, req.authUser)) return false;
      if (s.moderationStatus === 'blocked' && s.authorId !== viewerId && !isAdmin) return false;
      if (s.authorId === viewerId || isAdmin) return true;
      if (s.privacy === 'followers') {
        if (!viewerId || !author?.followers.includes(viewerId)) return false;
      }
      if (s.privacy === 'close_friends') {
        if (!viewerId || !(author?.closeFriends || []).includes(viewerId)) return false;
      }
      return true;
    });
    res.json(
      active.map((s) => ({
        ...s,
        author: userMap.get(s.authorId) ? toPublicUser(userMap.get(s.authorId)!, viewerId) : null,
        hasViewed: viewerId ? s.viewers.includes(viewerId) : false,
      }))
    );
  });

  router.get('/stories/archive', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    res.json({
      stories: db.stories.filter((s) => s.authorId === req.authUser!.id),
      highlights: db.highlights.filter((h) => h.authorId === req.authUser!.id),
    });
  });

  router.post('/stories', requireAuth, async (req: AuthedRequest, res) => {
    const caption = sanitizeText(req.body?.caption, 300);
    const mediaUrl = isSafeMediaUrl(req.body?.mediaUrl) ? req.body.mediaUrl : null;
    if (!caption && !mediaUrl) return res.status(400).json({ error: 'Add text or media for your story.' });
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    if (me.frozen) {
      return res.status(403).json({
        error: 'Your account is temporarily frozen due to flagged content. Delete the flagged upload to restore access.',
      });
    }
    const decision = await screenContentForAdultSafety({
      caption,
      filename: mediaUrl || '',
    });
    const now = Date.now();
    const story = {
      id: generateId('sty'),
      authorId: me.id,
      type: (req.body?.type === 'video' ? 'video' : mediaUrl ? 'photo' : 'text') as 'photo' | 'video' | 'text',
      caption,
      mediaUrl,
      textBackground: sanitizeText(req.body?.textBackground, 180) || 'linear-gradient(135deg, #2E1065 0%, #7C3AED 60%, #0891B2 100%)',
      emojiOverlay: sanitizeText(req.body?.emojiOverlay, 12),
      privacy: (['everyone', 'followers', 'close_friends'].includes(req.body?.privacy)
        ? req.body.privacy
        : 'everyone') as 'everyone' | 'followers' | 'close_friends',
      viewers: [],
      reactions: [],
      replies: [],
      isAdultFlagged: decision.isAdultFlagged,
      moderationStatus: decision.moderationStatus,
      moderationReason: decision.isAdultFlagged ? decision.reason : null,
      moderationEngine: decision.engine,
      flaggedAt: decision.isAdultFlagged ? new Date(now).toISOString() : null,
      musicTrack: sanitizeMusicTrack(req.body?.musicTrack),
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 24 * 3600 * 1000).toISOString(),
    };
    db.stories.unshift(story);
    const alert = applyAdultModerationFlag(db, me, 'story', story.id, caption || 'Story media', decision);
    writeDb(db);
    if (alert) {
      pushNotification(
        me.id,
        null,
        'system',
        'Account temporarily frozen',
        'Your story was flagged for adult/safety review. Delete it to automatically unfreeze your account.',
        'story',
        story.id
      );
      broadcastToAdmins({ type: 'admin:alert', alert });
    }
    res.status(201).json({
      ...story,
      author: toPublicUser(me, me.id),
      moderationAlert: alert,
      accountFrozen: Boolean(me.frozen),
    });
  });

  router.delete('/stories/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const story = db.stories.find((s) => s.id === req.params.id);
    if (!story) return res.status(404).json({ error: 'Story not found.' });
    if (story.authorId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not allowed to delete this story.' });
    }
    db.stories = db.stories.filter((s) => s.id !== story.id);
    for (const hl of db.highlights) {
      hl.storyIds = hl.storyIds.filter((sid) => sid !== story.id);
    }
    const mediaDeleted = deleteStoredMediaFile(story.mediaUrl);
    const unfrozen = tryAutoUnfreezeUser(db, story.authorId);
    writeDb(db);
    res.json({ ok: true, mediaDeleted, unfrozen });
  });

  router.post('/stories/:id/view', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const story = db.stories.find((s) => s.id === req.params.id);
    if (!story) return res.status(404).json({ error: 'Story not found.' });
    if (!story.viewers.includes(req.authUser!.id)) {
      story.viewers.push(req.authUser!.id);
      writeDb(db);
    }
    res.json({ viewerCount: story.viewers.length });
  });

  router.post('/stories/:id/react', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const story = db.stories.find((s) => s.id === req.params.id);
    if (!story) return res.status(404).json({ error: 'Story not found.' });
    const emoji = sanitizeText(req.body?.emoji, 12) || '❤️';
    story.reactions.push({ userId: req.authUser!.id, emoji, createdAt: new Date().toISOString() });
    writeDb(db);
    pushNotification(story.authorId, req.authUser!.id, 'story', 'Story reaction', `${req.authUser!.displayName} reacted ${emoji} to your story.`);
    res.json({ reactions: story.reactions });
  });

  router.post('/stories/:id/reply', requireAuth, (req: AuthedRequest, res) => {
    const text = sanitizeText(req.body?.text, 300);
    if (!text) return res.status(400).json({ error: 'Reply cannot be empty.' });
    const db = readDb();
    const story = db.stories.find((s) => s.id === req.params.id);
    if (!story) return res.status(404).json({ error: 'Story not found.' });
    const reply = { id: generateId('srp'), userId: req.authUser!.id, text, createdAt: new Date().toISOString() };
    story.replies.push(reply);
    writeDb(db);
    pushNotification(story.authorId, req.authUser!.id, 'story', 'Story reply', `${req.authUser!.displayName}: ${text}`);
    res.status(201).json(reply);
  });

  router.post('/highlights', requireAuth, (req: AuthedRequest, res) => {
    const title = sanitizeText(req.body?.title, 40);
    if (!title) return res.status(400).json({ error: 'Highlight title required.' });
    const db = readDb();
    const hl = {
      id: generateId('hl'),
      authorId: req.authUser!.id,
      title,
      coverColor: sanitizeText(req.body?.coverColor, 20) || '#7C3AED',
      storyIds: Array.isArray(req.body?.storyIds) ? req.body.storyIds.filter((x: unknown) => typeof x === 'string') : [],
      createdAt: new Date().toISOString(),
    };
    db.highlights.unshift(hl);
    writeDb(db);
    res.status(201).json(hl);
  });

  router.delete('/highlights/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const hl = db.highlights.find((h) => h.id === req.params.id);
    if (!hl) return res.status(404).json({ error: 'Highlight not found.' });
    if (hl.authorId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not allowed to delete this highlight.' });
    }
    db.highlights = db.highlights.filter((h) => h.id !== hl.id);
    writeDb(db);
    res.json({ ok: true });
  });

  // ---------------- COMMUNITY POSTS & POLLS ----------------
  router.get('/posts', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const viewer = req.authUser;
    const viewerId = viewer?.id || null;
    let list = db.posts.filter((p) => {
      if (p.moderationStatus !== 'blocked') return true;
      return Boolean(viewer && (viewer.id === p.authorId || viewer.role === 'admin'));
    });
    if (viewer && viewer.blockedUsers.length > 0) {
      list = list.filter((p) => !viewer.blockedUsers.includes(p.authorId));
    }
    const totalCount = list.length;
    const rawLimit = Number.parseInt(String(req.query.limit || ''), 10);
    const rawOffset = Math.max(0, Number.parseInt(String(req.query.offset || '0'), 10) || 0);
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      const clamped = Math.min(50, rawLimit);
      list = list.slice(rawOffset, rawOffset + clamped);
      res.setHeader('X-Total-Count', String(totalCount));
      res.setHeader('X-Has-More', String(rawOffset + clamped < totalCount));
    }
    res.json(
      list.map((p) => ({
        ...p,
        author: userMap.get(p.authorId) ? toPublicUser(userMap.get(p.authorId)!, viewerId) : null,
        comments: serializeComments(p.comments, userMap, viewer, p.authorId),
        isLiked: viewerId ? p.likes.includes(viewerId) : false,
      }))
    );
  });

  router.post('/posts', requireAuth, async (req: AuthedRequest, res) => {
    const text = sanitizeText(req.body?.text, 1000);
    if (!text) return res.status(400).json({ error: 'Post text is required.' });
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    if (me.frozen) {
      return res.status(403).json({
        error: 'Your account is temporarily frozen due to flagged content. Delete the flagged upload to restore access.',
      });
    }
    const rawOptions = Array.isArray(req.body?.pollOptions) ? req.body.pollOptions : [];
    const pollOptions = rawOptions
      .map((label: unknown) => sanitizeText(label, 80))
      .filter(Boolean)
      .slice(0, 4)
      .map((label: string) => ({ id: generateId('opt'), label, votes: [] as string[] }));
    const imageUrl = isSafeMediaUrl(req.body?.imageUrl) ? req.body.imageUrl : null;
    const decision = await screenContentForAdultSafety({
      text,
      filename: imageUrl || '',
    });
    const post = {
      id: generateId('post'),
      authorId: me.id,
      text,
      imageUrl,
      pollOptions,
      likes: [],
      comments: [],
      isAdultFlagged: decision.isAdultFlagged,
      moderationStatus: decision.moderationStatus,
      moderationReason: decision.isAdultFlagged ? decision.reason : null,
      moderationEngine: decision.engine,
      flaggedAt: decision.isAdultFlagged ? new Date().toISOString() : null,
      musicTrack: sanitizeMusicTrack(req.body?.musicTrack),
      createdAt: new Date().toISOString(),
    };
    db.posts.unshift(post);
    const alert = applyAdultModerationFlag(db, me, 'post', post.id, text, decision);
    writeDb(db);
    if (alert) {
      pushNotification(
        me.id,
        null,
        'system',
        'Account temporarily frozen',
        'Your post was flagged for adult/safety review. Delete it to automatically unfreeze your account.',
        'post',
        post.id
      );
      logAudit('safety_ai', 'content:flagged:post', `${me.username} frozen after posting (${decision.engine})`);
      broadcastToAdmins({ type: 'admin:alert', alert });
    }
    res.status(201).json({
      ...post,
      author: toPublicUser(me, me.id),
      moderationAlert: alert ? decision.reason : null,
      accountFrozen: Boolean(me.frozen),
    });
  });

  router.delete('/posts/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    if (post.authorId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Not allowed to delete this post.' });
    }
    db.posts = db.posts.filter((p) => p.id !== post.id);
    const mediaDeleted = deleteStoredMediaFile(post.imageUrl);
    const unfrozen = tryAutoUnfreezeUser(db, post.authorId);
    writeDb(db);
    if (unfrozen) {
      pushNotification(
        post.authorId,
        null,
        'system',
        'Account unfrozen',
        'Flagged content has been removed and your Me&U account access is restored.'
      );
    }
    res.json({ ok: true, unfrozen, mediaDeleted });
  });

  router.post('/posts/:id/like', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const uid = req.authUser!.id;
    const liked = post.likes.includes(uid);
    post.likes = liked ? post.likes.filter((x) => x !== uid) : [...post.likes, uid];
    writeDb(db);
    res.json({ isLiked: !liked, likesCount: post.likes.length });
  });

  router.post('/posts/:id/vote', requireAuth, (req: AuthedRequest, res) => {
    const optionId = sanitizeText(req.body?.optionId, 80);
    const db = readDb();
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const uid = req.authUser!.id;
    for (const opt of post.pollOptions) {
      opt.votes = opt.votes.filter((id) => id !== uid);
      if (opt.id === optionId) opt.votes.push(uid);
    }
    writeDb(db);
    res.json({ pollOptions: post.pollOptions });
  });

  router.post('/posts/:id/comments', requireAuth, (req: AuthedRequest, res) => {
    const text = sanitizeText(req.body?.text, 500);
    if (!text) return res.status(400).json({ error: 'Comment cannot be empty.' });
    const db = readDb();
    if (req.authUser!.frozen) {
      return res.status(403).json({ error: 'Your account is temporarily frozen. Remove your flagged content to restore commenting.' });
    }
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const owner = db.users.find((u) => u.id === post.authorId);
    if (isBlockedBetween(owner, req.authUser)) {
      return res.status(403).json({ error: 'You cannot comment on this post.' });
    }
    const comment: CommentRecord = {
      id: generateId('pcmt'),
      authorId: req.authUser!.id,
      text,
      parentId: null,
      likes: [],
      hidden: false,
      createdAt: new Date().toISOString(),
    };
    post.comments.push(comment);
    writeDb(db);
    pushNotification(post.authorId, req.authUser!.id, 'comment', 'New comment', `${req.authUser!.displayName}: ${text.slice(0, 60)}`, 'post', post.id);
    res.status(201).json({ ...comment, author: toPublicUser(req.authUser!, req.authUser!.id) });
  });

  router.patch('/posts/:id/comments/:commentId/hide', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const isOwner = post.authorId === req.authUser!.id;
    if (!isOwner && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Only the creator can hide or unhide comments.' });
    }
    const comment = post.comments.find((c) => c.id === req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    comment.hidden = typeof req.body?.hidden === 'boolean' ? req.body.hidden : !comment.hidden;
    writeDb(db);
    res.json({ ok: true, id: comment.id, hidden: Boolean(comment.hidden) });
  });

  router.delete('/posts/:id/comments/:commentId', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const comment = post.comments.find((c) => c.id === req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    const allowed =
      post.authorId === req.authUser!.id ||
      comment.authorId === req.authUser!.id ||
      req.authUser!.role === 'admin';
    if (!allowed) return res.status(403).json({ error: 'Not allowed to delete this comment.' });
    post.comments = post.comments.filter((c) => c.id !== comment.id);
    writeDb(db);
    res.json({ ok: true, id: comment.id });
  });

  // ---------------- CHAT & MESSAGING ----------------
  router.get('/conversations', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const uid = req.authUser!.id;
    const userMap = getUserMap();
    const online = new Set(getOnlineUserIds());
    const mine = db.conversations
      .filter((c) => c.participantIds.includes(uid))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    res.json(
      mine.map((c) => {
        const msgs = db.messages.filter((m) => m.conversationId === c.id);
        const last = msgs[msgs.length - 1] || null;
        const unreadCount = msgs.filter((m) => m.senderId !== uid && !m.readBy.includes(uid)).length;
        return {
          ...c,
          participants: c.participantIds
            .map((pid) => userMap.get(pid))
            .filter(Boolean)
            .map((u) => ({ ...toPublicUser(u!, uid), isOnline: online.has(u!.id) })),
          lastMessage: last,
          unreadCount,
        };
      })
    );
  });

  router.post('/conversations', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const uid = req.authUser!.id;
    const isGroup = Boolean(req.body?.isGroup);
    const idsRaw = Array.isArray(req.body?.participantIds) ? req.body.participantIds : [];
    const participantIds = Array.from(new Set([uid, ...idsRaw.filter((x: unknown) => typeof x === 'string')]));
    if (participantIds.length < 2) {
      res.status(400).json({ error: 'Select at least one person to start a chat.' });
      return;
    }
    if (!isGroup && participantIds.length === 2) {
      const existing = db.conversations.find(
        (c) => !c.isGroup && c.participantIds.length === 2 && participantIds.every((id) => c.participantIds.includes(id))
      );
      if (existing) {
        res.json(existing);
        return;
      }
    }
    const conv = {
      id: generateId('conv'),
      isGroup,
      name: isGroup ? sanitizeText(req.body?.name, 60) || 'New Group' : 'Direct Message',
      participantIds,
      adminIds: isGroup ? [uid] : [],
      createdBy: uid,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    db.conversations.unshift(conv);
    writeDb(db);
    res.status(201).json(conv);
  });

  router.delete('/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const conv = db.conversations.find((c) => c.id === req.params.id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    if (!conv.participantIds.includes(req.authUser!.id) && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Conversation not accessible.' });
    }
    db.conversations = db.conversations.filter((c) => c.id !== conv.id);
    db.messages = db.messages.filter((m) => m.conversationId !== conv.id);
    writeDb(db);
    res.json({ ok: true });
  });

  router.post('/conversations/:id/members', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const conv = db.conversations.find((c) => c.id === req.params.id);
    if (!conv || !conv.isGroup) return res.status(404).json({ error: 'Group not found.' });
    const isAdmin =
      conv.createdBy === req.authUser!.id ||
      (conv.adminIds || []).includes(req.authUser!.id) ||
      req.authUser!.role === 'admin';
    if (!isAdmin) return res.status(403).json({ error: 'Only group admins can add members.' });
    const memberId = sanitizeText(req.body?.userId, 80);
    if (!memberId || !db.users.some((u) => u.id === memberId)) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (!conv.participantIds.includes(memberId)) {
      conv.participantIds.push(memberId);
      conv.updatedAt = new Date().toISOString();
      writeDb(db);
    }
    res.json(conv);
  });

  router.delete('/conversations/:id/members/:memberId', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const conv = db.conversations.find((c) => c.id === req.params.id);
    if (!conv || !conv.isGroup) return res.status(404).json({ error: 'Group not found.' });
    const targetId = req.params.memberId;
    const isSelf = targetId === req.authUser!.id;
    const isAdmin =
      conv.createdBy === req.authUser!.id ||
      (conv.adminIds || []).includes(req.authUser!.id) ||
      req.authUser!.role === 'admin';
    if (!isSelf && !isAdmin) {
      return res.status(403).json({ error: 'Only group admins can remove other members.' });
    }
    conv.participantIds = conv.participantIds.filter((id) => id !== targetId);
    if (Array.isArray(conv.adminIds)) {
      conv.adminIds = conv.adminIds.filter((id) => id !== targetId);
    }
    conv.updatedAt = new Date().toISOString();
    writeDb(db);
    res.json(conv);
  });

  router.get('/conversations/:id/messages', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const conv = db.conversations.find((c) => c.id === req.params.id);
    if (!conv || !conv.participantIds.includes(req.authUser!.id)) {
      res.status(403).json({ error: 'Conversation not accessible.' });
      return;
    }
    const q = sanitizeText(req.query.q, 100).toLowerCase();
    let msgs = db.messages.filter((m) => m.conversationId === conv.id);
    if (q) msgs = msgs.filter((m) => m.text.toLowerCase().includes(q));
    res.json(msgs);
  });

  router.get('/calls', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const uid = req.authUser!.id;
    const userMap = getUserMap();
    const myConvMap = new Map(
      db.conversations.filter((c) => c.participantIds.includes(uid)).map((c) => [c.id, c])
    );
    const logs = db.messages
      .filter((m) => m.type === 'call' && myConvMap.has(m.conversationId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 60)
      .map((m) => {
        const conv = myConvMap.get(m.conversationId)!;
        const peerId = conv.participantIds.find((id) => id !== uid) || m.senderId;
        const peer = userMap.get(peerId);
        return {
          ...m,
          conversationName: conv.isGroup ? conv.name : peer?.displayName || 'Chat',
          peer: peer ? toPublicUser(peer, uid) : null,
          direction: m.senderId === uid ? 'outgoing' : 'incoming',
        };
      });
    res.json({ calls: logs });
  });

  router.post('/conversations/:id/messages', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const conv = db.conversations.find((c) => c.id === req.params.id);
    if (!conv || !conv.participantIds.includes(req.authUser!.id)) {
      res.status(403).json({ error: 'Conversation not accessible.' });
      return;
    }
    const text = sanitizeText(req.body?.text, 1500);
    const mediaUrl = isSafeMediaUrl(req.body?.mediaUrl) ? req.body.mediaUrl : null;
    const allowedTypes = ['text', 'photo', 'video', 'voice', 'file', 'location', 'call'];
    const msgType = allowedTypes.includes(req.body?.type) ? req.body.type : 'text';

    let location: { lat: number; lng: number; label?: string; accuracy?: number } | null = null;
    if (msgType === 'location' && req.body?.location && typeof req.body.location === 'object') {
      const lat = Number(req.body.location.lat);
      const lng = Number(req.body.location.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
        return;
      }
      const accRaw = Number(req.body.location.accuracy);
      location = {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        label: sanitizeText(req.body.location.label, 120) || 'Shared location',
        ...(Number.isFinite(accRaw) && accRaw > 0 ? { accuracy: Math.round(accRaw) } : {}),
      };
    }

    let callInfo: { kind: 'audio' | 'video'; status: 'started' | 'missed' | 'declined' | 'ended'; durationSec?: number } | null = null;
    if (msgType === 'call' && req.body?.callInfo && typeof req.body.callInfo === 'object') {
      const kind = req.body.callInfo.kind === 'audio' ? 'audio' : 'video';
      const status = ['started', 'missed', 'declined', 'ended'].includes(req.body.callInfo.status)
        ? req.body.callInfo.status
        : 'ended';
      const dur = Number(req.body.callInfo.durationSec);
      callInfo = {
        kind,
        status,
        durationSec: Number.isFinite(dur) && dur >= 0 ? Math.round(dur) : 0,
      };
    }

    if (!text && !mediaUrl && !location && !callInfo) {
      return res.status(400).json({ error: 'Message content required.' });
    }

    const fileName = req.body?.fileName ? sanitizeText(req.body.fileName, 140) : null;
    const fileSizeRaw = Number(req.body?.fileSize);
    const fileSize = Number.isFinite(fileSizeRaw) && fileSizeRaw >= 0 ? Math.round(fileSizeRaw) : null;
    const fileMime = req.body?.fileMime ? sanitizeText(req.body.fileMime, 100) : null;

    const previewText =
      text ||
      (msgType === 'location'
        ? `Location: ${location?.label || 'Pinned location'}`
        : msgType === 'file'
          ? `File: ${fileName || 'Attachment'}`
          : msgType === 'call'
            ? `${callInfo?.kind === 'video' ? 'Video' : 'Voice'} call (${callInfo?.status || 'ended'})`
            : `Sent a ${msgType}`);

    const message = {
      id: generateId('msg'),
      conversationId: conv.id,
      senderId: req.authUser!.id,
      type: msgType,
      text: previewText,
      mediaUrl,
      ...(fileName ? { fileName } : {}),
      ...(fileSize !== null ? { fileSize } : {}),
      ...(fileMime ? { fileMime } : {}),
      ...(location ? { location } : {}),
      ...(callInfo ? { callInfo } : {}),
      replyToId: req.body?.replyToId ? sanitizeText(req.body.replyToId, 80) : null,
      forwardedFrom: req.body?.forwardedFrom ? sanitizeText(req.body.forwardedFrom, 80) : null,
      reactions: [],
      deliveredTo: conv.participantIds.filter(
        (pid) => pid === req.authUser!.id || getOnlineUserIds().includes(pid)
      ),
      readBy: [req.authUser!.id],
      editedAt: null,
      deleted: false,
      createdAt: new Date().toISOString(),
    };
    db.messages.push(message);
    conv.updatedAt = message.createdAt;
    writeDb(db);
    broadcastToConversation(conv.participantIds, { type: 'chat:message', conversationId: conv.id, message });
    for (const pid of conv.participantIds) {
      if (pid !== req.authUser!.id) {
        pushNotification(pid, req.authUser!.id, 'message', req.authUser!.displayName, previewText, 'conversation', conv.id);
      }
    }
    res.status(201).json(message);
  });

  router.patch('/messages/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const msg = db.messages.find((m) => m.id === req.params.id);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (msg.senderId !== req.authUser!.id) return res.status(403).json({ error: 'You can only edit your own messages.' });
    const text = sanitizeText(req.body?.text, 1500);
    if (!text) return res.status(400).json({ error: 'Message text required.' });
    msg.text = text;
    msg.editedAt = new Date().toISOString();
    writeDb(db);
    const conv = db.conversations.find((c) => c.id === msg.conversationId);
    if (conv) broadcastToConversation(conv.participantIds, { type: 'chat:edit', message: msg });
    res.json(msg);
  });

  router.delete('/messages/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const msg = db.messages.find((m) => m.id === req.params.id);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (msg.senderId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Cannot delete this message.' });
    }
    msg.deleted = true;
    msg.text = 'This message was deleted.';
    msg.mediaUrl = null;
    writeDb(db);
    const conv = db.conversations.find((c) => c.id === msg.conversationId);
    if (conv) broadcastToConversation(conv.participantIds, { type: 'chat:delete', message: msg });
    res.json({ ok: true });
  });

  router.post('/messages/:id/react', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const msg = db.messages.find((m) => m.id === req.params.id);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    const emoji = sanitizeText(req.body?.emoji, 12) || '❤️';
    const idx = msg.reactions.findIndex((r) => r.userId === req.authUser!.id && r.emoji === emoji);
    if (idx >= 0) msg.reactions.splice(idx, 1);
    else msg.reactions.push({ userId: req.authUser!.id, emoji });
    writeDb(db);
    const conv = db.conversations.find((c) => c.id === msg.conversationId);
    if (conv) broadcastToConversation(conv.participantIds, { type: 'chat:react', message: msg });
    res.json(msg);
  });

  // ---------------- LIVE STREAMING ----------------
  router.get('/live', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const viewerId = req.authUser?.id || null;
    res.json(
      db.liveStreams.map((s) => ({
        ...s,
        host: userMap.get(s.hostId) ? toPublicUser(userMap.get(s.hostId)!, viewerId) : null,
        viewerCount: s.viewerIds.length,
      }))
    );
  });

  router.post('/live/start', requireAuth, (req: AuthedRequest, res) => {
    const title = sanitizeText(req.body?.title, 100);
    if (!title) return res.status(400).json({ error: 'Live stream title is required.' });
    const db = readDb();
    const stream = {
      id: generateId('live'),
      hostId: req.authUser!.id,
      title,
      category: sanitizeText(req.body?.category, 40) || 'Creator Live',
      coverUrl: '/src/assets/images/story_rooftop_dusk_1798618023884.jpg',
      status: 'live' as const,
      viewerIds: [req.authUser!.id],
      peakViewers: 1,
      likesCount: 0,
      comments: [],
      streamProtocol: 'WebRTC / HLS-Ready' as const,
      startedAt: new Date().toISOString(),
      endedAt: null,
    };
    db.liveStreams.unshift(stream);
    writeDb(db);
    broadcastToAll({ type: 'live:started', stream: { ...stream, host: toPublicUser(req.authUser!, null) } });
    res.status(201).json(stream);
  });

  router.post('/live/:id/end', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const stream = db.liveStreams.find((s) => s.id === req.params.id);
    if (!stream) return res.status(404).json({ error: 'Stream not found.' });
    if (stream.hostId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Only the host can end this stream.' });
    }
    stream.status = 'ended';
    stream.endedAt = new Date().toISOString();
    writeDb(db);
    broadcastToLiveRoom(stream.id, { type: 'live:end', liveId: stream.id });
    res.json(stream);
  });

  router.post('/live/:id/recording', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const stream = db.liveStreams.find((s) => s.id === req.params.id);
    if (!stream) return res.status(404).json({ error: 'Stream not found.' });
    if (stream.hostId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Only the host can attach a recording.' });
    }
    const recordingUrl = isSafeMediaUrl(req.body?.recordingUrl) ? req.body.recordingUrl : null;
    if (!recordingUrl) return res.status(400).json({ error: 'Valid recording URL is required.' });
    stream.recordingUrl = recordingUrl;
    writeDb(db);
    res.json(stream);
  });

  // ---------------- STUDIO, MEMBERSHIPS, PARENTAL, NOTIFICATIONS, SEARCH ----------------
  router.get('/studio/analytics', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const uid = req.authUser!.id;
    const myVideos = db.videos.filter((v) => v.authorId === uid);
    const myReels = db.reels.filter((r) => r.authorId === uid);
    const myPosts = db.posts.filter((p) => p.authorId === uid);
    const myMembers = db.memberships.filter((m) => m.creatorId === uid && m.status === 'active');
    const videoViews = myVideos.reduce((acc, v) => acc + v.views, 0);
    const reelViews = myReels.reduce((acc, r) => acc + r.views, 0);
    const totalLikes =
      myVideos.reduce((acc, v) => acc + v.likes.length, 0) +
      myReels.reduce((acc, r) => acc + r.likes.length, 0) +
      myPosts.reduce((acc, p) => acc + p.likes.length, 0);
    const membershipRevenueInr = myMembers.reduce((acc, m) => acc + m.priceInr, 0);
    res.json({
      totals: {
        followers: req.authUser!.followers.length,
        videoViews,
        reelViews,
        totalViews: videoViews + reelViews,
        totalLikes,
        activeMembers: myMembers.length,
        membershipRevenueInr,
        uploadsCount: myVideos.length + myReels.length,
      },
      myVideos,
      myReels,
      copyrightItems: myVideos.map((v) => ({ id: v.id, title: v.title, status: v.copyrightStatus })),
    });
  });

  router.get('/memberships', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const mine = db.memberships
      .filter((m) => m.memberId === req.authUser!.id)
      .map((m) => ({
        ...m,
        creator: userMap.get(m.creatorId) ? toPublicUser(userMap.get(m.creatorId)!, req.authUser!.id) : null,
      }));
    res.json({ memberships: mine });
  });

  router.post('/memberships/join', requireAuth, (req: AuthedRequest, res) => {
    const creatorId = sanitizeText(req.body?.creatorId, 80);
    const tier = req.body?.tier === 'insider' ? 'insider' : 'supporter';
    const db = readDb();
    const creator = db.users.find((u) => u.id === creatorId);
    if (!creator) return res.status(404).json({ error: 'Creator not found.' });
    const existing = db.memberships.find((m) => m.memberId === req.authUser!.id && m.creatorId === creatorId && m.status === 'active');
    if (existing) return res.json(existing);
    const priceInr = tier === 'insider' ? creator.membershipPriceInr * 2 : creator.membershipPriceInr;
    const rec = {
      id: generateId('mem'),
      memberId: req.authUser!.id,
      creatorId,
      tier: tier as 'supporter' | 'insider',
      priceInr,
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    };
    db.memberships.unshift(rec);
    writeDb(db);
    pushNotification(creatorId, req.authUser!.id, 'membership', 'New channel member', `${req.authUser!.displayName} joined your ${tier} tier.`);
    res.status(201).json(rec);
  });

  router.patch('/parental', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'User not found.' });
    if (typeof req.body?.restrictedMode === 'boolean') {
      me.settings.parentalControls.restrictedMode = req.body.restrictedMode;
    }
    if (Number.isFinite(Number(req.body?.screenTimeLimitMinutes))) {
      me.settings.parentalControls.screenTimeLimitMinutes = Math.min(480, Math.max(15, Math.round(Number(req.body.screenTimeLimitMinutes))));
    }
    if (typeof req.body?.pin === 'string' && /^\d{4,6}$/.test(req.body.pin)) {
      me.settings.parentalControls.pinEnabled = true;
      me.settings.parentalControls.pinHash = hashPassword(req.body.pin);
    }
    writeDb(db);
    res.json({
      restrictedMode: me.settings.parentalControls.restrictedMode,
      screenTimeLimitMinutes: me.settings.parentalControls.screenTimeLimitMinutes,
      pinEnabled: me.settings.parentalControls.pinEnabled,
    });
  });

  router.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const list = db.notifications.filter((n) => n.userId === req.authUser!.id).slice(0, 60);
    res.json(list);
  });

  router.post('/notifications/read', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    for (const n of db.notifications) {
      if (n.userId === req.authUser!.id) n.read = true;
    }
    writeDb(db);
    res.json({ ok: true });
  });

  router.delete('/notifications/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const before = db.notifications.length;
    db.notifications = db.notifications.filter(
      (n) => !(n.id === req.params.id && n.userId === req.authUser!.id)
    );
    if (db.notifications.length !== before) writeDb(db);
    res.json({ ok: true });
  });

  router.delete('/notifications', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    db.notifications = db.notifications.filter((n) => n.userId !== req.authUser!.id);
    writeDb(db);
    res.json({ ok: true });
  });

  router.get('/search', attachOptionalAuth, (req: AuthedRequest, res) => {
    const q = sanitizeText(req.query.q, 100).toLowerCase();
    const db = readDb();
    const userMap = getUserMap();
    const viewerId = req.authUser?.id || null;
    if (!q) {
      res.json({ users: [], videos: [], reels: [], posts: [] });
      return;
    }
    res.json({
      users: db.users
        .filter((u) => u.username.includes(q) || u.displayName.toLowerCase().includes(q) || u.bio.toLowerCase().includes(q))
        .map((u) => toPublicUser(u, viewerId)),
      videos: db.videos
        .filter((v) => v.title.toLowerCase().includes(q) || v.description.toLowerCase().includes(q) || v.category.toLowerCase().includes(q))
        .map((v) => ({ ...v, author: userMap.get(v.authorId) ? toPublicUser(userMap.get(v.authorId)!, viewerId) : null })),
      reels: db.reels
        .filter((r) => r.status === 'published' && (r.caption.toLowerCase().includes(q) || r.hashtags.some((h) => h.toLowerCase().includes(q))))
        .map((r) => ({ ...r, author: userMap.get(r.authorId) ? toPublicUser(userMap.get(r.authorId)!, viewerId) : null })),
      posts: db.posts.filter((p) => p.text.toLowerCase().includes(q)),
    });
  });

  router.post('/reports', requireAuth, (req: AuthedRequest, res) => {
    const targetType = req.body?.targetType;
    const targetId = sanitizeText(req.body?.targetId, 80);
    const reason = sanitizeText(req.body?.reason, 120);
    if (!['video', 'reel', 'story', 'post', 'live', 'user', 'comment'].includes(targetType) || !targetId || !reason) {
      res.status(400).json({ error: 'Valid target and reason are required.' });
      return;
    }
    const db = readDb();
    const report = {
      id: generateId('rpt'),
      reporterId: req.authUser!.id,
      targetType,
      targetId,
      reason,
      details: sanitizeText(req.body?.details, 500),
      status: 'open' as const,
      resolvedBy: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    db.reports.unshift(report);
    writeDb(db);
    res.status(201).json(report);
  });

  // ---------------- ADMIN PANEL (PIN + 6-DIGIT MOBILE OTP) ----------------
  const adminOtpChallenges = new Map<
    string,
    { otpHash: string; mobile: string; expiresAt: number; attempts: number; actorId: string }
  >();
  const OTP_TTL_MS = 5 * 60 * 1000;
  const MAX_OTP_ATTEMPTS = 5;

  const cleanupExpiredChallenges = () => {
    const now = Date.now();
    for (const [id, ch] of adminOtpChallenges.entries()) {
      if (ch.expiresAt <= now) adminOtpChallenges.delete(id);
    }
  };

  router.get('/admin/status', (_req, res) => {
    const db = readDb();
    const envPinConfigured = Boolean(process.env.MU_ADMIN_PIN && process.env.MU_ADMIN_PIN.trim());
    const envMobileRaw = process.env.MU_ADMIN_MOBILE?.trim() || '';
    const envMobileConfigured = Boolean(normalizeMobile(envMobileRaw));
    const envPasswordConfigured = Boolean(process.env.MU_ADMIN_PASSWORD && process.env.MU_ADMIN_PASSWORD.trim());
    const dbPinConfigured = Boolean(db.settings.adminPinHash);
    const hasClaimedPassword = Boolean(db.settings.adminClaimedHash);
    const passwordConfigured = envPasswordConfigured || hasClaimedPassword;
    const activeMobile = envMobileConfigured ? envMobileRaw : db.settings.adminMobile || '';
    const pinConfigured = envPinConfigured || dbPinConfigured;
    const smsWebhookConfigured = Boolean(process.env.MU_SMS_WEBHOOK_URL && process.env.MU_SMS_WEBHOOK_URL.trim());

    res.json({
      envConfigured: envPasswordConfigured || envPinConfigured,
      envPasswordConfigured,
      envPinConfigured,
      claimed: hasClaimedPassword || dbPinConfigured,
      hasClaimedPassword,
      passwordConfigured,
      passwordSource: hasClaimedPassword ? 'custom' : envPasswordConfigured ? 'env' : 'none',
      pinConfigured,
      needsClaim: !passwordConfigured && !pinConfigured,
      needsSetup: !pinConfigured && !passwordConfigured,
      maskedMobile: activeMobile ? maskMobile(activeMobile) : null,
      smsWebhookConfigured,
    });
  });

  // First-run setup for Admin PIN + Registered Mobile Number (locks automatically once set or when env var is provided)
  router.post('/admin/setup-pin', rateLimit(60_000, 10, 'admin_setup_pin'), (req, res) => {
    const db = readDb();
    const envPinConfigured = Boolean(process.env.MU_ADMIN_PIN && process.env.MU_ADMIN_PIN.trim());
    if (envPinConfigured) {
      res.status(403).json({ error: 'Admin PIN is managed by server environment configuration.' });
      return;
    }
    if (db.settings.adminPinHash) {
      res.status(403).json({ error: 'Admin PIN is already configured. Please unlock using PIN + Mobile OTP.' });
      return;
    }
    const pin = sanitizeText(req.body?.pin, 12).replace(/\s+/g, '');
    const rawMobile = sanitizeText(req.body?.mobile, 24);
    const normalizedMobile = rawMobile ? normalizeMobile(rawMobile) : null;
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const envPasswordConfigured = Boolean(process.env.MU_ADMIN_PASSWORD && process.env.MU_ADMIN_PASSWORD.trim());
    if (!isValidAdminPin(pin)) {
      res.status(400).json({ error: 'Access PIN must be 4 to 8 digits (numeric only).' });
      return;
    }
    if (!envPasswordConfigured && rawPassword.length < 8) {
      res.status(400).json({ error: 'Admin Password is required (minimum 8 characters).' });
      return;
    }
    if (rawMobile && !normalizedMobile) {
      res.status(400).json({ error: 'Please enter a valid 10–15 digit mobile number.' });
      return;
    }
    db.settings.adminPinHash = hashPassword(pin);
    if (normalizedMobile) {
      db.settings.adminMobile = normalizedMobile;
    }
    if (rawPassword && !envPasswordConfigured) {
      db.settings.adminClaimedHash = hashPassword(rawPassword);
    }
    writeDb(db);
    const adminActorId = db.users[0]?.id || 'usr_system_admin';
    const token = createSession(adminActorId, true);
    logAudit(
      'admin',
      'admin:pin_setup',
      `Admin Access PIN + Password configured${normalizedMobile ? ` (${maskMobile(normalizedMobile)})` : ''}.`
    );
    res.status(201).json({
      ok: true,
      token,
      maskedMobile: normalizedMobile ? maskMobile(normalizedMobile) : null,
      passwordConfigured: Boolean(envPasswordConfigured || db.settings.adminClaimedHash),
    });
  });

  // Step 1 of Admin Unlock: Verify Admin PIN + Registered Mobile Number, then issue 6-digit OTP
  router.post('/admin/otp/request', rateLimit(60_000, 8, 'admin_otp_req'), async (req, res) => {
    cleanupExpiredChallenges();
    const pin = sanitizeText(req.body?.pin, 12).replace(/\s+/g, '');
    const rawMobile = sanitizeText(req.body?.mobile, 24);
    const normalizedMobile = normalizeMobile(rawMobile);
    const lockKey = `admin-otp:${req.ip || 'ip'}`;
    const lockedSec = checkLoginLockout(lockKey);
    if (lockedSec > 0) {
      res.status(429).json({
        error: `Admin unlock temporarily locked for ${Math.ceil(lockedSec / 60)} min due to failed attempts.`,
      });
      return;
    }

    const db = readDb();
    const envPinConfigured = Boolean(process.env.MU_ADMIN_PIN && process.env.MU_ADMIN_PIN.trim());
    const envMobileNorm = normalizeMobile(process.env.MU_ADMIN_MOBILE?.trim() || '');
    const expectedMobileNorm = envMobileNorm || normalizeMobile(db.settings.adminMobile || '');

    if ((!envPinConfigured && !db.settings.adminPinHash) || !expectedMobileNorm) {
      res.status(400).json({ error: 'Admin PIN and registered mobile number are required for Mobile OTP login.' });
      return;
    }

    const pinOk = envPinConfigured
      ? verifyEnvAdminPin(pin)
      : verifyPassword(pin, db.settings.adminPinHash || null);
    const mobileOk = Boolean(normalizedMobile) && safeEqualStrings(normalizedMobile, expectedMobileNorm);

    if (!pinOk || !mobileOk) {
      const fail = recordLoginFailure(lockKey);
      logAudit('admin', 'admin:otp_denied', 'Failed admin PIN or mobile verification attempt.');
      res.status(fail.locked ? 429 : 401).json({
        error: fail.locked
          ? 'Too many incorrect attempts. Admin access locked for 10 minutes.'
          : `Incorrect Admin PIN or mobile number. (${fail.remaining} attempts left)`,
      });
      return;
    }

    const otpCode = generateSixDigitOtp();
    const challengeId = generateToken(16);
    const adminActorId = db.users[0]?.id || 'usr_system_admin';
    adminOtpChallenges.set(challengeId, {
      otpHash: hashPassword(otpCode),
      mobile: expectedMobileNorm,
      expiresAt: Date.now() + OTP_TTL_MS,
      attempts: 0,
      actorId: adminActorId,
    });

    const delivery = await dispatchAdminSmsOtp(expectedMobileNorm, otpCode);
    logAudit('admin', 'admin:otp_requested', `6-digit OTP issued (${delivery}) for ${maskMobile(expectedMobileNorm)}.`);

    res.json({
      ok: true,
      challengeId,
      maskedMobile: maskMobile(expectedMobileNorm),
      expiresInSec: Math.round(OTP_TTL_MS / 1000),
      smsDelivery: delivery,
      ...(delivery === 'preview' ? { previewOtp: otpCode } : {}),
    });
  });

  // Step 2 of Admin Unlock: Verify single-use 6-digit OTP and open admin session
  router.post('/admin/otp/verify', rateLimit(60_000, 12, 'admin_otp_verify'), (req, res) => {
    cleanupExpiredChallenges();
    const challengeId = sanitizeText(req.body?.challengeId, 80);
    const otp = sanitizeText(req.body?.otp, 10).replace(/\D/g, '');
    const lockKey = `admin-otp:${req.ip || 'ip'}`;

    const challenge = adminOtpChallenges.get(challengeId);
    if (!challenge || challenge.expiresAt <= Date.now()) {
      adminOtpChallenges.delete(challengeId);
      res.status(401).json({ error: 'OTP expired or invalid. Please request a new OTP.' });
      return;
    }
    if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
      adminOtpChallenges.delete(challengeId);
      res.status(429).json({ error: 'Too many wrong OTP entries. Request a fresh OTP.' });
      return;
    }
    if (!verifyPassword(otp, challenge.otpHash)) {
      challenge.attempts += 1;
      const remaining = MAX_OTP_ATTEMPTS - challenge.attempts;
      if (remaining <= 0) {
        adminOtpChallenges.delete(challengeId);
        recordLoginFailure(lockKey);
      }
      res.status(401).json({
        error: remaining > 0 ? `Invalid OTP. (${remaining} tries left)` : 'Invalid OTP. Challenge locked.',
      });
      return;
    }

    adminOtpChallenges.delete(challengeId);
    clearLoginFailures(lockKey);
    clearLoginFailures(`admin-pw:${req.ip || 'ip'}`);
    const token = createSession(challenge.actorId, true);
    logAudit('admin', 'admin:login_otp', 'Admin Console unlocked via PIN + Mobile OTP.');
    res.json({ token, ok: true });
  });

  // Rotate Admin PIN, Mobile Number, and/or Admin Password (requires active admin session)
  router.post('/admin/security/update', requireAdmin, (req, res) => {
    const db = readDb();
    const envPinConfigured = Boolean(process.env.MU_ADMIN_PIN && process.env.MU_ADMIN_PIN.trim());
    const envPasswordConfigured = Boolean(process.env.MU_ADMIN_PASSWORD && process.env.MU_ADMIN_PASSWORD.trim());
    const newPin = sanitizeText(req.body?.pin, 12).replace(/\s+/g, '');
    const rawMobile = sanitizeText(req.body?.mobile, 24);
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const clearCustomPassword = Boolean(req.body?.clearCustomPassword);
    if (!newPin && !rawMobile && !rawPassword && !clearCustomPassword) {
      res.status(400).json({ error: 'Provide a new PIN, mobile number, or password to update.' });
      return;
    }
    if (newPin) {
      if (envPinConfigured) {
        res.status(403).json({ error: 'Admin PIN is managed by server environment secret MU_ADMIN_PIN.' });
        return;
      }
      if (!isValidAdminPin(newPin)) {
        res.status(400).json({ error: 'Admin PIN must be 4 to 8 numeric digits.' });
        return;
      }
      db.settings.adminPinHash = hashPassword(newPin);
    }
    if (rawMobile) {
      if (envPinConfigured && process.env.MU_ADMIN_MOBILE?.trim()) {
        res.status(403).json({ error: 'Admin mobile is managed by server environment secret MU_ADMIN_MOBILE.' });
        return;
      }
      const normalized = normalizeMobile(rawMobile);
      if (!normalized) {
        res.status(400).json({ error: 'Enter a valid 10–15 digit mobile number.' });
        return;
      }
      db.settings.adminMobile = normalized;
    }
    if (clearCustomPassword) {
      db.settings.adminClaimedHash = null;
    }
    if (rawPassword) {
      if (rawPassword.trim().length < 8) {
        res.status(400).json({ error: 'New admin password must be at least 8 characters.' });
        return;
      }
      db.settings.adminClaimedHash = hashPassword(rawPassword.trim());
    }
    writeDb(db);
    logAudit('admin', 'admin:security_updated', `Admin access credentials updated (${maskMobile(db.settings.adminMobile)}).`);
    res.json({
      ok: true,
      maskedMobile: maskMobile(db.settings.adminMobile),
      passwordConfigured: Boolean(envPasswordConfigured || db.settings.adminClaimedHash),
      passwordSource: db.settings.adminClaimedHash ? 'custom' : envPasswordConfigured ? 'env' : 'none',
    });
  });

  // Server-side Admin Console logout / lock
  router.post('/admin/logout', requireAdmin, (req: AuthedRequest, res) => {
    revokeSession(req.authToken || null);
    logAudit('admin', 'admin:logout', 'Admin console locked and session revoked.');
    res.json({ ok: true });
  });

  // Legacy password claim/login kept strictly for explicit MU_ADMIN_PASSWORD override (cannot bypass PIN+OTP)
  router.post('/admin/claim', rateLimit(60_000, 10, 'admin_claim'), (req, res) => {
    const db = readDb();
    if (db.settings.adminPinHash || process.env.MU_ADMIN_PIN?.trim()) {
      res.status(403).json({ error: 'Admin console is protected by PIN + Mobile OTP.' });
      return;
    }
    const envConfigured = Boolean(process.env.MU_ADMIN_PASSWORD && process.env.MU_ADMIN_PASSWORD.trim());
    if (envConfigured) {
      res.status(403).json({ error: 'Admin password is managed by server environment configuration.' });
      return;
    }
    if (db.settings.adminClaimedHash) {
      res.status(403).json({ error: 'Admin password has already been claimed. Please sign in.' });
      return;
    }
    const password = String(req.body?.password || '');
    if (password.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
      return;
    }
    db.settings.adminClaimedHash = hashPassword(password);
    writeDb(db);
    const adminActorId = db.users[0]?.id || 'usr_system_admin';
    const token = createSession(adminActorId, true);
    logAudit('admin', 'admin:claimed', 'First-run admin password configured.');
    res.status(201).json({ token, ok: true });
  });

  router.post('/admin/login', rateLimit(60_000, 12, 'admin_login'), (req, res) => {
    const lockKey = `admin-pw:${req.ip || 'ip'}`;
    const lockedSec = checkLoginLockout(lockKey);
    if (lockedSec > 0) {
      res.status(429).json({
        error: `Admin unlock temporarily locked for ${Math.ceil(lockedSec / 60)} min due to failed attempts.`,
      });
      return;
    }
    const db = readDb();
    const envPinConfigured = Boolean(process.env.MU_ADMIN_PIN && process.env.MU_ADMIN_PIN.trim());
    const dbPinHash = db.settings.adminPinHash || null;
    const pinConfigured = envPinConfigured || Boolean(dbPinHash);

    const envPwConfigured = Boolean(process.env.MU_ADMIN_PASSWORD && process.env.MU_ADMIN_PASSWORD.trim());
    const dbPwHash = db.settings.adminClaimedHash || null;
    const pwConfigured = envPwConfigured || Boolean(dbPwHash);

    if (!pinConfigured && !pwConfigured) {
      res.status(403).json({ error: 'Admin Access PIN and Password are not configured yet.' });
      return;
    }

    const pin = sanitizeText(req.body?.pin, 12).replace(/\s+/g, '');
    const password = String(req.body?.password || '');

    if (pinConfigured && !pin) {
      res.status(400).json({ error: 'Access PIN code is required along with Admin Password.' });
      return;
    }
    if (pwConfigured && !password) {
      res.status(400).json({ error: 'Admin Password is required along with Access PIN code.' });
      return;
    }

    const pinOk = !pinConfigured
      ? true
      : envPinConfigured
        ? verifyEnvAdminPin(pin)
        : verifyPassword(pin, dbPinHash);
    const pwOk = !pwConfigured
      ? true
      : dbPwHash
        ? verifyPassword(password.trim(), dbPwHash)
        : verifyEnvAdminPassword(password);

    if (!pinOk || !pwOk) {
      const fail = recordLoginFailure(lockKey);
      logAudit('admin', 'admin:login_denied', 'Failed admin Access PIN + Password verification attempt.');
      res.status(fail.locked ? 429 : 401).json({
        error: fail.locked
          ? 'Too many incorrect attempts. Admin access locked for 10 minutes.'
          : `Incorrect Access PIN or Admin Password. (${fail.remaining} attempts left)`,
      });
      return;
    }
    clearLoginFailures(lockKey);
    const adminActorId = db.users[0]?.id || 'usr_system_admin';
    const token = createSession(adminActorId, true);
    logAudit('admin', 'admin:login', 'Admin console unlocked via Access PIN + Password.');
    res.json({ token, ok: true });
  });

  router.get('/admin/overview', requireAdmin, (_req, res) => {
    const db = readDb();
    const storageInfo = getStorageUsageMb();
    const userMap = getUserMap();
    const tickets = (db.supportTickets || []).map((t) => {
      const u = userMap.get(t.userId);
      return {
        ...t,
        category: t.category || 'support',
        severity: t.severity || 'medium',
        user: u ? toPublicUser(u, null) : null,
      };
    });
    const alerts = db.adminAlerts || [];
    const enrichedUsers = db.users.map((u) => {
      const risk = computeFakeAccountRisk(u, db);
      const commentsCount =
        db.videos.reduce((s, v) => s + v.comments.filter((c) => c.authorId === u.id).length, 0) +
        db.reels.reduce((s, r) => s + r.comments.filter((c) => c.authorId === u.id).length, 0) +
        db.posts.reduce((s, p) => s + p.comments.filter((c) => c.authorId === u.id).length, 0);
      const likesCount =
        db.videos.filter((v) => v.likes.includes(u.id)).length +
        db.reels.filter((r) => r.likes.includes(u.id)).length +
        db.posts.filter((p) => p.likes.includes(u.id)).length;
      const subscriptionsCount = db.memberships.filter((m) => m.memberId === u.id && m.status === 'active').length;
      const flaggedCount =
        db.videos.filter((v) => v.authorId === u.id && v.isAdultFlagged).length +
        db.reels.filter((r) => r.authorId === u.id && r.isAdultFlagged).length +
        db.posts.filter((p) => p.authorId === u.id && p.isAdultFlagged).length;
      return {
        ...toPublicUser(u, null),
        email: u.email,
        riskScore: risk.score,
        riskLevel: risk.level,
        riskFlags: risk.flags,
        commentsCount,
        likesCount,
        subscriptionsCount,
        flaggedCount,
        idVerification: u.idVerification || { status: 'none' },
      };
    });
    const totalComments =
      db.videos.reduce((s, v) => s + (v.comments || []).length, 0) +
      db.reels.reduce((s, r) => s + (r.comments || []).length, 0) +
      db.posts.reduce((s, p) => s + (p.comments || []).length, 0);
    res.json({
      metrics: {
        users: db.users.length,
        videos: db.videos.length,
        reels: db.reels.length,
        stories: db.stories.length,
        posts: db.posts.length,
        messages: db.messages.length,
        comments: totalComments,
        liveNow: db.liveStreams.filter((l) => l.status === 'live').length,
        openReports: db.reports.filter((r) => r.status === 'open').length,
        openAlerts: alerts.filter((a) => a.status === 'open').length,
        openBugs: tickets.filter((t) => t.category === 'bug' && t.status === 'open').length,
        openComplaints: tickets.filter((t) => t.category === 'complaint' && t.status === 'open').length,
        pendingVerifications: db.users.filter((u) => u.idVerification?.status === 'pending').length,
        frozenUsers: db.users.filter((u) => u.frozen).length,
        highRiskUsers: enrichedUsers.filter((u) => u.riskLevel === 'high').length,
        onlineSockets: getOnlineUserIds().length,
      },
      storage: storageInfo,
      server: {
        nodeVersion: process.version,
        platform: process.platform,
        memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        uptimeSec: Math.round(process.uptime()),
      },
      users: enrichedUsers,
      alerts: alerts.slice(0, 80),
      tickets,
      reports: db.reports,
      videos: db.videos,
      reels: db.reels,
      posts: db.posts,
      stories: db.stories,
      settings: {
        platformName: db.settings.platformName,
        allowRegistrations: db.settings.allowRegistrations,
        maxUploadMb: db.settings.maxUploadMb,
        maintenanceMode: db.settings.maintenanceMode,
        defaultLanguage: db.settings.defaultLanguage,
        indianPrivacyNoticeEnabled: db.settings.indianPrivacyNoticeEnabled,
      },
      auditLogs: db.auditLogs.slice(0, 60),
    });
  });

  // Full activity inspector for any follower/user (comments, likes, subscriptions, followers, flagged content)
  router.get('/admin/users/:id/activity', requireAdmin, (req, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const comments = [
      ...(db.videos || []).flatMap((v) =>
        (v.comments || [])
          .filter((c) => c.authorId === user.id)
          .map((c) => ({ ...c, targetType: 'video', targetId: v.id, targetTitle: v.title || 'Untitled' }))
      ),
      ...(db.reels || []).flatMap((r) =>
        (r.comments || [])
          .filter((c) => c.authorId === user.id)
          .map((c) => ({ ...c, targetType: 'reel', targetId: r.id, targetTitle: (r.caption || 'Reel').slice(0, 50) }))
      ),
      ...(db.posts || []).flatMap((p) =>
        (p.comments || [])
          .filter((c) => c.authorId === user.id)
          .map((c) => ({ ...c, targetType: 'post', targetId: p.id, targetTitle: (p.text || 'Post').slice(0, 50) }))
      ),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const likes = [
      ...(db.videos || []).filter((v) => (v.likes || []).includes(user.id)).map((v) => ({ targetType: 'video', targetId: v.id, title: v.title || 'Untitled' })),
      ...(db.reels || []).filter((r) => (r.likes || []).includes(user.id)).map((r) => ({ targetType: 'reel', targetId: r.id, title: (r.caption || 'Reel').slice(0, 50) })),
      ...(db.posts || []).filter((p) => (p.likes || []).includes(user.id)).map((p) => ({ targetType: 'post', targetId: p.id, title: (p.text || 'Post').slice(0, 50) })),
    ];

    const subscriptions = (db.memberships || [])
      .filter((m) => m.memberId === user.id)
      .map((m) => ({
        ...m,
        creatorName: userMap.get(m.creatorId)?.displayName || m.creatorId,
      }));

    const followers = (user.followers || [])
      .map((id) => userMap.get(id))
      .filter((x): x is UserRecord => Boolean(x))
      .map((x) => toPublicUser(x, null));

    const following = (user.following || [])
      .map((id) => userMap.get(id))
      .filter((x): x is UserRecord => Boolean(x))
      .map((x) => toPublicUser(x, null));

    const flaggedUploads = [
      ...(db.videos || []).filter((v) => v.authorId === user.id && v.isAdultFlagged).map((v) => ({ type: 'video', id: v.id, title: v.title || 'Untitled', reason: v.moderationReason })),
      ...(db.reels || []).filter((r) => r.authorId === user.id && r.isAdultFlagged).map((r) => ({ type: 'reel', id: r.id, title: (r.caption || 'Reel').slice(0, 50), reason: r.moderationReason })),
      ...(db.posts || []).filter((p) => p.authorId === user.id && p.isAdultFlagged).map((p) => ({ type: 'post', id: p.id, title: (p.text || 'Post').slice(0, 50), reason: p.moderationReason })),
    ];

    const userMessages = (db.messages || [])
      .filter((m) => m.senderId === user.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 50)
      .map((m) => {
        const conv = db.conversations.find((c) => c.id === m.conversationId);
        return {
          ...m,
          conversationName: conv?.isGroup ? conv.name : 'Direct Message',
        };
      });

    res.json({
      user: {
        ...toPublicUser(user, null),
        email: user.email,
        dateOfBirth: user.dateOfBirth || null,
        idVerification: user.idVerification || { status: 'none' },
        risk: computeFakeAccountRisk(user, db),
      },
      comments,
      likes,
      subscriptions,
      followers,
      following,
      flaggedUploads,
      messages: userMessages,
    });
  });

  // Admin: Edit any user profile/account fields directly
  router.patch('/admin/users/:id', requireAdmin, (req, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const b = req.body || {};
    if (typeof b.displayName === 'string' && sanitizeText(b.displayName, 50)) {
      user.displayName = sanitizeText(b.displayName, 50);
    }
    if (typeof b.bio === 'string') {
      user.bio = sanitizeText(b.bio, 300);
    }
    if (typeof b.isVerified === 'boolean') user.isVerified = b.isVerified;
    if (typeof b.emailVerified === 'boolean') user.emailVerified = b.emailVerified;
    if (typeof b.ageVerified18Plus === 'boolean') user.ageVerified18Plus = b.ageVerified18Plus;
    if (typeof b.suspended === 'boolean') user.suspended = b.suspended;
    if (typeof b.frozen === 'boolean') {
      user.frozen = b.frozen;
      user.frozenReason = b.frozen ? sanitizeText(b.frozenReason, 200) || 'Frozen by admin.' : null;
      user.frozenAt = b.frozen ? new Date().toISOString() : null;
    }
    if (typeof b.monetizationEnabled === 'boolean') user.monetizationEnabled = b.monetizationEnabled;
    if (Number.isFinite(Number(b.membershipPriceInr))) {
      user.membershipPriceInr = Math.max(0, Math.min(99999, Math.round(Number(b.membershipPriceInr))));
    }
    if (b.premiumTier === 'free' || b.premiumTier === 'plus' || b.premiumTier === 'one') {
      user.premiumTier = b.premiumTier;
    }
    if (b.accountType === 'personal' || b.accountType === 'creator' || b.accountType === 'business') {
      user.accountType = b.accountType;
      user.isCreator = b.accountType !== 'personal';
    }
    writeDb(db);
    logAudit('admin', 'user:edit', `Admin updated profile/settings for @${user.username}`);
    res.json({
      ok: true,
      user: {
        ...toPublicUser(user, null),
        email: user.email,
        idVerification: user.idVerification || { status: 'none' },
      },
    });
  });

  // Admin: View, search, edit, and delete all chat messages across platform
  router.get('/admin/messages', requireAdmin, (req, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const convMap = new Map(db.conversations.map((c) => [c.id, c]));
    const q = sanitizeText(req.query.q, 100).toLowerCase();
    const list = [...db.messages]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((m) => {
        const sender = userMap.get(m.senderId);
        const conv = convMap.get(m.conversationId);
        return {
          ...m,
          senderName: sender?.displayName || 'Unknown',
          senderUsername: sender?.username || 'unknown',
          conversationName: conv?.isGroup ? conv.name : 'Direct Message',
          isGroup: Boolean(conv?.isGroup),
        };
      })
      .filter((m) =>
        !q ||
        m.text.toLowerCase().includes(q) ||
        m.senderUsername.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        m.conversationName.toLowerCase().includes(q)
      )
      .slice(0, 150);
    res.json({ messages: list });
  });

  router.patch('/admin/messages/:id', requireAdmin, (req, res) => {
    const db = readDb();
    const msg = db.messages.find((m) => m.id === req.params.id);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (typeof req.body?.text === 'string') {
      const next = sanitizeText(req.body.text, 1500);
      if (!next) return res.status(400).json({ error: 'Message text cannot be empty.' });
      msg.text = next;
      msg.editedAt = new Date().toISOString();
    }
    if (typeof req.body?.deleted === 'boolean') {
      msg.deleted = req.body.deleted;
      if (req.body.deleted) {
        msg.text = '[Removed by Me&U Moderation]';
        msg.mediaUrl = null;
      }
    }
    writeDb(db);
    const conv = db.conversations.find((c) => c.id === msg.conversationId);
    if (conv) broadcastToConversation(conv.participantIds, { type: 'chat:edit', message: msg });
    logAudit('admin', 'message:edit', `Moderated message ${msg.id}`);
    res.json({ ok: true, message: msg });
  });

  router.delete('/admin/messages/:id', requireAdmin, (req, res) => {
    const db = readDb();
    const msg = db.messages.find((m) => m.id === req.params.id);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    const conv = db.conversations.find((c) => c.id === msg.conversationId);
    db.messages = db.messages.filter((m) => m.id !== msg.id);
    writeDb(db);
    if (conv) broadcastToConversation(conv.participantIds, { type: 'chat:delete', message: { ...msg, deleted: true, text: '[Removed by Me&U Moderation]' } });
    logAudit('admin', 'message:delete', `Deleted message ${msg.id}`);
    res.json({ ok: true });
  });

  // Admin: View, edit, hide/unhide, and delete all comments across Videos, Reels, and Posts
  router.get('/admin/comments', requireAdmin, (req, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const q = sanitizeText(req.query.q, 100).toLowerCase();
    const filterHidden = req.query.hidden === 'true';
    const all = [
      ...db.videos.flatMap((v) =>
        (v.comments || []).map((c) => ({
          ...c,
          targetType: 'video' as const,
          contentId: v.id,
          contentTitle: v.title || 'Video',
          authorName: userMap.get(c.authorId)?.displayName || 'Unknown',
          authorUsername: userMap.get(c.authorId)?.username || 'unknown',
        }))
      ),
      ...db.reels.flatMap((r) =>
        (r.comments || []).map((c) => ({
          ...c,
          targetType: 'reel' as const,
          contentId: r.id,
          contentTitle: (r.caption || 'Reel').slice(0, 50),
          authorName: userMap.get(c.authorId)?.displayName || 'Unknown',
          authorUsername: userMap.get(c.authorId)?.username || 'unknown',
        }))
      ),
      ...db.posts.flatMap((p) =>
        (p.comments || []).map((c) => ({
          ...c,
          targetType: 'post' as const,
          contentId: p.id,
          contentTitle: (p.text || 'Post').slice(0, 50),
          authorName: userMap.get(c.authorId)?.displayName || 'Unknown',
          authorUsername: userMap.get(c.authorId)?.username || 'unknown',
        }))
      ),
    ]
      .filter((c) => (!filterHidden || c.hidden))
      .filter((c) => !q || c.text.toLowerCase().includes(q) || c.authorUsername.toLowerCase().includes(q) || c.contentTitle.toLowerCase().includes(q))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 200);
    res.json({ comments: all });
  });

  router.patch('/admin/comments/:type/:contentId/:commentId', requireAdmin, (req, res) => {
    const db = readDb();
    const { type, contentId, commentId } = req.params;
    const container =
      type === 'video'
        ? db.videos.find((x) => x.id === contentId)
        : type === 'reel'
          ? db.reels.find((x) => x.id === contentId)
          : type === 'post'
            ? db.posts.find((x) => x.id === contentId)
            : null;
    if (!container) return res.status(404).json({ error: 'Content not found.' });
    const comment = (container.comments || []).find((c) => c.id === commentId);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    if (typeof req.body?.text === 'string') {
      const next = sanitizeText(req.body.text, 500);
      if (!next) return res.status(400).json({ error: 'Comment text cannot be empty.' });
      comment.text = next;
    }
    if (typeof req.body?.hidden === 'boolean') comment.hidden = req.body.hidden;
    writeDb(db);
    logAudit('admin', `comment:edit:${type}`, `Updated comment ${commentId} on ${contentId}`);
    res.json({ ok: true, comment });
  });

  router.delete('/admin/comments/:type/:contentId/:commentId', requireAdmin, (req, res) => {
    const db = readDb();
    const { type, contentId, commentId } = req.params;
    const container =
      type === 'video'
        ? db.videos.find((x) => x.id === contentId)
        : type === 'reel'
          ? db.reels.find((x) => x.id === contentId)
          : type === 'post'
            ? db.posts.find((x) => x.id === contentId)
            : null;
    if (!container) return res.status(404).json({ error: 'Content not found.' });
    container.comments = (container.comments || []).filter((c) => c.id !== commentId);
    writeDb(db);
    logAudit('admin', `comment:delete:${type}`, `Deleted comment ${commentId} on ${contentId}`);
    res.json({ ok: true });
  });

  // Admin: Edit any Video / Reel / Post / Story content & moderation status
  router.patch('/admin/content/:type/:id', requireAdmin, (req, res) => {
    const db = readDb();
    const { type, id } = req.params;
    const b = req.body || {};
    const allowedMod = ['safe', 'blurred', 'blocked'] as const;
    if (type === 'video') {
      const item = db.videos.find((x) => x.id === id);
      if (!item) return res.status(404).json({ error: 'Video not found.' });
      if (typeof b.title === 'string' && sanitizeText(b.title, 100)) item.title = sanitizeText(b.title, 100);
      if (typeof b.description === 'string') item.description = sanitizeText(b.description, 5000);
      if (allowedMod.includes(b.moderationStatus)) {
        item.moderationStatus = b.moderationStatus;
        item.isAdultFlagged = b.moderationStatus !== 'safe';
      }
      if (['public', 'unlisted', 'private', 'scheduled'].includes(b.visibility)) item.visibility = b.visibility;
      writeDb(db);
      logAudit('admin', 'content:edit:video', `Updated video ${id}`);
      res.json({ ok: true, item });
      return;
    }
    if (type === 'reel') {
      const item = db.reels.find((x) => x.id === id);
      if (!item) return res.status(404).json({ error: 'Reel not found.' });
      if (typeof b.caption === 'string') item.caption = sanitizeText(b.caption, 2200);
      if (allowedMod.includes(b.moderationStatus)) {
        item.moderationStatus = b.moderationStatus;
        item.isAdultFlagged = b.moderationStatus !== 'safe';
      }
      if (['everyone', 'followers', 'close_friends', 'only_me'].includes(b.privacy)) item.privacy = b.privacy;
      writeDb(db);
      logAudit('admin', 'content:edit:reel', `Updated reel ${id}`);
      res.json({ ok: true, item });
      return;
    }
    if (type === 'post') {
      const item = db.posts.find((x) => x.id === id);
      if (!item) return res.status(404).json({ error: 'Post not found.' });
      if (typeof b.text === 'string' && sanitizeText(b.text, 1000)) item.text = sanitizeText(b.text, 1000);
      if (allowedMod.includes(b.moderationStatus)) {
        item.moderationStatus = b.moderationStatus;
        item.isAdultFlagged = b.moderationStatus !== 'safe';
      }
      writeDb(db);
      logAudit('admin', 'content:edit:post', `Updated post ${id}`);
      res.json({ ok: true, item });
      return;
    }
    if (type === 'story') {
      const item = db.stories.find((x) => x.id === id);
      if (!item) return res.status(404).json({ error: 'Story not found.' });
      if (typeof b.caption === 'string') item.caption = sanitizeText(b.caption, 300);
      if (allowedMod.includes(b.moderationStatus)) {
        item.moderationStatus = b.moderationStatus;
        item.isAdultFlagged = b.moderationStatus !== 'safe';
      }
      writeDb(db);
      logAudit('admin', 'content:edit:story', `Updated story ${id}`);
      res.json({ ok: true, item });
      return;
    }
    res.status(400).json({ error: 'Unknown content type.' });
  });

  router.post('/admin/users/:id/suspend', requireAdmin, (req, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    user.suspended = !user.suspended;
    writeDb(db);
    logAudit('admin', 'user:suspend', `${user.username} suspended=${user.suspended}`);
    res.json({ suspended: user.suspended });
  });

  router.post('/admin/users/:id/freeze', requireAdmin, (req, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const nextFrozen = typeof req.body?.frozen === 'boolean' ? req.body.frozen : !user.frozen;
    user.frozen = nextFrozen;
    user.frozenReason = nextFrozen ? sanitizeText(req.body?.reason, 200) || 'Temporarily frozen by admin moderation.' : null;
    user.frozenAt = nextFrozen ? new Date().toISOString() : null;
    writeDb(db);
    logAudit('admin', 'user:freeze', `${user.username} frozen=${user.frozen}`);
    res.json({ frozen: Boolean(user.frozen) });
  });

  router.delete('/admin/users/:id', requireAdmin, (req, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    if (user.role === 'admin') return res.status(403).json({ error: 'Cannot delete admin account.' });
    const uid = user.id;
    db.users = db.users.filter((u) => u.id !== uid);
    for (const u of db.users) {
      u.followers = u.followers.filter((id) => id !== uid);
      u.following = u.following.filter((id) => id !== uid);
      u.blockedUsers = u.blockedUsers.filter((id) => id !== uid);
    }
    db.sessions = db.sessions.filter((s) => s.userId !== uid);
    db.videos = db.videos.filter((v) => v.authorId !== uid);
    db.reels = db.reels.filter((r) => r.authorId !== uid);
    db.posts = db.posts.filter((p) => p.authorId !== uid);
    db.stories = db.stories.filter((s) => s.authorId !== uid);
    writeDb(db);
    logAudit('admin', 'user:delete', `Removed fake/flagged user ${user.username}`);
    res.json({ ok: true });
  });

  // Admin ID Verification Review
  router.post('/admin/verifications/:userId/review', requireAdmin, (req, res) => {
    const db = readDb();
    const user = db.users.find((u) => u.id === req.params.userId);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const decision = req.body?.decision === 'verified' ? 'verified' : 'rejected';
    user.idVerification = {
      ...(user.idVerification || {}),
      status: decision,
      note: sanitizeText(req.body?.note, 240),
      reviewedAt: new Date().toISOString(),
    };
    user.isVerified = decision === 'verified';
    if (Array.isArray(db.adminAlerts)) {
      for (const a of db.adminAlerts) {
        if (a.userId === user.id && a.type === 'id_verification' && a.status === 'open') {
          a.status = 'resolved';
        }
      }
    }
    writeDb(db);
    pushNotification(
      user.id,
      null,
      'system',
      decision === 'verified' ? 'ID Verified!' : 'ID Verification Update',
      decision === 'verified'
        ? 'Your Me&U identity badge is now verified.'
        : `Your ID verification could not be approved. ${user.idVerification.note || ''}`
    );
    logAudit('admin', 'verification:review', `${user.username} -> ${decision}`);
    res.json({ ok: true, isVerified: user.isVerified, idVerification: user.idVerification });
  });

  // Admin Bug Reports & Customer Complaints Management
  router.patch('/admin/tickets/:id', requireAdmin, (req, res) => {
    const db = readDb();
    const ticket = (db.supportTickets || []).find((t) => t.id === req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
    const allowedStatuses = ['open', 'in_progress', 'resolved', 'dismissed'] as const;
    if (allowedStatuses.includes(req.body?.status)) {
      ticket.status = req.body.status;
    }
    if (typeof req.body?.adminReply === 'string') {
      ticket.adminReply = sanitizeText(req.body.adminReply, 800);
    }
    writeDb(db);
    pushNotification(
      ticket.userId,
      null,
      'system',
      `${ticket.category === 'bug' ? 'Bug Report' : ticket.category === 'complaint' ? 'Complaint' : 'Support'} Updated`,
      `Status: ${ticket.status}${ticket.adminReply ? ` — ${ticket.adminReply.slice(0, 80)}` : ''}`
    );
    logAudit('admin', 'ticket:update', `${ticket.id} -> ${ticket.status}`);
    res.json({ ticket });
  });

  // Admin Alerts Resolve
  router.post('/admin/alerts/:id/resolve', requireAdmin, (req, res) => {
    const db = readDb();
    const alert = (db.adminAlerts || []).find((a) => a.id === req.params.id);
    if (!alert) return res.status(404).json({ error: 'Alert not found.' });
    alert.status = req.body?.status === 'reviewed' ? 'reviewed' : 'resolved';
    writeDb(db);
    res.json({ alert });
  });

  // AI Fake Account & Risk Analysis (Gemini server-side when valid key configured)
  router.post('/admin/ai/analyze-users', requireAdmin, async (_req, res) => {
    const db = readDb();
    const summaries = db.users.map((u) => {
      const risk = computeFakeAccountRisk(u, db);
      const commentsCount =
        db.videos.reduce((s, v) => s + v.comments.filter((c) => c.authorId === u.id).length, 0) +
        db.reels.reduce((s, r) => s + r.comments.filter((c) => c.authorId === u.id).length, 0) +
        db.posts.reduce((s, p) => s + p.comments.filter((c) => c.authorId === u.id).length, 0);
      const flaggedUploads =
        db.videos.filter((v) => v.authorId === u.id && v.isAdultFlagged).length +
        db.reels.filter((r) => r.authorId === u.id && r.isAdultFlagged).length +
        db.posts.filter((p) => p.authorId === u.id && p.isAdultFlagged).length;
      return {
        username: u.username,
        riskScore: risk.score,
        flags: risk.flags,
        followersCount: u.followers.length,
        commentsCount,
        flaggedUploads,
        idVerified: Boolean(u.isVerified),
      };
    });
    try {
      const analysis = await analyzeUsersWithAi(summaries);
      res.json({ engine: 'gemini', ...analysis });
    } catch {
      const highRisk = summaries.filter((s) => s.riskScore >= 60);
      const flagged = summaries.filter((s) => s.flaggedUploads > 0);
      res.json({
        engine: 'rules',
        summary: `Rule-based scan analyzed ${summaries.length} accounts: ${highRisk.length} high-risk account(s), ${flagged.length} with adult-flagged uploads.`,
        recommendedActions: [
          ...(flagged.length > 0 ? [`Review & remove flagged uploads from: ${flagged.map((x) => '@' + x.username).join(', ')}`] : []),
          ...(highRisk.length > 0 ? [`Inspect or suspend high-risk accounts: ${highRisk.map((x) => '@' + x.username).join(', ')}`] : ['All scanned accounts look healthy right now.']),
        ],
      });
    }
  });

  router.delete('/admin/content/:type/:id', requireAdmin, (req, res) => {
    const db = readDb();
    const { type, id } = req.params;
    let ownerId: string | null = null;
    let mediaUrlToRemove: string | null = null;
    if (type === 'video') {
      const target = db.videos.find((x) => x.id === id);
      ownerId = target?.authorId || null;
      mediaUrlToRemove = target?.mediaUrl || null;
      db.videos = db.videos.filter((x) => x.id !== id);
    } else if (type === 'reel') {
      const target = db.reels.find((x) => x.id === id);
      ownerId = target?.authorId || null;
      mediaUrlToRemove = target?.mediaUrl || null;
      db.reels = db.reels.filter((x) => x.id !== id);
    } else if (type === 'post') {
      const target = db.posts.find((x) => x.id === id);
      ownerId = target?.authorId || null;
      mediaUrlToRemove = target?.imageUrl || null;
      db.posts = db.posts.filter((x) => x.id !== id);
    } else if (type === 'story') {
      const target = db.stories.find((x) => x.id === id);
      ownerId = target?.authorId || null;
      mediaUrlToRemove = target?.mediaUrl || null;
      db.stories = db.stories.filter((x) => x.id !== id);
    } else {
      return res.status(400).json({ error: 'Unknown content type.' });
    }
    const mediaDeleted = deleteStoredMediaFile(mediaUrlToRemove);
    const unfrozen = ownerId ? tryAutoUnfreezeUser(db, ownerId) : false;
    writeDb(db);
    logAudit('admin', `content:delete:${type}`, `Removed ${id}${unfrozen ? ' (account unfrozen)' : ''}`);
    res.json({ ok: true, unfrozen, mediaDeleted });
  });

  router.post('/admin/reports/:id/resolve', requireAdmin, (req, res) => {
    const db = readDb();
    const report = db.reports.find((r) => r.id === req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found.' });
    report.status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
    report.resolvedBy = 'admin';
    report.resolvedAt = new Date().toISOString();
    writeDb(db);
    logAudit('admin', 'report:resolve', `${report.id} marked ${report.status}`);
    res.json(report);
  });

  router.patch('/admin/settings', requireAdmin, (req, res) => {
    const db = readDb();
    const b = req.body || {};
    if (typeof b.allowRegistrations === 'boolean') db.settings.allowRegistrations = b.allowRegistrations;
    if (typeof b.maintenanceMode === 'boolean') db.settings.maintenanceMode = b.maintenanceMode;
    if (typeof b.indianPrivacyNoticeEnabled === 'boolean') {
      db.settings.indianPrivacyNoticeEnabled = b.indianPrivacyNoticeEnabled;
    }
    if (Number.isFinite(Number(b.maxUploadMb))) {
      db.settings.maxUploadMb = Math.min(500, Math.max(10, Math.round(Number(b.maxUploadMb))));
    }
    writeDb(db);
    logAudit('admin', 'settings:update', 'Updated platform settings.');
    res.json({
      allowRegistrations: db.settings.allowRegistrations,
      maintenanceMode: db.settings.maintenanceMode,
      maxUploadMb: db.settings.maxUploadMb,
      indianPrivacyNoticeEnabled: db.settings.indianPrivacyNoticeEnabled,
    });
  });

  return router;
}
