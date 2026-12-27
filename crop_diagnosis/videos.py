"""
Reference Video Recommendation Service (Milestone 5).
- Online: Searches YouTube for Telugu/agricultural extension videos (ICAR, KVK, University)
  and verifies accessibility via YouTube oEmbed before returning. Never fabricates links.
- Offline: Returns cached verified videos from SQLite with an honest note that internet is needed to play.
"""

import json
import re
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List

from .history_store import FarmerHistoryStore


class ReferenceVideoService:
    """Retrieves and verifies real agricultural reference videos."""

    def __init__(self, history_store: FarmerHistoryStore) -> None:
        self.store = history_store

    def _verify_oembed(self, video_url: str) -> Dict[str, Any] | None:
        oembed_url = f"https://www.youtube.com/oembed?url={urllib.parse.quote(video_url, safe='')}&format=json"
        req = urllib.request.Request(oembed_url, headers={"User-Agent": "AI-Rythu-Mitra/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=4) as resp:
                if resp.status == 200:
                    return json.loads(resp.read().decode("utf-8"))
        except Exception:
            return None
        return None

    def get_videos_for_diagnosis(self, crop: str, disease: str, online: bool = True, limit: int = 3) -> Dict[str, Any]:
        key = f"{crop}_{disease}".lower().strip()

        if not online:
            cached = self._get_cached(key, limit)
            return {
                "mode": "offline",
                "videos": cached,
                "note_te": (
                    "ఆఫ్‌లైన్ మోడ్: ఇంతకుముందు సేవ్ చేసిన వీడియోలు చూపిస్తున్నాము. వీడియో ప్లే చేయడానికి ఇంటర్నెట్ అవసరం."
                    if cached else
                    "వీడియోలు చూడటానికి ఇంటర్నెట్ కనెక్షన్ అవసరం."
                ),
            }

        query = f"{crop} {disease} telugu agriculture ICAR KVK management"
        search_url = f"https://www.youtube.com/results?search_query={urllib.parse.quote(query)}"
        videos: List[Dict[str, Any]] = []

        try:
            req = urllib.request.Request(search_url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                html = resp.read().decode("utf-8", errors="ignore")
            video_ids = []
            for vid in re.findall(r'"videoId":"([A-Za-z0-9_-]{11})"', html):
                if vid not in video_ids:
                    video_ids.append(vid)
                if len(video_ids) >= limit + 3:
                    break

            for vid in video_ids:
                watch_url = f"https://www.youtube.com/watch?v={vid}"
                meta = self._verify_oembed(watch_url)
                if not meta:
                    continue
                title = meta.get("title", "")
                lang = "Telugu / Agricultural" if re.search(r"[\u0C00-\u0C7F]|telugu", title, re.I) else "English / Agricultural"
                item = {
                    "title": title,
                    "url": watch_url,
                    "thumbnail": meta.get("thumbnail_url") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                    "channel": meta.get("author_name", "Agricultural Extension"),
                    "language": lang,
                    "relevance": f"{crop} — {disease} గుర్తింపు మరియు నివారణ వివరాలు",
                }
                videos.append(item)
                self._cache_video(key, item)
                if len(videos) >= limit:
                    break
        except Exception:
            pass

        if not videos:
            cached = self._get_cached(key, limit)
            return {
                "mode": "offline_cache",
                "videos": cached,
                "note_te": "ప్రస్తుతం కొత్త వీడియోలు పొందలేకపోయాము." if not cached else "",
            }

        return {"mode": "online", "videos": videos, "note_te": ""}

    def _cache_video(self, key: str, item: Dict[str, Any]) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        existing = self.store.db.fetchone(
            "SELECT id FROM cached_videos WHERE url = ?", (item["url"],)
        )
        if existing:
            self.store.db.execute(
                """
                UPDATE cached_videos SET
                    crop_disease_key = ?, title = ?, thumbnail = ?, channel = ?,
                    language = ?, relevance = ?, cached_at = ?
                WHERE url = ?
                """,
                (
                    key,
                    item["title"],
                    item.get("thumbnail", ""),
                    item.get("channel", ""),
                    item.get("language", ""),
                    item.get("relevance", ""),
                    now_iso,
                    item["url"],
                ),
            )
        else:
            self.store.db.execute(
                """
                INSERT INTO cached_videos (
                    crop_disease_key, title, url, thumbnail, channel, language, relevance, cached_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    key,
                    item["title"],
                    item["url"],
                    item.get("thumbnail", ""),
                    item.get("channel", ""),
                    item.get("language", ""),
                    item.get("relevance", ""),
                    now_iso,
                ),
            )

    def _get_cached(self, key: str, limit: int) -> List[Dict[str, Any]]:
        return self.store.db.fetchall(
            "SELECT title, url, thumbnail, channel, language, relevance FROM cached_videos WHERE crop_disease_key = ? ORDER BY id DESC LIMIT ?",
            (key, limit),
        )
