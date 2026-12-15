"""Exercise the private WATAD HTTP entry point, without real credentials or API calls."""
import os
import json
import tempfile
import time
import wave
import re
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

from starlette.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "studio"))
import gemini_writer
import watad_motion
import watad_server
import watad_v3

AUTH = ("modrek", "fake-test-only-password")
ORIGIN = "https://test.example"


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.addCleanup(patch.stopall)
        patch.dict(os.environ, {"GEMINI_API_KEY":"", "WATAD_WRITER_PROVIDER":"gemini"}).start()
        self.client = TestClient(watad_server.create_app(AUTH[1], {ORIGIN}), base_url=ORIGIN)
        self.auth = {"auth": AUTH}

    def test_main_route_discovery_and_asset_private(self):
        self.assertEqual(self.client.get("/health").status_code, 200)
        for route in ("/", "/motion", "/motion/status", "/watad/app.js"):
            self.assertEqual(self.client.get(route).status_code, 401)
            r = self.client.get(route, **self.auth)
            self.assertEqual(r.status_code, 200, route)
            self.assertIn("no-store", r.headers["cache-control"])
        self.assertEqual(self.client.get("/motion/status", **self.auth).json(),
                         {"service":"watad-motion","path":"/motion"})
        self.assertEqual(self.client.get("/watad/not-a-file.js", **self.auth).status_code, 404)
        self.assertIn("Fenrir", self.client.get("/motion", **self.auth).text)
        self.assertEqual(self.client.get("/studio/gemini_writer.py", **self.auth).status_code, 404)

    def test_mutation_and_job_start(self):
        html = self.client.get("/motion", **self.auth).text
        token = re.search(r'let csrf="([A-Za-z0-9_-]+)"', html)[1]
        topic = {"topic": "طريقة إضافة ترجمة خارجية في VLC"}
        post = lambda headers, data=topic: self.client.post("/motion/jobs", **self.auth, headers=headers, json=data)
        self.assertEqual(post({}).status_code, 403)
        self.assertEqual(post({"Origin":"https://evil.example", "X-Modrek-CSRF":token}).status_code,403)
        headers = {"Origin":ORIGIN, "X-Modrek-CSRF":token}
        self.assertEqual(post(headers).status_code,503)
        self.assertEqual(post(headers, {"topic":"a"*10000}).status_code,400)
        self.assertEqual(post({**headers,"Origin":"null"}).status_code,403)
        self.assertEqual(post({**headers,"Origin":"null","Sec-Fetch-Site":"cross-site"}).status_code,403)
        self.assertEqual(post({**headers,"Origin":"null","Sec-Fetch-Site":"same-origin"}).status_code,503)
        self.assertEqual(post({**headers,"Origin":"https://evil.example","Sec-Fetch-Site":"same-origin"}).status_code,403)
        self.assertEqual(post({**headers,"X-Modrek-CSRF":"wrong","Sec-Fetch-Site":"same-origin"}).json()["code"],"csrf_expired")
        self.assertEqual(self.client.get("/motion", **self.auth).headers["Referrer-Policy"],"same-origin")
        with patch.dict(os.environ, {"GEMINI_API_KEY":"fake-for-mock"}), patch.object(watad_motion, "ACTIVE", None), patch.object(watad_motion, "JOBS", {}):
            with patch.object(watad_motion.threading, "Thread") as thread:
                r = post(headers)
                self.assertEqual(r.status_code, 202, r.text)
                job = r.json()["id"]
                self.assertEqual(thread.call_args.kwargs["args"], (job, topic["topic"]))
                self.assertEqual(post(headers).status_code,409)
                self.assertEqual(self.client.get("/motion/jobs/"+job, **self.auth).json()["state"],4)
                self.assertEqual(self.client.get(f"/motion/files/{job}/final.mp4", **self.auth).status_code,404)

    def test_resume_rate_limited_job_without_replanning(self):
        html = self.client.get("/motion", **self.auth).text
        token = re.search(r'let csrf="([A-Za-z0-9_-]+)"', html)[1]
        headers = {"Origin":ORIGIN, "X-Modrek-CSRF":token}
        job = "b"*32
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ, {"GEMINI_API_KEY":"fake-quota"}):
            with patch.object(watad_motion, "ROOT", Path(work)), patch.object(watad_motion, "ACTIVE", None), patch.object(watad_motion, "JOBS", {}), patch.object(watad_motion.threading, "Thread") as thread:
                folder = Path(work)/job
                folder.mkdir()
                (folder/"plan.json").write_text(json.dumps({"topic":"موضوع محفوظ"}))
                marker = folder/"voice-limited"
                marker.touch()
                self.assertTrue(self.client.get("/motion/jobs/"+job, **self.auth).json()["retry_voice"])
                route = "/motion/jobs/"+job+"/resume-voice"
                self.assertEqual(self.client.post(route, **self.auth, headers=headers).status_code,429)
                past = time.time()-90
                os.utime(marker,(past,past))
                self.assertEqual(self.client.post(route, **self.auth, headers=headers).status_code,202)
                self.assertEqual(thread.call_args.kwargs["args"], (job,"موضوع محفوظ",True))


    def test_retry_targets_exact_older_draft_and_preserves_release_gate(self):
        html = self.client.get("/motion", **self.auth).text
        token = re.search(r'let csrf="([A-Za-z0-9_-]+)"', html)[1]
        headers = {"Origin": ORIGIN, "X-Modrek-CSRF": token}
        stale, newer, rejected, missing = (value*32 for value in "abcd")
        unavailable = {"pass": False, "review_status": "unavailable", "criteria": {},
                       "technical": {"errors": []}, "reason": "Google unavailable"}
        denied = dict(unavailable, review_status="rejected")
        approved = dict(unavailable, **{"pass": True, "review_status": "passed"})
        scenes = [{"narration":"صوت محفوظ"} for _ in range(5)]
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ, {"GEMINI_API_KEY":"fake-review-only"}):
            root = Path(work)
            for job in (stale, newer, rejected, missing):
                folder = root/job
                folder.mkdir()
                (folder/"plan.json").write_text(json.dumps({"topic":job, "scenes":scenes}), encoding="utf-8")
                (folder/"review.json").write_text(json.dumps(denied if job==rejected else unavailable))
                if job != missing:
                    (folder/"draft.mp4").write_bytes(job.encode())
            age_files = lambda job: [os.utime(root/job/f,(1,1)) for f in ("draft.mp4","review.json")]
            status = lambda job: self.client.get(f"/motion/jobs/{job}", **self.auth).json()
            retry = lambda job, h=headers: self.client.post(f"/motion/jobs/{job}/retry-review", **self.auth, headers=h)
            video = f"/motion/files/{stale}/final.mp4"
            with patch.object(watad_motion,"ROOT",root), patch.object(watad_motion,"ACTIVE",None), patch.object(watad_motion,"JOBS",{}), \
                 patch.object(watad_motion.threading,"Thread") as thread, patch.object(watad_v3,"review", side_effect=[unavailable,approved]) as review, \
                 patch.object(watad_v3,"plan") as writer, patch.object(watad_v3,"generate_narration") as voice, patch.object(watad_v3,"render") as render:
                self.assertIn("أعد مراجعة الفيديو المحفوظ",html)
                self.assertTrue(status(stale)["retry_review"])
                self.assertFalse(status(missing)["retry_review"])
                self.assertEqual(retry(missing).status_code,404)
                self.assertEqual(retry(rejected).status_code,404)
                self.assertEqual(retry(stale, {}).status_code,403)
                self.assertEqual(retry(stale, dict(headers, Origin="https://test.invalid")).status_code,403)
                self.assertEqual(self.client.post(f"/motion/jobs/{stale}/retry-review", headers=headers).status_code,401)
                self.assertEqual(retry(stale).status_code,429)
                age_files(stale)
                self.assertEqual(retry(stale).status_code,202)
                self.assertEqual(retry(newer).status_code,409)
                self.assertEqual(status(stale)["stage"],"reviewing")
                thread.call_args.kwargs["target"](*thread.call_args.kwargs["args"])
                self.assertEqual(status(stale)["stage"],"review_unavailable")
                self.assertTrue(status(stale)["retry_review"])
                self.assertEqual(self.client.get(video, **self.auth).status_code,404)
                self.assertEqual((root/stale/"draft.mp4").read_bytes(),stale.encode())
                self.assertEqual(retry(stale).status_code,429)
                age_files(stale)
                self.assertEqual(retry(stale).status_code,202)
                thread.call_args.kwargs["target"](*thread.call_args.kwargs["args"])
                self.assertEqual(status(stale)["stage"],"done")
                self.assertEqual(self.client.get(video, **self.auth).content,stale.encode())
                self.assertEqual(retry(stale).status_code,404)
                self.assertEqual((root/newer/"draft.mp4").read_bytes(),newer.encode())
                self.assertEqual(review.call_count,2)
                self.assertTrue(all(c.args == (root/stale/"draft.mp4",stale,scenes) for c in review.call_args_list))
                for untouched in (writer,voice,render): untouched.assert_not_called()


