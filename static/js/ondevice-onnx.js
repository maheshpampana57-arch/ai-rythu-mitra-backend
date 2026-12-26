/**
 * On-Device Android ONNX Bridge + Local Telugu Knowledge Formatter (Milestone 12).
 * Executes crop & disease inference directly inside the Android APK via Capacitor's
 * native `OnDeviceOnnx` plugin (no laptop, no FastAPI, no internet required).
 */

const CROP_TE = {
    Rice: 'వరి',
    Maize: 'మొక్కజొన్న',
    Chilli: 'మిరప',
    Tomato: 'టమాటా',
    Cotton: 'పత్తి',
    Groundnut: 'వేరుశనగ',
    Banana: 'అరటి',
    Unknown: 'తెలియని పంట',
};

let _kbCache = null;

async function loadLocalKnowledgeBase() {
    if (_kbCache) return _kbCache;
    try {
        const res = await fetch('knowledge_base.json');
        if (res.ok) {
            _kbCache = await res.json();
            return _kbCache;
        }
    } catch { /* ignore */ }
    _kbCache = { diseases: {} };
    return _kbCache;
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image bytes'));
        reader.readAsDataURL(blob);
    });
}

function confidenceLevel(confPct) {
    if (confPct >= 78) return 'Very likely';
    if (confPct >= 58) return 'Likely';
    if (confPct >= 35) return 'Possible';
    return 'Uncertain';
}

function lookupDiseaseInfo(kb, crop, disease, clsName) {
    const diseases = kb?.diseases || {};
    if (diseases[clsName]) return diseases[clsName];
    const lowC = (crop || '').toLowerCase();
    const lowD = (disease || '').toLowerCase();
    for (const v of Object.values(diseases)) {
        const kc = (v.crop || '').toLowerCase();
        const kd = (v.disease || '').toLowerCase();
        if (lowC && (kc.includes(lowC) || (lowC === 'maize' && kc.includes('corn')) || (lowC === 'chilli' && kc.includes('pepper')))) {
            if (lowD && (kd.includes(lowD) || lowD.includes(kd) || (lowD.includes('healthy') && kd.includes('healthy')))) {
                return v;
            }
        }
    }
    const cropTe = CROP_TE[crop] || crop;
    if (lowD.includes('healthy')) {
        return {
            crop,
            disease: 'Healthy',
            is_healthy: true,
            symptoms: `${cropTe} ఆకులు ఆరోగ్యంగా, సహజమైన ఆకుపచ్చ రంగులో ఉన్నాయి.`,
            treatment: {
                organic: 'ప్రస్తుతం మందులు అవసరం లేదు. సమయానికి నీరు మరియు సేంద్రియ ఎరువులు ఇవ్వండి.',
                chemical: '',
            },
            prevention: 'పంటను వారానికి ఒకసారి పరిశీలించి కలుపు మొక్కలు లేకుండా ఉంచండి.',
        };
    }
    return {
        crop,
        disease,
        is_healthy: false,
        symptoms: `${cropTe} ఆకులపై ${disease} లక్షణాలు (మచ్చలు / రంగు మార్పు / పురుగు నష్టం) గుర్తించబడ్డాయి.`,
        treatment: {
            organic: 'వ్యాధి సోకిన ఆకులను తొలగించి పొలం శుభ్రంగా ఉంచండి. ప్రారంభ దశలో వేప నూనె పిచికారీ చేయవచ్చు.',
            chemical: 'సమస్య తీవ్రతను బట్టి సమీప వ్యవసాయ అధికారి / KVK సూచించిన సిఫార్సు మందును లేబుల్ మోతాదు ప్రకారం వాడండి.',
        },
        prevention: 'పొలంలో నీరు నిల్వ ఉండకుండా చూడండి; గాలి, వెలుతురు బాగా తగిలేలా చూసుకోవాలి.',
    };
}

export function isOnDeviceOnnxAvailable() {
    return Boolean(window.Capacitor?.Plugins?.OnDeviceOnnx);
}

