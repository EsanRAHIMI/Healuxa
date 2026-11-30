import "server-only";

import { cookies } from "next/headers";

import { ATTRIBUTION_COOKIE, attributionSummary, decodeAttribution, type Attribution } from "@/lib/attribution";
import { cookieSecure } from "@/lib/auth/tokens";
import {
  COOKIE_CONSENT_COOKIE,
  COOKIE_CONSENT_MAX_AGE,
  analyticsAllowed,
  isVendorCookie,
  parseCookieChoice,
  serializeCookieChoice,
  type CookieChoice,
} from "@/lib/cookie-consent";

import { analyticsConfig, analyticsConfigured } from "./config";
import { FLASH_COOKIE, parseFlash, type FlashEvent } from "./events";

export async function getCookieChoice(): Promise<CookieChoice | null> {
  return parseCookieChoice((await cookies()).get(COOKIE_CONSENT_COOKIE)?.value);
}

/** First/last campaign touch for this visitor (first-party only), or `null`. */
export async function getAttribution(): Promise<Attribution | null> {
  return decodeAttribution((await cookies()).get(ATTRIBUTION_COOKIE)?.value);
}

/**
 * Record a conversion from a Server Action (call before `redirect()`):
 * - server side, it logs the campaign that led to it (labels only: no user id, no click id, no
 *   health data), so registrations and booking requests can be reported by source;
 * - when this device accepted optional analytics, it queues the event for the next page, where the
 *   client sends it through the sanitiser (src/lib/analytics/events.ts).
 */
export async function recordConversion(event: FlashEvent): Promise<void> {
  const store = await cookies();
  const choice = parseCookieChoice(store.get(COOKIE_CONSENT_COOKIE)?.value);
  if (choice === "denied") return;
  const summary = attributionSummary(decodeAttribution(store.get(ATTRIBUTION_COOKIE)?.value));
  console.info(`[conversion] ${JSON.stringify({ event, first: summary?.first ?? null, last: summary?.last ?? null })}`);
  if (!analyticsAllowed(choice) || !analyticsConfigured(analyticsConfig())) return;
  const queued = parseFlash(store.get(FLASH_COOKIE)?.value);
  const next = [...new Set([...queued, event])].slice(-5);
  // Readable by page scripts on purpose (the analytics loader consumes and deletes it). It carries
  // event names only.
  store.set({ name: FLASH_COOKIE, value: next.join(","), httpOnly: false, secure: cookieSecure(), sameSite: "lax", path: "/", maxAge: 120 });
}

/**
 * Store this device's choice and, on "only essential", remove every optional cookie we can reach.
 * Call from Server Actions only, after their CSRF check.
 */
export async function applyCookieChoice(choice: CookieChoice): Promise<void> {
  const store = await cookies();
  store.set({
    name: COOKIE_CONSENT_COOKIE,
    value: serializeCookieChoice(choice),
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_CONSENT_MAX_AGE,
  });
  if (choice === "denied") {
    for (const c of store.getAll()) {
      if (c.name === ATTRIBUTION_COOKIE || c.name === FLASH_COOKIE || isVendorCookie(c.name)) store.delete(c.name);
    }
  }
}

