import type {
  BoundAccount,
  Chart,
  DataSource as SourceMeta,
  GameAdapter,
  GameDataBundle,
  GameProfile,
  Score,
} from '@or/core';
import { makeAccountId } from '@or/core';
import { museDashGrade, type MuseDashPayload } from './domain.js';

export const MUSEDASH_PROFILE: GameProfile = {
  gameId: 'musedash',
  name: 'MuseDash',
  ratingLabel: 'Rating',
};

/** Game adapter for MuseDash, independent of the musedash-moe provider. */
export const museDashAdapter: GameAdapter<MuseDashPayload> = {
  gameId: 'musedash',
  profile: MUSEDASH_PROFILE,
  providerIds: ['musedash-moe'],

  createAccount({ providerId, userId, displayName, scoreDisplay, avatarUrl }): BoundAccount {
    return {
      id: makeAccountId('musedash', providerId, userId),
      gameId: 'musedash',
      providerId,
      userId,
      displayName,
      scoreLabel: MUSEDASH_PROFILE.ratingLabel,
      scoreDisplay: scoreDisplay ?? '—',
      providerTitle: providerId,
      avatarUrl: avatarUrl ?? null,
    };
  },

  normalize(payload): { charts: Chart[]; scores: Score[] } {
    const charts: Chart[] = [];
    const scores: Score[] = [];
    for (const s of payload.scores) {
      const chartId = `${s.uid}:${s.difficultyIndex}`;
      charts.push({
        id: chartId,
        title: s.title,
        artist: s.artist,
        difficulty: s.difficulty,
        coverUrl: s.cover,
        extra: { difficultyIndex: s.difficultyIndex },
      });
      scores.push({
        id: `musedash:${chartId}`,
        chartId,
        accuracy: s.accuracy / 100,
        scoreValue: s.score,
        rank: museDashGrade(s.accuracy),
        extra: {
          rating: s.rating,
          rankIndex: s.rankIndex,
          difficulty: s.difficulty,
        },
      });
    }
    return { charts, scores };
  },

  sourceOf(payload): SourceMeta {
    return payload.source;
  },

  async loadBundle({ source, account, signal }): Promise<GameDataBundle<MuseDashPayload>> {
    let payload = await source.readCached();
    if (!payload) {
      payload = await source.readFresh(signal);
      await source.persist?.(payload);
    }
    return {
      gameId: 'musedash',
      providerId: account.providerId,
      profile: MUSEDASH_PROFILE,
      payload,
    };
  },
};
