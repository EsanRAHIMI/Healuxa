# Universal links / App Links — files the web host must serve

The app declares `applinks:healuxa.ae` (iOS associated domains) and an `autoVerify` intent filter
(Android) for the web pages the app can open, with and without the locale prefix the web uses:
`/{en,ar,fa}/providers`, `/facilities`, `/services` (campaign links), `/book/<serviceId>`,
`/account/bookings/<id>` (booking e-mails), `/account/concierge`, `/account/records`, `/journey`,
`/assistant`, `/medical-travel`. `app/+native-intent.tsx` maps each URL to an app screen
(`src/linking/resolve.ts`, tested); utm_* parameters are dropped. Verification only succeeds when
`healuxa.ae` serves these files (the web app does not serve them yet):

| File | URL | Requirements |
|---|---|---|
| `apple-app-site-association` | `https://healuxa.ae/.well-known/apple-app-site-association` | `Content-Type: application/json`, no redirect, no `.json` extension |
| `assetlinks.json` | `https://healuxa.ae/.well-known/assetlinks.json` | `Content-Type: application/json`, no redirect |

Placeholders to replace (owner):

- Apple team id — filled with `4A6WSFKR2T` (from the build-2/3 release config); confirm it is the team that owns `ae.healuxa.app`.
- `PLAY_APP_SIGNING_KEY_SHA256_FINGERPRINT` — Play Console → App integrity → App signing key certificate.
- `UPLOAD_KEY_SHA256_FINGERPRINT` — `keytool -list -v -keystore upload.jks` of the upload key.

Paths map 1:1 to app routes (`app/providers/[id].tsx`, `app/facilities/[id].tsx`, `app/(tabs)/services.tsx`),
so the web pages and the app share URLs. Custom scheme links (`healuxa://providers/<id>`) work without
any hosting.
