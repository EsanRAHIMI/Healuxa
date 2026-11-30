/**
 * Analytics vendor IDs, read at RUNTIME (edge/node safe; used by the proxy for the CSP too).
 *
 * The names carry the NEXT_PUBLIC_ prefix the deployment expects, but they are deliberately read with
 * a computed key: Next only inlines literal `process.env.NEXT_PUBLIC_*` reads at build time, so one
 * image works in every environment and an empty variable truly disables a vendor. Never replace
 * this with a literal `process.env.NEXT_PUBLIC_…` read.
 */
import type { CookieChoice } from "../cookie-consent";

export interface AnalyticsConfig {
  gaMeasurementId: string | null;
  metaPixelId: string | null;
}

const GA_ID = /^G-[A-Z0-9]{4,20}$/;
const PIXEL_ID = /^\d{6,20}$/;

function runtime(name: string): string {
  const env = process.env as Record<string, string | undefined>;
  return (env[name] ?? "").trim();
}

export function analyticsConfig(): AnalyticsConfig {
  const ga = runtime(["NEXT", "PUBLIC", "GA", "MEASUREMENT", "ID"].join("_"));
  const pixel = runtime(["NEXT", "PUBLIC", "META", "PIXEL", "ID"].join("_"));
  return {
    gaMeasurementId: GA_ID.test(ga) ? ga : null,
    metaPixelId: PIXEL_ID.test(pixel) ? pixel : null,
  };
}

export function analyticsConfigured(c: AnalyticsConfig = analyticsConfig()): boolean {
  return !!(c.gaMeasurementId || c.metaPixelId);
}

/**
 * The consent gate, in one place: the banner shows only while a vendor is configured and this device
 * has not chosen; vendors load only with a vendor configured AND an explicit "Accept".
 */
export function measurementGate(config: AnalyticsConfig, choice: CookieChoice | null): { showBanner: boolean; load: boolean } {
  const configured = analyticsConfigured(config);
  return { showBanner: configured && choice === null, load: configured && choice === "granted" };
}
