import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, UserMinus, UserPlus, UserCheck, Ban, Loader2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PublicUser } from '../lib/types';
import { Avatar, VerifiedIcon } from './MediaElements';

export function FollowListModal({
  targetUser,
  initialTab,
  currentUser,
  onClose,
  onNeedAuth,
  onChanged,
  onNotify,
}: {
  targetUser: PublicUser;
  initialTab: 'followers' | 'following';
  currentUser: PublicUser | null;
  onClose: () => void;
  onNeedAuth: () => void;
  onChanged?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'followers' | 'following'>(initialTab);
  const [followers, setFollowers] = useState<PublicUser[]>([]);
  const [following, setFollowing] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const isSelf = Boolean(currentUser && currentUser.id === targetUser.id);

  const loadLists = async () => {
    setLoading(true);
    setError('');
    try {
      const [flwrs, flwng] = await Promise.all([
        apiRequest<PublicUser[]>(`/api/users/${targetUser.id}/followers`),
        apiRequest<PublicUser[]>(`/api/users/${targetUser.id}/following`),
      ]);
      setFollowers(flwrs);
      setFollowing(flwng);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load followers list.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLists().catch(() => {});
  }, [targetUser.id]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const toggleFollow = async (u: PublicUser) => {
    if (!currentUser) return onNeedAuth();
    setBusyId(u.id);
    try {
      const res = await apiRequest<{ isFollowing: boolean }>(`/api/users/${u.id}/follow`, {
        method: 'POST',
      });
      onNotify(res.isFollowing ? `Following ${u.displayName}` : `Unfollowed ${u.displayName}`);
      await loadLists();
      onChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update follow status.');
    } finally {
      setBusyId(null);
    }
  };

  const removeFollower = async (u: PublicUser) => {
    if (!currentUser) return onNeedAuth();
    setBusyId(u.id);
    try {
      await apiRequest(`/api/users/${targetUser.id}/followers/${u.id}`, {
        method: 'DELETE',
      });
      onNotify(`Removed ${u.displayName} from followers.`);
      await loadLists();
      onChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not remove follower.');
    } finally {
      setBusyId(null);
    }
  };

  const blockUser = async (u: PublicUser) => {
    if (!currentUser) return onNeedAuth();
    setBusyId(u.id);
    try {
      const res = await apiRequest<{ blocked: boolean }>(`/api/users/${u.id}/block`, {
        method: 'POST',
      });
      onNotify(res.blocked ? `${u.displayName} blocked.` : `${u.displayName} unblocked.`);
      await loadLists();
      onChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not block user.');
    } finally {
      setBusyId(null);
    }
  };

  const activeList = tab === 'followers' ? followers : following;
  const q = search.trim().toLowerCase();
  const filtered = q
    ? activeList.filter(
        (u) => u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)
      )
    : activeList;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[9980] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[82vh] flex flex-col rounded-3xl bg-white dark:bg-[#120F24] border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
              {targetUser.displayName}
            </h2>
            <p className="text-[11px] text-slate-500">@{targetUser.username}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-200/70 dark:hover:bg-white/10"
            aria-label="Close list"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 border-b border-slate-200 dark:border-white/10 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('followers')}
            className={`py-3 transition-colors border-b-2 ${
              tab === 'followers'
                ? 'border-violet-500 mu-accent-text'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Followers ({followers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('following')}
            className={`py-3 transition-colors border-b-2 ${
              tab === 'following'
                ? 'border-violet-500 mu-accent-text'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Following ({following.length})
          </button>
        </div>

        <div className="p-3 border-b border-slate-200/70 dark:border-white/10">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${tab}...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2 mu-scrollbar">
          {loading ? (
            <div className="py-10 flex flex-col items-center gap-2 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mu-accent-text" />
              <span className="text-xs">Loading {tab}...</span>
            </div>
          ) : error ? (
            <p className="text-xs text-rose-500 text-center py-8">{error}</p>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              {q
                ? `No matching users in ${tab}.`
                : tab === 'followers'
                  ? 'No followers yet.'
                  : 'Not following anyone yet.'}
            </p>
          ) : (
            filtered.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-slate-100/80 dark:bg-white/[0.04]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar user={u} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1 truncate">
                      {u.displayName} {u.isVerified && <VerifiedIcon className="w-3.5 h-3.5" />}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">@{u.username}</p>
                  </div>
                </div>

                {currentUser && u.id !== currentUser.id && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => toggleFollow(u)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                        u.isFollowing
                          ? 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                          : 'mu-accent-bg'
                      }`}
                    >
                      {u.isFollowing ? (
                        <>
                          <UserCheck className="w-3 h-3" /> Following
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3 h-3" /> Follow
                        </>
                      )}
                    </button>
                    {isSelf && tab === 'followers' && (
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => removeFollower(u)}
                        className="p-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 hover:bg-amber-500/25"
                        title="Remove follower"
                        aria-label="Remove follower"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => blockUser(u)}
                      className="p-1.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500/25"
                      title="Block user"
                      aria-label="Block user"
                    >
                      <Ban className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
