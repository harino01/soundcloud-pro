import { useMemo, useState } from 'react';
import { usePlayer } from '../player/PlayerContext';
import TrackList from './TrackList';

/** Вкладка «Лайки»: все отмеченные сердечком треки (локальные и из каталога). */
export default function LikesView() {
  const player = usePlayer();
  const { playables, likedIds } = player;
  const [notice, setNotice] = useState('');

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3000);
  };

  const liked = useMemo(() => {
    const set = new Set(likedIds);
    return playables.filter((p) => set.has(p.id));
  }, [playables, likedIds]);

  return (
    <section className="view">
      <div className="view-head">
        <h1>Лайки</h1>
        <span className="view-count">{liked.length} треков</span>
      </div>

      {notice && <div className="notice" role="status">{notice}</div>}

      {liked.length === 0 ? (
        <div className="empty-state small">
          <h2>Лайков пока нет</h2>
          <p>Нажимайте ♡ на карточках треков — здесь соберётся ваша подборка, а вкладка «Рекомендации» начнёт подбирать похожее по тегам.</p>
        </div>
      ) : (
        <TrackList items={liked} queueName="Лайки" onNotice={showNotice} />
      )}
    </section>
  );
}
