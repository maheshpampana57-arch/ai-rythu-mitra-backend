"""
Abstract voice provider interface for AI Rythu Mitra.
Allows swapping real-time voice AI backends without rebuilding the app.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Dict, Optional


@dataclass
class VoiceEvent:
    """Normalized event emitted by any real-time voice provider."""
    type: str  # ready, audio, input_transcript, output_transcript, turn_complete, interrupted, tool_call, state, error, go_away
    data: Dict[str, Any] = field(default_factory=dict)
    audio_bytes: Optional[bytes] = None


class BaseVoiceProvider(ABC):
    """Abstract interface for bidirectional real-time voice AI providers."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Human-readable provider identifier."""

    @abstractmethod
    def is_configured(self) -> bool:
        """Return True if required credentials/SDKs are available."""

    @abstractmethod
    async def connect(self) -> None:
        """Open the upstream real-time session."""

    @abstractmethod
    async def send_audio(self, pcm_bytes: bytes, sample_rate: int = 16000) -> None:
        """Stream a chunk of raw 16-bit LE mono PCM audio."""

    @abstractmethod
    async def send_audio_end(self) -> None:
        """Signal end of current user speech / flush audio buffer."""

    @abstractmethod
    async def send_text(self, text: str) -> None:
        """Send a text message or context update into the live session."""

    @abstractmethod
    async def send_image(self, jpeg_bytes: bytes, prompt: Optional[str] = None) -> None:
        """Send a crop/leaf image frame into the live session."""

    @abstractmethod
    async def send_tool_response(self, call_id: str, name: str, result: Dict[str, Any]) -> None:
        """Return a tool execution result back to the live session."""

    @abstractmethod
    def receive_events(self) -> AsyncIterator[VoiceEvent]:
        """Yield normalized VoiceEvent objects from the live session."""

    @abstractmethod
    async def close(self) -> None:
        """Close the upstream live session cleanly."""
