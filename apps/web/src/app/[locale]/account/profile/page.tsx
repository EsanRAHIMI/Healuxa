import {
  NotFoundError,
  unwrap,
  unwrapResponse,
  type Profile,
} from "@healuxa/api-client";
import { formatDate } from "@healuxa/i18n";

import { saveAccountDetailsAction, saveConsentAction } from "@/actions/account";
import {
  CheckboxField,
  SubmitButton,
  TextField,
} from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { Card, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { requireSession } from "@/lib/auth/session";
import { getCookieChoice } from "@/lib/analytics/server";
import { CONSENT_KEYS, CONSENT_LABEL_KEYS } from "@/lib/consent";
import { getT, resolveLocale } from "@/lib/i18n";

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  const t = getT(locale);
  const api = await userApi();
  const [me, loaded] = await Promise.all([
    settle(() => unwrap(api.identity.GET("/auth/me"))),
    settleProfile(),
  ]);
  async function settleProfile() {
    return settle(
      async (): Promise<{ profile: Profile | null; etag: string | null }> => {
        try {
          const res = await unwrapResponse(
            api.profile.GET("/profiles/{userId}", {
              params: { path: { userId: session.userId } },
            }),
          );
          return { profile: res.data, etag: res.etag };
        } catch (error) {
          if (error instanceof NotFoundError)
            return { profile: null, etag: null };
          throw error;
        }
      },
    );
  }
  const device = await getCookieChoice();
  const consent = (
    loaded.ok ? (loaded.value.profile?.consent ?? {}) : {}
  ) as Record<string, { granted?: boolean } | undefined>;
  return (
    <>
      <PageHeader
        title={t("account.myProfile")}
        lead={t("account.detailsLead")}
      />
      <section
        aria-labelledby="details-title"
        className="mb-12"
        data-testid="account-details"
      >
        <h2 id="details-title" className="mb-4 text-2xl">
          {t("account.detailsTitle")}
        </h2>
        {!me.ok ? (
          <ServiceError error={me.error} locale={locale} />
        ) : (
          <Card className="max-w-2xl">
            <dl className="mb-6 grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-text-muted">
                  {t("account.accountNumber")}
                </dt>
                <dd
                  className="font-mono text-lg font-semibold"
                  dir="ltr"
                  data-testid="account-number"
                >
                  {me.value.account_number ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-text-muted">
                  {t("account.email")}
                </dt>
                <dd
                  className="break-all font-medium"
                  dir="ltr"
                  data-testid="account-email"
                >
                  {me.value.email ?? "—"}
                </dd>
                <dd className="mt-1 text-xs text-text-muted">
                  {t("account.emailHint")}
                </dd>
              </div>
              <div className="sm:col-span-2 text-sm text-text-muted">
                {t("account.memberSince", {
                  date: formatDate(me.value.created_at, locale),
                })}
              </div>
            </dl>
            <Form
              action={saveAccountDetailsAction}
              locale={locale}
              label={t("account.detailsTitle")}
              testId="account-details-form"
            >
              <div className="space-y-4">
                <TextField
                  name="full_name"
                  label={t("account.fullName")}
                  defaultValue={me.value.full_name ?? ""}
                  maxLength={120}
                  autoComplete="name"
                />
                <TextField
                  name="phone"
                  type="tel"
                  label={t("account.phone")}
                  hint={t("account.phoneHint")}
                  defaultValue={me.value.phone ?? ""}
                  maxLength={32}
                  autoComplete="tel"
                  dir="ltr"
                />
              </div>
              <div className="mt-6">
                <SubmitButton pendingLabel={t("common.saving")}>
                  {t("common.save")}
                </SubmitButton>
              </div>
            </Form>
          </Card>
        )}
      </section>
      <h2 className="mb-2 text-2xl">{t("account.privacyPrefs")}</h2>
      <p className="mb-2 max-w-2xl text-text-muted">
        {t("account.privacyLead")}
      </p>
      <p className="mb-6 max-w-2xl text-sm text-text-muted">
        {t("legal.reviewNotice")}
      </p>
      {!loaded.ok ? (
        <ServiceError error={loaded.error} locale={locale} />
      ) : (
        <Card className="max-w-2xl">
          <Form
            action={saveConsentAction}
            locale={locale}
            label={t("account.privacyPrefs")}
            hidden={{ etag: loaded.value.etag ?? "" }}
            testId="consent-form"
          >
            <fieldset className="space-y-5">
              <legend className="mb-2 font-semibold">
                {t("account.communication")}
              </legend>
              {CONSENT_KEYS.map((k) => (
                <CheckboxField
                  key={k}
                  name={k}
                  label={t(CONSENT_LABEL_KEYS[k])}
                  // Analytics reflects this device's cookie choice when one was made (it is what actually applies here).
                  defaultChecked={
                    k === "analytics" && device
                      ? device === "granted"
                      : consent[k]?.granted === true
                  }
                />
              ))}
            </fieldset>
            <p className="mt-5 text-sm text-text-muted">
              {t("account.consentWithdraw")}
            </p>
            <p className="mt-2 text-sm text-text-muted">
              {t("consent.cookies.accountHint")}
            </p>
            <div className="mt-6">
              <SubmitButton pendingLabel={t("common.saving")}>
                {t("common.save")}
              </SubmitButton>
            </div>
          </Form>
        </Card>
      )}
    </>
  );
}
