// Каталог из внешнего файла public/playlist.json.
// Формат: { playlists: [{id,title,sourceUrl}], tracks: [{id,title,artist,coverUrl,audioUrl,duration,tags,playlistIds[]}] }
// Треки хранятся одним общим массивом без дублей: принадлежность к плейлистам задана через playlistIds.

import type { CatalogTrack, SyncedPlaylist } from '../types';
import { replaceCatalogData, getAllCatalogTracks, getAllSyncedPlaylists, setSetting } from '../db';

export const CATALOG_URL = '/playlist.json';
export const LAST_SYNC_KEY = 'catalogLastSync';

interface RawPlaylist { id?: unknown; title?: unknown; sourceUrl?: unknown }
interface RawTrack {
  id?: unknown; title?: unknown; artist?: unknown; coverUrl?: unknown;
  audioUrl?: unknown; duration?: unknown; tags?: unknown; playlistIds?: unknown;
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** Нормализует сырой JSON в каталог + синхронизированные плейлисты (trackIds выводятся из playlistIds треков). */
export function parseCatalog(raw: unknown): { tracks: CatalogTrack[]; playlists: SyncedPlaylist[] } {
  const obj = (raw ?? {}) as { playlists?: unknown; tracks?: unknown };
  const rawPlaylists = Array.isArray(obj.playlists) ? (obj.playlists as RawPlaylist[]) : [];
  const rawTracks = Array.isArray(obj.tracks) ? (obj.tracks as RawTrack[]) : [];

  const tracks: CatalogTrack[] = [];
  const seen = new Set<string>();
  for (const t of rawTracks) {
    const id = str(t.id).trim();
    const audioUrl = str(t.audioUrl).trim();
    if (!id || !audioUrl || seen.has(id)) continue; // без id/ссылки трек неиграбелен; дубли отбрасываем
    seen.add(id);
    tracks.push({
      id,
      title: str(t.title, 'Без названия'),
      artist: str(t.artist, 'Неизвестный исполнитель'),
      coverUrl: str(t.coverUrl).trim() || null,
      audioUrl,
      duration: num(t.duration),
      tags: strArr(t.tags),
      playlistIds: strArr(t.playlistIds),
    });
  }

  const now = Date.now();
  const playlists: SyncedPlaylist[] = [];
  const seenPl = new Set<string>();
  for (const p of rawPlaylists) {
    const id = str(p.id).trim();
    if (!id || seenPl.has(id)) continue;
    seenPl.add(id);
    playlists.push({
      id,
      title: str(p.title, 'Без названия'),
      sourceUrl: str(p.sourceUrl),
      trackIds: tracks.filter((t) => t.playlistIds.includes(id)).map((t) => t.id),
      lastSyncedAt: now,
    });
  }
  return { tracks, playlists };
}

/** Скачивает свежий playlist.json и заменяет каталог в IndexedDB. Бросает при сетевой/форматной ошибке. */
export async function syncCatalogFromServer(): Promise<{ tracks: CatalogTrack[]; playlists: SyncedPlaylist[]; syncedAt: number }> {
  const resp = await fetch(`${CATALOG_URL}?_t=${Date.now()}`, { cache: 'no-cache' });
  if (!resp.ok) throw new Error(`playlist.json: HTTP ${resp.status}`);
  const raw: unknown = await resp.json();
  const parsed = parseCatalog(raw);
  await replaceCatalogData(parsed.tracks, parsed.playlists);
  const syncedAt = Date.now();
  await setSetting(LAST_SYNC_KEY, syncedAt).catch(() => {});
  return { ...parsed, syncedAt };
}

/** Каталог из IndexedDB (без сети) — для офлайн-старта. */
export async function getStoredCatalog(): Promise<{ tracks: CatalogTrack[]; playlists: SyncedPlaylist[] }> {
  const [tracks, playlists] = await Promise.all([getAllCatalogTracks(), getAllSyncedPlaylists()]);
  return { tracks, playlists };
}
