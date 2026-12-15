import { describe, expect, it } from 'vitest';
import { registry, type Credential } from '@or/core';
import { maimaiAdapter, difficultyFromLevelLabel } from './adapter.js';
import { DivingFishSource, divingFishProvider } from './diving-fish.js';
import { calculateChartRating } from './rating.js';
import type { MaimaiPayload } from './domain.js';

const RECORDS = {
  additional_rating: 500,
  nickname: '测试玩家',
  rating: 15000,
  username: 'tester',
  records: [
    {
      achievements: 100.5,
      ds: 13.7,
      dxScore: 3800,
      fc: 'fc',
      fs: 'fs',
      level: '14+',
      level_index: 4,
      level_label: 'Re:MASTER',
      ra: 311,
      rate: 'sss',
      song_id: 12345,
      title: 'Test Song',
      type: 'DX',
      version: '舞萌DX 2024',
    },
    {
      achievements: 97.2,
      ds: 12.0,
      dxScore: null,
      fc: null,
      fs: null,
      level: '12',
      level_index: 3,
      level_label: 'MASTER',
      rate: 's',
      song_id: 999,
      title: 'Another Song',
      type: 'SD',
    },
  ],
};

function fakeFetch(json: unknown, status = 200): (url: string, init?: RequestInit) => Promise<Response> {
  return async () => new Response(JSON.stringify(json), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('maimai adapter + diving-fish provider', () => {
  it('maps difficulty labels', () => {
    expect(difficultyFromLevelLabel('Re:MASTER')).toBe('remaster');
    expect(difficultyFromLevelLabel('expert')).toBe('expert');
    expect(difficultyFromLevelLabel('???')).toBe('unknown');
  });

  it('calculates chart rating monotonically', () => {
    expect(calculateChartRating(13.7, 100.5)).toBeGreaterThan(calculateChartRating(13.7, 97));
    expect(calculateChartRating(13.7, 0)).toBe(0);
  });

  it('builds a composite account via the game adapter', () => {
    const account = maimaiAdapter.createAccount({
      providerId: 'diving-fish', userId: 'tester',
      displayName: '测试玩家', scoreDisplay: '15000',
    });
    expect(account.id).toBe('maimai:diving-fish:tester');
    expect(account.scoreLabel).toBe('Rating');
  });

  it('reads fresh from diving-fish, validates, and normalizes scores', async () => {
    const credential: Credential = { mode: 'import-token', value: 'token123' };
    const source = new DivingFishSource(credential, fakeFetch(RECORDS));
    const payload = await source.readFresh();

    expect(payload.kind).toBe('maimai');
    expect(payload.displayName).toBe('测试玩家');
    expect(payload.playerScore.value).toBe(15000);
    expect(payload.scores).toHaveLength(2);
    expect(payload.scores[0]?.difficulty).toBe('remaster');
    expect(payload.scores[0]?.chartType).toBe('DX');
    expect(payload.scores[0]?.fc).toBe('fc');
    expect(payload.scores[1]?.fc).toBeNull();

    const { charts, scores } = maimaiAdapter.normalize(payload);
    expect(charts).toHaveLength(2);
    expect(scores).toHaveLength(2);
    expect(scores[0]?.accuracy).toBeCloseTo(1.005);
    expect(scores[0]?.extra?.['rating']).toBe(311);
  });

  it('cache-first: persists then reads cached without a second fetch', async () => {
    const credential: Credential = { mode: 'import-token', value: 'token-cached' };
    let fetchCount = 0;
    const source = new DivingFishSource(credential, async () => {
      fetchCount++;
      return new Response(JSON.stringify(RECORDS), { status: 200 });
    });
    const account = maimaiAdapter.createAccount({
      providerId: 'diving-fish', userId: 'tester', displayName: '测试玩家',
    });
    const bundle1 = await maimaiAdapter.loadBundle({ source, account });
    const bundle2 = await maimaiAdapter.loadBundle({ source, account });
    expect(fetchCount).toBe(1);
    expect(bundle1.payload.scores).toHaveLength(2);
    expect(bundle2.payload.scores).toHaveLength(2);
  });

  it('rejects schema-invalid upstream responses', async () => {
    const credential: Credential = { mode: 'import-token', value: 'bad' };
    const source = new DivingFishSource(credential, fakeFetch({ records: [{ achievements: 'oops' }] }));
    await expect(source.readFresh()).rejects.toMatchObject({ code: 'upstream_schema' });
  });

  it('maps HTTP errors to provider error codes', async () => {
    const credential: Credential = { mode: 'import-token', value: 'e' };
    const source = new DivingFishSource(credential, fakeFetch({}, 401));
    await expect(source.readFresh()).rejects.toMatchObject({ code: 'authentication' });
  });

  it('queries by QQ via /query/player with the b50 flag', async () => {
    let seenUrl = '';
    let seenInit: RequestInit | undefined;
    const source = new DivingFishSource({ mode: 'qq', value: '123456' }, async (url, init) => {
      seenUrl = url;
      seenInit = init;
      return new Response(JSON.stringify(RECORDS), { status: 200 });
    });
    const payload = await source.readFresh();
    expect(seenUrl).toBe('https://www.diving-fish.com/api/maimaidxprober/query/player');
    expect(seenInit?.method).toBe('POST');
    expect(JSON.parse(String(seenInit?.body))).toEqual({ qq: '123456', b50: '1' });
    expect(payload.scores).toHaveLength(2);
  });

  it('parses the real /query/player charts:{sd,dx} schema', async () => {
    const realShape = {
      username: '735803792',
      nickname: '爱丽数码',
      rating: 10071,
      additional_rating: 8,
      plate: '',
      charts: {
        sd: [{
          achievements: 100.6046, ds: 13.6, dxScore: 2596, fc: '', fs: '',
          level: '13+', level_index: 3, level_label: 'Master', ra: 306,
          rate: 'sssp', song_id: 670, title: 'ドーナツホール', type: 'SD',
        }],
        dx: [{
          achievements: 100.6842, ds: 13.5, dxScore: 2267, fc: 'fc', fs: 'fs',
          level: '13', level_index: 3, level_label: 'Master', ra: 303,
          rate: 'sssp', song_id: 11568, title: 'INTERNET OVERDOSE', type: 'DX',
        }],
      },
      user_general_data: {},
    };
    const source = new DivingFishSource({ mode: 'qq', value: '735803792' }, fakeFetch(realShape));
    const payload = await source.readFresh();
    expect(payload.displayName).toBe('爱丽数码');
    expect(payload.playerScore.value).toBe(10071);
    expect(payload.scores).toHaveLength(2);
    expect(payload.scores[0]?.title).toBe('ドーナツホール');
    expect(payload.scores[0]?.fc).toBeNull();
    expect(payload.scores[1]?.chartType).toBe('DX');
    expect(payload.scores[1]?.fc).toBe('fc');
  });

  it('rejects an empty QQ before making a request', async () => {
    const source = new DivingFishSource({ mode: 'qq', value: '   ' }, fakeFetch(RECORDS));
    await expect(source.readFresh()).rejects.toMatchObject({ code: 'authentication' });
  });

  it('surfaces the upstream privacy error message for QQ queries', async () => {
    const errBody = { message: '已设置隐私或未同意用户协议', status: 'error' };
    const source = new DivingFishSource(
      { mode: 'qq', value: '10001' },
      async () => new Response(JSON.stringify(errBody), { status: 403 }),
    );
    await expect(source.readFresh()).rejects.toMatchObject({
      code: 'authentication',
      message: expect.stringContaining('已设置隐私或未同意用户协议'),
    });
  });

  it('registers game and provider in the shared registry (game x provider axis)', () => {
    registry.registerGame(maimaiAdapter as never);
    registry.registerProvider(divingFishProvider);
    expect(registry.getGame('maimai')).toBeDefined();
    expect(registry.getProvider('diving-fish')).toBeDefined();
    expect(registry.listGames()).toContain('maimai');
    expect(registry.listProviders()).toContain('diving-fish');
  });
});
