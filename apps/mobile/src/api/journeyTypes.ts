/**
 * Wire types for the personalised journey (re-exported by ./types):
 *   transformation.openapi.yaml 3.3.0, assessment.openapi.yaml.
 *
 * A journey is a COORDINATION plan (preferences, consultations, visits, follow-ups). It carries no
 * clinical content; any decision about care belongs to the practitioner.
 */
import type { Money } from './types';

export const GOAL_CODES = [
  'skin_health',
  'facial_aesthetics',
  'hair_restoration',
  'dental_smile',
  'weight_management',
  'fitness_recovery',
  'preventive_checkup',
  'longevity',
  'mental_wellbeing',
] as const;
export type GoalCode = (typeof GOAL_CODES)[number];

export type JourneyStatus = 'draft' | 'onboarding' | 'active' | 'at_risk' | 'renewing' | 'completed' | 'churned';

export interface JourneyCreate {
  user_id: string;
  /** 1–3 unique goals in the customer's order of priority */
  primary_goals: GoalCode[];
}

export interface Journey {
  id: string;
  user_id: string;
  primary_goals: string[];
  status: JourneyStatus;
  health_index?: number;
  started_at?: string;
  ltv_projection?: Money | null;
}

export type PhaseCode = 'understand' | 'consult' | 'care' | 'follow_up';
export type PhaseStatus = 'pending' | 'in_progress' | 'completed';
export type MilestoneCode = 'intake_assessment' | 'consultation' | 'care' | 'follow_up' | 'progress_review' | 'referral';
export type MilestoneStatus = 'pending' | 'scheduled' | 'in_progress' | 'completed' | 'blocked' | 'cancelled';
/** Where a step stands across providers (derived server-side). */
export type CareState = 'planned' | 'locked' | 'referred' | 'booked' | 'done' | 'cancelled';

/** A plan step. Bookable steps name the provider-catalog `service_category` to book from. */
export interface Milestone {
  id: string;
  /** English, server-side; the app localises from `code` + `goal` instead */
  title: string;
  status: MilestoneStatus;
  due_at?: string | null;
  code?: MilestoneCode | (string & {}) | null;
  goal?: string | null;
  phase_id?: string | null;
  sequence?: number;
  service_category?: string | null;
  appointment_id?: string | null;
  scheduled_at?: string | null;
  completed_at?: string | null;
  care_state?: CareState;
  /** who delivers the step (from its booking or its referral) */
  provider_id?: string | null;
  facility_id?: string | null;
  /** name of the referred provider or facility */
  party_name?: string | null;
  /** the step this one waits for (`blocked` until it completes) */
  depends_on_milestone_id?: string | null;
  referral_id?: string | null;
}

export interface RoadmapPhase {
  id: string;
  code?: PhaseCode | (string & {}) | null;
  /** English, server-side; the app localises from `code` instead */
  name: string;
  sequence: number;
  status: PhaseStatus;
  started_at?: string | null;
  completed_at?: string | null;
  milestones: Milestone[];
}

export interface Roadmap {
  journey_id: string;
  phases: RoadmapPhase[];
}

export interface NextAction {
  action_type: 'book' | 'assess' | 'renew' | 'upsell' | 'adherence' | 'follow_up' | 'contact' | 'review_referral';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  due_at?: string | null;
  milestone_id?: string | null;
  milestone_code?: string | null;
  goal?: string | null;
  service_category?: string | null;
}

// referrals --------------------------------------------------------------------
export const REFERRAL_CATEGORIES = ['lab', 'imaging', 'specialist', 'treatment', 'follow_up'] as const;
export type ReferralCategory = (typeof REFERRAL_CATEGORIES)[number];
export type ReferralStatus = 'pending' | 'accepted' | 'declined' | 'rejected' | 'cancelled' | 'booked' | 'completed';

/** A referral from one practice of the journey to another, for one step (transformation: Referral). */
export interface Referral {
  id: string;
  journey_id: string;
  user_id: string;
  referrer: { type: 'provider' | 'facility' | 'concierge'; id?: string | null; name?: string | null };
  recipient: { type: 'provider' | 'facility' | 'concierge'; id?: string | null; name?: string | null };
  service_category: ReferralCategory | (string & {});
  note?: string | null;
  status: ReferralStatus;
  recipient_status: 'pending' | 'accepted' | 'declined';
  appointment_id?: string | null;
  shared_grant_ids: string[];
  step?: { milestone_id: string; status: MilestoneStatus; care_state: CareState; scheduled_at?: string | null; depends_on_milestone_id?: string | null } | null;
  /** what the signed-in caller may do now: customer_decision, share, … */
  allowed_actions: string[];
  created_at: string;
  updated_at: string;
}

// assessment -------------------------------------------------------------------
export interface AssessmentResponse {
  question: string;
  answer: string;
}

export interface Assessment {
  id: string;
  user_id: string;
  kind: string;
  status: 'in_progress' | 'completed';
  recommended_goals?: string[];
  scores?: Record<string, number>;
}
