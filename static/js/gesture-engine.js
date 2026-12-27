/**
 * AI Rythu Mitra — Body-Only Language Engine (Milestone 13.7.2)
 * ABSOLUTE RESTRICTION: ZERO hand, finger, wrist, elbow, or arm animations.
 * Implements subtle, restrained head, neck, shoulder, and upper-body posture
 * transitions with randomized idle variation and smooth deceleration.
 */

export const BODY_POSTURE_CATEGORIES = [
    'idle',
    'listening',
    'thinking',
    'straighten',
    'lean_forward',
    'reassuring',
    'shoulder_release',
    'inclination',
    'lowered',
    'reaction',
];

const REST_POSE = {
    spinePitch: 0,
    spineYaw: 0,
    spineZ: 0,
    shoulderL: 0,
    shoulderR: 0,
};

const POSTURE_TARGETS = {
    idle:             { spinePitch: 0.0,   spineYaw: 0.0,    spineZ: 0.0,    shoulderL: 0.0,    shoulderR: 0.0 },
    listening:        { spinePitch: 0.014, spineYaw: 0.0,    spineZ: 0.006,  shoulderL: 0.0,    shoulderR: 0.0 },
    thinking:         { spinePitch: 0.012, spineYaw: -0.016, spineZ: 0.014,  shoulderL: 0.004,  shoulderR: 0.004 },
    straighten:       { spinePitch: -0.014, spineYaw: 0.008, spineZ: 0.0,    shoulderL: 0.010,  shoulderR: 0.010 },
    lean_forward:     { spinePitch: 0.024, spineYaw: 0.006,  spineZ: 0.008,  shoulderL: 0.006,  shoulderR: 0.006 },
    reassuring:       { spinePitch: 0.018, spineYaw: 0.0,    spineZ: 0.010,  shoulderL: -0.006, shoulderR: -0.006 },
    shoulder_release: { spinePitch: 0.0,   spineYaw: 0.0,    spineZ: 0.0,    shoulderL: -0.010, shoulderR: -0.010 },
    inclination:      { spinePitch: 0.020, spineYaw: 0.0,    spineZ: 0.010,  shoulderL: 0.004,  shoulderR: 0.004 },
    lowered:          { spinePitch: 0.016, spineYaw: 0.0,    spineZ: 0.005,  shoulderL: -0.012, shoulderR: -0.012 },
    reaction:         { spinePitch: -0.016, spineYaw: 0.0,   spineZ: 0.0,    shoulderL: 0.012,  shoulderR: 0.012 },
};

function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class BodyLanguageEngine {
    constructor() {
        this.category = 'idle';
        this.intensity = 0.65;
        this.phase = 'idle';
        this.phaseTimer = 0;
        this.currentPose = { ...REST_POSE };
        this._weightShiftTarget = 0;
        this._nextWeightShiftAt = 4.0;
    }

    trigger(category, intensity = 0.70) {
        const valid = POSTURE_TARGETS[category] ? category : 'straighten';
        this.category = valid;
        this.intensity = Math.max(0.2, Math.min(0.85, intensity));
        this.phase = valid === 'idle' ? 'return' : 'preparation';
        this.phaseTimer = 0;
    }

    update(dt, elapsed, speechEnergy = 0) {
        this.phaseTimer += dt;

        let phaseWeight = 0;
        if (this.phase === 'preparation') {
            const p = Math.min(1, this.phaseTimer / 0.38);
            phaseWeight = easeInOutCubic(p) * 0.45;
            if (p >= 1) {
                this.phase = 'stroke';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'stroke') {
            const p = Math.min(1, this.phaseTimer / 0.48);
            phaseWeight = 0.45 + easeInOutCubic(p) * 0.55;
            if (p >= 1) {
                this.phase = 'hold';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'hold') {
            phaseWeight = 1.0;
            const holdLimit = this.category === 'listening' ? 4.0 : 2.2;
            if (this.phaseTimer >= holdLimit) {
                this.phase = 'return';
                this.phaseTimer = 0;
            }
        } else if (this.phase === 'return') {
            const p = Math.min(1, this.phaseTimer / 0.75);
            phaseWeight = 1.0 - easeInOutCubic(p);
            if (p >= 1) {
                this.phase = 'idle';
                phaseWeight = 0;
            }
        }

        // Subtle randomized weight shift every 4.5-8 seconds
        if (elapsed >= this._nextWeightShiftAt) {
            this._weightShiftTarget = (Math.random() - 0.5) * 0.014;
            this._nextWeightShiftAt = elapsed + 4.5 + Math.random() * 3.5;
        }

        const baseTarget = POSTURE_TARGETS[this.category] || REST_POSE;
        const scale = phaseWeight * this.intensity;
        const talkMicro = speechEnergy > 0.04 ? Math.sin(elapsed * 3.2) * 0.007 * speechEnergy : 0;

        const blend = Math.min(1, dt * 5.8);
        for (const key of Object.keys(REST_POSE)) {
            let target = (baseTarget[key] || 0) * scale;
            if (key === 'spinePitch') target += talkMicro;
            if (key === 'spineZ') target += this._weightShiftTarget;
            this.currentPose[key] += (target - this.currentPose[key]) * blend;
        }
        return this.currentPose;
    }
}
