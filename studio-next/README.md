# WATAD Studio · وتد تك

A chat-first production client alongside WATAD V3. The legacy editor and Python studio are not replaced. The same job API serves the Next.js app and the SwiftUI app in `../studio-ios`.

## Run a local demo

Requires Node.js 22+, Chromium, FFmpeg and an Arabic-capable font (Noto Sans Arabic, Cairo or IBM Plex Sans Arabic). On Debian/Ubuntu: `chromium ffmpeg fonts-noto-core espeak-ng`. eSpeak NG is optional for deterministic demo speech; it is not the production voice.

```sh
npm ci
cp .env.example .env
npm run dev -- --hostname 127.0.0.1
```

On production builds use `npm run build` then `npm start -- --hostname 127.0.0.1`. For a local container: `docker build -t watad-studio .`, then `docker run --rm -p 127.0.0.1:3000:3000 -v watad-data:/app/data watad-studio`. A public instance needs HTTPS, authentication and resource controls; do not expose an anonymous demo to the internet.

Enter a short Arabic or English idea. The status list reflects real job phases; an interactive Remotion preview plays while the final MP4 is rendering; export becomes available after complete verification. Once ready you can ask for a change or switch format and export the new version. There is no edit timeline. Demo exports are 720p (720×1280 or 1280×720); live renders target 1080p. Demo visuals are original procedural compositions and demo audio is labeled; demo is not evidence of live LLM or natural TTS quality.

## Live provider, deployment and release boundaries