export async function getOnDeviceModelStatus() {
    const plugin = window.Capacitor?.Plugins?.OnDeviceOnnx;
    if (!plugin) return { loaded: false, available: false };
    try {
        const st = await plugin.getStatus();
        return { ...st, available: true };
    } catch (e) {
        return { loaded: false, available: true, errorTe: e?.message || String(e) };
    }
}

export function registerNativeTtsListener(onEvent) {
    const plugin = window.Capacitor?.Plugins?.OnDeviceOnnx;
    if (!plugin || typeof plugin.addListener !== 'function') return null;
    return plugin.addListener('ttsEvent', (ev) => onEvent(ev));
}

export async function speakTeluguNative(text) {
    const plugin = window.Capacitor?.Plugins?.OnDeviceOnnx;
    if (!plugin || typeof plugin.speakTelugu !== 'function') return { spoken: false };
    try {
        return await plugin.speakTelugu({ text });
    } catch {
        return { spoken: false };
    }
}

export async function stopSpeakingNative() {
    const plugin = window.Capacitor?.Plugins?.OnDeviceOnnx;
    if (!plugin || typeof plugin.stopSpeaking !== 'function') return;
    try {
        await plugin.stopSpeaking();
    } catch { /* ignore */ }
}

const OFFLINE_CROP_GUIDE = [
    { keys: ['rice', 'paddy', 'వరి', 'vari'], name: 'వరి (Rice)', issues: 'అగ్గి తెగులు (Leaf Blast), గోధుమ మచ్చ (Brown Spot), బాక్టీరియా ఎండు తెగులు.', care: 'వ్యాధి సోకిన ఆకులను తొలగించి పొలంలో నీరు నిల్వ లేకుండా చూడండి. స్పష్టమైన ఆకు ఫోటో తీసి లోకల్ AIతో పరీక్షించండి.' },
    { keys: ['maize', 'corn', 'మొక్కజొన్న'], name: 'మొక్కజొన్న (Maize)', issues: 'కత్తెర పురుగు (Fall Armyworm), ఆకు ఎండు తెగులు (Blight), తుప్పు తెగులు.', care: 'ఆకులలో రంధ్రాలు ఉంటే ప్రారంభ దశలో వేప నూనె (Neem oil) లేదా సిఫార్సు చేసిన KVK సలహా పాటించండి.' },
    { keys: ['chilli', 'pepper', 'మిరప'], name: 'మిరప (Chilli)', issues: 'ఆకు ముడత, తామర పురుగులు (Thrips/Mites), బూడిద తెగులు, సెర్కోస్పోరా మచ్చ.', care: 'తెల్లదోమ/నల్లి నియంత్రణకు వేప నూనె పిచికారీ చేసి ఆకు ఫోటో పంపండి.' },
    { keys: ['tomato', 'టమాటా', 'టమోటా'], name: 'టమాటా (Tomato)', issues: 'ముందస్తు ఆకు మచ్చ (Early Blight), లేట్ బ్లైట్, బాక్టీరియా మచ్చ, ఆకు ముడత.', care: 'కింది పసుపు/మచ్చల ఆకులను తొలగించి మొక్క చుట్టూ గాలి తగిలేలా ఉంచండి.' },
    { keys: ['cotton', 'పత్తి'], name: 'పత్తి (Cotton)', issues: 'బాక్టీరియా మచ్చ, ఆల్టర్నేరియా ఆకు మచ్చ, వాడు తెగులు (Wilt).', care: 'పొలంలో నీరు నిల్వ ఉండకుండా డ్రైనేజీ చూసుకోండి. ఫోటో తీసి లోకల్ ONNXతో పరీక్షించండి.' },
    { keys: ['groundnut', 'peanut', 'వేరుశనగ'], name: 'వేరుశనగ (Groundnut)', issues: 'టిక్కా ఆకు మచ్చ (Leaf Spot), తుప్పు తెగులు (Rust), రోసెట్ వైరస్.', care: 'నల్లటి/గోధుమ మచ్చలు కనిపిస్తే ఆకు ఫోటో తీసి పరీక్షించండి.' },
    { keys: ['banana', 'అరటి'], name: 'అరటి (Banana)', issues: 'సిగాటోకా ఆకు మచ్చ (Sigatoka), జాంథోమోనాస్ వాడు తెగులు.', care: 'ఎండిన/మచ్చలున్న ఆకులను కత్తిరించి పొలం నుండి దూరంగా పారేయండి.' },
];

