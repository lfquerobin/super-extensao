import { useEffect, useRef, useState } from "react";
import type { Loader } from "../types";

// A resposta pertence ao local ou calendário que originou a consulta.
export function useRemoteCache<T extends { timestamp: number }>(
  key: string | null,
  timestamp: number,
  ttl: number,
  loader: Loader,
  read: (signal: AbortSignal) => Promise<T>,
  save: (result: T) => void
) {
  const [failed, error] = useState(false);
  const latest = useRef({ read, save, loader });
  latest.current = { read, save, loader };
  useEffect(() => {
    error(false);
    if (!key) return;
    const request = new AbortController();
    let timer: number;
    async function run() {
      const { loader, read } = latest.current;
      loader.push();
      try {
        const value = await read(request.signal);
        if (!request.signal.aborted) {
          error(false);
          latest.current.save(value);
        }
      } catch {
        if (!request.signal.aborted) {
          error(true);
          timer = window.setTimeout(run, 60000);
        }
      } finally {
        loader.pop();
      }
    }
    const delay = Math.min(ttl, Math.max(0, timestamp + ttl - Date.now()));
    timer = window.setTimeout(run, delay);
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [key, timestamp, ttl]);
  return failed;
}
