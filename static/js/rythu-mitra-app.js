/**
 * AI Rythu Mitra — Main Application Controller (Milestone 13)
 * Online-only architecture with:
 *  - Secure Login / Registration / Session Restoration
 *  - Automatic Full-Screen 3D Farmer Onboarding (11 Telugu questions)
 *  - Full-Screen 3D Gemini Live Voice Assistant
 *  - Profile-aware Online Crop Diagnosis, My Farm, History & Settings
 */

import { RythuAvatar3D } from '/static/js/avatar-3d.js?v=13';
import { VoiceAudioEngine } from '/static/js/voice-audio.js?v=12';
import {
    authFetch,
    checkOnlineConnectivity,
    deleteFarmerAccount,
    getStoredToken,
    loginAccount,
    logoutAccount,
    registerAccount,
    resetPasswordAccount,
    restoreSession,
    saveFarmerProfile,
} from '/static/js/auth-client.js?v=13';
import { ConversationalOnboarding } from '/static/js/onboarding.js?v=13';

const DEFAULT_BACKEND_URL = 'https://ai-rythu-mitra-backend.onrender.com';

const STATE_LABELS_TE = {
    idle: 'సిద్ధంగా ఉన్నాను',
    listening: 'మీ మాట వింటున్నాను...',
    thinking: 'ఆలోచిస్తున్నాను...',
    speaking: 'సమాధానం చెబుతున్నాను...',
};

class RythuMitraApp {
    constructor() {
        this.user = null;
        this.profile = null;
        this.avatar = null;
        this.audio = null;
        this.ws = null;
        this.onboarding = null;

        this.isOnline = navigator.onLine;
        this.callActive = false;
        this.isMuted = false;
        this.selectedFile = null;
        this.cameraStream = null;
        this.latestPrediction = null;
        this.chatHistory = [];
        this.isAnalyzing = false;
        this.speakEnvelopeTimer = null;

        this.$ = (id) => document.getElementById(id);
    }

    async init() {
        this._cleanupLegacyServiceWorkers();
        this._bindAuthEvents();
        this._bindAppEvents();
        this._bindConnectivityEvents();

        const savedUrl = localStorage.getItem('rythu_backend_url') || DEFAULT_BACKEND_URL;
        if (this.$('backendUrlInput')) this.$('backendUrlInput').value = savedUrl;

        await this._verifyConnectivity();

        const token = getStoredToken();
        if (token && this.isOnline) {
            try {
                const data = await restoreSession();
                if (data?.user) {
                    await this._enterAuthenticatedApp(data.user, data.profile);
                    return;
                }
            } catch {
                // Fall back to login screen
            }
        }
        this._showAuthView();
    }

    async _cleanupLegacyServiceWorkers() {
        if ('serviceWorker' in navigator) {
            try {
                const regs = await navigator.serviceWorker.getRegistrations();
                for (const r of regs) {
                    await r.unregister();
                }
            } catch {
                // Ignore
            }
        }
    }

