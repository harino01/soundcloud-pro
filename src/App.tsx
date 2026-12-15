import { useEffect, useState } from 'react';
import { PlayerProvider, usePlayer } from './player/PlayerContext';
import PlayerBar from './components/PlayerBar';
import TracksView from './components/TracksView';
import RecommendationsView from './components/RecommendationsView';
import LikesView from './components/LikesView';
import PlaylistsView from './components/PlaylistsView';
import UploadView from './components/UploadView';
import SettingsView from './components/SettingsView';
import LockScreen from './components/LockScreen';
import { hasPassword, isUnlocked } from './lib/password';
import { isPinMode, isPinUnlocked } from './lib/pin';
import type { TrackRecord } from './types';

type View = 'tracks' | 'recommendations' | 'likes' | 'playlists' | 'upload' | 'settings';

const NAV: { id: View; label: string }[] = [
  { id: 'tracks', label: 'Все треки' },
  { id: 'recommendations', label: 'Рекомендации' },
  { id: 'likes', label: 'Лайки' },
  { id: 'playlists', label: 'Плейлисты' },
  { id: 'upload', label: 'Загрузить' },
  { id: 'settings', label: 'Настройки' },
];

function Shell() {
  const player = usePlayer();
  const [view, setView] = useState<View>('tracks');
  const [locked, setLocked] = useState(false);
  const [checking, setChecking] = useState(true);

  // При запуске: PIN-режим (VITE_APP_PIN) имеет приоритет — флаг авторизации в localStorage.
  // Без PIN — прежняя проверка пароля из IndexedDB (сессионная разблокировка).
  useEffect(() => {
    let alive = true;
    (async () => {
      if (isPinMode()) {
        if (alive) {
          setLocked(!isPinUnlocked());
          setChecking(false);
        }
        return;
      }
      const exists = await hasPassword();
      if (!alive) return;
      setLocked(exists && !isUnlocked());
      setChecking(false);
    })();
    return () => { alive = false; };
  }, []);

  const handleUploaded = (track: TrackRecord) => {
    setView('tracks');
    // Records в контексте уже обновлены, но playables пересчитываются эффектом —
    // пробуем найти трек несколько раз с небольшой паузой.
    void (async () => {
      for (let i = 0; i < 10; i++) {
        const p = player.resolvePlayable(track.id);
        if (p) {
          await player.playTrack(p);
          return;
        }
        await new Promise((r) => setTimeout(r, 120));
      }
    })();
  };

  if (checking) {
    return (
      <div className="boot-screen" aria-busy="true">
        <span className="boot-logo" aria-hidden>
          <span className="bars-icon"><i /><i /><i /><i /></span>
        </span>
        <p>Загрузка библиотеки…</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            <span className="bars-icon"><i /><i /><i /><i /></span>
          </span>
          <span className="brand-name">Music<span className="accent">PWA</span></span>
        </div>
        <nav className="main-nav" aria-label="Разделы">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn ${view === item.id ? 'active' : ''}`}
              onClick={() => setView(item.id)}
              aria-current={view === item.id ? 'page' : undefined}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="app-main">
        {view === 'tracks' && <TracksView onUpload={() => setView('upload')} />}
        {view === 'recommendations' && <RecommendationsView />}
        {view === 'likes' && <LikesView />}
        {view === 'playlists' && <PlaylistsView />}
        {view === 'upload' && <UploadView onSaved={handleUploaded} />}
        {view === 'settings' && <SettingsView onRequireLock={() => setLocked(true)} />}
      </main>

      <PlayerBar />

      {/* LockScreen — оверлей поверх приложения: плеер при этом не размонтируется и не останавливается */}
      {locked && <LockScreen onUnlock={() => setLocked(false)} />}
    </div>
  );
}

export default function App() {
  return (
    <PlayerProvider>
      <Shell />
    </PlayerProvider>
  );
}
