import type { Locale } from "@healuxa/i18n";
import Link from "next/link";

import { getT } from "@/lib/i18n";

const MAIN = ["hospital", "clinic", "laboratory"] as const;
const MORE = ["medical_center", "day_surgery", "diagnostic_center", "pharmacy", "wellness_center"] as const;

const ICONS: Record<string, string> = { doctor: "🩺", hospital: "🏥", clinic: "🏨", laboratory: "🧪" };

/** Four clear cards (doctor, hospital, clinic, laboratory) plus the other facility types. Works without JS. */
export function BusinessTypePicker({ locale }: { locale: Locale }) {
  const t = getT(locale);
  const card =
    "flex h-full cursor-pointer flex-col gap-1 rounded-lg border border-border bg-surface p-4 transition hover:border-[var(--hx-button-primary-bg)] has-[:checked]:border-[var(--hx-button-primary-bg)] has-[:checked]:ring-2 has-[:checked]:ring-[var(--hx-button-primary-bg)] has-[:focus-visible]:ring-2";
  return (
    <fieldset>
      <legend className="mb-3 font-medium">{t("biz.chooseType")}</legend>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link href={`/${locale}/provider`} className={`${card} no-underline`} data-testid="type-doctor">
          <span aria-hidden="true" className="text-2xl">
            {ICONS.doctor}
          </span>
          <span className="font-semibold text-text">{t("biz.type_doctor")}</span>
          <span className="text-sm text-text-muted">{t("biz.typeHint_doctor")}</span>
        </Link>
        {MAIN.map((type, i) => (
          <label key={type} className={card} data-testid={`type-${type}`}>
            <input type="radio" name="type" value={type} defaultChecked={i === 1} className="sr-only" required />
            <span aria-hidden="true" className="text-2xl">
              {ICONS[type]}
            </span>
            <span className="font-semibold">{t(`enums.facilityType.${type}`)}</span>
            <span className="text-sm text-text-muted">{t(`biz.typeHint_${type}`)}</span>
          </label>
        ))}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm">{t("biz.moreTypes")}</summary>
        <div className="mt-3 flex flex-wrap gap-2">
          {MORE.map((type) => (
            <label key={type} className="cursor-pointer rounded-full border border-border px-3 py-1.5 text-sm has-[:checked]:border-[var(--hx-button-primary-bg)] has-[:checked]:bg-surface-muted">
              <input type="radio" name="type" value={type} className="sr-only" />
              {t(`enums.facilityType.${type}`)}
            </label>
          ))}
        </div>
      </details>
    </fieldset>
  );
}
