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
import { z } from 'zod';
import { requestJson } from '../http.js';
import {
  MUSEDASH_DIFFICULTY_LABELS,
  MUSEDASH_ALBUMS_SCHEMA,
  MUSEDASH_PLAYER_SCHEMA,
  MUSEDASH_SEARCH_SCHEMA,
  MuseDashPayloadSchema,
  isMuseDashUserId,
  type MuseDashPayload,
  type MuseDashScore,
} from './domain.js';

const MUSEDASH_API_BASE = 'https://api.musedash.moe';

/** Builds the song lookup used to attach names to plays. */
function songsByUid(
  albums: Record<string, { music: Record<string, { uid: string; name: string; author: string; cover?: string }> }>,
): Map<string, { name: string; author: string; cover: string | null }> {
  const map = new Map<string, { name: string; author: string; cover: string | null }>();
  for (const album of Object.values(albums)) {
    for (const song of Object.values(album.music ?? {})) {
      map.set(song.uid, {
        name: song.name,
        author: song.author ?? '',
        cover: song.cover ? `https://musedash.moe/covers/${encodeURIComponent(song.cover)}.webp` : null,
      });
    }
  }
  return map;
}

export class MuseDashSource implements ScoreSource<MuseDashPayload> {
  readonly providerId = 'musedash-moe';

  constructor(
    private readonly credential: Credential,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly cache = new Map<string, MuseDashPayload>(),
  ) {}

  private cacheKey(): string {
    return `musedash:musedash-moe:${this.credential.value ?? 'anon'}`;
  }

  async readCached(): Promise<MuseDashPayload | null> {
    return this.cache.get(this.cacheKey()) ?? null;
  }

  async readFresh(signal?: AbortSignal): Promise<MuseDashPayload> {
    const userId = this.credential.value?.trim();
    if (!userId) {
      throw new ProviderError('authentication', '缺少 MuseDash 玩家 ID', false);
    }
    const playerRaw = await requestJson(
      this.fetchImpl,
      `${MUSEDASH_API_BASE}/player/${encodeURIComponent(userId)}`,
      { signal },
    );
    const parsedPlayer = MUSEDASH_PLAYER_SCHEMA.safeParse(playerRaw);
    if (!parsedPlayer.success) {
      throw new ProviderError('upstream_schema', 'MuseDash 玩家数据结构不匹配', false, parsedPlayer.error);
    }
    const player = parsedPlayer.data;

    const albumsRaw = await requestJson(this.fetchImpl, `${MUSEDASH_API_BASE}/albums`, { signal });
    const parsedAlbums = MUSEDASH_ALBUMS_SCHEMA.safeParse(albumsRaw);
    const songMap = parsedAlbums.success ? songsByUid(parsedAlbums.data) : new Map();

    const scores: MuseDashScore[] = player.plays
      .map((play) => {
        const song = songMap.get(play.uid);
        const accuracy = play.acc;
        return {
          uid: play.uid,
          title: song?.name ?? play.uid,
          artist: song?.author ?? '',
          difficulty: MUSEDASH_DIFFICULTY_LABELS[play.difficulty] ?? `DIFF ${play.difficulty}`,
          difficultyIndex: play.difficulty,
          score: play.score,
          accuracy,
          rating: play.sum ?? play.score,
          rankIndex: play.i ?? play.history?.lastRank ?? 0,
          cover: song?.cover ?? null,
        };
      })
      .sort((left, right) => right.rating - left.rating);

    const displayName = player.user?.nickname ?? 'MuseDash 玩家';
    const rating = player.rl ?? 0;
    return MuseDashPayloadSchema.parse({
      kind: 'musedash',
      displayName,
      playerRating: rating,
      playerScore: {
        label: 'Rating',
        value: rating,
        display: rating.toFixed(2),
      },
      source: {
        kind: 'musedash-moe',
        label: 'MuseDash 社区',
        updatedAt: new Date().toISOString(),
        isStale: false,
      },
      scores,
    });
  }

  async persist(payload: MuseDashPayload): Promise<void> {
    this.cache.set(this.cacheKey(), payload);
  }
}

