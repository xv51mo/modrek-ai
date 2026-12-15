import os, socket, time, threading, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
import uvicorn
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "studio"))
os.environ.pop("GEMINI_API_KEY", None)
from watad_server import create_app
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
    browser.close()
srv.should_exit=True
th.join(timeout=5)
