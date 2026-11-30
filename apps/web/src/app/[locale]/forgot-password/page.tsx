import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { requestPasswordResetAction } from "@/actions/session";
import { SubmitButton, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Card } from "@/components/ui/primitives";
import { getSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  return pageMetadata(locale, "/forgot-password", { title: getT(locale)("auth.forgotTitle"), noindex: true });
}

export default async function ForgotPasswordPage({ params }: Props) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  if (await getSession()) redirect(`/${locale}/account`);
  return (
    <div className="hx-container flex justify-center py-12">
      <Card className="w-full max-w-md">
        <h1 className="text-3xl">{t("auth.forgotTitle")}</h1>
        <p className="mt-2 text-text-muted">{t("auth.forgotLead")}</p>
        <Form action={requestPasswordResetAction} locale={locale} className="mt-6 space-y-5" label={t("auth.forgotTitle")} resetOnSuccess testId="forgot-password-form">
          <TextField name="identifier" type="email" label={t("auth.emailLabel")} required requiredLabel={t("common.required")} autoComplete="email" inputMode="email" />
          <SubmitButton pendingLabel={t("auth.sendingResetLink")} className="w-full">
            {t("auth.sendResetLink")}
          </SubmitButton>
        </Form>
        <p className="mt-6 text-sm text-text-muted">
          <Link href={`/${locale}/login`}>{t("auth.backToSignIn")}</Link>
        </p>
      </Card>
    </div>
  );
}
