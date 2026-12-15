import { useMemo, useState } from 'react';
import { usePlayer } from '../player/PlayerContext';
import TrackList from './TrackList';
import { seedTestTracks } from '../lib/testTracks';
import { formatDateTime } from '../lib/utils';

interface Props {
  onUpload: () => void;
}

/** Вкладка «Все треки»: локальные файлы + каталог из playlist.json (один раз, без дублей). */
export default function TracksView({ onUpload }: Props) {
  const player = usePlayer();
  const { playables, catalogTracks, syncedPlaylists, records, lastSyncAt, syncCatalogNow, refreshRecords } = player;
  const [query, setQuery] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState('');

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3200);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return playables;
    return playables.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.artist.toLowerCase().includes(q) ||
        (p.album ?? '').toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [playables, query]);

  const downloadedCount = useMemo(
    () => playables.filter((p) => p.source === 'catalog' && p.downloaded).length,
    [playables]
  );

  const handleAddTestTracks = async () => {
    setSeeding(true);
    try {
      await seedTestTracks();
      await refreshRecords();
      showNotice('Тестовые треки добавлены');
    } finally {
      setSeeding(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await syncCatalogNow();
      showNotice(`Каталог обновлён: ${res.tracks} треков, ${res.playlists} плейлистов`);
    } catch {
      showNotice('Не удалось обновить каталог (нет сети или отсутствует playlist.json)');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section className="view">
      <div className="view-head">
        <h1>Все треки</h1>
        <span className="view-count">
          {playables.length} шт.
          {catalogTracks.length > 0 && ` · каталог: ${catalogTracks.length}, скачано: ${downloadedCount}`}
          {syncedPlaylists.length > 0 && ` · плейлистов: ${syncedPlaylists.length}`}
        </span>
      </div>

      <div className="toolbar">
        <input
          type="search"
          className="search-input"
          placeholder="Поиск: название, исполнитель, альбом, тег…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Поиск треков"
        />
        <button type="button" className="btn-primary" onClick={onUpload}>+ Загрузить MP3</button>
        <button type="button" className="btn-ghost" onClick={handleAddTestTracks} disabled={seeding}>
          {seeding ? 'Генерация…' : '＋ Тестовые треки'}
        </button>
        <button type="button" className="btn-ghost" onClick={handleSync} disabled={syncing}>
          {syncing ? 'Обновление…' : '↻ Каталог'}
        </button>
      </div>

      <p className="catalog-line">
        Каталог обновлён: {formatDateTime(lastSyncAt)}
        {records.length > 0 && ` · локальных файлов: ${records.filter((r) => r.origin !== 'catalog').length}`}
      </p>

      {notice && <div className="notice" role="status">{notice}</div>}

      {playables.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon" aria-hidden>
            <svg viewBox="0 0 24 24" width="56" height="56" fill="#ff5500"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" /></svg>
          </div>
          <h2>Библиотека пуста</h2>
          <p>Загрузите MP3 с устройства, добавьте тестовые треки или проверьте, что рядом лежит <code>public/playlist.json</code> и нажмите «Каталог».</p>
          <div className="empty-actions">
            <button type="button" className="btn-primary" onClick={onUpload}>Загрузить с устройства</button>
            <button type="button" className="btn-ghost" onClick={handleAddTestTracks} disabled={seeding}>
              {seeding ? 'Генерация…' : 'Добавить тестовые треки'}
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state small">
          <p>Ничего не нашлось по запросу «{query}».</p>
        </div>
      ) : (
        <TrackList items={filtered} queueName="Все треки" onNotice={showNotice} />
      )}
    </section>
  );
}
