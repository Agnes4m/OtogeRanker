import { Capacitor, registerPlugin } from '@capacitor/core';
import { MaimaiPayloadSchema, type MaimaiPayload, type MaimaiScore } from '@or/adapter-maimai';
import { calculateChartRating } from '@or/adapter-maimai';
import { z } from 'zod';

type ReadSaveResult = { raw: string };

interface MaimaiSavePlugin {
  readSave(options: { code: string }): Promise<ReadSaveResult>;
}

const MaimaiSave = registerPlugin<MaimaiSavePlugin>('MaimaiSave');

/**
 * Extract the maimai player QR payload (SGWCMAID...) from pasted text.
 * Mirrors rRanker's extractMaimaiQrPayload.
 */
export function extractMaimaiQrPayload(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const match = text.match(/SGWCMAID[0-9A-Za-z+/=_-]+/);
  if (match?.[0]) return match[0];
  if (/^SGWCMAID/i.test(text)) return text.replace(/\s+/g, '');
  return null;
}

/** Native save JSON contract (mirrors rRanker's saveSchema). */
const SaveSchema = z.object({
  error: z.object({
    code: z.enum(['INVALID_INPUT', 'INVALID_QR', 'BUSY', 'QR_FAILED', 'READ_FAILED', 'CLEANUP_FAILED', 'INTERNAL']),
    status: z.number().int().optional(),
    nativeCode: z.number().int().optional(),
  }).optional(),
  logout_error: z.object({ code: z.string() }).optional(),
  logout_confirmed: z.boolean().optional(),
  player: z.object({ course_rank: z.number().int().nullish() }).optional(),
  scores: z.array(z.object({
    id: z.number().int(),
    type: z.enum(['standard', 'dx', 'utage']).nullable(),
    level_index: z.number().int().nullable(),
    achievements: z.number().nullable(),
    dx_score: z.number().int().nullable(),
    fc: z.string().nullable(),
    fs: z.string().nullable(),
  })).optional(),
});

type NativeSave = z.infer<typeof SaveSchema>;

const DIFFICULTY_BY_INDEX = ['basic', 'advanced', 'expert', 'master', 'remaster'] as const;

const CHART_TYPE_BY_SONG_TYPE: Record<string, MaimaiScore['chartType']> = {
  standard: 'SD',
  dx: 'DX',
  utage: 'UTAGE',
};

/**
 * Run the native save parser. Throws Error with a user-facing message on
 * failure; resolves to a normalized MaimaiPayload on success.
 */
export async function readMaimaiSaveFromQr(qrCode: string): Promise<MaimaiPayload> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('二维码解析仅支持 Android App 内使用（浏览器环境无原生解析器）');
  }
  const result = await MaimaiSave.readSave({ code: qrCode });
  let parsed: NativeSave;
  try {
    parsed = SaveSchema.parse(JSON.parse(result.raw));
  } catch {
    throw new Error('解析器返回了无法识别的数据');
  }
  const failure = parsed.error ?? parsed.logout_error;
  if (failure) {
    throw new Error(`读取失败（${failure.code}）：二维码可能已失效，请在公众号重新打开后再试`);
  }
  if (parsed.logout_confirmed !== true || !parsed.scores) {
    throw new Error('读取失败：二维码确认未完成，请重新尝试');
  }
  const scores: MaimaiScore[] = parsed.scores.map((s) => {
    const chartType = CHART_TYPE_BY_SONG_TYPE[s.type ?? ''] ?? (s.id >= 100000 ? 'UTAGE' : 'SD');
    const achievements = s.achievements ?? 0;
    return {
      songId: String(s.id),
      title: `song ${s.id}`,
      chartType,
      levelIndex: s.level_index ?? -1,
      level: '',
      difficulty: DIFFICULTY_BY_INDEX[s.level_index ?? -1] ?? 'unknown',
      difficultyConstant: 0,
      achievements,
      dxScore: s.dx_score,
      rating: 0,
      rate: '',
      fc: s.fc ?? null,
      fs: s.fs ?? null,
      version: 'unknown',
    };
  });
  return MaimaiPayloadSchema.parse({
    kind: 'maimai',
    displayName: '本地二维码导入',
    playerRating: 0,
    playerScore: { label: 'Rating', value: 0, display: '—' },
    source: {
      kind: 'local-qr',
      label: '二维码导入',
      updatedAt: new Date().toISOString(),
      isStale: false,
    },
    scores,
  });
}
