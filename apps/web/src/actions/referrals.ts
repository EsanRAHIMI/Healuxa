"use server";

/**
 * Referral mutations (transformation-engine, plus profile-service for record sharing).
 * transformation-engine decides who may do what from live practice membership; these actions only
 * validate shape and never trust hidden fields for anything a party could abuse: the recipient of a
 * records share is read back from the referral itself.
 */
import { idempotencyHeader, unwrap } from "@healuxa/api-client";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { act, actionSession, invalid } from "@/lib/actions";
import { userApi } from "@/lib/api";
import { str, type FormState } from "@/lib/forms";
import { getT } from "@/lib/i18n";
import { isReferralCategory, ULID } from "@/lib/journey";
import { DEFAULT_EXPIRY_DAYS, EXPIRY_CHOICES, ID_RE } from "@/lib/records";

const DECLINE_REASONS = ["no_capacity", "not_offered", "customer_preference", "other"] as const;
type DeclineReason = (typeof DECLINE_REASONS)[number];

function reasonOf(fd: FormData): DeclineReason | undefined {
  const r = str(fd, "reason");
  return (DECLINE_REASONS as readonly string[]).includes(r) ? (r as DeclineReason) : undefined;
}

function orgOf(value: string): { type: "provider" | "facility"; id: string } | null {
  const [type, id] = value.split(":");
  if ((type !== "provider" && type !== "facility") || !id || !ID_RE.test(id)) return null;
  return { type, id };
}

/** The customer accepts or declines a referral (one tap each). */
export async function respondReferralAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const id = str(fd, "referral_id");
    const decision = str(fd, "decision");
    if (!ULID.test(id) || (decision !== "accept" && decision !== "decline")) return invalid(locale, { referral_id: "invalid" });
    const api = await userApi();
    await unwrap(
      api.transformation.POST("/referrals/{id}/customer-decision", {
        params: { path: { id }, header: idempotencyHeader(str(fd, "idempotency_key") ? `${str(fd, "idempotency_key")}-${decision}` : undefined) },
        body: { decision },
      }),
    );
    refresh();
    return getT(locale)(decision === "accept" ? "referrals.acceptedMsg" : "referrals.declinedMsg");
  });
}

/**
 * Share the ticked records with the referral's receiving practice, then link the grant to the
 * referral. Runs only on the customer's explicit submit; nothing is shared by accepting.
 */
export async function shareReferralRecordsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const id = str(fd, "referral_id");
    const recordIds = [...new Set(fd.getAll("record_ids").filter((v): v is string => typeof v === "string" && ID_RE.test(v)))];
    if (!ULID.test(id)) return invalid(locale, { referral_id: "invalid" });
    if (!recordIds.length) return invalid(locale, { record_ids: t("referrals.pickRecord") });
    const days = Number(str(fd, "expires_in_days") || DEFAULT_EXPIRY_DAYS);
    const api = await userApi();
    const referral = await unwrap(api.transformation.GET("/referrals/{id}", { params: { path: { id } } }));
    if (!referral.allowed_actions.includes("share") || !referral.recipient.id || referral.recipient.type === "concierge") {
      return { ok: false, message: t("errors.conflict"), at: Date.now() };
    }
    const key = str(fd, "share_key") || undefined;
    const grant = await unwrap(
      api.profile.POST("/record-grants", {
        params: { header: idempotencyHeader(key) },
        body: {
          grantee_type: referral.recipient.type,
          grantee_id: referral.recipient.id,
          record_ids: recordIds,
          purpose: referral.service_category === "treatment" ? "treatment" : referral.service_category === "follow_up" ? "follow_up" : "consultation",
          expires_in_days: (EXPIRY_CHOICES as readonly number[]).includes(days) ? days : DEFAULT_EXPIRY_DAYS,
          ...(referral.appointment_id && ID_RE.test(referral.appointment_id) ? { appointment_id: referral.appointment_id } : {}),
        },
      }),
    );
    await unwrap(
      api.transformation.POST("/referrals/{id}/shares", {
        params: { path: { id }, header: idempotencyHeader(key ? `${key}-link` : undefined) },
        body: { grant_id: grant.id },
      }),
    );
    refresh();
    return t("referrals.sharedMsg");
  });
}

/** The receiving practice accepts or declines. */
export async function recipientDecisionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const id = str(fd, "referral_id");
    const decision = str(fd, "decision");
    if (!ULID.test(id) || (decision !== "accept" && decision !== "decline")) return invalid(locale, { referral_id: "invalid" });
    const api = await userApi();
    await unwrap(
      api.transformation.POST("/referrals/{id}/recipient-decision", {
        params: { path: { id } },
        body: decision === "decline" ? { decision, ...(reasonOf(fd) ? { reason: reasonOf(fd) } : {}) } : { decision },
      }),
    );
    refresh();
    return getT(locale)("referrals.portal.decidedMsg");
  });
}

/** The referring practice withdraws a referral that is not booked yet. */
export async function cancelReferralAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const id = str(fd, "referral_id");
    if (!ULID.test(id)) return invalid(locale, { referral_id: "invalid" });
    const api = await userApi();
    await unwrap(api.transformation.POST("/referrals/{id}/cancel", { params: { path: { id } }, body: reasonOf(fd) ? { reason: reasonOf(fd) } : {} }));
    refresh();
    return getT(locale)("referrals.portal.cancelledMsg");
  });
}

/** A practice refers a customer it saw (an appointment linked to a journey step) to another practice. */
export async function createReferralAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let target = "";
  const state = await act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const appointmentId = str(fd, "appointment_id");
    const recipient = orgOf(str(fd, "recipient"));
    const referrer = orgOf(str(fd, "referrer"));
    const category = str(fd, "service_category");
    const dependsOn = str(fd, "depends_on_milestone_id");
    const errors: Record<string, string> = {};
    if (!ID_RE.test(appointmentId)) errors.appointment_id = t("referrals.portal.pick");
    if (!recipient) errors.recipient = t("referrals.portal.pick");
    if (!isReferralCategory(category)) errors.service_category = t("referrals.portal.pick");
    if (dependsOn && !ULID.test(dependsOn)) errors.depends_on_milestone_id = t("referrals.portal.pick");
    if (Object.keys(errors).length) return invalid(locale, errors);
    const api = await userApi();
    // The source step comes from the practice's own appointment (appointment-service applies its access rules).
    const appointment = await unwrap(api.appointment.GET("/appointments/{id}", { params: { path: { id: appointmentId } } }));
    if (!appointment.milestone_id) return invalid(locale, { appointment_id: t("referrals.portal.noAppointments") });
    const note = str(fd, "note").trim().slice(0, 500);
    await unwrap(
      api.transformation.POST("/referrals", {
        params: { header: idempotencyHeader(str(fd, "idempotency_key") || undefined) },
        body: {
          source_milestone_id: appointment.milestone_id,
          recipient_type: recipient!.type,
          recipient_id: recipient!.id,
          service_category: category as "lab",
          ...(note ? { note } : {}),
          ...(dependsOn ? { depends_on_milestone_id: dependsOn } : {}),
          ...(referrer ? { referrer_type: referrer.type, referrer_id: referrer.id } : {}),
        },
      }),
    );
    target = str(fd, "return_to").startsWith(`/${locale}/`) ? str(fd, "return_to") : "";
    if (!target) return t("referrals.portal.createdMsg");
  });
  if (state.ok && target) redirect(`${target}${target.includes("?") ? "&" : "?"}created=1`);
  return state;
}
