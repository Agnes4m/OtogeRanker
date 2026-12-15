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
import type { AdoFaiPayload } from './domain.js';

export const ADOFAI_PROFILE: GameProfile = {
  gameId: 'adofai',
  name: '冰与火之舞',
  ratingLabel: 'RANKED SCORE',
};

/** Game adapter for ADOFAI, independent of the TUF provider specifics. */
export const adofaiAdapter: GameAdapter<AdoFaiPayload> = {
  gameId: 'adofai',
  profile: ADOFAI_PROFILE,
  providerIds: ['tuf'],

  createAccount({ providerId, userId, displayName, scoreDisplay, avatarUrl }): BoundAccount {
    return {
      id: makeAccountId('adofai', providerId, userId),
      gameId: 'adofai',
      providerId,
      userId,
      displayName,
      scoreLabel: ADOFAI_PROFILE.ratingLabel,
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
        id: String(s.levelId),
        title: s.title,
        artist: s.artist,
        difficulty: s.difficulty,
        level: s.levelValue ?? undefined,
        extra: { bpm: s.bpm, impact: s.impact },
      });
      scores.push({
        id: `adofai:${s.passId}`,
        chartId: String(s.levelId),
        accuracy: s.accuracy,
        scoreValue: s.score,
        rank: s.isWorldsFirstPP ? 'PP' : s.isWorldsFirst ? 'WF' : s.isDuplicate ? '重复' : undefined,
        playedAt: s.uploadedAt ?? undefined,
        extra: {
          speed: s.speed,
          impact: s.impact,
          isWorldsFirst: s.isWorldsFirst,
          isWorldsFirstPP: s.isWorldsFirstPP,
          isDuplicate: s.isDuplicate,
        },
      });
    }
    return { charts, scores };
  },

  sourceOf(payload): SourceMeta {
    return payload.source;
  },

  async loadBundle({ source, account, signal }): Promise<GameDataBundle<AdoFaiPayload>> {
    let payload = await source.readCached();
    if (!payload) {
      payload = await source.readFresh(signal);
      await source.persist?.(payload);
    }
    return {
      gameId: 'adofai',
      providerId: account.providerId,
      profile: ADOFAI_PROFILE,
      payload,
    };
  },
};
