# 4. Frontend Architecture (`static/`)

## 4.1 Startup & Platform Routing (`static/index.html`, `static/js/auth-client.js`)
1. When `index.html` loads inside Capacitor Android (`window.Capacitor` or `localhost` on non-8000 port), an inline bootstrap script intercepts `fetch()` and `WebSocket` calls to `/api`, `/predict`, and `/ws/voice` and routes them to `https://ai-rythu-mitra-backend.onrender.com` (or a custom URL saved in `localStorage.rythu_backend_url`).
2. `rythu-mitra-app.js` initializes `RythuMitraApp.init()`, unregisters legacy service workers, checks `/api/health`, unlocks WebView `AudioContext` on pointer/touch interaction, and restores any saved Bearer token via `GET /api/auth/me`.

## 4.2 Authentication & Onboarding Flow
- **Auth View (`#authView`)**: Supports Login (mobile/email + password), Registration (name, 10-digit mobile, optional email, password + confirm), and Forgot Password.
- **2-Step Visual Starter Wizard (`#starterWizardOverlay`)**: Shown on first login before the voice interview:
  - Step 1: Farming environment radio cards (`నా ఇంటి తోటలో పంటలు పండిస్తాను`, `నేను కుండీలలో పంటలు పండిస్తాను`, `నేను పొలాల్లో పంటలు పండిస్తాను`).
  - Step 2: 15-crop circular grid (`ప్రముఖ పంటలు`) with live removable selected badges (`×`).
- **11-Question Voice Interview (`#onboardingOverlay`, `static/js/onboarding.js`)**: Walks through `farmer_name`, `village`, `mandal_district`, `main_crops`, `current_crop`, `land_size`, `soil_type`, `irrigation_method`, `crop_stage`, `farming_experience`, and `treatment_preference`, then saves via `POST /api/farmer/profile`.

## 4.3 Dashboard, Crop Diagnosis, History & Videos
- **Tab 1 — Assistant (`#tabAssistant`)**: Full-screen 3D avatar stage, live Telugu transcript card, text input fallback (`POST /api/ai/chat` or WS `text`), Mute, Reconnect, and Quick Crop Scan.
- **Tab 2 — Crop Diagnosis (`#tabDiagnosis`)**: WebRTC camera (`#cameraVideo`) + rear-camera file input + gallery picker, preview box, and `POST /predict` upload. Displays crop identification, health/severity, organic & chemical treatments separately, and verified reference videos (`GET /api/diagnosis/videos`).
- **Tab 3 — My Farm (`#tabFarm`)**: Displays saved farm profile, 6-stage crop care lifecycle (`GET /api/advisory/lifecycle`), and crop-rotation planner (`POST /api/advisory/next-crop`).
- **Tab 4 — History (`#tabHistory`)**: Loads farmer-isolated scan history (`GET /api/diagnosis/history`) and records treatment selection (`POST /api/diagnosis/treatment-choice`).
- **Tab 5 — Profile (`#tabProfile`)**: Edit profile, change server URL, test connection, view Voice Diagnostics (`getDiagnostics()`), logout, or delete account.
