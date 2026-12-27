"""
Authentication, Session Management, and Farmer Profile Store (SQLite).
Uses PBKDF2-HMAC-SHA256 with per-user random salt and cryptographically
random bearer session tokens. Never stores plain-text passwords.
"""

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional


PROFILE_FIELDS = (
    "farmer_name",
    "phone_number",
    "village",
    "mandal",
    "district",
    "main_crops",
    "current_crop",
    "land_size",
    "soil_type",
    "irrigation_method",
    "crop_stage",
    "farming_experience",
    "treatment_preference",
    "onboarding_completed",
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _normalize_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", (phone or "").strip())
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits


def _hash_password(password: str, salt_hex: Optional[str] = None) -> str:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 200_000)
    return f"pbkdf2_sha256$200000${salt.hex()}${dk.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iter_str, salt_hex, dk_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        iters = int(iter_str)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), iters)
        return hmac.compare_digest(dk.hex(), dk_hex)
    except Exception:
        return False


class AuthAndProfileStore:
    """SQLite-backed user authentication, sessions, and farmer profile store."""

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
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    farmer_name TEXT NOT NULL,
                    phone_number TEXT UNIQUE NOT NULL,
                    email TEXT UNIQUE,
                    password_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS auth_sessions (
                    token TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS farmer_profiles (
                    user_id TEXT PRIMARY KEY,
                    farmer_name TEXT NOT NULL DEFAULT '',
                    phone_number TEXT NOT NULL DEFAULT '',
                    village TEXT NOT NULL DEFAULT '',
                    mandal TEXT NOT NULL DEFAULT '',
                    district TEXT NOT NULL DEFAULT '',
                    main_crops TEXT NOT NULL DEFAULT '',
                    current_crop TEXT NOT NULL DEFAULT '',
                    land_size TEXT NOT NULL DEFAULT '',
                    soil_type TEXT NOT NULL DEFAULT '',
                    irrigation_method TEXT NOT NULL DEFAULT '',
                    crop_stage TEXT NOT NULL DEFAULT '',
                    farming_experience TEXT NOT NULL DEFAULT '',
                    treatment_preference TEXT NOT NULL DEFAULT '',
                    onboarding_completed INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
                """
            )

    def register_user(
        self,
        farmer_name: str,
        phone_number: str,
        password: str,
        email: Optional[str] = None,
    ) -> Dict[str, Any]:
        clean_name = (farmer_name or "").strip()
        clean_phone = _normalize_phone(phone_number)
        clean_email = (email or "").strip().lower() or None

        if len(clean_name) < 2:
            raise ValueError("Farmer name must be at least 2 characters.")
        if not re.fullmatch(r"\d{10}", clean_phone):
            raise ValueError("Enter a valid 10-digit mobile number.")
        if clean_email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", clean_email):
            raise ValueError("Enter a valid email address.")
        if len(password or "") < 6:
            raise ValueError("Password must be at least 6 characters.")

        now = _now_iso()
        user_id = f"frm_{secrets.token_hex(8)}"
        pw_hash = _hash_password(password)

        with self._connect() as conn:
            existing_phone = conn.execute(
                "SELECT id FROM users WHERE phone_number = ?", (clean_phone,)
            ).fetchone()
            if existing_phone:
                raise ValueError("An account with this mobile number already exists.")
            if clean_email:
                existing_email = conn.execute(
                    "SELECT id FROM users WHERE email = ?", (clean_email,)
                ).fetchone()
                if existing_email:
                    raise ValueError("An account with this email already exists.")

            conn.execute(
                """
                INSERT INTO users (id, farmer_name, phone_number, email, password_hash, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, clean_name, clean_phone, clean_email, pw_hash, now, now),
            )
            conn.execute(
                """
                INSERT INTO farmer_profiles (
                    user_id, farmer_name, phone_number, onboarding_completed, created_at, updated_at
                ) VALUES (?, ?, ?, 0, ?, ?)
                """,
                (user_id, clean_name, clean_phone, now, now),
            )

        token = self._create_session(user_id)
        return {
            "token": token,
            "user": self.get_user_by_id(user_id),
            "profile": self.get_profile(user_id),
        }

    def login_user(self, identifier: str, password: str) -> Dict[str, Any]:
        ident = (identifier or "").strip()
        if not ident or not password:
            raise ValueError("Mobile number/email and password are required.")

        norm_phone = _normalize_phone(ident)
        ident_email = ident.lower()

        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM users WHERE phone_number = ? OR email = ? LIMIT 1",
                (norm_phone, ident_email),
            ).fetchone()

        if not row or not _verify_password(password, row["password_hash"]):
            raise ValueError("Invalid mobile number/email or password.")

        user_id = row["id"]
        token = self._create_session(user_id)
        return {
            "token": token,
            "user": self.get_user_by_id(user_id),
            "profile": self.get_profile(user_id),
        }

    def reset_password(self, phone_number: str, new_password: str, email: Optional[str] = None) -> bool:
        clean_phone = _normalize_phone(phone_number)
        if len(new_password or "") < 6:
            raise ValueError("New password must be at least 6 characters.")
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, email FROM users WHERE phone_number = ?", (clean_phone,)
            ).fetchone()
            if not row:
                raise ValueError("No account found for this mobile number.")
            if row["email"] and (email or "").strip().lower() != row["email"]:
                raise ValueError("Email does not match the registered account.")
            pw_hash = _hash_password(new_password)
            conn.execute(
                "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
                (pw_hash, _now_iso(), row["id"]),
            )
            conn.execute("DELETE FROM auth_sessions WHERE user_id = ?", (row["id"],))
        return True

    def _create_session(self, user_id: str, days: int = 30) -> str:
        token = secrets.token_urlsafe(32)
        now = datetime.now(timezone.utc)
        expires = now + timedelta(days=days)
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO auth_sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                (token, user_id, now.isoformat(), expires.isoformat()),
            )
        return token

    def validate_session(self, token: str) -> Optional[Dict[str, Any]]:
        clean = (token or "").strip()
        if not clean:
            return None
        with self._connect() as conn:
            row = conn.execute(
                "SELECT user_id, expires_at FROM auth_sessions WHERE token = ?", (clean,)
            ).fetchone()
            if not row:
                return None
            if datetime.fromisoformat(row["expires_at"]) < datetime.now(timezone.utc):
                conn.execute("DELETE FROM auth_sessions WHERE token = ?", (clean,))
                return None
            user_id = row["user_id"]
        return self.get_user_by_id(user_id)

    def logout_session(self, token: str) -> None:
        clean = (token or "").strip()
        if not clean:
            return
        with self._connect() as conn:
            conn.execute("DELETE FROM auth_sessions WHERE token = ?", (clean,))

    def get_user_by_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, farmer_name, phone_number, email, created_at, updated_at FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()
        return dict(row) if row else None

    def get_profile(self, user_id: str) -> Dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM farmer_profiles WHERE user_id = ?", (user_id,)
            ).fetchone()
        if not row:
            return {"user_id": user_id, "onboarding_completed": False}
        d = dict(row)
        d["onboarding_completed"] = bool(d.get("onboarding_completed", 0))
        return d

    def upsert_profile(self, user_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        existing = self.get_profile(user_id)
        now = _now_iso()
        merged: Dict[str, Any] = {}
        for f in PROFILE_FIELDS:
            if f == "onboarding_completed":
                val = payload.get(f, existing.get(f, False))
                merged[f] = 1 if bool(val) else 0
            else:
                val = payload.get(f)
                merged[f] = str(val).strip() if val is not None else str(existing.get(f, "") or "")

        with self._connect() as conn:
            exists_row = conn.execute(
                "SELECT user_id FROM farmer_profiles WHERE user_id = ?", (user_id,)
            ).fetchone()
            if exists_row:
                conn.execute(
                    """
                    UPDATE farmer_profiles SET
                        farmer_name = ?, phone_number = ?, village = ?, mandal = ?, district = ?,
                        main_crops = ?, current_crop = ?, land_size = ?, soil_type = ?,
                        irrigation_method = ?, crop_stage = ?, farming_experience = ?,
                        treatment_preference = ?, onboarding_completed = ?, updated_at = ?
                    WHERE user_id = ?
                    """,
                    (
                        merged["farmer_name"], merged["phone_number"], merged["village"],
                        merged["mandal"], merged["district"], merged["main_crops"],
                        merged["current_crop"], merged["land_size"], merged["soil_type"],
                        merged["irrigation_method"], merged["crop_stage"], merged["farming_experience"],
                        merged["treatment_preference"], merged["onboarding_completed"], now, user_id,
                    ),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO farmer_profiles (
                        user_id, farmer_name, phone_number, village, mandal, district,
                        main_crops, current_crop, land_size, soil_type, irrigation_method,
                        crop_stage, farming_experience, treatment_preference,
                        onboarding_completed, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        user_id, merged["farmer_name"], merged["phone_number"], merged["village"],
                        merged["mandal"], merged["district"], merged["main_crops"],
                        merged["current_crop"], merged["land_size"], merged["soil_type"],
                        merged["irrigation_method"], merged["crop_stage"], merged["farming_experience"],
                        merged["treatment_preference"], merged["onboarding_completed"], now, now,
                    ),
                )
            if merged["farmer_name"]:
                conn.execute(
                    "UPDATE users SET farmer_name = ?, updated_at = ? WHERE id = ?",
                    (merged["farmer_name"], now, user_id),
                )
        return self.get_profile(user_id)

    def delete_account(self, user_id: str) -> bool:
        with self._connect() as conn:
            conn.execute("DELETE FROM auth_sessions WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM farmer_profiles WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM diagnosis_history WHERE farmer_id = ?", (user_id,))
            cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
            return cur.rowcount > 0
