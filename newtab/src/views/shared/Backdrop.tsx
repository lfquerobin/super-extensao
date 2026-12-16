/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useValue } from "../../lib/db/react";
import { db } from "../../db/state";

type Layer = React.HTMLAttributes<HTMLDivElement> & { ready?: boolean };
export default function Backdrop({ ready = true, style, ...content }: Layer) {
  const [settled, setSettled] = React.useState<string>();
  const { display } = useValue(db, "background");
  const focused = useValue(db, "focus");
  const next = ready ? style?.backgroundImage : undefined;
  if (!next) return null;
  // Retain the previous DOM layer until the replacement has fully appeared.
  const images = settled && settled !== next ? [settled, next] : [next];
  const radius = focused ? 0 : display.blur;
  const shade = focused ? 0 : Math.abs(display.luminosity || 0);
  const effects: React.CSSProperties = radius
    ? { filter: "blur(" + radius + "px)", transform: "scale(" + (1 + radius / 500) + ")" }
    : {};
  // Apply the user's luminosity once to the composite, even during a crossfade.
  return <div className="fullscreen" style={{ opacity: shade ? 1 - shade : style?.opacity }}>
    {images.map(image => <div {...content} key={image}
      style={{ ...style, ...effects, backgroundImage: image, opacity: undefined }}
      data-wallpaper-incoming={image !== settled || undefined}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget && event.animationName === "wallpaper-in" && image === next)
          setSettled(image);
      }} />)}
  </div>;
}
