# App Review notes — DRAFT

> Replace every `<…>` before submitting. Do not commit real credentials to this repository; enter
> the demo account only in App Store Connect → App Review Information.

**Demo account**

- Username: `<owner creates a dedicated review account on production — not created by engineering>`
- Password: `<entered in App Store Connect only>`

**What to review**

1. The public directory (Directory tab) works without an account and lists only practitioners whose
   licence has been verified by Healuxa staff.
2. A provider profile shows the verified credential summary (authority and expiry, never licence
   numbers) and each service's total price with the professional fee and facility fee separately.
3. Account tab → sign in with the demo account → Devices and sessions lets the user sign out any
   device.
4. **Account deletion** (Guideline 5.1.1(v)): Account → Delete account → enter the password →
   confirm. The account is deleted immediately (identity-service `POST /v1/auth/delete-account`):
   sign-in removed, all sessions revoked, other services erase or anonymise the user's data.
5. Biometric unlock (Account → Biometric unlock) is optional; Face ID is only requested after the
   user turns it on.
6. **Medical records** (Home → Medical records): upload a PDF, or photograph a document — the camera
   permission is requested only then. Share with a practitioner the user has booked, for 7–180 days;
   Stop sharing ends access at once; Access history lists every view.
7. **Assistant** (Home → Ask the assistant): answers about bookings and verified services; it gives no
   medical advice and offers a human coordinator on every screen.

**Medical disclaimer** — Healuxa is a directory and concierge service; it does not diagnose or
treat. Practitioners are independently licensed by DHA / DOH / MOHAP.

**Contact** — `<review contact name, phone, email>`

## Content Rights

See `content-rights.md` for the App Store Connect answer and the review note explaining how practitioner and facility content is licensed (in-app: Account → Content rights; every profile has "Report this content").
