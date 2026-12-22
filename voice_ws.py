"""
FastAPI WebSocket & REST router for AI Rythu Mitra real-time voice conversation.
Preserves CropDoc's existing /predict endpoints and connects them to Gemini Live.
"""

import asyncio
import base64
import json
import os
from typing import Any, Dict

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from voice_providers import GeminiLiveProvider, OfflineTeluguAssistant
from voice_providers.gemini_live import SessionMemory

router = APIRouter()

_knowledge_base: Dict[str, Any] = {}
_offline_assistant: OfflineTeluguAssistant | None = None


def init_voice_router(knowledge_base: Dict[str, Any]) -> None:
    """Initialize shared knowledge base reference for voice endpoints."""
    global _knowledge_base, _offline_assistant
    _knowledge_base = knowledge_base or {}
    _offline_assistant = OfflineTeluguAssistant(_knowledge_base)


class OfflineReplyRequest(BaseModel):
    text: str = ""


class DiagnosisExplainRequest(BaseModel):
    prediction: Dict[str, Any]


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
        "offline_fallback_ready": True,
    }


@router.post("/api/voice/offline-reply")
async def offline_reply(payload: OfflineReplyRequest):
    """Local rule-based Telugu response when offline or without live credentials."""
    assistant = _offline_assistant or OfflineTeluguAssistant(_knowledge_base)
    return assistant.reply(payload.text)


@router.post("/api/voice/explain-diagnosis")
async def explain_diagnosis(payload: DiagnosisExplainRequest):
    """Generate a concise Telugu spoken summary for a CropDoc prediction."""
    assistant = _offline_assistant or OfflineTeluguAssistant(_knowledge_base)
    return {
        "telugu_text": assistant.explain_diagnosis_telugu(payload.prediction),
    }


@router.websocket("/ws/voice")
async def voice_websocket(websocket: WebSocket):
    """
    Bidirectional WebSocket bridge between the browser and Gemini Live API.
    - Client -> Server:
        * binary frames: 16kHz 16-bit LE mono PCM audio chunks
        * JSON text frames:
            {"type": "text", "text": "..."}
            {"type": "image", "data": "<base64-jpeg>", "prompt": "..."}
            {"type": "diagnosis_result", "prediction": {...}}
            {"type": "audio_stream_end"}
            {"type": "tool_response", "id": "...", "name": "...", "result": {...}}
            {"type": "ping"}
            {"type": "stop"}
    - Server -> Client:
        * binary frames: 24kHz 16-bit LE mono PCM audio chunks from Gemini Live
        * JSON text frames:
            {"type": "ready", "provider": "gemini-live", "model": "..."}
            {"type": "provider_unavailable", "reason": "...", "message_te": "..."}
            {"type": "input_transcript", "text": "..."}
            {"type": "output_transcript", "text": "..."}
            {"type": "turn_complete"}
            {"type": "interrupted"}
            {"type": "camera_request", "call_id": "...", "reason": "...", "crop_hint": "..."}
            {"type": "go_away", "time_left": "..."}
            {"type": "error", "message": "..."}
    """
    await websocket.accept()

    session_memory = SessionMemory()
    provider = GeminiLiveProvider(_knowledge_base, session_memory=session_memory)
    if not provider.is_configured():
        await websocket.send_json({
            "type": "provider_unavailable",
            "provider": provider.provider_name,
            "reason": "GEMINI_API_KEY is not configured on the backend.",
            "message_te": (
                "జెమినీ లైవ్ API కీ బ్యాకెండ్‌లో సెటప్ చేయబడలేదు. "
                "దయచేసి .env ఫైల్‌లో GEMINI_API_KEY సెట్ చేసి సర్వర్‌ను రీస్టార్ట్ చేయండి. "
                "అప్పటి వరకు ఆఫ్‌లైన్ లోకల్ సహాయం మరియు CropDoc కెమెరా పరీక్ష ఉపయోగించవచ్చు."
            ),
        })
        await websocket.close(code=1000)
        return

    try:
        await provider.connect()
    except Exception as exc:
        await websocket.send_json({
            "type": "error",
            "message": f"Failed to connect to Gemini Live: {exc}",
            "message_te": "జెమినీ లైవ్ సేవకు కనెక్ట్ అవ్వలేకపోయాము. దయచేసి నెట్‌వర్క్ మరియు API కీ పరిశీలించండి.",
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
                        # Acknowledge tool call immediately so Gemini Live stays responsive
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
