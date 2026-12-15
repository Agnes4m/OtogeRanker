import { describe, expect, it } from 'vitest';
import {
  BoundAccountSchema,
  DataSourceSchema,
  makeAccountId,
  providerErrorCodeFromStatus,
  ProviderError,
} from './models.js';

describe('core models', () => {
  it('builds composite account ids', () => {
    expect(makeAccountId('maimai', 'diving-fish', '123')).toBe('maimai:diving-fish:123');
  });

  it('rejects malformed account ids', () => {
    expect(BoundAccountSchema.safeParse({ id: 'bad', gameId: 'g', providerId: 'p', userId: 'u' }).success).toBe(false);
  });

  it('defaults scoreDisplay to em dash', () => {
    const parsed = BoundAccountSchema.parse({
      id: 'osu:osu:1', gameId: 'osu', providerId: 'osu', userId: '1', displayName: 'x',
    });
    expect(parsed.scoreDisplay).toBe('—');
  });

  it('maps HTTP statuses to error codes', () => {
    expect(providerErrorCodeFromStatus(401)).toBe('authentication');
    expect(providerErrorCodeFromStatus(429)).toBe('rate_limited');
    expect(providerErrorCodeFromStatus(503)).toBe('network');
  });

  it('requires an ISO datetime for DataSource.updatedAt', () => {
    expect(DataSourceSchema.safeParse({ kind: 'local', label: 'L', updatedAt: 'not-a-date' }).success).toBe(false);
  });

  it('ProviderError carries retryable', () => {
    const e = new ProviderError('network', 'down', true);
    expect(e.retryable).toBe(true);
    expect(e.name).toBe('ProviderError');
  });
});
