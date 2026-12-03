"use server";

/**
 * Doctor–business commission agreements. provider-service decides who may propose, accept, decline
 * or withdraw (the business's admins/billing staff, the doctor) and keeps every step in the history.
 */
import { unwrap } from "@healuxa/api-client";
import { refresh } from "next/cache";

import { act, actionSession, invalid } from "@/lib/actions";
import { userApi } from "@/lib/api";
import { str, type FormState } from "@/lib/forms";
import { getT } from "@/lib/i18n";

const ID = /^[A-Za-z0-9-]{10,36}$/;

export async function proposeCommissionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const facilityId = str(fd, "facility_id");
    const providerId = str(fd, "provider_id");
    const pct = Number(str(fd, "business_share_pct").replace(",", "."));
    if (!ID.test(facilityId) || !ID.test(providerId)) return invalid(locale, { business_share_pct: "invalid" });
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return invalid(locale, { business_share_pct: t("commission.errPct") });
    const side = str(fd, "as_side");
    const api = await userApi();
    await unwrap(
      api.provider.POST("/commissions/proposals", {
        body: {
          facility_id: facilityId,
          provider_id: providerId,
          business_share_bps: Math.round(pct * 100),
          ...(str(fd, "note") ? { note: str(fd, "note").slice(0, 1000) } : {}),
          ...(side === "facility" || side === "provider" ? { as_side: side } : {}),
        },
      }),
    );
    refresh();
    return t("commission.proposed");
  });
}

export async function decideCommissionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(
    fd,
    async (locale) => {
      await actionSession();
      const t = getT(locale);
      const id = str(fd, "proposal_id");
      const action = str(fd, "action");
      if (!ID.test(id) || !["accept", "decline", "withdraw"].includes(action)) return invalid(locale, { action: "invalid" });
      const api = await userApi();
      await unwrap(
        api.provider.POST("/commissions/proposals/{proposal_id}/{action}", {
          params: { path: { proposal_id: id, action: action as "accept" | "decline" | "withdraw" } },
          body: str(fd, "note") ? { note: str(fd, "note").slice(0, 1000) } : {},
        }),
      );
      refresh();
      return t(`commission.done_${action}`);
    },
    (locale) => ({ conflict: getT(locale)("commission.alreadyDecided") }),
  );
}

/** Super admin: Healuxa's commission for one business (percent; "use default" clears it). */
export async function setPlatformFeeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const facilityId = str(fd, "facility_id");
    if (!ID.test(facilityId)) return invalid(locale, { fee_pct: "invalid" });
    // A typed rate wins; an empty field with "use the default" ticked returns to the platform default.
    const raw = str(fd, "fee_pct").replace(",", ".");
    const useDefault = raw === "" && fd.get("use_default") === "on";
    const pct = Number(raw);
    if (!useDefault && (raw === "" || !Number.isFinite(pct) || pct < 0 || pct > 50)) return invalid(locale, { fee_pct: t("adminFee.errPct") });
    const note = str(fd, "note");
    if (note.length < 3 || note.length > 1000) return invalid(locale, { note: t("admin.errNote") });
    const api = await userApi();
    await unwrap(
      api.provider.PUT("/admin/facilities/{facility_id}/platform-fee", {
        params: { path: { facility_id: facilityId } },
        body: { platform_fee_bps: useDefault ? null : Math.round(pct * 100), note },
      }),
    );
    refresh();
    return t("adminFee.saved");
  });
}
