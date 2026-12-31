/**
 * Centralized Media Storage Service for Me&U.
 *
 * Designed as a single adapter layer so the app works right now on the
 * Express storage server (/api/uploads/:category + /api/media/:category/:file)
 * and can route playback URLs through Cloudflare R2 / Firebase CDN simply by
 * setting VITE_MEDIA_CDN_BASE_URL — with zero UI component rewrites.
 */

import { ApiError, getAuthToken } from './api';

export type MediaCategory = 'videos' | 'reels' | 'stories' | 'avatars' | 'chat' | 'posts';

export const UPLOAD_LIMITS = {
  imageMaxBytes: 5 * 1024 * 1024, // 5 MB
  videoMaxBytes: 30 * 1024 * 1024, // 30 MB
  videoMaxDurationSec: 60, // 60 seconds
  chatFileMaxBytes: 25 * 1024 * 1024, // 25 MB
  allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  allowedVideoTypes: ['video/mp4', 'video/webm', 'video/quicktime'],
} as const;

export interface UploadResult {
  url: string;
  playbackUrl: string;
  storagePath: string;
  filename: string;
  mimeType: string;
  size: number;
  durationSec?: number | null;
}

export interface UploadOptions {
  category: MediaCategory;
  file: File;
  userId?: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  maxRetries?: number;
}

/** Kill-switch: set VITE_ENABLE_UPLOADS=false in .env to pause uploads during spikes. */
export function areUploadsEnabled(): boolean {
  const raw = import.meta.env.VITE_ENABLE_UPLOADS;
  if (raw === undefined || raw === null || raw === '') return true;
  return String(raw).toLowerCase() !== 'false';
}

export function getMediaCdnBaseUrl(): string {
  const raw = String(import.meta.env.VITE_MEDIA_CDN_BASE_URL || '').trim();
  return raw ? raw.replace(/\/+$/, '') : '';
}

/**
 * Routes `/api/media/...` URLs through `VITE_MEDIA_CDN_BASE_URL` when configured,
 * otherwise falls back cleanly to the app origin / relative media URL.
 */
export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cdnBase = getMediaCdnBaseUrl();
  if (cdnBase && trimmed.startsWith('/api/media/')) {
    const mediaPath = trimmed.replace(/^\/api\/media/, '');
    return `${cdnBase}${mediaPath}`;
  }
  return trimmed;
}

