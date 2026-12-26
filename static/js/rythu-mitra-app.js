/**
 * AI Rythu Mitra — Live Voice & Camera Conversation Controller
 * Connects Three.js 3D Character + Web Audio Engine + Gemini Live WebSocket + CropDoc Camera.
 */

import { RythuAvatar3D } from '/static/js/avatar-3d.js?v=12';
import { VoiceAudioEngine } from '/static/js/voice-audio.js?v=12';
import { NetworkManager, NETWORK_MODES } from '/static/js/network-manager.js?v=12';
import { compressLeafImage, SmartImageUploader } from '/static/js/smart-upload.js?v=12';
import {
    isOnDeviceOnnxAvailable,
    getOnDeviceModelStatus,
    runOnDeviceDiagnosis,
    registerNativeTtsListener,
    speakTeluguNative,
    stopSpeakingNative,
    answerOfflineTeluguQuery,
} from '/static/js/ondevice-onnx.js?v=12';

const INITIAL_GREETING_TE =
    'నమస్కారం రైతు గారూ! నేను మీ రైతు మిత్రుడిని. మీ పంట సమస్యలు ఏవైనా నాతో మాట్లాడండి. మీకు సహాయం చేయడానికి నేను సిద్ధంగా ఉన్నాను.';

const STATE_LABELS_TE = {
    idle: 'సిద్ధంగా ఉన్నాను',
    listening: 'మీ మాట వింటున్నాను...',
    thinking: 'ఆలోచిస్తున్నాను...',
    speaking: 'సమాధానం చెబుతున్నాను...',
    interrupted: 'మీ మాట వింటున్నాను...',
    camera_guidance: 'ఆకు ఫోటో తీయడానికి సహాయం...',
    diagnosis_explanation: 'పంట పరీక్ష ఫలితం వివరిస్తున్నాను...',
};

const TRANSCRIPT_STORAGE_KEY = 'rythu_mitra_transcript_v1';

class RythuMitraApp {
    constructor() {
        this.avatar = null;
        this.audio = null;
        this.ws = null;
        this.isCallActive = false;
        this.isMuted = false;
        this.isOnline = navigator.onLine;
        this.providerStatus = { ready: false, has_api_key: false };
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 4;
        this.heartbeatTimer = null;

        this.currentState = 'idle';
        this.micLevel = 0;
        this.assistantLevel = 0;
        this.transcript = [];
        this.pendingTurnComplete = false;
        this.sessionMemory = { crop_name: null, current_problem: null, latest_diagnosis: null };
        this.networkManager = null;
        this.uploader = new SmartImageUploader();
        this.compressedInfo = null;

        // Camera state
        this.cameraStream = null;
        this.capturedBlob = null;
        this.pendingCameraReason = '';
        this._activeDiagnosisReqId = 0;
        this._previewObjectUrl = null;

        this.els = {};
    }

    async init() {
        this._cacheElements();
        this._bindEvents();
        this._loadTranscript();
        this._updateNetworkBadge();

        // Initialize 3D character centrally
        this.avatar = new RythuAvatar3D(this.els.avatarStage, {
            modelUrl: '/static/models/rythu-mitra.glb',
            onLoaded: (info) => {
                this.els.avatarLoader.classList.add('hidden');
                console.log('3D Avatar loaded:', info);
            },
            onError: () => {
                this.els.avatarLoader.textContent = '3D మోడల్ లోడ్ కాలేదు. దయచేసి పేజీని రిఫ్రెష్ చేయండి.';
            },
        });
        this.avatar.init();

        // Expose diagnostics for testing
        window.RythuMitraDebug = {
            getAvatarDiagnostics: () => this.avatar?.getDiagnostics(),
            getAudioMetrics: () => this.audio?.getMetrics(),
            getNetworkMetrics: () => this.networkManager?.getMetrics(),
            setState: (s) => this.setAssistantState(s),
            setEmotion: (e) => this.avatar?.setEmotion(e),
            setGesture: (g, i) => this.avatar?.setGesture(g, i),
            applyConversationalTurn: (t, s) => this.avatar?.applyConversationalTurn(t, s),
            enqueueSpeechText: (t) => this.avatar?.enqueueSpeechText(t),
            showDiagnosisCard: (p) => this._showVisualContext(p),
            getState: () => this.currentState,
        };

        // Initialize Audio Engine
        this.audio = new VoiceAudioEngine({
            onPcmChunk: (pcmBuffer) => {
                if (this.ws && this.ws.readyState === WebSocket.OPEN && this.isCallActive) {
                    this.ws.send(pcmBuffer);
                }
            },
            onSpeechStart: () => {
                if (this.isCallActive) {
                    this.setAssistantState('listening');
                }
            },
            onSpeechEnd: () => {
                if (this.isCallActive && this.currentState === 'listening') {
                    this.audio?.markUserSpeechEnd();
                    this.setAssistantState('thinking');
                    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                        this.ws.send(JSON.stringify({ type: 'audio_stream_end' }));
                    }
                }
            },
            onMicLevel: (lvl) => {
                this.micLevel = lvl;
            },
            onAssistantLevel: (lvl, high) => {
                this.assistantLevel = lvl;
            },
            onAssistantBands: (bands) => {
                this.avatar?.setAudioBands(bands);
            },
            onBargeIn: () => {
                this.pendingTurnComplete = false;
                this.setAssistantState('interrupted');
                setTimeout(() => {
                    if (this.isCallActive && this.currentState === 'interrupted') {
                        this.setAssistantState('listening');
                    }
                }, 450);
            },
            onPlaybackEnded: () => {
                if (this.pendingTurnComplete) {
                    this.pendingTurnComplete = false;
                    this.setAssistantState(this.isCallActive ? 'listening' : 'idle');
                }
            },
        });

        this._startWaveformLoop();
        this._initNativeOnDeviceBridge();
        await this._checkVoiceStatus();

        // Add initial greeting if transcript is empty
        if (this.transcript.length === 0) {
            this.appendTranscript('assistant', INITIAL_GREETING_TE);
        }

        window.addEventListener('online', () => this._handleNetworkChange(true));
        window.addEventListener('offline', () => this._handleNetworkChange(false));

