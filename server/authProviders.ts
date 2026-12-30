import type { Express, Request, Response } from 'express';
import { readDb, writeDb, defaultUserSettings } from './db.ts';
import {
  createSession,
  dispatchSmsOtp,
  generateId,
  generateSixDigitOtp,
  generateToken,
  hashPassword,
  maskMobile,
  normalizeMobile,
  rateLimit,
  sanitizeText,
  toPublicUser,
  verifyPassword,
  logAudit,
} from './security.ts';
import {
  OAUTH_SESSION_COOKIE,
  STATE_COOKIE_NAME,
  consumeOAuthHandoff,
  consumeOAuthState,
  createOAuthHandoff,
  createOAuthState,
  createPkcePair,
  getRedirectUri,
  isAllowedOrigin,
  parseCookies,
  renderOAuthCallbackHtml,
  verifyAppleIdToken,
} from './oauthHelpers.ts';
import type { UserRecord } from './types.ts';

const MOBILE_OTP_TTL_MS = 5 * 60 * 1000;
const MAX_MOBILE_OTP_ATTEMPTS = 5;
const MAX_MOBILE_CHALLENGES = 2000;

interface MobileChallenge {
  otpHash: string;
  mobile: string;
  expiresAt: number;
  attempts: number;
}

const globalOtpStore = globalThis as typeof globalThis & {
  __muMobileOtpChallenges?: Map<string, MobileChallenge>;
};
const mobileChallenges = (globalOtpStore.__muMobileOtpChallenges ??= new Map());

function makeUniqueUsername(db: ReturnType<typeof readDb>, seed: string): string {
  const base = seed.toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 20) || 'member';
  const normalizedBase = base.length >= 3 ? base : `mu_${base}`;
  if (!db.users.some((u) => u.username === normalizedBase)) return normalizedBase;
  for (let i = 0; i < 20; i++) {
    const candidate = `${normalizedBase.slice(0, 18)}${Math.floor(100 + Math.random() * 900)}`;
    if (!db.users.some((u) => u.username === candidate)) return candidate;
  }
  return `mu_${Date.now().toString(36)}`;
}

function addWelcomeMembership(db: ReturnType<typeof readDb>, user: UserRecord, welcomeBody: string) {
  const lounge = db.conversations.find((c) => c.id === 'conv_creators');
  if (lounge && !lounge.participantIds.includes(user.id)) {
    lounge.participantIds.push(user.id);
  }
  db.notifications.unshift({
    id: generateId('ntf'),
    userId: user.id,
    actorId: null,
    type: 'system',
    title: 'Welcome to M&U',
    body: welcomeBody,
    read: false,
    createdAt: new Date().toISOString(),
  });
}

