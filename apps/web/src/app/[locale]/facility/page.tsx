import { newIdempotencyKey, unwrap } from "@healuxa/api-client";
import Link from "next/link";

import { openFacilityAction, registerFacilityAction } from "@/actions/facility";
import { VerificationBadge } from "@/components/domain/badges";
import { CheckboxField, SubmitButton, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { BusinessTypePicker } from "@/components/portal/BusinessTypePicker";
import { Badge, Card, EmptyState, PageHeader, Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { getSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import { getMyFacilities } from "@/lib/portal";

export default async function FacilityHome({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  // Server-side membership lookup: works on any device, no browser-held state.
  const [facilities, me] = await Promise.all([getMyFacilities(), getSession().then((sess) => (sess ? userApi().then((api) => unwrap(api.identity.GET("/auth/me"))).catch(() => null) : null))]);
  return (
    <>
      <PageHeader eyebrow={t("nav.forFacilities")} title={t("fp.title")} lead={t("fp.lead")} />
      <Section title={t("fp.myFacilities")} id="mine">
        {facilities.length === 0 ? (
          <EmptyState title={t("fp.noFacilities")} body={t("fp.noFacilitiesBody")} />
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {facilities.map((f) => (
              <Card as="li" key={f!.id} className="flex flex-col gap-2">
                <Link href={`/${locale}/facility/${f!.id}`} className="text-xl text-text">
                  {f!.name}
                </Link>
                <p className="text-sm text-text-muted">{t(`enums.facilityType.${f!.type}`)}{f!.city ? ` · ${f!.city}` : ""}</p>
                <div className="flex flex-wrap gap-2">
                  <VerificationBadge status={f!.verification_status} locale={locale} />
                  {f!.is_test ? <Badge tone="warning">{t("biz.testBadge")}</Badge> : null}
                  {f!.booking_enabled ? <Badge tone="success">{t("biz.bookingOnBadge")}</Badge> : null}
                </div>
              </Card>
            ))}
          </ul>
        )}
        <Card className="mt-6 max-w-xl">
          <Form action={openFacilityAction} locale={locale} label={t("fp.openById")} showSuccess={false}>
            <TextField name="facility_id" label={t("fp.openById")} hint={t("fp.openByIdHint")} required requiredLabel={t("common.required")} />
            <div className="mt-4">
              <SubmitButton variant="secondary" pendingLabel={t("common.loading")}>
                {t("common.open")}
              </SubmitButton>
            </div>
          </Form>
        </Card>
      </Section>
      <Section title={t("biz.registerTitle")} description={t("biz.registerLead")} id="register">
        <Card className="max-w-4xl">
          <ol className="mb-6 grid gap-2 text-sm text-text-muted sm:grid-cols-4" aria-label={t("biz.stepsLabel")}>
            {(["step1", "step2", "step3", "step4"] as const).map((k, i) => (
              <li key={k} className={`rounded-md px-3 py-2 ${i === 0 ? "bg-surface-muted font-medium text-text" : ""}`}>
                <span className="hx-ltr-nums">{i + 1}.</span> {t(`biz.${k}`)}
              </li>
            ))}
          </ol>
          <Form action={registerFacilityAction} locale={locale} label={t("biz.registerTitle")} showSuccess={false} hidden={{ idempotency_key: newIdempotencyKey("fac") }} testId="facility-register-form">
            <BusinessTypePicker locale={locale} />
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <TextField name="name" label={t("biz.officialName")} hint={t("biz.officialNameHint")} required requiredLabel={t("common.required")} maxLength={200} />
              <TextField name="city" label={t("biz.city")} required requiredLabel={t("common.required")} maxLength={100} autoComplete="address-level2" />
              <TextField
                name="contact_email"
                type="email"
                label={t("biz.contactEmail")}
                hint={t("biz.contactEmailHint")}
                required
                requiredLabel={t("common.required")}
                defaultValue={me?.email ?? ""}
                maxLength={320}
                dir="ltr"
                autoComplete="email"
              />
            </div>
            <div className="mt-5">
              <CheckboxField name="is_test" label={t("biz.testMode")} hint={t("biz.testModeHint")} />
            </div>
            <p className="mt-5 text-sm text-text-muted">{t("biz.draftNote")}</p>
            <div className="mt-6">
              <SubmitButton pendingLabel={t("common.saving")}>{t("biz.saveDraft")}</SubmitButton>
            </div>
          </Form>
        </Card>
      </Section>
    </>
  );
}
