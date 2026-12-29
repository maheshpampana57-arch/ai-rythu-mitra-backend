"""
Unified Database Persistence Layer (Milestone 13.1).
Uses managed PostgreSQL when DATABASE_URL is configured (persistent across Render
restarts/redeploys), and falls back to local SQLite (data/rythu_mitra.db) for local dev.
Includes safe idempotent schema migrations.
"""

import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Dict, Iterator, List, Optional, Tuple


class DatabaseBackend:
    """Thin dual-backend adapter for PostgreSQL (psycopg3) and SQLite."""

    def __init__(self, sqlite_path: Optional[str] = None) -> None:
        raw_url = (os.getenv("DATABASE_URL") or "").strip()
        if raw_url.startswith("postgres://"):
            raw_url = "postgresql://" + raw_url[len("postgres://") :]
        self.database_url = raw_url
        self.is_postgres = self.database_url.startswith("postgresql://")

        base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        data_dir = os.path.join(base_dir, "data")
        os.makedirs(data_dir, exist_ok=True)
        self.sqlite_path = sqlite_path or os.path.join(data_dir, "rythu_mitra.db")
        self.backend_name = "postgresql" if self.is_postgres else "sqlite"

        self._run_migrations()

    def _adapt_sql(self, sql: str) -> str:
        if not self.is_postgres:
            return sql
        return sql.replace("?", "%s")

    @contextmanager
    def connect(self) -> Iterator[Any]:
        if self.is_postgres:
            import psycopg
            from psycopg.rows import dict_row

            conn = psycopg.connect(self.database_url, row_factory=dict_row)
            try:
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()
        else:
            conn = sqlite3.connect(self.sqlite_path)
            conn.row_factory = sqlite3.Row
            try:
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def execute(self, sql: str, params: Tuple[Any, ...] = ()) -> int:
        with self.connect() as conn:
            cur = conn.execute(self._adapt_sql(sql), params)
            return cur.rowcount

    def insert_returning_id(self, sql: str, params: Tuple[Any, ...] = ()) -> int:
        with self.connect() as conn:
            if self.is_postgres:
                row = conn.execute(self._adapt_sql(sql) + " RETURNING id", params).fetchone()
                return int(row["id"])
            cur = conn.execute(self._adapt_sql(sql), params)
            return int(cur.lastrowid)

    def fetchone(self, sql: str, params: Tuple[Any, ...] = ()) -> Optional[Dict[str, Any]]:
        with self.connect() as conn:
            row = conn.execute(self._adapt_sql(sql), params).fetchone()
            return dict(row) if row is not None else None

    def fetchall(self, sql: str, params: Tuple[Any, ...] = ()) -> List[Dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(self._adapt_sql(sql), params).fetchall()
            return [dict(r) for r in rows]

    def _run_migrations(self) -> None:
        id_pk = "SERIAL PRIMARY KEY" if self.is_postgres else "INTEGER PRIMARY KEY AUTOINCREMENT"
        now_iso = datetime.now(timezone.utc).isoformat()

        ddl_statements = [
            f"""
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
            )
            """,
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
            """,
            """
            CREATE TABLE IF NOT EXISTS auth_sessions (
                token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            )
            """,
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
                updated_at TEXT NOT NULL
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS diagnosis_history (
                id {id_pk},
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
            """,
            f"""
            CREATE TABLE IF NOT EXISTS cached_videos (
                id {id_pk},
                crop_disease_key TEXT NOT NULL,
                title TEXT NOT NULL,
                url TEXT NOT NULL UNIQUE,
                thumbnail TEXT,
                channel TEXT,
                language TEXT,
                relevance TEXT,
                cached_at TEXT NOT NULL
            )
            """,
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
            """,
            """
            CREATE TABLE IF NOT EXISTS organic_methods (
                id TEXT PRIMARY KEY,
                name_en TEXT NOT NULL,
                name_te TEXT NOT NULL,
                category TEXT NOT NULL,
                evidence_level TEXT NOT NULL,
                source TEXT NOT NULL,
                payload_json TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS organic_ingredients (
                id SERIAL PRIMARY KEY,
                method_id TEXT NOT NULL,
                ingredient_name TEXT NOT NULL,
                ingredient_name_te TEXT NOT NULL,
                quantity TEXT NOT NULL,
                alternatives TEXT
            )
            """ if self.is_postgres else """
            CREATE TABLE IF NOT EXISTS organic_ingredients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                method_id TEXT NOT NULL,
                ingredient_name TEXT NOT NULL,
                ingredient_name_te TEXT NOT NULL,
                quantity TEXT NOT NULL,
                alternatives TEXT
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS preparation_steps (
                id SERIAL PRIMARY KEY,
                method_id TEXT NOT NULL,
                step_order INTEGER NOT NULL,
                step_te TEXT NOT NULL
            )
            """ if self.is_postgres else """
            CREATE TABLE IF NOT EXISTS preparation_steps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                method_id TEXT NOT NULL,
                step_order INTEGER NOT NULL,
                step_te TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS organic_crop_suitability (
                id SERIAL PRIMARY KEY,
                method_id TEXT NOT NULL,
                crop_name TEXT NOT NULL,
                suitable_stages TEXT NOT NULL
            )
            """ if self.is_postgres else """
            CREATE TABLE IF NOT EXISTS organic_crop_suitability (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                method_id TEXT NOT NULL,
                crop_name TEXT NOT NULL,
                suitable_stages TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS organic_video_references (
                id SERIAL PRIMARY KEY,
                method_id TEXT NOT NULL,
                video_query TEXT NOT NULL,
                verified_url TEXT,
                title TEXT
            )
            """ if self.is_postgres else """
            CREATE TABLE IF NOT EXISTS organic_video_references (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                method_id TEXT NOT NULL,
                video_query TEXT NOT NULL,
                verified_url TEXT,
                title TEXT
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS pesticide_products (
                id TEXT PRIMARY KEY,
                brand_name TEXT NOT NULL,
                manufacturer TEXT NOT NULL,
                active_ingredient TEXT NOT NULL,
                formulation TEXT NOT NULL,
                registration_valid INTEGER NOT NULL DEFAULT 1,
                source TEXT NOT NULL,
                last_verified_date TEXT NOT NULL,
                label_url TEXT
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS pesticide_label_claims (
                id SERIAL PRIMARY KEY,
                product_id TEXT NOT NULL,
                approved_dosage TEXT NOT NULL,
                water_quantity TEXT NOT NULL,
                application_method TEXT NOT NULL,
                growth_stage TEXT NOT NULL
            )
            """ if self.is_postgres else """
            CREATE TABLE IF NOT EXISTS pesticide_label_claims (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id TEXT NOT NULL,
                approved_dosage TEXT NOT NULL,
                water_quantity TEXT NOT NULL,
                application_method TEXT NOT NULL,
                growth_stage TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS crop_pest_mappings (
                id SERIAL PRIMARY KEY,
                product_id TEXT NOT NULL,
                crop_name TEXT NOT NULL,
                pest_or_disease TEXT NOT NULL
            )
            """ if self.is_postgres else """
            CREATE TABLE IF NOT EXISTS crop_pest_mappings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id TEXT NOT NULL,
                crop_name TEXT NOT NULL,
                pest_or_disease TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS pesticide_safety (
                product_id TEXT PRIMARY KEY,
                phi_days INTEGER NOT NULL,
                re_entry_interval TEXT NOT NULL,
                ppe_safety TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS source_verification (
                id SERIAL PRIMARY KEY,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                source_name TEXT NOT NULL,
                verified_date TEXT NOT NULL
            )
            """ if self.is_postgres else """
            CREATE TABLE IF NOT EXISTS source_verification (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                source_name TEXT NOT NULL,
                verified_date TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS recommendation_history (
                id SERIAL PRIMARY KEY,
                farmer_id TEXT NOT NULL,
                crop TEXT NOT NULL,
                disease_or_pest TEXT NOT NULL,
                growth_stage TEXT,
                organic_ids_json TEXT,
                chemical_ids_json TEXT,
                created_at TEXT NOT NULL
            )
            """ if self.is_postgres else """
            CREATE TABLE IF NOT EXISTS recommendation_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                farmer_id TEXT NOT NULL,
                crop TEXT NOT NULL,
                disease_or_pest TEXT NOT NULL,
                growth_stage TEXT,
                organic_ids_json TEXT,
                chemical_ids_json TEXT,
                created_at TEXT NOT NULL
            )
            """,
        ]

        with self.connect() as conn:
            for stmt in ddl_statements:
                conn.execute(stmt)
            existing = conn.execute(
                self._adapt_sql("SELECT version FROM schema_migrations WHERE version = ?"),
                ("001_m13_1_persistent_schema",),
            ).fetchone()
            if not existing:
                conn.execute(
                    self._adapt_sql(
                        "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)"
                    ),
                    ("001_m13_1_persistent_schema", now_iso),
                )
