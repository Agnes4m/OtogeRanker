import { z } from 'zod';
import {
  ProviderError,
  providerErrorCodeFromStatus,
  type BindResult,
  type BindableProvider,
  type Credential,
  type FetchLike,
  type ProviderDescriptor,
  type ScoreSource,
} from '@or/core';
import { MaimaiPayloadSchema, type MaimaiPayload, type MaimaiScore } from './domain.js';
import { difficultyFromLevelLabel } from './adapter.js';
import { calculateChartRating } from './rating.js';

const BASE_URL = 'https://www.diving-fish.com/api/maimaidxprober';

/** Upstream record contract — validated at the boundary (mirrors `safeParse`). */
const DivingFishRecordSchema = z.object({
  achievements: z.number().finite().min(0),
  ds: z.number().finite().nonnegative(),
  dxScore: z.number().int().nonnegative().nullable(),
  fc: z.string().nullable().optional(),
  fs: z.string().nullable().optional(),
  level: z.string(),
  level_index: z.number().int().min(0),
  level_label: z.string().optional(),
  ra: z.number().int().nonnegative().optional(),
  rate: z.string(),
  song_id: z.union([z.number(), z.string()]),
  title: z.string(),
  type: z.string(),
  version: z.string().optional(),
}).passthrough();

const DivingFishResponseSchema = z.object({
  additional_rating: z.number().int().nonnegative().optional(),
  nickname: z.string().optional(),
  plate: z.string().optional(),
  rating: z.number().int().nonnegative().optional(),
  /** Legacy flat shape (older /player/records responses and test fixtures). */
  records: z.array(DivingFishRecordSchema).optional(),
  /** Current shape from /query/player: { sd: [...35], dx: [...15] }. */
  charts: z.object({
    sd: z.array(DivingFishRecordSchema).optional().default([]),
    dx: z.array(DivingFishRecordSchema).optional().default([]),
  }).passthrough().optional(),
  username: z.string().optional(),
}).passthrough();

type RawRecord = z.infer<typeof DivingFishRecordSchema>;
type RawResponse = z.infer<typeof DivingFishResponseSchema>;

function normalizeStatus(value: string | null | undefined): string | null {
  const v = value?.trim();
  if (!v || v.toLowerCase() === 'sync') return null;
  return v;
}

function toMaimaiScore(raw: RawRecord): MaimaiScore {
  const chartType = raw.type.toUpperCase() === 'DX' ? 'DX' : 'SD';
  const difficulty = difficultyFromLevelLabel(raw.level_label);
  return {
    songId: String(raw.song_id),
    title: raw.title,
    chartType,
    levelIndex: raw.level_index,
    level: raw.level,
    difficulty,
    difficultyConstant: raw.ds,
    achievements: raw.achievements,
    dxScore: raw.dxScore ?? null,
    rating: raw.ra ?? calculateChartRating(raw.ds, raw.achievements),
    rate: raw.rate,
    fc: normalizeStatus(raw.fc),
    fs: normalizeStatus(raw.fs),
    version: raw.version ?? 'unknown',
  };
}

export type { FetchLike };

/** Provider-specific data source: knows HTTP, credentials, and the upstream wire format. */
export class DivingFishSource implements ScoreSource<MaimaiPayload> {
  readonly providerId = 'diving-fish';

  constructor(
    private readonly credential: Credential,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly cache = new Map<string, MaimaiPayload>(),
  ) {}

