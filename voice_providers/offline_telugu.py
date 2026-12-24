"""
Offline Telugu Agricultural Knowledge & Conversational Assistant (Milestone 10).
Provides genuine offline intent detection, crop knowledge retrieval across 10 Indian crops,
diagnosis explanation, and honest reporting of offline capabilities (no fake Gemini Live claims).
"""

from typing import Any, Dict, List


OFFLINE_CROP_KNOWLEDGE: Dict[str, Dict[str, Any]] = {
    "rice": {
        "crop_te": "వరి (Rice / Paddy)",
        "keywords": ["వరి", "paddy", "rice", "vari", "dhan"],
        "common_issues_te": "అగ్గి తెగులు (Leaf Blast), గోధుమ మచ్చ తెగులు (Brown Spot), పాముపొడ, దోమపోటు.",
        "organic_te": "విత్తన శుద్ధికి ట్రైకోడెర్మా విరిడి వాడవచ్చు; వేప నూనె లేదా వేప కషాయం ప్రారంభ పురుగుల నివారణకు ఉపయోగపడుతుంది.",
        "irrigation_te": "పొలంలో ఎప్పుడూ లోతుగా నీరు నిల్వ ఉంచకుండా అప్పుడప్పుడు ఆరబెట్టి నీరు పెడితే తెగుళ్ళు తగ్గుతాయి.",
    },
    "maize": {
        "crop_te": "మొక్కజొన్న (Maize)",
        "keywords": ["మొక్కజొన్న", "maize", "corn", "mokkajonna"],
        "common_issues_te": "కత్తెర పురుగు (Fall Armyworm — ఆకులపై వరుస రంధ్రాలు), టర్సికం ఆకు ఎండు తెగులు.",
        "organic_te": "కత్తెర పురుగు ప్రారంభ దశలో వేప నూనె లేదా సుడిలో ఇసుక+సున్నం/బవేరియా బాసియానా వంటి జీవ నియంత్రణలు వాడతారు.",
        "irrigation_te": "పూత మరియు గింజ పాలు పోసుకునే దశలలో తేమ తప్పనిసరి; నీరు నిల్వ ఉండకూడదు.",
    },
    "chilli": {
        "crop_te": "మిరప (Chilli)",
        "keywords": ["మిరప", "mirapa", "chilli", "pepper", "mirchi"],
        "common_issues_te": "ఆకు ముడత (తామర/నల్లి పురుగులు), ఆకు మచ్చలు, కాయ కుళ్ళు, వేరు కుళ్ళు.",
        "organic_te": "పసుపు/నీలి జిగురు అట్టలు ఉంచండి; రసం పీల్చే పురుగుల నివారణకు వేప నూనె పిచికారీ చేయవచ్చు.",
        "irrigation_te": "వేరు కుళ్ళు రాకుండా నీరు నిల్వ ఉండనివ్వకండి; డ్రిప్ లేదా బోదెల ద్వారా నీరు ఇవ్వండి.",
    },
    "tomato": {
        "crop_te": "టమాటా (Tomato)",
        "keywords": ["టమాటా", "టమోటా", "tomato", "tamata"],
        "common_issues_te": "ఆకు మాడు (Early/Late Blight), ఆకు మచ్చలు, పసుపు ఆకు ముడత వైరస్ (TYLCV).",
        "organic_te": "వ్యాధి సోకిన కింది ఆకులను తొలగించి పొలం శుభ్రంగా ఉంచండి; తెల్లదోమ నియంత్రణకు వేప నూనె ఉపయోగపడుతుంది.",
        "irrigation_te": "ఆకులు తడవకుండా మొక్క మొదలుకు నీరు ఇవ్వండి.",
    },
    "cotton": {
        "crop_te": "పత్తి (Cotton)",
        "keywords": ["పత్తి", "cotton", "patti"],
        "common_issues_te": "గులాబీ రంగు కాయ తొలుచు పురుగు, తెల్లదోమ, పచ్చదోమ, ఆకు మచ్చలు.",
        "organic_te": "లింగాకర్షక బుట్టలు (Pheromone traps) మరియు వేప ఆధారిత పిచికారీలు పురుగుల గమనికకు సహాయపడతాయి.",
        "irrigation_te": "అధిక నీరు వద్దు; నేల తేమను బట్టి నీరు ఇవ్వండి.",
    },
    "groundnut": {
        "crop_te": "వేరుశనగ (Groundnut)",
        "keywords": ["వేరుశనగ", "groundnut", "peanut", "verusanaga"],
        "common_issues_te": "టిక్కా ఆకు మచ్చ తెగులు, వేరు కుళ్ళు.",
        "organic_te": "పంట మార్పిడి మరియు ట్రైకోడెర్మా విరిడితో విత్తన శుద్ధి వేరు కుళ్ళును తగ్గిస్తుంది.",
        "irrigation_te": "ఊడలు దిగే దశలో నేల తేమ సమతుల్యంగా ఉంచండి.",
    },
    "banana": {
        "crop_te": "అరటి (Banana)",
        "keywords": ["అరటి", "banana", "arati"],
        "common_issues_te": "సిగటోకా ఆకు మచ్చ తెగులు, పనామా ఎండు తెగులు.",
        "organic_te": "ఎండిన, మచ్చలున్న ఆకులను కత్తిరించి పొలం బయట నాశనం చేయండి; నీరు నిల్వ ఉండకూడదు.",
        "irrigation_te": "క్రమం తప్పకుండా తేలికపాటి తడులు ఇవ్వండి.",
    },
    "brinjal": {
        "crop_te": "వంగ / వంకాయ (Brinjal)",
        "keywords": ["వంగ", "వంకాయ", "brinjal", "eggplant", "vankaya"],
        "common_issues_te": "కొమ్మ మరియు కాయ తొలుచు పురుగు, ఆకు రంధ్రాలు (ఎపిలాక్నా బీటిల్), వెర్రి తెగులు.",
        "organic_te": "పురుగు సోకిన కొమ్మలను తుంచి నాశనం చేయండి; వేప నూనె ప్రారంభ నియంత్రణకు ఉపయోగపడుతుంది.",
        "irrigation_te": "నిలకడైన తేమ ఉంచండి, నీరు నిల్వ వద్దండి.",
    },
    "cabbage": {
        "crop_te": "క్యాబేజీ (Cabbage)",
        "keywords": ["క్యాబేజీ", "cabbage"],
        "common_issues_te": "డైమండ్‌బ్యాక్ మాత్ / ఆకు కొరికే పురుగు, నల్ల కుళ్ళు.",
        "organic_te": "ఆకు తినే గొంగళి పురుగులకు బాసిల్లస్ తురింజియెన్సిస్ (Bt) లేదా వేప ఉత్పత్తులు ఉపయోగిస్తారు.",
        "irrigation_te": "సమానంగా నీరు ఇవ్వండి; మరీ ఎక్కువ తడి వద్దు.",
    },
    "okra": {
        "crop_te": "బెండకాయ / గోంగూర (Okra / Roselle)",
        "keywords": ["బెండ", "గోంగూర", "okra", "roselle", "benda", "gongura"],
        "common_issues_te": "పసుపు ఈనెల మొజాయిక్ వైరస్, ఆకు రంధ్రాలు, బూడిద తెగులు.",
        "organic_te": "వైరస్ సోకిన మొక్కలను వెంటనే తీసివేసి, రసం పీల్చే పురుగుల నియంత్రణకు వేప నూనె వాడండి.",
        "irrigation_te": "పూత, కాయ దశలలో క్రమంగా నీరు ఇవ్వండి.",
    },
}


