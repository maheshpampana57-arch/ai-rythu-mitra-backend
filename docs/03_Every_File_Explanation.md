# 3. Every File Explanation (Complete Tracked Inventory — 205 Files)

This document explains **every single tracked file** in the repository (`git ls-files`, 205 files total), grouped cleanly so you can answer any professor's question file-by-file during your viva.

---

## PART A — ROOT APPLICATION & CONFIGURATION FILES

### FILE NAME: `app.py`
**Exact relative path:** `app.py`
1. **What is this file?** The main Python FastAPI server entry point.
2. **Why did we create it?** To unify the website frontend, authentication, PostgreSQL profiles, Gemini Vision diagnosis, and Gemini Live WebSocket into one server.
3. **Main responsibility:** Initializes FastAPI, CORS, `knowledge_base.json`, `CropDiagnosisEngine`, `AuthAndProfileStore`, `FarmerHistoryStore`, `ReferenceVideoService`, and mounts `voice_router` and `/static`.
4. **Important classes/functions:** `get_current_user` (Bearer token auth dependency), `ping()`, `health_check()`, `register()`, `login()`, `forgot_password()`, `logout()`, `auth_me()`, `get_farmer_profile()`, `update_farmer_profile()`, `delete_farmer_account()`, `predict()`, `save_diagnosis()`, `get_diagnosis_history()`, `update_treatment_choice()`, `get_reference_videos()`, `advisory_lifecycle()`, `advisory_next_crop()`, `serve_root()`, `serve_service_worker()`.
5. **Inputs:** HTTP requests (JSON payloads, `Authorization: Bearer <token>`, `multipart/form-data` images on `/predict`).
6. **Outputs:** JSON responses, HTML (`static/index.html`), and JS (`static/sw.js`).
7. **Imported/used by:** `uvicorn app:app`, `Dockerfile`, `Procfile`, `tests/test_milestone_13_8.py`.
8. **External libraries:** `fastapi`, `uvicorn`, `python-dotenv`, `Pillow`, `pydantic`.
9. **How it helps AI Rythu Mitra:** Acts as the central brain routing every user login, crop photo, and voice request.
10. **Status:** **Actively Used**.
11. **Real-world example:** Like a hospital reception desk that checks your patient ID, sends your X-ray to the specialist, and stores your report.

### FILE NAME: `voice_ws.py`
**Exact relative path:** `voice_ws.py`
1. **What is this file?** FastAPI WebSocket and voice REST router.
2. **Why did we create it?** To bridge browser/Android audio streams to Google Gemini Live and provide text chat fallback.
3. **Main responsibility:** Exposes `/api/voice/status`, `/api/ai/chat`, `/api/voice/explain-diagnosis`, and `/ws/voice`.
4. **Important functions:** `init_voice_router()`, `_profile_context_block()`, `voice_status()`, `online_ai_chat()`, `explain_diagnosis()`, `voice_websocket()` (runs bidirectional `upstream_receiver` task + incoming WS message loop).
5. **Inputs:** `?token=<bearer>` on WS connect, 16 kHz PCM binary frames, JSON control messages (`text`, `audio_stream_end`, `image`, `diagnosis_result`, `restore_context`, `ping`, `stop`).
6. **Outputs:** 24 kHz PCM binary audio chunks + JSON events (`ready`, `turn_start`, `turn_complete`, `interrupted`, `input_transcript`, `output_transcript`, `camera_request`, `pong`, `error`).
7. **Imported by:** `app.py`.
8. **External libraries:** `fastapi`, `pydantic`, `google-genai`, `asyncio`.
9. **Status:** **Actively Used**.
10. **Real-world example:** Like a live telephone switchboard connecting the farmer's phone directly to an agricultural expert.

### FILE NAME: `knowledge_base.json`
**Exact relative path:** `knowledge_base.json`
1. **What is this file?** Structured agricultural disease encyclopedia in JSON format.
2. **Main keys:** `"classes"` (list of crop-disease keys) and `"diseases"` (map of crop, disease name, symptoms, organic/chemical treatment, prevention).
3. **Used by:** `app.py`, `crop_diagnosis/analyzer.py`, `voice_providers/gemini_live.py` (`get_crop_disease_guidance` tool).
4. **Status:** **Actively Used**.

