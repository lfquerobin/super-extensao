/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { getTimezoneOffset } from "date-fns-tz";
import { UiSelect } from "../../../ui";
import { t } from "../../../locales/ui";

interface Choice {
  timeZone: string | null;
  onChange(id: string | null): void;
}

// Always include the stored spelling. Intl may canonicalize aliases such as
// US/Eastern or omit an offset accepted in an earlier backup.
function choices() {
  const names = (Intl as typeof Intl & { supportedValuesOf?(key: "timeZone"): string[] })
    .supportedValuesOf?.("timeZone") ?? [Intl.DateTimeFormat().resolvedOptions().timeZone];
  const now = new Date();
  return Array.from(new Set(["UTC", ...names]), id => {
    const minutes = Math.round(getTimezoneOffset(id, now) / 60000);
    const duration = Math.abs(minutes);
    const label = Number.isFinite(minutes)
      ? "(UTC" + (minutes < 0 ? "-" : "+") + Math.floor(duration / 60) + ":" + String(duration % 60).padStart(2, "0") + ") "
      : "";
    return { id, minutes, text: label + id.replace(/_/g, " ") };
  }).sort((a, b) => a.minutes - b.minutes || a.id.localeCompare(b.id));
}

export default function TimeZoneInput({ timeZone, onChange }: Choice) {
  const zones = React.useMemo(choices, []);
  return <UiSelect value={timeZone ?? ""} onChange={e => onChange(e.currentTarget.value || null)}>
    <option value="">{t("Automatic")}</option>
    {timeZone && !zones.some(zone => zone.id === timeZone) && <option value={timeZone}>{timeZone}</option>}
    {zones.map(zone => <option value={zone.id} key={zone.id}>{zone.text}</option>)}
  </UiSelect>;
}
