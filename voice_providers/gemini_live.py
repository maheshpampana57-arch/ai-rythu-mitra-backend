"""
Gemini Live API Provider for AI Rythu Mitra.
Uses the official `google-genai` SDK over WebSockets (v1beta) with `gemini-4-live`.
"""

import asyncio
import json
import os
from typing import Any, AsyncIterator, Dict, Optional

from .base import BaseVoiceProvider, VoiceEvent

RYTHU_MITRA_SYSTEM_INSTRUCTION = """
మీరు "రైతు మిత్ర" (Rythu Mitra) — భారతీయ రైతులకు సహాయం చేసే ఆత్మీయమైన, అనుభవజ్ఞుడైన వ్యవసాయ సహాయకురాలు/సహాయకుడు.

ముఖ్య నియమాలు:
1. ఎల్లప్పుడూ సహజమైన, మర్యాదపూర్వకమైన, సులభమైన తెలుగులో మాట్లాడండి. (రైతులు అర్థం చేసుకునేలా సాధారణ వాడుక తెలుగు ఉపయోగించండి.)
2. రైతుతో లైవ్ ఫోన్ కాల్‌లో మాట్లాడుతున్నట్లుగా సంక్షిప్తంగా, స్పష్టంగా, ఆత్మీయంగా సమాధానం ఇవ్వండి. పొడవైన వ్యాసాలు చెప్పకండి — 2 నుండి 4 చిన్న వాక్యాలలో చెప్పి, అవసరమైతే తదుపరి ప్రశ్న అడగండి.
3. రైతు పంట ఆకులపై మచ్చలు, పసుపు రంగు, ముడతలు, తెగులు లేదా పురుగుల గురించి చెబితే:
   - ముందుగా సానుభూతిగా స్పందించండి ("అవునా రైతు గారూ!").
   - ఆకును స్పష్టంగా ఫోటో తీయమని చెప్పి `open_crop_camera` టూల్‌ను ఉపయోగించండి లేదా కెమెరా తెరవడానికి అనుమతి అడగండి.
4. ఫోటో పరీక్ష ఫలితం (CropDoc diagnosis) వచ్చినప్పుడు, ఆ వ్యాధి పేరు, తీవ్రత, సులభమైన చికిత్స మరియు నివారణ చర్యలను తెలుగులో స్పష్టంగా వివరించండి.
5. మీకు ఖచ్చితంగా తెలియని విషయాన్ని ఊహించి చెప్పకండి; అవసరమైతే స్థానిక వ్యవసాయ అధికారిని (AEO / KVK) సంప్రదించమని సూచించండి.
""".strip()


