/**
 * A tiny cookie jar for sources that authenticate with a server session.
 *
 * The jar is serializable so it can be persisted next to the credential and
 * restored on the next launch (majdata.net keeps a PHP session cookie).
 */

export interface StoredCookie {
  name: string;
  value: string;
  path: string;
  /** Epoch milliseconds; `undefined` means a session cookie. */
  expiresAt?: number;
  secure?: boolean;
  httpOnly?: boolean;
}

export interface CookieJar {
  /** Origin the cookies belong to, e.g. `https://majdata.net`. */
  origin: string;
  cookies: StoredCookie[];
}

/**
 * Split a combined `Set-Cookie` header.
 * A single header may carry several cookies separated by `,` — but only when
 * the following token looks like `name=` (dates contain commas too).
 */
export function splitSetCookieHeader(header: string): string[] {
  return header
    .split(/,(?=\s*[^;,=\s]+=)/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Parse one `Set-Cookie` value into a cookie record. */
export function parseSetCookie(header: string, now = Date.now()): StoredCookie | null {
  const segments = header.split(';');
  const pair = segments[0] ?? '';
  const attributes = segments.slice(1);
  const eq = pair.indexOf('=');
  if (eq <= 0) return null;
  const name = pair.slice(0, eq).trim();
  const value = pair.slice(eq + 1).trim();
  if (!name) return null;

  const cookie: StoredCookie = { name, value, path: '/' };
  for (const attribute of attributes) {
    const index = attribute.indexOf('=');
    const key = (index === -1 ? attribute : attribute.slice(0, index)).trim().toLowerCase();
    const attrValue = index === -1 ? '' : attribute.slice(index + 1).trim();
    if (key === 'path' && attrValue) {
      cookie.path = attrValue.startsWith('/') ? attrValue : '/';
    } else if (key === 'max-age' && attrValue) {
      const seconds = Number(attrValue);
      if (Number.isFinite(seconds)) cookie.expiresAt = now + seconds * 1000;
    } else if (key === 'expires' && attrValue) {
      const time = Date.parse(attrValue);
      if (Number.isFinite(time)) cookie.expiresAt = time;
    } else if (key === 'secure') {
      cookie.secure = true;
    } else if (key === 'httponly') {
      cookie.httpOnly = true;
    }
  }
  return cookie;
}

/** Merge one incoming cookie into the jar (replacing same name+path). */
export function mergeCookie(jar: CookieJar, cookie: StoredCookie): CookieJar {
  const key = `${cookie.name}:${cookie.path}`;
  const kept = jar.cookies.filter((existing) => `${existing.name}:${existing.path}` !== key);
  if (cookie.expiresAt !== undefined && cookie.expiresAt <= Date.now()) {
    return { origin: jar.origin, cookies: kept };
  }
  return { origin: jar.origin, cookies: [...kept, cookie] };
}

function pathMatches(cookiePath: string, requestPath: string): boolean {
  if (cookiePath === '/') return true;
  if (requestPath === cookiePath) return true;
  return requestPath.startsWith(cookiePath.endsWith('/') ? cookiePath : `${cookiePath}/`);
}

/** Build the `Cookie` request header for a jar, or `null` when empty. */
export function cookieHeader(
  jar: CookieJar | null,
  url: string,
  now = Date.now(),
): string | null {
  if (!jar || jar.cookies.length === 0) return null;
  const secureTarget = url.startsWith('https://');
  const requestPath = (() => {
    try {
      return new URL(url).pathname || '/';
    } catch {
      return '/';
    }
  })();

  const usable = jar.cookies
    .filter((cookie) => cookie.expiresAt === undefined || cookie.expiresAt > now)
    .filter((cookie) => !cookie.secure || secureTarget)
    .filter((cookie) => pathMatches(cookie.path, requestPath))
    .sort((a, b) => b.path.length - a.path.length);

  if (usable.length === 0) return null;
  return usable.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
}

/** Read every `Set-Cookie` value from a response, across fetch implementations. */
export function readSetCookies(response: Response): string[] {
  const headers = response.headers as Headers & {
    getSetCookie?: () => string[];
    _rawHeaders?: string[];
  };
  const out: string[] = [];
  if (typeof headers.getSetCookie === 'function') {
    out.push(...headers.getSetCookie());
  }
  if (out.length === 0 && Array.isArray(headers._rawHeaders)) {
    const raw = headers._rawHeaders;
    for (let i = 0; i < raw.length; i += 2) {
      if ((raw[i] ?? '').toLowerCase() === 'set-cookie') out.push(raw[i + 1] ?? '');
    }
  }
  if (out.length === 0) {
    const single = headers.get('set-cookie');
    if (single) out.push(...splitSetCookieHeader(single));
  }
  return out.filter((value) => value.length > 0);
}

/** Parse a `CookieJar` back from its serialized form. */
export function parseCookieJar(value: string | null | undefined): CookieJar | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as CookieJar;
    if (!parsed || typeof parsed.origin !== 'string' || !Array.isArray(parsed.cookies)) return null;
    return parsed;
  } catch {
    return null;
  }
}
