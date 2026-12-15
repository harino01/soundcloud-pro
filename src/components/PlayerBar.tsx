import { useEffect, useRef } from 'react';
import WaveSurfer from 'wavesurfer.js';
import { usePlayer } from '../player/PlayerContext';
import { useObjectUrl } from '../lib/useObjectUrl';
import { formatTime } from '../lib/utils';

const MINI_HEIGHT = 56;
const BIG_HEIGHT = 140;

/**
 * Нижняя панель плеера. Живёт всегда (не размонтируется) — в ней создаётся
 * единственный экземпляр WaveSurfer, привязанный к общему <audio> элементу.
 * Клик/драг по волне перематывает трек (поведение wavesurfer по умолчанию).
 * Развёрнутый режим — тот же компонент на весь экран (класс .expanded).
 */
export default function PlayerBar() {
  const player = usePlayer();
  const {
    currentTrack, isPlaying, currentTime, duration, volume,
    shuffle, repeat, expanded, queue, queueName, currentIndex,
    audioRef, wsRef, setExpanded, togglePlay, playNext, playPrev,
    seekTo, setVolume, toggleShuffle, cycleRepeat, playQueueAt,
    onWsPlay, onWsPause, onWsTime, onWsFinish, onWsReady, onWsError, getCurrentUrl, resolvePlayable,
  } = player;

  const waveRef = useRef<HTMLDivElement | null>(null);
  const blobCoverUrl = useObjectUrl(currentTrack?.coverBlob ?? null);
  const coverUrl = blobCoverUrl ?? currentTrack?.coverUrl ?? null;

  // --- Создание WaveSurfer поверх общего <audio> ---
  useEffect(() => {
    const container = waveRef.current;
    const media = audioRef.current;
    if (!container || !media) return;

    const ws = WaveSurfer.create({
      container,
      media,
      height: MINI_HEIGHT,
      waveColor: '#6e6e6e',
      progressColor: '#ff5500',
      cursorColor: '#ff5500',
      cursorWidth: 2,
      barWidth: 2,
      barGap: 1,
      barRadius: 2,
      minPxPerSec: 0,
      interact: true,
      dragToSeek: true,
      autoScroll: false,
    });
    wsRef.current = ws;

    ws.on('play', onWsPlay);
    ws.on('pause', onWsPause);
    ws.on('timeupdate', (t: number) => onWsTime(t));
    ws.on('audioprocess', (t: number) => onWsTime(t));
    ws.on('finish', onWsFinish);
    ws.on('ready', () => onWsReady(ws.getDuration()));
    ws.on('decode', () => onWsReady(ws.getDuration()));
    ws.on('error', onWsError);

    // Если контекст уже загрузил трек в <audio> до создания волны — подхватываем его
    const existingUrl = getCurrentUrl();
    if (existingUrl && media.src !== existingUrl) {
      void ws.load(existingUrl).catch(() => {});
    }

    return () => {
      ws.destroy();
      wsRef.current = null;
    };
    // Создаём волну один раз; колбэки контекста стабильны (useCallback в провайдере)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Высота волны при разворачивании панели
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    ws.setOptions({ height: expanded ? BIG_HEIGHT : MINI_HEIGHT });
  }, [expanded, wsRef]);

  const handleSeekBar = (e: React.MouseEvent<HTMLDivElement>) => {
    // Запасной seek по клику (wavesurfer сам умеет, но на всякий случай для мини-режима)
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !duration) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    seekTo(ratio * duration);
  };

  const currentQueueTracks = queue
    .map((id) => resolvePlayable(id))
    .filter((t): t is NonNullable<typeof t> => !!t);

  if (!currentTrack) {
    return (
      <div className="player-bar empty" aria-hidden>
        <div className="player-empty-text">Выберите трек, чтобы начать прослушивание</div>
        <div className="wave-placeholder" />
      </div>
    );
  }

  return (
    <div className={`player-bar ${expanded ? 'expanded' : ''}`}>
      <div className="player-top">
        <button
          type="button"
          className="player-cover-btn"
          onClick={() => setExpanded(!expanded)}
          aria-label={expanded ? 'Свернуть плеер' : 'Развернуть плеер'}
        >
          {coverUrl ? (
            <img src={coverUrl} alt="" className="player-cover" />
          ) : (
            <span className="player-cover placeholder"><span className="bars-icon"><i /><i /><i /><i /></span></span>
          )}
        </button>

        <div className="player-meta" onClick={() => setExpanded(!expanded)}>
          <div className="player-title" title={currentTrack.title}>{currentTrack.title}</div>
          <div className="player-artist" title={currentTrack.artist}>
            {currentTrack.artist}{queueName ? ` · ${queueName}` : ''}
          </div>
        </div>

        <div className="player-controls">
          <button
            type="button"
            className={`ctrl-btn ${shuffle ? 'on' : ''}`}
            onClick={toggleShuffle}
            aria-label="Перемешать"
            title="Перемешать"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>
          </button>
          <button type="button" className="ctrl-btn" onClick={() => playPrev()} aria-label="Предыдущий трек" title="Предыдущий трек">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 6h2v12H6zM20 6v12l-10-6z"/></svg>
          </button>
          <button
            type="button"
            className="play-btn"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Пауза' : 'Играть'}
            title={isPlaying ? 'Пауза' : 'Играть'}
          >
            {isPlaying ? (
              <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>
            ) : (
              <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            )}
          </button>
          <button type="button" className="ctrl-btn" onClick={() => playNext(false)} aria-label="Следующий трек" title="Следующий трек">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M16 6h2v12h-2zM4 6v12l10-6z"/></svg>
          </button>
          <button
            type="button"
            className={`ctrl-btn ${repeat !== 'off' ? 'on' : ''}`}
            onClick={cycleRepeat}
            aria-label="Повтор"
            title={repeat === 'one' ? 'Повтор одного трека' : repeat === 'all' ? 'Повтор очереди' : 'Повтор выкл'}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z" />
              {repeat === 'one' && <text x="11" y="15" fontSize="8" fill="#111">1</text>}
            </svg>
          </button>
        </div>

        <div className="player-volume">
          <span className="vol-icon" aria-hidden>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.47 4.47 0 0 0 2.5-4z"/></svg>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(e) => setVolume(parseFloat(e.target.value))}
            aria-label="Громкость"
          />
        </div>

        <button
          type="button"
          className="expand-btn"
          onClick={() => setExpanded(!expanded)}
          aria-label={expanded ? 'Свернуть' : 'Развернуть'}
        >
          {expanded ? '▾' : '▴'}
        </button>
      </div>

      {/* Волна: клик и драск перематывают трек */}
      <div
        className="wave-wrap"
        ref={waveRef}
        onClick={handleSeekBar}
        role="slider"
        aria-label="Перемотка по волне"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        aria-valuetext={`${formatTime(currentTime)} из ${formatTime(duration)}`}
      />
      <div className="wave-times">
        <span>{formatTime(currentTime)}</span>
        <span>{formatTime(duration)}</span>
      </div>

      {expanded && (
        <div className="player-queue">
          <div className="queue-head">
            <span>Очередь · {queueName}</span>
            <span className="queue-count">{currentQueueTracks.length} треков</span>
          </div>
          <ol className="queue-list">
            {currentQueueTracks.map((t, i) => (
              <li key={t.id}>
                <button
                  type="button"
                  className={`queue-item ${i === currentIndex ? 'active' : ''}`}
                  onClick={() => void playQueueAt(i)}
                >
                  <span className="queue-idx">{i === currentIndex && isPlaying ? '♪' : i + 1}</span>
                  <span className="queue-title">{t.title}</span>
                  <span className="queue-artist">{t.artist}</span>
                  <span className="queue-dur">{formatTime(t.duration)}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
