# 10. Complete End-to-End Data Flows

## Flow 1: Android App -> Frontend -> FastAPI -> Gemini Live -> Speaker
1. `MainActivity.java` loads `android_www/index.html` inside Capacitor WebView.
2. `rythu-mitra-app.js` calls `VoiceBridge.getEnvironment()` (`VoiceBridgePlugin.java`), unlocks `AudioContext`, and starts 16 kHz capture in `VoiceAudioEngine` (`static/js/voice-audio.js`).
3. `RythuMitraApp._connectGeminiLive()` opens `wss://ai-rythu-mitra-backend.onrender.com/ws/voice?token=<bearer>`.
4. `voice_ws.py` validates the token via `AuthAndProfileStore.validate_session()`, loads `farmer_profile` (with registered `farmer_name`), and connects `GeminiLiveProvider` (`voice_providers/gemini_live.py`) to Google Gemini Live (`gemini-4-live`, voice `Fola`).
5. User mic 16 kHz PCM chunks stream over WS -> `GeminiLiveProvider.send_audio()` -> Gemini Live -> 24 kHz PCM chunks stream back -> `VoiceAudioEngine.enqueuePcm24k()` -> Android speaker.

## Flow 2: Camera / Gallery -> Crop Image -> Diagnosis -> Treatment
1. Farmer taps camera/gallery in `#tabDiagnosis` (`static/index.html`).
2. `rythu-mitra-app.js` compresses/uploads the image via `authFetch('/predict', FormData)` with Bearer token.
3. `app.py` validates MIME type, `<= 5 MB`, and Pillow `Image.verify()`, then calls `CropDiagnosisEngine.run_diagnosis()` (`crop_diagnosis/analyzer.py`).
4. Stage 1 checks image quality; Stages 2 & 3 call `gemini-3.5-flash-lite` with `knowledge_base.json` classes and `farmer_profile` context.
5. `FarmerHistoryStore.compare_with_previous()` computes the trend, and `app.py` returns Telugu symptoms, organic/chemical treatments, and prevention. `GET /api/diagnosis/videos` fetches oEmbed-verified YouTube videos (`crop_diagnosis/videos.py`).

## Flow 3: Farmer Registration -> Authentication -> PostgreSQL
1. Farmer submits registration in `#authView` -> `registerAccount()` (`static/js/auth-client.js`) -> `POST /api/auth/register` (`app.py`).
2. `AuthAndProfileStore.register_user()` (`crop_diagnosis/auth_store.py`) normalizes the 10-digit phone, hashes password with PBKDF2-HMAC-SHA256 (`200,000` iterations), inserts into `users` and `farmer_profiles` via `DatabaseBackend` (`crop_diagnosis/db.py`), and creates a 30-day token in `auth_sessions`.

## Flow 4: 3D Model Loading -> Three.js -> Emotion Engine -> Lip Sync
1. `RythuAvatar3D.init()` (`static/js/avatar-3d.js`) creates `WebGLRenderer`, `PerspectiveCamera(30, aspect, 0.35, 15)`, preloads `DRACOLoader`, and loads `static/models/rythu-mitra.glb`.
2. Morph tracks are stripped from clips, face overlay meshes get `depthWrite=false` + `polygonOffset=-3`, and `7` body-only bones are bound.
3. On each `output_transcript`, `EmotionEngine.analyze()` (`static/js/emotion-engine.js`) selects `farmerEmotion`, `intention`, and `primaryEmotion` + `BodyLanguageEngine` posture (`static/js/gesture-engine.js`), while `TeluguLipSyncEngine.update()` (`static/js/telugu-lipsync.js`) drives mouth blendshapes from live `AnalyserNode` audio bands.

## Flow 5: Website -> Backend -> Database
Browser loads `https://ai-rythu-mitra-backend.onrender.com/` (`app.py serve_root()`), uses same-origin `fetch()` and `wss://` to FastAPI, which reads/writes Render PostgreSQL via `DatabaseBackend`.
