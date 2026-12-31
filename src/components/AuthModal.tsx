import { useEffect, useRef, useState } from 'react';
import { X, Loader2, Smartphone, KeyRound, RefreshCw } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { PublicUser, UserSettings } from '../lib/types';

type Mode = 'login' | 'register' | 'forgot' | 'reset';
type AuthMethod = 'password' | 'mobile';

interface AuthResult {
  token: string;
  user: PublicUser;
  settings: UserSettings;
  emailVerified: boolean;
  email?: string;
  verificationPreviewToken?: string;
}

interface OAuthStatus {
  googleConfigured: boolean;
  appleConfigured: boolean;
  smsWebhookConfigured: boolean;
  redirectUriGoogle: string;
  redirectUriApple: string;
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M16.36 1.43c0 1.14-.42 2.2-1.25 3.16-.9.99-2.06 1.56-3.28 1.47-.14-1.12.39-2.26 1.18-3.1.85-.92 2.27-1.6 3.35-1.53zM20.5 17.1c-.55 1.26-.81 1.82-1.51 2.93-.98 1.54-2.36 3.45-4.08 3.47-1.52.02-1.92-.99-3.99-.98-2.07.01-2.51 1-4.04.98-1.72-.02-3.03-1.75-4.01-3.29C.16 15.93-.02 10.9 1.62 8.39c1.17-1.79 3.01-2.84 4.74-2.84 1.77 0 2.88.99 4.35.99 1.42 0 2.29-.99 4.34-.99 1.55 0 3.19.84 4.35 2.3-3.82 2.1-3.2 7.57.6 9.25z" />
    </svg>
  );
}

