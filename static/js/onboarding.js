/**
 * AI Rythu Mitra — Conversational 3D Farmer Onboarding (Milestone 13)
 * Walks the farmer through 11 conversational Telugu questions one by one
 * using the full-screen 3D human assistant, supporting voice or text input,
 * skipping optional questions, and editing previous answers.
 */

export const ONBOARDING_QUESTIONS = [
    {
        key: 'farmer_name',
        labelTe: 'రైతు పేరు',
        questionTe: 'మీ పేరు ఏమిటి?',
        placeholderTe: 'ఉదా: రామయ్య / సురేష్',
        optional: false,
        chips: [],
    },
    {
        key: 'village',
        labelTe: 'గ్రామం',
        questionTe: 'మీరు ఏ గ్రామంలో వ్యవసాయం చేస్తున్నారు?',
        placeholderTe: 'ఉదా: పాలకొల్లు / నర్సాపురం',
        optional: false,
        chips: [],
    },
    {
        key: 'mandal_district',
        labelTe: 'మండలం, జిల్లా',
        questionTe: 'మీ మండలం, జిల్లా ఏమిటి?',
        placeholderTe: 'ఉదా: తెనాలి, గుంటూరు',
        optional: false,
        chips: [],
    },
    {
        key: 'main_crops',
        labelTe: 'ప్రధాన పంటలు',
        questionTe: 'మీరు సాధారణంగా ఏ పంటలు పండిస్తారు?',
        placeholderTe: 'ఉదా: వరి, మిరప, పత్తి',
        optional: false,
        chips: ['వరి, మిరప', 'పత్తి, మొక్కజొన్న', 'టమాటా, వంగ', 'వేరుశనగ, అరటి'],
    },
    {
        key: 'current_crop',
        labelTe: 'ప్రస్తుత పంట',
        questionTe: 'ప్రస్తుతం మీ పొలంలో ఏ పంట ఉంది?',
        placeholderTe: 'ఉదా: మిరప / వరి / టమాటా',
        optional: false,
        chips: ['వరి', 'మిరప', 'టమాటా', 'పత్తి', 'మొక్కజొన్న', 'అరటి', 'వేరుశనగ'],
    },
    {
        key: 'land_size',
        labelTe: 'భూమి విస్తీర్ణం',
        questionTe: 'మీకు ఎంత వ్యవసాయ భూమి ఉంది?',
        placeholderTe: 'ఉదా: 3 ఎకరాలు / 2.5 ఎకరాలు',
        optional: true,
        chips: ['1 ఎకరం', '2 ఎకరాలు', '3–5 ఎకరాలు', '5 ఎకరాలకు పైగా'],
    },
    {
        key: 'soil_type',
        labelTe: 'నేల రకం',
        questionTe: 'మీ పొలంలో ఎలాంటి నేల ఉంది?',
        placeholderTe: 'ఉదా: నల్ల రేగడి / ఎర్ర నేల / ఒండ్రు నేల',
        optional: true,
        chips: ['నల్ల రేగడి నేల', 'ఎర్ర నేల', 'ఒండ్రు నేల', 'ఇసుక నేల'],
    },
    {
        key: 'irrigation_method',
        labelTe: 'నీటి పారుదల',
        questionTe: 'మీరు ఏ నీటి పారుదల పద్ధతిని ఉపయోగిస్తున్నారు?',
        placeholderTe: 'ఉదా: డ్రిప్ / బోరు / కాలువ / వర్షాధారం',
        optional: true,
        chips: ['డ్రిప్ (బిందు సేద్యం)', 'బోరు నీరు', 'కాలువ నీరు', 'వర్షాధారం'],
    },
    {
        key: 'crop_stage',
        labelTe: 'పంట దశ',
        questionTe: 'మీ పంట ప్రస్తుతం ఏ దశలో ఉంది?',
        placeholderTe: 'ఉదా: నారు / పెరుగుదల / పూత / కాయ దశ',
        optional: true,
        chips: ['విత్తన / నారు దశ', 'పెరుగుదల దశ', 'పూత దశ', 'కాయ / కోత దశ'],
    },
    {
        key: 'farming_experience',
        labelTe: 'అనుభవం',
        questionTe: 'మీకు వ్యవసాయంలో ఎన్ని సంవత్సరాల అనుభవం ఉంది?',
        placeholderTe: 'ఉదా: 5 సంవత్సరాలు / 15 సంవత్సరాలు',
        optional: true,
        chips: ['1–3 సంవత్సరాలు', '5–10 సంవత్సరాలు', '10+ సంవత్సరాలు'],
    },
    {
        key: 'treatment_preference',
        labelTe: 'చికిత్స ప్రాధాన్యత',
        questionTe: 'మీకు సేంద్రియ పద్ధతులు ఇష్టమా, రసాయనిక పద్ధతులు ఇష్టమా, లేక రెండింటి గురించీ తెలుసుకోవాలనుకుంటున్నారా?',
        placeholderTe: 'సేంద్రియ / రసాయనిక / రెండూ',
        optional: false,
        chips: ['సేంద్రియ పద్ధతులు', 'రసాయనిక పద్ధతులు', 'రెండూ కావాలి'],
    },
];

