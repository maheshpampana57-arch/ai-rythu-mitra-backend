/**
 * AI Rythu Mitra — Human Body Language & 4-Phase Gesture Engine (Milestone 4)
 * Implements 10 gesture categories with:
 *   1. Preparation phase
 *   2. Main movement (stroke) phase
 *   3. Follow-through / hold phase
 *   4. Natural return to resting pose
 * Includes anti-repetition variation and joint-angle clamping to prevent body clipping.
 */

export const GESTURE_CATEGORIES = [
    'idle', 'greeting', 'listening', 'explaining', 'pointing',
    'reassuring', 'thinking', 'warning', 'encouragement', 'conclusion',
];

const REST_POSE = {
    spineZ: 0, shoulderL: 0, shoulderR: 0,
    armLX: 0, armLY: 0, armLZ: 0.03,
    armRX: 0, armRY: 0, armRZ: -0.03,
    foreLX: 0, foreRX: 0,
    handLX: 0, handLZ: 0, handRX: 0, handRZ: 0,
    fingerCurlL: 0.08, fingerCurlR: 0.08, indexPointR: 0.08,
};

const GESTURE_TARGETS = {
    idle:          { ...REST_POSE },
    greeting:      { spineZ: 0.01,  shoulderL: 0.02, shoulderR: 0.04, armLX: -0.10, armLY: 0.04,  armLZ: 0.06, armRX: -0.26, armRY: -0.06, armRZ: -0.08, foreLX: -0.14, foreRX: -0.38, handLX: 0.04,  handLZ: 0.08,  handRX: 0.06,  handRZ: -0.16, fingerCurlL: 0.04, fingerCurlR: 0.04, indexPointR: 0.04 },
    listening:     { spineZ: 0.01,  shoulderL: 0.0,  shoulderR: 0.0,  armLX: -0.03, armLY: 0.0,   armLZ: 0.03, armRX: -0.03, armRY: 0.0,   armRZ: -0.03, foreLX: -0.06, foreRX: -0.06, handLX: 0.0,   handLZ: 0.02,  handRX: 0.0,   handRZ: -0.02, fingerCurlL: 0.10, fingerCurlR: 0.10, indexPointR: 0.10 },
    explaining:    { spineZ: 0.015, shoulderL: 0.02, shoulderR: 0.03, armLX: -0.14, armLY: 0.06,  armLZ: 0.07, armRX: -0.20, armRY: -0.06, armRZ: -0.07, foreLX: -0.22, foreRX: -0.28, handLX: 0.04,  handLZ: 0.12,  handRX: 0.04,  handRZ: -0.12, fingerCurlL: 0.08, fingerCurlR: 0.08, indexPointR: 0.08 },
    pointing:      { spineZ: -0.01, shoulderL: 0.0,  shoulderR: 0.04, armLX: -0.04, armLY: 0.0,   armLZ: 0.03, armRX: -0.28, armRY: -0.04, armRZ: -0.06, foreLX: -0.06, foreRX: -0.34, handLX: 0.0,   handLZ: 0.02,  handRX: 0.02,  handRZ: -0.06, fingerCurlL: 0.10, fingerCurlR: 0.24, indexPointR: 0.02 },
    reassuring:    { spineZ: 0.01,  shoulderL: 0.02, shoulderR: 0.02, armLX: -0.18, armLY: 0.08,  armLZ: 0.08, armRX: -0.18, armRY: -0.08, armRZ: -0.08, foreLX: -0.24, foreRX: -0.24, handLX: 0.06,  handLZ: 0.16,  handRX: 0.06,  handRZ: -0.16, fingerCurlL: 0.03, fingerCurlR: 0.03, indexPointR: 0.03 },
    thinking:      { spineZ: 0.02,  shoulderL: 0.0,  shoulderR: 0.03, armLX: -0.04, armLY: 0.0,   armLZ: 0.03, armRX: -0.24, armRY: -0.08, armRZ: -0.06, foreLX: -0.06, foreRX: -0.40, handLX: 0.0,   handLZ: 0.02,  handRX: 0.06,  handRZ: -0.10, fingerCurlL: 0.10, fingerCurlR: 0.18, indexPointR: 0.14 },
    warning:       { spineZ: -0.01, shoulderL: 0.01, shoulderR: 0.03, armLX: -0.08, armLY: 0.03,  armLZ: 0.04, armRX: -0.24, armRY: -0.03, armRZ: -0.06, foreLX: -0.12, foreRX: -0.34, handLX: 0.02,  handLZ: 0.06,  handRX: 0.04,  handRZ: -0.14, fingerCurlL: 0.12, fingerCurlR: 0.14, indexPointR: 0.04 },
    encouragement: { spineZ: 0.015, shoulderL: 0.03, shoulderR: 0.03, armLX: -0.18, armLY: 0.07,  armLZ: 0.09, armRX: -0.22, armRY: -0.07, armRZ: -0.09, foreLX: -0.24, foreRX: -0.30, handLX: 0.06,  handLZ: 0.16,  handRX: 0.06,  handRZ: -0.16, fingerCurlL: 0.04, fingerCurlR: 0.04, indexPointR: 0.04 },
    conclusion:    { spineZ: 0.0,   shoulderL: 0.02, shoulderR: 0.02, armLX: -0.12, armLY: 0.04,  armLZ: 0.06, armRX: -0.14, armRY: -0.04, armRZ: -0.06, foreLX: -0.18, foreRX: -0.22, handLX: 0.04,  handLZ: 0.10,  handRX: 0.04,  handRZ: -0.10, fingerCurlL: 0.06, fingerCurlR: 0.06, indexPointR: 0.06 },
};

