/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useEditor, useKey, ToggleSection, PluginSettings } from "./runtime";

const sliders = [
  { id: "blur", label: "Blur", min: 0, max: 50, step: 2, marks: [0, 50] },
  { id: "luminosity", label: "Luminosity", min: -1, max: 1, step: .1, marks: [-1, 0, 1] },
] as const;

export default function BackgroundOptions() {
  const { t, db, catalog, actions, ui } = useEditor();
  const [item] = useKey(db, "background");
  const entry = catalog.find(item.key);
  const title = t("Background");
  return <section>
    <h2>{title}</h2>
    <ui.UiField>
      <ui.UiSelect className="primary" aria-label={title} value={item.key}
        onChange={event => actions.setBackground(event.target.value)}>
        {!entry && <option value={item.key}>{item.key}</option>}
        {catalog.list("background").map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
      </ui.UiSelect>
    </ui.UiField>
    {entry && <ui.UiEditorCard as="div" title={entry.name}>
      {entry.settingsComponent && <div className="settings"><PluginSettings item={item} background /></div>}
      {entry.supportsBackdrop && <ToggleSection name={t("Display Settings")}>
        {sliders.map(({ id, label, min, max, step, marks }) => <ui.UiField key={id}>
          {t(label)}
          <ui.UiInput type="range" list={id + "-markers"} value={item.display[id] ?? 0} min={min} max={max} step={step}
            onChange={e => actions.setBackgroundDisplay(item.id, { [id]: Number(e.target.value) })} />
          <datalist id={id + "-markers"}>
            {Array.from(marks as readonly number[]).map(mark => <option key={mark} value={mark}
              label={id === "luminosity" && mark ? t(mark < 0 ? "Darken" : "Lighten") : undefined} />)}
          </datalist>
        </ui.UiField>)}
      </ToggleSection>}
    </ui.UiEditorCard>}
  </section>;
}
