# 6. Gemini Live Real-Time Voice Architecture

## 6.1 End-to-End Audio Pipeline
`Microphone (16 kHz)` -> `VoiceAudioEngine` (`AudioWorklet` / `ScriptProcessor`) -> `Int16 PCM` -> `WebSocket /ws/voice` -> `GeminiLiveProvider` (`gemini-4-live`, `v1beta`) -> `24 kHz Int16 PCM` -> `AudioContext` Jitter Buffer (`220 ms`) -> `Speaker` + `AnalyserNode` -> `TeluguLipSyncEngine`.

## 6.2 Microphone Capture & Barge-In (`static/js/voice-audio.js`)
- Requests `getUserMedia` with `channelCount: 1`, `echoCancellation: true`, `noiseSuppression: true`, `autoGainControl: true` (with `{ audio: true }` fallback).
- Uses an inline Blob `AudioWorklet` (`pcm-capture-processor`, 640 samples = 40 ms at 16 kHz), falling back to `ScriptProcessor(2048, 1, 1)` if needed, and downsamples if hardware runs at 44.1/48 kHz.
- **Real-Time Barge-In (Milestone 13.9 Fix)**: `suppressMicWhileSpeaking = false` and `bargeInThreshold = 0.055` (`3` consecutive frames ≈ `120 ms`). When the user speaks over the assistant, `clearPlaybackQueue(true)` immediately stops all scheduled `AudioBufferSourceNode`s, resets lip sync, and streams the user's audio to Gemini Live.

## 6.3 Playback & Spectral Lip-Sync Meter
-Incoming 24 kHz Int16 LE PCM frames are converted to `Float32Array` and scheduled gaplessly on `playCtx` (`initialJitterSec = 0.220`, `recoveryJitterSec = 0.045`).
- `AnalyserNode` (`fftSize = 256`) computes real-time time-domain RMS and 3 frequency bands (`low`, `mid`, `high`) on every `requestAnimationFrame`, driving both the waveform canvas and `TeluguLipSyncEngine`.

## 6.4 WebSocket Stability & Recovery (`static/js/rythu-mitra-app.js`, `voice_ws.py`)
- **Keepalive**: Frontend sends `{"type": "ping"}` every `20s`; backend replies `{"type": "pong"}`.
- **Stuck-State Watchdog**: `10s` `_processingWatchdog` recovers from `PROCESSING` back to `LISTENING` if no turn arrives.
- **Auto-Reconnect**: Exponential backoff up to `10s`, restoring `farmer_profile` via `restore_context`.
- **Idle Loop Guard (`voice_providers/gemini_live.py`)**: `had_event` check prevents tight CPU spinning when `receive()` yields nothing.
- **Registered Name Personalization**: `voice_ws.py` ensures `user["farmer_name"]` is populated into `session_memory.farmer_profile`, and `RYTHU_MITRA_SYSTEM_INSTRUCTION` instructs Gemini to address the farmer by name in Telugu.
