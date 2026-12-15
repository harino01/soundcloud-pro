import { openDB, type IDBPDatabase } from 'idb';
import type { TrackRecord, PlaylistRecord, CatalogTrack, SyncedPlaylist } from './types';

// Локальное хранилище на базе IndexedDB.
// - tracks: аудиофайлы (Blob) локальных треков и скачанных треков каталога
// - playlists: локальные плейлисты (единые id треков)
// - catalogTracks: метаданные каталога из public/playlist.json (без файлов)
// - syncedPlaylists: синхронизированные плейлисты каталога
// - settings: пароль (хеш), лайки, история, время синхронизации и др. — { key, value }

const DB_NAME = 'music-pwa-db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('catalogTracks')) db.createObjectStore('catalogTracks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('syncedPlaylists')) db.createObjectStore('syncedPlaylists', { keyPath: 'id' });
      },
    });
  }
  return dbPromise;
}

// ---------- Треки (локальные + скачанные из каталога) ----------

export async function getAllTracks(): Promise<TrackRecord[]> {
  const db = await getDB();
  const tracks = (await db.getAll('tracks')) as TrackRecord[];
  return tracks.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getTrack(id: string): Promise<TrackRecord | undefined> {
  const db = await getDB();
  return (await db.get('tracks', id)) as TrackRecord | undefined;
}

export async function saveTrack(track: TrackRecord): Promise<void> {
  const db = await getDB();
  await db.put('tracks', track);
}

export async function deleteTrack(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('tracks', id);
  // Чистим ссылки на удалённый трек из локальных плейлистов
  const playlists = (await db.getAll('playlists')) as PlaylistRecord[];
  for (const pl of playlists) {
    if (pl.trackIds.includes(id)) {
      pl.trackIds = pl.trackIds.filter((t) => t !== id);
      await db.put('playlists', pl);
    }
  }
}

// ---------- Локальные плейлисты ----------

export async function getAllPlaylists(): Promise<PlaylistRecord[]> {
  const db = await getDB();
  const playlists = (await db.getAll('playlists')) as PlaylistRecord[];
  return playlists.sort((a, b) => a.createdAt - b.createdAt);
}

export async function savePlaylist(pl: PlaylistRecord): Promise<void> {
  const db = await getDB();
  await db.put('playlists', pl);
}

export async function deletePlaylist(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('playlists', id);
}

// ---------- Каталог (playlist.json) ----------

export async function getAllCatalogTracks(): Promise<CatalogTrack[]> {
  const db = await getDB();
  return (await db.getAll('catalogTracks')) as CatalogTrack[];
}

export async function getAllSyncedPlaylists(): Promise<SyncedPlaylist[]> {
  const db = await getDB();
  const pls = (await db.getAll('syncedPlaylists')) as SyncedPlaylist[];
  return pls.sort((a, b) => a.title.localeCompare(b.title));
}

export async function getSyncedPlaylist(id: string): Promise<SyncedPlaylist | undefined> {
  const db = await getDB();
  return (await db.get('syncedPlaylists', id)) as SyncedPlaylist | undefined;
}

/** Атомарная замена каталога: старые записи очищаются, новые пишутся (скачанное аудио в `tracks` не трогаем). */
export async function replaceCatalogData(tracks: CatalogTrack[], playlists: SyncedPlaylist[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['catalogTracks', 'syncedPlaylists'], 'readwrite');
  const ctStore = tx.objectStore('catalogTracks');
  const spStore = tx.objectStore('syncedPlaylists');
  await ctStore.clear();
  await spStore.clear();
  for (const t of tracks) await ctStore.put(t);
  for (const p of playlists) await spStore.put(p);
  await tx.done;
}

// ---------- Настройки (пароль, лайки, история, синхронизация) ----------

export async function getSetting<T = string>(key: string): Promise<T | undefined> {
  const db = await getDB();
  const row = (await db.get('settings', key)) as { key: string; value: T } | undefined;
  return row?.value;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  const db = await getDB();
  await db.put('settings', { key, value });
}

export async function deleteSetting(key: string): Promise<void> {
  const db = await getDB();
  await db.delete('settings', key);
}
