// Утилиты: время, id, размер файлов, длительность аудио из Blob.

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const pad2 = (n: number) => String(Math.floor(n)).padStart(2, '0');

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${pad2(m % 60)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Определяем длительность аудиофайла через временный <audio> (по метаданным). */
export function probeDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (v: number) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    audio.onloadedmetadata = () => done(audio.duration || 0);
    audio.onerror = () => done(0);
    // Страховка от зависания
    setTimeout(() => done(audio.duration || 0), 5000);
    audio.src = url;
  });
}

/** Достаём читаемое название трека из имени файла: "Artist - Title.mp3" -> {artist,title}. */
export function parseFileName(name: string): { title: string; artist: string } {
  const clean = name.replace(/\.[^.]+$/, '').trim();
  const m = clean.match(/^(.{1,60}?)\s*[-–—]\s*(.{1,80})$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { title: clean || 'Без названия', artist: 'Неизвестный исполнитель' };
}

export function formatDateTime(ts: number | null): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Оценка места, занятого приложением (если браузер поддерживает Storage API). */
export async function estimateStorage(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (!navigator.storage?.estimate) return null;
    const est = await navigator.storage.estimate();
    return { usage: est.usage ?? 0, quota: est.quota ?? 0 };
  } catch {
    return null;
  }
}
