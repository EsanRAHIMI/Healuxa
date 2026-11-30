import { describe, expect, it } from "vitest";

import {
  ANALYTICS_EVENTS,
  EVENT_PARAM_KEYS,
  FORBIDDEN_KEY,
  META_EVENT,
  isForbiddenValue,
  normalisePath,
  parseFlash,
  sanitiseEvent,
  sanitiseReferrer,
  sanitiseUrl,
} from "../analytics/events";

/** Everything that must never reach GA4 or Meta. */
const FORBIDDEN_PAYLOAD: Record<string, unknown> = {
  service: "Botox consultation",
  service_name: "Rhinoplasty",
  service_id: "01JABCDEFGHJKMNPQRSTVWXYZ0",
  category: "dermatology",
  item_category: "aesthetics",
  items: [{ item_name: "IVF" }],
  specialty: "oncology",
  provider: "Dr Jane Doe",
  provider_name: "Dr Jane Doe",
  clinic: "Gulf Clinic",
  facility_id: "01JZZZZZZZZZZZZZZZZZZZZZZZ",
  goal: "weight_loss",
  journey_goal: "fertility",
  record: "HbA1c 7.2",
  note: "I have chest pain",
  text: "my symptoms are",
  search_term: "hair transplant",
  email: "jane@example.com",
  phone: "+971 50 123 4567",
  user_id: "u_123",
  userId: "u_123",
  name: "Jane",
  transaction_id: "pay_01JABC",
  value: 120,
  currency: "AED",
  method: "email",
};

const FORBIDDEN_VALUES = ["jane@example.com", "+971 50 123 4567", "0501234567", "01JABCDEFGHJKMNPQRSTVWXYZ0", "6f1c7a8e-1d2b-4c3d-9e8f-0a1b2c3d4e5f", "I have chest pain"];

describe("analytics sanitiser", () => {
  it("allowlists no key that the deny-list forbids (fails if someone allowlists e.g. service_name)", () => {
    for (const event of ANALYTICS_EVENTS) {
      for (const key of EVENT_PARAM_KEYS[event] as readonly string[]) expect(FORBIDDEN_KEY.test(key), `${event}.${key}`).toBe(false);
    }
  });

  it("lets no forbidden key or value through, for any event", () => {
    for (const event of ANALYTICS_EVENTS) {
      const out = sanitiseEvent(event, { ...FORBIDDEN_PAYLOAD, page_location: "https://healuxa.ae/en", page_title: "/en" });
      if (!out) continue;
      for (const [key, value] of Object.entries(out.params)) {
        expect((EVENT_PARAM_KEYS[event] as readonly string[]).includes(key), `${event}.${key} not allowlisted`).toBe(true);
        expect(FORBIDDEN_KEY.test(key), `${event}.${key}`).toBe(false);
        if (typeof value === "string" && !key.startsWith("page_")) expect(isForbiddenValue(value), `${event}.${key}=${value}`).toBe(false);
      }
      expect(JSON.stringify(out)).not.toMatch(/Botox|Rhinoplasty|dermatology|Dr Jane|Gulf Clinic|fertility|chest pain|jane@|\+971|01JABC/);
    }
  });

  it("detects contact data, identifiers and free text as forbidden values", () => {
    for (const v of FORBIDDEN_VALUES) expect(isForbiddenValue(v), v).toBe(true);
    expect(isForbiddenValue("AED")).toBe(false);
    expect(isForbiddenValue("email")).toBe(false);
  });

  it("rejects unknown events and malformed required values", () => {
    expect(sanitiseEvent("view_item", { item_name: "Botox" })).toBeNull();
    expect(sanitiseEvent("service_viewed")).toBeNull();
    expect(sanitiseEvent("purchase", { value: "120", currency: "AED" })).toBeNull();
    expect(sanitiseEvent("purchase", { value: 120, currency: "aed" })).toBeNull();
    expect(sanitiseEvent("purchase", { value: -1, currency: "AED" })).toBeNull();
    expect(sanitiseEvent("page_view", { page_location: "https://healuxa.ae/en", page_title: "Dr Jane Doe · Healuxa" })).toBeNull();
  });

  it("keeps purchase to amount and currency only", () => {
    expect(sanitiseEvent("purchase", { value: 1250.555, currency: "AED", items: [{ item_name: "IVF" }], transaction_id: "x" })).toEqual({
      name: "purchase",
      params: { value: 1250.56, currency: "AED" },
    });
  });

  it("keeps only the enum method on sign_up/login", () => {
    expect(sanitiseEvent("sign_up", { method: "phone" })).toEqual({ name: "sign_up", params: { method: "phone" } });
    expect(sanitiseEvent("login", { method: "jane@example.com" })).toEqual({ name: "login", params: {} });
  });

  it("maps to Meta standard events and never sends login", () => {
    expect(META_EVENT.booking_requested).toBe("Schedule");
    expect(META_EVENT.login).toBeNull();
  });
});

