import { getTranslator } from "@healuxa/i18n";
import { describe, expect, it } from "vitest";

import { REFERRAL_CATEGORIES, isReferralCategory, referralBookHref, stepLabel } from "../journey";

const ID = "01JABCDEFGHJKMNPQRSTVWXYZ0";
const STEP = "01JZZZZZZZZZZZZZZZZZZZZZZZ";

function referral(status: string, stepStatus: string, type: "provider" | "facility" | "concierge" = "facility") {
  return {
    status,
    recipient: { type, id: ID, name: "Gulf Lab" },
    step: { milestone_id: STEP, status: stepStatus, care_state: "referred" },
  } as Parameters<typeof referralBookHref>[1];
}

describe("referral vocabulary", () => {
  it("labels every category, status and care state in every launch locale", () => {
    for (const locale of ["en", "ar", "fa"] as const) {
      const tr = getTranslator(locale, { onMissing: (key) => { throw new Error(`missing ${locale}:${key}`); } });
      for (const c of REFERRAL_CATEGORIES) expect(tr(`referrals.category.${c}`)).not.toBe("");
      for (const s of ["pending", "accepted", "declined", "rejected", "cancelled", "booked", "completed"]) {
        expect(tr(`referrals.status.${s}`)).not.toBe("");
        expect(tr(`referrals.statusMine.${s}`)).not.toBe("");
      }
      for (const s of ["planned", "locked", "referred", "booked", "done", "cancelled"]) expect(tr(`journey.careState.${s}`)).not.toBe("");
      expect(tr("referrals.sharedUntil", { count: 2, date: "1 Dec" })).toContain("1 Dec");
    }
  });

  it("names a referred step by category and practice", () => {
    const t = getTranslator("en");
    expect(stepLabel(t, { code: "referral", goal: null, title: "x", service_category: "imaging", party_name: "Bay Imaging" })).toBe("Imaging with Bay Imaging");
    expect(isReferralCategory("lab")).toBe(true);
    expect(isReferralCategory("surgery")).toBe(false);
  });

  it("offers booking only once accepted and unlocked, at the receiving practice", () => {
    expect(referralBookHref("en", referral("accepted", "pending"))).toBe(`/en/services?facility_id=${ID}&milestone=${STEP}`);
    expect(referralBookHref("fa", referral("accepted", "pending", "provider"))).toBe(`/fa/services?provider_id=${ID}&milestone=${STEP}`);
    expect(referralBookHref("en", referral("pending", "pending"))).toBeNull();
    expect(referralBookHref("en", referral("accepted", "blocked"))).toBeNull();
    expect(referralBookHref("en", referral("booked", "scheduled"))).toBeNull();
    expect(referralBookHref("en", referral("accepted", "pending", "concierge"))).toBeNull();
  });
});
