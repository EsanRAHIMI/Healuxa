/**
 * GENERATED from packages/api-contracts/openapi/transformation.openapi.yaml by openapi-typescript.
 * Do not edit by hand: run `npm run generate -w @healuxa/api-client`.
 */

export interface paths {
    "/journeys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Create a transformation journey */
        post: operations["createJourney"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/journeys/{userId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the active journey for a user */
        get: operations["getJourneyByUser"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/journeys/{id}/roadmap": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the journey roadmap */
        get: operations["getRoadmap"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/journeys/{id}/milestones": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List milestones */
        get: operations["listMilestones"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/journeys/{id}/milestones/{milestoneId}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mark a milestone complete (emits journey.milestone_completed) */
        post: operations["completeMilestone"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/journeys/{id}/next-actions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get recommended next-best-actions */
        get: operations["getNextActions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/journeys/{id}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** End the active journey so the customer can start another (idempotent) */
        post: operations["closeJourney"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/journeys/{id}/reassess": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Trigger a reassessment */
        post: operations["reassessJourney"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/journeys/{id}/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get journey health index */
        get: operations["getJourneyHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/referrals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List referrals visible to the caller */
        get: operations["listReferrals"];
        put?: never;
        /**
         * Refer the customer from a journey step to another provider or facility (emits journey.referral_created)
         * @description Allowed for staff of the practice that delivered the source step (its booking named that provider or facility; facility roles facility_admin and scheduler) and for holders of concierge:coordinate. Adds a referred step to the journey; with `depends_on_milestone_id` the step stays `blocked` until that step completes.
         */
        post: operations["createReferral"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/referrals/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Needs-action counts for a practice dashboard */
        get: operations["getReferralSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/referrals/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a referral with its audit trail */
        get: operations["getReferral"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/referrals/{id}/customer-decision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The customer accepts or declines a referral
         * @description The journey's customer only. Declining cancels the referred step.
         */
        post: operations["decideReferralAsCustomer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/referrals/{id}/recipient-decision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The receiving practice accepts or declines a referral
         * @description Staff of the receiving provider or facility only; answered once. Declining rejects the referral and cancels its step.
         */
        post: operations["decideReferralAsRecipient"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/referrals/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The referring practice or a coordinator withdraws a referral
         * @description Not allowed once booked (cancel the appointment instead).
         */
        post: operations["cancelReferral"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/referrals/{id}/shares": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Link a records grant the customer made for this referral
         * @description The customer only, after accepting. The grant itself is created, enforced and revoked in profile-service (createRecordGrant / revokeRecordGrant); this records the link for the timeline.
         */
        post: operations["linkReferralShare"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @enum {string} */
        JourneyStatus: "draft" | "onboarding" | "active" | "at_risk" | "renewing" | "completed" | "churned";
        /** @enum {string} */
        GoalCode: "skin_health" | "facial_aesthetics" | "hair_restoration" | "dental_smile" | "weight_management" | "fitness_recovery" | "preventive_checkup" | "longevity" | "mental_wellbeing";
        CreateJourney: {
            user_id: components["schemas"]["Id"];
            /** @description Goals in the customer's order of priority. The plan (phases and steps) is derived from them. */
            primary_goals: components["schemas"]["GoalCode"][];
            target_completion?: components["schemas"]["Timestamp"];
        };
        Journey: {
            id?: components["schemas"]["Id"];
            user_id?: components["schemas"]["Id"];
            primary_goals?: string[];
            status?: components["schemas"]["JourneyStatus"];
            health_index?: number;
            started_at?: components["schemas"]["Timestamp"];
            ltv_projection?: components["schemas"]["Money"];
        };
        Roadmap: {
            journey_id?: components["schemas"]["Id"];
            phases?: components["schemas"]["RoadmapPhase"][];
        };
        RoadmapPhase: {
            id: components["schemas"]["Id"];
            /** @description understand | consult | care | follow_up */
            code?: string | null;
            name: string;
            sequence: number;
            /** @enum {string} */
            status: "pending" | "in_progress" | "completed";
            /** Format: date-time */
            started_at?: string | null;
            /** Format: date-time */
            completed_at?: string | null;
            milestones: components["schemas"]["Milestone"][];
        };
        /** @description A plan step. Bookable steps (consultation, care, follow_up) name the provider-catalog `service_category` to book from; pass the step id as `milestone_id` when creating the appointment and the step then follows that appointment's lifecycle. */
        Milestone: {
            id?: components["schemas"]["Id"];
            title?: string;
            /** @enum {string} */
            status?: "pending" | "scheduled" | "in_progress" | "completed" | "blocked" | "cancelled";
            /** Format: date-time */
            due_at?: string | null;
            /** @description intake_assessment | consultation | care | follow_up | progress_review | referral */
            code?: string | null;
            goal?: string | null;
            phase_id?: string | null;
            sequence?: number;
            service_category?: string | null;
            appointment_id?: string | null;
            /** Format: date-time */
            scheduled_at?: string | null;
            /** Format: date-time */
            completed_at?: string | null;
            care_state?: components["schemas"]["CareState"];
            /** @description Practitioner delivering the step (from its booking or referral). */
            provider_id?: string | null;
            /** @description Facility delivering the step (from its booking or referral). */
            facility_id?: string | null;
            /** @description Name of the referred provider or facility. */
            party_name?: string | null;
            /** @description The step this one waits for; it is `blocked` until that one completes. */
            depends_on_milestone_id?: string | null;
            referral_id?: string | null;
            /** Format: date-time */
            unlocked_at?: string | null;
        };
        /**
         * @description Where a step stands across providers (derived): planned, locked (waiting for another step), referred (referral open, not booked), booked, done, cancelled.
         * @enum {string}
         */
        CareState: "planned" | "locked" | "referred" | "booked" | "done" | "cancelled";
        /** @description Derived from the pending steps of the current phase; the first one has priority high. */
        NextAction: {
            /** @enum {string} */
            action_type?: "book" | "assess" | "renew" | "upsell" | "adherence" | "follow_up" | "contact" | "review_referral";
            /** @enum {string} */
            priority?: "low" | "medium" | "high" | "urgent";
            /** Format: date-time */
            due_at?: string | null;
            milestone_id?: string | null;
            milestone_code?: string | null;
            goal?: string | null;
            service_category?: string | null;
            referral_id?: string | null;
            party_name?: string | null;
        };
        /** @enum {string} */
        OrgType: "provider" | "facility";
        /** @enum {string} */
        ReferralCategory: "lab" | "imaging" | "specialist" | "treatment" | "follow_up";
        /** @enum {string} */
        ReferralStatus: "pending" | "accepted" | "declined" | "rejected" | "cancelled" | "booked" | "completed";
        /** @enum {string} */
        RecipientStatus: "pending" | "accepted" | "declined";
        /** @enum {string} */
        DeclineReason: "no_capacity" | "not_offered" | "customer_preference" | "other";
        ReferralCreate: {
            source_milestone_id: components["schemas"]["Id"];
            recipient_type: components["schemas"]["OrgType"];
            recipient_id: components["schemas"]["Id"];
            service_category: components["schemas"]["ReferralCategory"];
            /** @description Logistics for the customer and the receiving practice. Never sent in notifications or events; hidden from coordinators. */
            note?: string | null;
            depends_on_milestone_id?: components["schemas"]["Id"];
            referrer_type?: components["schemas"]["OrgType"];
            referrer_id?: components["schemas"]["Id"];
        };
        OrgRef: {
            /** @enum {string} */
            type: "provider" | "facility" | "concierge";
            id?: string | null;
            name?: string | null;
        };
        ReferralStep: {
            milestone_id: string;
            /** @enum {string} */
            status: "pending" | "scheduled" | "in_progress" | "completed" | "blocked" | "cancelled";
            care_state: components["schemas"]["CareState"];
            /** Format: date-time */
            scheduled_at?: string | null;
            /** Format: date-time */
            completed_at?: string | null;
            depends_on_milestone_id?: string | null;
        };
        ReferralHistoryEntry: {
            /** @enum {string} */
            action: "created" | "customer_accepted" | "customer_declined" | "recipient_accepted" | "recipient_declined" | "cancelled" | "booked" | "booking_released" | "completed" | "records_shared";
            /** @enum {string} */
            actor_type: "customer" | "provider" | "facility" | "concierge" | "system";
            status: components["schemas"]["ReferralStatus"];
            recipient_status: components["schemas"]["RecipientStatus"];
            reason?: string | null;
            /** Format: date-time */
            at: string;
        };
        Referral: {
            id: components["schemas"]["Id"];
            journey_id: string;
            user_id: string;
            source_milestone_id?: string | null;
            referrer: components["schemas"]["OrgRef"];
            recipient: components["schemas"]["OrgRef"];
            service_category: components["schemas"]["ReferralCategory"];
            note?: string | null;
            status: components["schemas"]["ReferralStatus"];
            recipient_status: components["schemas"]["RecipientStatus"];
            appointment_id?: string | null;
            /** @description Records grants (profile-service) linked by the customer; visible to the customer and the recipient. */
            shared_grant_ids: string[];
            step?: components["schemas"]["ReferralStep"] | null;
            /** @description What the caller may do now. */
            allowed_actions: ("customer_decision" | "recipient_decision" | "cancel" | "share")[];
            /** Format: date-time */
            created_at: string;
            /** Format: date-time */
            updated_at: string;
            /** @description Audit trail (on getReferral only). */
            history?: components["schemas"]["ReferralHistoryEntry"][] | null;
        };
        ReferralList: {
            data: components["schemas"]["Referral"][];
            page: components["schemas"]["PageMeta"];
        };
        ReferralSummary: {
            /** @description Incoming referrals the practice has not answered. */
            incoming_needs_action: number;
            incoming_open: number;
            outgoing_awaiting_customer: number;
            outgoing_open: number;
            /** @description Follow-up steps not yet booked in active journeys this practice delivered a step of. */
            follow_ups_due: number;
        };
        CustomerDecision: {
            /** @enum {string} */
            decision: "accept" | "decline";
        };
        RecipientDecision: {
            /** @enum {string} */
            decision: "accept" | "decline";
            reason?: components["schemas"]["DeclineReason"];
        };
        ReferralCancel: {
            reason?: components["schemas"]["DeclineReason"];
        };
        ReferralShare: {
            grant_id: components["schemas"]["Id"];
        };
        /** @description ULID/UUID identifier. */
        Id: string;
        /** Format: date-time */
        Timestamp: string;
        Money: {
            /** @description Amount in minor units (e.g. fils). */
            amount_minor: number;
            /** @default AED */
            currency: string;
        };
        /** @description RFC 9457-compatible problem details. Used by ALL non-2xx responses. */
        Error: {
            /**
             * Format: uri
             * @description URI identifying the problem type.
             */
            type?: string;
            /** @description Short, human-readable summary. */
            title: string;
            /** @description HTTP status code. */
            status: number;
            /**
             * @description Stable machine-readable error code.
             * @enum {string}
             */
            code: "validation_error" | "unauthorized" | "forbidden" | "not_found" | "conflict" | "idempotency_conflict" | "rate_limited" | "unprocessable" | "internal_error" | "service_unavailable";
            /** @description Human-readable explanation specific to this occurrence. */
            detail?: string;
            /** @description Path of the request that produced the error. */
            instance?: string;
            /** @description Always present; correlate with logs/traces. */
            trace_id: string;
            /** @description Optional field-level validation details. */
            errors?: {
                field: string;
                code: string;
                message?: string;
            }[];
        };
        PageMeta: {
            /** @description Cursor for the next page; null when no more pages. */
            next_cursor?: string | null;
            limit: number;
            has_more: boolean;
        };
    };
    responses: {
        /** @description provider-service could not confirm practice membership — the request is refused, never assumed. */
        DirectoryUnavailable: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Missing or invalid token. */
        Unauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Conflict (including idempotency_conflict). */
        Conflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Semantically invalid request. */
        Unprocessable: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Resource not found. */
        NotFound: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Authenticated but lacks permission/scope/ownership. */
        Forbidden: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
    };
    parameters: {
        /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
        IdempotencyKey: string;
        /** @description Page size (cursor pagination). */
        Limit: number;
        /** @description Opaque cursor returned by the previous page. */
        Cursor: string;
    };
    requestBodies: never;
    headers: {
        /** @description URI of the created resource. */
        Location: string;
    };
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    createJourney: {
        parameters: {
            query?: never;
            header?: {
                /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateJourney"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    Location: components["headers"]["Location"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Journey"];
                };
            };
            401: components["responses"]["Unauthorized"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    getJourneyByUser: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                userId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Journey"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    getRoadmap: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Roadmap"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    listMilestones: {
        parameters: {
            query?: {
                /** @description Page size (cursor pagination). */
                limit?: components["parameters"]["Limit"];
                /** @description Opaque cursor returned by the previous page. */
                cursor?: components["parameters"]["Cursor"];
            };
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["Milestone"][];
                        page: components["schemas"]["PageMeta"];
                    };
                };
            };
        };
    };
    completeMilestone: {
        parameters: {
            query?: never;
            header?: {
                /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                id: components["schemas"]["Id"];
                milestoneId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Milestone"];
                };
            };
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    getNextActions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NextAction"][];
                };
            };
        };
    };
    closeJourney: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Journey"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    reassessJourney: {
        parameters: {
            query?: never;
            header?: {
                /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            404: components["responses"]["NotFound"];
        };
    };
    getJourneyHealth: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        health_index?: number;
                        status?: components["schemas"]["JourneyStatus"];
                    };
                };
            };
        };
    };
    listReferrals: {
        parameters: {
            query?: {
                /** @description customer — your own; incoming / outgoing — for the practices you act for; all — coordinators only. */
                view?: "customer" | "incoming" | "outgoing" | "all";
                state?: "open" | "all";
                /** @description Limit to one practice you act for. */
                provider_id?: components["schemas"]["Id"];
                /** @description Limit to one facility you act for. */
                facility_id?: components["schemas"]["Id"];
                journey_id?: components["schemas"]["Id"];
                /** @description Page size (cursor pagination). */
                limit?: components["parameters"]["Limit"];
                /** @description Opaque cursor returned by the previous page. */
                cursor?: components["parameters"]["Cursor"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReferralList"];
                };
            };
            403: components["responses"]["Forbidden"];
            503: components["responses"]["DirectoryUnavailable"];
        };
    };
    createReferral: {
        parameters: {
            query?: never;
            header?: {
                /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReferralCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Referral"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
            503: components["responses"]["DirectoryUnavailable"];
        };
    };
    getReferralSummary: {
        parameters: {
            query?: {
                provider_id?: components["schemas"]["Id"];
                facility_id?: components["schemas"]["Id"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReferralSummary"];
                };
            };
            403: components["responses"]["Forbidden"];
            503: components["responses"]["DirectoryUnavailable"];
        };
    };
    getReferral: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Referral"];
                };
            };
            404: components["responses"]["NotFound"];
            503: components["responses"]["DirectoryUnavailable"];
        };
    };
    decideReferralAsCustomer: {
        parameters: {
            query?: never;
            header?: {
                /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CustomerDecision"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Referral"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    decideReferralAsRecipient: {
        parameters: {
            query?: never;
            header?: {
                /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecipientDecision"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Referral"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    cancelReferral: {
        parameters: {
            query?: never;
            header?: {
                /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReferralCancel"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Referral"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    linkReferralShare: {
        parameters: {
            query?: never;
            header?: {
                /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReferralShare"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Referral"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
}
