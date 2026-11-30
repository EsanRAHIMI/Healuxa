/**
 * Device-level cookie choice (the consent banner). Pure helpers: the proxy, Server Components and
 * Server Actions all share this file, so it has no `server-only` import and no Next imports.
 *
 * The choice lives in a first-party, httpOnly cookie. It controls whether optional analytics and
 * advertising measurement (GA4, Meta) may load on this device. Account-level communication consent
 * (email/SMS) is separate and stored by profile-service (see src/lib/consent.ts).
 */
export const COOKIE_CONSENT_COOKIE = "hx_consent";
/** Bump when the banner's scope changes, so everyone is asked again. */
export const COOKIE_CONSENT_VERSION = 1;
/** Six months, then we ask again. */
export const COOKIE_CONSENT_MAX_AGE = 180 * 24 * 60 * 60;

export type CookieChoice = "granted" | "denied";

export function serializeCookieChoice(choice: CookieChoice, now = Date.now()): string {
  return `v${COOKIE_CONSENT_VERSION}.${choice === "granted" ? "a" : "e"}.${Math.floor(now / 1000)}`;
}

/** `null` = no (valid, current-version) choice yet: show the banner, load nothing optional. */
export function parseCookieChoice(raw: string | undefined | null): CookieChoice | null {
  if (!raw) return null;
  const m = /^v(\d+)\.([ae])\.\d{1,12}$/.exec(raw);
  if (!m || Number(m[1]) !== COOKIE_CONSENT_VERSION) return null;
  return m[2] === "a" ? "granted" : "denied";
}

/** Optional measurement may run only on an explicit, current "Accept". Anything else means no. */
export function analyticsAllowed(choice: CookieChoice | null): boolean {
  return choice === "granted";
}

/** First-party cookies that analytics vendors write on our host; removed when consent is withdrawn. */
export function isVendorCookie(name: string): boolean {
  return /^_ga($|_)/.test(name) || /^_gcl_/.test(name) || /^_gid$/.test(name) || /^_fb[cp]$/.test(name);
}
