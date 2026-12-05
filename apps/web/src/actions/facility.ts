"use server";

import { idempotencyHeader, isApiError, unwrap, type FacilityType, type StaffRole, type TimeWindow } from "@healuxa/api-client";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { act, actionSession, invalid } from "@/lib/actions";
import { userApi } from "@/lib/api";
import { optNumber, optStr, str, type FormState } from "@/lib/forms";
import { env } from "@/lib/env";
import { getT } from "@/lib/i18n";
import { FACILITY_TYPES } from "@/lib/query";
import { forgetFacility, rememberFacility } from "@/lib/remembered";
import { hhmmToMinutes, isValidTimeZone } from "@/lib/time";

const ID = /^[A-Za-z0-9-]{10,36}$/;

function descriptionFrom(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of ["en", "ar", "fa"]) {
    const v = str(fd, `description_${l}`);
    if (v) out[l] = v.slice(0, 4000);
  }
  return out;
}

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$/;

/** Step 1: save a private draft with only type, name, city and the responsible person's e-mail. */
export async function registerFacilityAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let target = "";
  const state = await act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const errors: Record<string, string> = {};
    const type = str(fd, "type");
    if (!FACILITY_TYPES.includes(type as FacilityType)) errors.type = t("fp.errType");
    if (str(fd, "name").length < 2) errors.name = t("fp.errName");
    if (str(fd, "city").length < 2) errors.city = t("biz.errCity");
    const contact = str(fd, "contact_email").toLowerCase();
    if (!EMAIL.test(contact)) errors.contact_email = t("biz.errEmail");
    if (Object.keys(errors).length) return invalid(locale, errors);
    const api = await userApi();
    const facility = await unwrap(
      api.provider.POST("/facilities", {
        params: { header: idempotencyHeader(str(fd, "idempotency_key") || undefined) },
        body: { type: type as FacilityType, name: str(fd, "name"), city: str(fd, "city"), contact_email: contact, is_test: fd.get("is_test") === "on" },
      }),
    );
    await rememberFacility(facility.id);
    target = `/${locale}/facility/${facility.id}?created=1`;
  });
  if (state.ok && target) redirect(target);
  return state;
}

/** Step 3: send for review with the licence and the publishing consent; missing fields come back per field. */
export async function submitFacilityAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    if (fd.get("accept_content_license") !== "on") return invalid(locale, { accept_content_license: t("legal.contentLicense.required") });
    const authority = str(fd, "license_authority");
    const number = str(fd, "license_number");
    const api = await userApi();
    try {
      await unwrap(
        api.provider.POST("/facilities/{facility_id}/submit", {
          params: { path: { facility_id: str(fd, "facility_id") } },
          body: { accept_content_license: true, ...(authority ? { license_authority: authority } : {}), ...(number ? { license_number: number } : {}) },
        }),
      );
    } catch (error) {
      // List every missing item by name (some, like branches, are not fields of this form).
      if (isApiError(error) && error.status === 422 && error.fieldErrors.length) {
        const names = error.fieldErrors.map((e) => t(`biz.field_${e.field}`));
        const fieldErrors = Object.fromEntries(error.fieldErrors.map((e) => [e.field, t("biz.fieldRequired")]));
        return { ok: false, message: t("biz.missing"), detail: names.join("، "), fieldErrors, at: Date.now() };
      }
      throw error;
    }
    refresh();
    return t("biz.submitted");
  }, (locale) => ({ unprocessable: getT(locale)("biz.missing"), conflict: getT(locale)("fp.licenceTaken") }));
}

/** Step 4: take bookings (only once verified and published). */
export async function setBookingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const on = str(fd, "booking_enabled") === "on";
    const api = await userApi();
    await unwrap(api.provider.PATCH("/facilities/{facility_id}", { params: { path: { facility_id: str(fd, "facility_id") } }, body: { booking_enabled: on } }));
    refresh();
    return t(on ? "biz.bookingOn" : "biz.bookingOff");
  }, (locale) => ({ unprocessable: getT(locale)("biz.bookingNotYet") }));
}

export async function inviteStaffAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const email = str(fd, "email").toLowerCase();
    const role = str(fd, "role") as StaffRole;
    const errors: Record<string, string> = {};
    if (!EMAIL.test(email)) errors.email = t("biz.errEmail");
    if (!["facility_admin", "scheduler", "billing"].includes(role)) errors.role = t("fp.errRole");
    if (Object.keys(errors).length) return invalid(locale, errors);
    const api = await userApi();
    const finance = fd.get("finance_access") === "on";
    const inv = await unwrap(
      api.provider.POST("/facilities/{facility_id}/invitations", {
        params: { path: { facility_id: str(fd, "facility_id") } },
        body: { email, role, finance_access: finance, locale: locale === "ar" || locale === "fa" ? locale : "en" },
      }),
    );
    refresh();
    const link = `${env.siteUrl}/${locale}/facility/invite/${inv.token ?? ""}`;
    return { ok: true, message: t(inv.email_sent ? "biz.inviteEmailed" : "biz.inviteCreated", { email }), detail: link, at: Date.now() };
  }, (locale) => ({ conflict: getT(locale)("biz.inviteExists") }));
}

