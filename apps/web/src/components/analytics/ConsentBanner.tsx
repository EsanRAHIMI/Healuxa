import type { Locale } from "@healuxa/i18n";
import Link from "next/link";

import { setCookieChoiceAction } from "@/actions/cookies";
import { Form } from "@/components/forms/Form";
import { Card, buttonClass } from "@/components/ui/primitives";
import type { CookieChoice } from "@/lib/cookie-consent";
import { getT } from "@/lib/i18n";

/** "Accept" and "Only essential": same variant, same size, same order everywhere. */
function ChoiceButtons({ locale, current }: { locale: Locale; current?: CookieChoice | null }) {
  const t = getT(locale);
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex">
      {(["granted", "denied"] as const).map((choice) => (
        <button
          key={choice}
          type="submit"
          name="choice"
          value={choice}
          aria-pressed={current === undefined ? undefined : current === choice}
          className={buttonClass("secondary", "sm", "w-full sm:w-auto")}
          data-testid={`cookie-${choice}`}
        >
          {t(choice === "granted" ? "consent.cookies.accept" : "consent.cookies.essential")}
        </button>
      ))}
    </div>
  );
}

/**
 * Small, non-blocking notice: no overlay, no focus trap, the page stays fully usable. Shown only while
 * this device has made no choice and an analytics vendor is configured (app/[locale]/layout.tsx).
 */
export function ConsentBanner({ locale }: { locale: Locale }) {
  const t = getT(locale);
  return (
    <section
      aria-label={t("consent.cookies.label")}
      data-testid="cookie-banner"
      className="fixed inset-x-3 bottom-[4.25rem] z-40 md:inset-x-auto md:bottom-4 md:end-4 md:max-w-sm"
    >
      <Card tone="raised" className="text-sm">
        <p className="text-text">
          {t("consent.cookies.body")}{" "}
          <Link href={`/${locale}/legal/cookies`} className="whitespace-nowrap">
            {t("consent.cookies.policyLink")}
          </Link>
        </p>
        <Form action={setCookieChoiceAction} locale={locale} showSuccess={false} label={t("consent.cookies.label")} className="mt-3">
          <ChoiceButtons locale={locale} />
        </Form>
      </Card>
    </section>
  );
}

/** The same choice, changeable at any time (cookie notice page; account privacy settings). */
export function CookieChoiceForm({ locale, current }: { locale: Locale; current: CookieChoice | null }) {
  const t = getT(locale);
  const status = current === "granted" ? "consent.cookies.statusGranted" : current === "denied" ? "consent.cookies.statusDenied" : "consent.cookies.statusNone";
  return (
    <Form action={setCookieChoiceAction} locale={locale} label={t("consent.cookies.label")} testId="cookie-choice-form">
      <p className="mb-3 text-sm text-text-muted" data-testid="cookie-choice-status">
        {t(status)}
      </p>
      <ChoiceButtons locale={locale} current={current} />
    </Form>
  );
}
