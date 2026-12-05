import { unwrap } from "@healuxa/api-client";
import { formatDateTime } from "@healuxa/i18n";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CursorPager, FilterBar, FilterSelect } from "@/components/ui/filters";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import { oneOf, qp } from "@/lib/query";

const ACTIONS = ["user.suspend", "user.reactivate", "user.roles", "user.sessions_revoked", "email_settings.updated", "email_settings.test"] as const;

/** What staff changed in the admin console: who, what, to whom and when. */
export default async function AdminAudit({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  if (!hasPermission(session, "audit:read")) notFound();
  const t = getT(locale);
  const sp = await searchParams;
  const filters = { action: oneOf(qp(sp, "action"), ACTIONS) };
  const cursor = qp(sp, "cursor", 26);
  const api = await userApi();
  const res = await settle(() => unwrap(api.identity.GET("/iam/audit", { params: { query: { ...filters, limit: 50, cursor } } })));
  const base = `/${locale}/admin/audit`;
  const userLink = (id: string | null) =>
    id ? (
      <Link href={`/${locale}/admin/users/${id}`} className="font-mono text-xs" dir="ltr">
        {id.slice(-8)}
      </Link>
    ) : (
      "—"
    );
  return (
    <>
      <PageHeader title={t("adminAudit.title")} lead={t("adminAudit.lead")} />
      <FilterBar action={base} label={t("common.filter")} submitLabel={t("common.apply")} clearHref={base} clearLabel={t("common.clearFilters")}>
        <FilterSelect name="action" label={t("adminAudit.action")} defaultValue={filters.action} anyLabel={t("admin.any")} options={ACTIONS.map((a) => ({ value: a, label: t(`adminAudit.action_${a.replace(".", "_")}`) }))} />
      </FilterBar>
      <div className="mt-6">
        {!res.ok ? (
          <ServiceError error={res.error} locale={locale} />
        ) : res.value.data.length === 0 ? (
          <EmptyState title={t("adminAudit.none")} />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[640px] text-sm" data-testid="admin-audit">
              <thead className="bg-surface-muted text-text-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t("adminTx.date")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminAudit.action")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminAudit.by")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminAudit.target")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("adminAudit.detail")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {res.value.data.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 text-text-muted">{formatDateTime(a.created_at, locale)}</td>
                    <td className="px-4 py-3">{t(`adminAudit.action_${a.action.replace(".", "_")}`)}</td>
                    <td className="px-4 py-3">{userLink(a.actor_user_id)}</td>
                    <td className="px-4 py-3">{userLink(a.target_user_id)}</td>
                    <td className="px-4 py-3 text-text-muted" dir="auto">
                      {typeof a.detail.reason === "string"
                        ? a.detail.reason
                        : Array.isArray(a.detail.to)
                          ? (a.detail.to as string[]).filter((r) => r !== "user").map((r) => t(`adminUsers.role_${r}`)).join("، ") || "—"
                          : a.action === "email_settings.test"
                            ? a.detail.sent === true
                              ? t("adminEmail.auditSent")
                              : t(`adminEmail.testError_${typeof a.detail.error_code === "string" ? a.detail.error_code : "smtp_error"}`)
                            : a.action === "email_settings.updated"
                              ? (a.detail.password_changed === true ? t("adminEmail.auditPasswordChanged") + " " : "") +
                                (a.detail.enabled === true ? t("adminEmail.statusOn") : t("adminEmail.statusOff"))
                              : ""}
                    </td>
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
