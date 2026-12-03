import { unwrap } from "@healuxa/api-client";
import { formatDate } from "@healuxa/i18n";
import Link from "next/link";
import { notFound } from "next/navigation";

import { RoleBadges, UserStatusBadge } from "@/components/admin/AdminWidgets";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CursorPager, FilterBar, FilterInput, FilterSelect } from "@/components/ui/filters";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import { oneOf, qp } from "@/lib/query";

const STATUSES = ["active", "suspended"] as const;
const TYPES = ["user", "doctor", "clinic", "lab", "hospital"] as const;
const ROLES = ["superadmin", "admin", "finance"] as const;

/** All accounts: search by e-mail, name, username, account number or phone; filter by status, type and role. */
export default async function AdminUsers({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  if (!hasPermission(session, "users:read")) notFound();
  const t = getT(locale);
  const sp = await searchParams;
  const filters = {
    q: qp(sp, "q", 120),
    status: oneOf(qp(sp, "status"), STATUSES),
    account_type: oneOf(qp(sp, "account_type"), TYPES),
    role: oneOf(qp(sp, "role"), ROLES),
  };
  const cursor = qp(sp, "cursor", 26);
  const api = await userApi();
  const res = await settle(() => unwrap(api.identity.GET("/iam/users", { params: { query: { ...filters, limit: 25, cursor } } })));
  const base = `/${locale}/admin/users`;
  return (
    <>
      <PageHeader title={t("adminUsers.title")} lead={t("adminUsers.lead")} />
      <FilterBar action={base} label={t("common.filter")} submitLabel={t("common.apply")} clearHref={base} clearLabel={t("common.clearFilters")}>
        <FilterInput name="q" label={t("adminUsers.search")} defaultValue={filters.q} placeholder={t("adminUsers.searchHint")} />
        <FilterSelect name="status" label={t("common.status")} defaultValue={filters.status} anyLabel={t("admin.any")} options={STATUSES.map((s) => ({ value: s, label: t(`adminUsers.status_${s}`) }))} />
        <FilterSelect name="account_type" label={t("adminUsers.type")} defaultValue={filters.account_type} anyLabel={t("admin.any")} options={TYPES.map((s) => ({ value: s, label: t(`people.type_${s}`) }))} />
        <FilterSelect name="role" label={t("adminUsers.role")} defaultValue={filters.role} anyLabel={t("admin.any")} options={ROLES.map((r) => ({ value: r, label: t(`adminUsers.role_${r}`) }))} />
      </FilterBar>
      <div className="mt-6">
        {!res.ok ? (
          <ServiceError error={res.error} locale={locale} />
        ) : res.value.data.length === 0 ? (
          <EmptyState title={t("adminUsers.none")} />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[720px] text-sm" data-testid="admin-users">
              <thead className="bg-surface-muted text-start text-text-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t("adminUsers.colUser")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("account.accountNumber")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminUsers.type")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("common.status")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminUsers.joined")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {res.value.data.map((u) => (
                  <tr key={u.id} className="hover:bg-surface-muted/50">
                    <td className="px-4 py-3">
                      <Link href={`${base}/${u.id}`} className="font-medium" dir="auto">
                        {u.full_name || u.username || u.email}
                      </Link>
                      <div className="text-xs text-text-muted" dir="ltr">
                        {u.email}
                        {u.username ? ` · @${u.username}` : ""}
                      </div>
                      <div className="mt-1">
                        <RoleBadges roles={u.roles} labelFor={(r) => t(`adminUsers.role_${r}`)} />
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs" dir="ltr">
                      {u.account_number ?? "—"}
                    </td>
                    <td className="px-4 py-3">{t(`people.type_${u.account_type}`)}</td>
                    <td className="px-4 py-3">
                      <UserStatusBadge status={u.status} label={t(`adminUsers.status_${u.status}`)} />
                    </td>
                    <td className="px-4 py-3 text-text-muted">{formatDate(u.created_at, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {res.ok ? <CursorPager basePath={base} params={filters} nextCursor={res.value.page.next_cursor} isFirst={!cursor} nextLabel={t("common.next")} firstLabel={t("common.firstPage")} navLabel={t("a11y.pagination")} /> : null}
    </>
  );
}
