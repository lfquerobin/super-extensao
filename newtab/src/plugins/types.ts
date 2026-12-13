/* SPDX-License-Identifier: GPL-3.0-only */
import type { ComponentType } from "react";
import type { PluginDefinition } from "../../engine/catalog";

export interface Cache<T = unknown> {
  cache?: T;
  setCache: (next: T) => void;
}
export interface Data<T = unknown> {
  data?: T;
  setData: (next: T) => void;
}
export interface Loader {
  push(): void;
  pop(): void;
}
export type API<Settings = unknown, Local = unknown> = Data<Settings> & Cache<Local> & { loader: Loader };
export type Config = Readonly<PluginDefinition & {
  dashboardComponent: ComponentType<API<any, any>>;
  settingsComponent?: ComponentType<API<any, any>>;
}>;
