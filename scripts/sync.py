#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Автообновление каталога public/playlist.json из SoundCloud (+ бесплатные рекомендации).

Источник правды запуска:
  - SC_PLAYLIST_URLS  — ссылки на публичные плейлисты SoundCloud (через запятую или с новой строки)
  - PLAYLIST_JSON     — путь к файлу каталога (по умолчанию public/playlist.json)
Внешних API-ключей не требуется: рекомендации строятся бесплатным поиском SoundCloud через yt-dlp.

Логика слияния (без дублирования треков):
  - Трек идентифицируется по id вида "sc-<soundcloudId>".
  - Если трек уже есть в tracks[] — добавляем только ID плейлиста в playlistIds,
    остальные поля не затираем.
  - Рекомендации (бесплатно, без API-ключей) лежат в отдельном массиве recommendations[]
    с пометкой source="soundcloud-search" и basedOn={playlistId, playlistTitle, trackId, trackTitle, artist}.

Устойчивость: любая ошибка по отдельному треку/плейлисту/поиску рекомендации логируется и пропускается,
скрипт продолжает работу и всё равно сохраняет файл.

Примечание про SoundCloud в 2026: yt-dlp отдаёт только HLS-поток (aac, .m3u8, подписанный URL
с коротким сроком жизни). Такой audioUrl играет в iOS Safari, но не скачивается файлом и не играет
в <audio> на десктопном Chrome; ежедневная синхронизация обновляет протухшие ссылки, а webpage_url
сохраняется в поле sourceUrl. Если у трека есть прогрессивный mp3/m4a — выбирается он.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLAYLIST_PATH = Path(os.environ.get("PLAYLIST_JSON") or (ROOT / "public" / "playlist.json"))

# Ссылки на публичные плейлисты SoundCloud можно прописать прямо здесь,
# а не Secrets GitHub. Пример:
# DEFAULT_PLAYLIST_URLS = [
#     "https://soundcloud.com/daft-punk/sets/get-lucky-original-version",
# ]
DEFAULT_PLAYLIST_URLS: list[str] = []


def log(msg: str) -> None:
    print(msg, flush=True)


# ---------------- yt-dlp backend (библиотека или CLI) ----------------

class YtDlp:
    """Тонкая обёртка: сначала пробуем pip-пакет yt_dlp, иначе — исполняемый файл yt-dlp/yt-dlp.exe."""

    def __init__(self) -> None:
        self._ydl = None
        self._exe = None
        try:
            import yt_dlp  # type: ignore

            self._ydl = yt_dlp.YoutubeDL(
                {
                    "quiet": True,
                    "no_warnings": True,
                    "skip_download": True,
                    "extract_flat": False,
                    "retries": 3,
                    "socket_timeout": 120,
                }
            )
            log("[sync] backend: yt_dlp (библиотека)")
            return
        except Exception:
            pass

        exe = os.environ.get("YTDLP_BIN") or shutil.which("yt-dlp") or shutil.which("yt-dlp.exe")
        if not exe:
            for cand in (ROOT / "yt-dlp.exe", ROOT / "yt-dlp", Path(__file__).parent / "yt-dlp.exe"):
                if cand.is_file():
                    exe = str(cand)
                    break
        if exe:
            self._exe = exe
            log(f"[sync] backend: CLI {exe}")
        else:
            raise RuntimeError(
                "yt-dlp не найден: установите pip-пакет (pip install yt-dlp) "
                "или положите исполняемый yt-dlp рядом (переменная YTDLP_BIN)."
            )

    def extract(self, url: str):
        """Полная информация по URL без скачивания: dict плейлиста/трека или None."""
        if self._ydl is not None:
            return self._ydl.extract_info(url, download=False)
        proc = subprocess.run(
            [self._exe, "--dump-single-json", "--no-download", "--quiet", "--no-warnings", url],
            capture_output=True,
            text=True,
            timeout=600,
        )
        if proc.returncode != 0:
            raise RuntimeError((proc.stderr or "").strip()[-500:] or "yt-dlp CLI error")
        text = (proc.stdout or "").strip()
        return json.loads(text) if text else None


