/**
 * AI Rythu Mitra — Real-Time Voice Audio Engine
 * - Captures 16kHz 16-bit LE mono PCM from microphone with echoCancellation & VAD.
 * - Plays streaming 24kHz 16-bit LE mono PCM from Gemini Live with low-latency scheduling.
 * - Supports barge-in / interruption by clearing the playback queue immediately.
 */

const WORKLET_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this._buf = new Float32Array(640); // 40ms at 16kHz
        this._offset = 0;
    }
    process(inputs) {
        const input = inputs[0];
        if (input && input[0] && input[0].length > 0) {
            const ch = input[0];
            let i = 0;
            while (i < ch.length) {
                const copy = Math.min(ch.length - i, this._buf.length - this._offset);
                this._buf.set(ch.subarray(i, i + copy), this._offset);
                this._offset += copy;
                i += copy;
                if (this._offset >= this._buf.length) {
                    this.port.postMessage(this._buf.slice(0));
                    this._offset = 0;
                }
            }
        }
        return true;
    }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

export class VoiceAudioEngine {
    constructor(options = {}) {
        this.onPcmChunk = options.onPcmChunk || (() => {});
        this.onSpeechStart = options.onSpeechStart || (() => {});
        this.onSpeechEnd = options.onSpeechEnd || (() => {});
        this.onMicLevel = options.onMicLevel || (() => {});
        this.onAssistantLevel = options.onAssistantLevel || (() => {});
        this.onAssistantBands = options.onAssistantBands || (() => {});
        this.onBargeIn = options.onBargeIn || (() => {});
        this.onPlaybackEnded = options.onPlaybackEnded || (() => {});

        this.micStream = null;
        this.captureCtx = null;
        this.playCtx = null;
        this.analyser = null;
        this.workletNode = null;
        this.sourceNode = null;

        this.isMuted = false;
        this.isCapturing = false;
        this.suppressMicWhileSpeaking = true;

        // VAD & echo-safe barge-in parameters
        this.speechThreshold = 0.020;
        this.bargeInThreshold = 0.080;
        this.bargeInConsecutiveRequired = 4; // ~160ms sustained speech to prevent echo cutoffs
        this._bargeInFrames = 0;
        this.hangoverMs = 950;
        this.isSpeakingUser = false;
        this.lastSpeechAt = 0;
        this.lastAssistantAudioAt = 0;
        this.echoGuardMs = 400; // keep echo guard active 400ms after chunk ends

        // Playback scheduling & adaptive jitter buffer
        this.nextPlayTime = 0;
        this.activeSources = new Set();
        this.isAssistantPlaying = false;
        this._levelRaf = null;

        this.initialJitterSec = 0.220; // 220ms pre-buffer absorbs Gemini Live chunk jitter
        this.recoveryJitterSec = 0.045;
        this.currentTurnId = 0;
        this.isTurnActive = false;

        // Audio stability telemetry
        this.metrics = {
            chunksReceived: 0,
            chunksPlayed: 0,
            underrunCount: 0,
            droppedStaleChunks: 0,
            interruptionCount: 0,
            wsReconnectCount: 0,
            lastChunkIntervalMs: 0,
            lastUserSpeechEndAt: 0,
            lastResponseLatencyMs: 0,
            bufferDepthMs: 0,
        };
        this._lastChunkAt = 0;
    }

