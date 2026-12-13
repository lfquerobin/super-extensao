/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useEditor, useKey } from "./runtime";

const languages = { "pt-BR": "Português do Brasil", en: "English" };

export default function Preferences() {
  const { db, t, extraSystemSettings, ui, TimeZoneInput } = useEditor();
  const [language, pick] = useKey(db, "locale");
  const [zone, change] = useKey(db, "timeZone");
  return <section>
    <h2>{t("Settings")}</h2>
    <ui.UiStack className="system-fields">
      <ui.UiField className="system-field">
        <span>{t("Language")}</span>
        <ui.UiSelect value={language} onChange={e => pick(e.target.value)}>
          {Object.entries(languages).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </ui.UiSelect>
      </ui.UiField>
      <ui.UiField className="system-field">
        <span>{t("Time Zone")}</span>
        <TimeZoneInput timeZone={zone} onChange={change} />
      </ui.UiField>
      {extraSystemSettings}
    </ui.UiStack>
  </section>;
}
