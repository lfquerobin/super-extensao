/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import type { WidgetState, WidgetDisplay } from "../engine/model";
import { PluginSettings, ToggleSection, useEditor } from "./runtime";
import SizeAndPosition from "./WidgetDisplay";
import "./Widget.sass";

const weights = { 100: "Thin", 300: "Light", 400: "Regular", 500: "Medium", 700: "Bold", 900: "Black" };

function Typography({ item }: { item: WidgetState }) {
  const { t, ui, actions } = useEditor();
  const { colour, fontFamily, fontWeight } = item.display;
  const patch = (update: Partial<WidgetDisplay>) => actions.setWidgetDisplay(item.id, update);
  return <ToggleSection name={t("Font Settings")}>
    <ui.UiField>{t("Font")}
      <ui.UiInput type="text" value={fontFamily ?? ""} onChange={e => patch({ fontFamily: e.target.value })} />
    </ui.UiField>
    <ui.UiField>{t("Weight")}
      <ui.UiSelect value={fontWeight ?? ""} onChange={e => patch({ fontWeight: Number(e.target.value) || undefined })}>
        <option value="">{t("Default")}</option>
        {Object.entries(weights).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
      </ui.UiSelect>
    </ui.UiField>
    <ui.UiField>{t("Colour")}
      <ui.UiInput type="color" value={colour ?? "#ffffff"} onChange={e => patch({ colour: e.target.value })} />
    </ui.UiField>
  </ToggleSection>;
}

export default function WidgetCard({ item, index, count }: { item: WidgetState; index: number; count: number }) {
  const { actions, catalog, IconButton, Icon, ui, t } = useEditor();
  const [expanded, toggle] = React.useReducer(open => !open, false);
  const entry = catalog.find(item.key);
  const controls = [
    { icon: "trash-2", title: "Remove widget", run: () => actions.removeWidget(item.id) },
    { icon: "settings", title: expanded ? "Close widget settings" : "Edit widget settings", run: toggle },
    { icon: "arrow-down", title: "Move widget down", run: () => actions.reorderWidget(index, index + 1), hide: index === count - 1 },
    { icon: "arrow-up", title: "Move widget up", run: () => actions.reorderWidget(index, index - 1), hide: index === 0 },
  ];
  const buttons = controls.filter(control => !control.hide).map(({ icon, title, run }) =>
    <IconButton key={icon} title={t(title)} onClick={run} aria-expanded={icon === "settings" ? expanded : undefined}>
      <Icon name={icon} />
    </IconButton>);
  return <ui.UiEditorCard title={entry?.name ?? item.key} actions={buttons}
    description={expanded ? undefined : entry?.description ?? t("Unavailable widget")}>
    {expanded && <div>
      {entry?.settingsComponent && <div className="settings"><PluginSettings item={item} /></div>}
      <ToggleSection name={t("Display Settings")}>
        <SizeAndPosition display={item.display} onChange={update => actions.setWidgetDisplay(item.id, update)} />
      </ToggleSection>
      <Typography item={item} />
    </div>}
  </ui.UiEditorCard>;
}
