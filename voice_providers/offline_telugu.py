"""
Offline Telugu Rule-Based Agricultural Assistant.
Provides honest, local, zero-network guidance using the cached knowledge base.
Never pretends to be Gemini Live when offline.
"""

from typing import Any, Dict, List


class OfflineTeluguAssistant:
    """Local rule-based Telugu assistant for offline mode."""

    CROP_KEYWORDS = {
        "mirapa": ["Pepper", "mirapa", "chilli", "మిరప", "mirchi"],
        "tomato": ["Tomato", "tomato", "టమోటా", "టమాట"],
        "potato": ["Potato", "potato", "బంగాళాదుంప", "ఆలూ"],
        "rice": ["Rice", "వరి", "paddy"],
        "cotton": ["Cotton", "పత్తి"],
    }

    SYMPTOM_KEYWORDS = {
        "yellow": ["pasupu", "yellow", "పసుపు", "mosaic", "curl"],
        "spots": ["machalu", "spots", "మచ్చలు", "blight", "bacterial"],
        "white": ["thella", "white", "తెల్ల", "mildew", "powdery"],
        "rot": ["kullu", "rot", "కుళ్ళు", "blight"],
    }

    def __init__(self, knowledge_base: Dict[str, Any]) -> None:
        self.knowledge_base = knowledge_base or {}
        self.diseases = self.knowledge_base.get("diseases", {})

    def reply(self, user_text: str) -> Dict[str, Any]:
        """Generate an honest local Telugu response and suggest camera if symptoms match."""
        text = (user_text or "").strip().lower()

        wants_camera = any(
            kw in text
            for group in self.SYMPTOM_KEYWORDS.values()
            for kw in group
        ) or any(w in text for w in ["photo", "camera", "చూపించ", "ఫోటో", "కెమెరా", "leaf", "ఆకు"])

        matched_entries: List[Dict[str, Any]] = []
        for crop_group, kws in self.CROP_KEYWORDS.items():
            if any(k.lower() in text for k in kws):
                for key, info in self.diseases.items():
                    if crop_group in key.lower() or (info.get("crop", "").lower() in [k.lower() for k in kws]):
                        matched_entries.append({"key": key, "info": info})
                        if len(matched_entries) >= 2:
                            break

        if wants_camera:
            return {
                "mode": "offline_local",
                "open_camera_suggested": True,
                "telugu_text": (
                    "అవునా రైతు గారూ! ఆ ఆకును స్పష్టంగా ఫోటో తీసి నాకు చూపించండి. "
                    "ప్రస్తుతం ఇంటర్నెట్ లేదు కాబట్టి, మన లోకల్ CropDoc మోడల్‌తో ఆకును పరీక్షించి చెబుతాను."
                ),
                "matched_diseases": [m["info"].get("disease") for m in matched_entries],
            }

        if matched_entries:
            first = matched_entries[0]["info"]
            return {
                "mode": "offline_local",
                "open_camera_suggested": False,
                "telugu_text": (
                    f"మీరు {first.get('crop', 'పంట')} గురించి అడిగారు. "
                    f"ప్రస్తుతం ఆఫ్‌లైన్ మోడ్‌లో ఉన్నాము. ఆకు ఫోటో తీస్తే {first.get('disease', 'వ్యాధి')} వంటి సమస్యలను లోకల్‌గా పరీక్షించగలను."
                ),
                "matched_diseases": [m["info"].get("disease") for m in matched_entries],
            }

        return {
            "mode": "offline_local",
            "open_camera_suggested": False,
            "telugu_text": (
                "రైతు గారూ, ప్రస్తుతం ఇంటర్నెట్ కనెక్షన్ లేదు (ఆఫ్‌లైన్ మోడ్). "
                "లైవ్ జెమినీ వాయిస్ సహాయం కోసం ఇంటర్నెట్ అవసరం, కానీ మీరు కెమెరాతో ఆకు ఫోటో తీసి లోకల్‌గా వ్యాధి నిర్ధారణ చేసుకోవచ్చు."
            ),
            "matched_diseases": [],
        }

    def explain_diagnosis_telugu(self, prediction: Dict[str, Any]) -> str:
        """Convert a CropDoc prediction dict into clear spoken Telugu."""
        crop = prediction.get("crop", "పంట")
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

        treatment = prediction.get("treatment", {})
        chem = treatment.get("chemical", []) if isinstance(treatment, dict) else []
        org = treatment.get("organic", []) if isinstance(treatment, dict) else []
        first_step = ""
        if org:
            first_step = f"సేంద్రియ నివారణగా {org[0]} వాడవచ్చు. "
        elif chem:
            first_step = f"నివారణగా {chem[0]} పిచికారీ చేయవచ్చు. "

        return (
            f"రైతు గారూ, మీ {crop} ఆకులో '{disease}' లక్షణాలు కనిపిస్తున్నాయి "
            f"({conf}% నిర్ధారణ, తీవ్రత: {severity}). "
            f"{first_step}"
            f"{('జాగ్రత్తగా: ' + prevention) if prevention else ''}"
        ).strip()
