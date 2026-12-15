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

const BASE_URL = 'https://maimai.lxns.net/api/v0';

/**
 * Upstream record contract — validated at the boundary.
 * See https://maimai.lxns.net/docs/api/maimai (Score struct).
 */
const LXNSScoreSchema = z.object({
  id: z.number().int(),
  song_name: z.string().optional(),
  level: z.string(),
  level_index: z.number().int().min(0).max(4),
  achievements: z.number().finite().min(0),
  fc: z.string().nullable().optional(),
  fs: z.string().nullable().optional(),
  dx_score: z.number().int().nonnegative().nullable().optional(),
  dx_rating: z.number().finite().nullable().optional(),
  rate: z.string().optional(),
  type: z.string(),
}).passthrough();

const LXNSPlayerSchema = z.object({
  name: z.string(),
  rating: z.number().int().nonnegative(),
  friend_code: z.number().optional(),
}).passthrough();

const LXNSResponseSchema = z.object({
  success: z.boolean(),
  code: z.number().int().optional(),
  message: z.string().optional(),
  data: z.unknown().optional(),
});

type RawScore = z.infer<typeof LXNSScoreSchema>;
type RawPlayer = z.infer<typeof LXNSPlayerSchema>;

const CHART_TYPE_BY_SONG_TYPE: Record<string, MaimaiScore['chartType']> = {
  standard: 'SD',
  dx: 'DX',
  utage: 'UTAGE',
};

function normalizeStatus(value: string | null | undefined): string | null {
  const v = value?.trim();
  if (!v || v.toLowerCase() === 'sync') return null;
  return v;
}

function toMaimaiScore(raw: RawScore): MaimaiScore {
  const chartType = CHART_TYPE_BY_SONG_TYPE[raw.type] ?? (Number(raw.id) >= 100000 ? 'UTAGE' : 'SD');
  return {
    songId: String(raw.id),
    title: raw.song_name ?? `song ${raw.id}`,
    chartType,
    levelIndex: raw.level_index,
    level: raw.level,
    difficulty: difficultyFromLevelLabel(
      ['basic', 'advanced', 'expert', 'master', 'remaster'][raw.level_index] ?? undefined,
    ),
    // LXNS 个人 API 不返回定数（ds）；rating 优先用上游 dx_rating，否则置 0
    difficultyConstant: 0,
    achievements: raw.achievements,
    dxScore: raw.dx_score ?? null,
    rating: Math.floor(raw.dx_rating ?? 0) || calculateChartRating(0, raw.achievements),
    rate: raw.rate ?? '',
    fc: normalizeStatus(raw.fc),
    fs: normalizeStatus(raw.fs),
    version: 'unknown',
  };
}

export type { FetchLike };

/** Provider-specific data source for the LXNS (落雪) personal API. */
export class LXNSSource implements ScoreSource<MaimaiPayload> {
  readonly providerId = 'lxns';

  constructor(
    private readonly credential: Credential,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly cache = new Map<string, MaimaiPayload>(),
  ) {}

