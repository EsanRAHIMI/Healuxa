import { afterEach, describe, expect, it } from "vitest";

import { analyticsConfig, measurementGate } from "../analytics/config";
import { analyticsAllowed, isVendorCookie, parseCookieChoice, serializeCookieChoice } from "../cookie-consent";
import { buildCsp } from "../security";

const GA = "NEXT_PUBLIC_GA_MEASUREMENT_ID";
const PIXEL = "NEXT_PUBLIC_META_PIXEL_ID";
const both = { gaMeasurementId: "G-TEST1234", metaPixelId: "1234567890" };
const none = { gaMeasurementId: null, metaPixelId: null };

afterEach(() => {
  delete process.env[GA];
  delete process.env[PIXEL];
});

describe("cookie choice", () => {
  it("round-trips both choices", () => {
    expect(parseCookieChoice(serializeCookieChoice("granted"))).toBe("granted");
    expect(parseCookieChoice(serializeCookieChoice("denied"))).toBe("denied");
  });

  it("treats a missing, malformed or outdated cookie as no choice", () => {
    for (const raw of [undefined, "", "granted", "v0.a.1", "v1.x.1", "v1.a.", "v1.a.1;evil"]) expect(parseCookieChoice(raw)).toBeNull();
  });

  it("allows analytics only on an explicit Accept", () => {
    expect(analyticsAllowed("granted")).toBe(true);
    expect(analyticsAllowed("denied")).toBe(false);
    expect(analyticsAllowed(null)).toBe(false);
  });

  it("knows which vendor cookies to delete on withdrawal", () => {
    for (const n of ["_ga", "_ga_ABC123", "_gcl_au", "_gid", "_fbp", "_fbc"]) expect(isVendorCookie(n)).toBe(true);
    for (const n of ["hx_consent", "__Host-hx_at", "hx_locale", "_gab"]) expect(isVendorCookie(n)).toBe(false);
  });
});

describe("consent gate", () => {
  it("loads nothing before consent and shows the banner", () => {
    expect(measurementGate(both, null)).toEqual({ showBanner: true, load: false });
  });

  it("loads vendors only after Accept", () => {
    expect(measurementGate(both, "granted")).toEqual({ showBanner: false, load: true });
    expect(measurementGate(both, "denied")).toEqual({ showBanner: false, load: false });
  });

  it("shows no banner and loads nothing when no vendor is configured", () => {
    for (const choice of [null, "granted", "denied"] as const) expect(measurementGate(none, choice)).toEqual({ showBanner: false, load: false });
  });

  it("reads vendor ids at runtime and ignores malformed ones", () => {
    expect(analyticsConfig()).toEqual(none);
    process.env[GA] = "G-ABCD1234";
    process.env[PIXEL] = "123456789012";
    expect(analyticsConfig()).toEqual({ gaMeasurementId: "G-ABCD1234", metaPixelId: "123456789012" });
    process.env[GA] = "UA-1234-1\"><script>";
    process.env[PIXEL] = "abc";
    expect(analyticsConfig()).toEqual(none);
  });
});

/** CSP directive -> exact list of sources. */
function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...sources]) => [name!, sources]),
  );
}

describe("CSP", () => {
  const vendorSources = ["https://www.googletagmanager.com", "https://*.google-analytics.com", "https://*.analytics.google.com", "https://www.facebook.com"];

  it("allows no analytics origin unless a vendor is configured", () => {
    for (const sources of directives(buildCsp("n")).values()) {
      for (const v of vendorSources) expect(sources).not.toContain(v);
    }
  });

  it("allows exactly the configured vendors' origins", () => {
    const on = directives(buildCsp("n", { analytics: { ga: true, meta: true } }));
    expect(on.get("connect-src")).toContain("https://*.google-analytics.com");
    expect(on.get("img-src")).toContain("https://www.facebook.com");
    // No Meta script origin: Meta is an image tag only.
    for (const sources of on.values()) expect(sources).not.toContain("https://connect.facebook.net");
    const gaOnly = directives(buildCsp("n", { analytics: { ga: true, meta: false } }));
    expect(gaOnly.get("img-src")).not.toContain("https://www.facebook.com");
  });
});
