import {
  ProviderError,
  type BindableProvider,
  type BoundAccount,
  type Credential,
  type FetchLike,
  type PlayerCandidate,
  type ProviderDescriptor,
  type ScoreSource,
} from '@or/core';
import { requestJson } from '../http.js';
import {
  PHIRA_POOL_SCHEMA,
  PHIRA_SEARCH_SCHEMA,
  PHIRA_USER_SCHEMA,
  PhiraPayloadSchema,
  isFullCombo,
  normalizePhiraAccuracy,
  phiraGrade,
  playedAtOf,
  type PhiraPayload,
  type PhiraScore,
} from './domain.js';

const PHIRA_API_BASE = 'https://phira.5wyxi.com';
/** The card shows the server-side best pool, sliced to this many entries. */
const PHIRA_BEST_LIMIT = 20;

export class PhiraSource implements ScoreSource<PhiraPayload> {
  readonly providerId = 'phira-community';

  constructor(
    private readonly credential: Credential,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly cache = new Map<string, PhiraPayload>(),
  ) {}

  private cacheKey(): string {
    return `phira:phira-community:${this.credential.value ?? 'anon'}`;
  }

  async readCached(): Promise<PhiraPayload | null> {
    return this.cache.get(this.cacheKey()) ?? null;
  }

  async readFresh(signal?: AbortSignal): Promise<PhiraPayload> {
    const playerId = Number(this.credential.value);
    if (!Number.isSafeInteger(playerId) || playerId <= 0) {
      throw new ProviderError('authentication', 'Phira 需要有效的玩家 ID', false);
    }
    const userRaw = await requestJson(this.fetchImpl, `${PHIRA_API_BASE}/user/${playerId}`, { signal });
    const parsedUser = PHIRA_USER_SCHEMA.safeParse(userRaw);
    if (!parsedUser.success) {
      throw new ProviderError('upstream_schema', 'Phira 玩家资料结构不匹配', false, parsedUser.error);
    }
    const user = parsedUser.data;

    const poolRaw = await requestJson(
      this.fetchImpl,
      `${PHIRA_API_BASE}/record/get-pool/${playerId}`,
      { signal },
    );
    const parsedPool = PHIRA_POOL_SCHEMA.safeParse(poolRaw);
    if (!parsedPool.success) {
      throw new ProviderError('upstream_schema', 'Phira 最佳池结构不匹配', false, parsedPool.error);
    }

    const scores: PhiraScore[] = parsedPool.data.bestPool.slice(0, PHIRA_BEST_LIMIT).map((entry) => {
      const fullCombo = isFullCombo(entry.record);
      const playedAt = playedAtOf(entry.record);
      return {
        recordId: entry.record.id,
        chartId: entry.chart.id,
        title: entry.chart.name,
        difficulty: entry.chart.level ?? '',
        levelValue: entry.chart.difficulty,
        score: entry.record.score,
        accuracy: normalizePhiraAccuracy(entry.record.accuracy),
        rks: entry.rks,
        grade: phiraGrade(entry.record.score, fullCombo),
        playedAt: playedAt === null ? null : new Date(playedAt * 1000).toISOString(),
        isFullCombo: fullCombo,
      };
    });

    const rating = user.rks;
    return PhiraPayloadSchema.parse({
      kind: 'phira',
      displayName: user.name,
      playerRating: rating,
      playerScore: {
        label: 'Ranking Score',
        value: rating,
        display: rating.toFixed(4),
      },
      source: {
        kind: 'phira-community',
        label: 'Phira 社区',
        updatedAt: new Date().toISOString(),
        isStale: false,
      },
      scores,
    });
  }

  async persist(payload: PhiraPayload): Promise<void> {
    this.cache.set(this.cacheKey(), payload);
  }
}