### FILE NAME: `Dockerfile`
**Exact relative path:** `Dockerfile`
1. **What is this file?** Container build recipe for Render deployment.
2. **Configuration:** Base `python:3.12-slim`, installs `libgomp1`, installs `requirements.txt`, copies `app.py`, `voice_ws.py`, `knowledge_base.json`, `voice_providers/`, `crop_diagnosis/`, `models/`, `static/`, exposes port `8000`, runs `uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}`.
3. **Status:** **Actively Used**.

### FILE NAME: `render.yaml`
**Exact relative path:** `render.yaml`
1. **What is this file?** Render Blueprint Infrastructure-as-Code manifest.
2. **Configuration:** Defines free PostgreSQL database `ai-rythu-mitra-db` and Docker web service `ai-rythu-mitra-backend` with `healthCheckPath: /api/health`, `DATABASE_URL` linked from DB, `GEMINI_API_KEY` (`sync: false`), `GEMINI_LIVE_MODEL=gemini-4-live`, `GEMINI_LIVE_VOICE=Fola`, `GEMINI_VISION_MODEL=gemini-3.5-flash-lite`.
3. **Status:** **Actively Used**.

### FILE NAME: `requirements.txt`
**Exact relative path:** `requirements.txt`
1. **What is it?** Python dependency list for production (`fastapi`, `uvicorn[standard]`, `Pillow`, `numpy`, `python-multipart`, `google-genai`, `python-dotenv`, `websockets`, `psycopg[binary]`).
2. **Status:** **Actively Used**.

### FILE NAME: `capacitor.config.json`, `package.json`, `package-lock.json`
1. **What are they?** Capacitor 7 Android wrapper configuration and Node dependency manifests.
2. **Key fields (`capacitor.config.json`):** `appId: "com.rythumitra.ai"`, `appName: "AI Rythu Mitra"`, `webDir: "android_www"`, `androidScheme: "http"`, `cleartext: true`, `allowMixedContent: true`.
3. **`package.json`:** Defines `"cap:sync": "npx cap sync android"` and `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` (`^7.0.0`). `package-lock.json` locks exact npm versions.
4. **Status:** **Actively Used**.

### FILE NAME: `.env.example`, `.gitignore`, `.dockerignore`, `.nojekyll`, `404.html`, `index.html`, `Procfile`, `vercel.json`, `pyproject.toml`, `create_model.py`, `LICENSE`, `README.md`, `DEPLOYMENT.md`, `DATASET_AND_MODEL_REPORT.md`, `MODEL_AUDIT.md`, `GITHUB_PAGES_SETUP.md`, and `AI_Rythu_Mitra_*_Report.pdf` (27 PDFs)
- **`.env.example`**: Template showing `GEMINI_API_KEY`, `GEMINI_LIVE_MODEL`, `GEMINI_LIVE_VOICE`, `GEMINI_VISION_MODEL`, `DATABASE_URL` (no secrets). **Active reference**.
- **`.gitignore` / `.dockerignore`**: Exclude `.venv`, `__pycache__`, `data/`, `android_www/`, `.env`, `node_modules/` from Git and Docker images. **Actively Used**.
- **`Procfile` / `vercel.json` / `.nojekyll` / `404.html` / root `index.html`**: Legacy Heroku/Vercel/GitHub Pages deployment configs from earlier milestones. **Legacy**.
- **`create_model.py` / `pyproject.toml`**: Early model creation helper and Python project metadata. **Legacy / Metadata**.
- **`LICENSE`, `README.md`, `DEPLOYMENT.md`, `DATASET_AND_MODEL_REPORT.md`, `MODEL_AUDIT.md`, `GITHUB_PAGES_SETUP.md`**: Project license, setup guides, and audit markdown docs. **Documentation**.
- **`AI_Rythu_Mitra_*.pdf` (27 files)**: Milestone technical and testing reports generated across Milestones 1 through 13.9. **Documentation**.

---

## PART B — `crop_diagnosis/` PACKAGE (ACTIVE BACKEND)

### FILE NAME: `crop_diagnosis/__init__.py`
Exports `AuthAndProfileStore`, `CropDiagnosisEngine`, `FarmerHistoryStore`, `ReferenceVideoService`, `get_crop_lifecycle`, `plan_next_crop` for `app.py`. **Actively Used**.

