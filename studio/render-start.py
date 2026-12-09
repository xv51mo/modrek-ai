"""Render hobby deployment, guarded same-origin access."""
import os, json, base64, hmac, secrets
from pathlib import Path
from starlette.responses import Response, HTMLResponse
from starlette.datastructures import Headers

def required(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit("Missing required environment variable: " + name)
    return value

groq_key = required("GROQ_API_KEY")
pixabay_key = os.environ.get("PIXABAY_API_KEY", "").strip()
pexels_key = os.environ.get("PEXELS_API_KEY", "").strip()
if not (pixabay_key or pexels_key):
    raise SystemExit("Missing PIXABAY_API_KEY or PEXELS_API_KEY")
source = "pixabay" if pixabay_key else "pexels"
password = required("MODREK_PASSWORD")
if len(password) < 12:
    raise SystemExit("MODREK_PASSWORD must contain at least 12 characters")
port = int(os.environ.get("PORT", "10000"))
model = os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b")
q = lambda value: json.dumps(value, ensure_ascii=False)
config = Path("/MoneyPrinterTurbo/config.toml")
config.write_text("\n".join([
    'listen_host = "0.0.0.0"', f'listen_port = {port}',
    'log_level = "WARNING"', '[app]',
    'llm_provider = "groq"', 'groq_api_key = ' + q(groq_key),
    'groq_base_url = "https://api.groq.com/openai/v1"',
    'groq_model_name = ' + q(model),
    'video_source = ' + q(source),
    'pixabay_api_keys = ' + q([pixabay_key] if pixabay_key else []),
    'pexels_api_keys = ' + q([pexels_key] if pexels_key else []),
    'max_concurrent_tasks = 1', 'max_queued_tasks = 1',
    'enable_redis = false', 'tls_verify = true', 'endpoint = ""',
    '[ui]', 'language = "en"', ''
]), encoding="utf-8")
config.chmod(0o600)
# Render terminates HTTPS; explicitly allow the expected public origin only.
origin = os.environ.get("RENDER_EXTERNAL_URL", "").rstrip("/")
allowed_origins = {origin} if origin else set()
# Codespaces may rewrite a same-origin browser POST to its loopback origin.
# Require a secret per-process CSRF token for every mutation as well.
if os.environ.get("CODESPACE_NAME"):
    allowed_origins.update({f"http://localhost:{port}", f"http://127.0.0.1:{port}", f"https://localhost:{port}", f"https://127.0.0.1:{port}"})
if allowed_origins:
    os.environ["CORS_ALLOWED_ORIGINS"] = ",".join(sorted(allowed_origins))
csrf_token = secrets.token_urlsafe(32)
from app.asgi import app as engine
import uvicorn

expected = ("Basic " + base64.b64encode(("modrek:" + password).encode()).decode()).encode()

async def app(scope, receive, send):
    if scope["type"] != "http":
        return await engine(scope, receive, send)
    path = scope.get("path", "")
    method = scope.get("method", "")
    headers = Headers(scope=scope)
    if path == "/health" and method == "GET":
        return await Response("ok")(scope, receive, send)
    supplied = headers.get("authorization", "").encode()
    if not hmac.compare_digest(supplied, expected):
        return await Response("Authentication required", status_code=401, headers={"WWW-Authenticate": 'Basic realm="MODREK", charset="UTF-8"', "Cache-Control":"no-store"})(scope, receive, send)
    if method not in ("GET", "HEAD"):
        request_origin = headers.get("origin")
        if request_origin is not None and request_origin not in allowed_origins:
            return await Response("Forbidden origin", status_code=403)(scope, receive, send)
        if not hmac.compare_digest(headers.get("x-modrek-csrf", "").encode(), csrf_token.encode()):
            return await Response("Invalid CSRF token; reload the studio", status_code=403)(scope, receive, send)
    if path == "/motion" or path.startswith("/motion/"):
        try:
            from watad_motion import route
        except ImportError:
            return await Response("Motion dependencies missing", status_code=503)(scope, receive, send)
        return await route(scope, receive, send, csrf_token)
    if path == "/" and method in ("GET", "HEAD"):
        html = Path("/opt/modrek/index.html").read_text(encoding="utf-8").replace("__MODREK_CSRF_TOKEN__", csrf_token)
        html = html.replace("video_source:'pixabay'", "video_source:'" + source + "'").replace("لقطات Pixabay", "لقطات " + ("Pixabay" if source == "pixabay" else "Pexels"))
        return await HTMLResponse(html, headers={"Cache-Control":"no-store"})(scope, receive, send)
    if (path == "/api/v1/videos" and method == "POST") or (method in ("GET","HEAD") and (path == "/api/v1/tasks" or path.startswith("/api/v1/tasks/") or path.startswith("/tasks/"))):
        return await engine(scope, receive, send)
    return await Response("Not found", status_code=404)(scope, receive, send)

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")