function findOrCreateOAuthUser(opts: {
  provider: 'google' | 'apple';
  providerSub: string;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
  avatarUrl?: string;
}): { user: UserRecord; error?: undefined } | { user?: undefined; error: string } {
  const db = readDb();
  const providerKey = `${opts.provider}:${opts.providerSub}`;
  let existing = db.users.find((u) => u.providerId === providerKey);
  if (!existing && opts.email && opts.emailVerified) {
    existing = db.users.find((u) => u.email === opts.email!.toLowerCase());
  }

  if (existing) {
    if (existing.suspended) {
      return { error: 'This account has been suspended by moderation.' };
    }
    let dirty = false;
    if (!existing.providerId) {
      existing.providerId = providerKey;
      existing.authProvider = opts.provider;
      dirty = true;
    }
    if (opts.emailVerified && !existing.emailVerified) {
      existing.emailVerified = true;
      dirty = true;
    }
    if (opts.avatarUrl && !existing.avatarUrl && opts.avatarUrl.startsWith('https://')) {
      existing.avatarUrl = opts.avatarUrl;
      dirty = true;
    }
    if (dirty) writeDb(db);
    return { user: existing };
  }

  if (!db.settings.allowRegistrations) {
    return { error: 'New registrations are currently paused by admin.' };
  }

  const emailValue = opts.email?.toLowerCase() || `${opts.provider}.${opts.providerSub.slice(0, 8)}@oauth.meandyou.app`;
  const displayName = sanitizeText(opts.displayName || emailValue.split('@')[0] || 'M&U Creator', 50);
  const username = makeUniqueUsername(db, displayName || emailValue.split('@')[0] || 'creator');
  const palette = ['#7C3AED', '#EC4899', '#06B6D4', '#8B5CF6', '#2563EB'];

  const newUser: UserRecord = {
    id: generateId('usr'),
    username,
    displayName,
    email: emailValue,
    passwordHash: null,
    mobile: null,
    mobileVerified: false,
    authProvider: opts.provider,
    providerId: providerKey,
    role: 'user',
    bio: 'Creating and exploring on M&U.',
    avatarUrl: opts.avatarUrl && opts.avatarUrl.startsWith('https://') ? opts.avatarUrl : '',
    accentColor: palette[db.users.length % palette.length],
    isVerified: false,
    emailVerified: Boolean(opts.emailVerified),
    emailVerifyToken: null,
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
    premiumTier: 'free',
  };

  db.users.push(newUser);
  addWelcomeMembership(
    db,
    newUser,
    `Signed in with ${opts.provider === 'google' ? 'Google' : 'Apple'}. Welcome to M&U (Me and You)!`
  );
  writeDb(db);
  logAudit(newUser.id, `auth:${opts.provider}_signup`, `Created account via ${opts.provider}`);
  return { user: newUser };
}

function getCookieBase(path: string, maxAgeMs: number) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path,
    maxAge: maxAgeMs,
  };
}