### FILE NAME: `crop_diagnosis/db.py`
1. **What is it?** Unified PostgreSQL + SQLite database adapter (`DatabaseBackend`).
2. **Important methods:** `_adapt_sql()` (converts `?` placeholders to `%s` for `psycopg`), `connect()` (context manager with auto commit/rollback), `execute()`, `insert_returning_id()`, `fetchone()`, `fetchall()`, `_run_migrations()` (creates `schema_migrations`, `users`, `auth_sessions`, `farmer_profiles`, `diagnosis_history`, `cached_videos`, `crop_profiles`).
3. **Status:** **Actively Used**.
4. **Real-world example:** Like a universal power adapter that lets the same SQL code run on Render PostgreSQL in the cloud and SQLite on a laptop.

### FILE NAME: `crop_diagnosis/auth_store.py`
1. **What is it?** Secure authentication, session, and farmer profile store (`AuthAndProfileStore`).
2. **Important functions:** `_normalize_phone()`, `_hash_password()` (PBKDF2-HMAC-SHA256, 200,000 iterations, random 16-byte salt), `_verify_password()` (`hmac.compare_digest`), `register_user()`, `login_user()`, `reset_password()`, `_create_session()` (30-day token), `validate_session()`, `logout_session()`, `get_user_by_id()`, `get_profile()`, `upsert_profile()`, `delete_account()`.
3. **Status:** **Actively Used**.

### FILE NAME: `crop_diagnosis/analyzer.py`
1. **What is it?** Online 3-stage Gemini Vision crop & disease diagnosis engine (`CropDiagnosisEngine`).
2. **Important functions:** `compute_image_hash()` (SHA-256), `stage1_assess_image_quality()` (checks width/height >= 120px, brightness >= 52, edge sharpness >= 8), `analyze_online_gemini()` (resizes to 768x768 JPEG, calls `gemini-3.5-flash-lite` with strict JSON schema & farmer profile context, retries once), `run_diagnosis()`.
3. **Status:** **Actively Used**.

### FILE NAME: `crop_diagnosis/history_store.py`
1. **What is it?** Persistent farmer diagnosis history & trend comparator (`FarmerHistoryStore`).
2. **Important functions:** `compare_with_previous()` (detects `improved`, `worse`, `unchanged`, `new_condition`, `first_scan` in Telugu), `save_diagnosis()` (deduplicates by `image_hash`), `get_history()`, `update_treatment_choice()`.
3. **Status:** **Actively Used**.

### FILE NAME: `crop_diagnosis/advisory.py`
1. **What is it?** Telugu 6-stage crop care lifecycle and rotation planner (`get_crop_lifecycle`, `plan_next_crop`).
2. **Covered crops:** Tomato, Chilli, Rice/Paddy, Cotton (with honest general fallback).
3. **Status:** **Actively Used**.

### FILE NAME: `crop_diagnosis/videos.py`
1. **What is it?** YouTube agricultural extension video finder & verifier (`ReferenceVideoService`).
2. **Important functions:** `get_videos_for_diagnosis()`, `_verify_oembed()` (verifies each YouTube link via `youtube.com/oembed` before returning), `_cache_video()`, `_get_cached()`.
3. **Status:** **Actively Used**.

---

## PART C — `voice_providers/` PACKAGE (ACTIVE VOICE AI)

### FILE NAME: `voice_providers/__init__.py` & `voice_providers/base.py`
- Defines the abstract `BaseVoiceProvider` interface and `VoiceEvent` dataclass (`ready`, `audio`, `input_transcript`, `output_transcript`, `turn_complete`, `interrupted`, `tool_call`, `go_away`, `error`). **Actively Used**.

### FILE NAME: `voice_providers/gemini_live.py`
1. **What is it?** Real-time bidirectional Gemini Live provider (`GeminiLiveProvider`, `SessionMemory`, `RYTHU_MITRA_SYSTEM_INSTRUCTION`).
2. **Important methods:** `connect()` (opens `v1beta` `client.aio.live.connect` with `Modality.AUDIO`, `PrebuiltVoiceConfig`, input/output transcription, and 4 tools: `open_crop_camera`, `get_crop_disease_guidance`, `get_crop_detection_result`, `get_farmer_diagnosis_history`), `send_audio()`, `send_audio_end()`, `send_text()`, `send_image()`, `send_tool_response()`, `receive_events()`, `close()`.
3. **Status:** **Actively Used**.

---

## PART D — `static/` ACTIVE FRONTEND, 3D AVATAR & AUDIO MODULES

### FILE NAME: `static/index.html`
1. **What is it?** Single-page application shell for both website and Android Capacitor APK.
2. **Structure:** Capacitor relative `/api` & `/ws/voice` URL router script, Three.js import map, Auth View (Login/Register/Forgot Password), App Shell (Top Header, 3D `#avatarStage`, `#starterWizardOverlay` 2-step visual wizard, `#onboardingOverlay` 11-question voice interview, `#tabAssistant`, `#tabDiagnosis`, `#tabFarm`, `#tabHistory`, `#tabProfile`, Bottom Nav, Modals).
3. **Status:** **Actively Used**.

