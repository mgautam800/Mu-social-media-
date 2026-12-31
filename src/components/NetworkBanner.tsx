import { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, ShieldAlert } from 'lucide-react';
import type { AppCheckState } from '../lib/appCheck';

export function NetworkBanner({
  connectionIssue,
  appCheckState,
  onRetry,
}: {
  connectionIssue: string | null;
  appCheckState: AppCheckState | null;
  onRetry?: () => void;
}) {
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (!online) {
    return (
      <div className="mb-4 rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-rose-200">
        <span className="inline-flex items-center gap-2 font-medium">
          <WifiOff className="w-4 h-4 text-rose-400 shrink-0" />
          No internet connection — showing cached view. Will reconnect automatically.
        </span>
      </div>
    );
  }

  if (appCheckState?.enabled && appCheckState.status === 'error') {
    return (
      <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 flex items-center gap-2 text-xs text-amber-200">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
        <span>{appCheckState.errorMessage || 'App verification needs configuration.'}</span>
      </div>
    );
  }

  if (connectionIssue) {
    return (
      <div className="mb-4 rounded-2xl border border-amber-500/35 bg-amber-500/12 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-700 dark:text-amber-200">
        <span className="inline-flex items-center gap-2 font-medium">
          <RefreshCw className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          {connectionIssue}
        </span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold shrink-0"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  return null;
}
