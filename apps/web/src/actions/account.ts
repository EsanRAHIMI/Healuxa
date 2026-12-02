"use server";

import {
  NotFoundError,
  UnauthorizedError,
  unwrap,
  unwrapResponse,
  type Profile,
} from "@healuxa/api-client";
import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { act, invalid } from "@/lib/actions";
import { applyCookieChoice } from "@/lib/analytics/server";
import { CONSENT_KEYS } from "@/lib/consent";
import { userApi } from "@/lib/api";
import { getSession } from "@/lib/auth/session";
import { clearedTokenCookies } from "@/lib/auth/tokens";
import { str, type FormState } from "@/lib/forms";
import { PROFILE_LANGUAGES, SOCIAL_NETWORKS, isValidUsername } from "@/lib/profile";
import { getT } from "@/lib/i18n";

async function requireUser() {
  const session = await getSession();
  if (!session)
    throw new UnauthorizedError({
      title: "Unauthorized",
      status: 401,
      code: "unauthorized",
    });
  return session;
}

export async function saveConsentAction(
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  return act(
    fd,
    async (locale) => {
      const session = await requireUser();
      const api = await userApi();
      let current: Profile | null = null;
      let etag: string | null = str(fd, "etag") || null;
      try {
        const res = await unwrapResponse(
          api.profile.GET("/profiles/{userId}", {
            params: { path: { userId: session.userId } },
          }),
        );
        current = res.data;
        etag = etag ?? res.etag;
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
      }
      const now = new Date().toISOString();
      const previous = (current?.consent ?? {}) as Record<
        string,
        { granted?: boolean } | undefined
      >;
      const consent: Record<string, unknown> = { ...(current?.consent ?? {}) };
      for (const key of CONSENT_KEYS) {
        const granted = fd.get(key) === "on";
        // Record when each choice changed (audit trail lives in profile-service events).
        if (previous[key]?.granted !== granted)
          consent[key] = { granted, updated_at: now, source: "web", locale };
      }
      const body: Profile = {
        user_id: session.userId,
        ...(current?.lifecycle_stage
          ? { lifecycle_stage: current.lifecycle_stage }
          : {}),
        ...(current?.vip_tier ? { vip_tier: current.vip_tier } : {}),
        scores: current?.scores ?? {},
        consent,
      };
      await unwrap(
        api.profile.PUT("/profiles/{userId}", {
          params: {
            path: { userId: session.userId },
            header: current && etag ? { "If-Match": etag } : {},
          },
          body,
        }),
      );
      // The analytics choice also governs optional cookies on this device (the consent banner).
      await applyCookieChoice(
        fd.get("analytics") === "on" ? "granted" : "denied",
      );
      refresh();
      return getT(locale)("account.consentSaved");
    },
    (locale) => ({ conflict: getT(locale)("account.consentConflict") }),
  );
}

export async function revokeSessionAction(
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  let signedOutLocale: string | null = null;
  const state = await act(fd, async (locale) => {
    const session = await requireUser();
    const id = str(fd, "session_id");
    const api = await userApi();
    await unwrap(
      api.identity.DELETE("/sessions/{id}", { params: { path: { id } } }),
    );
    if (id === session.sessionId) {
      const store = await cookies();
      for (const c of clearedTokenCookies()) store.set(c);
      signedOutLocale = locale;
      return;
    }
    refresh();
    return getT(locale)("account.sessionRevoked");
  });
  if (state.ok && signedOutLocale) redirect(`/${signedOutLocale}/login`);
  return state;
}

/** Permanent account deletion (identity-service re-checks the password and fans out auth.user_deleted). */
export async function deleteAccountAction(
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  let done = "";
  const state = await act(
    fd,
    async (locale) => {
      await requireUser();
      const t = getT(locale);
      const password =
        typeof fd.get("password") === "string"
          ? (fd.get("password") as string)
          : "";
      if (!password)
        return invalid(locale, { password: t("auth.passwordRequired") });
      if (str(fd, "confirm_text") !== "DELETE")
        return invalid(locale, {
          confirm_text: t("account.deleteConfirmError"),
        });
      const api = await userApi();
      await unwrap(
        api.identity.POST("/auth/delete-account", { body: { password } }),
      );
      const store = await cookies();
      for (const c of clearedTokenCookies()) store.set(c);
      done = locale;
    },
    (locale) => ({ unauthorized: getT(locale)("account.deleteWrongPassword") }),
  );
  if (state.ok && done) redirect(`/${done}?accountDeleted=1`);
  return state;
}

const PHONE = /^\+?[0-9 ()-]{6,32}$/;

/** Name and phone on the account (identity-service PATCH /v1/auth/me); the sign-in e-mail is read-only. */
export async function saveAccountDetailsAction(
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  return act(fd, async (locale) => {
    await requireUser();
    const t = getT(locale);
    const fullName = str(fd, "full_name").replace(/\s+/g, " ");
    const phone = str(fd, "phone").replace(/\s+/g, " ");
    const errors: Record<string, string> = {};
    if (fullName.length > 120) errors.full_name = t("account.nameTooLong");
    if (phone && !PHONE.test(phone)) errors.phone = t("account.phoneInvalid");
    if (Object.keys(errors).length) return invalid(locale, errors);
    const api = await userApi();
    await unwrap(
      api.identity.PATCH("/auth/me", { body: { full_name: fullName, phone } }),
    );
    refresh();
    return t("account.detailsSaved");
  });
}


/** Public profile: username, visibility, bio, city, languages, website and social links. */
export async function savePublicProfileAction(
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  return act(
    fd,
    async (locale) => {
      await requireUser();
      const t = getT(locale);
      const username = str(fd, "username").replace(/^@/, "").toLowerCase();
      const bio = str(fd, "bio");
      const errors: Record<string, string> = {};
      if (!isValidUsername(username))
        errors.username = t("account.usernameInvalid");
      if (bio.length > 300) errors.bio = t("account.bioTooLong");
      if (Object.keys(errors).length) return invalid(locale, errors);
      const social_links: Record<string, string> = {};
      for (const k of SOCIAL_NETWORKS) {
        const v = str(fd, `social_${k}`);
        if (v) social_links[k] = v;
      }
      const api = await userApi();
      await unwrap(
        api.identity.PATCH("/auth/me", {
          body: {
            username,
            bio,
            city: str(fd, "city"),
            website: str(fd, "website"),
            languages: PROFILE_LANGUAGES.filter((l) => fd.get(`lang_${l}`) === "on"),
            social_links,
            profile_visibility: fd.get("public") === "on" ? "public" : "private",
          },
        }),
      );
      refresh();
      return t("account.profileSaved");
    },
    (locale) => ({ conflict: getT(locale)("account.usernameTaken") }),
  );
}

/** Private details: date of birth and gender (never shown on the public profile). */
export async function savePrivateDetailsAction(
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  return act(fd, async (locale) => {
    await requireUser();
    const t = getT(locale);
    const dob = str(fd, "date_of_birth");
    const gender = str(fd, "gender");
    if (dob && (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || dob > new Date().toISOString().slice(0, 10) || dob < "1900-01-01"))
      return invalid(locale, { date_of_birth: t("account.dobInvalid") });
    const api = await userApi();
    await unwrap(
      api.identity.PATCH("/auth/me", {
        body: {
          date_of_birth: dob || null,
          gender: (["female", "male", "other", "prefer_not_to_say"].includes(gender) ? gender : null) as
            | "female"
            | "male"
            | "other"
            | "prefer_not_to_say"
            | null,
        },
      }),
    );
    refresh();
    return t("account.detailsSaved");
  });
}
