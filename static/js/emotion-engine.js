/**
 * AI Rythu Mitra — Conversation-Aware Emotion Engine (Milestone 4)
 * Analyses full conversational intention + farmer context across 14 emotions
 * and outputs a structured EmotionState independent of the 3D rig.
 */

export const EMOTIONS = [
    'neutral', 'happiness', 'excitement', 'sadness', 'empathy',
    'concern', 'reassurance', 'thinking', 'curiosity', 'confidence',
    'surprise', 'seriousness', 'encouragement', 'listening',
];

const FACIAL_PROFILES = {
    neutral:       { mouthSmileLeft: 0.04, mouthSmileRight: 0.04, cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.02, browOuterUpLeft: 0.02, browOuterUpRight: 0.02, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    happiness:     { mouthSmileLeft: 0.22, mouthSmileRight: 0.22, cheekSquintLeft: 0.09, cheekSquintRight: 0.09, browInnerUp: 0.04, browOuterUpLeft: 0.09, browOuterUpRight: 0.09, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.06, eyeSquintRight: 0.06, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    excitement:    { mouthSmileLeft: 0.26, mouthSmileRight: 0.26, cheekSquintLeft: 0.11, cheekSquintRight: 0.11, browInnerUp: 0.08, browOuterUpLeft: 0.14, browOuterUpRight: 0.14, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.08, eyeWideRight: 0.08, eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    sadness:       { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.18, browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browDownLeft: 0.06, browDownRight: 0.06, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.08, mouthFrownRight: 0.08 },
    empathy:       { mouthSmileLeft: 0.06, mouthSmileRight: 0.06, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browInnerUp: 0.14, browOuterUpLeft: 0.03, browOuterUpRight: 0.03, browDownLeft: 0.02, browDownRight: 0.02, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.02, mouthFrownRight: 0.02 },
    concern:       { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.15, browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browDownLeft: 0.06, browDownRight: 0.06, eyeWideLeft: 0.02, eyeWideRight: 0.02, eyeSquintLeft: 0.03, eyeSquintRight: 0.03, mouthFrownLeft: 0.04, mouthFrownRight: 0.04 },
    reassurance:   { mouthSmileLeft: 0.14, mouthSmileRight: 0.14, cheekSquintLeft: 0.04, cheekSquintRight: 0.04, browInnerUp: 0.08, browOuterUpLeft: 0.06, browOuterUpRight: 0.06, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    thinking:      { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.10, browOuterUpLeft: 0.0,  browOuterUpRight: 0.05, browDownLeft: 0.04, browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.05, eyeSquintRight: 0.02, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    curiosity:     { mouthSmileLeft: 0.06, mouthSmileRight: 0.06, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browInnerUp: 0.08, browOuterUpLeft: 0.11, browOuterUpRight: 0.08, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.06, eyeWideRight: 0.06, eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    confidence:    { mouthSmileLeft: 0.12, mouthSmileRight: 0.12, cheekSquintLeft: 0.04, cheekSquintRight: 0.04, browInnerUp: 0.02, browOuterUpLeft: 0.07, browOuterUpRight: 0.07, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.03, eyeSquintRight: 0.03, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    surprise:      { mouthSmileLeft: 0.04, mouthSmileRight: 0.04, cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.16, browOuterUpLeft: 0.16, browOuterUpRight: 0.16, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.14, eyeWideRight: 0.14, eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    seriousness:   { mouthSmileLeft: 0.0,  mouthSmileRight: 0.0,  cheekSquintLeft: 0.0,  cheekSquintRight: 0.0,  browInnerUp: 0.03, browOuterUpLeft: 0.0,  browOuterUpRight: 0.0,  browDownLeft: 0.08, browDownRight: 0.08, eyeWideLeft: 0.0,  eyeWideRight: 0.0,  eyeSquintLeft: 0.05, eyeSquintRight: 0.05, mouthFrownLeft: 0.02, mouthFrownRight: 0.02 },
    encouragement: { mouthSmileLeft: 0.18, mouthSmileRight: 0.18, cheekSquintLeft: 0.06, cheekSquintRight: 0.06, browInnerUp: 0.04, browOuterUpLeft: 0.09, browOuterUpRight: 0.09, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.02, eyeWideRight: 0.02, eyeSquintLeft: 0.04, eyeSquintRight: 0.04, mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
    listening:     { mouthSmileLeft: 0.07, mouthSmileRight: 0.07, cheekSquintLeft: 0.02, cheekSquintRight: 0.02, browInnerUp: 0.05, browOuterUpLeft: 0.05, browOuterUpRight: 0.05, browDownLeft: 0.0,  browDownRight: 0.0,  eyeWideLeft: 0.02, eyeWideRight: 0.02, eyeSquintLeft: 0.0,  eyeSquintRight: 0.0,  mouthFrownLeft: 0.0,  mouthFrownRight: 0.0 },
};

const EYE_BEHAVIOURS = {
    neutral:       { gazeMode: 'contact',   blinkRate: 1.0 },
    happiness:     { gazeMode: 'contact',   blinkRate: 1.0 },
    excitement:    { gazeMode: 'contact',   blinkRate: 1.15 },
    sadness:       { gazeMode: 'soft_down', blinkRate: 0.85 },
    empathy:       { gazeMode: 'contact',   blinkRate: 0.9 },
    concern:       { gazeMode: 'contact',   blinkRate: 0.95 },
    reassurance:   { gazeMode: 'contact',   blinkRate: 0.95 },
    thinking:      { gazeMode: 'think_up',  blinkRate: 0.75 },
    curiosity:     { gazeMode: 'contact',   blinkRate: 1.05 },
    confidence:    { gazeMode: 'contact',   blinkRate: 0.9 },
    surprise:      { gazeMode: 'contact',   blinkRate: 0.6 },
    seriousness:   { gazeMode: 'contact',   blinkRate: 0.85 },
    encouragement: { gazeMode: 'contact',   blinkRate: 1.0 },
    listening:     { gazeMode: 'contact',   blinkRate: 1.0 },
};

const HEAD_BEHAVIOURS = {
    neutral:       { pitch: 0.0,   tilt: 0.0,   nodFreq: 0.0 },
    happiness:     { pitch: 0.02,  tilt: 0.02,  nodFreq: 1.4 },
    excitement:    { pitch: 0.03,  tilt: 0.03,  nodFreq: 1.8 },
    sadness:       { pitch: -0.05, tilt: 0.03,  nodFreq: 0.0 },
    empathy:       { pitch: -0.02, tilt: 0.06,  nodFreq: 0.9 },
    concern:       { pitch: -0.02, tilt: 0.04,  nodFreq: 0.7 },
    reassurance:   { pitch: 0.01,  tilt: 0.04,  nodFreq: 1.1 },
    thinking:      { pitch: -0.03, tilt: 0.08,  nodFreq: 0.0 },
    curiosity:     { pitch: 0.02,  tilt: 0.06,  nodFreq: 0.5 },
    confidence:    { pitch: 0.01,  tilt: 0.0,   nodFreq: 1.0 },
    surprise:      { pitch: 0.04,  tilt: 0.0,   nodFreq: 0.0 },
    seriousness:   { pitch: -0.02, tilt: 0.0,   nodFreq: 0.6 },
    encouragement: { pitch: 0.02,  tilt: 0.03,  nodFreq: 1.3 },
    listening:     { pitch: 0.01,  tilt: 0.04,  nodFreq: 1.6 },
};

export class EmotionEngine {
    constructor() {
        this.lastFarmerText = '';
        this.history = [];
    }

    setFarmerContext(text) {
        this.lastFarmerText = (text || '').trim();
    }

    /**
     * Analyse complete conversational meaning & context and return a structured EmotionState.
     */
    analyze(assistantText, context = {}) {
        const text = (assistantText || '').trim();
        const farmer = (context.farmerText || this.lastFarmerText || '').trim();
        const state = context.assistantState || 'speaking';

        if (state === 'listening' || state === 'interrupted') {
            return this._buildState('listening', 0.75, 'neutral', 'active_listening', 'listening', 0.55, 0.35);
        }
        if (state === 'thinking') {
            return this._buildState('thinking', 0.78, 'curiosity', 'processing_query', 'thinking', 0.65, 0.45);
        }
        if (state === 'idle' && !text) {
            return this._buildState('neutral', 0.5, null, 'waiting', 'idle', 0.3, 0.5);
        }

        const t = text.toLowerCase();
        const f = farmer.toLowerCase();

        // Scenario A: Severe crop loss / farmer distress -> Empathy + Sadness (not exaggerated happiness)
        const severeLossFarmer = /(మొత్తం దెబ్బ|నష్టం|చనిపోయ|ఎండిపోయ|total.*loss|destroyed|ruined|died|dried)/.test(f);
        const empathyPhrase = /(కంగారు పడకండి|భయపడకండి|బాధపడకండి|అర్థం చేసుకోగల|తోడుగా|వినడానికి బాధ|sorry|don't worry)/.test(t);
        if (severeLossFarmer && empathyPhrase) {
            return this._buildState('empathy', 0.88, 'sadness', 'comfort_distressed_farmer', 'reassuring', 0.75, 0.55);
        }
        if (severeLossFarmer) {
            return this._buildState('concern', 0.85, 'empathy', 'acknowledge_crop_loss', 'reassuring', 0.70, 0.50);
        }

        // Scenario B: Positive recovery / harvest success -> Happiness / Encouragement
        const positiveOutcome = /(బాగా వచ్చింది|ఆరోగ్యంగా|శుభవార్త|సంతోషం|అద్భుతం|మంచి ఫలితం|బాగుంది|recovered|healthy|great news|happy)/.test(t + ' ' + f);
        if (positiveOutcome) {
            const isExcited = /(అద్భుతం|శుభవార్త|చాలా బాగా|wonderful|excellent)/.test(t);
            return this._buildState(
                isExcited ? 'excitement' : 'happiness',
                isExcited ? 0.85 : 0.82,
                'encouragement',
                'celebrate_recovery',
                'encouragement',
                0.80,
                0.45
            );
        }

        // Greeting / Farewell
        if (/(నమస్కారం|స్వాగతం|ఎలా ఉన్నారు|శుభోదయం|namaskaram|welcome)/.test(t)) {
            return this._buildState('happiness', 0.72, 'encouragement', 'greet_farmer', 'greeting', 0.75, 0.45);
        }
        if (/(ధన్యవాదాలు|మళ్ళీ కలుద్దాం|శుభం|goodbye|thank you)/.test(t)) {
            return this._buildState('reassurance', 0.75, 'happiness', 'close_conversation', 'conclusion', 0.70, 0.50);
        }

        // Warning / Safety caution
        if (/(జాగ్రత్త|హెచ్చరిక|మాస్క్|తొడుగులు|ప్రమాదకరం|వద్దు|warning|danger|careful|mask|gloves)/.test(t)) {
            return this._buildState('seriousness', 0.84, 'concern', 'safety_warning', 'warning', 0.78, 0.40);
        }

        // Surprise (rare, short-lived)
        if (/(అవునా!|నిజమా!|ఆశ్చర్యంగా|oh!|really\?)/.test(t)) {
            return this._buildState('surprise', 0.70, 'curiosity', 'react_to_news', 'explaining', 0.65, 0.25);
        }

        // Reassurance (disease mentioned with calm guidance)
        if (empathyPhrase || /(మనం కలిసి|పరిష్కారం|సహాయం చేస్తాను|తగ్గిపోతుంది|we can solve)/.test(t)) {
            return this._buildState('reassurance', 0.80, 'empathy', 'reassure_farmer', 'reassuring', 0.72, 0.45);
        }

        // Asking clarifying questions -> Curiosity
        if (t.includes('?') || /(ఎప్పుడు|ఎన్ని రోజులు|ఏ పంట|ఎక్కడ|చెప్పగలరా|చూపించగలరా)/.test(t)) {
            const gesture = /(చూపించ|ఫోటో|కెమెరా)/.test(t) ? 'pointing' : 'explaining';
            return this._buildState('curiosity', 0.74, 'listening', 'ask_clarification', gesture, 0.65, 0.40);
        }

        // Treatment / Calm Diagnosis Explanation -> Confidence (NOT sadness just for mentioning disease)
        if (/(సేంద్రియ|పిచికారీ|మందు|నివారణ|చికిత్స|నిర్ధారణ|తీవ్రత|treatment|organic|spray|prevention)/.test(t)) {
            return this._buildState('confidence', 0.82, 'encouragement', 'explain_treatment', 'explaining', 0.78, 0.45);
        }

        // Default calm informative explanation
        return this._buildState('confidence', 0.65, 'neutral', 'inform_farmer', 'explaining', 0.65, 0.45);
    }

    buildPresetState(emotionName, intention = 'direct_override') {
        const primary = EMOTIONS.includes(emotionName) ? emotionName : 'neutral';
        const gestureMap = {
            neutral: 'idle',
            happiness: 'encouragement',
            excitement: 'encouragement',
            sadness: 'reassuring',
            empathy: 'reassuring',
            concern: 'explaining',
            reassurance: 'reassuring',
            thinking: 'thinking',
            curiosity: 'explaining',
            confidence: 'explaining',
            surprise: 'explaining',
            seriousness: 'warning',
            encouragement: 'encouragement',
            listening: 'listening',
        };
        return this._buildState(primary, 0.85, null, intention, gestureMap[primary] || 'explaining', 0.75, 0.45);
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
