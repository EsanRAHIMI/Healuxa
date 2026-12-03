import type { Branch, Facility, Provider, ServiceOffering } from "@healuxa/api-client";
import { formatList, languageName, type Locale } from "@healuxa/i18n";
import Link from "next/link";

import { Badge, Card, buttonClass } from "@/components/ui/primitives";
import { getT } from "@/lib/i18n";

import { CheckIcon } from "./badges";
import { FeeBreakdown } from "./FeeBreakdown";

export function specialtyLabel(s: string): string {
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

export function ProviderCard({ provider, locale }: { provider: Provider; locale: Locale }) {
  const t = getT(locale);
  const authorities = [...new Set((provider.verified_credentials ?? []).map((c) => c.issuing_authority).filter((a): a is string => !!a))];
  return (
    <Card as="li" className="flex min-w-0 flex-col gap-3 transition-shadow duration-[var(--hx-duration-base)] hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden="true" className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-full bg-[image:var(--hx-gradient-aura)] font-serif text-lg text-text ring-1 ring-border">
            {provider.display_name.trim().charAt(0)}
          </span>
          <div className="min-w-0 break-words">
          <h3 className="text-xl">
            <Link href={`/${locale}/providers/${provider.id}`} className="text-text no-underline hover:underline" data-testid="provider-link">
              {provider.display_name}
            </Link>
          </h3>
          {provider.title ? <p className="text-text-muted">{provider.title}</p> : null}
          </div>
        </div>
        <Badge tone="neutral">{t(`enums.providerType.${provider.type}`)}</Badge>
      </div>
      {provider.specialties.length ? (
        <p className="text-sm">
          <span className="text-text-muted">{t("providers.specialties")}: </span>
          {formatList(provider.specialties.map(specialtyLabel), locale)}
        </p>
      ) : null}
      <p className="text-sm">
        <span className="text-text-muted">{t("providers.languages")}: </span>
        {formatList(provider.languages.map((l) => languageName(l, locale)), locale)}
      </p>
      {authorities.length ? (
        <p className="mt-auto flex items-center gap-1.5 text-sm text-success">
          <CheckIcon />
          {t("providers.verifiedBy", { authorities: formatList(authorities, locale) })}
        </p>
      ) : null}
    </Card>
  );
}

export function FacilityCard({ facility, locale, cities }: { facility: Facility; locale: Locale; cities?: readonly string[] }) {
  const t = getT(locale);
  return (
    <Card as="li" className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-xl">
          <Link href={`/${locale}/facilities/${facility.id}`} className="text-text no-underline hover:underline" data-testid="facility-link">
            {facility.name}
          </Link>
        </h3>
        <Badge tone="neutral">{t(`enums.facilityType.${facility.type}`)}</Badge>
      </div>
      {cities?.length ? <p className="text-sm text-text-muted">{formatList([...cities], locale)}</p> : null}
      <p className="mt-auto flex items-center gap-1.5 text-sm text-success">
        <CheckIcon />
        {t("facilities.licenceVerified")}
      </p>
    </Card>
  );
}

export function OfferingCard({
  offering,
  locale,
  provider,
  facility,
  branch,
  bookQuery,
}: {
  offering: ServiceOffering;
  locale: Locale;
  provider?: Provider;
  facility?: Facility;
  branch?: Branch;
  /** Extra query string for the booking link, e.g. `milestone=<id>` when booking a journey step. */
  bookQuery?: string;
}) {
  const t = getT(locale);
  return (
    <Card as="li" className="flex flex-col gap-3" data-testid="offering">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-accent">{specialtyLabel(offering.category)}</p>
          <h3 className="text-xl" data-testid="offering-name">
            {offering.name}
          </h3>
        </div>
        <Badge tone="neutral">{t(`enums.offeringMode.${offering.mode ?? "in_person"}`)}</Badge>
      </div>
      <p className="text-sm text-text-muted">
        {t("services.duration", { minutes: offering.duration_minutes })}
        {provider ? (
          <>
            {" · "}
            <Link href={`/${locale}/providers/${provider.id}`}>{provider.display_name}</Link>
          </>
        ) : null}
        {facility ? (
          <>
            {" · "}
            <Link href={`/${locale}/facilities/${facility.id}`}>{facility.name}</Link>
            {branch ? `, ${branch.name} (${branch.city})` : null}
          </>
        ) : null}
      </p>
      {offering.sample_collection || offering.turnaround_hours || offering.preparation?.[locale] ? (
        <ul className="space-y-1 text-sm" data-testid="lab-details">
          {offering.sample_collection ? <li>🧪 {t(`lab.sample_${offering.sample_collection}`)}</li> : null}
          {offering.turnaround_hours ? (
            <li>⏱ {offering.turnaround_hours >= 48 && offering.turnaround_hours % 24 === 0 ? t("lab.resultInDays", { days: String(offering.turnaround_hours / 24) }) : t("lab.resultInHours", { hours: String(offering.turnaround_hours) })}</li>
          ) : null}
          {offering.preparation?.[locale] ? (
            <li className="text-text-muted" dir="auto">
              {t("lab.preparation")}: {offering.preparation[locale]}
            </li>
          ) : null}
        </ul>
      ) : null}
      <div className="mt-auto rounded-md bg-surface-raised p-3 ring-1 ring-inset ring-border">
        <FeeBreakdown offering={offering} locale={locale} />
      </div>
      {offering.status === "active" ? (
        <Link href={`/${locale}/book/${offering.id}${bookQuery ? `?${bookQuery}` : ""}`} className={buttonClass("primary", "sm", "self-start")} data-testid="book-offering">
          {t("booking.book")}
        </Link>
      ) : null}
    </Card>
  );
}
