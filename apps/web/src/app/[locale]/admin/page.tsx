import { unwrap } from "@healuxa/api-client";
import { formatDateTime, formatMoney, formatNumber } from "@healuxa/i18n";
import Link from "next/link";

import { DailyBars, RoleBadges, ShareList, StatTile, UserStatusBadge } from "@/components/admin/AdminWidgets";
import { FacilityLine, ProviderLine } from "@/components/admin/Hub";
import { StatusBadge } from "@/components/domain/badges";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { FilterBar, FilterInput, FilterSelect } from "@/components/ui/filters";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { platformCommissionBps } from "@/lib/commission";
import { getT, resolveLocale } from "@/lib/i18n";
import { oneOf, qp } from "@/lib/query";

const TABS = ["doctors", "businesses", "users"] as const;
const GROUPS = ["attention", "live", "inactive", "all"] as const;
const USER_TYPES = ["user", "doctor", "clinic", "lab", "hospital"] as const;
const PAGE = 20;

/**
 * Admin home. Super admins (users:read) get the control dashboard: accounts, sign-ups, revenue,
 * recent accounts and transactions. Every staff member sees the work queues they can act on.
 */
export default async function AdminHome({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const sp = await searchParams;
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
  if (can("concierge:coordinate")) {
    tiles.push({ href: `${base}/concierge?assignee=unassigned`, label: t("admin.unassignedCases"), value: count(unwrap(api.concierge.GET("/concierge/queue", { params: { query: { assignee: "unassigned", limit: 100 } } }))) });
    tiles.push({ href: `${base}/concierge?breached=1`, label: t("admin.slaBreached"), value: count(unwrap(api.concierge.GET("/concierge/queue", { params: { query: { breached: true, limit: 100 } } }))) });
  }

  const seesDoctors = can("providers:verify");
  const seesBusinesses = can("facilities:verify");
  const tabs = TABS.filter((x) => (x === "doctors" ? seesDoctors : x === "businesses" ? seesBusinesses : isSuper));
  const tab = oneOf(qp(sp, "tab"), tabs) ?? tabs[0];
  const group = oneOf(qp(sp, "group"), GROUPS) ?? "all";
  const q = qp(sp, "q", 100);
  const offset = Math.max(0, Math.min(100_000, Number(qp(sp, "offset", 6)) || 0));
  const userType = oneOf(qp(sp, "account_type"), USER_TYPES);
  const cursor = qp(sp, "cursor", 26);
  const dirQuery = { q, group, limit: PAGE, offset };

  const [values, stats, money, recentPayments, activeProviders, waitingDoctors, waitingBusinesses, defaultBps, dirDoctors, dirBusinesses, dirUsers] = await Promise.all([
    Promise.all(tiles.map((x) => x.value)),
    isSuper ? settle(() => unwrap(api.identity.GET("/iam/stats"))) : null,
    seesMoney ? settle(() => unwrap(api.payment.GET("/payments/summary", { params: { query: { days: 30 } } }))) : null,
    seesMoney ? settle(() => unwrap(api.payment.GET("/payments", { params: { query: { limit: 8 } } }))) : null,
    seesDoctors ? count(unwrap(api.provider.GET("/admin/providers", { params: { query: { status: "active", limit: 100 } } }))) : null,
    seesDoctors ? settle(() => unwrap(api.provider.GET("/admin/hub/providers", { params: { query: { group: "attention", limit: 6 } } }))) : null,
    seesBusinesses ? settle(() => unwrap(api.provider.GET("/admin/hub/facilities", { params: { query: { group: "attention", limit: 6 } } }))) : null,
    platformCommissionBps(),
    tab === "doctors" ? settle(() => unwrap(api.provider.GET("/admin/hub/providers", { params: { query: dirQuery } }))) : null,
    tab === "businesses" ? settle(() => unwrap(api.provider.GET("/admin/hub/facilities", { params: { query: dirQuery } }))) : null,
    tab === "users" ? settle(() => unwrap(api.identity.GET("/iam/users", { params: { query: { q, account_type: userType, limit: PAGE, cursor } } }))) : null,
  ]);
  const dirHref = (extra: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ tab, q, group: group === "all" ? undefined : group, ...extra })) if (v) params.set(k, v);
    return `${base}?${params}#directory`;
  };
  const waitingCount = (waitingDoctors?.ok ? waitingDoctors.value.data.length : 0) + (waitingBusinesses?.ok ? waitingBusinesses.value.data.length : 0);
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
              <StatTile label={t("adminDash.usersTotal")} value={n(stats.value.users_total)} sub={t("adminDash.activeSuspended", { active: n(stats.value.users_active), suspended: n(stats.value.users_suspended) })} href={`${base}?tab=users#directory`} />
              <StatTile label={t("adminDash.newSignups")} value={n(stats.value.new_7d)} sub={t("adminDash.todayMonth", { today: n(stats.value.new_today), month: n(stats.value.new_30d) })} />
              <StatTile label={t("adminDash.activeUsers")} value={n(stats.value.active_users_30d)} sub={t("adminDash.publicProfiles", { count: n(stats.value.public_profiles) })} />
              {activeProviders !== null ? (
                <StatTile label={t("adminDash.activeProviders")} value={activeProviders} href={`${base}?tab=doctors&group=live#directory`} />
              ) : (
                <StatTile label={t("adminDash.failedLogins")} value={n(stats.value.failed_logins_24h)} tone={stats.value.failed_logins_24h > 50 ? "warning" : undefined} />
              )}
            </ul>
          </section>
        )
      ) : null}

      {waitingDoctors || waitingBusinesses ? (
        <section aria-labelledby="dash-waiting" className="mb-10" data-testid="admin-waiting">
          <Card className="border-[var(--hx-button-primary-bg)]">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="dash-waiting" className="text-2xl">
                {t("hub.waitingTitle")}
              </h2>
              <p className="text-sm text-text-muted">{waitingCount ? t("hub.waitingLead") : t("hub.waitingNone")}</p>
            </div>
            <div className="grid gap-6">
              {waitingDoctors ? (
                <div>
                  <h3 className="text-lg">{t("hub.doctors")}</h3>
                  {!waitingDoctors.ok ? (
                    <ServiceError error={waitingDoctors.error} locale={locale} />
                  ) : waitingDoctors.value.data.length === 0 ? (
                    <p className="py-3 text-sm text-text-muted">{t("hub.nothingWaiting")}</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {waitingDoctors.value.data.map((row) => (
                        <ProviderLine key={row.id} row={row} locale={locale} base={base} />
                      ))}
                    </ul>
                  )}
                  {waitingDoctors.ok && waitingDoctors.value.has_more ? (
                    <Link href={`${base}?tab=doctors&group=attention#directory`} className="text-sm">
                      {t("adminDash.viewAll")}
                    </Link>
                  ) : null}
                </div>
              ) : null}
              {waitingBusinesses ? (
                <div>
                  <h3 className="text-lg">{t("hub.businesses")}</h3>
                  {!waitingBusinesses.ok ? (
                    <ServiceError error={waitingBusinesses.error} locale={locale} />
                  ) : waitingBusinesses.value.data.length === 0 ? (
                    <p className="py-3 text-sm text-text-muted">{t("hub.nothingWaiting")}</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {waitingBusinesses.value.data.map((row) => (
                        <FacilityLine key={row.id} row={row} locale={locale} base={base} defaultBps={defaultBps} />
                      ))}
                    </ul>
                  )}
                  {waitingBusinesses.ok && waitingBusinesses.value.has_more ? (
                    <Link href={`${base}?tab=businesses&group=attention#directory`} className="text-sm">
                      {t("adminDash.viewAll")}
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Card>
        </section>
      ) : null}

      {tab ? (
        <section aria-labelledby="directory-title" className="mb-10 scroll-mt-24" id="directory" data-testid="admin-directory">
          <h2 id="directory-title" className="mb-3 text-2xl">
            {t("hub.directoryTitle")}
          </h2>
          <nav className="mb-4 flex flex-wrap gap-2" aria-label={t("hub.directoryTitle")}>
            {tabs.map((x) => (
              <ButtonLink key={x} href={`${base}?tab=${x}#directory`} size="sm" variant={x === tab ? "primary" : "secondary"} aria-current={x === tab ? "page" : undefined}>
                {t(`hub.tab_${x}`)}
              </ButtonLink>
            ))}
          </nav>
          <FilterBar action={`${base}#directory`} label={t("common.filter")} submitLabel={t("common.apply")} clearHref={`${base}?tab=${tab}#directory`} clearLabel={t("common.clearFilters")}>
            <input type="hidden" name="tab" value={tab} />
            <FilterInput name="q" label={t("hub.search")} defaultValue={q} />
            {tab === "users" ? (
              <FilterSelect name="account_type" label={t("adminUsers.type")} defaultValue={userType} anyLabel={t("admin.any")} options={USER_TYPES.map((s) => ({ value: s, label: t(`people.type_${s}`) }))} />
            ) : (
              <FilterSelect name="group" label={t("common.status")} defaultValue={group === "all" ? undefined : group} anyLabel={t("admin.any")} options={GROUPS.filter((g) => g !== "all").map((g) => ({ value: g, label: t(`hub.group_${g}`) }))} />
            )}
          </FilterBar>
          <Card className="mt-4">
            {dirDoctors ? (
              !dirDoctors.ok ? (
                <ServiceError error={dirDoctors.error} locale={locale} />
              ) : dirDoctors.value.data.length === 0 ? (
                <EmptyState title={t("hub.noneFound")} />
              ) : (
                <ul className="divide-y divide-border">
                  {dirDoctors.value.data.map((row) => (
                    <ProviderLine key={row.id} row={row} locale={locale} base={base} />
                  ))}
                </ul>
              )
            ) : null}
            {dirBusinesses ? (
              !dirBusinesses.ok ? (
                <ServiceError error={dirBusinesses.error} locale={locale} />
              ) : dirBusinesses.value.data.length === 0 ? (
                <EmptyState title={t("hub.noneFound")} />
              ) : (
                <ul className="divide-y divide-border">
                  {dirBusinesses.value.data.map((row) => (
                    <FacilityLine key={row.id} row={row} locale={locale} base={base} defaultBps={defaultBps} />
                  ))}
                </ul>
              )
            ) : null}
            {dirUsers ? (
              !dirUsers.ok ? (
                <ServiceError error={dirUsers.error} locale={locale} />
              ) : dirUsers.value.data.length === 0 ? (
                <EmptyState title={t("hub.noneFound")} />
              ) : (
                <ul className="divide-y divide-border" data-testid="admin-recent-users">
                  {dirUsers.value.data.map((u) => (
                    <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <Link href={`${base}/users/${u.id}`} className="min-w-0">
                        <span className="block truncate font-medium" dir="auto">
                          {u.full_name || u.email || u.username}
                        </span>
                        <span className="block text-sm text-text-muted" dir="auto">
                          {[t(`people.type_${u.account_type}`), u.email, u.created_at ? t("hub.joined", { date: formatDateTime(u.created_at, locale) }) : null].filter(Boolean).join(" · ")}
                        </span>
                      </Link>
                      <span className="flex flex-wrap items-center gap-2">
                        <RoleBadges roles={u.roles} labelFor={(r) => t(`adminUsers.role_${r}`)} />
                        <UserStatusBadge status={u.status} label={t(`adminUsers.status_${u.status}`)} />
                      </span>
                    </li>
                  ))}
                </ul>
              )
            ) : null}
          </Card>
          <nav className="mt-4 flex gap-3" aria-label={t("a11y.pagination")}>
            {tab !== "users" && offset > 0 ? (
              <ButtonLink variant="secondary" size="sm" href={dirHref({ offset: String(Math.max(0, offset - PAGE)) })}>
                {t("common.previous")}
              </ButtonLink>
            ) : null}
            {(dirDoctors?.ok && dirDoctors.value.has_more) || (dirBusinesses?.ok && dirBusinesses.value.has_more) ? (
              <ButtonLink variant="secondary" size="sm" href={dirHref({ offset: String(offset + PAGE) })}>
                {t("common.next")}
              </ButtonLink>
            ) : null}
            {tab === "users" && cursor ? (
              <ButtonLink variant="secondary" size="sm" href={dirHref({ account_type: userType })}>
                {t("common.firstPage")}
              </ButtonLink>
            ) : null}
            {dirUsers?.ok && dirUsers.value.page.next_cursor ? (
              <ButtonLink variant="secondary" size="sm" href={dirHref({ account_type: userType, cursor: dirUsers.value.page.next_cursor })}>
                {t("common.next")}
              </ButtonLink>
            ) : null}
          </nav>
        </section>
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

      {recentPayments?.ok ? (
        <section className="mb-10 grid gap-4 lg:grid-cols-2">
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
