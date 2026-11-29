import { newIdempotencyKey, type JourneyMilestone, type MedicalRecord, type RecordGrant, type Referral } from "@healuxa/api-client";
import { formatDate, type Locale } from "@healuxa/i18n";

import { respondReferralAction, shareReferralRecordsAction } from "@/actions/referrals";
import { revokeShareAction } from "@/actions/records";
import { ConfirmButton } from "@/components/forms/ConfirmButton";
import { CheckboxField, SelectField, SubmitButton } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Badge, ButtonLink, Card } from "@/components/ui/primitives";
import { getT } from "@/lib/i18n";
import { referralBookHref, referralCategoryLabel, stepLabel } from "@/lib/journey";
import { DEFAULT_EXPIRY_DAYS, EXPIRY_CHOICES } from "@/lib/records";

const TONE = { pending: "warning", accepted: "info", booked: "info", completed: "success", declined: "neutral", rejected: "neutral", cancelled: "neutral" } as const;

/**
 * One referral as the customer sees it: who referred, to whom, for what, its state on both sides,
 * and the next tap (accept / decline → book → optionally share records, revocable at any time).
 */
export function ReferralCard({
  referral,
  steps,
  records,
  grants,
  locale,
}: {
  referral: Referral;
  steps: JourneyMilestone[];
  records: MedicalRecord[];
  grants: RecordGrant[];
  locale: Locale;
}) {
  const t = getT(locale);
  const name = referral.recipient.name ?? "";
  const category = referralCategoryLabel(t, referral.service_category);
  const dependency = referral.step?.depends_on_milestone_id ? steps.find((s) => s.id === referral.step!.depends_on_milestone_id) : undefined;
  const locked = referral.step?.status === "blocked";
  const bookHref = referralBookHref(locale, referral);
  const canDecide = referral.allowed_actions.includes("customer_decision");
  const canShare = referral.allowed_actions.includes("share");
  const shares = grants.filter((g) => referral.shared_grant_ids.includes(g.id));
  const status = referral.status as keyof typeof TONE;
  return (
    <Card as="li" id={`referral-${referral.id}`} className={canDecide ? "border-primary" : undefined} data-testid="referral-card" data-status={referral.status}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium tracking-wide text-accent uppercase">{category}</p>
          <h3 className="mt-1 text-lg">{t("referrals.to", { name })}</h3>
          <p className="mt-1 text-sm text-text-muted">
            {referral.referrer.type === "concierge" ? t("referrals.fromConcierge") : t("referrals.from", { name: referral.referrer.name ?? "" })}
            {" · "}
            {t("referrals.createdOn", { date: formatDate(referral.created_at, locale) })}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={TONE[status] ?? "neutral"}>{t(`referrals.statusMine.${referral.status}`)}</Badge>
          {["pending", "accepted", "booked"].includes(referral.status) ? (
            <span className="text-xs text-text-muted">{t(`referrals.recipientStatus.${referral.recipient_status}`)}</span>
          ) : null}
        </div>
      </div>

      {referral.note ? (
        <p className="mt-3 rounded-lg bg-surface-muted p-3 text-sm">
          <span className="font-medium">{t("referrals.note")}: </span>
          {referral.note}
        </p>
      ) : null}
      {dependency && locked ? <p className="mt-3 text-sm text-text-muted">{t("journey.waitsFor", { step: stepLabel(t, dependency) })}</p> : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {canDecide ? (
          <>
            <Form action={respondReferralAction} locale={locale} label={t("referrals.accept")} className="contents" hidden={{ referral_id: referral.id, idempotency_key: newIdempotencyKey("ref") }}>
              <SubmitButton name="decision" value="accept" pendingLabel={t("common.saving")} testId="referral-accept">
                {t("referrals.accept")}
              </SubmitButton>
            </Form>
            <Form action={respondReferralAction} locale={locale} label={t("referrals.decline")} className="contents" hidden={{ referral_id: referral.id, decision: "decline" }}>
              <ConfirmButton
                trigger={t("referrals.decline")}
                title={t("referrals.declineTitle")}
                description={t("referrals.declineBody")}
                confirmLabel={t("referrals.decline")}
                cancelLabel={t("common.cancel")}
                variant="secondary"
                name="decision"
                value="decline"
                testId="referral-decline"
              />
            </Form>
          </>
        ) : null}
        {bookHref ? (
          <ButtonLink href={bookHref} data-testid="referral-book">
            {t("referrals.book", { name })}
          </ButtonLink>
        ) : null}
        {referral.status === "accepted" && locked ? <p className="text-sm text-text-muted">{t("referrals.locked")}</p> : null}
        {referral.appointment_id && referral.status === "booked" ? (
          <ButtonLink href={`/${locale}/account/bookings/${referral.appointment_id}`} variant="secondary" size="sm">
            {t("journey.viewAppointment")}
          </ButtonLink>
        ) : null}
      </div>

      {shares.length ? (
        <ul className="mt-4 space-y-2" data-testid="referral-shares">
          {shares.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                {g.status === "active"
                  ? t("referrals.sharedUntil", { count: g.record_ids.length, date: formatDate(g.expires_at, locale) })
                  : t("referrals.sharedEnded")}
              </span>
              {g.status === "active" ? (
                <Form action={revokeShareAction} locale={locale} label={t("referrals.stopSharing")} className="contents" hidden={{ grant_id: g.id }}>
                  <SubmitButton variant="ghost" pendingLabel={t("common.saving")} testId="referral-stop-sharing">
                    {t("referrals.stopSharing")}
                  </SubmitButton>
                </Form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canShare ? (
        <details className="mt-4 rounded-lg border border-border p-3" data-testid="referral-share">
          <summary className="cursor-pointer font-medium">{t("referrals.shareTitle", { name })}</summary>
          <p className="mt-2 text-sm text-text-muted">{t("referrals.shareLead")}</p>
          {records.length === 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span>{t("referrals.shareNone")}</span>
              <ButtonLink href={`/${locale}/account/records`} variant="ghost" size="sm">
                {t("referrals.addRecords")}
              </ButtonLink>
            </div>
          ) : (
            <Form action={shareReferralRecordsAction} locale={locale} label={t("referrals.shareTitle", { name })} hidden={{ referral_id: referral.id, share_key: newIdempotencyKey("share") }} className="mt-3 space-y-3">
              <fieldset className="space-y-2">
                <legend className="sr-only">{t("referrals.shareTitle", { name })}</legend>
                {records.map((r) => (
                  <CheckboxField key={r.id} name="record_ids" id={`share-${referral.id}-${r.id}`} value={r.id} label={r.title} hint={r.document_date ? formatDate(r.document_date, locale) : undefined} />
                ))}
              </fieldset>
              <SelectField
                name="expires_in_days"
                label={t("referrals.shareExpiry")}
                defaultValue={String(DEFAULT_EXPIRY_DAYS)}
                options={EXPIRY_CHOICES.map((d) => ({ value: String(d), label: t("referrals.shareDays", { days: d }) }))}
              />
              <SubmitButton pendingLabel={t("common.saving")} variant="secondary" testId="referral-share-submit">
                {t("referrals.shareButton")}
              </SubmitButton>
            </Form>
          )}
        </details>
      ) : null}
    </Card>
  );
}
