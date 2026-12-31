/**
 * AI Rythu Mitra — Multimodal Synchronization Controller (Milestone 4)
 * Coordinates:
 *  - Audio playback state & 3-band spectral + RMS envelope
 *  - Telugu phoneme/viseme lip synchronization (TeluguLipSyncEngine)
 *  - Conversation-aware 14-emotion facial expression controller (EmotionEngine)
 *  - Natural eye blinking, eye contact & thinking gaze shifts
 *  - 4-phase human body language & gesture system (BodyLanguageEngine)
 * Prevents morph & bone conflicts between idle, listening, thinking, speaking, and gestures.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { TeluguLipSyncEngine } from '/static/js/telugu-lipsync.js?v=15';
import { EmotionEngine } from '/static/js/emotion-engine.js?v=15';
import { BodyLanguageEngine } from '/static/js/gesture-engine.js?v=15';

const TARGET_BONE_NAMES = [
    'spine_01.x', 'spine_02.x', 'spine_03.x', 'neck.x', 'head.x',
    'shoulder.l', 'shoulder.r',
];

const NORMALIZED_BONE_LOOKUP = Object.fromEntries(
    TARGET_BONE_NAMES.map((name) => [name.replace(/[.\s_-]/g, '').toLowerCase(), name])
);

// Use ONLY the safe Idle clip so arms/hands/fingers stay in their natural resting pose
// and never conflict with procedural body-only head/shoulder/torso motion.
const STATE_CLIP_MAP = {
    idle: 'Idle',
    listening: 'Idle',
    thinking: 'Idle',
    speaking: 'Idle',
    interrupted: 'Idle',
    camera_guidance: 'Idle',
    diagnosis_explanation: 'Idle',
};

const FACIAL_KEYS = [
    'mouthSmileLeft', 'mouthSmileRight', 'cheekSquintLeft', 'cheekSquintRight',
    'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'browDownLeft', 'browDownRight',
    'eyeWideLeft', 'eyeWideRight', 'eyeSquintLeft', 'eyeSquintRight',
    'mouthFrownLeft', 'mouthFrownRight',
];

export class RythuAvatar3D {
    constructor(containerEl, options = {}) {
        this.container = containerEl;
        this.modelUrl = options.modelUrl || '/static/models/rythu-mitra.glb';
        this.onLoaded = options.onLoaded || (() => {});
        this.onError = options.onError || (() => {});

        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.mixer = null;
        this.clips = {};
        this.activeAction = null;
        this.currentState = 'idle';

        this.morphMeshes = [];
        this.bones = {};
        this.restQuaternions = {};
        this.modelRoot = null;
        this.clock = new THREE.Clock();
        this.rafId = null;

        // Multimodal Subsystems
        this.lipSync = new TeluguLipSyncEngine();
        this.emotionEngine = new EmotionEngine();
        this.gestureEngine = new BodyLanguageEngine();
        this.audioBands = { rms: 0, low: 0, mid: 0, high: 0 };

        this.emotionState = this.emotionEngine.buildPresetState('neutral', 'init');
        this.currentFacial = { ...this.emotionState.facial };
        this.currentHead = { pitch: 0, tilt: 0 };

        // Eye blink & gaze
        this.nextBlinkAt = 2.4;
        this.blinkProgress = -1;
        this.gazeTarget = { x: 0, y: 0 };
        this.gazeCurrent = { x: 0, y: 0 };
        this.nextGazeShiftAt = 1.8;

        this._tempEuler = new THREE.Euler();
        this._tempQuat = new THREE.Quaternion();
        this._resizeObserver = null;
        this._disposed = false;
        this._paused = false;
        this._baseCamPos = new THREE.Vector3(0, 1.56, 1.45);
        this._baseLookAt = new THREE.Vector3(0, 1.54, 0);
        this._zoomFactor = 1.0;
        this._headVel = { pitch: 0, yaw: 0, tilt: 0 };
        this._smoothSpeechEnergy = 0;
        this._smoothHeadPose = { pitch: 0, yaw: 0, tilt: 0 };
        this._lastGestureTriggerAt = 0;
        this._nextListenNodAt = 3.5;
        this._listenNodTimer = 0;
        this._onVisChange = () => {
            this._paused = Boolean(document.hidden);
            if (!this._paused) this.clock.getDelta();
        };
    }

    init() {
        if (this.renderer) {
            if (this.rafId) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
            try { this.renderer.dispose(); } catch {}
            this.renderer = null;
        }
        this._disposed = false;
        const width = this.container.clientWidth || window.innerWidth;
        const height = this.container.clientHeight || window.innerHeight;

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(30, width / height, 0.35, 15);
        this.camera.position.copy(this._baseCamPos);

        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            precision: 'highp',
            powerPreference: 'high-performance',
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(width, height);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.1;
        this.renderer.shadowMap.enabled = false;

        this.container.innerHTML = '';
        this.container.appendChild(this.renderer.domElement);

        this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            this._paused = true;
        });
        this.renderer.domElement.addEventListener('webglcontextrestored', () => {
            this._paused = false;
            this.resize();
        });

        this._setupLighting();
        this._setupResize();
        document.addEventListener('visibilitychange', this._onVisChange);
        this._loadModel();
        this._animate();
    }

    resize() {
        if (!this.renderer || !this.camera || !this.container) return;
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        if (w === 0 || h === 0) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
        this._frameCameraForAspect(w / h);
    }

    _setupLighting() {
        const hemiLight = new THREE.HemisphereLight(0xfff6e5, 0x1b3b24, 1.35);
        hemiLight.position.set(0, 3, 0);
        this.scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xfff2dc, 2.1);
        keyLight.position.set(1.6, 2.4, 2.6);
        this.scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xa5d6a7, 0.85);
        fillLight.position.set(-2.0, 1.5, 1.4);
        this.scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xffe099, 1.15);
        rimLight.position.set(-1.2, 2.2, -2.0);
        this.scene.add(rimLight);
    }

    _setupResize() {
        const handleResize = () => this.resize();

        if (typeof ResizeObserver !== 'undefined') {
            this._resizeObserver = new ResizeObserver(handleResize);
            this._resizeObserver.observe(this.container);
        } else {
            window.addEventListener('resize', handleResize);
        }
    }

    _frameCameraForAspect(aspect) {
        if (!this._modelBox) return;
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        this._modelBox.getSize(size);
        this._modelBox.getCenter(center);

        // Master-reference framing (IMAGE A): complete head + hair visible below status pill,
        // face centered, natural shoulders & upper torso extending behind conversation panel.
        const isPortrait = aspect < 0.85;
        const topY = this._modelBox.min.y + size.y * (isPortrait ? 1.07 : 1.06);
        const botY = this._modelBox.min.y + size.y * (isPortrait ? 0.56 : 0.62);
        const lookY = (topY + botY) * 0.5;
        const fovRad = THREE.MathUtils.degToRad((this.camera && this.camera.fov) ? this.camera.fov : 30);
        const tanHalf = Math.tan(fovRad * 0.5) || 0.26795;
        const distance = Math.max(1.05, ((topY - botY) * 0.5) / tanHalf);

        this._baseCamPos.set(center.x, lookY + 0.01, center.z + distance);
        this._baseLookAt.set(center.x, lookY, center.z);
        this.camera.position.copy(this._baseCamPos);
        this.camera.lookAt(this._baseLookAt);
    }

    _loadModel() {
        const loadStartMs = performance.now();
        const dracoLoader = new DRACOLoader();
        dracoLoader.setDecoderPath('/static/vendor/three/draco/');
        dracoLoader.preload();

        const loader = new GLTFLoader();
        loader.setDRACOLoader(dracoLoader);
        loader.load(
            this.modelUrl,
            (gltf) => {
                if (this._disposed) return;
                this.loadDurationMs = Math.round(performance.now() - loadStartMs);

                this.modelRoot = gltf.scene;
                this.scene.add(this.modelRoot);

                const box = new THREE.Box3().setFromObject(this.modelRoot);
                this._modelBox = box;
                const aspect = (this.container.clientWidth || 1) / (this.container.clientHeight || 1);
                this._frameCameraForAspect(aspect);

                this.morphMeshes = [];
                this.bones = {};
                this.restQuaternions = {};
                this.modelRoot.traverse((obj) => {
                    if (obj.isBone) {
                        const norm = obj.name.replace(/[.\s_-]/g, '').toLowerCase();
                        const canonical = NORMALIZED_BONE_LOOKUP[norm];
                        if (canonical) {
                            this.bones[canonical] = obj;
                            this.restQuaternions[canonical] = obj.quaternion.clone();
                        }
                    }
                    if (obj.isMesh) {
                        obj.frustumCulled = false;
                        // Prevent mobile depth-buffer z-fighting on overlapping transparent face/eye/brow meshes
                        const mName = (obj.name || '').toLowerCase();
                        const isFaceOverlay = (
                            mName.includes('occlusion') ||
                            mName.includes('tearline') ||
                            mName.includes('eyelash') ||
                            mName.includes('angled') ||
                            mName.includes('eyebrow')
                        );
                        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                        mats.forEach((mat) => {
                            if (!mat) return;
                            const matName = (mat.name || '').toLowerCase();
                            if (isFaceOverlay || matName.includes('cornea') || matName.includes('occlusion') || matName.includes('eyelash') || matName.includes('angled')) {
                                mat.depthWrite = false;
                                mat.polygonOffset = true;
                                mat.polygonOffsetFactor = -3;
                                mat.polygonOffsetUnits = -3;
                                mat.needsUpdate = true;
                                obj.renderOrder = matName.includes('cornea') ? 1 : 2;
                            }
                        });
                        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
                            this.morphMeshes.push(obj);
                        }
                    }
                });

                this.mixer = new THREE.AnimationMixer(this.modelRoot);
                for (const clip of gltf.animations || []) {
                    // Strip morphTargetInfluences tracks so the GLB clip never flickers against
                    // EmotionEngine / TeluguLipSyncEngine / natural blinking morph targets.
                    const safeClip = clip.clone();
                    safeClip.tracks = safeClip.tracks.filter(
                        (tr) => !tr.name.includes('morphTargetInfluences')
                    );
                    this.clips[clip.name] = this.mixer.clipAction(safeClip);
                }

                this.setState('idle', true);
                this.onLoaded({
                    animations: Object.keys(this.clips),
                    morphMeshCount: this.morphMeshes.length,
                    boundBones: Object.keys(this.bones),
                });
            },
            undefined,
            (err) => {
                console.error('Failed to load GLB:', err);
                this.onError(err);
            }
        );
    }

    setFarmerContext(text) {
        this.emotionEngine.setFarmerContext(text);
    }

    /**
     * Coordinate emotion, eye, head, and 4-phase body gesture from assistant text + state.
     */
    applyConversationalTurn(assistantText, stateOverride = null) {
        const state = stateOverride || this.currentState;
        const emotionState = this.emotionEngine.analyze(assistantText, { assistantState: state });
        const now = performance.now();
        this.emotionState = emotionState;
        // Cooldown prevents gesture jitter across streaming transcript chunks
        if (state !== 'listening' && state !== 'idle' && now - this._lastGestureTriggerAt > 1800) {
            this.gestureEngine.trigger(emotionState.gestureCategory, emotionState.gestureIntensity);
            this._lastGestureTriggerAt = now;
        }
        if (assistantText) {
            this.lipSync.enqueueText(assistantText);
        }
        return emotionState;
    }

    applyEmotionState(emotionState) {
        if (!emotionState) return;
        this.emotionState = emotionState;
        this.gestureEngine.trigger(emotionState.gestureCategory, emotionState.gestureIntensity);
        this._lastGestureTriggerAt = performance.now();
    }

    setEmotion(emotionName) {
        const st = this.emotionEngine.buildPresetState(emotionName, 'manual_test');
        this.applyEmotionState(st);
        return st;
    }

    setGesture(gestureCategory, intensity = 0.75) {
        this.gestureEngine.trigger(gestureCategory, intensity);
        this._lastGestureTriggerAt = performance.now();
    }

    setState(newState, emotionText = '', immediate = false) {
        if (!newState) return;
        const stateChanged = newState !== this.currentState;
        this.currentState = newState;

        if (stateChanged) {
            if (newState === 'idle') {
                this.lipSync.reset();
                this.applyEmotionState(this.emotionEngine.buildPresetState('neutral', 'idle'));
            } else if (newState === 'listening' || newState === 'interrupted') {
                this.lipSync.reset();
                this.applyEmotionState(this.emotionEngine.buildPresetState('listening', newState));
            } else if (newState === 'thinking') {
                this.lipSync.reset();
                this.applyEmotionState(this.emotionEngine.buildPresetState('thinking', 'thinking'));
            } else if (newState === 'camera_guidance') {
                this.applyEmotionState(this.emotionEngine.buildPresetState('reassurance', 'camera_guidance'));
            } else if (newState === 'diagnosis_explanation') {
                this.applyEmotionState(this.emotionEngine.buildPresetState('confidence', 'diagnosis_explanation'));
            } else if (newState === 'speaking') {
                const st = emotionText
                    ? this.emotionEngine.analyze(emotionText, { assistantState: 'speaking' })
                    : this.emotionEngine.buildPresetState('confidence', 'speaking');
                this.applyEmotionState(st);
            }
        } else if (emotionText && (newState === 'speaking' || newState === 'diagnosis_explanation')) {
            this.applyConversationalTurn(emotionText, newState);
        }

        const clipName = STATE_CLIP_MAP[newState] || 'Idle';
        const nextAction = this.clips[clipName] || this.clips.Idle || Object.values(this.clips)[0];
        if (!nextAction || this.activeAction === nextAction) return;

        nextAction.reset();
        nextAction.setEffectiveTimeScale(newState === 'thinking' ? 0.75 : 1.0);
        nextAction.setEffectiveWeight(1.0);
        nextAction.play();

        if (this.activeAction && !immediate) {
            this.activeAction.crossFadeTo(nextAction, 0.42, true);
        }
        this.activeAction = nextAction;
    }

    enqueueSpeechText(text) {
        this.lipSync.enqueueText(text);
    }

    feedSpeechText(text) {
        this.enqueueSpeechText(text);
    }

    setAudioBands(bands) {
        this.audioBands = bands || { rms: 0, low: 0, mid: 0, high: 0 };
    }

    setSpeechAmplitude(level, highFreqEnergy = 0) {
        this.audioBands = { rms: level, low: level, mid: level * 0.8, high: highFreqEnergy };
    }

    updateAudioEnvelope(env) {
        if (!env) return;
        this.audioBands = {
            rms: Math.max(0, Math.min(1, Number(env.rms) || 0)),
            low: Math.max(0, Math.min(1, Number(env.low) || 0)),
            mid: Math.max(0, Math.min(1, Number(env.mid) || 0)),
            high: Math.max(0, Math.min(1, Number(env.high) || 0)),
        };
    }

    _setMorph(name, value) {
        for (const mesh of this.morphMeshes) {
            const idx = mesh.morphTargetDictionary[name];
            if (idx !== undefined) {
                mesh.morphTargetInfluences[idx] = Math.max(0, Math.min(1, value));
            }
        }
    }

    _updateMorphs(dt, elapsed) {
        if (this.morphMeshes.length === 0) return;

        const isTalkingState =
            this.currentState === 'speaking' ||
            this.currentState === 'camera_guidance' ||
            this.currentState === 'diagnosis_explanation';

        // 1. Telugu Phoneme/Viseme Lip Sync Layer
        const lipWeights = this.lipSync.update(dt, isTalkingState, this.audioBands);
        for (const [morphName, val] of Object.entries(lipWeights)) {
            this._setMorph(morphName, val);
        }

        // 2. Smooth Emotion Expression Layer (non-conflicting with lip sync)
        const targetFacial = this.emotionState.facial;
        const transitionSpeed = 1 / Math.max(0.2, this.emotionState.transitionDuration || 0.45);
        const exprBlend = Math.min(1, dt * transitionSpeed * 2.2);

        for (const key of FACIAL_KEYS) {
            const targetVal = targetFacial[key] || 0;
            this.currentFacial[key] += (targetVal - this.currentFacial[key]) * exprBlend;
            // Dampen smile/frown slightly during wide open vowels so mouth shapes stay clean
            const damp = ((key.startsWith('mouthSmile') || key.startsWith('mouthFrown')) && lipWeights.jawOpen > 0.16)
                ? 0.45
                : 1.0;
            this._setMorph(key, this.currentFacial[key] * damp);
        }

        // 3. Natural Eye Blinking (rate modulated by emotion)
        const blinkRate = this.emotionState.eye?.blinkRate || 1.0;
        if (elapsed >= this.nextBlinkAt && this.blinkProgress < 0) {
            this.blinkProgress = 0;
        }
        let blinkVal = 0;
        if (this.blinkProgress >= 0) {
            this.blinkProgress += dt * 8.0;
            if (this.blinkProgress <= 1) {
                blinkVal = Math.sin(this.blinkProgress * Math.PI);
            } else {
                this.blinkProgress = -1;
                this.nextBlinkAt = elapsed + (2.3 + Math.random() * 2.6) / blinkRate;
            }
        }
        this._setMorph('eyeBlinkLeft', blinkVal);
        this._setMorph('eyeBlinkRight', blinkVal);

        // 4. Coordinated Eye Contact & Thinking Gaze Shifts (clamped <= 0.07)
        const gazeMode = this.emotionState.eye?.gazeMode || 'contact';
        if (elapsed >= this.nextGazeShiftAt) {
            this.nextGazeShiftAt = elapsed + 2.0 + Math.random() * 2.2;
            if (gazeMode === 'think_up') {
                this.gazeTarget = { x: -0.07, y: 0.06 };
            } else if (gazeMode === 'soft_down') {
                this.gazeTarget = { x: (Math.random() - 0.5) * 0.03, y: -0.04 };
            } else {
                this.gazeTarget = { x: (Math.random() - 0.5) * 0.04, y: (Math.random() - 0.5) * 0.025 };
            }
        }
        const gazeBlend = Math.min(1, dt * 6);
        this.gazeCurrent.x += (this.gazeTarget.x - this.gazeCurrent.x) * gazeBlend;
        this.gazeCurrent.y += (this.gazeTarget.y - this.gazeCurrent.y) * gazeBlend;

        this._setMorph('eyeLookInLeft', Math.max(0, this.gazeCurrent.x));
        this._setMorph('eyeLookOutLeft', Math.max(0, -this.gazeCurrent.x));
        this._setMorph('eyeLookOutRight', Math.max(0, this.gazeCurrent.x));
        this._setMorph('eyeLookInRight', Math.max(0, -this.gazeCurrent.x));
        this._setMorph('eyeLookUpLeft', Math.max(0, this.gazeCurrent.y));
        this._setMorph('eyeLookUpRight', Math.max(0, this.gazeCurrent.y));
        this._setMorph('eyeLookDownLeft', Math.max(0, -this.gazeCurrent.y));
        this._setMorph('eyeLookDownRight', Math.max(0, -this.gazeCurrent.y));
    }

    _applyAdditiveBone(boneName, rx, ry, rz) {
        const bone = this.bones[boneName];
        if (!bone) return;
        this._tempEuler.set(rx, ry, rz, 'XYZ');
        this._tempQuat.setFromEuler(this._tempEuler);
        bone.quaternion.multiply(this._tempQuat);
    }

    _updateProceduralBody(dt, elapsed) {
        const rawEnergy = this.audioBands.rms || Math.max(this.audioBands.low, this.audioBands.mid);
        // Heavily damp speech energy (~280ms time constant) so syllable RMS jitter never shakes head/neck bones
        this._smoothSpeechEnergy += (rawEnergy - this._smoothSpeechEnergy) * Math.min(1, dt * 3.5);
        const speechEnergy = this._smoothSpeechEnergy;
        const pose = this.gestureEngine.update(dt, elapsed, speechEnergy);

        // Smooth head behaviour from EmotionEngine
        const targetHead = this.emotionState.head || { pitch: 0, tilt: 0, nodFreq: 0 };
        const headBlend = Math.min(1, dt * 4.5);
        this.currentHead.pitch += (targetHead.pitch - this.currentHead.pitch) * headBlend;
        this.currentHead.tilt += (targetHead.tilt - this.currentHead.tilt) * headBlend;

        // Subtle natural listening nod on randomized 4.5-7.5s cooldown (never repetitive)
        let listenNod = 0;
        if (this.currentState === 'listening') {
            this._listenNodTimer += dt;
            if (this._listenNodTimer >= this._nextListenNodAt) {
                const p = (this._listenNodTimer - this._nextListenNodAt) / 0.75;
                if (p <= 1.0) {
                    listenNod = Math.sin(p * Math.PI) * 0.055;
                } else {
                    this._listenNodTimer = 0;
                    this._nextListenNodAt = 4.5 + Math.random() * 3.0;
                }
            }
        } else {
            this._listenNodTimer = 0;
        }

        const nodWave = this.currentState === 'speaking' && targetHead.nodFreq > 0
            ? Math.sin(elapsed * targetHead.nodFreq * 1.4) * 0.020
            : listenNod;
        const talkWeight = Math.min(1, speechEnergy * 1.8);
        const talkHead = Math.sin(elapsed * 1.9) * 0.018 * talkWeight;
        const talkYaw = Math.sin(elapsed * 1.1) * 0.016 * talkWeight;
        const breath = Math.sin(elapsed * 1.35) * 0.020;
        const torsoSway = Math.sin(elapsed * 0.62) * 0.020;
        const torsoTurn = Math.sin(elapsed * 0.42) * 0.022;

        const clampAngle = (v, lim = 0.14) => Math.max(-lim, Math.min(lim, v));
        const targetPitch = clampAngle(this.currentHead.pitch + nodWave + talkHead, 0.12);
        const targetYaw = clampAngle(Math.sin(elapsed * 0.65) * 0.028 + talkYaw, 0.09);
        const targetTilt = clampAngle(this.currentHead.tilt + Math.cos(elapsed * 0.5) * 0.014, 0.10);

        const poseSmooth = Math.min(1, dt * 6.0);
        this._smoothHeadPose.pitch += (targetPitch - this._smoothHeadPose.pitch) * poseSmooth;
        this._smoothHeadPose.yaw += (targetYaw - this._smoothHeadPose.yaw) * poseSmooth;
        this._smoothHeadPose.tilt += (targetTilt - this._smoothHeadPose.tilt) * poseSmooth;

        this._applyAdditiveBone('spine_01.x', clampAngle(breath * 0.45, 0.06), clampAngle(torsoTurn * 0.4, 0.06), clampAngle(torsoSway * 0.4, 0.06));
        this._applyAdditiveBone('spine_02.x', clampAngle(breath * 0.8 + pose.spinePitch, 0.08), clampAngle(torsoTurn + pose.spineYaw, 0.08), clampAngle(pose.spineZ + torsoSway, 0.08));
        this._applyAdditiveBone('spine_03.x', clampAngle(breath * 0.6, 0.06), clampAngle(torsoTurn * 0.35, 0.06), clampAngle(-torsoSway * 0.35, 0.06));
        this._applyAdditiveBone('neck.x', clampAngle(breath * 0.35, 0.05), clampAngle(Math.sin(elapsed * 0.5) * 0.018 + talkYaw * 0.35, 0.04), 0);
        this._applyAdditiveBone('head.x', this._smoothHeadPose.pitch, this._smoothHeadPose.yaw, this._smoothHeadPose.tilt);

        this._applyAdditiveBone('shoulder.l', 0, 0, clampAngle(pose.shoulderL + breath * 0.55, 0.05));
        this._applyAdditiveBone('shoulder.r', 0, 0, clampAngle(-pose.shoulderR - breath * 0.55, 0.05));
    }

    _animate() {
        if (this._disposed) return;
        this.rafId = requestAnimationFrame(() => this._animate());
        if (this._paused) return;

        const dt = Math.min(this.clock.getDelta(), 0.05);
        const elapsed = this.clock.elapsedTime;

        // Reset procedural bones to bind rest pose before mixer update so offsets never accumulate
        for (const [name, bone] of Object.entries(this.bones)) {
            if (this.restQuaternions[name]) {
                bone.quaternion.copy(this.restQuaternions[name]);
            }
        }
        if (this.mixer) {
            this.mixer.update(dt);
        }
        this._updateProceduralBody(dt, elapsed);
        this._updateMorphs(dt, elapsed);

        // Subtle ~1.5% conversational camera zoom-in while speaking, smooth zoom-out on idle/listening
        if (this.camera && this._modelBox) {
            const isSpeaking =
                this.currentState === 'speaking' ||
                this.currentState === 'diagnosis_explanation' ||
                this.currentState === 'camera_guidance';
            const targetZoom = isSpeaking ? 0.985 : 1.005;
            this._zoomFactor += (targetZoom - this._zoomFactor) * Math.min(1, dt * 2.2);
            const zOffset = (this._baseCamPos.z - this._baseLookAt.z) * this._zoomFactor;
            this.camera.position.set(this._baseCamPos.x, this._baseCamPos.y, this._baseLookAt.z + zOffset);
            this.camera.lookAt(this._baseLookAt);
        }

        if (this.renderer && this.scene && this.camera) {
            this.renderer.render(this.scene, this.camera);
        }
    }

    getDiagnostics() {
        return {
            loaded: Boolean(this.modelRoot),
            state: this.currentState,
            farmerEmotion: this.emotionState.farmerEmotion || 'neutral',
            emotion: this.emotionState.primaryEmotion,
            secondaryEmotion: this.emotionState.secondaryEmotion,
            intention: this.emotionState.intention,
            gesture: this.gestureEngine.category,
            gesturePhase: this.gestureEngine.phase,
            animations: Object.keys(this.clips),
            morphMeshCount: this.morphMeshes.length,
            boundBoneCount: Object.keys(this.bones).length,
            boundBones: Object.keys(this.bones),
            currentViseme: this.lipSync.currentViseme,
            rendererActive: Boolean(this.renderer && !this._disposed),
            rafRunning: Boolean(this.rafId && !this._paused && !this._disposed),
            loadDurationMs: this.loadDurationMs || null,
        };
    }

    dispose() {
        this._disposed = true;
        document.removeEventListener('visibilitychange', this._onVisChange);
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this._resizeObserver) this._resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}
