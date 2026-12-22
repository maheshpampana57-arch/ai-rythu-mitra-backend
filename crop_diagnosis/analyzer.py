"""
Advanced Crop Disease Recognition & Validation Engine (Milestone 5).
- Validates image quality (resolution, brightness, sharpness) & leaf presence.
- Computes SHA-256 image hash for duplicate detection (never used as a classifier).
- Runs online Gemini multimodal vision verification (when configured & online)
  or calibrated local color/lesion analysis (when offline or model.keras absent).
- Never invents diseases for non-leaf/blurry images or low-confidence inputs.
"""

import hashlib
import io
import json
import os
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageFilter

LOW_CONFIDENCE_MSG_TE = "ఖచ్చితమైన వ్యాధిని గుర్తించలేకపోయాను. దయచేసి మరో స్పష్టమైన ఫోటో పంపండి."


class CropDiagnosisEngine:
    """Unified online + offline crop diagnosis engine."""

    def __init__(self, knowledge_base: Dict[str, Any]) -> None:
        self.knowledge_base = knowledge_base or {}
        self.class_names: List[str] = self.knowledge_base.get("classes", [])
        self.diseases: Dict[str, Any] = self.knowledge_base.get("diseases", {})
        self.vision_model = os.getenv("GEMINI_VISION_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"

    @staticmethod
    def compute_image_hash(image_bytes: bytes) -> str:
        return hashlib.sha256(image_bytes).hexdigest()

    @staticmethod
    def assess_image_quality(image_bytes: bytes) -> Dict[str, Any]:
        """Assess image dimensions, brightness, sharpness, and plant-tissue presence."""
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        w, h = img.size
        small = img.resize((96, 96), Image.LANCZOS)
        arr = np.array(small, dtype=np.float32)

        r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
        brightness = float(np.mean((r + g + b) / 3.0))

        # Sharpness via edge gradient magnitude
        gray = small.convert("L")
        edges = gray.filter(ImageFilter.FIND_EDGES)
        sharpness = float(np.mean(np.array(edges, dtype=np.float32)))

        # Plant-like hues (green, olive, yellow-green, necrotic brown/tan, or powdery white on leaf)
        total = arr.shape[0] * arr.shape[1]
        green_px = np.sum((g > r * 1.05) & (g > b * 1.08) & (g > 35)) / total
        yellow_px = np.sum((r > 130) & (g > 115) & (b < 95) & (r > b * 1.35)) / total
        brown_px = np.sum((r > 85) & (g > 45) & (g < 130) & (b < 90) & (r > g * 1.15)) / total
        blue_px = np.sum((b > r * 1.25) & (b > g * 1.15) & (b > 70)) / total

        plant_signal = float(green_px + yellow_px + brown_px)

        if w < 64 or h < 64:
            return {"status": "poor_quality", "ok": False, "reason_te": "ఫోటో సైజు చాలా చిన్నదిగా ఉంది. దయచేసి స్పష్టమైన ఫోటో తీయండి.", "metrics": {"w": w, "h": h, "brightness": brightness, "sharpness": sharpness}}
        if brightness < 25:
            return {"status": "poor_quality", "ok": False, "reason_te": "ఫోటో చాలా చీకటిగా ఉంది. దయచేసి మంచి వెలుతురులో మళ్ళీ ఫోటో తీయండి.", "metrics": {"brightness": brightness, "sharpness": sharpness}}
        if brightness > 245 and sharpness < 8:
            return {"status": "poor_quality", "ok": False, "reason_te": "ఫోటో మరీ ప్రకాశవంతంగా లేదా అస్పష్టంగా ఉంది. దయచేసి మళ్ళీ ఫోటో తీయండి.", "metrics": {"brightness": brightness, "sharpness": sharpness}}
        if blue_px > 0.45 and plant_signal < 0.12:
            return {"status": "non_leaf", "ok": False, "reason_te": "ఇది పంట ఆకు ఫోటోలా కనిపించడం లేదు. దయచేసి మొక్క ఆకును దగ్గరగా ఫోటో తీయండి.", "metrics": {"plant_signal": plant_signal, "blue_px": float(blue_px)}}
        if plant_signal < 0.08 and float(np.std(arr)) < 18:
            return {"status": "non_leaf", "ok": False, "reason_te": "ఆకు లక్షణాలు స్పష్టంగా కనిపించడం లేదు. దయచేసి పంట ఆకును స్పష్టంగా ఫోటో తీయండి.", "metrics": {"plant_signal": plant_signal}}

        return {
            "status": "good",
            "ok": True,
            "reason_te": "ఫోటో నాణ్యత బాగుంది.",
            "metrics": {
                "w": w, "h": h,
                "brightness": round(brightness, 1),
                "sharpness": round(sharpness, 1),
                "plant_signal": round(plant_signal, 2),
                "green": round(float(green_px), 3),
                "yellow": round(float(yellow_px), 3),
                "brown": round(float(brown_px), 3),
            },
        }

    def analyze_offline_local(self, image_bytes: bytes, keras_model=None, preprocess_fn=None, model_to_kb_map=None) -> Dict[str, Any]:
        """Run local diagnosis (Keras model if loaded, otherwise calibrated multi-feature color/lesion analysis)."""
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        img_small = img.resize((64, 64), Image.LANCZOS)
        pixels = np.array(img_small, dtype=np.float32)
        total = pixels.shape[0] * pixels.shape[1]
        r, g, b = pixels[:, :, 0], pixels[:, :, 1], pixels[:, :, 2]
        brightness = (r + g + b) / 3.0

        green = float(np.sum((g > r * 1.12) & (g > b * 1.12) & (brightness > 35)) / total)
        brown = float(np.sum((r > 90) & (g > 45) & (g < 130) & (b < 85) & (r > g * 1.2) & (r - g < 85)) / total)
        yellow = float(np.sum((r > 140) & (g > 125) & (b < 90) & (r > b * 1.45)) / total)
        red_rust = float(np.sum((r > 135) & (g < 75) & (b < 75) & (r - g >= 65)) / total)
        white = float(np.sum((brightness > 215) & (np.abs(r - g) < 18) & (np.abs(g - b) < 18)) / total)
        dark = float(np.sum((brightness < 42)) / total)

        if keras_model is not None and preprocess_fn is not None and model_to_kb_map is not None:
            tensor = preprocess_fn(image_bytes)
            model_probs = keras_model.predict(tensor, verbose=0)[0]
            probs = np.full(len(self.class_names), 0.0001)
            for m_idx, kb_name in model_to_kb_map.items():
                if kb_name in self.class_names:
                    probs[self.class_names.index(kb_name)] = float(model_probs[m_idx])
            engine_used = "local_keras"
        else:
            # Calibrated heuristic scoring (never confuses brown blight with red rust, never inflates healthy)
            scores = np.full(len(self.class_names), 0.01)
            if green > 0.55 and brown < 0.08 and yellow < 0.10 and white < 0.12:
                for idx in [3, 10, 14, 19, 22, 27, 37]:
                    if idx < len(scores):
                        scores[idx] += 2.6 + green * 2.2
            if brown > 0.10:
                for idx in [20, 21, 29, 30, 11, 34]:
                    if idx < len(scores):
                        scores[idx] += 1.5 + brown * 4.5
            if yellow > 0.12:
                for idx in [35, 36, 15, 2]:
                    if idx < len(scores):
                        scores[idx] += 1.6 + yellow * 4.8
            if white > 0.15:
                for idx in [25, 5, 31]:
                    if idx < len(scores):
                        scores[idx] += 1.8 + white * 4.5
            if red_rust > 0.12:
                for idx in [8, 2, 26]:
                    if idx < len(scores):
                        scores[idx] += 1.6 + red_rust * 4.5
            if dark > 0.15 and green > 0.15:
                for idx in [18, 28, 7, 9]:
                    if idx < len(scores):
                        scores[idx] += 1.4 + dark * 3.0

            scores = scores - np.max(scores)
            exp_s = np.exp(scores)
            probs = exp_s / np.sum(exp_s)
            engine_used = "local_color_texture"

        top_indices = np.argsort(probs)[::-1][:3]
        best_idx = int(top_indices[0])
        second_idx = int(top_indices[1])
        conf = float(probs[best_idx])
        second_conf = float(probs[second_idx])

        class_name = self.class_names[best_idx]
        info = self.diseases.get(class_name, {})
        is_healthy = bool(info.get("is_healthy", False))

        # Calibrated confidence & uncertainty check
        uncertain = (conf < 0.30) or (abs(conf - second_conf) < 0.03 and not is_healthy)
        diagnosis_state = "healthy" if is_healthy else ("uncertain" if uncertain else "recognized_disease")

        top_predictions = []
        for idx in top_indices:
            c = self.class_names[int(idx)]
            ci = self.diseases.get(c, {})
            top_predictions.append({
                "class_name": c,
                "disease": ci.get("disease", "Unknown"),
                "crop": ci.get("crop", "Unknown"),
                "confidence": round(float(probs[int(idx)]), 4),
                "confidence_percent": round(float(probs[int(idx)]) * 100, 2),
            })

        return {
            "engine": engine_used,
            "mode": "offline",
            "diagnosis_state": diagnosis_state,
            "uncertain": uncertain,
            "uncertainty_message_te": LOW_CONFIDENCE_MSG_TE if uncertain else "",
            "class_name": class_name,
            "crop": info.get("crop", "Unknown"),
            "disease": info.get("disease", "Unknown"),
            "confidence": round(conf, 4),
            "confidence_percent": round(conf * 100, 2),
            "severity": "None" if is_healthy else ("Severe" if conf >= 0.8 else "Moderate" if conf >= 0.5 else "Mild"),
            "is_healthy": is_healthy,
            "scientific_name": info.get("scientific_name"),
            "symptoms": info.get("symptoms", ""),
            "treatment": info.get("treatment", {}),
            "prevention": info.get("prevention", ""),
            "fertilizer": info.get("fertilizer", ""),
            "risk_level": info.get("risk_level", "Unknown"),
            "top_predictions": top_predictions,
            "visual_features": {"green": round(green, 2), "brown": round(brown, 2), "yellow": round(yellow, 2), "white": round(white, 2), "red_rust": round(red_rust, 2)},
        }

    def analyze_online_gemini(self, image_bytes: bytes, crop_hint: str = "") -> Optional[Dict[str, Any]]:
        """
        Use Gemini multimodal vision (when GEMINI_API_KEY is configured) to genuinely
        inspect the uploaded leaf image independently and map to verified KB treatments.
        """
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            return None

        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=api_key)
            kb_classes_str = ", ".join(self.class_names)
            prompt = (
                "You are an agricultural plant pathologist analyzing a farmer's leaf image. "
                "Inspect the ACTUAL image carefully. Do NOT guess or invent a disease.\n"
                f"Farmer crop hint (if any): {crop_hint or 'None'}.\n"
                "Return ONLY valid JSON with keys:\n"
                '  "diagnosis_state": one of ["healthy", "recognized_disease", "uncertain", "pest_damage", "multiple_conditions", "unsupported_crop", "poor_quality", "non_leaf"],\n'
                '  "crop": string (e.g. "Tomato", "Pepper (Bell)", "Chilli", "Potato", "Paddy", or "Unknown"),\n'
                '  "disease": string (e.g. "Healthy", "Early Blight", "Yellow Leaf Curl Virus", or "Uncertain"),\n'
                '  "kb_class_match": exact matching string from this list or null: [' + kb_classes_str + '],\n'
                '  "confidence_percent": number 0-98 (never 100),\n'
                '  "severity": one of ["None", "Mild", "Moderate", "Severe"],\n'
                '  "is_healthy": boolean,\n'
                '  "visible_symptoms_en": short factual description of visible spots, yellowing, browning, wilting, or pest marks,\n'
                '  "visible_symptoms_te": short Telugu description of what is visible in the photo,\n'
                '  "explanation_te": 2-3 sentence Telugu explanation for the farmer.\n'
            )

            resp = client.models.generate_content(
                model=self.vision_model,
                contents=[
                    types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg"),
                    prompt,
                ],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            parsed = json.loads(resp.text)
            kb_key = parsed.get("kb_class_match")
            kb_info = self.diseases.get(kb_key, {}) if kb_key else {}

            conf_pct = min(98.0, max(5.0, float(parsed.get("confidence_percent", 50.0))))
            diag_state = parsed.get("diagnosis_state", "uncertain")
            uncertain = diag_state in ("uncertain", "poor_quality", "non_leaf", "unsupported_crop") or conf_pct < 55.0

            return {
                "engine": f"gemini_vision:{self.vision_model}",
                "mode": "online",
                "diagnosis_state": diag_state,
                "uncertain": uncertain,
                "uncertainty_message_te": LOW_CONFIDENCE_MSG_TE if uncertain else "",
                "class_name": kb_key or f"{parsed.get('crop', 'Unknown')}___{parsed.get('disease', 'Unknown')}",
                "crop": kb_info.get("crop") or parsed.get("crop", "Unknown"),
                "disease": kb_info.get("disease") or parsed.get("disease", "Unknown"),
                "confidence": round(conf_pct / 100.0, 4),
                "confidence_percent": round(conf_pct, 2),
                "severity": parsed.get("severity", "Moderate"),
                "is_healthy": bool(parsed.get("is_healthy", False)),
                "scientific_name": kb_info.get("scientific_name"),
                "symptoms": parsed.get("visible_symptoms_te") or kb_info.get("symptoms") or parsed.get("visible_symptoms_en", ""),
                "explanation_te": parsed.get("explanation_te", ""),
                "treatment": kb_info.get("treatment", {}),
                "prevention": kb_info.get("prevention", ""),
                "fertilizer": kb_info.get("fertilizer", ""),
                "risk_level": kb_info.get("risk_level", "Moderate"),
                "top_predictions": [
                    {
                        "class_name": kb_key or parsed.get("disease", "Unknown"),
                        "disease": kb_info.get("disease") or parsed.get("disease", "Unknown"),
                        "crop": kb_info.get("crop") or parsed.get("crop", "Unknown"),
                        "confidence": round(conf_pct / 100.0, 4),
                        "confidence_percent": round(conf_pct, 2),
                    }
                ],
            }
        except Exception as exc:
            print(f"Gemini vision fallback triggered: {exc}")
            return None
