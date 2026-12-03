import { unwrap } from "@healuxa/api-client";
import { formatDateTime, formatMoney, formatNumber } from "@healuxa/i18n";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatTile } from "@/components/admin/AdminWidgets";
import { StatusBadge } from "@/components/domain/badges";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CursorPager, FilterBar, FilterInput, FilterSelect } from "@/components/ui/filters";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import { oneOf, qp } from "@/lib/query";

const STATUSES = ["pending", "processing", "authorized", "succeeded", "failed", "canceled", "partially_refunded", "refunded"] as const;
const PERIODS = ["7", "30", "90", "365"] as const;
const OTHER_PERIODS = PERIODS.filter((d) => d !== "30");

/** Every payment on the platform, newest first, with period totals per currency. */
export default async function AdminTransactions({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  if (!hasPermission(session, "payments:manage") && !hasPermission(session, "finance:reconcile")) notFound();
  const t = getT(locale);
  const sp = await searchParams;
  const filters = { status: oneOf(qp(sp, "status"), STATUSES), user_id: qp(sp, "user_id", 36), days: oneOf(qp(sp, "days"), PERIODS) };
  const cursor = qp(sp, "cursor", 40);
  const api = await userApi();
  const [list, summary] = await Promise.all([
    settle(() => unwrap(api.payment.GET("/payments", { params: { query: { status: filters.status, user_id: filters.user_id, limit: 25, cursor } } }))),
    settle(() => unwrap(api.payment.GET("/payments/summary", { params: { query: { days: Number(filters.days ?? "30") } } }))),
  ]);
  const base = `/${locale}/admin/transactions`;
  const n = (v: number) => formatNumber(v, locale);
  return (
    <>
      <PageHeader title={t("adminTx.title")} lead={t("adminTx.lead")} />
      {summary.ok ? (
        <ul className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {summary.value.totals.map((tot) => (
            <StatTile
              key={tot.currency}
              label={`${t("adminDash.net")} · ${tot.currency} · ${t("adminTx.lastDays", { days: String(summary.value.days) })}`}
              value={formatMoney(tot.net_minor, tot.currency, locale, { trimWholeUnits: true })}
              sub={t("adminDash.capturedRefunded", {
                captured: formatMoney(tot.captured_minor, tot.currency, locale, { trimWholeUnits: true }),
                refunded: formatMoney(tot.refunded_minor, tot.currency, locale, { trimWholeUnits: true }),
                count: n(tot.payments),
              })}
            />
          ))}
          {(["succeeded", "failed", "refunded"] as const).map((s) => (
            <StatTile key={s} label={t(`enums.paymentStatus.${s}`)} value={n(summary.value.by_status[s] ?? 0)} href={`${base}?status=${s}`} />
          ))}
        </ul>
      ) : (
        <ServiceError error={summary.error} locale={locale} />
      )}
      <FilterBar action={base} label={t("common.filter")} submitLabel={t("common.apply")} clearHref={base} clearLabel={t("common.clearFilters")}>
        <FilterSelect name="status" label={t("common.status")} defaultValue={filters.status} anyLabel={t("admin.any")} options={STATUSES.map((s) => ({ value: s, label: t(`enums.paymentStatus.${s}`) }))} />
        <FilterSelect name="days" label={t("adminTx.period")} defaultValue={filters.days} anyLabel={t("adminTx.lastDays", { days: "30" })} options={OTHER_PERIODS.map((d) => ({ value: d, label: t("adminTx.lastDays", { days: d }) }))} />
        <FilterInput name="user_id" label={t("adminTx.userId")} defaultValue={filters.user_id} />
      </FilterBar>
      <div className="mt-6">
        {!list.ok ? (
          <ServiceError error={list.error} locale={locale} />
        ) : list.value.data.length === 0 ? (
          <EmptyState title={t("adminDash.noPayments")} />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[720px] text-sm" data-testid="admin-transactions">
              <thead className="bg-surface-muted text-text-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t("adminTx.amount")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("common.status")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminTx.what")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminTx.customer")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminTx.date")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.value.data.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-muted/50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/admin/payments?payment_id=${p.id}`} className="font-medium hx-ltr-nums">
                        {formatMoney(p.amount.amount_minor, p.amount.currency, locale)}
                      </Link>
                      {(p.amount_refunded_minor ?? 0) > 0 ? (
                        <div className="text-xs text-text-muted hx-ltr-nums">
                          {t("adminTx.refunded")}: {formatMoney(p.amount_refunded_minor ?? 0, p.amount.currency, locale)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={p.status} kind="paymentStatus" locale={locale} />
                    </td>
                    <td className="px-4 py-3 text-text-muted">{t(`adminTx.subject_${p.subject_type}`)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/admin/users/${p.user_id}`} className="font-mono text-xs" dir="ltr">
                        {p.user_id.slice(-8)}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-text-muted">{p.created_at ? formatDateTime(p.created_at, locale) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {list.ok ? <CursorPager basePath={base} params={filters} nextCursor={list.value.page.next_cursor} isFirst={!cursor} nextLabel={t("common.next")} firstLabel={t("common.firstPage")} navLabel={t("a11y.pagination")} /> : null}
    </>
  );
}
