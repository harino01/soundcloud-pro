// Типы данных локального хранилища и каталога.

export interface TrackRecord {
  id: string;
  title: string;
  artist: string;
  album?: string;
  /** Аудиофайл целиком (Blob) — офлайн-воспроизведение без сети */
  audio: Blob;
  audioType: string;
  /** Обложка (Blob) или null, если не задана */
  cover: Blob | null;
  coverType?: string;
  duration: number; // секунды
  size: number; // байты аудио
  createdAt: number;
  /** Происхождение записи: локальный файл или скачанный трек каталога */
  origin?: 'local' | 'catalog';
  /** Для origin='catalog': сырой id трека из playlist.json */
  catalogId?: string;
  /** Для origin='catalog': удалённый URL аудио (для стриминга/повторной докачки) */
  audioUrl?: string;
  /** Для origin='catalog': удалённый URL обложки */
  coverUrl?: string;
  /** Для origin='catalog': теги из каталога */
  tags?: string[];
}

export interface PlaylistRecord {
  id: string;
  name: string;
  /** Единые id треков: локальный uuid или `cat:<catalogId>` */
  trackIds: string[];
  createdAt: number;
}

/** Трек из внешнего каталога public/playlist.json (без самого файла — только метаданные и ссылки). */
export interface CatalogTrack {
  id: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  audioUrl: string;
  duration: number; // секунды, из JSON (после скачивания уточняется по файлу)
  tags: string[];
  /** ID плейлистов каталога, куда входит трек (один трек — один раз в общем массиве) */
  playlistIds: string[];
}

/** Синхронизированный плейлист из playlist.json. */
export interface SyncedPlaylist {
  id: string;
  title: string;
  sourceUrl: string;
  /** Производный список сырых id треков каталога (из tracks[].playlistIds) */
  trackIds: string[];
  lastSyncedAt: number;
}

export type RepeatMode = 'off' | 'all' | 'one';

/** Единая модель трека для UI и плеера: локальный файл или трек каталога. */
export interface PlayableTrack {
  /** Единый id: uuid локального файла или `cat:<catalogId>` */
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration: number;
  source: 'local' | 'catalog';
  catalogId?: string;
  coverBlob: Blob | null;
  coverUrl: string | null;
  /** Удалённый URL (каталог): стрим, если файл не скачан */
  audioUrl: string | null;
  /** Каталог: аудио уже лежит в IndexedDB */
  downloaded: boolean;
  tags: string[];
  /** Каталог: id синхронизированных плейлистов */
  playlistIds: string[];
}

export const catalogPlayableId = (catalogId: string) => `cat:${catalogId}`;
export const isCatalogId = (id: string) => id.startsWith('cat:');
