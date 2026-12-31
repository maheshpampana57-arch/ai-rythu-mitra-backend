/**
 * AI Rythu Mitra — Main Application Controller (Milestone 13.4)
 * Voice-first 3D Gemini Live Assistant with:
 *  - Explicit Conversation State Machine (INITIALIZING -> GREETING -> SPEAKING -> LISTENING -> ...)
 *  - Real VoiceAudioEngine (16kHz PCM mic + 24kHz Gemini Live PCM playback + echo guard)
 *  - Automatic 11-question Telugu Voice Onboarding via Gemini Live
 *  - Automatic Camera/Gallery workflow & 3D Spoken Diagnosis Explanation
 *  - Configurable Online Server URL Settings (Login modal + Profile)
 */

import { RythuAvatar3D } from '/static/js/avatar-3d.js?v=20';
import { VoiceAudioEngine } from '/static/js/voice-audio.js?v=14';
import {
    authFetch,
    cacheSessionData,
    checkOnlineConnectivity,
    DEFAULT_BACKEND_URL,
    deleteFarmerAccount,
    getBackendBaseUrl,
    getCachedSessionData,
    getStoredToken,
    getVoiceWsUrl,
    loginAccount,
    logoutAccount,
    registerAccount,
    resetPasswordAccount,
    restoreSession,
    saveFarmerProfile,
    setBackendBaseUrl,
    testBackendConnection,
} from '/static/js/auth-client.js?v=16';
import { ConversationalOnboarding, ONBOARDING_WELCOME_TE } from '/static/js/onboarding.js?v=14';

const STATES = {
    INITIALIZING: 'INITIALIZING',
    GREETING: 'GREETING',
    LISTENING: 'LISTENING',
    PROCESSING: 'PROCESSING',
    SPEAKING: 'SPEAKING',
    CAMERA_REQUEST: 'CAMERA_REQUEST',
    IMAGE_CAPTURE: 'IMAGE_CAPTURE',
    IMAGE_ANALYSIS: 'IMAGE_ANALYSIS',
    RESULT_EXPLANATION: 'RESULT_EXPLANATION',
    RECONNECTING: 'RECONNECTING',
    ERROR: 'ERROR',
};

const STATE_LABELS_TE = {
    INITIALIZING: 'సిద్ధమవుతోంది...',
    GREETING: 'స్వాగతం చెబుతున్నాను...',
    LISTENING: 'మీ మాట వింటున్నాను...',
    PROCESSING: 'ఆలోచిస్తున్నాను...',
    SPEAKING: 'సమాధానం చెబుతున్నాను...',
    CAMERA_REQUEST: 'కెమెరా తెరుస్తున్నాను...',
    IMAGE_CAPTURE: 'ఫోటో తీయండి / ఎంచుకోండి',
    IMAGE_ANALYSIS: 'పంట చిత్రం పరిశీలిస్తున్నాను...',
    RESULT_EXPLANATION: 'ఫలితం వివరిస్తున్నాను...',
    RECONNECTING: 'మళ్ళీ కనెక్ట్ అవుతోంది...',
    ERROR: 'కనెక్షన్ సమస్య',
};

const STATE_TO_AVATAR = {
    INITIALIZING: 'idle',
    GREETING: 'speaking',
    LISTENING: 'listening',
    PROCESSING: 'thinking',
    SPEAKING: 'speaking',
    CAMERA_REQUEST: 'camera_guidance',
    IMAGE_CAPTURE: 'listening',
    IMAGE_ANALYSIS: 'thinking',
    RESULT_EXPLANATION: 'diagnosis_explanation',
    RECONNECTING: 'thinking',
    ERROR: 'idle',
};

class RythuMitraApp {
    constructor() {
        this.user = null;
        this.profile = null;
        this.avatar = null;
        this.audio = null;
        this.ws = null;
        this.wsConnecting = false;
        this.wsReady = false;
        this.onboarding = null;
        this.isOnboardingActive = false;

        this.appState = STATES.INITIALIZING;
        this.isOnline = navigator.onLine;
        this.isMuted = false;
        this.micPermissionGranted = false;
        this._micPermPrompted = false;
        this.selectedFile = null;
        this.cameraStream = null;
        this.isAnalyzing = false;
        this.latestPrediction = null;
        this.chatHistory = [];
        this.reconnectAttempts = 0;
        this.reconnectTimer = null;
        this._wsPingTimer = null;
        this._processingWatchdog = null;
        this._pendingGreetPrompt = '';

        this._starterFarmingType = '';
        this._starterSelectedCrops = [];
        this._lastInputTranscript = { text: '', at: 0 };
        this._lastOutputTranscript = { text: '', at: 0 };

        this._onbTranscriptBuffer = '';
        this._onbSettleTimer = null;
        this._fallbackSpeakTimer = null;
        this._autoListenTimer = null;

        this.$ = (id) => document.getElementById(id);
    }

    async init() {
        this._cleanupLegacyServiceWorkers();
        this._bindAuthEvents();
        this._bindAppEvents();
        this._bindConnectivityEvents();
        this._syncServerUrlInputs();

        await this._verifyConnectivity();
        this._refreshServerBadge();

        // Unlock WebView AudioContext on first user interaction anywhere in app
        const unlockOnce = async () => {
            if (this.audio) {
                const st = await this.audio.unlockAudio();
                this._updateUnlockBanner(st);
            }
        };
        document.addEventListener('pointerdown', unlockOnce, { passive: true });
        document.addEventListener('touchend', unlockOnce, { passive: true });

        const token = getStoredToken();
        if (token) {
            const cached = getCachedSessionData();
            if (cached?.user) {
                await this._enterAuthenticatedApp(cached.user, cached.profile);
                restoreSession()
                    .then((fresh) => {
                        if (fresh === null) {
                            this._showAuthView();
                        } else if (fresh?.user) {
                            this.user = fresh.user;
                            if (fresh.profile) {
                                this.profile = fresh.profile;
                                this._populateProfileUI();
                                this._renderFarmSummary();
                            }
                        }
                    })
                    .catch(() => {});
                return;
            }
            try {
                const data = await restoreSession();
                if (data?.user) {
                    await this._enterAuthenticatedApp(data.user, data.profile);
                    return;
                }
            } catch {
                // Only fall back to login if no cached session exists
            }
        }
        this._showAuthView();
    }

    async _cleanupLegacyServiceWorkers() {
        if ('serviceWorker' in navigator) {
            try {
                const regs = await navigator.serviceWorker.getRegistrations();
                for (const r of regs) await r.unregister();
            } catch {
                // Ignore
            }
        }
    }

    _syncServerUrlInputs() {
        const cur = getBackendBaseUrl();
        if (this.$('backendUrlInput')) this.$('backendUrlInput').value = cur;
    }

    /* ─── State Machine ─── */
    _setState(nextState, emotionText = '') {
        this.appState = nextState;
        const avState = STATE_TO_AVATAR[nextState] || 'idle';
        try {
            if (this.avatar) this.avatar.setState(avState, emotionText);
        } catch (err) {
            console.warn('Avatar setState error:', err);
        }
        const pill = this.$('statePill');
        const txt = this.$('stateText');
        if (pill) pill.dataset.state = avState;
        if (txt) txt.textContent = STATE_LABELS_TE[nextState] || STATE_LABELS_TE.INITIALIZING;

        const muteBtn = this.$('muteBtn');
        if (muteBtn) {
            if (this.isMuted) {
                muteBtn.textContent = '🔇 మ్యూట్‌లో ఉంది';
            } else if (nextState === STATES.LISTENING) {
                muteBtn.textContent = '🎙️ వింటున్నాను (మ్యూట్)';
            } else if (nextState === STATES.SPEAKING || nextState === STATES.GREETING || nextState === STATES.RESULT_EXPLANATION) {
                muteBtn.textContent = '🗣️ మాట్లాడుతున్నాను...';
            } else {
                muteBtn.textContent = '🎙️ మ్యూట్';
            }
        }
    }

    /* ─── Connectivity & Server Settings ─── */
    _bindConnectivityEvents() {
        window.addEventListener('online', () => this._verifyConnectivity());
        window.addEventListener('offline', () => this._setOnlineState(false));
        this.$('retryConnectionBtn')?.addEventListener('click', async () => {
            const ok = await this._verifyConnectivity();
            if (ok) {
                this._toast('ఇంటర్నెట్ కనెక్షన్ పునరుద్ధరించబడింది ✅');
                if (this.user && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
                    this._connectGeminiLive();
                }
            }
        });
        document.addEventListener('visibilitychange', async () => {
            if (!document.hidden && this.user) {
                await this.audio?.unlockAudio?.().catch(() => {});
                if (this.isOnline && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
                    this._connectGeminiLive();
                }
            }
        });
    }

    getDiagnostics() {
        const wsStates = ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'];
        return {
            appState: this.appState,
            isOnline: this.isOnline,
            wsState: this.ws ? (wsStates[this.ws.readyState] || 'UNKNOWN') : 'NONE',
            wsReady: this.wsReady,
            reconnectAttempts: this.reconnectAttempts,
            hasPingTimer: Boolean(this._wsPingTimer),
            lastInputTranscript: this._lastInputTranscript?.text || '',
            lastOutputTranscript: this._lastOutputTranscript?.text || '',
            audio: this.audio ? this.audio.getMetrics() : null,
            avatar: this.avatar ? this.avatar.getDiagnostics() : null,
        };
    }

    async _verifyConnectivity() {
        const ok = await checkOnlineConnectivity();
        this._setOnlineState(ok);
        return ok;
    }

    _setOnlineState(online) {
        this.isOnline = online;
        const gate = this.$('offlineGateOverlay');
        const pill = this.$('connPill');
        if (gate) gate.classList.toggle('hidden', online);
        if (pill) {
            pill.textContent = online ? '● ఆన్‌లైన్' : '● ఆఫ్‌లైన్';
            pill.classList.toggle('offline', !online);
        }
    }

    async _refreshServerBadge(customUrl = null) {
        const badge = this.$('serverStatusBadge');
        const msg = this.$('serverStatusMsg');
        if (badge) {
            badge.className = 'server-badge connecting';
            badge.textContent = 'Connecting...';
        }
        const res = await testBackendConnection(customUrl);
        if (badge) {
            badge.className = `server-badge ${res.connected ? 'connected' : 'disconnected'}`;
            badge.textContent = res.connected ? 'Connected' : 'Disconnected';
        }
        if (msg) {
            msg.textContent = res.connected
                ? `కనెక్ట్ అయింది (${res.baseUrl}) • Gemini Live: ${res.voiceStatus?.ready ? 'సిద్ధం' : 'లభ్యం లేదు'}`
                : `కనెక్ట్ కాలేదు: ${res.error || 'Server unreachable'}`;
        }
        this._setOnlineState(res.connected);
        return res;
    }

    _showAuthView() {
        this._stopVoiceSession();
        document.body.dataset.stage = 'auth';
        this.$('authView')?.classList.remove('hidden');
        this.$('appShell')?.classList.add('hidden');
    }

