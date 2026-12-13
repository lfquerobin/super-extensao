/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useValue } from "../../lib/db/react";
import { db } from "../../db/state";

type Layer = React.HTMLAttributes<HTMLDivElement> & { ready?: boolean };
export default function Backdrop({ ready = true, style, ...content }: Layer) {
  const [visible, setVisible] = React.useState(false);
  const { display } = useValue(db, "background");
  const focused = useValue(db, "focus");
  React.useEffect(() => setVisible(ready), [ready]);
  const radius = focused ? 0 : display.blur;
  const shade = focused ? 0 : Math.abs(display.luminosity || 0);
  const effects: React.CSSProperties = radius
    ? { filter: "blur(" + radius + "px)", transform: "scale(" + (1 + radius / 500) + ")" }
    : {};
  return <div className="fullscreen" style={{ opacity: Number(visible), transition: "opacity 150ms ease-in-out" }}>
    <div {...content} style={{ ...style, ...effects, opacity: shade ? 1 - shade : style?.opacity }} />
  </div>;
}