export function buildStoragePath(category: MediaCategory, userId: string, filename: string): string {
  const ext = filename.includes('.') ? filename.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') : 'bin';
  const safeUid = (userId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '');
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return `${category}/${safeUid}/${stamp}.${ext}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Probes video duration in-browser without uploading anything first. */
export function probeVideoDurationSec(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (!file.type.startsWith('video/')) {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    const cleanup = () => {
      video.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 5000);
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : null;
      cleanup();
      resolve(dur);
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };
    video.src = url;
  });
}

export interface ValidationResult {
  ok: boolean;
  error?: string;
  durationSec?: number | null;
}

/**
 * Enforces strict client-side upload checks before any network transfer starts:
 * - Images: max 5 MB (JPEG/PNG/WebP/GIF)
 * - Videos/Reels: max 30 MB and max 60 seconds (MP4/WebM/MOV)
 */
export async function validateMediaFile(category: MediaCategory, file: File): Promise<ValidationResult> {
  if (!areUploadsEnabled()) {
    return { ok: false, error: 'Uploads are temporarily paused for maintenance. Please try again soon.' };
  }
  if (!file || file.size === 0) {
    return { ok: false, error: 'Selected file is empty.' };
  }

  const isImage = file.type.startsWith('image/');
  const isVideo = file.type.startsWith('video/');

  if (category === 'chat') {
    if (file.size > UPLOAD_LIMITS.chatFileMaxBytes) {
      return { ok: false, error: `Chat attachment exceeds ${formatBytes(UPLOAD_LIMITS.chatFileMaxBytes)} limit.` };
    }
    return { ok: true };
  }

  if (category === 'avatars' || category === 'posts') {
    if (!UPLOAD_LIMITS.allowedImageTypes.includes(file.type as (typeof UPLOAD_LIMITS.allowedImageTypes)[number])) {
      return { ok: false, error: 'Only JPEG, PNG, WebP, or GIF images are allowed.' };
    }
    if (file.size > UPLOAD_LIMITS.imageMaxBytes) {
      return { ok: false, error: `Image is too large (${formatBytes(file.size)}). Max allowed is 5 MB.` };
    }
    return { ok: true };
  }

  // Videos, Reels, Stories
  if (isImage) {
    if (!UPLOAD_LIMITS.allowedImageTypes.includes(file.type as (typeof UPLOAD_LIMITS.allowedImageTypes)[number])) {
      return { ok: false, error: 'Only JPEG, PNG, WebP, or GIF images are allowed.' };
    }
    if (file.size > UPLOAD_LIMITS.imageMaxBytes) {
      return { ok: false, error: `Image is too large (${formatBytes(file.size)}). Max allowed is 5 MB.` };
    }
    return { ok: true };
  }

  if (isVideo) {
    if (!UPLOAD_LIMITS.allowedVideoTypes.includes(file.type as (typeof UPLOAD_LIMITS.allowedVideoTypes)[number])) {
      return { ok: false, error: 'Only MP4, WebM, or MOV videos are supported.' };
    }
    if (file.size > UPLOAD_LIMITS.videoMaxBytes) {
      return {
        ok: false,
        error: `Video is too large (${formatBytes(file.size)}). Max allowed is 30 MB for smooth playback.`,
      };
    }
    const durationSec = await probeVideoDurationSec(file);
    if (durationSec !== null && durationSec > UPLOAD_LIMITS.videoMaxDurationSec) {
      return {
        ok: false,
        error: `Video is ${Math.round(durationSec)}s long. Max allowed length is ${UPLOAD_LIMITS.videoMaxDurationSec}s.`,
        durationSec,
      };
    }
    return { ok: true, durationSec };
  }

  return { ok: false, error: 'Unsupported file format. Please choose a photo or video.' };
}

function sendXhrUpload(
  category: MediaCategory,
  file: File,
  storagePath: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<{ url: string; filename: string; mimeType: string; size: number }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiError('Upload cancelled.', 499));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/uploads/${category}`, true);
    const token = getAuthToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.setRequestHeader('X-Storage-Path', storagePath);
    xhr.setRequestHeader('X-Cache-Control', 'public, max-age=31536000');

    const abortHandler = () => {
      xhr.abort();
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      signal?.removeEventListener('abort', abortHandler);
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(json);
        } else {
          reject(new ApiError(json.error || `Upload failed (${xhr.status})`, xhr.status));
        }
      } catch {
        reject(new ApiError('Unexpected response from storage server.', xhr.status));
      }
    };
    xhr.onerror = () => {
      signal?.removeEventListener('abort', abortHandler);
      reject(new ApiError('Network error during upload.', 0));
    };
    xhr.onabort = () => {
      signal?.removeEventListener('abort', abortHandler);
      reject(new ApiError('Upload cancelled.', 499));
    };

    const form = new FormData();
    form.append('file', file);
    form.append('storagePath', storagePath);
    xhr.send(form);
  });
}

/**
 * Validates, generates a unique per-user storage path, uploads with real-time progress,
 * supports AbortSignal cancellation, and retries transient failures with exponential backoff.
 */
export async function uploadMedia(opts: UploadOptions): Promise<UploadResult> {
  const { category, file, userId = 'me', onProgress, signal, maxRetries = 2 } = opts;

  const check = await validateMediaFile(category, file);
  if (!check.ok) {
    throw new ApiError(check.error || 'File validation failed.', 400);
  }

  const storagePath = buildStoragePath(category, userId, file.name);
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) {
      throw new ApiError('Upload cancelled.', 499);
    }
    try {
      const res = await sendXhrUpload(category, file, storagePath, onProgress, signal);
      return {
        ...res,
        storagePath,
        playbackUrl: resolveMediaUrl(res.url),
        durationSec: check.durationSec ?? null,
      };
    } catch (err) {
      lastErr = err;
      const status = err instanceof ApiError ? err.status : 0;
      // Do not retry user cancellations or validation/auth errors (4xx)
      if (status === 499 || (status >= 400 && status < 500 && status !== 429)) {
        throw err;
      }
      if (attempt < maxRetries) {
        const delayMs = 600 * Math.pow(2, attempt);
        await new Promise((r) => window.setTimeout(r, delayMs));
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new ApiError('Upload failed after retries.', 0);
}
