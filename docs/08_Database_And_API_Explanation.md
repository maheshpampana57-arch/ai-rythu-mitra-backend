# 8. Database & API Documentation

## 8.1 Dual Database Layer (`crop_diagnosis/db.py`)
- **Production**: Managed **PostgreSQL** on Render (`DATABASE_URL` environment variable via `psycopg[binary]`).
- **Local Development**: **SQLite** at `data/rythu_mitra.db`.
- `DatabaseBackend._adapt_sql()` converts `?` placeholders to `%s` for PostgreSQL, and `_run_migrations()` idempotently creates all 7 tables on startup.

## 8.2 Database Schema (`crop_diagnosis/db.py`)
| Table | Important Columns | Purpose | Related Tables |
|---|---|---|---|
| `schema_migrations` | `version` (PK), `applied_at` | Tracks applied DB schema migrations | None |
| `users` | `id` (PK), `farmer_name`, `phone_number` (UNIQUE), `email` (UNIQUE), `password_hash`, `created_at`, `updated_at` | Stores farmer login credentials (PBKDF2-SHA256) | `auth_sessions`, `farmer_profiles`, `diagnosis_history` |
| `auth_sessions` | `token` (PK), `user_id`, `created_at`, `expires_at` | Stores 30-day Bearer session tokens | `users` (`user_id`) |
| `farmer_profiles` | `user_id` (PK), `farmer_name`, `phone_number`, `village`, `mandal`, `district`, `main_crops`, `current_crop`, `land_size`, `soil_type`, `irrigation_method`, `crop_stage`, `farming_experience`, `treatment_preference`, `onboarding_completed` | Stores 11-question onboarding & farm details for AI personalization | `users` (`user_id`) |
| `diagnosis_history` | `id` (PK), `farmer_id`, `image_hash`, `image_ref`, `crop`, `disease`, `class_name`, `confidence_percent`, `severity`, `diagnosis_state`, `symptoms`, `treatment_json`, `prevention`, `selected_treatment`, `follow_up_notes`, `condition_trend`, `mode`, `created_at` | Stores farmer-isolated crop scan results & treatment choices | `users` (`farmer_id`) |
| `cached_videos` | `id` (PK), `crop_disease_key`, `title`, `url` (UNIQUE), `thumbnail`, `channel`, `language`, `relevance`, `cached_at` | Caches verified YouTube oEmbed agricultural extension videos | None (keyed by `crop_disease_key`) |
| `crop_profiles` | `farmer_id` (PK), `crop_name`, `variety`, `sowing_date`, `field_size`, `soil_type`, `irrigation_method`, `current_stage`, `location_district`, `updated_at` | Legacy/auxiliary crop-profile schema table | `users` (`farmer_id`) |

## 8.3 Complete REST API & WebSocket Endpoints

| Endpoint | Method | Purpose | Input | Output | Source File |
|---|---|---|---|---|---|
| `/api/ping` | `GET` | Lightweight connectivity check | None | `{"ok": true, "online_only": true}` | `app.py` |
| `/api/health` | `GET` | Server, Gemini & DB health | None | `status`, `online_only`, `gemini_configured`, `vision_model`, `database_backend`, `persistent_storage` | `app.py` |
| `/api/classes` | `GET` | List KB disease classes | None | `{"classes": [...], "count": N}` | `app.py` |
| `/api/auth/register` | `POST` | Register new farmer account | `farmer_name`, `phone_number`, `password`, `confirm_password`, `email?` | `success`, `token`, `user`, `profile` | `app.py` |
| `/api/auth/login` | `POST` | Login with phone/email | `identifier`, `password` | `success`, `token`, `user`, `profile` | `app.py` |
| `/api/auth/forgot-password` | `POST` | Reset account password | `phone_number`, `new_password`, `email?` | `success`, `message` | `app.py` |
| `/api/auth/logout` | `POST` | Invalidate current token | Bearer token | `{"success": true}` | `app.py` |
| `/api/auth/me` | `GET` | Restore session & profile | Bearer token | `success`, `user`, `profile` | `app.py` |
| `/api/farmer/profile` | `GET` | Fetch farmer profile | Bearer token | `success`, `profile` | `app.py` |
| `/api/farmer/profile` | `POST` / `PUT` | Save/update onboarding profile | Bearer token + `FarmerProfilePayload` | `success`, `profile` | `app.py` |
| `/api/farmer/profile` | `DELETE` | Delete account & user data | Bearer token | `success`, `message` | `app.py` |
| `/predict` | `POST` | Online 3-stage Gemini Vision scan | Bearer token + `file` + `crop_hint?` | `image_quality`, `crop_identification`, `comparison`, `prediction` | `app.py` |
| `/api/diagnosis/save` | `POST` | Save diagnosis record | Bearer token + `image_hash`, `prediction` | `success`, `id` | `app.py` |
| `/api/diagnosis/history` | `GET` | Get farmer's scan history | Bearer token + `crop?`, `limit?` | `farmer_id`, `count`, `history` | `app.py` |
| `/api/diagnosis/treatment-choice` | `POST` | Save farmer's chosen treatment | Bearer token + `record_id`, `selected_treatment`, `follow_up_notes?` | `{"success": bool}` | `app.py` |
| `/api/diagnosis/videos` | `GET` | Fetch verified YouTube videos | `crop`, `disease` | `mode`, `videos`, `note_te` | `app.py` |
| `/api/advisory/lifecycle` | `GET` | 6-stage crop care guide | `crop` | `crop`, `crop_te`, `stages` | `app.py` |
| `/api/advisory/next-crop` | `POST` | Crop-rotation planner | `previous_crop`, `soil_type`, `water_availability`, `season` | Rotation recommendations in Telugu | `app.py` |
| `/api/voice/status` | `GET` | Gemini Live readiness status | None | `provider`, `model`, `voice`, `has_api_key`, `ready`, `online_only` | `voice_ws.py` |
| `/api/ai/chat` | `POST` | Text fallback via Gemini | `text`, `farmer_profile?`, `history` | `mode`, `model`, `telugu_text` | `voice_ws.py` |
| `/api/voice/explain-diagnosis` | `POST` | Concise Telugu summary | `prediction`, `farmer_profile?` | `{"telugu_text": ...}` | `voice_ws.py` |
| `/ws/voice` | `WebSocket` | Live bidirectional voice bridge | `?token=`, 16k PCM + JSON frames | 24k PCM + JSON events | `voice_ws.py` |
| `/` & `/sw.js` | `GET` | Serve web app & SW cleanup | None | `static/index.html`, `static/sw.js` | `app.py` |
