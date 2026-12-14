"""Project recovery journeys on a mobile viewport, with all external traffic blocked.

Run from the repository root while a static server serves it on port 3153:
    python3 tests/watad_projects_browser.py
Requires Playwright, Chromium, FFmpeg and ffprobe. No model, account or key is used.
"""

import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


URL = os.getenv("WATAD_URL", "http://127.0.0.1:3153/")
DRAFT_KEY = "watad-project-draft-v1"


def stored(page):
    return page.evaluate("key => JSON.parse(localStorage.getItem(key))", DRAFT_KEY)


def saved(page, expression, arg=None):
    """Wait for the actual persisted state, including any autosave debounce."""
    page.wait_for_function(
        "arg => { let doc; try { doc = JSON.parse(localStorage.getItem("
        + json.dumps(DRAFT_KEY)
        + ")); } catch { return false; } return doc && ("
        + expression
        + "); }",
        arg=arg,
        timeout=10000,
    )
    return stored(page)


def open_page(browser, deny_storage=False):
    context = browser.new_context(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
        accept_downloads=True,
    )
    if deny_storage:
        context.add_init_script(
            """(() => {
                const original = Storage.prototype.setItem;
                Storage.prototype.setItem = function(key, value) {
                    if (key === 'watad-project-draft-v1')
                        throw new DOMException('Storage is full', 'QuotaExceededError');
                    return original.call(this, key, value);
                };
            })();"""
        )
    remote = []
    errors = []

    def local_only(route):
        host = urlparse(route.request.url).hostname
        if host in (None, urlparse(URL).hostname):
            route.continue_()
        else:
            remote.append(route.request.url)
            route.abort()

    context.route("**/*", local_only)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    response = page.goto(URL, wait_until="networkidle")
    assert response.status == 200
    expect(page.locator("#projectStatus")).to_be_visible()
    return context, page, remote, errors


def check_clean(page, remote, errors):
    assert not errors, errors
    assert not remote, remote
    assert page.evaluate("document.body.scrollWidth <= innerWidth"), "Mobile overflow"


def export_project(page, target):
    with page.expect_download() as download:
        page.click("#saveProjectBtn")
    assert download.value.suggested_filename.endswith(".watad.json")
    download.value.save_as(target)
    data = json.loads(target.read_text(encoding="utf-8"))
    assert data["format"] == "watad-project"
    assert data["version"] == 1
    assert "blob:" not in target.read_text(encoding="utf-8")
    assert "data:image" not in target.read_text(encoding="utf-8")
    return data


def verify_video(page, target, dimensions=(1080, 1920)):
    page.locator("#pipelineWrap").wait_for(state="hidden", timeout=120000)
    assert not page.is_visible("#error"), page.inner_text("#error")
    expect(page.locator("#downloadVideoBtn")).to_be_visible(timeout=120000)
    with page.expect_download() as download:
        page.click("#downloadVideoBtn")
    download.value.save_as(target)
    streams = json.loads(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(target)]
        )
    )["streams"]
    video = next(stream for stream in streams if stream["codec_type"] == "video")
    assert (video["width"], video["height"]) == dimensions
    assert float(video["duration"]) > 0
    subprocess.run(
        ["ffmpeg", "-v", "error", "-xerror", "-i", str(target), "-f", "null", "-"],
        check=True,
    )
    print("Decoded", target.name, video["codec_name"], video["duration"], flush=True)


