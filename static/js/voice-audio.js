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
        this.workletAvailable = false;
        this.lastError = '';
        this.lastAudioResponseAt = null;
        this.playbackStarted = false;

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
            bytesReceived: 0,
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

    async unlockAudio() {
        this._ensurePlayContext();
        if (this.playCtx && this.playCtx.state === 'suspended') {
            try { await this.playCtx.resume(); } catch {}
        }
        if (this.captureCtx && this.captureCtx.state === 'suspended') {
            try { await this.captureCtx.resume(); } catch {}
        }
        if (this.playCtx && this.playCtx.state === 'running') {
            try {
                const buf = this.playCtx.createBuffer(1, 1, 24000);
                const src = this.playCtx.createBufferSource();
                src.buffer = buf;
                src.connect(this.playCtx.destination);
                src.start(0);
            } catch {}
        }
        return this.playCtx?.state || 'none';
    }

    async playTestTone() {
        const state = await this.unlockAudio();
        if (!this.playCtx || state !== 'running') {
            this.lastError = `AudioContext state is ${state}`;
            throw new Error(this.lastError);
        }
        const now = this.playCtx.currentTime;
        const freqs = [523.25, 659.25];
        freqs.forEach((freq, idx) => {
            const osc = this.playCtx.createOscillator();
            const gain = this.playCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.22);
            gain.gain.setValueAtTime(0.001, now + idx * 0.22);
            gain.gain.exponentialRampToValueAtTime(0.28, now + idx * 0.22 + 0.04);
            gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.22 + 0.20);
            osc.connect(gain);
            gain.connect(this.analyser || this.playCtx.destination);
            osc.start(now + idx * 0.22);
            osc.stop(now + idx * 0.22 + 0.21);
        });
        this.playbackStarted = true;
        return true;
    }

    async requestMicAndStart() {
        const existingTrack = this.micStream?.getAudioTracks?.()[0];
        if (this.isCapturing && existingTrack && existingTrack.readyState === 'live') {
            if (this.captureCtx?.state === 'suspended') {
                await this.captureCtx.resume().catch(() => {});
            }
            return true;
        }
        if (this.isCapturing) {
            this.stop();
        }
        this.lastError = '';

        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
            this.lastError = `getUserMedia unavailable (isSecureContext=${window.isSecureContext})`;
            throw new Error(this.lastError);
        }

        try {
            this.micStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    channelCount: 1,
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                },
            });
        } catch (err) {
            if (err?.name === 'OverconstrainedError' || err?.name === 'NotReadableError') {
                this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            } else {
                this.lastError = `${err?.name || 'MicError'}: ${err?.message || err}`;
                throw err;
            }
        }

        this.micStream.getAudioTracks().forEach((track) => {
            track.onended = () => {
                this.lastError = 'Microphone track ended by OS';
                this.isCapturing = false;
                this.isSpeakingUser = false;
            };
        });

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        try {
            this.captureCtx = new AudioCtx({ sampleRate: 16000 });
        } catch {
            this.captureCtx = new AudioCtx();
        }
        if (this.captureCtx.state === 'suspended') {
            await this.captureCtx.resume();
        }

        this.sourceNode = this.captureCtx.createMediaStreamSource(this.micStream);

        let workletLoaded = false;
        if (this.captureCtx.audioWorklet) {
            try {
                const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
                const url = URL.createObjectURL(blob);
                await this.captureCtx.audioWorklet.addModule(url);
                URL.revokeObjectURL(url);

                this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm-capture-processor');
                this.workletNode.port.onmessage = (event) => {
                    this._handleFloatSamples(event.data, this.captureCtx.sampleRate);
                };
                this.sourceNode.connect(this.workletNode);
                const zeroGain = this.captureCtx.createGain();
                zeroGain.gain.value = 0;
                this.workletNode.connect(zeroGain);
                zeroGain.connect(this.captureCtx.destination);
                workletLoaded = true;
                this.workletAvailable = true;
            } catch (err) {
                this.workletAvailable = false;
                this.lastError = `AudioWorklet fallback: ${err?.message || err}`;
            }
        }
        if (!workletLoaded) {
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
        if (this.playCtx && this.playCtx.state === 'closed') {
            this.playCtx = null;
            this.analyser = null;
        }
        if (!this.playCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            this.playCtx = new AudioCtx({ sampleRate: 24000 });
            this.playCtx.onstatechange = () => {
                if (this.playCtx && this.playCtx.state === 'suspended' && this.isAssistantPlaying) {
                    this.playCtx.resume().catch(() => {});
                }
            };
            this.analyser = this.playCtx.createAnalyser();
            this.analyser.fftSize = 256;
            this.analyser.connect(this.playCtx.destination);
        }
        if (this.playCtx.state === 'suspended') {
            this.playCtx.resume().catch(() => {});
        }
    }

    async recoverAudio() {
        await this.unlockAudio().catch(() => {});
        const track = this.micStream?.getAudioTracks?.()[0];
        if (!this.isCapturing || !track || track.readyState !== 'live') {
            return await this.requestMicAndStart().catch(() => false);
        }
        return true;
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

    async runMicTest(durationMs = 5000) {
        const wasCapturing = this.isCapturing;
        const origOnPcm = this.onPcmChunk;
        let framesProduced = 0;
        let nonZeroFrames = 0;
        let maxRms = 0;

        try {
            if (!wasCapturing) {
                await this.requestMicAndStart();
            }
            const tracks = this.micStream ? this.micStream.getAudioTracks() : [];
            const trackCount = tracks.length;
            const trackReadyState = tracks[0]?.readyState || 'none';

            this.onPcmChunk = (buf) => {
                framesProduced += 1;
                const i16 = new Int16Array(buf);
                let sumSq = 0;
                for (let i = 0; i < i16.length; i++) {
                    const v = i16[i] / 32768;
                    sumSq += v * v;
                }
                const rms = Math.sqrt(sumSq / Math.max(1, i16.length));
                if (rms > 0.0002) nonZeroFrames += 1;
                if (rms > maxRms) maxRms = rms;
                origOnPcm(buf);
            };

            await new Promise((r) => setTimeout(r, durationMs));
            this.onPcmChunk = origOnPcm;
            if (!wasCapturing) {
                this.stop();
            }
            const pass = framesProduced > 0 && trackReadyState === 'live';
            return {
                pass,
                framesProduced,
                nonZeroFrames,
                maxRms: Number(maxRms.toFixed(4)),
                trackCount,
                trackReadyState,
                error: pass ? '' : (this.lastError || 'No audio frames captured'),
            };
        } catch (err) {
            this.onPcmChunk = origOnPcm;
            this.lastError = `${err?.name || 'MicTestError'}: ${err?.message || err}`;
            if (!wasCapturing) this.stop();
            return {
                pass: false,
                framesProduced,
                nonZeroFrames,
                maxRms: 0,
                trackCount: 0,
                trackReadyState: 'none',
                error: this.lastError,
            };
        }
    }

    getMetrics() {
        const depth = this.playCtx && this.nextPlayTime > this.playCtx.currentTime
            ? Math.round((this.nextPlayTime - this.playCtx.currentTime) * 1000)
            : 0;
        const tracks = this.micStream ? this.micStream.getAudioTracks() : [];
        return {
            ...this.metrics,
            bufferDepthMs: depth,
            queueLength: this.activeSources.size,
            currentTurnId: this.currentTurnId,
            playCtxState: this.playCtx?.state || 'none',
            captureCtxState: this.captureCtx?.state || 'none',
            workletAvailable: this.workletAvailable,
            playbackStarted: this.playbackStarted,
            isAssistantPlaying: this.isAssistantPlaying,
            lastError: this.lastError,
            lastAudioResponseAt: this.lastAudioResponseAt,
            trackCount: tracks.length,
            trackReadyState: tracks[0]?.readyState || 'none',
            isSecureContext: Boolean(window.isSecureContext),
            hasMediaDevices: Boolean(navigator.mediaDevices),
            hasGetUserMedia: Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'),
        };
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
        this.metrics.bytesReceived += arrayBuffer.byteLength;
        this.lastAudioResponseAt = new Date().toLocaleTimeString();
        this.playbackStarted = true;

        this._ensurePlayContext();
        if (this.playCtx && this.playCtx.state === 'suspended') {
            this.playCtx.resume().catch(() => {});
        }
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
        try {
            source.start(this.nextPlayTime);
            this.nextPlayTime += audioBuffer.duration;
            this.activeSources.add(source);
            this.isAssistantPlaying = true;
            this.lastAssistantAudioAt = performance.now();
            this.metrics.chunksPlayed += 1;
        } catch (err) {
            this.lastError = `Audio playback start error: ${err?.message || err}`;
            if (this.activeSources.size === 0) {
                this.isAssistantPlaying = false;
                this.nextPlayTime = 0;
            }
        }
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
