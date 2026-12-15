import { MaimaiPayloadSchema, maimaiAdapter, type MaimaiPayload } from '@or/adapter-maimai';
import { ProviderError, type BindResult, type BindableProvider, type ProviderDescriptor, type ScoreSource } from '@or/core';
import { readMaimaiSaveFromQr } from './maimai-save.js';

export interface QrLocalBindHooks {
  /** Called with the parsed payload right after a successful QR parse. */
  onPayloadParsed?: (payload: MaimaiPayload) => void | Promise<void>;
}

/**
 * Local QR-import pseudo-provider for maimai DX.
 * Parses the in-game player QR code (SGWCMAID...) fully offline via the
 * native parser plugin and stores the resulting payload in the account's
 * extras — no server, no查分器 involved. Loading re-reads the stored payload.
 */

export const qrLocalDescriptor: ProviderDescriptor = {
  id: 'local-qr',
  title: '二维码导入（本地）',
  detail: '粘贴舞萌 DX「玩家二维码」内容，完全离线解析成绩并保存在本机（需在游戏内重新生成二维码时再次导入）',
  gameIds: ['maimai'],
  bindingKind: 'local',
  fields: [
    {
      key: 'qrCode',
      label: '玩家二维码内容',
      type: 'text',
      placeholder: 'SGWCMAID…（从公众号复制二维码链接/文本，或用识别软件读出）',
      required: true,
      hint: '二维码含登录态，解析后立即失效；请勿分享给他人',
    },
  ],
};

/** Payload is cached in extras under this key; cleared on re-bind. */
export const QR_LOCAL_PAYLOAD_KEY = 'payload';

export const qrLocalProvider: BindableProvider = {
  id: 'local-qr',
  title: '二维码导入（本地）',
  credentialMode: 'local',
  gameIds: ['maimai'],
  descriptor: qrLocalDescriptor,
  createSource(): ScoreSource {
    throw new ProviderError('unsupported', '二维码导入账号从本地缓存读取，无需数据源', false);
  },
  async bind({ values }, hooks?: QrLocalBindHooks): Promise<BindResult> {
    const qrCode = values.qrCode?.trim() ?? '';
    const payload = await readMaimaiSaveFromQr(qrCode);
    await hooks?.onPayloadParsed?.(payload);
    const userId = `qr-${Date.now().toString(36)}`;
    return {
      account: {
        id: `maimai:local-qr:${userId}`,
        gameId: 'maimai',
        providerId: 'local-qr',
        userId,
        displayName: `二维码导入（${new Date().toLocaleString('zh-CN')}）`,
        scoreLabel: 'Rating',
        scoreDisplay: `${payload.scores.length} 条成绩`,
        providerTitle: '二维码导入',
        avatarUrl: null,
      },
      credential: { mode: 'local' },
      extras: { [QR_LOCAL_PAYLOAD_KEY]: JSON.stringify(payload) },
    };
  },
};

/** Parse a stored local-qr payload (defensive: schema-validated). */
export function parseStoredQrPayload(raw: string | undefined): MaimaiPayload | null {
  if (!raw) return null;
  try {
    return MaimaiPayloadSchema.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

// re-exported so main.ts keeps a single import site for adapter bits it needs
export { maimaiAdapter };
