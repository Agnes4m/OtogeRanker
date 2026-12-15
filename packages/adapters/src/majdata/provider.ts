import {
  ProviderError,
  type BindableProvider,
  type BoundAccount,
  type Credential,
  type FetchLike,
  type ProviderDescriptor,
  type ScoreSource,
} from '@or/core';
import { request } from '../http.js';
import {
  cookieHeader,
  mergeCookie,
  parseCookieJar,
  readSetCookies,
  type CookieJar,
} from '../cookies.js';
import { md5Hex } from '../md5.js';
import {
  MAJDATA_BASE,
  MAJDATA_INFO_SCHEMA,
  MAJDATA_NAMES,
  MAJDATA_SCORES_SCHEMA,
  MajdataPayloadSchema,
  majdataAvatarUrl,
  majdataTotals,
  type MajdataPayload,
  type MajdataScore,
} from './domain.js';

const MAJDATA_ORIGIN = 'https://majdata.net';

/** Parse one `Set-Cookie` value into a jar entry. */
function cookieFromHeader(raw: string): { name: string; value: string; path: string; secure?: boolean; expiresAt?: number } | null {
  const eq = raw.indexOf('=');
  if (eq <= 0) return null;
  const name = raw.slice(0, eq).trim();
  const value = (raw.slice(eq + 1).split(';')[0] ?? '').trim();
  if (!name) return null;
  const cookie: { name: string; value: string; path: string; secure?: boolean; expiresAt?: number } = {
    name,
    value,
    path: (raw.match(/;\s*Path=([^;]+)/i)?.[1] ?? '/').trim() || '/',
  };
  if (/;\s*Secure/i.test(raw)) cookie.secure = true;
  const expiresRaw = raw.match(/;\s*Expires=([^;]+)/i)?.[1];
  if (expiresRaw) {
    const time = Date.parse(expiresRaw);
    if (Number.isFinite(time)) cookie.expiresAt = time;
  }
  return cookie;
}

/**
 * majdata.net speaks a PHP session: login posts a form and the server
 * answers with a `Set-Cookie`. That cookie is the only credential we keep.
 */
export class MajdataSource implements ScoreSource<MajdataPayload> {
  readonly providerId = 'majdata-net';

  private jar: CookieJar | null;

  constructor(
    private readonly credential: Credential,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly cache = new Map<string, MajdataPayload>(),
  ) {
    this.jar = parseCookieJar(credential.value);
  }

  private cacheKey(): string {
    return `majdata:majdata-net:${this.credential.value ?? 'anon'}`;
  }

  /** The session cookie may rotate; the UI persists the latest jar. */
  currentCredential(): Credential {
    return {
      mode: 'cookie-jar',
      value: this.jar ? JSON.stringify(this.jar) : this.credential.value,
      refreshedAt: new Date().toISOString(),
    };
  }

  async readCached(): Promise<MajdataPayload | null> {
    return this.cache.get(this.cacheKey()) ?? null;
  }

