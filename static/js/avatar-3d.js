/**
 * AI Rythu Mitra — Coordinated 3D Human Character Controller (Milestone 3)
 * Integrates:
 *  - GLTFLoader + DRACOLoader for /static/models/rythu-mitra.glb
 *  - 5 skeletal animation clips (Idle, Head_Nod, Head_Tilt, Gesture_Explain, Gesture_Listening)
 *  - Telugu phoneme/viseme lip sync across 52 ARKit facial morph targets
 *  - Context-aware facial expressions (greeting, listening, thinking, concerned, reassuring, happy, etc.)
 *  - Natural eye blinking, gaze focus, and micro-saccades
 *  - Coordinated, anatomically-clamped procedural head, body, shoulder, arm, wrist & finger gestures
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { TeluguLipSyncEngine } from '/static/js/telugu-lipsync.js?v=4';

const STATE_CLIP_MAP = {
    idle: 'Idle',
    listening: 'Gesture_Listening',
    thinking: 'Head_Tilt',
    speaking: 'Gesture_Explain',
    interrupted: 'Head_Nod',
    camera_guidance: 'Gesture_Explain',
    diagnosis_explanation: 'Gesture_Explain',
};

// Natural, subtle CC_Base_Body facial expressions (calibrated to avoid harsh distortion)
const EXPRESSION_PRESETS = {
    greeting:   { mouthSmileLeft: 0.18, mouthSmileRight: 0.18, cheekSquintLeft: 0.06, cheekSquintRight: 0.06, browOuterUpLeft: 0.08, browOuterUpRight: 0.08, browInnerUp: 0.04, browDownLeft: 0,    browDownRight: 0,    mouthFrownLeft: 0,    mouthFrownRight: 0,    eyeSquintLeft: 0.04, eyeSquintRight: 0.04 },
    listening:  { mouthSmileLeft: 0.08, mouthSmileRight: 0.08, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browOuterUpLeft: 0.06, browOuterUpRight: 0.06, browInnerUp: 0.05, browDownLeft: 0,    browDownRight: 0,    mouthFrownLeft: 0,    mouthFrownRight: 0,    eyeSquintLeft: 0.02, eyeSquintRight: 0.02 },
    thinking:   { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browOuterUpLeft: 0.0,  browOuterUpRight: 0.05, browInnerUp: 0.12, browDownLeft: 0.04, browDownRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0,  eyeSquintLeft: 0.05, eyeSquintRight: 0.02 },
    explaining: { mouthSmileLeft: 0.06, mouthSmileRight: 0.06, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browOuterUpLeft: 0.07, browOuterUpRight: 0.07, browInnerUp: 0.06, browDownLeft: 0,    browDownRight: 0,    mouthFrownLeft: 0,    mouthFrownRight: 0,    eyeSquintLeft: 0.02, eyeSquintRight: 0.02 },
    concerned:  { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browInnerUp: 0.16, browDownLeft: 0.05, browDownRight: 0.05, mouthFrownLeft: 0.04, mouthFrownRight: 0.04, eyeSquintLeft: 0.03, eyeSquintRight: 0.03 },
    reassuring: { mouthSmileLeft: 0.14, mouthSmileRight: 0.14, cheekSquintLeft: 0.04, cheekSquintRight: 0.04, browOuterUpLeft: 0.06, browOuterUpRight: 0.06, browInnerUp: 0.08, browDownLeft: 0,    browDownRight: 0,    mouthFrownLeft: 0,    mouthFrownRight: 0,    eyeSquintLeft: 0.04, eyeSquintRight: 0.04 },
    confident:  { mouthSmileLeft: 0.15, mouthSmileRight: 0.15, cheekSquintLeft: 0.05, cheekSquintRight: 0.05, browOuterUpLeft: 0.08, browOuterUpRight: 0.08, browInnerUp: 0.02, browDownLeft: 0,    browDownRight: 0,    mouthFrownLeft: 0,    mouthFrownRight: 0,    eyeSquintLeft: 0.03, eyeSquintRight: 0.03 },
    happy:      { mouthSmileLeft: 0.24, mouthSmileRight: 0.24, cheekSquintLeft: 0.09, cheekSquintRight: 0.09, browOuterUpLeft: 0.10, browOuterUpRight: 0.10, browInnerUp: 0.04, browDownLeft: 0,    browDownRight: 0,    mouthFrownLeft: 0,    mouthFrownRight: 0,    eyeSquintLeft: 0.06, eyeSquintRight: 0.06 },
};

// Bounded procedural additive offsets (radians) layered onto skeletal bones
const GESTURE_OFFSETS = {
    relaxed:        { headX: 0,     headZ: 0,     armLX: 0,     armRX: 0,     foreLX: 0,     foreRX: 0,     handLZ: 0,     handRZ: 0,     fingerCurl: 0.08 },
    greeting:       { headX: 0.06,  headZ: 0.03,  armLX: -0.18, armRX: -0.24, foreLX: -0.25, foreRX: -0.35, handLZ: 0.12,  handRZ: -0.14, fingerCurl: 0.05 },
    explaining:     { headX: 0.03,  headZ: 0.04,  armLX: -0.14, armRX: -0.20, foreLX: -0.22, foreRX: -0.28, handLZ: 0.10,  handRZ: -0.10, fingerCurl: 0.10 },
    open_palm:      { headX: 0.02,  headZ: -0.02, armLX: -0.20, armRX: -0.20, foreLX: -0.26, foreRX: -0.26, handLZ: 0.18,  handRZ: -0.18, fingerCurl: 0.02 },
    pointing:       { headX: 0.02,  headZ: 0.03,  armLX: -0.05, armRX: -0.26, foreLX: -0.08, foreRX: -0.32, handLZ: 0.0,   handRZ: -0.08, fingerCurl: 0.25 },
    reassuring:     { headX: 0.05,  headZ: 0.05,  armLX: -0.16, armRX: -0.18, foreLX: -0.24, foreRX: -0.26, handLZ: 0.14,  handRZ: -0.14, fingerCurl: 0.06 },
    thinking:       { headX: -0.04, headZ: 0.08,  armLX: -0.04, armRX: -0.22, foreLX: -0.06, foreRX: -0.36, handLZ: 0.02,  handRZ: -0.10, fingerCurl: 0.18 },
    listening:      { headX: 0.04,  headZ: 0.04,  armLX: -0.04, armRX: -0.04, foreLX: -0.08, foreRX: -0.08, handLZ: 0.02,  handRZ: -0.02, fingerCurl: 0.10 },
    warning:        { headX: -0.03, headZ: -0.02, armLX: -0.10, armRX: -0.24, foreLX: -0.12, foreRX: -0.34, handLZ: 0.05,  handRZ: -0.15, fingerCurl: 0.14 },
    recommendation: { headX: 0.03,  headZ: -0.03, armLX: -0.18, armRX: -0.22, foreLX: -0.24, foreRX: -0.28, handLZ: 0.16,  handRZ: -0.16, fingerCurl: 0.04 },
    goodbye:        { headX: 0.05,  headZ: 0.04,  armLX: -0.06, armRX: -0.28, foreLX: -0.08, foreRX: -0.38, handLZ: 0.04,  handRZ: -0.18, fingerCurl: 0.03 },
};

const TARGET_BONE_NAMES = [
    'spine_02.x', 'spine_03.x', 'neck.x', 'head.x',
    'shoulder.l', 'shoulder.r',
    'arm_stretch.l', 'arm_stretch.r',
    'forearm_stretch.l', 'forearm_stretch.r',
    'hand.l', 'hand.r',
    'index1.l', 'middle1.l', 'ring1.l', 'pinky1.l',
    'index1.r', 'middle1.r', 'ring1.r', 'pinky1.r',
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
        this.modelRoot = null;
        this.clock = new THREE.Clock();
        this.rafId = null;

        // Milestone 3 coordinated animation subsystems
        this.lipSync = new TeluguLipSyncEngine();
        this.audioBands = { low: 0, mid: 0, high: 0 };

        this.currentExpression = 'greeting';
        this.exprWeights = { ...EXPRESSION_PRESETS.greeting };

        this.currentGesture = 'relaxed';
        this.gestureState = { ...GESTURE_OFFSETS.relaxed };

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
    }

    init() {
        const width = this.container.clientWidth || window.innerWidth;
        const height = this.container.clientHeight || window.innerHeight;

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 100);
        this.camera.position.set(0, 1.48, 2.25);

        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(width, height);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.08;
        this.renderer.shadowMap.enabled = false;

        this.container.innerHTML = '';
        this.container.appendChild(this.renderer.domElement);

        this._setupLighting();
        this._setupResize();
        this._loadModel();
        this._animate();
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

        const rimLight = new THREE.DirectionalLight(0x80cbc4, 0.9);
        rimLight.position.set(0, 2.2, -2.2);
        this.scene.add(rimLight);
    }

    _setupResize() {
        const handleResize = () => {
            if (!this.renderer || !this.camera || !this.container) return;
            const w = this.container.clientWidth || window.innerWidth;
            const h = this.container.clientHeight || window.innerHeight;
            if (w === 0 || h === 0) return;

            this.camera.aspect = w / h;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(w, h);
            this._frameCameraForAspect(w / h);
        };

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

        // Close-up face & upper-shoulders portrait framing so facial expressions and lip sync are crisp
        const targetY = this._modelBox.min.y + size.y * 0.80;
        const distance = aspect < 0.75 ? size.y * 0.68 : size.y * 0.62;

        this.camera.position.set(center.x, targetY + 0.02, center.z + Math.max(0.72, distance));
        this.camera.lookAt(center.x, targetY - 0.01, center.z);
    }

    _loadModel() {
        const dracoLoader = new DRACOLoader();
        dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');

        const loader = new GLTFLoader();
        loader.setDRACOLoader(dracoLoader);
        loader.load(
            this.modelUrl,
            (gltf) => {
                if (this._disposed) return;

                this.modelRoot = gltf.scene;
                this.scene.add(this.modelRoot);

                const box = new THREE.Box3().setFromObject(this.modelRoot);
                this._modelBox = box;
                const aspect = (this.container.clientWidth || 1) / (this.container.clientHeight || 1);
                this._frameCameraForAspect(aspect);

                this.morphMeshes = [];
                this.bones = {};
                this.modelRoot.traverse((obj) => {
                    if (obj.isBone && TARGET_BONE_NAMES.includes(obj.name)) {
                        this.bones[obj.name] = obj;
                    }
                    if (obj.isMesh) {
                        obj.frustumCulled = false;
                        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
                            this.morphMeshes.push(obj);
                        }
                    }
                });

                this.mixer = new THREE.AnimationMixer(this.modelRoot);
                for (const clip of gltf.animations || []) {
                    this.clips[clip.name] = this.mixer.clipAction(clip);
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

    setState(newState, immediate = false) {
        if (!newState) return;
        this.currentState = newState;

        if (newState === 'idle') {
            this.setExpression('greeting');
            this.setGesture('relaxed');
            this.lipSync.reset();
        } else if (newState === 'listening') {
            this.setExpression('listening');
            this.setGesture('listening');
            this.lipSync.reset();
        } else if (newState === 'thinking') {
            this.setExpression('thinking');
            this.setGesture('thinking');
            this.lipSync.reset();
        } else if (newState === 'speaking') {
            this.setExpression('explaining');
            this.setGesture('explaining');
        } else if (newState === 'interrupted') {
            this.setExpression('listening');
            this.setGesture('listening');
            this.lipSync.reset();
        } else if (newState === 'camera_guidance') {
            this.setExpression('reassuring');
            this.setGesture('open_palm');
        } else if (newState === 'diagnosis_explanation') {
            this.setExpression('reassuring');
            this.setGesture('recommendation');
        }

        const clipName = STATE_CLIP_MAP[newState] || 'Idle';
        const nextAction = this.clips[clipName] || this.clips.Idle || Object.values(this.clips)[0];
        if (!nextAction || this.activeAction === nextAction) return;

        nextAction.reset();
        nextAction.setEffectiveTimeScale(newState === 'thinking' ? 0.75 : 1.0);
        nextAction.setEffectiveWeight(1.0);
        nextAction.play();

        if (this.activeAction && !immediate) {
            this.activeAction.crossFadeTo(nextAction, 0.38, true);
        }
        this.activeAction = nextAction;
    }

    setExpression(exprName) {
        if (EXPRESSION_PRESETS[exprName]) {
            this.currentExpression = exprName;
        }
    }

    setGesture(gestureName) {
        if (GESTURE_OFFSETS[gestureName]) {
            this.currentGesture = gestureName;
        }
    }

    enqueueSpeechText(text) {
        this.lipSync.enqueueText(text);
    }

    setAudioBands(bands) {
        this.audioBands = bands || { low: 0, mid: 0, high: 0 };
    }

    /** Backwards-compatible helper for local speechSynthesis fallback. */
    setSpeechAmplitude(level, highFreqEnergy = 0) {
        this.audioBands = {
            low: level,
            mid: level * 0.8,
            high: highFreqEnergy,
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

        // 1. Telugu Phoneme/Viseme Lip Sync
        const lipWeights = this.lipSync.update(dt, isTalkingState, this.audioBands);
        for (const [morphName, val] of Object.entries(lipWeights)) {
            this._setMorph(morphName, val);
        }

        // 2. Smooth Context-Aware Facial Expressions
        const targetExpr = EXPRESSION_PRESETS[this.currentExpression] || EXPRESSION_PRESETS.listening;
        const exprBlend = Math.min(1, dt * 4.5);
        for (const key of Object.keys(EXPRESSION_PRESETS.greeting)) {
            const targetVal = targetExpr[key] || 0;
            this.exprWeights[key] += (targetVal - this.exprWeights[key]) * exprBlend;
            // Dampen smile slightly during wide open vowels so mouth shapes stay natural
            const smileDamp = (key.startsWith('mouthSmile') && lipWeights.jawOpen > 0.25) ? 0.55 : 1.0;
            this._setMorph(key, this.exprWeights[key] * smileDamp);
        }

        // 3. Natural Eye Blinking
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
                this.nextBlinkAt = elapsed + 2.4 + Math.random() * 2.8;
            }
        }
        this._setMorph('eyeBlinkLeft', blinkVal);
        this._setMorph('eyeBlinkRight', blinkVal);

        // 4. Subtle Eye Gaze & Micro-Saccades (clamped <= 0.07 to avoid eyelid clipping)
        if (elapsed >= this.nextGazeShiftAt) {
            this.nextGazeShiftAt = elapsed + 2.0 + Math.random() * 2.4;
            if (this.currentState === 'thinking') {
                this.gazeTarget = { x: -0.07, y: 0.06 };
            } else {
                this.gazeTarget = { x: (Math.random() - 0.5) * 0.05, y: (Math.random() - 0.5) * 0.03 };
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
        const target = GESTURE_OFFSETS[this.currentGesture] || GESTURE_OFFSETS.relaxed;
        const blend = Math.min(1, dt * 5.0);
        for (const k of Object.keys(GESTURE_OFFSETS.relaxed)) {
            this.gestureState[k] += (target[k] - this.gestureState[k]) * blend;
        }

        const speechEnergy = Math.max(this.audioBands.low, this.audioBands.mid);
        const talkWave = speechEnergy > 0.04 ? Math.sin(elapsed * 4.2) * 0.045 * speechEnergy : 0;
        const breath = Math.sin(elapsed * 1.4) * 0.012;
        const listenNod = this.currentState === 'listening' ? Math.sin(elapsed * 2.1) * 0.025 : 0;

        // Subtle torso breathing & weight shift
        this._applyAdditiveBone('spine_02.x', breath, 0, Math.sin(elapsed * 0.7) * 0.012);

        // Coordinated head & neck movement
        this._applyAdditiveBone(
            'head.x',
            this.gestureState.headX + listenNod + talkWave,
            Math.sin(elapsed * 0.9) * 0.025,
            this.gestureState.headZ
        );

        // Anatomically bounded arm, forearm, wrist & finger articulation
        this._applyAdditiveBone('arm_stretch.l', this.gestureState.armLX + talkWave * 0.8, 0, 0.03);
        this._applyAdditiveBone('arm_stretch.r', this.gestureState.armRX - talkWave * 0.8, 0, -0.03);
        this._applyAdditiveBone('forearm_stretch.l', this.gestureState.foreLX + talkWave, 0, 0);
        this._applyAdditiveBone('forearm_stretch.r', this.gestureState.foreRX - talkWave, 0, 0);
        this._applyAdditiveBone('hand.l', 0, 0, this.gestureState.handLZ);
        this._applyAdditiveBone('hand.r', 0, 0, this.gestureState.handRZ);

        const curl = this.gestureState.fingerCurl;
        for (const f of ['index1.l', 'middle1.l', 'ring1.l', 'pinky1.l', 'index1.r', 'middle1.r', 'ring1.r', 'pinky1.r']) {
            const scale = (f.startsWith('index') && this.currentGesture === 'pointing') ? 0.02 : curl;
            this._applyAdditiveBone(f, scale, 0, 0);
        }
    }

    _animate() {
        if (this._disposed) return;
        this.rafId = requestAnimationFrame(() => this._animate());

        const dt = Math.min(this.clock.getDelta(), 0.05);
        const elapsed = this.clock.elapsedTime;

        if (this.mixer) {
            this.mixer.update(dt);
        }
        this._updateProceduralBody(dt, elapsed);
        this._updateMorphs(dt, elapsed);

        if (this.renderer && this.scene && this.camera) {
            this.renderer.render(this.scene, this.camera);
        }
    }

    getDiagnostics() {
        return {
            loaded: Boolean(this.modelRoot),
            state: this.currentState,
            expression: this.currentExpression,
            gesture: this.currentGesture,
            animations: Object.keys(this.clips),
            morphMeshCount: this.morphMeshes.length,
            boundBoneCount: Object.keys(this.bones).length,
            currentViseme: this.lipSync.currentViseme,
        };
    }

    dispose() {
        this._disposed = true;
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this._resizeObserver) this._resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}
