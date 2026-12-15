import { useState, type ReactNode } from 'react';
import type { PlayableTrack, PlaylistRecord } from '../types';
import { useObjectUrl } from '../lib/useObjectUrl';
import { formatTime } from '../lib/utils';

interface Props {
  track: PlayableTrack;
  isActive: boolean;
  isPlaying: boolean;
  liked: boolean;
  playlists: PlaylistRecord[];
  /** Идёт ли скачивание именно этого трека */
  downloading?: boolean;
  hideMenu?: boolean;
  extraAction?: ReactNode;
  onPlay: () => void;
  onToggle: () => void;
  onToggleLike: () => void;
  /** Скачать трек каталога офлайн (кнопка видна, только если не скачан) */
  onDownload?: (() => void) | null;
  onAddToPlaylist: (playlistId: string) => void;
  /** null — пункт удаления не показываем (стриминговый трек каталога) */
  onDelete: (() => void) | null;
  deleteLabel?: string;
}

/** Минималистичная карточка трека в стиле SoundCloud: локальный файл или трек каталога. */
export default function TrackCard({
  track,
  isActive,
  isPlaying,
  liked,
  playlists,
  downloading = false,
  hideMenu = false,
  extraAction,
  onPlay,
  onToggle,
  onToggleLike,
  onDownload = null,
  onAddToPlaylist,
  onDelete,
  deleteLabel = 'Удалить трек',
}: Props) {
  const blobCoverUrl = useObjectUrl(track.coverBlob);
  const coverUrl = blobCoverUrl ?? track.coverUrl;
  const [menuOpen, setMenuOpen] = useState(false);

  const handlePlayClick = () => {
    if (isActive) onToggle();
    else onPlay();
  };

  return (
    <li className={`track-card ${isActive ? 'active' : ''}`}>
      <div className="track-cover" onClick={handlePlayClick} role="button" aria-label={`Играть ${track.title}`}>
        {coverUrl ? (
          <img src={coverUrl} alt="" />
        ) : (
          <div className="cover-placeholder" aria-hidden>
            <span className="bars-icon"><i /><i /><i /><i /></span>
          </div>
        )}
        <span className={`cover-play ${isActive && isPlaying ? 'pause' : 'play'}`} aria-hidden>
          {isActive && isPlaying ? '❚❚' : '▶'}
        </span>
      </div>

      <div className="track-meta">
        <div className="track-title" title={track.title}>{track.title}</div>
        <div className="track-artist" title={track.artist}>{track.artist}{track.album ? ` · ${track.album}` : ''}</div>
        <div className="track-sub">
          {formatTime(track.duration)}
          {track.tags.length > 0 && <span className="track-tags"> · {track.tags.slice(0, 3).join(', ')}</span>}
          {track.source === 'catalog' && (
            <span className={`status-chip ${track.downloaded ? 'ok' : 'pending'}`}>
              {track.downloaded ? 'Скачано' : 'Не скачано'}
            </span>
          )}
        </div>
      </div>

      <div className="track-actions">
        {track.source === 'catalog' && !track.downloaded && onDownload && (
          <button
            type="button"
            className="icon-btn dl-btn"
            aria-label={downloading ? 'Скачивание…' : 'Скачать офлайн'}
            title={downloading ? 'Скачивание…' : 'Скачать офлайн'}
            disabled={downloading}
            onClick={onDownload}
          >
            {downloading ? '…' : '⬇'}
          </button>
        )}
        <button
          type="button"
          className={`icon-btn like-btn ${liked ? 'liked' : ''}`}
          aria-label={liked ? 'Убрать из лайков' : 'В лайки'}
          aria-pressed={liked}
          title={liked ? 'Убрать из лайков' : 'В лайки'}
          onClick={onToggleLike}
        >
          {liked ? '♥' : '♡'}
        </button>
        {extraAction}
        {!hideMenu && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Ещё"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            ⋯
          </button>
        )}
      </div>

      {menuOpen && !hideMenu && (
        <div className="track-menu">
          <div className="track-menu-title">Добавить в плейлист</div>
          {playlists.length === 0 && <div className="track-menu-empty">Плейлистов пока нет — создайте во вкладке «Плейлисты»</div>}
          {playlists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              className="track-menu-item"
              onClick={() => {
                onAddToPlaylist(pl.id);
                setMenuOpen(false);
              }}
            >
              + {pl.name}
            </button>
          ))}
          {onDelete && (
            <button
              type="button"
              className="track-menu-item danger"
              onClick={() => {
                setMenuOpen(false);
                onDelete();
              }}
            >
              {deleteLabel}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
