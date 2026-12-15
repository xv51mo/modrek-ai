#!/usr/bin/env python3
"""WATAD narration: Google Gemini Arabic TTS, duration guard, ducked mix and QC."""
import argparse
import base64
import io
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import wave

DEFAULT_MODEL = 'gemini-3.8-flash-tts'
GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'
DEFAULT_STYLE = 'Clear, natural Arabic narration with measured pacing. Read the transcript verbatim.'
MAX_RESPONSE_BYTES = 32 * 1024 * 1024


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Never forward the authentication header to another URL.


def run(args, stdin=None):
    try:
        return subprocess.run(args, input=stdin, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, check=True, timeout=600)
    except FileNotFoundError as exc:
        raise RuntimeError(f'{args[0]} is not installed or not on PATH') from exc


def _probe(path):
    return json.loads(run(['ffprobe', '-v', 'error', '-show_entries',
                           'format=duration:stream=codec_type,duration',
                           '-of', 'json', str(path)]).stdout)


def _seconds(probe, track=None):
    matches = ([s.get('duration') for s in probe.get('streams', [])
                if s.get('codec_type') == track] if track else [])
    for value in [*matches, probe.get('format', {}).get('duration')]:
        try:
            result = float(value)
        except (ValueError, TypeError):
            continue
        if math.isfinite(result) and result > 0:
            return result
    raise ValueError('Media does not have a finite positive duration')


def duration(path):
    return _seconds(_probe(path))


def _validate_wav(raw):
    try:
        with wave.open(io.BytesIO(raw), 'rb') as audio:
            actual = audio.readframes(audio.getnframes())
            if (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) != (24000, 1, 2):
                raise ValueError('Expected mono 24 kHz PCM16')
            if len(actual) != audio.getnframes() * 2 or len(actual) < 1000:
                raise ValueError('Truncated or very short PCM')
    except (EOFError, wave.Error, ValueError):
        raise RuntimeError('Google TTS response is not a valid complete narration WAV') from None


def google_voice(text, destination, model=DEFAULT_MODEL, voice='Kore', endpoint=None,
                 *, style=DEFAULT_STYLE):
    if endpoint not in (None, GEMINI_ENDPOINT):
        raise ValueError('Only the official Google Gemini Interactions endpoint is accepted')
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not key:
        raise RuntimeError('Set GEMINI_API_KEY in the server environment; do not put it in source')
    text = text.strip()
    if not text or len(text) > 6000:
        raise ValueError('Narration must contain 1–6000 characters')
    if not re.fullmatch(r'gemini-[A-Za-z0-9.-]{3,90}', model):
        raise ValueError('Invalid Gemini model id')
    if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{0,127}', voice):
        raise ValueError('Invalid Gemini voice id')
    block = {'type': 'text', 'text': text}
    if style:
        block['annotations'] = [{'type': 'speech_metadata', 'style': style}]
    payload = {
        'model': model,
        'input': [{'type': 'user_input', 'content': [block]}],
        'response_format': {'type': 'audio', 'mime_type': 'audio/wav',
                            'sample_rate': 24000},
        'generation_config': {'speech_config': [{'voice': voice}]},
    }
    request = urllib.request.Request(
        GEMINI_ENDPOINT, data=json.dumps(payload, ensure_ascii=False).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'x-goog-api-key': key},
        method='POST')
    try:
        with urllib.request.build_opener(_NoRedirect()).open(request, timeout=120) as response:
            body = response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f'Google TTS HTTP {exc.code}; check model access, key restrictions and quota') from None
    except (urllib.error.URLError, TimeoutError):
        raise RuntimeError('Google TTS connection failed') from None
    if len(body) > MAX_RESPONSE_BYTES:
        raise RuntimeError('Google TTS response exceeded the audio size limit')
    try:
        result = json.loads(body)
        parts = [part['data'] for step in result['steps']
                 if step.get('type') == 'model_output'
                 for part in step.get('content', [])
                 if part.get('type') == 'audio' and part.get('data')]
        raw = base64.b64decode(parts[-1], validate=True)
    except (KeyError, IndexError, ValueError, TypeError, AttributeError):
        raise RuntimeError('Google TTS response has no decodable audio') from None
    _validate_wav(raw)
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(raw)
    return destination


