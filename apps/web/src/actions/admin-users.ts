"use server";

/**
 * Super admin user management. identity-service checks the permissions (users:manage, iam:write,
 * sessions:revoke) and writes every change to the admin audit log.
 */
import { unwrap } from "@healuxa/api-client";
import { refresh } from "next/cache";

import { act, actionSession, invalid } from "@/lib/actions";
import { userApi } from "@/lib/api";
import { str, type FormState } from "@/lib/forms";
import { getT } from "@/lib/i18n";

const USER_ID = /^[0-9A-Za-z]{26}$/;

function userId(fd: FormData): string | null {
  const id = str(fd, "user_id");
  return USER_ID.test(id) ? id : null;
}

export async function setUserStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(
    fd,
    async (locale) => {
      await actionSession();
      const t = getT(locale);
      const id = userId(fd);
      const status = str(fd, "status");
      if (!id || (status !== "active" && status !== "suspended")) return invalid(locale, { status: "invalid" });
      const reason = str(fd, "reason");
      if (status === "suspended" && (reason.length < 3 || reason.length > 300)) return invalid(locale, { reason: t("adminUsers.reasonRequired") });
      const api = await userApi();
      await unwrap(
        api.identity.POST("/iam/users/{userId}/status", {
          params: { path: { userId: id } },
          body: { status, ...(reason ? { reason } : {}) },
        }),
      );
      refresh();
      return t(status === "suspended" ? "adminUsers.suspended" : "adminUsers.reactivated");
    },
    (locale) => ({ conflict: getT(locale)("adminUsers.cannotChange") }),
  );
}

export async function setUserRolesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(
    fd,
    async (locale) => {
      await actionSession();
      const id = userId(fd);
      if (!id) return invalid(locale, { roles: "invalid" });
      const roles = fd.getAll("roles").map(String).filter((r) => /^[a-z_]{1,64}$/.test(r));
      const api = await userApi();
      await unwrap(api.identity.PUT("/iam/users/{userId}/roles", { params: { path: { userId: id } }, body: { roles } }));
      refresh();
      return getT(locale)("adminUsers.rolesSaved");
    },
    (locale) => ({ conflict: getT(locale)("adminUsers.cannotChange") }),
  );
}

export async function revokeUserSessionsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const id = userId(fd);
    if (!id) return invalid(locale, { user_id: "invalid" });
    const api = await userApi();
    await unwrap(api.identity.POST("/iam/users/{userId}/revoke-sessions", { params: { path: { userId: id } } }));
    refresh();
    return getT(locale)("adminUsers.sessionsRevoked");
  });
}
