import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Film,
  Clapperboard,
  CircleDot,
  MessageSquarePlus,
  Loader2,
  CheckCircle2,
  X,
  RotateCcw,
  ShieldAlert,
  Image as ImageIcon,
  Globe,
  Lock,
  EyeOff,
  Clock,
  Music2,
  MapPin,
  Users,
  Sparkles,
  Tag,
  Subtitles,
  Volume2,
  VolumeX,
  Sliders,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  areUploadsEnabled,
  formatBytes,
  uploadMedia,
  validateMediaFile,
  type MediaCategory,
} from '../lib/storageService';
import type { MusicTrack, PlaylistItem, PublicUser, ReelItem, VideoItem } from '../lib/types';
import { MusicPickerModal } from './MusicPickerModal';

type CreateMode = 'video' | 'reel' | 'story' | 'post';

const STORY_GRADIENTS = [
  'linear-gradient(135deg, #2E1065 0%, #6D28D9 55%, #0891B2 100%)',
  'linear-gradient(135deg, #4A044E 0%, #BE185D 55%, #7C3AED 100%)',
  'linear-gradient(135deg, #0F172A 0%, #1D4ED8 55%, #06B6D4 100%)',
];

const VIDEO_CATEGORIES = [
  'Entertainment',
  'Music',
  'Filmmaking',
  'Vlog',
  'Comedy',
  'Gaming',
  'Tech',
  'Education',
  'Travel',
  'Sports',
  'News & Politics',
  'Lifestyle',
  'Cooking',
  'Short Film',
];

const VIDEO_LANGUAGES = [
  'Hindi',
  'English',
  'Hinglish',
  'Punjabi',
  'Tamil',
  'Telugu',
  'Bengali',
  'Marathi',
  'Gujarati',
  'Bhojpuri',
];

const REEL_FILTERS: { id: string; label: string; css: string }[] = [
  { id: 'original', label: 'Original', css: 'none' },
  { id: 'vibrant', label: 'Vibrant', css: 'saturate(1.4) contrast(1.08)' },
  { id: 'cinema', label: 'Cinema', css: 'contrast(1.18) saturate(1.15) brightness(0.95)' },
  { id: 'bw', label: 'B&W', css: 'grayscale(1) contrast(1.15)' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.28) saturate(1.25) brightness(1.04)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(12deg) saturate(1.1) brightness(1.02)' },
  { id: 'vintage', label: 'Vintage', css: 'sepia(0.45) contrast(0.92) brightness(1.05)' },
];

const QUICK_HASHTAGS = ['#trending', '#viral', '#meandu', '#reels', '#india', '#music', '#vlog', '#comedy'];
const OVERLAY_COLORS = ['#FFFFFF', '#FDE047', '#38BDF8', '#F472B6', '#34D399', '#FB923C'];

export interface CreatedPayload {
  tab: 'home' | 'reels';
  video?: VideoItem;
  reel?: ReelItem;
  reelFilter?: 'foryou' | 'drafts';
}

