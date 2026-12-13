/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { positions, WidgetPosition } from "../engine/model";
import { useEditor } from "./runtime";
import "./PositionInput.css";

const arrows = ["up-left", "up", "up-right", "left", "", "right", "down-left", "down", "down-right"];
type Choice = { value: WidgetPosition; onChange(next: WidgetPosition): void };

export default function Placement({ value, onChange }: Choice) {
  const { ui: { UiNote }, t, Icon, IconButton } = useEditor();
  const label = t("Position");
  return <div className="PositionInput">
    <UiNote>{label}</UiNote>
    <div role="group" className="grid" aria-label={label}>
      {positions.map((id, index) => {
        const selected = id === value;
        const title = ["Top", "Middle", "Bottom"][Math.floor(index / 3)] + " " + ["Left", "Centre", "Right"][index % 3];
        return <IconButton key={id} primary={selected} aria-pressed={selected}
          onClick={() => onChange(id)} title={t(title)}>
          <Icon name={arrows[index] ? "arrow-" + arrows[index] : "move"} />
        </IconButton>;
      })}
    </div>
  </div>;
}
