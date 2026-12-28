"""
FastAPI WebSocket & REST router for AI Rythu Mitra real-time voice conversation.
Milestone 13: Online-only Gemini Live & Gemini Chat with authenticated farmer profile context.
"""

import asyncio
import base64
import json
import os
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from voice_providers import GeminiLiveProvider
from voice_providers.gemini_live import RYTHU_MITRA_SYSTEM_INSTRUCTION, SessionMemory

router = APIRouter()

_knowledge_base: Dict[str, Any] = {}
_auth_store = None


def init_voice_router(knowledge_base: Dict[str, Any], auth_store=None) -> None:
    """Initialize shared knowledge base and auth/profile store references."""
    global _knowledge_base, _auth_store
    _knowledge_base = knowledge_base or {}
    _auth_store = auth_store


class DiagnosisExplainRequest(BaseModel):
    prediction: Dict[str, Any]
    farmer_profile: Optional[Dict[str, Any]] = None


class OnlineChatRequest(BaseModel):
    text: str
    farmer_profile: Optional[Dict[str, Any]] = None
    history: list[Dict[str, str]] = []


def _profile_context_block(profile: Optional[Dict[str, Any]]) -> str:
    if not profile:
        return ""
    lines = [
        f"- {k}: {profile.get(k)}"
        for k in (
            "farmer_name", "village", "mandal", "district",
            "main_crops", "current_crop", "land_size",
            "soil_type", "irrigation_method", "crop_stage",
            "farming_experience", "treatment_preference",
        )
        if profile.get(k)
    ]
    if not lines:
        return ""
    return (
        "\n\nFarmer Profile Context (use to personalize irrigation, fertilizer, "
        "organic/chemical advice, and crop stage guidance; never fabricate diseases):\n"
        + "\n".join(lines)
    )


@router.get("/api/voice/status")
async def voice_status():
    """Report real-time voice provider configuration status without exposing secrets."""
    provider = GeminiLiveProvider(_knowledge_base)
    has_key = bool(os.getenv("GEMINI_API_KEY", "").strip())
    return {
        "provider": provider.provider_name,
        "model": provider.model,
        "voice": provider.voice_name,
        "has_api_key": has_key,
        "ready": provider.is_configured(),
        "online_only": True,
    }


@router.post("/api/ai/chat")
async def online_ai_chat(payload: OnlineChatRequest):
    """Online Gemini text conversation endpoint with farmer profile context."""
    text = (payload.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Message text is required.")

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key is not configured on the server.",
        )

    model_name = (
        os.getenv("GEMINI_VISION_MODEL", "gemini-3.5-flash-lite").strip()
        or "gemini-3.5-flash-lite"
    )
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key, http_options={"timeout": 15000})
        sys_prompt = RYTHU_MITRA_SYSTEM_INSTRUCTION + _profile_context_block(
            payload.farmer_profile
        )
        history_lines = []
        for turn in (payload.history or [])[-6:]:
            role = "Farmer" if turn.get("role") == "user" else "AI Rythu Mitra"
            if turn.get("text"):
                history_lines.append(f"{role}: {turn['text']}")
        prompt = (
            ("\n".join(history_lines) + "\n") if history_lines else ""
        ) + f"Farmer: {text}\nAI Rythu Mitra (reply concisely in warm natural Telugu, 2-4 sentences):"

        resp = await asyncio.to_thread(
            client.models.generate_content,
            model=model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=sys_prompt,
                temperature=0.4,
            ),
        )
        reply = (resp.text or "").strip()
        return {
            "mode": "online",
            "model": model_name,
            "telugu_text": reply,
        }
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Online Gemini chat failed: {exc}",
        )


@router.post("/api/voice/explain-diagnosis")
async def explain_diagnosis(payload: DiagnosisExplainRequest):
    """Generate a concise Telugu spoken summary for an online CropDoc prediction."""
    pred = payload.prediction or {}
    crop_te = pred.get("crop_te") or pred.get("crop") or "మీ పంట"
    disease = pred.get("disease") or "సమస్య"
    exp = (pred.get("explanation_te") or "").strip()
    if exp:
        return {"telugu_text": exp}
    if pred.get("is_healthy"):
        return {
            "telugu_text": f"రైతన్నా, మీ {crop_te} పంట ఆరోగ్యంగా కనిపిస్తోంది. సమయానికి నీరు మరియు సంరక్షణ కొనసాగించండి."
        }
    return {
        "telugu_text": (
            f"రైతన్నా, మీ {crop_te} పంటలో {disease} లక్షణాలు కనిపిస్తున్నాయి. "
            f"కింద ఇచ్చిన సేంద్రియ మరియు రసాయన నివారణ సూచనలు పాటించండి."
        )
    }