def entries_of(info) -> list:
    if not info:
        return []
    entries = info.get("entries") if isinstance(info, dict) else None
    if isinstance(entries, list):
        return [e for e in entries if e]
    return [info]


def ensure_full(yt: YtDlp, entry: dict) -> dict:
    """Если запись плоская (без formats) — доизвлекаем полную информацию по webpage_url."""
    if not entry or entry.get("formats"):
        return entry
    page = entry.get("webpage_url")
    if page and "soundcloud.com" in page:
        try:
            full = yt.extract(page)
            if full and full.get("formats"):
                return full
        except Exception:
            pass
    return entry


# ---------------- helpers ----------------

def slugify(text: str) -> str:
    text = (text or "").strip().lower()
    text = re.sub(r"[^\w\- ]+", " ", text, flags=re.UNICODE)
    text = re.sub(r"[\s\-]+", "-", text).strip("-")
    return text[:60] or "item"


def parse_urls(raw: str) -> list:
    """Ссылки разделены запятой, точкой с запятой или любым пробельным символом (включая \n)."""
    return [u for u in re.split(r"[\s,;]+", (raw or "").strip()) if u]


def normalize_tags(entry: dict) -> list:
    tags: list = []
    raw = entry.get("tags") or []
    if isinstance(raw, str):
        raw = re.split(r"[\s,;]+", raw)
    for t in raw:
        s = str(t).strip().lower()
        if s and s not in tags:
            tags.append(s)
    genre = entry.get("genre")
    if genre:
        g = str(genre).strip().lower()
        if g and g not in tags:
            tags.append(g)
    return tags[:12]


def pick_audio_url(entry: dict):
    """Выбирает лучшую прямую ссылку на аудио. Возвращает (url, is_hls)."""
    fmts = [f for f in (entry.get("formats") or []) if isinstance(f, dict) and f.get("url")]

    def is_progressive(f) -> bool:
        url = str(f.get("url", ""))
        proto = f.get("protocol")
        return (proto in ("http", "https", None)) and not url.split("?")[0].endswith(".m3u8")

    progressive = [f for f in fmts if is_progressive(f)]
    if progressive:
        mp3 = [f for f in progressive if f.get("ext") == "mp3"]
        pool = mp3 or progressive
        best = max(pool, key=lambda f: f.get("abr") or 0)
        return best.get("url"), False
    if fmts:
        best = max(fmts, key=lambda f: f.get("abr") or 0)
        url = best.get("url")
        return url, ".m3u8" in str(url)
    url = entry.get("url") or ""
    if url.startswith("http") and "soundcloud.com" not in url and "api.soundcloud.com" not in url:
        return url, ".m3u8" in url
    return None, False


def build_track(entry: dict, playlist_id: str):
    """Собирает карточку трека каталога из yt-dlp entry. Возвращает (track|None, is_hls)."""
    title = str(entry.get("title") or "Без названия").strip()
    artist = entry.get("artist") or entry.get("uploader") or entry.get("creator") or "Неизвестный исполнитель"
    artist = str(artist).strip()
    raw_id = str(entry.get("id") or "").strip()
    track_id = f"sc-{raw_id}" if raw_id else "sc-" + slugify(f"{artist}-{title}")

    dur_raw = entry.get("duration")
    duration = int(round(dur_raw)) if isinstance(dur_raw, (int, float)) and dur_raw > 0 else 0

    audio_url, is_hls = pick_audio_url(entry)
    track = {
        "id": track_id,
        "title": title,
        "artist": artist,
        "coverUrl": entry.get("thumbnail") or None,
        "audioUrl": audio_url,
        "duration": duration,
        "tags": normalize_tags(entry),
        "playlistIds": [playlist_id],
    }
    page = entry.get("webpage_url")
    if page and page != audio_url:
        track["sourceUrl"] = page
    return track, is_hls


# ---------------- catalog merge ----------------

