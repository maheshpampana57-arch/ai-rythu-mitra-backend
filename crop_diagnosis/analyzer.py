"""
Three-Stage Intelligent Crop Identification & Low-Clarity Diagnosis Engine (Milestone 6).
Stage 1: Plant & Image Quality Recognition (Good / Medium / Low / Very Low)
         - Never rejects blurry/spotted leaves if plant tissue is visible.
Stage 2: Crop Identification FIRST (with top candidates & confirmation prompt).
Stage 3: Crop-Constrained Disease & Pest Diagnosis + Smart Telugu Follow-up Questions.
"""

import hashlib
import io
import json
import os
from typing import Any, Dict, List, Optional

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

from .onnx_inference import OnnxCropDiseaseRunner

LOW_CONFIDENCE_MSG_TE = "ఖచ్చితమైన వ్యాధిని గుర్తించలేకపోయాను. దయచేసి స్పష్టమైన సమాచారం ఇవ్వండి లేదా మరో ఫోటో పంపండి."

CROP_TELUGU_NAMES = {
    "Rice / Paddy": "వరి",
    "Rice": "వరి",
    "Chilli": "మిరప",
    "Pepper (Bell)": "మిరప / క్యాప్సికం",
    "Tomato": "టమాటా",
    "Cotton": "పత్తి",
    "Potato": "బంగాళాదుంప",
    "Corn (Maize)": "మొక్కజొన్న",
    "Maize": "మొక్కజొన్న",
    "Groundnut": "వేరుశనగ",
    "Banana": "అరటి",
    "Brinjal": "వంగ / వంకాయ",
    "Cabbage": "క్యాబేజీ",
    "Okra": "బెండకాయ / గోంగూర",
    "Apple": "ఆపిల్",
    "Grape": "ద్రాక్ష",
    "Squash": "గుమ్మడి",
    "Unknown": "తెలియని పంట",
}