function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class BodyLanguageEngine {
    constructor() {
        this.category = 'idle';
        this.intensity = 0.6;
        this.phase = 'idle'; // preparation | stroke | hold | return | idle
        this.phaseTimer = 0;
        this.variant = 0; // Anti-repetition: 0 = two-hand, 1 = right-dominant, 2 = left-dominant
        this.lastCategory = 'idle';
        this.currentPose = { ...REST_POSE };
    }

    trigger(category, intensity = 0.75) {
        const valid = GESTURE_TARGETS[category] ? category : 'explaining';
        if (valid === this.lastCategory && valid !== 'idle' && valid !== 'listening') {
            this.variant = (this.variant + 1) % 3;
        } else {
            this.variant = 0;
        }
        this.lastCategory = valid;
        this.category = valid;
        this.intensity = Math.max(0.2, Math.min(1.0, intensity));

        if (valid === 'idle') {
            this.phase = 'return';
        } else {
            this.phase = 'preparation';
        }
        this.phaseTimer = 0;
    }

    update(dt, elapsed, speechEnergy = 0) {
        this.phaseTimer += dt;

        // 4-phase gesture lifecycle
        let phaseWeight = 0;
        if (this.phase === 'preparation') {
            const p = Math.min(1, this.phaseTimer / 0.28);
            phaseWeight = easeInOutCubic(p) * 0.45;
            if (p >= 1) {
                this.phase = 'stroke';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'stroke') {
            const p = Math.min(1, this.phaseTimer / 0.42);
            phaseWeight = 0.45 + easeInOutCubic(p) * 0.55;
            if (p >= 1) {
                this.phase = 'hold';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'hold') {
            phaseWeight = 1.0;
            const holdLimit = this.category === 'listening' ? 3.0 : 1.55;
            if (this.phaseTimer >= holdLimit) {
                this.phase = 'return';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'return') {
            const p = Math.min(1, this.phaseTimer / 0.65);
            phaseWeight = 1.0 - easeInOutCubic(p);
            if (p >= 1) {
                this.phase = 'idle';
                phaseWeight = 0;
            }
        }

        const baseTarget = GESTURE_TARGETS[this.category] || REST_POSE;
        const scale = phaseWeight * this.intensity;
        const talkPulse = speechEnergy > 0.04 ? Math.sin(elapsed * 4.0) * 0.03 * speechEnergy : 0;

        // Anti-repetition hand dominance scaling
        const leftScale = this.variant === 1 ? 0.45 : 1.0;
        const rightScale = this.variant === 2 ? 0.45 : 1.0;

        const blend = Math.min(1, dt * 8.5);
        for (const key of Object.keys(REST_POSE)) {
            let sideScale = 1.0;
            if (key.includes('L')) sideScale = leftScale;
            else if (key.includes('R')) sideScale = rightScale;

            let targetVal = REST_POSE[key] + (baseTarget[key] - REST_POSE[key]) * scale * sideScale;
            if (key === 'foreLX' || key === 'foreRX') {
                targetVal += talkPulse * (key === 'foreLX' ? 1 : -1);
            }
            // Clamp to safe anatomical bounds so arms never clip torso
            if (key === 'armLZ') targetVal = Math.max(0.02, targetVal);
            if (key === 'armRZ') targetVal = Math.min(-0.02, targetVal);

            this.currentPose[key] += (targetVal - this.currentPose[key]) * blend;
        }

        return this.currentPose;
    }
}
