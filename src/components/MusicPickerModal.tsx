import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Music, Search, Play, Pause, X, Check, Loader2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { MusicTrack } from '../lib/types';

const CATEGORIES = [
  { id: 'trending', label: 'Trending India' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'punjabi', label: 'Punjabi' },
  { id: 'haryanvi', label: 'Haryanvi' },
  { id: 'bhojpuri', label: 'Bhojpuri' },
  { id: 'south', label: 'South Hits' },
  { id: 'bhakti', label: 'Bhakti' },
  { id: 'lofi', label: 'Hindi Lo-Fi' },
  { id: 'indie', label: 'Indian Indie' },
] as const;

export function MusicPickerModal({
  selected,
  onSelect,
  onClose,
}: {
  selected?: MusicTrack | null;
  onSelect: (track: MusicTrack) => void;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<string>('trending');
  const [query, setQuery] = useState('');
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const fetchTracks = async (cat: string, q: string) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      params.set('category', cat);
      const res = await apiRequest<{ tracks: MusicTrack[] }>(`/api/music/search?${params.toString()}`);
      setTracks(Array.isArray(res.tracks) ? res.tracks : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Indian music library right now.');
      setTracks([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchTracks(category, query).catch(() => {});
    }, query ? 320 : 0);
    return () => clearTimeout(timer);
  }, [category, query]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const togglePreview = (track: MusicTrack) => {
    if (!audioRef.current) audioRef.current = new Audio();
    const audio = audioRef.current;
    if (playingId === track.trackId) {
      audio.pause();
      setPlayingId(null);
      return;
    }
    audio.pause();
    audio.src = track.previewUrl;
    audio.currentTime = 0;
    audio.play().catch(() => {
      setError('Audio preview could not play on this device.');
      setPlayingId(null);
    });
    audio.onended = () => setPlayingId(null);
    setPlayingId(track.trackId);
  };

  const handleChoose = (track: MusicTrack) => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    onSelect(track);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl h-[86vh] sm:h-[78vh] rounded-t-3xl sm:rounded-3xl bg-[#110D22] border border-white/15 text-white flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-pink-500 to-violet-600 flex items-center justify-center">
              <Music className="w-4.5 h-4.5 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Indian Music Library</h2>
              <p className="text-[11px] text-white/60">Search & preview Bollywood, Punjabi, Haryanvi, Bhakti & more</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center"
            aria-label="Close music library"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search */}
        <div className="px-4 pt-3 pb-2 space-y-3 border-b border-white/10">
          <div className="relative">
            <Search className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search song, singer, movie (e.g. Arijit, Sidhu, Kesariya)..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-white/10 border border-white/10 text-sm text-white placeholder:text-white/45 outline-none focus:border-cyan-400/60"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1 mu-scrollbar">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => {
                  setCategory(cat.id);
                  setQuery('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  category === cat.id && !query
                    ? 'bg-gradient-to-r from-pink-600 to-violet-600 text-white'
                    : 'bg-white/8 text-white/75 hover:bg-white/15'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Track list */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5 mu-scrollbar">
          {loading && (
            <div className="flex flex-col items-center justify-center py-16 gap-2 text-white/60">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              <span className="text-xs">Loading Indian songs...</span>
            </div>
          )}

          {!loading && error && (
            <div className="text-center py-12 px-4 text-xs text-rose-300 space-y-2">
              <p>{error}</p>
              <button
                onClick={() => fetchTracks(category, query)}
                className="px-4 py-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20"
              >
                Retry
              </button>
            </div>
          )}

          {!loading && !error && tracks.length === 0 && (
            <p className="text-center py-14 text-xs text-white/55">
              No songs found. Try another singer or song title.
            </p>
          )}

          {!loading &&
            tracks.map((track) => {
              const isPlaying = playingId === track.trackId;
              const isSelected = selected?.trackId === track.trackId;
              return (
                <div
                  key={track.trackId}
                  className={`flex items-center gap-3 p-2.5 rounded-2xl border transition-colors ${
                    isSelected
                      ? 'bg-violet-600/20 border-violet-400/50'
                      : 'bg-white/[0.04] border-white/5 hover:bg-white/[0.08]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => togglePreview(track)}
                    className="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-800 shrink-0 group"
                    aria-label={isPlaying ? `Pause ${track.title}` : `Preview ${track.title}`}
                  >
                    {track.artworkUrl ? (
                      <img src={track.artworkUrl} alt={track.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Music className="w-5 h-5 text-white/50" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                      {isPlaying ? (
                        <Pause className="w-5 h-5 text-cyan-300 fill-cyan-300" />
                      ) : (
                        <Play className="w-5 h-5 text-white fill-white" />
                      )}
                    </div>
                  </button>

                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{track.title}</p>
                    <p className="text-xs text-white/60 truncate">
                      {track.artist}
                      {track.durationSec ? ` · ${track.durationSec}s preview` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleChoose(track)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-emerald-500 text-white'
                        : 'bg-white text-slate-900 hover:bg-cyan-300'
                    }`}
                  >
                    {isSelected ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Selected
                      </>
                    ) : (
                      'Use'
                    )}
                  </button>
                </div>
              );
            })}
        </div>
      </div>
    </div>,
    document.body
  );
}
