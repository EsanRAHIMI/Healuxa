import type { Metadata } from "next";
import Link from "next/link";

import { confirmPasswordResetAction } from "@/actions/session";
import { SubmitButton, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Alert, ButtonLink, Card } from "@/components/ui/primitives";
import { getT, resolveLocale } from "@/lib/i18n";
import { qp } from "@/lib/query";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  // The token is in the URL: never leak it to another site through the Referer header.
  return { ...pageMetadata(locale, "/reset-password", { title: getT(locale)("auth.resetTitle"), noindex: true }), referrer: "no-referrer" };
}

export default async function ResetPasswordPage({ params, searchParams }: Props) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const token = qp(await searchParams, "token", 128) ?? "";
  const valid = TOKEN.test(token);
  return (
    <div className="hx-container flex justify-center py-12">
      <Card className="w-full max-w-md">
        <h1 className="text-3xl">{t("auth.resetTitle")}</h1>
        {valid ? (
          <>
            <p className="mt-2 text-text-muted">{t("auth.resetLead")}</p>
            <Form action={confirmPasswordResetAction} locale={locale} className="mt-6 space-y-5" label={t("auth.resetTitle")} showSuccess={false} hidden={{ token }} testId="reset-password-form">
              <TextField
                name="password"
                type="password"
                label={t("auth.newPassword")}
                hint={t("auth.passwordHint")}
                required
                requiredLabel={t("common.required")}
                autoComplete="new-password"
                minLength={8}
              />
              <SubmitButton pendingLabel={t("auth.savingPassword")} className="w-full">
                {t("auth.savePassword")}
              </SubmitButton>
            </Form>
          </>
        ) : (
          <div className="mt-6 space-y-5">
            <Alert tone="danger" role="alert" title={t("auth.resetInvalid")} />
            <ButtonLink href={`/${locale}/forgot-password`} className="w-full">
              {t("auth.requestNewLink")}
            </ButtonLink>
          </div>
        )}
        <p className="mt-6 text-sm text-text-muted">
          <Link href={`/${locale}/login`}>{t("auth.backToSignIn")}</Link>
        </p>
      </Card>
    </div>
  );
}