export const ONBOARDING_WELCOME_TE =
    'నమస్కారం రైతన్నా! AI రైతు మిత్రకు స్వాగతం. మీ వ్యవసాయం గురించి కొన్ని వివరాలు తెలుసుకుంటాను. దీనివల్ల మీ పంటకు మరింత సరైన సలహాలు అందించగలను.';

export class ConversationalOnboarding {
    constructor(options) {
        this.avatar = options.avatar;
        this.onSpeak = options.onSpeak || (() => {});
        this.onComplete = options.onComplete || (() => {});
        this.onStepChange = options.onStepChange || (() => {});
        this.answers = {};
        this.index = 0;
        this.recognition = null;
        this.isListening = false;
    }

    start(existingProfile = {}) {
        this.answers = {};
        if (existingProfile.farmer_name) this.answers.farmer_name = existingProfile.farmer_name;
        if (existingProfile.village) this.answers.village = existingProfile.village;
        if (existingProfile.mandal || existingProfile.district) {
            this.answers.mandal_district = [existingProfile.mandal, existingProfile.district]
                .filter(Boolean)
                .join(', ');
        }
        for (const q of ONBOARDING_QUESTIONS) {
            if (q.key !== 'mandal_district' && existingProfile[q.key]) {
                this.answers[q.key] = existingProfile[q.key];
            }
        }
        this.index = 0;
        this._emitStep(true);
    }

    currentQuestion() {
        return ONBOARDING_QUESTIONS[this.index];
    }

    _emitStep(includeWelcome = false) {
        const q = this.currentQuestion();
        const spokenText = includeWelcome ? `${ONBOARDING_WELCOME_TE} ${q.questionTe}` : q.questionTe;
        this.onStepChange({
            index: this.index,
            total: ONBOARDING_QUESTIONS.length,
            question: q,
            currentValue: this.answers[q.key] || '',
            includeWelcome,
            spokenText,
        });
        this.onSpeak(spokenText);
    }

    submitAnswer(value) {
        const q = this.currentQuestion();
        const clean = (value || '').trim();
        const low = clean.toLowerCase();
        if (low === 'skip' || clean.includes('దాటవేయ') || clean.includes('స్కిప్')) {
            return this.skipCurrent();
        }
        if (low === 'back' || clean.includes('వెనుకకు') || clean.includes('బ్యాక్')) {
            this.goBack();
            return { ok: true, done: false, wentBack: true };
        }
        if (!clean && !q.optional) {
            return { ok: false, errorTe: `దయచేసి ${q.labelTe} వివరాలు చెప్పండి లేదా టైప్ చేయండి.` };
        }
        this.answers[q.key] = clean;
        return this._advance();
    }

