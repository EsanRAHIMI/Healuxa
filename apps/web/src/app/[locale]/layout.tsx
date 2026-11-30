import { colors } from "@healuxa/design-tokens";
import { LOCALE_INFO } from "@healuxa/i18n";
import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { Analytics } from "@/components/analytics/Analytics";
import { ConsentBanner } from "@/components/analytics/ConsentBanner";
import { Footer } from "@/components/site/Footer";
import { Header } from "@/components/site/Header";
import { analyticsConfig, measurementGate } from "@/lib/analytics/config";
import { THEME_COOKIE, cookieSecure } from "@/lib/auth/tokens";
import { COOKIE_CONSENT_COOKIE, parseCookieChoice } from "@/lib/cookie-consent";
import { env } from "@/lib/env";
import { fontClasses } from "@/lib/fonts";
import { getT, resolveLocale } from "@/lib/i18n";

import "../globals.css";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  return {
    metadataBase: new URL(env.siteUrl),
    title: { default: t("meta.homeTitle"), template: `%s · ${t("common.appName")}` },
    description: t("meta.defaultDescription"),
    applicationName: t("common.appName"),
    formatDetection: { telephone: false, email: false, address: false },
    icons: { icon: "/icon.svg" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: colors.light.bg },
    { media: "(prefers-color-scheme: dark)", color: colors.dark.bg },
  ],
};

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const info = LOCALE_INFO[locale];
  const store = await cookies();
  const themeCookie = store.get(THEME_COOKIE)?.value;
  // Optional measurement: only with a configured vendor AND this device's explicit "Accept".
  const vendors = analyticsConfig();
  const gate = measurementGate(vendors, parseCookieChoice(store.get(COOKIE_CONSENT_COOKIE)?.value));
  const theme = themeCookie === "light" || themeCookie === "dark" ? themeCookie : "system";
  return (
    <html lang={locale} dir={info.dir} data-theme={theme === "system" ? undefined : theme} className={fontClasses(locale)}>
      <body className="flex min-h-dvh flex-col pb-14 md:pb-0">
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
        >
          {t("a11y.skipToContent")}
        </a>
        <Header locale={locale} />
        <main id="main" tabIndex={-1} className="flex-1 outline-none">
          {children}
        </main>
        <Footer locale={locale} theme={theme} />
        {gate.showBanner ? <ConsentBanner locale={locale} /> : null}
        {gate.load ? <Analytics gaId={vendors.gaMeasurementId} pixelId={vendors.metaPixelId} secure={cookieSecure()} /> : null}
      </body>
    </html>
  );
}
