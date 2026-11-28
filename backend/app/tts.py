"""
Google Cloud Text-to-Speech wrapper for spoken Revision Lab recaps.

Uses official google.cloud.texttospeech.TextToSpeechClient with MP3 output when
live credentials are available; generates a small valid WAV placeholder in
MOCK_GEMINI=true mode (or when ADC is unavailable) so audio playback never breaks.
"""

import io
import math
import struct
import wave
from typing import Any

from app.config import Settings

LANG_TO_TTS_CODE: dict[str, str] = {
    "en": "en-US",
    "es": "es-ES",
    "fr": "fr-FR",
    "hi": "hi-IN",
    "zh": "cmn-CN",
    "ar": "ar-XA",
    "de": "de-DE",
    "pt": "pt-BR",
}


def resolve_tts_language(lang: str) -> str:
    clean = (lang or "en").strip().lower()
    if "-" in clean:
        parts = clean.split("-", 1)
        return f"{parts[0]}-{parts[1].upper()}"
    return LANG_TO_TTS_CODE.get(clean, "en-US")


def _build_mock_chime_wav(duration_s: float = 0.6) -> bytes:
    """Synthesize a gentle short WAV chime so <audio controls> plays cleanly in mock mode."""
    sample_rate = 16000
    num_samples = int(sample_rate * duration_s)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_samples):
            t = i / sample_rate
            env = max(0.0, 1.0 - t / duration_s)
            freq = 523.25 if t < duration_s * 0.5 else 659.25
            val = int(6000 * env * math.sin(2 * math.pi * freq * t))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return bytes(buf.getvalue())


def synthesize_recap_audio(
    text: str,
    language: str,
    settings: Settings,
    tts_client: Any = None,
) -> tuple[bytes, str, str]:
    """
    Synthesize spoken audio for a Revision Lab recap.
    Returns (audio_bytes, mime_type, provider_label).
    """
    if settings.mock_gemini and tts_client is None:
        return _build_mock_chime_wav(), "audio/wav", "mock-wav"

    try:
        from google.cloud import texttospeech

        client = tts_client or texttospeech.TextToSpeechClient()
        synthesis_input = texttospeech.SynthesisInput(text=text[:4500])
        voice = texttospeech.VoiceSelectionParams(
            language_code=resolve_tts_language(language),
            ssml_gender=texttospeech.SsmlVoiceGender.NEUTRAL,
        )
        audio_config = texttospeech.AudioConfig(
            audio_encoding=texttospeech.AudioEncoding.MP3
        )
        response = client.synthesize_speech(
            input=synthesis_input, voice=voice, audio_config=audio_config
        )
        return bytes(response.audio_content), "audio/mpeg", "google-cloud-tts"
    except Exception:
        # Graceful local fallback if Cloud TTS API or ADC credentials are not active
        return _build_mock_chime_wav(), "audio/wav", "fallback-wav"

