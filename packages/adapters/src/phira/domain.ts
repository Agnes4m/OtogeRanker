import { z } from 'zod';
import { BaseGamePayloadSchema } from '@or/core';

export interface PhiraScore {
  recordId: number;
  chartId: number;
  title: string;
  /** Difficulty letter, e.g. "A". */
  difficulty: string;
  /** Chart constant. */
  levelValue: number;
  score: number;
  /** Accuracy in percent (0..100). */
  accuracy: number;
  /** RKS of the pool entry. */
  rks: number;
  grade: string;
  playedAt: string | null;
  isFullCombo: boolean;
}

export const PhiraPayloadSchema = BaseGamePayloadSchema.extend({
  kind: z.literal('phira'),
  displayName: z.string(),
  playerRating: z.number(),
  scores: z.array(z.custom<PhiraScore>()),
}).passthrough();
export type PhiraPayload = z.infer<typeof PhiraPayloadSchema>;

export const PHIRA_USER_SCHEMA = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  avatar: z.string().nullish(),
  rks: z.number().finite().optional().default(0),
  bio: z.string().nullish(),
}).passthrough();
export type PhiraUser = z.infer<typeof PHIRA_USER_SCHEMA>;

export const PHIRA_SEARCH_SCHEMA = z.object({
  count: z.number().int().nonnegative().optional().default(0),
  results: z.array(PHIRA_USER_SCHEMA),
}).passthrough();

export const PHIRA_STATS_SCHEMA = z.object({
  numRecords: z.number().int().nonnegative().optional().default(0),
  avgAccuracy: z.number().finite().nullish(),
}).passthrough();

export const PHIRA_CHART_SCHEMA = z.object({
  id: z.number().int(),
  name: z.string(),
  level: z.string().nullish(),
  difficulty: z.number().finite().optional().default(0),
  charter: z.string().nullish(),
  composer: z.string().nullish(),
  illustrator: z.string().nullish(),
  ranked: z.boolean().nullish(),
  stable: z.boolean().nullish(),
  illustration: z.string().nullish(),
}).passthrough();
export type PhiraChart = z.infer<typeof PHIRA_CHART_SCHEMA>;

export const PHIRA_RECORD_SCHEMA = z.object({
  id: z.number().int(),
  player: z.number().int().optional(),
  chart: z.number().int(),
  score: z.number().finite(),
  accuracy: z.number().finite(),
  perfect: z.number().int().optional().default(0),
  good: z.number().int().optional().default(0),
  bad: z.number().int().optional().default(0),
  miss: z.number().int().optional().default(0),
  full_combo: z.boolean().optional(),
  fullCombo: z.boolean().optional(),
  best: z.boolean().optional(),
  time: z.number().finite().optional(),
  created: z.number().finite().nullish(),
}).passthrough();
export type PhiraRecord = z.infer<typeof PHIRA_RECORD_SCHEMA>;

export const PHIRA_POOL_SCHEMA = z.object({
  bestPool: z
    .array(
      z.object({
        record: PHIRA_RECORD_SCHEMA,
        chart: PHIRA_CHART_SCHEMA,
        rks: z.number().finite().optional().default(0),
      }).passthrough(),
    )
    .optional()
    .default([]),
  recentPool: z
    .array(
      z.object({
        record: PHIRA_RECORD_SCHEMA,
        chart: PHIRA_CHART_SCHEMA,
        rks: z.number().finite().optional().default(0),
      }).passthrough(),
    )
    .optional()
    .default([]),
  rks: z.number().finite().optional().default(0),
}).passthrough();
export type PhiraPool = z.infer<typeof PHIRA_POOL_SCHEMA>;

/** Phira reports accuracy either as a fraction or as a percentage. */
export function normalizePhiraAccuracy(value: number): number {
  return Math.abs(value) <= 1 ? value * 100 : value;
}

/** Phira grading ladder. */
export function phiraGrade(score: number, fullCombo: boolean): string {
  if (score >= 1_000_000) return 'Phi';
  if (fullCombo) return 'FC';
  if (score >= 960_000) return 'V';
  if (score >= 920_000) return 'S';
  if (score >= 880_000) return 'A';
  if (score >= 820_000) return 'B';
  if (score >= 700_000) return 'C';
  return 'F';
}

/** `full_combo` is the canonical field; `fullCombo` is the legacy spelling. */
export function isFullCombo(record: { full_combo?: boolean; fullCombo?: boolean }): boolean {
  return record.full_combo ?? record.fullCombo ?? false;
}

/** `created` is preferred, `time` is the legacy fallback. */
export function playedAtOf(record: PhiraRecord): number | null {
  return record.created ?? record.time ?? null;
}
