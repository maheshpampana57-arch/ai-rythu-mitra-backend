"""
AI Rythu Mitra — FastAPI Backend (Milestone 13: Online-Only, Auth, Farmer Profiles & Gemini)
Serves static frontend + provides auth, farmer profile, online Gemini diagnosis, and WebSocket voice APIs.
"""

import asyncio
import io
import json
import os
from typing import Any, Dict, Optional

from dotenv import load_dotenv
from datetime import datetime, timezone
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel

from crop_diagnosis import (
    AuthAndProfileStore,
    CropDiagnosisEngine,
    FarmerHistoryStore,
    ReferenceVideoService,
    build_organic_vs_chemical_comparison,
    get_crop_lifecycle,
    get_organic_method,
    list_organic_methods,
    plan_next_crop,
    recommend_disease_specific_organic,
    recommend_verified_chemicals,
)
from voice_ws import init_voice_router, router as voice_router

load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

KB_PATH = os.path.join(os.path.dirname(__file__), "knowledge_base.json")
MAX_FILE_SIZE = 5 * 1024 * 1024  # 5 MB

with open(KB_PATH, "r", encoding="utf-8") as f:
    knowledge_base = json.load(f)

CLASS_NAMES = knowledge_base["classes"]
diagnosis_engine = CropDiagnosisEngine(knowledge_base)
auth_store = AuthAndProfileStore()
history_store = FarmerHistoryStore()
video_service = ReferenceVideoService(history_store)

app = FastAPI(
    title="AI Rythu Mitra API",
    description="Online AI Agricultural Assistant, Auth, Farmer Profiles & Gemini Diagnosis API",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _extract_bearer_token(authorization: Optional[str]) -> str:
    if not authorization:
        return ""
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return ""


async def get_current_user(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    token = _extract_bearer_token(authorization)
    user = auth_store.validate_session(token)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    user["_token"] = token
    return user


# ──────────────────────────────────────────
# Health & Connectivity
# ──────────────────────────────────────────
@app.get("/api/ping")
async def ping():
    return {"ok": True, "online_only": True}


@app.get("/api/health")
async def health_check():
    has_gemini = bool(os.getenv("GEMINI_API_KEY", "").strip())
    return {
        "status": "ok",
        "online_only": True,
        "gemini_configured": has_gemini,
        "vision_model": diagnosis_engine.vision_model,
        "database_backend": auth_store.db.backend_name,
        "persistent_storage": auth_store.db.is_postgres,
    }


@app.get("/api/classes")
async def get_classes():
    return {"classes": CLASS_NAMES, "count": len(CLASS_NAMES)}


# ──────────────────────────────────────────
# Authentication Endpoints
# ──────────────────────────────────────────
class RegisterRequest(BaseModel):
    farmer_name: str
    phone_number: str
    password: str
    confirm_password: str
    email: Optional[str] = None


class LoginRequest(BaseModel):
    identifier: str
    password: str


class ForgotPasswordRequest(BaseModel):
    phone_number: str
    new_password: str
    email: Optional[str] = None


@app.post("/api/auth/register")
async def register(payload: RegisterRequest):
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")
    try:
        data = auth_store.register_user(
            farmer_name=payload.farmer_name,
            phone_number=payload.phone_number,
            password=payload.password,
            email=payload.email,
        )
        return {"success": True, **data}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/auth/login")
async def login(payload: LoginRequest):
    try:
        data = auth_store.login_user(
            identifier=payload.identifier,
            password=payload.password,
        )
        return {"success": True, **data}
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc))