        this.networkManager = new NetworkManager({
            onModeChange: (mode, metrics) => this._onConnectivityModeChange(mode, metrics),
        });
        this.networkManager.start();
        this._syncLowDataButton();
        this._updateSyncPendingBadge();
    }

    _cacheElements() {
        const $ = (id) => document.getElementById(id);
        this.els = {
            avatarStage: $('avatarStage'),
            avatarLoader: $('avatarLoader'),
            statePill: $('statePill'),
            stateText: $('stateText'),
            networkBadge: $('networkBadge'),
            syncPendingBadge: $('syncPendingBadge'),
            lowDataToggleBtn: $('lowDataToggleBtn'),
            micPermBadge: $('micPermBadge'),
            camPermBadge: $('camPermBadge'),
            waveformCanvas: $('waveformCanvas'),
            transcriptList: $('transcriptList'),
            transcriptDrawer: $('transcriptDrawer'),
            toggleTranscriptBtn: $('toggleTranscriptBtn'),
            clearTranscriptBtn: $('clearTranscriptBtn'),
            startCallBtn: $('startCallBtn'),
            muteBtn: $('muteBtn'),
            cameraBtn: $('cameraBtn'),
            endCallBtn: $('endCallBtn'),
            offlineInputBar: $('offlineInputBar'),
            offlineTextInput: $('offlineTextInput'),
            offlineSendBtn: $('offlineSendBtn'),
            noticeBanner: $('noticeBanner'),
            // Camera Modal
            cameraModal: $('cameraModal'),
            cameraPermissionView: $('cameraPermissionView'),
            cameraPreviewView: $('cameraPreviewView'),
            cameraResultView: $('cameraResultView'),
            cameraReasonText: $('cameraReasonText'),
            allowCameraBtn: $('allowCameraBtn'),
            galleryFallbackBtn: $('galleryFallbackBtn'),
            galleryFileInput: $('galleryFileInput'),
            closeCameraBtn: $('closeCameraBtn'),
            cameraVideo: $('cameraVideo'),
            cameraCanvas: $('cameraCanvas'),
            capturedPreviewImg: $('capturedPreviewImg'),
            capturePhotoBtn: $('capturePhotoBtn'),
            retakePhotoBtn: $('retakePhotoBtn'),
            confirmPhotoBtn: $('confirmPhotoBtn'),
            cancelUploadBtn: $('cancelUploadBtn'),
            uploadSizeInfo: $('uploadSizeInfo'),
            uploadProgressWrap: $('uploadProgressWrap'),
            uploadProgressBar: $('uploadProgressBar'),
            diagnosisSummaryBox: $('diagnosisSummaryBox'),
            doneCameraBtn: $('doneCameraBtn'),
            visualContextPanel: $('visualContextPanel'),
            closeCtxPanelBtn: $('closeCtxPanelBtn'),
            ctxCropDisease: $('ctxCropDisease'),
            ctxHealthBadge: $('ctxHealthBadge'),
            ctxConfidenceBadge: $('ctxConfidenceBadge'),
            ctxSeverityBadge: $('ctxSeverityBadge'),
            ctxModeBadge: $('ctxModeBadge'),
            ctxPlainSummary: $('ctxPlainSummary'),
            ctxCropCandidates: $('ctxCropCandidates'),
            ctxComparisonNote: $('ctxComparisonNote'),
            ctxUncertaintyNote: $('ctxUncertaintyNote'),
            ctxSymptoms: $('ctxSymptoms'),
            ctxCause: $('ctxCause'),
            ctxOtherDiagnoses: $('ctxOtherDiagnoses'),
            ctxSmartQuestions: $('ctxSmartQuestions'),
            ctxScientificText: $('ctxScientificText'),
            ctxUnifiedSections: $('ctxUnifiedSections'),
            ctxOrganicList: $('ctxOrganicList'),
            ctxChemicalList: $('ctxChemicalList'),
            ctxPreventionList: $('ctxPreventionList'),
            ctxVideoList: $('ctxVideoList'),
            ctxAdvisoryBody: $('ctxAdvisoryBody'),
            readAloudBtn: $('readAloudBtn'),
            quickDiagBtn: $('quickDiagBtn'),
            topProfileBtn: $('topProfileBtn'),
            refreshHistoryBtn: $('refreshHistoryBtn'),
            saveProfileBtn: $('saveProfileBtn'),
            backendUrlInput: $('backendUrlInput'),
            saveBackendUrlBtn: $('saveBackendUrlBtn'),
            profCrop: $('profCrop'),
            profSoil: $('profSoil'),
            profIrrigation: $('profIrrigation'),
            profDistrict: $('profDistrict'),
            tabHome: $('tabHome'),
            tabDiagnosis: $('tabDiagnosis'),
            tabHistory: $('tabHistory'),
            tabProfile: $('tabProfile'),
            saveDiagnosisBtn: $('saveDiagnosisBtn'),
            historyModalList: $('historyModalList'),
        };
    }

    _bindEvents() {
        this.els.startCallBtn.addEventListener('click', () => this.startConversation());
        this.els.endCallBtn.addEventListener('click', () => this.endConversation());
        this.els.muteBtn.addEventListener('click', () => this.toggleMute());
        this.els.cameraBtn.addEventListener('click', () =>
            this.openCameraModal('మీ పంట ఆకును స్పష్టంగా చూపించండి. నేను వ్యాధిని గుర్తించి చికిత్స చెబుతాను.')
        );
        this.els.quickDiagBtn?.addEventListener('click', () => {
            this.switchTab('diagnosis');
            this.openCameraModal('మీ పంట ఆకును కెమెరాతో తీయండి లేదా గ్యాలరీ నుండి ఎంచుకోండి.');
        });
        this.els.topProfileBtn?.addEventListener('click', () => this.switchTab('profile'));
        this.els.refreshHistoryBtn?.addEventListener('click', () => this._openHistoryModal());
        this.els.saveProfileBtn?.addEventListener('click', () => this._saveProfile());
        if (this.els.backendUrlInput) {
            this.els.backendUrlInput.value = localStorage.getItem('rythu_backend_url') || '';
        }
        this.els.saveBackendUrlBtn?.addEventListener('click', async () => {
            const val = (this.els.backendUrlInput?.value || '').trim().replace(/\/+$/, '');
            if (!val) {
                localStorage.removeItem('rythu_backend_url');
                this.providerStatus = { ready: false, has_api_key: false };
                this.showNotice('సర్వర్ URL క్లియర్ చేయబడింది (లోకల్ మోడ్).', 'info');
                this._updateNetworkBadge();
                return;
            }
            if (!/^https?:\/\/.+/i.test(val)) {
                this.showNotice('దయచేసి సరైన https:// సర్వర్ URL నమోదు చేయండి.', 'error');
                return;
            }
            localStorage.setItem('rythu_backend_url', val);
            await this.networkManager?.probe();
            await this._checkVoiceStatus();
            if (this.providerStatus.ready) {
                this.showNotice(`సర్వర్ & Gemini సిద్ధంగా ఉన్నాయి: ${val}`, 'success');
            } else if (this.isOnline) {
                this.showNotice(`సర్వర్ కనెక్ట్ అయింది, కానీ Gemini కీ సిద్ధంగా లేదు.`, 'warning');
            } else {
                this.showNotice(`సర్వర్ URL సేవ్ అయింది, కానీ కనెక్ట్ కాలేదు: ${val}`, 'warning');
            }
        });

        document.querySelectorAll('.nav-item[data-nav]').forEach((btn) => {
            btn.addEventListener('click', () => this.switchTab(btn.dataset.nav));
        });

        window.addEventListener('popstate', () => {
            if (!this.els.cameraModal.classList.contains('hidden')) {
                this.closeCameraModal();
            } else if (document.body.dataset.tab !== 'home') {
                this.switchTab('home', false);
            }
        });

        this.els.toggleTranscriptBtn.addEventListener('click', () => {
            this.els.transcriptDrawer.classList.toggle('collapsed');
        });
        this.els.clearTranscriptBtn.addEventListener('click', () => {
            this.transcript = [];
            localStorage.removeItem(TRANSCRIPT_STORAGE_KEY);
            this._renderTranscript();
        });

        // Offline / fallback text input
        this.els.offlineSendBtn.addEventListener('click', () => this._sendFallbackText());
        this.els.offlineTextInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this._sendFallbackText();
        });

        // Camera modal events
        this.els.closeCameraBtn.addEventListener('click', () => this.closeCameraModal());
        this.els.allowCameraBtn.addEventListener('click', () => this._startCameraStream());
        this.els.galleryFallbackBtn.addEventListener('click', () => this.els.galleryFileInput.click());
        this.els.galleryFileInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                this._handleGalleryFile(e.target.files[0]);
            }
        });
        this.els.capturePhotoBtn.addEventListener('click', () => this._captureFrame());
        this.els.retakePhotoBtn.addEventListener('click', () => this._retakePhoto());
        this.els.confirmPhotoBtn.addEventListener('click', () => this._submitLeafPhoto());
        this.els.cancelUploadBtn.addEventListener('click', () => this.uploader.cancel());
        this.els.lowDataToggleBtn.addEventListener('click', () => {
            const next = !this.networkManager?.manualLowData;
            this.networkManager?.setManualLowData(next);
            this._syncLowDataButton();
        });
        this.els.doneCameraBtn?.addEventListener('click', () => this.closeCameraModal());
        this.els.closeCtxPanelBtn?.addEventListener('click', () => {
            this.els.visualContextPanel.classList.add('hidden');
            document.body.classList.remove('has-context-panel');
        });
        this.els.readAloudBtn?.addEventListener('click', () => this._readDiagnosisAloud());
        this.els.saveDiagnosisBtn?.addEventListener('click', () => this._saveCurrentDiagnosis());
        document.querySelectorAll('.ctx-tab').forEach((btn) => {
            btn.addEventListener('click', () => this._switchTreatmentTab(btn.dataset.tab));
        });
    }

    switchTab(tabName, pushHistory = true) {
        const tabs = {
            home: this.els.tabHome,
            diagnosis: this.els.tabDiagnosis,
            history: this.els.tabHistory,
            profile: this.els.tabProfile,
        };
        if (!tabs[tabName]) return;

        document.body.dataset.tab = tabName;
        Object.entries(tabs).forEach(([k, el]) => {
            el?.classList.toggle('hidden', k !== tabName);
            el?.classList.toggle('active', k === tabName);
        });
        document.querySelectorAll('.nav-item[data-nav]').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.nav === tabName);
        });

        if (pushHistory && window.history?.pushState) {
            window.history.pushState({ tab: tabName }, '', `#${tabName}`);
        }
        if (tabName === 'history') this._openHistoryModal();
        if (tabName === 'profile') this._loadProfile();
    }

    _initNativeOnDeviceBridge() {
        this.onDeviceStatus = { available: isOnDeviceOnnxAvailable(), loaded: false, teluguTtsSupported: false };
        if (!this.onDeviceStatus.available) return;

        getOnDeviceModelStatus().then((st) => {
            this.onDeviceStatus = st;
            this._updateNetworkBadge();
        });

        registerNativeTtsListener((ev) => {
            if (!ev) return;
            if (ev.type === 'start') {
                this.setAssistantState('speaking');
                this.avatar?.setSpeechAmplitude(0.5, 0.25);
            } else if (ev.type === 'range') {
                this.avatar?.setSpeechAmplitude(0.58, 0.35);
            } else if (ev.type === 'done' || ev.type === 'error') {
                this.avatar?.setSpeechAmplitude(0, 0);
                this.setAssistantState(this.isCallActive ? 'listening' : 'idle');
            }
        });
    }

    async _checkVoiceStatus() {
        if (!navigator.onLine) {
            this.providerStatus = { ready: false, has_api_key: false };
            this._updateNetworkBadge();
            return;
        }
        try {
            const res = await fetch('/api/voice/status');
            if (res.ok) {
                this.providerStatus = await res.json();
            }
        } catch {
            this.providerStatus = { ready: false, has_api_key: false };
        }
        this._updateNetworkBadge();
    }

    _handleNetworkChange(online) {
        this.isOnline = online;
        this._updateNetworkBadge();
        if (!online) {
            this.showNotice(
                'ఇంటర్నెట్ కనెక్షన్ పోయింది. ఆఫ్‌లైన్ మోడ్‌లో CropDoc లోకల్ పరీక్ష అందుబాటులో ఉంది.',
                'warning'
            );
            if (this.ws) {
                this.ws.close();
                this.ws = null;
            }
            this.setAssistantState('idle');
        } else {
            this.showNotice('ఇంటర్నెట్ మళ్ళీ వచ్చింది! ఆఫ్‌లైన్ నివేదికలు సింక్ చేస్తున్నాము...', 'success');
            this._syncOfflineHistory();
            this._checkVoiceStatus();
            if (this.isCallActive) {
                this._connectWebSocket();
            }
        }
    }

    _syncLowDataButton() {
        if (!this.els.lowDataToggleBtn) return;
        const on = Boolean(this.networkManager?.manualLowData || this.networkManager?.mode === NETWORK_MODES.LOW_BANDWIDTH);
        this.els.lowDataToggleBtn.textContent = on ? '📶 లో-డేటా: ఆన్' : '📶 లో-డేటా: ఆఫ్';
    }

    _updateSyncPendingBadge() {
        if (!this.els.syncPendingBadge) return;
        const q = JSON.parse(localStorage.getItem('rythu_offline_diag_queue') || '[]');
        if (q.length > 0) {
            this.els.syncPendingBadge.textContent = `● Sync Pending (${q.length})`;
            this.els.syncPendingBadge.classList.remove('hidden');
        } else {
            this.els.syncPendingBadge.classList.add('hidden');
        }
    }

    _onConnectivityModeChange(mode, metrics) {
        this.isOnline = mode !== NETWORK_MODES.OFFLINE;
        this._syncLowDataButton();
        this._updateNetworkBadge();

        if (mode === NETWORK_MODES.LOW_BANDWIDTH) {
            this.els.offlineInputBar.classList.remove('hidden');
            this.els.networkBadge.className = 'conn-pill lowdata';
            this.els.networkBadge.textContent = '● తక్కువ డేటా';
        } else if (mode === NETWORK_MODES.OFFLINE) {
            this.els.offlineInputBar.classList.remove('hidden');
            this.els.networkBadge.className = 'conn-pill offline';
            this.els.networkBadge.textContent = '● ఆఫ్‌లైన్';
        } else if (this.isOnline) {
            this._syncOfflineHistory();
        }
    }

    _updateNetworkBadge() {
        const mode = this.networkManager?.mode || (navigator.onLine ? NETWORK_MODES.ONLINE : NETWORK_MODES.OFFLINE);
        // Keep text input bar always visible so offline/online chat works immediately
        this.els.offlineInputBar?.classList.remove('hidden');

        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.els.networkBadge.className = 'conn-pill';
            this.els.networkBadge.textContent = '● Gemini లైవ్';
            return;
        }
        if (this.onDeviceStatus?.available) {
            if (mode === NETWORK_MODES.ONLINE && this.providerStatus.ready) {
                this.els.networkBadge.className = 'conn-pill';
                this.els.networkBadge.textContent = '● ఆన్‌లైన్ + లోకల్ AI';
            } else if (!navigator.onLine) {
                this.els.networkBadge.className = this.onDeviceStatus.loaded ? 'conn-pill' : 'conn-pill lowdata';
                this.els.networkBadge.textContent = this.onDeviceStatus.loaded ? '📱 ఆఫ్‌లైన్ లోకల్ AI' : '⏳ లోకల్ AI లోడ్...';
            } else {
                this.els.networkBadge.className = this.onDeviceStatus.loaded ? 'conn-pill lowdata' : 'conn-pill warning';
                this.els.networkBadge.textContent = this.onDeviceStatus.loaded ? '📱 లోకల్ AI (సర్వర్ లేదు)' : '⏳ లోకల్ AI లోడ్...';
            }
            return;
        }
        if (mode === NETWORK_MODES.OFFLINE || !this.isOnline) {
            this.els.networkBadge.className = 'conn-pill offline';
            this.els.networkBadge.textContent = '● ఆఫ్‌లైన్';
            return;
        }
        if (mode === NETWORK_MODES.LOW_BANDWIDTH) {
            this.els.networkBadge.className = 'conn-pill lowdata';
            this.els.networkBadge.textContent = '● తక్కువ డేటా';
            return;
        }
        if (this.providerStatus.ready) {
            this.els.networkBadge.className = 'conn-pill';
            this.els.networkBadge.textContent = '● ఆన్‌లైన్';
        } else {
            this.els.networkBadge.className = 'conn-pill offline';
            this.els.networkBadge.textContent = '● లోకల్ మోడ్';
        }
    }

    setAssistantState(state) {
        this.currentState = state;
        this.els.stateText.textContent = STATE_LABELS_TE[state] || state;
        this.els.statePill.dataset.state = state;
        this.avatar?.setState(state);
    }

    showNotice(msg, type = 'info') {
        this.els.noticeBanner.textContent = msg;
        this.els.noticeBanner.dataset.type = type;
        this.els.noticeBanner.classList.add('visible');
        clearTimeout(this._noticeTimer);
        this._noticeTimer = setTimeout(() => {
            this.els.noticeBanner.classList.remove('visible');
        }, 6500);
    }

    async startConversation() {
        if (this.isCallActive) return;

        // If offline or backend/Gemini unavailable, run offline voice/text fallback without locking mic in AudioContext
        if (!navigator.onLine || !this.providerStatus.ready) {
            this.setAssistantState('idle');
            this._startOfflineVoiceOrTextFallback();
            return;
        }

        // 1. Request microphone permission for live Gemini streaming
        try {
            await this.audio.requestMicAndStart();
            this.els.micPermBadge.textContent = '🎤 మైక్: అనుమతి ఉంది';
            this.els.micPermBadge.classList.add('granted');
        } catch (err) {
            this.els.micPermBadge.textContent = '🎤 మైక్: అనుమతి లేదు';
            this.showNotice('మైక్రోఫోన్ అనుమతి అవసరం. దయచేసి బ్రౌజర్‌లో మైక్ అనుమతించండి.', 'error');
            return;
        }

        this.isCallActive = true;
        this.isMuted = false;
        this.els.startCallBtn.classList.add('hidden');
        this.els.muteBtn.classList.remove('hidden');
        this.els.endCallBtn.classList.remove('hidden');
        this.els.muteBtn.textContent = '🔇 మ్యూట్';

        this._connectWebSocket();
    }

    _startOfflineVoiceOrTextFallback() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            this.showNotice(
                'ఆఫ్‌లైన్ మోడ్: లోకల్ తెలుగు టెక్స్ట్ మరియు కెమెరా పరీక్ష అందుబాటులో ఉన్నాయి (ఈ బ్రౌజర్‌లో ఆఫ్‌లైన్ తెలుగు ASR లేదు).',
                'info'
            );
            this.els.offlineInputBar?.classList.remove('hidden');
            return;
        }

        try {
            const rec = new SR();
            rec.lang = 'te-IN';
            rec.interimResults = false;
            rec.maxAlternatives = 1;
            rec.onstart = () => this.setAssistantState('listening');
            rec.onresult = (ev) => {
                const spoken = ev.results?.[0]?.[0]?.transcript?.trim();
                if (spoken) {
                    this.els.offlineTextInput.value = spoken;
                    this._sendFallbackText();
                }
            };
            rec.onerror = () => {
                this.setAssistantState('idle');
                this.showNotice('ఆఫ్‌లైన్ వాయిస్ గుర్తింపు అందుబాటులో లేదు — దయచేసి తెలుగు టెక్స్ట్ ఉపయోగించండి.', 'info');
            };
            rec.onend = () => {
                if (this.currentState === 'listening') this.setAssistantState('idle');
            };
            this._offlineRec = rec;
            rec.start();
            this.showNotice('ఆఫ్‌లైన్ మోడ్: తెలుగులో మాట్లాడండి లేదా టైప్ చేయండి.', 'info');
        } catch {
            this.showNotice('ఆఫ్‌లైన్ మోడ్: తెలుగు టెక్స్ట్ మరియు కెమెరా ఉపయోగించండి.', 'info');
        }
    }

    _connectWebSocket() {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${proto}//${window.location.host}/ws/voice`;

        if (this.ws) {
            try { this.ws.close(); } catch {}
        }

        this.ws = new WebSocket(wsUrl);
        this.ws.binaryType = 'arraybuffer';

        this.ws.onopen = () => {
            this.reconnectAttempts = 0;
            this._updateNetworkBadge();
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = setInterval(() => {
                if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                    this.ws.send(JSON.stringify({ type: 'ping' }));
                }
            }, 25000);
        };

        this.ws.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                if (this.currentState !== 'speaking' && this.currentState !== 'diagnosis_explanation') {
                    this.setAssistantState('speaking');
                }
                this.audio.enqueuePcm24k(event.data, this.activeTurnId ?? null);
                return;
            }

            let data;
            try {
                data = JSON.parse(event.data);
            } catch {
                return;
            }

            if (data.type === 'ready') {
                this._updateNetworkBadge();
                if (this.sessionMemory.crop_name || this.sessionMemory.latest_diagnosis) {
                    this.ws.send(JSON.stringify({ type: 'restore_context', memory: this.sessionMemory }));
                }
                this.setAssistantState('listening');
                this.showNotice('రైతు మిత్ర లైవ్ సంభాషణ ప్రారంభమైంది. తెలుగులో మాట్లాడండి!', 'success');
            } else if (data.type === 'turn_start') {
                this.activeTurnId = data.turn_id;
                this.audio?.beginTurn(data.turn_id);
            } else if (data.type === 'provider_unavailable') {
                this._updateNetworkBadge();
                this.setAssistantState('idle');
                this.showNotice(data.message_te || data.reason, 'warning');
                this.appendTranscript('assistant', data.message_te || data.reason);
            } else if (data.type === 'input_transcript' && data.text) {
                this.appendTranscript('farmer', data.text, true);
                this.avatar?.setFarmerContext(data.text);
            } else if (data.type === 'output_transcript' && data.text) {
                this.appendTranscript('assistant', data.text, true);
                this.avatar?.applyConversationalTurn(data.text, this.currentState);
            } else if (data.type === 'turn_complete') {
                this.audio?.endTurn();
                if (this.audio?.isAssistantPlaying) {
                    this.pendingTurnComplete = true;
                } else {
                    this.setAssistantState(this.isCallActive ? 'listening' : 'idle');
                }
            } else if (data.type === 'interrupted') {
                this.activeTurnId = data.turn_id ?? (this.activeTurnId || 0) + 1;
                this.pendingTurnComplete = false;
                this.audio.clearPlaybackQueue(true);
                this.setAssistantState('interrupted');
                setTimeout(() => {
                    if (this.isCallActive && this.currentState === 'interrupted') {
                        this.setAssistantState('listening');
                    }
                }, 450);
            } else if (data.type === 'camera_request') {
                this.setAssistantState('camera_guidance');
                this.openCameraModal(
                    data.reason || 'అవునా రైతు గారూ! ఆ ఆకును నాకు చూపించండి. కెమెరా తెరిచి ఒక ఫోటో తీసుకుందాం.'
                );
            } else if (data.type === 'go_away') {
                this.showNotice('సెషన్ మళ్ళీ కనెక్ట్ అవుతోంది...', 'info');
                this._connectWebSocket();
            } else if (data.type === 'error') {
                this.showNotice(data.message_te || data.message || 'కనెక్షన్ లోపం', 'error');
            }
        };

        this.ws.onclose = () => {
            clearInterval(this.heartbeatTimer);
            this._updateNetworkBadge();
            if (this.isCallActive && navigator.onLine && this.providerStatus.ready) {
                if (this.reconnectAttempts < this.maxReconnectAttempts) {
                    this.reconnectAttempts++;
                    this.audio?.recordReconnect();
                    const delay = Math.min(5000, 1000 * this.reconnectAttempts);
                    setTimeout(() => {
                        if (this.isCallActive) this._connectWebSocket();
                    }, delay);
                }
            }
        };
    }

    endConversation() {
        this.isCallActive = false;
        if (this._offlineRec) {
            try { this._offlineRec.stop(); } catch {}
            this._offlineRec = null;
        }
        clearInterval(this.heartbeatTimer);
        if (this.ws) {
            try {
                if (this.ws.readyState === WebSocket.OPEN) {
                    this.ws.send(JSON.stringify({ type: 'stop' }));
                }
                this.ws.close();
            } catch {}
            this.ws = null;
        }
        this.audio?.stop();
        stopSpeakingNative();
        this.setAssistantState('idle');
        this._updateNetworkBadge();

        this.els.startCallBtn.classList.remove('hidden');
        this.els.muteBtn.classList.add('hidden');
        this.els.endCallBtn.classList.add('hidden');
    }

    toggleMute() {
        this.isMuted = !this.isMuted;
        this.audio?.setMuted(this.isMuted);
        this.els.muteBtn.textContent = this.isMuted ? '🔊 అన్‌మ్యూట్' : '🔇 మ్యూట్';
        this.els.muteBtn.classList.toggle('muted', this.isMuted);
    }

    async _sendFallbackText() {
        const text = this.els.offlineTextInput.value.trim();
        if (!text) return;
        this.els.offlineTextInput.value = '';
        this.appendTranscript('farmer', text);

        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.setAssistantState('thinking');
            this.ws.send(JSON.stringify({ type: 'text', text }));
            return;
        }

        // Honest local rule-based fallback (try backend if online & ready, else pure on-device Telugu Q&A)
        this.setAssistantState('thinking');
        if (navigator.onLine && this.providerStatus.ready) {
            try {
                const res = await fetch('/api/voice/offline-reply', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text }),
                });
                if (res.ok) {
                    const data = await res.json();
                    this.appendTranscript('assistant', data.telugu_text);
                    this._speakLocalFallback(data.telugu_text);
                    if (data.open_camera_suggested) {
                        this.openCameraModal(data.telugu_text);
                    }
                    return;
                }
            } catch { /* fall through to on-device Q&A */ }
        }
        const localAns = answerOfflineTeluguQuery(text);
        this.appendTranscript('assistant', localAns.telugu_text);
        this._speakLocalFallback(localAns.telugu_text);
        if (localAns.suggest_camera) {
            this.openCameraModal(localAns.telugu_text);
        }
    }

    async _speakLocalFallback(teluguText) {
        if (!teluguText) {
            this.setAssistantState('idle');
            return;
        }
        this.avatar?.applyConversationalTurn(teluguText, 'speaking');

        if (isOnDeviceOnnxAvailable()) {
            const res = await speakTeluguNative(teluguText);
            if (res?.spoken) return;
        }

        if (!('speechSynthesis' in window)) {
            this.setAssistantState('idle');
            return;
        }
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(teluguText);
        utter.lang = 'te-IN';
        utter.rate = 0.95;
        utter.onstart = () => {
            this.setAssistantState('speaking');
            this.avatar?.setSpeechAmplitude(0.45, 0.2);
        };
        utter.onend = () => {
            this.avatar?.setSpeechAmplitude(0, 0);
            this.setAssistantState('idle');
        };
        utter.onerror = () => {
            this.avatar?.setSpeechAmplitude(0, 0);
            this.setAssistantState('idle');
        };
        window.speechSynthesis.speak(utter);
    }

    // ─── Transcript Management ───
    appendTranscript(role, text, mergeStreaming = false) {
        if (!text) return;
        const last = this.transcript[this.transcript.length - 1];
        if (mergeStreaming && last && last.role === role && Date.now() - last.ts < 8000) {
            last.text = (last.text + ' ' + text).replace(/\s+/g, ' ').trim();
            last.ts = Date.now();
        } else {
            this.transcript.push({ role, text: text.trim(), ts: Date.now() });
        }
        if (this.transcript.length > 50) {
            this.transcript = this.transcript.slice(-50);
        }
        localStorage.setItem(TRANSCRIPT_STORAGE_KEY, JSON.stringify(this.transcript));
        this._renderTranscript();
    }

    _loadTranscript() {
        try {
            const raw = localStorage.getItem(TRANSCRIPT_STORAGE_KEY);
            if (raw) this.transcript = JSON.parse(raw);
        } catch {
            this.transcript = [];
        }
        this._renderTranscript();
    }

    _renderTranscript() {
        this.els.transcriptList.innerHTML = '';
        for (const item of this.transcript) {
            const div = document.createElement('div');
            div.className = `msg-bubble ${item.role}`;
            const label = item.role === 'farmer' ? '👨‍🌾 రైతు' : '🌾 రైతు మిత్ర';
            div.innerHTML = `<span class="msg-role">${label}</span><p class="msg-text"></p>`;
            div.querySelector('.msg-text').textContent = item.text;
            this.els.transcriptList.appendChild(div);
        }
        this.els.transcriptList.scrollTop = this.els.transcriptList.scrollHeight;
    }

    // ─── Integrated Crop Camera Flow (Automatic Camera Opening + Gallery) ───
    async openCameraModal(reason) {
        this.switchTab('diagnosis');
        this.pendingCameraReason = reason;
        this.els.cameraReasonText.textContent = reason;
        this.els.cameraModal.classList.remove('hidden');
        this.els.cameraResultView.classList.add('hidden');
        this.setAssistantState('camera_guidance');

        // Automatically open the rear camera stream when entering diagnosis flow
        await this._startCameraStream();
    }

    closeCameraModal() {
        this._activeDiagnosisReqId++;
        this._stopCameraStream();
        this.capturedBlob = null;
        this.compressedInfo = null;
        if (this._previewObjectUrl) {
            URL.revokeObjectURL(this._previewObjectUrl);
            this._previewObjectUrl = null;
        }
        if (this.els.capturedPreviewImg) this.els.capturedPreviewImg.src = '';
        this.els.cameraModal.classList.add('hidden');
        this.els.cameraResultView.classList.add('hidden');
        this.setAssistantState(this.isCallActive ? 'listening' : 'idle');
    }

    async _startCameraStream() {
        // Prevent duplicate camera streams
        if (this.cameraStream) {
            this.els.cameraPermissionView.classList.add('hidden');
            this.els.cameraPreviewView.classList.remove('hidden');
            return;
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.els.cameraPermissionView.classList.remove('hidden');
            this.els.cameraPreviewView.classList.add('hidden');
            this.els.cameraReasonText.textContent =
                'ఈ బ్రౌజర్‌లో ప్రత్యక్ష కెమెరా అందుబాటులో లేదు. దయచేసి గ్యాలరీ నుండి ఆకు ఫోటో ఎంచుకోండి.';
            return;
        }
        try {
            this.cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false,
            });
            this.els.camPermBadge.textContent = '📷 కెమెరా: అనుమతి ఉంది';
            this.els.camPermBadge.classList.add('granted');

            this.els.cameraVideo.srcObject = this.cameraStream;
            this.els.cameraPermissionView.classList.add('hidden');
            this.els.cameraPreviewView.classList.remove('hidden');
            this.els.cameraVideo.classList.remove('hidden');
            this.els.capturedPreviewImg.classList.add('hidden');
            this.els.capturePhotoBtn.classList.remove('hidden');
            this.els.retakePhotoBtn.classList.add('hidden');
            this.els.confirmPhotoBtn.classList.add('hidden');
        } catch (err) {
            this.els.camPermBadge.textContent = '📷 కెమెరా: అనుమతి లేదు';
            this.els.cameraPermissionView.classList.remove('hidden');
            this.els.cameraPreviewView.classList.add('hidden');
            this.els.cameraReasonText.textContent =
                'కెమెరా అనుమతి నిరాకరించబడింది లేదా కెమెరా అందుబాటులో లేదు. దయచేసి కెమెరా అనుమతించండి లేదా గ్యాలరీ ఫోటో ఉపయోగించండి.';
        }
    }

    _stopCameraStream() {
        if (this.cameraStream) {
            this.cameraStream.getTracks().forEach((t) => t.stop());
            this.cameraStream = null;
        }
    }

    _captureFrame() {
        const video = this.els.cameraVideo;
        const canvas = this.els.cameraCanvas;
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        canvas.toBlob(async (blob) => {
            this.capturedBlob = blob;
            await this._prepareCompressedPreview(blob);
            this.els.cameraVideo.classList.add('hidden');
            this.els.capturedPreviewImg.classList.remove('hidden');
            this.els.capturePhotoBtn.classList.add('hidden');
            this.els.retakePhotoBtn.classList.remove('hidden');
            this.els.confirmPhotoBtn.classList.remove('hidden');
        }, 'image/jpeg', 0.92);
    }

    async _handleGalleryFile(file) {
        this._activeDiagnosisReqId++;
        this._stopCameraStream();
        this.capturedBlob = file;
        this.uploader.lastUploadedHash = null;
        this.els.galleryFileInput.value = '';
        this.els.cameraResultView.classList.add('hidden');
        this.els.visualContextPanel?.classList.add('hidden');
        this.switchTab('diagnosis');
        this.els.cameraModal.classList.remove('hidden');
        await this._prepareCompressedPreview(file);
        this.els.cameraPermissionView.classList.add('hidden');
        this.els.cameraPreviewView.classList.remove('hidden');
        this.els.cameraVideo.classList.add('hidden');
        this.els.capturedPreviewImg.classList.remove('hidden');
        this.els.capturePhotoBtn.classList.add('hidden');
        this.els.retakePhotoBtn.classList.remove('hidden');
        this.els.confirmPhotoBtn.classList.remove('hidden');
    }

    async _prepareCompressedPreview(rawBlob) {
        const isLowBw = this.networkManager?.mode === NETWORK_MODES.LOW_BANDWIDTH;
        const info = await compressLeafImage(rawBlob, isLowBw);
        this.compressedInfo = info;
        if (this._previewObjectUrl) URL.revokeObjectURL(this._previewObjectUrl);
        this._previewObjectUrl = URL.createObjectURL(info.blob);
        this.els.capturedPreviewImg.src = this._previewObjectUrl;
        if (this.els.uploadSizeInfo) {
            this.els.uploadSizeInfo.textContent = `అంచనా సైజు: ${info.compressedKB} KB (అసలు: ${info.originalKB} KB • ${info.width}×${info.height})`;
            this.els.uploadSizeInfo.classList.remove('hidden');
        }
    }

    _retakePhoto() {
        this.capturedBlob = null;
        if (this.cameraStream) {
            this.els.cameraVideo.classList.remove('hidden');
            this.els.capturedPreviewImg.classList.add('hidden');
            this.els.capturePhotoBtn.classList.remove('hidden');
            this.els.retakePhotoBtn.classList.add('hidden');
            this.els.confirmPhotoBtn.classList.add('hidden');
        } else {
            this.els.cameraPreviewView.classList.add('hidden');
            this.els.cameraPermissionView.classList.remove('hidden');
        }
    }

    async _submitLeafPhoto() {
        if (!this.capturedBlob) return;
        const reqId = ++this._activeDiagnosisReqId;
        this.setAssistantState('thinking');
        this.els.confirmPhotoBtn.disabled = true;
        this.els.confirmPhotoBtn.textContent = 'పరీక్షిస్తున్నాము...';
        this.els.cancelUploadBtn?.classList.remove('hidden');
        this.els.uploadProgressWrap?.classList.remove('hidden');
        this.els.cameraResultView.classList.add('hidden');
        if (this.els.uploadProgressBar) this.els.uploadProgressBar.style.width = '5%';

        const mode = this.networkManager?.mode || (navigator.onLine ? NETWORK_MODES.ONLINE : NETWORK_MODES.OFFLINE);
        const isLowBw = mode === NETWORK_MODES.LOW_BANDWIDTH;
        const uploadBlob = this.compressedInfo?.blob || this.capturedBlob;

        let result = null;
        let lastErrMsg = '';
        try {
            if (isOnDeviceOnnxAvailable()) {
                // Primary: Run genuine ONNX inference directly on the Android device (use compressed <=250KB blob for speed)
                if (this.els.uploadProgressBar) this.els.uploadProgressBar.style.width = '45%';
                result = await runOnDeviceDiagnosis(uploadBlob, '');
                if (this.els.uploadProgressBar) this.els.uploadProgressBar.style.width = '100%';
            } else if (mode !== NETWORK_MODES.OFFLINE && navigator.onLine) {
                result = await this.uploader.uploadWithRetry(uploadBlob, {
                    farmerId: 'default_farmer',
                    cropHint: '',
                    onlineVerify: navigator.onLine,
                    compact: isLowBw,
                    hash: this.compressedInfo?.hash || '',
                    timeoutMs: isLowBw ? 20000 : 12000,
                    onProgress: (pct) => {
                        if (this.els.uploadProgressBar) this.els.uploadProgressBar.style.width = `${pct}%`;
                    },
                });
            } else if (window.CropDocOffline) {
                const file = new File([uploadBlob], 'leaf.jpg', { type: 'image/jpeg' });
                result = await window.CropDocOffline.predict(file);
                result.mode = 'offline';
            }
        } catch (err) {
            lastErrMsg = err?.message || String(err);
            if (err.message === 'CANCELLED') {
                this.showNotice('ఫోటో అప్‌లోడ్ రద్దు చేయబడింది.', 'info');
            } else {
                this.networkManager?.recordFailure();
                if (!isOnDeviceOnnxAvailable() && window.CropDocOffline) {
                    const file = new File([uploadBlob], 'leaf.jpg', { type: 'image/jpeg' });
                    result = await window.CropDocOffline.predict(file);
                    result.mode = 'offline';
                }
            }
        }

        if (reqId !== this._activeDiagnosisReqId) return;

        this.els.cancelUploadBtn?.classList.add('hidden');
        this.els.uploadProgressWrap?.classList.add('hidden');
        this.els.confirmPhotoBtn.disabled = false;
        this.els.confirmPhotoBtn.textContent = '✅ నిర్ధారించి పరీక్షించు';

        if (!result || !result.prediction) {
            this.setAssistantState('idle');
            this.showNotice(lastErrMsg || 'ఫోటో పరీక్ష విఫలమైంది. దయచేసి మళ్ళీ ప్రయత్నించండి.', 'error');
            return;
        }

        const pred = result.prediction;
        this._latestImageHash = result.image_hash || this.compressedInfo?.hash || '';
        this._latestDiagMode = result.mode || (navigator.onLine ? 'online' : 'offline');
        this.sessionMemory.latest_diagnosis = pred;
        if (pred.crop && pred.crop !== 'Unknown') this.sessionMemory.crop_name = pred.crop;
        if (pred.disease) this.sessionMemory.current_problem = pred.disease;
        this._stopCameraStream();
        // Keep the selected leaf preview visible above the diagnosis result (never blank!)
        this.els.cameraVideo.classList.add('hidden');
        this.els.capturedPreviewImg.classList.remove('hidden');
        this.els.cameraPreviewView.classList.remove('hidden');
        this.els.capturePhotoBtn.classList.add('hidden');
        this.els.confirmPhotoBtn.classList.add('hidden');
        this.els.retakePhotoBtn.classList.remove('hidden');
        this.els.cameraResultView.classList.remove('hidden');

        const cropDisplay = pred.crop_te ? `${pred.crop_te} (${pred.crop})` : pred.crop;
        this.els.diagnosisSummaryBox.innerHTML = `
            <div class="diag-title">${cropDisplay} — ${pred.disease}</div>
            <div class="diag-meta">నిర్ధారణ: <strong>${pred.confidence_percent}%</strong> | తీవ్రత: <strong>${pred.severity}</strong></div>
            <p class="diag-symptoms">${pred.symptoms || ''}</p>
        `;

        this._showVisualContext(pred, this._latestDiagMode, result.crop_identification, result.top_predictions);
        this.setAssistantState('diagnosis_explanation');
        this.avatar?.setEmotion(pred.is_healthy ? 'happiness' : 'confidence');
        this.avatar?.setGesture(pred.is_healthy ? 'encouragement' : 'explaining', 0.78);

        // Send to Gemini Live if connected, else explain in local Telugu and speak via native/browser TTS
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'diagnosis_result', prediction: pred }));
        } else if (navigator.onLine && this.providerStatus.ready && !isOnDeviceOnnxAvailable()) {
            try {
                const expRes = await fetch('/api/voice/explain-diagnosis', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ prediction: pred }),
                });
                if (expRes.ok) {
                    const exp = await expRes.json();
                    this.appendTranscript('assistant', exp.telugu_text);
                    this._speakLocalFallback(exp.telugu_text);
                    return;
                }
            } catch { /* fall through */ }
            const fallback = `${pred.crop_te || pred.crop} లో ${pred.disease} (${pred.confidence_percent}%) గుర్తించబడింది.`;
            this.appendTranscript('assistant', fallback);
            this._speakLocalFallback(fallback);
        } else {
            const cropLabel = pred.crop_te || pred.crop;
            const localSpeech = pred.uncertain
                ? `${cropLabel} మొక్కలో ${pred.disease} అయ్యే అవకాశం ఉంది. మరింత స్పష్టమైన ఫోటో తీయండి.`
                : `${cropLabel} మొక్కలో ${pred.disease} (${pred.confidence_percent}%) గుర్తించబడింది. ${pred.symptoms || ''}`;
            this.appendTranscript('assistant', localSpeech);
            this._speakLocalFallback(localSpeech);
        }
    }

    _applyContextualExpressionAndGesture(text) {
        if (!text || !this.avatar) return;
        this.avatar.applyConversationalTurn(text, this.currentState);
    }

    _showVisualContext(pred, mode = 'online', cropId = null, topPredictions = []) {
        if (!pred || !this.els.visualContextPanel) return;
        this._activePrediction = pred;
        const cropLabel = pred.crop_te ? `${pred.crop_te} (${pred.crop})` : (pred.crop || 'పంట');
        this.els.ctxCropDisease.textContent = `${cropLabel} — ${pred.disease || 'నిర్ధారణ'}`;

        if (this.els.ctxHealthBadge) {
            this.els.ctxHealthBadge.textContent = pred.crop_health || (pred.is_healthy ? 'Healthy' : 'Possible problem');
        }
        const levelStr = pred.confidence_level ? `${pred.confidence_level} ` : '';
        this.els.ctxConfidenceBadge.textContent = `${levelStr}(${pred.confidence_percent ?? 0}%)`;
        this.els.ctxSeverityBadge.textContent = `తీవ్రత: ${pred.severity || '-'}`;
        if (this.els.ctxModeBadge) {
            if (pred.execution_location === 'android_on_device' || pred.engine?.startsWith('android_onnxruntime')) {
                this.els.ctxModeBadge.textContent = `📱 ఫోన్ లోకల్ AI (${pred.inference_ms || 0}ms)`;
            } else {
                this.els.ctxModeBadge.textContent = mode === 'offline' ? 'OFFLINE MODE' : 'ONLINE MODE';
            }
        }
        this.els.ctxSymptoms.textContent = pred.symptoms || '';

        if (this.els.ctxCause) {
            if (pred.cause) {
                this.els.ctxCause.textContent = `కారణం: ${pred.cause}`;
                this.els.ctxCause.classList.remove('hidden');
            } else {
                this.els.ctxCause.classList.add('hidden');
            }
        }

        // Crop candidates confirmation
        const cands = cropId?.crop_candidates || pred.crop_candidates || [];
        if (this.els.ctxCropCandidates) {
            if (cands.length > 0 && !cropId?.crop_confirmed) {
                this.els.ctxCropCandidates.innerHTML = '<div><strong>పంట నిర్ధారించండి:</strong></div>';
                for (const c of cands.slice(0, 3)) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'ctx-cand-btn';
                    btn.textContent = `${c.crop_te || c.crop} (${c.confidence_percent}%)`;
                    btn.onclick = () => this._confirmCropCandidate(c.crop);
                    this.els.ctxCropCandidates.appendChild(btn);
                }
                this.els.ctxCropCandidates.classList.remove('hidden');
            } else {
                this.els.ctxCropCandidates.classList.add('hidden');
            }
        }

        // Other possible diagnoses
        const alts = (topPredictions || []).slice(1, 3);
        if (this.els.ctxOtherDiagnoses) {
            if (alts.length > 0) {
                this.els.ctxOtherDiagnoses.innerHTML =
                    '<strong>ఇతర అవకాశాలు:</strong> ' +
                    alts.map((a) => `${a.disease} (${a.confidence_percent}%)`).join(' • ');
                this.els.ctxOtherDiagnoses.classList.remove('hidden');
            } else {
                this.els.ctxOtherDiagnoses.classList.add('hidden');
            }
        }

        // Smart Telugu questions
        const qs = pred.smart_questions_te || [];
        if (this.els.ctxSmartQuestions) {
            if (qs.length > 0) {
                this.els.ctxSmartQuestions.innerHTML =
                    '<strong>అదనపు ప్రశ్నలు:</strong><br>' + qs.map((q) => `• ${q}`).join('<br>');
                this.els.ctxSmartQuestions.classList.remove('hidden');
            } else {
                this.els.ctxSmartQuestions.classList.add('hidden');
            }
        }

        const comp = pred.comparison;
        if (this.els.ctxComparisonNote) {
            if (comp && comp.has_previous && comp.summary_te) {
                this.els.ctxComparisonNote.textContent = `📊 గత పరీక్షతో పోలిక: ${comp.summary_te}`;
                this.els.ctxComparisonNote.classList.remove('hidden');
            } else {
                this.els.ctxComparisonNote.classList.add('hidden');
            }
        }

        const lowConf = Boolean(pred.uncertain) || Number(pred.confidence_percent ?? 0) < 55;
        if (pred.uncertainty_message_te) {
            this.els.ctxUncertaintyNote.textContent = `⚠️ ${pred.uncertainty_message_te}`;
        }
        this.els.ctxUncertaintyNote.classList.toggle('hidden', !lowConf);

        this.els.noticeBanner.classList.remove('visible');
        this.els.visualContextPanel.classList.remove('hidden');
        document.body.classList.add('has-context-panel');

        if (this.els.ctxPlainSummary) {
            const cropTe = pred.crop_te || pred.crop || 'పంట';
            if (pred.is_healthy) {
                this.els.ctxPlainSummary.textContent = `మీరు పంపిన ఫోటోలో ${cropTe} మొక్క ఆరోగ్యంగా కనిపిస్తోంది.`;
            } else if (lowConf) {
                this.els.ctxPlainSummary.textContent = `మీరు పంపిన ఫోటోలో ${cropTe} మొక్క కనిపిస్తోంది. ఆకులపై లక్షణాలు ఉన్నప్పటికీ స్పష్టమైన నిర్ధారణ కోసం మరింత పరిశీలన అవసరం.`;
            } else {
                this.els.ctxPlainSummary.textContent = `మీరు పంపిన ఫోటోలో ${cropTe} మొక్కలో "${pred.disease}" లక్షణాలు కనిపిస్తున్నాయి.`;
            }
        }
        if (this.els.ctxScientificText) {
            this.els.ctxScientificText.textContent =
                `Model: ${pred.model_name || pred.engine || 'CropDoc'} (${pred.model_version || 'local'}) | ` +
                `Scientific Name: ${pred.scientific_name || 'N/A'} | Confidence: ${pred.confidence_percent ?? 0}%`;
        }

        this._renderUnifiedTreatmentSections(pred);
        this._loadReferenceVideos(pred.crop, pred.disease);
        if (this.els.ctxUnifiedSections) this.els.ctxUnifiedSections.classList.remove('hidden');
        if (this.els.ctxAdvisoryBody) this.els.ctxAdvisoryBody.classList.add('hidden');
        document.querySelectorAll('.ctx-tab').forEach((b) => b.classList.remove('active'));
    }

    _renderUnifiedTreatmentSections(pred) {
        const treatment = pred.treatment || {};
        const isUncertain = Boolean(pred.uncertain) || Number(pred.confidence_percent ?? 0) < 55;

        const fillList = (el, items) => {
            if (!el) return;
            el.innerHTML = '';
            for (const txt of items) {
                const li = document.createElement('li');
                li.textContent = txt;
                el.appendChild(li);
            }
        };

        const orgItems = Array.isArray(treatment.organic) && treatment.organic.length > 0
            ? [...treatment.organic]
            : ['దెబ్బతిన్న ఆకులను తొలగించి పొలం శుభ్రంగా ఉంచండి (నివారణ & శానిటేషన్).'];
        orgItems.push('ఇది పంట మరియు వ్యాధి దశను బట్టి ఉపయోగించే సహజ/నివారణ పద్ధతి. అవసరమైతే స్థానిక వ్యవసాయ అధికారి సలహా తీసుకోండి.');
        fillList(this.els.ctxOrganicList, orgItems);

        let chemItems = [];
        if (isUncertain) {
            chemItems.push(
                'వ్యాధి నిర్ధారణ ఇంకా ఖచ్చితం కాలేదు కాబట్టి ఇప్పుడు రసాయన మందు సూచించబడదు. దయచేసి ముందుగా స్పష్టమైన ఫోటో తీయండి లేదా వ్యవసాయ అధికారి (AEO) సలహా తీసుకోండి.'
            );
        } else if (Array.isArray(treatment.chemical) && treatment.chemical.length > 0) {
            chemItems = [...treatment.chemical];
            chemItems.push('నమోదైన ఉత్పత్తి లేబుల్‌పై ఉన్న మోతాదు, వాడే విధానం మరియు కోతకు ముందు నిరీక్షణ కాలాన్ని (PHI) తప్పకుండా పరిశీలించండి.');
            chemItems.push('అధికారుల సూచన లేకుండా వేర్వేరు మందులను కలపకండి.');
        } else {
            chemItems.push('ఈ పంట/వ్యాధికి ధృవీకరించిన రసాయన మందు వివరాలు లేవు. స్థానిక వ్యవసాయ అధికారిని సంప్రదించండి.');
        }
        fillList(this.els.ctxChemicalList, chemItems);

        const prevItems = [];
        if (pred.prevention) prevItems.push(pred.prevention);
        if (pred.fertilizer) prevItems.push(`ఎరువుల సూచన: ${pred.fertilizer}`);
        prevItems.push('మొక్కకు నీరు పెట్టేటప్పుడు ఆకులు ఎక్కువగా తడవకుండా మొదలుకు ఇవ్వండి.');
        prevItems.push('పిచికారీ సమయంలో చేతి తొడుగులు మరియు మాస్క్ ధరించండి.');
        fillList(this.els.ctxPreventionList, prevItems);
    }

    _readDiagnosisAloud() {
        const pred = this._activePrediction;
        if (!pred) return;
        const summary = this.els.ctxPlainSummary?.textContent || '';
        const text = `${summary} ${pred.symptoms || ''} ${pred.prevention || ''}`.trim();
        this.avatar?.applyConversationalTurn(text, 'diagnosis_explanation');
        this._speakLocalFallback(text);
    }

    async _openStandaloneAdvisory() {
        if (!this._activePrediction) {
            this._activePrediction = {
                crop: this.sessionMemory.crop_name || 'Tomato',
                crop_te: this.sessionMemory.crop_name || 'టమాటా',
                disease: 'పంట సంరక్షణ సలహాలు',
                crop_health: 'Advisory',
                confidence_percent: 100,
                severity: 'None',
                is_healthy: true,
                symptoms: 'విత్తనం నుండి కోత వరకు పూర్తి దశలవారీ సూచనలు మరియు తదుపరి పంట ప్రణాళిక.',
                treatment: { organic: ['మట్టి పరీక్ష మరియు సేంద్రియ ఎరువులు పాటించండి.'], chemical: [] },
            };
        }
        this._showVisualContext(this._activePrediction, this.isOnline ? 'online' : 'offline', { crop_confirmed: true }, []);
        await this._switchTreatmentTab('lifecycle');
    }

    async _confirmCropCandidate(cropName) {
        const uploadBlob = this.compressedInfo?.blob || this.capturedBlob;
        if (isOnDeviceOnnxAvailable() && uploadBlob) {
            try {
                const res = await runOnDeviceDiagnosis(uploadBlob, cropName);
                if (res?.prediction) {
                    this._showVisualContext(res.prediction, 'offline', res.crop_identification, res.top_predictions);
                    this.showNotice(`${res.prediction.crop_te || cropName} ఆధారంగా నిర్ధారణ అప్‌డేట్ చేయబడింది.`, 'success');
                    return;
                }
            } catch { /* fall through */ }
        }
        if (!navigator.onLine) {
            this.showNotice(`పంట "${cropName}" గా ఎంచుకోబడింది.`, 'info');
            return;
        }
        try {
            const res = await fetch('/api/diagnosis/refine', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ confirmed_crop: cropName, spots_spreading: true }),
            });
            if (res.ok) {
                const data = await res.json();
                this._showVisualContext(data.prediction, 'online', { crop_confirmed: true }, data.top_predictions);
                this.showNotice(`${cropName} ఆధారంగా నిర్ధారణ అప్‌డేట్ చేయబడింది.`, 'success');
            }
        } catch { /* ignore */ }
    }

    async _switchTreatmentTab(tab) {
        const pred = this._activePrediction;
        if (!pred) return;
        document.querySelectorAll('.ctx-tab').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.tab === tab);
        });

        const unifiedEl = this.els.ctxUnifiedSections;
        const advEl = this.els.ctxAdvisoryBody;
        if (tab === 'lifecycle') {
            unifiedEl?.classList.add('hidden');
            advEl?.classList.remove('hidden');
            await this._loadCropLifecycle(pred.crop);
            return;
        }
        if (tab === 'nextcrop') {
            unifiedEl?.classList.add('hidden');
            advEl?.classList.remove('hidden');
            this._renderNextCropPlanner(pred.crop);
            return;
        }
        advEl?.classList.add('hidden');
        unifiedEl?.classList.remove('hidden');
    }

    async _loadCropLifecycle(crop) {
        const advEl = this.els.ctxAdvisoryBody;
        if (!advEl) return;
        advEl.innerHTML = '<div style="font-size:0.8rem;color:var(--text-muted)">పంట దశల సలహాలు లోడ్ అవుతున్నాయి...</div>';
        try {
            const res = await fetch(`/api/advisory/lifecycle?crop=${encodeURIComponent(crop || 'Tomato')}`);
            const data = await res.json();
            advEl.innerHTML = `<div style="font-size:0.8rem;font-weight:600;color:var(--accent-gold);margin-bottom:6px;">${data.crop_te} — విత్తనం నుండి కోత వరకు పూర్తి సలహాలు</div>`;
            for (const st of data.stages || []) {
                const card = document.createElement('div');
                card.className = 'advisory-card';
                card.innerHTML = `<h4>${st.title_te}</h4><ul>${st.tips_te.map((t) => `<li>${t}</li>`).join('')}</ul>`;
                advEl.appendChild(card);
            }
        } catch {
            advEl.textContent = 'సలహాలు లోడ్ కాలేదు.';
        }
    }

    _renderNextCropPlanner(prevCrop) {
        const advEl = this.els.ctxAdvisoryBody;
        if (!advEl) return;
        advEl.innerHTML = `
            <div style="font-size:0.8rem;font-weight:600;color:var(--accent-gold);margin-bottom:6px;">తర్వాత ఏ పంట వేస్తే మంచిది? (పంట మార్పిడి)</div>
            <div class="next-crop-form">
                <input id="ncPrevCrop" value="${prevCrop || 'Tomato'}" placeholder="గత పంట">
                <select id="ncWater"><option value="Medium">మధ్యస్థ నీరు</option><option value="Low">తక్కువ నీరు</option><option value="High">ఎక్కువ నీరు</option></select>
                <select id="ncSeason"><option value="Kharif">ఖరీఫ్</option><option value="Rabi">రబీ</option><option value="Summer">వేసవి</option></select>
                <button id="ncPlanBtn" class="btn-chip" type="button">సూచనలు చూడు</button>
            </div>
            <div id="ncResults"></div>
        `;
        const runPlan = async () => {
            const pc = document.getElementById('ncPrevCrop')?.value || 'Tomato';
            const wt = document.getElementById('ncWater')?.value || 'Medium';
            const sn = document.getElementById('ncSeason')?.value || 'Kharif';
            const resEl = document.getElementById('ncResults');
            if (!resEl) return;
            try {
                const r = await fetch('/api/advisory/next-crop', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ previous_crop: pc, water_availability: wt, season: sn }),
                });
                const d = await r.json();
                resEl.innerHTML = (d.options || []).map((o) =>
                    `<div class="advisory-card"><h4>${o.crop_te}</h4><div>${o.reason_te}</div><div style="color:var(--text-muted);margin-top:3px;">నీరు: ${o.water_need_te} • సమయం: ${o.sowing_window_te}</div></div>`
                ).join('') + `<div style="font-size:0.72rem;color:var(--text-muted);">${d.disclaimer_te || ''}</div>`;
            } catch {
                resEl.textContent = 'ప్రణాళిక లోడ్ కాలేదు.';
            }
        };
        document.getElementById('ncPlanBtn')?.addEventListener('click', runPlan);
        runPlan();
    }

    async _loadReferenceVideos(crop, disease) {
        const videoEl = this.els.ctxVideoList;
        videoEl.innerHTML = '<div style="font-size:0.8rem;color:var(--text-muted)">🎥 వీడియోలు వెతుకుతున్నాము...</div>';
        try {
            const res = await fetch(
                `/api/diagnosis/videos?crop=${encodeURIComponent(crop || '')}&disease=${encodeURIComponent(disease || '')}&online=${navigator.onLine}`
            );
            const data = await res.json();
            videoEl.innerHTML = '';
            if (data.note_te) {
                const note = document.createElement('div');
                note.style.cssText = 'font-size:0.75rem;color:#ffe082;';
                note.textContent = data.note_te;
                videoEl.appendChild(note);
            }
            for (const v of data.videos || []) {
                const a = document.createElement('a');
                a.className = 'video-card';
                a.href = v.url;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.innerHTML = `
                    <img src="${v.thumbnail}" alt="Video thumbnail">
                    <div class="video-card-info">
                        <span class="video-card-title"></span>
                        <span>${v.channel} • ${v.language}</span>
                    </div>
                `;
                a.querySelector('.video-card-title').textContent = v.title;
                videoEl.appendChild(a);
            }
            if ((data.videos || []).length === 0 && !data.note_te) {
                videoEl.textContent = 'ఈ సమస్యకు ప్రస్తుతం ధృవీకరించిన వీడియో అందుబాటులో లేదు.';
            }
        } catch {
            videoEl.textContent = 'వీడియోలు లోడ్ కాలేదు. ఇంటర్నెట్ కనెక్షన్ పరిశీలించండి.';
        }
    }

    async _saveCurrentDiagnosis() {
        const pred = this._activePrediction;
        if (!pred) return;
        const record = {
            farmer_id: 'default_farmer',
            image_hash: this._latestImageHash || '',
            prediction: pred,
            mode: this._latestDiagMode || (navigator.onLine ? 'online' : 'offline'),
            saved_at: new Date().toISOString(),
        };

        if (navigator.onLine) {
            try {
                const res = await fetch('/api/diagnosis/save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(record),
                });
                if (res.ok) {
                    this.showNotice('నిర్ధారణ నివేదిక సురక్షితంగా సేవ్ చేయబడింది!', 'success');
                    return;
                }
            } catch { /* fall through to offline queue */ }
        }

        const queue = JSON.parse(localStorage.getItem('rythu_offline_diag_queue') || '[]');
        queue.push(record);
        localStorage.setItem('rythu_offline_diag_queue', JSON.stringify(queue));
        this._updateSyncPendingBadge();
        this.showNotice('ఆఫ్‌లైన్ మోడ్: నివేదిక లోకల్‌గా సేవ్ చేయబడింది. ఇంటర్నెట్ వచ్చినప్పుడు సింక్ అవుతుంది.', 'warning');
    }

    async _syncOfflineHistory() {
        const raw = localStorage.getItem('rythu_offline_diag_queue');
        if (!raw) return;
        try {
            const records = JSON.parse(raw);
            if (!Array.isArray(records) || records.length === 0) return;
            const res = await fetch('/api/diagnosis/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ farmer_id: 'default_farmer', records }),
            });
            if (res.ok) {
                localStorage.removeItem('rythu_offline_diag_queue');
                this._updateSyncPendingBadge();
                this.showNotice(`${records.length} ఆఫ్‌లైన్ నివేదికలు సింక్ చేయబడ్డాయి!`, 'success');
            }
        } catch { /* keep queue intact */ }
    }

    async _openHistoryModal() {
        const listEl = this.els.historyModalList;
        if (!listEl) return;
        listEl.innerHTML = '<div style="font-size:0.85rem;color:var(--text-muted)">చరిత్ర లోడ్ అవుతోంది...</div>';

        const offlineQueue = JSON.parse(localStorage.getItem('rythu_offline_diag_queue') || '[]');
        let items = [];
        if (navigator.onLine) {
            try {
                const res = await fetch('/api/diagnosis/history?farmer_id=default_farmer&limit=15');
                if (res.ok) {
                    const data = await res.json();
                    items = data.history || [];
                }
            } catch { /* ignore */ }
        }

        listEl.innerHTML = '';
        for (const q of offlineQueue) {
            const p = q.prediction || q;
            items.unshift({
                crop: p.crop,
                disease: p.disease,
                confidence_percent: p.confidence_percent,
                severity: p.severity,
                created_at: q.saved_at,
                mode: 'offline_pending_sync',
            });
        }

        if (items.length === 0) {
            listEl.innerHTML = '<div style="font-size:0.85rem;color:var(--text-muted)">ఇంకా సేవ్ చేసిన నిర్ధారణలు లేవు.</div>';
            return;
        }
        for (const item of items) {
            const div = document.createElement('div');
            div.className = 'history-item';
            const dateStr = item.created_at ? new Date(item.created_at).toLocaleString('te-IN') : '';
            div.innerHTML = `
                <div><strong>${item.crop} — ${item.disease}</strong> (${item.confidence_percent ?? 0}%)</div>
                <div style="font-size:0.75rem;color:var(--text-muted)">తీవ్రత: ${item.severity || '-'} • ${dateStr} • ${item.mode || ''}</div>
            `;
            listEl.appendChild(div);
        }
    }

    async _loadProfile() {
        try {
            const res = await fetch('/api/profile/crop?farmer_id=default_farmer');
            if (!res.ok) return;
            const p = await res.json();
            if (this.els.profCrop) this.els.profCrop.value = p.crop_name || '';
            if (this.els.profSoil) this.els.profSoil.value = p.soil_type || '';
            if (this.els.profIrrigation) this.els.profIrrigation.value = p.irrigation_method || '';
            if (this.els.profDistrict) this.els.profDistrict.value = p.location_district || '';
        } catch { /* ignore */ }
    }

    async _saveProfile() {
        try {
            const res = await fetch('/api/profile/crop', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    farmer_id: 'default_farmer',
                    crop_name: this.els.profCrop?.value || '',
                    soil_type: this.els.profSoil?.value || '',
                    irrigation_method: this.els.profIrrigation?.value || '',
                    location_district: this.els.profDistrict?.value || '',
                }),
            });
            if (res.ok) {
                this.showNotice('రైతు ప్రొఫైల్ సేవ్ చేయబడింది!', 'success');
            }
        } catch {
            this.showNotice('ప్రొఫైల్ సేవ్ కాలేదు.', 'error');
        }
    }

    // ─── Waveform Visualizer ───
    _startWaveformLoop() {
        const canvas = this.els.waveformCanvas;
        const ctx = canvas.getContext('2d');
        let phase = 0;

        const draw = () => {
            requestAnimationFrame(draw);
            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);

            const level = Math.max(this.micLevel, this.assistantLevel);
            const isSpeaking = this.currentState === 'speaking' || this.currentState === 'diagnosis_explanation';
            const isListening = this.currentState === 'listening';

            const barCount = 28;
            const gap = 4;
            const barW = (w - gap * (barCount - 1)) / barCount;
            phase += 0.14;

            for (let i = 0; i < barCount; i++) {
                const norm = Math.sin(phase + i * 0.45) * 0.5 + 0.5;
                const amp = this.currentState === 'idle'
                    ? 0.08 + norm * 0.06
                    : Math.max(0.12, level * (0.4 + norm * 0.8));
                const barH = Math.max(4, amp * (h - 6));
                const x = i * (barW + gap);
                const y = (h - barH) / 2;

                ctx.fillStyle = isSpeaking
                    ? '#ffd54f'
                    : isListening
                        ? '#69f0ae'
                        : 'rgba(200, 230, 201, 0.45)';
                ctx.beginPath();
                ctx.roundRect(x, y, barW, barH, 3);
                ctx.fill();
            }
        };
        draw();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const app = new RythuMitraApp();
    app.init();
});
