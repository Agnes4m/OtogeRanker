import type { Credential } from './adapter.js';
import type { BoundAccount } from './models.js';

/** A bound account together with the credential that unlocks it. */
export interface StoredAccount {
  account: BoundAccount;
  credential: Credential;
  /** Provider-specific persisted state (cookie jar, player id, ...). */
  extras?: Record<string, string>;
}

/**
 * Persistence for bound accounts. The shell provides the implementation
 * (Capacitor Preferences / localStorage); core stays storage-agnostic.
 */
export interface AccountStore {
  list(): Promise<StoredAccount[]>;
  upsert(entry: StoredAccount): Promise<void>;
  remove(accountId: string): Promise<void>;
}

/** In-memory store, used by tests and as a fallback when storage is unavailable. */
export class MemoryAccountStore implements AccountStore {
  private readonly entries = new Map<string, StoredAccount>();

  constructor(initial: readonly StoredAccount[] = []) {
    for (const entry of initial) this.entries.set(entry.account.id, entry);
  }

  async list(): Promise<StoredAccount[]> {
    return [...this.entries.values()];
  }

  async upsert(entry: StoredAccount): Promise<void> {
    this.entries.set(entry.account.id, entry);
  }

  async remove(accountId: string): Promise<void> {
    this.entries.delete(accountId);
  }
}