def load_data() -> dict:
    data = {"playlists": [], "tracks": [], "recommendations": []}
    if PLAYLIST_PATH.is_file():
        try:
            raw = json.loads(PLAYLIST_PATH.read_text(encoding="utf-8"))
        except Exception as exc:
            log(f"[sync] WARNING: не удалось прочитать {PLAYLIST_PATH}: {exc} — стартуем с пустым каталогом")
            raw = {}
        if isinstance(raw, dict):
            for key in data:
                if isinstance(raw.get(key), list):
                    data[key] = raw[key]
    return data


def save_data(data: dict) -> None:
    PLAYLIST_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = PLAYLIST_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(PLAYLIST_PATH)


def upsert_playlist(data: dict, info: dict, source_url: str) -> dict:
    title = str(info.get("title") or "Без названия").strip()
    raw_id = str(info.get("id") or "").strip()
    pid = f"scpl-{raw_id}" if raw_id else "scpl-" + slugify(title)
    for pl in data["playlists"]:
        if pl.get("id") == pid:
            if title:
                pl["title"] = title
            if source_url:
                pl["sourceUrl"] = source_url
            return pl
    pl = {"id": pid, "title": title, "sourceUrl": source_url}
    data["playlists"].append(pl)
    return pl


def merge_track(data: dict, entry: dict, playlist_id: str):
    """Добавляет трек в общий массив без дублей; существующему — только дописывает playlistId."""
    cand, is_hls = build_track(entry, playlist_id)
    if not cand.get("audioUrl"):
        log(f"[sync] пропуск трека без аудио: {cand['id']} «{cand['title']}»")
        return None
    if is_hls:
        log(f"[sync] HLS-поток SoundCloud (играет на iOS Safari, файл не скачивается): {cand['id']}")
    for existing in data["tracks"]:
        if existing.get("id") == cand["id"]:
            ids = existing.setdefault("playlistIds", [])
            if playlist_id not in ids:
                ids.append(playlist_id)
            return existing
    data["tracks"].append(cand)
    return cand


# ---------------- Рекомендации без внешних API (SoundCloud search) ----------------

def normalize_key(value) -> str:
    """Нормализует строку для сравнения дублей: lower-case, только буквы/цифры, один пробел."""
    text = str(value or "").lower()
    text = re.sub(r"[\W_]+", " ", text, flags=re.UNICODE)
    return re.sub(r"\s+", " ", text).strip()


def track_key(artist, title) -> str:
    return f"{normalize_key(artist)}|{normalize_key(title)}"


def seed_queries(seed: dict) -> list:
    """Бесплатные поисковые запросы похожих треков по сиду: <artist> <tag> и <artist> remix."""
    artist = str(seed.get("artist") or "").strip()
    if not artist:
        return []
    tags = [str(t).strip() for t in (seed.get("tags") or []) if str(t).strip()]
    queries: list = []

    def add(query: str) -> None:
        q = re.sub(r"\s+", " ", query).strip()
        if q and q not in queries:
            queries.append(q)

    for tag in tags[:2]:
        add(f"{artist} {tag}")
    add(f"{artist} remix")
    return queries[:3]


def search_soundcloud_entries(yt: YtDlp, query: str, max_entries: int = 5) -> list:
    """Ищет до max_entries треков на SoundCloud через yt-dlp (scsearch3:) и доизвлекает полные метаданные."""
    info = yt.extract(f"scsearch3:{query}")
    out: list = []
    for entry in entries_of(info):
        if len(out) >= max_entries:
            break
        full = ensure_full(yt, entry)
        if full:
            out.append(full)
    return out