### FILE NAME: `static/css/rythu-mitra.css`
1. **What is it?** Responsive emerald-themed stylesheet for desktop, mobile web, and Android APK, including full-screen 3D stage framing, glassmorphism transcript card, and white Plantix-style starter wizard cards/crop grid. **Actively Used**.

### FILE NAME: `static/js/rythu-mitra-app.js`
1. **What is it?** Main frontend orchestrator (`RythuMitraApp`).
2. **Responsibilities:** State machine (`INITIALIZING`, `GREETING`, `LISTENING`, `PROCESSING`, `SPEAKING`, `CAMERA_GUIDANCE`, `RESULT_EXPLANATION`, `RECONNECTING`, `ERROR`), auth session restore, 2-step visual starter wizard (`_startVisualStarterWizard`), 11-question onboarding (`_startOnboardingFlow`), WebSocket lifecycle with 20s `ping`/`pong` + 10s `_processingWatchdog` + 1.5s transcript deduplication + `visibilitychange` audio unlock, camera/gallery upload, and `getDiagnostics()`. **Actively Used**.

### FILE NAME: `static/js/auth-client.js`
1. **What is it?** REST & WebSocket URL helper and authentication client (`getBackendBaseUrl`, `getVoiceWsUrl`, `authFetch`, `loginAccount`, `registerAccount`, `resetPasswordAccount`, `restoreSession`, `saveFarmerProfile`, `testBackendConnection`). **Actively Used**.

### FILE NAME: `static/js/voice-audio.js`
1. **What is it?** Web Audio real-time capture & playback engine (`VoiceAudioEngine`, restored from Milestone 13.5.1 `0edd59b` with barge-in tuned in 13.9).
2. **Responsibilities:** 16 kHz mic capture via `AudioWorklet` (`pcm-capture-processor`) or `ScriptProcessor` fallback, VAD + barge-in (`bargeInThreshold=0.055`, `suppressMicWhileSpeaking=false`), 24 kHz jitter-buffered PCM playback, 3-band spectral analyzer for lip sync, `runMicTest()`, and `getMetrics()`. **Actively Used**.

### FILE NAME: `static/js/avatar-3d.js`
1. **What is it?** Three.js 3D human avatar controller (`RythuAvatar3D`).
2. **Responsibilities:** Initializes `WebGLRenderer` (`precision: 'highp'`, duplicate-renderer guard), `PerspectiveCamera(30, aspect, 0.35, 15)`, Draco-compressed GLB loading (`dracoLoader.preload()`, `loadDurationMs`), strips `.morphTargetInfluences` tracks from GLB clips, fixes face/brow/eye z-fighting (`depthWrite=false`, `polygonOffset=-3`), binds 7 body-only bones (`spine_01.x`..`head.x`, `shoulder.l/r`), runs `_animate()` loop with smoothed speech energy & head damping. **Actively Used**.

### FILE NAME: `static/js/emotion-engine.js`
1. **What is it?** 24-state context-aware Telugu emotion engine (`EmotionEngine`, `EMOTIONS`).
2. **Responsibilities:** 3-layer separation (`farmerEmotion`, `intention`, `primaryEmotion`), optional `geminiEmotion` validation, 6-turn history disambiguation, safe `neutral` fallback. **Actively Used**.

### FILE NAME: `static/js/gesture-engine.js`
1. **What is it?** Body-only posture engine (`BodyLanguageEngine`) implementing 10 posture targets + 12 subtle movements (breathing, weight shift, lean forward, straighten, etc.) with zero hand/arm targets. **Actively Used**.

### FILE NAME: `static/js/telugu-lipsync.js`
1. **What is it?** Telugu/English viseme + spectral lip-sync engine (`TeluguLipSyncEngine`, `textToVisemes`). Maps Telugu Unicode vowels/consonants to 13 ARKit viseme shapes (`SIL`, `AA`, `E`, `I`, `O`, `OO`, `U`, `MBP`, `FV`, `L`, `TD`, `KG`, `S`). **Actively Used**.

### FILE NAME: `static/js/onboarding.js`
1. **What is it?** 11-question conversational Telugu profile collector (`ConversationalOnboarding`, `ONBOARDING_QUESTIONS`). **Actively Used**.

