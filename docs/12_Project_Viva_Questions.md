# 12. Easy Project Viva Questions & Answers (45 Questions)

1. **What is AI Rythu Mitra?**  
   It is an online, Telugu-first 3D conversational AI agricultural assistant and crop disease diagnosis app available on both Web and Android APK (`com.rythumitra.ai`).
2. **Why did we choose this project?**  
   To help Indian farmers diagnose crop diseases and get agricultural advice in natural spoken Telugu without needing to read complex English text.
3. **Who is the target user?**  
   Farmers who prefer speaking in Telugu and capturing leaf photos on their smartphones.
4. **Why Gemini Live instead of a normal text chatbot?**  
   Gemini Live (`gemini-4-live`) supports real-time bidirectional audio streaming and barge-in (interrupting mid-sentence), making it feel like a live phone call.
5. **What voice does Gemini Live use in this project?**  
   `Fola` (configured via `GEMINI_LIVE_VOICE` in `render.yaml`).
6. **What is FastAPI?**  
   A fast, modern Python web framework used in `app.py` and `voice_ws.py` for REST APIs, Pydantic validation, and WebSockets.
7. **Why did we choose FastAPI over Flask?**  
   FastAPI has native `async/await` support for WebSockets, automatic data validation with Pydantic, and high concurrency.
8. **What is a WebSocket (`/ws/voice`)?**  
   A persistent two-way TCP connection that lets the browser/Android app stream 16 kHz mic audio up and receive 24 kHz Gemini audio down simultaneously.
9. **What is PostgreSQL and why do we use it?**  
   An enterprise relational database hosted on Render (`DATABASE_URL`). Render's free web filesystem is ephemeral, so PostgreSQL ensures farmer accounts, profiles, and diagnosis history survive restarts.
10. **How does local development work without PostgreSQL?**  
    `DatabaseBackend` in `crop_diagnosis/db.py` automatically falls back to SQLite (`data/rythu_mitra.db`) when `DATABASE_URL` is not set.
11. **How are farmer passwords stored securely?**  
    Never in plain text. `crop_diagnosis/auth_store.py` hashes passwords using `PBKDF2-HMAC-SHA256` with `200,000` iterations and a 16-byte random salt per user.
12. **How are API endpoints protected?**  
    Protected routes use `Depends(get_current_user)` with a 30-day Bearer token stored in `auth_sessions`, scoping profiles and history to `user["id"]`.
13. **What is Three.js?**  
    A JavaScript WebGL library (`0.170.0`) used in `static/js/avatar-3d.js` to render our 3D human character in real time.
14. **What is a `.glb` file?**  
    Binary glTF 2.0 (`static/models/rythu-mitra.glb`, `42.7 MB`), a single self-contained 3D format holding geometry, textures, `133` bones, `52` morph targets, and `5` clips.
15. **What is Draco compression?**  
    Google's geometry compression used in `rythu-mitra.glb` and decoded locally via `static/vendor/three/draco/` WASM files for faster loading.
16. **What are ARKit blendshapes (morph targets)?**  
    `52` standardized facial deformation sliders (e.g., `jawOpen`, `mouthSmileLeft`, `browInnerUp`, `eyeBlinkLeft`) used to animate mouth shapes and emotions.
17. **How does Telugu lip sync work?**  
    `TeluguLipSyncEngine` (`static/js/telugu-lipsync.js`) maps Telugu characters to `13` viseme shapes and scales them with real-time `AnalyserNode` audio RMS and 3-band formants.
18. **Why does the mouth close during silence?**  
    When `isSpeakingState` is false or `smoothedRms < 0.012`, `TeluguLipSyncEngine` transitions smoothly back to the `SIL` (closed) viseme.
19. **How many emotion states does the avatar support?**  
    `24` emotions across Positive, Understanding, Thinking, and Communication categories, plus `neutral`, managed by `EmotionEngine` (`static/js/emotion-engine.js`).
