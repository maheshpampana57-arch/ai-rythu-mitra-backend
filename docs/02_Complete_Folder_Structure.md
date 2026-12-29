# 2. Complete Folder Structure & Directory Audit

## 2.1 Complete Repository Tree (Tracked + Key Runtime Folders)
```text
RYTHU ANNA/
├── .github/workflows/          # GitHub Actions CI/Pages workflow (legacy static deploy)
├── android/                    # Native Capacitor 7 Android project (Gradle, Java, Manifest, res)
│   ├── app/src/main/java/com/rythumitra/ai/
│   │   ├── MainActivity.java
│   │   └── VoiceBridgePlugin.java
│   └── app/src/main/res/       # App icons, splash screens, XML configs
├── android_www/                # [Gitignored] Synced web bundle copied into Android APK assets
├── backend/                    # Legacy CropDoc backend folder from original repo
│   └── routes/
├── crop_diagnosis/             # Active Python package: DB, Auth, Vision AI, History, Advisory, Videos
├── data/                       # [Gitignored] Local SQLite fallback DB (rythu_mitra.db)
├── docs/                       # Architecture diagrams & Milestone 13.9 Viva Documentation
├── frontend/                   # Legacy Vite/TF.js frontend from original CropDoc repo
│   ├── public/models/
│   ├── service-worker/
│   └── src/{css,js}/
├── models/                     # Saved ML weights/ONNX/labels from Milestones 7–11 (legacy offline ML)
├── static/                     # ACTIVE web & Capacitor frontend served by FastAPI
│   ├── css/
│   ├── js/
│   ├── models/                 # 3D GLB avatar (rythu-mitra.glb) + legacy TF.js shards
│   └── vendor/three/           # Local Three.js + DRACOLoader + GLTFLoader + Draco WASM
├── tests/                      # Automated Python + Node unit tests
├── training/                   # ML training/evaluation scripts & reports (Milestones 7–12.1)
│   └── reports/
└── voice_providers/            # Active Python package for Gemini Live WebSocket provider
```

## 2.2 Folder-by-Folder Explanation

### 1. `.github/` (`.github/workflows/`)
1. **What is it?** GitHub Actions automation configuration folder.
2. **Why created?** Originally configured to deploy static files to GitHub Pages on pushes to `main`.
3. **Files**: `.github/workflows/deploy.yml`.
4. **Used by**: GitHub Actions CI runner.
5. **Connection**: Copies `static/*`, `.nojekyll`, and `404.html` into a Pages artifact.
6. **Essential?** No for Render/Android; **Legacy** from earlier static-site hosting.
7. **If missing?** Render deployment and Android APK still work normally; only automatic GitHub Pages publishing stops.

### 2. `android/`
1. **What is it?** The native Android Studio / Gradle project generated and managed by Capacitor 7.
2. **Why created?** To package AI Rythu Mitra as a native installable Android APK (`com.rythumitra.ai`) with runtime microphone/camera permissions.
3. **Files**: `MainActivity.java`, `VoiceBridgePlugin.java`, `AndroidManifest.xml`, `build.gradle`, `gradle.properties`, `res/` icons/splashes, Gradle wrapper.
4. **Used by**: Android Gradle build (`.\gradlew.bat assembleDebug`) and `npx cap sync android`.
5. **Connection**: Loads web assets copied from `android_www/` into `android/app/src/main/assets/public/` and bridges WebView JS to Android permissions via `VoiceBridgePlugin`.
6. **Essential?** **Yes** for the Android APK.
7. **If missing?** You cannot build the Android APK, though the FastAPI web app still runs.

### 3. `android_www/` *(Untracked / Gitignored Build Folder)*
1. **What is it?** Capacitor's `webDir` staging folder (`capacitor.config.json`).
2. **Why created?** Holds a clean copy of `static/` and `static/index.html` for `npx cap sync android`.
3. **Essential?** Required when running `npx cap sync android` to bundle frontend updates into the APK.

### 4. `backend/` *(Legacy)*
1. **What is it?** The earlier CropDoc FastAPI folder from the upstream repository (`ManojAhire/plant-disease-project`).
2. **Why created?** Used before the root `app.py` + `crop_diagnosis/` unified architecture replaced it.
3. **Files**: `backend/app.py`, `backend/requirements.txt`, `backend/routes/predict.py`, `backend/utils.py`.
4. **Used by**: Not imported by root `app.py` or `Dockerfile` (**Legacy**).
5. **If missing?** Active production server (`app.py`) and Android app are completely unaffected.

