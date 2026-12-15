import base64
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

import fenrir_voice as voice


def wav_bytes():
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as wav:
        wav.setparams((1, 2, 24000, 0, 'NONE', 'not compressed'))
        wav.writeframes(bytes(48000))
    return buf.getvalue()


class FenrirTests(unittest.TestCase):
    def test_separate_arabic_text_and_style_verify_wav(self):
        wav = wav_bytes()
        data = base64.b64encode(wav).decode('ascii')
        mock_response = json.dumps({'steps': [{'type': 'model_output',
                                              'content': [{'type': 'audio', 'data': data}]}]}).encode()
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {'GEMINI_API_KEY': 'mock-only'}), patch.object(voice.urllib.request, 'build_opener') as opener:
            opener.return_value.open.return_value = io.BytesIO(mock_response)
            path = Path(directory) / 'voice.wav'
            self.assertEqual(voice.generate_narration('نص تجريبي', path), 1.0)
            self.assertEqual(path.read_bytes(), wav)
            request = opener.return_value.open.call_args.args[0]
            payload = json.loads(request.data)
            self.assertEqual(request.full_url, voice.URL)
            self.assertEqual(request.get_header('X-goog-api-key'), 'mock-only')
            self.assertNotIn(b'mock-only', request.data)
            part = payload['input'][0]['content'][0]
            self.assertEqual(part['text'], 'نص تجريبي')
            self.assertIn('Iraqi', part['annotations'][0]['style'])
            self.assertEqual(payload['generation_config']['speech_config'], [{'voice': 'Fenrir'}])
            self.assertIsNone(opener.call_args.args[0].redirect_request(request, None, 307, '', {}, 'https://example.org'))

    def test_missing_key_does_not_send(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(voice.urllib.request, 'build_opener') as opener:
            with self.assertRaisesRegex(RuntimeError, 'GEMINI_API_KEY'):
                voice.generate_narration('نص تجريبي', 'ignored.wav')
            opener.assert_not_called()

    def test_rejects_truncated_wave(self):
        with self.assertRaisesRegex(ValueError, 'incomplete'):
            voice.validate_wav(wav_bytes()[:-2])


if __name__ == '__main__':
    unittest.main()
