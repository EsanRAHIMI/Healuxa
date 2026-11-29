import { notFound } from "next/navigation";

import { LiveRefresh } from "@/components/live/LiveRefresh";
import { ReferralsPage } from "@/components/portal/Referrals";
import { Alert, PageHeader } from "@/components/ui/primitives";
import { getT, resolveLocale } from "@/lib/i18n";
import { getMyProvider } from "@/lib/portal";

export default async function ProviderReferralsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const mine = await getMyProvider();
  if (!mine) notFound();
  const created = (await searchParams).created === "1";
  return (
    <>
      <PageHeader title={t("referrals.portal.pageTitle")} lead={t("referrals.portal.pageLead")} actions={<LiveRefresh label={t("live.on")} />} />
      {created ? (
        <Alert tone="success" role="status" className="mb-6">
          {t("referrals.portal.createdMsg")}
        </Alert>
      ) : null}
      <ReferralsPage scope={{ provider_id: mine.provider.id }} locale={locale} path={`/${locale}/provider/referrals`} />
    </>
  );
}
