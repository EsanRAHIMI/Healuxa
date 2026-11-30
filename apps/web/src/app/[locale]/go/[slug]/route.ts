import { LAUNCH_LOCALES, type Locale } from "@healuxa/i18n";
import { NextResponse, type NextRequest } from "next/server";

import { campaignDestination } from "@/lib/campaign-links";

/**
 * Campaign landing redirect (see src/lib/campaign-links.ts). The proxy has already recorded the
 * campaign parameters in the attribution cookie on this request; the destination keeps them so
 * GA4/Meta (after consent) can attribute the visit too.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const safeLocale: Locale = (LAUNCH_LOCALES as readonly string[]).includes(locale) ? (locale as Locale) : "en";
  const target = new URL(campaignDestination(safeLocale, slug.toLowerCase(), request.nextUrl.searchParams), request.nextUrl);
  const res = NextResponse.redirect(target, 307);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}
