import "server-only";

import { LAUNCH_LOCALES, LOCALE_INFO, type Locale } from "@healuxa/i18n";
import type { Metadata } from "next";

import { CAMPAIGN_PARAMS } from "@/lib/attribution";
import { env } from "@/lib/env";
import { getT } from "@/lib/i18n";

/** `/providers` -> canonical + hreflang alternates for every launch locale (+ x-default -> en). */
export function alternates(locale: Locale, path: string): NonNullable<Metadata["alternates"]> {
  const clean = path === "/" ? "" : path;
  const languages: Record<string, string> = {};
  for (const l of LAUNCH_LOCALES) languages[l] = `${env.siteUrl}/${l}${clean}`;
  languages["x-default"] = `${env.siteUrl}/en${clean}`;
  return { canonical: `${env.siteUrl}/${locale}${clean}`, languages };
}

/** Default share image (app/[locale]/opengraph-image.tsx). */
function shareImage(locale: Locale) {
  return { url: `${env.siteUrl}/${locale}/opengraph-image`, width: 1200, height: 630, alt: getT(locale)("common.appName") };
}

export function pageMetadata(
  locale: Locale,
  path: string,
  { title, description, noindex = false }: { title: string; description?: string; noindex?: boolean },
): Metadata {
  const t = getT(locale);
  return {
    title,
    description: description ?? t("meta.defaultDescription"),
    alternates: alternates(locale, path),
    robots: noindex ? { index: false, follow: false } : undefined,
    openGraph: {
      type: "website",
      siteName: t("common.appName"),
      title,
      description: description ?? t("meta.defaultDescription"),
      locale: LOCALE_INFO[locale].og,
      url: `${env.siteUrl}/${locale}${path === "/" ? "" : path}`,
      // A page's own openGraph replaces the inherited file-based image, so name it explicitly.
      images: [shareImage(locale)],
    },
    twitter: { card: "summary_large_image", title, description: description ?? t("meta.defaultDescription"), images: [shareImage(locale)] },
  };
}

/**
 * True when a listing URL carries real filters. Campaign parameters (utm_*, gclid, fbclid) do not
 * count: an ad landing on `/services?utm_source=…` is the same page as `/services`.
 */
export function hasFilters(searchParams: Record<string, unknown>): boolean {
  return Object.keys(searchParams).some((k) => !(CAMPAIGN_PARAMS as readonly string[]).includes(k));
}

/** Private portals are never indexed. */
export function privateMetadata(locale: Locale, title: string): Metadata {
  return { title, robots: { index: false, follow: false } };
}

/** Serialize JSON-LD safely for a <script> element (no `</script>` / HTML breakouts). */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
