/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { Database, Key, put } from "../../../engine/database";
import { useValue } from "../../../dashboard/Dashboard";

// One subscription contract for the dashboard, settings and widget services.
export { useValue };
export function useKey<T, K extends Key<T>>(store: Database<T>, field: K) {
  const write = React.useCallback((next: T[K]) => put(store, field, next), [store, field]);
  return [useValue(store, field), write] as const;
}
