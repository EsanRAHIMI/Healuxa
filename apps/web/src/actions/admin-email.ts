"use server";

/**
 * Super admin mail server settings. identity-service checks `email_settings:manage`, stores the
 * password encrypted (it is write-only and never comes back) and audit-logs every change and test.
 */
import { unwrap } from "@healuxa/api-client";
import { refresh } from "next/cache";

import { act, actionSession, invalid } from "@/lib/actions";
import { userApi } from "@/lib/api";
import { optInt, str, type FormState } from "@/lib/forms";
import { getT } from "@/lib/i18n";

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$/;
const SECURITY = ["starttls", "ssl"] as const;

export async function saveEmailSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const security = str(fd, "security");
    const port = optInt(fd, "port");
    const errors: Record<string, string> = {};
    if (!(SECURITY as readonly string[]).includes(security)) errors.security = t("adminEmail.errSecurity");
    if (port === undefined || !Number.isInteger(port) || port < 1 || port > 65535) errors.port = t("adminEmail.errPort");
    for (const field of ["from_address", "reply_to"] as const) {
      const value = str(fd, field);
      if (value && !EMAIL.test(value)) errors[field] = t("adminEmail.errEmail");
    }
    if (Object.keys(errors).length) return invalid(locale, errors);
    // The password is sent only when typed; an empty field keeps the stored one. Leading/trailing
    // whitespace (a stray space or newline from copy and paste) is removed; inner characters are kept.
    const raw = fd.get("password");
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    const password = trimmed.length > 0 ? trimmed : undefined;
    const api = await userApi();
    await unwrap(
      api.identity.PUT("/iam/email-settings", {
        body: {
          enabled: fd.get("enabled") === "true",
          host: str(fd, "host"),
          port: port as number,
          security: security as (typeof SECURITY)[number],
          username: str(fd, "username"),
          ...(password !== undefined ? { password } : {}),
          clear_password: password === undefined && fd.get("clear_password") === "true",
          from_address: str(fd, "from_address"),
          from_name: str(fd, "from_name"),
          reply_to: str(fd, "reply_to") || null,
        },
      }),
    );
    refresh();
    return t("adminEmail.saved");
  });
}

export async function sendTestEmailAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    await actionSession();
    const t = getT(locale);
    const to = str(fd, "to");
    if (!EMAIL.test(to)) return invalid(locale, { to: t("adminEmail.errEmail") });
    const api = await userApi();
    const result = await unwrap(api.identity.POST("/iam/email-settings/test", { body: { to, locale: locale === "ar" || locale === "fa" ? locale : "en" } }));
    refresh();
    if (result.sent) return t("adminEmail.testSent", { email: to });
    const code = result.error_code ?? "smtp_error";
    return {
      ok: false,
      message: t(`adminEmail.testError_${code}`),
      detail: result.smtp_code ? `SMTP ${result.smtp_code}` : undefined,
      at: Date.now(),
    };
  });
}
