import type { ClaimInvitation } from "@healuxa/api-client";
import { formatDate, type Locale } from "@healuxa/i18n";

import { inviteProfileOwnerAction, revokeProfileOwnerAction } from "@/actions/provider";
import { SubmitButton, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { getT } from "@/lib/i18n";

/** Owner's view: invite the doctor's own e-mail to take this profile over; the owner keeps access until then. */
export function HandoverPanel({ providerId, pending, locale }: { providerId: string; pending: ClaimInvitation | null; locale: Locale }) {
  const t = getT(locale);
  return (
    <div className="space-y-4" data-testid="handover-panel">
      {pending ? (
        <div className="rounded-md border border-border p-3 text-sm" data-testid="handover-pending">
          <p dir="auto">{t("access.handoverPending", { email: pending.email, date: formatDate(pending.expires_at, locale) })}</p>
          <Form action={revokeProfileOwnerAction} locale={locale} hidden={{ provider_id: providerId }} label={t("access.handoverRevoke")}>
            <SubmitButton size="sm" variant="secondary" pendingLabel={t("common.saving")} className="mt-2">
              {t("access.handoverRevoke")}
            </SubmitButton>
          </Form>
        </div>
      ) : null}
      <Form action={inviteProfileOwnerAction} locale={locale} hidden={{ provider_id: providerId }} label={t("access.handoverTitle")} resetOnSuccess testId="handover-form">
        <TextField name="email" type="email" label={t("access.handoverEmail")} hint={t("access.handoverEmailHint")} required maxLength={320} dir="ltr" />
        <SubmitButton pendingLabel={t("common.saving")} className="mt-3">
          {pending ? t("access.handoverResend") : t("access.handoverSend")}
        </SubmitButton>
      </Form>
    </div>
  );
}
