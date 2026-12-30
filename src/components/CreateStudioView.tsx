import { useState } from 'react';
import { Upload, Film, Clapperboard, CircleDot, MessageSquarePlus, Loader2, CheckCircle2 } from 'lucide-react';
import { apiRequest, uploadFileWithProgress } from '../lib/api';
import type { PublicUser } from '../lib/types';

type CreateMode = 'video' | 'reel' | 'story' | 'post';

const STORY_GRADIENTS = [
  'linear-gradient(135deg, #2E1065 0%, #6D28D9 55%, #0891B2 100%)',
  'linear-gradient(135deg, #4A044E 0%, #BE185D 55%, #7C3AED 100%)',
  'linear-gradient(135deg, #0F172A 0%, #1D4ED8 55%, #06B6D4 100%)',
];

export function CreateStudioView({
  currentUser,
  onNeedAuth,
  onCreated,
  onNotify,
}: {
  currentUser: PublicUser | null;
  onNeedAuth: () => void;
  onCreated: (tab: 'home' | 'reels') => void;
  onNotify: (msg: string) => void;
}) {
  const [mode, setMode] = useState<CreateMode>('video');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Filmmaking');
  const [hashtags, setHashtags] = useState('#meandyou #creators');
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(30);
  const [storyPrivacy, setStoryPrivacy] = useState<'everyone' | 'followers' | 'close_friends'>('everyone');
  const [storyBg, setStoryBg] = useState(STORY_GRADIENTS[0]);
  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollA, setPollA] = useState('');
  const [pollB, setPollB] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!currentUser) {
    return (
      <div className="rounded-3xl p-10 text-center bg-white/80 dark:bg-white/[0.045] border border-slate-200 dark:border-white/10 space-y-4">
        <Film className="w-10 h-10 mx-auto text-violet-500" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">Sign in to publish content</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Upload MP4 videos, trim Reels, post 24-hour Stories, and create Community Polls directly to your backend.
        </p>
        <button
          onClick={onNeedAuth}
          className="px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 text-white text-sm font-semibold"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent, asDraft = false) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    setUploadPct(0);
    try {
      let mediaUrl: string | null = null;
      if (selectedFile) {
        const bucket = mode === 'video' ? 'videos' : mode === 'reel' ? 'reels' : mode === 'story' ? 'stories' : 'posts';
        const uploaded = await uploadFileWithProgress(bucket, selectedFile, setUploadPct);
        mediaUrl = uploaded.url;
      }

      if (mode === 'video') {
        await apiRequest('/api/videos', {
          method: 'POST',
          body: JSON.stringify({ title, description, category, mediaUrl }),
        });
        onNotify('Video uploaded and published');
        onCreated('home');
      } else if (mode === 'reel') {
        await apiRequest('/api/reels', {
          method: 'POST',
          body: JSON.stringify({
            caption: description || title,
            hashtags,
            mediaUrl,
            trimStartSec: trimStart,
            trimEndSec: trimEnd,
            status: asDraft ? 'draft' : 'published',
          }),
        });
        onNotify(asDraft ? 'Reel saved to Drafts' : 'Reel published');
        onCreated('reels');
      } else if (mode === 'story') {
        await apiRequest('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            type: selectedFile?.type.startsWith('video/') ? 'video' : mediaUrl ? 'photo' : 'text',
            caption: description || title,
            mediaUrl,
            textBackground: storyBg,
            privacy: storyPrivacy,
          }),
        });
        onNotify('24-hour story published');
        onCreated('home');
      } else {
        await apiRequest('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            text: description,
            imageUrl: mediaUrl,
            pollOptions: pollEnabled ? [pollA, pollB].filter(Boolean) : [],
          }),
        });
        onNotify('Community post published');
        onCreated('home');
      }
      setTitle('');
      setDescription('');
      setSelectedFile(null);
      setUploadPct(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Create on M&amp;U</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Real multipart uploads stored safely on your Express backend with range streaming.
        </p>
      </div>

      {/* Segmented mode selector */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { id: 'video' as const, label: 'Video', icon: Film },
          { id: 'reel' as const, label: 'Reel', icon: Clapperboard },
          { id: 'story' as const, label: 'Story (24h)', icon: CircleDot },
          { id: 'post' as const, label: 'Post & Poll', icon: MessageSquarePlus },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => { setMode(id); setError(''); }}
            className={`flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-medium transition-colors border ${
              mode === id
                ? 'bg-violet-600 text-white border-violet-600'
                : 'bg-white/70 dark:bg-white/[0.04] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-violet-400/50'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span className="whitespace-nowrap">{label}</span>
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => handleSubmit(e, false)}
        className="rounded-3xl p-6 bg-white/80 dark:bg-white/[0.045] backdrop-blur-xl border border-slate-200 dark:border-white/10 space-y-4"
      >
        {mode === 'video' && (
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Video title</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Midnight cityscape handheld test"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              >
                {['Filmmaking', 'Music', 'Travel', 'Tech', 'Gaming', 'Education', 'Lifestyle'].map((c) => (
                  <option key={c} value={c} className="bg-slate-900 text-white">{c}</option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            {mode === 'video' ? 'Description' : mode === 'reel' ? 'Caption' : mode === 'story' ? 'Story text / caption' : 'Post content'}
          </label>
          <textarea
            required={mode !== 'story' || !selectedFile}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Share details with your audience..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
          />
        </div>

        {mode === 'reel' && (
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Hashtags</label>
              <input
                value={hashtags}
                onChange={(e) => setHashtags(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Trim Start ({trimStart}s)
              </label>
              <input
                type="range"
                min={0}
                max={60}
                value={trimStart}
                onChange={(e) => setTrimStart(Number(e.target.value))}
                className="w-full accent-violet-500 mt-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Trim End ({trimEnd}s)
              </label>
              <input
                type="range"
                min={5}
                max={90}
                value={trimEnd}
                onChange={(e) => setTrimEnd(Number(e.target.value))}
                className="w-full accent-cyan-500 mt-2"
              />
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
                className="accent-violet-600 w-4 h-4"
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

        {/* File picker (gallery / camera) */}
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/20 p-5 text-center space-y-2">
          <Upload className="w-6 h-6 mx-auto text-violet-500" />
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
            <span>{selectedFile ? selectedFile.name : 'Choose photo or video file (optional)'}</span>
            <input
              type="file"
              accept={mode === 'post' ? 'image/*' : 'video/*,image/*'}
              className="hidden"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            />
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Supports MP4, WebM, MOV, JPG, PNG, WebP up to 150 MB. Uses system photo/video picker on Android.
          </p>
          {busy && uploadPct > 0 && (
            <div className="max-w-xs mx-auto pt-2">
              <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all" style={{ width: `${uploadPct}%` }} />
              </div>
              <p className="text-xs font-mono-num text-slate-500 mt-1">{uploadPct}% uploaded</p>
            </div>
          )}
        </div>

        {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {mode === 'reel' && (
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
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>Publish {mode === 'post' ? 'Post' : mode.charAt(0).toUpperCase() + mode.slice(1)}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
