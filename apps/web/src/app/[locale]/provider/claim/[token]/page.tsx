import { unwrap } from "@healuxa/api-client";
import { notFound } from "next/navigation";

import { acceptClaimAction } from "@/actions/provider";
import { VerifyEmailPrompt } from "@/components/access/VerifyEmailPrompt";
import { SubmitButton } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Alert, Card, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";

/** Claim or handover link: shows the doctor profile and the invited e-mail, asks for a verified e-mail, then
 * hands the profile to the signed-in account (atomically, on the server). */
export default async function ClaimProfile({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const locale = await resolveLocale(params);
  await requireSession(locale);
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) notFound();
  const t = getT(locale);
  const api = await userApi();
  const [preview, me] = await Promise.all([
    unwrap(api.provider.POST("/provider-invitations/preview", { body: { token } })).catch(() => null),
    unwrap(api.identity.GET("/auth/me")).catch(() => null),
  ]);
  if (!preview) notFound();
  const otherEmail = !me?.email || me.email.toLowerCase() !== preview.email.toLowerCase();
  const transfer = preview.kind === "transfer";
  return (
    <div className="max-w-2xl">
      <PageHeader
        title={t(transfer ? "access.transferTitle" : "owner.claimTitle", { name: preview.display_name })}
        lead={preview.title ?? t(`enums.providerType.${preview.type}`)}
      />
      <Card>
        <p>{t(transfer ? "access.transferBody" : "owner.claimBody")}</p>
        <p className="mt-2 text-sm text-text-muted">
          {t("biz.inviteFor")}: <span dir="ltr">{preview.email}</span>
        </p>
        {preview.status !== "pending" ? (
          <Alert tone="warning" className="mt-4" title={t("biz.inviteInvalid")} />
        ) : otherEmail ? (
          <Alert tone="warning" className="mt-4" title={t("owner.claimOtherAccount", { email: preview.email })} />
        ) : !me?.email_verified ? (
          <VerifyEmailPrompt email={preview.email} locale={locale} />
        ) : (
          <Form action={acceptClaimAction} locale={locale} hidden={{ token }} label={t("owner.claimAccept")} showSuccess={false}>
            <div className="mt-6">
              <SubmitButton pendingLabel={t("common.saving")}>{t("owner.claimAccept")}</SubmitButton>
            </div>
          </Form>
        )}
      </Card>
    </div>
  );
}
