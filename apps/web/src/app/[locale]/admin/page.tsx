import { unwrap } from "@healuxa/api-client";
import { formatDateTime, formatMoney, formatNumber } from "@healuxa/i18n";
import Link from "next/link";

import { DailyBars, RoleBadges, ShareList, StatTile, UserStatusBadge } from "@/components/admin/AdminWidgets";
import { StatusBadge } from "@/components/domain/badges";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { Card, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";

/**
 * Admin home. Super admins (users:read) get the control dashboard: accounts, sign-ups, revenue,
 * recent accounts and transactions. Every staff member sees the work queues they can act on.
 */
export default async function AdminHome({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  const t = getT(locale);
  const api = await userApi();
  const can = (p: string) => hasPermission(session, p);
  const base = `/${locale}/admin`;
  const isSuper = can("users:read");
  const seesMoney = can("payments:manage") || can("finance:reconcile");

  const count = async (p: Promise<{ data: unknown[]; page: { has_more: boolean } }>) =>
    p.then((r) => `${r.data.length}${r.page.has_more ? "+" : ""}`).catch(() => "—");
  const tiles: { href: string; label: string; value: Promise<string> }[] = [];
  if (can("providers:verify")) {
    tiles.push({ href: `${base}/credentials`, label: t("admin.credentialsWaiting"), value: count(unwrap(api.provider.GET("/admin/credentials", { params: { query: { status: "submitted", limit: 100 } } }))) });
    tiles.push({ href: `${base}/providers?verification_status=verified&status=pending`, label: t("admin.awaitingActivation"), value: count(unwrap(api.provider.GET("/admin/providers", { params: { query: { status: "pending", verification_status: "verified", limit: 100 } } }))) });
  }
  if (can("facilities:verify")) {
    tiles.push({ href: `${base}/facilities`, label: t("admin.facilitiesWaiting"), value: count(unwrap(api.provider.GET("/admin/facilities", { params: { query: { verification_status: "under_review", limit: 100 } } }))) });
  }
  if (can("concierge:coordinate")) {
    tiles.push({ href: `${base}/concierge?assignee=unassigned`, label: t("admin.unassignedCases"), value: count(unwrap(api.concierge.GET("/concierge/queue", { params: { query: { assignee: "unassigned", limit: 100 } } }))) });
    tiles.push({ href: `${base}/concierge?breached=1`, label: t("admin.slaBreached"), value: count(unwrap(api.concierge.GET("/concierge/queue", { params: { query: { breached: true, limit: 100 } } }))) });
  }

  const [values, stats, recentUsers, money, recentPayments, activeProviders] = await Promise.all([
    Promise.all(tiles.map((x) => x.value)),
    isSuper ? settle(() => unwrap(api.identity.GET("/iam/stats"))) : null,
    isSuper ? settle(() => unwrap(api.identity.GET("/iam/users", { params: { query: { limit: 8 } } }))) : null,
    seesMoney ? settle(() => unwrap(api.payment.GET("/payments/summary", { params: { query: { days: 30 } } }))) : null,
    seesMoney ? settle(() => unwrap(api.payment.GET("/payments", { params: { query: { limit: 8 } } }))) : null,
    can("providers:verify") ? count(unwrap(api.provider.GET("/admin/providers", { params: { query: { status: "active", limit: 100 } } }))) : null,
  ]);
  const n = (v: number) => formatNumber(v, locale);
  const typeLabel = (k: string) => t(`people.type_${k}`);

  return (
    <>
      <PageHeader title={isSuper ? t("adminDash.title") : t("admin.overview")} lead={isSuper ? t("adminDash.lead") : t("admin.lead")} />

      {stats ? (
        !stats.ok ? (
          <ServiceError error={stats.error} locale={locale} />
        ) : (
          <section aria-labelledby="dash-accounts" className="mb-10" data-testid="admin-dashboard">
            <h2 id="dash-accounts" className="sr-only">
              {t("adminDash.accounts")}
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile label={t("adminDash.usersTotal")} value={n(stats.value.users_total)} sub={t("adminDash.activeSuspended", { active: n(stats.value.users_active), suspended: n(stats.value.users_suspended) })} href={`${base}/users`} />
              <StatTile label={t("adminDash.newSignups")} value={n(stats.value.new_7d)} sub={t("adminDash.todayMonth", { today: n(stats.value.new_today), month: n(stats.value.new_30d) })} />
              <StatTile label={t("adminDash.activeUsers")} value={n(stats.value.active_users_30d)} sub={t("adminDash.publicProfiles", { count: n(stats.value.public_profiles) })} />
              {activeProviders !== null ? (
                <StatTile label={t("adminDash.activeProviders")} value={activeProviders} href={`${base}/providers?status=active`} />
              ) : (
                <StatTile label={t("adminDash.failedLogins")} value={n(stats.value.failed_logins_24h)} tone={stats.value.failed_logins_24h > 50 ? "warning" : undefined} />
              )}
            </ul>
          </section>
        )
      ) : null}

      {money?.ok ? (
        <section aria-labelledby="dash-money" className="mb-10">
          <h2 id="dash-money" className="mb-4 text-2xl">
            {t("adminDash.revenue30")}
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {money.value.totals.length === 0 ? (
              <StatTile label={t("adminDash.captured")} value="—" sub={t("adminDash.noPayments")} />
            ) : (
              money.value.totals.map((tot) => (
                <StatTile
                  key={tot.currency}
                  label={`${t("adminDash.net")} · ${tot.currency}`}
                  value={formatMoney(tot.net_minor, tot.currency, locale, { trimWholeUnits: true })}
                  sub={t("adminDash.capturedRefunded", {
                    captured: formatMoney(tot.captured_minor, tot.currency, locale, { trimWholeUnits: true }),
                    refunded: formatMoney(tot.refunded_minor, tot.currency, locale, { trimWholeUnits: true }),
                    count: n(tot.payments),
                  })}
                  href={`${base}/transactions`}
                />
              ))
            )}
            <StatTile
              label={t("adminDash.failedPayments")}
              value={n(money.value.by_status.failed ?? 0)}
              sub={t("adminDash.pendingPayments", { count: n((money.value.by_status.pending ?? 0) + (money.value.by_status.processing ?? 0)) })}
              tone={(money.value.by_status.failed ?? 0) > 0 ? "warning" : undefined}
              href={`${base}/transactions?status=failed`}
            />
          </ul>
        </section>
      ) : money && !money.ok ? (
        <ServiceError error={money.error} locale={locale} />
      ) : null}

      {stats?.ok ? (
        <section className="mb-10 grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DailyBars
              title={t("adminDash.signups30")}
              days={stats.value.signups_daily.map((d) => ({ date: d.date, value: d.count }))}
              locale={locale}
              valueLabel={(v) => t("adminDash.signupsCount", { count: n(v) })}
            />
          </div>
          <ShareList
            title={t("adminDash.byType")}
            items={Object.entries(stats.value.by_account_type).map(([k, v]) => ({ label: typeLabel(k), value: v }))}
            locale={locale}
          />
        </section>
      ) : null}

      {money?.ok && money.value.daily_captured.length ? (
        <section className="mb-10">
          {Object.entries(
            money.value.daily_captured.reduce<Record<string, Record<string, number>>>((acc, d) => {
              (acc[d.currency] ??= {})[d.date] = d.captured_minor;
              return acc;
            }, {}),
          ).map(([currency, byDate]) => {
            const days = lastDays(30).map((date) => ({ date, value: byDate[date] ?? 0 }));
            return (
              <DailyBars
                key={currency}
                title={`${t("adminDash.dailyRevenue")} · ${currency}`}
                days={days}
                locale={locale}
                valueLabel={(v) => formatMoney(v, currency, locale, { trimWholeUnits: true })}
              />
            );
          })}
        </section>
      ) : null}

      {recentUsers?.ok || recentPayments?.ok ? (
        <section className="mb-10 grid gap-4 lg:grid-cols-2">
          {recentUsers?.ok ? (
            <Card>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="text-lg">{t("adminDash.recentUsers")}</h2>
                <Link href={`${base}/users`} className="text-sm">
                  {t("adminDash.viewAll")}
                </Link>
              </div>
              <ul className="divide-y divide-border" data-testid="admin-recent-users">
                {recentUsers.value.data.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <Link href={`${base}/users/${u.id}`} className="min-w-0">
                      <span className="block truncate font-medium" dir="auto">
                        {u.full_name || u.email || u.username}
                      </span>
                      <span className="block font-mono text-xs text-text-muted" dir="ltr">
                        {u.account_number}
                      </span>
                    </Link>
                    <span className="flex flex-wrap items-center gap-2">
                      <RoleBadges roles={u.roles} labelFor={(r) => t(`adminUsers.role_${r}`)} />
                      <UserStatusBadge status={u.status} label={t(`adminUsers.status_${u.status}`)} />
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          {recentPayments?.ok ? (
            <Card>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="text-lg">{t("adminDash.recentPayments")}</h2>
                <Link href={`${base}/transactions`} className="text-sm">
                  {t("adminDash.viewAll")}
                </Link>
              </div>
              {recentPayments.value.data.length === 0 ? (
                <p className="text-sm text-text-muted">{t("adminDash.noPayments")}</p>
              ) : (
                <ul className="divide-y divide-border" data-testid="admin-recent-payments">
                  {recentPayments.value.data.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <Link href={`${base}/payments?payment_id=${p.id}`} className="min-w-0">
                        <span className="block font-medium hx-ltr-nums">{formatMoney(p.amount.amount_minor, p.amount.currency, locale)}</span>
                        <span className="block text-xs text-text-muted">{p.created_at ? formatDateTime(p.created_at, locale) : ""}</span>
                      </Link>
                      <StatusBadge status={p.status} kind="paymentStatus" locale={locale} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}
        </section>
      ) : null}

      {stats?.ok && stats.value.top_countries.length ? (
        <section className="mb-10 grid gap-4 lg:grid-cols-3">
          <ShareList
            title={t("adminDash.topCountries")}
            items={stats.value.top_countries.map((c) => ({ label: c.country === "XX" ? t("adminDash.unknownCountry") : c.country, value: c.count }))}
            locale={locale}
          />
        </section>
      ) : null}

      {tiles.length ? (
        <section aria-labelledby="dash-queues">
          <h2 id="dash-queues" className="mb-4 text-2xl">
            {t("adminDash.queues")}
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((tile, i) => (
              <Card as="li" key={tile.href}>
                <p className="text-sm text-text-muted">{tile.label}</p>
                <p className="mt-1 text-3xl font-semibold hx-ltr-nums">{values[i]}</p>
                <Link href={tile.href} className="mt-3 inline-block text-sm">
                  {t("admin.openQueue")}
                </Link>
              </Card>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** The last ``count`` calendar days (Dubai), oldest first, as YYYY-MM-DD. */
function lastDays(count: number): string[] {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(end - (count - 1 - i) * 86400000).toISOString().slice(0, 10));
}
