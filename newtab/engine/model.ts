/* SPDX-License-Identifier: GPL-3.0-only */
export const positions = [
  "topLeft",
  "topCentre",
  "topRight",
  "middleLeft",
  "middleCentre",
  "middleRight",
  "bottomLeft",
  "bottomCentre",
  "bottomRight",
] as const;
export type WidgetPosition = (typeof positions)[number];
export interface BackgroundDisplay {
  blur?: number;
  luminosity?: number;
}
export interface BackgroundState {
  id: string;
  key: string;
  display: BackgroundDisplay;
}
export interface WidgetDisplay {
  colour?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  position: WidgetPosition;
}
export interface WidgetState {
  id: string;
  key: string;
  order: number;
  display: WidgetDisplay;
}
export interface State {
  /** Internal checkpoint. Excluded from exports and cleared on import/reset. */
  pendingLegacyCache?: boolean;
  background: BackgroundState;
  [key: `widget/${string}`]: WidgetState | null;
  [key: `data/${string}`]: unknown;
  focus: boolean;
  locale: string;
  timeZone: string | null;
}
export function defaults(locale: string): State {
  const initialWidget = (name: string, order: number): WidgetState => ({
    id: "default-" + name,
    key: "widget/" + name,
    order,
    display: { position: "middleCentre" },
  });
  return {
    background: {
      id: "default-gradient",
      key: "background/gradient",
      display: { luminosity: -0.2, blur: 0 },
    },
    "widget/default-time": initialWidget("time", 0),
    "widget/default-greeting": initialWidget("greeting", 1),
    focus: false,
    locale,
    timeZone: null,
  };
}
