import { useMemo, useState } from 'react';
import type { PlaylistRecord, SyncedPlaylist } from '../types';
import { savePlaylist, deletePlaylist as dbDeletePlaylist, getAllPlaylists } from '../db';
import { usePlayer } from '../player/PlayerContext';
import TrackList from './TrackList';
import { uid, formatTime, formatDateTime } from '../lib/utils';

type Selected = { kind: 'local' | 'synced'; id: string } | null;

export default function PlaylistsView() {
  const player = usePlayer();
  const {
    playables, playlists, syncedPlaylists, catalogTracks, downloadState,
    playTrack, refreshPlaylists, downloadPlaylistOffline, cancelDownload, syncCatalogNow, lastSyncAt,
  } = player;

  const [newName, setNewName] = useState('');
  const [selected, setSelected] = useState<Selected>(null);
  const [addTrackId, setAddTrackId] = useState('');
  const [notice, setNotice] = useState('');
  const [syncing, setSyncing] = useState(false);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3400);
  };

  const playableById = useMemo(() => new Map(playables.map((p) => [p.id, p])), [playables]);

  const localSelected: PlaylistRecord | null = useMemo(
    () => (selected?.kind === 'local' ? playlists.find((p) => p.id === selected.id) ?? null : null),
    [playlists, selected]
  );
  const syncedSelected: SyncedPlaylist | null = useMemo(
    () => (selected?.kind === 'synced' ? syncedPlaylists.find((p) => p.id === selected.id) ?? null : null),
    [syncedPlaylists, selected]
  );

  /** Треки синхронизированного плейлиста в порядке каталога (без дублей — источник playlistIds). */
  const syncedPlayables = (playlistId: string) =>
    catalogTracks
      .filter((t) => t.playlistIds.includes(playlistId))
      .map((t) => playableById.get(`cat:${t.id}`))
      .filter((p): p is NonNullable<typeof p> => !!p);

  const syncedStats = (sp: SyncedPlaylist) => {
    const ps = syncedPlayables(sp.id);
    return { total: ps.length, downloaded: ps.filter((p) => p.downloaded).length, duration: ps.reduce((s, p) => s + p.duration, 0) };
  };

  const localStats = (pl: PlaylistRecord) => {
    const ps = pl.trackIds.map((id) => playableById.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
    return { total: ps.length, duration: ps.reduce((s, p) => s + p.duration, 0) };
  };

  // ---------- Локальные плейлисты ----------
  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    const pl: PlaylistRecord = { id: uid(), name, trackIds: [], createdAt: Date.now() };
    await savePlaylist(pl);
    await refreshPlaylists();
    setNewName('');
    setSelected({ kind: 'local', id: pl.id });
    showNotice(`Плейлист «${name}» создан`);
  };

  const handleDeleteLocal = async (pl: PlaylistRecord) => {
    if (!window.confirm(`Удалить плейлист «${pl.name}»? Сами треки останутся в библиотеке.`)) return;
    await dbDeletePlaylist(pl.id);
    await refreshPlaylists();
    if (selected?.kind === 'local' && selected.id === pl.id) setSelected(null);
    showNotice('Плейлист удалён');
  };

  const handleRename = async (pl: PlaylistRecord, name: string) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === pl.name) return;
    await savePlaylist({ ...pl, name: trimmed });
    await refreshPlaylists();
  };

  const handleRemoveFromLocal = async (pl: PlaylistRecord, trackId: string) => {
    await savePlaylist({ ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) });
    await refreshPlaylists();
    showNotice('Трек убран из плейлиста');
  };

  const handleAddToLocal = async () => {
    if (!localSelected || !addTrackId) return;
    if (localSelected.trackIds.includes(addTrackId)) {
      showNotice('Трек уже в этом плейлисте');
      return;
    }
    await savePlaylist({ ...localSelected, trackIds: [...localSelected.trackIds, addTrackId] });
    await refreshPlaylists();
    setAddTrackId('');
    showNotice('Трек добавлен');
  };

  // ---------- Синхронизированные плейлисты ----------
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

  const handlePlaySynced = (sp: SyncedPlaylist, fromId?: string) => {
    const ps = syncedPlayables(sp.id);
    if (!ps.length) return;
    const start = fromId ? ps.find((p) => p.id === fromId) ?? ps[0] : ps[0];
    void playTrack(start, ps.map((p) => p.id), sp.title);
  };

  const handleDownloadSynced = async (sp: SyncedPlaylist) => {
    if (downloadState) return;
    const { total, downloaded } = syncedStats(sp);
    const missing = total - downloaded;
    if (missing <= 0) {
      showNotice('Все треки уже скачаны');
      return;
    }
    showNotice(`Скачивание офлайн: ${missing} трек(ов) по одному…`);
    await downloadPlaylistOffline(sp.id);
    showNotice('Докачка плейлиста завершена');
  };

  const downloadProgress = (playlistId: string) =>
    downloadState?.kind === 'playlist' && downloadState.playlistId === playlistId ? downloadState : null;

  // ---------- Детали: локальный плейлист ----------
  if (localSelected) {
    const pl = localSelected;
    const items = pl.trackIds
      .map((id) => playableById.get(id))
      .filter((p): p is NonNullable<typeof p> => !!p);
    const available = playables.filter((p) => !pl.trackIds.includes(p.id));
    const stats = localStats(pl);

    return (
      <section className="view">
        <button type="button" className="back-link" onClick={() => setSelected(null)}>← Все плейлисты</button>

        <div className="view-head">
          <input
            type="text"
            className="playlist-rename"
            defaultValue={pl.name}
            key={pl.id + pl.name}
            onBlur={(e) => void handleRename(pl, e.target.value)}
            aria-label="Название плейлиста"
          />
          <span className="view-count">{stats.total} треков · {formatTime(stats.duration)}</span>
        </div>

        <div className="toolbar">
          <button
            type="button"
            className="btn-primary"
            disabled={!items.length}
            onClick={() => void playTrack(items[0], items.map((p) => p.id), pl.name)}
          >
            ▶ Играть плейлист
          </button>
          <select
            className="select-input"
            value={addTrackId}
            onChange={(e) => setAddTrackId(e.target.value)}
            aria-label="Трек для добавления"
          >
            <option value="">— выбрать трек из библиотеки —</option>
            {available.map((t) => (
              <option key={t.id} value={t.id}>{t.artist} — {t.title}{t.source === 'catalog' ? ' (каталог)' : ''}</option>
            ))}
          </select>
          <button type="button" className="btn-ghost" disabled={!addTrackId} onClick={handleAddToLocal}>
            + Добавить
          </button>
        </div>

        {notice && <div className="notice" role="status">{notice}</div>}

        {items.length === 0 ? (
          <div className="empty-state small">
            <p>Плейлист пуст. Выберите трек из библиотеки выше и нажмите «Добавить».</p>
          </div>
        ) : (
          <TrackList
            items={items}
            queueName={pl.name}
            hideMenu
            onNotice={showNotice}
            extraActionFor={(p) => (
              <button
                type="button"
                className="icon-btn"
                aria-label="Убрать из плейлиста"
                title="Убрать из плейлиста"
                onClick={() => void handleRemoveFromLocal(pl, p.id)}
              >
                ✕
              </button>
            )}
          />
        )}
      </section>
    );
  }

  // ---------- Детали: синхронизированный плейлист ----------
  if (syncedSelected) {
    const sp = syncedSelected;
    const items = syncedPlayables(sp.id);
    const stats = syncedStats(sp);
    const progress = downloadProgress(sp.id);
    const allDownloaded = stats.total > 0 && stats.downloaded === stats.total;

    return (
      <section className="view">
        <button type="button" className="back-link" onClick={() => setSelected(null)}>← Все плейлисты</button>

        <div className="view-head">
          <h1>{sp.title}</h1>
          <span className="view-count">
            {stats.total} треков · скачано {stats.downloaded} · {formatTime(stats.duration)}
          </span>
        </div>
        {sp.sourceUrl && (
          <p className="catalog-line">
            Источник:{' '}
            <a className="source-link" href={sp.sourceUrl} target="_blank" rel="noreferrer noopener">{sp.sourceUrl}</a>
            {' '}· обновлён {formatDateTime(lastSyncAt)}
          </p>
        )}

        <div className="toolbar">
          <button
            type="button"
            className="btn-primary"
            disabled={!items.length}
            onClick={() => handlePlaySynced(sp)}
          >
            ▶ Играть плейлист
          </button>
          {!allDownloaded ? (
            <button
              type="button"
              className="btn-ghost"
              disabled={!!downloadState}
              onClick={() => void handleDownloadSynced(sp)}
            >
              ⬇ Скачать этот плейлист офлайн
            </button>
          ) : (
            <span className="status-chip ok big">Всё скачано ✓</span>
          )}
          {progress && (
            <button type="button" className="btn-ghost danger-text" onClick={cancelDownload}>
              Отменить скачивание
            </button>
          )}
        </div>

        {progress && (
          <div className="download-progress">
            <div className="download-progress-text">
              Скачивается по одному: {progress.done} из {progress.total}
              {progress.currentTitle ? ` — ${progress.currentTitle}` : ''}
            </div>
            <div className="progress-bar" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}>
              <i style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
            </div>
          </div>
        )}

        {notice && <div className="notice" role="status">{notice}</div>}

        {items.length === 0 ? (
          <div className="empty-state small">
            <p>В этом плейлисте пока нет треков. Нажмите «↻ Обновить каталог», когда playlist.json обновится.</p>
          </div>
        ) : (
          <TrackList items={items} queueName={sp.title} hideMenu onNotice={showNotice} />
        )}
      </section>
    );
  }

  // ---------- Список: локальные + синхронизированные ----------
  return (
    <section className="view">
      <div className="view-head">
        <h1>Плейлисты</h1>
        <span className="view-count">
          локальных: {playlists.length}
          {syncedPlaylists.length > 0 && ` · синхронизированных: ${syncedPlaylists.length}`}
        </span>
      </div>

      <div className="toolbar">
        <input
          type="text"
          className="search-input"
          placeholder="Название нового локального плейлиста"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void handleCreate(); }}
          aria-label="Название нового плейлиста"
        />
        <button type="button" className="btn-primary" onClick={handleCreate} disabled={!newName.trim()}>
          + Создать
        </button>
        <button type="button" className="btn-ghost" onClick={handleSync} disabled={syncing}>
          {syncing ? 'Обновление…' : '↻ Каталог'}
        </button>
      </div>

      {notice && <div className="notice" role="status">{notice}</div>}

      <h2 className="section-title">Мои плейлисты</h2>
      {playlists.length === 0 ? (
        <div className="empty-state small">
          <p>Локальных плейлистов пока нет. Создайте первый выше или добавляйте треки через меню ⋯ на карточке трека.</p>
        </div>
      ) : (
        <ul className="playlist-grid">
          {playlists.map((pl) => {
            const stats = localStats(pl);
            return (
              <li key={pl.id} className="playlist-card">
                <button type="button" className="playlist-open" onClick={() => setSelected({ kind: 'local', id: pl.id })}>
                  <span className="playlist-cover" aria-hidden>
                    <span className="bars-icon"><i /><i /><i /><i /></span>
                  </span>
                  <span className="playlist-info">
                    <span className="playlist-name">{pl.name}</span>
                    <span className="playlist-meta">{stats.total} треков · {formatTime(stats.duration)}</span>
                  </span>
                </button>
                <div className="playlist-card-actions">
                  <button
                    type="button"
                    className="btn-ghost small"
                    disabled={!stats.total}
                    onClick={() => {
                      const items = pl.trackIds
                        .map((id) => playableById.get(id))
                        .filter((p): p is NonNullable<typeof p> => !!p);
                      if (items.length) void playTrack(items[0], items.map((p) => p.id), pl.name);
                    }}
                  >
                    ▶ Играть
                  </button>
                  <button type="button" className="btn-ghost small danger-text" onClick={() => void handleDeleteLocal(pl)}>
                    Удалить
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <h2 className="section-title">Синхронизированные плейлисты</h2>
      {syncedPlaylists.length === 0 ? (
        <div className="empty-state small">
          <p>Каталог пуст. Положите файл <code>public/playlist.json</code> рядом с приложением и нажмите «↻ Каталог» — плейлисты появятся здесь и будут обновляться автоматически.</p>
        </div>
      ) : (
        <ul className="playlist-grid">
          {syncedPlaylists.map((sp) => {
            const stats = syncedStats(sp);
            const allDownloaded = stats.total > 0 && stats.downloaded === stats.total;
            const progress = downloadProgress(sp.id);
            return (
              <li key={sp.id} className="playlist-card">
                <button type="button" className="playlist-open" onClick={() => setSelected({ kind: 'synced', id: sp.id })}>
                  <span className="playlist-cover synced" aria-hidden>
                    <span className="bars-icon"><i /><i /><i /><i /></span>
                  </span>
                  <span className="playlist-info">
                    <span className="playlist-name">{sp.title}</span>
                    <span className="playlist-meta">
                      {stats.total} треков · скачано {stats.downloaded} · {formatTime(stats.duration)}
                    </span>
                    <span className="playlist-meta">обновлён {formatDateTime(lastSyncAt)}</span>
                  </span>
                </button>

                {progress && (
                  <div className="progress-bar" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}>
                    <i style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
                  </div>
                )}

                <div className="playlist-card-actions">
                  <button
                    type="button"
                    className="btn-ghost small"
                    disabled={!stats.total}
                    onClick={() => handlePlaySynced(sp)}
                  >
                    ▶ Играть
                  </button>
                  {!allDownloaded ? (
                    <button
                      type="button"
                      className="btn-ghost small"
                      disabled={!!downloadState}
                      onClick={() => void handleDownloadSynced(sp)}
                    >
                      ⬇ Скачать офлайн
                    </button>
                  ) : (
                    <span className="status-chip ok">Скачано всё ✓</span>
                  )}
                  {sp.sourceUrl && (
                    <a
                      className="btn-ghost small source-btn"
                      href={sp.sourceUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      Источник ↗
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
