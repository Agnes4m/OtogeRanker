import { z } from 'zod';

/**
 * Core domain models for OtogeRanker.
 * Platform-agnostic: no DOM, no React, no Node-only APIs.
 * Inspired by rRanker's model split (game x provider) — clean-room, not copied.
 */

/** Composite id: `${gameId}:${providerId}:${userId}`. */
export const BoundAccountSchema = z.object({
  id: z.string().regex(/^[^:]+:[^:]+:.+$/, 'account id must be game:provider:user'),
  gameId: z.string().min(1),
  providerId: z.string().min(1),
  userId: z.string().min(1),
  displayName: z.string(),
  /** Per-game rating label, e.g. "pp", "Rating", "rl". */
  scoreLabel: z.string().default(''),
  /** Display value; parseable as a number when present (no thousand separators). */
  scoreDisplay: z.string().default('—'),
  providerTitle: z.string().default(''),
  avatarUrl: z.string().nullish(),
});
export type BoundAccount = z.infer<typeof BoundAccountSchema>;

export function makeAccountId(gameId: string, providerId: string, userId: string): string {
  return `${gameId}:${providerId}:${userId}`;
}

/** Provider/score source provenance. */
export const DataSourceSchema = z.object({
  kind: z.string().min(1),
  label: z.string(),
  updatedAt: z.string().datetime(),
  isStale: z.boolean().default(false),
});
export type DataSource = z.infer<typeof DataSourceSchema>;

/** Uniform score summary across games. */
export const PlayerScoreSummarySchema = z.object({
  label: z.string(),
  value: z.number(),
  display: z.string(),
});
export type PlayerScoreSummary = z.infer<typeof PlayerScoreSummarySchema>;

/** A normalized chart/song. Game-specific fields live in `extra`. */
export interface Chart {
  id: string;
  title: string;
  artist?: string;
  difficulty?: string;
  level?: string | number;
  coverUrl?: string | null;
  extra?: Record<string, unknown>;
}

/** A normalized score. Game-specific fields live in `extra`. */
export interface Score {
  id: string;
  chartId: string;
  /** Normalized 0..1 accuracy where the game provides one; else undefined. */
  accuracy?: number;
  scoreValue?: number;
  rank?: string;
  combo?: number;
  playedAt?: string;
  sourceKind?: string;
  extra?: Record<string, unknown>;
}

/** Metadata describing a game's presentation. */
export interface GameProfile {
  gameId: string;
  name: string;
  ratingLabel: string;
  familyIcon?: string;
}

/** Base payload fields every game's data payload must carry. */
export const BaseGamePayloadSchema = z.object({
  kind: z.string().min(1),
  playerScore: PlayerScoreSummarySchema,
  source: DataSourceSchema,
});
export type BaseGamePayload = z.infer<typeof BaseGamePayloadSchema>;

/** A data bundle: one account's data for one game from one provider. */
export interface GameDataBundle<TPayload extends BaseGamePayload = BaseGamePayload> {
  gameId: string;
  providerId: string;
  profile: GameProfile;
  payload: TPayload;
}

/** Categories of provider error used across adapters. */
export type ProviderErrorCode =
  | 'authentication'
  | 'upstream_schema'
  | 'timeout'
  | 'network'
  | 'rate_limited'
  | 'unsupported'
  | 'unknown';

export class ProviderError extends Error {
  constructor(
    public readonly code: ProviderErrorCode,
    message: string,
    public readonly retryable: boolean,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/** Map an HTTP status to a provider error code. */
export function providerErrorCodeFromStatus(status: number): ProviderErrorCode {
  if (status === 401 || status === 403) return 'authentication';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'network';
  if (status >= 400) return 'unknown';
  return 'unknown';
}
