/**
 * The ONLY door between Healuxa and third-party analytics/advertising tools.
 *
 * Health interest is sensitive data. Nothing that reveals which care someone looks at may leave the
 * site: no service, category, specialty, provider, clinic or facility (names OR ids), no journey
 * goal, no record data, no free text, no email, phone or user id. This module enforces that with
 *   1. a closed event allowlist, each with a closed, typed parameter allowlist;
 *   2. value checks (a number is a number, currency is ISO 4217, enums are enums);
 *   3. a deny-list of key and value patterns as a second net, which the unit test exercises;
 *   4. URL sanitising: no query string except campaign parameters, dynamic path segments replaced
 *      by `:id`, and the page title replaced by that normalised path (titles carry provider names).
 *
 * Pure module (no browser or Next APIs) so it is unit-tested directly.
 */
import { cleanClickId, cleanUtmValue, UTM_PARAMS } from "../attribution";

export const ANALYTICS_EVENTS = [
  "page_view",
  "sign_up",
  "login",
  "begin_booking",
  "booking_requested",
  "purchase",
  "assistant_opened",
  "lead_concierge",
] as const;
export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

export type AuthMethod = "email" | "phone";

/** Per-event parameter contract. Anything not listed here is dropped. */
export interface EventParams {
  page_view: { page_location: string; page_title: string; page_referrer?: string };
  sign_up: { method?: AuthMethod };
  login: { method?: AuthMethod };
  begin_booking: Record<string, never>;
  booking_requested: Record<string, never>;
  /** Amount and currency only: no items, no service, no transaction id. */
  purchase: { value: number; currency: string };
  assistant_opened: Record<string, never>;
  lead_concierge: Record<string, never>;
}

export type SafeEvent = { [E in AnalyticsEvent]: { name: E; params: EventParams[E] } }[AnalyticsEvent];

export const EVENT_PARAM_KEYS: { [E in AnalyticsEvent]: readonly (keyof EventParams[E])[] } = {
  page_view: ["page_location", "page_title", "page_referrer"],
  sign_up: ["method"],
  login: ["method"],
  begin_booking: [],
  booking_requested: [],
  purchase: ["value", "currency"],
  assistant_opened: [],
  lead_concierge: [],
};

/** Second net: keys that must never appear, whatever an allowlist says tomorrow. */
export const FORBIDDEN_KEY =
  /(service|categor|specialt|provider|practitioner|doctor|clinic|facilit|branch|goal|journey|record|note|text|message|query|search|comment|reason|email|e_mail|mail|phone|mobile|whatsapp|user|uid|customer|patient|name|address|birth|gender|item|transaction|appointment|booking_id|case|^id$|_id$|Id$)/i;

/** Values that look like contact data, identifiers or prose. */
export const FORBIDDEN_VALUE: readonly RegExp[] = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/, // email
  /\+?\d[\d\s().-]{6,}\d/, // phone-like digit run
  /\b[0-9A-HJKMNP-TV-Z]{26}\b/, // ULID
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i, // UUID
  /\s\S+\s\S+\s/, // three or more words: free text
];

export function isForbiddenValue(v: string): boolean {
  return FORBIDDEN_VALUE.some((re) => re.test(v));
}

export function isAnalyticsEvent(name: unknown): name is AnalyticsEvent {
  return typeof name === "string" && (ANALYTICS_EVENTS as readonly string[]).includes(name);
}

/** Static route words; every other segment after the locale is replaced with `:id`. */
const STATIC_SEGMENTS = new Set(
  (
    "account admin affiliations assistant availability book bookings branches concierge contact content-rights cookies " +
    "credentials facilities facility faq how-it-works intake journey legal login medical-travel notifications offerings " +
    "payments preferences privacy profile provider providers records referrals register services sessions shared staff terms " +
    "go new edit"
  ).split(" "),
);
const LOCALE_SEGMENT = /^[a-z]{2}$/;

