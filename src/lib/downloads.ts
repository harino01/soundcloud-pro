// Скачивание треков каталога в IndexedDB.
// Важно для iOS: качаем СТРОГО по одному треку за раз (вызывающий код — последовательный цикл),
// чтобы одновременно в памяти не было нескольких больших Blob — иначе Safari может убить вкладку.

import type { CatalogTrack, TrackRecord } from '../types';
import { catalogPlayableId } from '../types';
import { saveTrack } from '../db';
import { probeDuration } from './utils';

async function fetchBlob(url: string): Promise<Blob> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.blob();
}

/**
 * Скачивает один трек каталога: аудио обязательно, обложка — best effort.
 * Длительность уточняется по файлу. Результат — запись в `tracks` с id `cat:<catalogId>`.
 */
export async function downloadCatalogTrack(ct: CatalogTrack): Promise<TrackRecord> {
  // SoundCloud с 2024+ отдаёт только HLS (.m3u8): файл из плейлиста не собрать без конвертации на сервере.
  // Такой audioUrl честно играется на iOS Safari по стриму, но как файл не скачивается.
  if (ct.audioUrl.includes('.m3u8')) {
    throw new Error('HLS-поток SoundCloud: офлайн-скачивание недоступно без серверной конвертации');
  }
  const audio = await fetchBlob(ct.audioUrl);
  if (audio.size === 0) throw new Error('Пустой файл');

  let cover: Blob | null = null;
  if (ct.coverUrl) {
    cover = await fetchBlob(ct.coverUrl).catch(() => null);
  }

  const probed = await probeDuration(audio).catch(() => 0);
  const record: TrackRecord = {
    id: catalogPlayableId(ct.id),
    title: ct.title,
    artist: ct.artist,
    audio,
    audioType: audio.type || 'audio/mpeg',
    cover,
    coverType: cover?.type,
    duration: probed > 0 ? probed : ct.duration,
    size: audio.size,
    createdAt: Date.now(),
    origin: 'catalog',
    catalogId: ct.id,
    audioUrl: ct.audioUrl,
    coverUrl: cover ? undefined : ct.coverUrl ?? undefined,
    tags: ct.tags,
  };
  await saveTrack(record);
  return record;
}