### FILE NAME: `static/js/sw.js` & `static/manifest.json` & `static/logo.png` & `static/.nojekyll`
- `sw.js`: Online-only Service Worker cleanup (deletes legacy offline caches on activate). **Actively Used**.
- `manifest.json` & `logo.png`: PWA metadata and app icon. **Actively Used**.

### FILE NAME: `static/models/rythu-mitra.glb`
1. **What is it?** Binary glTF 2.0 3D human character exported from Blender (`42,709,312` bytes, 133 bones, 52 ARKit morph targets, 5 clips). **Actively Used**.

### FILE NAME: `static/vendor/three/*` (7 files)
- `three.module.js`, `GLTFLoader.js`, `DRACOLoader.js`, `BufferGeometryUtils.js`, `draco_decoder.js`, `draco_decoder.wasm`, `draco_wasm_wrapper.js`: Local bundled Three.js `0.170.0` + Draco WASM decoder for fast, offline-safe asset loading inside APK and web. **Actively Used**.

### Legacy Files in `static/`
- `static/cropdoc.html`, `static/css/style.css`, `static/js/app.js`, `static/js/app-farmer.js`, `static/js/online.js`, `static/js/preprocess.js`, `static/js/smart-upload.js`, `static/js/storage.js`, `static/models/group1-shard1of3.bin`..`3of3.bin`: Legacy standalone CropDoc / TF.js files retained for reference; **not used** by `static/index.html`.

---

## PART E — `android/` NATIVE CAPACITOR PROJECT (45 Tracked Files)

- `android/app/src/main/java/com/rythumitra/ai/MainActivity.java`: Registers `VoiceBridgePlugin`, sets `STREAM_MUSIC`, enables WebView DOM storage & autoplay, grants WebRTC `RESOURCE_AUDIO_CAPTURE` / `RESOURCE_VIDEO_CAPTURE` via `BridgeWebChromeClient`. **Actively Used**.
- `android/app/src/main/java/com/rythumitra/ai/VoiceBridgePlugin.java`: Capacitor native plugin exposing `getEnvironment()`, `requestMicPermission()`, `requestCameraPermission()`, `openAppSettings()`. **Actively Used**.
- `android/app/src/main/AndroidManifest.xml`: Declares `INTERNET`, `ACCESS_NETWORK_STATE`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `READ_MEDIA_IMAGES`, `FileProvider`. **Actively Used**.
- `android/build.gradle`, `android/app/build.gradle`, `android/app/capacitor.build.gradle`, `android/settings.gradle`, `android/capacitor.settings.gradle`, `android/variables.gradle`, `android/gradle.properties`, `android/app/proguard-rules.pro`, `android/gradlew`, `android/gradlew.bat`, `android/gradle/wrapper/*`, `android/.gitignore`, `android/app/.gitignore`: Gradle build system and Capacitor plugin wiring. **Actively Used**.
- `android/app/src/main/res/**` (26 PNG/XML files): Launcher icons, splash screens, `strings.xml`, `styles.xml`, `activity_main.xml`, `file_paths.xml`. **Actively Used**.
- `android/app/src/test/.../ExampleUnitTest.java` & `android/app/src/androidTest/.../ExampleInstrumentedTest.java`: Default Capacitor boilerplate test stubs. **Boilerplate**.

---

## PART F — `tests/`, `backend/`, `frontend/`, `models/`, `training/`, `.github/`

- `tests/test_milestone_13_8.py`: Automated 4-part test suite verifying GLB integrity/parity, JS syntax, Node ES-module unit tests (PCM16, downsampling, queue, lip sync, emotion, zero-hand), and FastAPI `/api/health` & `/api/voice/status`. **Actively Used**.
- `backend/*` (4 files: `app.py`, `requirements.txt`, `routes/predict.py`, `utils.py`): **Legacy** CropDoc backend.
- `frontend/*` (13 files: `package.json`, `vite.config.js`, `public/*`, `service-worker/sw.js`, `src/*`): **Legacy** Vite/TF.js frontend.
- `models/*` (8 files: `.pt`, `.onnx`, `.json`): **Legacy** local ML models from Milestones 7–11.
- `training/*` (23 files: `.py`, `.ipynb`, `requirements.txt`, `splits_*.json`, `reports/*`): **Legacy** dataset preparation, model training, ONNX export, and evaluation reports.
- `docs/system_design.png`: System architecture diagram image. **Documentation**.
