import { Capacitor, registerPlugin } from '@capacitor/core';
import type { FetchLike } from '@or/adapter-maimai';

type NativeHttpResult = {
  status: number;
  ok: boolean;
  body: string;
  headers: Record<string, string>;
};

interface NativeHttpPlugin {
  request(options: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string | null;
    timeoutMs?: number;
  }): Promise<NativeHttpResult>;
}

const NativeHttp = registerPlugin<NativeHttpPlugin>('NativeHttp');

/**
 * FetchLike implementation backed by the native Android HttpURLConnection.
 * Mirrors rRanker's expo/fetch approach so the WebView's DNS/CORS cannot
 * interfere with upstream requests. Falls back to globalThis.fetch off-device.
 */
export const nativeFetch: FetchLike = async (url, init) => {
  if (!isRunningInAndroidWebView()) {
    return globalThis.fetch(url, init);
  }
  const headers: Record<string, string> = {};
  if (init?.headers) {
    const h = init.headers as Record<string, string>;
    if (typeof (init.headers as Headers).forEach === 'function') {
      (init.headers as Headers).forEach((v, k) => { headers[k] = v; });
    } else {
      Object.assign(headers, h);
    }
  }
  const result = await NativeHttp.request({
    url,
    method: init?.method ?? 'GET',
    headers,
    body: typeof init?.body === 'string' ? init.body : null,
  });
  return new Response(result.body, {
    status: result.status,
    headers: result.headers,
  });
};

/**
 * Detect the Capacitor Android WebView robustly. On some embedded WebViews the
 * `androidBridge` global that Capacitor.isNativePlatform() checks is not
 * exposed, so fall back to the user-agent.
 */
function isRunningInAndroidWebView(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  try {
    return /android/i.test(navigator.userAgent);
  } catch {
    return false;
  }
}
