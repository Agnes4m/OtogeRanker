import type { Credential, FetchLike, Provider } from './adapter.js';
import type { BoundAccount } from './models.js';

/**
 * How a user proves ownership of an account at a data source.
 * Mirrors rRanker's `bindingKind` idea, but clean-room.
 */
export type BindingKind =
  | 'credentials' // username + password
  | 'import-token' // a single pasted token
  | 'public-player' // no login; a player id/name is enough
  | 'oauth-code' // external browser authorization + callback
  | 'device-code' // device-code / QR authorization
  | 'sms-code' // phone number + one-time code
  | 'local'; // local save file, no remote service

export type CredentialFieldType = 'text' | 'password' | 'tel' | 'number';

/** One input the user must fill when binding an account. */
export interface CredentialField {
  key: string;
  label: string;
  type: CredentialFieldType;
  placeholder?: string;
  required: boolean;
  /**
   * When true the value is not a secret: it identifies a player and may be
   * resolved against the provider's public player search before binding.
   */
  publicValue?: boolean;
  /** Shown under the field as a hint (e.g. where to obtain the token). */
  hint?: string;
}

/** Static description of a provider used to render the binding form. */
export interface ProviderDescriptor {
  id: string;
  title: string;
  detail?: string;
  gameIds: readonly string[];
  bindingKind: BindingKind;
  fields: readonly CredentialField[];
  /**
   * At least one of these field keys must be filled. Used by sources that
   * accept alternatives (e.g. a QQ number *or* an import token).
 */
  requireOneOf?: readonly string[];
  /** Hidden sources are still usable but not offered in the picker. */
  hiddenInPicker?: boolean;
}

export interface BindContext {
  gameId: string;
  /** Values collected from the descriptor's fields. */
  values: Record<string, string>;
  fetchImpl: FetchLike;
}

export interface BindResult {
  account: BoundAccount;
  credential: Credential;
  /**
   * Provider-specific state that must survive a restart but does not belong
   * in `Credential` (cookie jar, resolved player id, device id, ...).
   */
  extras?: Record<string, string>;
}

/** A player returned by a public player search, used by the picker UI. */
export interface PlayerCandidate {
  id: string;
  name: string;
  avatarUrl?: string | null;
  /** Secondary line, e.g. "PID 12345" or a ranking. */
  detail?: string;
}

/** A provider that can bind an account from user-supplied values. */
export interface BindableProvider extends Provider {
  readonly descriptor: ProviderDescriptor;
  /**
   * Optional public player search. When present the account page shows a
   * picker instead of asking the user to type an exact id.
   */
  resolveCandidates?(
    query: string,
    context: { fetchImpl: FetchLike; signal?: AbortSignal },
  ): Promise<PlayerCandidate[]>;
  bind(context: BindContext, hooks?: { onPayloadParsed?: (payload: unknown) => void | Promise<void> }): Promise<BindResult>;
}

/** Generic bind hooks passed through to providers (e.g. QR import post-processing). */
export interface BindHooks {
  /** Called with the raw parsed payload when a provider finishes parsing (any shape). */
  onPayloadParsed?: (payload: unknown) => void | Promise<void>;
}

export function isBindable(provider: Provider | undefined): provider is BindableProvider {
  return !!provider && typeof (provider as BindableProvider).bind === 'function';
}
