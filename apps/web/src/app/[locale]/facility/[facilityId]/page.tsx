import { unwrap, type Facility } from "@healuxa/api-client";
import Link from "next/link";
import { notFound } from "next/navigation";

import { setBookingAction, submitFacilityAction, updateFacilityAction } from "@/actions/facility";
import { AutoSave } from "@/components/forms/AutoSave";
import { ContentLicenseField } from "@/components/forms/ContentLicenseField";
import { CheckboxField, SubmitButton, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { FacilityFields } from "@/components/portal/FacilityFields";
import { PracticeDashboard } from "@/components/portal/PracticeDashboard";
import { Alert, ButtonLink, Card, Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { getCsrfToken } from "@/lib/csrf";
import { getT, resolveLocale } from "@/lib/i18n";
import { getFacilityAs } from "@/lib/portal";

type Step = { key: string; done: boolean; current: boolean; href?: string };

/**
 * Facility home: where it stands (draft → in review → published → bookings) and the next action, the
 * practice dashboard once verified, and the profile editor.
 */
export default async function FacilityOverview({ params, searchParams }: { params: Promise<{ locale: string; facilityId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const { facilityId } = await params;
  const t = getT(locale);
  const facility = await getFacilityAs(facilityId);
  if (!facility) notFound();
  const sp = await searchParams;
  const csrf = await getCsrfToken();
  const api = await userApi();
  const branches = await unwrap(api.provider.GET("/facilities/{facility_id}/branches", { params: { path: { facility_id: facility.id } } }))
    .then((r) => r.data)
    .catch(() => []);
  const isAdmin = facility.my_role === "facility_admin" || facility.my_role == null;
  const vs = facility.verification_status;
  const editable = ["unverified", "draft", "changes_requested", "rejected"].includes(vs);
  const profileDone = Object.values(facility.description ?? {}).some((v) => v?.trim()) && !!facility.contact_email;
  const base = `/${locale}/facility/${facility.id}`;
  const steps: Step[] = [
    { key: "step1", done: true, current: false },
    { key: "step2", done: profileDone && branches.length > 0, current: editable && !(profileDone && branches.length > 0), href: "#profile-title" },
    { key: "step3", done: !editable, current: editable && profileDone && branches.length > 0, href: "#submit-title" },
    { key: "step4", done: vs === "verified" && !!facility.booking_enabled, current: vs === "verified" && !facility.booking_enabled, href: "#booking-title" },
  ];

  return (
    <>
      {sp.created === "1" ? <Alert tone="success" role="status" className="mb-6" title={t("biz.draftSaved")}>{t("biz.draftSavedBody")}</Alert> : null}
      {sp.joined === "1" ? <Alert tone="success" role="status" className="mb-6" title={t("biz.joined")} /> : null}
      {facility.is_test ? <Alert tone="warning" className="mb-6" title={t("biz.testBadge")}>{t("biz.testModeHint")}</Alert> : null}

      <StatusPanel facility={facility} locale={locale} branchesHref={`${base}/branches`} hasBranch={branches.length > 0} profileDone={profileDone} />

      <ol className="mb-8 grid gap-2 sm:grid-cols-4" aria-label={t("biz.stepsLabel")} data-testid="onboarding-steps">
        {steps.map((s, i) => (
          <li
            key={s.key}
            aria-current={s.current ? "step" : undefined}
            className={`rounded-md border px-3 py-2 text-sm ${s.current ? "border-[var(--hx-button-primary-bg)] font-medium" : "border-border"} ${s.done ? "bg-surface-muted" : ""}`}
          >
            <span className="hx-ltr-nums">{s.done ? "✓" : `${i + 1}.`}</span> {s.href && !s.done ? <a href={s.href}>{t(`biz.${s.key}`)}</a> : t(`biz.${s.key}`)}
          </li>
        ))}
      </ol>

      {vs === "verified" ? (
        <div className="mb-8">
          <PracticeDashboard scope={{ facility_id: facility.id }} locale={locale} calendarHref={`${base}/bookings`} referralsHref={`${base}/referrals`} />
        </div>
      ) : null}

      {vs === "verified" && isAdmin ? (
        <Section title={t("biz.bookingTitle")} id="booking">
          <Card className="max-w-2xl">
            {facility.is_test ? (
              <p className="text-sm text-text-muted">{t("biz.bookingTest")}</p>
            ) : (
              <Form key={String(facility.booking_enabled)} action={setBookingAction} locale={locale} hidden={{ facility_id: facility.id }} label={t("biz.bookingTitle")}>
                <CheckboxField name="booking_enabled" label={t("biz.bookingToggle")} hint={t("biz.bookingHint")} defaultChecked={!!facility.booking_enabled} />
                <div className="mt-4">
                  <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
                </div>
              </Form>
            )}
          </Card>
        </Section>
      ) : null}

      <Section title={t("biz.profileTitle")} description={t("biz.profileLead")} id="profile">
        <Card className="max-w-4xl">
          <Form key={JSON.stringify(facility)} action={updateFacilityAction} locale={locale} label={t("fp.details")} hidden={{ facility_id: facility.id }}>
            <div className="mb-5 grid gap-5 sm:grid-cols-2">
              <TextField name="city" label={t("biz.city")} maxLength={100} defaultValue={facility.city ?? ""} />
              <TextField name="contact_email" type="email" label={t("biz.contactEmail")} hint={t("biz.contactEmailHint")} maxLength={320} defaultValue={facility.contact_email ?? ""} dir="ltr" />
              <TextField name="public_email" type="email" label={t("biz.publicEmail")} hint={t("biz.publicEmailHint")} maxLength={320} defaultValue={facility.public_email ?? ""} dir="ltr" />
            </div>
            <FacilityFields locale={locale} facility={facility} csrf={csrf} />
            {/* Sticky on phones so "Save" is always reachable; auto-saves a few seconds after typing stops. */}
            <div className="sticky bottom-[calc(3.875rem+env(safe-area-inset-bottom))] z-20 -mx-5 mt-6 flex flex-wrap items-center gap-4 border-t border-border bg-surface px-5 py-3 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
              <SubmitButton pendingLabel={t("common.saving")}>{t("biz.saveContinue")}</SubmitButton>
              <AutoSave idleLabel={t("biz.autosaveIdle")} pendingLabel={t("biz.autosavePending")} savedLabel={t("biz.autosaveSaved")} />
            </div>
          </Form>
          <p className="mt-4 text-sm">
            <Link href={`${base}/branches`}>{branches.length ? t("biz.manageBranches", { count: String(branches.length) }) : t("biz.addBranch")}</Link>
          </p>
        </Card>
      </Section>

      {editable && isAdmin ? (
        <Section title={t("biz.submitTitle")} description={t("biz.submitLead")} id="submit">
          <Card className="max-w-2xl">
            <Form action={submitFacilityAction} locale={locale} hidden={{ facility_id: facility.id }} label={t("biz.submitTitle")} testId="submit-form">
              <div className="grid gap-5 sm:grid-cols-2">
                <TextField name="license_authority" label={t("fp.licenceAuthority")} hint={t("pp.authorityHint")} maxLength={64} defaultValue={facility.license_authority ?? ""} />
                <TextField name="license_number" label={t("fp.licenceNumber")} maxLength={64} defaultValue={facility.license_number ?? ""} dir="ltr" />
              </div>
              <ContentLicenseField locale={locale} />
              <div className="mt-6">
                <SubmitButton pendingLabel={t("pp.submitting")}>{t("biz.submit")}</SubmitButton>
              </div>
            </Form>
          </Card>
        </Section>
      ) : null}
    </>
  );
}

/** Where the facility stands and the one thing to do next. */
function StatusPanel({ facility, locale, branchesHref, hasBranch, profileDone }: { facility: Facility; locale: Parameters<typeof getT>[0]; branchesHref: string; hasBranch: boolean; profileDone: boolean }) {
  const t = getT(locale);
  const vs = facility.verification_status;
  let tone: "info" | "warning" | "success" | "danger" = "info";
  let title = "";
  let body = "";
  let action: { href: string; label: string } | null = null;
  if (vs === "changes_requested") {
    tone = "warning";
    title = t("biz.st_changes");
    body = facility.review_note ?? "";
    action = { href: "#profile-title", label: t("biz.fixAndResubmit") };
  } else if (vs === "rejected") {
    tone = "danger";
    title = t("biz.st_rejected");
    body = facility.review_note ?? "";
  } else if (vs === "under_review") {
    title = t("biz.st_review");
    body = t("biz.st_reviewBody");
  } else if (vs === "verified") {
    tone = "success";
    title = facility.booking_enabled ? t("biz.st_live") : t("biz.st_publishedNoBooking");
    body = facility.booking_enabled ? t("biz.st_liveBody") : t("biz.st_publishedNoBookingBody");
    if (!facility.booking_enabled && !facility.is_test) action = { href: "#booking-title", label: t("biz.turnOnBooking") };
  } else if (!profileDone) {
    title = t("biz.st_draft");
    body = t("biz.st_needProfile");
    action = { href: "#profile-title", label: t("biz.completeProfile") };
  } else if (!hasBranch) {
    title = t("biz.st_draft");
    body = t("biz.st_needBranch");
    action = { href: branchesHref, label: t("biz.addBranch") };
  } else {
    title = t("biz.st_draft");
    body = t("biz.st_readyToSubmit");
    action = { href: "#submit-title", label: t("biz.submit") };
  }
  return (
    <Alert tone={tone} className="mb-6" title={title} data-testid="status-panel">
      {body ? <p>{body}</p> : null}
      {facility.review_fields?.length ? (
        <p className="mt-1">
          {t("biz.fieldsToFix")}: {(facility.review_fields ?? []).map((f) => t(`biz.field_${f}`)).join("، ")}
        </p>
      ) : null}
      {action ? (
        <p className="mt-3">
          <ButtonLink href={action.href} size="sm">
            {action.label}
          </ButtonLink>
        </p>
      ) : null}
    </Alert>
  );
}
