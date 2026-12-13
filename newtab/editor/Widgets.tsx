/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useEditor, useWidgets } from "./runtime";
import Widget from "./Widget";

export default function WidgetList() {
  const { actions, catalog, t, ui } = useEditor();
  const items = useWidgets();
  const choices = catalog.list("widget");
  const hint = t("Add a new widget");
  return <section>
    <h2>{t("Widgets")}</h2>
    <ui.UiField>
      <ui.UiSelect className="primary" value="" aria-label={hint} onChange={e => actions.addWidget(e.target.value)}>
        <option value="" disabled>{hint}</option>
        {choices.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
      </ui.UiSelect>
    </ui.UiField>
    {items.map((item, index) =>
      <Widget key={item.id} item={item} index={index} count={items.length} />)}
  </section>;
}
