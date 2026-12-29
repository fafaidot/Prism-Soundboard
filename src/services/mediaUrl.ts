export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Converts a local Windows file path into a URL loadable inside the current runtime:
 * - In Tauri 2 (WebView2): `http://prism-media.localhost/<encoded-path>` (supports HTTP Range 206 + CORS)
 * - In Electron: `file:///<forward-slash-path>`
 * Passes through `data:`, `http://`, `https://`, and `blob:` URLs untouched.
 */
export function toMediaUrl(src?: string | null): string {
  if (!src) return '';
  if (
    src.startsWith('data:') ||
    src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('blob:')
  ) {
    return src;
  }

  let cleanPath = src;
  if (cleanPath.startsWith('file:///')) {
    try {
      cleanPath = decodeURIComponent(cleanPath.slice(8));
    } catch {
      cleanPath = cleanPath.slice(8);
    }
  } else if (cleanPath.startsWith('file://')) {
    try {
      cleanPath = decodeURIComponent(cleanPath.slice(7));
    } catch {
      cleanPath = cleanPath.slice(7);
    }
  }

  if (isTauriRuntime()) {
    const normalized = cleanPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const encoded = normalized
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `http://prism-media.localhost/${encoded}`;
  }

  if (src.startsWith('file://')) {
    return src;
  }
  return 'file:///' + cleanPath.replace(/\\/g, '/');
}
