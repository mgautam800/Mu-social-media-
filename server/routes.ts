import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import { readDb, writeDb, defaultUserSettings, normalizeUserSettings, getStorageUsageMb } from './db.ts';
import type { CommentRecord, UserRecord } from './types.ts';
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
    res.json({
      status: 'ok',
      platform: db.settings.platformName,
      nodeVersion: process.version,
      databaseEngine: 'mu-atomic-json (Termux-compatible, Postgres-ready adapter)',
      onlineUsers: getOnlineUserIds().length,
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

    const verifyToken = generateToken(16);
    const palette = ['#7C3AED', '#EC4899', '#06B6D4', '#8B5CF6', '#2563EB'];
    const accentColor = palette[db.users.length % palette.length];
    const newUser = {
      id: generateId('usr'),
      username,
      displayName,
      email,
      passwordHash: hashPassword(password),
      role: 'user' as const,
      bio: sanitizeText(req.body?.bio, 240) || 'Creating and exploring on M&U.',
      avatarUrl: '',
      accentColor,
      isVerified: false,
      emailVerified: false,
      emailVerifyToken: verifyToken,
      passwordResetToken: null,
      passwordResetExpiresAt: null,
      suspended: false,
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
      title: 'Welcome to M&U',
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

  router.post('/auth/forgot-password', rateLimit(60_000, 10, 'forgot'), (req, res) => {
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const db = readDb();
    const user = db.users.find((u) => u.email === email && u.passwordHash !== null);
    if (!user) {
      res.json({ message: 'If an account matches that email, a recovery token has been created.' });
      return;
    }
    const resetToken = generateToken(8);
    user.passwordResetToken = resetToken;
    user.passwordResetExpiresAt = Date.now() + 30 * 60 * 1000;
    writeDb(db);
    res.json({
      message: 'Recovery token generated. Use it below to set a new password.',
      recoveryToken: resetToken,
    });
  });

  router.post('/auth/reset-password', rateLimit(60_000, 10, 'reset'), (req, res) => {
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const token = sanitizeText(req.body?.token, 80);
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    const db = readDb();
    const user = db.users.find(
      (u) =>
        u.email === email &&
        u.passwordResetToken === token &&
        u.passwordResetExpiresAt &&
        u.passwordResetExpiresAt > Date.now()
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
        title: plan === 'muOne' ? 'M&U One Monthly (Preview State)' : 'M&U Plus Monthly (Preview State)',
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

  // Support Tickets (Help Center)
  router.get('/support/tickets', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const list = (db.supportTickets || []).filter((t) => t.userId === req.authUser!.id);
    res.json({ tickets: list });
  });

  router.post('/support/tickets', requireAuth, rateLimit(60_000, 10, 'support_ticket'), (req: AuthedRequest, res) => {
    const subject = sanitizeText(req.body?.subject, 120);
    const message = sanitizeText(req.body?.message, 1500);
    if (!subject || !message) {
      res.status(400).json({ error: 'Subject and message are required.' });
      return;
    }
    const db = readDb();
    if (!Array.isArray(db.supportTickets)) db.supportTickets = [];
    const ticket = {
      id: generateId('tkt'),
      userId: req.authUser!.id,
      subject,
      message,
      status: 'open' as const,
      createdAt: new Date().toISOString(),
    };
    db.supportTickets.unshift(ticket);
    writeDb(db);
    res.status(201).json({ ticket });
  });

  // Downloadable Personal Data Export (Privacy Center)
  router.get('/profile/export', requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const me = db.users.find((u) => u.id === req.authUser!.id);
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    const payload = {
      exportedAt: new Date().toISOString(),
      platform: 'M&U (Me and You)',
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

  // Server-side M&U AI & AI Support Assistant (powered by Gemini Interactions API)
  router.post('/ai/assist', attachOptionalAuth, rateLimit(60_000, 20, 'ai_assist'), async (req: AuthedRequest, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'M&U AI is not configured yet. Please add GEMINI_API_KEY in AI Studio Settings > Secrets.',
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
          ? 'You are M&U AI Support Assistant for the M&U (Me and You) social media app. Help users concisely with account privacy, Close Friends, blocked users, notifications, creator tools, subscriptions, data export, and reporting issues. Answer in the same language the user writes in (English or Hindi/Hinglish). Never ask for passwords, OTPs, or API keys.'
          : 'You are M&U AI, a friendly creative assistant inside the M&U (Me and You) social media platform. Give concise, helpful answers for reel captions, video ideas, hashtags, titles, and everyday questions. Answer in the same language the user uses (English or Hindi/Hinglish).';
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
      const raw = err instanceof Error ? err.message : 'Unable to reach M&U AI right now.';
      const bodyStr = String((err as { body?: unknown })?.body || '');
      if (raw.includes('API_KEY_INVALID') || bodyStr.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || bodyStr.includes('PERMISSION_DENIED')) {
        res.status(503).json({
          error: 'Please check or select a valid Gemini API key in AI Studio Settings > Secrets to use M&U AI.',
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
      // Blocking removes follow relationships both ways (like Instagram)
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

  // ---------------- VIDEOS (YOUTUBE FEATURES) ----------------
  router.get('/videos', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const viewer = req.authUser;
    const category = sanitizeText(req.query.category, 40);
    const feed = sanitizeText(req.query.feed, 20);
    let list = [...db.videos];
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

  router.post('/videos', requireAuth, rateLimit(60_000, 15, 'create_video'), (req: AuthedRequest, res) => {
    const title = sanitizeText(req.body?.title, 120);
    if (!title) {
      res.status(400).json({ error: 'Video title is required.' });
      return;
    }
    const db = readDb();
    const mediaUrl = isSafeMediaUrl(req.body?.mediaUrl) ? req.body.mediaUrl : null;
    const thumbnailUrl = isSafeMediaUrl(req.body?.thumbnailUrl)
      ? req.body.thumbnailUrl
      : '/src/assets/images/hero_neon_tokyo_1798618021250.jpg';
    const video = {
      id: generateId('vid'),
      authorId: req.authUser!.id,
      title,
      description: sanitizeText(req.body?.description, 2000),
      category: sanitizeText(req.body?.category, 40) || 'Filmmaking',
      thumbnailUrl,
      mediaUrl,
      durationSec: Number.isFinite(Number(req.body?.durationSec)) ? Math.max(5, Math.round(Number(req.body.durationSec))) : 120,
      qualities: mediaUrl ? ['1080p', '720p', '480p'] : ['1080p', '720p'],
      subtitles: [],
      views: 0,
      likes: [],
      comments: [],
      copyrightStatus: 'clear' as const,
      monetized: Boolean(req.authUser!.monetizationEnabled),
      createdAt: new Date().toISOString(),
    };
    db.videos.unshift(video);
    writeDb(db);
    res.status(201).json({
      ...video,
      author: toPublicUser(req.authUser!, req.authUser!.id),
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
    writeDb(db);
    res.json({ ok: true });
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

  // ---------------- REELS (TIKTOK SHORT VIDEO) ----------------
  router.get('/reels', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const viewer = req.authUser;
    const includeDrafts = req.query.drafts === 'true' && viewer;
    let list = db.reels.filter((r) => {
      if (r.status === 'published') return true;
      return Boolean(includeDrafts && r.authorId === viewer!.id);
    });
    if (viewer && viewer.blockedUsers.length > 0) {
      list = list.filter((r) => !viewer.blockedUsers.includes(r.authorId));
    }
    res.json(
      list.map((r) => {
        const author = userMap.get(r.authorId);
        return {
          ...r,
          author: author ? toPublicUser(author, viewer?.id || null) : null,
          comments: serializeComments(r.comments, userMap, viewer, r.authorId),
          isLiked: viewer ? r.likes.includes(viewer.id) : false,
          isSaved: viewer ? viewer.savedReelIds.includes(r.id) : false,
        };
      })
    );
  });

  router.post('/reels', requireAuth, (req: AuthedRequest, res) => {
    const caption = sanitizeText(req.body?.caption, 500);
    if (!caption) return res.status(400).json({ error: 'Caption is required for a reel.' });
    const db = readDb();
    const rawTags: string = typeof req.body?.hashtags === 'string' ? req.body.hashtags : '';
    const hashtags = rawTags
      .split(/[\s,]+/)
      .map((t: string) => (t.startsWith('#') ? t : t ? `#${t}` : ''))
      .filter(Boolean)
      .slice(0, 12);
    const reel = {
      id: generateId('reel'),
      authorId: req.authUser!.id,
      caption,
      hashtags,
      audioTitle: sanitizeText(req.body?.audioTitle, 80) || `Original Audio — ${req.authUser!.displayName}`,
      coverUrl: isSafeMediaUrl(req.body?.coverUrl)
        ? req.body.coverUrl
        : '/src/assets/images/reel_street_dance_1798618022380.jpg',
      mediaUrl: isSafeMediaUrl(req.body?.mediaUrl) ? req.body.mediaUrl : null,
      trimStartSec: Math.max(0, Number(req.body?.trimStartSec) || 0),
      trimEndSec: Math.max(3, Number(req.body?.trimEndSec) || 30),
      status: req.body?.status === 'draft' ? ('draft' as const) : ('published' as const),
      likes: [],
      saves: [],
      views: 0,
      comments: [],
      createdAt: new Date().toISOString(),
    };
    db.reels.unshift(reel);
    writeDb(db);
    res.status(201).json({ ...reel, author: toPublicUser(req.authUser!, req.authUser!.id) });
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
    writeDb(db);
    res.json({ ok: true });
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

  router.post('/reels/:id/comments', requireAuth, (req: AuthedRequest, res) => {
    const text = sanitizeText(req.body?.text, 400);
    if (!text) return res.status(400).json({ error: 'Comment required.' });
    const db = readDb();
    const reel = db.reels.find((r) => r.id === req.params.id);
    if (!reel) return res.status(404).json({ error: 'Reel not found.' });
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

  // ---------------- STORIES (INSTAGRAM 24H) ----------------
  router.get('/stories', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const now = Date.now();
    const viewerId = req.authUser?.id || null;
    const active = db.stories.filter((s) => new Date(s.expiresAt).getTime() > now);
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

  router.post('/stories', requireAuth, (req: AuthedRequest, res) => {
    const caption = sanitizeText(req.body?.caption, 300);
    const mediaUrl = isSafeMediaUrl(req.body?.mediaUrl) ? req.body.mediaUrl : null;
    if (!caption && !mediaUrl) return res.status(400).json({ error: 'Add text or media for your story.' });
    const db = readDb();
    const now = Date.now();
    const story = {
      id: generateId('sty'),
      authorId: req.authUser!.id,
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
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 24 * 3600 * 1000).toISOString(),
    };
    db.stories.unshift(story);
    writeDb(db);
    res.status(201).json({ ...story, author: toPublicUser(req.authUser!, req.authUser!.id) });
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
      storyIds: Array.isArray(req.body?.storyIds) ? req.body.storyIds : [],
      createdAt: new Date().toISOString(),
    };
    db.highlights.unshift(hl);
    writeDb(db);
    res.status(201).json(hl);
  });

  // ---------------- COMMUNITY POSTS & POLLS ----------------
  router.get('/posts', attachOptionalAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const userMap = getUserMap();
    const viewer = req.authUser;
    const viewerId = viewer?.id || null;
    const list =
      viewer && viewer.blockedUsers.length > 0
        ? db.posts.filter((p) => !viewer.blockedUsers.includes(p.authorId))
        : db.posts;
    res.json(
      list.map((p) => ({
        ...p,
        author: userMap.get(p.authorId) ? toPublicUser(userMap.get(p.authorId)!, viewerId) : null,
        comments: serializeComments(p.comments, userMap, viewer, p.authorId),
        isLiked: viewerId ? p.likes.includes(viewerId) : false,
      }))
    );
  });

  router.post('/posts', requireAuth, (req: AuthedRequest, res) => {
    const text = sanitizeText(req.body?.text, 1000);
    if (!text) return res.status(400).json({ error: 'Post text is required.' });
    const db = readDb();
    const rawOptions = Array.isArray(req.body?.pollOptions) ? req.body.pollOptions : [];
    const pollOptions = rawOptions
      .map((label: unknown) => sanitizeText(label, 80))
      .filter(Boolean)
      .slice(0, 4)
      .map((label: string) => ({ id: generateId('opt'), label, votes: [] as string[] }));
    const post = {
      id: generateId('post'),
      authorId: req.authUser!.id,
      text,
      imageUrl: isSafeMediaUrl(req.body?.imageUrl) ? req.body.imageUrl : null,
      pollOptions,
      likes: [],
      comments: [],
      createdAt: new Date().toISOString(),
    };
    db.posts.unshift(post);
    writeDb(db);
    res.status(201).json({ ...post, author: toPublicUser(req.authUser!, req.authUser!.id) });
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
      createdBy: uid,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    db.conversations.unshift(conv);
    writeDb(db);
    res.status(201).json(conv);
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
    const activeMobile = envMobileConfigured ? envMobileRaw : db.settings.adminMobile || '';
    const pinConfigured = envPinConfigured || dbPinConfigured;
    const smsWebhookConfigured = Boolean(process.env.MU_SMS_WEBHOOK_URL && process.env.MU_SMS_WEBHOOK_URL.trim());

    res.json({
      envConfigured: envPasswordConfigured || envPinConfigured,
      envPasswordConfigured,
      envPinConfigured,
      claimed: Boolean(db.settings.adminClaimedHash) || dbPinConfigured,
      pinConfigured,
      needsClaim: !envPasswordConfigured && !pinConfigured,
      needsSetup: !pinConfigured,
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
    const normalizedMobile = normalizeMobile(rawMobile);
    if (!isValidAdminPin(pin)) {
      res.status(400).json({ error: 'Admin PIN must be 4 to 8 digits (numeric only).' });
      return;
    }
    if (!normalizedMobile) {
      res.status(400).json({ error: 'Please enter a valid 10–15 digit mobile number for OTP.' });
      return;
    }
    db.settings.adminPinHash = hashPassword(pin);
    db.settings.adminMobile = normalizedMobile;
    writeDb(db);
    const adminActorId = db.users[0]?.id || 'usr_system_admin';
    const token = createSession(adminActorId, true);
    logAudit('admin', 'admin:pin_setup', `Admin PIN and mobile (${maskMobile(normalizedMobile)}) configured.`);
    res.status(201).json({
      ok: true,
      token,
      maskedMobile: maskMobile(normalizedMobile),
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
      res.status(400).json({ error: 'Admin PIN and mobile number are not set up yet.' });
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
    const token = createSession(challenge.actorId, true);
    logAudit('admin', 'admin:login_otp', 'Admin Console unlocked via PIN + Mobile OTP.');
    res.json({ token, ok: true });
  });

  // Rotate Admin PIN and/or Mobile Number (requires active admin session)
  router.post('/admin/security/update', requireAdmin, (req, res) => {
    const db = readDb();
    const envPinConfigured = Boolean(process.env.MU_ADMIN_PIN && process.env.MU_ADMIN_PIN.trim());
    if (envPinConfigured) {
      res.status(403).json({ error: 'Admin PIN is managed by server environment secret MU_ADMIN_PIN.' });
      return;
    }
    const newPin = sanitizeText(req.body?.pin, 12).replace(/\s+/g, '');
    const rawMobile = sanitizeText(req.body?.mobile, 24);
    if (newPin) {
      if (!isValidAdminPin(newPin)) {
        res.status(400).json({ error: 'Admin PIN must be 4 to 8 numeric digits.' });
        return;
      }
      db.settings.adminPinHash = hashPassword(newPin);
    }
    if (rawMobile) {
      const normalized = normalizeMobile(rawMobile);
      if (!normalized) {
        res.status(400).json({ error: 'Enter a valid 10–15 digit mobile number.' });
        return;
      }
      db.settings.adminMobile = normalized;
    }
    writeDb(db);
    logAudit('admin', 'admin:pin_updated', `Admin PIN/mobile updated (${maskMobile(db.settings.adminMobile)}).`);
    res.json({ ok: true, maskedMobile: maskMobile(db.settings.adminMobile) });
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
    const envConfigured = Boolean(process.env.MU_ADMIN_PASSWORD && process.env.MU_ADMIN_PASSWORD.trim());
    if (!envConfigured) {
      res.status(403).json({ error: 'Use Admin PIN + Mobile OTP to unlock the Admin Console.' });
      return;
    }
    const password = String(req.body?.password || '');
    if (!verifyEnvAdminPassword(password)) {
      res.status(401).json({ error: 'Incorrect admin password.' });
      return;
    }
    const db = readDb();
    const adminActorId = db.users[0]?.id || 'usr_system_admin';
    const token = createSession(adminActorId, true);
    logAudit('admin', 'admin:login', 'Admin console session opened via env password.');
    res.json({ token, ok: true });
  });

  router.get('/admin/overview', requireAdmin, (_req, res) => {
    const db = readDb();
    const storageInfo = getStorageUsageMb();
    res.json({
      metrics: {
        users: db.users.length,
        videos: db.videos.length,
        reels: db.reels.length,
        stories: db.stories.length,
        posts: db.posts.length,
        liveNow: db.liveStreams.filter((l) => l.status === 'live').length,
        openReports: db.reports.filter((r) => r.status === 'open').length,
        onlineSockets: getOnlineUserIds().length,
      },
      storage: storageInfo,
      server: {
        nodeVersion: process.version,
        platform: process.platform,
        memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        uptimeSec: Math.round(process.uptime()),
      },
      users: db.users.map((u) => toPublicUser(u, null)),
      reports: db.reports,
      videos: db.videos,
      reels: db.reels,
      settings: {
        platformName: db.settings.platformName,
        allowRegistrations: db.settings.allowRegistrations,
        maxUploadMb: db.settings.maxUploadMb,
        maintenanceMode: db.settings.maintenanceMode,
        defaultLanguage: db.settings.defaultLanguage,
        indianPrivacyNoticeEnabled: db.settings.indianPrivacyNoticeEnabled,
      },
      auditLogs: db.auditLogs.slice(0, 40),
    });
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

  router.delete('/admin/content/:type/:id', requireAdmin, (req, res) => {
    const db = readDb();
    const { type, id } = req.params;
    if (type === 'video') db.videos = db.videos.filter((x) => x.id !== id);
    else if (type === 'reel') db.reels = db.reels.filter((x) => x.id !== id);
    else if (type === 'post') db.posts = db.posts.filter((x) => x.id !== id);
    else if (type === 'story') db.stories = db.stories.filter((x) => x.id !== id);
    else return res.status(400).json({ error: 'Unknown content type.' });
    writeDb(db);
    logAudit('admin', `content:delete:${type}`, `Removed ${id}`);
    res.json({ ok: true });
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
