/**
 * AI Rythu Mitra — 3D Human Character Controller (Three.js + GLTFLoader)
 * Loads /static/models/rythu-mitra.glb, binds its 5 skeletal animation clips
 * and ARKit 52 facial morph targets for real-time lip sync, blinking, and state expressions.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const STATE_CLIP_MAP = {
    idle: 'Idle',
    listening: 'Gesture_Listening',
    thinking: 'Head_Tilt',
    speaking: 'Gesture_Explain',
    interrupted: 'Head_Nod',
    camera_guidance: 'Gesture_Explain',
    diagnosis_explanation: 'Gesture_Explain',
};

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
        this.modelRoot = null;
        this.clock = new THREE.Clock();
        this.rafId = null;

        // Real-time lip sync & expression state
        this.targetJaw = 0;
        this.currentJaw = 0;
        this.targetFunnel = 0;
        this.currentFunnel = 0;
        this.speechPhase = 0;

        // Blink timer
        this.nextBlinkAt = 2.5;
        this.blinkProgress = -1;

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

        // Frame upper-body + face prominently in the center of the viewport with headroom
        const targetY = this._modelBox.min.y + size.y * 0.68;
        const distance = aspect < 0.75 ? size.y * 1.15 : size.y * 1.12;

        this.camera.position.set(center.x, targetY + 0.04, center.z + Math.max(1.35, distance));
        this.camera.lookAt(center.x, targetY - 0.02, center.z);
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

                // Compute bounding box without distorting original proportions
                const box = new THREE.Box3().setFromObject(this.modelRoot);
                this._modelBox = box;
                const aspect = (this.container.clientWidth || 1) / (this.container.clientHeight || 1);
                this._frameCameraForAspect(aspect);

                // Collect facial morph target meshes
                this.morphMeshes = [];
                this.modelRoot.traverse((obj) => {
                    if (obj.isMesh) {
                        obj.frustumCulled = false;
                        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
                            this.morphMeshes.push(obj);
                        }
                    }
                });

                // Bind skeletal animation clips
                this.mixer = new THREE.AnimationMixer(this.modelRoot);
                for (const clip of gltf.animations || []) {
                    this.clips[clip.name] = this.mixer.clipAction(clip);
                }

                this.setState('idle', true);
                this.onLoaded({
                    animations: Object.keys(this.clips),
                    morphMeshCount: this.morphMeshes.length,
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

        const clipName = STATE_CLIP_MAP[newState] || 'Idle';
        const nextAction = this.clips[clipName] || this.clips.Idle || Object.values(this.clips)[0];
        if (!nextAction) return;

        if (this.activeAction === nextAction) return;

        nextAction.reset();
        nextAction.setEffectiveTimeScale(newState === 'thinking' ? 0.75 : 1.0);
        nextAction.setEffectiveWeight(1.0);
        nextAction.play();

        if (this.activeAction && !immediate) {
            this.activeAction.crossFadeTo(nextAction, 0.35, true);
        }
        this.activeAction = nextAction;
    }

    /**
     * Update real-time lip sync targets from outgoing Telugu audio amplitude (0..1).
     */
    setSpeechAmplitude(level, highFreqEnergy = 0) {
        const clamped = Math.max(0, Math.min(1, level));
        const isTalkingState =
            this.currentState === 'speaking' ||
            this.currentState === 'camera_guidance' ||
            this.currentState === 'diagnosis_explanation';

        if (!isTalkingState || clamped < 0.015) {
            this.targetJaw = 0;
            this.targetFunnel = 0;
            return;
        }

        this.targetJaw = Math.min(0.68, clamped * 0.85);
        this.targetFunnel = Math.min(0.42, (clamped * 0.35) + (highFreqEnergy * 0.25));
    }

    _setMorph(name, value) {
        for (const mesh of this.morphMeshes) {
            const idx = mesh.morphTargetDictionary[name];
            if (idx !== undefined) {
                mesh.morphTargetInfluences[idx] = value;
            }
        }
    }

    _updateMorphs(dt, elapsed) {
        if (this.morphMeshes.length === 0) return;

        // Smooth jaw & mouth articulation
        const smooth = Math.min(1, dt * 18);
        this.currentJaw += (this.targetJaw - this.currentJaw) * smooth;
        this.currentFunnel += (this.targetFunnel - this.currentFunnel) * smooth;

        this.speechPhase += dt * 14;
        const syllableMod = this.currentJaw > 0.03 ? (0.82 + 0.18 * Math.sin(this.speechPhase)) : 1;

        this._setMorph('jawOpen', this.currentJaw * syllableMod);
        this._setMorph('mouthFunnel', this.currentFunnel);
        this._setMorph('mouthPucker', this.currentFunnel * 0.45);
        this._setMorph('mouthStretchLeft', this.currentJaw * 0.18);
        this._setMorph('mouthStretchRight', this.currentJaw * 0.18);

        // Warm empathetic expression per state
        const smileTarget =
            this.currentState === 'listening' ? 0.24 :
            this.currentState === 'idle' ? 0.16 : 0.10;
        this._setMorph('mouthSmileLeft', smileTarget);
        this._setMorph('mouthSmileRight', smileTarget);
        this._setMorph('browInnerUp', this.currentState === 'thinking' ? 0.28 : 0.04);

        // Natural eye blinking
        if (elapsed >= this.nextBlinkAt && this.blinkProgress < 0) {
            this.blinkProgress = 0;
        }
        let blinkVal = 0;
        if (this.blinkProgress >= 0) {
            this.blinkProgress += dt * 7.5;
            if (this.blinkProgress <= 1) {
                blinkVal = Math.sin(this.blinkProgress * Math.PI);
            } else {
                this.blinkProgress = -1;
                this.nextBlinkAt = elapsed + 2.6 + Math.random() * 2.8;
            }
        }
        this._setMorph('eyeBlinkLeft', blinkVal);
        this._setMorph('eyeBlinkRight', blinkVal);
    }

    _animate() {
        if (this._disposed) return;
        this.rafId = requestAnimationFrame(() => this._animate());

        const dt = Math.min(this.clock.getDelta(), 0.05);
        const elapsed = this.clock.elapsedTime;

        if (this.mixer) {
            this.mixer.update(dt);
        }
        this._updateMorphs(dt, elapsed);

        if (this.renderer && this.scene && this.camera) {
            this.renderer.render(this.scene, this.camera);
        }
    }

    getDiagnostics() {
        return {
            loaded: Boolean(this.modelRoot),
            state: this.currentState,
            animations: Object.keys(this.clips),
            morphMeshCount: this.morphMeshes.length,
        };
    }

    dispose() {
        this._disposed = true;
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this._resizeObserver) this._resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}
