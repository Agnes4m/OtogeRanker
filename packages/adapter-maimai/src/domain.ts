import { z } from 'zod';
import { BaseGamePayloadSchema } from '@or/core';

/** maimai-specific normalized record clean-room modelled. */
export interface MaimaiScore {
  songId: string;
  title: string;
  chartType: 'SD' | 'DX' | 'UTAGE';
  levelIndex: number;
  level: string;
  difficulty: 'basic' | 'advanced' | 'expert' | 'master' | 'remaster' | 'utage' | 'unknown';
  difficultyConstant: number;
  achievements: number;
  dxScore: number | null;
  rating: number;
  rate: string;
  fc: string | null;
  fs: string | null;
  version: string;
}

/** maimai provider payload extends the core base payload. */
export const MaimaiPayloadSchema = BaseGamePayloadSchema.extend({
  kind: z.literal('maimai'),
  displayName: z.string(),
  playerRating: z.number(),
  scores: z.array(z.custom<MaimaiScore>()),
}).passthrough();
export type MaimaiPayload = z.infer<typeof MaimaiPayloadSchema>;
