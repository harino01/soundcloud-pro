# Music PWA — музыкальный плеер в стиле SoundCloud

PWA-плеер на React + Vite + TypeScript: тёмная тема `#111111`, оранжевые акценты `#ff5500`,
интерактивная волна **WaveSurfer.js** (клик и драск — перемотка), нижняя панель плеера,
локальное хранилище **IndexedDB**, офлайн-доступ и Media Session API (экран блокировки iOS).

## PIN-код при входе

При первом входе приложение показывает экран блокировки с 4-значным PIN. Хеш PIN-кода задаётся
переменной окружения **`VITE_APP_PIN`** (SHA-256, hex) в файле `.env` и «печётся» в бандл при сборке:

```ini
# .env — по умолчанию демо-PIN "1234"
VITE_APP_PIN=03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4
```

Сгенерировать хеш для своего PIN:

```powershell
$s='1234'; $b=[Text.Encoding]::UTF8.GetBytes($s); ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)) -replace '-','').ToLower()
```
```bash
node -e "console.log(require('crypto').createHash('sha256').update('1234').digest('hex'))"
```

После успешного ввода флаг авторизации сохраняется в `localStorage` (`music-pwa-auth=1`) —
при следующих запусках PIN не спрашивается. Сброс: Настройки → «Заблокировать сейчас», либо очистка данных сайта.
Если `VITE_APP_PIN` не задан, работает прежняя парольная защита (Настройки → пароль, хеш в IndexedDB).

> Учтите: значение `VITE_APP_PIN` видно в собранном JS — это защита «от случайного входа», а не строгая криптография (4 цифры перебираются мгновенно). После изменения `.env` нужна пересборка: `npm run build`.

## Каталог: `public/playlist.json`

Приложение читает внешний каталог (синхронизация при старте и каждые 5 минут, если есть сеть; ручная кнопка «↻ Каталог»):

```json
{
  "playlists": [
    { "id": "sc-picks", "title": "SoundCloud Picks", "sourceUrl": "https://soundcloud.com/discover" }
  ],
  "tracks": [
    {
      "id": "t1", "title": "...", "artist": "...",
      "coverUrl": "https://…/cover.jpg", "audioUrl": "https://…/song.mp3",
      "duration": 200, "tags": ["chill"],
      "playlistIds": ["sc-picks"]
    }
  ]
}
```

- `tracks` — общий массив **без дублей**: принадлежность к плейлистам задана через `playlistIds` (один трек не хранится дважды, даже если входит в несколько плейлистов).
- `playlists[].sourceUrl` — исходная страница плейлиста (например, на SoundCloud), открывается по ссылке «Источник».
- Метаданные каталога кэшируются в IndexedDB; скачанные аудиофайлы лежат там же (записи `tracks` с id `cat:<trackId>`).

## Вкладки

- **Все треки** — локальные файлы + каталог. Для треков каталога виден статус «Скачано» / «Не скачано»; кнопка ⬇ скачивает один трек офлайн; не скачанные играются по стриму (нужен интернет).
- **Рекомендации** — подбор: совпадение тегов с лайкнутыми треками + теги недавней истории + бонус за скачанные. Кнопка «↻ Другой подбор» меняет выдачу при холодном старте.
- **Лайки** — треки с ♥ (хранятся в IndexedDB, переживают перезапуск).
- **Плейлисты** — две секции:
  - *Мои плейлисты* — локальные: создание/переименование/удаление, добавление любых треков (локальных и каталожных).
  - *Синхронизированные* — из `playlist.json`: счётчики «скачано X из Y», ссылка на источник, кнопка **«Скачать этот плейлист офлайн»** — недостающие файлы сохраняются в IndexedDB **строго по одному за раз** (память iOS не перегружается), с прогрессом и отменой.
- **Загрузить** — MP3/обложка с устройства → IndexedDB.
- **Настройки** — PIN/пароль, статистика хранилища, очистка.

**Автообновление (Этап 3):** при наличии сети каталог перезапрашивается на старте и каждые 5 минут
(только когда вкладка видна): новые треки/плейлисты подмешиваются, пропавшие из файла убираются из каталога
(уже скачанные файлы при этом не теряются). Время последнего обновления видно в шапке каталога и в карточках плейлистов.

## Автоматическое обновление каталога (GitHub Actions)

`scripts/sync.py` + `.github/workflows/sync.yml` обновляют `public/playlist.json` без вашего участия:

- **Расписание:** ежедневно в 06:00 UTC + ручной запуск (Actions → «Sync catalog» → Run workflow).
- **SoundCloud:** список публичных плейлистов берётся из секрета **`SC_PLAYLIST_URLS`** (ссылки через запятую или с новой строки). Через yt-dlp скрипт получает название плейлиста и метаданные треков (`id`, `title`, `artist`, `coverUrl`, `audioUrl`, `duration`, `tags`) и мёржит их в каталог без дублей: существующему треку дописывается только ID плейлиста в `playlistIds`, поля не затираются. ID треков — `sc-<soundcloudId>`, плейлистов — `scpl-<id>`, страница трека сохраняется в `sourceUrl`.
- **Рекомендации без API-ключей:** для каждого плейлиста берутся последние 2–3 трека, похожие треки ищутся напрямую на SoundCloud через yt-dlp (`scsearch3:<artist> <tag>`, `<artist> remix`) и добавляются в массив **`recommendations`** с пометкой `source: "soundcloud-search"` и `basedOn: {playlistId, playlistTitle, trackId, trackTitle, artist}` — без дублей, сам исходный трек и уже существующие в `tracks` отфильтровываются.
- **Устойчивость:** ошибка по отдельному треку/плейлисту/запросу логируется и пропускается; скрипт всегда завершается с кодом 0 и сохраняет файл. В конце workflow сам коммитит и пушит обновлённый `playlist.json` в `main` (`[skip ci]` — без зацикливания).

