/**
 * AI Rythu Mitra — Expanded 24-State Context-Aware Emotion Engine (Milestone 13.7.2)
 * Zero hand gestures: maps conversational meaning to 52 ARKit facial blendshapes,
 * eye gaze/blink rates, head posture, and body-only posture categories.
 */

export const EMOTIONS = [
    // Positive (7)
    'happiness', 'excitement', 'joy', 'relief', 'gratitude', 'pride', 'encouragement',
    // Understanding (6)
    'curiosity', 'interest', 'empathy', 'concern', 'compassion', 'listening',
    // Thinking (5)
    'thinking', 'confusion', 'uncertainty', 'concentration', 'realization',
    // Communication (6)
    'confidence', 'reassurance', 'seriousness', 'surprise', 'disappointment', 'sadness',
    // Base neutral
    'neutral',
];

const FACIAL_PROFILES = {
    neutral:        { mouthSmileLeft: 0.04, mouthSmileRight: 0.04, cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.02, browOuterUpLeft: 0.02, browOuterUpRight: 0.02, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    happiness:      { mouthSmileLeft: 0.22, mouthSmileRight: 0.22, cheekSquintLeft: 0.09, cheekSquintRight: 0.09, browInnerUp: 0.04, browOuterUpLeft: 0.09, browOuterUpRight: 0.09, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.06, eyeSquintRight: 0.06, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    excitement:     { mouthSmileLeft: 0.26, mouthSmileRight: 0.26, cheekSquintLeft: 0.11, cheekSquintRight: 0.11, browInnerUp: 0.08, browOuterUpLeft: 0.14, browOuterUpRight: 0.14, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.08, eyeWideRight: 0.08, eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    joy:            { mouthSmileLeft: 0.28, mouthSmileRight: 0.28, cheekSquintLeft: 0.12, cheekSquintRight: 0.12, browInnerUp: 0.06, browOuterUpLeft: 0.10, browOuterUpRight: 0.10, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.02, eyeWideRight: 0.02, eyeSquintLeft: 0.08, eyeSquintRight: 0.08, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    relief:         { mouthSmileLeft: 0.15, mouthSmileRight: 0.15, cheekSquintLeft: 0.05, cheekSquintRight: 0.05, browInnerUp: 0.05, browOuterUpLeft: 0.04, browOuterUpRight: 0.04, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.05, eyeSquintRight: 0.05, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    gratitude:      { mouthSmileLeft: 0.20, mouthSmileRight: 0.20, cheekSquintLeft: 0.08, cheekSquintRight: 0.08, browInnerUp: 0.06, browOuterUpLeft: 0.06, browOuterUpRight: 0.06, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.07, eyeSquintRight: 0.07, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    pride:          { mouthSmileLeft: 0.18, mouthSmileRight: 0.18, cheekSquintLeft: 0.07, cheekSquintRight: 0.07, browInnerUp: 0.02, browOuterUpLeft: 0.08, browOuterUpRight: 0.08, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    encouragement:  { mouthSmileLeft: 0.18, mouthSmileRight: 0.18, cheekSquintLeft: 0.06, cheekSquintRight: 0.06, browInnerUp: 0.04, browOuterUpLeft: 0.09, browOuterUpRight: 0.09, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.02, eyeWideRight: 0.02, eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    curiosity:      { mouthSmileLeft: 0.06, mouthSmileRight: 0.06, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browInnerUp: 0.08, browOuterUpLeft: 0.11, browOuterUpRight: 0.08, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.06, eyeWideRight: 0.06, eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    interest:       { mouthSmileLeft: 0.08, mouthSmileRight: 0.08, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browInnerUp: 0.06, browOuterUpLeft: 0.08, browOuterUpRight: 0.08, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.05, eyeWideRight: 0.05, eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    empathy:        { mouthSmileLeft: 0.06, mouthSmileRight: 0.06, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browInnerUp: 0.14, browOuterUpLeft: 0.03, browOuterUpRight: 0.03, browDownLeft: 0.02, browDownRight: 0.02, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.02, mouthFrownRight: 0.02 },
    concern:        { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.15, browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browDownLeft: 0.06, browDownRight: 0.06, eyeWideLeft: 0.02, eyeWideRight: 0.02, eyeSquintLeft: 0.03, eyeSquintRight: 0.03, mouthFrownLeft: 0.04, mouthFrownRight: 0.04 },
    compassion:     { mouthSmileLeft: 0.05, mouthSmileRight: 0.05, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browInnerUp: 0.16, browOuterUpLeft: 0.02, browOuterUpRight: 0.02, browDownLeft: 0.03, browDownRight: 0.03, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.05, eyeSquintRight: 0.05, mouthFrownLeft: 0.02, mouthFrownRight: 0.02 },
    listening:      { mouthSmileLeft: 0.07, mouthSmileRight: 0.07, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browInnerUp: 0.05, browOuterUpLeft: 0.05, browOuterUpRight: 0.05, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.02, eyeWideRight: 0.02, eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    thinking:       { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.10, browOuterUpLeft: 0.0,  browOuterUpRight: 0.05, browDownLeft: 0.04, browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.05, eyeSquintRight: 0.02, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    confusion:      { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.14, browOuterUpLeft: 0.10, browOuterUpRight: 0.0,  browDownLeft: 0.0,  browDownRight: 0.07, eyeWideLeft: 0.03, eyeWideRight: 0.0,  eyeSquintLeft: 0.0,  eyeSquintRight: 0.04, mouthFrownLeft: 0.03, mouthFrownRight: 0.03 },
    uncertainty:    { mouthSmileLeft: 0.02, mouthSmileRight: 0.02, cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.12, browOuterUpLeft: 0.04, browOuterUpRight: 0.04, browDownLeft: 0.03, browDownRight: 0.03, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.03, eyeSquintRight: 0.03, mouthFrownLeft: 0.02, mouthFrownRight: 0.02 },
    concentration:  { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.03, browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browDownLeft: 0.07, browDownRight: 0.07, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.06, eyeSquintRight: 0.06, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    realization:    { mouthSmileLeft: 0.10, mouthSmileRight: 0.10, cheekSquintLeft: 0.03, cheekSquintRight: 0.03, browInnerUp: 0.10, browOuterUpLeft: 0.12, browOuterUpRight: 0.12, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.07, eyeWideRight: 0.07, eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    confidence:     { mouthSmileLeft: 0.12, mouthSmileRight: 0.12, cheekSquintLeft: 0.04, cheekSquintRight: 0.04, browInnerUp: 0.02, browOuterUpLeft: 0.07, browOuterUpRight: 0.07, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.03, eyeSquintRight: 0.03, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    reassurance:    { mouthSmileLeft: 0.14, mouthSmileRight: 0.14, cheekSquintLeft: 0.04, cheekSquintRight: 0.04, browInnerUp: 0.08, browOuterUpLeft: 0.06, browOuterUpRight: 0.06, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    seriousness:    { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.03, browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browDownLeft: 0.08, browDownRight: 0.08, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.05, eyeSquintRight: 0.05, mouthFrownLeft: 0.02, mouthFrownRight: 0.02 },
    surprise:       { mouthSmileLeft: 0.04, mouthSmileRight: 0.04, cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.16, browOuterUpLeft: 0.16, browOuterUpRight: 0.16, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.14, eyeWideRight: 0.14, eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    disappointment: { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.12, browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browDownLeft: 0.05, browDownRight: 0.05, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.07, mouthFrownRight: 0.07 },
    sadness:        { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.18, browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browDownLeft: 0.06, browDownRight: 0.06, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.08, mouthFrownRight: 0.08 },
};

const EYE_BEHAVIOURS = {
    neutral:        { gazeMode: 'contact',   blinkRate: 1.0 },
    happiness:      { gazeMode: 'contact',   blinkRate: 1.0 },
    excitement:     { gazeMode: 'contact',   blinkRate: 1.15 },
    joy:            { gazeMode: 'contact',   blinkRate: 1.05 },
    relief:         { gazeMode: 'contact',   blinkRate: 0.9 },
    gratitude:      { gazeMode: 'contact',   blinkRate: 0.95 },
    pride:          { gazeMode: 'contact',   blinkRate: 0.9 },
    encouragement:  { gazeMode: 'contact',   blinkRate: 1.0 },
    curiosity:      { gazeMode: 'contact',   blinkRate: 1.05 },
    interest:       { gazeMode: 'contact',   blinkRate: 1.0 },
    empathy:        { gazeMode: 'contact',   blinkRate: 0.9 },
    concern:        { gazeMode: 'contact',   blinkRate: 0.95 },
    compassion:     { gazeMode: 'contact',   blinkRate: 0.9 },
    listening:      { gazeMode: 'contact',   blinkRate: 1.0 },
    thinking:       { gazeMode: 'think_up',  blinkRate: 0.75 },
    confusion:      { gazeMode: 'think_up',  blinkRate: 0.85 },
    uncertainty:    { gazeMode: 'think_up',  blinkRate: 0.85 },
    concentration:  { gazeMode: 'contact',   blinkRate: 0.7 },
    realization:    { gazeMode: 'contact',   blinkRate: 1.1 },
    confidence:     { gazeMode: 'contact',   blinkRate: 0.9 },
    reassurance:    { gazeMode: 'contact',   blinkRate: 0.95 },
    seriousness:    { gazeMode: 'contact',   blinkRate: 0.85 },
    surprise:       { gazeMode: 'contact',   blinkRate: 0.6 },
    disappointment: { gazeMode: 'soft_down', blinkRate: 0.85 },
    sadness:        { gazeMode: 'soft_down', blinkRate: 0.85 },
};

const HEAD_BEHAVIOURS = {
    neutral:        { pitch: 0.0,   tilt: 0.0,   nodFreq: 0.0 },
    happiness:      { pitch: 0.015, tilt: 0.015, nodFreq: 1.2 },
    excitement:     { pitch: 0.025, tilt: 0.02,  nodFreq: 1.5 },
    joy:            { pitch: 0.02,  tilt: 0.02,  nodFreq: 1.3 },
    relief:         { pitch: 0.0,   tilt: 0.015, nodFreq: 0.7 },
    gratitude:      { pitch: -0.01, tilt: 0.03,  nodFreq: 0.9 },
    pride:          { pitch: 0.02,  tilt: 0.0,   nodFreq: 0.8 },
    encouragement:  { pitch: 0.015, tilt: 0.02,  nodFreq: 1.1 },
    curiosity:      { pitch: 0.015, tilt: 0.055, nodFreq: 0.4 },
    interest:       { pitch: 0.015, tilt: 0.04,  nodFreq: 0.5 },
    empathy:        { pitch: -0.015, tilt: 0.045, nodFreq: 0.7 },
    concern:        { pitch: -0.02, tilt: 0.035, nodFreq: 0.6 },
    compassion:     { pitch: -0.02, tilt: 0.05,  nodFreq: 0.7 },
    listening:      { pitch: 0.008, tilt: 0.025, nodFreq: 0.0 },
    thinking:       { pitch: -0.02, tilt: 0.065, nodFreq: 0.0 },
    confusion:      { pitch: 0.01,  tilt: -0.055, nodFreq: 0.0 },
    uncertainty:    { pitch: -0.01, tilt: 0.045, nodFreq: 0.0 },
    concentration:  { pitch: -0.015, tilt: 0.02, nodFreq: 0.0 },
    realization:    { pitch: 0.025, tilt: 0.0,   nodFreq: 0.8 },
    confidence:     { pitch: 0.01,  tilt: 0.0,   nodFreq: 0.9 },
    reassurance:    { pitch: 0.01,  tilt: 0.03,  nodFreq: 0.9 },
    seriousness:    { pitch: -0.015, tilt: 0.0,  nodFreq: 0.5 },
    surprise:       { pitch: 0.03,  tilt: 0.0,   nodFreq: 0.0 },
    disappointment: { pitch: -0.035, tilt: 0.02, nodFreq: 0.0 },
    sadness:        { pitch: -0.045, tilt: 0.025, nodFreq: 0.0 },
};

const POSTURE_MAP = {
    neutral: 'idle',
    happiness: 'straighten',
    excitement: 'lean_forward',
    joy: 'straighten',
    relief: 'shoulder_release',
    gratitude: 'inclination',
    pride: 'straighten',
    encouragement: 'straighten',
    curiosity: 'lean_forward',
    interest: 'lean_forward',
    empathy: 'reassuring',
    concern: 'lean_forward',
    compassion: 'reassuring',
    listening: 'listening',
    thinking: 'thinking',
    confusion: 'thinking',
    uncertainty: 'thinking',
    concentration: 'thinking',
    realization: 'straighten',
    confidence: 'straighten',
    reassurance: 'reassuring',
    seriousness: 'straighten',
    surprise: 'reaction',
    disappointment: 'lowered',
    sadness: 'lowered',
};

export class EmotionEngine {
    constructor() {
        this.lastFarmerText = '';
    }

    setFarmerContext(text) {
        this.lastFarmerText = (text || '').trim();
    }

    analyze(assistantText, context = {}) {
        const text = (assistantText || '').trim();
        const farmer = (context.farmerText || this.lastFarmerText || '').trim();
        const state = context.assistantState || 'speaking';

        if (state === 'listening' || state === 'interrupted') {
            return this._buildState('listening', 0.75, 'neutral', 'active_listening', 'listening', 0.55, 0.45);
        }
        if (state === 'thinking') {
            return this._buildState('thinking', 0.78, 'concentration', 'processing_query', 'thinking', 0.65, 0.50);
        }
        if (state === 'idle' && !text) {
            return this._buildState('neutral', 0.5, null, 'waiting', 'idle', 0.3, 0.55);
        }

        const t = text.toLowerCase();
        const f = farmer.toLowerCase();

        // 1. Farmer thanks -> Gratitude & gentle Happiness
        if (/(ఉపయోగపడింది|ధన్యవాదాలు|థాంక్స్|సహాయం వల్ల|thank|helpful)/.test(f + ' ' + t)) {
            return this._buildState('gratitude', 0.85, 'happiness', 'thank_farmer', 'inclination', 0.70, 0.50);
        }

        // 2. Farmer didn't understand -> Patience & Reassurance
        if (/(అర్థం కాలేదు|మళ్లీ చెప్పండి|వివరంగా చెప్పండి|didn't understand|repeat)/.test(f)) {
            return this._buildState('reassurance', 0.84, 'compassion', 'patient_repeat', 'reassuring', 0.70, 0.50);
        }

        // 3. Farmer reports severe crop damage -> Empathy & Concern
        if (/(పాడైపో|మొత్తం దెబ్బ|నష్టం|చనిపోయ|ఎండిపోయ|total.*loss|destroyed|ruined|died|damaged)/.test(f)) {
            return this._buildState('empathy', 0.88, 'concern', 'comfort_farmer', 'reassuring', 0.75, 0.55);
        }

        // 4. Farmer reports leaf spots / yellowing -> Curiosity & Attention
        if (/(పసుపు|మచ్చలు|పురుగు|తెగులు|yellow|spots|pest)/.test(f)) {
            return this._buildState('curiosity', 0.80, 'interest', 'investigate_symptom', 'lean_forward', 0.68, 0.45);
        }

        // 5. Positive crop news -> Happiness & Encouragement
        if (/(బాగా పెరుగుతోంది|ఆరోగ్యంగా|శుభవార్త|సంతోషం|అద్భుతం|బాగుంది|healthy|growing well|great)/.test(t + ' ' + f)) {
            return this._buildState('happiness', 0.85, 'encouragement', 'celebrate_crop', 'straighten', 0.75, 0.45);
        }

        // 6. Greeting -> Happiness / Welcoming
        if (/(నమస్కారం|నమస్తే|స్వాగతం|ఎలా ఉన్నారు|welcome|namaste)/.test(t + ' ' + f)) {
            return this._buildState('happiness', 0.80, 'encouragement', 'greet_farmer', 'straighten', 0.72, 0.45);
        }

        // 7. Warning / Safety
        if (/(జాగ్రత్త|హెచ్చరిక|మాస్క్|ప్రమాదకరం|warning|danger|careful)/.test(t)) {
            return this._buildState('seriousness', 0.84, 'concern', 'safety_warning', 'straighten', 0.75, 0.45);
        }

        // 8. Clarifying question -> Curiosity
        if (t.includes('?') || /(ఎప్పుడు|ఎన్ని రోజులు|ఏ పంట|ఎక్కడ|చెప్పగలరా|ఫోటో)/.test(t)) {
            return this._buildState('curiosity', 0.75, 'interest', 'ask_clarification', 'lean_forward', 0.65, 0.45);
        }

        // 9. Treatment / Verified Advice -> Confidence & Reassurance
        if (/(సేంద్రియ|పిచికారీ|మందు|నివారణ|చికిత్స|నిర్ధారణ|treatment|organic|spray|prevention)/.test(t)) {
            return this._buildState('confidence', 0.84, 'reassurance', 'explain_treatment', 'straighten', 0.75, 0.45);
        }

        return this._buildState('confidence', 0.68, 'neutral', 'inform_farmer', 'straighten', 0.60, 0.45);
    }

    buildPresetState(emotionName, intention = 'direct_override') {
        const primary = EMOTIONS.includes(emotionName) ? emotionName : 'neutral';
        return this._buildState(
            primary,
            0.85,
            null,
            intention,
            POSTURE_MAP[primary] || 'idle',
            0.72,
            0.48
        );
    }

    _buildState(primary, intensity, secondary, intention, gestureCategory, gestureIntensity, transitionDuration) {
        return {
            primaryEmotion: primary,
            intensity,
            secondaryEmotion: secondary,
            intention,
            facial: { ...(FACIAL_PROFILES[primary] || FACIAL_PROFILES.neutral) },
            eye: { ...(EYE_BEHAVIOURS[primary] || EYE_BEHAVIOURS.neutral) },
            head: { ...(HEAD_BEHAVIOURS[primary] || HEAD_BEHAVIOURS.neutral) },
            gestureCategory,
            gestureIntensity,
            transitionDuration,
        };
    }
}