  private cacheKey(): string {
    return `maimai:diving-fish:${this.credential.mode}:${this.credential.value ?? 'anon'}`;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.credential.mode === 'jwt') headers.Cookie = `jwt_token=${this.credential.value}`;
    if (this.credential.mode === 'import-token') headers['Import-Token'] = this.credential.value ?? '';
    return headers;
  }

  async readCached(): Promise<MaimaiPayload | null> {
    return this.cache.get(this.cacheKey()) ?? null;
  }

  async readFresh(signal?: AbortSignal): Promise<MaimaiPayload> {
    const mode = this.credential.mode;
    if (mode !== 'jwt' && mode !== 'import-token' && mode !== 'qq') {
      throw new ProviderError('authentication', 'diving-fish requires qq, jwt or import-token credential', false);
    }
    let response: Response;
    try {
      if (mode === 'qq') {
        // Public endpoint: no token needed, but only b50 and subject to the player's privacy setting.
        const qq = this.credential.value?.trim();
        if (!qq) throw new ProviderError('authentication', 'QQ 号不能为空', false);
        response = await this.fetchImpl(`${BASE_URL}/query/player`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ qq, b50: '1' }),
          signal,
        });
      } else {
        response = await this.fetchImpl(`${BASE_URL}/player/records`, {
          headers: this.headers(),
          signal,
        });
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      throw new ProviderError('network', 'cannot reach diving-fish', true, err);
    }
    if (!response.ok) {
      const code = providerErrorCodeFromStatus(response.status);
      let detail = '';
      try {
        const body = await response.json() as { message?: unknown };
        if (typeof body.message === 'string') detail = `: ${body.message}`;
      } catch { /* upstream did not return a JSON error body */ }
      throw new ProviderError(code, `diving-fish HTTP ${response.status}${detail}`, code === 'network' || code === 'rate_limited' || code === 'timeout');
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch (err) {
      throw new ProviderError('upstream_schema', 'diving-fish returned invalid JSON', false, err);
    }
    const parsed = DivingFishResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new ProviderError('upstream_schema', 'diving-fish response schema mismatch', false, parsed.error);
    }
    return this.toPayload(parsed.data);
  }

  private toPayload(data: RawResponse): MaimaiPayload {
    const displayName = data.nickname ?? data.username ?? '水鱼玩家';
    const records = data.records ?? [
      ...(data.charts?.sd ?? []),
      ...(data.charts?.dx ?? []),
    ];
    return MaimaiPayloadSchema.parse({
      kind: 'maimai',
      displayName,
      playerRating: data.rating ?? 0,
      playerScore: {
        label: 'Rating',
        value: data.rating ?? 0,
        display: String(data.rating ?? 0),
      },
      source: {
        kind: 'diving-fish',
        label: '水鱼查分器',
        updatedAt: new Date().toISOString(),
        isStale: false,
      },
      scores: records.map(toMaimaiScore),
    });
  }

  async persist(payload: MaimaiPayload): Promise<void> {
    this.cache.set(this.cacheKey(), payload);
  }
}

export const divingFishDescriptor: ProviderDescriptor = {
  id: 'diving-fish',
  title: '水鱼查分器',
  detail: '免 token 查 b50，或用 Import-Token 拉取完整成绩',
  gameIds: ['maimai'],
  bindingKind: 'import-token',
  fields: [
    {
      key: 'qq',
      label: 'QQ 号',
      type: 'tel',
      placeholder: '注册水鱼账号时绑定的 QQ 号',
      required: false,
      publicValue: true,
      hint: '仅能查 b50（35 首 SD + 15 首 DX），受玩家隐私设置影响',
    },
    {
      key: 'token',
      label: 'Import-Token',
      type: 'password',
      placeholder: '在水鱼查分器「编辑个人资料」中生成',
      required: false,
      hint: '填入可获取完整成绩，隐私玩家也可见',
    },
  ],
  requireOneOf: ['qq', 'token'],
};

export const divingFishProvider: BindableProvider = {
  id: 'diving-fish',
  title: '水鱼查分器',
  credentialMode: 'import-token',
  gameIds: ['maimai'],
  descriptor: divingFishDescriptor,
  createSource({ credential, fetchImpl }): ScoreSource {
    return new DivingFishSource(credential, fetchImpl);
  },
  async bind({ values, fetchImpl }): Promise<BindResult> {
    const token = values.token?.trim();
    const qq = values.qq?.trim();
    if (!token && !qq) {
      throw new ProviderError('authentication', '请填写 QQ 号或 Import-Token', false);
    }
    const credential: Credential = token
      ? { mode: 'import-token', value: token }
      : { mode: 'qq', value: qq };
    // Probe the upstream so an invalid token fails fast at bind time.
    const probe = new DivingFishSource(credential, fetchImpl);
    const payload = await probe.readFresh();
    const userId = token ? (token.slice(0, 8) || 'token') : (qq as string);
    return {
      account: {
        id: `maimai:diving-fish:${userId}`,
        gameId: 'maimai',
        providerId: 'diving-fish',
        userId,
        displayName: payload.displayName,
        scoreLabel: 'Rating',
        scoreDisplay: String(payload.playerRating),
        providerTitle: '水鱼查分器',
        avatarUrl: null,
      },
      credential,
    };
  },
};
