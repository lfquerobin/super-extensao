/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { UiStack, UiField, UiCheck, UiInput } from "../../../ui";
import { t } from "../../../locales/ui";
import { Props, defaultData } from "./types";

export default function AddressPanel({ data, setData }: Props) {
  const prefs = { ...defaultData, ...data };
  const [minutes, setMinutes] = React.useState(String(prefs.refreshInterval));
  React.useEffect(() => setMinutes(String(prefs.refreshInterval)), [prefs.refreshInterval]);
  return <UiStack>
    {(["displayCity", "displayCountry"] as const).map(key =>
      <UiCheck key={key}>
        <UiInput type="checkbox" checked={prefs[key]}
          onChange={e => setData({ ...prefs, [key]: e.currentTarget.checked })} />
        {t(key === "displayCity" ? "Include city" : "Include country")}
      </UiCheck>)}
    <UiField>{t("Minutes between IP checks (1–60)")}
      <UiInput type="number" required min={1} max={60} value={minutes}
        onBlur={() => setMinutes(String(prefs.refreshInterval))}
        onChange={({ currentTarget }) => {
          setMinutes(currentTarget.value);
          if (currentTarget.validity.valid) setData({ ...prefs, refreshInterval: currentTarget.valueAsNumber });
        }} />
    </UiField>
  </UiStack>;
}
