import { NotFoundError, unwrap } from "@healuxa/api-client";
import { formatDate, formatDateTime } from "@healuxa/i18n";
import Link from "next/link";
import { notFound } from "next/navigation";

import { revokeUserSessionsAction, setUserRolesAction, setUserStatusAction } from "@/actions/admin-users";
import { RoleBadges, UserStatusBadge } from "@/components/admin/AdminWidgets";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CheckboxField, SubmitButton, TextArea } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Alert, Card, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import { profilePath } from "@/lib/profile";

/** One account: details, roles, sessions and sign-in activity, admin history, and the actions on it. */
export default async function AdminUser({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  if (!hasPermission(session, "users:read")) notFound();
  const { id } = await params;
  if (!/^[0-9A-Za-z]{26}$/.test(id)) notFound();
  const t = getT(locale);
  const api = await userApi();
  const [res, roles] = await Promise.all([
    settle(() => unwrap(api.identity.GET("/iam/users/{userId}", { params: { path: { userId: id } } }))),
    hasPermission(session, "iam:read") ? unwrap(api.identity.GET("/iam/roles")).catch(() => []) : Promise.resolve([]),
  ]);
  if (!res.ok) {
    if (res.error instanceof NotFoundError) notFound();
    return <ServiceError error={res.error} locale={locale} />;
  }
  const u = res.value;
  const isSelf = u.id === session.userId;
  const isSuper = u.roles.includes("superadmin");
  const assignable = roles.map((r) => r.name).filter((r) => r !== "superadmin" && r !== "user").sort();
  const roleLabel = (r: string) => t(`adminUsers.role_${r}`);
  const row = (label: string, value: React.ReactNode, ltr = false) => (
    <div>
      <dt className="text-sm text-text-muted">{label}</dt>
      <dd className="font-medium" dir={ltr ? "ltr" : undefined}>
        {value ?? "—"}
      </dd>
    </div>
  );

  return (
    <>
      <nav aria-label={t("a11y.breadcrumb")} className="mb-4 text-sm">
        <Link href={`/${locale}/admin?tab=users#directory`}>{t("adminUsers.title")}</Link>
      </nav>
      <PageHeader title={u.full_name || u.username || u.email || u.id} lead={u.email ?? undefined} />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <UserStatusBadge status={u.status} label={t(`adminUsers.status_${u.status}`)} />
        <RoleBadges roles={u.roles} labelFor={roleLabel} />
        {u.locked_until ? <Alert tone="warning">{t("adminUsers.lockedUntil", { time: formatDateTime(u.locked_until, locale) })}</Alert> : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2" data-testid="admin-user-details">
          <h2 className="mb-4 text-xl">{t("adminUsers.details")}</h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            {row(t("account.accountNumber"), <span className="font-mono">{u.account_number}</span>, true)}
            {row(t("adminUsers.type"), t(`people.type_${u.account_type}`))}
            {row(t("account.username"), u.username ? <Link href={profilePath(locale, u.username)}>@{u.username}</Link> : null, true)}
            {row(t("adminUsers.visibility"), t(u.profile_visibility === "public" ? "account.visibilityPublic" : "account.visibilityPrivate"))}
            {row(t("account.phone"), u.phone, true)}
            {row(t("adminUsers.country"), u.country)}
            {row(t("account.city"), u.city)}
            {row(t("adminUsers.joined"), formatDate(u.created_at, locale))}
            {row(t("adminUsers.lastLogin"), u.last_login_at ? formatDateTime(u.last_login_at, locale) : null)}
            {row(t("adminUsers.activeSessions"), u.active_sessions)}
            {row(t("adminUsers.failedLogins"), u.failed_logins_30d)}
            {row("ID", <span className="font-mono text-xs">{u.id}</span>, true)}
          </dl>
        </Card>

        <div className="space-y-6">
          {isSuper ? <Alert tone="info">{t("adminUsers.superManaged")}</Alert> : null}
          {hasPermission(session, "users:manage") && !isSelf && !isSuper ? (
            <Card data-testid="admin-user-status">
              <h2 className="mb-3 text-lg">{u.status === "active" ? t("adminUsers.suspendTitle") : t("adminUsers.reactivateTitle")}</h2>
              <Form action={setUserStatusAction} locale={locale} hidden={{ user_id: u.id, status: u.status === "active" ? "suspended" : "active" }} label={t("adminUsers.suspendTitle")}>
                {u.status === "active" ? (
                  <>
                    <p className="mb-3 text-sm text-text-muted">{t("adminUsers.suspendHint")}</p>
                    <TextArea name="reason" label={t("adminUsers.reason")} required rows={2} maxLength={300} />
                  </>
                ) : null}
                <div className="mt-4">
                  <SubmitButton variant={u.status === "active" ? "danger" : "primary"} pendingLabel={t("common.saving")}>
                    {u.status === "active" ? t("adminUsers.suspend") : t("adminUsers.reactivate")}
                  </SubmitButton>
                </div>
              </Form>
            </Card>
          ) : null}
          {hasPermission(session, "iam:write") && assignable.length ? (
            <Card data-testid="admin-user-roles">
              <h2 className="mb-3 text-lg">{t("adminUsers.roles")}</h2>
              <Form action={setUserRolesAction} locale={locale} hidden={{ user_id: u.id }} label={t("adminUsers.roles")}>
                <div className="space-y-3">
                  {assignable.map((r) => (
                    <CheckboxField key={r} name="roles" value={r} label={roleLabel(r)} hint={t(`adminUsers.roleHint_${r}`)} defaultChecked={u.roles.includes(r)} />
                  ))}
                </div>
                <div className="mt-4">
                  <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
                </div>
              </Form>
            </Card>
          ) : null}
          {hasPermission(session, "sessions:revoke") && u.active_sessions > 0 ? (
            <Card>
              <h2 className="mb-2 text-lg">{t("adminUsers.signOutTitle")}</h2>
              <p className="mb-3 text-sm text-text-muted">{t("adminUsers.signOutHint", { count: String(u.active_sessions) })}</p>
              <Form action={revokeUserSessionsAction} locale={locale} hidden={{ user_id: u.id }} label={t("adminUsers.signOutTitle")}>
                <SubmitButton variant="secondary" pendingLabel={t("common.saving")}>
                  {t("adminUsers.signOut")}
                </SubmitButton>
              </Form>
            </Card>
          ) : null}
        </div>
      </div>

      <Card className="mt-6">
        <h2 className="mb-3 text-lg">{t("adminUsers.history")}</h2>
        {u.admin_history.length === 0 ? (
          <p className="text-sm text-text-muted">{t("adminUsers.noHistory")}</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {u.admin_history.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {t(`adminAudit.action_${a.action.replace(".", "_")}`)}
                  {typeof a.detail.reason === "string" ? <span className="text-text-muted"> — {a.detail.reason}</span> : null}
                </span>
                <span className="text-text-muted">{formatDateTime(a.created_at, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
