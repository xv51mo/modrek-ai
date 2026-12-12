"""Mobile smoke test for the static Pages build. No external AI or credentials."""

import itertools
import json
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

url = os.getenv("WATAD_URL", "http://127.0.0.1:3153/")


def verify(page, file, audio=False):
    page.locator("#pipelineWrap").wait_for(state="hidden", timeout=120000)
    assert not page.is_visible("#error"), page.inner_text("#error")
    player = page.locator("#videoPlayer")
    player.wait_for()
    player.evaluate(
        "video => video.readyState >= 2 || new Promise((r, e) => {video.onloadeddata=()=>r(true);video.onerror=()=>e('decode');})"
    )
    with page.expect_download() as download:
        page.click("#downloadVideoBtn")
    download.value.save_as(file)
    streams = json.loads(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", file]
        )
    )["streams"]
    video = next(s for s in streams if s["codec_type"] == "video")
    assert (video["width"], video["height"]) == (1080, 1920)
    assert any(s["codec_type"] == "audio" for s in streams) == audio
    if audio:
        raw = subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "a:0",
                "-show_entries",
                "packet=pts",
                "-of",
                "json",
                file,
            ]
        )
        stamps = [int(packet["pts"]) for packet in json.loads(raw)["packets"]]
        assert stamps and all(y > x for x, y in itertools.pairwise(stamps)), (
            "Repeated audio timestamp"
        )
        sound = next(s for s in streams if s["codec_type"] == "audio")
        assert abs(float(sound["duration"]) - float(video["duration"])) < 0.08
    assert page.evaluate("document.body.scrollWidth<=innerWidth")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-xerror", "-i", file, "-f", "null", "-"], check=True
    )
    print(
        download.value.suggested_filename,
        video["codec_name"],
        video["avg_frame_rate"],
        video.get("duration"),
        file.stat().st_size,
    )


with sync_playwright() as driver, tempfile.TemporaryDirectory() as temp:
    browser = driver.chromium.launch(
        executable_path="/usr/bin/chromium",
        args=["--no-sandbox", "--disable-dev-shm-usage"],
    )
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True
    )
    errors = []
    requests = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda req: requests.append(urlparse(req.url).hostname))
    assert page.goto(url, wait_until="networkidle").status == 200
    print(page.title(), flush=True)
    assert "WATAD TECH" in page.title()
    page.click("#generateBtn")
    assert page.is_visible("#toast")
    page.click("#openSettingsBtn")
    page.uncheck("#online")
    page.click("#saveSettingsBtn")
    page.click("#extras")
    page.locator("#ideas button").last.click()
    page.press("#promptInput", "Enter")
    page.click("#cancel")
    page.locator("#pipelineWrap").wait_for(state="hidden")
    page.fill("#promptInput", "رحلة على نهر دجلة، مدينة بغداد")
    page.click("#generateBtn")
    verify(page, Path(temp) / "draft.mp4")
    assert "دجلة" in page.inner_text("#voiceScriptPreview")
    tone = Path(temp) / "tone.wav"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=320:duration=11.5",
            tone,
        ],
        check=True,
    )
    page.click("#openSettingsBtn")
    page.select_option("#voice", "file")
    page.set_input_files("#audioFile", tone)
    page.click("#saveSettingsBtn")
    page.click("#toggleEditScriptBtn")
    page.fill("#editHookInput", "العنوان الجديد")
    page.fill("#editVoiceInput", "مدينة بغداد\nالشمس عند الغروب")
    page.click("#reproduceBtn")
    verify(page, Path(temp) / "edit.mp4", audio=True)
    assert "العنوان الجديد" in page.inner_text("#resultTitle")
    assert "الغروب" in page.inner_text("#voiceScriptPreview")
    assert not errors, errors
    assert set(requests) <= {None, urlparse(url).hostname}, requests
    page.click("#openSettingsBtn")
    page.check("#online")
    page.click("#saveSettingsBtn")
    page.route("https://ar.wikipedia.org/**", lambda route: route.abort())
    page.fill("#promptInput", "موضوع لم نبحث عنه")
    page.click("#generateBtn")
    page.locator("#resultTitle").filter(has_text="لم نبحث عنه").wait_for()
    assert "تعذّر" in page.text_content("#sources")
    page.click("#cancel")
    assert not errors, errors
    browser.close()
