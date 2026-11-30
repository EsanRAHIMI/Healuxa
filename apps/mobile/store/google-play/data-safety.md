# Google Play Data safety form — DRAFT

Package: `ae.healuxa.app`. Basis: `apps/mobile` at this commit (no ads, analytics or crash SDKs).

## Overview answers

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | Yes (collect); **no sharing** |
| Is all of the user data collected by your app encrypted in transit? | Yes — production builds refuse non-HTTPS base URLs (`app.config.ts`), Android cleartext is disabled outside local dev/E2E builds |
| Do you provide a way for users to request that their data is deleted? | Yes — in-app: Account → Delete account (immediate, password-confirmed); web: `<https://healuxa.ae/account-deletion — owner must publish this page, Play requires a web URL>` |

## Data types

| Category | Type | Collected | Shared | Optional? | Purpose | Ephemeral? |
|---|---|---|---|---|---|---|
| Personal info | Email address | Yes | No | Required to create an account (browsing needs none) | Account management | No |
| Personal info | Phone number | Yes (if used as identifier) | No | Optional alternative to email | Account management | No |
| Personal info | User IDs | Yes | No | Required for accounts | Account management | No |
| Health and fitness | Health info | Yes — medical documents uploaded to Records | No (see note) | Optional | App functionality | No |
| Photos and videos | Photos | Yes — only a photo the user takes or picks for a record | No | Optional | App functionality | No |
| Files and docs | Files and docs | Yes — PDF documents uploaded to Records | No | Optional | App functionality | No |
| Messages | Other in-app messages | Yes — concierge and assistant messages | No | Optional | App functionality, customer support | No |
| Device or other IDs | Device or other IDs | Yes, if push is turned on — the FCM token | No | Optional | App functionality (notifications) | No |
| App activity, Location, Financial, Audio, Calendar, Contacts, Web browsing, App info and performance | — | **No** | — | — | — | — |

Notes:

- **Sharing:** a record goes to a practitioner or clinic only when the user shares it (consent grant
  with an expiry, revocable in the app). Play treats a transfer the user initiates as not "sharing";
  the owner/legal confirms this reading before submitting.
- **Health apps declaration** (Play Console → App content → Health apps): category *Medical /
  care coordination*; the app does not diagnose and is not a medical device.
- Records are deleted with the account (profile-service erasure on the identity deletion event).
- Server-side IP addresses of sign-ins are stored for security (sessions list) — declare under
  *Device or other IDs* if retained beyond fraud prevention (owner/legal decision).
- Health data is not collected in this version.
