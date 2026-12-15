import {
  maimaiAdapter,
  divingFishProvider,
} from '@or/adapter-maimai';
import {
  adofaiAdapter,
  tufProvider,
  museDashAdapter,
  museDashProvider,
  phiraAdapter,
  phiraProvider,
  majdataAdapter,
  majdataProvider,
} from '@or/adapters';
import type {
  BindableProvider,
  BoundAccount,
  Credential,
  FetchLike,
  GameAdapter,
  GameProfile,
  ProviderDescriptor,
} from '@or/core';

/** One selectable data source on the account page. */
export interface CatalogEntry {
  provider: BindableProvider;
  descriptor: ProviderDescriptor;
  adapter: GameAdapter;
  game: GameProfile;
}

/** Games in display order; each maps to its selectable sources. */
export const GAMES: { game: GameProfile; entries: CatalogEntry[] }[] = [
  {
    game: maimaiAdapter.profile,
    entries: [{ provider: divingFishProvider, descriptor: divingFishProvider.descriptor, adapter: maimaiAdapter, game: maimaiAdapter.profile }],
  },
  {
    game: { gameId: 'adofai', name: '冰与火之舞', ratingLabel: 'Ranked Score' },
    entries: [{ provider: tufProvider, descriptor: tufProvider.descriptor, adapter: adofaiAdapter, game: adofaiAdapter.profile }],
  },
  {
    game: museDashAdapter.profile,
    entries: [{ provider: museDashProvider, descriptor: museDashProvider.descriptor, adapter: museDashAdapter, game: museDashAdapter.profile }],
  },
  {
    game: phiraAdapter.profile,
    entries: [{ provider: phiraProvider, descriptor: phiraProvider.descriptor, adapter: phiraAdapter, game: phiraAdapter.profile }],
  },
  {
    game: majdataAdapter.profile,
    entries: [{ provider: majdataProvider, descriptor: majdataProvider.descriptor, adapter: majdataAdapter, game: majdataAdapter.profile }],
  },
];

const BY_PROVIDER = new Map<string, CatalogEntry>();
for (const group of GAMES) {
  for (const entry of group.entries) BY_PROVIDER.set(entry.provider.id, entry);
}

export function getEntry(providerId: string): CatalogEntry | undefined {
  return BY_PROVIDER.get(providerId);
}

export function gameName(gameId: string): string {
  const group = GAMES.find((g) => g.game.gameId === gameId);
  return group?.game.name ?? gameId;
}

/** Build a ScoreSource + adapter bundle for a stored account. */
export function makeLoader(
  account: BoundAccount,
  credential: Credential,
  fetchImpl: FetchLike,
): { entry: CatalogEntry; source: ReturnType<BindableProvider['createSource']> } | null {
  const entry = getEntry(account.providerId);
  if (!entry) return null;
  const source = entry.provider.createSource({
    gameId: account.gameId,
    credential,
    userId: account.userId,
    fetchImpl,
  });
  return { entry, source };
}
