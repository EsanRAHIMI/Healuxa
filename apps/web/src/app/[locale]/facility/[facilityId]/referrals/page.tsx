import { notFound } from "next/navigation";

import { LiveRefresh } from "@/components/live/LiveRefresh";
import { ReferralsPage } from "@/components/portal/Referrals";
import { Alert, PageHeader } from "@/components/ui/primitives";
import { getT, resolveLocale } from "@/lib/i18n";
import { getFacilityAs } from "@/lib/portal";

export default async function FacilityReferralsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; facilityId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const locale = await resolveLocale(params);
  const { facilityId } = await params;
  const t = getT(locale);
  const facility = await getFacilityAs(facilityId);
  if (!facility) notFound();
  const created = (await searchParams).created === "1";
  const path = `/${locale}/facility/${facility.id}/referrals`;
  return (
    <>
      <PageHeader title={t("referrals.portal.pageTitle")} lead={t("referrals.portal.pageLead")} actions={<LiveRefresh label={t("live.on")} />} />
      {created ? (
        <Alert tone="success" role="status" className="mb-6">
          {t("referrals.portal.createdMsg")}
        </Alert>
      ) : null}
      <ReferralsPage scope={{ facility_id: facility.id }} locale={locale} path={path} />
    </>
  );
}
