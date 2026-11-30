/**
 * Campaign attribution (first touch + last touch), kept in one first-party, httpOnly cookie that the
 * proxy writes (src/proxy.ts). Pure helpers, edge/node safe: no `server-only`, no Next imports.
 *
 * The cookie never leaves Healuxa: it is not readable by page scripts and is not sent to any
 * analytics or advertising vendor. Server code reads it (src/lib/attribution-server.ts) to record
 * which campaign led to a registration, booking request or concierge lead.
 */
export const ATTRIBUTION_COOKIE = "hx_attr";
export const ATTRIBUTION_MAX_AGE = 30 * 24 * 60 * 60;

export const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
export const CLICK_ID_PARAMS = ["gclid", "fbclid"] as const;
export const CAMPAIGN_PARAMS = [...UTM_PARAMS, ...CLICK_ID_PARAMS] as const;
export type CampaignParam = (typeof CAMPAIGN_PARAMS)[number];

export type Touch = Partial<Record<CampaignParam, string>> & {
  /** Landing path only (never the query string). */
  landing: string;
  /** Unix seconds. */
  at: number;
};

export interface Attribution {
  first: Touch;
  last: Touch;
}

const UTM_VALUE = /^[\p{L}\p{N} ._~+:|/()-]{1,100}$/u;
const CLICK_ID = /^[A-Za-z0-9_-]{8,256}$/;
const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_LIKE = /\+?\d[\d\s().-]{6,}\d/;

/** UTM values are campaign labels we chose; anything that looks like contact data is dropped. */
export function cleanUtmValue(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim().slice(0, 100);
  if (!UTM_VALUE.test(v) || EMAIL_LIKE.test(v) || PHONE_LIKE.test(v)) return undefined;
  return v;
}

export function cleanClickId(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim();
  return CLICK_ID.test(v) ? v : undefined;
}

export function cleanLandingPath(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] ?? "/";
  return (/^\/[\w\-./~%]*$/.test(path) ? path : "/").slice(0, 200);
}

/** Campaign parameters present on this URL, cleaned; `null` when the visit carries none. */
export function campaignFromSearch(search: URLSearchParams): Partial<Record<CampaignParam, string>> | null {
  const out: Partial<Record<CampaignParam, string>> = {};
  for (const k of UTM_PARAMS) {
    const v = cleanUtmValue(search.get(k));
    if (v) out[k] = v;
  }
  for (const k of CLICK_ID_PARAMS) {
    const v = cleanClickId(search.get(k));
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * First touch is written once and kept; last touch is replaced by every new campaign visit.
 * Returns `null` when nothing changes (no campaign parameters on this visit).
 */
export function nextAttribution(current: Attribution | null, url: URL, now = Date.now()): Attribution | null {
  const campaign = campaignFromSearch(url.searchParams);
  if (!campaign) return null;
  const touch: Touch = { ...campaign, landing: cleanLandingPath(url.pathname), at: Math.floor(now / 1000) };
  return { first: current?.first ?? touch, last: touch };
}

function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodeAttribution(a: Attribution): string {
  return toBase64Url(JSON.stringify({ v: 1, f: a.first, l: a.last }));
}

function readTouch(raw: unknown): Touch | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const at = typeof r.at === "number" && Number.isFinite(r.at) ? Math.floor(r.at) : 0;
  const touch: Touch = { landing: typeof r.landing === "string" ? cleanLandingPath(r.landing) : "/", at };
  for (const k of UTM_PARAMS) {
    const v = typeof r[k] === "string" ? cleanUtmValue(r[k]) : undefined;
    if (v) touch[k] = v;
  }
  for (const k of CLICK_ID_PARAMS) {
    const v = typeof r[k] === "string" ? cleanClickId(r[k]) : undefined;
    if (v) touch[k] = v;
  }
  return touch;
}

/** Tolerant decoder: a tampered or stale cookie yields `null`, never an exception. */
export function decodeAttribution(raw: string | undefined | null): Attribution | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(raw)) as { v?: number; f?: unknown; l?: unknown };
    if (parsed.v !== 1) return null;
    const first = readTouch(parsed.f);
    const last = readTouch(parsed.l);
    return first && last ? { first, last } : null;
  } catch {
    return null;
  }
}

/** Campaign summary for conversion records: labels and whether a click ID was present, never the IDs. */
export function attributionSummary(a: Attribution | null) {
  if (!a) return null;
  const pick = (t: Touch) => ({
    source: t.utm_source ?? (t.gclid ? "google" : t.fbclid ? "meta" : undefined),
    medium: t.utm_medium ?? (t.gclid || t.fbclid ? "cpc" : undefined),
    campaign: t.utm_campaign,
    content: t.utm_content,
    term: t.utm_term,
    click: t.gclid ? "gclid" : t.fbclid ? "fbclid" : undefined,
    landing: t.landing,
    at: t.at,
  });
  return { first: pick(a.first), last: pick(a.last) };
}
