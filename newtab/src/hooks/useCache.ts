/* SPDX-License-Identifier: GPL-3.0-only */
import { useEffect, useRef } from "react";
import { Cache } from "../plugins/types";
import { useTime } from "./useTime";

export interface RotatingCache<T> {
  items: T[];
  cursor: number;
  rotated: number;
  deps: unknown[];
}

export function useRotatingCache<T>(
  request: () => Promise<T[]>, { cache, setCache }: Cache<RotatingCache<T>>,
  interval: number, filters: unknown[], report?: (error: unknown) => void,
): T | undefined {
  const now = useTime("absolute").getTime();
  const opening = useRef(true);
  const fetchedAt = useRef<number>();
  const signature = JSON.stringify(filters);
  const matches = cache && JSON.stringify(cache.deps) === signature;
  const size = cache?.items.length ?? 0;
  const current = Math.max(0, Math.min(size - 1, cache?.cursor ?? 0));
  const due = cache && (interval === 0 ? opening.current : now >= cache.rotated + interval);
  const advance = matches && due && current + 1 < size;
  const cursor = advance ? current + 1 : current;

  useEffect(() => {
    opening.current = false;
    if (advance && cache) setCache({ ...cache, cursor, rotated: Date.now() });
  }, [advance, cache, cursor]);

  // Retain the previous photo and its attribution until the replacement loads.
  // Only the request for the current filter and cursor may extend the queue.
  const freshSingle = size === 1 && cache?.rotated === fetchedAt.current && !due;
  const action = !matches || !size ? "replace" : current === size - 1 && !freshSingle ? "extend" : "idle";
  useEffect(() => {
    if (action === "idle") return;
    let active = true;
    request().then(batch => {
      if (!active || !batch.length) return;
      if (!cache || action === "replace") {
        fetchedAt.current = Date.now();
        setCache({ items: batch, cursor: 0, rotated: fetchedAt.current, deps: filters });
        return;
      }
      const retained = cache.items.slice(-10);
      setCache({ ...cache, items: retained.concat(batch), cursor: retained.length - 1 });
    }).catch(error => { if (active) report?.(error); });
    return () => { active = false; };
  }, [action, signature, current, size, cache?.rotated]);

  return cache?.items[cursor];
}
