import type { AccountStore, StoredAccount } from '@or/core';

const STORAGE_KEY = 'or.accounts.v1';

/**
 * localStorage-backed account store. Survives app restarts so bound accounts
 * no longer need to re-enter credentials ("下次免输入").
 */
export class LocalAccountStore implements AccountStore {
  constructor(private readonly key: string = STORAGE_KEY) {}

  async list(): Promise<StoredAccount[]> {
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as StoredAccount[];
      if (!Array.isArray(parsed)) return [];
      // Defensive: drop malformed entries.
      return parsed.filter(
        (entry) => entry?.account?.id && entry?.credential?.mode,
      );
    } catch {
      return [];
    }
  }

  async upsert(entry: StoredAccount): Promise<void> {
    const entries = await this.list();
    const index = entries.findIndex((item) => item.account.id === entry.account.id);
    if (index === -1) entries.push(entry);
    else entries[index] = entry;
    this.save(entries);
  }

  async remove(accountId: string): Promise<void> {
    const entries = await this.list();
    this.save(entries.filter((item) => item.account.id !== accountId));
  }

  private save(entries: StoredAccount[]): void {
    try {
      localStorage.setItem(this.key, JSON.stringify(entries));
    } catch (err) {
      console.warn('[OR] failed to persist accounts', err);
    }
  }
}
