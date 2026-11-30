"use server";

import { refresh } from "next/cache";

import { act } from "@/lib/actions";
import { applyCookieChoice } from "@/lib/analytics/server";
import { str, type FormState } from "@/lib/forms";
import { getT } from "@/lib/i18n";

export async function setCookieChoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return act(fd, async (locale) => {
    const choice = str(fd, "choice") === "granted" ? "granted" : "denied";
    await applyCookieChoice(choice);
    refresh();
    return getT(locale)("consent.cookies.saved");
  });
}
