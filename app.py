"""
CropDoc AI — FastAPI Backend
Single-process, low-memory crop disease detection server.
Serves static frontend + provides /predict API endpoint.
"""

import os
import json
import io
import asyncio
import numpy as np
from dotenv import load_dotenv
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel
from typing import Any, Dict, List, Optional

from crop_diagnosis import (
    CropDiagnosisEngine,
    FarmerHistoryStore,
    ReferenceVideoService,
    get_crop_lifecycle,
    plan_next_crop,
)
from voice_ws import init_voice_router, router as voice_router

load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

# ──────────────────────────────────────────
# Configuration
# ──────────────────────────────────────────
MODEL_PATH = os.path.join(os.path.dirname(__file__), "model.keras")
KB_PATH = os.path.join(os.path.dirname(__file__), "knowledge_base.json")
IMG_SIZE = (224, 224)
MAX_FILE_SIZE = 5 * 1024 * 1024  # 5MB max upload

# The 8 classes the trained model outputs (in order)
MODEL_CLASS_NAMES = [
    "Pepper__bell___Bacterial_spot",
    "Pepper__bell___healthy",
    "Potato___Early_blight",
    "Potato___Late_blight",
    "Potato___healthy",
    "Tomato_Early_blight",
    "Tomato_Late_blight",
    "Tomato_healthy"
]

# ──────────────────────────────────────────
# Load Knowledge Base
# ──────────────────────────────────────────
with open(KB_PATH, "r", encoding="utf-8") as f:
    knowledge_base = json.load(f)

CLASS_NAMES = knowledge_base["classes"]
DISEASE_INFO = knowledge_base["diseases"]

diagnosis_engine = CropDiagnosisEngine(knowledge_base)
history_store = FarmerHistoryStore()
video_service = ReferenceVideoService(history_store)

# ──────────────────────────────────────────
# Load TensorFlow Model (lazy, once at startup)
# ──────────────────────────────────────────
model = None

def load_model():
    """Load model lazily to reduce startup memory if model doesn't exist."""
    global model
    if model is not None:
        return model
    
    if not os.path.exists(MODEL_PATH):
        print(f"⚠️  Model file not found at {MODEL_PATH}")
        print("   Run `python create_model.py` to generate a demo model.")
        return None
    
    try:
        import tensorflow as tf
        # Limit TensorFlow memory usage
        tf.config.set_visible_devices([], 'GPU')
        os.environ['TF_CPP_MIN_LOG_LEVEL'] = '3'
        
        model = tf.keras.models.load_model(MODEL_PATH)
        print(f"✅ Model loaded successfully from {MODEL_PATH}")
        print(f"   Input shape: {model.input_shape}")
        print(f"   Output classes: {model.output_shape[-1]}")
        return model
    except Exception as e:
        print(f"❌ Error loading model: {e}")
        return None

