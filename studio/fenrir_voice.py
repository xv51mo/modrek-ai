"""Server-only Gemini Fenrir narration for WATAD; never substitutes another voice."""
import base64
import io
import json
import os
from pathlib import Path
import urllib.error
import urllib.request
import wave

MODEL = "gemini-3.8-flash-tts"
URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
STYLE = ("Natural, energetic Iraqi Arabic reels narrator. Speak the supplied "
         "Arabic text verbatim in a youthful, clear Iraqi dialect. "
         "One speaker; no added words, music or sound effects.")
MAX_RESPONSE_BYTES = 32 * 1024 * 1024


class NarrationQuota(RuntimeError):
    """The provider limited further narration requests."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Never forward the credential header to a redirected endpoint.


def validate_wav(raw):
    try:
        with wave.open(io.BytesIO(raw), "rb") as audio:
            rate, width = audio.getframerate(), audio.getsampwidth()
            frames, channels = audio.getnframes(), audio.getnchannels()
            if (rate, channels, width) != (24000, 1, 2):
                raise ValueError("Unexpected audio format")
            pcm = audio.readframes(frames)
            if len(pcm) < 1000 or len(pcm) != frames * channels * width:
                raise ValueError("Missing or truncated audio")
            return frames / rate
    except (EOFError, wave.Error, ValueError):
        raise ValueError("Gemini returned an invalid or incomplete 24 kHz narration WAV") from None


def generate_narration(script, destination):
    script = script.strip()
    if not script or len(script) > 6000:
        raise ValueError("Narration must contain 1–6000 characters")
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY is missing from the server environment")
    payload = {
        "model": MODEL,
        "input": [{"type": "user_input", "content": [{
            "type": "text", "text": script,
            "annotations": [{"type": "speech_metadata", "style": STYLE}]
        }]}],
        "response_format": {"type": "audio", "mime_type": "audio/wav", "sample_rate": 24000},
        "generation_config": {"speech_config": [{"voice": "Fenrir"}]}
    }
    request = urllib.request.Request(
        URL, data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"x-goog-api-key": key, "Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.build_opener(_NoRedirect()).open(request, timeout=120) as response:
            body = response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise NarrationQuota("Google بلغ حد طلبات الصوت. تگدر تكمل هالفيديو بعد ما تتجدد الحصة.") from None
        raise RuntimeError(f"Gemini TTS HTTP {exc.code}; check model access, key restrictions and quota") from None
    except (urllib.error.URLError, TimeoutError):
        raise RuntimeError("Gemini TTS connection failed") from None
    if len(body) > MAX_RESPONSE_BYTES:
        raise RuntimeError("Gemini TTS response exceeded the audio size limit")
    try:
        result = json.loads(body)
        parts = [part["data"] for step in result["steps"]
                 if step.get("type") == "model_output"
                 for part in step.get("content", [])
                 if part.get("type") == "audio" and part.get("data")]
        raw = base64.b64decode(parts[-1], validate=True)
    except (KeyError, IndexError, ValueError, TypeError, AttributeError):
        raise RuntimeError("Gemini returned no decodable audio") from None
    duration = validate_wav(raw)
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(raw)
    return duration


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Generate Fenrir narration")
    parser.add_argument("script")
    parser.add_argument("output")
    args = parser.parse_args()
    duration = generate_narration(args.script, args.output)
    print(f"FENRIR SUCCESS: {duration:.2f} seconds")
