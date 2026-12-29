# 7. 3D Human Avatar & Emotion Architecture (`static/js/avatar-3d.js`)

## 7.1 Model & Renderer Setup
- **3D Model**: `static/models/rythu-mitra.glb` (`42.7 MB`, glTF 2.0, Draco-compressed, `133` skeleton bones, `52` ARKit facial morph targets across `22` morph meshes, `5` animation clips: `Idle`, `Head_Nod`, `Head_Tilt`, `Gesture_Explain`, `Gesture_Listening`).
- **Renderer**: `THREE.WebGLRenderer({ antialias: true, alpha: true, precision: 'highp', powerPreference: 'high-performance' })` with duplicate-renderer cleanup in `init()`, `SRGBColorSpace`, and `ACESFilmicToneMapping`.
- **Draco Loader**: `dracoLoader.setDecoderPath('/static/vendor/three/draco/')` with `dracoLoader.preload()` and `loadDurationMs` timing (~1.9s on Infinix X6731).

## 7.2 How Face Flickering & Talking Shaking Were Fixed
1. **Morph-Track Conflict**: The GLB `Idle` clip contained `.morphTargetInfluences` tracks that overwrote `EmotionEngine` and `TeluguLipSyncEngine` every frame. All loaded clips now strip tracks containing `morphTargetInfluences`.
2. **Mobile Depth Z-Fighting**: Overlapping transparent face meshes (`Female_Angled`, `CC_Base_EyeOcclusion`, `Eyelash`, `Std_Cornea_R/L`) z-fought on mobile 16-bit depth buffers. Fixed with `PerspectiveCamera(30, aspect, 0.35, 15)` (`precision: 'highp'`), `depthWrite = false`, `polygonOffset = true` (`-3`), and explicit `renderOrder`.
3. **Talking-State Head Shaking**: Raw syllable RMS spikes previously caused frame-to-frame head snapping. Added `_smoothSpeechEnergy` low-pass filter (`dt * 3.5`) and `_smoothHeadPose` damping (`dt * 6.0`).

## 7.3 Zero Hand Gestures & 7 Verified Body-Only Bones
- Only `Idle` is ever played (`STATE_CLIP_MAP`), keeping arms, elbows, wrists, hands, and fingers in a natural resting pose.
- Only `7` verified bones are bound: `spine_01.x`, `spine_02.x`, `spine_03.x`, `neck.x`, `head.x`, `shoulder.l`, `shoulder.r`.
- Before `mixer.update(dt)`, bound bones reset to `restQuaternions` so additive Euler offsets never accumulate or deform the jacket/neck mesh.
- `BodyLanguageEngine` (`static/js/gesture-engine.js`) drives `12` subtle body-only behaviors across `10` postures (`idle`, `listening`, `thinking`, `straighten`, `lean_forward`, `reassuring`, `shoulder_release`, `inclination`, `lowered`, `reaction`) + breathing and randomized weight shifts.

## 7.4 24-State Telugu Emotion Engine (`static/js/emotion-engine.js`)
- Separates **`farmerEmotion`**, **`intention`**, and **`primaryEmotion`** across `24` emotions (Positive: 7, Understanding: 6, Thinking: 5, Communication: 6) + `neutral`.
- Supports optional `geminiEmotion` validation against `EMOTIONS`, 6-turn history disambiguation, and safe `neutral` fallback.

## 7.5 Telugu Lip-Sync Controller (`static/js/telugu-lipsync.js`)
- Maps Telugu Unicode vowels/consonants (`textToVisemes`) to `13` viseme shapes (`SIL`, `AA`, `E`, `I`, `O`, `OO`, `U`, `MBP`, `FV`, `L`, `TD`, `KG`, `S`), blended with real-time `AnalyserNode` RMS + 3-band formants, closing to `SIL` during silence and dampening `mouthSmile*`/`mouthFrown*` when `jawOpen > 0.16`.
