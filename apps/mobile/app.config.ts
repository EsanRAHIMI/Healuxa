import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Build-time app configuration. Everything here ends up in the app bundle, so it must never
 * contain secrets. Environment variables (all optional):
 *
 *   APP_ENV                 development | e2e | staging | production   (default: development)
 *   APP_BUNDLE_ID           iOS bundle id / Android application id     (default: ae.healuxa.app)
 *   APP_LINK_DOMAIN         universal-link / App Links domain          (default: healuxa.ae)
 *   EXPO_PUBLIC_API_BASE_URL  the production nginx gateway (routes /v1/* to each service),
 *                           e.g. https://api.healuxa.ae — one URL for every service
 *   IDENTITY_BASE_URL       optional per-service override, mainly for local development
 *                           (defaults when no gateway URL is set: http://localhost:8201)
 *   PROVIDER_BASE_URL       per-service override (local development: http://localhost:8205)
 *   APPOINTMENT_BASE_URL    per-service override (local development: http://localhost:8207)
 *   CONCIERGE_BASE_URL      per-service override (local development: http://localhost:8221)
 *   NOTIFICATION_BASE_URL   per-service override (local development: http://localhost:8222)
 *   JOURNEY_BASE_URL        per-service override (transformation-engine; local: http://localhost:8000)
 *   ASSESSMENT_BASE_URL     per-service override (assessment-service; local: http://localhost:8003)
 *   AI_BASE_URL             per-service override (ai-orchestrator; local: http://localhost:8017)
 *   PROFILE_BASE_URL        per-service override (profile-service, medical records; local: http://localhost:8002)
 *   SUPPORT_EMAIL           account-deletion / support mailbox        (placeholder until confirmed)
 *   FEATURE_PUSH            "0" hides the push opt-in (default on; token goes to notification-service)
 *   EAS_PROJECT_ID          Expo project id (needed for Expo push tokens; owner provides)
 */
type AppEnv = 'development' | 'e2e' | 'staging' | 'production';

const APP_ENV = (process.env.APP_ENV ?? 'development') as AppEnv;
const BUNDLE_ID = process.env.APP_BUNDLE_ID ?? 'ae.healuxa.app';
const LINK_DOMAIN = process.env.APP_LINK_DOMAIN ?? 'healuxa.ae';
const IS_LOCAL = APP_ENV === 'development' || APP_ENV === 'e2e';

// Web pages the app opens directly (universal links / App Links). The web prefixes every page with
// a locale; app/+native-intent.tsx maps the URL to an app route (src/linking/resolve.ts).
const LINK_LOCALES = ['en', 'ar', 'fa'];
const LINK_PATHS = ['/providers', '/facilities', '/services', '/book', '/journey', '/assistant', '/medical-travel', '/account'];

const CAMERA_PERMISSION =
  'Healuxa uses the camera only when you choose to photograph a medical document to add to your records.';
const PHOTOS_PERMISSION =
  'Healuxa opens your photo library only when you choose a picture of a medical document to add to your records.';

const GATEWAY = process.env.EXPO_PUBLIC_API_BASE_URL ?? process.env.API_BASE_URL;

function baseUrl(specific: string | undefined, localDefault: string): string {
  const url = specific ?? GATEWAY ?? (IS_LOCAL ? localDefault : 'https://api.healuxa.ae');
  if (!IS_LOCAL && !url.startsWith('https://')) {
    // TLS-only for every non-local build: fail the build instead of shipping cleartext traffic.
    throw new Error(`[app.config] ${APP_ENV} builds require https base URLs, got ${url}`);
  }
  return url.replace(/\/+$/, '');
}

const identityBaseUrl = baseUrl(process.env.IDENTITY_BASE_URL, 'http://localhost:8201');
const providerBaseUrl = baseUrl(process.env.PROVIDER_BASE_URL, 'http://localhost:8205');
const appointmentBaseUrl = baseUrl(process.env.APPOINTMENT_BASE_URL, 'http://localhost:8207');
const conciergeBaseUrl = baseUrl(process.env.CONCIERGE_BASE_URL, 'http://localhost:8221');
const notificationBaseUrl = baseUrl(process.env.NOTIFICATION_BASE_URL, 'http://localhost:8222');
const journeyBaseUrl = baseUrl(process.env.JOURNEY_BASE_URL, 'http://localhost:8000');
const assessmentBaseUrl = baseUrl(process.env.ASSESSMENT_BASE_URL, 'http://localhost:8003');
const aiBaseUrl = baseUrl(process.env.AI_BASE_URL, 'http://localhost:8017');
const profileBaseUrl = baseUrl(process.env.PROFILE_BASE_URL, 'http://localhost:8002');

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Healuxa',
  slug: 'healuxa',
  owner: process.env.EXPO_OWNER,
  version: '1.0.0',
  orientation: 'portrait',
  scheme: 'healuxa',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: BUNDLE_ID,
    appleTeamId: '4A6WSFKR2T',
    // App Store 1.0.0: build 2 was rejected (2.1) and build 3 was prepared, so the next upload is 4.
    // EAS production builds use remote versioning (eas.json appVersionSource) and auto-increment.
    buildNumber: '4',
    supportsTablet: false,
    // applinks: universal links; webcredentials: password AutoFill for the sign-in form.
    associatedDomains: [`applinks:${LINK_DOMAIN}`, `webcredentials:${LINK_DOMAIN}`],
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      CFBundleAllowMixedLocalizations: true,
      CFBundleLocalizations: ['en', 'ar', 'fa'],
      NSFaceIDUsageDescription:
        'Healuxa uses Face ID to unlock your signed-in session on this device when you turn on biometric unlock.',
      NSCameraUsageDescription: CAMERA_PERMISSION,
      NSPhotoLibraryUsageDescription: PHOTOS_PERMISSION,
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: [
        {
          NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeEmailAddress',
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypePhoneNumber',
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeUserID',
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          // Medical documents the user uploads to their records (encrypted at rest, shared only by consent).
          NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeHealth',
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          // A photo of a document, only when the user takes or picks one for their records.
          NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypePhotosorVideos',
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          // Concierge and assistant messages the user writes.
          NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeOtherUserContent',
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
      ],
      NSPrivacyAccessedAPITypes: [
        {
          // expo-file-system / React Native read file timestamps for the public directory cache.
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp',
          NSPrivacyAccessedAPITypeReasons: ['C617.1'],
        },
        {
          // React Native and Expo modules use NSUserDefaults for their own settings.
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults',
          NSPrivacyAccessedAPITypeReasons: ['CA92.1'],
        },
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime',
          NSPrivacyAccessedAPITypeReasons: ['35F9.1'],
        },
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace',
          NSPrivacyAccessedAPITypeReasons: ['E174.1'],
        },
      ],
    },
  },
  android: {
    package: BUNDLE_ID,
    versionCode: 4,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      // Deep Botanical (brand palette, packages/design-tokens `brand`).
      backgroundColor: '#061C18',
    },
    // Only what the app needs; expo-notifications adds POST_NOTIFICATIONS on Android 13+.
    // CAMERA: photographing a document for the records (asked only when the user taps "Take a photo").
    permissions: ['USE_BIOMETRIC', 'USE_FINGERPRINT', 'CAMERA'],
    // Photos and files come from the system photo picker / document picker, which need no storage or
    // media permission (Google Play's photo and video permissions policy).
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
      'android.permission.RECORD_AUDIO',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          ...LINK_PATHS.map((p) => ({ scheme: 'https', host: LINK_DOMAIN, pathPrefix: p })),
          ...LINK_LOCALES.flatMap((l) => LINK_PATHS.map((p) => ({ scheme: 'https', host: LINK_DOMAIN, pathPrefix: `/${l}${p}` }))),
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  plugins: [
    'expo-router',
    'expo-font',
    'expo-status-bar',
    'expo-secure-store',
    ['expo-localization', { supportsRTL: true, supportedLocales: ['en', 'ar', 'fa'] }],
    [
      'expo-local-authentication',
      {
        faceIDPermission:
          'Healuxa uses Face ID to unlock your signed-in session on this device when you turn on biometric unlock.',
      },
    ],
    [
      'expo-notifications',
      {
        // Permission is only requested from the in-app opt-in when FEATURE_PUSH is enabled.
        // Deep Botanical (brand palette).
        color: '#061C18',
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 160,
        resizeMode: 'contain',
        // Cream Ivory / Deep Botanical (brand palette; app.config cannot import the TS token package).
        backgroundColor: '#FFF8EF',
        dark: { image: './assets/splash-icon.png', backgroundColor: '#061C18' },
      },
    ],
    [
      'expo-build-properties',
      {
        android: {
          // Cleartext only for local development/E2E builds that talk to http://10.0.2.2.
          usesCleartextTraffic: IS_LOCAL,
          // Google Play requires a recent target API level for new apps and updates.
          compileSdkVersion: 37, // RN 0.88 / Expo SDK 58 libraries require API 37 to compile.
          targetSdkVersion: 36,
        },
        // iOS 27 terminates apps built with the iOS 27 SDK that have not adopted the UIKit scene life
        // cycle (App Review 2.1 rejection of 1.0.0 (2)). Since Expo SDK 58, prebuild always generates
        // SceneDelegate.swift and UIApplicationSceneManifest, so ios.enableSceneSupport is gone.
        // scripts/verify-ios-launch.mjs checks the generated project in CI.
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission: CAMERA_PERMISSION,
        photosPermission: PHOTOS_PERMISSION,
        // Documents are photographed, never filmed: no microphone permission.
        microphonePermission: false,
      },
    ],
    './plugins/withAndroidReleaseSigning',
    // Must follow expo-localization: keeps the in-app language choice in charge of iOS RTL.
    './plugins/withInAppLayoutDirection',
  ],
  experiments: { typedRoutes: true },
  extra: {
    appEnv: APP_ENV,
    identityBaseUrl,
    providerBaseUrl,
    appointmentBaseUrl,
    conciergeBaseUrl,
    notificationBaseUrl,
    journeyBaseUrl,
    assessmentBaseUrl,
    aiBaseUrl,
    profileBaseUrl,
    linkDomain: LINK_DOMAIN,
    supportEmail: process.env.SUPPORT_EMAIL ?? 'privacy@healuxa.ae',
    privacyPolicyUrl: process.env.PRIVACY_POLICY_URL ?? `https://${LINK_DOMAIN}/en/legal/privacy`,
    features: {
      push: process.env.FEATURE_PUSH !== '0',
    },
    eas: process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : undefined,
  },
});
