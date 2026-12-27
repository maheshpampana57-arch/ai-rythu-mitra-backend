"""
Online Crop Identification & Disease Diagnosis Engine (Milestone 13).
Uses Gemini Vision API for real image-based crop identification and disease
diagnosis, enriched with verified knowledge_base.json data and farmer profile context.
Online-only: never fabricates offline predictions or diagnoses from profile alone.
"""

import hashlib
import io
import json
import os
from typing import Any, Dict, List, Optional

import numpy as np
from PIL import Image, ImageFilter

LOW_CONFIDENCE_MSG_TE = (
    "ఖచ్చితమైన వ్యాధిని గుర్తించలేకపోయాను. దయచేసి స్పష్టమైన సమాచారం ఇవ్వండి లేదా మరో ఫోటో పంపండి."
)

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
    "Mango": "మామిడి",
    "Turmeric": "పసుపు",
    "Apple": "ఆపిల్",
    "Grape": "ద్రాక్ష",
    "Squash": "గుమ్మడి",
    "Unknown": "తెలియని పంట",
}


def format_farmer_context(profile: Optional[Dict[str, Any]]) -> str:
    """Summarize authenticated farmer profile for AI context (supporting context only)."""
    if not profile:
        return "Not provided"
    parts = []
    field_labels = [
        ("farmer_name", "Farmer"),
        ("village", "Village"),
        ("mandal", "Mandal"),
        ("district", "District"),
        ("current_crop", "Reported current crop"),
        ("main_crops", "Main crops"),
        ("land_size", "Land size"),
        ("soil_type", "Soil type"),
        ("irrigation_method", "Irrigation"),
        ("crop_stage", "Crop stage"),
        ("farming_experience", "Experience"),
        ("treatment_preference", "Treatment preference"),
    ]
    for key, label in field_labels:
        val = (profile.get(key) or "").strip()
        if val:
            parts.append(f"{label}: {val}")
    return "; ".join(parts) if parts else "Not provided"


