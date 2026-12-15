import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import type WaveSurfer from 'wavesurfer.js';
import type {
  TrackRecord, PlaylistRecord, CatalogTrack, SyncedPlaylist, PlayableTrack, RepeatMode,
} from '../types';
import { catalogPlayableId } from '../types';
import {
  getAllTracks, getAllPlaylists, deleteTrack as dbDeleteTrack, getSetting, setSetting,
} from '../db';
import { seedTestTracksIfEmpty } from '../lib/testTracks';
import { getStoredCatalog, syncCatalogFromServer, LAST_SYNC_KEY } from '../lib/catalog';
import { buildPlayables } from '../lib/playables';
import { downloadCatalogTrack } from '../lib/downloads';
import { updateMediaSession, updatePositionState, setPlaybackState } from '../lib/mediaSession';

export interface DownloadState {
  kind: 'single' | 'playlist';
  playlistId?: string;
  /** Единый id текущего трека */
  trackId?: string;
  currentTitle?: string;
  done: number;
  total: number;
  failed: string[];
}

interface PlayerContextValue {
  // Данные
  records: TrackRecord[];
  catalogTracks: CatalogTrack[];
  syncedPlaylists: SyncedPlaylist[];
  playables: PlayableTrack[];
  playlists: PlaylistRecord[];
  likedIds: string[];
  // Плеер
  currentTrack: PlayableTrack | null;
  queue: string[];
  queueName: string;
  currentIndex: number;
  isPlaying: boolean;
  duration: number;
  currentTime: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  expanded: boolean;
  // Каталог/скачивание
  lastSyncAt: number | null;
  downloadState: DownloadState | null;
  playHistory: string[];

  audioRef: MutableRefObject<HTMLAudioElement | null>;
  wsRef: MutableRefObject<ReturnType<typeof WaveSurfer.create> | null>;

  setExpanded: (v: boolean) => void;
  refreshRecords: () => Promise<TrackRecord[]>;
  refreshPlaylists: () => Promise<PlaylistRecord[]>;
  /** Ручная/авто синхронизация playlist.json. Бросает при ошибке сети — для notice в UI. */
  syncCatalogNow: () => Promise<{ tracks: number; playlists: number }>;
  resolvePlayable: (id: string) => PlayableTrack | undefined;
  playTrack: (track: PlayableTrack, queueIds?: string[], queueName?: string) => Promise<void>;
  playQueueAt: (index: number) => Promise<void>;
  togglePlay: () => void;
  playNext: (auto?: boolean) => void;
  playPrev: () => void;
  seekTo: (time: number) => void;
  setVolume: (v: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  removeTrack: (playableId: string) => Promise<void>;
  toggleLike: (playableId: string) => void;
  isLiked: (playableId: string) => boolean;
  /** Скачать один трек каталога. null = успех, строка = сообщение об ошибке. */
  downloadTrackByCatalogId: (catalogId: string) => Promise<string | null>;
  /** Скачать недостающие треки плейлиста строго по одному (щадит память iOS). */
  downloadPlaylistOffline: (syncedPlaylistId: string) => Promise<void>;
  cancelDownload: () => void;

  // События от WaveSurfer
  onWsPlay: () => void;
  onWsPause: () => void;
  onWsTime: (t: number) => void;
  onWsFinish: () => void;
  onWsReady: (duration: number) => void;
  onWsError: () => void;
  getCurrentUrl: () => string | null;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer должен использоваться внутри PlayerProvider');
  return ctx;
}

const LIKES_KEY = 'likes';
const HISTORY_KEY = 'playHistory';
const SYNC_INTERVAL_MS = 5 * 60 * 1000;

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (!audioRef.current && typeof Audio !== 'undefined') {
    audioRef.current = new Audio();
    audioRef.current.preload = 'auto';
  }
  const wsRef = useRef<ReturnType<typeof WaveSurfer.create> | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  if (!preloadAudioRef.current && typeof Audio !== 'undefined') {
    preloadAudioRef.current = new Audio();
    preloadAudioRef.current.preload = 'auto';
  }