    _bindConnectivityEvents() {
        window.addEventListener('online', () => this._verifyConnectivity());
        window.addEventListener('offline', () => this._setOnlineState(false));
        this.$('retryConnectionBtn')?.addEventListener('click', async () => {
            const ok = await this._verifyConnectivity();
            if (ok) this._toast('ఇంటర్నెట్ కనెక్షన్ పునరుద్ధరించబడింది ✅');
        });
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

    _showAuthView() {
        document.body.dataset.stage = 'auth';
        this.$('authView')?.classList.remove('hidden');
        this.$('appShell')?.classList.add('hidden');
    }

    async _enterAuthenticatedApp(user, profile) {
        this.user = user;
        this.profile = profile || {};
        this.$('authView')?.classList.add('hidden');
        this.$('appShell')?.classList.remove('hidden');

        this._ensureAvatarInitialized();
        this._populateProfileUI();
        this._renderFarmSummary();

        if (!this.profile.onboarding_completed) {
            this._startOnboardingFlow();
        } else {
            document.body.dataset.stage = 'app';
            this.$('onboardingOverlay')?.classList.add('hidden');
            this._switchTab('assistant');
        }
    }

    _ensureAvatarInitialized() {
        if (this.avatar) return;
        const stage = this.$('avatarStage');
        if (!stage) return;
        this.avatar = new RythuAvatar3D(stage, {
            modelUrl: '/static/models/rythu-mitra.glb',
            onLoaded: () => {
                this.$('avatarLoader')?.classList.add('hidden');
                this._setAvatarState('idle');
            },
            onError: () => {
                const loader = this.$('avatarLoader');
                if (loader) loader.textContent = '3D మోడల్ లోడ్ కాలేదు. దయచేసి రిఫ్రెష్ చేయండి.';
            },
        });
        this.avatar.init();
    }

    _setAvatarState(state, textForEmotion = '') {
        if (this.avatar) this.avatar.setState(state, textForEmotion);
        const pill = this.$('statePill');
        const txt = this.$('stateText');
        if (pill) pill.dataset.state = state;
        if (txt) txt.textContent = STATE_LABELS_TE[state] || STATE_LABELS_TE.idle;
    }

    /* ─── Auth UI ─── */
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
                if (!target) return;
                target.type = target.type === 'password' ? 'text' : 'password';
            });
        });

        loginForm?.addEventListener('submit', async (e) => {
            e.preventDefault();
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
                '<p>మీ పేరు, మొబైల్ నంబర్, పొలం మరియు పంట వివరాలు సురక్షితంగా సర్వర్‌లో నిల్వ చేయబడతాయి. ప్రొఫైల్ సెట్టింగ్స్‌లో ఎప్పుడైనా మీ ఖాతాను మరియు వివరాలను పూర్తిగా తొలగించవచ్చు.</p>'
            )
        );
        this.$('closeInfoModalBtn')?.addEventListener('click', () => {
            this.$('infoModal')?.classList.add('hidden');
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

    /* ─── Automatic 3D Onboarding ─── */
    _startOnboardingFlow() {
        document.body.dataset.stage = 'onboarding';
        this.$('onboardingOverlay')?.classList.remove('hidden');

        if (!this.onboarding) {
            this.onboarding = new ConversationalOnboarding({
                avatar: this.avatar,
                onSpeak: (text) => this._speakTeluguWithAvatar(text),
                onStepChange: ({ index, total, question, currentValue, includeWelcome }) => {
                    this.$('onbStepLabel').textContent = `ప్రశ్న ${index + 1} / ${total}`;
                    this.$('onbProgressFill').style.width = `${Math.round(((index + 1) / total) * 100)}%`;
                    const wel = this.$('onbWelcomeNote');
                    if (includeWelcome) {
                        wel.textContent = 'నమస్కారం రైతన్నా! AI రైతు మిత్రకు స్వాగతం. మీ వ్యవసాయం గురించి కొన్ని వివరాలు తెలుసుకుంటాను.';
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
                    try {
                        this.profile = await saveFarmerProfile(profilePayload);
                        this._populateProfileUI();
                        this._renderFarmSummary();
                        this.$('onboardingOverlay')?.classList.add('hidden');
                        document.body.dataset.stage = 'app';
                        this._switchTab('assistant');
                        this._toast('మీ పొలం వివరాలు సేవ్ చేయబడ్డాయి! 🌾');
                        this._appendTranscript(
                            'assistant',
                            `ధన్యవాదాలు ${this.profile.farmer_name || 'రైతు'} గారూ! మీ ${this.profile.current_crop || 'పంట'} వివరాలన్నీ సేవ్ చేసుకున్నాను. ఇక మీ పంట గురించి ఏదైనా అడగవచ్చు లేదా ఫోటో పంపవచ్చు.`
                        );
                    } catch (err) {
                        this._toast(err.message);
                    }
                },
            });
        }
        this.onboarding.start(this.profile || {});
    }

    _submitOnboardingAnswer() {
        const res = this.onboarding.submitAnswer(this.$('onbTextInput').value);
        if (!res.ok) {
            const fb = this.$('onbFeedback');
            fb.textContent = res.errorTe;
            fb.classList.remove('hidden');
        }
    }

    _speakTeluguWithAvatar(text) {
        if (!text) return;
        this._setAvatarState('speaking', text);
        if (this.avatar) this.avatar.feedSpeechText(text);

        clearInterval(this.speakEnvelopeTimer);
        if ('speechSynthesis' in window) {
            try {
                window.speechSynthesis.cancel();
                const utter = new SpeechSynthesisUtterance(text);
                utter.lang = 'te-IN';
                utter.rate = 0.96;
                utter.onend = () => {
                    clearInterval(this.speakEnvelopeTimer);
                    if (this.avatar) this.avatar.updateAudioEnvelope({ rms: 0, low: 0, mid: 0, high: 0 });
                    this._setAvatarState('idle');
                };
                this.speakEnvelopeTimer = setInterval(() => {
                    const pulse = 0.25 + Math.random() * 0.45;
                    if (this.avatar) {
                        this.avatar.updateAudioEnvelope({ rms: pulse, low: pulse * 0.8, mid: pulse, high: pulse * 0.5 });
                    }
                }, 95);
                window.speechSynthesis.speak(utter);
                return;
            } catch {
                // Fall back to timed visual lip-sync
            }
        }
        setTimeout(() => this._setAvatarState('idle'), Math.min(4500, Math.max(1800, text.length * 45)));
    }

    /* ─── App Events & Tabs ─── */
    _bindAppEvents() {
        document.querySelectorAll('.nav-item').forEach((btn) => {
            btn.addEventListener('click', () => this._switchTab(btn.dataset.nav));
        });
        this.$('headerProfileBtn')?.addEventListener('click', () => this._switchTab('profile'));
        this.$('quickDiagBtn')?.addEventListener('click', () => this._switchTab('diagnosis'));

        // Onboarding controls
        this.$('onbNextBtn')?.addEventListener('click', () => this._submitOnboardingAnswer());
        this.$('onbTextInput')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this._submitOnboardingAnswer();
            }
        });
        this.$('onbSkipBtn')?.addEventListener('click', () => this.onboarding?.skipCurrent());
        this.$('onbBackBtn')?.addEventListener('click', () => this.onboarding?.goBack());
        this.$('onbVoiceBtn')?.addEventListener('click', () => {
            const btn = this.$('onbVoiceBtn');
            this.onboarding?.startVoiceCapture({
                onState: (active) => btn.classList.toggle('listening', active),
                onResult: (transcript) => {
                    this.$('onbTextInput').value = transcript;
                    this._submitOnboardingAnswer();
                },
                onError: (msg) => {
                    const fb = this.$('onbFeedback');
                    fb.textContent = msg;
                    fb.classList.remove('hidden');
                },
            });
        });

        // Voice Assistant & Text Chat
        this.$('startCallBtn')?.addEventListener('click', () => this._startVoiceCall());
        this.$('endCallBtn')?.addEventListener('click', () => this._stopVoiceCall());
        this.$('muteBtn')?.addEventListener('click', () => this._toggleMute());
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

        // Crop Diagnosis
        this.$('openCameraBtn')?.addEventListener('click', () => this._openCamera());
        this.$('closeCameraBtn')?.addEventListener('click', () => this._stopCamera());
        this.$('capturePhotoBtn')?.addEventListener('click', () => this._captureCameraPhoto());
        this.$('openGalleryBtn')?.addEventListener('click', () => this.$('galleryFileInput')?.click());
        this.$('galleryFileInput')?.addEventListener('change', (e) => this._handleFileSelected(e.target.files?.[0]));
        this.$('cameraFileInput')?.addEventListener('change', (e) => this._handleFileSelected(e.target.files?.[0]));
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

        // Farm Lifecycle & History
        this.$('loadLifecycleBtn')?.addEventListener('click', () => this._loadLifecycle());
        this.$('refreshHistoryBtn')?.addEventListener('click', () => this._loadHistory());

        // Profile & Settings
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
            const raw = (this.$('backendUrlInput').value || '').trim().replace(/\/+$/, '');
            if (!/^https?:\/\/.+/i.test(raw)) {
                this._toast('దయచేసి సరైన https:// సర్వర్ URL నమోదు చేయండి.');
                return;
            }
            localStorage.setItem('rythu_backend_url', raw);
            const ok = await this._verifyConnectivity();
            this._toast(ok ? 'సర్వర్ కనెక్షన్ విజయవంతం ✅' : 'సర్వర్ అందుబాటులో లేదు.');
        });

        this.$('logoutBtn')?.addEventListener('click', async () => {
            this._stopVoiceCall();
            await logoutAccount();
            this.user = null;
            this.profile = null;
            this._showAuthView();
        });

        this.$('deleteAccountBtn')?.addEventListener('click', async () => {
            if (!confirm('మీ ఖాతా మరియు అన్ని వ్యక్తిగత వివరాలు శాశ్వతంగా తొలగించబడతాయి. కొనసాగించాలా?')) return;
            try {
                this._stopVoiceCall();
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
        if (tabName === 'history') this._loadHistory();
        if (tabName === 'farm') this._loadLifecycle();
        if (tabName !== 'diagnosis') this._stopCamera();
    }

    /* ─── Gemini Live Voice & Chat ─── */
    async _startVoiceCall() {
        if (this.callActive) return;
        if (!(await this._verifyConnectivity())) return;

        this.callActive = true;
        this.$('startCallBtn')?.classList.add('hidden');
        this.$('muteBtn')?.classList.remove('hidden');
        this.$('endCallBtn')?.classList.remove('hidden');
        this._setAvatarState('listening');

        const token = encodeURIComponent(getStoredToken() || '');
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${proto}//${window.location.host}/ws/voice?token=${token}`;

        this.audio = new VoiceAudioEngine({
            onMicAudio: (pcmBuf) => {
                if (this.ws && this.ws.readyState === WebSocket.OPEN && !this.isMuted) {
                    this.ws.send(pcmBuf);
                }
            },
            onVadStart: () => this._setAvatarState('listening'),
            onVadEnd: () => {
                if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                    this.ws.send(JSON.stringify({ type: 'audio_stream_end' }));
                }
            },
            onEnvelope: (env) => {
                if (this.avatar) this.avatar.updateAudioEnvelope(env);
                this._drawWaveform(env.rms || 0);
            },
        });

        try {
            await this.audio.start();
        } catch {
            this._toast('మైక్రోఫోన్ అనుమతి లేదు. మీరు టైప్ చేసి మాట్లాడవచ్చు.');
        }

        const ws = new WebSocket(wsUrl);
        ws.binaryType = 'arraybuffer';
        this.ws = ws;

        ws.onmessage = (ev) => {
            if (ev.data instanceof ArrayBuffer) {
                this._setAvatarState('speaking');
                this.audio?.playPcm24k(ev.data);
                return;
            }
            try {
                const msg = JSON.parse(ev.data);
                if (msg.type === 'ready') {
                    this._toast('Gemini Live వాయిస్ సిద్ధం ✅');
                    ws.send(JSON.stringify({
                        type: 'restore_context',
                        memory: { farmer_profile: this.profile || {} },
                    }));
                } else if (msg.type === 'output_transcript' && msg.text) {
                    this._appendTranscript('assistant', msg.text);
                    this.avatar?.feedSpeechText(msg.text);
                } else if (msg.type === 'input_transcript' && msg.text) {
                    this._appendTranscript('user', msg.text);
                } else if (msg.type === 'turn_complete') {
                    this._setAvatarState('listening');
                } else if (msg.type === 'camera_request') {
                    this._switchTab('diagnosis');
                } else if (msg.type === 'error' || msg.type === 'provider_unavailable') {
                    this._toast(msg.message_te || msg.message || 'వాయిస్ కనెక్షన్ సమస్య');
                }
            } catch {
                // Ignore malformed frame
            }
        };

        ws.onerror = () => {
            this._toast('వాయిస్ సర్వర్ కనెక్షన్ విఫలమైంది. దయచేసి మళ్ళీ ప్రయత్నించండి.');
        };

        ws.onclose = () => {
            if (this.callActive) this._stopVoiceCall();
        };
    }

    _stopVoiceCall() {
        this.callActive = false;
        this.isMuted = false;
        this.$('startCallBtn')?.classList.remove('hidden');
        this.$('muteBtn')?.classList.add('hidden');
        this.$('endCallBtn')?.classList.add('hidden');
        if (this.ws) {
            try { this.ws.send(JSON.stringify({ type: 'stop' })); this.ws.close(); } catch {}
            this.ws = null;
        }
        if (this.audio) {
            try { this.audio.stop(); } catch {}
            this.audio = null;
        }
        this._setAvatarState('idle');
    }

    _toggleMute() {
        this.isMuted = !this.isMuted;
        const btn = this.$('muteBtn');
        if (btn) btn.textContent = this.isMuted ? '🔊 అన్‌మ్యూట్' : '🔇 మ్యూట్';
    }

    async _sendChatText() {
        const inp = this.$('chatTextInput');
        const text = (inp?.value || '').trim();
        if (!text) return;
        if (!(await this._verifyConnectivity())) return;
        inp.value = '';
        this._appendTranscript('user', text);

        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this._setAvatarState('thinking');
            this.ws.send(JSON.stringify({ type: 'text', text }));
            return;
        }

        this._setAvatarState('thinking');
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
            this._speakTeluguWithAvatar(data.telugu_text);
        } catch (err) {
            this._setAvatarState('idle');
            this._toast(err.message);
        }
    }

    _appendTranscript(role, text) {
        const list = this.$('transcriptList');
        if (!list || !text) return;
        const div = document.createElement('div');
        div.className = `msg-bubble ${role}`;
        div.textContent = text;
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

    /* ─── Online Crop Diagnosis ─── */
    async _openCamera() {
        if (!navigator.mediaDevices?.getUserMedia) {
            this.$('cameraFileInput')?.click();
            return;
        }
        try {
            this._stopCamera();
            this.cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } },
                audio: false,
            });
            const video = this.$('cameraVideo');
            video.srcObject = this.cameraStream;
            this.$('cameraBox')?.classList.remove('hidden');
        } catch {
            this.$('cameraFileInput')?.click();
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
                this._handleFileSelected(new File([blob], 'capture.jpg', { type: 'image/jpeg' }));
                this._stopCamera();
            }
        }, 'image/jpeg', 0.9);
    }

    _handleFileSelected(file) {
        if (!file) return;
        this.selectedFile = file;
        const url = URL.createObjectURL(file);
        this.$('previewImage').src = url;
        this.$('previewBox')?.classList.remove('hidden');
        this.$('diagnosisResultCard')?.classList.add('hidden');
    }

    async _analyzeCrop() {
        if (!this.selectedFile || this.isAnalyzing) return;
        if (!(await this._verifyConnectivity())) return;

        this.isAnalyzing = true;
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
            if (!res.ok) throw new Error(data.detail || 'పంట విశ్లేషణ విఫలమైంది. దయచేసి మళ్ళీ ప్రయత్నించండి.');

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
        } catch (err) {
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
        if (key === 'symptoms') box.textContent = p.symptoms || 'లక్షణాలు అందుబాటులో లేవు.';
        if (key === 'organic') box.textContent = tr.organic || 'సేంద్రియ సూచనలు లేవు.';
        if (key === 'chemical') box.textContent = tr.chemical || 'రసాయనిక మందుల సూచన అవసరం లేదు / లేదు.';
        if (key === 'prevention') {
            box.textContent = [p.prevention, tr.irrigation].filter(Boolean).join('\n\n') || 'నివారణ సూచనలు అందుబాటులో లేవు.';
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
            const res = await fetch(`/api/diagnosis/videos?crop=${encodeURIComponent(crop)}&disease=${encodeURIComponent(disease || '')}`);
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
        if (!this.latestPrediction) return;
        this._switchTab('assistant');
        const msg = this.latestPrediction.explanation_te || `${this.latestPrediction.crop_te} పంటలో ${this.latestPrediction.disease} గుర్తించబడింది.`;
        this._appendTranscript('assistant', msg);
        this._speakTeluguWithAvatar(msg);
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
            const res = await fetch(`/api/advisory/lifecycle?crop=${encodeURIComponent(crop)}`);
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
    app.init();
});