@app.post("/api/auth/forgot-password")
async def forgot_password(payload: ForgotPasswordRequest):
    try:
        auth_store.reset_password(
            phone_number=payload.phone_number,
            new_password=payload.new_password,
            email=payload.email,
        )
        return {
            "success": True,
            "message": "Password updated successfully. Please log in with your new password.",
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/auth/logout")
async def logout(user: Dict[str, Any] = Depends(get_current_user)):
    auth_store.logout_session(user["_token"])
    return {"success": True}


@app.get("/api/auth/me")
async def auth_me(user: Dict[str, Any] = Depends(get_current_user)):
    profile = auth_store.get_profile(user["id"])
    clean_user = {k: v for k, v in user.items() if k != "_token"}
    return {"success": True, "user": clean_user, "profile": profile}


# ──────────────────────────────────────────
# Farmer Profile (Onboarding & Settings)
# ──────────────────────────────────────────
class FarmerProfilePayload(BaseModel):
    farmer_name: Optional[str] = None
    phone_number: Optional[str] = None
    village: Optional[str] = None
    mandal: Optional[str] = None
    district: Optional[str] = None
    main_crops: Optional[str] = None
    current_crop: Optional[str] = None
    land_size: Optional[str] = None
    soil_type: Optional[str] = None
    irrigation_method: Optional[str] = None
    crop_stage: Optional[str] = None
    farming_experience: Optional[str] = None
    treatment_preference: Optional[str] = None
    onboarding_completed: Optional[bool] = None


@app.get("/api/farmer/profile")
async def get_farmer_profile(user: Dict[str, Any] = Depends(get_current_user)):
    return {"success": True, "profile": auth_store.get_profile(user["id"])}


@app.post("/api/farmer/profile")
@app.put("/api/farmer/profile")
async def update_farmer_profile(
    payload: FarmerProfilePayload,
    user: Dict[str, Any] = Depends(get_current_user),
):
    profile = auth_store.upsert_profile(user["id"], payload.model_dump(exclude_none=True))
    return {"success": True, "profile": profile}


@app.delete("/api/farmer/profile")
async def delete_farmer_account(user: Dict[str, Any] = Depends(get_current_user)):
    deleted = auth_store.delete_account(user["id"])
    return {
        "success": deleted,
        "message": "Your account and associated personal data have been deleted.",
    }


# ──────────────────────────────────────────
# Online Crop Diagnosis & History (Protected)
# ──────────────────────────────────────────
@app.post("/predict")
async def predict(
    file: UploadFile = File(...),
    crop_hint: str = Form(""),
    user: Dict[str, Any] = Depends(get_current_user),
):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image (JPEG, PNG, etc.).")

    image_bytes = await file.read()
    if len(image_bytes) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=400,
            detail=f"File too large. Maximum size is {MAX_FILE_SIZE // (1024 * 1024)}MB.",
        )

    try:
        with Image.open(io.BytesIO(image_bytes)) as _probe:
            _probe.verify()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid or corrupted image file.")

    farmer_id = user["id"]
    farmer_profile = auth_store.get_profile(farmer_id)
    image_hash = diagnosis_engine.compute_image_hash(image_bytes)

    try:
        pipeline_out = await asyncio.wait_for(
            asyncio.to_thread(
                diagnosis_engine.run_diagnosis,
                image_bytes=image_bytes,
                crop_hint=crop_hint,
                farmer_profile=farmer_profile,
            ),
            timeout=25.0,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="Online AI diagnosis timed out. Please retry.")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Online AI diagnosis failed: {exc}")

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

    is_uncertain = bool(
        result.get("uncertain")
        or result.get("diagnosis_state") in ("uncertain", "non_leaf", "unsupported_crop")
    )
    org_recs = recommend_disease_specific_organic(
        crop=result.get("crop", "Unknown"),
        disease_or_pest=result.get("disease", "Unknown"),
        growth_stage=(farmer_profile or {}).get("crop_stage", ""),
        severity=result.get("severity", "Moderate"),
        location=(farmer_profile or {}).get("district", ""),
        symptoms=result.get("symptoms", ""),
        uncertain=is_uncertain,
    )
    chem_recs = recommend_verified_chemicals(
        crop=result.get("crop", "Unknown"),
        disease_or_pest=result.get("disease", "Unknown"),
        growth_stage=(farmer_profile or {}).get("crop_stage", ""),
        severity=result.get("severity", "Moderate"),
        state=(farmer_profile or {}).get("district", ""),
        uncertain=is_uncertain,
    )
    approach_cmp = build_organic_vs_chemical_comparison(
        result.get("crop", "Unknown"),
        result.get("disease", "Unknown"),
        org_recs,
        chem_recs,
    )

    return JSONResponse(
        content={
            "success": True,
            "mode": "online",
            "engine": result.get("engine"),
            "stage_completed": pipeline_out.get("stage_completed", 3),
            "image_hash": image_hash,
            "image_quality": quality,
            "crop_identification": crop_id,
            "comparison": comparison,
            "prediction": {
                **result,
                "comparison": comparison,
                "organic_recommendations": org_recs,
                "chemical_recommendations": chem_recs,
                "approach_comparison": approach_cmp,
            },
            "organic_recommendations": org_recs,
            "chemical_recommendations": chem_recs,
            "approach_comparison": approach_cmp,
            "top_predictions": pipeline_out.get("top_predictions", []),
        }
    )


class SaveDiagnosisRequest(BaseModel):
    image_hash: str = ""
    image_ref: str = ""
    prediction: Dict[str, Any]


class TreatmentChoiceRequest(BaseModel):
    record_id: int
    selected_treatment: str
    follow_up_notes: str = ""


@app.post("/api/diagnosis/save")
async def save_diagnosis(
    payload: SaveDiagnosisRequest,
    user: Dict[str, Any] = Depends(get_current_user),
):
    rec_id = history_store.save_diagnosis(
        farmer_id=user["id"],
        image_hash=payload.image_hash,
        prediction=payload.prediction,
        image_ref=payload.image_ref,
        mode="online",
    )
    return {"success": True, "id": rec_id}


@app.get("/api/diagnosis/history")
async def get_diagnosis_history(
    crop: Optional[str] = Query(None),
    limit: int = Query(20, ge=1, le=100),
    user: Dict[str, Any] = Depends(get_current_user),
):
    items = history_store.get_history(farmer_id=user["id"], crop=crop, limit=limit)
    return {"farmer_id": user["id"], "count": len(items), "history": items}