Настройка секретов: GitHub → Settings → Secrets and variables → Actions → New repository secret: `SC_PLAYLIST_URLS` (опционально).\n\nЕсли не хотите настраивать секреты, просто вставьте ссылки в переменную `DEFAULT_PLAYLIST_URLS` прямо в `scripts/sync.py` (в файле уже есть закомментированный пример). Скрипт использует либо `SC_PLAYLIST_URLS` из окружения, либо `DEFAULT_PLAYLIST_URLS` из кода.

Локальный запуск (для проверки): нужен yt-dlp (`pip install -r scripts/requirements.txt` или автономный `yt-dlp.exe` — скрипт умеет оба варианта):

```powershell
$env:SC_PLAYLIST_URLS = "https://soundcloud.com/.../sets/..."
python scripts/sync.py
```

> **Ограничение SoundCloud (2026):** SoundCloud отдаёт yt-dlp только HLS-поток (AAC в `.m3u8`, подписанный URL с коротким сроком жизни), прямых mp3-ссылок больше нет. Поэтому `audioUrl` таких треков: играет на iPhone (Safari умеет HLS), на десктопном Chrome в `<audio>` не играет, а офлайн-скачивание приложение честно отклоняет с пояснением. Ежедневная синхронизация обновляет протухшие ссылки; если у трека есть прогрессивный mp3/m4a — скрипт выберет его. Полноценный офлайн для SoundCloud-треков потребует серверного прокси/конвертации HLS→файл.

## Запуск

Требуется Node.js 18+.

```bash
npm install
npm run dev       # разработка: http://localhost:5173
npm run build     # прод-сборка в dist/
npm run preview   # локальный превью-хостинг сборки (порт 4173)
```

> **Важно про iPhone и установку на экран «Домой»:** Service Worker и установка PWA работают только в **secure context** (HTTPS или localhost). Для проверки с телефона откройте приложение по HTTPS — например, задеплойте `dist/` на любой статический хостинг (GitHub Pages, Netlify, Vercel…) или туннелируйте локальный сервер (`cloudflared tunnel`, `ngrok http 5173`). На ПК для проверки офлайна/установки подойдёт `npm run preview` на `http://localhost`.

## Структура

```
.github/workflows/
  sync.yml             # cron 24ч + workflow_dispatch: sync.py -> commit+push playlist.json в main
scripts/
  sync.py              # SoundCloud (yt-dlp, библиотека или CLI) + рекомендации поиском -> public/playlist.json
  requirements.txt     # yt-dlp
public/
  playlist.json        # внешний каталог: плейлисты + общий список треков (+ recommendations)
  manifest.json        # PWA-манифест
  sw.js                # Service Worker (shell-кэш, офлайн)
  icons/               # PNG 192/512/maskable + apple-touch-icon 180 (gen_icons.py)
.env.example           # шаблон VITE_APP_PIN с инструкцией
src/
  db.ts                # IndexedDB v2: tracks / playlists / catalogTracks / syncedPlaylists / settings
  types.ts             # TrackRecord, CatalogTrack, SyncedPlaylist, PlayableTrack
  lib/
    pin.ts             # VITE_APP_PIN: проверка PIN, флаг в localStorage
    password.ts        # парольная защита (fallback, если PIN не задан) + sha256Hex
    catalog.ts         # fetch/merge playlist.json, парсинг, автосинхронизация
    playables.ts       # единые треки: локальные + каталог + orphan-скачанные
    downloads.ts       # скачивание одного трека каталога (аудио — обязательно, обложка — best effort)
    recommendations.ts # подбор по тегам лайков/истории
    testTracks.ts      # синтез демо-треков (WAV + canvas-обложки) и автопосев
    mediaSession.ts    # Media Session API
    utils.ts, useObjectUrl.ts
  player/
    PlayerContext.tsx  # состояние плеера, очередь, лайки, история, докачка, автосинхронизация каталога
  components/
    PlayerBar.tsx      # нижняя панель + WaveSurfer (клик/драг = перемотка), развёрнутый режим с очередью
    TrackCard.tsx      # карточка трека: статус Скачано/Не скачано, лайк, ⬇, меню
    TrackList.tsx      # общий список с логикой play/like/download/delete/add-to-playlist
    TracksView.tsx     # «Все треки» + поиск + обновление каталога
    RecommendationsView.tsx, LikesView.tsx
    PlaylistsView.tsx  # локальные + синхронизированные плейлисты, офлайн-докачка по одному
    UploadView.tsx     # загрузка MP3/обложки с устройства
    SettingsView.tsx   # PIN/пароль, хранилище, опасная зона
    LockScreen.tsx     # PIN-экран (4 цифры) или парольная форма
```

## Заметки

- При обновлении деплоя поднимите `CACHE_VERSION` в `public/sw.js`, чтобы пользователи получили свежую оболочку.
- Аудио не попадает в кэш SW — оно лежит в IndexedDB, поэтому офлайн работает сразу после первого запуска (когда оболочка закэширована).
- Для стриминга и скачивания удалённых файлов сервер должен отдавать `Access-Control-Allow-Origin: *` (иначе браузер не сможет ни скачать файл в IndexedDB, ни построить волну). Длительность после скачивания уточняется по самому файлу.
- Иконки перегенерируются скриптом `gen_icons.py` (чистый Python, без Pillow): `python gen_icons.py`.
- `smoke-check.mjs` — быстрая проверка, что собранный `dist/` отдаётся и ключевые URL отвечают 200.
