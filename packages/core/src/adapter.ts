import type {
  BoundAccount,
  Chart,
  DataSource,
  GameDataBundle,
  GameProfile,
  Score,
} from './models.js';
import { BaseGamePayloadSchema, type BaseGamePayload } from './models.js';

/**
 * A ScoreSource reads a game's data through a specific provider.
 * (Named ScoreSource to avoid clashing with `DataSource`, the provenance model.)
 * Mirrors rRanker's cache-first contract: cached -> fresh -> persist.
 * `signal` maps to AbortSignal (RN/browser) / cancellation token.
 */
export interface ScoreSource<TPayload extends BaseGamePayload = BaseGamePayload> {
  readonly providerId: string;
  readCached(): Promise<TPayload | null>;
  readFresh(signal?: AbortSignal): Promise<TPayload>;
  persist?(payload: TPayload, assertCurrent?: () => void): Promise<void>;
  /**
   * Optional: the credential to persist after a successful read. Sources that
   * rely on a rotating session (e.g. a cookie jar) return the refreshed one.
   */
  currentCredential?(): Credential;
}

/** Credential modes supported by providers. */
export type CredentialMode = 'oauth-code' | 'jwt' | 'import-token' | 'cookie-jar' | 'local' | 'none' | 'qq';

export interface Credential {
  mode: CredentialMode;
  value?: string;
  refreshedAt?: string;
}

/**
 * Minimal fetch contract so providers stay platform-agnostic.
 * The Android shell injects a native HTTP bridge (no CORS/DNS limits);
 * the web build passes `globalThis.fetch`.
 */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** A provider creates data sources from credentials for a set of games. */
export interface Provider {
  readonly id: string;
  readonly title: string;
  readonly credentialMode: CredentialMode;
  readonly gameIds: readonly string[];
  createSource(params: {
    gameId: string;
    credential: Credential;
    userId?: string;
    /** HTTP transport; defaults to `globalThis.fetch` inside the source. */
    fetchImpl?: FetchLike;
  }): ScoreSource;
}

/** A game adapter normalizes one game's domain into core models. */
export interface GameAdapter<TPayload extends BaseGamePayload = BaseGamePayload> {
  readonly gameId: string;
  readonly profile: GameProfile;
  readonly providerIds: readonly string[];
  /** Build a BoundAccount from provider-specific identifiers. */
  createAccount(input: {
    providerId: string;
    userId: string;
    displayName: string;
    scoreDisplay?: string;
    avatarUrl?: string | null;
  }): BoundAccount;
  /** Normalize provider payload into uniform charts/scores. */
  normalize(payload: TPayload): { charts: Chart[]; scores: Score[] };
  /** Extract the data source provenance from a payload. */
  sourceOf(payload: TPayload): DataSource;
  /** Load a complete bundle for an account via its score source. */
  loadBundle(params: {
    source: ScoreSource<TPayload>;
    account: BoundAccount;
    signal?: AbortSignal;
  }): Promise<GameDataBundle<TPayload>>;
}

export { BaseGamePayloadSchema };