export function answerOfflineTeluguQuery(text) {
    const q = (text || '').trim().toLowerCase();
    if (/^(hi|hello|hey|హలో|హాయ్)\b/.test(q)) {
        return {
            telugu_text: 'నమస్కారం రైతు గారూ! మీకు ఏ పంట సమస్యలో సహాయం కావాలి?',
            suggest_camera: false,
        };
    }
    if (/నమస్కారం|namaskaram|namaste/.test(q)) {
        return {
            telugu_text: 'నమస్కారం! మీ పంట గురించి చెప్పండి. నేను మీకు సహాయం చేస్తాను.',
            suggest_camera: false,
        };
    }
    if (/ఇంటర్నెట్ లేదు|no internet|offline|ఆఫ్‌లైన్/.test(q)) {
        return {
            telugu_text: 'పర్వాలేదు రైతు గారూ! ఇంటర్నెట్ లేకపోయినా అందుబాటులో ఉన్న ఆఫ్‌లైన్ సేవలతో సహాయం చేస్తాను.',
            suggest_camera: false,
        };
    }
    for (const item of OFFLINE_CROP_GUIDE) {
        if (item.keys.some((k) => q.includes(k))) {
            return {
                telugu_text: `రైతు గారూ, ${item.name} గురించి: సాధారణ సమస్యలు — ${item.issues} సలహా: ${item.care}`,
                suggest_camera: /మచ్చ|ఆకు|పురుగు|సమస్య|spot|leaf|yellow|hole|disease|problem/.test(q),
            };
        }
    }
    return {
        telugu_text: 'రైతు గారూ, లోకల్ ఆఫ్‌లైన్ AI సిద్ధంగా ఉంది. మీ పంట పేరు (వరి, మొక్కజొన్న, మిరప, టమాటా, పత్తి, వేరుశనగ, అరటి) రాయండి లేదా కెమెరాతో ఆకు ఫోటో తీసి పరీక్షించండి.',
        suggest_camera: false,
    };
}