def text_and_portable_project(browser, temp):
    context, page, remote, errors = open_page(browser)
    idea = "فكرة لمشهد عن بغداد"
    script = "  وتد تك.\n\nتصميم يبدأ بفكرة.  "
    page.fill("#promptInput", idea)
    page.click("[data-mode=script]")
    page.fill("#promptInput", script)
    saved(page, "doc.inputs.script === arg && doc.inputs.idea.length > 0", script)
    page.reload(wait_until="networkidle")
    expect(page.locator("[data-mode=script]")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#promptInput")).to_have_value(script)
    assert not page.is_visible("#pipelineWrap")
    page.click("[data-mode=idea]")
    expect(page.locator("#promptInput")).to_have_value(idea)
    page.click("[data-mode=script]")
    page.click("#generateBtn")
    verify_video(page, temp / "original.mp4")

    # Work typed in the editor matters even before the user re-exports it.
    edited = "نص معدل محفوظ.\nحتى قبل التصدير."
    caption = "كابشن تجريبي للنسخة المعدلة"
    page.click("#toggleEditScriptBtn")
    page.fill("#editVoiceInput", edited)
    page.fill("#caption", caption)
    saved(page, "doc.scriptEdit?.script === arg", edited)
    page.reload(wait_until="networkidle")
    expect(page.locator("#editVoiceInput")).to_be_visible()
    expect(page.locator("#editVoiceInput")).to_have_value(edited)
    expect(page.locator("#caption")).to_have_value(caption)
    assert not page.is_visible("#downloadVideoBtn")
    assert not page.is_visible("#pipelineWrap")

    # An unfinished chat message must not silently enter a project file.
    chat_text = "هذه رسالة محادثة لا تنتمي لملف الفيديو"
    page.click("[data-mode=chat]")
    page.fill("#promptInput", chat_text)
    portable = temp / "project.watad.json"
    exported = export_project(page, portable)
    assert chat_text not in portable.read_text(encoding="utf-8")
    assert "chat" not in exported["inputs"]
    assert "history" not in exported
    assert exported["scriptEdit"]["script"] == edited
    check_clean(page, remote, errors)
    context.close()

    # Opening on a clean device restores work and waits for an explicit render.
    context, page, remote, errors = open_page(browser)
    page.set_input_files("#projectFile", portable)
    expect(page.locator("#editVoiceInput")).to_have_value(edited)
    expect(page.locator("#caption")).to_have_value(caption)
    assert not page.is_visible("#downloadVideoBtn")
    assert not page.is_visible("#pipelineWrap")
    # The main export button must apply recovered edits, not erase them by
    # exporting the previous rendered plan.
    page.click("#retry")
    verify_video(page, temp / "restored.mp4")
    doc = saved(page, "doc.plan.scenes.map(s => s.line).join('') === arg", edited)
    assert doc["plan"]["caption"] == caption

    # A bad import must never replace or erase the currently edited project.
    before = page.input_value("#promptInput")
    before_plan = doc["plan"]
    for name, content in (
        ("invalid.watad.json", b"{not valid JSON"),
        (
            "future.watad.json",
            json.dumps({**exported, "version": 999}, ensure_ascii=False).encode(),
        ),
    ):
        page.click("[data-mode=idea]")
        page.click("[data-mode=script]")
        expect(page.locator("#error")).to_be_hidden()
        page.set_input_files(
            "#projectFile", {"name": name, "mimeType": "application/json", "buffer": content}
        )
        expect(page.locator("#error")).to_be_visible()
        expect(page.locator("#promptInput")).to_have_value(before)
        assert stored(page)["plan"] == before_plan

    # Reset is deliberate, and cancelling it preserves the current draft.
    page.click("#openSettingsBtn")
    page.select_option("#look", "print")
    page.click("#saveSettingsBtn")
    page.click("#newProjectBtn")
    page.click("#cancelNewProject")
    expect(page.locator("#promptInput")).to_have_value(before)
    page.click("#newProjectBtn")
    page.click("#confirmNewProject")
    expect(page.locator("#promptInput")).to_have_value("")
    page.wait_for_function("key => localStorage.getItem(key) === null", arg=DRAFT_KEY)
    page.reload(wait_until="networkidle")
    expect(page.locator("#promptInput")).to_have_value("")
    assert not page.is_visible("#resultSection")
    assert not page.is_visible("#ideaReview")
    page.click("#openSettingsBtn")
    expect(page.locator("#look")).to_have_value("print")
    page.click("#closeSettingsBtn")
    check_clean(page, remote, errors)
    context.close()
    print("Project reload, portable import, explicit export and reset: OK", flush=True)


def review_recovery(browser):
    context, page, remote, errors = open_page(browser)
    page.click("#openSettingsBtn")
    page.uncheck("#online")
    page.click("#saveSettingsBtn")
    page.fill("#promptInput", "سويلي إعلان لمشروع ورد بالبصرة")
    page.click("#generateBtn")
    expect(page.locator("#ideaReview")).to_be_visible(timeout=30000)
    revised = "ورد البصرة. اختار هديتك باللون اللي تحبه."
    page.fill("#reviewBody", revised)
    saved(page, "doc.review?.body === arg", revised)
    page.reload(wait_until="networkidle")
    expect(page.locator("#ideaReview")).to_be_visible()
    expect(page.locator("#reviewBody")).to_have_value(revised)
    assert not page.is_visible("#pipelineWrap")
    assert not page.is_visible("#downloadVideoBtn")
    assert not page.is_visible("#resultSection")
    check_clean(page, remote, errors)
    context.close()
    print("Unapproved script review survives reload without generation: OK", flush=True)


def clip_recovery(browser, temp):
    clip = temp / "source.mp4"
    subprocess.run(
        [
            "ffmpeg", "-v", "error", "-f", "lavfi", "-i",
            "testsrc2=s=640x360:d=3:r=30", "-c:v", "libx264", "-pix_fmt", "yuv420p",
            str(clip),
        ],
        check=True,
    )
    context, page, remote, errors = open_page(browser)
    page.click("[data-mode=clip]")
    page.set_input_files("#clipFile", clip)
    page.check("#muteClip")
    page.fill("#promptInput", "هاي اللقطة الأولى.\nوهذه اللقطة الثانية.")
    page.click("#generateBtn")
    verify_video(page, temp / "clip-original.mp4", dimensions=(640, 360))
    page.click("#editCuts")
    page.select_option("#cutList", "1")
    page.fill("#cutStart", "1.2")
    page.locator("#cutStart").dispatch_event("change")
    page.fill("#cutLine", "اللقطة الثانية بعد التعديل")
    page.select_option("#cutPlace", "top")
    page.select_option("#cutEffect", "slide")
    doc = saved(
        page,
        "doc.plan?.anchors?.[1] === 1.2 && doc.plan.scenes[1].effect === 'slide'",
    )
    assert doc["plan"]["scenes"][1]["position"] == "top"
    page.click("[data-mode=idea]")
    saved(page, "doc.mode === 'idea' && doc.planMode === 'clip'")
    page.reload(wait_until="networkidle")
    expect(page.locator("[data-mode=idea]")).to_have_attribute("aria-pressed", "true")
    assert not page.is_visible("#resultSection")
    page.click("[data-mode=clip]")
    expect(page.locator("[data-mode=clip]")).to_have_attribute("aria-pressed", "true")
    assert not page.is_visible("#downloadVideoBtn")
    assert not page.is_visible("#pipelineWrap")

    # File handles are never fabricated or embedded: reattach the original.
    page.set_input_files("#clipFile", clip)
    page.click("#editCuts")
    expect(page.locator("#resultSection")).to_have_class(re.compile(r"\bclipResult\b"))
    assert page.locator("#resultSection .view").evaluate(
        "el => Math.abs(el.clientWidth / el.clientHeight - 640 / 360) < 0.02"
    ), "Restoring from another mode must retain the clip's aspect ratio"
    page.select_option("#cutList", "1")
    expect(page.locator("#cutLine")).to_have_value("اللقطة الثانية بعد التعديل")
    expect(page.locator("#cutPlace")).to_have_value("top")
    expect(page.locator("#cutEffect")).to_have_value("slide")
    assert float(page.input_value("#cutStart")) == 1.2
    page.click("#cutSave")
    verify_video(page, temp / "clip-restored.mp4", dimensions=(640, 360))
    check_clean(page, remote, errors)
    context.close()
    print("Scene edits, timing and matching media reattachment: OK", flush=True)


def unavailable_storage(browser, temp):
    context, page, remote, errors = open_page(browser, deny_storage=True)
    page.click("[data-mode=script]")
    text = "نحتفظ بنسخة حتى إذا امتلأت مساحة المتصفح."
    page.fill("#promptInput", text)
    expect(page.locator("#projectStatus")).to_contain_text(
        re.compile(r"تعذ|غير متاح|مساحة|حفظ.*ملف"), timeout=10000
    )
    assert stored(page) is None
    exported = export_project(page, temp / "no-storage.watad.json")
    assert exported["inputs"]["script"] == text
    check_clean(page, remote, errors)
    context.close()
    print("Quota failure is visible and portable backup remains available: OK", flush=True)


def unreadable_saved_project(browser):
    for raw in (
        "{unfinished project data",
        json.dumps({"format": "watad-project", "version": 999, "important": "future data"}),
    ):
        context, page, remote, errors = open_page(browser)
        page.evaluate("([key, raw]) => localStorage.setItem(key, raw)", [DRAFT_KEY, raw])
        page.reload(wait_until="networkidle")
        expect(page.locator("#projectStatus")).to_have_attribute("data-state", "error")
        expect(page.locator("#openProjectBtn")).to_be_enabled()
        # Pagehide used to treat an unreadable draft as empty and silently remove it.
        page.reload(wait_until="networkidle")
        expect(page.locator("#openProjectBtn")).to_be_enabled()
        assert page.evaluate("key => localStorage.getItem(key)", DRAFT_KEY) == raw
        page.fill("#promptInput", "مسودة جديدة لا تستبدل الملف غير المقروء")
        page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
        assert page.evaluate("key => localStorage.getItem(key)", DRAFT_KEY) == raw
        page.click("#newProjectBtn")
        page.click("#confirmNewProject")
        page.wait_for_function("key => localStorage.getItem(key) === null", arg=DRAFT_KEY)
        expect(page.locator("#promptInput")).to_have_value("")
        check_clean(page, remote, errors)
        context.close()
    print("Unreadable saved data survives reload until explicit reset: OK", flush=True)


def conflicting_tabs(browser, temp):
    context, page, remote, errors = open_page(browser)
    peer = context.new_page()
    peer.on("pageerror", lambda error: errors.append(str(error)))
    peer.goto(URL, wait_until="networkidle")
    page.click("[data-mode=script]")
    peer.click("[data-mode=script]")
    first = "المشروع المحفوظ في التبويب الأول"
    second = "تعديلات مختلفة في التبويب الثاني"
    page.fill("#promptInput", first)
    saved(page, "doc.inputs.script === arg", first)
    expect(peer.locator("#projectStatus")).to_have_attribute("data-state", "error")
    peer.fill("#promptInput", second)
    peer.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
    assert stored(page)["inputs"]["script"] == first
    backup = export_project(peer, temp / "conflicting-tab.watad.json")
    assert backup["inputs"]["script"] == second
    assert stored(page)["inputs"]["script"] == first
    peer.click("#newProjectBtn")
    peer.click("#confirmNewProject")
    expect(peer.locator("#promptInput")).to_have_value(second)
    assert stored(page)["inputs"]["script"] == first
    check_clean(page, remote, errors)
    check_clean(peer, remote, errors)
    context.close()
    print("Conflicting tab preserves newer storage and can download its own work: OK", flush=True)


def read_only_peer(browser):
    context, page, remote, errors = open_page(browser)
    page.click("[data-mode=script]")
    original = "مسودة يراجعها تبويب ثاني بدون تعديل"
    page.fill("#promptInput", original)
    saved(page, "doc.inputs.script === arg", original)
    before = page.evaluate("key => localStorage.getItem(key)", DRAFT_KEY)
    peer = context.new_page()
    peer.on("pageerror", lambda error: errors.append(str(error)))
    peer.goto(URL, wait_until="networkidle")
    expect(peer.locator("#openProjectBtn")).to_be_enabled()
    expect(peer.locator("#promptInput")).to_have_value(original)
    # Merely viewing Chat and returning to the same project is still read-only.
    peer.click("[data-mode=chat]")
    peer.click("[data-mode=script]")
    peer.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
    assert page.evaluate("key => localStorage.getItem(key)", DRAFT_KEY) == before
    peer.reload(wait_until="networkidle")
    expect(peer.locator("#openProjectBtn")).to_be_enabled()
    assert page.evaluate("key => localStorage.getItem(key)", DRAFT_KEY) == before
    check_clean(peer, remote, errors)
    peer.close()
    assert page.evaluate("key => localStorage.getItem(key)", DRAFT_KEY) == before
    # No artificial storage write may lock the tab where editing continues.
    revised = "تكملة فعلية من التبويب الأصلي"
    page.fill("#promptInput", revised)
    saved(page, "doc.inputs.script === arg", revised)
    expect(page.locator("#projectStatus")).not_to_have_attribute("data-state", "error")
    check_clean(page, remote, errors)
    context.close()
    print("Read-only peer reload/close keeps storage unchanged and editing unlocked: OK", flush=True)


with sync_playwright() as driver, tempfile.TemporaryDirectory() as directory:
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
    temp = Path(directory)
    text_and_portable_project(browser, temp)
    review_recovery(browser)
    clip_recovery(browser, temp)
    unavailable_storage(browser, temp)
    unreadable_saved_project(browser)
    conflicting_tabs(browser, temp)
    read_only_peer(browser)
    browser.close()
    print("WATAD project browser journeys passed", flush=True)
