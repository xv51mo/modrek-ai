import json, os, socket, tempfile, time, threading, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
import uvicorn
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "studio"))
os.environ.pop("GEMINI_API_KEY", None)
from watad_server import create_app
import watad_motion
scratch = tempfile.TemporaryDirectory()
watad_motion.ROOT = Path(scratch.name)
paused = "b"*32
unrelated = "c"*32
for ident in (paused, unrelated):
    folder = watad_motion.ROOT/ident
    folder.mkdir()
    (folder/"plan.json").write_text(json.dumps({"topic":"اختبار بدون استهلاك حصة"}))
    (folder/"voice-limited").touch()

sock=socket.socket()
sock.bind(("127.0.0.1",0))
url="http://127.0.0.1:"+str(sock.getsockname()[1])
pw="fixture-browser-auth"
app=create_app(pw,{url})
srv=uvicorn.Server(uvicorn.Config(app,log_level="error",lifespan="off"))
th=threading.Thread(target=lambda:srv.run(sockets=[sock]),daemon=True)
th.start()
for _ in range(100):
    if srv.started: break
    time.sleep(.05)
else:
    raise RuntimeError("Fixture HTTP server did not start")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("WATAD_CHROMIUM_EXECUTABLE"),
        args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_page(viewport={"width":390,"height":844},is_mobile=True,http_credentials={"username":"modrek","password":pw})
    page.goto(url,wait_until="domcontentloaded")
    launch=page.locator("#openMotionBtn")
    launch.wait_for(state="visible")
    assert launch.get_attribute("href")==url+"/motion"
    with page.expect_popup() as popup:
        launch.click()
    page = popup.value
    page.wait_for_url("**/motion")
    page.locator("#topic").fill("ترجمة فيديو في VLC")
    page.locator("#go").click()
    page.get_by_text("مفتاح Google AI Studio غير مضبوط",exact=False).wait_for(state="visible")
    assert page.locator("#result").is_hidden()
    print("PHONE UI: same-origin discovery, private motion and honest missing-Google state PASS")
    page.route("**/motion/jobs",lambda route:route.fulfill(status=202,json={"id":paused}))
    page.locator("#go").click()
    page.wait_for_url("**/motion?job="+paused)
    page.locator("#retryVoice").wait_for(state="visible")
    for remembered in (None, unrelated):
        context=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,
            http_credentials={"username":"modrek","password":pw})
        try:
            page=context.new_page()
            if remembered:
                page.add_init_script(f"localStorage.setItem('watadMotionJob', '{remembered}')")
            attempted=[]
            def intercept(route):
                attempted.append(route.request.url.removeprefix(url))
                route.fulfill(status=429,json={"error":"اختبار استكمال الصوت دون طلب Google"})
            page.route("**/resume-voice",intercept)
            page.goto(url+"/motion?job="+paused)
            resume=page.locator("#retryVoice")
            resume.wait_for(state="visible")
            resume.click()
            page.get_by_text("اختبار استكمال الصوت دون طلب Google",exact=True).wait_for(timeout=3000)
            assert attempted==[f"/motion/jobs/{paused}/resume-voice"],attempted
        finally:
            context.close()
    print("PHONE UI: linked paused job resumes itself in fresh and stale-storage browsers")
    browser.close()
srv.should_exit=True
th.join(timeout=5)

scratch.cleanup()
