/**
 * AI Rythu Mitra — Refined Telugu & Mixed-English Lip Sync Engine
 * Locked to real-time time-domain syllable envelope + 3-band spectral formants,
 * colored by Telugu/English viseme shapes with natural CC_Base_Body morph limits.
 */

const VISEME_SHAPES = {
    SIL: { jawOpen: 0,    mouthFunnel: 0,    mouthPucker: 0,    mouthClose: 0,    mouthStretchLeft: 0,    mouthStretchRight: 0,    mouthRollLower: 0,    mouthPressLeft: 0,    mouthPressRight: 0,    mouthLowerDownLeft: 0,    mouthLowerDownRight: 0,    mouthUpperUpLeft: 0,    mouthUpperUpRight: 0 },
    AA:  { jawOpen: 0.50, mouthFunnel: 0.08, mouthPucker: 0.0,  mouthClose: 0.0,  mouthStretchLeft: 0.12, mouthStretchRight: 0.12, mouthLowerDownLeft: 0.22, mouthLowerDownRight: 0.22, mouthUpperUpLeft: 0.10, mouthUpperUpRight: 0.10 },
    E:   { jawOpen: 0.28, mouthFunnel: 0.0,  mouthPucker: 0.0,  mouthClose: 0.0,  mouthStretchLeft: 0.30, mouthStretchRight: 0.30, mouthLowerDownLeft: 0.12, mouthLowerDownRight: 0.12, mouthUpperUpLeft: 0.08, mouthUpperUpRight: 0.08 },
    I:   { jawOpen: 0.18, mouthFunnel: 0.0,  mouthPucker: 0.0,  mouthClose: 0.0,  mouthStretchLeft: 0.32, mouthStretchRight: 0.32, mouthUpperUpLeft: 0.09, mouthUpperUpRight: 0.09 },
    O:   { jawOpen: 0.36, mouthFunnel: 0.42, mouthPucker: 0.24, mouthClose: 0.0,  mouthStretchLeft: 0.0,  mouthStretchRight: 0.0 },
    OO:  { jawOpen: 0.24, mouthFunnel: 0.44, mouthPucker: 0.36, mouthClose: 0.0,  mouthStretchLeft: 0.0,  mouthStretchRight: 0.0 },
    U:   { jawOpen: 0.18, mouthFunnel: 0.34, mouthPucker: 0.38, mouthClose: 0.0,  mouthStretchLeft: 0.0,  mouthStretchRight: 0.0 },
    MBP: { jawOpen: 0.0,  mouthFunnel: 0.0,  mouthPucker: 0.0,  mouthClose: 0.22, mouthPressLeft: 0.30, mouthPressRight: 0.30, mouthRollLower: 0.12 },
    FV:  { jawOpen: 0.12, mouthFunnel: 0.05, mouthPucker: 0.0,  mouthClose: 0.0,  mouthRollLower: 0.26, mouthUpperUpLeft: 0.14, mouthUpperUpRight: 0.14 },
    L:   { jawOpen: 0.24, mouthFunnel: 0.04, mouthPucker: 0.0,  mouthClose: 0.0,  mouthStretchLeft: 0.12, mouthStretchRight: 0.12 },
    TD:  { jawOpen: 0.20, mouthFunnel: 0.04, mouthPucker: 0.0,  mouthClose: 0.0,  mouthStretchLeft: 0.18, mouthStretchRight: 0.18 },
    KG:  { jawOpen: 0.30, mouthFunnel: 0.06, mouthPucker: 0.0,  mouthClose: 0.0,  mouthStretchLeft: 0.10, mouthStretchRight: 0.10 },
    S:   { jawOpen: 0.12, mouthFunnel: 0.10, mouthPucker: 0.05, mouthClose: 0.0,  mouthStretchLeft: 0.24, mouthStretchRight: 0.24, mouthLowerDownLeft: 0.09, mouthLowerDownRight: 0.09 },
};

const TELUGU_CHAR_VISEME = {
    'అ': 'AA', 'ఆ': 'AA', 'ా': 'AA',
    'ఇ': 'I',  'ఈ': 'I',  'ి': 'I',  'ీ': 'I',
    'ఉ': 'U',  'ఊ': 'U',  'ు': 'U',  'ూ': 'U',
    'ఎ': 'E',  'ఏ': 'E',  'ఐ': 'E',  'ె': 'E',  'ే': 'E',  'ై': 'E',
    'ఒ': 'O',  'ఓ': 'O',  'ఔ': 'OO', 'ొ': 'O',  'ో': 'O',  'ౌ': 'OO',
    'ప': 'MBP', 'ఫ': 'FV', 'బ': 'MBP', 'భ': 'MBP', 'మ': 'MBP',
    'వ': 'FV',
    'త': 'TD', 'థ': 'TD', 'ద': 'TD', 'ధ': 'TD', 'న': 'TD',
    'ట': 'TD', 'ఠ': 'TD', 'డ': 'TD', 'ఢ': 'TD', 'ణ': 'TD',
    'ల': 'L',  'ళ': 'L',  'ర': 'L',  'ఱ': 'L',
    'క': 'KG', 'ఖ': 'KG', 'గ': 'KG', 'ఘ': 'KG',
    'చ': 'S',  'ఛ': 'S',  'జ': 'S',  'ఝ': 'S',
    'స': 'S',  'శ': 'S',  'ష': 'S',  'హ': 'AA',
    'య': 'I',  'ం': 'MBP',
};

