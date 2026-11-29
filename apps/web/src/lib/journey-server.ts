import "server-only";

import { NotFoundError, unwrap, type Journey, type JourneyMilestone, type Referral, type RoadmapPhase } from "@healuxa/api-client";

import { userApi } from "@/lib/api";
import { getPublicFacility, getPublicProvider } from "@/lib/catalog";
import { getSession } from "@/lib/auth/session";
import { ULID } from "@/lib/journey";

export interface JourneyView {
  journey: Journey;
  phases: RoadmapPhase[];
  /** Referrals of this journey, newest first (the customer's own view). */
  referrals: Referral[];
}

/** The signed-in customer's active journey with its roadmap, or null when they have none. */
export async function loadJourney(userId: string): Promise<JourneyView | null> {
  const api = await userApi();
  const journey = await unwrap(api.transformation.GET("/journeys/{userId}", { params: { path: { userId } } })).catch((e) => {
    if (e instanceof NotFoundError) return null;
    throw e;
  });
  if (!journey?.id) return null;
  const [roadmap, referrals] = await Promise.all([
    unwrap(api.transformation.GET("/journeys/{id}/roadmap", { params: { path: { id: journey.id } } })),
    unwrap(api.transformation.GET("/referrals", { params: { query: { view: "customer", journey_id: journey.id, limit: 50 } } })),
  ]);
  return { journey, phases: await withPartyNames(roadmap.phases ?? []), referrals: referrals.data };
}

/**
 * Who delivers each step: referred steps carry their practice's name; steps booked directly name the
 * practitioner (else the facility) from the public directory. A lookup failure leaves the name out.
 */
async function withPartyNames(phases: RoadmapPhase[]): Promise<RoadmapPhase[]> {
  const steps = phases.flatMap((p) => p.milestones).filter((m) => !m.party_name && (m.provider_id || m.facility_id));
  const providerIds = [...new Set(steps.map((m) => m.provider_id).filter((v): v is string => !!v))];
  const facilityIds = [...new Set(steps.filter((m) => !m.provider_id).map((m) => m.facility_id).filter((v): v is string => !!v))];
  const [providers, facilities] = await Promise.all([
    Promise.all(providerIds.map(async (id) => [id, (await getPublicProvider(id).catch(() => null))?.display_name] as const)),
    Promise.all(facilityIds.map(async (id) => [id, (await getPublicFacility(id).catch(() => null))?.name] as const)),
  ]);
  const names = new Map<string, string | undefined>([...providers, ...facilities]);
  return phases.map((p) => ({
    ...p,
    milestones: p.milestones.map((m) => (m.party_name ? m : { ...m, party_name: names.get(m.provider_id ?? m.facility_id ?? "") ?? null })),
  }));
}

/**
 * Resolve a `?milestone=` query value to one of the caller's own open steps. Anything else (signed
 * out, malformed, someone else's, already completed, service unavailable) yields null so a booking
 * is simply made without a journey link rather than failing.
 */
export async function findOpenStep(milestoneId: string | undefined): Promise<JourneyMilestone | null> {
  if (!milestoneId || !ULID.test(milestoneId)) return null;
  const session = await getSession();
  if (!session) return null;
  try {
    const view = await loadJourney(session.userId);
    const step = view?.phases.flatMap((p) => p.milestones).find((m) => m.id === milestoneId);
    // Not done, not cancelled, and not waiting for another step to complete.
    return step && !["completed", "cancelled", "blocked"].includes(step.status ?? "") ? step : null;
  } catch {
    return null;
  }
}