/** `/en/providers/01HV…/book` -> `/en/providers/:id/book`. Never leaks ids, slugs or names. */
export function normalisePath(pathname: string): string {
  const segments = (pathname.split(/[?#]/)[0] ?? "/").split("/").filter(Boolean);
  const out = segments.map((s, i) => {
    const seg = s.toLowerCase();
    if (i === 0 && LOCALE_SEGMENT.test(seg)) return seg;
    return STATIC_SEGMENTS.has(seg) ? seg : ":id";
  });
  return `/${out.join("/")}`;
}

export type Vendor = "ga" | "meta";

/**
 * Origin + normalised path + campaign parameters only. Each vendor keeps its own click id (GA needs
 * `gclid`, Meta needs `fbclid` to attribute paid clicks); every other parameter is stripped.
 */
export function sanitiseUrl(href: string, vendor: Vendor, base?: string): string | null {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const out = new URL(`${url.origin}${normalisePath(url.pathname)}`);
  for (const k of UTM_PARAMS) {
    const v = cleanUtmValue(url.searchParams.get(k));
    if (v) out.searchParams.set(k, v);
  }
  const clickParam = vendor === "ga" ? "gclid" : "fbclid";
  const click = cleanClickId(url.searchParams.get(clickParam));
  if (click) out.searchParams.set(clickParam, click);
  return out.toString();
}

/** External referrers are reduced to their origin; our own pages go through sanitiseUrl. */
export function sanitiseReferrer(referrer: string, ownOrigin: string, vendor: Vendor): string | undefined {
  if (!referrer) return undefined;
  try {
    const url = new URL(referrer);
    if (url.origin === ownOrigin) return sanitiseUrl(referrer, vendor) ?? undefined;
    return url.protocol === "https:" || url.protocol === "http:" ? `${url.origin}/` : undefined;
  } catch {
    return undefined;
  }
}

const CURRENCY = /^[A-Z]{3}$/;

function checkParam(event: AnalyticsEvent, key: string, value: unknown): unknown {
  switch (`${event}.${key}`) {
    case "page_view.page_location":
    case "page_view.page_referrer":
      return typeof value === "string" && value.length <= 600 ? value : undefined;
    case "page_view.page_title":
      return typeof value === "string" && /^\/[\w\-/:]*$/.test(value) ? value : undefined;
    case "sign_up.method":
    case "login.method":
      return value === "email" || value === "phone" ? value : undefined;
    case "purchase.value":
      return typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 10_000_000 ? Math.round(value * 100) / 100 : undefined;
    case "purchase.currency":
      return typeof value === "string" && CURRENCY.test(value) ? value : undefined;
    default:
      return undefined;
  }
}

/**
 * Validate an event for third parties. Returns `null` (send nothing) for an unknown event or an
 * invalid required value; drops every non-allowlisted or suspicious parameter.
 */
export function sanitiseEvent(name: unknown, raw: Record<string, unknown> = {}): SafeEvent | null {
  if (!isAnalyticsEvent(name)) return null;
  const params: Record<string, unknown> = {};
  for (const key of EVENT_PARAM_KEYS[name] as readonly string[]) {
    if (!(key in raw)) continue;
    // Keys are ours, but keep the deny-list honest for anything that is not a page_view URL field.
    if (FORBIDDEN_KEY.test(key)) continue;
    const value = checkParam(name, key, raw[key]);
    if (value === undefined) continue;
    if (typeof value === "string" && !key.startsWith("page_") && isForbiddenValue(value)) continue;
    params[key] = value;
  }
  if (name === "purchase" && (params.value === undefined || params.currency === undefined)) return null;
  if (name === "page_view" && (params.page_location === undefined || params.page_title === undefined)) return null;
  return { name, params } as SafeEvent;
}

/** Meta standard events. `null` = not sent to Meta. */
export const META_EVENT: Record<AnalyticsEvent, string | null> = {
  page_view: "PageView",
  sign_up: "CompleteRegistration",
  login: null,
  begin_booking: "InitiateCheckout",
  booking_requested: "Schedule",
  purchase: "Purchase",
  assistant_opened: "AssistantOpened",
  lead_concierge: "Lead",
};

/** Conversion events a Server Action may queue for the next page (see src/lib/analytics/server.ts). */
export const FLASH_EVENTS = ["sign_up", "login", "begin_booking", "booking_requested", "lead_concierge"] as const satisfies readonly AnalyticsEvent[];
export type FlashEvent = (typeof FLASH_EVENTS)[number];
export const FLASH_COOKIE = "hx_evt";

export function parseFlash(raw: string | undefined | null): FlashEvent[] {
  if (!raw) return [];
  const names = decodeURIComponent(raw).split(",").slice(0, 5);
  return names.filter((n): n is FlashEvent => (FLASH_EVENTS as readonly string[]).includes(n));
}