  const [records, setRecords] = useState<TrackRecord[]>([]);
  const [catalogTracks, setCatalogTracks] = useState<CatalogTrack[]>([]);
  const [syncedPlaylists, setSyncedPlaylists] = useState<SyncedPlaylist[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistRecord[]>([]);
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [currentTrack, setCurrentTrack] = useState<PlayableTrack | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [queueName, setQueueName] = useState<string>('Все треки');
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolumeState] = useState(0.9);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [expanded, setExpanded] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [playHistory, setPlayHistory] = useState<string[]>([]);
  const [downloadState, setDownloadState] = useState<DownloadState | null>(null);

  // Зеркала в ref — колбэки Media Session / WaveSurfer / таймеров без stale-замыканий
  const recordsRef = useRef<TrackRecord[]>([]);
  const catalogRef = useRef<CatalogTrack[]>([]);
  const playablesRef = useRef<PlayableTrack[]>([]);
  const queueRef = useRef<string[]>([]);
  const indexRef = useRef(-1);
  const repeatRef = useRef<RepeatMode>('off');
  const shuffleRef = useRef(false);
  const currentRef = useRef<PlayableTrack | null>(null);
  const likesRef = useRef<string[]>([]);
  const historyRef = useRef<string[]>([]);
  const urlCacheRef = useRef<Map<string, string>>(new Map());
  const coverUrlCacheRef = useRef<Map<string, string>>(new Map());
  const currentUrlRef = useRef<string | null>(null);
  const wantPlayRef = useRef(false);
  const cancelDownloadRef = useRef(false);
  const downloadingRef = useRef(false);

