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
import type { MaimaiPayload, MaimaiScore } from './domain.js';

export const MAIMAI_PROFILE: GameProfile = {
  gameId: 'maimai',
  name: 'maimai DX',
  ratingLabel: 'Rating',
};

const DIFFICULTY_BY_LEVEL_LABEL: Record<string, MaimaiScore['difficulty']> = {
  basic: 'basic', advanced: 'advanced', expert: 'expert', master: 'master',
  're:master': 'remaster', remaster: 'remaster',
};

export function difficultyFromLevelLabel(label: string | undefined): MaimaiScore['difficulty'] {
  return (label && DIFFICULTY_BY_LEVEL_LABEL[label.toLowerCase()]) || 'unknown';
}

/** A game adapter: game-specific normalization, independent of any provider. */
export const maimaiAdapter: GameAdapter<MaimaiPayload> = {
  gameId: 'maimai',
  profile: MAIMAI_PROFILE,
  providerIds: ['diving-fish', 'lxns', 'local'],

  createAccount({ providerId, userId, displayName, scoreDisplay, avatarUrl }): BoundAccount {
    return {
      id: makeAccountId('maimai', providerId, userId),
      gameId: 'maimai',
      providerId,
      userId,
      displayName,
      scoreLabel: MAIMAI_PROFILE.ratingLabel,
      scoreDisplay: scoreDisplay ?? '—',
      providerTitle: providerId,
      avatarUrl: avatarUrl ?? null,
    };
  },

  normalize(payload): { charts: Chart[]; scores: Score[] } {
    const charts: Chart[] = [];
    const scores: Score[] = [];
    for (const s of payload.scores) {
      charts.push({
        id: `${s.songId}:${s.chartType}:${s.levelIndex}`,
        title: s.title,
        difficulty: s.difficulty,
        level: s.level,
        extra: { difficultyConstant: s.difficultyConstant, chartType: s.chartType },
      });
      scores.push({
        id: `maimai:${s.songId}:${s.chartType}:${s.levelIndex}`,
        chartId: `${s.songId}:${s.chartType}:${s.levelIndex}`,
        accuracy: s.achievements / 100,
        scoreValue: s.dxScore ?? undefined,
        rank: s.rate,
        extra: {
          achievements: s.achievements,
          rating: s.rating,
          fc: s.fc,
          fs: s.fs,
          difficultyConstant: s.difficultyConstant,
        },
      });
    }
    return { charts, scores };
  },

  sourceOf(payload): SourceMeta {
    return payload.source;
  },

  async loadBundle({ source, account, signal }): Promise<GameDataBundle<MaimaiPayload>> {
    let payload = await source.readCached();
    if (!payload) {
      payload = await source.readFresh(signal);
      await source.persist?.(payload);
    }
    return {
      gameId: 'maimai',
      providerId: account.providerId,
      profile: MAIMAI_PROFILE,
      payload,
    };
  },
};
