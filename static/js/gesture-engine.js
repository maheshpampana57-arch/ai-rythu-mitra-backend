/**
 * AI Rythu Mitra — Body-Only Language Engine (Milestone 13.7.1)
 * Hand, arm, forearm, wrist, and finger gestures are COMPLETELY DISABLED.
 * Only subtle, restrained head, neck, shoulder, and upper-body movements
 * are emitted so the avatar remains natural without any mesh deformation.
 */

export const GESTURE_CATEGORIES = [
    'idle', 'greeting', 'listening', 'explaining',
    'reassuring', 'thinking', 'warning', 'encouragement', 'conclusion',
];

const REST_POSE = {
    spinePitch: 0,
    spineYaw: 0,
    spineZ: 0,
    shoulderL: 0,
    shoulderR: 0,
};

const BODY_TARGETS = {
    idle:          { spinePitch: 0.0,   spineYaw: 0.0,   spineZ: 0.0,   shoulderL: 0.0,   shoulderR: 0.0 },
    greeting:      { spinePitch: 0.015, spineYaw: 0.0,   spineZ: 0.008, shoulderL: 0.008, shoulderR: 0.008 },
    listening:     { spinePitch: 0.012, spineYaw: 0.0,   spineZ: 0.006, shoulderL: 0.0,   shoulderR: 0.0 },
    explaining:    { spinePitch: 0.018, spineYaw: 0.012, spineZ: 0.010, shoulderL: 0.010, shoulderR: 0.010 },
    reassuring:    { spinePitch: 0.016, spineYaw: 0.0,   spineZ: 0.008, shoulderL: 0.006, shoulderR: 0.006 },
    thinking:      { spinePitch: 0.014, spineYaw: -0.015, spineZ: 0.012, shoulderL: 0.005, shoulderR: 0.005 },
    warning:       { spinePitch: 0.010, spineYaw: 0.0,   spineZ: -0.006, shoulderL: 0.008, shoulderR: 0.008 },
    encouragement: { spinePitch: 0.018, spineYaw: 0.008, spineZ: 0.008, shoulderL: 0.010, shoulderR: 0.010 },
    conclusion:    { spinePitch: 0.012, spineYaw: 0.0,   spineZ: 0.0,   shoulderL: 0.004, shoulderR: 0.004 },
};

function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class BodyLanguageEngine {
    constructor() {
        this.category = 'idle';
        this.intensity = 0.6;
        this.phase = 'idle';
        this.phaseTimer = 0;
        this.currentPose = { ...REST_POSE };
    }

    trigger(category, intensity = 0.65) {
        const valid = BODY_TARGETS[category] ? category : 'explaining';
        this.category = valid;
        this.intensity = Math.max(0.2, Math.min(0.85, intensity));
        this.phase = valid === 'idle' ? 'return' : 'preparation';
        this.phaseTimer = 0;
    }

    update(dt, elapsed, speechEnergy = 0) {
        this.phaseTimer += dt;

        let phaseWeight = 0;
        if (this.phase === 'preparation') {
            const p = Math.min(1, this.phaseTimer / 0.35);
            phaseWeight = easeInOutCubic(p) * 0.45;
            if (p >= 1) {
                this.phase = 'stroke';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'stroke') {
            const p = Math.min(1, this.phaseTimer / 0.45);
            phaseWeight = 0.45 + easeInOutCubic(p) * 0.55;
            if (p >= 1) {
                this.phase = 'hold';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'hold') {
            phaseWeight = 1.0;
            const holdLimit = this.category === 'listening' ? 3.5 : 1.8;
            if (this.phaseTimer >= holdLimit) {
                this.phase = 'return';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'return') {
            const p = Math.min(1, this.phaseTimer / 0.70);
            phaseWeight = 1.0 - easeInOutCubic(p);
            if (p >= 1) {
                this.phase = 'idle';
                phaseWeight = 0;
            }
        }

        const baseTarget = BODY_TARGETS[this.category] || REST_POSE;
        const scale = phaseWeight * this.intensity;
        const talkMicro = speechEnergy > 0.04 ? Math.sin(elapsed * 3.2) * 0.008 * speechEnergy : 0;

        const blend = Math.min(1, dt * 6.5);
        for (const key of Object.keys(REST_POSE)) {
            let target = (baseTarget[key] || 0) * scale;
            if (key === 'spinePitch') target += talkMicro;
            this.currentPose[key] += (target - this.currentPose[key]) * blend;
        }
        return this.currentPose;
    }
}
