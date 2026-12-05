import type { Metadata } from "next";

import { confirmEmailVerificationAction } from "@/actions/session";
import { SubmitButton } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Alert, Card } from "@/components/ui/primitives";
import { getT, resolveLocale } from "@/lib/i18n";
import { qp } from "@/lib/query";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  // The token is in the URL: never leak it to another site through the Referer header.
  return { ...pageMetadata(locale, "/verify-email", { title: getT(locale)("access.verifyPageTitle"), noindex: true }), referrer: "no-referrer" };
}

/** The link from the verification e-mail. Confirming is a POST (a button), so link scanners cannot burn the token. */
export default async function VerifyEmailPage({ params, searchParams }: Props) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const token = qp(await searchParams, "token", 128) ?? "";
  return (
    <div className="hx-container flex justify-center py-12">
      <Card className="w-full max-w-md">
        <h1 className="text-3xl">{t("access.verifyPageTitle")}</h1>
        {TOKEN.test(token) ? (
          <>
            <p className="mt-2 text-text-muted">{t("access.verifyPageBody")}</p>
            <Form action={confirmEmailVerificationAction} locale={locale} className="mt-6" label={t("access.verifyPageTitle")} hidden={{ token }} testId="verify-email-confirm">
              <SubmitButton className="w-full" pendingLabel={t("common.saving")}>
                {t("access.verifyConfirm")}
              </SubmitButton>
            </Form>
          </>
        ) : (
          <Alert tone="warning" className="mt-4" title={t("access.verifyMissing")} />
        )}
      </Card>
    </div>
  );
}
