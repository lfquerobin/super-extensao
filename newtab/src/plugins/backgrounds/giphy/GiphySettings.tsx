/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { UiCheck, UiStack, UiField, UiInput, UiNote } from "../../../ui";
import { t } from "../../../locales/ui";
import { ProviderAccess } from "../shared/ProviderAccess";
import { Props, defaultData } from "./types";

export default function AnimationOptions({ data, setData }: Props) {
  const prefs = { ...defaultData, ...data };
  return <UiStack>
    <ProviderAccess provider="giphy" />
    <UiField>{t("Tag")}<UiInput type="text" value={prefs.tag}
      onChange={event => setData({ ...prefs, tag: event.currentTarget.value })} /></UiField>
    <UiNote>{t("Separate multiple tags with a comma")}</UiNote>
    {(["expand", "nsfw"] as const).map(key => <UiCheck key={key}>
      <UiInput type="checkbox" checked={key === "expand" ? prefs.expand : !prefs.nsfw}
        onChange={() => setData({ ...prefs, [key]: !prefs[key] })} />
      {t(key === "expand" ? "Stretch to fill screen" : "Safe Search")}
    </UiCheck>)}
  </UiStack>;
}
