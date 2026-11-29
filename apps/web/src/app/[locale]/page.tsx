import type { Metadata } from "next";
import Link from "next/link";

import { ProviderCard } from "@/components/domain/cards";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { BrandMark } from "@/components/site/BrandMark";
import { stripOrdinal } from "@/components/site/ContentPage";
import { Alert, ButtonLink, Card } from "@/components/ui/primitives";
import { searchProviders } from "@/lib/catalog";
import { getT, resolveLocale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  return pageMetadata(locale, "/", { title: t("meta.homeTitle"), description: t("meta.homeDescription") });
}

const STEPS = ["request", "match", "coordinate", "after"] as const;

export default async function HomePage({ params, searchParams }: Props) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const sp = await searchParams;
  const featured = await settle(() => searchProviders({ limit: 3 }));
  const pillars = ["verified", "transparent", "concierge"] as const;
  const [taglineA, ...taglineRest] = t("home.tagline").split(/(?<=[.。．])\s+/);
  return (
    <>
      {/* Hero: the brand line in display type beside the "aura", a skin-tone disc echoing the ring of the mark. */}
      <section className="hx-glow relative overflow-hidden">
        <div className="hx-container grid items-center gap-12 pt-10 pb-16 md:grid-cols-[1.15fr_1fr] md:pt-16 md:pb-24">
          <div className="hx-rise relative z-10">
            {sp.accountDeleted ? <Alert tone="success" role="status" className="mb-6" title={t("account.deleted")} /> : null}
            {sp.signedOut ? <Alert tone="success" role="status" className="mb-6" title={t("auth.signedOut")} /> : null}
            <p className="hx-kicker mb-6">{t("home.eyebrow")}</p>
            <h1 className="hx-display text-5xl sm:text-6xl lg:text-7xl">
              <span className="block">{taglineA}</span>
              {taglineRest.length ? <span className="block text-text-muted">{taglineRest.join(" ")}</span> : null}
            </h1>
            <p className="mt-8 max-w-xl text-xl leading-snug font-medium">{t("home.title")}</p>
            <p className="mt-3 max-w-xl text-lg text-text-muted">{t("home.lead")}</p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <ButtonLink href={`/${locale}/journey`} size="lg" data-testid="home-journey">
                {t("home.ctaJourney")}
              </ButtonLink>
              <ButtonLink href={`/${locale}/assistant`} variant="ai" size="lg">
                <SparkIcon />
                {t("home.ctaAssistant")}
              </ButtonLink>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-md md:max-w-none">
            <div aria-hidden="true" className="hx-breathe relative mx-auto aspect-square w-[min(100%,30rem)] rounded-full bg-[image:var(--hx-gradient-aura)] shadow-lg">
              <span className="absolute inset-[9%] rounded-full border border-[color-mix(in_oklab,var(--hx-color-text)_14%,transparent)]" />
              <span className="absolute inset-[24%] rounded-full border border-[color-mix(in_oklab,var(--hx-color-text)_10%,transparent)]" />
              <BrandMark className="absolute inset-[34%] text-text opacity-90" />
            </div>
            <Card tone="raised" className="hx-glass relative z-10 -mt-24 ms-auto max-w-sm border md:-mt-32 md:me-0">
              <h2 className="font-sans text-base font-semibold">{t("home.trustTitle")}</h2>
              <ul className="mt-3 space-y-2.5 text-sm text-text-muted">
                {[t("home.trust1"), t("home.trust2"), t("home.trust3")].map((line) => (
                  <li key={line} className="flex gap-2.5">
                    <CheckDot />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      </section>

      {/* Pillars: three reasons, set as a quiet ruled row rather than a card grid. */}
      <section aria-labelledby="pillars" className="hx-container py-16 md:py-20">
        <h2 id="pillars" className="max-w-2xl text-3xl md:text-4xl">
          {t("home.pillarsTitle")}
        </h2>
        <ul className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-3">
          {pillars.map((p) => (
            <li key={p} className="border-t border-text/80 pt-5">
              <h3 className="text-2xl">{t(`home.pillar.${p}.title`)}</h3>
              <p className="mt-3 text-text-muted">{t(`home.pillar.${p}.body`)}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* How it works: a real sequence, so it is numbered. Skin-tone band. */}
      <section aria-labelledby="how" className="hx-skin">
        <div className="hx-container py-16 md:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="how" className="max-w-xl text-3xl md:text-4xl">
              {t("home.howTitle")}
            </h2>
            <ButtonLink href={`/${locale}/how-it-works`} variant="tertiary">
              {t("home.ctaHow")}
            </ButtonLink>
          </div>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((id, i) => (
              <li key={id} className="hx-glass rounded-lg border p-6">
                <span className="hx-ltr-nums font-serif text-4xl text-text-muted" aria-hidden="true">
                  {(i + 1).toLocaleString(locale)}
                </span>
                <h3 className="mt-4 font-sans text-lg font-semibold">{stripOrdinal(t(`how.sections.${id}.title`))}</h3>
                <p className="mt-2 line-clamp-4 text-sm text-text-muted">{t(`how.sections.${id}.body`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="featured" className="hx-container py-16 md:py-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="featured" className="text-3xl md:text-4xl">
            {t("home.featuredTitle")}
          </h2>
          <Link href={`/${locale}/providers`} className="font-medium">
            {t("home.featuredAll")}
          </Link>
        </div>
        <div className="mt-8">
          {!featured.ok ? (
            <ServiceError error={featured.error} locale={locale} />
          ) : featured.value.data.length === 0 ? (
            <p className="text-text-muted">{t("home.featuredEmpty")}</p>
          ) : (
            <ul className="grid gap-5 md:grid-cols-3">
              {featured.value.data.map((p) => (
                <ProviderCard key={p.id} provider={p} locale={locale} />
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Closing call to action: the one place the special (Neon Lime) action appears on the landing page. */}
      <section aria-labelledby="closing" className="hx-container">
        <div className="hx-botanical hx-scope relative overflow-hidden rounded-xl px-6 py-12 md:px-14 md:py-16">
          <span aria-hidden="true" className="pointer-events-none absolute -end-28 -top-28 size-96 rounded-full border border-[color-mix(in_oklab,var(--hx-brand-soft-nude)_22%,transparent)]" />
          <span aria-hidden="true" className="pointer-events-none absolute -end-10 -top-10 size-60 rounded-full border border-[color-mix(in_oklab,var(--hx-brand-soft-nude)_16%,transparent)]" />
          <div className="relative max-w-2xl">
            <h2 id="closing" className="text-3xl md:text-5xl">
              {t("home.closingTitle")}
            </h2>
            <p className="mt-4 text-lg text-text-muted">{t("home.closingBody")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href={`/${locale}/journey`} variant="special" size="lg">
                {t("home.ctaJourney")}
              </ButtonLink>
              <ButtonLink href={`/${locale}/how-it-works`} variant="tertiary" size="lg">
                {t("home.ctaHow")}
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="partners" className="hx-container pt-16">
        <Card tone="nude" className="grid gap-6 md:grid-cols-[2fr_1fr] md:items-center md:p-10">
          <div>
            <h2 id="partners" className="text-2xl md:text-3xl">
              {t("home.partnersTitle")}
            </h2>
            <p className="mt-2 max-w-2xl text-text-muted">{t("home.partnersBody")}</p>
          </div>
          <div className="flex flex-wrap gap-3 md:justify-end">
            <ButtonLink href={`/${locale}/provider`} variant="primary">
              {t("nav.forProviders")}
            </ButtonLink>
            <ButtonLink href={`/${locale}/facility`} variant="tertiary">
              {t("nav.forFacilities")}
            </ButtonLink>
          </div>
        </Card>
      </section>
    </>
  );
}

function SparkIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-4.5" fill="currentColor" aria-hidden="true">
      <path d="M10 1.5c.4 3.9 2.6 6.1 6.5 6.5-3.9.4-6.1 2.6-6.5 6.5-.4-3.9-2.6-6.1-6.5-6.5 3.9-.4 6.1-2.6 6.5-6.5Zm5.5 10.5c.2 1.6 1 2.4 2.5 2.5-1.5.2-2.3 1-2.5 2.5-.2-1.5-1-2.3-2.5-2.5 1.5-.1 2.3-.9 2.5-2.5Z" />
    </svg>
  );
}

function CheckDot() {
  return (
    <span aria-hidden="true" className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-on-accent-soft">
      <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3.5 8.5 3 3 6-7" />
      </svg>
    </span>
  );
}