export function AuthModal({
  onClose,
  onSuccess,
  onOpenPrivacy,
  defaultMode = 'login',
}: {
  onClose: () => void;
  onSuccess: (payload: AuthResult) => void;
  onOpenPrivacy?: () => void;
  defaultMode?: 'login' | 'register';
}) {
  const [method, setMethod] = useState<AuthMethod>('password');
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [oauthStatus, setOauthStatus] = useState<OAuthStatus | null>(null);
  const [oauthBusy, setOauthBusy] = useState<'google' | 'apple' | null>(null);

  // Username / email + password state
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [resetToken, setResetToken] = useState('');

  const maxAdultDob = (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 18);
    return d.toISOString().slice(0, 10);
  })();

  // Mobile OTP state
  const [mobile, setMobile] = useState('');
  const [mobileStep, setMobileStep] = useState<'phone' | 'otp'>('phone');
  const [challengeId, setChallengeId] = useState('');
  const [mobileOtp, setMobileOtp] = useState('');
  const [mobileIsExisting, setMobileIsExisting] = useState(false);
  const [mobileMasked, setMobileMasked] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [mobileName, setMobileName] = useState('');
  const [mobileUsername, setMobileUsername] = useState('');

  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    fetch('/api/auth/oauth/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setOauthStatus(data as OAuthStatus);
      })
      .catch(() => {});
  }, []);

  const exchangeOAuthSession = async () => {
    const res = await fetch('/api/auth/oauth/exchange', {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || 'Could not complete sign-in session.');
    }
    const payload = (await res.json()) as AuthResult;
    setAuthToken(payload.token);
    onSuccess(payload);
  };

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        try {
          await exchangeOAuthSession();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Sign-in failed.');
        } finally {
          setOauthBusy(null);
        }
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setOauthBusy(null);
        setError(event.data.error || 'Sign-in cancelled or failed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, []);

  const startOAuth = async (provider: 'google' | 'apple') => {
    setError('');
    setInfo('');
    setOauthBusy(provider);
    try {
      const res = await fetch(`/api/auth/${provider}/url`, { credentials: 'include' });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string; redirectUri?: string };
      if (!res.ok || !data.url) {
        setOauthBusy(null);
        setError(
          data.error ||
            `${provider === 'google' ? 'Google' : 'Apple'} Sign-In is not configured yet.`
        );
        return;
      }

      const popup = window.open(data.url, `mu_${provider}_oauth`, 'width=540,height=680');
      if (!popup) {
        setOauthBusy(null);
        setError('Popup blocked. Please allow popups in your browser and try again.');
        return;
      }
      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setOauthBusy(null);
        // Handle strict COOP providers that sever window.opener
        try {
          await exchangeOAuthSession();
        } catch {
          // User closed popup manually without completing auth
        }
      }, 500);
    } catch (err) {
      setOauthBusy(null);
      setError(err instanceof Error ? err.message : 'Unable to start sign-in.');
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await apiRequest<AuthResult>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier, password }),
        });
        setAuthToken(res.token);
        onSuccess(res);
      } else if (mode === 'register') {
        const res = await apiRequest<AuthResult>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ username, displayName, email, password, dateOfBirth }),
        });
        setAuthToken(res.token);
        onSuccess(res);
      } else if (mode === 'forgot') {
        const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setInfo(res.message);
        setMode('reset');
      } else if (mode === 'reset') {
        const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email, token: resetToken, newPassword: password }),
        });
        setInfo(res.message);
        setIdentifier(email);
        setPassword('');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const requestMobileOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const res = await apiRequest<{
        challengeId: string;
        maskedMobile: string;
        isExistingUser: boolean;
        smsDelivery: 'sms_webhook' | 'preview';
        previewOtp?: string;
      }>('/api/auth/mobile/otp/request', {
        method: 'POST',
        body: JSON.stringify({ mobile }),
      });
      setChallengeId(res.challengeId);
      setMobileMasked(res.maskedMobile);
      setMobileIsExisting(res.isExistingUser);
      setPreviewOtp(res.previewOtp || null);
      setMobileOtp('');
      setMobileStep('otp');
      setInfo(
        res.smsDelivery === 'sms_webhook'
          ? `6-digit OTP sent to ${res.maskedMobile}. Valid for 5 minutes.`
          : `6-digit OTP generated for ${res.maskedMobile}. Live SMS gateway is not connected yet — use the preview code below.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const verifyMobileOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<AuthResult>('/api/auth/mobile/otp/verify', {
        method: 'POST',
        body: JSON.stringify({
          challengeId,
          otp: mobileOtp.replace(/\D/g, ''),
          displayName: mobileIsExisting ? undefined : mobileName.trim() || undefined,
          username: mobileIsExisting ? undefined : mobileUsername.trim() || undefined,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-md my-auto rounded-3xl mu-glass-elevated bg-white/95 dark:bg-[#110F22]/95 border border-slate-200 dark:border-white/10 shadow-2xl p-6 sm:p-7 relative mu-enter">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-5">
          <div className="flex items-center gap-3">
            <img
              src="/mu-app-icon.jpg"
              alt="Me&U Logo"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-[14px] object-cover shadow-sm shrink-0"
            />
            <p className="mu-brand-wordmark text-[28px] leading-none">
              Me<span className="mu-brand-amp">&amp;</span>U
            </p>
          </div>
          <h2 className="text-lg font-semibold mt-1.5 text-slate-900 dark:text-white">
            {method === 'mobile'
              ? mobileStep === 'otp'
                ? 'Verify Mobile OTP'
                : 'Continue with Mobile'
              : mode === 'login'
                ? 'Sign in to your account'
                : mode === 'register'
                  ? 'Create your Me&U account'
                  : mode === 'forgot'
                    ? 'Recover your password'
                    : 'Set a new password'}
          </h2>
        </div>

        {/* Social Sign-In: Google & Apple */}
        <div className="grid grid-cols-2 gap-2.5 mb-4">
          <button
            type="button"
            disabled={oauthBusy !== null}
            onClick={() => startOAuth('google')}
            className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-white dark:bg-white/[0.06] hover:bg-slate-50 dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-900 dark:text-white transition-colors disabled:opacity-60"
          >
            {oauthBusy === 'google' ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
            <span>Google</span>
          </button>
          <button
            type="button"
            disabled={oauthBusy !== null}
            onClick={() => startOAuth('apple')}
            className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-900 dark:bg-white hover:opacity-90 text-xs font-semibold text-white dark:text-slate-900 transition-opacity disabled:opacity-60"
          >
            {oauthBusy === 'apple' ? <Loader2 className="w-4 h-4 animate-spin" /> : <AppleIcon />}
            <span>Apple</span>
          </button>
        </div>

        {oauthStatus && (!oauthStatus.googleConfigured || !oauthStatus.appleConfigured) && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3 text-center">
            {!oauthStatus.googleConfigured && !oauthStatus.appleConfigured
              ? 'Google & Apple OAuth require provider secrets in Settings → Secrets. Mobile OTP & Username login work right now.'
              : !oauthStatus.googleConfigured
                ? 'Google OAuth needs GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.'
                : 'Apple OAuth needs APPLE_CLIENT_ID / APPLE_CLIENT_SECRET.'}
          </p>
        )}

        <div className="flex items-center gap-3 mb-4">
          <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">or</span>
          <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
        </div>

        {/* Switch between Username/Password and Mobile OTP */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 mb-4">
          <button
            type="button"
            onClick={() => { setMethod('password'); setError(''); setInfo(''); }}
            className={`flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              method === 'password'
                ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Username / Pass
          </button>
          <button
            type="button"
            onClick={() => { setMethod('mobile'); setError(''); setInfo(''); }}
            className={`flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              method === 'mobile'
                ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Mobile OTP
          </button>
        </div>

        {method === 'password' ? (
          <>
            {(mode === 'login' || mode === 'register') && (
              <div className="flex items-center gap-4 border-b border-slate-200 dark:border-white/10 mb-4 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(''); }}
                  className={`pb-2 border-b-2 transition-colors ${
                    mode === 'login' ? 'border-violet-500 text-violet-600 dark:text-white' : 'border-transparent text-slate-500'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('register'); setError(''); }}
                  className={`pb-2 border-b-2 transition-colors ${
                    mode === 'register' ? 'border-violet-500 text-violet-600 dark:text-white' : 'border-transparent text-slate-500'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            <form onSubmit={handlePasswordSubmit} className="space-y-3">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Display name</label>
                    <input
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Riya Sharma"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Username</label>
                    <input
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="riya.creates"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Date of birth <span className="text-rose-500 font-semibold">(18+ only)</span>
                    </label>
                    <input
                      required
                      type="date"
                      max={maxAdultDob}
                      value={dateOfBirth}
                      onChange={(e) => setDateOfBirth(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Me&amp;U accounts are strictly restricted to adults aged 18 and above.
                    </p>
                  </div>
                </>
              )}

              {mode === 'login' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Username or email</label>
                  <input
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="username or you@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {(mode === 'register' || mode === 'forgot' || mode === 'reset') && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Email address</label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {mode === 'reset' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Recovery token</label>
                  <input
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-mono text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {mode !== 'forgot' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {mode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
              {info && <p className="text-xs text-cyan-600 dark:text-cyan-400 break-all">{info}</p>}

              <button
                disabled={busy}
                type="submit"
                className="w-full py-2.5 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 hover:opacity-95 transition-opacity flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {mode === 'login' && 'Sign In'}
                {mode === 'register' && 'Create Account'}
                {mode === 'forgot' && 'Generate Recovery Token'}
                {mode === 'reset' && 'Update Password'}
              </button>
            </form>
          </>
        ) : mobileStep === 'phone' ? (
          <form onSubmit={requestMobileOtp} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Mobile number
              </label>
              <div className="relative">
                <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  required
                  type="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+91 9876543210"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-mono-num text-slate-900 dark:text-white"
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Existing users sign in automatically; new numbers create an Me&amp;U account.
              </p>
            </div>

            {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

            <button
              disabled={busy}
              type="submit"
              className="w-full py-2.5 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 hover:opacity-95 transition-opacity flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Send 6-Digit OTP
            </button>
          </form>
        ) : (
          <form onSubmit={verifyMobileOtp} className="space-y-3">
            {info && (
              <div className="rounded-xl p-3 bg-cyan-500/10 border border-cyan-500/20 text-xs text-cyan-700 dark:text-cyan-300 space-y-1">
                <p>{info}</p>
                {previewOtp && (
                  <p className="font-mono-num text-sm font-bold tracking-[0.25em] text-slate-900 dark:text-white">
                    OTP: {previewOtp}
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                6-digit OTP for {mobileMasked}
              </label>
              <input
                required
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={mobileOtp}
                onChange={(e) => setMobileOtp(e.target.value.replace(/\D/g, ''))}
                placeholder="• • • • • •"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-center text-lg tracking-[0.35em] font-mono-num text-slate-900 dark:text-white"
              />
            </div>

            {!mobileIsExisting && (
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  value={mobileName}
                  onChange={(e) => setMobileName(e.target.value)}
                  placeholder="Your name"
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                />
                <input
                  value={mobileUsername}
                  onChange={(e) => setMobileUsername(e.target.value)}
                  placeholder="Username (optional)"
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                />
              </div>
            )}

            {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

            <button
              disabled={busy || mobileOtp.length !== 6}
              type="submit"
              className="w-full py-2.5 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 hover:opacity-95 transition-opacity flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {mobileIsExisting ? 'Verify & Sign In' : 'Verify & Create Account'}
            </button>

            <div className="flex items-center justify-between text-xs pt-0.5">
              <button
                type="button"
                onClick={() => { setMobileStep('phone'); setPreviewOtp(null); setError(''); setInfo(''); }}
                className="text-slate-500 hover:opacity-80"
              >
                Change number
              </button>
              <button
                type="button"
                onClick={() => requestMobileOtp()}
                className="mu-accent-text inline-flex items-center gap-1 hover:underline"
              >
                <RefreshCw className="w-3 h-3" /> Resend OTP
              </button>
            </div>
          </form>
        )}

        <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          {method === 'password' && mode === 'login' ? (
            <button type="button" onClick={() => setMode('forgot')} className="hover:opacity-80">
              Forgot password?
            </button>
          ) : method === 'password' ? (
            <button type="button" onClick={() => setMode('login')} className="hover:opacity-80">
              Back to Sign In
            </button>
          ) : (
            <span>Protected by scrypt hashing</span>
          )}
          {onOpenPrivacy && (
            <button type="button" onClick={onOpenPrivacy} className="hover:opacity-80 underline underline-offset-2">
              Privacy Policy
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