export async function revokeInvitationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const api = await userApi();
    await unwrap(
      api.provider.DELETE("/facilities/{facility_id}/invitations/{invitation_id}", {
        params: { path: { facility_id: str(fd, "facility_id"), invitation_id: str(fd, "invitation_id") } },
      }),
    );
    refresh();
    return getT(locale)("biz.inviteRevoked");
  });
}

export async function acceptInvitationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let target = "";
  const state = await act(fd, async (locale) => {
    await actionSession();
    const token = str(fd, "token");
    if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) return invalid(locale, { token: "invalid" });
    const api = await userApi();
    const member = await unwrap(api.provider.POST("/facility-invitations/accept", { body: { token } }));
    await rememberFacility(member.facility_id);
    target = `/${locale}/facility/${member.facility_id}?joined=1`;
  }, (locale) => ({
    conflict: getT(locale)("biz.inviteInvalid"),
    not_found: getT(locale)("biz.inviteInvalid"),
    forbidden: getT(locale)("access.wrongOrUnverified"),
  }));
  if (state.ok && target) redirect(target);
  return state;
}

/** Change a member's role and/or finance access (facility admins; the last admin cannot be demoted). */
export async function updateStaffAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const facilityId = str(fd, "facility_id");
    const userId = str(fd, "user_id");
    const role = str(fd, "role") as StaffRole;
    if (!ID.test(facilityId) || !ID.test(userId)) return invalid(locale, { role: t("fp.errRole") });
    if (!["facility_admin", "scheduler", "billing"].includes(role)) return invalid(locale, { role: t("fp.errRole") });
    const api = await userApi();
    await unwrap(
      api.provider.PATCH("/facilities/{facility_id}/staff/{user_id}", {
        params: { path: { facility_id: facilityId, user_id: userId } },
        body: { role, finance_access: fd.get("finance_access") === "on" },
      }),
    );
    refresh();
    return t("access.memberUpdated");
  }, (locale) => ({ conflict: getT(locale)("access.lastAdminDemote") }));
}

export async function openFacilityAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let target = "";
  const state = await act(fd, async (locale) => {
    await actionSession();
    const id = str(fd, "facility_id");
    if (!ID.test(id)) return invalid(locale, { facility_id: getT(locale)("fp.errFacilityId") });
    const api = await userApi();
    // Staff-only list: succeeds only for this facility's staff (or platform staff).
    await unwrap(api.provider.GET("/facilities/{facility_id}/staff", { params: { path: { facility_id: id } } }));
    await rememberFacility(id);
    target = `/${locale}/facility/${id}`;
  }, (locale) => ({ forbidden: getT(locale)("fp.notStaff"), not_found: getT(locale)("fp.notStaff") }));
  if (state.ok && target) redirect(target);
  return state;
}

export async function forgetFacilityAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async () => {
    await forgetFacility(str(fd, "facility_id"));
    refresh();
  });
}

export async function updateFacilityAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    if (str(fd, "name").length < 2) return invalid(locale, { name: t("fp.errName") });
    const website = str(fd, "website");
    if (website && !/^https:\/\/[^\s]+\.[^\s]+$/.test(website)) return invalid(locale, { website: t("fp.errWebsite") });
    for (const f of ["contact_email", "public_email"]) if (str(fd, f) && !EMAIL.test(str(fd, f))) return invalid(locale, { [f]: t("biz.errEmail") });
    const api = await userApi();
    await unwrap(
      api.provider.PATCH("/facilities/{facility_id}", {
        params: { path: { facility_id: str(fd, "facility_id") } },
        body: {
          name: str(fd, "name"),
          description: descriptionFrom(fd),
          website,
          phone: str(fd, "phone"),
          ...(str(fd, "city") ? { city: str(fd, "city") } : {}),
          ...(EMAIL.test(str(fd, "contact_email")) ? { contact_email: str(fd, "contact_email") } : {}),
          ...(EMAIL.test(str(fd, "public_email")) ? { public_email: str(fd, "public_email") } : {}),
          ...(str(fd, "license_authority").length >= 2 ? { license_authority: str(fd, "license_authority") } : {}),
          ...(str(fd, "license_number").length >= 2 ? { license_number: str(fd, "license_number") } : {}),
        },
      }),
    );
    refresh();
    return t("fp.saved");
  });
}

