import { useState } from 'react';
import { Film, CheckCircle2 } from 'lucide-react';
import { resolveMediaUrl } from '../lib/storageService';
import type { PublicUser } from '../lib/types';

export function MuImg({
  src,
  alt,
  className = '',
  fallbackLabel,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}) {
  const [failed, setFailed] = useState(false);

  const resolvedSrc = resolveMediaUrl(src);
  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-violet-950 via-slate-900 to-cyan-950 text-white/80 p-4 text-center ${className}`}
      >
        <Film className="w-7 h-7 opacity-60 mb-2" />
        {fallbackLabel && <span className="text-xs font-medium line-clamp-2 opacity-80">{fallbackLabel}</span>}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function Avatar({
  user,
  size = 'md',
  showOnline = false,
  storyRing = false,
  viewed = false,
}: {
  user: Pick<PublicUser, 'displayName' | 'avatarUrl' | 'accentColor' | 'isOnline' | 'isVerified'> | null | undefined;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showOnline?: boolean;
  storyRing?: boolean;
  viewed?: boolean;
}) {
  const [imgErr, setImgErr] = useState(false);
  const sizeClass = {
    xs: 'w-7 h-7 text-[11px]',
    sm: 'w-9 h-9 text-xs',
    md: 'w-11 h-11 text-sm',
    lg: 'w-14 h-14 text-base',
    xl: 'w-20 h-20 text-xl',
  }[size];

  const initials = (user?.displayName || 'V')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const inner = (
    <div
      className={`relative rounded-full overflow-hidden flex items-center justify-center font-display font-semibold text-white shrink-0 ${sizeClass}`}
      style={{ backgroundColor: user?.accentColor || '#7C3AED' }}
    >
      {user?.avatarUrl && !imgErr ? (
        <img
          src={resolveMediaUrl(user.avatarUrl)}
          alt={user.displayName}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgErr(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );

  return (
    <div className="relative inline-flex shrink-0">
      {storyRing ? (
        <div
          className={`p-[2.5px] rounded-full ${
            viewed
              ? 'bg-slate-400/40 dark:bg-white/20'
              : 'bg-gradient-to-tr from-violet-500 via-pink-500 to-cyan-400'
          }`}
        >
          <div className="p-[2px] rounded-full bg-[#F6F5FA] dark:bg-[#080712]">{inner}</div>
        </div>
      ) : (
        inner
      )}
      {showOnline && user?.isOnline && (
        <span
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[#F6F5FA] dark:border-[#080712]"
          title="Online"
        />
      )}
    </div>
  );
}

export function VerifiedIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return <CheckCircle2 className={`inline text-cyan-500 shrink-0 ${className}`} aria-label="Verified" />;
}