export const phiraDescriptor: ProviderDescriptor = {
  id: 'phira-community',
  title: 'Phira 社区',
  detail: '公开玩家数据，无需登录',
  gameIds: ['phira'],
  bindingKind: 'public-player',
  fields: [
    {
      key: 'player',
      label: '玩家 ID 或用户名',
      type: 'text',
      placeholder: '输入昵称，或纯数字玩家 ID',
      required: true,
      publicValue: true,
      hint: '纯数字会直接按玩家 ID 查询',
    },
  ],
};

async function searchPhiraPlayers(
  fetchImpl: FetchLike,
  query: string,
  signal?: AbortSignal,
): Promise<{ id: number; name: string; avatar: string | null; rks: number }[]> {
  const params = new URLSearchParams({
    search: query.trim(),
    page: '0',
    pageNum: '30',
  });
  const raw = await requestJson(fetchImpl, `${PHIRA_API_BASE}/user?${params}`, { signal });
  const parsed = PHIRA_SEARCH_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    throw new ProviderError('upstream_schema', 'Phira 搜索结果结构不匹配', false, parsed.error);
  }
  return parsed.data.results.map((user) => ({
    id: user.id,
    name: user.name,
    avatar: user.avatar ?? null,
    rks: user.rks,
  }));
}

export const phiraProvider: BindableProvider = {
  id: 'phira-community',
  title: 'Phira 社区',
  credentialMode: 'none',
  gameIds: ['phira'],
  descriptor: phiraDescriptor,

  createSource({ credential, fetchImpl }): ScoreSource {
    return new PhiraSource(credential, fetchImpl);
  },

  async resolveCandidates(query, { fetchImpl, signal }): Promise<PlayerCandidate[]> {
    const normalized = query.trim();
    if (!normalized) return [];
    if (/^\d+$/.test(normalized)) {
      return [{ id: normalized, name: `玩家 ID ${normalized}`, detail: normalized }];
    }
    const players = await searchPhiraPlayers(fetchImpl, normalized, signal);
    return players.map((player) => ({
      id: String(player.id),
      name: player.name,
      avatarUrl: player.avatar,
      detail: `ID ${player.id} · RKS ${player.rks.toFixed(4)}`,
    }));
  },

  async bind({ values, fetchImpl }): Promise<{ account: BoundAccount; credential: Credential }> {
    const picked = values.playerId?.trim();
    let playerId = picked ? Number(picked) : Number.NaN;

    if (!Number.isSafeInteger(playerId) || playerId <= 0) {
      const query = values.player?.trim();
      if (!query) {
        throw new ProviderError('authentication', '请输入 Phira 昵称或玩家 ID', false);
      }
      if (/^\d+$/.test(query)) {
        playerId = Number(query);
      } else {
        const players = await searchPhiraPlayers(fetchImpl, query);
        if (players.length === 0) {
          throw new ProviderError('authentication', `Phira 没有找到「${query}」`, false);
        }
        const normalized = query.toLowerCase();
        const exact = players.find((player) => player.name.trim().toLowerCase() === normalized);
        const chosen = exact ?? (players.length === 1 ? players[0] : null);
        if (!chosen) {
          const names = players.slice(0, 5).map((player) => `${player.name}(ID ${player.id})`).join('、');
          throw new ProviderError('authentication', `Phira 找到多个同名玩家，请改用数字 ID：${names}`, false);
        }
        playerId = chosen.id;
      }
    }

    const raw = await requestJson(fetchImpl, `${PHIRA_API_BASE}/user/${playerId}`);
    const parsed = PHIRA_USER_SCHEMA.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError('upstream_schema', 'Phira 玩家资料结构不匹配', false, parsed.error);
    }
    const user = parsed.data;
    return {
      account: {
        id: `phira:phira-community:${user.id}`,
        gameId: 'phira',
        providerId: 'phira-community',
        userId: String(user.id),
        displayName: user.name,
        scoreLabel: 'Ranking Score',
        scoreDisplay: user.rks.toFixed(4),
        providerTitle: 'Phira 社区',
        avatarUrl: user.avatar ?? null,
      },
      credential: { mode: 'none', value: String(user.id) },
    };
  },
};
