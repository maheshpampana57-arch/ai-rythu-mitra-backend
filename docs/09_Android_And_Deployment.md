# 9. Android (Capacitor 7) & Cloud Deployment

## 9.1 Capacitor 7 Android Architecture (`android/`, `capacitor.config.json`)
- **App Package**: `com.rythumitra.ai` (`AI Rythu Mitra`)
- **Web Bundle**: `static/` is copied into `android_www/` and synced into `android/app/src/main/assets/public/` via `npx cap sync android`.
- **Origin & Routing**: Capacitor serves the local assets at `http://localhost` (`androidScheme: "http"`), while `static/index.html` and `static/js/auth-client.js` route all `/api/*`, `/predict`, and `/ws/voice` calls to `https://ai-rythu-mitra-backend.onrender.com` (`wss://...` for WebSockets).
- **Native Permissions (`AndroidManifest.xml`)**: `INTERNET`, `ACCESS_NETWORK_STATE`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `READ_MEDIA_IMAGES`, and `READ_EXTERNAL_STORAGE` (maxSdk 32).
- **Native Bridge (`MainActivity.java` + `VoiceBridgePlugin.java`)**:
  - `MainActivity` sets `AudioManager.STREAM_MUSIC`, `setMediaPlaybackRequiresUserGesture(false)`, and overrides `BridgeWebChromeClient.onPermissionRequest()` to grant `RESOURCE_AUDIO_CAPTURE` and `RESOURCE_VIDEO_CAPTURE` inside WebView once Android runtime permissions are granted.
  - `VoiceBridgePlugin` exposes `getEnvironment()`, `requestMicPermission()`, `requestCameraPermission()`, and `openAppSettings()` to JavaScript.
- **APK Build Command**:
  ```powershell
  npx cap sync android
  cd android
  .\gradlew.bat assembleDebug
  # Output: android/app/build/outputs/apk/debug/app-debug.apk
  ```

## 9.2 Cloud Deployment (`Dockerfile`, `render.yaml`)
- **Platform**: Render (`https://ai-rythu-mitra-backend.onrender.com`).
- **Blueprint (`render.yaml`)**:
  - Managed PostgreSQL database `ai-rythu-mitra-db` (`plan: free`) injects `DATABASE_URL` automatically into the web service.
  - Docker web service `ai-rythu-mitra-backend` (`plan: free`, `healthCheckPath: /api/health`) builds from `Dockerfile` (`python:3.12-slim`) and starts `uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}`.
- **Environment Variables**: `DATABASE_URL` (auto-linked), `GEMINI_API_KEY` (secret set in Render dashboard, never committed), `GEMINI_LIVE_MODEL=gemini-4-live`, `GEMINI_LIVE_VOICE=Fola`, `GEMINI_VISION_MODEL=gemini-3.5-flash-lite`.
- **HTTPS / WSS**: Render terminates TLS at the edge, providing `https://` for REST/Vision APIs and `wss://` for `/ws/voice`.
