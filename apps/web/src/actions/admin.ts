"use server";

/**
 * Staff decisions. Permission checks happen in the services (providers:verify, facilities:verify,
 * payments:refund…); the UI only additionally requires a written note for every decision.
 */
import { idempotencyHeader, unwrap, type ProviderStatus } from "@healuxa/api-client";
import { refresh } from "next/cache";

import { act, actionSession, invalid } from "@/lib/actions";
import { userApi } from "@/lib/api";
import { env } from "@/lib/env";
import { str, toMinorUnits, type FormState } from "@/lib/forms";
import { getT } from "@/lib/i18n";

function note(fd: FormData, locale: Parameters<typeof getT>[0]) {
  const n = str(fd, "note");
  return n.length >= 3 && n.length <= 1000 ? n : invalid(locale, { note: getT(locale)("admin.errNote") });
}

export async function reviewCredentialAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const decision = str(fd, "decision");
    if (decision !== "verify" && decision !== "reject") return invalid(locale, { decision: "invalid" });
    const n = note(fd, locale);
    if (typeof n !== "string") return n;
    const api = await userApi();
    await unwrap(
      api.provider.POST("/providers/{id}/credentials/{credential_id}/review", {
        params: { path: { id: str(fd, "provider_id"), credential_id: str(fd, "credential_id") } },
        body: { decision, note: n },
      }),
    );
    refresh();
    return getT(locale)(decision === "verify" ? "admin.credentialVerified" : "admin.credentialRejected");
  }, (locale) => ({ conflict: getT(locale)("admin.alreadyReviewed") }));
}

export async function reviewFacilityAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const decision = str(fd, "decision");
    if (decision !== "verify" && decision !== "reject") return invalid(locale, { decision: "invalid" });
    const n = note(fd, locale);
    if (typeof n !== "string") return n;
    const api = await userApi();
    await unwrap(api.provider.POST("/facilities/{facility_id}/review", { params: { path: { facility_id: str(fd, "facility_id") } }, body: { decision, note: n } }));
    refresh();
    return getT(locale)(decision === "verify" ? "admin.facilityVerified" : "admin.facilityRejected");
  }, (locale) => ({ conflict: getT(locale)("admin.alreadyReviewed") }));
}

const FACILITY_FIELDS = ["name", "type", "city", "description", "contact_email", "public_email", "phone", "website", "license_authority", "license_number", "accept_content_license", "branches"] as const;

/** Send a facility back to its team with the fields to correct (it stays private and editable). */
export async function requestFacilityChangesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const fields = fd.getAll("fields").map(String).filter((f): f is (typeof FACILITY_FIELDS)[number] => (FACILITY_FIELDS as readonly string[]).includes(f));
    if (!fields.length) return invalid(locale, { fields: t("biz.pickFields") });
    const n = note(fd, locale);
    if (typeof n !== "string") return n;
    const api = await userApi();
    await unwrap(
      api.provider.POST("/facilities/{facility_id}/review", {
        params: { path: { facility_id: str(fd, "facility_id") } },
        body: { decision: "request_changes", note: n, fields },
      }),
    );
    refresh();
    return t("biz.changesRequested");
  }, (locale) => ({ conflict: getT(locale)("admin.alreadyReviewed") }));
}

export async function changeProviderStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const status = str(fd, "status") as ProviderStatus;
    if (!["pending", "active", "suspended", "offboarded"].includes(status)) return invalid(locale, { status: "invalid" });
    const reason = str(fd, "reason");
    if (reason.length < 3) return invalid(locale, { reason: getT(locale)("admin.errNote") });
    const api = await userApi();
    await unwrap(api.provider.POST("/providers/{id}/status", { params: { path: { id: str(fd, "provider_id") } }, body: { status, reason: reason.slice(0, 1000) } }));
    refresh();
    return getT(locale)("admin.statusChanged");
  });
}

export async function refundAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const reason = str(fd, "reason");
    const reasons = ["requested_by_customer", "appointment_cancelled", "provider_declined", "duplicate", "fraudulent", "service_issue", "goodwill"];
    if (!reasons.includes(reason)) return invalid(locale, { reason: t("admin.errReason") });
    const amountRaw = str(fd, "amount");
    const amount = amountRaw ? toMinorUnits(amountRaw) : undefined;
    if (amount !== undefined && (Number.isNaN(amount) || amount < 1)) return invalid(locale, { amount: t("pp.errAmount") });
    const n = note(fd, locale);
    if (typeof n !== "string") return n;
    const api = await userApi();
    await unwrap(
      api.payment.POST("/payments/{id}/refunds", {
        params: { path: { id: str(fd, "payment_id") }, header: idempotencyHeader(str(fd, "idempotency_key") || undefined) },
        body: { reason: reason as "goodwill", note: n.slice(0, 500), ...(amount !== undefined ? { amount_minor: amount } : {}), apply_policy: fd.get("apply_policy") === "on" },
      }),
    );
    refresh();
    return t("admin.refundRequested");
  });
}

export async function capturePaymentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const api = await userApi();
    const id = str(fd, "payment_id");
    const op = str(fd, "op");
    if (op === "capture") await unwrap(api.payment.POST("/payments/{id}/capture", { params: { path: { id } } }));
    else if (op === "cancel") await unwrap(api.payment.POST("/payments/{id}/cancel", { params: { path: { id } } }));
    else return invalid(locale, { op: "invalid" });
    refresh();
    return getT(locale)("admin.paymentUpdated");
  });
}