export const museDashDescriptor: ProviderDescriptor = {
  id: 'musedash-moe',
  title: 'MuseDash 社区',
  detail: '公开玩家数据，无需登录',
  gameIds: ['musedash'],
  bindingKind: 'public-player',
  fields: [
    {
      key: 'player',
      label: '昵称或玩家 ID',
      type: 'text',
      placeholder: '输入昵称，或 32 位玩家 ID',
      required: true,
      publicValue: true,
      hint: '玩家 ID 为 32 位十六进制字符',
    },
  ],
};

async function searchMuseDashPlayers(
  fetchImpl: FetchLike,
  query: string,
  signal?: AbortSignal,
): Promise<{ nickname: string; userId: string }[]> {
  const raw = await requestJson(
    fetchImpl,
    `${MUSEDASH_API_BASE}/search/${encodeURIComponent(query.trim())}`,
    { signal },
  );
  const parsed = MUSEDASH_SEARCH_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    throw new ProviderError('upstream_schema', 'MuseDash 搜索结果结构不匹配', false, parsed.error);
  }
  return parsed.data.map(([nickname, userId]) => ({ nickname, userId }));
}

export const museDashProvider: BindableProvider = {
  id: 'musedash-moe',
  title: 'MuseDash 社区',
  credentialMode: 'none',
  gameIds: ['musedash'],
  descriptor: museDashDescriptor,

  createSource({ credential, fetchImpl }): ScoreSource {
    return new MuseDashSource(credential, fetchImpl);
  },

  async resolveCandidates(query, { fetchImpl, signal }): Promise<PlayerCandidate[]> {
    const normalized = query.trim();
    if (!normalized) return [];
    if (isMuseDashUserId(normalized)) {
      return [{ id: normalized.replace(/-/g, ''), name: '玩家 ID', detail: normalized }];
    }
    const players = await searchMuseDashPlayers(fetchImpl, normalized, signal);
    return players.map((player) => ({
      id: player.userId,
      name: player.nickname,
      avatarUrl: null,
      detail: player.userId,
    }));
  },

  async bind({ values, fetchImpl }): Promise<{ account: BoundAccount; credential: Credential }> {
    const picked = values.playerId?.trim();
    let userId = picked ?? '';

    if (!userId) {
      const query = values.player?.trim();
      if (!query) {
        throw new ProviderError('authentication', '请输入 MuseDash 昵称或玩家 ID', false);
      }
      if (isMuseDashUserId(query)) {
        userId = query.replace(/-/g, '');
      } else {
        const players = await searchMuseDashPlayers(fetchImpl, query);
        if (players.length === 0) {
          throw new ProviderError('authentication', `MuseDash 没有找到「${query}」`, false);
        }
        const normalized = query.toLowerCase();
        const exact = players.find((player) => player.nickname.trim().toLowerCase() === normalized);
        const chosen = exact ?? (players.length === 1 ? players[0] : null);
        if (!chosen) {
          const names = players.slice(0, 5).map((player) => player.nickname).join('、');
          throw new ProviderError('authentication', `MuseDash 找到多个同名玩家，请改用玩家 ID：${names}`, false);
        }
        userId = chosen.userId;
      }
    }

    const raw = await requestJson(
      fetchImpl,
      `${MUSEDASH_API_BASE}/player/${encodeURIComponent(userId)}`,
    );
    const parsed = MUSEDASH_PLAYER_SCHEMA.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError('upstream_schema', 'MuseDash 玩家数据结构不匹配', false, parsed.error);
    }
    const player = parsed.data;
    const displayName = player.user?.nickname ?? 'MuseDash 玩家';
    const rating = player.rl ?? 0;
    return {
      account: {
        id: `musedash:musedash-moe:${userId}`,
        gameId: 'musedash',
        providerId: 'musedash-moe',
        userId,
        displayName,
        scoreLabel: 'Rating',
        scoreDisplay: rating.toFixed(2),
        providerTitle: 'MuseDash 社区',
        avatarUrl: null,
      },
      credential: { mode: 'none', value: userId },
    };
  },
};
