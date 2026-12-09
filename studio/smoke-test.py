"""Real API smoke test using a generated test pattern and fixed Arabic script.
No Groq/Pexels credentials, no paid API, no claim of AI-generated scenes."""
import json, subprocess, time, urllib.request, urllib.parse
BASE = "http://127.0.0.1:8080"
def api(path, payload=None):
    req = urllib.request.Request(BASE + path, data=None if payload is None else json.dumps(payload).encode(), headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.load(r)["data"]
material = json.loads(subprocess.check_output(["curl", "-fsS", "-F", "file=@/tmp/modrek-source.mp4", BASE+"/api/v1/video_materials"]))["data"]["file"]
task = api("/api/v1/videos", {
    "video_subject": "اختبار مُدرك",
    "video_script": "هلا بيكم باستوديو مُدرك. هذا اختبار حقيقي للصوت والمونتاج وتصدير الفيديو.",
    "video_terms": ["test pattern"],
    "video_language": "ar",
    "video_source": "local",
    "video_materials": [{"provider":"local","url":material,"duration":12}],
    "video_aspect": "9:16",
    "voice_name": "ar-IQ-BasselNeural-Male",
    "voice_rate": 1.0, "voice_volume": 1.0,
    "bgm_type": "", "bgm_volume": 0, "subtitle_enabled": False,
    "video_count": 1, "video_clip_duration": 4, "n_threads": 2
})
task_id = task["task_id"]
for _ in range(90):
    state = api("/api/v1/tasks/"+urllib.parse.quote(task_id, safe=""))
    print("Task status:", state.get("state"), state.get("progress"), flush=True)
    if state["state"] == -1:
        raise RuntimeError(str(state.get("failed_stage")) + ": " + str(state.get("error")))
    if state["state"] == 1:
        path = urllib.parse.urlparse(state["videos"][0]).path
        if not path.startswith("/tasks/"): raise RuntimeError("Unexpected artifact path")
        urllib.request.urlretrieve(BASE + path, "modrek-smoke.mp4")
        break
    time.sleep(4)
else:
    raise TimeoutError("Render did not finish within six minutes")
