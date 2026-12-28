import os
import struct
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Milestone138AutomatedTests(unittest.TestCase):
    def test_01_glb_integrity_and_parity(self):
        glb_web = os.path.join(ROOT, "static", "models", "rythu-mitra.glb")
        glb_and = os.path.join(ROOT, "android_www", "static", "models", "rythu-mitra.glb")
        self.assertTrue(os.path.exists(glb_web))
        self.assertTrue(os.path.exists(glb_and))
        self.assertEqual(os.path.getsize(glb_web), os.path.getsize(glb_and))
        with open(glb_web, "rb") as f:
            magic, version, length = struct.unpack("<4sII", f.read(12))
        self.assertEqual(magic, b"glTF")
        self.assertEqual(version, 2)
        self.assertGreater(length, 1_000_000)

    def test_02_js_syntax_checks(self):
        js_files = [
            "static/js/voice-audio.js",
            "static/js/telugu-lipsync.js",
            "static/js/emotion-engine.js",
            "static/js/gesture-engine.js",
            "static/js/avatar-3d.js",
            "static/js/rythu-mitra-app.js",
        ]
        for rel in js_files:
            res = subprocess.run(["node", "--check", os.path.join(ROOT, rel)], capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, f"Syntax error in {rel}: {res.stderr}")

    def test_03_js_audio_lipsync_emotion_body_unit_tests(self):
        node_script = r"""
globalThis.window = { isSecureContext: true };
globalThis.performance = { now: () => Date.now() };
import { VoiceAudioEngine } from './static/js/voice-audio.js';
import { TeluguLipSyncEngine, textToVisemes } from './static/js/telugu-lipsync.js';
import { EmotionEngine, EMOTIONS } from './static/js/emotion-engine.js';
import { BodyLanguageEngine } from './static/js/gesture-engine.js';

// 1. PCM16 conversion & downsampling
const va = new VoiceAudioEngine();
const pcm = va._floatTo16BitPCM(new Float32Array([0, 0.5, -0.5, 1.0, -1.0]));
if (pcm[0] !== 0 || pcm[3] !== 32767 || pcm[4] !== -32768) throw new Error('PCM16 conversion failed');
const ds = va._downsample(new Float32Array(480), 48000, 16000);
if (ds.length !== 160) throw new Error('Downsample length failed: ' + ds.length);

// 2. Turn ordering & stale chunk drop
va.beginTurn(2);
va.enqueuePcm24k(new ArrayBuffer(64), 1);
if (va.metrics.droppedStaleChunks !== 1) throw new Error('Stale chunk not dropped');
va.clearPlaybackQueue(true);
if (va.currentTurnId !== 3 || va.isAssistantPlaying) throw new Error('Queue clear failed');

// 3. Telugu Lip Sync: articulation vs silence
const vis = textToVisemes('నమస్కారం');
if (vis.length < 3) throw new Error('Telugu textToVisemes failed');
const ls = new TeluguLipSyncEngine();
ls.enqueueText('ఆ');
let wOpen;
for (let i = 0; i < 6; i++) wOpen = ls.update(0.03, true, { rms: 0.12, low: 0.09, mid: 0.11, high: 0.04 });
if (wOpen.jawOpen < 0.25) throw new Error('Active speech jawOpen too small: ' + wOpen.jawOpen);
let wSil;
for (let i = 0; i < 20; i++) wSil = ls.update(0.05, false, { rms: 0, low: 0, mid: 0, high: 0 });
if (ls.currentViseme !== 'SIL' || wSil.jawOpen > 0.02) throw new Error('Silence did not close mouth');

// 4. Emotion Engine 3-layer separation + validation
const ee = new EmotionEngine();
if (EMOTIONS.length < 25) throw new Error('Missing emotion states');
const st1 = ee.analyze('నా పంట పాడైపోయింది');
if (st1.farmerEmotion !== 'distress' || st1.primaryEmotion !== 'empathy') throw new Error('Distress->empathy failed');
const st2 = new EmotionEngine().analyze('అలాగే', { geminiEmotion: 'not_valid_xyz' });
if (st2.primaryEmotion !== 'neutral') throw new Error('Invalid geminiEmotion did not fallback to neutral');

// 5. BodyLanguageEngine zero-hand check
const bl = new BodyLanguageEngine();
const pose = bl.update(0.03, 1.0, 0.2);
const forbidden = ['hand', 'wrist', 'elbow', 'finger', 'arm'];
for (const k of Object.keys(pose)) {
  if (forbidden.some(f => k.toLowerCase().includes(f))) throw new Error('Forbidden hand/arm key: ' + k);
}
console.log('NODE_UNIT_TESTS_PASS');
"""
        res = subprocess.run(
            ["node", "--input-type=module", "-e", node_script],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0, f"Node unit tests failed:\n{res.stdout}\n{res.stderr}")
        self.assertIn("NODE_UNIT_TESTS_PASS", res.stdout)

    def test_04_fastapi_health_and_voice_status(self):
        sys.path.insert(0, ROOT)
        from fastapi.testclient import TestClient
        from app import app
        client = TestClient(app)
        r1 = client.get("/api/health")
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.json().get("status"), "ok")
        r2 = client.get("/api/voice/status")
        self.assertEqual(r2.status_code, 200)
        self.assertTrue(r2.json().get("online_only"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
