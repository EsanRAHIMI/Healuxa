import {
  NotFoundError,
  unwrap,
  unwrapResponse,
  type Profile,
} from "@healuxa/api-client";
import { formatDate, languageName } from "@healuxa/i18n";
import Link from "next/link";

import {
  saveAccountDetailsAction,
  saveConsentAction,
  savePrivateDetailsAction,
  savePublicProfileAction,
} from "@/actions/account";
import { AvatarUploader } from "@/components/account/AvatarUploader";
import {
  CheckboxField,
  SelectField,
  SubmitButton,
  TextArea,
  TextField,
} from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { requireSession } from "@/lib/auth/session";
import { getCookieChoice } from "@/lib/analytics/server";
import { CONSENT_KEYS, CONSENT_LABEL_KEYS } from "@/lib/consent";
import { getCsrfToken } from "@/lib/csrf";
import { getT, resolveLocale } from "@/lib/i18n";
import {
  PROFILE_LANGUAGES,
  SOCIAL_LABELS,
  SOCIAL_NETWORKS,
  avatarSrc,
  profilePath,
} from "@/lib/profile";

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
  const csrf = await getCsrfToken();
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
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
              <AvatarUploader
                csrf={csrf}
                src={avatarSrc(me.value.avatar_key)}
                initials={initialsOf(me.value.full_name ?? me.value.username ?? "?")}
                labels={{
                  change: t("account.photoChange"),
                  upload: t("account.photoUpload"),
                  remove: t("account.photoRemove"),
                  uploading: t("account.photoUploading"),
                  hint: t("account.photoHint"),
                  failed: t("account.photoFailed"),
                  wrongType: t("account.photoWrongType"),
                  alt: t("account.photoAlt"),
                }}
              />
              {me.value.username ? (
                <div className="text-sm">
                  <Badge tone={me.value.profile_visibility === "public" ? "success" : "neutral"}>
                    {me.value.profile_visibility === "public" ? t("account.visibilityPublic") : t("account.visibilityPrivate")}
                  </Badge>
                  <p className="mt-2">
                    <Link href={profilePath(locale, me.value.username)} dir="ltr" data-testid="public-profile-link">
                      healuxa.ae/@{me.value.username}
                    </Link>
                  </p>
                </div>
              ) : null}
            </div>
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
      {me.ok ? (
        <>
          <section aria-labelledby="public-title" className="mb-12" data-testid="public-profile">
            <h2 id="public-title" className="mb-2 text-2xl">
              {t("account.publicTitle")}
            </h2>
            <p className="mb-6 max-w-2xl text-text-muted">{t("account.publicLead")}</p>
            <Card className="max-w-2xl">
              <Form
                action={savePublicProfileAction}
                locale={locale}
                label={t("account.publicTitle")}
                testId="public-profile-form"
              >
                <div className="space-y-5">
                  <TextField
                    name="username"
                    label={t("account.username")}
                    hint={t("account.usernameHint")}
                    defaultValue={me.value.username ?? ""}
                    required
                    minLength={3}
                    maxLength={31}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    dir="ltr"
                  />
                  <CheckboxField
                    name="public"
                    label={t("account.makePublic")}
                    hint={t("account.makePublicHint")}
                    defaultChecked={me.value.profile_visibility === "public"}
                  />
                  <TextArea
                    name="bio"
                    label={t("account.bio")}
                    hint={t("account.bioHint")}
                    defaultValue={me.value.bio ?? ""}
                    maxLength={300}
                    rows={4}
                    dir="auto"
                  />
                  <TextField
                    name="city"
                    label={t("account.city")}
                    defaultValue={me.value.city ?? ""}
                    maxLength={80}
                    autoComplete="address-level2"
                    dir="auto"
                  />
                  <fieldset>
                    <legend className="mb-2 font-medium">{t("account.languages")}</legend>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {PROFILE_LANGUAGES.map((code) => (
                        <CheckboxField
                          key={code}
                          name={`lang_${code}`}
                          label={languageName(code, locale)}
                          defaultChecked={me.value.languages.includes(code)}
                        />
                      ))}
                    </div>
                  </fieldset>
                  <TextField
                    name="website"
                    inputMode="url"
                    autoCapitalize="none"
                    label={t("account.website")}
                    placeholder="https://"
                    defaultValue={me.value.website ?? ""}
                    maxLength={200}
                    dir="ltr"
                  />
                  <fieldset>
                    <legend className="mb-1 font-medium">{t("account.social")}</legend>
                    <p className="mb-3 text-sm text-text-muted">{t("account.socialHint")}</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {SOCIAL_NETWORKS.map((k) => (
                        <TextField
                          key={k}
                          name={`social_${k}`}
                          label={SOCIAL_LABELS[k]}
                          defaultValue={(me.value.social_links as Record<string, string | undefined>)[k] ?? ""}
                          maxLength={200}
                          placeholder="@"
                          dir="ltr"
                        />
                      ))}
                    </div>
                  </fieldset>
                </div>
                <div className="mt-6">
                  <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
                </div>
              </Form>
            </Card>
          </section>
          <section aria-labelledby="private-title" className="mb-12" data-testid="private-details">
            <h2 id="private-title" className="mb-2 text-2xl">
              {t("account.privateTitle")}
            </h2>
            <p className="mb-6 max-w-2xl text-text-muted">{t("account.privateLead")}</p>
            <Card className="max-w-2xl">
              <Form
                action={savePrivateDetailsAction}
                locale={locale}
                label={t("account.privateTitle")}
                testId="private-details-form"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    name="date_of_birth"
                    type="date"
                    label={t("account.dateOfBirth")}
                    defaultValue={me.value.date_of_birth ?? ""}
                    max={new Date().toISOString().slice(0, 10)}
                    min="1900-01-01"
                    autoComplete="bday"
                  />
                  <SelectField
                    name="gender"
                    label={t("account.gender")}
                    defaultValue={me.value.gender ?? ""}
                    placeholder={t("account.genderUnset")}
                    options={(["female", "male", "other", "prefer_not_to_say"] as const).map((g) => ({
                      value: g,
                      label: t(`account.gender_${g}`),
                    }))}
                  />
                </div>
                <div className="mt-6">
                  <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
                </div>
              </Form>
            </Card>
          </section>
        </>
      ) : null}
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

function initialsOf(name: string): string {
  const parts = name.trim().split(/[\s.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}
