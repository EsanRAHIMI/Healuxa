import { unwrap } from "@healuxa/api-client";
import { formatDateTime, formatMoney, formatNumber } from "@healuxa/i18n";
import Link from "next/link";
import { notFound } from "next/navigation";

import { setPlatformFeeAction } from "@/actions/commissions";
import { StatTile } from "@/components/admin/AdminWidgets";
import { FacilityQuickActions, LiveBadge } from "@/components/admin/Hub";
import { StatusBadge } from "@/components/domain/badges";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CheckboxField, SubmitButton, TextArea, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { CommissionPanel } from "@/components/portal/CommissionPanel";
import { Badge, Card, DefinitionList, EmptyState, PageHeader, Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { platformCommissionBps } from "@/lib/commission";
import { getT, resolveLocale } from "@/lib/i18n";

const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

/**
 * One business, one page: where it stands and the decision to take, its profile, Healuxa's rate,
 * branches, team, doctors, bookings with their patients, and the doctor agreements. Health records
 * are not shown here: they stay with the patient and the clinicians they shared them with.
 */
export default async function AdminBusiness({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await resolveLocale(params);
  const { id } = await params;
  const session = await requireSession(locale);
  const can = (p: string) => hasPermission(session, p);
  if (!can("facilities:verify") || !/^[A-Za-z0-9-]{10,36}$/.test(id)) notFound();
  const t = getT(locale);
  const api = await userApi();
  const base = `/${locale}/admin`;
  const now = new Date();
  const from = new Date(now.getTime() - 30 * 86400000).toISOString();
  const seesBookings = can("appointments:manage");
  const [ov, defaultBps, agreements, summary, bookings] = await Promise.all([
    settle(() => unwrap(api.provider.GET("/admin/facilities/{facility_id}/overview", { params: { path: { facility_id: id } } }))),
    platformCommissionBps(),
    settle(() => unwrap(api.provider.GET("/commissions", { params: { query: { facility_id: id } } }))),
    seesBookings ? settle(() => unwrap(api.appointment.GET("/appointments/summary", { params: { query: { facility_id: id, from, to: now.toISOString() } } }))) : null,
    seesBookings ? settle(() => unwrap(api.appointment.GET("/appointments", { params: { query: { facility_id: id, limit: 12, sort: "-scheduled_at" } } }))) : null,
  ]);
  if (!ov.ok) return <ServiceError error={ov.error} locale={locale} />;
  const { facility: f, row, branches, staff, doctors, fee_history: feeHistory, pending_invitations: invitations } = ov.value;
  // Patient names for the latest bookings (super admins only).
  const patientIds = can("users:read") && bookings?.ok ? [...new Set(bookings.value.data.map((b) => b.user_id))].slice(0, 12) : [];
  const patients = new Map(
    (await Promise.all(patientIds.map((uid) => unwrap(api.identity.GET("/iam/users/{userId}", { params: { path: { userId: uid } } })).catch(() => null)))).filter(Boolean).map((u) => [u!.id, u!]),
  );
  const n = (v: number) => formatNumber(v, locale);
  const rateLabel = (bps: number | null | undefined) => (bps == null ? t("adminFee.default", { pct: pct(defaultBps) }) : pct(bps));
  const doctorNames = new Map(doctors.map((d) => [d.provider_id, d.display_name]));

  return (
    <>
      <p className="mb-4 text-sm">
        <Link href={`${base}?tab=businesses#directory`}>← {t("hub.backToList")}</Link>
      </p>
      <PageHeader
        title={f.name}
        lead={`${t(`enums.facilityType.${f.type}`)}${f.city ? ` · ${f.city}` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <LiveBadge status={f.status} verification={f.verification_status} locale={locale} />
            {f.is_test ? <Badge tone="warning">{t("biz.testBadge")}</Badge> : null}
            {row.booking_enabled ? <Badge tone="success">{t("hub.bookingOn")}</Badge> : <Badge>{t("hub.bookingOff")}</Badge>}
          </div>
        }
      />

      {row.needs ? (
        <Card className="mb-8 border-[var(--hx-button-primary-bg)]" data-testid="business-decision">
          <h2 className="text-lg">{t(`hub.needBiz_${row.needs}`)}</h2>
          {f.review_note ? <p className="mt-1 text-sm text-text-muted" dir="auto">“{f.review_note}”</p> : null}
          <div className="mt-3 max-w-md">
            <FacilityQuickActions row={row} locale={locale} />
          </div>
        </Card>
      ) : null}

      <ul className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("hub.statBranches")} value={n(row.branches)} />
        <StatTile label={t("hub.statTeam")} value={n(row.staff)} sub={invitations ? t("hub.invitesPending", { count: n(invitations) }) : undefined} />
        <StatTile label={t("hub.statDoctors")} value={n(row.doctors)} />
        <StatTile label={t("hub.statBookings30")} value={summary?.ok ? n(summary.value.total) : "—"} sub={summary?.ok ? summary.value.completed_revenue.map((m) => formatMoney(m.amount_minor, m.currency, locale, { trimWholeUnits: true })).join(" · ") || undefined : undefined} />
      </ul>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <Card>
          <h2 className="mb-3 text-lg">{t("hub.profile")}</h2>
          <DefinitionList
            items={[
              { term: t("fp.licenceAuthority"), value: f.license_authority ?? "—" },
              { term: t("fp.licenceNumber"), value: <span className="hx-ltr-nums">{f.license_number ?? "—"}</span> },
              { term: t("biz.contactEmail"), value: <span dir="ltr">{f.contact_email ?? "—"}</span> },
              { term: t("biz.publicEmail"), value: <span dir="ltr">{f.public_email ?? "—"}</span> },
              { term: t("fp.phone"), value: <span dir="ltr">{f.phone ?? "—"}</span> },
              { term: t("fp.website"), value: <span dir="ltr">{f.website ?? "—"}</span> },
              { term: t("admin.submittedAt"), value: f.submitted_at ? formatDateTime(f.submitted_at, locale) : "—" },
              { term: t("common.id"), value: <span className="hx-ltr-nums text-sm">{f.id}</span> },
            ]}
          />
          <p className="mt-4 flex flex-wrap gap-4 text-sm">
            <Link href={`/${locale}/facility/${f.id}`}>{t("hub.openPortal")}</Link>
            {f.status === "active" && f.verification_status === "verified" && !f.is_test ? <Link href={`/${locale}/facilities/${f.id}`}>{t("pp.viewPublic")}</Link> : null}
          </p>
        </Card>

        {can("commission:manage") ? (
          <Card className="h-fit" id="rate">
            <h2 className="text-lg">{t("adminFee.title")}</h2>
            <p className="mt-1 text-sm text-text-muted">{t("adminFee.current", { rate: rateLabel(f.platform_fee_bps) })}</p>
            <Form key={String(f.platform_fee_bps)} action={setPlatformFeeAction} locale={locale} hidden={{ facility_id: f.id }} label={t("adminFee.setTitle")} testId="fee-form">
              <div className="mt-3 grid gap-3">
                <TextField name="fee_pct" label={t("adminFee.ratePct")} hint={t("adminFee.ratePctHint")} inputMode="decimal" dir="ltr" defaultValue={f.platform_fee_bps == null ? "" : String(f.platform_fee_bps / 100)} />
                <CheckboxField name="use_default" label={t("adminFee.useDefault", { pct: pct(defaultBps) })} defaultChecked={f.platform_fee_bps == null} />
                <TextArea name="note" label={t("admin.note")} hint={t("adminFee.noteHint")} required rows={2} maxLength={1000} />
              </div>
              <div className="mt-3">
                <SubmitButton size="sm" pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
              </div>
            </Form>
            {feeHistory.length ? (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-medium">{t("adminFee.history", { count: String(feeHistory.length) })}</summary>
                <ol className="mt-2 space-y-2 text-sm" data-testid="fee-history">
                  {feeHistory.map((h) => (
                    <li key={h.created_at} className="rounded-md bg-surface-muted px-3 py-2">
                      <span className="font-medium">{rateLabel(h.old_bps)} → {rateLabel(h.new_bps)}</span>
                      <span className="text-text-muted"> · {formatDateTime(h.created_at, locale)}</span>
                      {h.note ? <span className="block text-text-muted" dir="auto">“{h.note}”</span> : null}
                    </li>
                  ))}
                </ol>
              </details>
            ) : null}
          </Card>
        ) : null}
      </div>

      <Section title={t("hub.doctors")} id="doctors">
        {doctors.length === 0 ? (
          <EmptyState title={t("hub.noDoctors")} />
        ) : (
          <Card>
            <ul className="divide-y divide-border">
              {doctors.map((d) => (
                <li key={d.provider_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <Link href={`${base}/providers/${d.provider_id}`} className="min-w-0">
                    <span className="block font-medium">{d.display_name}</span>
                    <span className="block text-sm text-text-muted" dir="auto">{[d.title, d.branches.join("، ")].filter(Boolean).join(" · ")}</span>
                  </Link>
                  <span className="flex flex-wrap gap-2">
                    <LiveBadge status={d.status} verification={d.verification_status} locale={locale} />
                    {d.affiliation_status !== "active" ? <Badge tone="warning">{t(`enums.affiliationStatus.${d.affiliation_status}`)}</Badge> : null}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={t("hub.team")} id="team">
          {staff.length === 0 ? (
            <EmptyState title={t("hub.noTeam")} />
          ) : (
            <Card>
              <ul className="divide-y divide-border">
                {staff.map((s) => (
                  <li key={s.user_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    {can("users:read") ? (
                      <Link href={`${base}/users/${s.user_id}`} className="min-w-0">
                        <span className="block font-medium" dir="auto">{s.full_name || s.email || s.username || s.user_id}</span>
                        {s.email ? <span className="block text-sm text-text-muted" dir="ltr">{s.email}</span> : null}
                      </Link>
                    ) : (
                      <span className="font-medium" dir="auto">{s.full_name || s.username || s.user_id}</span>
                    )}
                    <Badge>{t(`enums.staffRole.${s.role}`)}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </Section>
        <Section title={t("hub.branches")} id="branches">
          {branches.length === 0 ? (
            <EmptyState title={t("hub.noBranches")} />
          ) : (
            <Card>
              <ul className="divide-y divide-border">
                {branches.map((b) => (
                  <li key={b.id} className="py-3">
                    <span className="block font-medium">{b.name}</span>
                    <span className="block text-sm text-text-muted" dir="auto">{[b.address_line, b.city, b.phone].filter(Boolean).join(" · ")}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </Section>
      </div>

      {bookings ? (
        <Section title={t("hub.bookings")} description={t("hub.bookingsLead")} id="bookings">
          {!bookings.ok ? (
            // Bookings are optional on this page: a short notice instead of failing the whole page.
            <p className="text-sm text-text-muted">{t("errors.loadFailed")}</p>
          ) : bookings.value.data.length === 0 ? (
            <EmptyState title={t("hub.noBookings")} />
          ) : (
            <Card>
              <ul className="divide-y divide-border" data-testid="business-bookings">
                {bookings.value.data.map((b) => {
                  const patient = patients.get(b.user_id);
                  return (
                    <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div className="min-w-0">
                        <span className="block font-medium hx-ltr-nums">{formatDateTime(b.scheduled_at, locale)}</span>
                        <span className="block text-sm text-text-muted" dir="auto">
                          {[b.service_name, doctorNames.get(b.provider_id)].filter(Boolean).join(" · ")}
                        </span>
                        {can("users:read") ? (
                          <Link href={`${base}/users/${b.user_id}`} className="text-sm" dir="auto">
                            {t("hub.patient")}: {patient ? patient.full_name || patient.email || patient.account_number : t("hub.openPatient")}
                          </Link>
                        ) : null}
                      </div>
                      <StatusBadge status={b.status} kind="appointmentStatus" locale={locale} />
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </Section>
      ) : null}

      <Section title={t("commission.title")} description={t("commission.leadStaff")} id="agreements">
        {agreements.ok ? <CommissionPanel agreements={agreements.value.data} locale={locale} platformBps={defaultBps} readOnly /> : <ServiceError error={agreements.error} locale={locale} />}
      </Section>
    </>
  );
}