    async _enterAuthenticatedApp(user, profile) {
        this.user = user;
        this.profile = profile || {};
        const regName = (this.profile.farmer_name || this.user?.farmer_name || this.user?.name || '').trim();
        if (regName) this.profile.farmer_name = regName;
        cacheSessionData(this.user, this.profile);
        this.$('authView')?.classList.add('hidden');
        this.$('appShell')?.classList.remove('hidden');

        this._ensureAvatarInitialized();
        this._populateProfileUI();
        this._renderFarmSummary();
        this._syncServerUrlInputs();
        this._refreshServerBadge();

        // Initialize AudioEngine on this user-authenticated transition
        await this._initAudioEngine();

        if (!this.profile.onboarding_completed) {
            this._startVisualStarterWizard();
        } else {
            document.body.dataset.stage = 'app';
            this.$('starterWizardOverlay')?.classList.add('hidden');
            this.$('onboardingOverlay')?.classList.add('hidden');
            this._switchTab('assistant');
            this._setState(STATES.GREETING);
            const fname = (this.profile.farmer_name || this.user?.farmer_name || '').trim();
            const greetingMsg = fname
                ? `నమస్కారం ${fname} గారు! మళ్లీ మిమ్మల్ని కలవడం చాలా సంతోషంగా ఉంది. ఈరోజు మీ ${this.profile.current_crop || 'పంట'} పరిస్థితి ఎలా ఉంది?`
                : 'నమస్కారం అన్నా! నేను మీ రైతు మిత్రుడిని. మీకు వ్యవసాయంలో సహాయం చేయడానికి ఇక్కడ ఉన్నాను. ఈరోజు మీ పంట పరిస్థితి ఎలా ఉంది?';
            await this._connectGeminiLive({
                greetPrompt: `రైతు పేరు ${fname || 'రైతు'}. ప్రతి సమాధానంలో రైతును పేరు పెట్టి ప్రేమగా పిలవండి. ముందుగా ఈ తెలుగు స్వాగతం చెప్పండి: "${greetingMsg}"`,
            });
        }
    }

    _ensureAvatarInitialized() {
        const stage = this.$('avatarStage');
        if (!stage) return;
        if (!this.avatar) {
            this.avatar = new RythuAvatar3D(stage, {
                modelUrl: '/static/models/rythu-mitra.glb',
                onLoaded: () => {
                    this.$('avatarLoader')?.classList.add('hidden');
                    this.avatar?.resize();
                    this._setState(this.appState);
                },
                onError: () => {
                    const loader = this.$('avatarLoader');
                    if (loader) loader.textContent = '3D మోడల్ లోడ్ కాలేదు. దయచేసి రిఫ్రెష్ చేయండి.';
                },
            });
            this.avatar.init();
        }
        requestAnimationFrame(() => this.avatar?.resize());
    }

