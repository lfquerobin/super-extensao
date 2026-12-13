/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import symbols from "feather-icons/dist/icons.json";

type Glyph = { name: string; size?: number | string; colour?: string };
export default function Icon({ name, colour, size = 24 }: Glyph) {
  // Only markup bundled by Feather is accepted. Saved settings select an ID.
  const svg = Object.prototype.hasOwnProperty.call(symbols, name) ? symbols[name] : symbols.circle;
  return <i aria-hidden="true">
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={colour ?? "currentColor"}
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" focusable="false"
      dangerouslySetInnerHTML={{ __html: svg }} />
  </i>;
}
