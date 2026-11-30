/**
 * Campaign landing links: `/{locale}/go/{slug}` -> an allowlisted page, keeping campaign parameters.
 * Ads point at these slugs instead of deep URLs, so a renamed page is fixed here once and no live ad
 * ever lands on a broken URL. Unknown slugs fall back to the home page (never a 404 for paid traffic).
 *
 * Destinations are locale-relative paths of PUBLIC pages only. Keep health detail out of slugs: they
 * appear in ad URLs and analytics reports.
 */
import { CAMPAIGN_PARAMS, cleanClickId, cleanUtmValue, CLICK_ID_PARAMS } from "./attribution";

export const CAMPAIGN_DESTINATIONS = {
  home: "",
  services: "/services",
  providers: "/providers",
  facilities: "/facilities",
  "how-it-works": "/how-it-works",
  "medical-travel": "/medical-travel",
  assistant: "/assistant",
  concierge: "/contact",
  contact: "/contact",
  faq: "/faq",
  register: "/register",
} as const satisfies Record<string, string>;

export type CampaignSlug = keyof typeof CAMPAIGN_DESTINATIONS;

export function isCampaignSlug(slug: string): slug is CampaignSlug {
  return Object.prototype.hasOwnProperty.call(CAMPAIGN_DESTINATIONS, slug);
}

/** Locale-prefixed destination with only (cleaned) campaign parameters carried over. */
export function campaignDestination(locale: string, slug: string, search: URLSearchParams): string {
  const path = `/${locale}${isCampaignSlug(slug) ? CAMPAIGN_DESTINATIONS[slug] : ""}`;
  const out = new URLSearchParams();
  for (const k of CAMPAIGN_PARAMS) {
    const raw = search.get(k);
    const v = (CLICK_ID_PARAMS as readonly string[]).includes(k) ? cleanClickId(raw) : cleanUtmValue(raw);
    if (v) out.set(k, v);
  }
  const q = out.toString();
  return q ? `${path}?${q}` : path;
}
