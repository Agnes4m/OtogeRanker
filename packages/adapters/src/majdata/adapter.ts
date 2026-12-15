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
import { majdataGrade, majdataIsFullCombo, type MajdataPayload } from './domain.js';

export const MAJDATA_PROFILE: GameProfile = {
  gameId: 'majdata',
  name: '舞萌 DX',
  ratingLabel: 'DX · Classic',
};

/** Game adapter for majdata.net, independent of the majdata-net provider. */
export const majdataAdapter: GameAdapter<MajdataPayload> = {
  gameId: 'majdata',
  profile: MAJDATA_PROFILE,
  providerIds: ['majdata-net'],

  createAccount({ providerId, userId, displayName, scoreDisplay, avatarUrl }): BoundAccount {
    return {
      id: makeAccountId('majdata', providerId, userId),
      gameId: 'majdata',
      providerId,
      userId,
      displayName,
      scoreLabel: MAJDATA_PROFILE.ratingLabel,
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
        id: s.chartId,
        title: s.title,
        artist: s.artist,
        difficulty: s.difficulty,
        level: s.levelConstant,
        extra: {
          designer: s.designer,
          difficultyIndex: s.difficultyIndex,
          hash: s.hash,
          uploader: s.uploader,
        },
      });
      scores.push({
        id: `majdata:${s.chartId}`,
        chartId: s.chartId,
        accuracy: s.accDx / 100,
        scoreValue: s.dxScore,
        rank: majdataGrade(s.accDx),
        playedAt: s.playedAt ?? undefined,
        extra: {
          accClassic: s.accClassic,
          comboState: s.comboState,
          isFullCombo: majdataIsFullCombo(s.comboState),
        },
      });
    }
    return { charts, scores };
  },

  sourceOf(payload): SourceMeta {
    return payload.source;
  },

  async loadBundle({ source, account, signal }): Promise<GameDataBundle<MajdataPayload>> {
    let payload = await source.readCached();
    if (!payload) {
      payload = await source.readFresh(signal);
      await source.persist?.(payload);
    }
    return {
      gameId: 'majdata',
      providerId: account.providerId,
      profile: MAJDATA_PROFILE,
      payload,
    };
  },
};
