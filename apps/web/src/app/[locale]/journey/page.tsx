import { newIdempotencyKey } from "@healuxa/api-client";
import type { Metadata } from "next";

import { closeJourneyAction, startJourneyAction } from "@/actions/journey";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { ConfirmButton } from "@/components/forms/ConfirmButton";
import { CheckboxField, SubmitButton } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { AutoRefresh } from "@/components/journey/AutoRefresh";
import {
  JourneyTimeline,
  stepHref,
} from "@/components/journey/JourneyTimeline";
import { ReferralCard } from "@/components/journey/ReferralCard";
import { LiveRefresh } from "@/components/live/LiveRefresh";
import {
  Alert,
  Badge,
  ButtonLink,
  Card,
  PageHeader,
  Section,
} from "@/components/ui/primitives";
import { getSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import {
  GOAL_CODES,
  isGoalCode,
  referralBookHref,
  referralCategoryLabel,
  stepLabel,
} from "@/lib/journey";
import { loadJourney } from "@/lib/journey-server";
import { listMyGrants, listMyRecords } from "@/lib/records";
import { qp } from "@/lib/query";
import { privateMetadata } from "@/lib/seo";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  return privateMetadata(locale, getT(locale)("journey.title"));
}

/**
 * The customer's journey: pick goals, then follow one plan from intake through consultation, care
 * and follow-up. Plan data comes from transformation-engine; nothing here is computed client-side.
 */
