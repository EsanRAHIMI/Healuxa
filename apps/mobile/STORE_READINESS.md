# Store readiness — Healuxa iOS and Android (`ae.healuxa.app`)

Status at branch `feat/mobile-launch`. ✅ done in code and verified as stated · 🟡 done, needs an owner
check · ⛔ owner action (accounts, signing, submission). Nothing has been submitted to a store.

## 1. iOS launch crash (App Review 2.1, 1.0.0 build 2)

**Root cause (from the real crash report, TestFlight feedback, iPhone 14 Pro Max, iOS 27.0.1):**
`EXC_BREAKPOINT (SIGTRAP)` 0.36 s after launch on thread 0, top frame
`UIKitCore _UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`. Apps built with the
iOS 27 SDK must adopt the UIKit scene life cycle; build 2 had no `UIApplicationSceneManifest` and
created its window in `AppDelegate`, so iOS 27 terminated it at launch. Simulators on iOS 26 and the
hosted CI runtime do not enforce this, which is why every earlier check passed.

| | Item | Evidence |
|---|---|---|
| ✅ | Fix: `expo-build-properties` `ios.enableSceneSupport: true` (merged in #4) — generated project has `UIApplicationSceneManifest` → `EXExpoAppSceneDelegate`; `AppDelegate` no longer owns the window | `scripts/verify-ios-launch.mjs` on the production prebuild: `scene delegate: EXExpoAppSceneDelegate … OK` |
| ✅ | Regression guard 1: `src/__tests__/releaseConfig.test.ts` (Jest, every PR) fails if scene support, TLS-only URLs, purpose strings or privacy-manifest entries are removed | `npm test` |
| ✅ | Regression guard 2: `scripts/verify-ios-launch.mjs` runs after `expo prebuild` in `ios-release-launch.yml`; fails on a missing scene delegate, a window created in AppDelegate, a missing purpose string (camera/photos/Face ID — TCC kills the app on first use), a missing privacy manifest category, or http URLs | Proven to fail on a copy of the plist with the scene manifest and camera string removed |
| ✅ | Release build with the **iOS 27.1 SDK** (Xcode 27.1), production config, 20 scripted cold starts on the iOS 26.5 simulator: 20/20 alive, 0 crash reports; deep link `healuxa://en/services?category=dental&utm_campaign=…` opened Services with the filter under the scene delegate | local run, see PR |
| ⛔ | **Physical-device test on iOS 27** — no iOS 27 device or simulator runtime is available here (the iOS 27 runtime is ~8 GB; this Mac has 12 GB free on the system disk). This is the only proof that counts for the 2.1 crash. | Owner, procedure below |

### Owner device test (iPhone on iOS 27.x, TestFlight build from this branch)

1. Build and upload: `eas build -p ios --profile production` (or Xcode Archive with Xcode 27), then
   TestFlight → install on an iPhone running **iOS 27**.
2. **20 cold starts**: swipe the app away in the app switcher, open it from the home screen, wait for
   the first screen, repeat 20 times. Pass = 20/20 reach the welcome or home screen, no blank screen
   longer than 3 s, no return to the home screen.
3. **Sign in** with a real account → Home shows the dashboard → kill and reopen → still signed in.
4. **Directory**: Directory tab → open a provider → back. Turn on Airplane mode → the offline strip
   appears and saved directory content is shown → turn it off → screens refresh.
5. **Deep link**: tap `https://healuxa.ae/en/services` in Notes (after the web serves the AASA file,
   §4) → opens in the app.
6. Settings → Privacy & Security → Analytics & Improvements → Analytics Data: there must be **no**
   `Healuxa-*.ips` file dated today. If there is one, send it (it names the failing frame).
7. Record the result (device model, iOS build, 20/20) in the PR before resubmitting.

## 2. Features (parity with the web customer app, real API)

| | Feature | Notes |
|---|---|---|
| ✅ | Dashboard home: journey next step, upcoming visits, open concierge requests, Manage shortcuts (records, assistant, notifications) | each block loads independently |
| ✅ | Assistant with **streaming** replies (SSE `status/delta/replace/done/error`, same contract as the web BFF) via `expo/fetch`; JSON fallback replays the same Idempotency-Key | verified against the local ai-orchestrator (fake model) |
| ✅ | Medical records: list with active shares, upload (camera / photos / PDF, PDF·JPEG·PNG ≤ 10 MB checked before upload), share with a booked practitioner or clinic for 7/30/90/180 days, stop sharing, delete, access history | verified against local profile-service |
| 🟡 | Open/download a record on the phone | not in this version (web has it); needs a viewer (expo-sharing / Quick Look) |
| ✅ | Notifications: in-app inbox; push permission + device registration (notification-service `registerDeviceToken`); tap on a push (also from a cold start) opens the related screen | |
| ⛔ | **Push delivery**: notification-service has no APNs/FCM driver yet (`push_driver=log` only records the attempt). Needed: APNs key (.p8) + FCM service account, and a driver in notification-service | backend + owner |
| ✅ | Deep links: locale-prefixed web URLs, campaign `utm_*` links and booking e-mails (`/account/bookings/<id>`) map to app screens; unknown → Home | `src/linking/resolve.ts`, tests |
| ✅ | Secure token storage (Keychain/Keystore, this device only), biometric unlock, keyboard-aware forms, safe areas, haptics on confirmations, offline strip + refetch on reconnect, RTL for ar/fa | |
| ✅ | **RTL fix:** choosing Arabic/Persian in the app never flipped the iOS layout — expo-localization reset `forceRTL` to the device locale on every launch. `plugins/withInAppLayoutDirection` removes its Info.plist keys; guarded by the launch guard and `releaseConfig.test.ts`. Byte sizes are isolated LTR inside RTL text | found on the simulator |
| 🟡 | Arabic/Persian strings for records come from the web catalogue; new mobile-only strings are drafts | native-speaker review |

## 3. Store compliance

| | Item | Where |
|---|---|---|
| ✅ | In-app account deletion (Account → Delete account, password re-confirmation → identity `POST /v1/auth/delete-account`) | `app/account/delete.tsx` |
| ⛔ | Web page for account deletion (Google Play requires a URL) | owner/web |
| ✅ | Privacy manifest: no tracking; collected Email, Phone, User ID, **Health**, Photos, Other user content; required-reason APIs FileTimestamp C617.1, UserDefaults CA92.1, SystemBootTime 35F9.1, DiskSpace E174.1 | `app.config.ts` |
| ✅ | Purpose strings: camera, photo library, Face ID; no microphone | `app.config.ts` |
| ✅ | App Privacy and Data safety drafts updated for records, photos, messages, push token | `store/app-store/app-privacy.md`, `store/google-play/data-safety.md` |
| 🟡 | Health declarations: App Store Connect "health data" answers and Play "Health apps" form — answers drafted, owner/legal confirms | same files |
| ✅ | Android release: `eas.json` production profile (app bundle, `autoIncrement`, remote versioning), adaptive icon, `targetSdkVersion` 36 and `compileSdkVersion` 37 (Expo SDK 58), cleartext off, broad media/storage permissions blocked | CI `android-release` job builds the AAB |
| 🟡 | PR #8: privacy manifest there declares *Developer Advertising*; main does not. Drop that purpose when rebasing #8 | owner |
| ✅ | Apple: App Store Connect app id `6829210376` and team id `4A6WSFKR2T` in `eas.json` and `app.config.ts` (version 1.0.0, next build 4) | — |
| ⛔ | Apple: distribution certificate / profiles, Push capability | owner |
| ⛔ | Google Play: developer account, app entry, upload key (`HEALUXA_UPLOAD_*` secrets), Play App Signing fingerprint in `assetlinks.json` | owner |
| ⛔ | Web host serves `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` (`store/deep-links/`) | owner/web |
| ⛔ | Screenshots for 6.9" and 6.5" iPhone and Play phone; review demo account on production; review contact | owner |
| ⛔ | Production API: `api.healuxa.ae` answers 404 for `/v1/records` and `/v1/ai/*` today — deploy the gateway and services from #31/#32 before review | owner/DevOps |
| ⛔ | Version/build bump and submission | owner approval only |

## 4. Local verification

Release build of this branch on the iOS 26.5 simulator against the local stack (real services,
fake AI model), all checked by hand: sign-in, dashboard with the real booking and request, records
list → share with the clinic (201) → stop sharing (200) → access history showing both, assistant
hand-off card and a grounded reply with the real appointment over SSE (one POST per turn, so no
JSON fallback), deep links `healuxa://en/account/records` and a campaign URL, Arabic layout.
Screenshots are in `e2e/.evidence/` (git-ignored, attached to the PR description as a list).
CI on this branch: `android-release` (bundleRelease AAB), `ios-simulator`, `iOS Release launch`
(with the guard) and the mobile lint/typecheck/Jest job.

`scripts/local-stack.sh` starts identity, provider, appointment, concierge, notification, profile,
transformation and ai-orchestrator (fake model) natively; `e2e/seed.mjs` seeds providers;
`e2e/customer.mjs` creates a customer with a booking, a shared record and a request.
