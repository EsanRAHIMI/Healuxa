import type { AdminFacilityRow, AdminProviderRow } from "@healuxa/api-client";
import { formatDate, type Locale } from "@healuxa/i18n";
import Link from "next/link";

import { facilityDecisionAction, inviteOwnerAction, providerDecisionAction, revokeOwnerInviteAction } from "@/actions/admin";
import { CheckboxField, SelectField, SubmitButton, TextArea, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Badge } from "@/components/ui/primitives";
import { getT } from "@/lib/i18n";

const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;
const AUTHORITIES = ["DHA", "DOH", "MOHAP"] as const;
const FIX_FIELDS = ["license_number", "license_authority", "name", "description", "contact_email", "branches"] as const;

/** Status of a doctor or business as one coloured badge: live, waiting, rejected, suspended… */
export function LiveBadge({ status, verification, locale }: { status: string; verification: string; locale: Locale }) {
  const t = getT(locale);
  if (status === "active" && verification === "verified") return <Badge tone="success">{t("hub.live")}</Badge>;
  if (status === "suspended" || status === "offboarded") return <Badge tone="danger">{t(`enums.providerStatus.${status}`)}</Badge>;
  if (verification === "rejected") return <Badge tone="danger">{t("enums.verificationStatus.rejected")}</Badge>;
  return <Badge tone="warning">{t(`enums.verificationStatus.${verification}`)}</Badge>;
}

/** Approve (and activate) or reject a doctor without leaving the list. */
export function ProviderQuickActions({ row, locale }: { row: AdminProviderRow; locale: Locale }) {
  const t = getT(locale);
  if (!row.needs) return null;
  return (
    <div className="space-y-2" data-testid="provider-quick">
      <Form action={providerDecisionAction} locale={locale} hidden={{ provider_id: row.id, decision: "approve" }} label={t("hub.approveDoctor")}>
        {row.needs === "add_licence" ? (
          <div className="mb-2 grid grid-cols-[6rem_1fr] gap-2">
            <SelectField name="licence_authority" label={t("hub.authority")} options={AUTHORITIES.map((a) => ({ value: a, label: a }))} />
            <TextField name="licence_number" label={t("hub.licenceNumber")} hint={t("hub.licenceNumberHint")} required maxLength={64} dir="ltr" />
          </div>
        ) : null}
        <SubmitButton size="sm" pendingLabel={t("common.saving")}>
          {t("hub.approveDoctor")}
        </SubmitButton>
      </Form>
      {row.status !== "active" ? (
        <details>
          <summary className="cursor-pointer text-sm text-text-muted">{t("hub.reject")}</summary>
          <Form action={providerDecisionAction} locale={locale} hidden={{ provider_id: row.id, decision: "reject" }} label={t("hub.reject")}>
            <TextArea name="note" label={t("hub.reason")} required rows={2} maxLength={1000} className="mt-2" />
            <SubmitButton size="sm" variant="danger" pendingLabel={t("common.saving")} className="mt-2">
              {t("hub.reject")}
            </SubmitButton>
          </Form>
        </details>
      ) : null}
    </div>
  );
}

