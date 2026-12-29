# 1. AI Rythu Mitra — Project Introduction

## 1.1 What is AI Rythu Mitra?
**AI Rythu Mitra** ("AI Farmer's Friend") is an online-first, Telugu-first, real-time 3D conversational agricultural assistant and crop disease diagnosis platform built for Indian farmers, available as both a **Responsive Web Application** and a **Native Android APK (Capacitor 7)**.

Instead of forcing a farmer to read dense English dashboards or type complex queries, AI Rythu Mitra presents a **human-like 3D agricultural assistant** rendered in the browser/WebView using **Three.js** and a **Blender-exported GLB character** (`static/models/rythu-mitra.glb`). Farmers can speak naturally in **Telugu** (or mixed Telugu–English) over a live bidirectional **Gemini Live** voice session, upload or capture crop leaf photos for **Gemini Vision** diagnosis, and receive personalized organic/chemical treatment plans, crop lifecycle advice, and verified YouTube extension videos.

## 1.2 Why Did We Build This Project?
1. **Language Barrier**: Most agricultural AI tools are English-centric. Farmers prefer speaking naturally in their mother tongue (**Telugu**).
2. **Trust & Human Presence**: A 3D human assistant with natural facial expressions (24 emotion states), subtle body language (12 body-only movements, zero unnatural hand gestures), and syllable-driven Telugu lip sync feels approachable and conversational.
3. **End-to-End Crop Care**: Farmers need more than a disease label—they need image quality checks, organic vs. chemical treatment options, crop rotation advice, and persistent history tied to their farm profile.
4. **Cross-Platform Access**: Farmers use Android smartphones in the field and desktop/mobile browsers at home. Both platforms connect to the same production FastAPI + PostgreSQL backend on Render.

## 1.3 Verified Repository & Build State
- **GitHub Repository**: `https://github.com/maheshpampana57-arch/ai-rythu-mitra-backend.git`
- **Upstream Base Repository (`origin`)**: `https://github.com/ManojAhire/plant-disease-project.git`
- **Current Local Branch**: `milestone-13.9-gemini-live-restore`
- **Synced Remote Branch**: `myorigin/milestone-13-modern-redesign` (`0` commits ahead / `0` commits behind)
- **Latest Verified Commit**: `0c961f6` (*Fix talking-state head shaking via low-pass speech energy & head-pose damping*)
- **Production Backend URL**: `https://ai-rythu-mitra-backend.onrender.com`
- **Total Tracked Files in Git**: `205` files (plus untracked/ignored runtime folders like `android_www/`, `.venv/`, `data/`).

## 1.4 Core Technology Stack
| Layer | Technology Used | Purpose |
|---|---|---|
| **Frontend UI** | HTML5, CSS3, Vanilla JS (ES Modules) | Responsive web UI + Capacitor WebView UI |
| **3D Avatar** | Three.js `0.170.0`, `GLTFLoader`, `DRACOLoader`, Blender `.glb` | Renders human avatar with 52 ARKit blendshapes & 133-bone rig |
| **Real-Time Voice** | WebSockets (`/ws/voice`), Web Audio API (`AudioWorklet` + `ScriptProcessor` fallback), Google Gemini Live (`gemini-4-live`, voice `Fola`) | 16 kHz mic PCM capture, 24 kHz PCM playback, barge-in |
| **Crop Vision AI** | Google Gemini Vision (`gemini-3.5-flash-lite`), Pillow, NumPy, `knowledge_base.json` | 3-stage image quality check, crop ID, disease & treatment |
| **Backend API** | Python `3.12`, FastAPI `>=0.110.0`, Uvicorn, Pydantic | REST APIs, WebSocket bridge, static file serving |
| **Database** | PostgreSQL (`psycopg[binary]`) on Render, SQLite (`data/rythu_mitra.db`) locally | Persistent users, 30-day sessions, farmer profiles, history |
| **Android App** | Capacitor `7.0.0`, Java (`MainActivity`, `VoiceBridgePlugin`), Gradle | Native APK (`com.rythumitra.ai`) with mic & camera permissions |
| **Cloud Hosting** | Docker + Render Blueprint (`render.yaml`) | Hosts FastAPI backend + managed PostgreSQL |
