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

review_job = "d"*32
folder = watad_motion.ROOT/review_job
folder.mkdir()
(folder/"plan.json").write_text(json.dumps({"topic":"اختبار المراجعة"}))
(folder/"draft.mp4").write_bytes(b"unreleased fixture")
(folder/"review.json").write_text(json.dumps({"pass":False,"review_status":"unavailable","criteria":{},
                                              "technical":{"errors":[]},"reason":"Fixture"}))
sock=socket.socket()
sock.bind(("127.0.0.1",0))
url="http://127.0.0.1:"+str(sock.getsockname()[1])
pw="fixture-browser-auth"
protected_app=create_app(pw,{url})
first_post=[]
async def app(scope, receive, send):
    if scope.get("method")=="POST" and scope.get("path")=="/motion/jobs":
        first_post.append({k:v for k,v in scope["headers"] if k in (b"origin",b"sec-fetch-site")})
    await protected_app(scope,receive,send)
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
    assert first_post[-1]=={b"origin":url.encode(),b"sec-fetch-site":b"same-origin"}, first_post[-1]
    print("PHONE UI: same-origin discovery, private motion and honest missing-Google state PASS")
    submit_headers=[]
    def emulate_restarted_server(route):
        submit_headers.append(route.request.all_headers())
        if len(submit_headers)==1:
            route.fulfill(status=403,json={"code":"csrf_expired","error":"stale test token"})
        else:
            route.fulfill(status=202,json={"id":paused})
    page.route("**/motion/jobs",emulate_restarted_server)
    page.locator("#go").click()
    page.wait_for_url("**/motion?job="+paused)
    page.locator("#retryVoice").wait_for(state="visible")
    assert len(submit_headers)==2, "Expected one retry for a pre-submit token rejection"
    assert all(h.get("x-modrek-csrf") for h in submit_headers)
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
    page=browser.new_page(viewport={"width":390,"height":844},is_mobile=True,
        http_credentials={"username":"modrek","password":pw})
    page.add_init_script(f"localStorage.setItem('watadMotionJob', '{unrelated}')")
    calls=[]
    def review_retry(route):
        calls.append((route.request.method, route.request.url.removeprefix(url)))
        route.fulfill(status=429,json={"error":"اختبار انتظار إعادة المراجعة"})
    page.route("**/retry-review",review_retry)
    page.goto(url+"/motion?job="+review_job)
    page.locator("#retryReview").wait_for(state="visible")
    assert page.locator("#retryVoice").is_hidden()
    assert page.locator("#result").is_hidden()
    page.locator("#retryReview").click()
    page.get_by_text("اختبار انتظار إعادة المراجعة",exact=True).wait_for(timeout=3000)
    assert calls==[("POST",f"/motion/jobs/{review_job}/retry-review")],calls
    print("PHONE UI: unavailable review retries only the linked job and leaves download hidden")
    browser.close()
srv.should_exit=True
th.join(timeout=5)

scratch.cleanup()
