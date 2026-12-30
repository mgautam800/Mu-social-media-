import crypto from 'node:crypto';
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

export function verifyEnvAdminPassword(candidate: string): boolean {
  const envPass = process.env.VYRO_ADMIN_PASSWORD;
  if (!envPass || !envPass.trim() || !candidate) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(envPass);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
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
    monetizationEnabled: user.monetizationEnabled,
    membershipPriceInr: user.membershipPriceInr,
    premiumTier: user.premiumTier,
    suspended: user.suspended,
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
