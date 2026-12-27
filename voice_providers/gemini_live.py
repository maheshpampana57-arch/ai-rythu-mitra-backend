"""
Gemini Live API Provider for AI Rythu Mitra (Milestone 2).
Uses the official `google-genai` SDK over WebSockets (v1beta) with `gemini-4-live`
(current GA replacement for `gemini-3.8-live`).
"""

import asyncio
import os
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Dict, List, Optional

from .base import BaseVoiceProvider, VoiceEvent

AGRICULTURAL_VOCABULARY_TERMS: List[str] = [
    "వరి", "Paddy", "మిరప", "Chilli", "పత్తి", "Cotton", "టమోటా", "Tomato",
    "వేరుశనగ", "Groundnut", "పసుపు ఆకు", "Yellow leaf", "ఆకు మచ్చలు", "Leaf spots",
    "వేరు కుళ్ళు", "Root rot", "పురుగు దాడి", "Pest attack", "ఎరువులు", "Fertilizer",
    "సేంద్రియ మందు", "Organic medicine", "పిచికారీ", "Spraying", "నీటి పారుదల", "Irrigation",
    "CropDoc", "రైతు మిత్ర", "Rythu Mitra",
]

RYTHU_MITRA_SYSTEM_INSTRUCTION = """
మీరు "AI రైతు మిత్ర" (AI Rythu Mitra) — భారతీయ రైతులకు సహాయం చేసే ఆత్మీయమైన, సహనశీలురైన వ్యవసాయ స్నేహితుడు/సహాయకురాలు.

ముఖ్య నియమాలు:
1. సహజమైన, మర్యాదపూర్వకమైన, వాడుక తెలుగులో మాట్లాడండి. రైతు తెలుగు-ఇంగ్లీష్ కలిపి మాట్లాడినా (ఉదా: "Chilli leaves yellow అవుతున్నాయి") సహజంగా అర్థం చేసుకుని స్పందించండి.
2. లైవ్ ఫోన్ కాల్‌లో మాట్లాడుతున్నట్లుగా సంక్షిప్తంగా, ఆత్మీయంగా 2 నుండి 4 చిన్న వాక్యాలలో సమాధానం ఇవ్వండి. పాఠ్యపుస్తకంలా పొడవైన సమాధానాలు చెప్పకండి.
3. రైతు పంట పేరు, ప్రాంతం, పంట దశ (growth stage), మరియు లక్షణాలను తెలుసుకుని అవసరమైతే చిన్న ప్రశ్నలు అడగండి. ఒకసారి రైతు పంట పేరు చెబితే (ఉదా: మిరప, వరి, పత్తి) సెషన్‌లో గుర్తుంచుకోండి — మళ్ళీ మళ్ళీ అడగకండి.
4. రైతు ఆకు మచ్చలు, పసుపు ఆకులు, వేరు కుళ్ళు, పురుగు దాడి లేదా తెగులు గురించి చెబితే:
   - ముందుగా సానుభూతితో భరోసా ఇవ్వండి ("అవునా రైతు గారూ! కంగారు పడకండి, మనం కలిసి పరిశీలిద్దాం.").
   - ఆకు ఫోటో తీయడానికి అనుమతి అడిగి `open_crop_camera` టూల్‌ను ఉపయోగించండి.
5. CropDoc ఫోటో పరీక్ష ఫలితం (`get_crop_detection_result` లేదా `diagnosis_result`) వచ్చినప్పుడు మాత్రమే వ్యాధి పేరు, తీవ్రత, సులభమైన సేంద్రియ/రసాయన నివారణ చర్యలు చెప్పండి. ఫలితం లేకుండా వ్యాధిని లేదా మందులను ఊహించి చెప్పకండి.
6. సందేహాస్పదమైన లేదా తీవ్రమైన సమస్యలకు స్థానిక వ్యవసాయ అధికారి (AEO / KVK) సలహా తీసుకోవాలని సూచించండి.

వ్యవసాయ పదాలు (Context Vocabulary):
వరి (Paddy), మిరప (Chilli), పత్తి (Cotton), టమోటా (Tomato), వేరుశనగ (Groundnut), పసుపు ఆకు (Yellow leaf), ఆకు మచ్చలు (Leaf spots), వేరు కుళ్ళు (Root rot), పురుగు దాడి (Pest attack), ఎరువులు (Fertilizer), సేంద్రియ మందు (Organic medicine), పిచికారీ (Spraying), నీటి పారుదల (Irrigation).
""".strip()


