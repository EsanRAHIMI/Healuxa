#!/usr/bin/env node
/**
 * Regression guard for the App Review 2.1 rejection of 1.0.0 (2): crash on launch, EXC_BREAKPOINT in
 * UIKitCore `_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption` (iOS 27 terminates apps
 * built with the iOS 27 SDK that have not adopted the UIKit scene life cycle).
 *
 * Run after `expo prebuild --platform ios` (macOS: uses plutil). Fails when the generated project
 * could crash at launch or on first use for a reason that a simulator on an older iOS would not show:
 *   1. no UIApplicationSceneManifest / scene delegate (the build-2 crash),
 *   2. AppDelegate still creating its own UIWindow (the pre-scene template),
 *   3. a privacy-sensitive API without its purpose string (TCC kills the process on first access),
 *   4. no privacy manifest, or one missing a required-reason API category the app's modules use,
 *   5. cleartext (http) API URLs baked into a non-local build.
 *
 * Usage: node scripts/verify-ios-launch.mjs [iosDir]   (default: ./ios)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const iosDir = process.argv[2] ?? 'ios';
const failures = [];
const fail = (msg) => failures.push(msg);

const appDir = readdirSync(iosDir).find((d) => existsSync(join(iosDir, d, 'Info.plist')) && !d.endsWith('Tests'));
if (!appDir) {
  console.error(`No app target with Info.plist under ${iosDir}. Run expo prebuild --platform ios first.`);
  process.exit(2);
}
const plistJson = (file) => JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }));
const info = plistJson(join(iosDir, appDir, 'Info.plist'));

// 1. Scene life cycle.
const scenes = info.UIApplicationSceneManifest?.UISceneConfigurations?.UIWindowSceneSessionRoleApplication;
const delegate = Array.isArray(scenes) ? scenes[0]?.UISceneDelegateClassName : undefined;
if (!delegate) fail('Info.plist has no UIApplicationSceneManifest scene delegate (iOS 27 launch crash). Expo SDK 58+ generates it in prebuild: check the expo version and any plugin that rewrites Info.plist.');

// 2. AppDelegate must not own the window under the scene life cycle.
const delegateFile = ['AppDelegate.swift', 'AppDelegate.mm'].map((f) => join(iosDir, appDir, f)).find(existsSync);
if (delegateFile) {
  const src = readFileSync(delegateFile, 'utf8');
  if (/window\s*=\s*UIWindow\s*\(/.test(src) || /\[\[UIWindow alloc\]/.test(src)) {
    fail(`${delegateFile} creates a UIWindow; with scenes the window belongs to the scene delegate.`);
  }
}

// 3. Purpose strings for every protected resource the app's native modules can touch.
const required = {
  NSCameraUsageDescription: 'expo-image-picker (document photos)',
  NSPhotoLibraryUsageDescription: 'expo-image-picker (document from photos)',
  NSFaceIDUsageDescription: 'expo-local-authentication (biometric unlock)',
};
for (const [key, why] of Object.entries(required)) {
  if (typeof info[key] !== 'string' || info[key].trim().length < 20) fail(`Info.plist ${key} missing or too short — needed by ${why}.`);
}
if (info.NSMicrophoneUsageDescription) fail('NSMicrophoneUsageDescription is set but the app never records audio (remove it: App Review asks why).');

// 3b. In-app language choice must control RTL (expo-localization would reset it on every launch).
if ('ExpoLocalization_supportsRTL' in info || 'ExpoLocalization_forcesRTL' in info) {
  fail('Info.plist has ExpoLocalization_supportsRTL/forcesRTL: iOS would ignore the in-app Arabic/Persian layout choice (plugins/withInAppLayoutDirection).');
}

// 4. Privacy manifest with the required-reason API categories.
const manifest = join(iosDir, appDir, 'PrivacyInfo.xcprivacy');
if (!existsSync(manifest)) fail('PrivacyInfo.xcprivacy is missing.');
else {
  const pm = plistJson(manifest);
  if (pm.NSPrivacyTracking !== false) fail('Privacy manifest must declare NSPrivacyTracking = false.');
  const cats = new Set((pm.NSPrivacyAccessedAPITypes ?? []).map((t) => t.NSPrivacyAccessedAPIType));
  for (const c of ['NSPrivacyAccessedAPICategoryFileTimestamp', 'NSPrivacyAccessedAPICategoryUserDefaults', 'NSPrivacyAccessedAPICategorySystemBootTime', 'NSPrivacyAccessedAPICategoryDiskSpace']) {
    if (!cats.has(c)) fail(`Privacy manifest lacks required-reason category ${c}.`);
  }
  const types = new Set((pm.NSPrivacyCollectedDataTypes ?? []).map((t) => t.NSPrivacyCollectedDataType));
  for (const c of ['NSPrivacyCollectedDataTypeHealth', 'NSPrivacyCollectedDataTypeEmailAddress']) {
    if (!types.has(c)) fail(`Privacy manifest does not declare collected data type ${c}.`);
  }
}

// 5. Production builds talk TLS only (an http base URL silently breaks sign-in, it does not crash).
const appEnv = process.env.APP_ENV ?? 'development';
if (appEnv === 'production' || appEnv === 'staging') {
  const cfg = execFileSync('npx', ['expo', 'config', '--json', '--type', 'public'], { encoding: 'utf8', env: process.env });
  const extra = JSON.parse(cfg).extra ?? {};
  for (const [k, v] of Object.entries(extra)) {
    if (k.endsWith('BaseUrl') && !String(v).startsWith('https://')) fail(`extra.${k} is ${v} in a ${appEnv} build.`);
  }
}

console.log(`scene delegate: ${delegate ?? 'none'}`);
console.log(`checked ${join(iosDir, appDir)}`);
if (failures.length) {
  for (const f of failures) console.error(`::error::${f}`);
  process.exit(1);
}
console.log('iOS launch guard: OK');