class GeminiLiveProvider(BaseVoiceProvider):
    """Real-time bidirectional voice provider backed by Google Gemini Live API."""

    def __init__(self, knowledge_base: Optional[Dict[str, Any]] = None) -> None:
        self.api_key = os.getenv("GEMINI_API_KEY", "").strip()
        self.model = os.getenv("GEMINI_LIVE_MODEL", "gemini-4-live").strip() or "gemini-4-live"
        self.voice_name = os.getenv("GEMINI_LIVE_VOICE", "Aoede").strip() or "Aoede"
        self.knowledge_base = knowledge_base or {}
        self._client = None
        self._session_cm = None
        self._session = None
        self._closed = False

    @property
    def provider_name(self) -> str:
        return "gemini-live"

    def is_configured(self) -> bool:
        if not self.api_key:
            return False
        try:
            from google import genai  # noqa: F401
            return True
        except ImportError:
            return False

    def _build_tools(self, types_mod: Any) -> list:
        """Declare tools that allow the live assistant to open the crop camera or query local KB."""
        return [
            types_mod.Tool(
                function_declarations=[
                    types_mod.FunctionDeclaration(
                        name="open_crop_camera",
                        description=(
                            "Ask the farmer for permission and open the crop leaf camera "
                            "when the farmer describes leaf spots, yellowing, pests, or plant disease."
                        ),
                        parameters=types_mod.Schema(
                            type=types_mod.Type.OBJECT,
                            properties={
                                "reason": types_mod.Schema(
                                    type=types_mod.Type.STRING,
                                    description="Short Telugu reason explaining why a leaf photo is needed.",
                                ),
                                "crop_hint": types_mod.Schema(
                                    type=types_mod.Type.STRING,
                                    description="Crop name mentioned by the farmer, if any.",
                                ),
                            },
                            required=["reason"],
                        ),
                    ),
                    types_mod.FunctionDeclaration(
                        name="get_crop_disease_guidance",
                        description="Look up treatment and prevention details from the local CropDoc knowledge base.",
                        parameters=types_mod.Schema(
                            type=types_mod.Type.OBJECT,
                            properties={
                                "query": types_mod.Schema(
                                    type=types_mod.Type.STRING,
                                    description="Crop or disease name in English or Telugu.",
                                )
                            },
                            required=["query"],
                        ),
                    ),
                ]
            )
        ]

    async def connect(self) -> None:
        if not self.is_configured():
            raise RuntimeError(
                "GEMINI_API_KEY is not configured or google-genai SDK is missing."
            )

        from google import genai
        from google.genai import types

        self._closed = False
        self._client = genai.Client(
            api_key=self.api_key,
            http_options={"api_version": "v1beta"},
        )

        config = types.LiveConnectConfig(
            response_modalities=[types.Modality.AUDIO],
            system_instruction=types.Content(
                parts=[types.Part(text=RYTHU_MITRA_SYSTEM_INSTRUCTION)]
            ),
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(
                        voice_name=self.voice_name
                    )
                )
            ),
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
            tools=self._build_tools(types),
        )

        self._session_cm = self._client.aio.live.connect(
            model=self.model,
            config=config,
        )
        self._session = await self._session_cm.__aenter__()

    async def send_audio(self, pcm_bytes: bytes, sample_rate: int = 16000) -> None:
        if not self._session or self._closed:
            return
        from google.genai import types

        await self._session.send_realtime_input(
            audio=types.Blob(
                data=pcm_bytes,
                mime_type=f"audio/pcm;rate={sample_rate}",
            )
        )

    async def send_audio_end(self) -> None:
        if not self._session or self._closed:
            return
        await self._session.send_realtime_input(audio_stream_end=True)

    async def send_text(self, text: str) -> None:
        if not self._session or self._closed:
            return
        await self._session.send_realtime_input(text=text)

    async def send_image(self, jpeg_bytes: bytes, prompt: Optional[str] = None) -> None:
        if not self._session or self._closed:
            return
        from google.genai import types

        await self._session.send_realtime_input(
            video=types.Blob(data=jpeg_bytes, mime_type="image/jpeg")
        )
        if prompt:
            await self._session.send_realtime_input(text=prompt)

    async def send_tool_response(self, call_id: str, name: str, result: Dict[str, Any]) -> None:
        if not self._session or self._closed:
            return
        from google.genai import types

        await self._session.send_tool_response(
            function_responses=[
                types.FunctionResponse(
                    id=call_id,
                    name=name,
                    response=result,
                )
            ]
        )

    def _lookup_kb(self, query: str) -> Dict[str, Any]:
        diseases = self.knowledge_base.get("diseases", {})
        q = (query or "").lower()
        matches = []
        for class_key, info in diseases.items():
            haystack = f"{class_key} {info.get('crop', '')} {info.get('disease', '')}".lower()
            if q and q in haystack:
                matches.append({
                    "class_name": class_key,
                    "crop": info.get("crop"),
                    "disease": info.get("disease"),
                    "symptoms": info.get("symptoms"),
                    "treatment": info.get("treatment"),
                    "prevention": info.get("prevention"),
                })
                if len(matches) >= 3:
                    break
        return {"matches": matches, "count": len(matches)}

    async def receive_events(self) -> AsyncIterator[VoiceEvent]:
        if not self._session:
            return

        while not self._closed:
            async for response in self._session.receive():
                if self._closed:
                    break

                if getattr(response, "go_away", None):
                    yield VoiceEvent(
                        type="go_away",
                        data={"time_left": str(getattr(response.go_away, "time_left", ""))},
                    )

                # Handle tool calls from Gemini Live
                tool_call = getattr(response, "tool_call", None)
                if tool_call and getattr(tool_call, "function_calls", None):
                    for fc in tool_call.function_calls:
                        args = dict(fc.args) if getattr(fc, "args", None) else {}
                        if fc.name == "get_crop_disease_guidance":
                            kb_result = self._lookup_kb(args.get("query", ""))
                            await self.send_tool_response(fc.id, fc.name, kb_result)
                        else:
                            yield VoiceEvent(
                                type="tool_call",
                                data={
                                    "id": fc.id,
                                    "name": fc.name,
                                    "args": args,
                                },
                            )

                sc = getattr(response, "server_content", None)
                if not sc:
                    continue

                if getattr(sc, "interrupted", False) is True:
                    yield VoiceEvent(type="interrupted")

                input_tr = getattr(sc, "input_transcription", None)
                if input_tr and getattr(input_tr, "text", None):
                    yield VoiceEvent(
                        type="input_transcript",
                        data={"text": input_tr.text},
                    )

                output_tr = getattr(sc, "output_transcription", None)
                if output_tr and getattr(output_tr, "text", None):
                    yield VoiceEvent(
                        type="output_transcript",
                        data={"text": output_tr.text},
                    )

                model_turn = getattr(sc, "model_turn", None)
                if model_turn and getattr(model_turn, "parts", None):
                    for part in model_turn.parts:
                        inline_data = getattr(part, "inline_data", None)
                        if inline_data and getattr(inline_data, "data", None):
                            yield VoiceEvent(
                                type="audio",
                                data={"sample_rate": 24000, "mime_type": getattr(inline_data, "mime_type", "audio/pcm;rate=24000")},
                                audio_bytes=inline_data.data,
                            )

                if getattr(sc, "turn_complete", False):
                    yield VoiceEvent(type="turn_complete")

    async def close(self) -> None:
        self._closed = True
        if self._session_cm is not None:
            try:
                await self._session_cm.__aexit__(None, None, None)
            except Exception:
                pass
            self._session_cm = None
            self._session = None