# ──────────────────────────────────────────
# FastAPI App
# ──────────────────────────────────────────
app = FastAPI(
    title="CropDoc AI",
    description="Crop Disease Detection API",
    version="1.0.0"
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ──────────────────────────────────────────
# Image Preprocessing
# ──────────────────────────────────────────
def preprocess_image(image_bytes: bytes) -> np.ndarray:
    """Resize image for model input. No /255 normalization — preprocess_input is baked into the model."""
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    img = img.resize(IMG_SIZE, Image.LANCZOS)
    arr = np.array(img, dtype=np.float32)
    return np.expand_dims(arr, axis=0)  # (1, 224, 224, 3)

# Map model's 8 output classes to 38-class knowledge base
MODEL_TO_KB_MAP = {
    0: "Pepper_bell___Bacterial_spot",
    1: "Pepper_bell___healthy",
    2: "Potato___Early_blight",
    3: "Potato___Late_blight",
    4: "Potato___healthy",
    5: "Tomato___Early_blight",
    6: "Tomato___Late_blight",
    7: "Tomato___healthy"
}

def get_severity(confidence: float) -> str:
    """Estimate severity from model confidence."""
    if confidence >= 0.90:
        return "Severe"
    elif confidence >= 0.75:
        return "Moderate"
    elif confidence >= 0.50:
        return "Mild"
    else:
        return "Low"

# ──────────────────────────────────────────
# API Routes
# ──────────────────────────────────────────
@app.get("/api/ping")
async def ping():
    """Ultra-lightweight connectivity and latency probe for rural/low-bandwidth clients."""
    return {"ok": True}

@app.get("/api/health")
async def health_check():
    """Health check endpoint."""
    return {
        "status": "ok",
        "model_loaded": model is not None or diagnosis_engine.onnx_runner.disease_sess is not None,
        "onnx_status": diagnosis_engine.onnx_runner.status(),
    }

@app.get("/api/classes")
async def get_classes():
    """Return list of detectable classes."""
    return {"classes": CLASS_NAMES, "count": len(CLASS_NAMES)}


def analyze_image_colors(image_bytes: bytes) -> dict:
    """
    Prototype: Analyze leaf image colors to produce disease predictions.
    Counts green, brown, yellow, red, white, and dark pixels.
    """
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    img = img.resize((64, 64), Image.LANCZOS)  # small for speed
    pixels = np.array(img, dtype=np.float32)

    total = pixels.shape[0] * pixels.shape[1]
    r, g, b = pixels[:,:,0], pixels[:,:,1], pixels[:,:,2]
    brightness = (r + g + b) / 3

    green = np.sum((g > r * 1.2) & (g > b * 1.2) & (brightness > 40)) / total
    brown = np.sum((r > 100) & (g > 60) & (g < 120) & (b < 80) & (r > g)) / total
    yellow = np.sum((r > 140) & (g > 120) & (b < 80) & (r > b * 1.5)) / total
    red = np.sum((r > 120) & (g < 90) & (b < 90)) / total
    white = np.sum((brightness > 220)) / total
    dark = np.sum((brightness < 40)) / total
    orange = np.sum((r > 150) & (g > 80) & (g < 140) & (b < 80)) / total

    avg_r, avg_g, avg_b = float(np.mean(r)), float(np.mean(g)), float(np.mean(b))

    return {
        "green": float(green), "brown": float(brown), "yellow": float(yellow),
        "red": float(red), "white": float(white), "dark": float(dark),
        "orange": float(orange),
        "avg_r": avg_r, "avg_g": avg_g, "avg_b": avg_b,
        "variance": float(np.sqrt((avg_r - avg_g)**2 + (avg_g - avg_b)**2 + (avg_r - avg_b)**2))
    }


def color_to_scores(colors: dict) -> np.ndarray:
    """Map color analysis to class probabilities."""
    scores = np.full(38, 0.001)

    # Green = healthy
    if colors["green"] > 0.35:
        healthy_map = {3: 0.20, 4: 0.10, 6: 0.12, 10: 0.15, 14: 0.12,
                       17: 0.12, 19: 0.15, 22: 0.14, 23: 0.08, 24: 0.08,
                       27: 0.12, 37: 0.18}
        for idx, val in healthy_map.items():
            scores[idx] += val
        if colors["green"] > 0.50:
            pick = [3, 10, 14, 19, 22, 37][int(colors["avg_g"]) % 6]
            scores[pick] += 0.40

    # Brown = blight/rot
    if colors["brown"] > 0.08:
        blight_map = {0: 2.5, 1: 3.0, 11: 2.8, 20: 3.5, 21: 3.2,
                      29: 3.8, 30: 3.5, 34: 2.5, 32: 2.2}
        for idx, m in blight_map.items():
            scores[idx] += colors["brown"] * m

    # Yellow = virus
    if colors["yellow"] > 0.10:
        virus_map = {2: 2.5, 15: 3.0, 35: 4.0, 36: 3.2, 8: 2.0}
        for idx, m in virus_map.items():
            scores[idx] += colors["yellow"] * m

    # Red = rust
    if colors["red"] > 0.08:
        rust_map = {2: 3.0, 8: 4.0, 26: 2.5, 16: 2.0}
        for idx, m in rust_map.items():
            scores[idx] += colors["red"] * m

    # White = mildew
    if colors["white"] > 0.12:
        mildew_map = {5: 3.5, 25: 4.0, 31: 2.5}
        for idx, m in mildew_map.items():
            scores[idx] += colors["white"] * m

    # Dark spots = bacterial
    if colors["dark"] > 0.15 and colors["green"] > 0.15:
        bact_map = {7: 0.15, 9: 0.12, 12: 0.10, 13: 0.12,
                    28: 0.18, 18: 0.15, 33: 0.12}
        for idx, val in bact_map.items():
            scores[idx] += val

    # Orange = rust/blight
    if colors["orange"] > 0.08:
        orange_map = {2: 3.0, 8: 3.5, 15: 2.5, 9: 2.0}
        for idx, m in orange_map.items():
            scores[idx] += colors["orange"] * m

    # Image signature for consistency
    seed = int(colors["avg_r"] * 17 + colors["avg_g"] * 31 + colors["avg_b"] * 47) % 38
    scores[seed] += 0.08

    # Softmax
    scores = scores - np.max(scores)
    exp_scores = np.exp(scores)
    probs = exp_scores / np.sum(exp_scores)
    return probs


@app.post("/predict")
async def predict(
    file: UploadFile = File(...),
    farmer_id: str = Form("default_farmer"),
    crop_hint: str = Form(""),
    online_verify: bool = Form(True),
    compact: bool = Form(False),
):
    """
    Three-Stage Plantix-Style Crop Diagnosis:
    Stage 1: Plant & Image Quality Recognition (continues on low clarity if plant visible).
    Stage 2: Crop Identification FIRST (with top candidates & confirmation prompt).
    Stage 3: Crop-Constrained Disease & Pest Diagnosis + Smart Telugu Questions.
    """
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image (JPEG, PNG, etc.)")

    image_bytes = await file.read()
    if len(image_bytes) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail=f"File too large. Maximum size is {MAX_FILE_SIZE // (1024*1024)}MB")

    try:
        with Image.open(io.BytesIO(image_bytes)) as _probe:
            _probe.verify()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid or corrupted image file")

    image_hash = diagnosis_engine.compute_image_hash(image_bytes)
    current_model = load_model()

    try:
        try:
            pipeline_out = await asyncio.wait_for(
                asyncio.to_thread(
                    diagnosis_engine.run_three_stage_diagnosis,
                    image_bytes=image_bytes,
                    crop_hint=crop_hint,
                    online_verify=online_verify,
                    keras_model=current_model,
                    preprocess_fn=preprocess_image,
                    model_to_kb_map=MODEL_TO_KB_MAP,
                ),
                timeout=16.0,
            )
        except asyncio.TimeoutError:
            pipeline_out = diagnosis_engine.run_three_stage_diagnosis(
                image_bytes=image_bytes,
                crop_hint=crop_hint,
                online_verify=False,
                keras_model=current_model,
                preprocess_fn=preprocess_image,
                model_to_kb_map=MODEL_TO_KB_MAP,
            )
        result = pipeline_out["prediction"]
        quality = pipeline_out["image_quality"]
        crop_id = pipeline_out["crop_identification"]

        comparison = history_store.compare_with_previous(
            farmer_id=farmer_id,
            crop=result.get("crop", "Unknown"),
            new_disease=result.get("disease", "Unknown"),
            new_severity=result.get("severity", "Moderate"),
            is_healthy=result.get("is_healthy", False),
        )

        if compact:
            return JSONResponse(
                content={
                    "success": True,
                    "mode": result.get("mode", "online"),
                    "compact": True,
                    "image_hash": image_hash,
                    "image_quality": quality,
                    "crop_identification": crop_id,
                    "comparison": comparison,
                    "prediction": {
                        **result,
                        "comparison": comparison,
                    },
                    "top_predictions": pipeline_out.get("top_predictions", []),
                }
            )

        response = {
            "success": True,
            "mode": result.get("mode", "online"),
            "engine": result.get("engine"),
            "stage_completed": pipeline_out.get("stage_completed", 3),
            "image_hash": image_hash,
            "image_quality": quality,
            "crop_identification": crop_id,
            "comparison": comparison,
            "prediction": {
                **result,
                "comparison": comparison,
            },
            "top_predictions": pipeline_out.get("top_predictions", []),
        }
        return JSONResponse(content=response)

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Prediction failed: {str(e)}")


