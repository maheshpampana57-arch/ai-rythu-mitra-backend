"""
Farmer-Wise Crop Diagnosis History & Memory Store (SQLite).
Stores farmer diagnoses, image SHA-256 hashes, selected treatments, follow-up notes,
and compares new scans against previous scans of the same crop.
"""

import json
import os
import sqlite3
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


class FarmerHistoryStore:
    """Persistent SQLite store for farmer diagnosis memory & offline sync."""

    def __init__(self, db_path: Optional[str] = None) -> None:
        base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        data_dir = os.path.join(base_dir, "data")
        os.makedirs(data_dir, exist_ok=True)
        self.db_path = db_path or os.path.join(data_dir, "rythu_mitra.db")
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS diagnosis_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    farmer_id TEXT NOT NULL,
                    image_hash TEXT NOT NULL,
                    image_ref TEXT,
                    crop TEXT NOT NULL,
                    disease TEXT NOT NULL,
                    class_name TEXT,
                    confidence_percent REAL,
                    severity TEXT,
                    diagnosis_state TEXT,
                    symptoms TEXT,
                    treatment_json TEXT,
                    prevention TEXT,
                    selected_treatment TEXT,
                    follow_up_notes TEXT,
                    condition_trend TEXT,
                    mode TEXT DEFAULT 'online',
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS cached_videos (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    crop_disease_key TEXT NOT NULL,
                    title TEXT NOT NULL,
                    url TEXT NOT NULL UNIQUE,
                    thumbnail TEXT,
                    channel TEXT,
                    language TEXT,
                    relevance TEXT,
                    cached_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS crop_profiles (
                    farmer_id TEXT PRIMARY KEY,
                    crop_name TEXT,
                    variety TEXT,
                    sowing_date TEXT,
                    field_size TEXT,
                    soil_type TEXT,
                    irrigation_method TEXT,
                    current_stage TEXT,
                    location_district TEXT,
                    updated_at TEXT NOT NULL
                )
                """
            )

    def compare_with_previous(self, farmer_id: str, crop: str, new_disease: str, new_severity: str, is_healthy: bool) -> Dict[str, Any]:
        """Compare a new scan against the farmer's latest prior scan for the same crop."""
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT id, disease, severity, confidence_percent, created_at
                FROM diagnosis_history
                WHERE farmer_id = ? AND LOWER(crop) = LOWER(?)
                ORDER BY id DESC LIMIT 1
                """,
                (farmer_id, crop),
            ).fetchone()

        if not row:
            return {"has_previous": False, "trend": "first_scan", "summary_te": ""}

        prev_disease = row["disease"]
        prev_sev = row["severity"] or "Moderate"
        sev_rank = {"None": 0, "Low": 1, "Mild": 1, "Moderate": 2, "Severe": 3}

        if is_healthy and prev_disease.lower() != "healthy":
            trend = "improved"
            summary_te = f"గత పరీక్ష ({prev_disease}) తో పోలిస్తే మీ {crop} పంట ఇప్పుడు ఆరోగ్యంగా మెరుగుపడినట్లు కనిపిస్తోంది."
        elif prev_disease == new_disease:
            old_r = sev_rank.get(prev_sev, 2)
            new_r = sev_rank.get(new_severity, 2)
            if new_r < old_r:
                trend = "improved"
                summary_te = f"గతంలో వచ్చిన {prev_disease} తీవ్రత ({prev_sev}) కంటే ఇప్పుడు ({new_severity}) తగ్గినట్లు కనిపిస్తోంది."
            elif new_r > old_r:
                trend = "worse"
                summary_te = f"గతంలో వచ్చిన {prev_disease} తీవ్రత ({prev_sev}) కంటే ఇప్పుడు ({new_severity}) పెరిగినట్లు కనిపిస్తోంది."
            else:
                trend = "unchanged"
                summary_te = f"గత పరీక్షలో ఉన్న {prev_disease} స్థితిలోనే ఉంది."
        else:
            trend = "new_condition"
            summary_te = f"గతంలో {prev_disease} ఉండేది; ఈ ఫోటోలో {new_disease} లక్షణాలు కనిపిస్తున్నాయి."

        return {
            "has_previous": True,
            "previous_id": row["id"],
            "previous_disease": prev_disease,
            "previous_severity": prev_sev,
            "previous_date": row["created_at"],
            "trend": trend,
            "summary_te": summary_te,
        }

    def save_diagnosis(self, farmer_id: str, image_hash: str, prediction: Dict[str, Any], image_ref: str = "", mode: str = "online", created_at: Optional[str] = None) -> int:
        now_iso = created_at or datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            if image_hash:
                existing = conn.execute(
                    """
                    SELECT id FROM diagnosis_history
                    WHERE farmer_id = ? AND image_hash = ? AND crop = ? AND disease = ?
                    ORDER BY id DESC LIMIT 1
                    """,
                    (farmer_id, image_hash, prediction.get("crop", "Unknown"), prediction.get("disease", "Unknown")),
                ).fetchone()
                if existing:
                    return int(existing["id"])
            cur = conn.execute(
                """
                INSERT INTO diagnosis_history (
                    farmer_id, image_hash, image_ref, crop, disease, class_name,
                    confidence_percent, severity, diagnosis_state, symptoms,
                    treatment_json, prevention, condition_trend, mode, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    farmer_id,
                    image_hash,
                    image_ref,
                    prediction.get("crop", "Unknown"),
                    prediction.get("disease", "Unknown"),
                    prediction.get("class_name", ""),
                    prediction.get("confidence_percent", 0),
                    prediction.get("severity", "Unknown"),
                    prediction.get("diagnosis_state", "recognized_disease"),
                    prediction.get("symptoms", ""),
                    json.dumps(prediction.get("treatment", {}), ensure_ascii=False),
                    prediction.get("prevention", ""),
                    prediction.get("comparison", {}).get("trend", "first_scan"),
                    mode,
                    now_iso,
                ),
            )
            return int(cur.lastrowid)

    def get_history(self, farmer_id: str = "default_farmer", crop: Optional[str] = None, limit: int = 20) -> List[Dict[str, Any]]:
        query = "SELECT * FROM diagnosis_history WHERE farmer_id = ?"
        params: List[Any] = [farmer_id]
        if crop:
            query += " AND LOWER(crop) LIKE LOWER(?)"
            params.append(f"%{crop}%")
        query += " ORDER BY id DESC LIMIT ?"
        params.append(limit)

        with self._connect() as conn:
            rows = conn.execute(query, params).fetchall()

        results = []
        for r in rows:
            d = dict(r)
            try:
                d["treatment"] = json.loads(d.pop("treatment_json") or "{}")
            except Exception:
                d["treatment"] = {}
            results.append(d)
        return results

    def update_treatment_choice(self, record_id: int, selected_treatment: str, follow_up_notes: str = "") -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                """
                UPDATE diagnosis_history
                SET selected_treatment = ?, follow_up_notes = ?
                WHERE id = ?
                """,
                (selected_treatment, follow_up_notes, record_id),
            )
            return cur.rowcount > 0

    def save_crop_profile(self, farmer_id: str, profile: Dict[str, Any]) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO crop_profiles (
                    farmer_id, crop_name, variety, sowing_date, field_size,
                    soil_type, irrigation_method, current_stage, location_district, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    farmer_id,
                    profile.get("crop_name", ""),
                    profile.get("variety", ""),
                    profile.get("sowing_date", ""),
                    profile.get("field_size", ""),
                    profile.get("soil_type", ""),
                    profile.get("irrigation_method", ""),
                    profile.get("current_stage", ""),
                    profile.get("location_district", ""),
                    now_iso,
                ),
            )

    def get_crop_profile(self, farmer_id: str = "default_farmer") -> Dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM crop_profiles WHERE farmer_id = ?",
                (farmer_id,),
            ).fetchone()
        return dict(row) if row else {"farmer_id": farmer_id}