### 5. `crop_diagnosis/` *(Active Core Backend)*
1. **What is it?** The main Python business-logic package for database persistence, authentication, crop diagnosis, history, videos, and lifecycle advisory.
2. **Why created?** To cleanly separate domain modules from FastAPI route definitions in `app.py`.
3. **Files**: `__init__.py`, `db.py`, `auth_store.py`, `analyzer.py`, `history_store.py`, `advisory.py`, `videos.py`.
4. **Used by**: `app.py` and `voice_providers/gemini_live.py`.
5. **Essential?** **Yes** — critical for authentication, PostgreSQL, and crop diagnosis.
6. **If missing?** FastAPI fails to start (`ImportError`).

### 6. `docs/`
1. **What is it?** Project architecture and academic documentation folder.
2. **Why created?** Stores `system_design.png` and all Viva/presentation markdown documents (`01_*.md` to `13_*.md` and `AI_RYTHU_MITRA_COMPLETE_PROJECT_PRESENTATION.md`).
3. **Essential?** Not required at runtime, **essential** for academic review and developer onboarding.

### 7. `frontend/` *(Legacy)*
1. **What is it?** The original Vite + TensorFlow.js CropDoc frontend from the base repository.
2. **Why created?** Used in the initial plant-disease project before `static/` became the unified AI Rythu Mitra 3D UI.
3. **Files**: `package.json`, `vite.config.js`, `src/index.html`, `src/js/*`, `public/models/*`, `service-worker/sw.js`.
4. **Used by**: Not served by `app.py` (**Legacy**).
5. **If missing?** Active web app (`static/`) and Android app work normally.

### 8. `models/` *(Legacy Offline ML Artifacts)*
1. **What is it?** Stores PyTorch (`.pt`), ONNX (`.onnx`), and JSON class-label files trained in Milestones 7–11.
2. **Why created?** Built for offline crop/disease classification before Milestone 13 switched the active architecture to online-only Gemini Vision (`crop_diagnosis/analyzer.py`).
3. **Files**: `best_crop_mobilenetv3.pt`, `best_disease_mobilenetv3.pt`, `crop_classifier.onnx`, `disease_classifier.onnx`, `crop_classes.json`, `crop_labels.json`, `disease_classes.json`, `disease_labels.json`.
4. **Used by**: Copied into Docker image by `Dockerfile`, but **not loaded** by the active online-only `CropDiagnosisEngine`.
5. **If missing?** Active online Gemini Vision diagnosis continues to work.

### 9. `static/` *(Active Frontend & 3D Assets)*
1. **What is it?** The active web root served by FastAPI (`/` and `/static`) and synced to Android (`android_www/`).
2. **Why created?** Houses the modern emerald UI, 3D avatar engine, emotion/body/lip-sync controllers, Web Audio PCM engine, Three.js vendor files, and `rythu-mitra.glb`.
3. **Subfolders**: `static/css/`, `static/js/`, `static/models/`, `static/vendor/three/`.
4. **Essential?** **Yes** — without `static/`, neither the website nor the Android APK has a UI or 3D avatar.

### 10. `tests/`
1. **What is it?** Automated regression test suite.
2. **Files**: `tests/test_milestone_13_8.py`.
3. **Used by**: Developers / `python -m unittest`.
4. **If missing?** App runs, but automated verification of GLB, PCM16, lip sync, emotions, and FastAPI routes cannot run.

### 11. `training/` *(Legacy Training & Audit Reports)*
1. **What is it?** Dataset download, PyTorch training, ONNX/TFJS export scripts, and evaluation reports from Milestones 7–12.1.
2. **Subfolders**: `training/reports/` (confusion matrices, JSON/CSV evaluation logs).
3. **Used by**: Offline ML experimentation only (**Legacy** for current online-only runtime).

### 12. `voice_providers/` *(Active Real-Time Voice AI)*
1. **What is it?** Provider abstraction and Gemini Live WebSocket client package.
2. **Files**: `__init__.py`, `base.py`, `gemini_live.py`.
3. **Used by**: `voice_ws.py`.
4. **Essential?** **Yes** — powers real-time Telugu voice conversation.
5. **If missing?** `/ws/voice` and `/api/voice/status` fail on startup.