class CropDiagnosisEngine:
    """Online-only three-stage Gemini Vision crop identification & diagnosis engine."""

    def __init__(self, knowledge_base: Dict[str, Any]) -> None:
        self.knowledge_base = knowledge_base or {}
        self.class_names: List[str] = self.knowledge_base.get("classes", [])
        self.diseases: Dict[str, Any] = self.knowledge_base.get("diseases", {})
        self.vision_model = (
            os.getenv("GEMINI_VISION_MODEL", "gemini-3.5-flash-lite").strip()
            or "gemini-3.5-flash-lite"
        )

    @staticmethod
    def compute_image_hash(image_bytes: bytes) -> str:
        return hashlib.sha256(image_bytes).hexdigest()

    @staticmethod
    def _confidence_level_label(conf_pct: float) -> str:
        if conf_pct >= 80:
            return "High"
        if conf_pct >= 55:
            return "Moderate"
        if conf_pct >= 35:
            return "Low"
        return "Uncertain"

    @staticmethod
    def stage1_assess_image_quality(image_bytes: bytes) -> Dict[str, Any]:
        """Stage 1: Check resolution, brightness, sharpness, and basic usability."""
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        w, h = img.size
        small = img.resize((96, 96), Image.LANCZOS)
        arr = np.array(small, dtype=np.float32)

        brightness = float(np.mean(arr))
        edges = small.convert("L").filter(ImageFilter.FIND_EDGES)
        sharpness = float(np.mean(np.array(edges, dtype=np.float32)))

        is_dark = brightness < 52.0
        is_blurry = sharpness < 8.0
        too_small = min(w, h) < 120

        if not is_dark and not is_blurry and not too_small:
            label = "Good"
        elif (is_dark and is_blurry) or too_small:
            label = "Low"
        else:
            label = "Medium"

        return {
            "width": w,
            "height": h,
            "brightness": round(brightness, 1),
            "sharpness": round(sharpness, 2),
            "is_dark": is_dark,
            "is_blurry": is_blurry,
            "quality_label": label,
            "usable_for_crop_id": not too_small,
            "reason_te": (
                "ఫోటో రిజల్యూషన్ చాలా తక్కువగా ఉంది. దయచేసి స్పష్టమైన ఫోటో పంపండి."
                if too_small
                else ""
            ),
        }

    def analyze_online_gemini(
        self,
        image_bytes: bytes,
        quality: Dict[str, Any],
        crop_hint: str = "",
        farmer_profile: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Run real-time online Gemini Vision diagnosis with farmer profile context."""
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            raise RuntimeError("GEMINI_API_KEY is not configured on the server.")

        from google import genai
        from google.genai import types

        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        img.thumbnail((768, 768), Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=84)
        vision_bytes = buf.getvalue()

        client = genai.Client(api_key=api_key, http_options={"timeout": 20000})
        kb_classes_str = ", ".join(self.class_names)
        profile_summary = format_farmer_context(farmer_profile)

        prompt = (
            "You are an expert agricultural diagnostician for Indian farmers (AI Rythu Mitra).\n"
            f"Image quality: {quality['quality_label']} (blurry={quality['is_blurry']}, dark={quality['is_dark']}).\n"
            f"Farmer crop hint: {crop_hint or 'None'}.\n"
            f"Farmer profile context (SUPPORTING CONTEXT ONLY — NEVER diagnose disease solely from profile): {profile_summary}.\n\n"
            "STRICT DIAGNOSTIC RULES:\n"
            "0) FIRST verify whether this image actually shows a plant/crop leaf or stem. If it is a person, selfie, wall, floor, text screenshot, or non-plant object, set diagnosis_state='non_leaf', identified_crop='Unknown', crop_health='Unable to determine', disease='పంట గుర్తించబడలేదు', confidence_percent=0.\n"
            "1) Identify the ACTUAL crop visible in the image (e.g., Rice / Paddy, Maize, Chilli, Tomato, Cotton, Groundnut, Banana, Brinjal, Cabbage, Okra, Potato, Mango, Turmeric). Do NOT default to any crop from the farmer profile if the photo shows a different plant.\n"
            "2) Identify visible disease, pest damage, nutrient deficiency, or Healthy status from the image itself.\n"
            "3) Tailor organic/chemical treatment, irrigation advice, and preventive steps in simple, practical Telugu using the farmer's soil type, irrigation method, crop stage, and treatment preference when relevant. Never invent unsafe or unverified pesticide dosages.\n"
            "4) Return ONLY valid JSON with this exact schema:\n"
            "{\n"
            '  "identified_crop": string,\n'
            '  "crop_confirmed": boolean,\n'
            '  "crop_candidates": [{"crop": string, "confidence_percent": number}],\n'
            '  "crop_health": "Healthy" | "Possible problem detected" | "Unhealthy" | "Unable to determine",\n'
            '  "diagnosis_state": "healthy" | "recognized_disease" | "uncertain" | "pest_damage" | "unsupported_crop" | "non_leaf",\n'
            '  "disease": string,\n'
            '  "scientific_name": string or null,\n'
            '  "kb_class_match": exact string from [' + kb_classes_str + '] or null,\n'
            '  "confidence_percent": number (0 to 96),\n'
            '  "severity": "None" | "Mild" | "Moderate" | "Severe" | "Unknown",\n'
            '  "is_healthy": boolean,\n'
            '  "visible_symptoms_te": string,\n'
            '  "cause_te": string,\n'
            '  "explanation_te": string,\n'
            '  "organic_treatment_te": string,\n'
            '  "chemical_treatment_te": string,\n'
            '  "prevention_te": string,\n'
            '  "irrigation_advice_te": string,\n'
            '  "other_diagnoses": [{"disease": string, "confidence_percent": number, "reason_te": string}],\n'
            '  "smart_questions_te": [string]\n'
            "}"
        )

        last_exc = None
        resp = None
        for attempt in range(2):
            try:
                resp = client.models.generate_content(
                    model=self.vision_model,
                    contents=[types.Part.from_bytes(data=vision_bytes, mime_type="image/jpeg"), prompt],
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.1,
                    ),
                )
                break
            except Exception as exc:
                last_exc = exc
                if attempt == 0:
                    import time
                    time.sleep(0.8)
        if resp is None:
            raise last_exc
        p = json.loads(resp.text)
        kb_key = p.get("kb_class_match")
        kb_info = self.diseases.get(kb_key, {}) if kb_key else {}

        diag_state = p.get("diagnosis_state", "uncertain")
        raw_conf = float(p.get("confidence_percent", 0.0 if diag_state == "non_leaf" else 55.0))
        conf_pct = 0.0 if diag_state == "non_leaf" else min(96.0, max(5.0, raw_conf))
        crop_name = p.get("identified_crop") or kb_info.get("crop") or "Unknown"
        crop_te = CROP_TELUGU_NAMES.get(crop_name, crop_name)
        uncertain = diag_state in ("uncertain", "non_leaf") or conf_pct < 55.0

        crop_candidates = []
        for c in p.get("crop_candidates", [])[:3]:
            cn = c.get("crop", crop_name)
            crop_candidates.append(
                {
                    "crop": cn,
                    "crop_te": CROP_TELUGU_NAMES.get(cn, cn),
                    "confidence_percent": round(float(c.get("confidence_percent", 50)), 1),
                }
            )

        kb_treatment = kb_info.get("treatment", {})
        treatment = {
            "organic": p.get("organic_treatment_te") or kb_treatment.get("organic", ""),
            "chemical": p.get("chemical_treatment_te") or kb_treatment.get("chemical", ""),
            "irrigation": p.get("irrigation_advice_te", ""),
        }

        return {
            "engine": f"gemini_online:{self.vision_model}",
            "mode": "online",
            "identified_crop": crop_name,
            "crop_te": crop_te,
            "crop_confirmed": bool(p.get("crop_confirmed", diag_state != "non_leaf")),
            "crop_candidates": crop_candidates,
            "crop_health": p.get("crop_health", "Possible problem detected"),
            "diagnosis_state": diag_state,
            "uncertain": uncertain,
            "uncertainty_message_te": LOW_CONFIDENCE_MSG_TE if uncertain and diag_state != "non_leaf" else "",
            "class_name": kb_key or f"{crop_name}___{p.get('disease', 'Observation')}",
            "crop": crop_name,
            "disease": kb_info.get("disease") or p.get("disease", "Unknown"),
            "confidence": round(conf_pct / 100.0, 4),
            "confidence_percent": round(conf_pct, 2),
            "confidence_level": self._confidence_level_label(conf_pct),
            "severity": p.get("severity", "Unknown"),
            "is_healthy": bool(p.get("is_healthy", False)),
            "scientific_name": p.get("scientific_name") or kb_info.get("scientific_name"),
            "symptoms": p.get("visible_symptoms_te") or kb_info.get("symptoms", ""),
            "cause": p.get("cause_te") or "",
            "explanation_te": p.get("explanation_te", ""),
            "treatment": treatment,
            "prevention": p.get("prevention_te") or kb_info.get("prevention", ""),
            "fertilizer": kb_info.get("fertilizer", ""),
            "top_predictions": p.get("other_diagnoses", [])[:3],
            "smart_questions_te": p.get("smart_questions_te", [])[:3],
        }

    def run_diagnosis(
        self,
        image_bytes: bytes,
        crop_hint: str = "",
        farmer_profile: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Online-only diagnosis pipeline: Stage 1 quality -> Stage 2/3 Gemini Vision."""
        quality = self.stage1_assess_image_quality(image_bytes)
        if not quality["usable_for_crop_id"]:
            return {
                "stage_completed": 1,
                "image_quality": quality,
                "crop_identification": {
                    "identified_crop": "Unknown",
                    "crop_te": "తెలియదు",
                    "crop_confirmed": False,
                    "crop_candidates": [],
                },
                "prediction": {
                    "engine": "stage1_quality_gate",
                    "mode": "online",
                    "class_name": "low_resolution",
                    "crop": "Unknown",
                    "crop_te": "తెలియదు",
                    "disease": "ఫోటో స్పష్టత సరిపోలేదు",
                    "crop_health": "Unable to determine",
                    "confidence": 0.0,
                    "confidence_percent": 0.0,
                    "confidence_level": "Uncertain",
                    "severity": "Unknown",
                    "is_healthy": False,
                    "diagnosis_state": "uncertain",
                    "uncertain": True,
                    "uncertainty_message_te": quality["reason_te"],
                    "symptoms": quality["reason_te"],
                    "treatment": {},
                    "prevention": "",
                    "smart_questions_te": ["దయచేసి పంట ఆకును స్పష్టంగా ఫోటో తీసి పంపగలరా?"],
                },
                "top_predictions": [],
            }

        result = self.analyze_online_gemini(
            image_bytes=image_bytes,
            quality=quality,
            crop_hint=crop_hint,
            farmer_profile=farmer_profile,
        )
        return {
            "stage_completed": 3,
            "image_quality": quality,
            "crop_identification": {
                "identified_crop": result.get("identified_crop", "Unknown"),
                "crop_te": result.get("crop_te", "తెలియదు"),
                "crop_confirmed": result.get("crop_confirmed", False),
                "crop_candidates": result.get("crop_candidates", []),
            },
            "prediction": result,
            "top_predictions": result.get("top_predictions", []),
        }
