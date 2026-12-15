"""Private same-origin WATAD studio. Deploy behind HTTPS with one ASGI worker."""
import base64
import hmac
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.exceptions import HTTPException
from starlette.responses import FileResponse, JSONResponse, Response
from starlette.staticfiles import StaticFiles

import watad_motion

REPO = Path(__file__).resolve().parents[1]
PRIVATE = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
           "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY"}


def configuration():
    password = os.environ.get("MODREK_PASSWORD", "")
    if len(password) < 12 or len(password) > 256 or any(ord(c) < 32 for c in password):
        raise RuntimeError("Configure MODREK_PASSWORD securely (12–256 characters).")
    origins = set()
    if host := os.environ.get("WATAD_PUBLIC_ORIGIN", "").strip().rstrip("/"):
        parsed = urlsplit(host)
        if parsed.scheme != "https" or not parsed.hostname or parsed.netloc != parsed.hostname or parsed.path or parsed.query or parsed.fragment:
            raise RuntimeError("WATAD_PUBLIC_ORIGIN must be an HTTPS origin, without a port or path.")
        origins.add(host)
    port = int(os.environ.get("PORT", "8080"))
    origins.update({f"http://127.0.0.1:{port}", f"http://localhost:{port}"})
    if name := os.environ.get("CODESPACE_NAME"):
        origins.add(f"https://{name}-{port}.app.github.dev")
        # The private port tunnel may represent its own forwarding hop as HTTPS loopback.
        origins.update({f"https://localhost:{port}", f"https://127.0.0.1:{port}"})
    return password, origins


def valid_origin(headers, origins):
    site = headers.get("sec-fetch-site")
    origin = headers.get("origin")
    # Fetch Metadata is browser-controlled; reject explicitly cross-origin writes.
    if site is not None and site != "same-origin":
        return False
    if origin == "null":
        # Some private webviews suppress Origin. They must still confirm same-origin
        # browsing, Basic Auth, and a fresh synchronizer token before any mutation.
        return site == "same-origin"
    return origin is None or origin in origins


def create_app(password, origins):
    csrf = secrets.token_urlsafe(32)
    expected = ("Basic " + base64.b64encode(("modrek:" + password).encode()).decode()).encode()
    static = {
        "/watad/": StaticFiles(directory=REPO/"watad"),
        "/public/": StaticFiles(directory=REPO/"public"),
        "/reel/": StaticFiles(directory=REPO/"reel"),
    }

    async def app(scope, receive, send):
        if scope["type"] != "http":
            return
        path, method = scope["path"], scope["method"]
        incoming = Headers(scope=scope)

        async def private_send(message):
            if message["type"] == "http.response.start":
                headers = {k.lower(): (k, v) for k, v in message.get("headers", [])}
                for key, val in PRIVATE.items():
                    name = key.lower().encode()
                    headers[name] = (name, val.encode())
                message["headers"] = list(headers.values())
            await send(message)

        if path == "/health" and method == "GET":
            response = Response("ok")
        elif not hmac.compare_digest(incoming.get("authorization", "").encode(), expected):
            response = Response("Authentication required", status_code=401,
                                headers={"WWW-Authenticate": 'Basic realm="WATAD", charset="UTF-8"'})
        elif method not in {"GET", "HEAD"} and not valid_origin(incoming, origins):
            response = JSONResponse({"error": "افتح رابط وتد الخاص مباشرة بمتصفحك وحاول مجدداً.",
                                     "code": "request_origin"}, status_code=403)
        elif method not in {"GET", "HEAD"} and not hmac.compare_digest(
            incoming.get("x-modrek-csrf", "").encode(), csrf.encode()
        ):
            response = JSONResponse({"error": "انتهت جلسة الصفحة. حدّث صفحة الاستوديو وحاول مجدداً.",
                                     "code": "csrf_expired"}, status_code=403)
        elif path == "/motion" or path.startswith("/motion/"):
            return await watad_motion.route(scope, receive, private_send, csrf)
        elif path in {"/", "/modrek.html"} and method in {"GET", "HEAD"}:
            response = FileResponse(REPO/("index.html" if path == "/" else "modrek.html"))
        elif method in {"GET", "HEAD"} and (prefix := next((p for p in static if path.startswith(p)), None)):
            trimmed = "/" + path[len(prefix):]
            try:
                return await static[prefix]({**scope, "path": trimmed, "root_path": ""}, receive, private_send)
            except HTTPException as exc:
                response = JSONResponse({"error": "Asset unavailable"}, status_code=exc.status_code)
        else:
            response = JSONResponse({"error": "Not found"}, status_code=404)
        await response(scope, receive, private_send)

    return app


if __name__ == "__main__":
    import uvicorn
    password, allowed_origins = configuration()
    uvicorn.run(create_app(password, allowed_origins), host="0.0.0.0", port=int(os.environ.get("PORT", "8080")),
                log_level="warning", access_log=False, lifespan="off", proxy_headers=False)
