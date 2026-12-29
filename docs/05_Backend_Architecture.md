# 5. Backend Architecture (`app.py`, `crop_diagnosis/`, `voice_ws.py`)

## 5.1 FastAPI Initialization (`app.py`)
`app.py` loads `.env`, reads `knowledge_base.json`, and instantiates:
- `CropDiagnosisEngine(knowledge_base)`
- `AuthAndProfileStore()` (wraps `DatabaseBackend`)
- `FarmerHistoryStore()` (wraps `DatabaseBackend`)
- `ReferenceVideoService(history_store)`
- `init_voice_router(knowledge_base, auth_store)` + `app.include_router(voice_router)`
- Static mount `/static` -> `static/` and root `/` -> `static/index.html`.

## 5.2 Authentication & Security (`crop_diagnosis/auth_store.py`)
- **Password Hashing**: `PBKDF2-HMAC-SHA256` with `200,000` iterations and a unique 16-byte random salt per user; verified with constant-time `hmac.compare_digest`.
- **Sessions**: Cryptographically random `secrets.token_urlsafe(32)` Bearer tokens stored in `auth_sessions` with a 30-day UTC expiration.
- **Protected Endpoints**: `get_current_user` extracts `Authorization: Bearer <token>` and validates against `auth_sessions`; unauthorized requests return `HTTP 401`. All profile and diagnosis history queries are scoped to `user["id"]`.

## 5.3 Three-Stage Online Crop Diagnosis (`crop_diagnosis/analyzer.py`)
1. **Validation (`app.py /predict`)**: Verifies `image/*` MIME type, `<= 5 MB` file size, and Pillow `Image.verify()`.
2. **Stage 1 (`stage1_assess_image_quality`)**: Computes dimensions, brightness, and edge sharpness (`ImageFilter.FIND_EDGES`).
3. **Stage 2 & 3 (`analyze_online_gemini`)**: Resizes to max `768x768` JPEG and sends to `gemini-3.5-flash-lite` with the farmer's profile context and strict JSON schema rules (rejects non-plant images as `non_leaf`, avoids guessing disease from profile alone, returns Telugu symptoms, organic/chemical treatments, prevention, and irrigation advice).
4. **Trend Comparison**: `FarmerHistoryStore.compare_with_previous()` compares the new scan with the farmer's previous scan of the same crop (`improved`, `worse`, `unchanged`, `new_condition`, or `first_scan`).

## 5.4 Error Handling
- Missing `GEMINI_API_KEY` -> `HTTP 503` on `/predict` or `provider_unavailable` JSON on `/ws/voice`.
- Diagnosis timeout (`>25s`) -> `HTTP 504`.
- Upstream Gemini error -> `HTTP 502` or WS `error` event.