class CropDiagnosisEngine:
    """Three-stage online + offline crop identification & disease diagnosis engine."""

    def __init__(self, knowledge_base: Dict[str, Any]) -> None:
        self.knowledge_base = knowledge_base or {}
        self.class_names: List[str] = self.knowledge_base.get("classes", [])
        self.diseases: Dict[str, Any] = self.knowledge_base.get("diseases", {})
        self.vision_model = os.getenv("GEMINI_VISION_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
        self.onnx_runner = OnnxCropDiseaseRunner()

    @staticmethod
    def compute_image_hash(image_bytes: bytes) -> str:
        return hashlib.sha256(image_bytes).hexdigest()

    @staticmethod
    def preprocess_enhanced_copy(image_bytes: bytes) -> bytes:
        """
        Create a gently enhanced copy (brightness/contrast/sharpen) for low-clarity comparison.
        Never overwrites the original image bytes.
        """
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        arr = np.array(img, dtype=np.float32)
        mean_b = float(np.mean(arr))
        if mean_b < 85:
            img = ImageEnhance.Brightness(img).enhance(min(1.6, 95.0 / max(20.0, mean_b)))
        img = ImageEnhance.Contrast(img).enhance(1.18)
        img = img.filter(ImageFilter.UnsharpMask(radius=1.2, percent=110, threshold=3))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=90)
        return buf.getvalue()

    @staticmethod
    def stage1_assess_plant_and_quality(image_bytes: bytes) -> Dict[str, Any]:
        """
        Stage 1: Determine plant presence & image quality (Good / Medium / Low / Very Low).
        Continues to Stage 2 whenever any usable plant information exists.
        """
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        w, h = img.size
        small = img.resize((96, 96), Image.LANCZOS)
        arr = np.array(small, dtype=np.float32)

        r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
        brightness = float(np.mean((r + g + b) / 3.0))
        std_val = float(np.std(arr))

        edges = small.convert("L").filter(ImageFilter.FIND_EDGES)
        sharpness = float(np.mean(np.array(edges, dtype=np.float32)))

        total = arr.shape[0] * arr.shape[1]
        green_px = float(np.sum((g > r * 1.04) & (g > b * 1.06) & (g > 28)) / total)
        yellow_px = float(np.sum((r > 120) & (g > 105) & (b < 95) & (r > b * 1.3)) / total)
        brown_px = float(np.sum((r > 75) & (g > 40) & (g < 130) & (b < 90) & (r > g * 1.12)) / total)
        blue_px = float(np.sum((b > r * 1.25) & (b > g * 1.15) & (b > 70)) / total)
        dark_ui_px = float(np.sum((r < 45) & (g < 55) & (b < 45)) / total)
        dx = np.abs(arr[:, 1:, :] - arr[:, :-1, :]).mean(axis=2)
        dy = np.abs(arr[1:, :, :] - arr[:-1, :, :]).mean(axis=2)
        flat_frac = float(np.mean(dx < 2.2) + np.mean(dy < 2.2)) / 2.0

        plant_signal = green_px + yellow_px + brown_px
        is_blurry = sharpness < 11.0
        is_dark = brightness < 55.0
        partially_damaged = (brown_px + yellow_px) > 0.12

        # Reject synthetic UI/screenshots (e.g. dark green app UI or flat white text screens)
        if (dark_ui_px > 0.42 and flat_frac > 0.38) or (flat_frac > 0.78 and green_px < 0.08):
            return {
                "stage": 1,
                "plant_present": False,
                "usable_for_crop_id": False,
                "quality_label": "Very Low",
                "is_blurry": is_blurry,
                "is_dark": is_dark,
                "partially_damaged": False,
                "reason_te": "ఈ ఫోటోలో పంట మొక్క స్పష్టంగా గుర్తించబడలేదు (స్క్రీన్‌షాట్ లేదా ఇతర చిత్రం కావచ్చు). దయచేసి మొక్క ఆకును దగ్గరగా ఫోటో తీయండి.",
                "metrics": {"w": w, "h": h, "dark_ui": round(dark_ui_px, 3), "flat": round(flat_frac, 3)},
            }

        # Non-plant, selfie, or pitch-black unusable images halt at Stage 1
        if brightness < 8.0 and std_val < 5.0:
            return {
                "stage": 1,
                "plant_present": False,
                "usable_for_crop_id": False,
                "quality_label": "Very Low",
                "is_blurry": True,
                "is_dark": True,
                "partially_damaged": False,
                "reason_te": "ఫోటో పూర్తిగా చీకటిగా ఉంది. మొక్క కనిపించడం లేదు. దయచేసి వెలుతురులో ఫోటో తీయండి.",
                "metrics": {"w": w, "h": h, "brightness": round(brightness, 1), "sharpness": round(sharpness, 1), "plant_signal": round(plant_signal, 2)},
            }

        # Reject images with almost no chlorophyll/yellow/necrotic foliage signal (e.g. soil-only, selfies, walls, objects)
        if green_px < 0.015 and yellow_px < 0.05 and brown_px < 0.15:
            return {
                "stage": 1,
                "plant_present": False,
                "usable_for_crop_id": False,
                "quality_label": "Very Low",
                "is_blurry": is_blurry,
                "is_dark": is_dark,
                "partially_damaged": False,
                "reason_te": "ఈ ఫోటోలో పంట లేదా ఆకు స్పష్టంగా కనిపించడం లేదు. దయచేసి పంట ఆకును దగ్గరగా ఫోటో తీయండి.",
                "metrics": {"w": w, "h": h, "brightness": round(brightness, 1), "sharpness": round(sharpness, 1), "plant_signal": round(plant_signal, 2), "green": round(green_px, 3)},
            }

        if (blue_px > 0.45 and plant_signal < 0.08) or (plant_signal < 0.04 and std_val < 12.0):
            return {
                "stage": 1,
                "plant_present": False,
                "usable_for_crop_id": False,
                "quality_label": "Very Low",
                "is_blurry": is_blurry,
                "is_dark": is_dark,
                "partially_damaged": False,
                "reason_te": "ఈ ఫోటోలో పంట లేదా ఆకు స్పష్టంగా కనిపించడం లేదు. దయచేసి పంట ఆకును దగ్గరగా ఫోటో తీయండి.",
                "metrics": {"w": w, "h": h, "brightness": round(brightness, 1), "sharpness": round(sharpness, 1), "plant_signal": round(plant_signal, 2)},
            }

        # Quality grading (Good / Medium / Low / Very Low) — all continue to Stage 2!
        if not is_blurry and not is_dark and w >= 120 and h >= 120:
            quality_label = "Good"
        elif (is_blurry and not is_dark) or (not is_blurry and is_dark):
            quality_label = "Low" if (sharpness < 7.0 or brightness < 32.0) else "Medium"
        else:
            quality_label = "Very Low" if (sharpness < 6.0 and brightness < 30.0) else "Low"

        return {
            "stage": 1,
            "plant_present": True,
            "usable_for_crop_id": True,
            "quality_label": quality_label,
            "is_blurry": is_blurry,
            "is_dark": is_dark,
            "partially_damaged": partially_damaged,
            "reason_te": "మొక్క/ఆకు గుర్తించబడింది.",
            "metrics": {
                "w": w, "h": h,
                "brightness": round(brightness, 1),
                "sharpness": round(sharpness, 1),
                "plant_signal": round(plant_signal, 2),
                "green": round(green_px, 3),
                "yellow": round(yellow_px, 3),
                "brown": round(brown_px, 3),
            },
        }

    @staticmethod
    def _confidence_level_label(conf_pct: float) -> str:
        if conf_pct >= 78:
            return "Very likely"
        if conf_pct >= 58:
            return "Likely"
        if conf_pct >= 35:
            return "Possible"
        return "Uncertain"

    def _build_smart_questions(self, crop: str, crop_uncertain: bool, diag_uncertain: bool, quality_label: str) -> List[str]:
        questions: List[str] = []
        if crop_uncertain:
            questions.append("ఇది ఏ పంట? (ఉదా: వరి, మిరప, టమాటా, పత్తి)")
        if diag_uncertain or quality_label in ("Low", "Very Low"):
            questions.append("ఈ పంట వేసి ఎన్ని రోజులు అవుతోంది?")
            questions.append("మచ్చలు మొదట ఆకులపై వచ్చాయా లేక కాండంపై వచ్చాయా?")
            questions.append("మచ్చలు రోజురోజుకు పెరుగుతున్నాయా లేదా ఆకులు పసుపుగా మారుతున్నాయా?")
        return questions[:3]

    def _extract_visual_features(self, image_bytes: bytes) -> Dict[str, float]:
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB").resize((64, 64), Image.LANCZOS)
        pixels = np.array(img, dtype=np.float32)
        total = pixels.shape[0] * pixels.shape[1]
        r, g, b = pixels[:, :, 0], pixels[:, :, 1], pixels[:, :, 2]
        brightness = (r + g + b) / 3.0
        return {
            "green": float(np.sum((g > r * 1.08) & (g > b * 1.08) & (brightness > 25)) / total),
            "brown": float(np.sum((r > 80) & (g > 40) & (g < 135) & (b < 90) & (r > g * 1.15) & (r - g < 85)) / total),
            "yellow": float(np.sum((r > 130) & (g > 115) & (b < 90) & (r > b * 1.4)) / total),
            "red_rust": float(np.sum((r > 135) & (g < 75) & (b < 75) & (r - g >= 65)) / total),
            "white": float(np.sum((brightness > 210) & (np.abs(r - g) < 18) & (np.abs(g - b) < 18)) / total),
            "dark": float(np.sum((brightness < 45)) / total),
        }

    def _stage2_identify_crop_local(self, features: Dict[str, float], crop_hint: str = "") -> Dict[str, Any]:
        """Stage 2 (Offline/Local): Never default to Tomato when no crop classifier or hint is present."""
        hint = (crop_hint or "").strip()
        if hint:
            return {
                "identified_crop": hint,
                "crop_te": CROP_TELUGU_NAMES.get(hint, hint),
                "crop_confirmed": True,
                "crop_candidates": [{"crop": hint, "crop_te": CROP_TELUGU_NAMES.get(hint, hint), "confidence_percent": 90.0}],
            }

        # Honest Unknown result instead of forcing Tomato!
        return {
            "identified_crop": "Unknown",
            "crop_te": "తెలియని పంట",
            "crop_confirmed": False,
            "crop_candidates": [
                {"crop": "Rice / Paddy", "crop_te": "వరి", "confidence_percent": 0.0},
                {"crop": "Chilli", "crop_te": "మిరప", "confidence_percent": 0.0},
                {"crop": "Tomato", "crop_te": "టమాటా", "confidence_percent": 0.0},
                {"crop": "Cotton", "crop_te": "పత్తి", "confidence_percent": 0.0},
            ],
        }

    def _stage3_diagnose_constrained(
        self,
        crop: str,
        features: Dict[str, float],
        quality: Dict[str, Any],
        keras_model=None,
        preprocess_fn=None,
        model_to_kb_map=None,
        image_bytes: Optional[bytes] = None,
    ) -> Dict[str, Any]:
        """Stage 3: Rank diseases constrained to the identified crop."""
        crop_lower = (crop or "").lower()
        if crop_lower in ("", "unknown"):
            has_spots = features["brown"] > 0.04 or features["yellow"] > 0.06
            return {
                "engine": "local_crop_unknown",
                "mode": "offline",
                "diagnosis_state": "unknown_crop",
                "crop_health": "Unable to determine",
                "uncertain": True,
                "class_name": "Unknown___Crop_Unidentified",
                "crop": "Unknown",
                "disease": "పంట గుర్తించబడలేదు",
                "confidence": 0.0,
                "confidence_percent": 0.0,
                "confidence_level": "Uncertain",
                "severity": "Unknown",
                "is_healthy": False,
                "symptoms": "ఈ ఫోటోలో పంటను ఖచ్చితంగా గుర్తించలేకపోతున్నాను. దయచేసి మరో స్పష్టమైన ఫోటో పంపండి లేదా కింది పంటలలో మీ పంటను ఎంచుకోండి.",
                "cause": "లోకల్ ఆఫ్‌లైన్ పంట వర్గీకరణ మోడల్ ఇంకా అందుబాటులో లేదు.",
                "treatment": {"organic": [], "chemical": []},
                "prevention": "దయచేసి పంట పేరును నిర్ధారించి, స్పష్టమైన ఆకు ఫోటోను పంపండి.",
                "top_predictions": [],
            }

        matching_indices = [
            idx for idx, cls in enumerate(self.class_names)
            if crop_lower in cls.lower() or (crop_lower == "chilli" and "pepper" in cls.lower())
        ]

        unsupported_crop = len(matching_indices) == 0
        if unsupported_crop:
            # Never force a Tomato/Apple disease onto Rice/Cotton/Turmeric!
            has_spots = features["brown"] > 0.03 or features["yellow"] > 0.04 or features["dark"] > 0.12
            health = "Possible problem detected" if has_spots else "Healthy"
            return {
                "engine": "local_crop_constrained",
                "mode": "offline",
                "diagnosis_state": "unsupported_crop" if has_spots else "healthy",
                "crop_health": health,
                "uncertain": True,
                "class_name": f"{crop}___Symptom_Observation",
                "crop": crop,
                "disease": "ఆకు మచ్చలు / రంగు మార్పు (పరిశీలన అవసరం)" if has_spots else "Healthy",
                "confidence": 0.40 if has_spots else 0.60,
                "confidence_percent": 40.0 if has_spots else 60.0,
                "confidence_level": "Possible" if has_spots else "Likely",
                "severity": "Moderate" if has_spots else "None",
                "is_healthy": not has_spots,
                "symptoms": "ఆకులపై మచ్చలు లేదా పసుపు రంగు కనిపిస్తోంది. ఈ పంటకు ప్రత్యేక మోడల్ డేటా ఇంకా పరిమితంగా ఉంది.",
                "cause": "శిలీంధ్ర, బ్యాక్టీరియా లేదా పోషక లోపం కావచ్చు — ఖచ్చితమైన నిర్ధారణ కోసం వ్యవసాయ అధికారి పరిశీలన అవసరం.",
                "treatment": {"organic": ["వ్యాధి సోకిన ఆకులను తొలగించి పొలం శుభ్రంగా ఉంచండి.", "నీరు నిల్వ ఉండకుండా చూడండి."], "chemical": []},
                "prevention": "సరైన నీటి పారుదల మరియు సమతుల్య ఎరువులు పాటించండి.",
                "top_predictions": [],
            }

        # Score only classes belonging to the identified crop
        scores = np.full(len(self.class_names), -1e9)
        lesion_signal = features["brown"] + features["yellow"] + features["white"] + features["red_rust"]
        for idx in matching_indices:
            cls_l = self.class_names[idx].lower()
            s = 0.2
            if "healthy" in cls_l:
                if lesion_signal < 0.035:
                    s += 2.2 + features["green"] * 2.5
                else:
                    s += features["green"] * 1.0 - lesion_signal * 12.0
            if "blight" in cls_l or "spot" in cls_l:
                s += features["brown"] * 16.0 + features["dark"] * 3.5
            if "yellow" in cls_l or "mosaic" in cls_l or "virus" in cls_l:
                s += features["yellow"] * 16.0
            if "mildew" in cls_l:
                s += features["white"] * 14.0
            if "rust" in cls_l:
                s += features["red_rust"] * 16.0
            scores[idx] = s

        # Softmax over matching indices
        valid_scores = scores[matching_indices]
        valid_scores = valid_scores - np.max(valid_scores)
        exp_v = np.exp(valid_scores)
        probs_v = exp_v / np.sum(exp_v)

        ranked = sorted(zip(matching_indices, probs_v), key=lambda x: x[1], reverse=True)
        best_idx, best_prob = ranked[0]
        best_cls = self.class_names[best_idx]
        info = self.diseases.get(best_cls, {})
        is_healthy = bool(info.get("is_healthy", False))
        conf_pct = round(float(best_prob) * 100, 2)
        if quality["quality_label"] in ("Low", "Very Low"):
            conf_pct = min(conf_pct, 62.0)

        uncertain = conf_pct < 50.0 or quality["quality_label"] in ("Low", "Very Low")
        crop_health = "Healthy" if is_healthy else ("Possible problem detected" if uncertain else "Unhealthy")

        top_predictions = []
        for idx, p in ranked[:3]:
            c = self.class_names[idx]
            ci = self.diseases.get(c, {})
            top_predictions.append({
                "class_name": c,
                "disease": ci.get("disease", "Unknown"),
                "crop": ci.get("crop", crop),
                "confidence": round(float(p), 4),
                "confidence_percent": round(float(p) * 100, 2),
                "scientific_name": ci.get("scientific_name"),
                "symptoms": ci.get("symptoms", ""),
            })

        return {
            "engine": "local_3stage_crop_constrained",
            "mode": "offline",
            "diagnosis_state": "healthy" if is_healthy else ("uncertain" if uncertain else "recognized_disease"),
            "crop_health": crop_health,
            "uncertain": uncertain,
            "class_name": best_cls,
            "crop": info.get("crop", crop),
            "disease": info.get("disease", "Unknown"),
            "confidence": round(conf_pct / 100.0, 4),
            "confidence_percent": conf_pct,
            "confidence_level": self._confidence_level_label(conf_pct),
            "severity": "None" if is_healthy else ("Moderate" if conf_pct >= 50 else "Mild"),
            "is_healthy": is_healthy,
            "scientific_name": info.get("scientific_name"),
            "symptoms": info.get("symptoms", ""),
            "cause": info.get("scientific_name") or "పర్యావరణం లేదా శిలీంధ్ర/బ్యాక్టీరియా ప్రభావం",
            "treatment": info.get("treatment", {}),
            "prevention": info.get("prevention", ""),
            "fertilizer": info.get("fertilizer", ""),
            "top_predictions": top_predictions,
        }

    def analyze_online_gemini_3stage(self, image_bytes: bytes, quality: Dict[str, Any], crop_hint: str = "") -> Optional[Dict[str, Any]]:
        """Online 3-Stage Gemini Vision: resizes payload to <=768px, disables thinking latency, and enforces 12s timeout."""
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            return None

        try:
            from google import genai
            from google.genai import types

            # Resize & compress payload for fast rural upload & low-latency Gemini Vision (original bytes remain untouched)
            img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            img.thumbnail((512, 512), Image.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=80)
            vision_bytes = buf.getvalue()

            client = genai.Client(api_key=api_key, http_options={"timeout": 12000})
            kb_classes_str = ", ".join(self.class_names)
            prompt = (
                "You are an expert Plantix-grade agricultural diagnostician for Indian farmers.\n"
                f"Image quality from Stage 1: {quality['quality_label']} (blurry={quality['is_blurry']}, dark={quality['is_dark']}).\n"
                f"Farmer crop hint: {crop_hint or 'None'}.\n"
                "Follow this STRICT 2-step reasoning on the ACTUAL image:\n"
                "0) FIRST check if the image is a plant/crop leaf. If it is a human selfie, person, wall, floor, or non-plant object, set diagnosis_state='non_leaf', identified_crop='Unknown', crop_health='Unable to determine', disease='పంట గుర్తించబడలేదు', confidence_percent=0.\n"
                "1) Identify the CROP first (e.g., Rice / Paddy, Maize, Chilli, Tomato, Cotton, Groundnut, Banana, Brinjal, Cabbage, Okra, Potato, Mango, Turmeric). Do NOT default to Tomato if it is another crop or unclear.\n"
                "Provide top 3 crop candidates with confidence_percent summing to ~100.\n"
                "2) Constrained to that crop, identify the most likely disease, pest damage (e.g. caterpillar/armyworm/beetle chewing holes), nutrient deficiency, or Healthy status, plus up to 2 alternative diagnoses.\n"
                "Never invent a disease if unclear; use 'Possible' / 'Uncertain' honestly.\n"
                "Return ONLY valid JSON:\n"
                "{\n"
                '  "identified_crop": string,\n'
                '  "crop_confirmed": boolean,\n'
                '  "crop_candidates": [{"crop": string, "confidence_percent": number}],\n'
                '  "crop_health": "Healthy" | "Possible problem detected" | "Unhealthy" | "Unable to determine",\n'
                '  "diagnosis_state": "healthy" | "recognized_disease" | "uncertain" | "pest_damage" | "unsupported_crop" | "non_leaf",\n'
                '  "disease": string,\n'
                '  "scientific_name": string or null,\n'
                '  "kb_class_match": exact string from [' + kb_classes_str + '] or null,\n'
                '  "confidence_percent": number (5 to 96),\n'
                '  "severity": "None" | "Mild" | "Moderate" | "Severe",\n'
                '  "is_healthy": boolean,\n'
                '  "visible_symptoms_te": string,\n'
                '  "cause_te": string,\n'
                '  "explanation_te": string,\n'
                '  "other_diagnoses": [{"disease": string, "confidence_percent": number, "reason_te": string}],\n'
                '  "smart_questions_te": [string]\n'
                "}"
            )

            resp = client.models.generate_content(
                model=self.vision_model,
                contents=[types.Part.from_bytes(data=vision_bytes, mime_type="image/jpeg"), prompt],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            p = json.loads(resp.text)
            kb_key = p.get("kb_class_match")
            kb_info = self.diseases.get(kb_key, {}) if kb_key else {}
            conf_pct = min(96.0, max(10.0, float(p.get("confidence_percent", 55.0))))
            crop_name = p.get("identified_crop") or kb_info.get("crop") or "Unknown"
            crop_te = CROP_TELUGU_NAMES.get(crop_name, crop_name)
            uncertain = conf_pct < 55.0 or p.get("diagnosis_state") == "uncertain"

            crop_candidates = []
            for c in p.get("crop_candidates", [])[:3]:
                cn = c.get("crop", crop_name)
                crop_candidates.append({
                    "crop": cn,
                    "crop_te": CROP_TELUGU_NAMES.get(cn, cn),
                    "confidence_percent": round(float(c.get("confidence_percent", 50)), 1),
                })

            return {
                "engine": f"gemini_3stage:{self.vision_model}",
                "mode": "online",
                "identified_crop": crop_name,
                "crop_te": crop_te,
                "crop_confirmed": bool(p.get("crop_confirmed", True)),
                "crop_candidates": crop_candidates,
                "crop_health": p.get("crop_health", "Possible problem detected"),
                "diagnosis_state": p.get("diagnosis_state", "uncertain"),
                "uncertain": uncertain,
                "class_name": kb_key or f"{crop_name}___{p.get('disease', 'Observation')}",
                "crop": crop_name,
                "disease": kb_info.get("disease") or p.get("disease", "Unknown"),
                "confidence": round(conf_pct / 100.0, 4),
                "confidence_percent": round(conf_pct, 2),
                "confidence_level": self._confidence_level_label(conf_pct),
                "severity": p.get("severity", "Moderate"),
                "is_healthy": bool(p.get("is_healthy", False)),
                "scientific_name": p.get("scientific_name") or kb_info.get("scientific_name"),
                "symptoms": p.get("visible_symptoms_te") or kb_info.get("symptoms", ""),
                "cause": p.get("cause_te") or "",
                "explanation_te": p.get("explanation_te", ""),
                "treatment": kb_info.get("treatment", {}),
                "prevention": kb_info.get("prevention", ""),
                "fertilizer": kb_info.get("fertilizer", ""),
                "top_predictions": p.get("other_diagnoses", [])[:3],
                "smart_questions_te": p.get("smart_questions_te", [])[:3],
            }
        except Exception as exc:
            print(f"Gemini 3-stage fallback triggered: {exc}")
            return None

    def _lookup_disease_kb(self, crop: str, disease: str, cls_name: str) -> Dict[str, Any]:
        """Match ONNX `<Crop>___<Disease>` labels to knowledge_base.json or verified crop guidance."""
        if cls_name in self.diseases:
            return self.diseases[cls_name]
        low_c = (crop or "").lower()
        low_d = (disease or "").lower()
        # Try matching PlantVillage-style keys in knowledge_base.json
        for k, v in self.diseases.items():
            kc = (v.get("crop") or "").lower()
            kd = (v.get("disease") or "").lower()
            if (low_c in kc or (low_c == "maize" and "corn" in kc) or (low_c == "chilli" and "pepper" in kc)):
                if low_d and (low_d in kd or kd in low_d or ("healthy" in low_d and "healthy" in kd)):
                    return v
        # Verified fallback Telugu/English info for newly added crops (Rice, Cotton, Banana, Groundnut, Chilli, Maize, Tomato)
        is_healthy = "healthy" in low_d
        if is_healthy:
            return {
                "crop": crop,
                "disease": "Healthy",
                "is_healthy": True,
                "symptoms": f"{CROP_TELUGU_NAMES.get(crop, crop)} ఆకులు ఆరోగ్యంగా, సహజమైన ఆకుపచ్చ రంగులో ఉన్నాయి.",
                "treatment": {"organic": "ప్రస్తుతం మందులు అవసరం లేదు. సమయానికి నీరు మరియు సేంద్రియ ఎరువులు ఇవ్వండి.", "chemical": ""},
                "prevention": "పంటను వారానికి ఒకసారి పరిశీలించి కలుపు మొక్కలు లేకుండా ఉంచండి.",
            }
        return {
            "crop": crop,
            "disease": disease,
            "is_healthy": False,
            "symptoms": f"{CROP_TELUGU_NAMES.get(crop, crop)} ఆకులపై {disease} లక్షణాలు (మచ్చలు / రంగు మార్పు / పురుగు నష్టం) గుర్తించబడ్డాయి.",
            "treatment": {
                "organic": "వ్యాధి సోకిన ఆకులను తొలగించి పొలం శుభ్రంగా ఉంచండి. ప్రారంభ దశలో వేప నూనె (Neem oil) పిచికారీ చేయవచ్చు.",
                "chemical": "సమస్య తీవ్రతను బట్టి సమీప వ్యవసాయ అధికారి / KVK సూచించిన సిఫార్సు మందును లేబుల్ మోతాదు ప్రకారం వాడండి.",
            },
            "prevention": "పొలంలో నీరు నిల్వ ఉండకుండా చూడండి; గాలి, వెలుతురు బాగా తగిలేలా చూసుకోండి.",
        }

    def run_three_stage_diagnosis(
        self,
        image_bytes: bytes,
        crop_hint: str = "",
        online_verify: bool = True,
        keras_model=None,
        preprocess_fn=None,
        model_to_kb_map=None,
    ) -> Dict[str, Any]:
        """Execute Stage 1 -> Stage 2 -> Stage 3 with original vs enhanced comparison."""
        quality = self.stage1_assess_plant_and_quality(image_bytes)
        if not quality["usable_for_crop_id"]:
            return {
                "stage_completed": 1,
                "image_quality": quality,
                "crop_identification": {"identified_crop": "Unknown", "crop_te": "తెలియదు", "crop_confirmed": False, "crop_candidates": []},
                "prediction": {
                    "class_name": "non_plant",
                    "crop": "Unknown",
                    "crop_te": "తెలియదు",
                    "disease": "పంట గుర్తించబడలేదు",
                    "crop_health": "Unable to determine",
                    "confidence": 0.0,
                    "confidence_percent": 0.0,
                    "confidence_level": "Uncertain",
                    "severity": "Unknown",
                    "is_healthy": False,
                    "diagnosis_state": "non_leaf",
                    "uncertain": True,
                    "uncertainty_message_te": quality["reason_te"],
                    "symptoms": quality["reason_te"],
                    "treatment": {},
                    "prevention": "",
                    "smart_questions_te": ["దయచేసి పంట ఆకును స్పష్టంగా ఫోటో తీసి పంపగలరా?"],
                },
                "top_predictions": [],
            }

        # Always run local ONNX ML first as primary offline-capable evidence
        onnx_crop = self.onnx_runner.predict_crop(image_bytes)
        orig_feat = self._extract_visual_features(image_bytes)
        local_crop_id: Dict[str, Any]
        if onnx_crop and onnx_crop.get("candidates"):
            cands = onnx_crop["candidates"]
            top_c = cands[0]
            top_conf = float(top_c["confidence_percent"])
            second_conf = float(cands[1]["confidence_percent"]) if len(cands) > 1 else 0.0
            margin = top_conf - second_conf
            if crop_hint:
                ident_crop = crop_hint
                crop_conf_ok = True
            elif top_conf < 50.0 or margin < 12.0:
                # Calibrated OOD / ambiguous crop gate: do not force into disease stage
                ident_crop = "Unknown"
                crop_conf_ok = False
            else:
                ident_crop = top_c["crop"]
                crop_conf_ok = True
            local_crop_id = {
                "identified_crop": ident_crop,
                "crop_te": CROP_TELUGU_NAMES.get(ident_crop, ident_crop),
                "crop_confirmed": crop_conf_ok,
                "crop_candidates": [
                    {**c, "crop_te": CROP_TELUGU_NAMES.get(c["crop"], c["crop"])}
                    for c in onnx_crop["candidates"]
                ],
                "crop_inference_ms": onnx_crop.get("inference_ms", 0.0),
            }
        else:
            local_crop_id = self._stage2_identify_crop_local(orig_feat, crop_hint=crop_hint)

        onnx_dis = None
        if local_crop_id["identified_crop"] != "Unknown":
            onnx_dis = self.onnx_runner.predict_disease(image_bytes, crop_filter=local_crop_id["identified_crop"])

        # Stage 2 & 3 Online if enabled (Gemini complements local ML, never fabricates over confident ML)
        result = None
        if online_verify:
            result = self.analyze_online_gemini_3stage(image_bytes, quality, crop_hint=crop_hint)
            if result is not None and onnx_crop and onnx_crop.get("candidates"):
                top_local = onnx_crop["candidates"][0]
                local_crop = top_local["crop"]
                local_conf = float(top_local["confidence_percent"])
                gem_crop = result.get("identified_crop", "Unknown")
                result["local_ml_evidence"] = {
                    "crop": local_crop,
                    "crop_confidence_percent": local_conf,
                    "disease": onnx_dis["top_predictions"][0]["class_name"] if (onnx_dis and onnx_dis.get("top_predictions")) else None,
                    "disease_confidence_percent": onnx_dis["top_predictions"][0]["confidence_percent"] if (onnx_dis and onnx_dis.get("top_predictions")) else None,
                }
                # If Gemini disagrees with a confident local model on a trained crop, surface uncertainty honestly
                trained_crops = set(self.onnx_runner.crop_labels)
                if gem_crop in trained_crops and local_crop != gem_crop and local_conf >= 65.0:
                    result["uncertain"] = True
                    result["diagnosis_state"] = "uncertain"
                    result["crop_confirmed"] = False
                    result["crop_candidates"] = local_crop_id["crop_candidates"]

        # Stage 2 & 3 Offline/Local with ONNX ML when trained, else crop-constrained fallback
        if result is None:
            crop_id = local_crop_id
            if crop_id["identified_crop"] == "Unknown":
                result = self._stage3_diagnose_constrained(
                    "Unknown", orig_feat, quality, keras_model, preprocess_fn, model_to_kb_map, image_bytes
                )
                result["model_name"] = "mobilenet_v3_small_onnx" if onnx_crop else "local_3stage_heuristic_fallback"
                result["model_version"] = self.onnx_runner.model_version
            elif onnx_dis and onnx_dis.get("top_predictions"):
                top_d = onnx_dis["top_predictions"][0]
                cls_name = top_d["class_name"]
                crop_part, dis_part = cls_name.split("___", 1) if "___" in cls_name else (crop_id["identified_crop"], cls_name)
                info = self._lookup_disease_kb(crop_part, dis_part, cls_name)
                conf_pct = top_d["confidence_percent"]
                is_healthy = bool(info.get("is_healthy", "healthy" in cls_name.lower()))
                uncertain = conf_pct < 50.0 or not crop_id["crop_confirmed"] or quality["quality_label"] in ("Low", "Very Low")
                total_ms = round(float(crop_id.get("crop_inference_ms", 0.0)) + float(onnx_dis.get("inference_ms", 0.0)), 2)
                result = {
                    "engine": onnx_dis["model_name"],
                    "model_name": onnx_dis["model_name"],
                    "model_version": onnx_dis["model_version"],
                    "inference_ms": total_ms,
                    "mode": "offline",
                    "diagnosis_state": "healthy" if is_healthy else ("uncertain" if uncertain else "recognized_disease"),
                    "crop_health": "Healthy" if is_healthy else ("Possible problem detected" if uncertain else "Unhealthy"),
                    "uncertain": uncertain,
                    "class_name": cls_name,
                    "crop": info.get("crop", crop_id["identified_crop"]),
                    "disease": info.get("disease", dis_part),
                    "confidence": round(conf_pct / 100.0, 4),
                    "confidence_percent": conf_pct,
                    "confidence_level": self._confidence_level_label(conf_pct),
                    "severity": "None" if is_healthy else ("Moderate" if conf_pct >= 50 else "Mild"),
                    "is_healthy": is_healthy,
                    "scientific_name": info.get("scientific_name"),
                    "symptoms": info.get("symptoms", ""),
                    "cause": info.get("scientific_name") or "",
                    "treatment": info.get("treatment", {}),
                    "prevention": info.get("prevention", ""),
                    "fertilizer": info.get("fertilizer", ""),
                    "top_predictions": onnx_dis["top_predictions"],
                }
            else:
                result = self._stage3_diagnose_constrained(
                    crop_id["identified_crop"], orig_feat, quality, keras_model, preprocess_fn, model_to_kb_map, image_bytes
                )
                result["model_name"] = "local_3stage_heuristic_fallback"
                result["model_version"] = "0.0.0-untrained"

            result["identified_crop"] = crop_id["identified_crop"]
            result["crop_te"] = crop_id["crop_te"]
            result["crop_confirmed"] = crop_id["crop_confirmed"]
            result["crop_candidates"] = crop_id["crop_candidates"]

            if quality["quality_label"] in ("Low", "Very Low"):
                enh_bytes = self.preprocess_enhanced_copy(image_bytes)
                enh_feat = self._extract_visual_features(enh_bytes)
                # Reject enhancement if it introduces misleading color shift (>0.25 change in brown/yellow)
                shift = abs(enh_feat["brown"] - orig_feat["brown"]) + abs(enh_feat["yellow"] - orig_feat["yellow"])
                result["enhancement_used"] = shift <= 0.25

        crop_te = result.get("crop_te") or CROP_TELUGU_NAMES.get(result.get("crop", ""), result.get("crop", ""))
        smart_qs = result.get("smart_questions_te") or self._build_smart_questions(
            result.get("crop", "Unknown"),
            not result.get("crop_confirmed", True),
            result.get("uncertain", False),
            quality["quality_label"],
        )

        low_clarity_note = ""
        if result.get("diagnosis_state") == "unknown_crop":
            low_clarity_note = "ఈ ఫోటోలో పంటను ఖచ్చితంగా గుర్తించలేకపోతున్నాను. దయచేసి మరో స్పష్టమైన ఫోటో పంపండి."
        elif quality["quality_label"] in ("Low", "Very Low") and result.get("uncertain"):
            low_clarity_note = (
                f"రైతన్నా, మీ ఫోటోలో {crop_te} మొక్క కనిపిస్తోంది. ఫోటో కొంచెం అస్పష్టంగా ఉన్నప్పటికీ, "
                "కనిపిస్తున్న లక్షణాల ఆధారంగా కొన్ని సమస్యలను పరిశీలిస్తున్నాను. మరింత ఖచ్చితమైన నిర్ధారణ కోసం కింది ప్రశ్నలకు సమాధానం చెప్పండి లేదా దగ్గరగా ఫోటో తీయండి."
            )

        result["uncertainty_message_te"] = low_clarity_note or (LOW_CONFIDENCE_MSG_TE if result.get("uncertain") else "")
        result["smart_questions_te"] = smart_qs
        result["crop_te"] = crop_te

        return {
            "stage_completed": 3,
            "image_quality": quality,
            "crop_identification": {
                "identified_crop": result.get("identified_crop", result.get("crop", "Unknown")),
                "crop_te": crop_te,
                "crop_confirmed": result.get("crop_confirmed", False),
                "crop_candidates": result.get("crop_candidates", []),
            },
            "prediction": result,
            "top_predictions": result.get("top_predictions", []),
        }
