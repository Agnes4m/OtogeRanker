import {
  ProviderError,
  type BindableProvider,
  type Credential,
  type FetchLike,
  type PlayerCandidate,
  type ProviderDescriptor,
  type ScoreSource,
} from '@or/core';
import { requestJson } from '../http.js';
import {
  AdoFaiPayloadSchema,
  TUF_PASS_PAGE_SCHEMA,
  TUF_PLAYER_SCHEMA,
  TUF_PLAYER_SEARCH_SCHEMA,
  normalizeTufAccuracy,
  resolveTufAvatarUrl,
  uniquePassesByLevel,
  type AdoFaiPayload,
  type AdoFaiScore,
  type TufPass,
  type TufPlayer,
} from './domain.js';

const TUF_API_BASE = 'https://api.tuforums.com';
const TUF_PAGE_SIZE = 30;
/** Upper bound on pages pulled in one refresh (30 passes per page). */
const TUF_MAX_PAGES = 3;

/**
 * TUF treats a purely numeric search term as a player id.
 * `pid:123` looks up by id, `#123` looks up by in-game id, anything else is a name.
 */
export function buildTufSearchQuery(raw: string): string {
  const normalized = raw.trim();
  if (!/^\d+$/.test(normalized)) return normalized;
  const numeric = Number(normalized);
  return Number.isSafeInteger(numeric) && numeric > 0 ? `pid:${normalized}` : `#${normalized}`;
}

function toScore(pass: TufPass): AdoFaiScore {
  const level = pass.level;
  const accuracy = normalizeTufAccuracy(pass.accuracy);
  return {
    passId: pass.id,
    levelId: pass.levelId,
    title: level.song,
    artist: level.artist ?? '',
    difficulty: level.difficulty?.name ?? '',
    levelValue: level.baseScore ?? level.difficulty?.baseScore ?? null,
    bpm: level.bpm ?? null,
    score: pass.scoreV2,
    accuracy,
    speed: pass.speed,
    impact: pass.impact ?? null,
    isWorldsFirst: pass.isWorldsFirst ?? false,
    isWorldsFirstPP: pass.isWorldsFirstPP ?? false,
    isDuplicate: pass.isDuplicate ?? false,
    uploadedAt: pass.vidUploadTime ?? null,
  };
}

/** Provider-specific data source for the TUF community API. */
export class TufSource implements ScoreSource<AdoFaiPayload> {
  readonly providerId = 'tuf';

  constructor(
    private readonly credential: Credential,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly cache = new Map<string, AdoFaiPayload>(),
  ) {}

  private cacheKey(): string {
    return `adofai:tuf:${this.credential.value ?? 'anon'}`;
  }

  async readCached(): Promise<AdoFaiPayload | null> {
    return this.cache.get(this.cacheKey()) ?? null;
  }

  async readFresh(signal?: AbortSignal): Promise<AdoFaiPayload> {
    const playerId = Number(this.credential.value);
    if (!Number.isSafeInteger(playerId) || playerId <= 0) {
      throw new ProviderError('authentication', 'TUF 需要有效的玩家 PID', false);
    }
    const playerRaw = await requestJson(
      this.fetchImpl,
      `${TUF_API_BASE}/v3/players/${playerId}/profile`,
      { signal },
    );
    const parsedPlayer = TUF_PLAYER_SCHEMA.safeParse(playerRaw);
    if (!parsedPlayer.success) {
      throw new ProviderError('upstream_schema', 'TUF 玩家资料结构不匹配', false, parsedPlayer.error);
    }
    const player = parsedPlayer.data;
    const passes = await this.fetchPasses(playerId, signal);
    const impactByPass = new Map(player.topScores.map((top) => [top.id, top.impact]));
    const scores = uniquePassesByLevel(passes)
      .map((pass) => {
        const impact = impactByPass.get(pass.id);
        return toScore(impact === undefined ? pass : { ...pass, impact });
      })
      .sort((left, right) => right.score - left.score);

    return AdoFaiPayloadSchema.parse({
      kind: 'adofai',
      displayName: player.name,
      playerRating: player.rankedScore,
      playerScore: {
        label: 'RANKED SCORE',
        value: player.rankedScore,
        display: player.rankedScore.toFixed(2),
      },
      source: {
        kind: 'tuf',
        label: 'TUF 社区',
        updatedAt: new Date().toISOString(),
        isStale: false,
      },
      scores,
    });
  }