@app.post("/api/diagnosis/treatment-choice")
async def update_treatment_choice(
    payload: TreatmentChoiceRequest,
    user: Dict[str, Any] = Depends(get_current_user),
):
    ok = history_store.update_treatment_choice(
        record_id=payload.record_id,
        selected_treatment=payload.selected_treatment,
        follow_up_notes=payload.follow_up_notes,
        farmer_id=user["id"],
    )
    return {"success": ok}


@app.get("/api/diagnosis/videos")
async def get_reference_videos(
    crop: str = Query(...),
    disease: str = Query(...),
):
    return video_service.get_videos_for_diagnosis(
        crop=crop, disease=disease, online=True, limit=3
    )


class NextCropRequest(BaseModel):
    previous_crop: str = "Tomato"
    soil_type: str = "Red/Loam"
    water_availability: str = "Medium"
    season: str = "Kharif"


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


# ──────────────────────────────────────────
# Milestone 14: Traditional Organic & Verified Chemical Advisory
# ──────────────────────────────────────────
class AdvisoryRecommendRequest(BaseModel):
    crop: str
    disease_or_pest: str
    growth_stage: str = ""
    severity: str = "Moderate"
    location: str = ""
    harvest_proximity_days: Optional[int] = None
    symptoms: str = ""
    uncertain: bool = False


@app.get("/api/organic/methods")
async def api_list_organic_methods(
    crop: Optional[str] = Query(None),
    purpose: Optional[str] = Query(None),
):
    methods = list_organic_methods(crop=crop, purpose=purpose)
    return {"count": len(methods), "methods": methods}


@app.get("/api/organic/methods/{method_id}")
async def api_get_organic_method(method_id: str, include_videos: bool = Query(True)):
    method = get_organic_method(method_id)
    if not method:
        raise HTTPException(status_code=404, detail="Organic method not found.")
    videos = []
    if include_videos:
        vres = await asyncio.to_thread(
            video_service.get_videos_for_diagnosis,
            crop=method["name_en"],
            disease=method.get("video_query", "preparation telugu"),
            online=True,
            limit=2,
        )
        videos = vres.get("videos", [])
    return {"method": method, "videos": videos}


@app.post("/api/advisory/recommend")
async def api_recommend_advisory(
    payload: AdvisoryRecommendRequest,
    authorization: Optional[str] = Header(None),
):
    token = _extract_bearer_token(authorization)
    user = auth_store.validate_session(token) if token else None
    profile = auth_store.get_profile(user["id"]) if user else {}
    pref = (profile.get("treatment_preference") or "").lower()

    org_recs = recommend_disease_specific_organic(
        crop=payload.crop,
        disease_or_pest=payload.disease_or_pest,
        growth_stage=payload.growth_stage or profile.get("crop_stage", ""),
        severity=payload.severity,
        location=payload.location or profile.get("district", ""),
        symptoms=payload.symptoms,
        uncertain=payload.uncertain,
    )
    chem_recs = recommend_verified_chemicals(
        crop=payload.crop,
        disease_or_pest=payload.disease_or_pest,
        growth_stage=payload.growth_stage or profile.get("crop_stage", ""),
        severity=payload.severity,
        state=payload.location or profile.get("district", ""),
        harvest_proximity_days=payload.harvest_proximity_days,
        uncertain=payload.uncertain,
    )
    cmp_data = build_organic_vs_chemical_comparison(
        payload.crop, payload.disease_or_pest, org_recs, chem_recs
    )

    if user:
        try:
            auth_store.db.execute(
                """
                INSERT INTO recommendation_history
                    (farmer_id, crop, disease_or_pest, growth_stage, organic_ids_json, chemical_ids_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user["id"],
                    payload.crop,
                    payload.disease_or_pest,
                    payload.growth_stage or profile.get("crop_stage", ""),
                    json.dumps([r.get("method_id") for r in org_recs.get("recommendations", [])]),
                    json.dumps([p.get("id") for p in chem_recs.get("products", [])]),
                    datetime.now(timezone.utc).isoformat(),
                ),
            )
        except Exception:
            pass

    return {
        "crop": payload.crop,
        "disease_or_pest": payload.disease_or_pest,
        "farmer_preference": pref or "both",
        "organic": org_recs,
        "chemical": chem_recs,
        "comparison": cmp_data,
    }


# ──────────────────────────────────────────
# Serve Static Files
# ──────────────────────────────────────────
STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")


@app.get("/")
async def serve_root():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))


@app.get("/sw.js")
async def serve_service_worker():
    return FileResponse(
        os.path.join(STATIC_DIR, "sw.js"),
        media_type="application/javascript",
        headers={"Service-Worker-Allowed": "/"},
    )


init_voice_router(knowledge_base, auth_store=auth_store)
app.include_router(voice_router)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=False, workers=1)
