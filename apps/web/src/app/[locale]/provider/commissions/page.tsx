import { unwrap } from "@healuxa/api-client";
import { notFound } from "next/navigation";

import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CommissionPanel } from "@/components/portal/CommissionPanel";
import { PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { platformCommissionBps } from "@/lib/commission";
import { getT, resolveLocale } from "@/lib/i18n";
import { getMyProvider } from "@/lib/portal";

/** The doctor's commission agreements with each business they work at. */
export default async function ProviderCommissions({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const mine = await getMyProvider().catch(() => null);
  if (!mine) notFound();
  const api = await userApi();
  const [res, bps] = await Promise.all([
    settle(() => unwrap(api.provider.GET("/commissions", { params: { query: { provider_id: mine.provider.id } } }))),
    platformCommissionBps(),
  ]);
  return (
    <>
      <PageHeader title={t("commission.title")} lead={t("commission.leadDoctor", { pct: `${bps / 100}%` })} />
      {res.ok ? <CommissionPanel agreements={res.value.data} locale={locale} platformBps={bps} /> : <ServiceError error={res.error} locale={locale} />}
    </>
  );
}
