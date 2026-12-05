/**
 * GENERATED from packages/api-contracts/openapi/provider.openapi.yaml by openapi-typescript.
 * Do not edit by hand: run `npm run generate -w @healuxa/api-client`.
 */

export interface paths {
    "/providers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Search the public provider directory (verified, active providers only) */
        get: operations["searchProviders"];
        put?: never;
        /** Submit a provider application for the authenticated user */
        post: operations["createProvider"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the provider profile owned by the authenticated user */
        get: operations["getMyProvider"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/by-user": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The publicly listed provider owned by an account (for that member's public profile page) */
        get: operations["getProviderByUser"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        /** Get a provider (public view unless caller is the owner or staff) */
        get: operations["getProvider"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update profile fields (owner or staff). Identity fields reset verification. */
        patch: operations["updateProvider"];
        trace?: never;
    };
    "/providers/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Activate, suspend or offboard a provider (staff only) */
        post: operations["changeProviderStatus"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}/credentials": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        /** List a provider's credentials (owner or staff) */
        get: operations["listCredentials"];
        put?: never;
        /** Submit a license or certification for review (owner) */
        post: operations["submitCredential"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}/credentials/{credential_id}/review": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
                credential_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Verify or reject a credential after checking the issuing authority (staff only) */
        post: operations["reviewCredential"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}/affiliations": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        /** List a provider's facility affiliations (owner or staff) */
        get: operations["listProviderAffiliations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}/ownership-invitation": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        /** The pending invitation for the doctor to own this profile, if any (owner or platform staff) */
        get: operations["getProfileOwnerInvitation"];
        put?: never;
        /**
         * Invite the doctor's e-mail to own this profile (handover by the current owner or platform staff)
         * @description The current owner keeps full access until the doctor accepts at /{locale}/provider/claim/{token} with an account whose verified sign-in e-mail is the invited one. Ownership then moves in one transaction; the profile id and all linked data stay. A new invitation replaces a pending one; the owner's own e-mail is refused (409). The response holds the token once.
         */
        post: operations["inviteProfileOwner"];
        /** Withdraw the pending ownership invitation, if any (owner or platform staff) */
        delete: operations["revokeProfileOwnerInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}/access-log": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        /** Ownership invitations and transfers of this profile, newest first (owner or platform staff) */
        get: operations["getProviderAccessLog"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}/services": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Add a service offering at an affiliated branch (owner, or that facility's admin) */
        post: operations["createServiceOffering"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}/availability-rules": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        /** List weekly availability rules (owner, affiliated facility schedulers, staff, services) */
        get: operations["listAvailabilityRules"];
        put?: never;
        /** Add a weekly working window at an active affiliation's branch */
        post: operations["createAvailabilityRule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/providers/{id}/availability-exceptions": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        /** List date-specific unavailability (leave, holidays) */
        get: operations["listAvailabilityExceptions"];
        put?: never;
        /** Block a time range (leave, holiday, training) */
        post: operations["createAvailabilityException"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/availability-rules/{rule_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a weekly availability rule */
        delete: operations["deleteAvailabilityRule"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/services": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Public service catalog (bookable offerings of verified, active, affiliated providers) */
        get: operations["listServices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/services/{service_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                service_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        /** Get one service offering (public if bookable) */
        get: operations["getServiceOffering"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update price, duration or status of an offering */
        patch: operations["updateServiceOffering"];
        trace?: never;
    };
    "/facilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Public facility directory (verified, active facilities) */
        get: operations["searchFacilities"];
        put?: never;
        /** Register a facility; the caller becomes its first facility_admin */
        post: operations["createFacility"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/mine": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Facilities where the caller holds a staff role (private view) */
        get: operations["listMyFacilities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        /** Get a facility (public view unless caller is its staff or platform staff) */
        get: operations["getFacility"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update facility details (facility_admin) */
        patch: operations["updateFacility"];
        trace?: never;
    };
    "/commissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Doctor–business commission agreements of a business (admins, billing) or a doctor (owner); Healuxa staff see any */
        get: operations["listCommissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/commissions/proposals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Propose the business's share of what remains after Healuxa's commission; the other side must accept */
        post: operations["proposeCommission"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/commissions/proposals/{proposal_id}/{action}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                proposal_id: string;
                action: "accept" | "decline" | "withdraw";
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** The other side accepts or declines; the proposing side may withdraw while pending */
        post: operations["decideCommission"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Send a draft (or a facility with requested changes) for review; a 422 lists every missing field */
        post: operations["submitFacility"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        /** Invitations to this facility (facility admins) */
        get: operations["listFacilityInvitations"];
        put?: never;
        /** Invite an e-mail to a staff role; the response carries the acceptance token once */
        post: operations["inviteToFacility"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}/invitations/{invitation_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
                invitation_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke a pending invitation */
        delete: operations["revokeFacilityInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/provider-invitations/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** What a claim link offers (the doctor profile, invited e-mail, status) before accepting */
        post: operations["previewProviderClaim"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/provider-invitations/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Take over the invited doctor profile as the signed-in account
         * @description Single use. The account's sign-in e-mail must be the invited one and verified (403 with errors[0].code `email_mismatch` or `email_unverified`), and the account must not already own a provider profile. A handover also requires that ownership did not change since the invitation was sent. Ownership moves atomically; the previous owner's access ends at once.
         */
        post: operations["acceptProviderClaim"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facility-invitations/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** What an invitation link offers (facility, e-mail, role, status) before accepting */
        post: operations["previewFacilityInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facility-invitations/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Join the facility with the invited role and finance access as the signed-in account
         * @description Single use, before expiry. The account's sign-in e-mail must be the invited one and verified (403 with errors[0].code `email_mismatch` or `email_unverified`). An existing member keeps their access.
         */
        post: operations["acceptFacilityInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}/review": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Verify, reject or request changes on named fields of a facility under review (staff only) */
        post: operations["reviewFacility"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}/branches": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        /** List a facility's branches */
        get: operations["listBranches"];
        put?: never;
        /** Add a branch (facility_admin) */
        post: operations["createBranch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/branches/{branch_id}/operating-hours": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                branch_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        /** Weekly opening hours of a branch (branch-local time) */
        get: operations["getOperatingHours"];
        /** Replace the weekly opening hours (facility_admin) */
        put: operations["replaceOperatingHours"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}/staff": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        /** List staff memberships (facility_admin or platform staff) */
        get: operations["listFacilityStaff"];
        put?: never;
        /** Grant a user a facility role (facility_admin) */
        post: operations["addFacilityStaff"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}/staff/{user_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
                user_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke a user's facility role (facility_admin; the last admin cannot be removed) */
        delete: operations["removeFacilityStaff"];
        options?: never;
        head?: never;
        /** Change a member's role and/or finance access (facility_admin; the last admin cannot be demoted) */
        patch: operations["updateFacilityStaff"];
        trace?: never;
    };
    "/facilities/{facility_id}/access-log": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        /** Invitations and membership changes of this facility, newest first (facility_admin) */
        get: operations["getFacilityAccessLog"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/facilities/{facility_id}/affiliations": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        /** List practitioners affiliated with a facility (facility staff) */
        get: operations["listFacilityAffiliations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/affiliations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Provider requests, or facility_admin invites, an affiliation at a branch */
        post: operations["requestAffiliation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/affiliations/{affiliation_id}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                affiliation_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Counterparty approves/declines a pending affiliation, or either side ends an active one */
        post: operations["decideAffiliation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/internal/scheduling/services/{service_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Raw scheduling facts for one offering (service-to-service, consumed by appointment-service)
         * @description Offering duration/buffer and status, provider/facility/branch status, branch time zone, whether the affiliation is active, branch opening hours, the provider's availability rules at the offering's branch, and availability exceptions overlapping [from, to). `bookable` mirrors the public catalog rule. Mesh-internal; requires a service token (`service` permission).
         */
        get: operations["getSchedulingContext"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/internal/scheduling/actors/{user_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Providers a user owns and their facility staff roles (service-to-service authorization input) */
        get: operations["getSchedulingActor"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/internal/records-access/actors/{user_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Practitioner profiles a user owns and facilities they currently staff (consumed by profile-service)
         * @description Authorization input for shared medical records: profile-service never trusts a caller's claim to belong to an organisation and asks here on every read. Mesh-internal; requires a service token (`service` permission).
         */
        get: operations["getRecordsActor"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/internal/records-access/grantees/{grantee_type}/{grantee_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Whether a provider or facility exists in the tenant, with its public name (consumed by profile-service) */
        get: operations["getRecordsGrantee"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/providers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff queue of providers in this tenant, filterable by status (oldest first) */
        get: operations["listAdminProviders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/credentials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff credential review queue (defaults to submitted; oldest first) */
        get: operations["listAdminCredentials"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/facilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff facility verification queue, filterable by status (oldest first) */
        get: operations["listAdminFacilities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/platform-fees": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Super admin — every business with its Healuxa commission (null = platform default) */
        get: operations["listPlatformFees"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/facilities/{facility_id}/platform-fee": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: string;
            };
            cookie?: never;
        };
        /** Super admin — a business's Healuxa commission and every change to it */
        get: operations["getPlatformFee"];
        /** Super admin — set the business's Healuxa commission (basis points), or null for the platform default; applies to new quotes */
        put: operations["setPlatformFee"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/hub/providers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Doctors with a one-line summary and what blocks them from being live */
        get: operations["listHubProviders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/hub/facilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Businesses with counts, commission rate and what they wait for */
        get: operations["listHubFacilities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/hub/providers/{provider_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
            };
            cookie?: never;
        };
        /** One doctor's hub row (status, licence, businesses, owner account, pending claim invitation) */
        get: operations["getAdminProviderRow"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/providers/{provider_id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Verify the waiting licence (or the one the reviewer checked in the registry) and make the doctor live */
        post: operations["approveProvider"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/providers/{provider_id}/claim-invitation": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Invite the doctor's e-mail to own the profile (replaces a pending invitation)
         * @description A claim for a profile with no owning account (e.g. from a catalogue import), otherwise a handover from the current owner (kind `transfer`, same rules as /providers/{id}/ownership-invitation). The e-mail carries a link to /{locale}/provider/claim/{token}; the response holds the token once so the link can be copied.
         */
        post: operations["inviteProviderOwner"];
        /** Withdraw the pending claim invitation, if any */
        delete: operations["revokeProviderOwnerInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/providers/{provider_id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Reject the doctor's waiting licences; the profile stays offline */
        post: operations["rejectProvider"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/facilities/{facility_id}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Approve (verify and publish), reject or ask for changes at any point before verification */
        post: operations["decideFacility"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/facilities/{facility_id}/overview": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: string;
            };
            cookie?: never;
        };
        /** One business on one page — profile, branches, staff with names, doctors, commission history */
        get: operations["getFacilityOverview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/catalog-imports/template": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Empty catalogue template (.xlsx, a .zip of one .csv per sheet, or one sheet's .csv)
         * @description Generated from the importer's schema, so it always matches what the importer accepts. Holds headers and an instructions sheet only; never any catalogue data. See docs/catalog-import.md.
         */
        get: operations["downloadCatalogImportTemplate"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/catalog-imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Import history, newest first (counts only; no issue list) */
        get: operations["listCatalogImports"];
        put?: never;
        /**
         * Upload a catalogue file and run the dry run (nothing in the catalogue changes)
         * @description The request body is the file itself (max 5 MB): an .xlsx workbook with one sheet per entity, one .csv whose file name names the sheet, or a .zip of such .csv files. The file is read without evaluating formulas or macros; rows, columns and cell sizes are capped. Every row is validated and the would-be changes are executed and rolled back, so the report matches the commit. A file that cannot be read at all is answered 422 (no job); row problems produce a job with status `invalid` and per-row issues.
         */
        post: operations["createCatalogImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/catalog-imports/{job_id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                job_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        /** One import job with its report */
        get: operations["getCatalogImport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/catalog-imports/{job_id}/commit": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                job_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Apply a validated import in one transaction (idempotent by external_ref)
         * @description Runs the import again against the current catalogue, inside one transaction, and keeps it only if every row still validates. Records are matched on `external_ref`, so re-importing a file updates instead of duplicating. New records start unverified unless a row marks them verified with a verification reference; every change is written to the audit log and the usual `catalog.*` events are staged in the same transaction. A job can be committed once, within 24 hours of its dry run.
         */
        post: operations["commitCatalogImport"];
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
        CommissionProposalInput: {
            facility_id: string;
            provider_id: string;
            /** @description Business share, in basis points, of what remains after Healuxa's commission. */
            business_share_bps: number;
            note?: string;
            /** @enum {string} */
            as_side?: "facility" | "provider";
        };
        CommissionProposal: {
            id: string;
            facility_id: string;
            provider_id: string;
            business_share_bps: number;
            /** @enum {string} */
            proposed_by_side: "facility" | "provider";
            proposed_by: string;
            note: string | null;
            /** @enum {string} */
            status: "pending" | "accepted" | "declined" | "withdrawn" | "superseded";
            decided_by: string | null;
            /** Format: date-time */
            decided_at: string | null;
            decision_note: string | null;
            /** Format: date-time */
            created_at: string;
        };
        AdminProviderRow: {
            id: string;
            display_name: string;
            title: string | null;
            type: components["schemas"]["ProviderType"];
            specialties: string[];
            languages: string[];
            status: components["schemas"]["ProviderStatus"];
            verification_status: components["schemas"]["VerificationStatus"];
            user_id: string | null;
            licences_submitted: number;
            licence_verified: boolean;
            businesses: string[];
            /** Format: date-time */
            created_at: string;
            /**
             * @description What blocks the doctor from being live.
             * @enum {string|null}
             */
            needs: "review_licence" | "add_licence" | "activate" | null;
            /** @description The member account that manages this profile; null when unclaimed (e.g. imported). */
            owner?: components["schemas"]["OwnerAccount"] | null;
            /** @description A pending invitation to claim (unowned) or take over (handover) the profile. */
            claim?: components["schemas"]["PendingClaim"] | null;
        };
        OwnerAccount: {
            user_id: string;
            full_name: string | null;
            username: string | null;
            email: string | null;
        };
        PendingClaim: {
            id: string;
            email: string;
            /**
             * @description claim = unowned profile; transfer = handover from the current owner
             * @enum {string}
             */
            kind?: "claim" | "transfer";
            /** Format: date-time */
            created_at: string;
            /** Format: date-time */
            expires_at: string;
        };
        ClaimInvitationInput: {
            /** Format: email */
            email: string;
            /**
             * @description Language of the invitation e-mail
             * @default en
             * @enum {string}
             */
            locale: "en" | "ar" | "fa";
        };
        ClaimInvitation: {
            id: string;
            provider_id: string;
            email: string;
            /**
             * @description claim = unowned profile; transfer = handover from the current owner
             * @enum {string}
             */
            kind?: "claim" | "transfer";
            /** @enum {string} */
            status: "pending" | "accepted" | "revoked";
            /** Format: date-time */
            created_at: string;
            /** Format: date-time */
            expires_at: string;
            /** Format: date-time */
            accepted_at?: string | null;
            /** Format: date-time */
            revoked_at?: string | null;
            /** @description Only when created: the secret for the claim link, shown once */
            token?: string | null;
            /** @description Only when created - whether the e-mail was queued */
            email_sent?: boolean | null;
        };
        ClaimPreview: {
            provider_id: string;
            display_name: string;
            title: string | null;
            type: components["schemas"]["ProviderType"];
            specialties: string[];
            email: string;
            /** @enum {string} */
            kind?: "claim" | "transfer";
            /** @enum {string} */
            status: "pending" | "accepted" | "revoked" | "expired";
        };
        AccessAuditEntry: {
            id: string;
            /** @enum {string} */
            action: "invitation_created" | "invitation_revoked" | "invitation_accepted" | "ownership_claimed" | "ownership_transferred" | "member_added" | "member_updated" | "member_removed";
            actor_id: string;
            actor_name?: string | null;
            subject_user_id?: string | null;
            subject_name?: string | null;
            invitation_id?: string | null;
            /** @description Ids and enum values only - role, finance_access, kind, previous_user_id, or from/to for member_updated. */
            detail: {
                [key: string]: unknown;
            };
            /** Format: date-time */
            created_at: string;
        };
        ClaimResult: {
            provider_id: string;
            display_name: string;
        };
        AdminFacilityRow: {
            id: string;
            name: string;
            type: components["schemas"]["FacilityType"];
            city: string | null;
            status: components["schemas"]["ProviderStatus"];
            verification_status: components["schemas"]["VerificationStatus"];
            is_test: boolean;
            booking_enabled: boolean;
            branches: number;
            staff: number;
            doctors: number;
            platform_fee_bps: number | null;
            /** Format: date-time */
            submitted_at: string | null;
            /** Format: date-time */
            created_at: string;
            /** @enum {string|null} */
            needs: "review" | "incomplete" | "changes_requested" | null;
        };
        ProviderApproval: {
            note: string;
            /** @description The licence the reviewer checked in the official registry, when none is on file. */
            licence?: {
                issuing_authority: string;
                number: string;
                /** Format: date */
                valid_until?: string | null;
            };
        };
        ProviderRejection: {
            note: string;
        };
        AdminFacilityDecision: {
            /** @enum {string} */
            decision: "approve" | "reject" | "request_changes";
            note: string;
            fields?: components["schemas"]["FacilityField"][];
        };
        AdminFacilityOverview: {
            facility: components["schemas"]["Facility"];
            row: components["schemas"]["AdminFacilityRow"];
            branches: components["schemas"]["Branch"][];
            staff: {
                user_id: string;
                role: components["schemas"]["StaffRole"];
                full_name: string | null;
                email: string | null;
                username: string | null;
                /** Format: date-time */
                created_at: string;
            }[];
            doctors: {
                provider_id: string;
                display_name: string;
                title: string | null;
                status: components["schemas"]["ProviderStatus"];
                verification_status: components["schemas"]["VerificationStatus"];
                branches: string[];
                affiliation_status: string;
            }[];
            pending_invitations: number;
            fee_history: {
                old_bps: number | null;
                new_bps: number | null;
                changed_by: string;
                note: string | null;
                /** Format: date-time */
                created_at: string;
            }[];
        };
        BusinessPlatformFee: {
            facility_id: string;
            facility_name: string;
            type: components["schemas"]["FacilityType"];
            city: string | null;
            verification_status: components["schemas"]["VerificationStatus"];
            is_test: boolean;
            /** @description Basis points; null = platform default. */
            platform_fee_bps: number | null;
            /** @description Changes, newest first (empty in the list view). */
            history: {
                id: string;
                old_bps: number | null;
                new_bps: number | null;
                changed_by: string;
                note: string | null;
                /** Format: date-time */
                created_at: string;
            }[];
        };
        CommissionAgreement: {
            facility_id: string;
            facility_name: string;
            provider_id: string;
            provider_name: string;
            /** @description The accepted share; null when none is agreed yet. */
            business_share_bps: number | null;
            /** Format: date-time */
            agreed_at: string | null;
            pending: components["schemas"]["CommissionProposal"] | null;
            history: components["schemas"]["CommissionProposal"][];
            /** @description Healuxa's commission for this business set by the super admin; null = platform default. */
            platform_fee_bps?: number | null;
            my_sides: ("facility" | "provider")[];
        };
        SchedulingContext: {
            offering: {
                id: string;
                provider_id: string;
                facility_id: string;
                branch_id: string;
                name: string;
                category: string;
                duration_minutes: number;
                buffer_minutes: number;
                mode: string;
                status: string;
                price_type: string;
                professional_fee_minor: number | null;
                facility_fee_minor: number | null;
                currency: string;
            };
            provider: {
                id: string;
                /** @description Owner account; null for an unclaimed profile loaded by a catalogue import. */
                user_id: string | null;
                status: string;
                verification_status: string;
            };
            facility: {
                id: string;
                status: string;
                verification_status: string;
            };
            branch: {
                id: string;
                facility_id: string;
                /** @description IANA time zone */
                timezone: string;
                status: string;
            };
            affiliation_active: boolean;
            bookable: boolean;
            operating_hours: {
                /** @description 0 = Monday (ISO) */
                weekday: number;
                /** @description Branch-local minutes since midnight */
                start_minute: number;
                end_minute: number;
            }[];
            availability_rules: {
                id: string;
                weekday: number;
                start_minute: number;
                end_minute: number;
                /** Format: date */
                effective_from: string;
                /** Format: date */
                effective_until: string | null;
            }[];
            exceptions: {
                id: string;
                branch_id: string | null;
                /** Format: date-time */
                starts_at: string;
                /** Format: date-time */
                ends_at: string;
                reason: string;
            }[];
        };
        SchedulingActor: {
            user_id: string;
            provider_ids: string[];
            facility_roles: {
                facility_id: string;
                /** @enum {string} */
                role: "facility_admin" | "scheduler" | "billing";
            }[];
        };
        RecordsActor: {
            user_id: string;
            providers: {
                id: string;
                status: components["schemas"]["ProviderStatus"];
                verification_status: components["schemas"]["VerificationStatus"];
            }[];
            facilities: {
                id: string;
                /** @enum {string} */
                role: "facility_admin" | "scheduler" | "billing";
                status: string;
                verification_status: components["schemas"]["VerificationStatus"];
            }[];
        };
        RecordsGrantee: {
            /** @enum {string} */
            type: "provider" | "facility";
            id: string;
            name: string;
            status: string;
            verification_status: components["schemas"]["VerificationStatus"];
        };
        /** @enum {string} */
        ProviderType: "doctor" | "clinic" | "therapist" | "trainer" | "nutritionist" | "pharmacy" | "brand" | "home_visit";
        /** @enum {string} */
        ProviderStatus: "pending" | "active" | "suspended" | "offboarded";
        /** @enum {string} */
        VerificationStatus: "unverified" | "draft" | "under_review" | "changes_requested" | "verified" | "rejected";
        /** @description Text keyed by BCP 47 language tag (en, ar, fa, fr, de). */
        LocalizedText: {
            [key: string]: string;
        };
        Provider: {
            /** @description Owner/staff view only. */
            readonly content_license_version?: string | null;
            /**
             * Format: date-time
             * @description Owner/staff view only.
             */
            readonly content_license_accepted_at?: string | null;
            id: components["schemas"]["Id"];
            type: components["schemas"]["ProviderType"];
            display_name: string;
            /** @description Professional title, e.g. 'Consultant Infectious Diseases'. */
            title?: string;
            bio?: components["schemas"]["LocalizedText"];
            specialties: string[];
            languages: string[];
            /** @description Read-model cache owned by Review service. */
            readonly quality_score?: number | null;
            /** @description Read-model cache owned by Provider Success. */
            readonly success_score?: number | null;
            status: components["schemas"]["ProviderStatus"];
            verification_status: components["schemas"]["VerificationStatus"];
            /** @description Public summary of verified credentials (authority, kind, expiry) — never numbers. */
            readonly verified_credentials?: {
                kind?: components["schemas"]["CredentialKind"];
                issuing_authority?: string;
                /** Format: date */
                valid_until?: string | null;
            }[];
            /** @description Owner account; returned to owner and staff only. Null for an unclaimed profile loaded by a catalogue import. */
            readonly user_id?: string | null;
            readonly version?: number;
            created_at?: components["schemas"]["Timestamp"];
            updated_at?: components["schemas"]["Timestamp"];
        };
        ProviderInput: {
            /**
             * @description Content Rights: the owner confirms they hold the rights to this information and grants Healuxa a licence to publish it. Required; recorded with licence version and timestamp.
             * @constant
             */
            accept_content_license: true;
            type: components["schemas"]["ProviderType"];
            display_name: string;
            title?: string;
            bio?: components["schemas"]["LocalizedText"];
            specialties: string[];
            languages: string[];
        };
        ProviderPatch: {
            /**
             * @description (Re-)accept the current content publication licence.
             * @constant
             */
            accept_content_license?: true;
            display_name?: string;
            title?: string;
            bio?: components["schemas"]["LocalizedText"];
            specialties?: string[];
            languages?: string[];
        };
        StatusChange: {
            status: components["schemas"]["ProviderStatus"];
            reason: string;
        };
        /** @enum {string} */
        CredentialKind: "professional_license" | "board_certification" | "malpractice_insurance" | "other";
        Credential: {
            id: components["schemas"]["Id"];
            provider_id: components["schemas"]["Id"];
            kind: components["schemas"]["CredentialKind"];
            /** @description e.g. DHA, DOH, MOHAP */
            issuing_authority: string;
            /** @description ISO 3166-2, e.g. AE-DU */
            jurisdiction?: string;
            number: string;
            /** Format: date */
            valid_from?: string | null;
            /** Format: date */
            valid_until?: string | null;
            /** @description Encrypted object-storage key of the uploaded document. */
            document_ref?: string | null;
            /** @enum {string} */
            status: "submitted" | "verified" | "rejected" | "expired";
            review_note?: string | null;
            /** Format: date-time */
            reviewed_at?: string | null;
        };
        CredentialInput: {
            kind: components["schemas"]["CredentialKind"];
            issuing_authority: string;
            jurisdiction?: string;
            number: string;
            /** Format: date */
            valid_from?: string;
            /** Format: date */
            valid_until?: string;
            document_ref?: string;
        };
        AdminCredential: components["schemas"]["Credential"] & {
            submitted_at: components["schemas"]["Timestamp"];
        };
        ReviewDecision: {
            /** @enum {string} */
            decision: "verify" | "reject";
            /** @description Required when rejecting. */
            note?: string;
        };
        /** @enum {string} */
        FacilityType: "clinic" | "hospital" | "laboratory" | "medical_center" | "day_surgery" | "diagnostic_center" | "pharmacy" | "wellness_center";
        Facility: {
            /** @description Owner/staff view only. */
            readonly content_license_version?: string | null;
            /**
             * Format: date-time
             * @description Owner/staff view only.
             */
            readonly content_license_accepted_at?: string | null;
            id: components["schemas"]["Id"];
            type: components["schemas"]["FacilityType"];
            name: string;
            description?: components["schemas"]["LocalizedText"];
            /** @description Returned to facility staff and platform staff only. */
            license_authority?: string | null;
            /** @description Returned to facility staff and platform staff only. */
            license_number?: string | null;
            website?: string | null;
            phone?: string | null;
            /** @description Public contact e-mail shown on the profile. */
            public_email?: string | null;
            city?: string | null;
            /** @enum {string} */
            status: "pending" | "active" | "suspended" | "offboarded";
            verification_status: components["schemas"]["VerificationStatus"];
            /** @description Bookings are on (only once verified; never for test facilities). */
            booking_enabled?: boolean;
            created_at?: components["schemas"]["Timestamp"];
            /** @description Responsible person's e-mail. Facility and platform staff only. */
            contact_email?: string | null;
            /** @description Test profile: never public, bookable or announced. Staff view only. */
            is_test?: boolean;
            /**
             * Format: date-time
             * @description Staff view only.
             */
            submitted_at?: string | null;
            /** @description Staff view only. */
            review_note?: string | null;
            /** @description Fields a reviewer asked to correct. */
            review_fields?: components["schemas"]["FacilityField"][];
            /** @description Healuxa's commission for this business in basis points, set by the super admin (private view only); null = platform default. */
            platform_fee_bps?: number | null;
            /** @description True when the caller sees the private view (facility staff or platform reviewers). */
            private_view?: boolean;
            /** @description The caller's role at this facility. */
            my_role?: components["schemas"]["StaffRole"] | null;
            /** @description Whether the caller may see this facility's transactions (private view only). */
            my_finance_access?: boolean;
        };
        /** @enum {string} */
        FacilityField: "name" | "type" | "city" | "description" | "contact_email" | "public_email" | "phone" | "website" | "license_authority" | "license_number" | "accept_content_license" | "branches";
        /** @description Create a facility. Type, name, city and contact e-mail save a private draft. Sending the licence and accept_content_license too submits it for review at once. */
        FacilityInput: {
            /**
             * @description Content Rights: the owner confirms they hold the rights to this information and grants Healuxa a licence to publish it. Recorded with licence version and timestamp; required to submit.
             * @constant
             */
            accept_content_license?: true;
            type: components["schemas"]["FacilityType"];
            name: string;
            city?: string;
            contact_email?: string;
            public_email?: string;
            /** @default false */
            is_test: boolean;
            description?: components["schemas"]["LocalizedText"];
            license_authority?: string;
            license_number?: string;
            website?: string;
            phone?: string;
        };
        FacilityPatch: {
            /**
             * @description (Re-)accept the current content publication licence.
             * @constant
             */
            accept_content_license?: true;
            name?: string;
            city?: string;
            description?: components["schemas"]["LocalizedText"];
            website?: string;
            phone?: string;
            contact_email?: string;
            public_email?: string;
            /** @description Until verified. */
            license_authority?: string;
            /** @description Until verified. */
            license_number?: string;
            /** @description Only once verified; never for test facilities. */
            booking_enabled?: boolean;
        };
        FacilitySubmit: {
            /** @constant */
            accept_content_license: true;
            license_authority?: string;
            license_number?: string;
        };
        FacilityReviewDecision: {
            /** @enum {string} */
            decision: "verify" | "reject" | "request_changes";
            /** @description Required when rejecting or requesting changes. */
            note?: string;
            /** @description Required for request_changes. */
            fields?: components["schemas"]["FacilityField"][];
        };
        InvitationInput: {
            email: string;
            role: components["schemas"]["StaffRole"];
            /**
             * @description Also let the member see the facility's transactions (implied for facility_admin and billing).
             * @default false
             */
            finance_access: boolean;
            /**
             * @description Language of the invitation e-mail.
             * @default en
             * @enum {string}
             */
            locale: "en" | "ar" | "fa";
        };
        Invitation: {
            id: components["schemas"]["Id"];
            facility_id: components["schemas"]["Id"];
            email: string;
            role: components["schemas"]["StaffRole"];
            finance_access?: boolean;
            /** @enum {string} */
            status: "pending" | "accepted" | "revoked";
            created_at: components["schemas"]["Timestamp"];
            expires_at: components["schemas"]["Timestamp"];
            /** Format: date-time */
            accepted_at?: string | null;
            /** Format: date-time */
            revoked_at?: string | null;
            /** @description Only in the response that creates the invitation. */
            token?: string | null;
            /** @description Only in the creating response; whether the invitation e-mail was queued. */
            email_sent?: boolean | null;
        };
        InvitationToken: {
            token: string;
        };
        InvitationPreview: {
            facility_id: components["schemas"]["Id"];
            facility_name: string;
            facility_type: components["schemas"]["FacilityType"];
            email: string;
            role: components["schemas"]["StaffRole"];
            finance_access?: boolean;
            /** @enum {string} */
            status: "pending" | "accepted" | "revoked" | "expired";
        };
        Branch: {
            id: components["schemas"]["Id"];
            facility_id: components["schemas"]["Id"];
            name: string;
            address_line?: string;
            city: string;
            emirate?: string | null;
            /** @description ISO 3166-1 alpha-2 */
            country: string;
            /** @description IANA zone, e.g. Asia/Dubai */
            timezone: string;
            latitude?: number | null;
            longitude?: number | null;
            phone?: string | null;
            /** @enum {string} */
            status?: "active" | "closed";
        };
        BranchInput: {
            name: string;
            address_line: string;
            city: string;
            emirate?: string;
            country: string;
            timezone: string;
            latitude?: number;
            longitude?: number;
            phone?: string;
        };
        TimeWindow: {
            /** @description 0 = Monday … 6 = Sunday (ISO) */
            weekday: number;
            start: string;
            end: string;
        };
        OperatingHours: {
            readonly branch_id?: string;
            readonly timezone?: string;
            windows: components["schemas"]["TimeWindow"][];
        };
        /** @enum {string} */
        StaffRole: "facility_admin" | "scheduler" | "billing";
        StaffMember: {
            facility_id: components["schemas"]["Id"];
            user_id: components["schemas"]["Id"];
            role: components["schemas"]["StaffRole"];
            /** @description Finance access granted on top of the role. */
            finance_access?: boolean;
            /** @description Whether the member may see the facility's transactions (facility_admin, billing or finance_access). */
            can_view_finance?: boolean;
            created_at?: components["schemas"]["Timestamp"];
            /** Format: date-time */
            updated_at?: string | null;
            /** @description From identity-service (staff list only). */
            full_name?: string | null;
            /** @description Sign-in e-mail (staff list only). */
            email?: string | null;
            username?: string | null;
        };
        StaffMemberPatch: {
            role?: components["schemas"]["StaffRole"];
            finance_access?: boolean;
        };
        StaffMemberInput: {
            user_id: components["schemas"]["Id"];
            role: components["schemas"]["StaffRole"];
        };
        Affiliation: {
            id: components["schemas"]["Id"];
            provider_id: components["schemas"]["Id"];
            facility_id: components["schemas"]["Id"];
            branch_id: components["schemas"]["Id"];
            /** @enum {string} */
            status: "pending" | "active" | "declined" | "ended";
            /** @enum {string} */
            initiated_by: "provider" | "facility";
            /** Format: date-time */
            decided_at?: string | null;
            created_at?: components["schemas"]["Timestamp"];
        };
        AffiliationInput: {
            provider_id: components["schemas"]["Id"];
            branch_id: components["schemas"]["Id"];
        };
        AffiliationDecision: {
            /** @enum {string} */
            decision: "approve" | "decline" | "end";
        };
        ServiceOffering: {
            id: components["schemas"]["Id"];
            provider_id: components["schemas"]["Id"];
            facility_id?: components["schemas"]["Id"];
            branch_id: components["schemas"]["Id"];
            category: string;
            name: string;
            description?: components["schemas"]["LocalizedText"];
            duration_minutes: number;
            /** @description Turnaround after each appointment. */
            buffer_minutes?: number;
            /** @enum {string} */
            mode?: "in_person" | "home_visit";
            /** @enum {string} */
            price_type: "fixed" | "from" | "on_request";
            /** @description Total = professional_fee + facility_fee. Null when on_request. */
            price?: components["schemas"]["Money"] | null;
            professional_fee?: components["schemas"]["Money"] | null;
            facility_fee?: components["schemas"]["Money"] | null;
            /** @enum {string} */
            status: "draft" | "active" | "retired";
            /**
             * @description Laboratory tests: where the sample is taken.
             * @enum {string|null}
             */
            sample_collection?: "in_center" | "home" | "both" | null;
            preparation?: components["schemas"]["LocalizedText"];
            /** @description Usual time to the result, in hours. */
            turnaround_hours?: number | null;
        };
        ServiceOfferingInput: {
            branch_id: components["schemas"]["Id"];
            category: string;
            name: string;
            description?: components["schemas"]["LocalizedText"];
            duration_minutes: number;
            /** @default 0 */
            buffer_minutes: number;
            /**
             * @default in_person
             * @enum {string}
             */
            mode: "in_person" | "home_visit";
            /** @enum {string} */
            price_type: "fixed" | "from" | "on_request";
            professional_fee_minor?: number;
            facility_fee_minor?: number;
            /** @default AED */
            currency: string;
            /**
             * @description Laboratory tests: where the sample is taken.
             * @enum {string}
             */
            sample_collection?: "in_center" | "home" | "both";
            preparation?: components["schemas"]["LocalizedText"];
            /** @description Usual time to the result. */
            turnaround_hours?: number;
        };
        ServiceOfferingPatch: {
            name?: string;
            description?: components["schemas"]["LocalizedText"];
            duration_minutes?: number;
            buffer_minutes?: number;
            /** @enum {string} */
            price_type?: "fixed" | "from" | "on_request";
            professional_fee_minor?: number;
            facility_fee_minor?: number;
            /** @enum {string} */
            status?: "draft" | "active" | "retired";
            /**
             * @description Laboratory tests: where the sample is taken; null clears it.
             * @enum {string|null}
             */
            sample_collection?: "in_center" | "home" | "both" | null;
            preparation?: components["schemas"]["LocalizedText"];
            /** @description Usual time to the result; null clears it. */
            turnaround_hours?: number | null;
        };
        AvailabilityRule: {
            id: components["schemas"]["Id"];
            provider_id: components["schemas"]["Id"];
            branch_id: components["schemas"]["Id"];
            /** @description Branch timezone the times are expressed in. */
            readonly timezone?: string;
            weekday: number;
            start: string;
            end: string;
            /** Format: date */
            effective_from: string;
            /** Format: date */
            effective_until?: string | null;
        };
        AvailabilityRuleInput: {
            branch_id: components["schemas"]["Id"];
            weekday: number;
            start: string;
            end: string;
            /** Format: date */
            effective_from: string;
            /** Format: date */
            effective_until?: string;
        };
        AvailabilityException: {
            id: components["schemas"]["Id"];
            provider_id: components["schemas"]["Id"];
            /** @description Null = applies at every branch. */
            branch_id?: string | null;
            /** Format: date-time */
            starts_at: string;
            /** Format: date-time */
            ends_at: string;
            /** @enum {string} */
            reason: "leave" | "public_holiday" | "training" | "other";
        };
        AvailabilityExceptionInput: {
            branch_id?: components["schemas"]["Id"];
            /** Format: date-time */
            starts_at: string;
            /** Format: date-time */
            ends_at: string;
            /** @enum {string} */
            reason: "leave" | "public_holiday" | "training" | "other";
        };
        /** @enum {string} */
        CatalogImportSheet: "facilities" | "branches" | "opening_hours" | "practitioners" | "services" | "offerings" | "affiliations" | "availability";
        CatalogImportSheetSummary: {
            rows: number;
            created: number;
            updated: number;
            unchanged: number;
            /** @description Rows with at least one error. */
            errors: number;
        };
        CatalogImportIssue: {
            /** @enum {string} */
            severity: "error" | "warning";
            sheet?: string | null;
            /** @description Spreadsheet row number (the header is row 1). */
            row?: number | null;
            column?: string | null;
            message: string;
        };
        CatalogImportJob: {
            id: components["schemas"]["Id"];
            filename: string;
            /** @enum {string} */
            file_format: "xlsx" | "csv" | "zip";
            file_size: number;
            file_sha256?: string;
            /**
             * @description validated = dry run passed, can be committed; invalid = dry run found errors; committed = applied; failed = the commit found errors (nothing written).
             * @enum {string}
             */
            status: "validated" | "invalid" | "committed" | "failed";
            row_count: number;
            error_count: number;
            warning_count: number;
            /** @description Per sheet present in the file. */
            sheets: {
                [key: string]: components["schemas"]["CatalogImportSheetSummary"];
            };
            created_by: string;
            /** Format: date-time */
            created_at: string;
            committed_by?: string | null;
            /** Format: date-time */
            committed_at?: string | null;
            /**
             * Format: date-time
             * @description Last moment a validated job can be committed.
             */
            commit_deadline?: string | null;
        };
        CatalogImportJobDetail: components["schemas"]["CatalogImportJob"] & {
            /** @description Errors and warnings (at most 2,000 reported; error_count has the full count). */
            issues: components["schemas"]["CatalogImportIssue"][];
        };
        /** @description ULID/UUID identifier. */
        Id: string;
        /** Format: date-time */
        Timestamp: string;
        PageMeta: {
            /** @description Cursor for the next page; null when no more pages. */
            next_cursor?: string | null;
            limit: number;
            has_more: boolean;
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
        Money: {
            /** @description Amount in minor units (e.g. fils). */
            amount_minor: number;
            /** @default AED */
            currency: string;
        };
    };
    responses: {
        /** @description Conflict (including idempotency_conflict). */
        Conflict: {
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
        /** @description Semantically invalid request. */
        Unprocessable: {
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
        /** @description Missing or invalid token. */
        Unauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
    };
    parameters: {
        ProviderId: components["schemas"]["Id"];
        FacilityId: components["schemas"]["Id"];
        /** @description Page size (cursor pagination). */
        Limit: number;
        /** @description Opaque cursor returned by the previous page. */
        Cursor: string;
        /** @description Client-generated unique key for safe retries of mutating requests. Same key + same body replays the original response; same key + different body returns 409 idempotency_conflict. */
        IdempotencyKey: string;
        /** @description Optimistic concurrency control (ETag) for updates. */
        IfMatch: string;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    searchProviders: {
        parameters: {
            query?: {
                type?: components["schemas"]["ProviderType"];
                specialty?: string;
                language?: string;
                city?: string;
                /** @description lat,lng */
                near?: string;
                radius_km?: number;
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
                    "application/json": {
                        data: components["schemas"]["Provider"][];
                        page: components["schemas"]["PageMeta"];
                    };
                };
            };
        };
    };
    createProvider: {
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
                "application/json": components["schemas"]["ProviderInput"];
            };
        };
        responses: {
            /** @description Created (status pending, verification unverified) */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Provider"];
                };
            };
            409: components["responses"]["Conflict"];
        };
    };
    getMyProvider: {
        parameters: {
            query?: never;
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
                    "application/json": components["schemas"]["Provider"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    getProviderByUser: {
        parameters: {
            query: {
                user_id: string;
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
                    "application/json": components["schemas"]["Provider"];
                };
            };
            404: components["responses"]["NotFound"];
            422: components["responses"]["Unprocessable"];
        };
    };
    getProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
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
                    "application/json": components["schemas"]["Provider"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    updateProvider: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optimistic concurrency control (ETag) for updates. */
                "If-Match"?: components["parameters"]["IfMatch"];
            };
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProviderPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Provider"];
                };
            };
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    changeProviderStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StatusChange"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Provider"];
                };
            };
            404: components["responses"]["NotFound"];
            422: components["responses"]["Unprocessable"];
        };
    };
    listCredentials: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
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
                        data: components["schemas"]["Credential"][];
                    };
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    submitCredential: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CredentialInput"];
            };
        };
        responses: {
            /** @description Created (status submitted) */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Credential"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    reviewCredential: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
                credential_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReviewDecision"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Credential"];
                };
            };
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listProviderAffiliations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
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
                        data: components["schemas"]["Affiliation"][];
                    };
                };
            };
        };
    };
    getProfileOwnerInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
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
                        invitation: components["schemas"]["ClaimInvitation"] | null;
                    };
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    inviteProfileOwner: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ClaimInvitationInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClaimInvitation"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    revokeProfileOwnerInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Withdrawn (or nothing was pending) */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getProviderAccessLog: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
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
                        data: components["schemas"]["AccessAuditEntry"][];
                    };
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    createServiceOffering: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ServiceOfferingInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServiceOffering"];
                };
            };
            422: components["responses"]["Unprocessable"];
        };
    };
    listAvailabilityRules: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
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
                        data: components["schemas"]["AvailabilityRule"][];
                    };
                };
            };
        };
    };
    createAvailabilityRule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AvailabilityRuleInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AvailabilityRule"];
                };
            };
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    listAvailabilityExceptions: {
        parameters: {
            query?: {
                from?: string;
                to?: string;
            };
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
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
                        data: components["schemas"]["AvailabilityException"][];
                    };
                };
            };
        };
    };
    createAvailabilityException: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["ProviderId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AvailabilityExceptionInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AvailabilityException"];
                };
            };
            422: components["responses"]["Unprocessable"];
        };
    };
    deleteAvailabilityRule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                rule_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            404: components["responses"]["NotFound"];
        };
    };
    listServices: {
        parameters: {
            query?: {
                category?: string;
                provider_id?: components["schemas"]["Id"];
                facility_id?: components["schemas"]["Id"];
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
                    "application/json": {
                        data: components["schemas"]["ServiceOffering"][];
                        page: components["schemas"]["PageMeta"];
                    };
                };
            };
        };
    };
    getServiceOffering: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                service_id: components["schemas"]["Id"];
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
                    "application/json": components["schemas"]["ServiceOffering"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    updateServiceOffering: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                service_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ServiceOfferingPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServiceOffering"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    searchFacilities: {
        parameters: {
            query?: {
                type?: components["schemas"]["FacilityType"];
                city?: string;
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
                    "application/json": {
                        data: components["schemas"]["Facility"][];
                        page: components["schemas"]["PageMeta"];
                    };
                };
            };
        };
    };
    createFacility: {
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
                "application/json": components["schemas"]["FacilityInput"];
            };
        };
        responses: {
            /** @description Created (status pending, verification unverified) */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Facility"];
                };
            };
        };
    };
    listMyFacilities: {
        parameters: {
            query?: never;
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
                    "application/json": {
                        data: components["schemas"]["Facility"][];
                    };
                };
            };
        };
    };
    getFacility: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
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
                    "application/json": components["schemas"]["Facility"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    updateFacility: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FacilityPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Facility"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    listCommissions: {
        parameters: {
            query?: {
                facility_id?: string;
                provider_id?: string;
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
                    "application/json": {
                        data: components["schemas"]["CommissionAgreement"][];
                    };
                };
            };
            403: components["responses"]["Forbidden"];
            422: components["responses"]["Unprocessable"];
        };
    };
    proposeCommission: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CommissionProposalInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CommissionAgreement"];
                };
            };
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    decideCommission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                proposal_id: string;
                action: "accept" | "decline" | "withdraw";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    note?: string;
                };
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CommissionAgreement"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    submitFacility: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FacilitySubmit"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Facility"];
                };
            };
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    listFacilityInvitations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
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
                        data: components["schemas"]["Invitation"][];
                    };
                };
            };
        };
    };
    inviteToFacility: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvitationInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Invitation"];
                };
            };
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
        };
    };
    revokeFacilityInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
                invitation_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Revoked */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            404: components["responses"]["NotFound"];
        };
    };
    previewProviderClaim: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvitationToken"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClaimPreview"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    acceptProviderClaim: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvitationToken"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClaimResult"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    previewFacilityInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvitationToken"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationPreview"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    acceptFacilityInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvitationToken"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffMember"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    reviewFacility: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FacilityReviewDecision"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Facility"];
                };
            };
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listBranches: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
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
                        data: components["schemas"]["Branch"][];
                    };
                };
            };
        };
    };
    createBranch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BranchInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Branch"];
                };
            };
        };
    };
    getOperatingHours: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                branch_id: components["schemas"]["Id"];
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
                    "application/json": components["schemas"]["OperatingHours"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    replaceOperatingHours: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                branch_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OperatingHours"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OperatingHours"];
                };
            };
            422: components["responses"]["Unprocessable"];
        };
    };
    listFacilityStaff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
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
                        data: components["schemas"]["StaffMember"][];
                    };
                };
            };
        };
    };
    addFacilityStaff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StaffMemberInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffMember"];
                };
            };
            409: components["responses"]["Conflict"];
        };
    };
    removeFacilityStaff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
                user_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    updateFacilityStaff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
                user_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StaffMemberPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffMember"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    getFacilityAccessLog: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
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
                        data: components["schemas"]["AccessAuditEntry"][];
                    };
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listFacilityAffiliations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: components["parameters"]["FacilityId"];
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
                        data: components["schemas"]["Affiliation"][];
                    };
                };
            };
        };
    };
    requestAffiliation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AffiliationInput"];
            };
        };
        responses: {
            /** @description Created (status pending) */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Affiliation"];
                };
            };
            409: components["responses"]["Conflict"];
        };
    };
    decideAffiliation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                affiliation_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AffiliationDecision"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Affiliation"];
                };
            };
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    getSchedulingContext: {
        parameters: {
            query: {
                tenant_id: string;
                from: components["schemas"]["Timestamp"];
                /** @description At most 62 days after from. */
                to: components["schemas"]["Timestamp"];
            };
            header?: never;
            path: {
                service_id: components["schemas"]["Id"];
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
                    "application/json": components["schemas"]["SchedulingContext"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            422: components["responses"]["Unprocessable"];
        };
    };
    getSchedulingActor: {
        parameters: {
            query: {
                tenant_id: string;
            };
            header?: never;
            path: {
                user_id: components["schemas"]["Id"];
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
                    "application/json": components["schemas"]["SchedulingActor"];
                };
            };
            403: components["responses"]["Forbidden"];
        };
    };
    getRecordsActor: {
        parameters: {
            query: {
                tenant_id: string;
            };
            header?: never;
            path: {
                user_id: components["schemas"]["Id"];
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
                    "application/json": components["schemas"]["RecordsActor"];
                };
            };
            403: components["responses"]["Forbidden"];
        };
    };
    getRecordsGrantee: {
        parameters: {
            query: {
                tenant_id: string;
            };
            header?: never;
            path: {
                grantee_type: "provider" | "facility";
                grantee_id: components["schemas"]["Id"];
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
                    "application/json": components["schemas"]["RecordsGrantee"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listAdminProviders: {
        parameters: {
            query?: {
                status?: components["schemas"]["ProviderStatus"];
                verification_status?: components["schemas"]["VerificationStatus"];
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
            /** @description OK (private provider view) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["Provider"][];
                        page: components["schemas"]["PageMeta"];
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    listAdminCredentials: {
        parameters: {
            query?: {
                status?: "submitted" | "verified" | "rejected";
                provider_id?: components["schemas"]["Id"];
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
                    "application/json": {
                        data: components["schemas"]["AdminCredential"][];
                        page: components["schemas"]["PageMeta"];
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    listAdminFacilities: {
        parameters: {
            query?: {
                status?: components["schemas"]["ProviderStatus"];
                verification_status?: components["schemas"]["VerificationStatus"];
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
            /** @description OK (private facility view, including license fields) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["Facility"][];
                        page: components["schemas"]["PageMeta"];
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    listPlatformFees: {
        parameters: {
            query?: {
                /** @description Part of the business name */
                q?: string;
                limit?: number;
                offset?: number;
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
                    "application/json": {
                        data: components["schemas"]["BusinessPlatformFee"][];
                        has_more: boolean;
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    getPlatformFee: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: string;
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
                    "application/json": components["schemas"]["BusinessPlatformFee"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    setPlatformFee: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description Basis points; 1000 = 10%. Null = platform default. */
                    platform_fee_bps: number | null;
                    note?: string;
                };
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessPlatformFee"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            422: components["responses"]["Unprocessable"];
        };
    };
    listHubProviders: {
        parameters: {
            query?: {
                /** @description Name (or city for businesses) */
                q?: string;
                /** @description attention = waiting for a decision or unfinished; live; inactive; all */
                group?: "attention" | "live" | "inactive" | "all";
                limit?: number;
                offset?: number;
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
                    "application/json": {
                        data: components["schemas"]["AdminProviderRow"][];
                        has_more: boolean;
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    listHubFacilities: {
        parameters: {
            query?: {
                /** @description Name (or city for businesses) */
                q?: string;
                /** @description attention = waiting for a decision or unfinished; live; inactive; all */
                group?: "attention" | "live" | "inactive" | "all";
                limit?: number;
                offset?: number;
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
                    "application/json": {
                        data: components["schemas"]["AdminFacilityRow"][];
                        has_more: boolean;
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    getAdminProviderRow: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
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
                    "application/json": components["schemas"]["AdminProviderRow"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    approveProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProviderApproval"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProviderRow"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    inviteProviderOwner: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ClaimInvitationInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClaimInvitation"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    revokeProviderOwnerInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Withdrawn (or nothing was pending) */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    rejectProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProviderRejection"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProviderRow"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    decideFacility: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AdminFacilityDecision"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminFacilityRow"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            422: components["responses"]["Unprocessable"];
        };
    };
    getFacilityOverview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                facility_id: string;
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
                    "application/json": components["schemas"]["AdminFacilityOverview"];
                };
            };
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    downloadCatalogImportTemplate: {
        parameters: {
            query?: {
                format?: "xlsx" | "csv";
                /** @description With format=csv, return only this sheet's .csv instead of the .zip. */
                sheet?: components["schemas"]["CatalogImportSheet"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The template file (Content-Disposition attachment). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                    "application/zip": string;
                    "text/csv": string;
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listCatalogImports: {
        parameters: {
            query?: {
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
                    "application/json": {
                        data: components["schemas"]["CatalogImportJob"][];
                        page: components["schemas"]["PageMeta"];
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    createCatalogImport: {
        parameters: {
            query: {
                /** @description Original file name; its extension selects the format and, for .csv, the sheet. */
                filename: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/octet-stream": string;
            };
        };
        responses: {
            /** @description Job with its dry-run report. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogImportJobDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            413: components["responses"]["Unprocessable"];
            422: components["responses"]["Unprocessable"];
        };
    };
    getCatalogImport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                job_id: components["schemas"]["Id"];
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
                    "application/json": components["schemas"]["CatalogImportJobDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    commitCatalogImport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                job_id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Committed. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogImportJobDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description Not committable (dry run had errors, already committed, or older than 24 hours). */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description The rows no longer validate, so nothing was written; the job (status `failed`) holds the new report. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description The import stopped on an unexpected error (not the file's content); nothing was written and the job can be committed again. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
}
