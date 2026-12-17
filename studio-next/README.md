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
