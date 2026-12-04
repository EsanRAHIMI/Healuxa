/**
 * Universal Links (iOS) and App Links (Android) association documents, built from deployment
 * settings so no identifiers live in code. Paths must match `LINK_PATHS` in apps/mobile/app.config.ts.
 *   APPLE_TEAM_ID              Apple Developer Team ID (10 characters)
 *   ANDROID_CERT_SHA256        signing-certificate SHA-256 fingerprint(s), comma-separated
 *   APP_BUNDLE_ID              bundle id / package name (default ae.healuxa.app)
 * When a value is missing the document is not served (404), so devices never cache a wrong one.
 */
export const APP_LINK_PATHS = ["/providers", "/facilities", "/services", "/book", "/journey", "/assistant", "/medical-travel", "/account", "/provider/claim"];
const LOCALES = ["en", "ar", "fa"];

const bundleId = () => process.env.APP_BUNDLE_ID || "ae.healuxa.app";

export function appleAssociation(): object | null {
  const team = (process.env.APPLE_TEAM_ID || "").trim();
  if (!/^[A-Z0-9]{10}$/.test(team)) return null;
  const appID = `${team}.${bundleId()}`;
  const paths = [...APP_LINK_PATHS, ...LOCALES.flatMap((l) => APP_LINK_PATHS.map((p) => `/${l}${p}`))];
  return {
    applinks: { details: [{ appIDs: [appID], components: paths.flatMap((p) => [{ "/": p }, { "/": `${p}/*` }]) }] },
    webcredentials: { apps: [appID] },
  };
}

export function androidAssetLinks(): object[] | null {
  const prints = (process.env.ANDROID_CERT_SHA256 || "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  if (prints.length === 0) return null;
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls", "delegate_permission/common.get_login_creds"],
      target: { namespace: "android_app", package_name: bundleId(), sha256_cert_fingerprints: prints },
    },
  ];
}
