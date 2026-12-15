import { useEffect, useState } from 'react';
import type { TrackRecord } from '../types';
import { saveTrack } from '../db';
import { usePlayer } from '../player/PlayerContext';
import { useObjectUrl } from '../lib/useObjectUrl';
import { uid, parseFileName, probeDuration, formatBytes, formatTime } from '../lib/utils';

interface Props {
  onSaved: (track: TrackRecord) => void;
}

export default function UploadView({ onSaved }: Props) {
  const { refreshRecords } = usePlayer();
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [duration, setDuration] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const coverUrl = useObjectUrl(coverFile);

  useEffect(() => {
    if (!audioFile) return;
    let alive = true;
    const parsed = parseFileName(audioFile.name);
    setTitle((prev) => prev || parsed.title);
    setArtist((prev) => prev || parsed.artist);
    probeDuration(audioFile).then((d) => { if (alive) setDuration(d); });
    return () => { alive = false; };
  }, [audioFile]);

  const handleAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    setAudioFile(f);
    setError('');
    if (f) {
      const parsed = parseFileName(f.name);
      setTitle(parsed.title);
      setArtist(parsed.artist);
    }
  };

  const handleCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCoverFile(e.target.files?.[0] ?? null);
  };

  const handleSave = async () => {
    if (!audioFile) {
      setError('Сначала выберите аудиофайл (MP3 / M4A / WAV…).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const track: TrackRecord = {
        id: uid(),
        title: title.trim() || parseFileName(audioFile.name).title,
        artist: artist.trim() || 'Неизвестный исполнитель',
        album: album.trim() || undefined,
        audio: audioFile,
        audioType: audioFile.type || 'audio/mpeg',
        cover: coverFile,
        coverType: coverFile?.type,
        duration: duration || 0,
        size: audioFile.size,
        createdAt: Date.now(),
      };
      await saveTrack(track);
      await refreshRecords();
      onSaved(track);
    } catch (err) {
      console.error(err);
      setError('Не удалось сохранить файл в IndexedDB. Возможно, недостаточно места.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="view">
      <div className="view-head">
        <h1>Загрузить трек</h1>
        <span className="view-count">Файл сохранится в браузере (IndexedDB)</span>
      </div>

      <div className="upload-card">
        <div className="upload-row">
          <label className="file-drop big" htmlFor="audio-input">
            <span className="file-drop-icon" aria-hidden>♪</span>
            <span>{audioFile ? audioFile.name : 'Выбрать аудиофайл'}</span>
            <small>{audioFile ? `${formatBytes(audioFile.size)}${duration ? ` · ${formatTime(duration)}` : ''}` : 'MP3, M4A, WAV, OGG…'}</small>
          </label>
          <input id="audio-input" type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" hidden onChange={handleAudio} />
        </div>

        <div className="upload-row cover-row">
          <label className="file-drop small" htmlFor="cover-input">
            {coverUrl ? <img src={coverUrl} alt="Обложка" className="cover-preview" /> : <span className="cover-placeholder-u">＋</span>}
            <span>{coverFile ? coverFile.name : 'Обложка (необязательно)'}</span>
          </label>
          <input id="cover-input" type="file" accept="image/*" hidden onChange={handleCover} />
        </div>

        <div className="form-grid">
          <label>
            Название
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Название трека" />
          </label>
          <label>
            Исполнитель
            <input type="text" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Исполнитель" />
          </label>
          <label>
            Альбом (необязательно)
            <input type="text" value={album} onChange={(e) => setAlbum(e.target.value)} placeholder="Альбом" />
          </label>
        </div>

        {error && <div className="form-error">{error}</div>}

        <div className="upload-actions">
          <button type="button" className="btn-primary" onClick={handleSave} disabled={busy || !audioFile}>
            {busy ? 'Сохранение…' : 'Сохранить в библиотеку'}
          </button>
          {(audioFile || coverFile) && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => { setAudioFile(null); setCoverFile(null); setTitle(''); setArtist(''); setAlbum(''); setDuration(0); }}
            >
              Сбросить
            </button>
          )}
        </div>
        <p className="hint">После сохранения трек сразу доступен для прослушивания — в том числе без интернета и после перезапуска приложения.</p>
      </div>
    </section>
  );
}
