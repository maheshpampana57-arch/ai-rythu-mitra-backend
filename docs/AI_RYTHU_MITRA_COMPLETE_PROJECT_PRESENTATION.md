# AI Rythu Mitra — 10-Minute Academic Project Presentation Speech

Good morning respected Head of Department, project guide, and faculty members. Today I am presenting our final-year project, **AI Rythu Mitra — A Real-Time 3D Telugu Conversational AI Agricultural Assistant and Crop Disease Diagnosis Platform**.

---

## 1. Problem Statement & Motivation (1.5 Minutes)
In India, millions of farmers rely on timely agricultural guidance to protect their crops from pests and diseases. However, most existing digital farming tools have three major barriers:
1. They are text-heavy and primarily in English.
2. Traditional chatbots feel robotic and require typing after every question.
3. Many disease-detection apps only print a label without considering the farmer's soil type, irrigation method, crop stage, or organic vs. chemical preference.

To solve this, we built **AI Rythu Mitra**—a **Telugu-first, voice-first 3D human assistant** available on both **Web** and **Android APK**, powered by **FastAPI**, **Google Gemini Live**, **Gemini Vision**, **Three.js**, and **PostgreSQL**.

---

## 2. System Architecture Overview (2 Minutes)
Our system has four main layers:
1. **Presentation Layer (`static/` + `android/`)**: Built with HTML5, CSS3, and Vanilla JavaScript ES Modules, wrapped into a native Android APK (`com.rythumitra.ai`) using **Capacitor 7**, with custom Java classes `MainActivity.java` and `VoiceBridgePlugin.java` for runtime microphone and camera permissions.
2. **3D Human Avatar & Behavior Layer (`avatar-3d.js`, `emotion-engine.js`, `gesture-engine.js`, `telugu-lipsync.js`)**: Renders a Blender-exported glTF binary model (`rythu-mitra.glb`) with `133` bones and `52` ARKit facial blendshapes using **Three.js 0.170.0** and local **Draco WASM** decoding.
3. **Real-Time Voice & Backend Layer (`app.py`, `voice_ws.py`, `voice_providers/gemini_live.py`, `crop_diagnosis/`)**: A Python **FastAPI** server exposing REST endpoints and a bidirectional `/ws/voice` WebSocket bridged to **Gemini Live (`gemini-4-live`, voice `Fola`)** and **Gemini Vision (`gemini-3.5-flash-lite`)**.
4. **Persistence & Cloud Layer (`crop_diagnosis/db.py`, `render.yaml`, `Dockerfile`)**: Hosted on **Render** with a managed **PostgreSQL** database (with automatic SQLite fallback for local development).

---

## 3. Live Voice & Barge-In Engineering (2 Minutes)
When the farmer speaks in Telugu, `VoiceAudioEngine` captures `16 kHz` mono audio using an `AudioWorklet` processor (with a `ScriptProcessor` fallback for older WebViews) and streams 16-bit PCM frames over WebSockets to `/ws/voice`. Gemini Live processes the audio with our agricultural system instruction and streams back `24 kHz` PCM audio, which is played gaplessly through a `220 ms` Web Audio jitter buffer.

Importantly, we implemented **real-time barge-in**: if the farmer interrupts while the assistant is speaking, `VoiceAudioEngine` clears the playback queue within ~120 ms and forwards the new speech directly to Gemini Live, just like a natural phone call. We also added a 20-second WebSocket `ping/pong` heartbeat and a 10-second processing watchdog so the conversation never stalls silently.

---

## 4. 3D Avatar, Emotions & Flicker Elimination (1.5 Minutes)
To make the avatar look natural and trustworthy:
- We implemented **24 context-aware emotions** in `EmotionEngine`, separating the farmer's emotional state, the assistant's intention, and the displayed facial expression.
- We mapped Telugu Unicode characters and real-time `AnalyserNode` 3-band spectral energy to **13 ARKit visemes** for accurate lip sync, closing cleanly to silence (`SIL`).
- We **disabled all hand and arm gestures** and bound only **7 verified body-only bones** (`spine_01.x` to `head.x`, `shoulder.l/r`), eliminating unnatural mesh deformation.
- We eliminated mobile 3D flickering by stripping conflicting morph tracks from the `Idle` clip, tightening camera depth clipping (`0.35` to `15`) with `highp` precision and `polygonOffset` on eye/brow overlays, and applying low-pass damping on speaking head motion.

---

## 5. Crop Diagnosis, Onboarding & Security (1.5 Minutes)
On first login, farmers complete a **2-step visual starter wizard** (farming type and popular crops) followed by an **11-question Telugu voice interview**. All credentials are hashed with **PBKDF2-HMAC-SHA256 (200,000 iterations)** and protected by 30-day Bearer tokens.

When a farmer uploads a leaf photo to `/predict`, `CropDiagnosisEngine` checks image quality (resolution, brightness, sharpness) and calls `gemini-3.5-flash-lite` with the farmer's profile context. It rejects non-plant images, compares against previous scans in PostgreSQL, separates **organic** and **chemical** treatments in Telugu, and fetches oEmbed-verified YouTube extension videos.

---

## 6. Verification & Conclusion (1.5 Minutes)
We validated our work with:
- An automated 4-part test suite (`tests/test_milestone_13_8.py`) verifying GLB integrity, JS syntax, PCM16/lip-sync/emotion/zero-hand logic, and FastAPI routes (`4/4 PASS`).
- Live Render cloud verification (`GET /api/health`, `/api/auth/register`, `/ws/voice` audio & registered-name Telugu greeting).
- Physical **Infinix X6731** Android APK verification via ADB WebView DevTools (`loaded: true`, `boundBoneCount: 7`, `24/24` emotions, `14/14` Telugu phrases, `0` Logcat errors, and smooth talking-state head damping).

In conclusion, **AI Rythu Mitra** demonstrates how real-time multimodal voice AI, 3D graphics, and cloud persistence can bridge the agricultural knowledge gap in a farmer's native language. Thank you, and I am ready for your questions.
