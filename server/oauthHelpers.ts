import crypto from 'node:crypto';
import type { Request } from 'express';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const HANDOFF_TTL_MS = 5 * 60 * 1000;
const MAX_HANDOFFS = 1000;

interface PendingStateEntry {
  nonceHash: string;
  provider: 'google' | 'apple';
  codeVerifier?: string;
  expiresAt: number;
}

interface HandoffEntry {
  authToken: string;
  userId: string;
  provider: 'google' | 'apple';
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __muOAuthPendingStates?: Map<string, PendingStateEntry>;
  __muOAuthHandoffs?: Map<string, HandoffEntry>;
  __muAppleJwksCache?: { keys: JsonWebKeyWithKid[]; fetchedAt: number };
};

interface JsonWebKeyWithKid extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

const pendingStates = (globalStore.__muOAuthPendingStates ??= new Map());
const handoffs = (globalStore.__muOAuthHandoffs ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const OAUTH_SESSION_COOKIE = 'mu_oauth_session';

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath: '/auth/callback/google' | '/auth/callback/apple'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function createOAuthState(
  provider: 'google' | 'apple',
  codeVerifier?: string
): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    provider,
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  provider: 'google' | 'apple',
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { ok: boolean; codeVerifier?: string } {
  if (!incomingState || !cookieNonce) return { ok: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { ok: false };
  pendingStates.delete(incomingState); // Single-use
  if (entry.provider !== provider || entry.expiresAt <= Date.now()) {
    return { ok: false };
  }
  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const matches =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  if (!matches) return { ok: false };
  return { ok: true, codeVerifier: entry.codeVerifier };
}

export function createOAuthHandoff(
  authToken: string,
  userId: string,
  provider: 'google' | 'apple'
): string {
  const now = Date.now();
  for (const [k, v] of handoffs.entries()) {
    if (v.expiresAt <= now) handoffs.delete(k);
  }
  while (handoffs.size >= MAX_HANDOFFS) {
    const oldest = handoffs.keys().next().value;
    if (!oldest) break;
    handoffs.delete(oldest);
  }
  const sid = crypto.randomBytes(32).toString('hex');
  handoffs.set(sid, { authToken, userId, provider, expiresAt: now + HANDOFF_TTL_MS });
  return sid;
}

export function consumeOAuthHandoff(sid: string | undefined): HandoffEntry | null {
  if (!sid) return null;
  const entry = handoffs.get(sid);
  if (!entry) return null;
  handoffs.delete(sid); // Single-use handoff
  if (entry.expiresAt <= Date.now()) return null;
  return entry;
}

export function renderOAuthCallbackHtml(
  success: boolean,
  provider: 'google' | 'apple',
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider }
    : { type: 'OAUTH_AUTH_ERROR', provider, error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Sign in successful. This window will close automatically.'
    : 'Sign in could not be completed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>M&amp;U Sign In</title></head>
  <body style="font-family:system-ui,sans-serif;background:#080712;color:#f4f3fa;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

/**
 * Verifies an Apple ID token JWT signature against Apple's live JWKS keys
 * using Node's built-in crypto module (zero external dependencies).
 */
export async function verifyAppleIdToken(
  idToken: string,
  expectedClientId: string
): Promise<{ sub: string; email?: string; emailVerified?: boolean }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed Apple ID token');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    kid?: string;
    alg?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    iss?: string;
    aud?: string;
    exp?: number;
    sub?: string;
    email?: string;
    email_verified?: string | boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Apple token algorithm');
  }
  if (payload.iss !== 'https://appleid.apple.com') {
    throw new Error('Invalid Apple token issuer');
  }
  if (payload.aud !== expectedClientId) {
    throw new Error('Apple token audience mismatch');
  }
  if (!payload.exp || payload.exp * 1000 <= Date.now()) {
    throw new Error('Apple token has expired');
  }
  if (!payload.sub) {
    throw new Error('Apple token missing subject');
  }

  const now = Date.now();
  let keys = globalStore.__muAppleJwksCache?.keys;
  if (!keys || now - (globalStore.__muAppleJwksCache?.fetchedAt || 0) > 6 * 3600 * 1000) {
    const jwksRes = await fetch('https://appleid.apple.com/auth/keys', {
      signal: AbortSignal.timeout(5000),
    });
    if (!jwksRes.ok) throw new Error('Unable to fetch Apple public keys');
    const jwks = (await jwksRes.json()) as { keys?: JsonWebKeyWithKid[] };
    keys = jwks.keys || [];
    globalStore.__muAppleJwksCache = { keys, fetchedAt: now };
  }

  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Apple signing key not found');

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');
  const verified = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  if (!verified) throw new Error('Apple ID token signature verification failed');

  return {
    sub: payload.sub,
    email: typeof payload.email === 'string' ? payload.email.toLowerCase() : undefined,
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
  };
}
