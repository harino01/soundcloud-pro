import { useMemo, useState } from 'react';
import { usePlayer } from '../player/PlayerContext';
import TrackList from './TrackList';
import { computeRecommendations } from '../lib/recommendations';

/** Вкладка «Рекомендации»: подбор по тегам лайков и истории прослушивания (Этап 3). */
export default function RecommendationsView() {
  const player = usePlayer();
  const { playables, likedIds, playHistory } = player;
  const [seed, setSeed] = useState(0);
  const [notice, setNotice] = useState('');

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3000);
  };

  const likedSet = useMemo(() => new Set(likedIds), [likedIds]);
  const recommendations = useMemo(
    () => computeRecommendations(playables, likedSet, playHistory, seed),
    [playables, likedSet, playHistory, seed]
  );

  const hasLikes = likedIds.length > 0;

  return (
    <section className="view">
      <div className="view-head">
        <h1>Рекомендации</h1>
        <span className="view-count">
          {hasLikes
            ? `подбор по тегам из ${likedIds.length} лайкнутых треков`
            : 'подбор по каталогу: лайкните треки — подбор станет персональным'}
        </span>
      </div>

      <div className="toolbar">
        <button type="button" className="btn-ghost" onClick={() => setSeed((s) => s + 1)}>
          ↻ Другой подбор
        </button>
      </div>

      {notice && <div className="notice" role="status">{notice}</div>}

      {playables.length === 0 ? (
        <div className="empty-state small">
          <h2>Пока не из чего подбирать</h2>
          <p>Загрузите треки или синхронизируйте каталог — и вернитесь сюда за подборкой.</p>
        </div>
      ) : recommendations.length === 0 ? (
        <div className="empty-state small">
          <p>Все треки уже в лайках. Снимите лайк с пары треков — появятся новые рекомендации.</p>
        </div>
      ) : (
        <TrackList items={recommendations} queueName="Рекомендации" onNotice={showNotice} />
      )}
    </section>
  );
}
