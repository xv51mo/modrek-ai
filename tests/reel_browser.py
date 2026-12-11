import base64
import json
import math
import os
import struct
import subprocess
import tempfile
import wave
from pathlib import Path

from playwright.sync_api import sync_playwright


def export(page, destination):
    page.locator("#btnExport").click()
    page.locator("#downloadLink").wait_for(timeout=30000)
    with page.expect_download() as download:
        page.locator("#downloadLink").click()
    download.value.save_as(destination)
    info = json.loads(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", destination]
        )
    )["streams"]
    print(
        [
            (x.get("codec_name"), x.get("duration"), x.get("width"), x.get("height"))
            for x in info
        ]
    )
    assert {s["codec_type"] for s in info} == {"audio", "video"}
    assert any(x.get("width") == 1080 and x.get("height") == 1920 for x in info)
    samples = subprocess.check_output(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-i",
            destination,
            "-map",
            "0:a:0",
            "-ac",
            "1",
            "-ar",
            "8000",
            "-f",
            "s16le",
            "-",
        ]
    )
    assert (
        len(samples) > 42000
        and max(v[0] for v in struct.iter_unpack("<h", samples)) > 500
    )
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-xerror",
            "-i",
            destination,
            "-fps_mode",
            "passthrough",
            "-enc_time_base:v",
            "-1",
            "-f",
            "null",
            "-",
        ],
        check=True,
    )


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    wav = str(Path(tmp) / "sound.wav")
    video = str(Path(tmp) / "local.mp4")
    b = p.chromium.launch(
        executable_path="/usr/bin/chromium",
        args=["--no-sandbox", "--disable-dev-shm-usage"],
    )
    page = b.new_page(viewport={"width": 1280, "height": 800})
    page.set_default_timeout(9000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on(
        "console",
        lambda msg: print("Console", msg.text[:180]) if msg.type == "error" else None,
    )

    def click(id):
        page.locator("#" + id).click()

    photos = ["reel/assets/earth_atmos_2048.jpg", "reel/assets/earth_lights_2048.png"]
    with wave.open(wav, "wb") as file:
        file.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        file.writeframes(
            b"".join(
                struct.pack("<h", int(2400 * math.sin(2 * math.pi * 440 * n / 16000)))
                for n in range(48000)
            )
        )
    requests = []

    def fake(route):
        req = route.request
        path = req.url.split("/v1beta/")[-1]
        requests.append(path)
        if req.headers.get("x-goog-api-key") == "rejected-test":
            return route.fulfill(
                status=400,
                json={"error": {"message": "API key not valid. Please pass a valid API key."}},
            )

        def model(name, kind="generateContent"):
            return {"name": "models/" + name, "supportedGenerationMethods": [kind]}

        if path.startswith("models?"):
            return route.fulfill(
                json={
                    "models": [
                        model("gemini-flash-latest"),
                        model("imagen-4.0-generate-001", "predict"),
                        model("veo-3.1-generate-preview", "predictLongRunning"),
                    ]
                }
            )
        if "flash-latest" in path:
            data = {
                "veo_prompt": "a planet",
                "reasoning": "ملخص تجريبي",
                "scenes": [
                    {"narration": "شاهد " + str(i), "image_prompt": "scene" + str(i)}
                    for i in range(5)
                ],
            }
            return route.fulfill(
                json={
                    "candidates": [{"content": {"parts": [{"text": json.dumps(data)}]}}]
                }
            )
        if "imagen" in path:
            return route.fulfill(
                json={
                    "predictions": [
                        {
                            "bytesBase64Encoded": base64.b64encode(
                                Path(photos[0]).read_bytes()
                            ).decode()
                        }
                    ]
                }
            )
        if "veo-" in path:
            if sum("veo-" in v for v in requests) == 1:
                return route.fulfill(status=403, json={"error": {"message": "denied"}})
            return route.fulfill(json={"name": "operations/video1"})
        if path == "operations/video1":
            uri = "https://generativelanguage.googleapis.com/v1beta/files/result"
            return route.fulfill(
                json={
                    "done": True,
                    "response": {
                        "generateVideoResponse": {
                            "generatedSamples": [{"video": {"uri": uri}}]
                        }
                    },
                }
            )
        if path == "files/result":
            return route.fulfill(
                body=Path(video).read_bytes(), content_type="video/mp4"
            )
        route.abort()

    page.route("https://generativelanguage.googleapis.com/**", fake)
    page.goto(
        os.getenv("MODREK_EDITOR_URL", "http://localhost:3000/reels"),
        wait_until="networkidle",
    )
    click("btnPlay")
    page.wait_for_timeout(650)
    click("btnPlay")
    assert float(page.locator("#seek").input_value()) > 0.2
    # Legacy keys are not sent automatically. A rejected key must not be retried.
    page.evaluate("localStorage.setItem('modrek_gemini_key', 'stale-test')")
    page.reload(wait_until="networkidle")
    click("example")
    click("btnGenerate")
    assert page.locator("#apiKeyInput").input_value() == ""
    assert not requests
    click("forget")
    page.fill("#apiKeyInput", "rejected-test")
    click("setKey")
    click("btnGenerate")
    page.locator("#keyStatus").filter(has_text="غير صالح").wait_for()
    assert page.locator("#apiKeyInput").input_value() == ""
    assert len(requests) == 1
    click("useFiles")
    assert page.locator("#localFields").is_visible()
    requests.clear()
    page.locator("#pictures").set_input_files(photos)
    page.wait_for_selector(".scene textarea")
    page.locator("textarea").nth(1).fill("أهلًا بكم")
    page.locator("#audioUpload").set_input_files(wav)
    page.locator("#clearAudio").wait_for()
    click("btnGenerate")
    assert page.locator("#previewLabel").inner_text() == "من ملفاتي"
    assert not requests
    export(page, video)
    click("resetExport")
    export(page, str(Path(tmp) / "repeat.mp4"))
    click("aiMode")
    click("example")
    click("review")
    page.fill("#apiKeyInput", "fake-test")
    click("testKey")
    page.locator("#keyStatus").filter(has_text="نجح").wait_for()
    click("setKey")
    click("review")
    page.wait_for_selector("#plan:not([hidden])")
    page.locator("#scenesList textarea").nth(1).fill("المشهد بعد التحرير")
    click("btnGenerate")
    page.locator("#progressMsg").filter(has_text="403").wait_for()
    assert page.locator("#previewLabel").inner_text() == "من ملفاتي"
    assert not any("imagen" in path for path in requests)
    page.select_option("#visualEngine", "images")
    click("btnGenerate")
    page.locator("#previewLabel").filter(has_text="مصوّرة").wait_for()
    assert sum("imagen" in path for path in requests) == 5
    assert not any("tts" in path for path in requests)
    page.select_option("#visualEngine", "veo")
    click("btnGenerate")
    page.locator("#previewLabel").filter(has_text="فيديو Veo").wait_for()
    click("btnPlay")
    page.wait_for_timeout(450)
    click("btnPlay")
    assert float(page.locator("#seek").input_value()) > 0.1
    assert sum("flash-latest" in path for path in requests) == 1
    assert sum("veo-" in path for path in requests) == 2
    assert page.evaluate('localStorage.getItem("modrek_gemini_key")') is None
    print("Requests", requests)
    print("Errors", errors)
    assert not errors, errors
    b.close()

# Verify the independent stock-footage client against both supported server configurations.
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path="/usr/bin/chromium",
        args=["--no-sandbox", "--disable-dev-shm-usage"],
    )
    for source in ("pixabay", "pexels"):
        page = browser.new_page()
        sent = []

        def endpoint(route, *, source=source, sent=sent):
            request = route.request
            if request.url.endswith("/"):
                text = Path("studio/index.html").read_text()
                if source == "pixabay":
                    text = text.replace("__MODREK_CSRF_TOKEN__", "test-token").replace(
                        "__MODREK_SOURCE__", source
                    )
                return route.fulfill(body=text, content_type="text/html; charset=utf-8")
            if request.method == "POST":
                sent.append(
                    (
                        request.post_data_json["video_source"],
                        request.headers.get("x-modrek-csrf"),
                    )
                )
                return route.fulfill(json={"data": {"task_id": "test-job"}})
            if request.url.endswith("/test-job"):
                return route.fulfill(status=404, json={"message": "gone"})
            return route.fulfill(json={"data": {}})

        page.route("https://local.test/**", endpoint)
        page.goto("https://local.test/")
        page.locator("#topic").fill("سماء الليل")
        page.locator("#generate").click()
        page.locator("#status").filter(has_text="لم تعد المهمة").wait_for(timeout=5000)
        print("Stock source", source, sent)
        assert sent == [(source, "test-token" if source == "pixabay" else None)]
        assert page.locator("#resume").is_hidden()
        page.close()
    browser.close()