@router.websocket("/ws/voice")
async def voice_websocket(
    websocket: WebSocket,
    token: Optional[str] = Query(None),
):
    """
    Bidirectional WebSocket bridge between the client and Gemini Live API.
    Optionally loads authenticated farmer profile via ?token=<bearer_token>.
    """
    await websocket.accept()

    session_memory = SessionMemory()
    if token and _auth_store is not None:
        user = _auth_store.validate_session(token)
        if user:
            prof = _auth_store.get_profile(user["id"]) or {}
            if not prof.get("farmer_name") and user.get("farmer_name"):
                prof["farmer_name"] = user["farmer_name"]
            session_memory.farmer_profile = prof

    provider = GeminiLiveProvider(_knowledge_base, session_memory=session_memory)
    if not provider.is_configured():
        await websocket.send_json({
            "type": "provider_unavailable",
            "provider": provider.provider_name,
            "reason": "GEMINI_API_KEY is not configured on the backend.",
            "message_te": "జెమినీ లైవ్ API కీ బ్యాకెండ్‌లో సెటప్ చేయబడలేదు.",
        })
        await websocket.close(code=1000)
        return

    try:
        await provider.connect()
    except Exception as exc:
        await websocket.send_json({
            "type": "error",
            "message": f"Failed to connect to Gemini Live: {exc}",
            "message_te": "జెమినీ లైవ్ సేవకు కనెక్ట్ అవ్వలేకపోయాము. దయచేసి ఇంటర్నెట్ కనెక్షన్ పరిశీలించండి.",
        })
        await websocket.close(code=1011)
        return

    await websocket.send_json({
        "type": "ready",
        "provider": provider.provider_name,
        "model": provider.model,
        "voice": provider.voice_name,
        "input_sample_rate": 16000,
        "output_sample_rate": 24000,
    })

    stop_event = asyncio.Event()
    turn_state = {"turn_id": 0, "seq": 0, "active": False}

    async def upstream_receiver():
        try:
            async for event in provider.receive_events():
                if stop_event.is_set():
                    break
                if event.type == "audio" and event.audio_bytes:
                    if not turn_state["active"]:
                        turn_state["turn_id"] += 1
                        turn_state["seq"] = 0
                        turn_state["active"] = True
                        await websocket.send_json({
                            "type": "turn_start",
                            "turn_id": turn_state["turn_id"],
                        })
                    turn_state["seq"] += 1
                    await websocket.send_bytes(event.audio_bytes)
                elif event.type == "turn_complete":
                    turn_state["active"] = False
                    await websocket.send_json({
                        "type": "turn_complete",
                        "turn_id": turn_state["turn_id"],
                        "total_chunks": turn_state["seq"],
                    })
                elif event.type == "interrupted":
                    turn_state["active"] = False
                    turn_state["turn_id"] += 1
                    turn_state["seq"] = 0
                    await websocket.send_json({
                        "type": "interrupted",
                        "turn_id": turn_state["turn_id"],
                    })
                elif event.type == "tool_call":
                    name = event.data.get("name")
                    if name == "open_crop_camera":
                        await websocket.send_json({
                            "type": "camera_request",
                            "call_id": event.data.get("id"),
                            "reason": event.data.get("args", {}).get("reason", ""),
                            "crop_hint": event.data.get("args", {}).get("crop_hint", ""),
                        })
                        await provider.send_tool_response(
                            event.data.get("id", ""),
                            "open_crop_camera",
                            {"status": "camera_prompt_shown_to_farmer"},
                        )
                else:
                    await websocket.send_json({"type": event.type, **event.data})
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            if not stop_event.is_set():
                try:
                    await websocket.send_json({"type": "error", "message": str(exc)})
                except Exception:
                    pass

    recv_task = asyncio.create_task(upstream_receiver())

    try:
        while not stop_event.is_set():
            msg = await websocket.receive()
            if msg["type"] == "websocket.disconnect":
                break

            if msg.get("bytes") is not None:
                await provider.send_audio(msg["bytes"], sample_rate=16000)
                continue

            text_payload = msg.get("text")
            if not text_payload:
                continue

            try:
                data = json.loads(text_payload)
            except json.JSONDecodeError:
                continue

            msg_type = data.get("type")
            if msg_type == "text" and data.get("text"):
                await provider.send_text(data["text"])
            elif msg_type == "audio_stream_end":
                await provider.send_audio_end()
            elif msg_type == "image" and data.get("data"):
                raw_b64 = data["data"].split(",", 1)[-1]
                jpeg_bytes = base64.b64decode(raw_b64)
                await provider.send_image(jpeg_bytes, prompt=data.get("prompt"))
            elif msg_type == "diagnosis_result" and data.get("prediction"):
                pred = data["prediction"]
                session_memory.record_diagnosis(pred)
                prompt = (
                    "CropDoc ఫోటో పరీక్ష ఫలితం వచ్చింది. ఈ వివరాలను రైతుకు తెలుగులో ఆత్మీయంగా, "
                    "స్పష్టంగా 3-4 వాక్యాలలో వివరించండి:\n"
                    f"{json.dumps(pred, ensure_ascii=False)}"
                )
                await provider.send_text(prompt)
            elif msg_type == "restore_context" and isinstance(data.get("memory"), dict):
                mem = data["memory"]
                if mem.get("crop_name"):
                    session_memory.crop_name = mem["crop_name"]
                if mem.get("current_problem"):
                    session_memory.current_problem = mem["current_problem"]
                if mem.get("latest_diagnosis"):
                    session_memory.latest_diagnosis = mem["latest_diagnosis"]
                if isinstance(mem.get("farmer_profile"), dict):
                    session_memory.farmer_profile = mem["farmer_profile"]
            elif msg_type == "ping":
                await websocket.send_json({"type": "pong"})
            elif msg_type == "stop":
                break
    except WebSocketDisconnect:
        pass
    finally:
        stop_event.set()
        recv_task.cancel()
        session_memory.clear()
        await provider.close()