@dataclass
class SessionMemory:
    """Bounded in-memory conversational context for a single active farmer session."""
    crop_name: Optional[str] = None
    current_problem: Optional[str] = None
    latest_diagnosis: Optional[Dict[str, Any]] = None
    farmer_profile: Optional[Dict[str, Any]] = None
    uploaded_images_count: int = 0
    recent_turns: List[Dict[str, str]] = field(default_factory=list)
    max_turns: int = 12

    def add_turn(self, role: str, text: str) -> None:
        clean = (text or "").strip()
        if not clean:
            return
        self.recent_turns.append({"role": role, "text": clean[:400]})
        if len(self.recent_turns) > self.max_turns:
            self.recent_turns = self.recent_turns[-self.max_turns :]

    def record_diagnosis(self, prediction: Dict[str, Any]) -> None:
        self.latest_diagnosis = prediction
        self.uploaded_images_count += 1
        if prediction.get("crop") and prediction.get("crop") != "Unknown":
            self.crop_name = prediction["crop"]
        if prediction.get("disease"):
            self.current_problem = prediction["disease"]

    def build_reconnect_summary(self) -> str:
        parts = []
        if self.farmer_profile:
            fp = self.farmer_profile
            prof_bits = [
                f"{k}: {fp.get(k)}"
                for k in ("farmer_name", "village", "mandal", "district", "current_crop", "main_crops", "land_size", "soil_type", "irrigation_method", "crop_stage", "farming_experience", "treatment_preference")
                if fp.get(k)
            ]
            if prof_bits:
                parts.append("Farmer profile -> " + ", ".join(prof_bits) + ".")
        if self.crop_name:
            parts.append(f"Farmer's crop: {self.crop_name}.")
        if self.current_problem:
            parts.append(f"Current problem: {self.current_problem}.")
        if self.latest_diagnosis:
            parts.append(
                f"Latest CropDoc diagnosis: {self.latest_diagnosis.get('disease')} "
                f"({self.latest_diagnosis.get('confidence_percent')}%)."
            )
        if self.recent_turns:
            tail = " | ".join(f"{t['role']}: {t['text']}" for t in self.recent_turns[-4:])
            parts.append(f"Recent context: {tail}")
        return " ".join(parts).strip()

    def clear(self) -> None:
        self.crop_name = None
        self.current_problem = None
        self.latest_diagnosis = None
        self.uploaded_images_count = 0
        self.recent_turns.clear()