/** Approve, reject or ask a business for changes without leaving the list. */
export function FacilityQuickActions({ row, locale }: { row: AdminFacilityRow; locale: Locale }) {
  const t = getT(locale);
  if (!row.needs) return null;
  return (
    <div className="space-y-2" data-testid="facility-quick">
      <Form action={facilityDecisionAction} locale={locale} hidden={{ facility_id: row.id, decision: "approve" }} label={t("hub.approveBusiness")}>
        <SubmitButton size="sm" pendingLabel={t("common.saving")}>
          {t("hub.approveBusiness")}
        </SubmitButton>
      </Form>
      <details>
        <summary className="cursor-pointer text-sm text-text-muted">{t("hub.rejectOrChanges")}</summary>
        <Form action={facilityDecisionAction} locale={locale} hidden={{ facility_id: row.id }} label={t("hub.rejectOrChanges")}>
          <TextArea name="note" label={t("hub.reason")} required rows={2} maxLength={1000} className="mt-2" />
          <fieldset className="mt-2 grid grid-cols-2 gap-1">
            <legend className="mb-1 text-sm text-text-muted">{t("biz.fieldsToFix")}</legend>
            {FIX_FIELDS.map((k) => (
              <CheckboxField key={k} name="fields" value={k} label={t(`biz.field_${k}`)} />
            ))}
          </fieldset>
          <div className="mt-2 flex flex-wrap gap-2">
            <SubmitButton size="sm" variant="secondary" name="decision" value="request_changes" pendingLabel={t("common.saving")}>
              {t("biz.requestChanges")}
            </SubmitButton>
            <SubmitButton size="sm" variant="danger" name="decision" value="reject" pendingLabel={t("common.saving")}>
              {t("hub.reject")}
            </SubmitButton>
          </div>
        </Form>
      </details>
    </div>
  );
}

/** One doctor: name, specialty, businesses, licence state — and the next action. */
export function ProviderLine({ row, locale, base }: { row: AdminProviderRow; locale: Locale; base: string }) {
  const t = getT(locale);
  const facts = [
    row.specialties.slice(0, 2).join("، ") || t(`enums.providerType.${row.type}`),
    row.businesses.length ? row.businesses.slice(0, 2).join("، ") + (row.businesses.length > 2 ? ` +${row.businesses.length - 2}` : "") : t("hub.noBusiness"),
    row.licence_verified ? t("hub.licenceOk") : row.licences_submitted ? t("hub.licenceWaiting", { count: String(row.licences_submitted) }) : t("hub.licenceNone"),
    t("hub.joined", { date: formatDate(row.created_at, locale) }),
  ];
  const account = row.owner
    ? [row.owner.email, row.owner.username ? `@${row.owner.username}` : null].filter(Boolean).join(" · ") || t("owner.hasAccount")
    : row.claim
      ? t("owner.invitedShort", { email: row.claim.email })
      : t("owner.noAccount");
  return (
    <li className="grid gap-3 py-4 md:grid-cols-[1fr_auto]" data-testid="hub-provider">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <Link href={`${base}/providers/${row.id}`} className="font-medium">
            {row.display_name}
          </Link>
          <LiveBadge status={row.status} verification={row.verification_status} locale={locale} />
          {row.needs ? <Badge tone="info">{t(`hub.need_${row.needs}`)}</Badge> : null}
        </p>
        <p className="mt-1 text-sm text-text-muted" dir="auto">
          {facts.join(" · ")}
        </p>
        <p className="mt-1 text-sm" data-testid="hub-provider-account">
          {row.owner ? null : <Badge tone="warning">{t("owner.unclaimed")}</Badge>}{" "}
          <span dir="ltr" className={row.owner ? "" : "text-text-muted"}>
            {account}
          </span>
        </p>
      </div>
      <div className="md:w-80">
        <ProviderQuickActions row={row} locale={locale} />
        {!row.needs ? (
          <Link href={`${base}/providers/${row.id}`} className="text-sm">
            {t("hub.manage")}
          </Link>
        ) : null}
      </div>
    </li>
  );
}