    async requestMicAndStart() {
        if (this.isCapturing) return true;

        this.micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
                channelCount: 1,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
            },
        });

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.captureCtx = new AudioCtx({ sampleRate: 16000 });
        if (this.captureCtx.state === 'suspended') {
            await this.captureCtx.resume();
        }

        this.sourceNode = this.captureCtx.createMediaStreamSource(this.micStream);

        if (this.captureCtx.audioWorklet) {
            const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
            const url = URL.createObjectURL(blob);
            await this.captureCtx.audioWorklet.addModule(url);
            URL.revokeObjectURL(url);

            this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm-capture-processor');
            this.workletNode.port.onmessage = (event) => {
                this._handleFloatSamples(event.data, this.captureCtx.sampleRate);
            };
            this.sourceNode.connect(this.workletNode);
            // Connect to silent gain to keep graph alive without feedback
            const zeroGain = this.captureCtx.createGain();
            zeroGain.gain.value = 0;
            this.workletNode.connect(zeroGain);
            zeroGain.connect(this.captureCtx.destination);
        } else {
            const processor = this.captureCtx.createScriptProcessor(2048, 1, 1);
            processor.onaudioprocess = (e) => {
                this._handleFloatSamples(e.inputBuffer.getChannelData(0), this.captureCtx.sampleRate);
            };
            this.sourceNode.connect(processor);
            const zeroGain = this.captureCtx.createGain();
            zeroGain.gain.value = 0;
            processor.connect(zeroGain);
            zeroGain.connect(this.captureCtx.destination);
            this.workletNode = processor;
        }

        this._ensurePlayContext();
        this.isCapturing = true;
        this._startAssistantMeter();
        return true;
    }

    ensurePlaybackOnly() {
        this._ensurePlayContext();
        this._startAssistantMeter();
    }

    _ensurePlayContext() {
        if (!this.playCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            this.playCtx = new AudioCtx({ sampleRate: 24000 });
            this.analyser = this.playCtx.createAnalyser();
            this.analyser.fftSize = 256;
            this.analyser.connect(this.playCtx.destination);
        }
        if (this.playCtx.state === 'suspended') {
            this.playCtx.resume().catch(() => {});
        }
    }

    _handleFloatSamples(floatSamples, inputSampleRate) {
        if (!this.isCapturing) return;

        if (this.isMuted) {
            this.onMicLevel(0);
            if (this.isSpeakingUser) {
                this.isSpeakingUser = false;
                this.onSpeechEnd();
            }
            return;
        }

        // Compute RMS energy for VAD & waveform
        let sumSq = 0;
        for (let i = 0; i < floatSamples.length; i++) {
            sumSq += floatSamples[i] * floatSamples[i];
        }
        const rms = Math.sqrt(sumSq / floatSamples.length);
        this.onMicLevel(Math.min(1, rms * 6));

        const now = performance.now();
        const echoProtected = this.isAssistantPlaying || (now - this.lastAssistantAudioAt < this.echoGuardMs);
        if (echoProtected) {
            if (this.suppressMicWhileSpeaking) {
                // Stop upstream mic capture while assistant is speaking to prevent feedback
                return;
            }
            if (rms >= this.bargeInThreshold) {
                this._bargeInFrames += 1;
                if (this._bargeInFrames >= this.bargeInConsecutiveRequired && !this.isSpeakingUser) {
                    this.lastSpeechAt = now;
                    this.isSpeakingUser = true;
                    this._bargeInFrames = 0;
                    this.clearPlaybackQueue(true);
                    this.onBargeIn();
                    this.onSpeechStart();
                }
            } else {
                this._bargeInFrames = 0;
            }
        } else {
            this._bargeInFrames = 0;
            if (rms >= this.speechThreshold) {
                this.lastSpeechAt = now;
                if (!this.isSpeakingUser) {
                    this.isSpeakingUser = true;
                    this.onSpeechStart();
                }
            } else if (this.isSpeakingUser && now - this.lastSpeechAt > this.hangoverMs) {
                this.isSpeakingUser = false;
                this.onSpeechEnd();
            }
        }

        // Downsample to 16kHz if browser ignored requested sampleRate
        const resampled = inputSampleRate === 16000
            ? floatSamples
            : this._downsample(floatSamples, inputSampleRate, 16000);

        const pcm16 = this._floatTo16BitPCM(resampled);
        this.onPcmChunk(pcm16.buffer);
    }

    _downsample(buffer, fromRate, toRate) {
        const ratio = fromRate / toRate;
        const newLength = Math.round(buffer.length / ratio);
        const result = new Float32Array(newLength);
        let offsetResult = 0;
        let offsetBuffer = 0;
        while (offsetResult < result.length) {
            const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
            let accum = 0;
            let count = 0;
            for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
                accum += buffer[i];
                count++;
            }
            result[offsetResult] = count > 0 ? accum / count : 0;
            offsetResult++;
            offsetBuffer = nextOffsetBuffer;
        }
        return result;
    }

    _floatTo16BitPCM(float32Array) {
        const out = new Int16Array(float32Array.length);
        for (let i = 0; i < float32Array.length; i++) {
            const s = Math.max(-1, Math.min(1, float32Array[i]));
            out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        return out;
    }

    beginTurn(turnId) {
        if (typeof turnId === 'number' && turnId > this.currentTurnId) {
            this.currentTurnId = turnId;
        }
        this.isTurnActive = true;
    }

    endTurn() {
        this.isTurnActive = false;
        if (this.activeSources.size === 0) {
            this.nextPlayTime = 0;
        }
    }

    markUserSpeechEnd() {
        this.metrics.lastUserSpeechEndAt = performance.now();
    }

    recordReconnect() {
        this.metrics.wsReconnectCount += 1;
    }

    getMetrics() {
        const depth = this.playCtx && this.nextPlayTime > this.playCtx.currentTime
            ? Math.round((this.nextPlayTime - this.playCtx.currentTime) * 1000)
            : 0;
        return { ...this.metrics, bufferDepthMs: depth, currentTurnId: this.currentTurnId };
    }

    /**
     * Queue a 24kHz 16-bit LE mono PCM ArrayBuffer with jitter-buffered gapless scheduling.
     */
    enqueuePcm24k(arrayBuffer, turnId = null) {
        if (!arrayBuffer || arrayBuffer.byteLength < 2) return;
        if (turnId !== null && turnId < this.currentTurnId) {
            this.metrics.droppedStaleChunks += 1;
            return;
        }

        const nowPerf = performance.now();
        if (this._lastChunkAt > 0) {
            this.metrics.lastChunkIntervalMs = Math.round(nowPerf - this._lastChunkAt);
        }
        this._lastChunkAt = nowPerf;
        this.metrics.chunksReceived += 1;

        this._ensurePlayContext();
        // Ensure even byte alignment for Int16Array decoding
        const usableBytes = arrayBuffer.byteLength - (arrayBuffer.byteLength % 2);
        const int16 = new Int16Array(arrayBuffer, 0, usableBytes / 2);
        if (int16.length === 0) return;

        const float32 = new Float32Array(int16.length);
        for (let i = 0; i < int16.length; i++) {
            float32[i] = int16[i] / 32768;
        }

        const audioBuffer = this.playCtx.createBuffer(1, float32.length, 24000);
        audioBuffer.copyToChannel(float32, 0);

        const source = this.playCtx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(this.analyser);

        const now = this.playCtx.currentTime;
        if (this.nextPlayTime === 0) {
            this.nextPlayTime = now + this.initialJitterSec;
            if (this.metrics.lastUserSpeechEndAt > 0) {
                this.metrics.lastResponseLatencyMs = Math.round(nowPerf - this.metrics.lastUserSpeechEndAt);
                this.metrics.lastUserSpeechEndAt = 0;
            }
        } else if (this.nextPlayTime < now) {
            this.metrics.underrunCount += 1;
            this.nextPlayTime = now + this.recoveryJitterSec;
        }

        source.start(this.nextPlayTime);
        this.nextPlayTime += audioBuffer.duration;
        this.activeSources.add(source);
        this.isAssistantPlaying = true;
        this.lastAssistantAudioAt = performance.now();
        this.metrics.chunksPlayed += 1;

        source.onended = () => {
            this.activeSources.delete(source);
            this.lastAssistantAudioAt = performance.now();
            if (this.activeSources.size === 0) {
                this.isAssistantPlaying = false;
                if (!this.isTurnActive) {
                    this.nextPlayTime = 0;
                }
                this.onPlaybackEnded();
            }
        };
    }

    clearPlaybackQueue(advanceTurn = true) {
        if (advanceTurn) {
            this.currentTurnId += 1;
            this.isTurnActive = false;
            this.metrics.interruptionCount += 1;
        }
        for (const src of this.activeSources) {
            try {
                src.stop();
            } catch {
                // ignore
            }
        }
        this.activeSources.clear();
        this.isAssistantPlaying = false;
        this.nextPlayTime = 0;
    }

    _startAssistantMeter() {
        if (this._levelRaf) cancelAnimationFrame(this._levelRaf);
        const binCount = this.analyser ? this.analyser.frequencyBinCount : 128;
        const freqData = new Uint8Array(binCount);
        const timeData = new Uint8Array(binCount);

        const tick = () => {
            this._levelRaf = requestAnimationFrame(tick);
            if (!this.analyser || !this.isAssistantPlaying) {
                this.onAssistantLevel(0, 0);
                this.onAssistantBands({ rms: 0, low: 0, mid: 0, high: 0 });
                return;
            }
            this.analyser.getByteTimeDomainData(timeData);
            let sumSq = 0;
            for (let i = 0; i < timeData.length; i++) {
                const norm = (timeData[i] - 128) / 128;
                sumSq += norm * norm;
            }
            const rms = Math.min(1, Math.sqrt(sumSq / timeData.length) * 3.2);

            this.analyser.getByteFrequencyData(freqData);
            let lowSum = 0;
            let midSum = 0;
            let highSum = 0;
            const lowEnd = Math.max(1, Math.floor(freqData.length * 0.14));
            const midEnd = Math.max(lowEnd + 1, Math.floor(freqData.length * 0.45));
            for (let i = 0; i < freqData.length; i++) {
                if (i < lowEnd) lowSum += freqData[i];
                else if (i < midEnd) midSum += freqData[i];
                else highSum += freqData[i];
            }
            const low = Math.min(1, (lowSum / lowEnd / 255) * 1.35);
            const mid = Math.min(1, (midSum / (midEnd - lowEnd) / 255) * 1.45);
            const high = Math.min(1, (highSum / Math.max(1, freqData.length - midEnd) / 255) * 1.6);
            this.onAssistantLevel(rms, high);
            this.onAssistantBands({ rms, low, mid, high });
        };
        tick();
    }

    setMuted(muted) {
        this.isMuted = Boolean(muted);
    }

    stop() {
        this.isCapturing = false;
        this.isSpeakingUser = false;
        this.clearPlaybackQueue();
        if (this._levelRaf) cancelAnimationFrame(this._levelRaf);

        if (this.workletNode) {
            try { this.workletNode.disconnect(); } catch {}
            this.workletNode = null;
        }
        if (this.sourceNode) {
            try { this.sourceNode.disconnect(); } catch {}
            this.sourceNode = null;
        }
        if (this.micStream) {
            this.micStream.getTracks().forEach((t) => t.stop());
            this.micStream = null;
        }
        if (this.captureCtx) {
            this.captureCtx.close().catch(() => {});
            this.captureCtx = null;
        }
    }
}