def master(video, narration, output, max_rate=1.16):
    video, narration, output = map(Path, (video, narration, output))
    if output.resolve() in (video.resolve(), narration.resolve()):
        raise ValueError('Output must not overwrite an input')
    if not math.isfinite(max_rate) or not 1 <= max_rate <= 2:
        raise ValueError('max_rate must be between 1 and 2')
    vp = _probe(video)
    if not any(s.get('codec_type') == 'video' for s in vp.get('streams', [])):
        raise ValueError('Input does not have a video track')
    has_bed = any(s.get('codec_type') == 'audio' for s in vp.get('streams', []))
    narration_probe = _probe(narration)
    if not any(s.get('codec_type') == 'audio' for s in narration_probe.get('streams', [])):
        raise ValueError('Narration does not have an audio track')
    vd, nd = _seconds(vp, 'video'), _seconds(narration_probe, 'audio')
    if vd < 1 or nd < 0.5:
        raise ValueError('Invalid input durations')
    available = vd - 0.35
    ratio = nd / available
    if ratio > max_rate:
        raise ValueError(f'Voice {nd:.2f}s exceeds {available:.2f}s slot; shorten script or extend video (needed speed {ratio:.2f}x)')
    speed = max(1.0, ratio)
    voice_chain = (f'[1:a:0]aresample=48000,aformat=channel_layouts=stereo,'
                   f'highpass=f=90,lowpass=f=12000,atempo={speed:.6f},'
                   f'apad=whole_dur={vd:.6f},atrim=duration={vd:.6f}')
    limiter = 'alimiter=limit=0.85:level=0:latency=1[mix]'
    if has_bed:
        filters = (
            f'[0:a:0]volume=0.50,aresample=48000,aformat=channel_layouts=stereo,'
            f'apad=whole_dur={vd:.6f},atrim=duration={vd:.6f}[bed];'
            f'{voice_chain},asplit=2[voice_sc][voice_mix];'
            '[bed][voice_sc]sidechaincompress=threshold=0.018:ratio=8:attack=12:release=230[ducked];'
            f'[ducked][voice_mix]amix=inputs=2:duration=longest:normalize=0,{limiter}')
    else:
        filters = f'{voice_chain},{limiter}'
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.watad-mix-', dir=output.parent) as scratch:
        staged = Path(scratch) / output.name
        run(['ffmpeg', '-v', 'error', '-y', '-i', str(video), '-i', str(narration),
             '-filter_complex', filters, '-map', '0:v:0', '-map', '[mix]', '-c:v', 'copy',
             '-c:a', 'aac', '-b:a', '192k', '-t', f'{vd:.6f}', '-movflags', '+faststart', str(staged)])
        output_probe = _probe(staged)
        outd, out_audio = _seconds(output_probe, 'video'), _seconds(output_probe, 'audio')
        if max(abs(outd - vd), abs(out_audio - vd)) > 0.12:
            raise RuntimeError('Encoded video or audio does not cover the video duration')
        loud = run(['ffmpeg', '-hide_banner', '-i', str(staged), '-vn',
                    '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr.decode(errors='replace')
        summary = loud.rsplit('Summary:', 1)[-1]
        integrated = re.search(r'\bI:\s*(-?[\d.]+)\s+LUFS', summary)
        peak = re.search(r'\bPeak:\s*(-?[\d.]+)\s+dBFS', summary)
        staged.replace(output)
    return {'video_seconds': round(vd, 3), 'narration_seconds': round(nd, 3),
            'playback_rate': round(speed, 3), 'rendered_seconds': round(outd, 3),
            'audio_seconds': round(out_audio, 3), 'mixed_existing_bed': has_bed,
            'integrated_lufs': float(integrated[1]) if integrated else None,
            'true_peak_dbtp': float(peak[1]) if peak else None,
            'audio_audit_tail': loud[-1200:], 'google_audio_verified': False}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--video', type=Path, required=True)
    p.add_argument('--output', type=Path, required=True)
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument('--voice-file', type=Path)
    group.add_argument('--script', type=Path)
    p.add_argument('--voice', default='Kore')
    p.add_argument('--model', default=DEFAULT_MODEL)
    p.add_argument('--style', default=DEFAULT_STYLE)
    p.add_argument('--max-rate', type=float, default=1.16)
    p.add_argument('--report', type=Path)
    args = p.parse_args()
    if args.report and args.report.resolve() in {p.resolve() for p in
                                                (args.video, args.output, args.script, args.voice_file) if p}:
        p.error('--report must not overwrite media or script inputs or the output')
    if args.script:
        with tempfile.TemporaryDirectory(prefix='watad-narration-') as scratch:
            narration = Path(scratch) / 'narration.wav'
            google_voice(args.script.read_text(encoding='utf-8'), narration,
                         args.model, args.voice, style=args.style)
            report = master(args.video, narration, args.output, args.max_rate)
    else:
        report = master(args.video, args.voice_file, args.output, args.max_rate)
    report.update({'model': args.model if args.script else None,
                   'source': 'google' if args.script else 'provided-file',
                   'google_audio_verified': bool(args.script),
                   'pronunciation_reviewed': False, 'output': str(args.output)})
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k: v for k, v in report.items() if k != 'audio_audit_tail'}, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as exc:
        print(f'WATAD voice failed: {exc.stderr.decode(errors="replace")[-2000:]}', file=sys.stderr)
        sys.exit(2)
    except (ValueError, RuntimeError, OSError, subprocess.TimeoutExpired) as exc:
        print(f'WATAD voice failed: {exc}', file=sys.stderr)
        sys.exit(2)
