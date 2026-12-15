import type { FetchLike } from '@or/core';
import { ProviderError } from '@or/core';
import type { MaimaiPayload, MaimaiScore } from '@or/adapter-maimai';

/**
 * Push local QR-imported maimai scores to Diving Fish automatically.
 * Uses a bound diving-fish account with an Import-Token credential —
 * no separate toggle: whenever such an account exists, a successful QR
 * import is pushed there by default (mirrors rRanker's QR upload path).
 */

const DF_BASE_URL = 'https://www.diving-fish.com/api/maimaidxprober';

export interface DfUploadAccount {
  accountId: string;
  displayName: string;
  importToken: string;
}

/** Pick the first bound diving-fish account that carries an Import-Token. */
export function findDfUploadAccount(accounts: Array<{ account: { id: string; providerId: string; displayName: string }; credential: { mode: string; value?: string } }>): DfUploadAccount | null {
  for (const entry of accounts) {
    if (entry.account.providerId !== 'diving-fish') continue;
    if (entry.credential.mode !== 'import-token' || !entry.credential.value) continue;
    return {
      accountId: entry.account.id,
      displayName: entry.account.displayName,
      importToken: entry.credential.value,
    };
  }
  return null;
}

/** DF record shape for /player/update_records (subset, no title needed). */
export interface DfUploadRecord {
  id: number;
  level_index: number;
  achievements: number;
  add_dx_score?: number;
}

export function toDfUploadRecords(payload: MaimaiPayload): DfUploadRecord[] {
  const records: DfUploadRecord[] = [];
  for (const score of payload.scores as MaimaiScore[]) {
    const id = Number(score.songId);
    if (!Number.isFinite(id) || id <= 0) continue;
    if (score.levelIndex < 0 || score.levelIndex > 4) continue; // utage cannot upload
    if (score.chartType === 'UTAGE') continue;
    const record: DfUploadRecord = {
      id,
      level_index: score.levelIndex,
      achievements: score.achievements,
    };
    if (score.dxScore && score.dxScore > 0) record.add_dx_score = score.dxScore;
    records.push(record);
  }
  return records;
}

export type DfUploadOutcome =
  | { status: 'success'; uploaded: number }
  | { status: 'unconfirmed'; uploaded: number }
  | { status: 'skipped'; reason: string };

/** POST the records; a single attempt, no retry loops. */
export async function uploadRecordsToDivingFish(
  account: DfUploadAccount,
  records: DfUploadRecord[],
  fetchImpl: FetchLike = globalThis.fetch,
): Promise<DfUploadOutcome> {
  if (!records.length) return { status: 'skipped', reason: '没有可上传的成绩' };
  let response: Response;
  try {
    response = await fetchImpl(`${DF_BASE_URL}/player/update_records`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Import-Token': account.importToken,
      },
      body: JSON.stringify(records),
    });
  } catch (err) {
    throw new ProviderError('network', `水鱼上传网络失败：${String(err)}`, true, err);
  }
  if (response.status === 401) {
    throw new ProviderError('authentication', '水鱼 Import-Token 已失效，请到账号页重新绑定', false);
  }
  if (!response.ok) {
    throw new ProviderError('unknown', `水鱼上传失败（HTTP ${response.status}）`, false);
  }
  return { status: 'success', uploaded: records.length };
}
