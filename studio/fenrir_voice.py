"""Gemini Fenrir narration for the WATAD motion renderer; no fallback voice."""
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

def validate_wav(raw):
    with wave.open(io.BytesIO(raw), "rb") as audio:
        if not audio.getnframes() or not audio.getframerate():
            raise ValueError("Empty audio")
        return audio.getnframes() / audio.getframerate()

def generate_narration(script, destination):
    script = script.strip()
    if not script or len(script) > 6000:
        raise ValueError("Narration must contain 1–6000 characters")
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY is missing")
    payload = {
        "model": MODEL,
        "input": [{"type": "user_input", "content": [{
            "type": "text", "text": script,
            "annotations": [{"type": "speech_metadata", "style": STYLE}]
        }]}],
        "response_format": {"type": "audio"},
        "generation_config": {"speech_config": [{"voice": "Fenrir"}]}
    }
    req = urllib.request.Request(URL, data=json.dumps(payload).encode("utf-8"),
        headers={"x-goog-api-key": key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=180) as response:
            result = json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Gemini TTS HTTP {exc.code}; check model access and quota") from None
    except (urllib.error.URLError, TimeoutError):
        raise RuntimeError("Gemini TTS connection failed") from None
    parts = [c["data"] for s in result.get("steps", [])
             if s.get("type") == "model_output"
             for c in s.get("content", []) if c.get("type") == "audio" and c.get("data")]
    if not parts:
        raise RuntimeError("Gemini returned no audio")
    raw = base64.b64decode(parts[-1], validate=True)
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
