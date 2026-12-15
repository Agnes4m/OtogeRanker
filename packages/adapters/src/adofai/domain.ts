import { z } from 'zod';
import { BaseGamePayloadSchema } from '@or/core';

/** A single ADOFAI pass, normalized from the TUF community API. */
export interface AdoFaiScore {
  passId: number;
  levelId: number;
  title: string;
  artist: string;
  /** Difficulty badge, e.g. "P10". */
  difficulty: string;
  levelValue: number | null;
  bpm: number | null;
  /** Score V2 as reported by TUF. */
  score: number;
  /** Normalized 0..1 accuracy. */
  accuracy: number;
  speed: number;
  impact: number | null;
  isWorldsFirst: boolean;
  isWorldsFirstPP: boolean;
  isDuplicate: boolean;
  uploadedAt: string | null;
}

export const AdoFaiPayloadSchema = BaseGamePayloadSchema.extend({
  kind: z.literal('adofai'),
  displayName: z.string(),
  playerRating: z.number(),
  scores: z.array(z.custom<AdoFaiScore>()),
}).passthrough();
export type AdoFaiPayload = z.infer<typeof AdoFaiPayloadSchema>;

export const TUF_DIFFICULTY_SCHEMA = z.object({
  id: z.number().int(),
  name: z.string(),
  type: z.string().optional(),
  baseScore: z.number().finite().nullish(),
  color: z.string().nullish(),
}).passthrough();

export const TUF_LEVEL_SCHEMA = z.object({
  id: z.number().int(),
  songId: z.number().int().nullish(),
  song: z.string(),
  artist: z.string().nullish(),
  diffId: z.number().int().nullish(),
  baseScore: z.number().finite().nullish(),
  bpm: z.number().finite().nullish(),
  tilecount: z.number().int().nullish(),
  difficulty: TUF_DIFFICULTY_SCHEMA.nullish(),
}).passthrough();

export const TUF_PASS_SCHEMA = z.object({
  id: z.number().int(),
  levelId: z.number().int(),
  scoreV2: z.number().finite(),
  accuracy: z.number().finite(),
  speed: z.number().finite(),
  vidUploadTime: z.string().nullish(),
  isWorldsFirst: z.boolean().nullish(),
  isWorldsFirstPP: z.boolean().nullish(),
  isDuplicate: z.boolean().nullish(),
  impact: z.number().finite().nullish(),
  level: TUF_LEVEL_SCHEMA,
}).passthrough();

export const TUF_PLAYER_SCHEMA = z.object({
  id: z.number().int(),
  name: z.string(),
  avatar: z.string().nullish(),
  avatarUrl: z.string().nullish(),
  pfp: z.string().nullish(),
  user: z.object({ avatarUrl: z.string().nullish() }).passthrough().nullish(),
  rankedScore: z.number().finite().optional().default(0),
  generalScore: z.number().finite().optional().default(0),
  ppScore: z.number().finite().optional().default(0),
  averageXacc: z.number().finite().nullish(),
  globalRank: z.number().int().nullish(),
  totalPasses: z.number().int().optional().default(0),
  worldFirstCount: z.number().int().optional().default(0),
  topScores: z
    .array(z.object({ id: z.number().int(), impact: z.number().finite() }).passthrough())
    .optional()
    .default([]),
}).passthrough();

export const TUF_PLAYER_SEARCH_SCHEMA = z.object({
  total: z.number().int().nonnegative(),
  results: z.array(TUF_PLAYER_SCHEMA),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
}).passthrough();

export const TUF_PASS_PAGE_SCHEMA = z.object({
  total: z.number().int().nonnegative(),
  passes: z.array(TUF_PASS_SCHEMA),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
}).passthrough();

export type TufLevel = z.infer<typeof TUF_LEVEL_SCHEMA>;
export type TufPass = z.infer<typeof TUF_PASS_SCHEMA>;
export type TufPlayer = z.infer<typeof TUF_PLAYER_SCHEMA>;
export type TufPassPage = z.infer<typeof TUF_PASS_PAGE_SCHEMA>;
export type TufPlayerSearchResponse = z.infer<typeof TUF_PLAYER_SEARCH_SCHEMA>;

/** TUF reports accuracy either as a fraction or as a percentage. */
export function normalizeTufAccuracy(value: number): number {
  const absolute = Math.abs(value);
  return absolute <= 1 ? value : value / 100;
}

/** Avatar priority: pfp → user.avatarUrl → avatarUrl → avatar. */
export function resolveTufAvatarUrl(player: {
  avatar?: string | null;
  avatarUrl?: string | null;
  pfp?: string | null;
  user?: { avatarUrl?: string | null } | null;
}): string | null {
  return (
    player.pfp?.trim() ||
    player.user?.avatarUrl?.trim() ||
    player.avatarUrl?.trim() ||
    player.avatar?.trim() ||
    null
  );
}

/** Keep the highest scoring pass per chart. */
export function uniquePassesByLevel(passes: readonly TufPass[]): TufPass[] {
  const byLevel = new Map<number, TufPass>();
  for (const pass of passes) {
    if (!byLevel.has(pass.levelId)) byLevel.set(pass.levelId, pass);
  }
  return [...byLevel.values()];
}
