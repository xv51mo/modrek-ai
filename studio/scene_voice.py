"""Sample-accurate narration assembly for the 30 fps WATAD renderer."""
import math
import wave
from pathlib import Path
from tempfile import TemporaryDirectory

FPS = 30
RATE = 24_000
SAMPLES_PER_FRAME = RATE // FPS
LEAD_FRAMES = 2
TAIL_FRAMES = 6
MAX_VIDEO_FRAMES = 90 * FPS


def positive_frame_lengths(scene_frames, count):
    if (not isinstance(scene_frames, (list, tuple)) or len(scene_frames) != count
            or any(type(n) is not int or n < 1 for n in scene_frames)
            or sum(scene_frames) > MAX_VIDEO_FRAMES):
        raise ValueError("Invalid WATAD scene frame timing")
    return list(scene_frames)


def frame_lengths(scenes, duration, measured=None):
    if measured is not None:
        lengths = positive_frame_lengths(measured, len(scenes))
        if not math.isfinite(duration) or abs(sum(lengths)/FPS - duration) > 1/RATE:
            raise ValueError("Scene timing does not match narration")
        return lengths
    # Legacy saved jobs and the synthetic smoke fixture have no measured timing.
    frames = round(duration * FPS)
    weights = [max(1, len(scene["narration"].split())) for scene in scenes]
    bounds = [0] + [round(frames * sum(weights[:i]) / sum(weights))
                    for i in range(1, len(weights))] + [frames]
    return positive_frame_lengths([end-start for start, end in zip(bounds, bounds[1:])], len(scenes))


def narrate_scenes(scenes, destination, synthesize, on_scene=lambda _: None):
    """Synthesize each scene verbatim, then assemble frame-aligned 24 kHz PCM."""
    destination = Path(destination)
    if not scenes:
        raise ValueError("No scenes to narrate")
    lengths = []
    with TemporaryDirectory(prefix="watad-scene-voice-", dir=destination.parent) as work:
        work = Path(work)
        joined = work / "joined.wav"
        with wave.open(str(joined), "wb") as output:
            output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            for i, scene in enumerate(scenes):
                clip = work / f"scene-{i}.wav"
                synthesize(scene["narration"], clip)
                try:
                    with wave.open(str(clip), "rb") as audio:
                        samples = audio.getnframes()
                        if ((audio.getnchannels(), audio.getsampwidth(), audio.getframerate(), audio.getcomptype())
                                != (1, 2, RATE, "NONE") or not 1 <= samples <= 30*RATE):
                            raise ValueError("Unexpected PCM format or duration")
                        pcm = audio.readframes(samples)
                except (EOFError, OSError, wave.Error, ValueError):
                    raise RuntimeError(f"تعذّر فحص صوت المشهد {i+1}.") from None
                if len(pcm) != samples*2 or not any(pcm):
                    raise RuntimeError(f"صوت المشهد {i+1} ناقص أو صامت.")
                active_frames = (samples + SAMPLES_PER_FRAME - 1) // SAMPLES_PER_FRAME
                frames = max(24, LEAD_FRAMES + active_frames + TAIL_FRAMES)
                if sum(lengths) + frames > MAX_VIDEO_FRAMES:
                    raise RuntimeError("التعليق الصوتي أطول من حد الفيديو المحدد.")
                leading = LEAD_FRAMES * SAMPLES_PER_FRAME
                trailing = (frames * SAMPLES_PER_FRAME) - leading - samples
                output.writeframesraw(b"\x00" * (2*leading) + pcm + b"\x00" * (2*trailing))
                lengths.append(frames)
                on_scene(i+1)
        if sum(lengths)/FPS < 4:
            raise RuntimeError("التعليق الصوتي أقصر من حد الفيديو المحدد.")
        joined.replace(destination)
    return sum(lengths)/FPS, lengths
