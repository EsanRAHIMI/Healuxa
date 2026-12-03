import { unwrap } from "@healuxa/api-client";

import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CommissionPanel } from "@/components/portal/CommissionPanel";
import { Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { platformCommissionBps } from "@/lib/commission";
import { getT, resolveLocale } from "@/lib/i18n";
import { getFacilityAs } from "@/lib/portal";

/** The business's commission agreements with each affiliated doctor. */
export default async function FacilityCommissions({ params }: { params: Promise<{ locale: string; facilityId: string }> }) {
  const locale = await resolveLocale(params);
  const { facilityId } = await params;
  const t = getT(locale);
  const api = await userApi();
  const [res, defaultBps, facility] = await Promise.all([
    settle(() => unwrap(api.provider.GET("/commissions", { params: { query: { facility_id: facilityId } } }))),
    platformCommissionBps(),
    getFacilityAs(facilityId),
  ]);
  // Healuxa's rate for this business (set only by the super admin), else the platform default.
  const bps = facility?.platform_fee_bps ?? defaultBps;
  return (
    <Section title={t("commission.title")} description={t("commission.leadBusiness", { pct: `${bps / 100}%` })} id="commissions">
      {res.ok ? <CommissionPanel agreements={res.value.data} locale={locale} platformBps={bps} /> : <ServiceError error={res.error} locale={locale} />}
    </Section>
  );
}