/** Applies a validated catalogue import (provider-service re-validates it in one transaction). */
export async function commitCatalogImportAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const jobId = str(fd, "job_id");
    if (!/^[0-9A-Z]{26}$/.test(jobId)) return invalid(locale, { job_id: "invalid" });
    const api = await userApi();
    try {
      await unwrap(api.provider.POST("/admin/catalog-imports/{job_id}/commit", { params: { path: { job_id: jobId } } }));
    } finally {
      // Committed or failed, the job's report changed: show the current state.
      refresh();
    }
    return getT(locale)("catalogImport.committed");
  }, (locale) => {
    const t = getT(locale);
    return { conflict: t("catalogImport.notCommittable"), unprocessable: t("catalogImport.commitFailed") };
  });
}

const HUB_ID = /^[A-Za-z0-9-]{10,36}$/;

/**
 * One-step doctor decision from the admin hub. "approve" verifies the waiting licence (or records the
 * licence the reviewer checked in the registry) and makes the doctor live; "reject" needs a reason.
 */
export async function providerDecisionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const id = str(fd, "provider_id");
    if (!HUB_ID.test(id)) return invalid(locale, { note: "invalid" });
    const api = await userApi();
    if (str(fd, "decision") === "reject") {
      const n = note(fd, locale);
      if (typeof n !== "string") return n;
      await unwrap(api.provider.POST("/admin/providers/{provider_id}/reject", { params: { path: { provider_id: id } }, body: { note: n } }));
      refresh();
      return t("hub.doctorRejected");
    }
    const number = str(fd, "licence_number");
    const authority = str(fd, "licence_authority");
    const n = str(fd, "note") || t("hub.defaultApproveNote");
    if (n.length < 3 || n.length > 1000) return invalid(locale, { note: t("admin.errNote") });
    await unwrap(
      api.provider.POST("/admin/providers/{provider_id}/approve", {
        params: { path: { provider_id: id } },
        body: { note: n, ...(number ? { licence: { issuing_authority: authority || "DHA", number: number.slice(0, 64) } } : {}) },
      }),
    );
    refresh();
    return t("hub.doctorApproved");
  }, (locale) => ({ unprocessable: getT(locale)("hub.needLicence"), conflict: getT(locale)("admin.alreadyReviewed") }));
}

/** One-step business decision from the admin hub: approve, reject or ask for changes. */
export async function facilityDecisionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const id = str(fd, "facility_id");
    const decision = str(fd, "decision");
    if (!HUB_ID.test(id) || !["approve", "reject", "request_changes"].includes(decision)) return invalid(locale, { note: "invalid" });
    let n = str(fd, "note");
    if (decision === "approve" && !n) n = t("hub.defaultApproveNote");
    if (n.length < 3 || n.length > 1000) return invalid(locale, { note: t("admin.errNote") });
    const fields = fd.getAll("fields").map(String).filter((f) => (FACILITY_FIELDS as readonly string[]).includes(f)) as (typeof FACILITY_FIELDS)[number][];
    if (decision === "request_changes" && !fields.length) return invalid(locale, { fields: t("biz.pickFields") });
    const api = await userApi();
    await unwrap(
      api.provider.POST("/admin/facilities/{facility_id}/decision", {
        params: { path: { facility_id: id } },
        body: { decision: decision as "approve" | "reject" | "request_changes", note: n, ...(decision === "request_changes" ? { fields } : {}) },
      }),
    );
    refresh();
    return t(`hub.business_${decision}`);
  }, (locale) => ({ conflict: getT(locale)("admin.alreadyReviewed") }));
}

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$/;

/** Invite a doctor's e-mail to own a profile: claim an unowned one (e.g. imported) or hand over an owned one. */
export async function inviteOwnerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const id = str(fd, "provider_id");
    const email = str(fd, "email").toLowerCase();
    if (!HUB_ID.test(id)) return invalid(locale, { email: "invalid" });
    if (!EMAIL.test(email)) return invalid(locale, { email: t("biz.errEmail") });
    const api = await userApi();
    const inv = await unwrap(
      api.provider.POST("/admin/providers/{provider_id}/claim-invitation", {
        params: { path: { provider_id: id } },
        body: { email, locale: locale === "ar" || locale === "fa" ? locale : "en" },
      }),
    );
    refresh();
    const link = `${env.siteUrl}/${locale}/provider/claim/${inv.token ?? ""}`;
    return { ok: true, message: t(inv.email_sent ? "owner.inviteEmailed" : "owner.inviteCreated", { email }), detail: link, at: Date.now() };
  }, (locale) => ({ conflict: getT(locale)("access.handoverOwnEmail") }));
}

export async function revokeOwnerInviteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const id = str(fd, "provider_id");
    if (!HUB_ID.test(id)) return invalid(locale, { provider_id: "invalid" });
    const api = await userApi();
    await unwrap(api.provider.DELETE("/admin/providers/{provider_id}/claim-invitation", { params: { path: { provider_id: id } } }));
    refresh();
    return getT(locale)("owner.inviteRevoked");
  });
}
