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
        this.history = [];
    }

    setFarmerContext(text) {
        const clean = (text || '').trim();
        this.lastFarmerText = clean;
        if (clean) {
            this._pushHistory('farmer', clean, null);
        }
    }

    _pushHistory(role, text, emotion) {
        this.history.push({ role, text, emotion });
        if (this.history.length > 6) {
            this.history.shift();
        }
    }

    /**
     * Separate 3 concepts:
     *  1. farmerEmotion — inferred emotional state of the farmer
     *  2. intention — assistant's conversational intention
     *  3. primaryEmotion — assistant's displayed facial emotion (validated against EMOTIONS)
     *
     * Supports optional `context.geminiEmotion` (validated against EMOTIONS) and
     * falls back to `neutral` when uncertain.
     */
    analyze(inputText, context = {}) {
        const text = (inputText || '').trim();
        const farmer = (context.farmerText || this.lastFarmerText || '').trim();
        const state = context.assistantState || 'speaking';

        if (state === 'listening' || state === 'interrupted') {
            return this._buildState('listening', 0.75, 'neutral', 'active_listening', 'listening', 0.55, 0.45, 'speaking_or_listening');
        }
        if (state === 'thinking') {
            return this._buildState('thinking', 0.78, 'concentration', 'processing_query', 'thinking', 0.65, 0.50, 'waiting');
        }
        if (state === 'idle' && !text) {
            return this._buildState('neutral', 0.5, null, 'waiting', 'idle', 0.3, 0.55, 'neutral');
        }

        // Optional structured emotion label from Gemini, strictly validated against EMOTIONS
        if (context.geminiEmotion) {
            const label = String(context.geminiEmotion).trim().toLowerCase();
            if (EMOTIONS.includes(label)) {
                return this._buildState(label, 0.85, null, 'gemini_structured_emotion', POSTURE_MAP[label] || 'idle', 0.72, 0.45, 'gemini_guided');
            }
        }

        const t = text.toLowerCase();
        const f = farmer.toLowerCase();
        // Combine farmer context + current input so both farmer utterances and assistant replies classify accurately
        const combined = (f ? f + ' ' + t : t).trim();

        // 1. Farmer thanks -> Gratitude & gentle Happiness
        if (/(ఉపయోగపడింది|ధన్యవాదాలు|థాంక్స్|సహాయం వల్ల|thank|helpful)/.test(combined)) {
            const st = this._buildState('gratitude', 0.86, 'happiness', 'thank_farmer', 'inclination', 0.72, 0.48, 'grateful');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 2. Farmer didn't understand / doesn't know -> Patience & Reassurance
        if (/(అర్థం కాలేదు|మళ్లీ చెప్పండి|వివరంగా చెప్పండి|తెలియదు|అర్థంకాక|didn't understand|don't know|repeat)/.test(combined)) {
            const st = this._buildState('reassurance', 0.84, 'compassion', 'patient_reassurance', 'reassuring', 0.70, 0.50, 'confused_or_uncertain');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 3. Farmer expresses fear / anxiety -> Empathy & Reassurance
        if (/(భయంగా|భయం|కంగారు|ఆందోళన|afraid|scared|worried)/.test(combined)) {
            const st = this._buildState('empathy', 0.88, 'reassurance', 'comfort_and_reassure', 'reassuring', 0.75, 0.52, 'fearful');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 4. Farmer asks if problem will recur -> Concern & Reassurance
        if (/(మళ్లీ వస్తుందా|తిరిగి వస్తుందా|ప్రమాదం ఉందా|will it come back|recur)/.test(combined)) {
            const st = this._buildState('concern', 0.82, 'reassurance', 'reassure_and_prevent', 'lean_forward', 0.68, 0.48, 'anxious_question');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 5. Farmer reports severe crop damage / rain damage -> Empathy & Concern
        if (/(పాడైపో|దెబ్బతిం|మొత్తం దెబ్బ|నష్టం|చనిపోయ|ఎండిపోయ|వర్షం వల్ల|total.*loss|destroyed|ruined|died|damaged)/.test(combined)) {
            const st = this._buildState('empathy', 0.88, 'concern', 'empathy_and_help', 'reassuring', 0.75, 0.55, 'distress');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 6. Farmer reports leaf spots / yellowing / pests -> Concern & Curiosity
        if (/(పసుపు|మచ్చలు|పురుగు|తెగులు|ఆకుల మీద|రంద్రాలు|yellow|spots|pest|blight)/.test(combined)) {
            const st = this._buildState('concern', 0.82, 'curiosity', 'investigate_symptom', 'lean_forward', 0.68, 0.48, 'worried_symptom');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 7. Asking which medicine/spray/fertilizer to apply -> Concentration & Focused Help
        if (/(ఏ మందు|ఏ ఎరువు|ఏమి వేయాలి|ఎంత మోతాదు|which medicine|which spray|dosage)/.test(combined)) {
            const st = this._buildState('concentration', 0.82, 'confidence', 'focused_treatment_guidance', 'thinking', 0.65, 0.48, 'seeking_treatment');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 8. Good harvest / yield -> Joy & Pride
        if (/(మంచి దిగుబడి|అధిక దిగుబడి|లాభం వచ్చింది|good yield|harvest)/.test(combined)) {
            const st = this._buildState('joy', 0.88, 'pride', 'celebrate_harvest', 'straighten', 0.78, 0.45, 'joyful');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 9. Positive crop news -> Happiness & Encouragement
        if (/(బాగా పెరుగుతోంది|ఆరోగ్యంగా|శుభవార్త|సంతోషం|అద్భుతం|బాగుంది|healthy|growing well|great)/.test(combined)) {
            const st = this._buildState('happiness', 0.85, 'encouragement', 'celebrate_crop', 'straighten', 0.75, 0.45, 'positive');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 10. Greeting -> Happiness / Welcoming
        if (/(నమస్కారం|నమస్తే|స్వాగతం|ఎలా ఉన్నారు|నా పేరు|welcome|namaste)/.test(combined)) {
            const st = this._buildState('happiness', 0.80, 'encouragement', 'greet_farmer', 'straighten', 0.72, 0.45, 'greeting');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 11. Warning / Safety
        if (/(జాగ్రత్త|హెచ్చరిక|మాస్క్|ప్రమాదకరం|warning|danger|careful)/.test(t)) {
            const st = this._buildState('seriousness', 0.84, 'concern', 'safety_warning', 'straighten', 0.75, 0.45, 'neutral');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 12. Actionable next-step question ("ఇప్పుడు నేను ఏం చేయాలి?") -> Curiosity
        if (/(ఏం చేయాలి|ఎప్పుడు|ఎన్ని రోజులు|ఏ పంట|ఎక్కడ|చెప్పగలరా|what should i do)/.test(combined)) {
            const st = this._buildState('curiosity', 0.78, 'interest', 'ask_or_guide_next_step', 'lean_forward', 0.65, 0.45, 'seeking_guidance');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 13. Verified Assistant Treatment / Advisory Explanation -> Confidence & Reassurance
        if (/(సేంద్రియ|పిచికారీ|నివారణ|చికిత్స|నిర్ధారణ|సిఫార్సు|treatment|organic|spray|prevention)/.test(t)) {
            const st = this._buildState('confidence', 0.84, 'reassurance', 'explain_treatment', 'straighten', 0.75, 0.45, 'attentive');
            this._pushHistory('assistant', text, st.primaryEmotion);
            return st;
        }

        // 14. Conversation history disambiguation: preserve gentle empathy/concern on brief follow-ups
        const prev = this.history.length ? this.history[this.history.length - 1] : null;
        if (prev && (prev.emotion === 'empathy' || prev.emotion === 'concern') && text.length < 40) {
            return this._buildState('concern', 0.72, 'empathy', 'follow_up_care', 'lean_forward', 0.60, 0.48, 'concerned');
        }

        // Safe neutral fallback when classification is uncertain
        return this._buildState('neutral', 0.60, null, 'neutral_response', 'idle', 0.45, 0.48, 'neutral');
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
            0.48,
            'neutral'
        );
    }

    _buildState(primary, intensity, secondary, intention, gestureCategory, gestureIntensity, transitionDuration, farmerEmotion = 'neutral') {
        return {
            farmerEmotion,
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
