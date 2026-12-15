import base64
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import urllib.request
import wave

import watad_voice as w


def fake_wav():
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as f:
        f.setparams((1, 2, 24000, 0, 'NONE', 'not compressed'))
        f.writeframes(bytes(48000))
    return buffer.getvalue()


class GoogleContractTests(unittest.TestCase):
    def test_arabic_transcript_and_style_are_separate_and_wav_is_valid(self):
        raw = fake_wav()
        content = {'type': 'audio', 'data': base64.b64encode(raw).decode()}
        fixture = json.dumps({'steps': [{'type': 'model_output', 'content': [content]}]}).encode()
        transcript = 'هذا نص التعليق العربي.'
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'GEMINI_API_KEY': 'mock-only'}), patch.object(w.urllib.request, 'build_opener') as opener:
            opener.return_value.open.return_value = io.BytesIO(fixture)
            dst = w.google_voice(transcript, Path(tmp) / 'narration.wav', style='Natural delivery')
            request = opener.return_value.open.call_args.args[0]
            payload = json.loads(request.data)
            block = payload['input'][0]['content'][0]
            self.assertEqual(request.full_url, w.GEMINI_ENDPOINT)
            self.assertEqual(request.get_header('X-goog-api-key'), 'mock-only')
            self.assertNotIn('mock-only', request.data.decode())
            self.assertEqual(block['text'], transcript)
            self.assertEqual(block['annotations'][0]['style'], 'Natural delivery')
            self.assertEqual(payload['response_format']['mime_type'], 'audio/wav')
            self.assertEqual(dst.read_bytes(), raw)
            handler = opener.call_args.args[0]
            self.assertIsNone(handler.redirect_request(request, None, 302, '', {}, 'https://example.org'))

    def test_missing_key_and_bad_endpoint_do_not_send(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(w.urllib.request, 'build_opener') as opener:
            with self.assertRaisesRegex(RuntimeError, 'GEMINI_API_KEY'):
                w.google_voice('نص', 'ignored.wav')
            with self.assertRaisesRegex(ValueError, 'official'):
                w.google_voice('نص', 'ignored.wav', endpoint='https://example.org')
            opener.assert_not_called()

    def test_rejects_truncated_or_non_audio_response(self):
        self.assertRaises(RuntimeError, w._validate_wav, fake_wav()[:-2])
        with patch.dict(os.environ, {'GEMINI_API_KEY': 'mock-only'}), patch.object(w.urllib.request, 'build_opener') as opener:
            opener.return_value.open.return_value = io.BytesIO(b'{"steps":[]}')
            with self.assertRaisesRegex(RuntimeError, 'no decodable audio'):
                w.google_voice('نص', 'ignored.wav')


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'FFmpeg and ffprobe required')
class RealRenderTests(unittest.TestCase):
    def test_renders_silent_and_short_music_inputs_and_checks_duration(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            wav = tmp / 'narration.wav'
            short_wav = tmp / 'long.wav'
            for path, seconds in ((wav, 1.1), (short_wav, 3)):
                w.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                       f'sine=frequency=620:duration={seconds}', str(path)])
            for bed in (False, True):
                with self.subTest(existing_music=bed):
                    video = tmp / f'video-{bed}.mp4'
                    cmd = ['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                           'color=c=black:s=160x120:r=25:d=2']
                    if bed:
                        cmd += ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=0.3',
                                '-c:a', 'aac']
                    w.run([*cmd, '-c:v', 'mpeg4', str(video)])
                    output = tmp / f'mixed-{bed}.mp4'
                    report = w.master(video, wav, output)
                    self.assertTrue(output.exists())
                    self.assertEqual(report['mixed_existing_bed'], bed)
                    self.assertAlmostEqual(report['audio_seconds'], 2, delta=0.05)
                    self.assertAlmostEqual(report['rendered_seconds'], 2, delta=0.05)
                    self.assertIsNotNone(report['integrated_lufs'])
                    self.assertIsNotNone(report['true_peak_dbtp'])
                    self.assertFalse(report['google_audio_verified'])
                    with self.assertRaisesRegex(ValueError, 'shorten script'):
                        w.master(video, short_wav, output)
                    with self.assertRaisesRegex(ValueError, 'not overwrite'):
                        w.master(video, wav, video)


if __name__ == '__main__':
    unittest.main()
