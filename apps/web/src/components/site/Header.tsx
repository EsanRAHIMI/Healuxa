import { LAUNCH_LOCALES, LOCALE_INFO, type Locale } from "@healuxa/i18n";
import Link from "next/link";

import { logoutAction } from "@/actions/session";
import { SubmitButton } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { buttonClass } from "@/components/ui/primitives";
import { getSession, hasPermission } from "@/lib/auth/session";
import { getT } from "@/lib/i18n";

import { LanguageSwitcher } from "./LanguageSwitcher";
import { BrandMark } from "./BrandMark";
import { BottomNav, MainNav, type NavItem } from "./NavLinks";

export function Wordmark({ locale }: { locale: Locale }) {
  const t = getT(locale);
  return (
    <Link href={`/${locale}`} className="group inline-flex items-center gap-2.5 text-text no-underline hover:no-underline" aria-label={t("nav.homeLabel")}>
      <span className="relative flex size-9 items-center justify-center rounded-full bg-[image:var(--hx-gradient-aura)] ring-1 ring-border transition-shadow duration-[var(--hx-duration-base)] group-hover:shadow-md">
        <BrandMark className="size-6 text-text" />
      </span>
      <span className="font-serif text-2xl leading-none font-medium tracking-tight">{t("common.appName")}</span>
    </Link>
  );
}

export async function Header({ locale }: { locale: Locale }) {
  const t = getT(locale);
  const session = await getSession();
  const isStaff =
    hasPermission(session, "providers:verify") ||
    hasPermission(session, "facilities:verify");
  const account = `/${locale}/account`;
  const discover: NavItem[] = [
    {
      href: `/${locale}/services`,
      label: t("nav.services"),
      also: [`/${locale}/book`],
    },
    { href: `/${locale}/providers`, label: t("nav.providers") },
    { href: `/${locale}/facilities`, label: t("nav.facilities") },
  ];
  // Signed in: the customer's own places first, then discovery. Signed out: discovery and how it works.
  const nav: NavItem[] = session
    ? [
        { href: account, label: t("nav.home"), exact: true },
        { href: `/${locale}/journey`, label: t("nav.journey") },
        { href: `/${locale}/assistant`, label: t("nav.assistant") },
        { href: `${account}/bookings`, label: t("nav.bookings") },
        { href: `${account}/concierge`, label: t("nav.concierge") },
        ...discover,
      ]
    : [
        { href: `/${locale}/journey`, label: t("nav.journey") },
        ...discover,
        { href: `/${locale}/how-it-works`, label: t("nav.howItWorks") },
        { href: `/${locale}/medical-travel`, label: t("nav.medicalTravel") },
      ];
  return (
    <>
      <header className="hx-glass sticky top-0 z-30 border-b">
        <div className="hx-container flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
          <Wordmark locale={locale} />
          <div className="flex flex-wrap items-center gap-2">
            <LanguageSwitcher
              current={locale}
              label={t("a11y.languageSwitcher")}
              options={LAUNCH_LOCALES.map((l) => ({
                code: l,
                nativeName: LOCALE_INFO[l].nativeName,
                dir: LOCALE_INFO[l].dir,
              }))}
            />
            {session ? (
              <div className="flex items-center gap-2">
                <Link
                  href={`/${locale}/account`}
                  className={buttonClass("ghost", "sm")}
                  data-testid="nav-account"
                >
                  {t("nav.account")}
                </Link>
                {isStaff ? (
                  <Link
                    href={`/${locale}/admin`}
                    className={buttonClass("ghost", "sm")}
                  >
                    {t("nav.admin")}
                  </Link>
                ) : null}
                <Form
                  action={logoutAction}
                  locale={locale}
                  showSuccess={false}
                  className="contents"
                  label={t("auth.signOut")}
                >
                  <SubmitButton
                    variant="secondary"
                    pendingLabel={t("auth.signingOut")}
                    className="min-h-9 px-3 text-sm"
                    testId="sign-out"
                  >
                    {t("auth.signOut")}
                  </SubmitButton>
                </Form>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href={`/${locale}/login`}
                  className={buttonClass("ghost", "sm")}
                  data-testid="nav-sign-in"
                >
                  {t("auth.signIn")}
                </Link>
                <Link
                  href={`/${locale}/register`}
                  className={buttonClass("primary", "sm")}
                >
                  {t("auth.signUp")}
                </Link>
              </div>
            )}
          </div>
        </div>
        <div
          className={
            session
              ? "hidden border-t border-[var(--hx-color-glass-border)] md:block"
              : "border-t border-[var(--hx-color-glass-border)]"
          }
        >
          <MainNav items={nav} label={t("a11y.mainNav")} />
        </div>
      </header>
      {session ? (
        <BottomNav
          label={t("nav.mobileNav")}
          items={[
            { href: account, label: t("nav.home"), exact: true, icon: "home" },
            {
              href: `/${locale}/journey`,
              label: t("nav.journey"),
              icon: "journey",
            },
            {
              href: `/${locale}/services`,
              label: t("nav.findCare"),
              also: [
                `/${locale}/providers`,
                `/${locale}/facilities`,
                `/${locale}/book`,
              ],
              icon: "search",
            },
            {
              href: `${account}/bookings`,
              label: t("nav.bookings"),
              icon: "calendar",
            },
            {
              href: `${account}/concierge`,
              label: t("nav.concierge"),
              icon: "chat",
            },
          ]}
        />
      ) : null}
    </>
  );
}
