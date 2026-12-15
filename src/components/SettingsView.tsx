import { useEffect, useState } from 'react';
import { usePlayer } from '../player/PlayerContext';
import { hasPassword, verifyPassword, setPassword, removePassword, lockNow } from '../lib/password';
import { isPinMode, clearPinUnlocked } from '../lib/pin';
import { estimateStorage, formatBytes } from '../lib/utils';
import { getAllTracks, getAllPlaylists, deleteTrack, deletePlaylist } from '../db';

interface Props {
  onRequireLock: () => void;
}

export default function SettingsView({ onRequireLock }: Props) {
  const { records, catalogTracks, syncedPlaylists, playlists, refreshRecords, refreshPlaylists } = usePlayer();
  const pinMode = isPinMode();

  const [pwExists, setPwExists] = useState<boolean | null>(null);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);

  useEffect(() => {
    let alive = true;
    hasPassword().then((v) => { if (alive) setPwExists(v); });
    estimateStorage().then((s) => { if (alive) setStorage(s); });
    return () => { alive = false; };
  }, []);

  const totalSize = records.reduce((sum, t) => sum + t.size, 0);
  const downloadedCatalog = records.filter((r) => r.origin === 'catalog').length;

  const clearForms = () => { setCurrentPw(''); setNewPw(''); setConfirmPw(''); };

  const handleSetOrChange = async () => {
    setError(''); setMsg('');
    if (newPw.length < 4) { setError('Пароль должен быть не короче 4 символов.'); return; }
    if (newPw !== confirmPw) { setError('Новый пароль и подтверждение не совпадают.'); return; }
    setBusy(true);
    try {
      if (pwExists) {
        const ok = await verifyPassword(currentPw);
        if (!ok) { setError('Текущий пароль введён неверно.'); return; }
      }
      await setPassword(newPw);
      setPwExists(true);
      clearForms();
      setMsg(pwExists ? 'Пароль изменён.' : 'Пароль установлен. Теперь приложение будет блокироваться при запуске.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setError(''); setMsg('');
    if (!window.confirm('Снять парольную защиту? Приложение перестанет блокироваться при запуске.')) return;
    setBusy(true);
    try {
      const ok = await verifyPassword(currentPw);
      if (!ok) { setError('Текущий пароль введён неверно.'); return; }
      await removePassword();
      setPwExists(false);
      clearForms();
      setMsg('Пароль снят.');
    } finally {
      setBusy(false);
    }
  };

  const handleLockNow = () => {
    if (pinMode) clearPinUnlocked();
    else lockNow();
    onRequireLock();
  };

  const handleClearTracks = async () => {
    if (!window.confirm(`Удалить ВСЕ аудиофайлы (${records.length} шт.) из локального хранилища? Действие нельзя отменить. Треки каталога останутся доступны по стриму.`)) return;
    for (const t of await getAllTracks()) await deleteTrack(t.id);
    await refreshRecords();
    setMsg('Все аудиофайлы удалены.');
  };

  const handleClearPlaylists = async () => {
    if (!window.confirm('Удалить все плейлисты? Сами треки останутся.')) return;
    for (const p of await getAllPlaylists()) await deletePlaylist(p.id);
    await refreshPlaylists();
    setMsg('Все плейлисты удалены.');
  };

  return (
    <section className="view">
      <div className="view-head">
        <h1>Настройки</h1>
      </div>

      {msg && <div className="notice" role="status">{msg}</div>}
      {error && <div className="form-error block">{error}</div>}

      {pinMode ? (
        <div className="settings-card">
          <h2>PIN-код (VITE_APP_PIN)</h2>
          <p className="hint">
            Защита активна: при первом входе приложение просит 4-значный PIN (значение задаётся хешем
            в переменной окружения <code>VITE_APP_PIN</code> при сборке). После успешного ввода флаг
            авторизации сохраняется в <code>localStorage</code> — до кнопки ниже приложение будет открываться сразу.
          </p>
          <div className="settings-actions">
            <button type="button" className="btn-ghost" onClick={handleLockNow}>
              Заблокировать сейчас
            </button>
          </div>
          <p className="hint">Чтобы сменить PIN — задайте новый хеш в <code>.env</code> и пересоберите приложение (см. README).</p>
        </div>
      ) : (
        <div className="settings-card">
          <h2>Защита паролем</h2>
          <p className="hint">
            {pwExists === null
              ? 'Проверка…'
              : pwExists
                ? 'Пароль задан: при каждом запуске приложения библиотека будет заблокирована до ввода пароля. Хранится только SHA-256 хеш.'
                : 'Пароль не задан: приложение открывается сразу. Установите пароль, чтобы блокировать доступ к библиотеке.'}
          </p>

          {pwExists && (
            <label>
              Текущий пароль
              <input type="password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} autoComplete="current-password" placeholder="Текущий пароль" />
            </label>
          )}
          <label>
            {pwExists ? 'Новый пароль' : 'Пароль'}
            <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" placeholder="Минимум 4 символа" />
          </label>
          <label>
            Подтверждение пароля
            <input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" placeholder="Повторите пароль" />
          </label>

          <div className="settings-actions">
            <button type="button" className="btn-primary" onClick={handleSetOrChange} disabled={busy}>
              {pwExists ? 'Сменить пароль' : 'Установить пароль'}
            </button>
            {pwExists && (
              <button type="button" className="btn-ghost" onClick={handleRemove} disabled={busy || !currentPw}>
                Снять пароль
              </button>
            )}
            {pwExists && (
              <button type="button" className="btn-ghost" onClick={handleLockNow}>
                Заблокировать сейчас
              </button>
            )}
          </div>
        </div>
      )}

      <div className="settings-card">
        <h2>Хранилище</h2>
        <dl className="stats">
          <div><dt>Файлов в хранилище</dt><dd>{records.length}</dd></div>
          <div><dt>Из них из каталога</dt><dd>{downloadedCatalog}</dd></div>
          <div><dt>Треков в каталоге</dt><dd>{catalogTracks.length}</dd></div>
          <div><dt>Локальных плейлистов</dt><dd>{playlists.length}</dd></div>
          <div><dt>Синхронизированных</dt><dd>{syncedPlaylists.length}</dd></div>
          <div><dt>Размер аудиофайлов</dt><dd>{formatBytes(totalSize)}</dd></div>
          <div><dt>Занято хранилища (оценка)</dt><dd>{storage ? formatBytes(storage.usage) : '—'}</dd></div>
          {storage && storage.quota > 0 && (
            <div><dt>Доступно (оценка)</dt><dd>{formatBytes(storage.quota)}</dd></div>
          )}
        </dl>
        <p className="hint">Все файлы лежат в IndexedDB вашего браузера — без сервера и без интернета. Не очищайте данные сайта, иначе библиотека сотрётся.</p>
      </div>

      <div className="settings-card danger-zone">
        <h2>Опасная зона</h2>
        <div className="settings-actions">
          <button type="button" className="btn-ghost danger-text" onClick={handleClearTracks} disabled={!records.length}>
            Удалить все аудиофайлы
          </button>
          <button type="button" className="btn-ghost danger-text" onClick={handleClearPlaylists} disabled={!playlists.length}>
            Удалить все плейлисты
          </button>
        </div>
      </div>
    </section>
  );
}
