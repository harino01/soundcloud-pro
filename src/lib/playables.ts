// Собирает единый список треков для UI/плеера из локальных записей и каталога.

import type { TrackRecord, CatalogTrack, PlayableTrack } from '../types';
import { catalogPlayableId, isCatalogId } from '../types';

/**
 * - Локальные файлы (загруженные + демо) → source 'local'
 * - Треки каталога → source 'catalog', downloaded = есть Blob-запись `cat:<id>` в tracks
 * - Скачанные треки каталога, пропавшие из playlist.json, не теряются (orphan-источник из записи)
 */
export function buildPlayables(records: TrackRecord[], catalog: CatalogTrack[]): PlayableTrack[] {
  const byId = new Map(records.map((r) => [r.id, r]));
  const out: PlayableTrack[] = [];
  const seenCatalog = new Set<string>();

  // Локальные записи (не каталог)
  for (const r of records) {
    if (r.origin === 'catalog' || isCatalogId(r.id)) continue;
    out.push({
      id: r.id,
      title: r.title,
      artist: r.artist,
      album: r.album,
      duration: r.duration,
      source: 'local',
      coverBlob: r.cover,
      coverUrl: null,
      audioUrl: null,
      downloaded: true,
      tags: r.tags ?? [],
      playlistIds: [],
    });
  }

  // Каталог (единственный источник метаданных; файл мог быть скачан ранее)
  for (const ct of catalog) {
    seenCatalog.add(ct.id);
    const pid = catalogPlayableId(ct.id);
    const dl = byId.get(pid);
    out.push({
      id: pid,
      title: ct.title,
      artist: ct.artist,
      duration: dl?.duration && dl.duration > 0 ? dl.duration : ct.duration,
      source: 'catalog',
      catalogId: ct.id,
      coverBlob: dl?.cover ?? null,
      coverUrl: dl?.coverUrl ?? ct.coverUrl,
      audioUrl: ct.audioUrl,
      downloaded: !!dl,
      tags: ct.tags,
      playlistIds: ct.playlistIds,
    });
  }

  // Orphan: скачанный трек каталога, которого больше нет в playlist.json
  for (const r of records) {
    if (r.origin !== 'catalog' && !isCatalogId(r.id)) continue;
    const cid = r.catalogId ?? r.id.replace(/^cat:/, '');
    if (seenCatalog.has(cid)) continue;
    out.push({
      id: r.id,
      title: r.title,
      artist: r.artist,
      album: r.album,
      duration: r.duration,
      source: 'catalog',
      catalogId: cid,
      coverBlob: r.cover,
      coverUrl: r.coverUrl ?? null,
      audioUrl: r.audioUrl ?? null,
      downloaded: true,
      tags: r.tags ?? [],
      playlistIds: [],
    });
  }

  return out;
}
