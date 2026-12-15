// Media Session API: метаданные трека и управление с экрана блокировки iOS / из шторки.

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekTo: (time: number) => void;
}

export function isMediaSessionSupported(): boolean {
  return 'mediaSession' in navigator;
}

export function updateMediaSession(
  track: { title: string; artist: string; album?: string; artworkUrl?: string | null },
  handlers: MediaSessionHandlers
): void {
  if (!isMediaSessionSupported()) return;
  const ms = navigator.mediaSession;

  const artwork = track.artworkUrl
    ? [{ src: track.artworkUrl, sizes: '512x512', type: 'image/png' }]
    : [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }];

  try {
    ms.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || 'Music PWA',
      artwork,
    });
  } catch {
    /* некоторые браузеры капризны к artwork — игнорируем */
  }

  const safe = (name: MediaSessionAction, fn: (() => void) | null) => {
    try {
      ms.setActionHandler(name, fn as never);
    } catch {
      /* действие не поддерживается платформой */
    }
  };

  safe('play', handlers.onPlay);
  safe('pause', handlers.onPause);
  safe('nexttrack', handlers.onNext);
  safe('previoustrack', handlers.onPrev);
  safe('seekto', null);
  try {
    ms.setActionHandler('seekto', (details) => {
      if (details && typeof details.seekTime === 'number') handlers.onSeekTo(details.seekTime);
    });
  } catch {
    /* ignore */
  }
}

/** Позиция для экрана блокировки (прогресс-бар). Вызывать не чаще, чем раз в ~1 сек. */
export function updatePositionState(duration: number, position: number): void {
  if (!isMediaSessionSupported()) return;
  try {
    if (Number.isFinite(duration) && duration > 0) {
      navigator.mediaSession.setPositionState({
        duration,
        position: Math.min(Math.max(position, 0), duration),
        playbackRate: 1,
      });
    }
  } catch {
    /* ignore */
  }
}

export type PlaybackState = 'none' | 'playing' | 'paused';

export function setPlaybackState(state: PlaybackState): void {
  if (!isMediaSessionSupported()) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    /* ignore */
  }
}
