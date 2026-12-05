import { unwrap } from "@healuxa/api-client";
import { formatDateTime } from "@healuxa/i18n";
import { notFound } from "next/navigation";

import { saveEmailSettingsAction, sendTestEmailAction } from "@/actions/admin-email";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CheckboxField, SelectField, SubmitButton, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Alert, Badge, Card, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";

/** Super admin: the outgoing mail server every Healuxa email (verification, invitations, resets…) uses. */
export default async function AdminEmailSettings({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  if (!hasPermission(session, "email_settings:manage")) notFound();
  const t = getT(locale);
  const api = await userApi();
  const res = await settle(() => unwrap(api.identity.GET("/iam/email-settings")));
  if (!res.ok) {
    return (
      <>
        <PageHeader title={t("adminEmail.title")} lead={t("adminEmail.lead")} />
        <ServiceError error={res.error} locale={locale} />
      </>
    );
  }
  const s = res.value;
  return (
    <>
      <PageHeader
        title={t("adminEmail.title")}
        lead={t("adminEmail.lead")}
        actions={<Badge tone={s.enabled ? "success" : "neutral"}>{s.enabled ? t("adminEmail.statusOn") : t("adminEmail.statusOff")}</Badge>}
      />
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card data-testid="admin-email-settings">
          <h2 className="mb-1 text-lg">{t("adminEmail.serverTitle")}</h2>
          <p className="mb-4 text-sm text-text-muted">{t("adminEmail.serverHint")}</p>
          <Form action={saveEmailSettingsAction} locale={locale} label={t("adminEmail.serverTitle")}>
            <div className="space-y-4">
              <CheckboxField name="enabled" value="true" label={t("adminEmail.enabled")} hint={t("adminEmail.enabledHint")} defaultChecked={s.enabled} />
              <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
                <TextField name="host" label={t("adminEmail.host")} hint={t("adminEmail.hostHint")} defaultValue={s.host} maxLength={255} dir="ltr" autoComplete="off" spellCheck={false} />
                <TextField name="port" label={t("adminEmail.port")} type="number" min={1} max={65535} required defaultValue={String(s.port)} dir="ltr" />
              </div>
              <SelectField
                name="security"
                label={t("adminEmail.security")}
                hint={t("adminEmail.securityHint")}
                required
                defaultValue={s.security}
                options={[
                  { value: "starttls", label: t("adminEmail.security_starttls") },
                  { value: "ssl", label: t("adminEmail.security_ssl") },
                ]}
              />
              <TextField name="username" label={t("adminEmail.username")} hint={t("adminEmail.usernameHint")} defaultValue={s.username} maxLength={320} dir="ltr" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" />
              <TextField
                name="password"
                type="password"
                label={t("adminEmail.password")}
                hint={`${s.password_set ? t("adminEmail.passwordKeep") : t("adminEmail.passwordNew")} ${t("adminEmail.passwordHint")}`}
                maxLength={512}
                dir="ltr"
                autoComplete="new-password"
                data-1p-ignore
                data-lpignore="true"
              />
              {s.password_set ? <CheckboxField name="clear_password" value="true" label={t("adminEmail.clearPassword")} /> : null}
              <div className="grid gap-4 md:grid-cols-2">
                <TextField name="from_address" type="email" label={t("adminEmail.fromAddress")} hint={t("adminEmail.fromAddressHint")} defaultValue={s.from_address} maxLength={320} dir="ltr" />
                <TextField name="from_name" label={t("adminEmail.fromName")} defaultValue={s.from_name} maxLength={120} dir="auto" />
              </div>
              <TextField name="reply_to" type="email" label={t("adminEmail.replyTo")} hint={t("adminEmail.replyToHint")} defaultValue={s.reply_to ?? ""} maxLength={320} dir="ltr" />
            </div>
            <div className="mt-5">
              <SubmitButton pendingLabel={t("common.saving")} testId="admin-email-save">
                {t("common.save")}
              </SubmitButton>
            </div>
          </Form>
          {s.updated_at ? <p className="mt-4 text-xs text-text-muted">{t("adminEmail.updatedAt", { date: formatDateTime(s.updated_at, locale) })}</p> : null}
        </Card>

        <div className="space-y-6">
          <Card data-testid="admin-email-test">
            <h2 className="mb-1 text-lg">{t("adminEmail.testTitle")}</h2>
            <p className="mb-4 text-sm text-text-muted">{t("adminEmail.testHint")}</p>
            <Form action={sendTestEmailAction} locale={locale} label={t("adminEmail.testTitle")}>
              <TextField name="to" type="email" label={t("adminEmail.testTo")} required maxLength={320} dir="ltr" />
              <div className="mt-4">
                <SubmitButton variant="secondary" pendingLabel={t("adminEmail.testSending")} testId="admin-email-test-send">
                  {t("adminEmail.testSend")}
                </SubmitButton>
              </div>
            </Form>
          </Card>
          <Alert tone="info">{t("adminEmail.securityNote")}</Alert>
          {!s.enabled ? <Alert tone="warning">{t("adminEmail.fallbackNote")}</Alert> : null}
        </div>
      </div>
    </>
  );
}