- Keep `GEMINI_API_KEY` and other secrets in your host's secret store. Before using Google, revoke previously shared keys and use an authorized replacement. Configure the writer/TTS model against the active project quota. Do not put the key in the web or iOS bundle.
- Live mode requires authenticated access. Use a strong studio access code and session secret for a single private operator. Native Apple sign-in uses the app's client ID and Apple-issued client secret, plus HTTPS. Keep jobs/accounts on encrypted restricted storage; back up appropriately; set retention.
- Run a single persistent Node worker with CPU/RAM/time limits and a non-root renderer, behind authenticated TLS; this is not a stateless serverless function or a distributed work queue. Job status and finished exports persist; a restart interrupts queued/running work rather than silently replaying provider calls. Set ingress limits and connection timeouts before onboarding customers. Set cost/usage caps before enabling billable production.
- Status and the MP4 share one API origin and ownership. A live test sends the idea and narration to the configured provider; use fictional non-client content for qualification.
- Publisher credentials, App Store Connect app configuration, Xcode signing, device testing, verified production StoreKit and entitlement lifecycle, and Apple review are separate production gates. Do not turn on paid public usage until those gates are satisfied.
- Review the exact installed dependencies' notices before redistribution. Remotion is source-available under its [versioned license](https://github.com/remotion-dev/remotion/blob/v4.0.550/LICENSE.md), not a blanket MIT license. Check eligibility before commercial deployment. FFmpeg's redistribution terms depend on the image/build; see [FFmpeg Legal](https://ffmpeg.org/legal.html). Noto Arabic fonts use SIL OFL. System eSpeak NG is a subprocess, not embedded in a downloadable WATAD application.

The optional App Store verifier checks Apple signatures, transaction status, owned product ID, bound app-account UUID, expiry and revocation before granting a short-lived entitlement cache. StoreKit sandbox is intentionally unable to unlock live rendering; test the full sandbox flow separately and configure server notifications and policy before launching paid accounts.

### Run AI planning on your own computer without a paid API

`WATAD_MODE=local` enables real model-driven scripts, local vector composition,
eSpeak-ng synthesis, captions and the same frame-checked Remotion/FFmpeg export.
eSpeak speech is synthetic, not Fenrir or human-verified Iraqi pronunciation.
There is no Google request or Google consent prompt in this mode. It does not
quietly substitute the demo when the model or voice engine fails.

1. Install Node 22+, `ffmpeg`, `ffprobe`, Chromium, Cairo-compatible fonts, and
   eSpeak-ng. Install [Ollama](https://ollama.com/download) on the same host;
   keep its default loopback binding, do not expose port 11434, and disable
   remote inference on the Ollama service with
   [`OLLAMA_NO_CLOUD=1`](https://github.com/ollama/ollama/blob/main/docs/faq.mdx#how-do-i-disable-ollamas-cloud-features).
   Pull a local model before going offline. For an English smoke test,
   `ollama pull qwen2.5:1.5b` is a small starting point, not a quality
   recommendation. The tested 1.5B model's Arabic draft failed the editorial
   gate; use and qualify a stronger multilingual model before relying on it
   for Arabic. Offline eSpeak-ng still supports Arabic in the demo.
2. Copy `.env.example` to `.env.local`. Set `WATAD_MODE=local`,
   `WATAD_OLLAMA_MODEL` to the installed model tag, a private randomly
   generated `WATAD_STUDIO_ACCESS_CODE` and a distinct 32-byte or longer
   `WATAD_SESSION_SECRET`. Leave Google credentials blank. Set
   `ESPEAK_PATH` and `WATAD_CHROMIUM_PATH` only if needed.
3. Start Ollama and the app. For a host-native install, run `npm ci`,
   `npm run build`, `npm start -- --hostname 127.0.0.1`. The app calls the
   [OpenAI-compatible](https://docs.ollama.com/api/openai-compatibility)
   `/v1/chat/completions` endpoint at **127.0.0.1 only**. Next and the local
   model must share that loopback namespace; the existing separate Dockerfile
   does not also start Ollama.
4. Open `http://127.0.0.1:3000` on your computer and enter the studio
   access code. This is one local operator workspace, not public signup.
   Drafts and exports are stored in the configured persistent job directory.

Local quality check: the CPU-only smoke used Qwen2.5-1.5B-Instruct Q4_0
with a loopback llama.cpp server and offline eSpeak-ng. It generated structured
English narration and timed PCM without a provider key; the Arabic plan
was rejected for repeated/invalid narration. This did not qualify local Arabic
creative quality or one-device App Store delivery. The runtime adapter uses the
shared OpenAI-compatible request contract; Ollama itself was not installed
for this run.

### Private HTTPS for an iPhone, using an existing computer

For **personal non-commercial testing** on an already-owned, always-on
computer, [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)
provides TLS to devices in a private tailnet on the [free Personal plan](https://tailscale.com/pricing).
Install Tailscale on the host and [on the iPhone](https://tailscale.com/docs/install/ios),
keep both in the same restricted tailnet, enable MagicDNS and HTTPS,
and use Serve (not Funnel) to proxy the host's loopback `:3000` to its
`https://…ts.net` address. Use non-sensitive hostnames (certificate names
are public; service access remains private). The host must stay online; this
does not provide free public compute or a public App Store backend.

Set `WATAD_SECURE_COOKIES=1` for web sign-in. If a reverse proxy terminates TLS,
enable `WATAD_TRUST_TLS_PROXY=1` **only** when the proxy overwrites
`X-Forwarded-Proto` and the app's origin is inaccessible to untrusted
clients. Keep `WATAD_AUTH=1` if using demo remotely; local and live modes
already require authentication. The iPhone endpoint is
`POST /api/session/native` with JSON `{"code":"<operator access code>"}`;
it returns a two-hour bearer token for the same private studio-operator
as web login, no Apple or Google account required for this operator route.
The client submits the code over HTTPS, stores only the bearer after sign-in,
and sends it with job and media requests. Rotate the code to revoke existing
operator tokens. The optional `WATAD_NATIVE_DEV_HTTP=1` flag is only for
loopback HTTP smoke tests; leave it unset for remote use.

**No confirmed $0 public cloud deployment.** The older GitHub Codespace is a
development environment with a private GitHub-gated port, idle time and
[finite monthly quota](https://docs.github.com/en/codespaces/troubleshooting/troubleshooting-included-usage).
Do not expose it as a persistent production server. [Hugging Face Spaces](https://huggingface.co/docs/hub/spaces-overview)
lists a zero hourly CPU Basic hardware rate but requires a paid plan for
new Docker/Gradio compute Spaces; Static Spaces cannot run this worker.
[Oracle's current Always Free offer](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
may be an option for an existing eligible account with available Arm VM
capacity, but eligibility, billing settings, capacity, Chrome/renderer
compatibility and idle reclamation remain unverified for this project.
No provider, subscription, cloud SKU or domain has been purchased or enabled.
