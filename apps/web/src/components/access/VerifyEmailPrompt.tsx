import type { Locale } from "@healuxa/i18n";

import { requestEmailVerificationAction } from "@/actions/session";
import { SubmitButton } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Alert } from "@/components/ui/primitives";
import { getT } from "@/lib/i18n";

/** Invitations are accepted only with a verified e-mail: explains why and sends the verification link. */
export function VerifyEmailPrompt({ email, locale }: { email: string; locale: Locale }) {
  const t = getT(locale);
  return (
    <div className="mt-4 space-y-3" data-testid="verify-email-prompt">
      <Alert tone="warning" title={t("access.verifyTitle")}>
        {t("access.verifyBody", { email })}
      </Alert>
      <Form action={requestEmailVerificationAction} locale={locale} label={t("access.verifySend")} testId="verify-email-form">
        <SubmitButton variant="secondary" pendingLabel={t("common.saving")}>
          {t("access.verifySend")}
        </SubmitButton>
      </Form>
    </div>
  );
}