export function mountAuthProviders(app: Express) {
  // Status endpoint telling UI which OAuth providers and SMS gateway are configured
  app.get('/api/auth/oauth/status', (_req, res) => {
    const googleConfigured = Boolean(
      process.env['GOOGLE_CLIENT_ID']?.trim() && process.env['GOOGLE_CLIENT_SECRET']?.trim()
    );
    const appleConfigured = Boolean(
      process.env['APPLE_CLIENT_ID']?.trim() && process.env['APPLE_CLIENT_SECRET']?.trim()
    );
    const smsWebhookConfigured = Boolean(process.env['MU_SMS_WEBHOOK_URL']?.trim());
    res.json({
      googleConfigured,
      appleConfigured,
      smsWebhookConfigured,
      redirectUriGoogle: getRedirectUri('/auth/callback/google'),
      redirectUriApple: getRedirectUri('/auth/callback/apple'),
    });
  });

  // -------- GOOGLE OAUTH 2.0 (POPUP FLOW) --------
  app.get('/api/auth/google/url', rateLimit(60_000, 20, 'google_url'), (_req, res) => {
    const clientId = process.env['GOOGLE_CLIENT_ID']?.trim();
    const clientSecret = process.env['GOOGLE_CLIENT_SECRET']?.trim();
    if (!clientId || !clientSecret) {
      res.status(501).json({
        error: 'Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings → Secrets.',
        redirectUri: getRedirectUri('/auth/callback/google'),
      });
      return;
    }

    const { codeVerifier, codeChallenge } = createPkcePair();
    const { state, nonce } = createOAuthState('google', codeVerifier);

    res.cookie(STATE_COOKIE_NAME, nonce, getCookieBase('/auth/callback/google', 10 * 60 * 1000));

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback/google'),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });

    res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
  });

  app.get(['/auth/callback/google', '/auth/callback/google/'], async (req: Request, res: Response) => {
    const cookies = parseCookies(req);
    const stateNonce = cookies[STATE_COOKIE_NAME];
    res.clearCookie(STATE_COOKIE_NAME, getCookieBase('/auth/callback/google', 0));

    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;

    const check = consumeOAuthState('google', state, stateNonce);
    if (error || !code || !check.ok) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'google', error || 'Invalid or expired Google sign-in session.'));
      return;
    }

    try {
      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: process.env['GOOGLE_CLIENT_ID'] || '',
          client_secret: process.env['GOOGLE_CLIENT_SECRET'] || '',
          code,
          redirect_uri: getRedirectUri('/auth/callback/google'),
          ...(check.codeVerifier ? { code_verifier: check.codeVerifier } : {}),
        }),
        signal: AbortSignal.timeout(8000),
      });

      const tokenData = (await tokenResp.json()) as { access_token?: string; error_description?: string; error?: string };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Google token exchange failed');
      }

      const profileResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!profileResp.ok) throw new Error('Unable to read Google profile');
      const profile = (await profileResp.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      if (!profile.sub) throw new Error('Google profile missing identifier');

      const result = findOrCreateOAuthUser({
        provider: 'google',
        providerSub: profile.sub,
        email: profile.email,
        emailVerified: Boolean(profile.email_verified),
        displayName: profile.name,
        avatarUrl: profile.picture,
      });
      if (!result.user) {
        res.status(403).type('html').send(renderOAuthCallbackHtml(false, 'google', result.error));
        return;
      }

      const authToken = createSession(result.user.id, result.user.role === 'admin');
      const handoffSid = createOAuthHandoff(authToken, result.user.id, 'google');
      res.cookie(OAUTH_SESSION_COOKIE, handoffSid, getCookieBase('/', 5 * 60 * 1000));
      logAudit(result.user.id, 'auth:google_login', 'Signed in via Google OAuth.');
      res.type('html').send(renderOAuthCallbackHtml(true, 'google'));
    } catch (err) {
      console.error('Google OAuth callback error:', err);
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'google', 'Google sign-in failed.'));
    }
  });

  // -------- APPLE SIGN-IN OAUTH 2.0 (POPUP FLOW) --------
  app.get('/api/auth/apple/url', rateLimit(60_000, 20, 'apple_url'), (_req, res) => {
    const clientId = process.env['APPLE_CLIENT_ID']?.trim();
    const clientSecret = process.env['APPLE_CLIENT_SECRET']?.trim();
    if (!clientId || !clientSecret) {
      res.status(501).json({
        error: 'Apple Sign-In is not configured yet. Add APPLE_CLIENT_ID and APPLE_CLIENT_SECRET in Settings → Secrets.',
        redirectUri: getRedirectUri('/auth/callback/apple'),
      });
      return;
    }

    const { state, nonce } = createOAuthState('apple');
    res.cookie(STATE_COOKIE_NAME, nonce, getCookieBase('/auth/callback/apple', 10 * 60 * 1000));

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback/apple'),
      response_type: 'code',
      response_mode: 'form_post',
      scope: 'name email',
      state,
    });

    res.json({ url: `https://appleid.apple.com/auth/authorize?${params.toString()}` });
  });

  app.all(['/auth/callback/apple', '/auth/callback/apple/'], async (req: Request, res: Response) => {
    const cookies = parseCookies(req);
    const stateNonce = cookies[STATE_COOKIE_NAME];
    res.clearCookie(STATE_COOKIE_NAME, getCookieBase('/auth/callback/apple', 0));

    const payload = req.method === 'POST' ? (req.body as Record<string, unknown>) : (req.query as Record<string, unknown>);
    const error = typeof payload?.error === 'string' ? payload.error : undefined;
    const code = typeof payload?.code === 'string' ? payload.code : undefined;
    const state = typeof payload?.state === 'string' ? payload.state : undefined;

    const check = consumeOAuthState('apple', state, stateNonce);
    if (error || !code || !check.ok) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'apple', error || 'Invalid or expired Apple sign-in session.'));
      return;
    }

    try {
      const clientId = process.env['APPLE_CLIENT_ID'] || '';
      const tokenResp = await fetch('https://appleid.apple.com/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: process.env['APPLE_CLIENT_SECRET'] || '',
          code,
          redirect_uri: getRedirectUri('/auth/callback/apple'),
        }),
        signal: AbortSignal.timeout(8000),
      });

      const tokenData = (await tokenResp.json()) as { id_token?: string; error?: string };
      if (!tokenResp.ok || !tokenData.id_token) {
        throw new Error(tokenData.error || 'Apple token exchange failed');
      }

      const verified = await verifyAppleIdToken(tokenData.id_token, clientId);

      // Apple only sends the user's name on first-ever authorization
      let appleName: string | undefined;
      if (typeof payload?.user === 'string') {
        try {
          const parsedUser = JSON.parse(payload.user) as { name?: { firstName?: string; lastName?: string } };
          const combined = [parsedUser.name?.firstName, parsedUser.name?.lastName].filter(Boolean).join(' ').trim();
          if (combined) appleName = combined;
        } catch {
          // ignore optional name parse error
        }
      }

      const result = findOrCreateOAuthUser({
        provider: 'apple',
        providerSub: verified.sub,
        email: verified.email,
        emailVerified: Boolean(verified.emailVerified),
        displayName: appleName,
      });
      if (!result.user) {
        res.status(403).type('html').send(renderOAuthCallbackHtml(false, 'apple', result.error));
        return;
      }

      const authToken = createSession(result.user.id, result.user.role === 'admin');
      const handoffSid = createOAuthHandoff(authToken, result.user.id, 'apple');
      res.cookie(OAUTH_SESSION_COOKIE, handoffSid, getCookieBase('/', 5 * 60 * 1000));
      logAudit(result.user.id, 'auth:apple_login', 'Signed in via Apple OAuth.');
      res.type('html').send(renderOAuthCallbackHtml(true, 'apple'));
    } catch (err) {
      console.error('Apple OAuth callback error:', err);
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'apple', 'Apple sign-in failed.'));
    }
  });

  // Exchange single-use HttpOnly OAuth handoff cookie into in-memory Bearer token
  app.post('/api/auth/oauth/exchange', (req: Request, res: Response) => {
    if (req.headers.origin && !isAllowedOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const cookies = parseCookies(req);
    const sid = cookies[OAUTH_SESSION_COOKIE];
    res.clearCookie(OAUTH_SESSION_COOKIE, getCookieBase('/', 0));

    const entry = consumeOAuthHandoff(sid);
    if (!entry) {
      res.status(401).json({ error: 'No pending OAuth sign-in session found.' });
      return;
    }

    const db = readDb();
    const user = db.users.find((u) => u.id === entry.userId);
    if (!user || user.suspended) {
      res.status(403).json({ error: 'Account unavailable.' });
      return;
    }

    res.json({
      token: entry.authToken,
      user: toPublicUser(user, user.id),
      settings: user.settings,
      emailVerified: user.emailVerified,
      email: user.email,
      provider: entry.provider,
    });
  });

  // -------- MOBILE NUMBER + 6-DIGIT OTP SIGNUP & LOGIN --------
  app.post('/api/auth/mobile/otp/request', rateLimit(60_000, 10, 'mobile_otp_req'), async (req, res) => {
    const now = Date.now();
    for (const [id, ch] of mobileChallenges.entries()) {
      if (ch.expiresAt <= now) mobileChallenges.delete(id);
    }
    while (mobileChallenges.size >= MAX_MOBILE_CHALLENGES) {
      const oldest = mobileChallenges.keys().next().value;
      if (!oldest) break;
      mobileChallenges.delete(oldest);
    }

    const normalized = normalizeMobile(sanitizeText(req.body?.mobile, 24));
    if (!normalized) {
      res.status(400).json({ error: 'Enter a valid 10–15 digit mobile number.' });
      return;
    }

    const db = readDb();
    const existing = db.users.find((u) => normalizeMobile(u.mobile || '') === normalized);
    if (existing?.suspended) {
      res.status(403).json({ error: 'This account has been suspended by moderation.' });
      return;
    }

    const otpCode = generateSixDigitOtp();
    const challengeId = generateToken(16);
    mobileChallenges.set(challengeId, {
      otpHash: hashPassword(otpCode),
      mobile: normalized,
      expiresAt: now + MOBILE_OTP_TTL_MS,
      attempts: 0,
    });

    const smsDelivery = await dispatchSmsOtp(normalized, otpCode, 'login');
    res.json({
      ok: true,
      challengeId,
      maskedMobile: maskMobile(normalized),
      isExistingUser: Boolean(existing),
      expiresInSec: Math.round(MOBILE_OTP_TTL_MS / 1000),
      smsDelivery,
      ...(smsDelivery === 'preview' ? { previewOtp: otpCode } : {}),
    });
  });

  app.post('/api/auth/mobile/otp/verify', rateLimit(60_000, 15, 'mobile_otp_verify'), (req, res) => {
    const challengeId = sanitizeText(req.body?.challengeId, 80);
    const otp = sanitizeText(req.body?.otp, 10).replace(/\D/g, '');
    const challenge = mobileChallenges.get(challengeId);

    if (!challenge || challenge.expiresAt <= Date.now()) {
      mobileChallenges.delete(challengeId);
      res.status(401).json({ error: 'OTP expired or invalid. Please request a new OTP.' });
      return;
    }
    if (challenge.attempts >= MAX_MOBILE_OTP_ATTEMPTS) {
      mobileChallenges.delete(challengeId);
      res.status(429).json({ error: 'Too many wrong OTP attempts. Request a new OTP.' });
      return;
    }
    if (!verifyPassword(otp, challenge.otpHash)) {
      challenge.attempts += 1;
      const left = MAX_MOBILE_OTP_ATTEMPTS - challenge.attempts;
      if (left <= 0) mobileChallenges.delete(challengeId);
      res.status(401).json({
        error: left > 0 ? `Incorrect OTP. (${left} attempts left)` : 'Too many wrong attempts. Request a fresh OTP.',
      });
      return;
    }

    mobileChallenges.delete(challengeId);
    const db = readDb();
    let user = db.users.find((u) => normalizeMobile(u.mobile || '') === challenge.mobile);
    let isNewUser = false;

    if (user) {
      if (user.suspended) {
        res.status(403).json({ error: 'This account has been suspended by moderation.' });
        return;
      }
      if (!user.mobileVerified) {
        user.mobileVerified = true;
        writeDb(db);
      }
      logAudit(user.id, 'auth:mobile_login', `Signed in with mobile (${maskMobile(challenge.mobile)}).`);
    } else {
      if (!db.settings.allowRegistrations) {
        res.status(403).json({ error: 'New registrations are currently paused by admin.' });
        return;
      }
      isNewUser = true;
      const requestedName = sanitizeText(req.body?.displayName, 50);
      const requestedUsername = sanitizeText(req.body?.username, 30);
      const displayName = requestedName || `Member ${challenge.mobile.slice(-4)}`;
      const username = makeUniqueUsername(db, requestedUsername || `user_${challenge.mobile.slice(-4)}`);
      const palette = ['#7C3AED', '#EC4899', '#06B6D4', '#8B5CF6', '#2563EB'];

      user = {
        id: generateId('usr'),
        username,
        displayName,
        email: `m.${challenge.mobile}@mobile.meandyou.app`,
        passwordHash: null,
        mobile: challenge.mobile,
        mobileVerified: true,
        authProvider: 'mobile',
        providerId: null,
        role: 'user',
        bio: 'Creating and exploring on M&U.',
        avatarUrl: '',
        accentColor: palette[db.users.length % palette.length],
        isVerified: false,
        emailVerified: false,
        emailVerifyToken: null,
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
        premiumTier: 'free',
      };
      db.users.push(user);
      addWelcomeMembership(db, user, 'Your mobile number is verified. Welcome to M&U (Me and You)!');
      writeDb(db);
      logAudit(user.id, 'auth:mobile_signup', `Signed up with mobile (${maskMobile(challenge.mobile)}).`);
    }

    const token = createSession(user.id, user.role === 'admin');
    res.status(isNewUser ? 201 : 200).json({
      token,
      user: toPublicUser(user, user.id),
      settings: user.settings,
      emailVerified: user.emailVerified,
      email: user.email,
      isNewUser,
    });
  });
}
