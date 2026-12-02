/**
 * Store-build configuration guard. Runs app.config.ts the way EAS does for production and checks the
 * settings whose absence crashed or would get the app rejected (App Review 2.1 of 1.0.0 (2):
 * UIKit scene life cycle not adopted → terminated at launch on iOS 27).
 */
type Cfg = Record<string, any>;

function loadConfig(env: Record<string, string>): Cfg {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  try {
    let cfg: Cfg = {};
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../../app.config');
      cfg = (mod.default ?? mod)({ config: {} });
    });
    return cfg;
  } finally {
    process.env = saved;
  }
}

const plugin = (cfg: Cfg, name: string) => {
  const p = (cfg.plugins as unknown[]).find((x) => (Array.isArray(x) ? x[0] : x) === name);
  return Array.isArray(p) ? p[1] : p;
};

describe('production app config', () => {
  const cfg = loadConfig({ APP_ENV: 'production', EXPO_PUBLIC_API_BASE_URL: 'https://api.healuxa.ae' });

  it('adopts the UIKit scene life cycle (iOS 27 launch crash)', () => {
    // Expo SDK 58+ generates the scene delegate itself; older SDKs needed ios.enableSceneSupport.
    const expoMajor = Number(require('expo/package.json').version.split('.')[0]);
    expect(expoMajor).toBeGreaterThanOrEqual(58);
    expect(plugin(cfg, 'expo-build-properties').ios?.enableSceneSupport).toBeUndefined();
  });

  it('keeps the App Store release identifiers (1.0.0, build after the rejected 2 and prepared 3)', () => {
    expect(cfg.version).toBe('1.0.0');
    expect(cfg.ios.appleTeamId).toBe('4A6WSFKR2T');
    expect(Number(cfg.ios.buildNumber)).toBeGreaterThanOrEqual(4);
    expect(cfg.android.versionCode).toBeGreaterThanOrEqual(4);
    const eas = require('../../eas.json');
    expect(eas.submit.production.ios).toMatchObject({ ascAppId: '6829210376', appleTeamId: '4A6WSFKR2T' });
  });

  it('links the privacy policy to a page the web serves', () => {
    expect(cfg.extra.privacyPolicyUrl).toBe('https://healuxa.ae/en/legal/privacy');
  });

  it('uses TLS for every service URL', () => {
    const urls = Object.entries(cfg.extra).filter(([k]) => k.endsWith('BaseUrl'));
    expect(urls.length).toBeGreaterThanOrEqual(9);
    for (const [, v] of urls) expect(String(v)).toMatch(/^https:\/\/api\.healuxa\.ae$/);
  });

  it('refuses a cleartext production URL at build time', () => {
    expect(() => loadConfig({ APP_ENV: 'production', EXPO_PUBLIC_API_BASE_URL: 'http://api.healuxa.ae' })).toThrow(/https/);
  });

  it('has a purpose string for every protected resource and no microphone', () => {
    const ip = cfg.ios.infoPlist;
    for (const k of ['NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription', 'NSFaceIDUsageDescription']) {
      expect(String(ip[k]).length).toBeGreaterThan(20);
    }
    expect(ip.NSMicrophoneUsageDescription).toBeUndefined();
    expect(plugin(cfg, 'expo-image-picker').microphonePermission).toBe(false);
  });

  it('declares health data and no tracking in the privacy manifest', () => {
    const pm = cfg.ios.privacyManifests;
    expect(pm.NSPrivacyTracking).toBe(false);
    const types = pm.NSPrivacyCollectedDataTypes.map((t: Cfg) => t.NSPrivacyCollectedDataType);
    expect(types).toEqual(expect.arrayContaining(['NSPrivacyCollectedDataTypeHealth', 'NSPrivacyCollectedDataTypePhotosorVideos']));
    for (const t of pm.NSPrivacyCollectedDataTypes) {
      expect(t.NSPrivacyCollectedDataTypeTracking).toBe(false);
      expect(t.NSPrivacyCollectedDataTypePurposes).toEqual(['NSPrivacyCollectedDataTypePurposeAppFunctionality']);
    }
  });

  it('targets a current Android API level and blocks broad media permissions', () => {
    const android = plugin(cfg, 'expo-build-properties').android;
    expect(android.targetSdkVersion).toBeGreaterThanOrEqual(35);
    expect(android.usesCleartextTraffic).toBe(false);
    expect(cfg.android.blockedPermissions).toEqual(
      expect.arrayContaining(['android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.RECORD_AUDIO'])
    );
  });

  it('lets the in-app language choice control iOS RTL (after expo-localization)', () => {
    const names = (cfg.plugins as unknown[]).map((x) => (Array.isArray(x) ? x[0] : x));
    expect(names.indexOf('./plugins/withInAppLayoutDirection')).toBeGreaterThan(names.indexOf('expo-localization'));
  });

  it('opens locale-prefixed web links in the app', () => {
    const data = cfg.android.intentFilters[0].data.map((d: Cfg) => d.pathPrefix);
    expect(data).toEqual(expect.arrayContaining(['/en/book', '/ar/account', '/fa/services']));
  });
});