    /* ─── Audio & Gemini Live WebSocket Architecture ─── */
    async _initAudioEngine() {
        if (!this.audio) {
            this.audio = new VoiceAudioEngine({
                onPcmChunk: (pcmBuf) => {
                    if (
                        this.ws &&
                        this.ws.readyState === WebSocket.OPEN &&
                        this.wsReady &&
                        !this.isMuted
                    ) {
                        this.ws.send(pcmBuf);
                    }
                },
                onSpeechStart: () => {
                    if (this.appState === STATES.LISTENING) {
                        this._setState(STATES.LISTENING);
                    }
                },
                onSpeechEnd: () => {
                    this.audio?.markUserSpeechEnd();
                    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                        this.ws.send(JSON.stringify({ type: 'audio_stream_end' }));
                    }
                    if (this.isOnboardingActive) {
                        this._scheduleOnboardingAnswerCommit(900);
                    } else if (this.appState === STATES.LISTENING) {
                        this._setState(STATES.PROCESSING);
                        clearTimeout(this._processingWatchdog);
                        this._processingWatchdog = setTimeout(() => {
                            if (this.appState === STATES.PROCESSING) {
                                this._setState(STATES.LISTENING);
                                if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                                    this._connectGeminiLive();
                                }
                            }
                        }, 10000);
                    }
                },
                onAssistantBands: (bands) => {
                    try {
                        this.avatar?.updateAudioEnvelope(bands);
                    } catch {
                        // Never let lip-sync error block audio playback
                    }
                    this._drawWaveform(bands?.rms || 0);
                },
                onPlaybackEnded: () => {
                    if (
                        this.appState === STATES.SPEAKING ||
                        this.appState === STATES.GREETING ||
                        this.appState === STATES.RESULT_EXPLANATION
                    ) {
                        this._setState(STATES.LISTENING);
                    }
                },
                onBargeIn: () => {
                    this.avatar?.lipSync?.reset?.();
                    this._setState(STATES.LISTENING);
                },
            });
        }

        this.audio.ensurePlaybackOnly();
        const ctxState = await this.audio.unlockAudio();
        this._updateUnlockBanner(ctxState);

        const vb = window.Capacitor?.Plugins?.VoiceBridge;
        if (vb) {
            try {
                const env = await vb.getEnvironment();
                if (!env.micGranted) {
                    this.micPermissionGranted = false;
                    if (!this._micPermPrompted) {
                        this._micPermPrompted = true;
                        const granted = await this._promptFirstLaunchMicPermission(vb);
                        if (!granted) return;
                    } else {
                        return;
                    }
                }
            } catch {}
        }

        await this._startMicCapture();
    }

    async _startMicCapture() {
        if (!this.audio) return false;
        try {
            await this.audio.requestMicAndStart();
            const m = this.audio.getMetrics();
            this.micPermissionGranted = m.trackCount > 0 && m.trackReadyState === 'live';
            this._updateUnlockBanner(m.playCtxState);
            return this.micPermissionGranted;
        } catch (err) {
            this.micPermissionGranted = false;
            const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
            this._toast(
                denied
                    ? 'మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. ప్రొఫైల్ -> యాప్ సెట్టింగ్స్ లో అనుమతి ఇవ్వండి.'
                    : `మైక్రోఫోన్ లోపం: ${err?.message || 'Microphone unavailable'}`
            );
            return false;
        }
    }

    _promptFirstLaunchMicPermission(vb) {
        return new Promise((resolve) => {
            const modal = this.$('micPermModal');
            const grantBtn = this.$('grantMicPermBtn');
            const settingsBtn = this.$('micPermSettingsBtn');
            const skipBtn = this.$('skipMicPermBtn');
            const desc = this.$('micPermDesc');
            if (!modal || !grantBtn) {
                resolve(false);
                return;
            }
            settingsBtn?.classList.add('hidden');
            modal.classList.remove('hidden');

            const cleanup = () => {
                grantBtn.onclick = null;
                skipBtn.onclick = null;
                settingsBtn.onclick = null;
            };

            grantBtn.onclick = async () => {
                await this.audio?.unlockAudio().catch(() => {});
                try {
                    const res = await vb.requestMicPermission();
                    if (res?.granted) {
                        cleanup();
                        modal.classList.add('hidden');
                        resolve(true);
                    } else {
                        if (desc) {
                            desc.textContent = 'మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. దయచేసి యాప్ సెట్టింగ్స్‌లో Microphone అనుమతి ఆన్ చేసి మళ్ళీ ప్రయత్నించండి.';
                        }
                        settingsBtn?.classList.remove('hidden');
                    }
                } catch {
                    settingsBtn?.classList.remove('hidden');
                }
            };

            settingsBtn.onclick = async () => {
                await vb.openAppSettings().catch(() => {});
            };

            skipBtn.onclick = () => {
                cleanup();
                modal.classList.add('hidden');
                resolve(false);
            };
        });
    }

    _updateUnlockBanner(ctxState) {
        const btn = this.$('unlockAudioBtn');
        if (!btn) return;
        const needsTap = ctxState && ctxState !== 'running';
        btn.classList.toggle('hidden', !needsTap);
    }

    async _connectGeminiLive({ greetPrompt = '' } = {}) {
        if (greetPrompt) {
            this._pendingGreetPrompt = greetPrompt;
        }
        if (this.wsConnecting) return;
        if (this.ws && this.ws.readyState === WebSocket.OPEN && this.wsReady) {
            if (this._pendingGreetPrompt) {
                const p = this._pendingGreetPrompt;
                this._pendingGreetPrompt = '';
                this._sendWsTextPrompt(p);
            }
            return;
        }
        if (!(await this._verifyConnectivity())) return;

        this.wsConnecting = true;
        this.wsReady = false;
        const wsUrl = getVoiceWsUrl(getStoredToken());

        try {
            const ws = new WebSocket(wsUrl);
            ws.binaryType = 'arraybuffer';
            this.ws = ws;

            ws.onopen = () => {
                if (this.ws !== ws) return;
                this.wsConnecting = false;
                this.reconnectAttempts = 0;
                clearInterval(this._wsPingTimer);
                this._wsPingTimer = setInterval(() => {
                    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                        try { this.ws.send(JSON.stringify({ type: 'ping' })); } catch {}
                    }
                }, 20000);
            };

            ws.onmessage = (ev) => {
                if (this.ws !== ws) return;
                if (ev.data instanceof ArrayBuffer) {
                    clearTimeout(this._processingWatchdog);
                    if (
                        this.appState !== STATES.GREETING &&
                        this.appState !== STATES.RESULT_EXPLANATION
                    ) {
                        this._setState(STATES.SPEAKING);
                    }
                    this.audio?.enqueuePcm24k(ev.data);
                    return;
                }
                let msg;
                try {
                    msg = JSON.parse(ev.data);
                } catch {
                    return;
                }
                const p = this._pendingGreetPrompt;
                if (msg.type === 'ready') this._pendingGreetPrompt = '';
                this._handleWsJsonMessage(msg, p);
            };

            ws.onerror = () => {
                if (this.ws !== ws) return;
                this.wsConnecting = false;
                this.wsReady = false;
            };

            ws.onclose = () => {
                if (this.ws !== ws) return;
                clearInterval(this._wsPingTimer);
                clearTimeout(this._processingWatchdog);
                this.wsConnecting = false;
                this.wsReady = false;
                if (this.user && this.isOnline) {
                    this._scheduleReconnect();
                }
            };
        } catch {
            this.wsConnecting = false;
            this._setState(STATES.ERROR);
        }
    }

    _handleWsJsonMessage(msg, pendingGreetPrompt = '') {
        if (msg.type === 'ready') {
            this.wsReady = true;
            this.reconnectAttempts = 0;
            const profWithUser = {
                ...(this.profile || {}),
                farmer_name: (this.profile?.farmer_name || this.user?.farmer_name || '').trim(),
            };
            this.ws.send(
                JSON.stringify({
                    type: 'restore_context',
                    memory: { farmer_profile: profWithUser },
                })
            );
            if (this.isOnboardingActive) {
                this._speakOnboardingStepViaGemini(true);
            } else if (pendingGreetPrompt) {
                this._sendWsTextPrompt(pendingGreetPrompt);
            } else {
                this._setState(STATES.LISTENING);
            }
            return;
        }

        if (msg.type === 'pong') return;

        if (msg.type === 'turn_start') {
            clearTimeout(this._processingWatchdog);
            this.audio?.beginTurn(msg.turn_id);
            if (
                this.appState !== STATES.GREETING &&
                this.appState !== STATES.RESULT_EXPLANATION
            ) {
                this._setState(STATES.SPEAKING);
            }
            return;
        }

        if (msg.type === 'turn_complete') {
            this.audio?.endTurn();
            if (!this.audio?.isAssistantPlaying) {
                this._setState(STATES.LISTENING);
            }
            return;
        }

        if (msg.type === 'interrupted') {
            this.audio?.clearPlaybackQueue(true);
            this._setState(STATES.LISTENING);
            return;
        }

        if (msg.type === 'input_transcript' && msg.text) {
            const cleanIn = msg.text.trim();
            const nowMs = Date.now();
            if (cleanIn === this._lastInputTranscript.text && nowMs - this._lastInputTranscript.at < 1500) {
                return;
            }
            this._lastInputTranscript = { text: cleanIn, at: nowMs };
            this.avatar?.setFarmerContext(cleanIn);
            if (this.isOnboardingActive) {
                this._onbTranscriptBuffer = `${this._onbTranscriptBuffer} ${cleanIn}`.trim();
                const inp = this.$('onbTextInput');
                if (inp) inp.value = this._onbTranscriptBuffer;
                this._scheduleOnboardingAnswerCommit(1200);
            } else {
                this._appendTranscript('user', cleanIn);
                if (this._looksLikeCropProblem(cleanIn)) {
                    this._triggerAutoCameraFlow();
                }
            }
            return;
        }

        if (msg.type === 'output_transcript' && msg.text) {
            const cleanOut = msg.text.trim();
            const nowMs = Date.now();
            if (cleanOut === this._lastOutputTranscript.text && nowMs - this._lastOutputTranscript.at < 1500) {
                return;
            }
            this._lastOutputTranscript = { text: cleanOut, at: nowMs };
            if (!this.isOnboardingActive) {
                this._appendTranscript('assistant', cleanOut);
            }
            try {
                this.avatar?.applyConversationalTurn(cleanOut, STATE_TO_AVATAR[this.appState] || 'speaking');
            } catch {
                this.avatar?.feedSpeechText(cleanOut);
            }
            return;
        }

        if (msg.type === 'camera_request') {
            this._triggerAutoCameraFlow();
            return;
        }

        if (msg.type === 'error' || msg.type === 'provider_unavailable') {
            this.wsReady = false;
            const m = String(msg.message || '');
            if (this.audio) this.audio.lastError = m || msg.message_te || 'Voice error';
            if (this.ws) {
                try { this.ws.close(); } catch {}
                this.ws = null;
            }
            if (msg.type === 'error' && (m.includes('1008') || m.includes('inactivity') || m.includes('closed')) && this.user && this.isOnline) {
                this._scheduleReconnect();
                return;
            }
            this._toast(msg.message_te || m || 'వాయిస్ సేవ అందుబాటులో లేదు');
            this._setState(STATES.ERROR);
        }
    }

    _sendWsTextPrompt(text) {
        if (!text) return false;
        if (this.ws && this.ws.readyState === WebSocket.OPEN && this.wsReady) {
            this.ws.send(JSON.stringify({ type: 'text', text }));
            this._setState(STATES.SPEAKING, text);
            return true;
        }
        return false;
    }

    _scheduleReconnect() {
        clearTimeout(this.reconnectTimer);
        this.reconnectAttempts += 1;
        this._setState(STATES.RECONNECTING);
        const delayMs = Math.min(10000, Math.round(1500 * Math.pow(1.5, Math.min(this.reconnectAttempts - 1, 5))));
        this.reconnectTimer = setTimeout(() => {
            if (this.user && this.isOnline) {
                this._connectGeminiLive();
            }
        }, delayMs);
    }

    _stopVoiceSession() {
        clearTimeout(this.reconnectTimer);
        clearInterval(this._wsPingTimer);
        clearTimeout(this._processingWatchdog);
        clearTimeout(this._onbSettleTimer);
        clearTimeout(this._fallbackSpeakTimer);
        this.wsReady = false;
        this.wsConnecting = false;
        if (this.ws) {
            try {
                this.ws.send(JSON.stringify({ type: 'stop' }));
                this.ws.close();
            } catch {}
            this.ws = null;
        }
        if (this.audio) {
            try {
                this.audio.stop();
            } catch {}
            this.audio = null;
        }
        this._setState(STATES.INITIALIZING);
    }

    _toggleMute() {
        this.isMuted = !this.isMuted;
        this.audio?.setMuted(this.isMuted);
        this._setState(this.appState);
    }

    /* ─── Plantix-Style Visual Starter Wizard (2 Steps) ─── */
    _startVisualStarterWizard() {
        const overlay = this.$('starterWizardOverlay');
        if (!overlay) {
            this._startOnboardingFlow();
            return;
        }
        const step1 = this.$('starterStep1');
        const step2 = this.$('starterStep2');
        const next1 = this.$('starterStep1NextBtn');
        const skipBtn = this.$('starterSkipBtn');
        const back2 = this.$('starterStep2BackBtn');
        const next2 = this.$('starterStep2NextBtn');
        const cropGrid = this.$('starterCropGrid');
        const selRow = this.$('starterSelectedRow');

        const STARTER_CROPS = [
            { name: 'వరి', icon: '🌾' },
            { name: 'మొక్కజొన్న', icon: '🌽' },
            { name: 'టమాటా', icon: '🍅' },
            { name: 'కాప్సికమ్ మరియు మిరప', icon: '🌶️' },
            { name: 'వంకాయ', icon: '🍆' },
            { name: 'బెండ', icon: '🫛' },
            { name: 'దోసకాయ', icon: '🥒' },
            { name: 'కాకరకాయ', icon: '🥬' },
            { name: 'గోధుమ', icon: '🌿' },
            { name: 'మామిడి', icon: '🥭' },
            { name: 'ఉల్లిపాయ', icon: '🧅' },
            { name: 'బంగాళదుంప', icon: '🥔' },
            { name: 'పత్తి', icon: '☁️' },
            { name: 'వేరుశనగ', icon: '🥜' },
            { name: 'అరటి', icon: '🍌' },
            { name: 'పసుపు', icon: '🧡' },
            { name: 'చెరకు', icon: '🎋' },
            { name: 'కంది', icon: '🫘' },
            { name: 'పెసర', icon: '🌱' },
            { name: 'మినుము', icon: '🫘' },
            { name: 'సోయాబీన్', icon: '🌿' },
            { name: 'పొద్దుతిరుగుడు', icon: '🌻' },
            { name: 'నువ్వులు', icon: '🌾' },
            { name: 'క్యాబేజీ', icon: '🥬' },
            { name: 'కాలీఫ్లవర్', icon: '🥦' },
            { name: 'కొత్తిమీర', icon: '🌿' },
            { name: 'బొప్పాయి', icon: '🍈' },
            { name: 'దానిమ్మ', icon: '🍎' },
            { name: 'నిమ్మ', icon: '🍋' },
            { name: 'కొబ్బరి', icon: '🥥' },
            { name: 'ద్రాక్ష', icon: '🍇' },
            { name: 'పుచ్చకాయ', icon: '🍉' },
            { name: 'సొరకాయ', icon: '🫑' },
            { name: 'బీరకాయ', icon: '🥒' },
            { name: 'జొన్న', icon: '🌾' },
            { name: 'రాగి', icon: '🌾' },
        ];

        const renderStarterCrops = () => {
            if (selRow) {
                selRow.innerHTML = '';
                selRow.classList.toggle('hidden', this._starterSelectedCrops.length === 0);
                this._starterSelectedCrops.forEach((cname) => {
                    const item = STARTER_CROPS.find((c) => c.name === cname) || { icon: '🌱' };
                    const pill = document.createElement('div');
                    pill.className = 'starter-sel-pill';
                    pill.title = cname;
                    pill.innerHTML = `<span>${item.icon}</span><button type="button" class="starter-sel-remove" aria-label="Remove">×</button>`;
                    pill.querySelector('.starter-sel-remove').onclick = () => {
                        this._starterSelectedCrops = this._starterSelectedCrops.filter((c) => c !== cname);
                        renderStarterCrops();
                    };
                    selRow.appendChild(pill);
                });
            }
            if (cropGrid) {
                cropGrid.innerHTML = '';
                STARTER_CROPS.forEach((c) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    const isSel = this._starterSelectedCrops.includes(c.name);
                    btn.className = `starter-crop-item${isSel ? ' selected' : ''}`;
                    btn.innerHTML = `<div class="starter-crop-circle">${c.icon}</div><span class="starter-crop-label">${c.name}</span>`;
                    btn.onclick = () => {
                        if (this._starterSelectedCrops.includes(c.name)) {
                            this._starterSelectedCrops = this._starterSelectedCrops.filter((x) => x !== c.name);
                        } else {
                            this._starterSelectedCrops.push(c.name);
                        }
                        renderStarterCrops();
                    };
                    cropGrid.appendChild(btn);
                });
            }
        };

        document.body.dataset.stage = 'onboarding';
        overlay.classList.remove('hidden');
        step1?.classList.remove('hidden');
        step2?.classList.add('hidden');
        renderStarterCrops();

        document.querySelectorAll('input[name="starterFarmingType"]').forEach((radio) => {
            radio.onchange = () => {
                this._starterFarmingType = radio.value;
                if (next1) next1.disabled = false;
            };
        });

        if (skipBtn) {
            skipBtn.onclick = () => {
                overlay.classList.add('hidden');
                this._startOnboardingFlow();
            };
        }
        if (next1) {
            next1.onclick = () => {
                step1?.classList.add('hidden');
                step2?.classList.remove('hidden');
            };
        }
        if (back2) {
            back2.onclick = () => {
                step2?.classList.add('hidden');
                step1?.classList.remove('hidden');
            };
        }
        if (next2) {
            next2.onclick = () => {
                if (this._starterSelectedCrops.length > 0) {
                    this.profile.main_crops = this._starterSelectedCrops.join(', ');
                    this.profile.current_crop = this._starterSelectedCrops[0];
                }
                if (this._starterFarmingType && !this.profile.land_size) {
                    this.profile.land_size = this._starterFarmingType;
                }
                overlay.classList.add('hidden');
                this._startOnboardingFlow();
            };
        }
    }

    /* ─── Voice-First 11-Question Farmer Onboarding ─── */
    _startOnboardingFlow() {
        this.isOnboardingActive = true;
        this._onbTranscriptBuffer = '';
        document.body.dataset.stage = 'onboarding';
        this.$('onboardingOverlay')?.classList.remove('hidden');
        this.avatar?.resize();

        if (!this.onboarding) {
            this.onboarding = new ConversationalOnboarding({
                avatar: this.avatar,
                onSpeak: () => {},
                onStepChange: ({ index, total, question, currentValue, includeWelcome }) => {
                    this.$('onbStepLabel').textContent = `ప్రశ్న ${index + 1} / ${total}`;
                    this.$('onbProgressFill').style.width = `${Math.round(((index + 1) / total) * 100)}%`;
                    const wel = this.$('onbWelcomeNote');
                    if (includeWelcome) {
                        wel.textContent = ONBOARDING_WELCOME_TE;
                        wel.classList.remove('hidden');
                    } else {
                        wel.classList.add('hidden');
                    }
                    this.$('onbQuestionText').textContent = question.questionTe;
                    const inp = this.$('onbTextInput');
                    inp.placeholder = question.placeholderTe;
                    inp.value = currentValue || '';
                    this.$('onbSkipBtn').classList.toggle('hidden', !question.optional);
                    this.$('onbBackBtn').disabled = index === 0;
                    this.$('onbFeedback').classList.add('hidden');

                    const chipsWrap = this.$('onbQuickChips');
                    chipsWrap.innerHTML = '';
                    (question.chips || []).forEach((chip) => {
                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.className = 'onb-chip';
                        btn.textContent = chip;
                        btn.addEventListener('click', () => {
                            inp.value = chip;
                            this._submitOnboardingAnswer();
                        });
                        chipsWrap.appendChild(btn);
                    });
                },
                onComplete: async (profilePayload) => {
                    this.isOnboardingActive = false;
                    clearTimeout(this._onbSettleTimer);
                    try {
                        this.profile = await saveFarmerProfile(profilePayload);
                        this._populateProfileUI();
                        this._renderFarmSummary();
                        this.$('onboardingOverlay')?.classList.add('hidden');
                        document.body.dataset.stage = 'app';
                        this._switchTab('assistant');
                        this._toast('మీ పొలం వివరాలు PostgreSQLలో సేవ్ చేయబడ్డాయి! 🌾');

                        const personalWelcome = `రైతు ${this.profile.farmer_name || ''} గారూ (${this.profile.village || ''} గ్రామం), మీ ${this.profile.current_crop || 'పంట'} వివరాలన్నీ సేవ్ చేసుకున్నాను. ఇక మీ పంట గురించి ఏదైనా సమస్య ఉంటే నాకు చెప్పండి లేదా ఫోటో చూపించండి.`;
                        this._appendTranscript('assistant', personalWelcome);
                        this._setState(STATES.GREETING, personalWelcome);
                        if (!this._sendWsTextPrompt(`ఈ వ్యక్తిగత స్వాగతం రైతుకు తెలుగులో ఆత్మీయంగా చెప్పండి: "${personalWelcome}"`)) {
                            this._fallbackSpeakTelugu(personalWelcome);
                        }
                    } catch (err) {
                        this._toast(err.message);
                    }
                },
            });
        }

        this.onboarding.start(this.profile || {});
        if (this.wsReady) {
            this._speakOnboardingStepViaGemini(true);
        } else {
            this._connectGeminiLive();
        }
    }

    _speakOnboardingStepViaGemini(includeWelcome = false) {
        if (!this.isOnboardingActive || !this.onboarding) return;
        const q = this.onboarding.currentQuestion();
        const textToSpeak = includeWelcome
            ? `${ONBOARDING_WELCOME_TE} ${q.questionTe}`
            : q.questionTe;
        this._setState(STATES.SPEAKING, textToSpeak);
        const prompt = `మీరు రైతు వివరాల ఆన్‌బోర్డింగ్ చేస్తున్నారు. దయచేసి ఈ తెలుగు ప్రశ్నను మాత్రమే స్పష్టంగా, ఆత్మీయంగా రైతుకు చదివి వినిపించండి (మరో ప్రశ్న అడగకండి): "${textToSpeak}"`;
        if (!this._sendWsTextPrompt(prompt)) {
            this._fallbackSpeakTelugu(textToSpeak);
        }
    }

    _scheduleOnboardingAnswerCommit(delayMs = 1100) {
        clearTimeout(this._onbSettleTimer);
        this._onbSettleTimer = setTimeout(() => {
            if (!this.isOnboardingActive) return;
            const text = (this._onbTranscriptBuffer || '').trim();
            if (!text) return;
            this._onbTranscriptBuffer = '';
            const inp = this.$('onbTextInput');
            if (inp) inp.value = text;
            this._submitOnboardingAnswer();
        }, delayMs);
    }

    _submitOnboardingAnswer() {
        clearTimeout(this._onbSettleTimer);
        this._onbTranscriptBuffer = '';
        const res = this.onboarding.submitAnswer(this.$('onbTextInput').value);
        if (!res.ok) {
            const fb = this.$('onbFeedback');
            fb.textContent = res.errorTe;
            fb.classList.remove('hidden');
            this._speakOnboardingStepViaGemini(false);
            return;
        }
        if (!res.done) {
            this._speakOnboardingStepViaGemini(false);
        }
    }

    _fallbackSpeakTelugu(text) {
        if (!text) return;
        this._setState(STATES.SPEAKING, text);
        this.avatar?.feedSpeechText(text);
        clearTimeout(this._fallbackSpeakTimer);
        if ('speechSynthesis' in window) {
            try {
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(text);
                u.lang = 'te-IN';
                u.rate = 0.96;
                u.onend = () => this._setState(STATES.LISTENING);
                window.speechSynthesis.speak(u);
                return;
            } catch {
                // Fall through to timed return
            }
        }
        this._fallbackSpeakTimer = setTimeout(() => {
            this._setState(STATES.LISTENING);
        }, Math.min(4500, Math.max(1800, text.length * 45)));
    }

    /* ─── Auth UI & Login Server Settings Modal ─── */
    _bindAuthEvents() {
        const loginTab = this.$('authTabLogin');
        const regTab = this.$('authTabRegister');
        const loginForm = this.$('loginForm');
        const regForm = this.$('registerForm');

        loginTab?.addEventListener('click', () => {
            loginTab.classList.add('active');
            regTab.classList.remove('active');
            loginForm.classList.remove('hidden');
            regForm.classList.add('hidden');
            this._setAuthAlert('');
        });

        regTab?.addEventListener('click', () => {
            regTab.classList.add('active');
            loginTab.classList.remove('active');
            regForm.classList.remove('hidden');
            loginForm.classList.add('hidden');
            this._setAuthAlert('');
        });

        document.querySelectorAll('.pw-toggle').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = document.getElementById(btn.dataset.target);
                if (target) target.type = target.type === 'password' ? 'text' : 'password';
            });
        });

        loginForm?.addEventListener('submit', async (e) => {
            e.preventDefault();
            // Unlock AudioContext synchronously inside user submit gesture for Android WebView
            if (this.audio) this.audio.unlockAudio().catch(() => {});
            const btn = this.$('loginSubmitBtn');
            if (btn?.disabled) return;
            if (!(await this._verifyConnectivity())) return;
            this._setAuthAlert('');
            if (btn) btn.disabled = true;
            try {
                const res = await loginAccount(
                    this.$('loginIdentifier').value,
                    this.$('loginPassword').value,
                    this.$('rememberMeCheck').checked
                );
                await this._enterAuthenticatedApp(res.user, res.profile);
            } catch (err) {
                this._setAuthAlert(err.message);
            } finally {
                if (btn) btn.disabled = false;
            }
        });

        regForm?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (this.audio) this.audio.unlockAudio().catch(() => {});
            const btn = this.$('registerSubmitBtn');
            if (btn?.disabled) return;
            if (!(await this._verifyConnectivity())) return;
            this._setAuthAlert('');
            if (btn) btn.disabled = true;
            try {
                const res = await registerAccount({
                    farmer_name: this.$('regName').value,
                    phone_number: this.$('regPhone').value,
                    email: this.$('regEmail').value,
                    password: this.$('regPassword').value,
                    confirm_password: this.$('regConfirm').value,
                });
                this._toast('ఖాతా విజయవంతంగా సృష్టించబడింది! 🎉');
                await this._enterAuthenticatedApp(res.user, res.profile);
            } catch (err) {
                this._setAuthAlert(err.message);
            } finally {
                if (btn) btn.disabled = false;
            }
        });

        this.$('openServerSettingsBtn')?.addEventListener('click', () => this._openServerSettingsModal());
        this.$('openForgotBtn')?.addEventListener('click', () => this._openForgotModal());
        this.$('openTermsBtn')?.addEventListener('click', () =>
            this._openInfoModal(
                'నిబంధనలు (Terms of Use)',
                '<p>AI రైతు మిత్ర వ్యవసాయ సూచనలు మీ అవగాహన మరియు ప్రాథమిక పంట సంరక్షణ కోసం మాత్రమే. తీవ్రమైన వ్యాధులలో స్థానిక వ్యవసాయ అధికారి (AEO / KVK) సలహా తప్పనిసరిగా తీసుకోండి.</p>'
            )
        );
        this.$('openPrivacyBtn')?.addEventListener('click', () =>
            this._openInfoModal(
                'గోప్యతా విధానం (Privacy Policy)',
                '<p>మీ పేరు, మొబైల్ నంబర్, పొలం మరియు పంట వివరాలు సురక్షితంగా PostgreSQL సర్వర్‌లో నిల్వ చేయబడతాయి. ప్రొఫైల్ సెట్టింగ్స్‌లో ఎప్పుడైనా మీ ఖాతాను తొలగించవచ్చు.</p>'
            )
        );
        this.$('closeInfoModalBtn')?.addEventListener('click', () => {
            this.$('infoModal')?.classList.add('hidden');
        });
        this.$('headerAboutBtn')?.addEventListener('click', () => this._openAboutModal());
        this.$('headerContactBtn')?.addEventListener('click', () => this._openContactModal());
        this.$('headerGuideBtn')?.addEventListener('click', () => this._openGuideModal());
        this.$('headerShareBtn')?.addEventListener('click', () => this._shareApp());

        const moreBtn = this.$('headerMoreBtn');
        const moreMenu = this.$('headerMoreMenu');
        moreBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = !moreMenu?.classList.contains('hidden');
            moreMenu?.classList.toggle('hidden', isOpen);
            moreBtn.setAttribute('aria-expanded', String(!isOpen));
        });
        moreMenu?.querySelectorAll('.hdr-menu-item').forEach((btn) => {
            btn.addEventListener('click', () => {
                moreMenu.classList.add('hidden');
                moreBtn?.setAttribute('aria-expanded', 'false');
                const act = btn.dataset.action;
                if (act === 'about') this._openAboutModal();
                else if (act === 'contact') this._openContactModal();
                else if (act === 'guide') this._openGuideModal();
                else if (act === 'share') this._shareApp();
            });
        });
        document.addEventListener('click', (e) => {
            if (moreMenu && !moreMenu.classList.contains('hidden') && !e.target.closest('.hdr-more-wrap')) {
                moreMenu.classList.add('hidden');
                moreBtn?.setAttribute('aria-expanded', 'false');
            }
        });
    }

    _openAboutModal() {
        this._openInfoModal(
            '🌾 RYTHU ANNA — యాప్ గురించి',
            `
            <div style="display:flex;flex-direction:column;gap:10px;line-height:1.6;">
                <p><strong>RYTHU ANNA (రైతు అన్న)</strong> అనేది తెలుగు రైతుల కోసం ప్రత్యేకంగా రూపొందించిన ఆధునిక 3D AI వ్యవసాయ సహాయకుడు.</p>
                <ul style="padding-left:18px;margin:0;display:flex;flex-direction:column;gap:6px;">
                    <li><strong>🎙️ 3D తెలుగు వాయిస్ AI:</strong> Gemini Live ద్వారా సహజమైన తెలుగులో మాట్లాడి తక్షణ సలహాలు పొందండి.</li>
                    <li><strong>📸 పంట వ్యాధి నిర్ధారణ:</strong> ఆకు ఫోటో తీసి వ్యాధి పేరు, తీవ్రత మరియు నివారణ చర్యలు తెలుసుకోండి.</li>
                    <li><strong>🌿 సేంద్రీయ &amp; రసాయన సలహాలు:</strong> జీవామృతం, పంచగవ్య, నీమాస్త్రం వంటి 18 సంప్రదాయ పద్ధతులు మరియు సురక్షిత మందుల మోతాదులు.</li>
                    <li><strong>🚜 నా పొలం &amp; చరిత్ర:</strong> మీ పంటల వివరాలు మరియు పాత పరీక్షల రికార్డులు సురక్షితంగా భద్రపరచబడతాయి.</li>
                </ul>
                <p style="font-size:0.82rem;color:#4b694f;margin-top:4px;">వెర్షన్: RYTHU ANNA v15.2 • Android &amp; Web</p>
            </div>
            `
        );
    }

    _openContactModal() {
        this._openInfoModal(
            '📞 సంప్రదించండి &amp; రైతు హెల్ప్‌లైన్',
            `
            <div style="display:flex;flex-direction:column;gap:12px;line-height:1.6;">
                <div style="background:#f4f7ea;border:1px solid #cde2b0;border-radius:12px;padding:10px 12px;">
                    <strong>🌾 జాతీయ కిసాన్ కాల్ సెంటర్ (ఉచిత సేవ)</strong><br>
                    <span>టోల్ ఫ్రీ నంబర్: <a href="tel:18001801551" style="color:#166534;font-weight:700;">1800-180-1551</a> (ఉదయం 6 – రాత్రి 10)</span>
                </div>
                <div style="background:#f4f7ea;border:1px solid #cde2b0;border-radius:12px;padding:10px 12px;">
                    <strong>💬 RYTHU ANNA సపోర్ట్</strong><br>
                    <span>ఇమెయిల్: <a href="mailto:support@rythuanna.ai" style="color:#166534;font-weight:700;">support@rythuanna.ai</a></span><br>
                    <span>వెబ్ పోర్టల్: <a href="https://ai-rythu-mitra-backend.onrender.com" target="_blank" rel="noopener" style="color:#166534;font-weight:700;">ai-rythu-mitra-backend.onrender.com</a></span>
                </div>
                <p style="font-size:0.84rem;color:#4b694f;">పంట అత్యవసర పరిస్థితుల్లో మీ మండల వ్యవసాయ అధికారి (AEO / KVK) ను కూడా సంప్రదించండి.</p>
            </div>
            `
        );
    }

    _openGuideModal() {
        this._openInfoModal(
            '📖 యాప్ వాడే విధానం (Quick Guide)',
            `
            <ol style="padding-left:18px;margin:0;display:flex;flex-direction:column;gap:8px;line-height:1.6;">
                <li><strong>మాట్లాడండి:</strong> కింద ఉన్న <em>మైక్</em> బటన్ నొక్కి తెలుగులో మీ పంట సమస్య అడగండి లేదా టైప్ చేసి <em>పంపు</em> నొక్కండి.</li>
                <li><strong>పంట పరీక్ష:</strong> <em>పంట పరీక్ష</em> ట్యాబ్‌లో కెమెరాతో ఆకు ఫోటో తీసి లేదా గ్యాలరీ నుండి ఎంచుకుని తక్షణ విశ్లేషణ పొందండి.</li>
                <li><strong>సేంద్రీయ &amp; రసాయన సలహాలు:</strong> <em>నా పొలం</em> మరియు <em>పంట పరీక్ష</em>లో తయారీ విధానం, పిచికారీ మోతాదులు చూడండి.</li>
                <li><strong>చరిత్ర &amp; ప్రొఫైల్:</strong> గత పరీక్షలన్నీ <em>చరిత్ర</em> ట్యాబ్‌లో, మీ పొలం వివరాలు <em>ప్రొఫైల్</em>‌లో ఉంటాయి.</li>
            </ol>
            `
        );
    }

    async _shareApp() {
        const url = 'https://ai-rythu-mitra-backend.onrender.com';
        const text = 'RYTHU ANNA — తెలుగు 3D AI వ్యవసాయ సహాయకుడు మరియు పంట వ్యాధి నిర్ధారణ యాప్!';
        try {
            if (navigator.share) {
                await navigator.share({ title: 'RYTHU ANNA', text, url });
                return;
            }
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url);
                this._showToast('🔗 యాప్ లింక్ కాపీ చేయబడింది!');
                return;
            }
        } catch {}
        this._showToast('🔗 https://ai-rythu-mitra-backend.onrender.com');
    }

    _openServerSettingsModal() {
        const cur = getBackendBaseUrl();
        this._openInfoModal(
            '🌐 ఆన్‌లైన్ సర్వర్ సెట్టింగ్స్',
            `
            <div class="auth-form">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                    <strong>స్థితి:</strong>
                    <span id="modalServerBadge" class="server-badge connecting">Checking...</span>
                </div>
                <div class="field-group">
                    <label>Online Server URL (HTTPS)</label>
                    <input id="modalBackendUrl" type="url" value="${cur}">
                </div>
                <p id="modalServerMsg" style="font-size:0.8rem;color:#526b5e;margin-bottom:10px;"></p>
                <div class="server-btn-row">
                    <button id="modalSaveUrlBtn" class="btn-emerald-sm" type="button">సేవ్</button>
                    <button id="modalTestUrlBtn" class="btn-outline" type="button">పరీక్ష</button>
                    <button id="modalResetUrlBtn" class="btn-outline" type="button">డిఫాల్ట్</button>
                </div>
            </div>
            `
        );

        const runTest = async (urlVal) => {
            const b = document.getElementById('modalServerBadge');
            const m = document.getElementById('modalServerMsg');
            if (b) { b.className = 'server-badge connecting'; b.textContent = 'Connecting...'; }
            const r = await testBackendConnection(urlVal);
            if (b) {
                b.className = `server-badge ${r.connected ? 'connected' : 'disconnected'}`;
                b.textContent = r.connected ? 'Connected' : 'Disconnected';
            }
            if (m) m.textContent = r.connected ? `Connected (${r.baseUrl})` : `Error: ${r.error}`;
            this._setOnlineState(r.connected);
        };
        runTest(cur);

        document.getElementById('modalSaveUrlBtn')?.addEventListener('click', async () => {
            try {
                const saved = setBackendBaseUrl(document.getElementById('modalBackendUrl').value);
                this._syncServerUrlInputs();
                await runTest(saved);
            } catch (err) {
                alert(err.message);
            }
        });
        document.getElementById('modalTestUrlBtn')?.addEventListener('click', () => {
            runTest(document.getElementById('modalBackendUrl').value);
        });
        document.getElementById('modalResetUrlBtn')?.addEventListener('click', () => {
            document.getElementById('modalBackendUrl').value = DEFAULT_BACKEND_URL;
            setBackendBaseUrl(DEFAULT_BACKEND_URL);
            this._syncServerUrlInputs();
            runTest(DEFAULT_BACKEND_URL);
        });
    }

    _setAuthAlert(msg, isSuccess = false) {
        const box = this.$('authAlert');
        if (!box) return;
        if (!msg) {
            box.classList.add('hidden');
            box.textContent = '';
            return;
        }
        box.textContent = msg;
        box.classList.toggle('success', isSuccess);
        box.classList.remove('hidden');
    }

    _openInfoModal(title, html) {
        this.$('infoModalTitle').textContent = title;
        this.$('infoModalBody').innerHTML = html;
        this.$('infoModal')?.classList.remove('hidden');
    }

    _openForgotModal() {
        this._openInfoModal(
            'పాస్‌వర్డ్ మార్చుకోండి (Reset Password)',
            `
            <form id="forgotForm" class="auth-form">
                <div class="field-group"><label>మొబైల్ నంబర్</label><input id="fpPhone" type="tel" required></div>
                <div class="field-group"><label>రిజిస్టర్డ్ ఇమెయిల్ (ఉంటే)</label><input id="fpEmail" type="email"></div>
                <div class="field-group"><label>కొత్త పాస్‌వర్డ్ (కనీసం 6 అక్షరాలు)</label><input id="fpPassword" type="password" minlength="6" required></div>
                <button class="btn-emerald btn-block" type="submit">పాస్‌వర్డ్ అప్‌డేట్ చేయి</button>
            </form>
            `
        );
        document.getElementById('forgotForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await resetPasswordAccount({
                    phone_number: document.getElementById('fpPhone').value,
                    email: document.getElementById('fpEmail').value,
                    new_password: document.getElementById('fpPassword').value,
                });
                this.$('infoModal')?.classList.add('hidden');
                this._setAuthAlert('పాస్‌వర్డ్ విజయవంతంగా మార్చబడింది. కొత్త పాస్‌వర్డ్‌తో లాగిన్ అవ్వండి.', true);
            } catch (err) {
                alert(err.message);
            }
        });
    }

    /* ─── App Controls & Auto-Camera ─── */
    _bindAppEvents() {
        document.querySelectorAll('.nav-item').forEach((btn) => {
            btn.addEventListener('click', () => this._switchTab(btn.dataset.nav));
        });
        this.$('headerProfileBtn')?.addEventListener('click', () => this._switchTab('profile'));
        this.$('quickDiagBtn')?.addEventListener('click', () => this._triggerAutoCameraFlow());

        // Onboarding fallback controls
        this.$('onbNextBtn')?.addEventListener('click', () => this._submitOnboardingAnswer());
        this.$('onbTextInput')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this._submitOnboardingAnswer();
            }
        });
        this.$('onbSkipBtn')?.addEventListener('click', () => {
            const res = this.onboarding?.skipCurrent();
            if (res?.ok && !res.done) this._speakOnboardingStepViaGemini(false);
        });
        this.$('onbBackBtn')?.addEventListener('click', () => {
            this.onboarding?.goBack();
            this._speakOnboardingStepViaGemini(false);
        });
        this.$('onbVoiceBtn')?.addEventListener('click', () => {
            this._setState(STATES.LISTENING);
            this._toast('దయచేసి తెలుగులో మాట్లాడండి...');
        });

        // Voice HUD controls
        this.$('unlockAudioBtn')?.addEventListener('click', async () => {
            if (!this.audio) await this._initAudioEngine();
            const st = await this.audio.unlockAudio();
            this._updateUnlockBanner(st);
            this._toast(st === 'running' ? 'వాయిస్ & స్పీకర్ సిద్ధం ✅' : `Audio state: ${st}`);
        });
        this.$('refreshDiagBtn')?.addEventListener('click', () => this._renderVoiceDiagnostics());
        this.$('micTestBtn')?.addEventListener('click', async () => {
            const stEl = this.$('voiceTestStatus');
            if (stEl) stEl.textContent = '🎙️ 5 సెకన్ల మైక్రోఫోన్ పరీక్ష నడుస్తోంది... దయచేసి మాట్లాడండి...';
            if (!this.audio) await this._initAudioEngine();
            const vb = window.Capacitor?.Plugins?.VoiceBridge;
            if (vb) {
                try {
                    const env = await vb.getEnvironment();
                    if (!env.micGranted) {
                        const pr = await vb.requestMicPermission();
                        if (!pr?.granted) {
                            if (stEl) stEl.textContent = '❌ FAIL: మైక్రోఫోన్ అనుమతి లేదు (యాప్ సెట్టింగ్స్‌లో అనుమతి ఇవ్వండి).';
                            this._renderVoiceDiagnostics();
                            return;
                        }
                    }
                } catch {}
            }
            const res = await this.audio.runMicTest(5000);
            if (stEl) {
                stEl.textContent = res.pass
                    ? `✅ PASS: ${res.framesProduced} frames captured (${res.nonZeroFrames} active, maxRMS=${res.maxRms}, track=${res.trackReadyState})`
                    : `❌ FAIL: ${res.error || 'No mic frames captured'} (frames=${res.framesProduced})`;
            }
            this._renderVoiceDiagnostics();
        });
        this.$('speakerTestBtn')?.addEventListener('click', async () => {
            const stEl = this.$('voiceTestStatus');
            try {
                if (!this.audio) await this._initAudioEngine();
                await this.audio.playTestTone();
                if (stEl) stEl.textContent = '✅ స్పీకర్ పరీక్ష టోన్ ప్లే అయింది (523Hz -> 659Hz). మీకు శబ్దం వినిపించిందా?';
            } catch (err) {
                if (stEl) stEl.textContent = `❌ స్పీకర్ పరీక్ష విఫలమైంది: ${err.message}`;
            }
            this._renderVoiceDiagnostics();
        });
        this.$('geminiVoiceTestBtn')?.addEventListener('click', async () => {
            const stEl = this.$('voiceTestStatus');
            if (stEl) stEl.textContent = '⏳ Gemini Live తెలుగు వాయిస్ పరీక్షిస్తోంది...';
            try {
                if (!this.audio) await this._initAudioEngine();
                await this.audio.unlockAudio();
                const beforeChunks = this.audio.getMetrics().chunksReceived;
                const promptText = 'రైతు గారికి నమస్కారం! మీ స్పీకర్ పరీక్ష విజయవంతమైందని తెలుగులో ఒక చిన్న వాక్యం చెప్పండి.';
                if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.wsReady || this.appState === STATES.ERROR) {
                    if (this.ws) {
                        try { this.ws.close(); } catch {}
                        this.ws = null;
                    }
                    this.wsReady = false;
                    await this._connectGeminiLive({ greetPrompt: promptText });
                } else {
                    this._sendWsTextPrompt(promptText);
                }
                const deadline = Date.now() + 9000;
                const poll = () => {
                    const m = this.audio?.getMetrics() || {};
                    const delta = (m.chunksReceived || 0) - beforeChunks;
                    if (delta > 0 || Date.now() >= deadline) {
                        if (stEl) {
                            stEl.textContent =
                                delta > 0
                                    ? `✅ Gemini Live నుండి ${delta} ఆడియో చంక్స్ (${m.bytesReceived} bytes) వచ్చాయి!`
                                    : '⚠️ WebSocket కనెక్ట్ అయింది కానీ ఆడియో చంక్స్ రాలేదు.';
                        }
                        this._renderVoiceDiagnostics();
                    } else {
                        setTimeout(poll, 450);
                    }
                };
                setTimeout(poll, 600);
            } catch (err) {
                if (stEl) stEl.textContent = `❌ Gemini వాయిస్ పరీక్ష విఫలమైంది: ${err.message}`;
            }
        });
        this.$('openAndroidSettingsBtn')?.addEventListener('click', async () => {
            const vb = window.Capacitor?.Plugins?.VoiceBridge;
            if (vb) {
                await vb.openAppSettings();
            } else {
                this._toast('బ్రౌజర్ చిరునామా పక్కన ఉన్న లాక్ ఐకాన్ ద్వారా మైక్రోఫోన్ అనుమతి ఇవ్వండి.');
            }
        });
        this.$('muteBtn')?.addEventListener('click', () => this._toggleMute());
        this.$('reconnectVoiceBtn')?.addEventListener('click', async () => {
            this.reconnectAttempts = 0;
            if (this.ws) {
                try { this.ws.close(); } catch {}
                this.ws = null;
            }
            await this._initAudioEngine();
            await this._connectGeminiLive();
        });

        this.$('chatSendBtn')?.addEventListener('click', () => this._sendChatText());
        this.$('chatTextInput')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this._sendChatText();
            }
        });
        this.$('clearTranscriptBtn')?.addEventListener('click', () => {
            this.$('transcriptList').innerHTML = '';
            this.chatHistory = [];
        });
        this.$('toggleTranscriptBtn')?.addEventListener('click', () => {
            this.$('transcriptList')?.classList.toggle('collapsed');
        });
        document.querySelectorAll('.suggest-chip').forEach((chip) => {
            chip.addEventListener('click', () => {
                const q = chip.dataset.q || chip.textContent.trim();
                const inp = this.$('chatTextInput');
                if (inp) {
                    inp.value = q;
                    this._sendChatText();
                }
            });
        });

        // Crop Diagnosis (Automatic upload & 3D spoken explanation)
        this.$('openCameraBtn')?.addEventListener('click', () => this._openCamera());
        this.$('closeCameraBtn')?.addEventListener('click', () => this._stopCamera());
        this.$('capturePhotoBtn')?.addEventListener('click', () => this._captureCameraPhoto());
        this.$('openGalleryBtn')?.addEventListener('click', () => this.$('galleryFileInput')?.click());
        this.$('galleryFileInput')?.addEventListener('change', (e) => this._handleFileSelected(e.target.files?.[0], true));
        this.$('cameraFileInput')?.addEventListener('change', (e) => this._handleFileSelected(e.target.files?.[0], true));
        this.$('clearPhotoBtn')?.addEventListener('click', () => {
            this.selectedFile = null;
            this.$('previewBox')?.classList.add('hidden');
            this.$('diagnosisResultCard')?.classList.add('hidden');
        });
        this.$('analyzeCropBtn')?.addEventListener('click', () => this._analyzeCrop());
        this.$('explainWith3DBtn')?.addEventListener('click', () => this._explainDiagnosisIn3D());

        document.querySelectorAll('.subtab-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.subtab-btn').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                this._renderResultSubtab(btn.dataset.subtab);
            });
        });

        // Farm, Organic Library, Advisory & History
        this.$('loadLifecycleBtn')?.addEventListener('click', () => this._loadLifecycle());
        this.$('loadOrganicLibBtn')?.addEventListener('click', () => this._loadOrganicLibrary());
        this.$('advLookupBtn')?.addEventListener('click', () => this._lookupAdvisory());
        this.$('refreshHistoryBtn')?.addEventListener('click', () => this._loadHistory());

        // Profile & Server Connection
        this.$('rerunOnboardingBtn')?.addEventListener('click', () => this._startOnboardingFlow());
        this.$('profileEditForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    farmer_name: this.$('profName').value,
                    village: this.$('profVillage').value,
                    mandal: this.$('profMandal').value,
                    district: this.$('profDistrict').value,
                    current_crop: this.$('profCurrentCrop').value,
                    main_crops: this.$('profMainCrops').value,
                    land_size: this.$('profLandSize').value,
                    soil_type: this.$('profSoilType').value,
                    irrigation_method: this.$('profIrrigation').value,
                    crop_stage: this.$('profCropStage').value,
                    farming_experience: this.$('profExperience').value,
                    treatment_preference: this.$('profPreference').value,
                    onboarding_completed: true,
                };
                this.profile = await saveFarmerProfile(payload);
                this._renderFarmSummary();
                this._toast('ప్రొఫైల్ అప్‌డేట్ చేయబడింది ✅');
            } catch (err) {
                this._toast(err.message);
            }
        });

        this.$('saveBackendUrlBtn')?.addEventListener('click', async () => {
            try {
                const saved = setBackendBaseUrl(this.$('backendUrlInput').value);
                const r = await this._refreshServerBadge(saved);
                this._toast(r.connected ? 'సర్వర్ సేవ్ అయింది & కనెక్ట్ అయింది ✅' : 'సర్వర్ సేవ్ అయింది, కానీ కనెక్ట్ కాలేదు.');
            } catch (err) {
                this._toast(err.message);
            }
        });

        this.$('testBackendUrlBtn')?.addEventListener('click', async () => {
            const r = await this._refreshServerBadge(this.$('backendUrlInput').value);
            this._toast(r.connected ? 'సర్వర్ కనెక్షన్ విజయవంతం ✅' : 'సర్వర్ కనెక్ట్ కాలేదు.');
        });

        this.$('retryBackendUrlBtn')?.addEventListener('click', async () => {
            const r = await this._refreshServerBadge();
            if (r.connected && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
                this._connectGeminiLive();
            }
        });

        this.$('logoutBtn')?.addEventListener('click', async () => {
            this._stopVoiceSession();
            await logoutAccount();
            this.user = null;
            this.profile = null;
            this._showAuthView();
        });

        this.$('deleteAccountBtn')?.addEventListener('click', async () => {
            if (!confirm('మీ ఖాతా మరియు అన్ని వ్యక్తిగత వివరాలు శాశ్వతంగా తొలగించబడతాయి. కొనసాగించాలా?')) return;
            try {
                this._stopVoiceSession();
                await deleteFarmerAccount();
                this.user = null;
                this.profile = null;
                this._showAuthView();
                this._toast('మీ ఖాతా తొలగించబడింది.');
            } catch (err) {
                this._toast(err.message);
            }
        });
    }

    _switchTab(tabName) {
        document.body.dataset.tab = tabName;
        document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.nav === tabName));
        const map = {
            assistant: 'tabAssistant',
            diagnosis: 'tabDiagnosis',
            farm: 'tabFarm',
            history: 'tabHistory',
            profile: 'tabProfile',
        };
        Object.entries(map).forEach(([k, id]) => {
            this.$(id)?.classList.toggle('hidden', k !== tabName);
        });
        if (tabName === 'assistant') {
            requestAnimationFrame(() => this.avatar?.resize());
        }
        if (tabName === 'history') this._loadHistory();
        if (tabName === 'farm') this._loadLifecycle();
        if (tabName === 'profile') this._renderVoiceDiagnostics();
        if (tabName !== 'diagnosis') this._stopCamera();
    }

    _looksLikeCropProblem(text) {
        const t = (text || '').toLowerCase();
        return /మచ్చ|పురుగు|తెగులు|పసుపు|కుళ్ళు|ఆకు|ఫోటో|spot|yellow|pest|disease|leaf|photo|camera/.test(t);
    }

    async _triggerAutoCameraFlow() {
        this._setState(STATES.CAMERA_REQUEST);
        this._switchTab('diagnosis');
        await this._openCamera();
    }

    async _sendChatText() {
        const inp = this.$('chatTextInput');
        const text = (inp?.value || '').trim();
        if (!text) return;
        if (!(await this._verifyConnectivity())) return;
        inp.value = '';
        this._appendTranscript('user', text);

        if (this._looksLikeCropProblem(text)) {
            this._triggerAutoCameraFlow();
        }

        if (this.ws && this.ws.readyState === WebSocket.OPEN && this.wsReady) {
            this._setState(STATES.PROCESSING);
            this.ws.send(JSON.stringify({ type: 'text', text }));
            return;
        }

        this._setState(STATES.PROCESSING);
        try {
            const res = await authFetch('/api/ai/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    text,
                    farmer_profile: this.profile || {},
                    history: this.chatHistory.slice(-6),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.detail || 'Chat error');
            this._appendTranscript('assistant', data.telugu_text);
            this._fallbackSpeakTelugu(data.telugu_text);
        } catch (err) {
            this._setState(STATES.ERROR);
            this._toast(err.message);
        }
    }

    _appendTranscript(role, text) {
        const list = this.$('transcriptList');
        if (!list || !text) return;
        const div = document.createElement('div');
        div.className = `msg-bubble ${role}`;
        div.textContent = role === 'assistant' && !text.startsWith('🌿') ? `🌿 ${text}` : text;
        list.appendChild(div);
        list.scrollTop = list.scrollHeight;
        this.chatHistory.push({ role, text });
    }

    _drawWaveform(rms) {
        const canvas = this.$('waveformCanvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const bars = 14;
        const barW = 5;
        const gap = 4;
        ctx.fillStyle = '#34d399';
        for (let i = 0; i < bars; i++) {
            const h = Math.max(3, Math.min(22, (rms * 55 + Math.random() * 6) * (0.6 + (i % 3) * 0.2)));
            const x = i * (barW + gap);
            const y = (canvas.height - h) / 2;
            ctx.fillRect(x, y, barW, h);
        }
    }

    /* ─── Camera, Gallery & Automatic Analysis ─── */
    async _openCamera() {
        if (!navigator.mediaDevices?.getUserMedia) {
            this._toast('ఈ బ్రౌజర్‌లో లైవ్ కెమెరా లేదు. దయచేసి గ్యాలరీ లేదా కెమెరా ఫైల్ ఎంచుకోండి.');
            return;
        }
        try {
            this._stopCamera();
            this._setState(STATES.IMAGE_CAPTURE);
            this.cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } },
                audio: false,
            });
            const video = this.$('cameraVideo');
            video.srcObject = this.cameraStream;
            this.$('cameraBox')?.classList.remove('hidden');
        } catch {
            this._setState(STATES.IMAGE_CAPTURE);
            const msg = 'కెమెరా అనుమతి లేదు. దయచేసి గ్యాలరీ నుండి ఫోటో ఎంచుకోండి లేదా కెమెరా అనుమతి ఇవ్వండి.';
            this._toast(msg);
            if (!this._sendWsTextPrompt(`రైతుకు ఈ మాట తెలుగులో చెప్పండి: "${msg}"`)) {
                this._fallbackSpeakTelugu(msg);
            }
        }
    }

    _stopCamera() {
        if (this.cameraStream) {
            this.cameraStream.getTracks().forEach((t) => t.stop());
            this.cameraStream = null;
        }
        this.$('cameraBox')?.classList.add('hidden');
    }

    _captureCameraPhoto() {
        const video = this.$('cameraVideo');
        if (!video || !video.videoWidth) return;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        canvas.toBlob((blob) => {
            if (blob) {
                this._stopCamera();
                this._handleFileSelected(new File([blob], 'capture.jpg', { type: 'image/jpeg' }), true);
            }
        }, 'image/jpeg', 0.9);
    }

    _handleFileSelected(file, autoAnalyze = true) {
        if (!file) return;
        if (!file.type || !file.type.startsWith('image/')) {
            this._toast('దయచేసి ఫోటో ఫైల్ (JPEG/PNG) మాత్రమే ఎంచుకోండి.');
            return;
        }
        this.selectedFile = file;
        this.$('previewImage').src = URL.createObjectURL(file);
        this.$('previewBox')?.classList.remove('hidden');
        this.$('diagnosisResultCard')?.classList.add('hidden');
        if (autoAnalyze) {
            this._analyzeCrop();
        }
    }

    async _analyzeCrop() {
        if (!this.selectedFile || this.isAnalyzing) return;
        if (!(await this._verifyConnectivity())) return;

        this.isAnalyzing = true;
        this._setState(STATES.IMAGE_ANALYSIS);
        const analyzeBtn = this.$('analyzeCropBtn');
        if (analyzeBtn) analyzeBtn.disabled = true;
        this.$('diagLoader')?.classList.remove('hidden');
        this.$('diagnosisResultCard')?.classList.add('hidden');

        try {
            const fd = new FormData();
            fd.append('file', this.selectedFile);
            fd.append('crop_hint', this.profile?.current_crop || '');

            const res = await authFetch('/predict', { method: 'POST', body: fd });
            const data = await res.json();
            if (!res.ok) throw new Error(data.detail || 'పంట విశ్లేషణ విఫలమైంది.');

            this.latestPrediction = data.prediction;
            this._renderDiagnosisResult(data);

            await authFetch('/api/diagnosis/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    image_hash: data.image_hash || '',
                    prediction: data.prediction,
                }),
            }).catch(() => {});

            this._loadVideos(data.prediction.crop, data.prediction.disease);
            this._explainDiagnosisIn3D();
        } catch (err) {
            this._setState(STATES.ERROR);
            this._toast(err.message);
        } finally {
            this.isAnalyzing = false;
            if (analyzeBtn) analyzeBtn.disabled = false;
            this.$('diagLoader')?.classList.add('hidden');
        }
    }

    _renderDiagnosisResult(data) {
        const p = data.prediction;
        const q = data.image_quality || {};
        this.$('resQualityBadge').textContent = `నాణ్యత: ${q.quality_label || 'Good'}`;
        this.$('resCropTitle').textContent = `${p.crop_te || p.crop} (${p.crop || 'Unknown'})`;
        this.$('resDiseaseTitle').textContent = p.disease || 'Unknown';
        this.$('resConfidence').textContent = `${Math.round(p.confidence_percent || 0)}%`;
        this.$('resExplanation').textContent = p.explanation_te || p.uncertainty_message_te || '';
        this.$('diagnosisResultCard')?.classList.remove('hidden');

        document.querySelectorAll('.subtab-btn').forEach((b, idx) => b.classList.toggle('active', idx === 0));
        this._renderResultSubtab('symptoms');
    }

    _renderResultSubtab(key) {
        const p = this.latestPrediction || {};
        const tr = p.treatment || {};
        const box = this.$('resSubtabContent');
        if (!box) return;
        if (key === 'symptoms') {
            box.textContent = p.symptoms || 'లక్షణాలు అందుబాటులో లేవు.';
        } else if (key === 'organic') {
            const orgData = p.organic_recommendations;
            if (orgData?.recommendations?.length) {
                box.innerHTML = this._renderOrganicCardsHtml(orgData);
            } else {
                box.textContent = orgData?.message_te || tr.organic || 'సేంద్రియ సూచనలు లేవు.';
            }
        } else if (key === 'chemical') {
            const chemData = p.chemical_recommendations;
            if (chemData) {
                box.innerHTML = this._renderChemicalCardsHtml(chemData);
            } else {
                box.textContent = tr.chemical || 'రసాయనిక మందుల సూచన అవసరం లేదు / లేదు.';
            }
        } else if (key === 'compare') {
            const cmp = p.approach_comparison;
            if (cmp?.rows?.length) {
                box.innerHTML = this._renderComparisonHtml(cmp);
            } else {
                box.textContent = 'పోలిక వివరాలు అందుబాటులో లేవు.';
            }
        } else if (key === 'prevention') {
            box.textContent = [p.prevention, tr.irrigation].filter(Boolean).join('\n\n') || 'నివారణ సూచనలు అందుబాటులో లేవు.';
        }
    }

    _renderOrganicCardsHtml(orgData) {
        const recs = orgData?.recommendations || [];
        if (!recs.length) {
            return `<div class="adv-warn">${orgData?.message_te || 'సేంద్రియ సూచనలు అందుబాటులో లేవు.'}</div>`;
        }
        return `<p><strong>${orgData.message_te || ''}</strong></p>` + recs.map((r, i) => `
            <div class="adv-card">
                <span class="adv-badge">${i + 1}. ${r.evidence_level || 'Verified Practice'}</span>
                <div><strong>${r.title_te || ''} (${r.title_en || ''})</strong></div>
                <div><b>ఎందుకు:</b> ${r.why_relevant_te || ''}</div>
                <div><b>మోతాదు & విధానం:</b> ${r.dosage_te || ''}</div>
                <div><b>దశ:</b> ${r.stage_te || ''} • <b>వ్యవధి:</b> ${r.frequency_te || ''}</div>
                <div><b>జాగ్రత్తలు:</b> ${r.precautions_te || ''}</div>
                <div><small>📚 ఆధారం: ${r.reference || ''}</small></div>
            </div>
        `).join('');
    }

    _renderChemicalCardsHtml(chemData) {
        const prods = chemData?.products || [];
        const warn = `<div class="adv-warn">${chemData?.safety_warnings_te || ''}</div>`;
        if (!prods.length) {
            return `<div class="adv-warn">${chemData?.message_te || 'రిజిస్టర్డ్ మందు నిర్ధారించబడలేదు.'}</div>${warn}`;
        }
        const harvestBanner = chemData.harvest_warning_te ? `<div class="adv-warn">⏳ ${chemData.harvest_warning_te}</div>` : '';
        const cards = prods.map((p, i) => `
            <div class="adv-card chem">
                <span class="adv-badge chem">Top ${i + 1} Verified CIBRC/ICAR</span>
                <div><strong>${p.brand_name}</strong> (${p.manufacturer})</div>
                <div><b>Active Ingredient:</b> ${p.active_ingredient} • <b>Formulation:</b> ${p.formulation}</div>
                <div><b>లక్ష్య పంట / సమస్య:</b> ${p.target_crop} — ${p.target_pest_disease}</div>
                <div><b>మోతాదు:</b> ${p.approved_dosage} • <b>నీరు:</b> ${p.water_quantity}</div>
                <div><b>పద్ధతి & దశ:</b> ${p.application_method} (${p.growth_stage})</div>
                <div><b>PHI (కోతకు ముందు విరామం):</b> ${p.phi_days} రోజులు • <b>Re-entry:</b> ${p.re_entry_interval}</div>
                <div><b>PPE భద్రత:</b> ${p.ppe_safety}</div>
                <div><small>🏛️ ${p.source} (Verified: ${p.last_verified_date})</small></div>
            </div>
        `).join('');
        return `<p><strong>${chemData.message_te || ''}</strong></p>${harvestBanner}${cards}${warn}`;
    }

    _renderComparisonHtml(cmp) {
        const rows = (cmp?.rows || []).map((r) => `
            <tr>
                <td><strong>${r.factor_te || r.factor}</strong></td>
                <td>${r.organic_te}</td>
                <td>${r.chemical_te}</td>
            </tr>
        `).join('');
        return `
            <table class="cmp-table">
                <thead><tr><th>అంశం</th><th>సేంద్రియ పద్ధతి</th><th>రసాయనిక పద్ధతి</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>
            <div class="adv-card" style="margin-top:8px;">
                <div><b>సేంద్రియ పరిమితి:</b> ${cmp.organic_limitations_te || ''}</div>
                <div><b>రసాయనిక పరిమితి:</b> ${cmp.chemical_limitations_te || ''}</div>
                <div><b>సమగ్ర సస్యరక్షణ (IPM):</b> ${cmp.ipm_note_te || ''}</div>
            </div>
        `;
    }

    async _lookupAdvisory() {
        const crop = this.$('advCropSelect')?.value || 'Paddy';
        const problem = (this.$('advProblemInput')?.value || '').trim();
        const harvestRaw = (this.$('advHarvestDaysInput')?.value || '').trim();
        const box = this.$('advResultsBox');
        if (!box) return;
        box.innerHTML = '<p>వివరాలు లోడ్ అవుతున్నాయి...</p>';
        try {
            const res = await authFetch('/api/advisory/recommend', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    crop,
                    disease_or_pest: problem || 'Unknown',
                    growth_stage: this.profile?.crop_stage || '',
                    harvest_proximity_days: harvestRaw ? Number(harvestRaw) : null,
                    uncertain: !problem,
                }),
            });
            const data = await res.json();
            box.innerHTML = `
                <h4 style="margin-top:10px;">🌿 సేంద్రియ & జీవ సలహాలు</h4>
                ${this._renderOrganicCardsHtml(data.organic)}
                <h4 style="margin-top:12px;">🧪 ధృవీకరించిన రసాయనిక ఉత్పత్తులు (Top 3)</h4>
                ${this._renderChemicalCardsHtml(data.chemical)}
                <h4 style="margin-top:12px;">⚖️ సేంద్రియ vs రసాయనిక పోలిక</h4>
                ${this._renderComparisonHtml(data.comparison)}
                <button id="advSpeak3DBtn" class="btn-emerald" type="button" style="margin-top:10px;">🗣️ 3D సహాయకురాలితో వివరించు</button>
            `;
            this.$('advSpeak3DBtn')?.addEventListener('click', () => {
                const orgFirst = data.organic?.recommendations?.[0];
                const chemFirst = data.chemical?.products?.[0];
                const speech = `రైతు గారు, మీ ${crop} పంటలో ${problem || 'ఈ సమస్య'} కోసం ముందుగా సేంద్రియ పద్ధతిలో ${orgFirst ? orgFirst.title_te + ' (' + orgFirst.dosage_te + ')' : data.organic?.message_te} పాటించండి. ${chemFirst ? 'అవసరమైతే రిజిస్టర్డ్ మందు ' + chemFirst.brand_name + ' (' + chemFirst.approved_dosage + ', PHI ' + chemFirst.phi_days + ' రోజులు) వాడవచ్చు.' : ''}`;
                this._switchTab('assistant');
                this._appendTranscript('assistant', speech);
                if (!this._sendWsTextPrompt(`ఈ వ్యవసాయ సలహాను రైతుకు తెలుగులో ఆత్మీయంగా వివరించండి: "${speech}"`)) {
                    this._fallbackSpeakTelugu(speech);
                }
            });
        } catch (err) {
            box.innerHTML = `<div class="adv-warn">సలహా పొందలేకపోయాము: ${err.message}</div>`;
        }
    }

    async _loadOrganicLibrary() {
        const grid = this.$('organicMethodsGrid');
        const detail = this.$('organicMethodDetail');
        if (!grid) return;
        try {
            const res = await fetch(`${getBackendBaseUrl()}/api/organic/methods`);
            const data = await res.json();
            const methods = data.methods || [];
            grid.innerHTML = methods.map((m) => `<button type="button" class="organic-chip-btn" data-mid="${m.id}">${m.name_te}</button>`).join('');
            grid.querySelectorAll('.organic-chip-btn').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    grid.querySelectorAll('.organic-chip-btn').forEach((b) => b.classList.remove('active'));
                    btn.classList.add('active');
                    if (detail) {
                        detail.classList.remove('hidden');
                        detail.innerHTML = 'వివరాలు లోడ్ అవుతున్నాయి...';
                    }
                    const r2 = await fetch(`${getBackendBaseUrl()}/api/organic/methods/${encodeURIComponent(btn.dataset.mid)}`);
                    const d2 = await r2.json();
                    const m = d2.method;
                    const vids = d2.videos || [];
                    if (detail && m) {
                        const ings = (m.ingredients || []).map((g) => `<li>${g.name_te} (${g.name}): <b>${g.quantity}</b></li>`).join('');
                        const steps = (m.preparation?.steps_te || []).map((s) => `<li>${s}</li>`).join('');
                        const vidHtml = vids.length
                            ? `<div style="margin-top:8px;"><b>🎥 వీడియోలు:</b><br>${vids.map((v) => `<a href="${v.url}" target="_blank" rel="noopener">▶ ${v.title}</a>`).join('<br>')}</div>`
                            : '';
                        detail.innerHTML = `
                            <span class="adv-badge">${m.evidence_level}</span>
                            <h4 style="margin:4px 0;">${m.name_te} (${m.name_en})</h4>
                            <p>${m.explanation_te}</p>
                            <div><b>పదార్థాలు:</b><ul style="margin:4px 0 8px 18px;">${ings}</ul></div>
                            <div><b>తయారీ విధానం (${m.preparation?.fermentation_time || ''}):</b><ol style="margin:4px 0 8px 18px;">${steps}</ol></div>
                            <div><b>వాడే విధానం & మోతాదు:</b> ${m.application?.method} — ${m.application?.dosage_dilution}</div>
                            <div><b>జాగ్రత్తలు:</b> ${m.application?.precautions}</div>
                            <div><b>పరిమితులు:</b> ${m.limitations}</div>
                            <div><small>📚 ${m.source}</small></div>
                            ${vidHtml}
                        `;
                    }
                });
            });
        } catch {
            grid.innerHTML = '<p class="empty-msg">సేంద్రియ విధానాలు లోడ్ కాలేదు.</p>';
        }
    }

    async _loadVideos(crop, disease) {
        const wrap = this.$('resVideosWrap');
        const list = this.$('resVideosList');
        if (!wrap || !list || !crop || crop === 'Unknown') {
            wrap?.classList.add('hidden');
            return;
        }
        try {
            const res = await fetch(`${getBackendBaseUrl()}/api/diagnosis/videos?crop=${encodeURIComponent(crop)}&disease=${encodeURIComponent(disease || '')}`);
            const data = await res.json();
            const videos = data.videos || [];
            if (!videos.length) {
                wrap.classList.add('hidden');
                return;
            }
            list.innerHTML = videos
                .map((v) => `<a class="video-item" href="${v.url}" target="_blank" rel="noopener"><span>▶ ${v.title}</span><span>చూడు ↗</span></a>`)
                .join('');
            wrap.classList.remove('hidden');
        } catch {
            wrap.classList.add('hidden');
        }
    }

    _explainDiagnosisIn3D() {
        const p = this.latestPrediction;
        if (!p) return;
        this._switchTab('assistant');
        this._setState(STATES.RESULT_EXPLANATION, p.explanation_te || p.disease);

        const spokenSummary = p.uncertain
            ? `${p.uncertainty_message_te || 'ఫోటో స్పష్టత తక్కువగా ఉంది. దయచేసి మరో స్పష్టమైన ఫోటో తీయండి.'}`
            : `${p.crop_te || p.crop} పంటలో ${p.disease} (నమ్మకం ${Math.round(p.confidence_percent || 0)}%) గుర్తించబడింది. ${p.explanation_te || ''} సేంద్రియ చికిత్స: ${p.treatment?.organic || 'అందుబాటులో లేదు'}. రసాయనిక చికిత్స: ${p.treatment?.chemical || 'అవసరం లేదు'}.`;

        this._appendTranscript('assistant', spokenSummary);

        if (this.ws && this.ws.readyState === WebSocket.OPEN && this.wsReady) {
            this.ws.send(JSON.stringify({ type: 'diagnosis_result', prediction: p }));
        } else {
            this._fallbackSpeakTelugu(spokenSummary);
        }
    }

    /* ─── My Farm & History & Profile ─── */
    _renderFarmSummary() {
        const grid = this.$('farmSummaryGrid');
        if (!grid) return;
        const p = this.profile || {};
        const items = [
            ['రైతు', p.farmer_name],
            ['గ్రామం / జిల్లా', [p.village, p.district].filter(Boolean).join(', ')],
            ['ప్రస్తుత పంట', p.current_crop],
            ['నేల రకం', p.soil_type],
            ['నీటి పారుదల', p.irrigation_method],
            ['పంట దశ', p.crop_stage],
            ['భూమి', p.land_size],
            ['అనుభవం', p.farming_experience],
        ];
        grid.innerHTML = items
            .map(([k, v]) => `<div class="farm-stat"><small>${k}</small><strong>${v || 'ఇవ్వలేదు'}</strong></div>`)
            .join('');
    }

    async _loadLifecycle() {
        const crop = this.$('lifecycleCropSelect')?.value || 'Tomato';
        const list = this.$('lifecycleList');
        if (!list) return;
        try {
            const res = await fetch(`${getBackendBaseUrl()}/api/advisory/lifecycle?crop=${encodeURIComponent(crop)}`);
            const data = await res.json();
            const stages = data.stages || [];
            list.innerHTML = stages.length
                ? stages
                      .map((s) => {
                          const title = s.title_te || s.stage || s.title || '';
                          const tips = Array.isArray(s.tips_te)
                              ? `<ul style="margin:6px 0 0 18px;">${s.tips_te.map((t) => `<li>${t}</li>`).join('')}</ul>`
                              : `<p>${s.guidance || s.description || ''}</p>`;
                          return `<div class="stage-card"><strong>${title}</strong>${tips}</div>`;
                      })
                      .join('')
                : '<p class="empty-msg">ఈ పంట దశల వివరాలు అందుబాటులో లేవు.</p>';
        } catch {
            list.innerHTML = '<p class="empty-msg">లోడ్ చేయలేకపోయాము.</p>';
        }
    }

    async _loadHistory() {
        const list = this.$('historyList');
        if (!list) return;
        try {
            const res = await authFetch('/api/diagnosis/history');
            const data = await res.json();
            const items = data.history || [];
            list.innerHTML = items.length
                ? items
                      .map(
                          (h) =>
                              `<div class="history-card"><strong>${h.crop} — ${h.disease}</strong><div>నమ్మకం: ${Math.round(h.confidence_percent || 0)}% • ${new Date(h.created_at).toLocaleDateString()}</div></div>`
                      )
                      .join('')
                : '<p class="empty-msg">ఇంకా పంట పరీక్షల చరిత్ర లేదు.</p>';
        } catch {
            list.innerHTML = '<p class="empty-msg">చరిత్ర పొందడంలో సమస్య వచ్చింది.</p>';
        }
    }

    async _renderVoiceDiagnostics() {
        const grid = this.$('voiceDiagGrid');
        if (!grid) return;
        const m = this.audio ? this.audio.getMetrics() : {};
        let env = { platform: window.Capacitor ? 'Android WebView' : 'Mobile Chrome / Web', webViewVersion: navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] || 'unknown', micGranted: this.micPermissionGranted };
        const vb = window.Capacitor?.Plugins?.VoiceBridge;
        if (vb) {
            try { env = await vb.getEnvironment(); } catch {}
        }
        const wsState = this.ws ? ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'][this.ws.readyState] : 'NONE';
        const rows = [
            ['Platform', env.platform],
            ['WebView / Chrome', env.webViewVersion || 'unknown'],
            ['Secure Context', m.isSecureContext ? 'Yes' : 'No'],
            ['Mic Permission', env.micGranted ? 'Granted' : 'Denied / Prompt'],
            ['mediaDevices', m.hasMediaDevices ? 'Available' : 'Missing'],
            ['getUserMedia', m.hasGetUserMedia ? 'Available' : 'Missing'],
            ['Mic Stream', this.audio?.isCapturing ? 'Active' : 'Inactive'],
            ['Audio Tracks', `${m.trackCount ?? 0} (${m.trackReadyState || 'none'})`],
            ['AudioContext (Play)', m.playCtxState || 'none'],
            ['AudioWorklet', m.workletAvailable ? 'Available' : 'Fallback / Off'],
            ['WebSocket Status', wsState],
            ['Gemini Session', this.wsReady ? 'Ready' : 'Not Ready'],
            ['Audio Chunks', `${m.chunksReceived || 0} (${m.bytesReceived || 0} B)`],
            ['Playback Queue', `${m.queueLength || 0} (${m.playbackStarted ? 'Started' : 'Idle'})`],
            ['Last Audio', m.lastAudioResponseAt || 'None'],
            ['Exact Last Error', m.lastError || 'None'],
        ];
        grid.innerHTML = rows
            .map(([k, v]) => `<div class="farm-stat"><small>${k}</small><strong>${v}</strong></div>`)
            .join('');
    }

    _populateProfileUI() {
        const p = this.profile || {};
        if (this.$('profName')) this.$('profName').value = p.farmer_name || '';
        if (this.$('profPhone')) this.$('profPhone').value = p.phone_number || '';
        if (this.$('profVillage')) this.$('profVillage').value = p.village || '';
        if (this.$('profMandal')) this.$('profMandal').value = p.mandal || '';
        if (this.$('profDistrict')) this.$('profDistrict').value = p.district || '';
        if (this.$('profCurrentCrop')) this.$('profCurrentCrop').value = p.current_crop || '';
        if (this.$('profMainCrops')) this.$('profMainCrops').value = p.main_crops || '';
        if (this.$('profLandSize')) this.$('profLandSize').value = p.land_size || '';
        if (this.$('profSoilType')) this.$('profSoilType').value = p.soil_type || '';
        if (this.$('profIrrigation')) this.$('profIrrigation').value = p.irrigation_method || '';
        if (this.$('profCropStage')) this.$('profCropStage').value = p.crop_stage || '';
        if (this.$('profExperience')) this.$('profExperience').value = p.farming_experience || '';
        if (this.$('profPreference') && p.treatment_preference) {
            this.$('profPreference').value = p.treatment_preference;
        }
    }

    _toast(msg) {
        const b = this.$('toastBanner');
        if (!b) return;
        b.textContent = msg;
        b.classList.remove('hidden');
        setTimeout(() => b.classList.add('hidden'), 3200);
    }
}

window.addEventListener('DOMContentLoaded', () => {
    const app = new RythuMitraApp();
    window._rythuApp = app;
    app.init();
});
