/**
 * Journey vocabulary shared by pages and actions. Goal codes mirror GoalCode in
 * transformation.openapi.yaml; intake question codes are stored verbatim by assessment-service and
 * are shared with the mobile app, so do not rename them.
 */
import type { GoalCode, JourneyMilestone, Referral } from "@healuxa/api-client";
import type { Locale, Translator } from "@healuxa/i18n";

export const GOAL_CODES = [
  "skin_health",
  "facial_aesthetics",
  "hair_restoration",
  "dental_smile",
  "weight_management",
  "fitness_recovery",
  "preventive_checkup",
  "longevity",
  "mental_wellbeing",
] as const satisfies readonly GoalCode[];

export const MAX_GOALS = 3;

export const INTAKE_QUESTIONS = [
  { code: "timeframe", options: ["asap", "within_month", "within_three_months", "flexible"] },
  { code: "city", options: ["dubai", "abu_dhabi", "sharjah", "other"] },
  { code: "language", options: ["en", "ar", "fa"] },
  { code: "practitioner_gender", options: ["no_preference", "female", "male"] },
  { code: "visit_mode", options: ["in_person", "home_visit", "no_preference"] },
] as const;

export const INTAKE_NOTES_MAX = 1000;

export const STEP_CODES = ["intake_assessment", "consultation", "care", "follow_up", "progress_review", "referral"] as const;
export const BOOKABLE_STEPS: readonly string[] = ["consultation", "care", "follow_up", "referral"];
export const REFERRAL_CATEGORIES = ["lab", "imaging", "specialist", "treatment", "follow_up"] as const;
export type ReferralCategoryCode = (typeof REFERRAL_CATEGORIES)[number];

export function isReferralCategory(value: string | null | undefined): value is ReferralCategoryCode {
  return !!value && (REFERRAL_CATEGORIES as readonly string[]).includes(value);
}

export function referralCategoryLabel(t: Translator, category: string | null | undefined): string {
  return isReferralCategory(category) ? t(`referrals.category.${category}`) : t("journey.step.other");
}
export const PHASE_CODES = ["understand", "consult", "care", "follow_up"] as const;

export const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export function isGoalCode(value: string): value is GoalCode {
  return (GOAL_CODES as readonly string[]).includes(value);
}

/** Localised step name from its code and goal; the API's English title is only a fallback. */
export function stepLabel(t: Translator, step: Pick<JourneyMilestone, "code" | "goal" | "title"> & { service_category?: string | null; party_name?: string | null }): string {
  const code = step.code && (STEP_CODES as readonly string[]).includes(step.code) ? step.code : null;
  if (!code) return step.title ?? t("journey.step.other");
  if (code === "referral") {
    return t("journey.step.referral", { category: referralCategoryLabel(t, step.service_category), name: step.party_name ?? "" });
  }
  const goal = step.goal && isGoalCode(step.goal) ? t(`journey.goal.${step.goal}`) : "";
  return t(`journey.step.${code}`, { goal });
}

export function phaseLabel(t: Translator, phase: { code?: string | null; name: string }): string {
  return phase.code && (PHASE_CODES as readonly string[]).includes(phase.code) ? t(`journey.phase.${phase.code}`) : phase.name;
}

/**
 * Where the customer books a referred step: the receiving practice's services, linked to the step.
 * Only once they accepted it and the step is not waiting for another one.
 */
export function referralBookHref(locale: Locale, referral: Pick<Referral, "status" | "recipient" | "step">): string | null {
  const step = referral.step;
  if (!step || step.status !== "pending" || referral.status !== "accepted" || !referral.recipient.id) return null;
  if (referral.recipient.type !== "provider" && referral.recipient.type !== "facility") return null;
  const by = referral.recipient.type === "provider" ? "provider_id" : "facility_id";
  return `/${locale}/services?${by}=${encodeURIComponent(referral.recipient.id)}&milestone=${step.milestone_id}`;
}
