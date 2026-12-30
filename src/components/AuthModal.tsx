import { useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { PublicUser, UserSettings } from '../lib/types';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

interface AuthResult {
  token: string;
  user: PublicUser;
  settings: UserSettings;
  emailVerified: boolean;
  email?: string;
  verificationPreviewToken?: string;
}

export function AuthModal({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (payload: AuthResult) => void;
}) {
  const [mode, setMode] = useState<Mode>('register');
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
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
          body: JSON.stringify({ username, displayName, email, password }),
        });
        setAuthToken(res.token);
        onSuccess(res);
      } else if (mode === 'forgot') {
        const res = await apiRequest<{ message: string; recoveryToken?: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setInfo(res.recoveryToken ? `${res.message} Token: ${res.recoveryToken}` : res.message);
        if (res.recoveryToken) setResetToken(res.recoveryToken);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#110F22] border border-slate-200 dark:border-white/10 shadow-2xl p-6 sm:p-8 relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-6">
          <p className="font-display text-2xl font-bold tracking-tight bg-gradient-to-r from-violet-500 via-pink-500 to-cyan-400 bg-clip-text text-transparent">
            VYRO
          </p>
          <h2 className="text-xl font-semibold mt-2 text-slate-900 dark:text-white">
            {mode === 'login' && 'Sign in to your account'}
            {mode === 'register' && 'Create your VYRO account'}
            {mode === 'forgot' && 'Recover your password'}
            {mode === 'reset' && 'Set a new password'}
          </h2>
        </div>

        {(mode === 'login' || mode === 'register') && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 mb-5">
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); }}
              className={`py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Sign In
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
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
            </>
          )}

          {mode === 'login' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Username or email</label>
              <input
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="you@example.com"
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
            className="w-full py-3 rounded-xl font-medium text-sm text-white bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 hover:opacity-95 transition-opacity flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'login' && 'Sign In'}
            {mode === 'register' && 'Create Account'}
            {mode === 'forgot' && 'Generate Recovery Token'}
            {mode === 'reset' && 'Update Password'}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          {mode === 'login' ? (
            <button type="button" onClick={() => setMode('forgot')} className="hover:text-violet-500">
              Forgot password?
            </button>
          ) : (
            <button type="button" onClick={() => setMode('login')} className="hover:text-violet-500">
              Back to Sign In
            </button>
          )}
          <span>Protected by scrypt hashing</span>
        </div>
      </div>
    </div>
  );
}
