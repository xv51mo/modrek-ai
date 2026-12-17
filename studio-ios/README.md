# WATAD Studio for iPhone / iPad

واجهة SwiftUI أصلية بالعربي والإنجليزي، تبدي بفكرة قصيرة وتنتهي بمعاينة وMP4. إذا ما مهيّأ خادم، يشتغل التوليد على الجهاز بدون إنترنت ولا مفتاح: نموذج Apple المحلي عند توفره ودعمه للغة، وإلا قوالب تلقائية موسومة بشكل واضح. تقدر تختار الخادم من الإعدادات إذا عندك عنوان HTTPS موثوق. التعليق المحلي بصوت نظام الآيفون، مو Google Fenrir.

## Offline by default in the unsigned release

- Sign with your own provisioning setup before installing. Then type an idea; no server setting is required for on-device export.
- Apple Foundation Models is used only on supported devices and supported languages when available. Other devices or locales use editable-by-chat local templates; it is not a cloud LLM.
- System voices are not a guaranteed Iraqi voice. If the system voice is unavailable, the app still renders MP4 with original music and timed captions, and labels the absence of spoken narration. Arabic and English video captions are composed as full shaped text runs.
- In Debug, remove the default URL with the build setting WATAD_API_BASE_URL="" to test the offline flow. No account or purchase is required.
- Setting a trusted remote endpoint is optional. Private cloud operators can sign in natively once the server's native code exchange route is deployed; the code is passed over HTTPS and is not stored in the app.

## Run against the keyless demo

