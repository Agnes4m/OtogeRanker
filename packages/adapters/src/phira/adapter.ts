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
import type { PhiraPayload } from './domain.js';

export const PHIRA_PROFILE: GameProfile = {
  gameId: 'phira',
  name: 'Phira',
  ratingLabel: 'Ranking Score',
};

/** Game adapter for Phira, independent of the phira-community provider. */
export const phiraAdapter: GameAdapter<PhiraPayload> = {
  gameId: 'phira',
  profile: PHIRA_PROFILE,
  providerIds: ['phira-community'],

  createAccount({ providerId, userId, displayName, scoreDisplay, avatarUrl }): BoundAccount {
    return {
      id: makeAccountId('phira', providerId, userId),
      gameId: 'phira',
      providerId,
      userId,
      displayName,
      scoreLabel: PHIRA_PROFILE.ratingLabel,
      scoreDisplay: scoreDisplay ?? '—',
      providerTitle: providerId,
      avatarUrl: avatarUrl ?? null,
    };
  },

  normalize(payload): { charts: Chart[]; scores: Score[] } {
    const charts: Chart[] = [];
    const scores: Score[] = [];
    for (const s of payload.scores) {
      const chartId = String(s.chartId);
      charts.push({
        id: chartId,
        title: s.title,
        difficulty: s.difficulty,
        level: s.levelValue,
        extra: { charter: null },
      });
      scores.push({
        id: `phira:${s.recordId}`,
        chartId,
        accuracy: s.accuracy / 100,
        scoreValue: s.score,
        rank: s.grade,
        playedAt: s.playedAt ?? undefined,
        extra: { rks: s.rks, isFullCombo: s.isFullCombo },
      });
    }
    return { charts, scores };
  },

  sourceOf(payload): SourceMeta {
    return payload.source;
  },

  async loadBundle({ source, account, signal }): Promise<GameDataBundle<PhiraPayload>> {
    let payload = await source.readCached();
    if (!payload) {
      payload = await source.readFresh(signal);
      await source.persist?.(payload);
    }
    return {
      gameId: 'phira',
      providerId: account.providerId,
      profile: PHIRA_PROFILE,
      payload,
    };
  },
};
