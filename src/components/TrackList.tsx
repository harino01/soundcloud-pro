import type { ReactNode } from 'react';
import type { PlayableTrack } from '../types';
import { usePlayer } from '../player/PlayerContext';
import TrackCard from './TrackCard';
import { savePlaylist, getAllPlaylists } from '../db';

interface Props {
  items: PlayableTrack[];
  queueName: string;
  onNotice: (msg: string) => void;
  /** Скрыть меню карточек (например, в деталях плейлиста) */
  hideMenu?: boolean;
  /** Дополнительное действие в карточке (например, «убрать из плейлиста») */
  extraActionFor?: (p: PlayableTrack) => ReactNode;
}

/** Общий список карточек: воспроизведение, лайк, скачивание каталога, добавление в плейлист, удаление файла. */
export default function TrackList({ items, queueName, onNotice, hideMenu = false, extraActionFor }: Props) {
  const player = usePlayer();
  const {
    playlists, currentTrack, isPlaying, playTrack, togglePlay,
    toggleLike, isLiked, removeTrack, refreshPlaylists, downloadTrackByCatalogId, downloadState,
  } = player;

  const queueIds = items.map((p) => p.id);

  const handleAddToPlaylist = async (trackId: string, playlistId: string) => {
    const all = await getAllPlaylists();
    const pl = all.find((p) => p.id === playlistId);
    if (!pl) return;
    if (pl.trackIds.includes(trackId)) {
      onNotice(`«${pl.name}»: трек уже в плейлисте`);
      return;
    }
    pl.trackIds = [...pl.trackIds, trackId];
    await savePlaylist(pl);
    await refreshPlaylists();
    onNotice(`Добавлено в «${pl.name}»`);
  };

  const handleDelete = async (p: PlayableTrack) => {
    const isLocalCopy = p.source === 'local' || p.downloaded;
    if (!isLocalCopy) return;
    const text =
      p.source === 'catalog'
        ? `Удалить скачанный файл трека «${p.title}»? Трек останется в каталоге и будет доступен по стриму.`
        : `Удалить трек «${p.title}»? Файл будет удалён из локального хранилища.`;
    if (!window.confirm(text)) return;
    await removeTrack(p.id);
    onNotice('Файл удалён из хранилища');
  };

  const handleDownload = async (p: PlayableTrack) => {
    if (!p.catalogId || downloadState) return;
    const err = await downloadTrackByCatalogId(p.catalogId);
    onNotice(err ? `Не удалось скачать «${p.title}»: ${err}` : `«${p.title}» скачан офлайн`);
  };

  return (
    <ul className="track-list">
      {items.map((p) => {
        const isActive = currentTrack?.id === p.id;
        const canDelete = p.source === 'local' || p.downloaded;
        return (
          <TrackCard
            key={p.id}
            track={p}
            isActive={isActive}
            isPlaying={isActive && isPlaying}
            liked={isLiked(p.id)}
            playlists={playlists}
            downloading={downloadState?.trackId === p.id}
            hideMenu={hideMenu}
            extraAction={extraActionFor?.(p)}
            onPlay={() => void playTrack(p, queueIds, queueName)}
            onToggle={togglePlay}
            onToggleLike={() => toggleLike(p.id)}
            onDownload={p.catalogId ? () => void handleDownload(p) : null}
            onAddToPlaylist={(plId) => void handleAddToPlaylist(p.id, plId)}
            onDelete={canDelete ? () => void handleDelete(p) : null}
            deleteLabel={p.source === 'catalog' ? 'Удалить скачанный файл' : 'Удалить трек'}
          />
        );
      })}
    </ul>
  );
}