export async function createBranchAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const errors: Record<string, string> = {};
    for (const f of ["name", "address_line", "city"]) if (str(fd, f).length < 2) errors[f] = t("fp.errRequired");
    const country = str(fd, "country").toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) errors.country = t("fp.errCountry");
    const timezone = str(fd, "timezone");
    if (!isValidTimeZone(timezone)) errors.timezone = t("pp.errTimezone");
    const lat = optNumber(fd, "latitude");
    const lng = optNumber(fd, "longitude");
    if (lat !== undefined && (Number.isNaN(lat) || lat < -90 || lat > 90)) errors.latitude = t("fp.errLatitude");
    if (lng !== undefined && (Number.isNaN(lng) || lng < -180 || lng > 180)) errors.longitude = t("fp.errLongitude");
    if (Object.keys(errors).length) return invalid(locale, errors);
    const api = await userApi();
    await unwrap(
      api.provider.POST("/facilities/{facility_id}/branches", {
        params: { path: { facility_id: str(fd, "facility_id") } },
        body: {
          name: str(fd, "name"),
          address_line: str(fd, "address_line"),
          city: str(fd, "city"),
          country,
          timezone,
          ...(optStr(fd, "emirate") ? { emirate: str(fd, "emirate") } : {}),
          ...(optStr(fd, "phone") ? { phone: str(fd, "phone") } : {}),
          ...(lat !== undefined ? { latitude: lat } : {}),
          ...(lng !== undefined ? { longitude: lng } : {}),
        },
      }),
    );
    refresh();
    return t("fp.branchCreated");
  });
}

/** Weekly hours editor: fields open_<d>, start_<d>, end_<d> and optional second window start2_<d>/end2_<d>. */
export async function replaceHoursAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const windows: TimeWindow[] = [];
    const errors: Record<string, string> = {};
    for (let d = 0; d < 7; d++) {
      if (fd.get(`open_${d}`) !== "on") continue;
      for (const suffix of ["", "2"]) {
        const start = str(fd, `start${suffix}_${d}`);
        const end = str(fd, `end${suffix}_${d}`);
        if (suffix === "2" && !start && !end) continue;
        const s = hhmmToMinutes(start);
        const e = hhmmToMinutes(end === "00:00" ? "24:00" : end, true);
        if (Number.isNaN(s) || Number.isNaN(e) || e <= s) {
          errors[`end${suffix}_${d}`] = t("pp.errTimeOrder");
          continue;
        }
        windows.push({ weekday: d, start, end: end === "00:00" ? "24:00" : end });
      }
    }
    if (Object.keys(errors).length) return invalid(locale, errors);
    const api = await userApi();
    await unwrap(api.provider.PUT("/branches/{branch_id}/operating-hours", { params: { path: { branch_id: str(fd, "branch_id") } }, body: { windows } }));
    refresh();
    return t("fp.hoursSaved");
  }, (locale) => ({ unprocessable: getT(locale)("fp.hoursInvalid") }));
}

export async function addStaffAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const userId = str(fd, "user_id");
    const role = str(fd, "role") as StaffRole;
    const errors: Record<string, string> = {};
    if (!ID.test(userId)) errors.user_id = t("fp.errUserId");
    if (!["facility_admin", "scheduler", "billing"].includes(role)) errors.role = t("fp.errRole");
    if (Object.keys(errors).length) return invalid(locale, errors);
    const api = await userApi();
    await unwrap(api.provider.POST("/facilities/{facility_id}/staff", { params: { path: { facility_id: str(fd, "facility_id") } }, body: { user_id: userId, role } }));
    refresh();
    return t("fp.staffAdded");
  }, (locale) => ({ conflict: getT(locale)("fp.staffExists") }));
}

export async function removeStaffAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const api = await userApi();
    await unwrap(
      api.provider.DELETE("/facilities/{facility_id}/staff/{user_id}", { params: { path: { facility_id: str(fd, "facility_id"), user_id: str(fd, "user_id") } } }),
    );
    refresh();
    return getT(locale)("fp.staffRemoved");
  }, (locale) => ({ conflict: getT(locale)("fp.lastAdmin") }));
}

export async function inviteProviderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const providerId = str(fd, "provider_id");
    const branchId = str(fd, "branch_id");
    const errors: Record<string, string> = {};
    if (!ID.test(providerId)) errors.provider_id = t("fp.errProviderId");
    if (!branchId) errors.branch_id = t("pp.errBranch");
    if (Object.keys(errors).length) return invalid(locale, errors);
    const api = await userApi();
    await unwrap(api.provider.POST("/affiliations", { body: { provider_id: providerId, branch_id: branchId } }));
    refresh();
    return t("fp.invited");
  }, (locale) => ({ conflict: getT(locale)("pp.affiliationExists"), not_found: getT(locale)("fp.providerNotFound") }));
}
