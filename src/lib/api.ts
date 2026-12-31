// Auth tokens stay strictly in memory (never written to localStorage/sessionStorage).
let memoryToken: string | null = null;
let memoryAdminToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setAdminToken(token: string | null) {
  memoryAdminToken = token;
}

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  useAdminToken = false
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = useAdminToken ? memoryAdminToken || memoryToken : memoryToken;
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const method = (options.method || 'GET').toUpperCase();
  const isSafeRetry = method === 'GET';
  const maxAttempts = isSafeRetry ? 3 : 1;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetch(path, { ...options, headers });
      const text = await res.text();
      let data: unknown = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { error: text || 'Unexpected server response' };
      }
      if (!res.ok) {
        const errMsg =
          typeof data === 'object' && data && 'error' in data
            ? String((data as { error: unknown }).error)
            : `Request failed (${res.status})`;
        const apiErr = new ApiError(errMsg, res.status);
        if (isSafeRetry && [502, 503, 504].includes(res.status) && attempt < maxAttempts - 1) {
          lastError = apiErr;
          await new Promise((r) => window.setTimeout(r, 400 * Math.pow(2, attempt)));
          continue;
        }
        throw apiErr;
      }
      return data as T;
    } catch (err) {
      lastError = err;
      if (err instanceof ApiError) throw err;
      if (isSafeRetry && attempt < maxAttempts - 1) {
        await new Promise((r) => window.setTimeout(r, 400 * Math.pow(2, attempt)));
        continue;
      }
      throw new ApiError(err instanceof Error ? err.message : 'Network error', 0);
    }
  }
  throw lastError instanceof Error ? lastError : new ApiError('Request failed', 0);
}

export function uploadFileWithProgress(
  category: 'videos' | 'reels' | 'stories' | 'avatars' | 'chat' | 'posts',
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ url: string; filename: string; mimeType: string; size: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/uploads/${category}`, true);
    if (memoryToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${memoryToken}`);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(json);
        } else {
          reject(new ApiError(json.error || 'Upload failed', xhr.status));
        }
      } catch {
        reject(new ApiError('Upload failed', xhr.status));
      }
    };
    xhr.onerror = () => reject(new ApiError('Network error during upload', 0));
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

export function getWebSocketUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}