  private async fetchPasses(playerId: number, signal?: AbortSignal): Promise<TufPass[]> {
    const collected: TufPass[] = [];
    let offset = 0;
    for (let page = 0; page < TUF_MAX_PAGES; page += 1) {
      const params = new URLSearchParams({
        offset: String(offset),
        limit: String(TUF_PAGE_SIZE),
        sortBy: 'score',
        order: 'DESC',
        bestPerLevel: 'false',
      });
      const raw = await requestJson(
        this.fetchImpl,
        `${TUF_API_BASE}/v3/players/${playerId}/passes?${params}`,
        { signal },
      );
      const parsed = TUF_PASS_PAGE_SCHEMA.safeParse(raw);
      if (!parsed.success) {
        throw new ProviderError('upstream_schema', 'TUF 成绩结构不匹配', false, parsed.error);
      }
      collected.push(...parsed.data.passes);
      offset += parsed.data.passes.length;
      if (parsed.data.passes.length === 0 || offset >= parsed.data.total) break;
    }
    return collected;
  }

  async persist(payload: AdoFaiPayload): Promise<void> {
    this.cache.set(this.cacheKey(), payload);
  }
}

export const tufDescriptor: ProviderDescriptor = {
  id: 'tuf',
  title: 'TUF 社区',
  detail: '公开玩家数据，无需登录',
  gameIds: ['adofai'],
  bindingKind: 'public-player',
  fields: [
    {
      key: 'player',
      label: '昵称 / PID / Discord ID',
      type: 'text',
      placeholder: '输入昵称或数字 PID',
      required: true,
      publicValue: true,
      hint: '纯数字会被当作玩家 ID 查询',
    },
  ],
};

async function searchTufPlayers(
  fetchImpl: FetchLike,
  query: string,
  signal?: AbortSignal,
): Promise<TufPlayer[]> {
  const params = new URLSearchParams({
    query: buildTufSearchQuery(query),
    limit: '30',
    offset: '0',
  });
  const raw = await requestJson(
    fetchImpl,
    `${TUF_API_BASE}/v3/players/search?${params}`,
    { signal },
  );
  const parsed = TUF_PLAYER_SEARCH_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    throw new ProviderError('upstream_schema', 'TUF 搜索结果结构不匹配', false, parsed.error);
  }
  return parsed.data.results;
}

export const tufProvider: BindableProvider = {
  id: 'tuf',
  title: 'TUF 社区',
  credentialMode: 'none',
  gameIds: ['adofai'],
  descriptor: tufDescriptor,

  createSource({ credential, fetchImpl }): ScoreSource {
    return new TufSource(credential, fetchImpl);
  },

  async resolveCandidates(query, { fetchImpl, signal }): Promise<PlayerCandidate[]> {
    if (!query.trim()) return [];
    const players = await searchTufPlayers(fetchImpl, query, signal);
    return players.map((player) => ({
      id: String(player.id),
      name: player.name,
      avatarUrl: resolveTufAvatarUrl(player),
      detail: `PID ${player.id}`,
    }));
  },

  async bind({ values, fetchImpl }): Promise<{ account: import('@or/core').BoundAccount; credential: Credential }> {
    const picked = values.playerId?.trim();
    let playerId = picked ? Number(picked) : Number.NaN;

    if (!Number.isSafeInteger(playerId) || playerId <= 0) {
      const query = values.player?.trim();
      if (!query) {
        throw new ProviderError('authentication', '请输入 TUF 昵称或 PID', false);
      }
      const players = await searchTufPlayers(fetchImpl, query);
      if (players.length === 0) {
        throw new ProviderError('authentication', `TUF 没有找到「${query}」`, false);
      }
      const normalized = query.toLowerCase();
      const exact = players.find((player) => player.name.trim().toLowerCase() === normalized);
      const chosen = exact ?? (players.length === 1 ? players[0] : null);
      if (!chosen) {
        const names = players.slice(0, 5).map((player) => `${player.name}(PID ${player.id})`).join('、');
        throw new ProviderError(
          'authentication',
          `TUF 找到多个同名玩家，请改用数字 PID：${names}`,
          false,
        );
      }
      playerId = chosen.id;
    }

    const raw = await requestJson(
      fetchImpl,
      `${TUF_API_BASE}/v3/players/${playerId}/profile`,
    );
    const parsed = TUF_PLAYER_SCHEMA.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError('upstream_schema', 'TUF 玩家资料结构不匹配', false, parsed.error);
    }
    const player = parsed.data;
    return {
      account: {
        id: `adofai:tuf:${player.id}`,
        gameId: 'adofai',
        providerId: 'tuf',
        userId: String(player.id),
        displayName: player.name,
        scoreLabel: 'RANKED SCORE',
        scoreDisplay: player.rankedScore.toFixed(2),
        providerTitle: 'TUF 社区',
        avatarUrl: resolveTufAvatarUrl(player),
      },
      credential: { mode: 'none', value: String(player.id) },
    };
  },
};
