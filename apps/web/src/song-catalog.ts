import { MaimaiPayloadSchema, type MaimaiPayload } from '@or/adapter-maimai';
import type { FetchLike } from '@or/core';
import { z } from 'zod';

/**
 * Song-title enrichment for local QR-imported scores.
 * The maimai NET QR payload carries no titles; we resolve them from the
 * LXNS public maimai catalog (no auth) and cache the id→title map locally.
 */

const LXNS_SONG_LIST_URL = 'https://maimai.lxns.net/api/v0/maimai/song/list';

const SongSchema = z.object({
  id: z.number().int().nonnegative(),
  title: z.string(),
  difficulties: z.object({
    standard: z.array(z.object({ level: z.string(), level_value: z.number() }).passthrough()).default([]),
    dx: z.array(z.object({ level: z.string(), level_value: z.number() }).passthrough()).default([]),
    utage: z.array(z.object({ level: z.string(), level_value: z.number() }).passthrough()).default([]),
  }).passthrough(),
}).passthrough();

const SongListResponseSchema = z.object({
  songs: z.array(SongSchema),
}).passthrough();

export type SongCatalogEntry = {
  title: string;
  /** level labels indexed by level_index 0..4 (standard/dx share the layout). */
  levels: string[];
  /** ds values indexed by level_index; -1 when unknown. */
  dsValues: number[];
};

export type SongCatalog = Map<number, SongCatalogEntry>;

const CACHE_KEY = 'or.maimai.song-catalog.v1';
const CACHE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

interface CatalogCache {
  fetchedAt: string;
  /** Flat array form survives JSON round-trips better than a Map. */
  entries: Array<{ id: number; title: string; levels: string[]; ds: number[] }>;
}

function readCache(): CatalogCache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw) as CatalogCache;
    if (!Array.isArray(cache.entries) || !cache.fetchedAt) return null;
    if (Date.now() - new Date(cache.fetchedAt).getTime() > CACHE_MAX_AGE_MS) return null;
    return cache;
  } catch {
    return null;
  }
}

function writeCache(entries: CatalogCache['entries']): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      fetchedAt: new Date().toISOString(),
      entries,
    } satisfies CatalogCache));
  } catch { /* storage full / unavailable — proceed without cache */ }
}

function catalogFromCache(cache: CatalogCache): SongCatalog {
  const map: SongCatalog = new Map();
  for (const e of cache.entries) {
    map.set(e.id, { title: e.title, levels: e.levels, dsValues: e.ds });
  }
  return map;
}

/** Load the song catalog: cache first, then the public LXNS API. Returns null offline. */
export async function loadSongCatalog(fetchImpl: FetchLike = globalThis.fetch): Promise<SongCatalog | null> {
  const cached = readCache();
  if (cached) return catalogFromCache(cached);
  try {
    const response = await fetchImpl(LXNS_SONG_LIST_URL, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const parsed = SongListResponseSchema.safeParse(await response.json());
    if (!parsed.success) return null;
    const entries = parsed.data.songs.map((song) => {
      const all = [...song.difficulties.standard, ...song.difficulties.dx, ...song.difficulties.utage];
      const levels: string[] = [];
      const ds: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        const d = song.difficulties.standard[i] ?? song.difficulties.dx[i];
        levels.push(d?.level ?? '');
        ds.push(typeof d?.level_value === 'number' ? d.level_value : -1);
      }
      // utage charts live past index 4 in the raw order; keep them appended.
      for (const u of song.difficulties.utage) {
        levels.push(u.level ?? '');
        ds.push(typeof u.level_value === 'number' ? u.level_value : -1);
      }
      void all;
      return { id: song.id, title: song.title, levels, ds };
    });
    writeCache(entries);
    return catalogFromCache({ fetchedAt: '', entries });
  } catch {
    return null;
  }
}

/** Enrich a QR payload in place: fill title/level/ds where the catalog has data. */
export function enrichPayloadWithCatalog(payload: MaimaiPayload, catalog: SongCatalog | null): MaimaiPayload {
  if (!catalog) return payload;
  for (const score of payload.scores) {
    const id = Number(score.songId);
    const entry = Number.isFinite(id) ? catalog.get(id) : undefined;
    if (!entry) continue;
    score.title = entry.title;
    const levelIndex = score.levelIndex;
    if (score.chartType === 'UTAGE') {
      // utage entries were appended after the 5 standard slots.
      const utageIndex = 5 + levelIndex;
      if (entry.levels[utageIndex]) score.level = entry.levels[utageIndex];
      if (score.difficultyConstant <= 0) score.difficultyConstant = entry.dsValues[utageIndex] ?? 0;
    } else if (levelIndex >= 0 && levelIndex < 5) {
      if (!score.level && entry.levels[levelIndex]) score.level = entry.levels[levelIndex];
      if (score.difficultyConstant <= 0) score.difficultyConstant = entry.dsValues[levelIndex] ?? 0;
    }
    if (score.version === 'unknown') score.version = 'LXNS 曲库';
  }
  return MaimaiPayloadSchema.parse(payload);
}
