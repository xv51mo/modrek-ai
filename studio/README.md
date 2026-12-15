# MODREK | مُدرك — MoneyPrinterTurbo integration

This directory provides an Arabic mobile web client and a deployment configuration for the upstream MoneyPrinterTurbo engine, not a running hosted engine. The existing root site is retained.

## One-time server setup
Requires a Docker Compose host, a DNS name pointing to it, inbound ports 80/443, Groq and Pexels credentials. No Gemini key. Do not commit credentials.
1. Copy config.example.toml to config.toml, set groq_api_key and pexels_api_keys, and choose an available Groq chat model if needed.
2. Run: docker run --rm caddy:2 caddy hash-password --plaintext 'YOUR-STRONG-PASSWORD' (prefer an interactive/secure shell; avoid storing actual passwords in shell history).
3. Set MODREK_DOMAIN and MODREK_PASSWORD_HASH in a local .env file. Single-quote the bcrypt hash in .env to avoid interpolation of dollar signs.
4. From studio run docker compose up -d. Open the HTTPS domain in Safari; login is modrek and the password you chose.
5. Review docker compose logs if connection fails. Render a short test topic. No paid generation services are enabled by default.

GitHub Pages only hosts static files; /studio/ shows a setup notice until a server is provisioned. The server serves the same index and proxies API calls and task video files behind HTTPS Basic Auth, without exposing API keys in browser code. The voice is Edge TTS Bassel (Iraqi Arabic), not Fenrir. Stock footage from Pexels, not AI-generated motion; output is intended to be a vertical MP4. Subtitle rendering is disabled until Arabic font/layout is tested. Provider availability, rendering, cost and Docker compatibility are not yet tested on a live server. Upstream latest image should be pinned to a verified release after testing.

Upstream: https://github.com/harry0703/MoneyPrinterTurbo

### WATAD على مسار Codespaces الخاص `/motion`

راجع [تقرير تطوير WATAD](WATAD-REVIEW-AR.md) لتشغيل المسار، إعداد أسرار الخادم، وفصل الاختبارات المحلية عن الاعتماد الإبداعي.