export async function runOnDeviceDiagnosis(blob, cropHint = '') {
    const plugin = window.Capacitor?.Plugins?.OnDeviceOnnx;
    if (!plugin) return null;

    const [b64, kb] = await Promise.all([blobToBase64(blob), loadLocalKnowledgeBase()]);
    const raw = await plugin.diagnoseImage({ imageBase64: b64, cropHint });
    const quality = raw.image_quality || { quality_label: 'Medium', is_blurry: false, is_dark: false };
    const cropId = raw.crop_identification || { identified_crop: 'Unknown', crop_confirmed: false, crop_candidates: [] };
    const crop = cropId.identified_crop || 'Unknown';
    const cropTe = CROP_TE[crop] || crop;
    const cropCandidates = (cropId.crop_candidates || []).map((c) => ({
        ...c,
        crop_te: CROP_TE[c.crop] || c.crop,
    }));

    if (raw.diagnosis_state === 'non_leaf' || raw.diagnosis_state === 'unknown_crop' || crop === 'Unknown') {
        const isNonLeaf = raw.diagnosis_state === 'non_leaf';
        const msgTe = isNonLeaf
            ? (quality.reason_te || 'ఈ ఫోటోలో పంట మొక్క స్పష్టంగా గుర్తించబడలేదు. దయచేసి మొక్క ఆకును దగ్గరగా ఫోటో తీయండి.')
            : 'ఈ ఫోటోలో పంటను ఖచ్చితంగా గుర్తించలేకపోతున్నాను. దయచేసి కింద ఉన్న పంటలలో మీ పంటను ఎంచుకోండి లేదా స్పష్టమైన ఫోటో పంపండి.';
        return {
            success: true,
            mode: 'offline',
            execution_location: 'android_on_device',
            engine: raw.engine || 'android_onnxruntime:mobilenet_v3_small',
            image_quality: quality,
            crop_identification: { identified_crop: 'Unknown', crop_te: 'తెలియని పంట', crop_confirmed: false, crop_candidates: cropCandidates },
            prediction: {
                class_name: raw.disease_class || 'unknown_crop',
                crop: 'Unknown',
                crop_te: 'తెలియని పంట',
                identified_crop: 'Unknown',
                crop_confirmed: false,
                crop_candidates: cropCandidates,
                disease: isNonLeaf ? 'పంట గుర్తించబడలేదు' : 'పంట నిర్ధారణ అవసరం',
                crop_health: 'Unable to determine',
                confidence_percent: raw.confidence_percent ?? 0,
                confidence_level: 'Uncertain',
                severity: 'Unknown',
                is_healthy: false,
                diagnosis_state: isNonLeaf ? 'non_leaf' : 'uncertain_crop',
                uncertain: true,
                uncertainty_message_te: msgTe,
                symptoms: msgTe,
                treatment: {},
                prevention: '',
                inference_ms: raw.inference_ms || 0,
                smart_questions_te: ['ఇది ఏ పంట? (ఉదా: వరి, మిరప, టమాటా, పత్తి)', 'దయచేసి ఆకును దగ్గరగా ఫోటో తీసి పంపగలరా?'],
            },
            top_predictions: [],
        };
    }

    const disName = raw.disease_name || 'Unknown';
    const clsName = raw.disease_class || `${crop}___${disName}`;
    const info = lookupDiseaseInfo(kb, crop, disName, clsName);
    const confPct = Number(raw.confidence_percent ?? 0);
    const isHealthy = Boolean(raw.is_healthy || info.is_healthy);
    const uncertain = Boolean(raw.uncertain);

    return {
        success: true,
        mode: 'offline',
        execution_location: 'android_on_device',
        engine: raw.engine || 'android_onnxruntime:mobilenet_v3_small',
        model_version: raw.model_version || '1.0.0-m11',
        image_quality: quality,
        crop_identification: {
            identified_crop: crop,
            crop_te: cropTe,
            crop_confirmed: Boolean(cropId.crop_confirmed),
            crop_candidates: cropCandidates,
        },
        prediction: {
            class_name: clsName,
            crop: info.crop || crop,
            crop_te: cropTe,
            identified_crop: crop,
            crop_confirmed: Boolean(cropId.crop_confirmed),
            crop_candidates: cropCandidates,
            disease: info.disease || disName,
            crop_health: isHealthy ? 'Healthy' : (uncertain ? 'Possible problem detected' : 'Unhealthy'),
            confidence_percent: confPct,
            confidence_level: confidenceLevel(confPct),
            severity: isHealthy ? 'None' : (confPct >= 50 ? 'Moderate' : 'Mild'),
            is_healthy: isHealthy,
            diagnosis_state: raw.diagnosis_state || 'recognized_disease',
            uncertain,
            uncertainty_message_te: uncertain ? 'ఖచ్చితమైన వ్యాధిని గుర్తించలేకపోయాను. దయచేసి స్పష్టమైన ఫోటో పంపండి.' : '',
            symptoms: info.symptoms || '',
            cause: info.scientific_name || '',
            treatment: uncertain && !isHealthy ? { organic: info.treatment?.organic || '', chemical: '' } : (info.treatment || {}),
            prevention: info.prevention || '',
            fertilizer: info.fertilizer || '',
            inference_ms: raw.inference_ms || 0,
            engine: raw.engine || 'android_onnxruntime:mobilenet_v3_small',
            smart_questions_te: uncertain ? ['ఈ పంట వేసి ఎన్ని రోజులు అవుతోంది?', 'మచ్చలు పెరుగుతున్నాయా?'] : [],
        },
        top_predictions: raw.top_predictions || [],
    };
}
