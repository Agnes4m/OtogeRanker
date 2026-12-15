import { z } from 'zod';
import { BaseGamePayloadSchema } from '@or/core';

/** Difficulty slots of MuseDash, ordered by index. */
export const MUSEDASH_DIFFICULTY_LABELS = ['EASY', 'HARD', 'MASTER', 'HIDDEN', 'EX'] as const;

export interface MuseDashScore {
  /** Chart uid as reported by the API. */
  uid: string;
  title: string;
  artist: string;
  /** Human readable difficulty slot, e.g. "MASTER". */
  difficulty: string;
  difficultyIndex: number;
  score: number;
  /** Accuracy in percent (0..100). */
  accuracy: number;
  /** Chart rating (`sum`); falls back to the raw score when absent. */
  rating: number;
  /** Global rank of the play, 0 when unknown. */
  rankIndex: number;
  cover: string | null;
}

export const MuseDashPayloadSchema = BaseGamePayloadSchema.extend({
  kind: z.literal('musedash'),
  displayName: z.string(),
  playerRating: z.number(),
  scores: z.array(z.custom<MuseDashScore>()),
}).passthrough();
export type MuseDashPayload = z.infer<typeof MuseDashPayloadSchema>;

export const MUSEDASH_PLAY_SCHEMA = z.object({
  score: z.number().finite(),
  acc: z.number().finite(),
  i: z.number().int().nullish(),
  platform: z.string().nullish(),
  history: z.object({ lastRank: z.number().int().nullish() }).passthrough().nullish(),
  difficulty: z.number().int().min(0).max(4),
  uid: z.string().min(1),
  sum: z.number().finite().nullish(),
  character_uid: z.string().nullish(),
  elfin_uid: z.string().nullish(),
}).passthrough();

export const MUSEDASH_PLAYER_SCHEMA = z.object({
  lastUpdate: z.number().nullish(),
  rl: z.number().finite().optional().default(0),
  diffHistoryNumber: z.number().int().nullish(),
  plays: z.array(MUSEDASH_PLAY_SCHEMA).optional().default([]),
  user: z
    .object({
      object_id: z.string().nullish(),
      created_at: z.string().nullish(),
      updated_at: z.string().nullish(),
      user_id: z.string().min(1),
      nickname: z.string().min(1),
    })
    .passthrough()
    .optional(),
}).passthrough();
export type MuseDashPlayer = z.infer<typeof MUSEDASH_PLAYER_SCHEMA>;

export const MUSEDASH_SONG_SCHEMA = z.object({
  uid: z.string().min(1),
  name: z.string().min(1),
  author: z.string().min(1),
  cover: z.string().optional(),
  bpm: z.string().optional(),
  levelDesigner: z.array(z.string().nullable()).optional().default([]),
  difficulty: z.array(z.string()).length(5).optional().default(['0', '0', '0', '0', '0']),
}).passthrough();

export const MUSEDASH_ALBUM_SCHEMA = z.object({
  title: z.string().min(1),
  json: z.string().optional(),
  tag: z.string().optional(),
  music: z.record(z.string(), MUSEDASH_SONG_SCHEMA).default({}),
}).passthrough();

export const MUSEDASH_ALBUMS_SCHEMA = z.record(z.string(), MUSEDASH_ALBUM_SCHEMA);
export type MuseDashSong = z.infer<typeof MUSEDASH_SONG_SCHEMA>;
export type MuseDashAlbum = z.infer<typeof MUSEDASH_ALBUM_SCHEMA>;

export const MUSEDASH_SEARCH_SCHEMA = z.array(z.tuple([z.string(), z.string()]));

/** MuseDash grades are based on accuracy percentage. */
export function museDashGrade(accuracy: number): string {
  if (accuracy >= 90) return 'S';
  if (accuracy >= 80) return 'A';
  if (accuracy >= 70) return 'B';
  if (accuracy >= 60) return 'C';
  return 'D';
}

/** MuseDash player ids are 32 hex characters, optionally hyphenated. */
export function isMuseDashUserId(value: string): boolean {
  return /^[0-9a-f]{32}$/i.test(value.replace(/-/g, ''));
}