export function textToVisemes(text) {
    if (!text) return [];
    const visemes = [];
    const str = String(text);
    let i = 0;
    while (i < str.length) {
        const ch = str[i];
        if (TELUGU_CHAR_VISEME[ch]) {
            const v = TELUGU_CHAR_VISEME[ch];
            if (visemes[visemes.length - 1] !== v) visemes.push(v);
            i++;
            continue;
        }
        const lower = ch.toLowerCase();
        const next = (str[i + 1] || '').toLowerCase();
        if (lower === 's' && next === 'h') { visemes.push('S'); i += 2; continue; }
        if (lower === 'o' && next === 'o') { visemes.push('OO'); i += 2; continue; }
        if (lower === 't' && next === 'h') { visemes.push('TD'); i += 2; continue; }

        let v = null;
        if (lower === 'a') v = 'AA';
        else if (lower === 'e') v = 'E';
        else if (lower === 'i' || lower === 'y') v = 'I';
        else if (lower === 'o') v = 'O';
        else if (lower === 'u' || lower === 'w') v = 'U';
        else if ('mbp'.includes(lower)) v = 'MBP';
        else if ('fv'.includes(lower)) v = 'FV';
        else if ('lr'.includes(lower)) v = 'L';
        else if ('tdn'.includes(lower)) v = 'TD';
        else if ('kgc'.includes(lower)) v = 'KG';
        else if ('szj'.includes(lower)) v = 'S';

        if (v && visemes[visemes.length - 1] !== v) visemes.push(v);
        i++;
    }
    return visemes;
}

export class TeluguLipSyncEngine {
    constructor() {
        this.visemeQueue = [];
        this.currentViseme = 'SIL';
        this.visemeTimer = 0;
        this.prevRms = 0;
        this.smoothedRms = 0;
        this.currentWeights = { ...VISEME_SHAPES.SIL };
    }

    enqueueText(text) {
        const parsed = textToVisemes(text);
        for (const v of parsed) {
            if (this.visemeQueue.length < 180) {
                this.visemeQueue.push(v);
            }
        }
    }

    reset() {
        this.visemeQueue = [];
        this.currentViseme = 'SIL';
        this.visemeTimer = 0;
        this.prevRms = 0;
        this.smoothedRms = 0;
    }

    /**
     * Advance viseme state locked tightly to real-time audio RMS + 3-band spectral formants.
     */
    update(dt, isSpeakingState, bands = { rms: 0, low: 0, mid: 0, high: 0 }) {
        const rms = bands.rms !== undefined ? bands.rms : Math.max(bands.low, bands.mid, bands.high);
        this.smoothedRms += (rms - this.smoothedRms) * Math.min(1, dt * 28);

        const isSilent = !isSpeakingState || this.smoothedRms < 0.012;

        if (isSilent) {
            this.currentViseme = 'SIL';
            this.visemeTimer = 0;
            this.prevRms = this.smoothedRms;
        } else {
            this.visemeTimer += dt;
            const syllablePeak = (this.smoothedRms - this.prevRms > 0.032) && this.visemeTimer > 0.045;
            const syllableDip = (this.smoothedRms < 0.05 && this.prevRms >= 0.05) && this.visemeTimer > 0.045;
            const maxHold = this.visemeTimer > 0.095;

            if (syllablePeak || syllableDip || maxHold || this.currentViseme === 'SIL') {
                this.visemeTimer = 0;
                if (this.visemeQueue.length > 0) {
                    this.currentViseme = this.visemeQueue.shift();
                } else {
                    this.currentViseme = this._classifySpectralViseme(bands);
                }
            }
            this.prevRms = this.smoothedRms;
        }

        const targetShape = VISEME_SHAPES[this.currentViseme] || VISEME_SHAPES.SIL;
        const nextViseme = (!isSilent && this.visemeQueue.length > 0) ? this.visemeQueue[0] : null;
        const nextShape = nextViseme ? (VISEME_SHAPES[nextViseme] || targetShape) : targetShape;

        // Scale mouth openness proportionally to live speech energy with coarticulation lookahead
        const energyGain = isSilent ? 0 : Math.min(1.35, 0.45 + Math.pow(this.smoothedRms, 0.72) * 1.65);
        const blendRate = Math.min(1, dt * (isSilent ? 18 : 30));

        for (const key of Object.keys(VISEME_SHAPES.SIL)) {
            const coarticulated = (targetShape[key] || 0) * 0.72 + (nextShape[key] || 0) * 0.28;
            const targetVal = coarticulated * energyGain;
            this.currentWeights[key] += (targetVal - this.currentWeights[key]) * blendRate;
        }

        return this.currentWeights;
    }

    _classifySpectralViseme({ low = 0, mid = 0, high = 0 }) {
        if (high > mid * 1.15 && high > 0.10) return 'S';
        if (low > 0.30 && mid > 0.18) return 'AA';
        if (low > mid * 1.25 && low > 0.15) return 'O';
        if (mid > low * 1.08 && mid > 0.12) return 'E';
        if (low < 0.06 && mid < 0.06) return 'MBP';
        return 'AA';
    }
}
