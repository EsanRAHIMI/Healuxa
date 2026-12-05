import { unwrap, type StaffRole } from "@healuxa/api-client";
import { formatDate } from "@healuxa/i18n";

import { inviteStaffAction, removeStaffAction, revokeInvitationAction, updateStaffAction } from "@/actions/facility";
import { AccessHistory } from "@/components/access/AccessHistory";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { ConfirmButton } from "@/components/forms/ConfirmButton";
import { CheckboxField, SelectField, SubmitButton, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Badge, Card, Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { getSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";

const ROLES: StaffRole[] = ["facility_admin", "scheduler", "billing"];

/** A pending invitation past its expiry is shown as expired (the server refuses it). */
function statusOf(i: { status: string; expires_at: string }): string {
  return i.status === "pending" && new Date(i.expires_at).getTime() < Date.now() ? "expired" : i.status;
}

/** Members and invitations of one facility (facility admins): roles, finance access, invitations and history. */
export default async function StaffPage({ params }: { params: Promise<{ locale: string; facilityId: string }> }) {
  const locale = await resolveLocale(params);
  const { facilityId } = await params;
  const t = getT(locale);
  const session = await getSession();
  const api = await userApi();
  const path = { params: { path: { facility_id: facilityId } } };
  const [staff, invitations, history] = await Promise.all([
    settle(() => unwrap(api.provider.GET("/facilities/{facility_id}/staff", path))),
    unwrap(api.provider.GET("/facilities/{facility_id}/invitations", path)).then((r) => r.data).catch(() => []),
    unwrap(api.provider.GET("/facilities/{facility_id}/access-log", path)).then((r) => r.data).catch(() => []),
  ]);
  if (!staff.ok) return <ServiceError error={staff.error} locale={locale} />;
  const admins = staff.value.data.filter((s) => s.role === "facility_admin").length;
  const roleOptions = ROLES.map((r) => ({ value: r, label: `${t(`enums.staffRole.${r}`)} — ${t(`biz.roleHint_${r}`)}` }));
  return (
    <>
      <Section title={t("fp.staff")} description={t("fp.staffLead")} id="list">
        <ul className="space-y-3" data-testid="staff">
          {staff.value.data.map((s) => {
            const lastAdmin = s.role === "facility_admin" && admins <= 1;
            return (
              <Card as="li" key={s.user_id} className="py-3 md:py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span dir="auto">{s.full_name || s.username || t("biz.unnamedMember")}</span>
                      {s.email ? (
                        <span className="text-sm font-normal text-text-muted" dir="ltr">
                          {s.email}
                        </span>
                      ) : null}
                      {s.user_id === session?.userId ? <Badge tone="primary">{t("fp.you")}</Badge> : null}
                    </p>
                    <p className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
                      <span>
                        {t(`enums.staffRole.${s.role}`)}
                        {s.created_at ? ` · ${formatDate(s.created_at, locale)}` : ""}
                      </span>
                      {s.can_view_finance ? <Badge tone="info">{t("access.financeBadge")}</Badge> : null}
                    </p>
                  </div>
                  {lastAdmin ? (
                    <p className="max-w-xs text-sm text-text-muted" data-testid="last-admin-guard">
                      {t("fp.lastAdminGuard")}
                    </p>
                  ) : (
                    <Form action={removeStaffAction} locale={locale} hidden={{ facility_id: facilityId, user_id: s.user_id }} label={t("common.remove")}>
                      <ConfirmButton trigger={t("common.remove")} title={t("fp.removeStaffTitle")} description={t("fp.removeStaffBody")} confirmLabel={t("common.remove")} cancelLabel={t("common.cancel")} name="confirm" value="1" />
                    </Form>
                  )}
                </div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm">{t("access.editMember")}</summary>
                  <Form action={updateStaffAction} locale={locale} hidden={{ facility_id: facilityId, user_id: s.user_id }} label={t("access.editMember")} testId="member-form">
                    <div className="mt-3 grid gap-4 sm:grid-cols-2">
                      <SelectField name="role" label={t("fp.role")} defaultValue={s.role} disabled={lastAdmin} options={roleOptions} />
                      <CheckboxField name="finance_access" label={t("access.financeAccess")} hint={t("access.financeHint")} defaultChecked={Boolean(s.finance_access)} />
                    </div>
                    {lastAdmin ? <input type="hidden" name="role" value={s.role} /> : null}
                    <SubmitButton size="sm" className="mt-3" pendingLabel={t("common.saving")}>
                      {t("access.saveMember")}
                    </SubmitButton>
                  </Form>
                </details>
              </Card>
            );
          })}
        </ul>
      </Section>
      <Section title={t("biz.inviteTitle")} description={t("biz.inviteLead")} id="invite">
        <Card className="max-w-3xl">
          <Form action={inviteStaffAction} locale={locale} label={t("biz.inviteTitle")} hidden={{ facility_id: facilityId }} resetOnSuccess testId="invite-form">
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField name="email" type="email" label={t("biz.inviteEmail")} required requiredLabel={t("common.required")} dir="ltr" maxLength={320} />
              <SelectField name="role" label={t("fp.role")} required requiredLabel={t("common.required")} options={roleOptions} />
            </div>
            <CheckboxField name="finance_access" label={t("access.financeAccess")} hint={t("access.financeHint")} className="mt-4" />
            <div className="mt-6">
              <SubmitButton pendingLabel={t("common.saving")}>{t("biz.sendInvite")}</SubmitButton>
            </div>
          </Form>
        </Card>
      </Section>
      <Section title={t("access.invitationsTitle")} id="invitations">
        {invitations.length ? (
          <ul className="max-w-3xl space-y-3" data-testid="invitations">
            {invitations.map((i) => {
              const status = statusOf(i);
              return (
                <Card as="li" key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 md:py-3">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span dir="ltr">{i.email}</span>
                      <Badge tone={status === "pending" ? "warning" : status === "accepted" ? "success" : "neutral"}>{t(`access.status_${status}`)}</Badge>
                    </p>
                    <p className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
                      <span>
                        {t(`enums.staffRole.${i.role}`)}
                        {status === "pending" ? ` · ${t("biz.invitePending", { date: formatDate(i.expires_at, locale) })}` : ` · ${formatDate(i.created_at, locale)}`}
                      </span>
                      {i.finance_access ? <Badge tone="info">{t("access.financeBadge")}</Badge> : null}
                    </p>
                  </div>
                  {status === "pending" ? (
                    <Form action={revokeInvitationAction} locale={locale} hidden={{ facility_id: facilityId, invitation_id: i.id }} label={t("biz.revoke")}>
                      <SubmitButton variant="ghost" pendingLabel={t("common.saving")}>
                        {t("biz.revoke")}
                      </SubmitButton>
                    </Form>
                  ) : null}
                </Card>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">{t("access.invitationsEmpty")}</p>
        )}
      </Section>
      <Section title={t("access.historyTitle")} description={t("access.historyLead")} id="history">
        <Card className="max-w-3xl">
          <AccessHistory entries={history} locale={locale} />
        </Card>
      </Section>
    </>
  );
}