1. Start the adjacent `studio-next` service on localhost port 3000 in demo mode. The iOS simulator Debug configuration targets `http://localhost:3000`; generation happens on the service, not inside the phone.
2. On macOS, install Xcode and [XcodeGen](https://github.com/yonaskolb/XcodeGen), then run `./scripts/bootstrap.sh`. Open `WatadStudio.xcodeproj`, select an iOS simulator, and run the WatadStudio scheme. The iOS deployment target is 17.0.
3. Enter a short idea, verify the status is from the server, preview the final MP4, use **Save MP4** for Photos or **Share** for the system share sheet, and try a revision from the same conversation. Use an HTTPS service URL for a physical iPhone because localhost on the device points back to the device.
4. For Core contract tests: `swift test` (host Swift toolchain required). For actual iOS simulator XCTest: `./scripts/test-simulator.sh "platform=iOS Simulator,id=<UDID>"`. Native Photos/share, VoiceOver and StoreKit behavior still require on-device/simulator acceptance testing.

## Remote build settings

Set these on the WatadStudio target or as `xcodebuild` build-setting overrides. API keys never belong here.

| Setting | Purpose |
| --- | --- |
| `WATAD_API_BASE_URL` | Studio's HTTPS API origin (no embedded user/password or API key). Use a trusted certificate. Release has no default URL and does not accept plain HTTP. An unsigned build without a preset server lets you enter a trusted HTTPS origin in the studio settings. |
| `WATAD_BUNDLE_ID` | Registered Apple bundle ID, same as the server-side Apple client ID when enabling sign-in. The checked-in value is a proposed identifier, not verified ownership. |
| `DEVELOPMENT_TEAM` | Apple Developer team's identifier for signing. |
| `WATAD_APPLE_AUTH=YES` | Enable the Apple button only after the identity exchange and deletion service are deployed, tested and correctly configured. Add `CODE_SIGN_ENTITLEMENTS=Config/AppleSignIn.entitlements`, enable the capability for that App ID, and sign with the matching provisioning profile. |
| `WATAD_SUBSCRIPTIONS=YES` | Unlock StoreKit controls **only after** configuring products, legal links and server-side entitlements, and testing the complete purchase lifecycle. Off by default. |
| `WATAD_MONTHLY_PRODUCT` / `WATAD_YEARLY_PRODUCT` | Auto-renewable product IDs in the same subscription group; defaults are placeholders for Watad's proposed monthly/annual products. |
| `WATAD_PRIVACY_URL` / `WATAD_TERMS_URL` | Watad's finalized HTTPS policy/terms. Both are required to show subscription controls. |

### Backend contract

- `GET /api/session` returns `{mode:"demo"|"live",authRequired:boolean,authenticated:boolean}`. In live mode the user must expressly approve forwarding the exact idea and narration text to Google Gemini before the app posts the job. The approval is not stored as blanket consent.
- `POST /api/jobs`: `{idea,format:"vertical"|"landscape",parentId?,locale:"ar"|"en",providerConsent?}`; `GET /api/jobs/{id}` returns the same job shape as the submit endpoint. A revision refers to the last finished job. A transient network interruption can be retried using the same job ID; the user does not have to repurchase/regenerate.
- The ready job returns a same-origin video URL. The app rejects cross-origin redirects, downloads the file privately, validates that AVFoundation can play it, then plays the local copy and optionally writes to Photos. Session tokens are stored in device-only Keychain, not in preferences; the last job ID and language are stored locally. The server must enforce ownership for job status, parent revisions and private video downloads.
- Optional Apple endpoints: `POST /api/auth/apple` accepts `{identityToken,authorizationCode,nonce}` and returns `{accessToken,displayName?,appAccountToken?}`. The iOS request sets SHA-256 hex of the raw random nonce as Apple's nonce, then sends the raw nonce to the backend for verification. The backend must verify Apple's issuer, audience, expiry, signature and nonce and redeem the single-use authorization code. `DELETE /api/auth/account` with the bearer token must actually revoke the Apple grant and remove account data before reporting success; do not enable account creation if that path is unavailable.
- StoreKit uses the signed-in account's server-issued UUID as its `appAccountToken` when purchasing. The UUID is stored with the session in Keychain. For a verified matching purchase or restore, the app sends only Apple's signed transaction JWS as `POST /api/auth/entitlement` body `{signedTransaction}` with the session bearer. It does not send an unverified transaction, a transaction for another account, or a client-declared plan. The UI requires an active, unexpired response with explicit `cloudAccess:true` before showing cloud subscription confirmation. `cloudAccess:false` indicates a verified sandbox transaction only. If the check fails after Apple purchase, the UI says cloud access has not been activated and offers restore without repurchase.
- Only the server can enforce cloud entitlements or quotas. Before enabling production billing, verify the signed-transaction endpoint and integration for real sandbox and production purchases, including namespace/environment checks, app account binding, renewal, trial/grace periods, refunds and revocations. Purchases remain disabled in the checked-in configurations. Without an account UUID, sign out and sign in again only after the server's contract is ready; the app never creates a replacement UUID locally.

## TestFlight and App Store gates

- Use the current [Apple SDK upload requirement](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a/) (Xcode 26+ and the iOS 26 SDK at time of writing). Deployment on iOS 17 remains separate from upload SDK.
- Test both languages and both orientations/formats; demonstrate retry without reposting, cancellation of the live-consent dialog without job creation, video playback with sound, saving to Photos, and actual file sharing. Test sign-in/deletion with the configured release host, a real signing team and a separate test user.
- Test purchases locally using an Xcode StoreKit configuration matching the configured product IDs, then with sandbox products configured in App Store Connect. Verify localized price/period, purchase, pending, restore, expiry, and revocation. Local StoreKit is only a development test, not an App Store receipt. See [Apple's development and sandbox guide](https://developer.apple.com/documentation/storekit/testing-at-all-stages-of-development-with-xcode-and-the-sandbox).
- Mirror real data retention, linking and AI-provider behavior in the public privacy policy and App Privacy submission. The source manifest declares app-level required-reason UserDefaults use, identifiers, purchase history and user-authored content used by the service; re-audit it against the release backend and all shipped dependencies. Do not describe private or client material as approved for a consumer AI provider.
- Register the app in App Store Connect, add screenshots, access/reviewer instructions, policies and subscriptions, then archive the signed Release build and send it to TestFlight using a verified Apple Developer team. Verify the uploaded build appears and passes internal testing before requesting App Review. Follow [Apple's review and account deletion requirements](https://developer.apple.com/app-store/review/guidelines/).

**Verified on Linux:** project YAML/plist, icon format, privacy manifest, shell scripts and Swift grammar. These checks are not an Xcode compile, simulator/device run, signing, active subscriptions, or a TestFlight upload. No production endpoint, team, signed build, purchase, or submission is claimed here.

## 0.3.0: professional generation versus device demo

The primary composer uses a configured secure WATAD server and requires actual neural
narration, generated visual assets, and a usable MP4. If the capability is unavailable,
it does not fall back silently. Explicit **Demo** is a separate offline procedural
illustration mode with system speech/music; it is not the production AI path.
The native motion uses licensed EffectCraft timing references (see App/ThirdParty)
and generic, topic-aware spatial choreography; example app tests are not product templates.

An unsigned archive is not functional professional hosting or TestFlight. Set
`WATAD_API_BASE_URL` only to a real, authenticated, reviewed HTTPS server with the
matching job protocol, then verify a fresh brief to MP4 before shipping.