  /** GET with the session cookie; rotated cookies are absorbed into the jar. */
  private async call(path: string, signal?: AbortSignal): Promise<unknown> {
    const url = `${MAJDATA_BASE}${path}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    const cookie = cookieHeader(this.jar, url);
    if (cookie) headers.Cookie = cookie;

    const response = await request(this.fetchImpl, url, { method: 'GET', headers, signal });
    for (const raw of readSetCookies(response)) {
      const cookie = cookieFromHeader(raw);
      if (cookie && this.jar) this.jar = mergeCookie(this.jar, cookie);
    }
    const text = await response.text();
    try {
      return JSON.parse(text) as unknown;
    } catch (err) {
      throw new ProviderError('upstream_schema', 'majdata 返回的不是合法 JSON', false, err);
    }
  }

  async readFresh(signal?: AbortSignal): Promise<MajdataPayload> {
    if (!this.jar) {
      throw new ProviderError('authentication', 'majdata 会话已失效，请重新绑定账号', false);
    }

    const infoRaw = await this.call('/account/info/', signal);
    const info = MAJDATA_INFO_SCHEMA.safeParse(infoRaw);
    if (!info.success) {
      throw new ProviderError('upstream_schema', 'majdata 账号信息结构不匹配', false, info.error);
    }

    const scoresRaw = await this.call('/account/scores', signal);
    const parsedScores = MAJDATA_SCORES_SCHEMA.safeParse(scoresRaw);
    if (!parsedScores.success) {
      throw new ProviderError('upstream_schema', 'majdata 成绩结构不匹配', false, parsedScores.error);
    }

    const scores: MajdataScore[] = parsedScores.data.map((record) => {
      const song = record.chartInfo;
      const difficulty = MAJDATA_NAMES[record.chartLevel] ?? 'Easy';
      const levelConstant = Number.parseFloat(song.levels[record.chartLevel] ?? '');
      return {
        chartId: `${song.id}:${record.chartLevel}`,
        songId: song.id,
        title: song.title,
        artist: song.artist,
        designer: song.designer,
        uploader: song.uploader,
        difficultyIndex: record.chartLevel,
        difficulty,
        levelConstant: Number.isFinite(levelConstant) ? levelConstant : 0,
        accDx: record.acc.dx,
        accClassic: record.acc.classic,
        dxScore: record.dxScore,
        comboState: record.comboState,
        hash: record.hash,
        playedAt: record.timestamp ?? null,
      };
    });

    const totals = majdataTotals(parsedScores.data);
    return MajdataPayloadSchema.parse({
      kind: 'majdata',
      displayName: info.data.username,
      playerRating: totals.total,
      playerScore: {
        label: 'DX · Classic',
        value: totals.total,
        display: `${totals.dx.toFixed(4)}% · ${totals.classic.toFixed(4)}%`,
      },
      source: {
        kind: 'majdata-net',
        label: 'majdata',
        updatedAt: new Date().toISOString(),
        isStale: false,
      },
      scores,
    });
  }

  async persist(payload: MajdataPayload): Promise<void> {
    this.cache.set(this.cacheKey(), payload);
  }
}

export const majdataDescriptor: ProviderDescriptor = {
  id: 'majdata-net',
  title: 'majdata',
  detail: '舞萌 DX 成绩查询，需要账号密码',
  gameIds: ['majdata'],
  bindingKind: 'credentials',
  fields: [
    {
      key: 'username',
      label: '用户名',
      type: 'text',
      placeholder: 'majdata 用户名',
      required: true,
      publicValue: true,
    },
    {
      key: 'password',
      label: '密码',
      type: 'password',
      required: true,
      hint: '密码仅用于换取会话 Cookie，不会被保存',
    },
  ],
};

/** Log in and return the session cookie jar. */
export async function majdataLogin(
  fetchImpl: FetchLike,
  username: string,
  password: string,
  signal?: AbortSignal,
): Promise<CookieJar> {
  const user = username.trim();
  if (!user) throw new ProviderError('authentication', '请输入 majdata 用户名', false);

  const form = new FormData();
  form.append('username', user);
  form.append('password', md5Hex(password));
  form.append('rememberMe', 'true');

  const response = await request(fetchImpl, `${MAJDATA_BASE}/account/Login`, {
    method: 'POST',
    body: form,
    signal,
  });

  const raw = readSetCookies(response);
  if (raw.length === 0) {
    throw new ProviderError('authentication', 'majdata 登录失败：用户名或密码错误', false);
  }

  let jar: CookieJar = { origin: MAJDATA_ORIGIN, cookies: [] };
  for (const header of raw) {
    const cookie = cookieFromHeader(header);
    if (cookie) jar = mergeCookie(jar, cookie);
  }
  if (jar.cookies.length === 0) {
    throw new ProviderError('authentication', 'majdata 登录失败：未返回会话 Cookie', false);
  }
  return jar;
}

export const majdataProvider: BindableProvider = {
  id: 'majdata-net',
  title: 'majdata',
  credentialMode: 'cookie-jar',
  gameIds: ['majdata'],
  descriptor: majdataDescriptor,

  createSource({ credential, fetchImpl }): ScoreSource {
    return new MajdataSource(credential, fetchImpl);
  },

  async bind({ values, fetchImpl }): Promise<{ account: BoundAccount; credential: Credential }> {
    const jar = await majdataLogin(fetchImpl, values.username ?? '', values.password ?? '');
    const headers: Record<string, string> = { Accept: 'application/json' };
    const cookie = cookieHeader(jar, `${MAJDATA_BASE}/account/info/`);
    if (cookie) headers.Cookie = cookie;
    const response = await request(fetchImpl, `${MAJDATA_BASE}/account/info/`, { headers });
    const infoRaw = (await response.json()) as unknown;
    const info = MAJDATA_INFO_SCHEMA.safeParse(infoRaw);
    if (!info.success) {
      throw new ProviderError('upstream_schema', 'majdata 账号信息结构不匹配', false, info.error);
    }
    const username = info.data.username;
    return {
      account: {
        id: `majdata:majdata-net:${username}`,
        gameId: 'majdata',
        providerId: 'majdata-net',
        userId: username,
        displayName: username,
        scoreLabel: 'DX · Classic',
        scoreDisplay: '—',
        providerTitle: 'majdata',
        avatarUrl: majdataAvatarUrl(username),
      },
      credential: { mode: 'cookie-jar', value: JSON.stringify(jar) },
    };
  },
};