    skipCurrent() {
        const q = this.currentQuestion();
        if (!q.optional) {
            return { ok: false, errorTe: 'ఈ వివరం తప్పనిసరి, దయచేసి సమాధానం ఇవ్వండి.' };
        }
        this.answers[q.key] = this.answers[q.key] || '';
        return this._advance();
    }

    goBack() {
        if (this.index > 0) {
            this.index -= 1;
            this._emitStep(false);
        }
    }

    _advance() {
        if (this.index + 1 < ONBOARDING_QUESTIONS.length) {
            this.index += 1;
            this._emitStep(false);
            return { ok: true, done: false };
        }
        const profilePayload = this.buildProfilePayload();
        this.onComplete(profilePayload);
        return { ok: true, done: true, profile: profilePayload };
    }

    buildProfilePayload() {
        const md = (this.answers.mandal_district || '').trim();
        let mandal = '';
        let district = '';
        if (md.includes(',')) {
            const parts = md.split(',').map((s) => s.trim()).filter(Boolean);
            mandal = parts[0] || '';
            district = parts.slice(1).join(', ') || '';
        } else if (md) {
            const parts = md.split(/\s+/);
            mandal = parts[0] || '';
            district = parts.slice(1).join(' ') || parts[0] || '';
        }
        return {
            farmer_name: this.answers.farmer_name || '',
            village: this.answers.village || '',
            mandal,
            district,
            main_crops: this.answers.main_crops || '',
            current_crop: this.answers.current_crop || '',
            land_size: this.answers.land_size || '',
            soil_type: this.answers.soil_type || '',
            irrigation_method: this.answers.irrigation_method || '',
            crop_stage: this.answers.crop_stage || '',
            farming_experience: this.answers.farming_experience || '',
            treatment_preference: this.answers.treatment_preference || '',
            onboarding_completed: true,
        };
    }

    startVoiceCapture({ onResult, onError, onState }) {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            onError('ఈ పరికరంలో వాయిస్ గుర్తింపు అందుబాటులో లేదు. దయచేసి టైప్ చేయండి.');
            return;
        }
        if (this.isListening && this.recognition) {
            try { this.recognition.stop(); } catch {}
            return;
        }
        const rec = new SR();
        rec.lang = 'te-IN';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        this.recognition = rec;
        this.isListening = true;
        onState(true);
        if (this.avatar) this.avatar.setState('listening');

        rec.onresult = (ev) => {
            const transcript = ev.results?.[0]?.[0]?.transcript || '';
            this.isListening = false;
            onState(false);
            if (this.avatar) this.avatar.setState('idle');
            if (transcript.trim()) {
                onResult(transcript.trim());
            } else {
                onError('మాట స్పష్టంగా వినిపించలేదు. మళ్ళీ ప్రయత్నించండి లేదా టైప్ చేయండి.');
            }
        };

        rec.onerror = (ev) => {
            this.isListening = false;
            onState(false);
            if (this.avatar) this.avatar.setState('idle');
            const err = ev?.error === 'not-allowed'
                ? 'మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. మీరు టైప్ చేసి సమాధానం ఇవ్వవచ్చు.'
                : 'వాయిస్ తీసుకోవడంలో సమస్య వచ్చింది. దయచేసి టైప్ చేయండి.';
            onError(err);
        };

        rec.onend = () => {
            this.isListening = false;
            onState(false);
        };

        try {
            rec.start();
        } catch {
            this.isListening = false;
            onState(false);
            onError('మైక్రోఫోన్ ప్రారంభం కాలేదు. దయచేసి టైప్ చేయండి.');
        }
    }

    stopVoiceCapture() {
        if (this.recognition && this.isListening) {
            try { this.recognition.stop(); } catch {}
        }
        this.isListening = false;
    }
}
