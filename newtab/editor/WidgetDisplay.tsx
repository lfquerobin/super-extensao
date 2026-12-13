/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import type { WidgetDisplay } from "../engine/model";
import Placement from "./PositionInput";
import { useEditor } from "./runtime";
import "./WidgetDisplay.css";

type Appearance = { display: WidgetDisplay; onChange(change: Partial<WidgetDisplay>): void };
export default function SizeAndPosition({ display, onChange }: Appearance) {
  const { t, ui: { UiField, UiInput } } = useEditor();
  const pixels = display.fontSize ?? 24;
  return <div className="WidgetDisplay">
    <Placement value={display.position} onChange={position => onChange({ position })} />
    <UiField>
      <span>{t("Size")} · {pixels}px</span>
      <UiInput min={2} step={2} max={100} type="range" value={pixels}
        onChange={e => onChange({ fontSize: Number(e.target.value) })} />
    </UiField>
  </div>;
}
