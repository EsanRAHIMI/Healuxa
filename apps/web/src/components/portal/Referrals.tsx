import { newIdempotencyKey, unwrap, type Referral, type ReferralSummary } from "@healuxa/api-client";
import { formatDate, formatDateTime, formatNumber, type Locale } from "@healuxa/i18n";

import { cancelReferralAction, createReferralAction, recipientDecisionAction } from "@/actions/referrals";
import { Panel, Stat, StatRow } from "@/components/dashboard/parts";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { ConfirmButton } from "@/components/forms/ConfirmButton";
import { SelectField, SubmitButton, TextArea } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Badge, ButtonLink, Card, EmptyState } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { searchFacilities, searchProviders } from "@/lib/catalog";
import { getT } from "@/lib/i18n";
import { REFERRAL_CATEGORIES, referralCategoryLabel } from "@/lib/journey";

export type PracticeScope = { provider_id?: string; facility_id?: string };

const TONE = { pending: "warning", accepted: "info", booked: "info", completed: "success", declined: "neutral", rejected: "neutral", cancelled: "neutral" } as const;
const REASONS = ["no_capacity", "not_offered", "customer_preference", "other"] as const;
const DAY = 86_400_000;

const shortId = (id: string) => id.slice(-6);

/** One referral as a practice sees it, with the answer it may give (incoming) or the withdrawal (outgoing). */
export function ReferralRow({ referral, direction, locale }: { referral: Referral; direction: "in" | "out"; locale: Locale }) {
  const t = getT(locale);
  const other = direction === "in" ? referral.referrer : referral.recipient;
  const otherName = other.type === "concierge" ? t("referrals.fromConcierge") : (other.name ?? "");
  const status = referral.status as keyof typeof TONE;
  return (
    <li className="rounded-lg border border-border p-4" data-testid={`referral-${direction}`} data-status={referral.status}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {referralCategoryLabel(t, referral.service_category)} · {direction === "in" ? t("referrals.from", { name: otherName }) : t("referrals.to", { name: otherName })}
          </p>
          <p className="mt-1 text-sm text-text-muted">
            <span className="hx-ltr-nums">{t("referrals.portal.customer", { id: shortId(referral.user_id) })}</span>
            {" · "}
            {t("referrals.createdOn", { date: formatDate(referral.created_at, locale) })}
            {referral.step?.scheduled_at ? ` · ${formatDateTime(referral.step.scheduled_at, locale, { dateStyle: "medium", timeStyle: "short" })}` : null}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={TONE[status] ?? "neutral"}>{t(`referrals.status.${referral.status}`)}</Badge>
          <span className="text-xs text-text-muted">{t(`referrals.recipientStatus.${referral.recipient_status}`)}</span>
        </div>
      </div>
      {referral.note ? (
        <p className="mt-2 text-sm">
          <span className="font-medium">{t("referrals.note")}: </span>
          {referral.note}
        </p>
      ) : null}
      {direction === "in" && referral.shared_grant_ids.length ? (
        <p className="mt-2 text-sm">
          <ButtonLink href={`/${locale}/${referral.recipient.type === "provider" ? "provider" : `facility/${referral.recipient.id}`}/shared`} variant="ghost" size="sm">
            {t("referrals.portal.sharedRecords")}
          </ButtonLink>
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        {referral.allowed_actions.includes("recipient_decision") ? (
          <>
            <Form action={recipientDecisionAction} locale={locale} label={t("referrals.portal.acceptRecipient")} className="contents" hidden={{ referral_id: referral.id }}>
              <SubmitButton name="decision" value="accept" pendingLabel={t("common.saving")} testId="referral-recipient-accept">
                {t("referrals.portal.acceptRecipient")}
              </SubmitButton>
            </Form>
            <Form action={recipientDecisionAction} locale={locale} label={t("referrals.portal.declineRecipient")} className="flex flex-wrap items-end gap-2" hidden={{ referral_id: referral.id }}>
              <SelectField name="reason" label={t("referrals.portal.reason")} options={REASONS.map((r) => ({ value: r, label: t(`referrals.portal.reasons.${r}`) }))} />
              <ConfirmButton
                trigger={t("referrals.portal.declineRecipient")}
                title={t("referrals.portal.declineTitle")}
                description={t("referrals.portal.declineBody")}
                confirmLabel={t("referrals.portal.declineRecipient")}
                cancelLabel={t("common.cancel")}
                variant="secondary"
                name="decision"
                value="decline"
                testId="referral-recipient-decline"
              />
            </Form>
          </>
        ) : null}
        {direction === "out" && referral.allowed_actions.includes("cancel") ? (
          <Form action={cancelReferralAction} locale={locale} label={t("referrals.portal.cancel")} className="contents" hidden={{ referral_id: referral.id }}>
            <ConfirmButton
              trigger={t("referrals.portal.cancel")}
              title={t("referrals.portal.cancelTitle")}
              description={t("referrals.portal.cancelBody")}
              confirmLabel={t("referrals.portal.cancel")}
              cancelLabel={t("common.cancel")}
              variant="secondary"
              testId="referral-cancel"
            />
          </Form>
        ) : null}
      </div>
    </li>
  );
}

async function loadReferrals(scope: PracticeScope, limit: number, state: "open" | "all") {
  const api = await userApi();
  const [summary, incoming, outgoing] = await Promise.all([
    unwrap(api.transformation.GET("/referrals/summary", { params: { query: scope } })),
    unwrap(api.transformation.GET("/referrals", { params: { query: { ...scope, view: "incoming", state, limit } } })),
    unwrap(api.transformation.GET("/referrals", { params: { query: { ...scope, view: "outgoing", state, limit } } })),
  ]);
  return { summary, incoming: incoming.data, outgoing: outgoing.data };
}

function SummaryStats({ summary, locale }: { summary: ReferralSummary; locale: Locale }) {
  const t = getT(locale);
  return (
    <StatRow>
      <Stat label={t("referrals.portal.toAnswer")} value={formatNumber(summary.incoming_needs_action, locale)} tone={summary.incoming_needs_action ? "attention" : "default"} />
      <Stat label={t("referrals.portal.awaitingCustomer")} value={formatNumber(summary.outgoing_awaiting_customer, locale)} />
      <Stat label={t("referrals.portal.outOpen")} value={formatNumber(summary.outgoing_open, locale)} />
      <Stat label={t("referrals.portal.followUps")} value={formatNumber(summary.follow_ups_due, locale)} tone={summary.follow_ups_due ? "attention" : "default"} />
    </StatRow>
  );
}

/** Dashboard block: needs-action counts and the latest open referrals in and out. */
export async function ReferralsPanel({ scope, locale, href }: { scope: PracticeScope; locale: Locale; href: string }) {
  const t = getT(locale);
  const data = await settle(() => loadReferrals(scope, 5, "open"));
  if (!data.ok) return <ServiceError error={data.error} locale={locale} />;
  const { summary, incoming, outgoing } = data.value;
  return (
    <section aria-label={t("referrals.portal.pageTitle")} className="space-y-6" data-testid="dash-referrals">
      <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
        <SummaryStats summary={summary} locale={locale} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel id="referrals-in" title={t("referrals.portal.inTitle")} href={href} linkLabel={t("referrals.portal.openAll")}>
          {incoming.length ? (
            <ul className="space-y-3">
              {incoming.map((r) => (
                <ReferralRow key={r.id} referral={r} direction="in" locale={locale} />
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">{t("referrals.portal.noneIn")}</p>
          )}
        </Panel>
        <Panel id="referrals-out" title={t("referrals.portal.outTitle")} href={href} linkLabel={t("referrals.portal.openAll")}>
          {outgoing.length ? (
            <ul className="space-y-3">
              {outgoing.map((r) => (
                <ReferralRow key={r.id} referral={r} direction="out" locale={locale} />
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">{t("referrals.portal.noneOut")}</p>
          )}
        </Panel>
      </div>
    </section>
  );
}

/** Refer a customer this practice saw (an appointment linked to their journey) to another practice. */
async function NewReferralForm({ scope, locale, returnTo, outgoing }: { scope: PracticeScope; locale: Locale; returnTo: string; outgoing: Referral[] }) {
  const t = getT(locale);
  const api = await userApi();
  const now = new Date().getTime();
  const [appointments, facilities, providers] = await Promise.all([
    unwrap(
      api.appointment.GET("/appointments", {
        params: { query: { ...scope, from: new Date(now - 90 * DAY).toISOString(), to: new Date(now + 30 * DAY).toISOString(), sort: "-scheduled_at", limit: 100 } },
      }),
    ).then((p) => p.data.filter((a) => a.milestone_id && ["confirmed", "checked_in", "completed"].includes(a.status))),
    searchFacilities({ limit: 50 }).then((p) => p.data).catch(() => []),
    searchProviders({ limit: 50 }).then((p) => p.data).catch(() => []),
  ]);
  const self = scope.provider_id ? `provider:${scope.provider_id}` : `facility:${scope.facility_id}`;
  const named = [
    ...facilities.map((f) => ({ value: `facility:${f.id}`, label: f.name })),
    ...providers.map((p) => ({ value: `provider:${p.id}`, label: p.display_name })),
  ].filter((o) => o.value !== self);
  // Two practices can share a name: tell them apart by a short reference.
  const counts = new Map<string, number>();
  for (const o of named) counts.set(o.label, (counts.get(o.label) ?? 0) + 1);
  const recipients = named.map((o) => ((counts.get(o.label) ?? 0) > 1 ? { ...o, label: `${o.label} · ${shortId(o.value.split(":")[1]!)}` } : o));
  const waiting = outgoing.filter((r) => r.step && ["pending", "blocked", "scheduled"].includes(r.step.status));
  if (!appointments.length) return <EmptyState title={t("referrals.portal.newTitle")} body={t("referrals.portal.noAppointments")} />;
  return (
    <Card>
      <h2 className="text-xl">{t("referrals.portal.newTitle")}</h2>
      <p className="mt-1 mb-4 text-sm text-text-muted">{t("referrals.portal.newLead")}</p>
      <Form
        action={createReferralAction}
        locale={locale}
        label={t("referrals.portal.newTitle")}
        hidden={{ referrer: self, return_to: returnTo, idempotency_key: newIdempotencyKey("refer") }}
        className="grid gap-4 md:grid-cols-2"
        testId="referral-new-form"
      >
        <SelectField
          name="appointment_id"
          label={t("referrals.portal.fromAppointment")}
          required
          requiredLabel={t("common.required")}
          placeholder={t("referrals.portal.pick")}
          options={appointments.map((a) => ({
            value: a.id,
            label: `${t("referrals.portal.customer", { id: shortId(a.user_id) })} · ${formatDateTime(a.scheduled_at, locale, { dateStyle: "medium", timeStyle: "short" })}${a.service_name ? ` · ${a.service_name}` : ""}`,
          }))}
        />
        <SelectField name="recipient" label={t("referrals.portal.recipient")} required requiredLabel={t("common.required")} placeholder={t("referrals.portal.pick")} options={recipients} />
        <SelectField
          name="service_category"
          label={t("referrals.portal.categoryLabel")}
          required
          requiredLabel={t("common.required")}
          placeholder={t("referrals.portal.pick")}
          options={REFERRAL_CATEGORIES.map((c) => ({ value: c, label: t(`referrals.category.${c}`) }))}
        />
        <SelectField
          name="depends_on_milestone_id"
          label={t("referrals.portal.dependsOn")}
          placeholder={t("referrals.portal.dependsNone")}
          options={waiting.map((r) => ({
            value: r.step!.milestone_id,
            label: `${t("referrals.portal.dependsOption", { category: referralCategoryLabel(t, r.service_category), name: r.recipient.name ?? "" })} · ${t("referrals.portal.customer", { id: shortId(r.user_id) })}`,
          }))}
        />
        <TextArea name="note" label={t("referrals.portal.noteLabel")} hint={t("referrals.portal.noteHint")} maxLength={500} rows={2} className="md:col-span-2" />
        <div className="md:col-span-2">
          <SubmitButton pendingLabel={t("common.saving")} testId="referral-new-submit">
            {t("referrals.portal.submit")}
          </SubmitButton>
        </div>
      </Form>
    </Card>
  );
}

/** Full referrals page for a practice: counts, new referral, and every referral in and out. */
export async function ReferralsPage({ scope, locale, path }: { scope: PracticeScope; locale: Locale; path: string }) {
  const t = getT(locale);
  const data = await settle(() => loadReferrals(scope, 50, "all"));
  if (!data.ok) return <ServiceError error={data.error} locale={locale} />;
  const { summary, incoming, outgoing } = data.value;
  return (
    <div className="space-y-6" data-testid="referrals-page">
      <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
        <SummaryStats summary={summary} locale={locale} />
      </div>
      <NewReferralForm scope={scope} locale={locale} returnTo={path} outgoing={outgoing} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel id="referrals-in" title={t("referrals.portal.inTitle")}>
          {incoming.length ? (
            <ul className="space-y-3">
              {incoming.map((r) => (
                <ReferralRow key={r.id} referral={r} direction="in" locale={locale} />
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">{t("referrals.portal.noneIn")}</p>
          )}
        </Panel>
        <Panel id="referrals-out" title={t("referrals.portal.outTitle")}>
          {outgoing.length ? (
            <ul className="space-y-3">
              {outgoing.map((r) => (
                <ReferralRow key={r.id} referral={r} direction="out" locale={locale} />
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">{t("referrals.portal.noneOut")}</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
