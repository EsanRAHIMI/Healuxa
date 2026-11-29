# Permission justifications

| Permission | Platform key | Requested when | User-facing justification |
|---|---|---|---|
| Face ID | iOS `NSFaceIDUsageDescription` | Only after the user turns on Account → Biometric unlock | "Healuxa uses Face ID to unlock your signed-in session on this device when you turn on biometric unlock." |
| Biometrics | Android `USE_BIOMETRIC`, `USE_FINGERPRINT` (normal permissions, no prompt) | Same | Same text in the in-app explanation |
| Notifications | iOS authorization request / Android 13+ `POST_NOTIFICATIONS` | Only from Account → Notifications, only when the `FEATURE_PUSH=1` flag is on (off by default) | "Get updates about your requests and appointments." |
| Camera | iOS `NSCameraUsageDescription`, Android `CAMERA` | Only when the user taps Records → Add a document → Take a photo | "Healuxa uses the camera only when you choose to photograph a medical document to add to your records." |
| Photos | iOS `NSPhotoLibraryUsageDescription` (system picker; no library-wide access) | Only when the user taps Choose from photos | "Healuxa opens your photo library only when you choose a picture of a medical document to add to your records." |
| Files | none (system document picker) | Choose a file | — |
| Internet | Android `INTERNET` | Always (normal permission) | Required to load the directory and sign in |

Explicitly **blocked** in the Android manifest (`app.config.ts → android.blockedPermissions`):
`SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES`,
`READ_MEDIA_VIDEO`, `READ_MEDIA_VISUAL_USER_SELECTED`, `RECORD_AUDIO` (photos come from the system photo
picker, so Play's photo and video permissions policy needs no declaration).

Not used: location, contacts, microphone, calendar, tracking (no ATT prompt).
