"""Mobile flow for the public WATAD link to its authenticated /motion service."""
import json
import os
from urllib.parse import urljoin, urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = os.getenv("WATAD_URL", "http://127.0.0.1:3153/")
DEST = "https://silver-forest-123-7860.app.github.dev"
KEY = "watad-private-motion-v1"
TOPIC = "موضوع محلي لا ينقل إلى أي موقع آخر"


def open_page(browser, mounted):
    context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                                  has_touch=True, device_scale_factor=1)
    outside, status = [], []
    def requests(route):
        request = route.request
        parsed = urlsplit(request.url)
        if parsed[:2] == urlsplit(BASE)[:2]:
            if parsed.path == "/motion/status":
                status.append((request.method, request.post_data, parsed.query))
                assert request.method == "GET" and request.post_data is None and not parsed.query
                if mounted:
                    route.fulfill(status=200, content_type="application/json",
                                  body=json.dumps({"service": "watad-motion", "path": "/motion", "ready": True}))
                else:
                    route.fulfill(status=404, content_type="text/html", body="<h1>Not here</h1>")
            elif parsed.path == "/motion":
                route.fulfill(status=200, content_type="text/html", body="<h1>Mounted private studio</h1>")
            else:
                route.continue_()
        elif request.url == DEST + "/motion":
            outside.append((request.url, request.headers.get("referer"), request.post_data))
            route.fulfill(status=200, content_type="text/html", body="<h1>Private Codespace</h1>")
        else:
            outside.append((request.url, request.headers.get("referer"), request.post_data))
            route.abort()
    context.route("**/*", requests)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    assert page.goto(BASE, wait_until="networkidle").status == 200
    expect(page.locator("#motionEntry")).to_be_visible()
    assert page.evaluate("document.body.scrollWidth <= innerWidth"), "Page overflows mobile viewport"
    return context, page, outside, status, errors


def check_static(browser):
    context, page, outside, status, errors = open_page(browser, False)
    assert status == [("GET", None, "")]
    # Existing tools still work and their draft remains in place.
    page.locator("button[data-mode='script']").click()
    prompt = page.locator("#promptInput")
    prompt.fill(TOPIC)
    configure = page.locator("#configureMotionBtn")
    launch = page.locator("#openMotionBtn")
    expect(launch).to_be_hidden()
    configure.click()
    dialog = page.locator("#motionLinkModal")
    expect(dialog).to_be_visible()
    field = page.locator("#motionLinkInput")
    field.fill("https://evil.example/motion?topic=example")
    dialog.get_by_role("button", name="حفظ الرابط").click()
    expect(dialog.get_by_role("alert")).to_be_visible()
    assert page.evaluate("key => localStorage.getItem(key)", KEY) is None
    assert not outside
    field.fill(DEST + "/")
    dialog.get_by_role("button", name="حفظ الرابط").click()
    expect(dialog).to_be_hidden()
    expect(prompt).to_have_value(TOPIC)
    expect(launch).to_have_attribute("href", DEST + "/motion")
    expect(launch).to_have_attribute("rel", "noopener noreferrer")
    assert page.evaluate("key => localStorage.getItem(key)", KEY) == DEST + "/motion"
    assert not outside  # Merely configuring the link must not contact it.
    with page.expect_popup() as opened:
        launch.click()
    popup = opened.value
    expect(popup.get_by_role("heading")).to_have_text("Private Codespace")
    assert popup.evaluate("window.opener") is None
    assert outside == [(DEST + "/motion", None, None)]
    popup.close()
    page.reload(wait_until="networkidle")
    expect(launch).to_have_attribute("href", DEST + "/motion")
    configure.click()
    dialog.get_by_role("button", name="مسح الرابط").click()
    expect(launch).to_be_hidden()
    assert page.evaluate("key => localStorage.getItem(key)", KEY) is None
    assert not errors, errors
    context.close()


def check_mounted(browser):
    context, page, outside, status, errors = open_page(browser, True)
    assert status == [("GET", None, "")]
    expect(page.locator("#configureMotionBtn")).to_be_hidden()
    link = page.locator("#openMotionBtn")
    expect(link).to_have_attribute("href", urljoin(BASE, "/motion"))
    with page.expect_popup() as opened:
        link.click()
    popup = opened.value
    expect(popup.get_by_role("heading")).to_have_text("Mounted private studio")
    assert not outside and not errors
    context.close()


with sync_playwright() as playwright:
    options = {}
    if os.getenv("CHROMIUM_PATH"):
        options["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = playwright.chromium.launch(**options)
    check_static(browser)
    check_mounted(browser)
    browser.close()
print("WATAD mobile private-studio link: fallback, mount, privacy, and saved draft checks passed")
