import { z } from 'zod';
import { BaseGamePayloadSchema } from '@or/core';

export const MAJDATA_BASE = 'https://majdata.net/api3/api';
/** Chart level indices in display order. */
export const MAJDATA_ORDER = [5, 4, 3, 2, 1, 0, 6] as const;
/** Level index -> difficulty name. */
export const MAJDATA_NAMES = ['Easy', 'Basic', 'Advanced', 'Expert', 'Master', 'Re:Master', '宴谱'] as const;

export interface MajdataScore {
  chartId: string;
  songId: string;
  title: string;
  artist: string;
  designer: string;
  uploader: string;
  /** 0..6, index into MAJDATA_NAMES. */
  difficultyIndex: number;
  difficulty: string;
  /** Chart constant as reported by the server. */
  levelConstant: number;
  /** DX accuracy in percent. */
  accDx: number;
  /** Classic accuracy in percent. */
  accClassic: number;
  dxScore: number;
  /** 0..4 combo state. */
  comboState: number;
  hash: string;
  playedAt: string | null;
}

export const MajdataPayloadSchema = BaseGamePayloadSchema.extend({
  kind: z.literal('majdata'),
  displayName: z.string(),
  playerRating: z.number(),
  scores: z.array(z.custom<MajdataScore>()),
}).passthrough();
export type MajdataPayload = z.infer<typeof MajdataPayloadSchema>;

export const MAJDATA_SONG_SCHEMA = z.object({
  id: z.string().min(1),
  title: z.string(),
  artist: z.string().nullish().transform((value) => value ?? ''),
  designer: z.string().nullish().transform((value) => value ?? ''),
  uploader: z.string().nullish().transform((value) => value ?? ''),
  description: z.string().nullish().transform((value) => value ?? ''),
  timestamp: z.string().nullish(),
  hash: z.string().nullish(),
  levels: z
    .array(z.string().nullable())
    .nullish()
    .transform((values) => (values ?? []).slice(0, 7).map((value) => value ?? '')),
  tags: z.array(z.string()).nullish().transform((values) => values ?? []),
  publicTags: z.array(z.string()).nullish().transform((values) => values ?? []),
}).passthrough();
export type MajdataSong = z.infer<typeof MAJDATA_SONG_SCHEMA>;

export const MAJDATA_SCORE_SCHEMA = z.object({
  acc: z.object({
    dx: z.number().finite(),
    classic: z.number().finite(),
  }),
  dxScore: z.number().finite(),
  comboState: z.coerce.number().int().min(0).max(4),
  chartLevel: z.coerce.number().int().min(0).max(6),
  hash: z.string().nullish().transform((value) => value ?? ''),
  chartInfo: MAJDATA_SONG_SCHEMA,
  timestamp: z.string().nullish(),
}).passthrough();
export type MajdataScoreRecord = z.infer<typeof MAJDATA_SCORE_SCHEMA>;

export const MAJDATA_SCORES_SCHEMA = z.array(MAJDATA_SCORE_SCHEMA);

export const MAJDATA_INFO_SCHEMA = z.object({
  username: z.string().min(1),
}).passthrough();

/** Avatar endpoint; majdata serves it without authentication. */
export function majdataAvatarUrl(username: string): string {
  return `${MAJDATA_BASE}/account/Icon?username=${encodeURIComponent(username)}`;
}

/** Sum of both accuracy tracks. */
export function majdataTotals(scores: readonly MajdataScoreRecord[]): {
  dx: number;
  classic: number;
  total: number;
} {
  return scores.reduce(
    (sum, score) => ({
      dx: sum.dx + score.acc.dx,
      classic: sum.classic + score.acc.classic,
      total: sum.total + score.acc.dx + score.acc.classic,
    }),
    { dx: 0, classic: 0, total: 0 },
  );
}

/** Accuracy ladder used by the card. */
export function majdataGrade(accuracy: number): string {
  if (accuracy >= 100) return 'SSS';
  if (accuracy >= 99) return 'SS';
  if (accuracy >= 98) return 'S';
  if (accuracy >= 95) return 'AAA';
  if (accuracy >= 92) return 'AA';
  if (accuracy >= 90) return 'A';
  if (accuracy >= 85) return 'B';
  if (accuracy >= 80) return 'C';
  return 'D';
}

/** comboState >= 1 means the run kept the combo. */
export function majdataIsFullCombo(comboState: number): boolean {
  return comboState >= 1;
}
