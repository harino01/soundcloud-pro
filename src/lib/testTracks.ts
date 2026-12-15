// Тестовые треки: синтезируем короткий WAV прямо в браузере (без файлов и сети),
// чтобы сразу можно было проверить плеер, волну и офлайн-хранилище.

import type { TrackRecord } from '../types';
import { saveTrack, getAllTracks } from '../db';
import { uid } from './utils';

const SAMPLE_RATE = 22050;

/** Собирает WAV (16-bit PCM, моно) из массива частот нот. Каждая нота — sine с огибающей. */
function synthWav(freqs: number[], noteDurSec: number): Blob {
  const totalSamples = Math.floor(freqs.length * noteDurSec * SAMPLE_RATE);
  const pcm = new Int16Array(totalSamples);
  freqs.forEach((freq, idx) => {
    const start = Math.floor(idx * noteDurSec * SAMPLE_RATE);
    const len = Math.floor(noteDurSec * SAMPLE_RATE);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, i / (SAMPLE_RATE * 0.02)) * Math.exp(-t * 2.2);
      const sample = Math.sin(2 * Math.PI * freq * t) * 0.55 * env;
      const pos = start + i;
      if (pos < totalSamples) pcm[pos] = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)));
    }
  });

  const buffer = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.byteLength, true);
  new Int16Array(buffer, 44).set(pcm);
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Генерирует обложку на canvas: тёмный градиент + оранжевые бары волны (как в SoundCloud). */
function makeCoverBlob(seedBars: number[], hueShift = 0): Promise<Blob | null> {
  return new Promise((resolve) => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return resolve(null);

    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#2a1503');
    grad.addColorStop(0.5, '#141414');
    grad.addColorStop(1, '#0a0a0a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const barW = 10;
    const gap = 8;
    const n = seedBars.length;
    const totalW = n * barW + (n - 1) * gap;
    let x = (size - totalW) / 2;
    const cy = size / 2;
    seedBars.forEach((h, i) => {
      const bh = Math.max(12, h * size * 0.42);
      const hue = 18 + hueShift + i * 0.6;
      ctx.fillStyle = `hsl(${hue}, 100%, ${46 + (i % 5) * 3}%)`;
      ctx.beginPath();
      ctx.roundRect(x, cy - bh / 2, barW, bh, barW / 2);
      ctx.fill();
      x += barW + gap;
    });

    canvas.toBlob((b) => resolve(b), 'image/png');
  });
}

interface TestTrackSpec {
  title: string;
  artist: string;
  album: string;
  freqs: number[];
  noteDur: number;
  bars: number[];
}

const TEST_TRACKS: TestTrackSpec[] = [
  {
    title: 'Neon Pulse (Demo)',
    artist: 'Wave Lab',
    album: 'Тестовые треки',
    freqs: [261.6, 329.6, 392, 523.3, 392, 329.6, 440, 587.3, 523.3, 392],
    noteDur: 0.8,
    bars: [0.3, 0.5, 0.8, 1, 0.7, 0.45, 0.6, 0.9, 0.5, 0.35, 0.65, 0.85, 0.55, 0.4, 0.3],
  },
  {
    title: 'Sunset Groove (Demo)',
    artist: 'Wave Lab',
    album: 'Тестовые треки',
    freqs: [220, 220, 261.6, 329.6, 392, 440, 392, 329.6, 261.6, 220, 196, 220],
    noteDur: 0.65,
    bars: [0.5, 0.4, 0.7, 0.55, 0.95, 0.8, 0.6, 0.75, 0.45, 0.65, 0.9, 0.7, 0.5, 0.35, 0.25],
  },
  {
    title: 'Midnight Arp (Demo)',
    artist: 'Wave Lab',
    album: 'Тестовые треки',
    freqs: [466.2, 622.3, 932.3, 1244.5, 932.3, 622.3, 466.2, 698.5, 1046.5, 1396.9, 1046.5, 698.5],
    noteDur: 0.5,
    bars: [0.25, 0.6, 0.45, 0.9, 0.65, 0.35, 0.8, 0.55, 1, 0.7, 0.5, 0.85, 0.4, 0.3, 0.2],
  },
];

/** Создаёт и сохраняет тестовые треки в IndexedDB. Возвращает созданные записи. */
export async function seedTestTracks(): Promise<TrackRecord[]> {
  const created: TrackRecord[] = [];
  for (const spec of TEST_TRACKS) {
    const audio = synthWav(spec.freqs, spec.noteDur);
    const cover = await makeCoverBlob(spec.bars);
    const track: TrackRecord = {
      id: uid(),
      title: spec.title,
      artist: spec.artist,
      album: spec.album,
      audio,
      audioType: 'audio/wav',
      cover,
      coverType: cover ? 'image/png' : undefined,
      duration: spec.freqs.length * spec.noteDur,
      size: audio.size,
      createdAt: Date.now() + created.length,
    };
    await saveTrack(track);
    created.push(track);
  }
  return created;
}

let seedingPromise: Promise<void> | null = null;

/** Автопосев при первом запуске: если треков нет — добавляем демо-треки.
 *  Синглтон-промис защищает от дублей при двойном монтировании в StrictMode (dev). */
export function seedTestTracksIfEmpty(): Promise<void> {
  if (!seedingPromise) {
    seedingPromise = (async () => {
      try {
        const existing = await getAllTracks();
        if (existing.length === 0) {
          await seedTestTracks();
        }
      } catch {
        /* хранилище недоступно — игнорируем */
      }
    })();
  }
  return seedingPromise;
}