/** One business: type, city, branches/staff/doctors, Healuxa rate — and the next action. */
export function FacilityLine({ row, locale, base, defaultBps }: { row: AdminFacilityRow; locale: Locale; base: string; defaultBps: number }) {
  const t = getT(locale);
  const facts = [
    t(`enums.facilityType.${row.type}`) + (row.city ? ` · ${row.city}` : ""),
    t("hub.counts", { branches: String(row.branches), staff: String(row.staff), doctors: String(row.doctors) }),
    t("hub.rate", { pct: row.platform_fee_bps == null ? t("adminFee.default", { pct: pct(defaultBps) }) : pct(row.platform_fee_bps) }),
    row.submitted_at ? t("hub.submitted", { date: formatDate(row.submitted_at, locale) }) : t("hub.joined", { date: formatDate(row.created_at, locale) }),
  ];
  return (
    <li className="grid gap-3 py-4 md:grid-cols-[1fr_auto]" data-testid="hub-facility">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <Link href={`${base}/businesses/${row.id}`} className="font-medium">
            {row.name}
          </Link>
          <LiveBadge status={row.status} verification={row.verification_status} locale={locale} />
          {row.is_test ? <Badge tone="warning">{t("biz.testBadge")}</Badge> : null}
          {row.needs ? <Badge tone="info">{t(`hub.needBiz_${row.needs}`)}</Badge> : null}
        </p>
        <p className="mt-1 text-sm text-text-muted" dir="auto">
          {facts.join(" · ")}
        </p>
      </div>
      <div className="md:w-80">
        <FacilityQuickActions row={row} locale={locale} />
        {!row.needs ? (
          <Link href={`${base}/businesses/${row.id}`} className="text-sm">
            {t("hub.manage")}
          </Link>
        ) : null}
      </div>
    </li>
  );
}

/** Who manages a doctor profile: the member account, or an invitation to claim it when there is none. */
export function OwnerCard({ row, locale, base }: { row: AdminProviderRow; locale: Locale; base: string }) {
  const t = getT(locale);
  if (row.owner) {
    const o = row.owner;
    return (
      <div className="space-y-1" data-testid="owner-card">
        <p className="font-medium">{o.full_name || t("owner.noName")}</p>
        {o.email ? (
          <p className="text-sm" dir="ltr">
            {o.email}
          </p>
        ) : null}
        {o.username ? (
          <p className="text-sm">
            <Link href={`/${locale}/people/${o.username}`} dir="ltr">
              @{o.username}
            </Link>
          </p>
        ) : null}
        <p className="pt-2 text-sm">
          <Link href={`${base}/users/${o.user_id}`}>{t("owner.manageAccount")}</Link>
        </p>
        <details className="pt-3" open={Boolean(row.claim)}>
          <summary className="cursor-pointer text-sm">{t("access.handoverTitle")}</summary>
          <div className="mt-2">
            <OwnerInvite row={row} locale={locale} help={t("access.handoverAdminHelp")} />
          </div>
        </details>
      </div>
    );
  }
  return <OwnerInvite row={row} locale={locale} help={t("owner.unclaimedHelp")} />;
}

/** Invitation for the doctor to own the profile: a claim when unowned, a handover when someone owns it. */
function OwnerInvite({ row, locale, help }: { row: AdminProviderRow; locale: Locale; help: string }) {
  const t = getT(locale);
  return (
    <div className="space-y-3" data-testid="owner-invite">
      <p className="text-sm text-text-muted">{help}</p>
      {row.claim ? (
        <div className="rounded-md border border-border p-3 text-sm">
          <p>{t("owner.invitedShort", { email: row.claim.email })}</p>
          <p className="text-text-muted">{t("owner.expires", { date: formatDate(row.claim.expires_at, locale) })}</p>
          <Form action={revokeOwnerInviteAction} locale={locale} hidden={{ provider_id: row.id }} label={t("owner.revoke")}>
            <SubmitButton size="sm" variant="secondary" pendingLabel={t("common.saving")} className="mt-2">
              {t("owner.revoke")}
            </SubmitButton>
          </Form>
        </div>
      ) : null}
      <Form action={inviteOwnerAction} locale={locale} hidden={{ provider_id: row.id }} label={t("owner.invite")}>
        <TextField name="email" type="email" label={t("owner.email")} hint={t("owner.emailHint")} required maxLength={320} dir="ltr" />
        <SubmitButton size="sm" pendingLabel={t("common.saving")} className="mt-2">
          {row.claim ? t("owner.reinvite") : t("owner.invite")}
        </SubmitButton>
      </Form>
    </div>
  );
}