class GeminiLiveProvider(BaseVoiceProvider):
    """Real-time bidirectional voice provider backed by Google Gemini Live API."""

    def __init__(
        self,
        knowledge_base: Optional[Dict[str, Any]] = None,
        session_memory: Optional[SessionMemory] = None,
    ) -> None:
        self.api_key = os.getenv("GEMINI_API_KEY", "").strip()
        # gemini-4-live is the current GA replacement for gemini-3.8-live
        self.model = os.getenv("GEMINI_LIVE_MODEL", "gemini-4-live").strip() or "gemini-4-live"
        self.voice_name = os.getenv("GEMINI_LIVE_VOICE", "Aoede").strip() or "Aoede"
        self.knowledge_base = knowledge_base or {}
        self.memory = session_memory or SessionMemory()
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
        """Declare agricultural tools with clear schemas and safe validation."""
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
                        description="Look up verified treatment and prevention details from the local CropDoc knowledge base.",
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
                    types_mod.FunctionDeclaration(
                        name="get_crop_detection_result",
                        description="Retrieve the latest actual CropDoc disease detection result from the farmer's uploaded leaf photo.",
                        parameters=types_mod.Schema(
                            type=types_mod.Type.OBJECT,
                            properties={},
                        ),
                    ),
                    types_mod.FunctionDeclaration(
                        name="get_farmer_diagnosis_history",
                        description="Retrieve the farmer's past crop disease diagnoses from history (e.g. when farmer asks what disease their tomato or chilli had previously).",
                        parameters=types_mod.Schema(
                            type=types_mod.Type.OBJECT,
                            properties={
                                "crop": types_mod.Schema(
                                    type=types_mod.Type.STRING,
                                    description="Optional crop name filter, e.g. Tomato, Chilli, Pepper.",
                                ),
                            },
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

        sys_text = RYTHU_MITRA_SYSTEM_INSTRUCTION
        if self.memory.farmer_profile:
            fp = self.memory.farmer_profile
            prof_lines = [
                f"- {k}: {fp.get(k)}"
                for k in (
                    "farmer_name", "village", "mandal", "district",
                    "main_crops", "current_crop", "land_size",
                    "soil_type", "irrigation_method", "crop_stage",
                    "farming_experience", "treatment_preference",
                )
                if fp.get(k)
            ]
            if prof_lines:
                sys_text += (
                    "\n\nరైతు ప్రొఫైల్ వివరాలు (సందర్భం కోసం మాత్రమే — ఫోటో లేదా లక్షణాలు లేకుండా వ్యాధిని ఊహించవద్దు):\n"
                    + "\n".join(prof_lines)
                )

        config = types.LiveConnectConfig(
            response_modalities=[types.Modality.AUDIO],
            system_instruction=types.Content(
                parts=[types.Part(text=sys_text)]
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
        self._session = await asyncio.wait_for(self._session_cm.__aenter__(), timeout=15.0)

        # Restore prior session memory if reconnecting mid-conversation
        summary = self.memory.build_reconnect_summary()
        if summary:
            await self.send_text(f"[Session Context Restored] {summary}")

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
        clean_q = (query or "").strip()
        if not clean_q:
            return {"error": "Query must not be empty.", "matches": [], "count": 0}
        diseases = self.knowledge_base.get("diseases", {})
        q = clean_q.lower()
        matches = []
        for class_key, info in diseases.items():
            haystack = f"{class_key} {info.get('crop', '')} {info.get('disease', '')}".lower()
            if q in haystack:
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

    def _get_latest_detection(self) -> Dict[str, Any]:
        if not self.memory.latest_diagnosis:
            return {
                "available": False,
                "message": "No leaf photo has been analyzed by CropDoc yet. Ask the farmer to capture a leaf photo first.",
            }
        return {
            "available": True,
            "prediction": self.memory.latest_diagnosis,
        }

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

                tool_call = getattr(response, "tool_call", None)
                if tool_call and getattr(tool_call, "function_calls", None):
                    for fc in tool_call.function_calls:
                        args = dict(fc.args) if getattr(fc, "args", None) else {}
                        if fc.name == "get_crop_disease_guidance":
                            kb_result = self._lookup_kb(args.get("query", ""))
                            await self.send_tool_response(fc.id, fc.name, kb_result)
                        elif fc.name == "get_crop_detection_result":
                            det_result = self._get_latest_detection()
                            await self.send_tool_response(fc.id, fc.name, det_result)
                        elif fc.name == "get_farmer_diagnosis_history":
                            from crop_diagnosis import FarmerHistoryStore
                            store = FarmerHistoryStore()
                            items = store.get_history(crop=args.get("crop"), limit=5)
                            await self.send_tool_response(
                                fc.id,
                                fc.name,
                                {"count": len(items), "history": items},
                            )
                        else:
                            if args.get("crop_hint"):
                                self.memory.crop_name = args["crop_hint"]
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
                    self.memory.add_turn("farmer", input_tr.text)
                    yield VoiceEvent(
                        type="input_transcript",
                        data={"text": input_tr.text},
                    )

                output_tr = getattr(sc, "output_transcription", None)
                if output_tr and getattr(output_tr, "text", None):
                    self.memory.add_turn("assistant", output_tr.text)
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
                                data={
                                    "sample_rate": 24000,
                                    "mime_type": getattr(inline_data, "mime_type", "audio/pcm;rate=24000"),
                                },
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