class OfflineTeluguAssistant:
    """Offline intent & local agricultural knowledge assistant."""

    SYMPTOM_KEYWORDS = {
        "yellow": ["pasupu", "yellow", "పసుపు", "mosaic", "curl"],
        "spots": ["machalu", "spots", "మచ్చలు", "blight", "bacterial"],
        "holes": ["రంధ్రాలు", "కొరికి", "పురుగు", "holes", "pest", "worm", "caterpillar"],
        "white": ["thella", "white", "తెల్ల", "mildew", "powdery"],
        "rot": ["kullu", "rot", "కుళ్ళు", "wilt", "ఎండు"],
    }

    def __init__(self, knowledge_base: Dict[str, Any]) -> None:
        self.knowledge_base = knowledge_base or {}
        self.diseases = self.knowledge_base.get("diseases", {})

    def _detect_crop(self, text: str) -> Dict[str, Any] | None:
        t = (text or "").lower()
        for key, info in OFFLINE_CROP_KNOWLEDGE.items():
            if any(kw.lower() in t for kw in info["keywords"]):
                return {"key": key, **info}
        return None

    def reply(self, user_text: str) -> Dict[str, Any]:
        """Generate an offline Telugu response from local agricultural knowledge."""
        text = (user_text or "").strip().lower()

        if any(w in text for w in ["ఇంటర్నెట్ లేదు", "internet", "offline", "ఆఫ్‌లైన్", "సహాయం చేయగలవా"]):
            return {
                "mode": "offline_local",
                "intent": "offline_capability",
                "open_camera_suggested": False,
                "telugu_text": (
                    "అవును రైతు గారూ! ప్రస్తుతం ఇంటర్నెట్ లేకపోయినా నా దగ్గర ఉన్న లోకల్ పంట సమాచారం ఆధారంగా "
                    "వరి, మొక్కజొన్న, మిరప, టమాటా, పత్తి, వేరుశనగ, అరటి, వంగ, క్యాబేజీ, బెండ పంటలకు సహాయం చేయగలను. "
                    "మీరు ఆకు ఫోటో కూడా తీసి చూపించవచ్చు."
                ),
                "matched_diseases": [],
            }

        crop_match = self._detect_crop(text)
        has_symptom = any(
            kw in text for group in self.SYMPTOM_KEYWORDS.values() for kw in group
        ) or any(w in text for w in ["photo", "camera", "చూపించ", "ఫోటో", "కెమెరా", "leaf", "ఆకు", "సమస్య"])

        if crop_match and has_symptom:
            return {
                "mode": "offline_local",
                "intent": "crop_symptom_guidance",
                "open_camera_suggested": True,
                "telugu_text": (
                    f"సరే రైతు గారూ! మీ {crop_match['crop_te']} పంట సమస్యను పరిశీలిద్దాం. "
                    f"సాధారణంగా కనిపించే సమస్యలు: {crop_match['common_issues_te']} "
                    f"దయచేసి ప్రభావితమైన ఆకు ఫోటో పంపండి — లోకల్‌గా పరిశీలించి మరిన్ని వివరాలు చెబుతాను."
                ),
                "matched_diseases": [crop_match["common_issues_te"]],
            }

        if crop_match:
            if any(w in text for w in ["నీరు", "irrigation", "నీటి", "water"]):
                ans = f"{crop_match['crop_te']} నీటి యాజమాన్యం: {crop_match['irrigation_te']}"
            elif any(w in text for w in ["మందు", "సేంద్రియ", "organic", "నివారణ", "treatment"]):
                ans = (
                    f"{crop_match['crop_te']} సహజ నివారణ: {crop_match['organic_te']} "
                    "రసాయన మందుల కోసం వ్యాధి నిర్ధారణ తర్వాత నమోదైన లేబుల్ మరియు వ్యవసాయ అధికారి సలహా పాటించండి."
                )
            else:
                ans = (
                    f"{crop_match['crop_te']} లో ప్రధాన సమస్యలు: {crop_match['common_issues_te']} "
                    f"సంరక్షణ: {crop_match['organic_te']}"
                )
            return {
                "mode": "offline_local",
                "intent": "crop_general_guidance",
                "open_camera_suggested": False,
                "telugu_text": ans,
                "matched_diseases": [],
            }

        if has_symptom:
            return {
                "mode": "offline_local",
                "intent": "symptom_request_photo",
                "open_camera_suggested": True,
                "telugu_text": (
                    "సరే రైతు గారూ! ఆకులపై మచ్చలు లేదా రంగు మార్పులకు కారణం తెలుసుకోవడానికి "
                    "దయచేసి ఆ ఆకును దగ్గరగా ఫోటో తీసి పంపండి. లోకల్ విశ్లేషణతో సహాయం చేస్తాను."
                ),
                "matched_diseases": [],
            }

        return {
            "mode": "offline_local",
            "intent": "general_offline",
            "open_camera_suggested": False,
            "telugu_text": (
                "రైతు గారూ, ప్రస్తుతం ఆఫ్‌లైన్ మోడ్‌లో ఉన్నాము. మీరు మీ పంట పేరు మరియు సమస్యను ఇక్కడ టైప్ చేయండి, "
                "లేదా 'పంట పరీక్ష' ట్యాబ్‌లో కెమెరా/గ్యాలరీ ద్వారా ఆకు ఫోటో పంపండి."
            ),
            "matched_diseases": [],
        }

    def explain_diagnosis_telugu(self, prediction: Dict[str, Any]) -> str:
        """Convert a CropDoc prediction dict into clear spoken Telugu."""
        crop = prediction.get("crop_te") or prediction.get("crop", "పంట")
        disease = prediction.get("disease", "తెలియని సమస్య")
        conf = prediction.get("confidence_percent", 0)
        is_healthy = prediction.get("is_healthy", False)
        severity = prediction.get("severity", "Moderate")
        prevention = prediction.get("prevention", "")

        if is_healthy:
            return (
                f"శుభవార్త రైతు గారూ! మీ {crop} ఆకు ఆరోగ్యంగా ఉంది "
                f"({conf}% నిర్ధారణ). ఇదే విధంగా సరైన నీరు మరియు పోషకాలు అందిస్తూ ఉండండి."
            )

        if prediction.get("uncertain"):
            return prediction.get("uncertainty_message_te") or (
                f"రైతు గారూ, {crop} లో {disease} లక్షణాలు కనిపిస్తున్నాయి కానీ ఖచ్చితమైన నిర్ధారణకు "
                "మరో స్పష్టమైన ఫోటో లేదా వ్యవసాయ అధికారి సలహా అవసరం."
            )

        treatment = prediction.get("treatment", {})
        org = treatment.get("organic", []) if isinstance(treatment, dict) else []
        first_step = f"సేంద్రియ నివారణగా {org[0]} వాడవచ్చు. " if org else ""

        return (
            f"రైతు గారూ, మీ {crop} ఆకులో '{disease}' లక్షణాలు కనిపిస్తున్నాయి "
            f"({conf}% నిర్ధారణ, తీవ్రత: {severity}). "
            f"{first_step}"
            f"{('జాగ్రత్తగా: ' + prevention) if prevention else ''}"
        ).strip()
