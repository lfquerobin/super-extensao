/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { UiCheck, UiStack, UiField, UiInput, UiSelect } from "../../../ui";
import { t } from "../../../locales/ui";
import { ProviderAccess } from "../shared/ProviderAccess";
import { Props, Data, defaultData } from "./types";
import topics from "./topics.json";

const periods = { 0: "Every new tab", 300: "Every 5 minutes", 900: "Every 15 minutes",
  3600: "Every hour", 86400: "Every day", 604800: "Every week" };
const sources: Record<Data["by"], string> = {
  official: "Official Collection", topics: "Topic", search: "Search", collections: "Collection",
};

export default function PhotoOptions({ data, setData }: Props) {
  const all = { ...defaultData, ...data };
  const update = (patch: Partial<Data>) => setData({ ...all, ...patch });
  const group = React.useId();
  const field = all.by;
  return <UiStack>
    <ProviderAccess provider="unsplash" />
    <UiField>{t("Show a new photo")}
      <UiSelect value={all.timeout} onChange={e => update({ timeout: Number(e.currentTarget.value) })}>
        {Object.entries(periods).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
      </UiSelect>
    </UiField>
    {(Object.keys(sources) as Data["by"][]).map(by => <UiCheck key={by}>
      <UiInput name={group} type="radio" checked={by === field} onChange={() => update({ by })} />
      {t(sources[by])}
    </UiCheck>)}
    {field === "topics" && <UiField>{t("Topic")}
      <UiSelect value={all.topics} onChange={e => update({ topics: e.currentTarget.value })}>
        {topics.map(({ id, title }) => <option value={id} key={id}>{t(title)}</option>)}
      </UiSelect>
    </UiField>}
    {(field === "search" || field === "collections") && <UiField>
      {t(field === "search" ? "Tags" : "Collection")}
      <UiInput type="text" value={all[field]}
        placeholder={t(field === "search" ? "Try landscapes or animals..." : "Collection ID number")}
        onChange={e => update({ [field]: e.currentTarget.value })} />
    </UiField>}
    {field === "search" && <UiCheck>
      <UiInput type="checkbox" checked={all.featured} onChange={e => update({ featured: e.currentTarget.checked })} />
      {t("Only featured images")}
    </UiCheck>}
  </UiStack>;
}