  const playables = useMemo(() => buildPlayables(records, catalogTracks), [records, catalogTracks]);
  useEffect(() => { playablesRef.current = playables; }, [playables]);
  useEffect(() => { recordsRef.current = records; }, [records]);
  useEffect(() => { catalogRef.current = catalogTracks; }, [catalogTracks]);
  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { indexRef.current = currentIndex; }, [currentIndex]);
  useEffect(() => { repeatRef.current = repeat; }, [repeat]);
  useEffect(() => { shuffleRef.current = shuffle; }, [shuffle]);
  useEffect(() => { currentRef.current = currentTrack; }, [currentTrack]);
  useEffect(() => { likesRef.current = likedIds; }, [likedIds]);

  const resolvePlayable = useCallback((id: string) => playablesRef.current.find((p) => p.id === id), []);

  const getRecord = useCallback((playableId: string) => recordsRef.current.find((r) => r.id === playableId), []);

  /** URL для воспроизведения: Blob из IndexedDB, если скачан; иначе удалённая ссылка каталога (стрим). */
  const getPlayableAudioUrl = useCallback((p: PlayableTrack): string | null => {
    const rec = getRecord(p.id);
    if (rec) {
      const cache = urlCacheRef.current;
      let url = cache.get(p.id);
      if (!url) {
        url = URL.createObjectURL(rec.audio);
        cache.set(p.id, url);
      }
      return url;
    }
    return p.audioUrl;
  }, [getRecord]);

  const getPlayableCoverUrl = useCallback((p: PlayableTrack): string | null => {
    const rec = getRecord(p.id);
    if (rec?.cover) {
      const cache = coverUrlCacheRef.current;
      let url = cache.get(p.id);
      if (!url) {
        url = URL.createObjectURL(rec.cover);
        cache.set(p.id, url);
      }
      return url;
    }
    return p.coverUrl;
  }, [getRecord]);

  const revokePlayableUrls = useCallback((id: string) => {
    const a = urlCacheRef.current.get(id);
    if (a) { URL.revokeObjectURL(a); urlCacheRef.current.delete(id); }
    const c = coverUrlCacheRef.current.get(id);
    if (c) { URL.revokeObjectURL(c); coverUrlCacheRef.current.delete(id); }
  }, []);

  const recordHistory = useCallback((id: string) => {
    const next = [id, ...historyRef.current.filter((x) => x !== id)].slice(0, 100);
    historyRef.current = next;
    setPlayHistory(next);
    void setSetting(HISTORY_KEY, next).catch(() => {});
  }, []);

  // «Умная докачка»: заранее готовим objectURL/буфер следующего трека.
  const preloadById = useCallback((id: string | undefined) => {
    if (!id) return;
    const p = resolvePlayable(id);
    const pre = preloadAudioRef.current;
    if (!p || !pre) return;
    const url = getPlayableAudioUrl(p);
    if (!url || pre.dataset.url === url) return;
    pre.dataset.url = url;
    // Локальный Blob буферизуем полностью, удалённый — только метаданные (не качаем весь файл зря)
    pre.preload = url.startsWith('blob:') ? 'auto' : 'metadata';
    pre.src = url;
    pre.load();
  }, [getPlayableAudioUrl, resolvePlayable]);

  const loadTrack = useCallback(async (track: PlayableTrack, autoplay: boolean) => {
    const url = getPlayableAudioUrl(track);
    if (!url) return;
    wantPlayRef.current = autoplay;
    currentUrlRef.current = url;
    setCurrentTrack(track);
    currentRef.current = track;
    setCurrentTime(0);
    setDuration(track.duration || 0);
    if (autoplay) recordHistory(track.id);

    const ws = wsRef.current;
    const audio = audioRef.current;
    try {
      if (ws) {
        await ws.load(url);
        if (autoplay) await ws.play();
      } else if (audio) {
        audio.src = url;
        if (autoplay) await audio.play();
      }
    } catch {
      // CORS/автоплей: пробуем играть напрямую через <audio>
      if (audio && autoplay) {
        audio.src = url;
        void audio.play().catch(() => {});
      }
    }

    const q = queueRef.current;
    const idx = indexRef.current;
    if (idx >= 0 && q.length > 1) {
      preloadById(q[(idx + 1) % q.length]);
      preloadById(q[(idx + 2) % q.length]);
    }
  }, [getPlayableAudioUrl, preloadById, recordHistory]);

  const playQueueAt = useCallback(async (index: number) => {
    const q = queueRef.current;
    if (index < 0 || index >= q.length) return;
    const track = resolvePlayable(q[index]);
    if (!track) return;
    setCurrentIndex(index);
    indexRef.current = index;
    await loadTrack(track, true);
  }, [loadTrack, resolvePlayable]);

  const playTrack = useCallback(async (track: PlayableTrack, queueIds?: string[], name?: string) => {
    const ids = queueIds && queueIds.length ? queueIds : playablesRef.current.map((p) => p.id);
    queueRef.current = ids;
    setQueue(ids);
    setQueueName(name || 'Все треки');
    const idx = ids.indexOf(track.id);
    setCurrentIndex(idx >= 0 ? idx : 0);
    indexRef.current = idx >= 0 ? idx : 0;
    await loadTrack(track, true);
  }, [loadTrack]);

  const restartCurrent = useCallback(() => {
    const ws = wsRef.current;
    const audio = audioRef.current;
    if (ws) { ws.setTime(0); void ws.play().catch(() => {}); }
    else if (audio) { audio.currentTime = 0; void audio.play().catch(() => {}); }
  }, []);

  const playNext = useCallback((auto = false) => {
    const q = queueRef.current;
    if (!q.length) return;
    if (auto && repeatRef.current === 'one') { restartCurrent(); return; }
    let nextIdx: number;
    if (shuffleRef.current && q.length > 1) {
      do { nextIdx = Math.floor(Math.random() * q.length); } while (nextIdx === indexRef.current);
    } else {
      nextIdx = indexRef.current + 1;
      if (nextIdx >= q.length) {
        if (repeatRef.current === 'all' || !auto) nextIdx = 0;
        else return;
      }
    }
    void playQueueAt(nextIdx);
  }, [playQueueAt, restartCurrent]);

  const playPrev = useCallback(() => {
    const audio = audioRef.current;
    const ws = wsRef.current;
    const t = ws ? ws.getCurrentTime() : (audio?.currentTime ?? 0);
    if (t > 3) { restartCurrent(); return; }
    const q = queueRef.current;
    if (!q.length) return;
    let prevIdx = indexRef.current - 1;
    if (prevIdx < 0) prevIdx = repeatRef.current === 'all' ? q.length - 1 : 0;
    void playQueueAt(prevIdx);
  }, [playQueueAt, restartCurrent]);

  const togglePlay = useCallback(() => {
    const ws = wsRef.current;
    const audio = audioRef.current;
    if (ws && currentUrlRef.current) {
      void ws.playPause().catch(() => {});
    } else if (audio && audio.src) {
      if (audio.paused) void audio.play().catch(() => {});
      else audio.pause();
    }
  }, []);

  const seekTo = useCallback((time: number) => {
    const ws = wsRef.current;
    if (ws) ws.setTime(time);
    else if (audioRef.current) audioRef.current.currentTime = time;
    setCurrentTime(Math.max(0, time));
  }, []);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    setVolumeState(clamped);
    if (audioRef.current) audioRef.current.volume = clamped;
  }, []);

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
  }, []);

  // ---------- Лайки ----------
  const toggleLike = useCallback((playableId: string) => {
    const has = likesRef.current.includes(playableId);
    const next = has ? likesRef.current.filter((x) => x !== playableId) : [playableId, ...likesRef.current];
    likesRef.current = next;
    setLikedIds(next);
    void setSetting(LIKES_KEY, next).catch(() => {});
  }, []);

  const isLiked = useCallback((playableId: string) => likesRef.current.includes(playableId), []);

  // ---------- Загрузка данных ----------
  const refreshRecords = useCallback(async () => {
    const all = await getAllTracks();
    recordsRef.current = all;
    setRecords(all);
    return all;
  }, []);

  const refreshPlaylists = useCallback(async () => {
    const all = await getAllPlaylists();
    setPlaylists(all);
    return all;
  }, []);

  const applyCatalog = useCallback((tracks: CatalogTrack[], pls: SyncedPlaylist[]) => {
    catalogRef.current = tracks;
    setCatalogTracks(tracks);
    setSyncedPlaylists(pls);
  }, []);

  const syncCatalogNow = useCallback(async () => {
    const res = await syncCatalogFromServer();
    applyCatalog(res.tracks, res.playlists);
    setLastSyncAt(res.syncedAt);
    return { tracks: res.tracks.length, playlists: res.playlists.length };
  }, [applyCatalog]);

  const removeTrack = useCallback(async (playableId: string) => {
    revokePlayableUrls(playableId);
    await dbDeleteTrack(playableId);
    if (likesRef.current.includes(playableId)) {
      const next = likesRef.current.filter((x) => x !== playableId);
      likesRef.current = next;
      setLikedIds(next);
      void setSetting(LIKES_KEY, next).catch(() => {});
    }
    await refreshRecords();
    await refreshPlaylists();
    if (currentRef.current?.id === playableId) {
      const ws = wsRef.current;
      if (ws) { try { ws.empty(); } catch { /* noop */ } }
      const audio = audioRef.current;
      if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
      currentUrlRef.current = null;
      setCurrentTrack(null);
      currentRef.current = null;
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
    }
  }, [refreshPlaylists, refreshRecords, revokePlayableUrls]);

  // ---------- Скачивание каталога (строго по одному треку) ----------
  const patchRecord = useCallback((record: TrackRecord) => {
    const next = [record, ...recordsRef.current.filter((r) => r.id !== record.id)];
    recordsRef.current = next;
    setRecords(next);
  }, []);

  const downloadTrackByCatalogId = useCallback(async (catalogId: string): Promise<string | null> => {
    if (downloadingRef.current) return 'Скачивание уже идёт';
    const ct = catalogRef.current.find((t) => t.id === catalogId);
    if (!ct) return 'Трек не найден в каталоге';
    downloadingRef.current = true;
    const pid = catalogPlayableId(catalogId);
    setDownloadState({ kind: 'single', trackId: pid, currentTitle: ct.title, done: 0, total: 1, failed: [] });
    try {
      const record = await downloadCatalogTrack(ct);
      patchRecord(record);
      return null;
    } catch (err) {
      console.warn('[Player] download failed', catalogId, err);
      return err instanceof Error ? err.message : 'ошибка скачивания (нужен интернет)';
    } finally {
      downloadingRef.current = false;
      setDownloadState(null);
    }
  }, [patchRecord]);

  const downloadPlaylistOffline = useCallback(async (syncedPlaylistId: string) => {
    if (downloadingRef.current) return;
    const downloadedIds = new Set(recordsRef.current.map((r) => r.id));
    const missing = catalogRef.current.filter(
      (t) => t.playlistIds.includes(syncedPlaylistId) && !downloadedIds.has(catalogPlayableId(t.id))
    );
    if (!missing.length) return;

    downloadingRef.current = true;
    cancelDownloadRef.current = false;
    const failed: string[] = [];
    let done = 0;
    setDownloadState({
      kind: 'playlist', playlistId: syncedPlaylistId, done: 0, total: missing.length, failed,
    });

    // Последовательно: один трек за раз — память iOS не перегружаем
    for (const ct of missing) {
      if (cancelDownloadRef.current) break;
      setDownloadState((s) => (s ? { ...s, trackId: catalogPlayableId(ct.id), currentTitle: ct.title, done, failed } : s));
      try {
        const record = await downloadCatalogTrack(ct);
        patchRecord(record);
        done += 1;
      } catch (err) {
        console.warn('[Player] playlist download failed', ct.id, err);
        failed.push(ct.id);
      }
    }

    downloadingRef.current = false;
    setDownloadState(null);
    await refreshRecords().catch(() => {});
  }, [patchRecord, refreshRecords]);

  const cancelDownload = useCallback(() => { cancelDownloadRef.current = true; }, []);

  // --- События от WaveSurfer ---
  const onWsPlay = useCallback(() => setIsPlaying(true), []);
  const onWsPause = useCallback(() => setIsPlaying(false), []);
  const onWsTime = useCallback((t: number) => setCurrentTime(t), []);
  const onWsReady = useCallback((d: number) => { if (d > 0) setDuration(d); }, []);
  const onWsFinish = useCallback(() => { playNext(true); }, [playNext]);
  const onWsError = useCallback(() => {
    // Волна не построилась (например, нет CORS для удалённого файла) — играем напрямую через <audio>
    const cur = currentRef.current;
    const audio = audioRef.current;
    if (!cur || !audio) return;
    const url = getPlayableAudioUrl(cur);
    if (!url) return;
    audio.src = url;
    if (wantPlayRef.current) void audio.play().catch(() => {});
  }, [getPlayableAudioUrl]);
  const getCurrentUrl = useCallback(() => currentUrlRef.current, []);

  // --- Инициализация ---
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const tryAutoSync = async () => {
      if (!navigator.onLine) return;
      try { await syncCatalogNow(); } catch { /* офлайн/нет файла — работаем по кэшу IDB */ }
    };

    (async () => {
      await seedTestTracksIfEmpty();
      await refreshRecords();
      const stored = await getStoredCatalog().catch(() => ({ tracks: [] as CatalogTrack[], playlists: [] as SyncedPlaylist[] }));
      if (cancelled) return;
      applyCatalog(stored.tracks, stored.playlists);
      await refreshPlaylists();

      const [likes, history, lastSync] = await Promise.all([
        getSetting<string[]>(LIKES_KEY).catch(() => undefined),
        getSetting<string[]>(HISTORY_KEY).catch(() => undefined),
        getSetting<number>(LAST_SYNC_KEY).catch(() => undefined),
      ]);
      if (cancelled) return;
      if (Array.isArray(likes)) { likesRef.current = likes; setLikedIds(likes); }
      if (Array.isArray(history)) { historyRef.current = history; setPlayHistory(history); }
      if (typeof lastSync === 'number') setLastSyncAt(lastSync);

      // Этап 3: автообновление каталога при старте и далее каждые 5 минут (только когда вкладка видна и сеть есть)
      await tryAutoSync();
      if (!cancelled) {
        timer = window.setInterval(() => {
          if (navigator.onLine && !document.hidden) void tryAutoSync();
        }, SYNC_INTERVAL_MS);
      }

      if (cancelled) return;
      const pls = buildPlayables(recordsRef.current, catalogRef.current);
      playablesRef.current = pls;
      if (pls.length) {
        const ids = pls.map((p) => p.id);
        queueRef.current = ids;
        setQueue(ids);
        setQueueName('Все треки');
        setCurrentIndex(0);
        indexRef.current = 0;
        const first = pls.find((p) => p.source === 'local') ?? pls[0];
        await loadTrack(first, false);
      }
    })();

    return () => { cancelled = true; if (timer) window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  // --- Media Session API ---
  useEffect(() => {
    if (!currentTrack) return;
    updateMediaSession(
      {
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || queueName,
        artworkUrl: getPlayableCoverUrl(currentTrack),
      },
      {
        onPlay: () => togglePlay(),
        onPause: () => togglePlay(),
        onNext: () => playNext(false),
        onPrev: () => playPrev(),
        onSeekTo: (t) => seekTo(t),
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id, queueName]);

  useEffect(() => {
    setPlaybackState(isPlaying ? 'playing' : 'paused');
  }, [isPlaying]);

  const lastPosRef = useRef(-1);
  useEffect(() => {
    const pos = Math.floor(currentTime);
    if (pos !== lastPosRef.current) {
      lastPosRef.current = pos;
      updatePositionState(duration, currentTime);
    }
  }, [currentTime, duration]);

  const value = useMemo<PlayerContextValue>(
    () => ({
      records,
      catalogTracks,
      syncedPlaylists,
      playables,
      playlists,
      likedIds,
      currentTrack,
      queue,
      queueName,
      currentIndex,
      isPlaying,
      duration,
      currentTime,
      volume,
      shuffle,
      repeat,
      expanded,
      lastSyncAt,
      downloadState,
      playHistory,
      audioRef,
      wsRef,
      setExpanded,
      refreshRecords,
      refreshPlaylists,
      syncCatalogNow,
      resolvePlayable,
      playTrack,
      playQueueAt,
      togglePlay,
      playNext,
      playPrev,
      seekTo,
      setVolume,
      toggleShuffle,
      cycleRepeat,
      removeTrack,
      toggleLike,
      isLiked,
      downloadTrackByCatalogId,
      downloadPlaylistOffline,
      cancelDownload,
      onWsPlay,
      onWsPause,
      onWsTime,
      onWsFinish,
      onWsReady,
      onWsError,
      getCurrentUrl,
    }),
    [
      records, catalogTracks, syncedPlaylists, playables, playlists, likedIds, currentTrack,
      queue, queueName, currentIndex, isPlaying, duration, currentTime, volume, shuffle,
      repeat, expanded, lastSyncAt, downloadState, playHistory,
      setExpanded, refreshRecords, refreshPlaylists, syncCatalogNow, resolvePlayable,
      playTrack, playQueueAt, togglePlay, playNext, playPrev, seekTo, setVolume,
      toggleShuffle, cycleRepeat, removeTrack, toggleLike, isLiked,
      downloadTrackByCatalogId, downloadPlaylistOffline, cancelDownload,
      onWsPlay, onWsPause, onWsTime, onWsFinish, onWsReady, onWsError, getCurrentUrl,
    ]
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
