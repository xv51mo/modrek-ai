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


def verify(page, file, audio=False, dimensions=(1080, 1920)):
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
    assert (video["width"], video["height"]) == dimensions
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
    system_chromium = Path("/usr/lib/chromium/chromium")
    executable = os.getenv("CHROMIUM_PATH") or (
        str(system_chromium)
        if system_chromium.is_file()
        else driver.chromium.executable_path
    )
    browser = driver.chromium.launch(
        executable_path=executable,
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
    page.click("#generateBtn")
    page.click("#cancel")
    page.locator("#pipelineWrap").wait_for(state="hidden")
    page.fill("#promptInput", "ليش نشوف وجه واحد للقمر؟")
    page.click("#generateBtn")
    verify(page, Path(temp) / "draft.mp4")
    assert not page.locator("#voiceScriptPreview, #progressBar, #resultTitle").count()
    page.click("#toggleEditScriptBtn")
    assert "القمر" in page.input_value("#editVoiceInput")
    page.click("#toggleEditScriptBtn")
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
    page.click("#toggleEditScriptBtn")
    assert "العنوان الجديد" in page.input_value("#editHookInput")
    assert "الغروب" in page.input_value("#editVoiceInput")
    assert not errors, errors
    assert set(requests) <= {None, urlparse(url).hostname}, requests
    page.click("#openSettingsBtn")
    page.check("#online")
    page.select_option("#voice", "silent")
    page.click("#saveSettingsBtn")
    page.route("https://ar.wikipedia.org/**", lambda route: route.abort())
    page.fill("#promptInput", "مشتلنا بالبصرة")
    page.click("#generateBtn")
    page.wait_for_selector("#ideaReview:visible")
    assert page.input_value("#reviewBody") == "مشتلنا بالبصرة"
    assert not page.is_visible("#downloadVideoBtn")
    assert not page.is_visible("#reviewEvidence")
    assert page.is_visible("#privateIdea")
    page.click("#acceptReview")
    verify(page, Path(temp) / "idea-without-search.mp4")
    page.click("#toggleEditScriptBtn")
    assert page.input_value("#editVoiceInput") == "مشتلنا بالبصرة"
    page.click("#toggleEditScriptBtn")
    page.fill("#promptInput", "سويلي إعلان لمشروع ورد بالبصرة")
    page.click("#generateBtn")
    page.wait_for_selector("#ideaReview:visible")
    assert page.input_value("#reviewBody") == "سويلي إعلان لمشروع ورد بالبصرة"
    assert not page.is_visible("#resultSection")
    ad = "ورد البصرة. شنو لون الورد اللي تحب تهديه اليوم؟"
    page.fill("#reviewBody", ad)
    page.click("#acceptReview")
    verify(page, Path(temp) / "creative.mp4")
    page.click("#toggleEditScriptBtn")
    assert page.input_value("#editVoiceInput") == ad
    page.click("#toggleEditScriptBtn")
    page.click("[data-mode=chat]")
    page.fill("#promptInput", "هلو")
    page.click("#generateBtn")
    assert page.is_visible("#deviceIntro")
    assert page.input_value("#promptInput") == "هلو"
    assert not page.locator(".assistant").count()
    assert "نموذج الجهاز" in page.inner_text("#error")
    assert not any("huggingface" in (r or "") for r in requests)
    page.click("[data-mode=clip]")
    original = Path(temp) / "clip.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=s=640x360:d=3:r=30",
            "-i",
            str(tone),
            "-shortest",
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            str(original),
        ],
        check=True,
    )
    page.set_input_files("#clipFile", original)
    with page.expect_download() as copied:
        page.click("#duplicate")
    assert copied.value.path().read_bytes() == original.read_bytes()
    assert page.input_value("#clipMode") == "style"
    page.select_option("#clipMode", "overlay")
    page.fill("#promptInput", "لقطات سريعة من الفيديو")
    page.click("#generateBtn")
    page.wait_for_selector("#downloadVideoBtn:visible, #error:visible", timeout=30000)
    assert not page.is_visible("#error"), page.inner_text("#error")
    with page.expect_download() as rendered:
        page.click("#downloadVideoBtn")
    edited = rendered.value.path()
    probe = json.loads(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", edited]
        )
    )["streams"]
    assert any(s.get("width") == 640 and s["height"] == 360 for s in probe)
    assert any(s["codec_type"] == "audio" for s in probe)
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-xerror",
            "-i",
            edited,
            "-fps_mode",
            "passthrough",
            "-f",
            "null",
            "-",
        ],
        check=True,
    )
    page.select_option("#clipMode", "style")
    page.click("#openSettingsBtn")
    page.select_option("#voice", "silent")
    page.click("#saveSettingsBtn")
    page.click("#generateBtn")
    verify(page, Path(temp) / "inspired.mp4", audio=True, dimensions=(640,360))
    page.click("#editCuts")
    assert page.input_value("#cutLine").strip()=="لقطات سريعة من الفيديو"
    page.select_option("#cutPlace","top")
    page.select_option("#cutEffect","slide")
    page.fill("#cutLine", "تحرير اللقطة الأولى")
    page.check("#muteClip")
    page.click("#cutSave")
    verify(page, Path(temp)/"silent.mp4", dimensions=(640,360))
    page.click("#toggleEditScriptBtn")
    assert page.input_value("#editVoiceInput") == "تحرير اللقطة الأولى"
    page.click("[data-mode=script]")
    script = "تأسست شركة إنفيديا سنة 1993.\nبطاقة الرسوميات تستخدم معالجات كثيرة."
    page.fill("#promptInput", script)
    page.click("#generateBtn")
    verify(page, Path(temp) / "literal.mp4")
    page.click("#toggleEditScriptBtn")
    assert page.input_value("#editVoiceInput") == script
    assert not page.is_visible("#editHookInput")
    assert not errors, errors
    browser.close()
