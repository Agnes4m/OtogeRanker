import type { GameAdapter, Provider } from './adapter.js';
import type { BaseGamePayload } from './models.js';

/** Simple in-memory registries; platform shells register at startup. */
export class Registry {
  private readonly games = new Map<string, GameAdapter<BaseGamePayload>>();
  private readonly providers = new Map<string, Provider>();

  registerGame(adapter: GameAdapter<BaseGamePayload>): void {
    if (this.games.has(adapter.gameId)) {
      throw new Error(`game already registered: ${adapter.gameId}`);
    }
    this.games.set(adapter.gameId, adapter);
  }

  registerProvider(provider: Provider): void {
    if (this.providers.has(provider.id)) {
      throw new Error(`provider already registered: ${provider.id}`);
    }
    this.providers.set(provider.id, provider);
  }

  getGame(gameId: string): GameAdapter<BaseGamePayload> | undefined {
    return this.games.get(gameId);
  }

  getProvider(providerId: string): Provider | undefined {
    return this.providers.get(providerId);
  }

  listGames(): string[] {
    return [...this.games.keys()];
  }

  listProviders(): string[] {
    return [...this.providers.keys()];
  }
}

export const registry = new Registry();
