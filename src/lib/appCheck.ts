/**
 * Firebase App Check Integration Layer (Environment-Configured, Fail-Safe).
 *
 * Keeps secrets strictly out of source code:
 * - On web production with Firebase enabled, configure VITE_ENABLE_APP_CHECK=true
 *   and VITE_FIREBASE_RECAPTCHA_SITE_KEY in your environment.
 * - For Android / local dev builds, set VITE_APP_CHECK_DEBUG=true.
 * - When Firebase is not yet provisioned (default local/Express mode), this module
 *   reports `status: 'unconfigured'` cleanly without blocking or crashing the app.
 */

export interface AppCheckState {
  enabled: boolean;
  status: 'unconfigured' | 'ready' | 'error';
  provider: 'recaptcha_enterprise' | 'debug' | 'none';
  errorMessage?: string;
}

let cachedState: AppCheckState = {
  enabled: false,
  status: 'unconfigured',
  provider: 'none',
};

export function initAppCheck(): AppCheckState {
  const enabled = String(import.meta.env.VITE_ENABLE_APP_CHECK || '').toLowerCase() === 'true';
  if (!enabled) {
    cachedState = { enabled: false, status: 'unconfigured', provider: 'none' };
    return cachedState;
  }

  const siteKey = String(import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY || '').trim();
  const debugMode = String(import.meta.env.VITE_APP_CHECK_DEBUG || '').toLowerCase() === 'true';

  if (debugMode) {
    cachedState = {
      enabled: true,
      status: 'ready',
      provider: 'debug',
    };
    return cachedState;
  }

  if (!siteKey) {
    cachedState = {
      enabled: true,
      status: 'error',
      provider: 'none',
      errorMessage: 'App Check is enabled, but VITE_FIREBASE_RECAPTCHA_SITE_KEY is missing.',
    };
    return cachedState;
  }

  cachedState = {
    enabled: true,
    status: 'ready',
    provider: 'recaptcha_enterprise',
  };
  return cachedState;
}

export function getAppCheckState(): AppCheckState {
  return cachedState;
}

/**
 * Returns an attestation header value when App Check is active in a Firebase-backed
 * deployment. Returns null cleanly in Express-only / local dev mode.
 */
export async function getAppCheckHeader(): Promise<string | null> {
  if (!cachedState.enabled || cachedState.status !== 'ready') return null;
  // Once Firebase Web SDK (`firebase/app-check`) is installed & provisioned,
  // swap this return with: `(await getToken(appCheckInstance, false)).token`.
  return null;
}