  private cacheKey(): string {
    return `maimai:lxns:${this.credential.mode}:${this.credential.value ?? 'anon'}`;
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/json',
      'X-User-Token': this.credential.value ?? '',
    };
  }

  async readCached(): Promise<MaimaiPayload | null> {
    return this.cache.get(this.cacheKey()) ?? null;
  }

  async readFresh(signal?: AbortSignal): Promise<MaimaiPayload> {
    if (this.credential.mode !== 'import-token') {
      throw new ProviderError('authentication', 'lxns requires a personal API token (import-token credential)', false);
    }
    let player: RawPlayer;
    let rawScores: RawScore[];
    try {
      const playerJson = await this.requestJson(`${BASE_URL}/user/maimai/player`, signal);
      player = LXNSPlayerSchema.parse(playerJson);
      const scoresJson = await this.requestJson(`${BASE_URL}/user/maimai/player/scores`, signal);
      rawScores = z.array(LXNSScoreSchema).parse(scoresJson);
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      throw new ProviderError('network', 'cannot reach lxns', true, err);
    }
    return this.toPayload(player, rawScores);
  }

  /** GET and unwrap the { success, data } envelope; throws mapped ProviderError. */
  private async requestJson(url: string, signal?: AbortSignal): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, { headers: this.headers(), signal });
    } catch (err) {
      throw new ProviderError('network', 'cannot reach lxns', true, err);
    }
    if (!response.ok) {
      const code = providerErrorCodeFromStatus(response.status);
      let detail = '';
      try {
        const body = (await response.json()) as { message?: unknown };
        if (typeof body.message === 'string') detail = `: ${body.message}`;
      } catch { /* upstream did not return a JSON error body */ }
      throw new ProviderError(code, `lxns HTTP ${response.status}${detail}`, code === 'network' || code === 'rate_limited' || code === 'timeout');
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch (err) {
      throw new ProviderError('upstream_schema', 'lxns returned invalid JSON', false, err);
    }
    const parsed = LXNSResponseSchema.safeParse(json);
    if (!parsed.success || !parsed.data.success) {
      throw new ProviderError('upstream_schema', 'lxns response schema mismatch', false, parsed.success ? undefined : parsed.error);
    }
    return parsed.data.data;
  }

  private toPayload(player: RawPlayer, rawScores: RawScore[]): MaimaiPayload {
    return MaimaiPayloadSchema.parse({
      kind: 'maimai',
      displayName: player.name,
      playerRating: player.rating,
      playerScore: {
        label: 'Rating',
        value: player.rating,
        display: String(player.rating),
      },
      source: {
        kind: 'lxns',
        label: '落雪查分器',
        updatedAt: new Date().toISOString(),
        isStale: false,
      },
      scores: rawScores.map(toMaimaiScore),
    });
  }

  async persist(payload: MaimaiPayload): Promise<void> {
    this.cache.set(this.cacheKey(), payload);
  }
}

export const lxnsDescriptor: ProviderDescriptor = {
  id: 'lxns',
  title: '落雪查分器',
  detail: '用个人 API 密钥拉取完整成绩（在落雪「账号详情」页生成）',
  gameIds: ['maimai'],
  bindingKind: 'import-token',
  fields: [
    {
      key: 'token',
      label: '个人 API 密钥',
      type: 'password',
      placeholder: '在 maimai.lxns.net「账号详情」页生成',
      required: true,
      hint: '个人 API 可访问你自己账号的全部成绩，密钥仅保存在本地',
    },
  ],
  requireOneOf: ['token'],
};

export const lxnsProvider: BindableProvider = {
  id: 'lxns',
  title: '落雪查分器',
  credentialMode: 'import-token',
  gameIds: ['maimai'],
  descriptor: lxnsDescriptor,
  createSource({ credential, fetchImpl }): ScoreSource {
    return new LXNSSource(credential, fetchImpl);
  },
  async bind({ values, fetchImpl }): Promise<BindResult> {
    const token = values.token?.trim();
    if (!token) {
      throw new ProviderError('authentication', '请填写落雪个人 API 密钥', false);
    }
    const credential: Credential = { mode: 'import-token', value: token };
    // Probe the upstream so an invalid token fails fast at bind time.
    const probe = new LXNSSource(credential, fetchImpl);
    const payload = await probe.readFresh();
    const userId = token.slice(0, 8) || 'token';
    return {
      account: {
        id: `maimai:lxns:${userId}`,
        gameId: 'maimai',
        providerId: 'lxns',
        userId,
        displayName: payload.displayName,
        scoreLabel: 'Rating',
        scoreDisplay: String(payload.playerRating),
        providerTitle: '落雪查分器',
        avatarUrl: null,
      },
      credential,
    };
  },
};