export function CreateStudioView({
  currentUser,
  onNeedAuth,
  onCreated,
  onNotify,
  onRefreshUser,
}: {
  currentUser: PublicUser | null;
  onNeedAuth: () => void;
  onCreated: (payload: CreatedPayload) => void;
  onNotify: (msg: string) => void;
  onRefreshUser?: () => void;
}) {
  const [mode, setMode] = useState<CreateMode>('video');

  // Shared upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [detectedDurationSec, setDetectedDurationSec] = useState<number>(0);
  const [uploadPct, setUploadPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const uploadsEnabled = areUploadsEnabled();

  // Long-form Video fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Entertainment');
  const [tagsInput, setTagsInput] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'private' | 'scheduled'>('public');
  const [scheduledAt, setScheduledAt] = useState('');
  const [madeForKids, setMadeForKids] = useState(false);
  const [ageRestricted, setAgeRestricted] = useState(false);
  const [language, setLanguage] = useState('Hindi');
  const [commentsMode, setCommentsMode] = useState<'all' | 'review' | 'off'>('all');
  const [license, setLicense] = useState<'standard' | 'creative_commons'>('standard');
  const [allowEmbedding, setAllowEmbedding] = useState(true);
  const [allowDownloads, setAllowDownloads] = useState(true);
  const [allowRemix, setAllowRemix] = useState(true);
  const [paidPromotion, setPaidPromotion] = useState(false);
  const [monetized, setMonetized] = useState(Boolean(currentUser?.monetizationEnabled));
  const [videoLocation, setVideoLocation] = useState('');
  const [subtitleText, setSubtitleText] = useState('');
  const [playlists, setPlaylists] = useState<PlaylistItem[]>([]);
  const [playlistId, setPlaylistId] = useState('');

  // Short Reel fields
  const [hashtags, setHashtags] = useState('#meandu #reels #trending');
  const [audioTitle, setAudioTitle] = useState('');
  const [selectedTrack, setSelectedTrack] = useState<MusicTrack | null>(null);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(30);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [filterPreset, setFilterPreset] = useState<string>('original');
  const [overlayText, setOverlayText] = useState('');
  const [overlayColor, setOverlayColor] = useState('#FFFFFF');
  const [reelLocation, setReelLocation] = useState('');
  const [taggedUsers, setTaggedUsers] = useState('');
  const [reelPrivacy, setReelPrivacy] = useState<'everyone' | 'followers' | 'close_friends' | 'only_me'>('everyone');
  const [reelScheduledAt, setReelScheduledAt] = useState('');
  const [originalAudioVolume, setOriginalAudioVolume] = useState(100);
  const [muteAudio, setMuteAudio] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [allowDuet, setAllowDuet] = useState(true);
  const [allowStitch, setAllowStitch] = useState(true);
  const [allowReelDownload, setAllowReelDownload] = useState(true);
  const [allowRepost, setAllowRepost] = useState(true);
  const [hideLikeCount, setHideLikeCount] = useState(false);

  // Story & Post fields
  const [storyPrivacy, setStoryPrivacy] = useState<'everyone' | 'followers' | 'close_friends'>('everyone');
  const [storyBg, setStoryBg] = useState(STORY_GRADIENTS[0]);
  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollA, setPollA] = useState('');
  const [pollB, setPollB] = useState('');

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  // Load user's playlists for Video upload selector
  useEffect(() => {
    if (!currentUser) return;
    apiRequest<{ playlists?: PlaylistItem[] }>('/api/library')
      .then((res) => setPlaylists(res.playlists || []))
      .catch(() => {});
  }, [currentUser]);

  // Clean up object URLs on unmount or change
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    };
  }, [coverPreviewUrl]);

  // Live playback speed / volume sync on reel preview
  useEffect(() => {
    const v = previewVideoRef.current;
    if (!v) return;
    v.playbackRate = playbackSpeed;
    v.muted = muteAudio;
    v.volume = Math.max(0, Math.min(1, originalAudioVolume / 100));
  }, [playbackSpeed, muteAudio, originalAudioVolume, previewUrl]);

  if (!currentUser) {
    return (
      <div className="rounded-3xl p-10 text-center mu-glass space-y-4">
        <Film className="w-10 h-10 mx-auto mu-accent-text" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">Sign in to publish content</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Upload long videos, short vertical reels with filters &amp; trim, 24-hour stories, and community polls.
        </p>
        <button
          onClick={onNeedAuth}
          className="px-6 py-3 rounded-xl mu-accent-gradient text-sm font-semibold"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const handlePickFile = async (file: File | null) => {
    setError('');
    setCanRetry(false);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setDetectedDurationSec(0);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const bucket: MediaCategory = mode === 'video' ? 'videos' : mode === 'reel' ? 'reels' : mode === 'story' ? 'stories' : 'posts';
    const check = await validateMediaFile(bucket, file);
    if (!check.ok) {
      setError(check.error || 'Selected file is not allowed.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    if (file.type.startsWith('video/')) {
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          const secs = Math.round(probe.duration);
          setDetectedDurationSec(secs);
          setTrimEnd(Math.min(Math.max(3, secs), 60));
        }
      };
      probe.src = url;
    }
  };

  const handlePickCover = async (file: File | null) => {
    setError('');
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setCoverPreviewUrl(null);
    if (!file) {
      setCoverFile(null);
      return;
    }
    const check = await validateMediaFile('posts', file);
    if (!check.ok) {
      setError(check.error || 'Invalid thumbnail/cover image.');
      setCoverFile(null);
      return;
    }
    setCoverFile(file);
    setCoverPreviewUrl(URL.createObjectURL(file));
  };

  const cancelActiveUpload = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setUploadPct(0);
    setError('Upload cancelled. You can retry whenever ready.');
    setCanRetry(Boolean(selectedFile));
  };

  const addQuickTag = (tag: string) => {
    setHashtags((prev) => {
      const parts = prev.split(/\s+/).filter(Boolean);
      if (parts.includes(tag)) return prev;
      return [...parts, tag].join(' ');
    });
  };

  const activeFilterCss = REEL_FILTERS.find((f) => f.id === filterPreset)?.css || 'none';

  const handleSubmit = async (e?: React.FormEvent, asDraft = false) => {
    e?.preventDefault();
    setError('');
    setCanRetry(false);
    if (!uploadsEnabled && (selectedFile || coverFile)) {
      setError('Uploads are temporarily paused for maintenance.');
      return;
    }
    if (mode === 'video' && !title.trim()) {
      setError('Please enter a video title.');
      return;
    }
    if (mode === 'reel' && !description.trim() && !title.trim()) {
      setError('Please write a caption for your reel.');
      return;
    }
    setBusy(true);
    setUploadPct(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let mediaUrl: string | null = null;
      let coverUrl: string | null = null;

      if (selectedFile) {
        const bucket: MediaCategory = mode === 'video' ? 'videos' : mode === 'reel' ? 'reels' : mode === 'story' ? 'stories' : 'posts';
        const uploaded = await uploadMedia({
          category: bucket,
          file: selectedFile,
          userId: currentUser.id,
          onProgress: (pct) => setUploadPct(coverFile ? Math.round(pct * 0.8) : pct),
          signal: controller.signal,
          maxRetries: 2,
        });
        mediaUrl = uploaded.url;
      }

      if (coverFile) {
        const uploadedCover = await uploadMedia({
          category: 'posts',
          file: coverFile,
          userId: currentUser.id,
          onProgress: (pct) => setUploadPct(80 + Math.round(pct * 0.2)),
          signal: controller.signal,
          maxRetries: 2,
        });
        coverUrl = uploadedCover.url;
      }

      if (mode === 'video') {
        const createdVideo = await apiRequest<VideoItem & { moderationAlert?: string | null; accountFrozen?: boolean }>('/api/videos', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            category,
            mediaUrl,
            thumbnailUrl: coverUrl || undefined,
            durationSec: detectedDurationSec || 60,
            tags: tagsInput,
            visibility,
            scheduledAt: visibility === 'scheduled' ? scheduledAt : null,
            madeForKids,
            ageRestricted,
            language,
            commentsMode,
            license,
            allowEmbedding,
            allowDownloads,
            allowRemix,
            paidPromotion,
            monetized,
            location: videoLocation.trim() || null,
            subtitleText: subtitleText.trim() || undefined,
            playlistId: playlistId || null,
            status: asDraft ? 'draft' : 'published',
          }),
        });
        if (createdVideo.moderationAlert || createdVideo.accountFrozen) {
          onNotify(createdVideo.moderationAlert || 'Upload flagged by Me&U Safety. Account frozen until removed.');
          onRefreshUser?.();
        } else {
          onNotify(asDraft ? 'Video saved as draft' : 'Video published to Me&U Feed!');
        }
        onCreated({ tab: 'home', video: createdVideo });
      } else if (mode === 'reel') {
        const createdReel = await apiRequest<ReelItem & { moderationAlert?: string | null; accountFrozen?: boolean }>('/api/reels', {
          method: 'POST',
          body: JSON.stringify({
            caption: (description || title).trim(),
            hashtags,
            audioTitle: audioTitle.trim() || (selectedTrack ? `${selectedTrack.title} — ${selectedTrack.artist}` : undefined),
            musicTrack: selectedTrack,
            mediaUrl,
            coverUrl: coverUrl || undefined,
            trimStartSec: trimStart,
            trimEndSec: Math.max(trimStart + 3, trimEnd),
            status: asDraft ? 'draft' : 'published',
            privacy: reelPrivacy,
            allowComments,
            allowDuet,
            allowStitch,
            allowDownload: allowReelDownload,
            allowRepost,
            hideLikeCount,
            playbackSpeed,
            filterPreset,
            overlayText: overlayText.trim() || null,
            overlayColor,
            location: reelLocation.trim() || null,
            taggedUsers,
            scheduledAt: reelScheduledAt || null,
            originalAudioVolume,
            muteAudio,
          }),
        });
        if (createdReel.moderationAlert || createdReel.accountFrozen) {
          onNotify(createdReel.moderationAlert || 'Reel flagged by Me&U Safety. Account frozen until removed.');
          onRefreshUser?.();
        } else {
          onNotify(asDraft ? 'Reel saved to Drafts' : 'Reel published to Reels Feed!');
        }
        onCreated({ tab: 'reels', reel: createdReel, reelFilter: asDraft ? 'drafts' : 'foryou' });
      } else if (mode === 'story') {
        await apiRequest('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            type: selectedFile?.type.startsWith('video/') ? 'video' : mediaUrl ? 'photo' : 'text',
            caption: (description || title).trim(),
            mediaUrl,
            textBackground: storyBg,
            privacy: storyPrivacy,
            musicTrack: selectedTrack,
          }),
        });
        onNotify('24-hour story published');
        onCreated({ tab: 'home' });
      } else {
        const res = await apiRequest<{ moderationAlert?: string | null; accountFrozen?: boolean }>('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            text: description.trim(),
            imageUrl: mediaUrl,
            pollOptions: pollEnabled ? [pollA, pollB].filter(Boolean) : [],
            musicTrack: selectedTrack,
          }),
        });
        if (res.moderationAlert || res.accountFrozen) {
          onNotify(res.moderationAlert || 'Post flagged by Me&U Safety. Account frozen until removed.');
          onRefreshUser?.();
        } else {
          onNotify('Community post published');
        }
        onCreated({ tab: 'home' });
      }

      setTitle('');
      setDescription('');
      setTagsInput('');
      setOverlayText('');
      setAudioTitle('');
      setSelectedTrack(null);
      setSelectedFile(null);
      setCoverFile(null);
      setPreviewUrl(null);
      setCoverPreviewUrl(null);
      setUploadPct(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
      setCanRetry(Boolean(selectedFile));
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 mu-enter">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
          Me&amp;U Creator Studio
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {mode === 'video'
            ? 'Upload full-length videos with custom thumbnail, tags, playlist, visibility, schedule, audience & subtitles.'
            : mode === 'reel'
              ? 'Create vertical short reels with filters, trim, speed, text overlay, Indian songs, privacy & remix controls.'
              : 'Publish 24-hour Stories and interactive Community Posts & Polls.'}
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { id: 'video' as const, label: 'Long Video', icon: Film },
          { id: 'reel' as const, label: 'Short Reel', icon: Clapperboard },
          { id: 'story' as const, label: 'Story (24h)', icon: CircleDot },
          { id: 'post' as const, label: 'Post & Poll', icon: MessageSquarePlus },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setMode(id);
              setError('');
              setCanRetry(false);
            }}
            className={`flex items-center justify-center gap-2 py-3 rounded-2xl text-xs sm:text-sm font-semibold transition-colors border ${
              mode === id
                ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white border-violet-500 shadow'
                : 'mu-glass text-slate-700 dark:text-slate-300 hover:border-violet-400/50'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => handleSubmit(e, false)}
        className="rounded-3xl p-5 sm:p-6 mu-glass space-y-5"
      >
        {!uploadsEnabled && (
          <div className="rounded-2xl border border-amber-500/35 bg-amber-500/12 p-3 text-xs text-amber-600 dark:text-amber-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Media uploads are currently paused for maintenance. Text-only posts are still available.</span>
          </div>
        )}

        {/* Primary Media Picker + Live Preview */}
        <div className={`grid gap-4 ${mode === 'reel' ? 'md:grid-cols-12' : 'md:grid-cols-12'}`}>
          <div className={mode === 'reel' ? 'md:col-span-5 space-y-3' : 'md:col-span-7 space-y-3'}>
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/20 p-4 text-center space-y-2 bg-slate-50/50 dark:bg-white/[0.02]">
              <Upload className="w-6 h-6 mx-auto mu-accent-text" />
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-100 cursor-pointer">
                <span>
                  {selectedFile
                    ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                    : mode === 'video'
                      ? 'Select Video File (MP4 / WebM / MOV)'
                      : mode === 'reel'
                        ? 'Select Vertical Reel Video (9:16)'
                        : 'Choose photo or video file (optional)'}
                </span>
                <input
                  type="file"
                  disabled={!uploadsEnabled || busy}
                  accept={mode === 'post' ? 'image/jpeg,image/png,image/webp,image/gif' : 'video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp'}
                  className="hidden"
                  onChange={(e) => { void handlePickFile(e.target.files?.[0] || null); }}
                />
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Images max 5 MB · Videos/Reels max 30 MB &amp; 60s
                {detectedDurationSec > 0 ? ` · Detected: ${detectedDurationSec}s` : ''}
              </p>
              {busy && uploadPct > 0 && (
                <div className="max-w-xs mx-auto pt-1 space-y-1">
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all"
                      style={{ width: `${uploadPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500">
                    <span>{uploadPct}% uploaded</span>
                    <button
                      type="button"
                      onClick={cancelActiveUpload}
                      className="inline-flex items-center gap-1 text-rose-500 font-semibold hover:underline"
                    >
                      <X className="w-3 h-3" /> Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Live Preview */}
            {previewUrl && mode === 'reel' && (
              <div className="relative mx-auto w-full max-w-[230px] aspect-[9/16] rounded-2xl overflow-hidden bg-black border border-white/20 shadow-xl">
                {selectedFile?.type.startsWith('video/') ? (
                  <video
                    ref={previewVideoRef}
                    src={previewUrl}
                    controls
                    loop
                    playsInline
                    className="w-full h-full object-cover"
                    style={{ filter: activeFilterCss }}
                  />
                ) : (
                  <img
                    src={previewUrl}
                    alt="Reel preview"
                    className="w-full h-full object-cover"
                    style={{ filter: activeFilterCss }}
                  />
                )}
                {overlayText.trim() && (
                  <div
                    className="pointer-events-none absolute inset-x-3 top-1/3 text-center text-sm font-bold drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] break-words"
                    style={{ color: overlayColor }}
                  >
                    {overlayText}
                  </div>
                )}
                <div className="pointer-events-none absolute top-2 left-2 px-2 py-0.5 rounded bg-black/60 text-[10px] text-white font-semibold">
                  {filterPreset.toUpperCase()} · {playbackSpeed}x
                </div>
              </div>
            )}

            {previewUrl && mode === 'video' && (
              <div className="rounded-2xl overflow-hidden bg-black border border-white/15 aspect-video">
                {selectedFile?.type.startsWith('video/') ? (
                  <video src={previewUrl} controls className="w-full h-full object-contain" />
                ) : (
                  <img src={previewUrl} alt="Video preview" className="w-full h-full object-cover" />
                )}
              </div>
            )}

            {/* Custom Thumbnail / Cover Upload (Video & Reel) */}
            {(mode === 'video' || mode === 'reel') && (
              <div className="rounded-2xl p-3 bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex items-center gap-3">
                <div className={`rounded-xl overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center ${mode === 'reel' ? 'w-11 h-16' : 'w-20 h-12'}`}>
                  {coverPreviewUrl ? (
                    <img src={coverPreviewUrl} alt="Custom cover" className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <label className="text-xs font-semibold mu-accent-text cursor-pointer hover:underline">
                    {coverFile ? coverFile.name : mode === 'video' ? 'Upload Custom Thumbnail (16:9)' : 'Upload Custom Reel Cover (9:16)'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={!uploadsEnabled || busy}
                      onChange={(e) => { void handlePickCover(e.target.files?.[0] || null); }}
                    />
                  </label>
                  <p className="text-[11px] text-slate-500">JPEG/PNG/WebP max 5 MB</p>
                </div>
                {coverFile && (
                  <button
                    type="button"
                    onClick={() => { void handlePickCover(null); }}
                    className="p-1 text-slate-400 hover:text-rose-500"
                    aria-label="Remove cover"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right Form Details */}
          <div className={mode === 'reel' ? 'md:col-span-7 space-y-4' : 'md:col-span-5 space-y-4'}>
            {mode === 'video' && (
              <>
                <div>
                  <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    <label>Video Title *</label>
                    <span className="font-mono-num">{title.length}/100</span>
                  </div>
                  <input
                    required
                    maxLength={100}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Add a title that describes your video"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    <label>Description</label>
                    <span className="font-mono-num">{description.length}/5000</span>
                  </div>
                  <textarea
                    rows={4}
                    maxLength={5000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Tell viewers about your video, chapters, links & credits..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                    >
                      {VIDEO_CATEGORIES.map((c) => (
                        <option key={c} value={c} className="bg-slate-900 text-white">{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Language</label>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                    >
                      {VIDEO_LANGUAGES.map((l) => (
                        <option key={l} value={l} className="bg-slate-900 text-white">{l}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1">
                    <Tag className="w-3.5 h-3.5" /> Tags / Keywords (comma separated)
                  </label>
                  <input
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="tutorial, vlog, filmmaking, hindi"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </>
            )}

            {mode === 'reel' && (
              <>
                <div>
                  <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    <label>Caption *</label>
                    <span className="font-mono-num">{description.length}/2200</span>
                  </div>
                  <textarea
                    required
                    rows={3}
                    maxLength={2200}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Write a catchy caption, add @mentions or #hashtags..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Hashtags</label>
                  <input
                    value={hashtags}
                    onChange={(e) => setHashtags(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_HASHTAGS.map((tg) => (
                      <button
                        key={tg}
                        type="button"
                        onClick={() => addQuickTag(tg)}
                        className="px-2 py-0.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 mu-accent-text text-[11px] font-medium"
                      >
                        {tg}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
                        <Music2 className="w-3.5 h-3.5" /> Audio / Indian Song
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowMusicPicker(true)}
                        className="text-[11px] font-semibold text-pink-500 hover:text-pink-400"
                      >
                        Browse Songs
                      </button>
                    </div>
                    <input
                      value={audioTitle}
                      onChange={(e) => setAudioTitle(e.target.value)}
                      placeholder={`Original Audio — ${currentUser.displayName}`}
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" /> Location
                    </label>
                    <input
                      value={reelLocation}
                      onChange={(e) => setReelLocation(e.target.value)}
                      placeholder="Mumbai, Delhi, Jaipur..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" /> Video Filter Preset
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {REEL_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFilterPreset(f.id)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          filterPreset === f.id
                            ? 'mu-accent-bg'
                            : 'bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      On-video Overlay Text
                    </label>
                    <input
                      value={overlayText}
                      maxLength={120}
                      onChange={(e) => setOverlayText(e.target.value)}
                      placeholder="Add text sticker on reel..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Text Color
                    </label>
                    <div className="flex items-center gap-2 pt-1">
                      {OVERLAY_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setOverlayColor(c)}
                          className={`w-6 h-6 rounded-full border-2 ${
                            overlayColor === c ? 'border-violet-500 scale-110' : 'border-white/30'
                          }`}
                          style={{ backgroundColor: c }}
                          aria-label={`Select color ${c}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {(mode === 'story' || mode === 'post') && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {mode === 'story' ? 'Story text / caption' : 'Post content'}
                  </label>
                  <textarea
                    required={mode !== 'story' || !selectedFile}
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Share details with your audience..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowMusicPicker(true)}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-pink-500/10 to-violet-500/10 border border-pink-500/25 hover:border-pink-500/50 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {selectedTrack?.artworkUrl ? (
                      <img src={selectedTrack.artworkUrl} alt={selectedTrack.title} className="w-9 h-9 rounded-lg object-cover shrink-0" />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-pink-600 to-violet-600 flex items-center justify-center shrink-0">
                        <Music2 className="w-4 h-4 text-white" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {selectedTrack ? selectedTrack.title : 'Add Indian Song from Library'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {selectedTrack ? selectedTrack.artist : 'Bollywood · Punjabi · Haryanvi · Bhakti · Lo-Fi'}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-pink-600 dark:text-pink-400 shrink-0">
                    {selectedTrack ? 'Change' : 'Select'}
                  </span>
                </button>
              </div>
            )}
            {mode === 'reel' && selectedTrack && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-pink-500/10 border border-pink-500/25">
                <div className="flex items-center gap-2.5 min-w-0">
                  {selectedTrack.artworkUrl && (
                    <img src={selectedTrack.artworkUrl} alt={selectedTrack.title} className="w-8 h-8 rounded-lg object-cover shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{selectedTrack.title}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{selectedTrack.artist}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTrack(null);
                    setAudioTitle('');
                  }}
                  className="p-1 text-slate-500 hover:text-rose-500"
                  aria-label="Remove song"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* LONG VIDEO FULL OPTIONS */}
        {mode === 'video' && (
          <div className="grid md:grid-cols-2 gap-4 pt-4 border-t border-slate-200/70 dark:border-white/10">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" /> Visibility &amp; Distribution
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'public' as const, label: 'Public', icon: Globe },
                  { id: 'unlisted' as const, label: 'Unlisted', icon: EyeOff },
                  { id: 'private' as const, label: 'Private', icon: Lock },
                  { id: 'scheduled' as const, label: 'Schedule', icon: Clock },
                ].map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setVisibility(id)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                      visibility === id
                        ? 'mu-accent-bg border-violet-500'
                        : 'bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {label}
                  </button>
                ))}
              </div>
              {visibility === 'scheduled' && (
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                />
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Add to Playlist</label>
                  <select
                    value={playlistId}
                    onChange={(e) => setPlaylistId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="" className="bg-slate-900 text-white">No playlist</option>
                    {playlists.map((pl) => (
                      <option key={pl.id} value={pl.id} className="bg-slate-900 text-white">{pl.title}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">License</label>
                  <select
                    value={license}
                    onChange={(e) => setLicense(e.target.value as 'standard' | 'creative_commons')}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="standard" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">Standard Me&amp;U License</option>
                    <option value="creative_commons" className="bg-slate-900 text-white">Creative Commons</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1">
                  <Subtitles className="w-3.5 h-3.5" /> Subtitles / Captions (optional opening CC)
                </label>
                <input
                  value={subtitleText}
                  onChange={(e) => setSubtitleText(e.target.value)}
                  placeholder="Optional intro caption / subtitle line..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> Recording Location
                </label>
                <input
                  value={videoLocation}
                  onChange={(e) => setVideoLocation(e.target.value)}
                  placeholder="City or location (optional)"
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" /> Audience, Comments &amp; Permissions
              </h3>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Comments Setting</label>
                <select
                  value={commentsMode}
                  onChange={(e) => setCommentsMode(e.target.value as 'all' | 'review' | 'off')}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                >
                  <option value="all" className="bg-slate-900 text-white">Allow all comments</option>
                  <option value="review" className="bg-slate-900 text-white">Hold potentially inappropriate for review</option>
                  <option value="off" className="bg-slate-900 text-white">Disable comments</option>
                </select>
              </div>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                {[
                  { label: 'Made for kids', val: madeForKids, set: setMadeForKids },
                  { label: 'Age restriction (18+ only)', val: ageRestricted, set: setAgeRestricted },
                  { label: 'Allow embedding on other sites', val: allowEmbedding, set: setAllowEmbedding },
                  { label: 'Allow viewers to download video', val: allowDownloads, set: setAllowDownloads },
                  { label: 'Allow Shorts / Reel remix & clips', val: allowRemix, set: setAllowRemix },
                  { label: 'Contains paid promotion / sponsorship', val: paidPromotion, set: setPaidPromotion },
                  { label: 'Enable monetization for this video', val: monetized, set: setMonetized },
                ].map((item) => (
                  <label key={item.label} className="flex items-center justify-between py-1 cursor-pointer">
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={item.val}
                      onChange={(e) => item.set(e.target.checked)}
                      className="accent-[var(--mu-accent)] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SHORT REEL FULL CONTROLS */}
        {mode === 'reel' && (
          <div className="grid md:grid-cols-2 gap-4 pt-4 border-t border-slate-200/70 dark:border-white/10">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" /> Trim, Speed &amp; Audio
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Trim Start ({trimStart}s)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(10, (detectedDurationSec || 60) - 3)}
                    value={trimStart}
                    onChange={(e) => setTrimStart(Number(e.target.value))}
                    className="w-full accent-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Trim End ({trimEnd}s)
                  </label>
                  <input
                    type="range"
                    min={Math.min(trimStart + 3, 60)}
                    max={Math.max(trimStart + 3, detectedDurationSec || 60)}
                    value={trimEnd}
                    onChange={(e) => setTrimEnd(Number(e.target.value))}
                    className="w-full accent-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Playback Speed
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setPlaybackSpeed(spd)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-mono-num font-semibold ${
                        playbackSpeed === spd
                          ? 'bg-cyan-600 text-white'
                          : 'bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMuteAudio((m) => !m)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${
                    muteAudio ? 'bg-rose-500/20 text-rose-500' : 'bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {muteAudio ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  {muteAudio ? 'Muted' : 'Audio On'}
                </button>
                <div className="flex-1">
                  <input
                    type="range"
                    disabled={muteAudio}
                    min={0}
                    max={100}
                    value={originalAudioVolume}
                    onChange={(e) => setOriginalAudioVolume(Number(e.target.value))}
                    className="w-full accent-violet-500"
                  />
                </div>
                <span className="text-[11px] font-mono-num w-9 text-right text-slate-500">{muteAudio ? 0 : originalAudioVolume}%</span>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> Tag People (@usernames)
                </label>
                <input
                  value={taggedUsers}
                  onChange={(e) => setTaggedUsers(e.target.value)}
                  placeholder="@aarav, @meera"
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> Who Can Watch &amp; Interactions
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Privacy</label>
                  <select
                    value={reelPrivacy}
                    onChange={(e) => setReelPrivacy(e.target.value as 'everyone' | 'followers' | 'close_friends' | 'only_me')}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="everyone" className="bg-slate-900 text-white">Everyone (Public)</option>
                    <option value="followers" className="bg-slate-900 text-white">Followers only</option>
                    <option value="close_friends" className="bg-slate-900 text-white">Close friends</option>
                    <option value="only_me" className="bg-slate-900 text-white">Only me (Private)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Schedule (optional)</label>
                  <input
                    type="datetime-local"
                    value={reelScheduledAt}
                    onChange={(e) => setReelScheduledAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                {[
                  { label: 'Allow comments', val: allowComments, set: setAllowComments },
                  { label: 'Allow Duet / Remix', val: allowDuet, set: setAllowDuet },
                  { label: 'Allow Stitch', val: allowStitch, set: setAllowStitch },
                  { label: 'Allow download', val: allowReelDownload, set: setAllowReelDownload },
                  { label: 'Allow repost', val: allowRepost, set: setAllowRepost },
                  { label: 'Hide like count', val: hideLikeCount, set: setHideLikeCount },
                ].map((item) => (
                  <label key={item.label} className="flex items-center justify-between py-1 cursor-pointer">
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={item.val}
                      onChange={(e) => item.set(e.target.checked)}
                      className="accent-[var(--mu-accent)] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {mode === 'story' && (
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Privacy</label>
              <select
                value={storyPrivacy}
                onChange={(e) => setStoryPrivacy(e.target.value as 'everyone' | 'followers' | 'close_friends')}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              >
                <option value="everyone" className="bg-slate-900 text-white">Everyone</option>
                <option value="followers" className="bg-slate-900 text-white">Followers only</option>
                <option value="close_friends" className="bg-slate-900 text-white">Close friends</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Text card gradient</label>
              <div className="flex items-center gap-2 mt-1">
                {STORY_GRADIENTS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setStoryBg(g)}
                    className={`w-10 h-10 rounded-xl border-2 ${storyBg === g ? 'border-white ring-2 ring-violet-500' : 'border-transparent'}`}
                    style={{ background: g }}
                    aria-label="Choose story gradient"
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {mode === 'post' && (
          <div className="space-y-3">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={pollEnabled}
                onChange={(e) => setPollEnabled(e.target.checked)}
                className="accent-[var(--mu-accent)] w-4 h-4"
              />
              Attach community poll
            </label>
            {pollEnabled && (
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  value={pollA}
                  onChange={(e) => setPollA(e.target.value)}
                  placeholder="Poll option 1"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                />
                <input
                  value={pollB}
                  onChange={(e) => setPollB(e.target.value)}
                  placeholder="Poll option 2"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                />
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-rose-500 font-medium">
            <span>{error}</span>
            {canRetry && !busy && (
              <button
                type="button"
                onClick={() => { void handleSubmit(undefined, false); }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 font-semibold"
              >
                <RotateCcw className="w-3 h-3" /> Retry Upload
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200/70 dark:border-white/10">
          {(mode === 'reel' || mode === 'video') && (
            <button
              disabled={busy}
              type="button"
              onClick={(e) => handleSubmit(e, true)}
              className="px-5 py-2.5 rounded-xl bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-white text-sm font-medium"
            >
              Save Draft
            </button>
          )}
          <button
            disabled={busy}
            type="submit"
            className="px-6 py-2.5 rounded-xl mu-accent-gradient text-sm font-semibold flex items-center gap-2 disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>
              Publish {mode === 'post' ? 'Post' : mode === 'story' ? 'Story' : mode === 'reel' ? 'Reel' : 'Video'}
            </span>
          </button>
        </div>
      </form>
      {showMusicPicker && (
        <MusicPickerModal
          selected={selectedTrack}
          onSelect={(track) => {
            setSelectedTrack(track);
            setAudioTitle(`${track.title} — ${track.artist}`.slice(0, 80));
          }}
          onClose={() => setShowMusicPicker(false)}
        />
      )}
    </div>
  );
}
