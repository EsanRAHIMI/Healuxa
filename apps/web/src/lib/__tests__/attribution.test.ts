import { describe, expect, it } from "vitest";

import { ATTRIBUTION_MAX_AGE, attributionSummary, decodeAttribution, encodeAttribution, nextAttribution } from "../attribution";
import { campaignDestination } from "../campaign-links";

const T0 = Date.UTC(2026, 10, 1);

describe("attribution cookie", () => {
  it("lives 30 days", () => {
    expect(ATTRIBUTION_MAX_AGE).toBe(30 * 24 * 60 * 60);
  });

  it("records first touch once and replaces last touch on each campaign visit", () => {
    const first = nextAttribution(
      null,
      new URL("https://healuxa.ae/en/services?utm_source=google&utm_medium=cpc&utm_campaign=launch&utm_content=hero&utm_term=clinic&gclid=Cj0KCQiA_abc123&category=derm"),
      T0,
    )!;
    expect(first.first).toEqual({
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "launch",
      utm_content: "hero",
      utm_term: "clinic",
      gclid: "Cj0KCQiA_abc123",
      landing: "/en/services",
      at: T0 / 1000,
    });
    expect(first.last).toEqual(first.first);

    const second = nextAttribution(decodeAttribution(encodeAttribution(first)), new URL("https://healuxa.ae/ar/book/abc?utm_source=meta&fbclid=IwAR2xyz_987"), T0 + 1000)!;
    expect(second.first).toEqual(first.first);
    expect(second.last).toEqual({ utm_source: "meta", fbclid: "IwAR2xyz_987", landing: "/ar/book/abc", at: T0 / 1000 + 1 });
  });

  it("changes nothing on a visit without campaign parameters", () => {
    expect(nextAttribution(null, new URL("https://healuxa.ae/en/services?category=derm"), T0)).toBeNull();
  });

  it("never stores the landing query string or contact data", () => {
    const a = nextAttribution(null, new URL("https://healuxa.ae/en/x?utm_source=jane@example.com&utm_medium=cpc&q=ivf"), T0)!;
    expect(a.first.landing).toBe("/en/x");
    expect(a.first.utm_source).toBeUndefined();
    expect(JSON.stringify(a)).not.toMatch(/jane|ivf/);
  });

  it("round-trips and rejects tampered values", () => {
    const a = nextAttribution(null, new URL("https://healuxa.ae/fa?utm_source=instagram&utm_campaign=نوروز"), T0)!;
    expect(decodeAttribution(encodeAttribution(a))).toEqual(a);
    expect(decodeAttribution("not-base64!!")).toBeNull();
    expect(decodeAttribution(btoa(JSON.stringify({ v: 2, f: {}, l: {} })))).toBeNull();
    const tampered = btoa(JSON.stringify({ v: 1, f: { utm_source: "<script>", landing: "/en", at: 1 }, l: { landing: "javascript:alert(1)", at: 1 } }));
    expect(decodeAttribution(tampered)).toEqual({ first: { landing: "/en", at: 1 }, last: { landing: "/", at: 1 } });
  });

  it("summarises for server-side conversion records without click ids", () => {
    const a = nextAttribution(null, new URL("https://healuxa.ae/en?gclid=Cj0KCQiA_abc123"), T0)!;
    const s = attributionSummary(a)!;
    expect(s.last).toMatchObject({ source: "google", medium: "cpc", click: "gclid", landing: "/en" });
    expect(JSON.stringify(s)).not.toContain("Cj0KCQiA_abc123");
  });
});

describe("campaign landing links", () => {
  it("redirects allowlisted slugs and keeps only campaign parameters", () => {
    const q = new URLSearchParams("utm_source=google&utm_medium=cpc&gclid=Cj0KCQiA_abc123&next=https://evil.example&category=derm");
    expect(campaignDestination("ar", "services", q)).toBe("/ar/services?utm_source=google&utm_medium=cpc&gclid=Cj0KCQiA_abc123");
    expect(campaignDestination("en", "home", new URLSearchParams())).toBe("/en");
  });

  it("sends unknown slugs to the home page, never a broken URL or another site", () => {
    expect(campaignDestination("fa", "does-not-exist", new URLSearchParams("utm_source=x"))).toBe("/fa?utm_source=x");
    expect(campaignDestination("en", "__proto__", new URLSearchParams())).toBe("/en");
    expect(campaignDestination("en", "//evil.example", new URLSearchParams())).toBe("/en");
  });
});