export default async function JourneyPage({ params, searchParams }: Props) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const session = await getSession();
  const header = (
    <PageHeader
      eyebrow={t("journey.eyebrow")}
      title={t("journey.title")}
      lead={t("journey.lead")}
    />
  );
  const note = (
    <p className="mb-8 max-w-3xl text-sm text-text-muted">
      {t("journey.coordinationNote")}
    </p>
  );

  if (!session) {
    return (
      <div className="hx-container py-12">
        {header}
        {note}
        <Card className="max-w-xl">
          <h2 className="text-xl">{t("journey.signedOutTitle")}</h2>
          <p className="mt-2 text-text-muted">{t("journey.signedOutBody")}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <ButtonLink
              href={`/${locale}/login?next=${encodeURIComponent(`/${locale}/journey`)}`}
            >
              {t("auth.signIn")}
            </ButtonLink>
            <ButtonLink href={`/${locale}/register`} variant="secondary">
              {t("auth.signUp")}
            </ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  const res = await settle(() => loadJourney(session.userId));
  if (!res.ok) {
    return (
      <div className="hx-container py-12">
        {header}
        <ServiceError error={res.error} locale={locale} />
      </div>
    );
  }

  if (!res.value) {
    return (
      <div className="hx-container py-12">
        {header}
        {note}
        <Section
          title={t("journey.chooseTitle")}
          description={t("journey.chooseLead")}
          id="goals"
        >
          <Form
            action={startJourneyAction}
            locale={locale}
            label={t("journey.chooseTitle")}
            showSuccess={false}
            hidden={{ idempotency_key: newIdempotencyKey("journey") }}
            testId="journey-start-form"
          >
            <fieldset>
              <legend className="sr-only">{t("journey.goalsLegend")}</legend>
              <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {GOAL_CODES.map((goal) => (
                  <Card
                    as="li"
                    key={goal}
                    className="has-[:checked]:border-primary has-[:checked]:bg-primary-soft"
                  >
                    <CheckboxField
                      name="goals"
                      id={`goal-${goal}`}
                      value={goal}
                      label={t(`journey.goal.${goal}`)}
                      hint={t(`journey.goalBody.${goal}`)}
                      data-testid={`goal-${goal}`}
                    />
                  </Card>
                ))}
              </ul>
            </fieldset>
            <div className="mt-6">
              <SubmitButton
                pendingLabel={t("journey.starting")}
                testId="journey-start"
              >
                {t("journey.startButton")}
              </SubmitButton>
            </div>
          </Form>
        </Section>
      </div>
    );
  }

  const { journey, phases } = res.value;
  // In the order they were made, like the plan (the API lists newest first).
  const referrals = [...res.value.referrals].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
  const steps = phases.flatMap((p) => p.milestones);
  // Cancelled steps (declined or withdrawn referrals) do not count towards progress.
  const counted = steps.filter((s) => s.status !== "cancelled");
  const done = counted.filter((s) => s.status === "completed").length;
  const toReview = referrals.find((r) =>
    r.allowed_actions.includes("customer_decision"),
  );
  const toBook = referrals.find((r) => referralBookHref(locale, r));
  const shown = referrals.filter(
    (r) =>
      ["pending", "accepted", "booked"].includes(r.status) ||
      r.allowed_actions.length > 0 ||
      r.shared_grant_ids.length > 0,
  );
  // Records and grants only matter when a referral can be shared with; a failure hides sharing, not the journey.
  const needsRecords = shown.some(
    (r) => r.allowed_actions.includes("share") || r.shared_grant_ids.length > 0,
  );
  const [records, grants] = needsRecords
    ? await Promise.all([
        listMyRecords()
          .then((l) => l.data)
          .catch(() => []),
        listMyGrants().catch(() => []),
      ])
    : [[], []];
  const current = phases.find((p) => p.status === "in_progress");
  const next = current?.milestones.find(
    (s) => s.status === "pending" && s.code !== "referral",
  );
  const nextHref = next ? stepHref(locale, next) : null;
  const intake = steps.find((s) => s.code === "intake_assessment");
  const updating =
    qp(await searchParams, "updated") === "1" && intake?.status !== "completed";

  return (
    <div className="hx-container py-12">
      {header}
      <div className="-mt-4 mb-6 flex justify-end">
        <LiveRefresh label={t("live.on")} />
      </div>
      {updating ? (
        <>
          <AutoRefresh />
          <Alert tone="success" role="status" className="mb-6 max-w-3xl">
            {t("journey.updating")}
          </Alert>
        </>
      ) : null}
      <div className="grid gap-8 lg:grid-cols-[2fr_1fr]">
        <div>
          {shown.length ? (
            <section
              aria-labelledby="referrals-title"
              className="mb-10"
              data-testid="journey-referrals"
            >
              <h2 id="referrals-title" className="text-2xl">
                {t("referrals.journeyTitle")}
              </h2>
              <p className="mt-1 mb-4 text-sm text-text-muted">
                {t("referrals.journeyLead")}
              </p>
              <ul className="space-y-4">
                {shown.map((r) => (
                  <ReferralCard
                    key={r.id}
                    referral={r}
                    steps={steps}
                    records={records}
                    grants={grants}
                    locale={locale}
                  />
                ))}
              </ul>
            </section>
          ) : null}
          <section aria-labelledby="plan-title">
            <h2 id="plan-title" className="mb-4 text-2xl">
              {t("journey.timelineTitle")}
            </h2>
            <JourneyTimeline
              journey={journey}
              phases={phases}
              updating={updating}
              locale={locale}
            />
          </section>
        </div>
        <aside className="space-y-6">
          <Card data-testid="journey-summary">
            <h2 className="text-lg">{t("journey.yourGoals")}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {(journey.primary_goals ?? []).map((goal) => (
                <li key={goal}>
                  <Badge tone="accent">
                    {isGoalCode(goal) ? t(`journey.goal.${goal}`) : goal}
                  </Badge>
                </li>
              ))}
            </ul>
            <p className="mt-5 text-sm font-medium" id="journey-progress-label">
              {t("journey.progress", { done, total: counted.length })}
            </p>
            <div
              role="progressbar"
              aria-labelledby="journey-progress-label"
              aria-valuemin={0}
              aria-valuemax={counted.length}
              aria-valuenow={done}
              className="mt-2 h-2 overflow-hidden rounded-full bg-surface-muted"
            >
              <div
                className="h-full rounded-full bg-primary"
                style={{
                  inlineSize: `${counted.length ? Math.round((done / counted.length) * 100) : 0}%`,
                }}
              />
            </div>
          </Card>
          {toReview ? (
            <Card className="border-primary" data-testid="journey-next">
              <p className="text-sm font-medium tracking-wide text-accent uppercase">
                {t("journey.nextTitle")}
              </p>
              <p className="mt-2 text-lg font-medium">
                {referralCategoryLabel(t, toReview.service_category)} —{" "}
                {toReview.recipient.name}
              </p>
              <div className="mt-4">
                <ButtonLink href={`#referral-${toReview.id}`}>
                  {t("journey.reviewReferral")}
                </ButtonLink>
              </div>
            </Card>
          ) : toBook ? (
            <Card className="border-primary" data-testid="journey-next">
              <p className="text-sm font-medium tracking-wide text-accent uppercase">
                {t("journey.nextTitle")}
              </p>
              <p className="mt-2 text-lg font-medium">
                {referralCategoryLabel(t, toBook.service_category)} —{" "}
                {toBook.recipient.name}
              </p>
              <div className="mt-4">
                <ButtonLink href={referralBookHref(locale, toBook)!}>
                  {t("referrals.book", { name: toBook.recipient.name ?? "" })}
                </ButtonLink>
              </div>
            </Card>
          ) : next && !(updating && next.code === "intake_assessment") ? (
            <Card className="border-primary" data-testid="journey-next">
              <p className="text-sm font-medium tracking-wide text-accent uppercase">
                {t("journey.nextTitle")}
              </p>
              <p className="mt-2 text-lg font-medium">{stepLabel(t, next)}</p>
              {nextHref ? (
                <div className="mt-4">
                  <ButtonLink href={nextHref}>
                    {next.code === "intake_assessment"
                      ? t("journey.answerQuestions")
                      : t("journey.findProviders")}
                  </ButtonLink>
                </div>
              ) : null}
            </Card>
          ) : null}
          {counted.length > 0 && done === counted.length ? (
            <Alert
              tone="success"
              role="status"
              title={t("journey.allDoneTitle")}
            >
              {t("journey.allDoneBody")}
            </Alert>
          ) : null}
          <ButtonLink
            href={`/${locale}/assistant`}
            variant="secondary"
            data-testid="journey-ask-assistant"
          >
            {t("assistant.askLink")}
          </ButtonLink>
          <p className="text-sm text-text-muted">
            {t("journey.coordinationNote")}
          </p>
          <Card className="bg-surface-muted shadow-none">
            <h2 className="text-lg">{t("journey.endTitle")}</h2>
            <p className="mt-2 text-sm text-text-muted">
              {t("journey.endLead")}
            </p>
            <div className="mt-4">
              <Form
                action={closeJourneyAction}
                locale={locale}
                label={t("journey.endTitle")}
                showSuccess={false}
                hidden={{ journey_id: journey.id! }}
                testId="journey-end-form"
              >
                <ConfirmButton
                  trigger={t("journey.endButton")}
                  title={t("journey.endTitle")}
                  description={t("journey.endConfirmBody")}
                  confirmLabel={t("journey.endButton")}
                  cancelLabel={t("common.cancel")}
                  testId="journey-end"
                />
              </Form>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
