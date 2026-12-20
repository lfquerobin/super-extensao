/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import GitHubCalendar from "github-calendar";
import "github-calendar/dist/github-calendar.css";
import { usePushError } from "../../contexts/error";
import { UiField, UiForm, UiInlineInput, UiInput, UiSelect, UiStack } from "../../ui";
import { t } from "../../locales/ui";
import { API } from "../types";
import { Props, defaultData } from "../widgets/search/types";
import { destinations, navigate } from "./search";
import "./web.css";

type Account = API<{ username: string; showSummary: boolean }>;
export function Activity({ data, loader }: Account) {
  const holder = React.useRef<HTMLAnchorElement>(null);
  const name = data?.username.trim() || "";
  const summary = !!data?.showSummary;
  const report = usePushError();
  React.useEffect(() => {
    if (!/^[a-z0-9-]{1,39}$/i.test(name) || !holder.current) return;
    // Isolate the calendar library's DOM writes for each request. Detach on
    // replacement so a slow response can never touch the next account.
    const mount = document.createElement("div");
    const target = holder.current;
    const start = window.setTimeout(async () => {
      target.replaceChildren(mount);
      loader.push();
      try {
        await GitHubCalendar(mount, name, { global_stats: summary, responsive: false });
      } catch {
        if (mount.isConnected) report({ message: t("Data unavailable") });
      } finally {
        loader.pop();
      }
    }, 500);
    return () => { window.clearTimeout(start); mount.remove(); };
  }, [name, summary]);
  return <div className="GitHub">
    <a className="GitHubCalendar" ref={holder} rel="noopener noreferrer" aria-label={"GitHub " + name}
      href={"https://github.com/" + encodeURIComponent(name)} />
  </div>;
}

export function AccountPanel({ data, setData }: Account) {
  return <UiField>{t("GitHub account name")}
    <UiInput type="text" value={data?.username ?? ""} maxLength={39} pattern="[A-Za-z0-9\-]*"
      onChange={e => {
        if (e.currentTarget.validity.valid)
          setData({ showSummary: false, ...data, username: e.currentTarget.value });
      }} />
  </UiField>;
}

export function Lookup({ data = defaultData }: Props) {
  return <UiForm className="Search" role="search" onSubmit={event => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("term");
    if (typeof value === "string" && value.trim()) window.location.assign(navigate(value, data.searchEngine));
  }}>
    <UiInlineInput type="text" autoFocus name="term" placeholder={t("What are you looking for?")} aria-label={t("Search")} />
  </UiForm>;
}

export function LookupPanel({ data = defaultData, setData }: Props) {
  return <UiStack>
    <UiField>{t("Search engine")}
      <UiSelect value={data.searchEngine} onChange={e => setData({ ...data, searchEngine: e.currentTarget.value })}>
        {destinations.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </UiSelect>
    </UiField>
    {data.suggestionsEngine && <UiField>{t("Suggestion count")}
      <UiInput type="number" min={1} max={10} required value={data.suggestionsQuantity}
        onChange={e => {
          if (e.currentTarget.validity.valid) setData({ ...data, suggestionsQuantity: e.currentTarget.valueAsNumber });
        }} />
    </UiField>}
  </UiStack>;
}