20. **How does the 3-layer emotion architecture work?**  
    It separates `farmerEmotion` (what the farmer feels), `intention` (assistant's goal), and `primaryEmotion` (avatar expression), with a safe `neutral` fallback.
21. **Why did we disable hand and arm gestures?**  
    GLB arm clips caused severe jacket/shoulder mesh deformation on mobile, so Milestone 13.7.1+ locks the avatar to `Idle` and `7` verified body-only bones (`spine_01..03.x`, `neck.x`, `head.x`, `shoulder.l/r`).
22. **What caused 3D face flickering and how was it fixed?**  
    Three causes: GLB `Idle` morph tracks fighting `_updateMorphs()` (stripped), mobile 16-bit depth z-fighting on transparent eye/brow overlays (fixed with `near=0.35, far=15`, `highp`, `depthWrite=false`, `polygonOffset=-3`), and raw RMS jitter shaking the head (fixed with `_smoothSpeechEnergy` & `_smoothHeadPose`).
23. **How does crop image analysis work?**  
    `CropDiagnosisEngine` (`crop_diagnosis/analyzer.py`) runs Stage 1 quality checks (size, brightness, sharpness) via Pillow/NumPy, then sends a `768x768` JPEG to `gemini-3.5-flash-lite` with `knowledge_base.json` and `farmer_profile`.
24. **What happens if a user uploads a selfie or non-plant image?**  
    The Gemini Vision prompt explicitly instructs returning `diagnosis_state: "non_leaf"` and `"పంట గుర్తించబడలేదు"` instead of guessing a crop.
25. **How are treatments presented to the farmer?**  
    Separately as `organic_treatment_te`, `chemical_treatment_te`, `prevention_te`, and `irrigation_advice_te` in Telugu.
26. **How are reference videos fetched without fake links?**  
    `ReferenceVideoService` (`crop_diagnosis/videos.py`) searches YouTube and verifies every candidate URL using YouTube's `oembed` endpoint before caching and returning it.
27. **How does the farmer's profile get stored and used?**  
    Collected via the 2-step visual starter wizard and 11-question onboarding (`onboarding.js`), saved in `farmer_profiles`, and injected into both Gemini Live (`gemini_live.py`) and Gemini Vision (`analyzer.py`).
28. **How does the assistant greet the farmer by name?**  
    `voice_ws.py` ensures `user["farmer_name"]` is included in `session_memory.farmer_profile`, and `rythu-mitra-app.js` passes the registered name in the greeting prompt.
29. **How does the Android app work without Vite or React?**  
    It uses Vanilla ES Modules (`static/`) wrapped by **Capacitor 7** (`capacitor.config.json` -> `android_www/` -> `android/`).
30. **How does the Android APK communicate with the cloud backend?**  
    `static/index.html` and `static/js/auth-client.js` detect Capacitor runtime and route `/api/*` to `https://ai-rythu-mitra-backend.onrender.com` and `/ws/voice` to `wss://ai-rythu-mitra-backend.onrender.com/ws/voice`.
31. **Why did we create `VoiceBridgePlugin.java` and custom `MainActivity.java`?**  
    Android WebView blocks `getUserMedia` unless both Android runtime `RECORD_AUDIO`/`CAMERA` permissions and `BridgeWebChromeClient.onPermissionRequest()` are granted.
32. **What audio sample rates are used?**  
    Microphone capture is `16,000 Hz` 16-bit mono PCM; Gemini Live playback is `24,000 Hz` 16-bit mono PCM.
33. **What happens if the phone's hardware mic runs at 48 kHz?**  
    `VoiceAudioEngine._downsample()` downsamples from `captureCtx.sampleRate` to `16,000 Hz` before sending PCM16 bytes.
34. **What is barge-in and how does it work?**  
    When the farmer speaks (`rms >= 0.055` for 3 frames) while the avatar is talking, `VoiceAudioEngine` clears the playback queue (`clearPlaybackQueue`) and streams the farmer's audio to Gemini Live immediately.
35. **Why did voice sometimes freeze before, and how did we fix it?**  
    Idle WebSocket timeouts and stuck `PROCESSING` states were fixed with a `20s` WS `ping/pong` heartbeat, `10s` `_processingWatchdog`, and unbounded exponential reconnect.
36. **What is `AudioWorklet` and why keep a `ScriptProcessor` fallback?**  
    `AudioWorklet` runs mic PCM capture off the main UI thread for smooth 3D rendering; `ScriptProcessor` ensures compatibility on older WebViews.
37. **Why do `backend/`, `frontend/`, `models/`, and `training/` still exist in the repo?**  
    They are **legacy** artifacts from the original CropDoc project and Milestones 7–12 offline ML experiments, preserved for academic history while the active app runs online-only.
38. **What is `render.yaml`?**  
    Render's Infrastructure-as-Code Blueprint defining the free PostgreSQL database and Docker web service.
39. **Why is `GEMINI_API_KEY` never placed in JavaScript or the APK?**  
    To prevent key theft; only the FastAPI backend reads `GEMINI_API_KEY` from server environment variables.
40. **How do we verify the codebase automatically?**  
    `tests/test_milestone_13_8.py` runs 4 tests: GLB integrity/parity, JS syntax, Node unit tests (PCM16, queue, lip sync, emotion, zero-hand), and FastAPI `/api/health` & `/api/voice/status`.
41. **What are the current limitations of the project?**  
    (1) Requires active internet (online-only in Milestone 13+); (2) Render free tier sleeps after 15 minutes of inactivity (~30–60s cold start); (3) Lip sync is audio-envelope + Unicode viseme approximation rather than server phoneme timestamps; (4) Interactive 20-turn physical voice soak tests still require live human session testing.
42. **What is `crop_diagnosis/advisory.py`?**  
    Provides 6-stage crop lifecycle tips (before sowing to harvest) and rotation-safe next-crop planning in Telugu.
43. **How does diagnosis history prevent duplicate entries?**  
    `FarmerHistoryStore.save_diagnosis()` checks `farmer_id`, `image_hash` (SHA-256), `crop`, and `disease` before inserting.
44. **What is `SW` (`static/sw.js`) doing now?**  
    In online-only mode, it deletes legacy offline caches on activation so users always load the latest UI.
45. **How can a farmer change the backend server URL?**  
    In the Profile tab (`#tabProfile`), `setBackendBaseUrl()` saves a custom `https://` URL to `localStorage`.
