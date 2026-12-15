import { ProviderError, providerErrorCodeFromStatus, type FetchLike } from '@or/core';

export interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  signal?: AbortSignal;
  /** Milliseconds before the request is aborted. Default 15000. */
  timeoutMs?: number;
}

/**
 * Performs an HTTP request and returns the raw `Response`.
 * Errors are normalized into `ProviderError` so the UI can react uniformly.
 */
export async function request(
  fetchImpl: FetchLike,
  url: string,
  options: RequestOptions = {},
): Promise<Response> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 15_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onOuterAbort, { once: true });
  try {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: options.method ?? 'GET',
        headers: options.headers,
        body: options.body ?? null,
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      const aborted = controller.signal.aborted;
      if (aborted && !options.signal?.aborted) {
        throw new ProviderError('timeout', `请求超时（${timeoutMs}ms）`, true, err);
      }
      throw new ProviderError('network', `无法连接到 ${hostOf(url)}`, true, err);
    }
    if (!response.ok) {
      const code = providerErrorCodeFromStatus(response.status);
      let detail = '';
      try {
        const body = await response.text();
        if (body) detail = `: ${body.slice(0, 200)}`;
      } catch {
        /* upstream sent no readable body */
      }
      throw new ProviderError(
        code,
        `${hostOf(url)} HTTP ${response.status}${detail}`,
        code === 'network' || code === 'rate_limited' || code === 'timeout',
      );
    }
    return response;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onOuterAbort);
  }
}

/** Performs a request and parses the body as JSON. */
export async function requestJson<T = unknown>(
  fetchImpl: FetchLike,
  url: string,
  options: RequestOptions = {},
): Promise<T> {
  const response = await request(fetchImpl, url, options);
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    throw new ProviderError('upstream_schema', `${hostOf(url)} 返回的不是合法 JSON`, false, err);
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
