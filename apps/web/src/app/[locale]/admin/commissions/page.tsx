import { unwrap } from "@healuxa/api-client";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ServiceError, settle } from "@/components/domain/ServiceError";
import { FilterBar, FilterInput } from "@/components/ui/filters";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { platformCommissionBps } from "@/lib/commission";
import { getT, resolveLocale } from "@/lib/i18n";
import { qp } from "@/lib/query";

const PAGE = 50;
const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

/** Super admin: Healuxa's commission per business. Businesses can see their rate but never change it. */
export default async function AdminCommissions({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  if (!hasPermission(session, "commission:manage")) notFound();
  const t = getT(locale);
  const sp = await searchParams;
  const q = qp(sp, "q", 100);
  const offset = Math.max(0, Math.min(100_000, Number(qp(sp, "offset", 6)) || 0));
  const api = await userApi();
  const [res, defaultBps] = await Promise.all([
    settle(() => unwrap(api.provider.GET("/admin/platform-fees", { params: { query: { q, limit: PAGE, offset } } }))),
    platformCommissionBps(),
  ]);
  const base = `/${locale}/admin/commissions`;
  const pageHref = (o: number) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), offset: String(o) })}`;
  return (
    <>
      <PageHeader title={t("adminFee.title")} lead={t("adminFee.lead", { pct: pct(defaultBps) })} />
      <FilterBar action={base} label={t("common.filter")} submitLabel={t("common.apply")} clearHref={base} clearLabel={t("common.clearFilters")}>
        <FilterInput name="q" label={t("adminFee.search")} defaultValue={q} />
      </FilterBar>
      <div className="mt-6">
        {!res.ok ? (
          <ServiceError error={res.error} locale={locale} />
        ) : res.value.data.length === 0 ? (
          <EmptyState title={t("adminFee.none")} />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[640px] text-sm" data-testid="admin-fees">
              <thead className="bg-surface-muted text-text-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t("adminFee.colBusiness")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("fp.type")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("common.status")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminFee.colRate")}</th>
                </tr>
              </thead>
              <tbody>
                {res.value.data.map((f) => (
                  <tr key={f.facility_id} className="border-t border-border">
                    <td className="px-4 py-3">
                      <Link href={`${base}/${f.facility_id}`} className="font-medium">
                        {f.facility_name}
                      </Link>
                      {f.is_test ? (
                        <Badge tone="warning" className="ms-2">
                          {t("biz.testBadge")}
                        </Badge>
                      ) : null}
                      {f.city ? <span className="block text-text-muted">{f.city}</span> : null}
                    </td>
                    <td className="px-4 py-3">{t(`enums.facilityType.${f.type}`)}</td>
                    <td className="px-4 py-3">{t(`enums.verificationStatus.${f.verification_status}`)}</td>
                    <td className="px-4 py-3">
                      {f.platform_fee_bps == null ? (
                        <span className="text-text-muted">{t("adminFee.default", { pct: pct(defaultBps) })}</span>
                      ) : (
                        <Badge tone="primary">
                          <span className="hx-ltr-nums">{pct(f.platform_fee_bps)}</span>
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {res.ok && (offset > 0 || res.value.has_more) ? (
        <nav className="mt-4 flex gap-3" aria-label={t("a11y.pagination")}>
          {offset > 0 ? <ButtonLink variant="secondary" size="sm" href={pageHref(Math.max(0, offset - PAGE))}>{t("common.previous")}</ButtonLink> : null}
          {res.value.has_more ? <ButtonLink variant="secondary" size="sm" href={pageHref(offset + PAGE)}>{t("common.next")}</ButtonLink> : null}
        </nav>
      ) : null}
    </>
  );
}
