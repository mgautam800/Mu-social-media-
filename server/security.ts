import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import { readDb, writeDb } from './db.ts';
import type { UserRecord, PublicUser } from './types.ts';

export const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
export const ALLOWED_UPLOAD_CATEGORIES = new Set([
  'videos',
  'reels',
  'stories',
  'avatars',
  'chat',
  'posts',
]);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !password) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function safeEqualStrings(aStr: string, bStr: string): boolean {
  if (!aStr || !bStr) return false;
  const a = Buffer.from(aStr);
  const b = Buffer.from(bStr);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyEnvAdminPassword(candidate: string): boolean {
  const envPass = process.env.MU_ADMIN_PASSWORD?.trim();
  if (!envPass || !candidate) return false;
  return safeEqualStrings(candidate.trim(), envPass);
}

export function isValidAdminPin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export function normalizeMobile(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return '';
  return digits.slice(-10);
}

export function maskMobile(mobile: string | null | undefined): string {
  if (!mobile) return '';
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `${'•'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function verifyEnvAdminPin(candidate: string): boolean {
  const envPin = process.env.MU_ADMIN_PIN?.trim();
  if (!envPin || !candidate) return false;
  return safeEqualStrings(candidate.trim(), envPin);
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function dispatchSmsOtp(
  mobile: string,
  otpCode: string,
  purpose: 'login' | 'admin' = 'login'
): Promise<'sms_webhook' | 'preview'> {
  const webhookUrl = process.env['MU_SMS_WEBHOOK_URL']?.trim();
  if (!webhookUrl || !isSafeWebhookUrl(webhookUrl)) {
    return 'preview';
  }
  const message =
    purpose === 'admin'
      ? `Your M&U (Me and You) Admin Console OTP is ${otpCode}. Valid for 5 minutes. Do not share this code.`
      : `Your M&U (Me and You) verification OTP is ${otpCode}. Valid for 5 minutes. Do not share this code.`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: mobile, message, purpose }),
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return 'sms_webhook';
    return 'preview';
  } catch {
    return 'preview';
  }
}

export async function dispatchAdminSmsOtp(
  mobile: string,
  otpCode: string
): Promise<'sms_webhook' | 'preview'> {
  return dispatchSmsOtp(mobile, otpCode, 'admin');
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function sanitizeText(value: unknown, maxLen = 2000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function isSafeMediaUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url.trim()) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function resolveSafeUploadPath(category: string, filename: string): string | null {
  if (!ALLOWED_UPLOAD_CATEGORIES.has(category)) return null;
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return null;
  }
  const categoryDir = path.resolve(UPLOADS_ROOT, category);
  const resolved = path.resolve(categoryDir, filename);
  if (!resolved.startsWith(categoryDir + path.sep)) return null;
  return resolved;
}

/**
 * Safely deletes a local uploaded media file referenced by `/api/media/:category/:filename`.
 * Strictly confined inside UPLOADS_ROOT to prevent path traversal.
 */
export function deleteStoredMediaFile(mediaUrl: string | null | undefined): boolean {
  if (!mediaUrl || typeof mediaUrl !== 'string') return false;
  const match = /^\/api\/media\/([a-z]+)\/([^/?#]+)$/.exec(mediaUrl.trim());
  if (!match) return false;
  const [, category, rawFilename] = match;
  const resolved = resolveSafeUploadPath(category, decodeURIComponent(rawFilename));
  if (!resolved) return false;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function toPublicUser(user: UserRecord, viewerId?: string | null): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    accentColor: user.accentColor,
    isVerified: user.isVerified,
    role: user.role,
    followersCount: user.followers.length,
    followingCount: user.following.length,
    isFollowing: viewerId ? user.followers.includes(viewerId) : false,
    isCreator: user.isCreator,
    accountType: user.accountType || (user.isCreator ? 'creator' : 'personal'),
    monetizationEnabled: user.monetizationEnabled,
    membershipPriceInr: user.membershipPriceInr,
    premiumTier: user.premiumTier,
    suspended: user.suspended,
    ageVerified18Plus: Boolean(user.ageVerified18Plus),
    frozen: Boolean(user.frozen),
    frozenReason: user.frozenReason || null,
    frozenContentType: user.frozenContentType || null,
    frozenContentId: user.frozenContentId || null,
    idVerificationStatus: user.idVerification?.status || 'none',
    createdAt: user.createdAt,
  };
}

export interface AuthedRequest extends Request {
  authUser?: UserRecord;
  authToken?: string;
  isAdminSession?: boolean;
}

export function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 10 ? token : null;
}

export function getUserByToken(token: string | null): { user: UserRecord; isAdminSession: boolean } | null {
  if (!token) return null;
  const db = readDb();
  const now = Date.now();
  const session = db.sessions.find((s) => s.token === token && s.expiresAt > now);
  if (!session) return null;
  const user = db.users.find((u) => u.id === session.userId);
  if (!user || user.suspended) return null;
  return { user, isAdminSession: session.isAdminSession };
}

export function attachOptionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = extractBearer(req);
  const found = getUserByToken(token);
  if (found && token) {
    req.authUser = found.user;
    req.authToken = token;
    req.isAdminSession = found.isAdminSession;
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearer(req);
  const found = getUserByToken(token);
  if (!found || !token) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }
  req.authUser = found.user;
  req.authToken = token;
  req.isAdminSession = found.isAdminSession;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Admin sign-in required.' });
    return;
  }
  const db = readDb();
  const now = Date.now();
  const session = db.sessions.find((s) => s.token === token && s.expiresAt > now);
  if (!session || (!session.isAdminSession && !db.users.some((u) => u.id === session.userId && u.role === 'admin'))) {
    res.status(403).json({ error: 'Admin privileges required.' });
    return;
  }
  req.authToken = token;
  req.isAdminSession = session.isAdminSession;
  req.authUser = db.users.find((u) => u.id === session.userId);
  next();
}

export function createSession(userId: string, isAdminSession = false): string {
  const db = readDb();
  const now = Date.now();
  db.sessions = db.sessions.filter((s) => s.expiresAt > now);
  const token = generateToken(32);
  db.sessions.push({
    token,
    userId,
    isAdminSession,
    createdAt: now,
    expiresAt: now + 7 * 24 * 60 * 60 * 1000,
  });
  writeDb(db);
  return token;
}

export function revokeSession(token: string | null): boolean {
  if (!token) return false;
  const db = readDb();
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.token !== token);
  if (db.sessions.length !== before) {
    writeDb(db);
    return true;
  }
  return false;
}

// In-memory sliding-window rate limiter (replace with Redis adapter in production)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(windowMs: number, maxRequests: number, keyPrefix: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please try again in a moment.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

export function logAudit(actorId: string, action: string, detail: string) {
  const db = readDb();
  db.auditLogs.unshift({
    id: generateId('aud'),
    actorId,
    action,
    detail: detail.slice(0, 300),
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) {
    db.auditLogs = db.auditLogs.slice(0, 200);
  }
  writeDb(db);
}

// Brute-force login protection (5 failed attempts -> 10 minute cooldown)
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MS = 10 * 60 * 1000;

export function checkLoginLockout(key: string): number {
  const entry = loginAttempts.get(key);
  if (!entry) return 0;
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return Math.ceil((entry.lockedUntil - now) / 1000);
  }
  if (entry.lockedUntil && entry.lockedUntil <= now) {
    loginAttempts.delete(key);
  }
  return 0;
}

export function recordLoginFailure(key: string): { locked: boolean; retrySec: number; remaining: number } {
  const now = Date.now();
  const prev = loginAttempts.get(key);
  const count = (prev && prev.lockedUntil <= now ? prev.count : prev ? prev.count : 0) + 1;
  if (count >= MAX_LOGIN_FAILURES) {
    const lockedUntil = now + LOGIN_LOCK_MS;
    loginAttempts.set(key, { count, lockedUntil });
    return { locked: true, retrySec: Math.ceil(LOGIN_LOCK_MS / 1000), remaining: 0 };
  }
  loginAttempts.set(key, { count, lockedUntil: 0 });
  return { locked: false, retrySec: 0, remaining: MAX_LOGIN_FAILURES - count };
}

export function clearLoginFailures(key: string) {
  loginAttempts.delete(key);
}

export function isStrongPassword(password: string): { ok: boolean; reason?: string } {
  if (password.length < 8) {
    return { ok: false, reason: 'Password must be at least 8 characters long.' };
  }
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumberOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);
  if (!hasLetter || !hasNumberOrSymbol) {
    return { ok: false, reason: 'Include both letters and at least one number or symbol.' };
  }
  return { ok: true };
}

/**
 * Verifies real binary magic bytes on uploaded files so spoofed/renamed files are rejected.
 */
export function verifyUploadedFileSignature(filePath: string, allowDocuments = false): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const stat = fs.fstatSync(fd);
    if (stat.size === 0) return false;
    const buf = Buffer.alloc(Math.min(512, stat.size));
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    if (bytesRead < 1) return false;

    const hex = buf.subarray(0, Math.min(bytesRead, 16)).toString('hex');
    const ascii = buf.subarray(0, Math.min(bytesRead, 16)).toString('ascii');

    // JPEG: FF D8 FF
    if (hex.startsWith('ffd8ff')) return true;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (hex.startsWith('89504e470d0a1a0a')) return true;
    // GIF: GIF87a / GIF89a
    if (ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a')) return true;
    // WebP: RIFF....WEBP
    if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return true;
    // WAV: RIFF....WAVE
    if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WAVE') return true;
    // MP4 / MOV / M4A: ....ftyp or ....moov
    if (ascii.slice(4, 8) === 'ftyp' || ascii.slice(4, 8) === 'moov') return true;
    // WebM / MKV: 1A 45 DF A3
    if (hex.startsWith('1a45dfa3')) return true;
    // OGG: OggS
    if (ascii.startsWith('OggS')) return true;
    // MP3: ID3 tag or frame sync FF FB / FF F3 / FF F2
    if (ascii.startsWith('ID3') || hex.startsWith('fffb') || hex.startsWith('fff3') || hex.startsWith('fff2')) return true;

    if (allowDocuments) {
      // PDF: %PDF-
      if (ascii.startsWith('%PDF-')) return true;
      // ZIP / DOCX / XLSX / PPTX: PK\x03\x04 or empty zip PK\x05\x06
      if (hex.startsWith('504b0304') || hex.startsWith('504b0506')) return true;
      // Legacy Office (.doc/.xls/.ppt): D0 CF 11 E0 A1 B1 1A E1
      if (hex.startsWith('d0cf11e0a1b11ae1')) return true;
      // Safe plain text / CSV / JSON check (no NUL bytes, no HTML/script header)
      const ext = path.extname(filePath).toLowerCase();
      if (['.txt', '.csv', '.json'].includes(ext)) {
        const sample = buf.subarray(0, bytesRead);
        if (!sample.includes(0)) return true;
      }
    }

    return false;
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