describe("URL sanitising", () => {
  it("strips every query parameter except UTMs and the vendor's own click id", () => {
    const href =
      "https://healuxa.ae/en/services?category=dermatology&q=botox&email=a%40b.com&utm_source=google&utm_medium=cpc&utm_campaign=launch-2026&gclid=Cj0KCQiA_abc123&fbclid=IwAR2xyz_987";
    const ga = new URL(sanitiseUrl(href, "ga")!);
    expect([...ga.searchParams.keys()].sort()).toEqual(["gclid", "utm_campaign", "utm_medium", "utm_source"]);
    const meta = new URL(sanitiseUrl(href, "meta")!);
    expect([...meta.searchParams.keys()].sort()).toEqual(["fbclid", "utm_campaign", "utm_medium", "utm_source"]);
    expect(sanitiseUrl(href, "ga")).not.toMatch(/dermatology|botox|a%40b/);
  });

  it("drops UTM values that look like contact data", () => {
    const out = sanitiseUrl("https://healuxa.ae/en?utm_source=jane@example.com&utm_term=%2B971501234567&utm_medium=cpc", "ga")!;
    expect(out).toBe("https://healuxa.ae/en?utm_medium=cpc");
  });

  it("replaces ids and slugs in the path", () => {
    expect(normalisePath("/en/providers/01JABCDEFGHJKMNPQRSTVWXYZ0")).toBe("/en/providers/:id");
    expect(normalisePath("/ar/book/svc-hair-transplant-123")).toBe("/ar/book/:id");
    expect(normalisePath("/fa/account/bookings/01JABCDEFGHJKMNPQRSTVWXYZ0")).toBe("/fa/account/bookings/:id");
    expect(normalisePath("/en/facilities/dr-jane-clinic/branches")).toBe("/en/facilities/:id/branches");
    expect(normalisePath("/en/legal/cookies")).toBe("/en/legal/cookies");
    expect(normalisePath("/")).toBe("/");
  });

  it("reduces external referrers to their origin", () => {
    expect(sanitiseReferrer("https://www.google.com/search?q=ivf+dubai", "https://healuxa.ae", "ga")).toBe("https://www.google.com/");
    expect(sanitiseReferrer("https://healuxa.ae/en/providers/01JABCDEFGHJKMNPQRSTVWXYZ0?x=1", "https://healuxa.ae", "ga")).toBe("https://healuxa.ae/en/providers/:id");
    expect(sanitiseReferrer("", "https://healuxa.ae", "ga")).toBeUndefined();
  });
});

describe("conversion flash cookie", () => {
  it("accepts only allowlisted conversion names", () => {
    expect(parseFlash("sign_up,begin_booking")).toEqual(["sign_up", "begin_booking"]);
    expect(parseFlash("sign_up,service_viewed,purchase,jane@example.com")).toEqual(["sign_up"]);
    expect(parseFlash(undefined)).toEqual([]);
  });
});