class VoiceCacheTests(unittest.TestCase):
    def test_saved_scene_avoids_duplicate_provider_request(self):
        def synth(text, output):
            with wave.open(str(output),"wb") as f:
                f.setparams((1,2,24000,0,"NONE","not compressed"))
                f.writeframes(b"\x10\x00"*1500)
        with tempfile.TemporaryDirectory() as work, patch.object(watad_v3,"generate_narration",side_effect=synth) as caller:
            tem = Path(work)
            first, second = tem/"first.wav", tem/"second.wav"
            watad_v3.saved_voice_synthesizer(tem)("صوت أول",first)
            watad_v3.saved_voice_synthesizer(tem)("صوت أول",second)
            self.assertEqual(caller.call_count,1)
            self.assertEqual(first.read_bytes(),second.read_bytes())
            watad_v3.saved_voice_synthesizer(tem)("صوت مختلف",second)
            self.assertEqual(caller.call_count,2)


class WriterTests(unittest.TestCase):
    def test_retry_on_transient_error_without_faking_writing(self):
        from unittest.mock import MagicMock
        first, second = MagicMock(), MagicMock()
        first.__enter__.return_value.ok = False
        first.__enter__.return_value.status_code = 503
        second.__enter__.return_value.ok = True
        second.__enter__.return_value.json.return_value = {"steps":[{"type":"model_output","content":[{"type":"text","text":'{"needs_verification":true,"scenes":[]}' }]}]}
        with patch.dict(os.environ, {"GEMINI_API_KEY":"fake-test-only", "WATAD_GEMINI_WRITER_MODEL":""}), \
             patch.object(gemini_writer, "sleep"), patch("gemini_writer.requests.post", side_effect=[first, second]) as post:
            self.assertTrue(gemini_writer.request("system","brief")["needs_verification"])
            self.assertEqual(post.call_count, 2)
            self.assertEqual([x.kwargs["json"]["model"] for x in post.call_args_list], list(gemini_writer.FALLBACK_MODELS))

    def test_report_google_quota_and_do_not_repeat_it(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY":"fake-only"}), patch("gemini_writer.requests.post") as post:
            r = post.return_value.__enter__.return_value
            r.ok = False
            r.status_code = 429
            with self.assertRaisesRegex(RuntimeError, "حد طلبات كتابة السكربت"):
                gemini_writer.request("system","brief")
            self.assertEqual(post.call_count,1)

    def test_timeout_calls_only_one_fallback_and_explains_stop(self):
        import requests
        with patch.dict(os.environ, {"GEMINI_API_KEY":"fake-only"}), patch.object(gemini_writer,"sleep"), \
             patch("gemini_writer.requests.post",side_effect=requests.ReadTimeout) as post:
            with self.assertRaisesRegex(RuntimeError,"ضمن الوقت المحدد"):
                gemini_writer.request("system","brief")
            self.assertEqual(post.call_count,2)
            self.assertTrue(all(c.kwargs["timeout"] == (5,25) for c in post.call_args_list))

    def test_writer_icon_shortlist_keeps_topic_related_and_neutral_icons(self):
        installed = ["clipboard-copy", "circle", "folder-open", "video", "check", "mic"] + ["mock-"+str(i) for i in range(1000)]
        offered=watad_v3.writer_icons("clipboard in VLC",installed)
        self.assertIn("clipboard-copy",offered)
        self.assertIn("circle",offered)
        self.assertLess(len(offered),100)

    def test_cookie_free_stateless_endpoint_and_schema(self):
        fake = {"needs_verification": True, "scenes": []}
        with patch.dict(os.environ, {"GEMINI_API_KEY":"fake-key-fixture"}), patch("gemini_writer.requests.post") as post:
            r = post.return_value.__enter__.return_value
            r.ok = True
            r.json.return_value = {"steps":[{"type":"model_output","content":[{"type":"text","text":'{"needs_verification":true,"scenes":[]}' }]}]}
            self.assertEqual(gemini_writer.request("system","brief"), fake)
            self.assertEqual(post.call_args.args[0], gemini_writer.ENDPOINT)
            options = post.call_args.kwargs
            self.assertIs(options["allow_redirects"],False)
            self.assertIs(options["json"]["store"],False)
            self.assertEqual(options["json"]["generation_config"]["thinking_level"],"low")
            self.assertLessEqual(options["json"]["generation_config"]["max_output_tokens"],3072)
            self.assertNotIn("fake-key",str(options["json"]))
            self.assertEqual(options["headers"],{"x-goog-api-key":"fake-key-fixture"})

if __name__ == "__main__":
    unittest.main()