def enrich_recommendations(data: dict, yt: YtDlp, processed: list) -> None:
    """Для каждого плейлиста: последние 2–3 трека -> scsearch3:<artist> <tag>/remix -> recommendations[].

    Фильтрует сам исходный трек, дубликаты и треки, уже присутствующие в tracks[] или recommendations[].
    Формат записи совместим с CatalogTrack фронтенда + source/basedOn.
    """
    rec_ids = {r.get("id") for r in data["recommendations"]}
    catalog_ids = {t.get("id") for t in data["tracks"]}
    blocked_keys = {
        track_key(t.get("artist"), t.get("title"))
        for t in list(data["tracks"]) + list(data["recommendations"])
        if normalize_key(t.get("title"))
    }

    for playlist, tracks in processed:
        if not tracks:
            continue
        seeds = tracks[-3:]  # последние до 3 треков плейлиста
        playlist_added = 0
        for seed in seeds:
            if playlist_added >= 6:
                break
            seed_key = track_key(seed.get("artist"), seed.get("title"))
            added_for_seed = 0
            for query in seed_queries(seed):
                if added_for_seed >= 2 or playlist_added >= 6:  # не больше 2 рекомендаций с одного сида
                    break
                try:
                    entries = search_soundcloud_entries(yt, query, max_entries=5)
                except Exception as exc:
                    log(f"[sync] поиск рекомендаций не удался ({query}): {exc}")
                    continue

                for entry in entries:
                    if added_for_seed >= 2 or playlist_added >= 6:
                        break
                    try:
                        cand, _is_hls = build_track(entry, playlist["id"])
                    except Exception as exc:
                        log(f"[sync] пропуск рекомендации по запросу ({query}): {exc}")
                        continue
                    if not cand.get("audioUrl"):
                        continue
                    cand_key = track_key(cand.get("artist"), cand.get("title"))
                    if cand["id"] == seed.get("id") or cand_key == seed_key:
                        continue  # сам исходный трек не рекомендуем
                    if cand["id"] in catalog_ids or cand["id"] in rec_ids or cand_key in blocked_keys:
                        continue  # без дублей: уже в tracks, в recommendations или совпал artist+title

                    cand["playlistIds"] = []
                    cand["source"] = "soundcloud-search"
                    cand["basedOn"] = {
                        "playlistId": playlist["id"],
                        "playlistTitle": playlist["title"],
                        "trackId": seed.get("id"),
                        "trackTitle": seed.get("title"),
                        "artist": seed.get("artist"),
                    }
                    data["recommendations"].append(cand)
                    rec_ids.add(cand["id"])
                    blocked_keys.add(cand_key)
                    added_for_seed += 1
                    playlist_added += 1
                    log(f"[sync] recommendation + {cand['id']} «{cand['title']}» (по запросу {query!r}, сид «{seed.get('title')}»)")
                    time.sleep(0.2)


# ---------------- main ----------------

def main() -> int:
    env_urls = os.environ.get("SC_PLAYLIST_URLS", "")
    urls = parse_urls(env_urls) if env_urls else list(DEFAULT_PLAYLIST_URLS)
    yt = YtDlp()
    data = load_data()
    log(f"[sync] SC_PLAYLIST_URLS env var: {env_urls or '(не задан)'}")
    log(f"[sync] URL к обработке: {len(urls)} — {urls}")
    log(f"[sync] каталог до обновления: {len(data['playlists'])} плейлистов, "
        f"{len(data['tracks'])} треков, {len(data['recommendations'])} рекомендаций")

    processed: list = []
    for url in urls:
        try:
            info = yt.extract(url)
        except Exception as exc:
            log(f"[sync] пропуск плейлиста {url}: {exc}")
            continue
        if not info:
            log(f"[sync] пропуск плейлиста {url}: пустой ответ")
            continue

        playlist = upsert_playlist(data, info, url)
        pl_tracks: list = []
        for entry in entries_of(info):
            try:
                full = ensure_full(yt, entry)
                merged = merge_track(data, full, playlist["id"])
            except Exception as exc:
                log(f"[sync] пропуск трека в «{playlist['title']}»: {exc}")
                continue
            if merged:
                pl_tracks.append(merged)
        processed.append((playlist, pl_tracks))
        log(f"[sync] плейлист «{playlist['title']}» ({playlist['id']}): треков обработано {len(pl_tracks)}")

    if processed:
        try:
            enrich_recommendations(data, yt, processed)
        except Exception as exc:
            log(f"[sync] WARNING: шаг рекомендаций упал целиком (каталог всё равно сохранится): {exc}")

    save_data(data)
    log(f"[sync] GOTOVO: плейлистов {len(data['playlists'])}, треков {len(data['tracks'])}, "
        f"рекомендаций {len(data['recommendations'])} -> {PLAYLIST_PATH}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except RuntimeError as exc:
        print(f"[sync] FATAL: {exc}", file=sys.stderr)
        sys.exit(1)
