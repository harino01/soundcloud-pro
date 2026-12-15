// Подбор треков («Рекомендации»): скоринг по тегам лайкнутых треков и истории прослушивания.

import type { PlayableTrack } from '../types';

/** Детерминированный хэш строки для псевдо-перемешивания при холодном старте. */
function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * Рекомендации строятся из треков каталога (и локальных — с меньшим приоритетом):
 * - основной сигнал: совпадение тегов с лайкнутыми треками (частоты тегов лайков);
 * - вторичный: теги недавно прослушанных треков + бонус, если файл уже скачан (офлайн);
 * - лайкнутые исключаются; seed — «обновить подбор» (ротация при равных скорах).
 */
export function computeRecommendations(
  playables: PlayableTrack[],
  likedIds: Set<string>,
  historyIds: string[],
  seed = 0
): PlayableTrack[] {
  const byId = new Map(playables.map((p) => [p.id, p]));

  const likedTagFreq = new Map<string, number>();
  for (const id of likedIds) {
    const t = byId.get(id);
    if (!t) continue;
    for (const tag of t.tags) likedTagFreq.set(tag, (likedTagFreq.get(tag) ?? 0) + 1);
  }

  const historyTagFreq = new Map<string, number>();
  for (const id of historyIds.slice(0, 30)) {
    const t = byId.get(id);
    if (!t) continue;
    for (const tag of t.tags) historyTagFreq.set(tag, (historyTagFreq.get(tag) ?? 0) + 1);
  }

  const hasSignal = likedTagFreq.size > 0 || historyTagFreq.size > 0;

  const scored = playables
    .filter((p) => !likedIds.has(p.id))
    .map((p) => {
      let score = 0;
      for (const tag of p.tags) {
        score += (likedTagFreq.get(tag) ?? 0) * 3;
        score += (historyTagFreq.get(tag) ?? 0) * 0.5;
      }
      if (p.source === 'catalog') score += 0.6; // каталог приоритетнее для открытий
      if (p.downloaded) score += 0.4; // офлайн-доступ — плюс
      if (!hasSignal) {
        // Холодный старт: псевдо-случайный порядок от seed, каталог сверху
        score += (hashStr(p.id) % 1000) / 1000 + seed * 0.001 + (p.source === 'catalog' ? 1 : 0);
      }
      return { p, score };
    })
    .sort((a, b) => b.score - a.score || a.p.title.localeCompare(b.p.title, 'ru'));

  return scored.map((s) => s.p);
}