class RefineDiagnosisRequest(BaseModel):
    confirmed_crop: str
    symptoms_notes: str = ""
    yellowing: bool = False
    spots_spreading: bool = False


@app.post("/api/diagnosis/refine")
async def refine_diagnosis(payload: RefineDiagnosisRequest):
    """Refine crop-constrained diagnosis when the farmer confirms the crop or answers smart questions."""
    features = {
        "green": 0.25 if not payload.yellowing else 0.15,
        "brown": 0.28 if payload.spots_spreading else 0.14,
        "yellow": 0.30 if payload.yellowing else 0.06,
        "red_rust": 0.05,
        "white": 0.04,
        "dark": 0.18 if payload.spots_spreading else 0.08,
    }
    quality = {"quality_label": "Medium", "is_blurry": False, "is_dark": False}
    refined = diagnosis_engine._stage3_diagnose_constrained(
        crop=payload.confirmed_crop,
        features=features,
        quality=quality,
    )
    refined["identified_crop"] = payload.confirmed_crop
    refined["crop_confirmed"] = True
    refined["crop_candidates"] = [{"crop": payload.confirmed_crop, "confidence_percent": 100.0}]
    refined["smart_questions_te"] = []
    return {"success": True, "prediction": refined, "top_predictions": refined.get("top_predictions", [])}


class SaveDiagnosisRequest(BaseModel):
    farmer_id: str = "default_farmer"
    image_hash: str = ""
    image_ref: str = ""
    prediction: Dict[str, Any]
    mode: str = "online"


class SyncHistoryRequest(BaseModel):
    farmer_id: str = "default_farmer"
    records: List[Dict[str, Any]] = []


class TreatmentChoiceRequest(BaseModel):
    record_id: int
    selected_treatment: str
    follow_up_notes: str = ""


