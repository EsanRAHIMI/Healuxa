import { unwrap } from "@healuxa/api-client";
import { notFound } from "next/navigation";

import { acceptInvitationAction } from "@/actions/facility";
import { VerifyEmailPrompt } from "@/components/access/VerifyEmailPrompt";
import { SubmitButton } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Alert, Badge, Card, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";

/** Invitation link: shows the facility, role, finance access and invited e-mail; the signed-in account must
 * use that e-mail and have verified it, then joins with exactly that access. */
export default async function AcceptInvitation({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const locale = await resolveLocale(params);
  await requireSession(locale);
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) notFound();
  const t = getT(locale);
  const api = await userApi();
  const [preview, me] = await Promise.all([
    unwrap(api.provider.POST("/facility-invitations/preview", { body: { token } })).catch(() => null),
    unwrap(api.identity.GET("/auth/me")).catch(() => null),
  ]);
  if (!preview) notFound();
  const otherEmail = !me?.email || me.email.toLowerCase() !== preview.email.toLowerCase();
  return (
    <div className="max-w-2xl">
      <PageHeader title={t("biz.inviteJoinTitle", { name: preview.facility_name })} lead={t(`enums.facilityType.${preview.facility_type}`)} />
      <Card>
        <p>{t("biz.inviteJoinBody", { role: t(`enums.staffRole.${preview.role}`) })}</p>
        {preview.finance_access ? (
          <p className="mt-2">
            <Badge tone="info">{t("access.financeBadge")}</Badge>
          </p>
        ) : null}
        <p className="mt-2 text-sm text-text-muted">
          {t("biz.inviteFor")}: <span dir="ltr">{preview.email}</span>
        </p>
        {preview.status !== "pending" ? (
          <Alert tone="warning" className="mt-4" title={t("biz.inviteInvalid")} />
        ) : otherEmail ? (
          <Alert tone="warning" className="mt-4" title={t("biz.inviteOtherAccount", { email: me?.email ?? "" })} />
        ) : !me?.email_verified ? (
          <VerifyEmailPrompt email={preview.email} locale={locale} />
        ) : (
          <Form action={acceptInvitationAction} locale={locale} hidden={{ token }} label={t("biz.acceptInvite")} showSuccess={false}>
            <div className="mt-6">
              <SubmitButton pendingLabel={t("common.saving")}>{t("biz.acceptInvite")}</SubmitButton>
            </div>
          </Form>
        )}
      </Card>
    </div>
  );
}