@app.post("/api/diagnosis/save")
async def save_diagnosis(payload: SaveDiagnosisRequest):
    rec_id = history_store.save_diagnosis(
        farmer_id=payload.farmer_id,
        image_hash=payload.image_hash,
        prediction=payload.prediction,
        image_ref=payload.image_ref,
        mode=payload.mode,
    )
    return {"success": True, "id": rec_id}


@app.get("/api/diagnosis/history")
async def get_diagnosis_history(
    farmer_id: str = Query("default_farmer"),
    crop: Optional[str] = Query(None),
    limit: int = Query(20, ge=1, le=100),
):
    items = history_store.get_history(farmer_id=farmer_id, crop=crop, limit=limit)
    return {"farmer_id": farmer_id, "count": len(items), "history": items}


@app.post("/api/diagnosis/sync")
async def sync_offline_history(payload: SyncHistoryRequest):
    saved_ids = []
    for rec in payload.records:
        pred = rec.get("prediction") or rec
        rec_id = history_store.save_diagnosis(
            farmer_id=payload.farmer_id,
            image_hash=rec.get("image_hash", ""),
            prediction=pred,
            image_ref=rec.get("image_ref", "offline_sync"),
            mode="offline_synced",
            created_at=rec.get("saved_at"),
        )
        saved_ids.append(rec_id)
    return {"success": True, "synced_count": len(saved_ids), "ids": saved_ids}


@app.post("/api/diagnosis/treatment-choice")
async def update_treatment_choice(payload: TreatmentChoiceRequest):
    ok = history_store.update_treatment_choice(
        record_id=payload.record_id,
        selected_treatment=payload.selected_treatment,
        follow_up_notes=payload.follow_up_notes,
    )
    return {"success": ok}


@app.get("/api/diagnosis/videos")
async def get_reference_videos(
    crop: str = Query(...),
    disease: str = Query(...),
    online: bool = Query(True),
):
    return video_service.get_videos_for_diagnosis(crop=crop, disease=disease, online=online, limit=3)


class NextCropRequest(BaseModel):
    previous_crop: str = "Tomato"
    soil_type: str = "Red/Loam"
    water_availability: str = "Medium"
    season: str = "Kharif"


class CropProfileRequest(BaseModel):
    farmer_id: str = "default_farmer"
    crop_name: str = ""
    variety: str = ""
    sowing_date: str = ""
    field_size: str = ""
    soil_type: str = ""
    irrigation_method: str = ""
    current_stage: str = ""
    location_district: str = ""


@app.get("/api/advisory/lifecycle")
async def advisory_lifecycle(crop: str = Query("Tomato")):
    return get_crop_lifecycle(crop)


@app.post("/api/advisory/next-crop")
async def advisory_next_crop(payload: NextCropRequest):
    return plan_next_crop(
        previous_crop=payload.previous_crop,
        soil_type=payload.soil_type,
        water_availability=payload.water_availability,
        season=payload.season,
    )


@app.get("/api/profile/crop")
async def get_crop_profile(farmer_id: str = Query("default_farmer")):
    return history_store.get_crop_profile(farmer_id)


@app.post("/api/profile/crop")
async def save_crop_profile(payload: CropProfileRequest):
    history_store.save_crop_profile(payload.farmer_id, payload.model_dump())
    return {"success": True, "profile": history_store.get_crop_profile(payload.farmer_id)}

# ──────────────────────────────────────────
# Serve Static Files & SPA Fallback
# ──────────────────────────────────────────
STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")

@app.get("/")
async def serve_root():
    """Serve the main AI Rythu Mitra live voice assistant."""
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))

@app.get("/cropdoc")
async def serve_cropdoc_legacy():
    """Serve the original CropDoc standalone page for backward compatibility."""
    legacy_path = os.path.join(STATIC_DIR, "cropdoc.html")
    if os.path.exists(legacy_path):
        return FileResponse(legacy_path)
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))

@app.get("/knowledge_base.json")
async def serve_knowledge_base():
    """Serve knowledge base at root for offline caching."""
    return FileResponse(KB_PATH, media_type="application/json")

@app.get("/sw.js")
async def serve_service_worker():
    """Serve service worker from root scope for PWA."""
    return FileResponse(
        os.path.join(STATIC_DIR, "sw.js"),
        media_type="application/javascript",
        headers={"Service-Worker-Allowed": "/"}
    )

# Mount static files (CSS, JS, models, manifest, etc.)
init_voice_router(knowledge_base)
app.include_router(voice_router)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# ──────────────────────────────────────────
# Startup Event
# ──────────────────────────────────────────
@app.on_event("startup")
async def startup_event():
    """Load model at startup to avoid first-request delay."""
    print("🌱 CropDoc AI starting up...")
    print(f"   Knowledge base: {len(CLASS_NAMES)} classes loaded")
    load_model()
    print("🚀 Server ready!")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=False, workers=1)
