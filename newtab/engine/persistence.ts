/* SPDX-License-Identifier: GPL-3.0-only */
import * as DB from "./database";
import * as Events from "./events";
export class StorageError extends Error {
  cause?: Error;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "StorageError";
    if (cause instanceof Error) this.cause = cause;
  }
}
export interface StoragePort {
  read(): Promise<DB.Change[]>;
  write(changes: DB.Change[]): Promise<void>;
  watch?(receive: (changes: DB.Change[]) => void): () => void;
  close?(): void;
}
export interface Session extends Events.Stream<StorageError> {
  flush(): Promise<void>;
  dispose(): void;
}
/** Ordered persistence, last mutation per key, and external changes without write echoes. */
export async function connect(
  db: DB.Database,
  port: StoragePort,
): Promise<Session> {
  const errors = Events.init<StorageError>();
  const dirty = new Map<string, unknown>(),
    incoming = new Map<string, unknown>(),
    pending = new Map<string, symbol>();
  let applying = false,
    ready = false,
    disposed = false,
    timer: ReturnType<typeof setTimeout> | undefined,
    inFlight = false;
  let active: Promise<void> = Promise.resolve();
  const apply = () => {
    if (!ready || inFlight || disposed) return;
    applying = true;
    try {
      for (const [key, value] of incoming) {
        if (dirty.has(key) || pending.has(key)) continue;
        incoming.delete(key);
        const previous = DB.get(db, key);
        if (Object.is(previous, value)) continue;
        if (value === undefined) DB.del(db, key);
        else if (JSON.stringify(previous) !== JSON.stringify(value))
          DB.put(db, key, value);
      }
    } finally {
      applying = false;
    }
  };
  const schedule = () => {
    if (ready && !disposed && timer === undefined)
      timer = setTimeout(() => {
        timer = undefined;
        void flush().catch(() => {});
      }, 0);
  };
  const unlisten = DB.listen(db, ([key, value]) => {
    if (applying || disposed) return;
    dirty.set(key, value);
    schedule();
  });
  const unwatch =
    port.watch?.((changes) => {
      for (const change of changes) incoming.set(...change);
      apply();
    }) || (() => {});
  function reportFailure(error: unknown) {
    const failure = new StorageError("Cannot save new-tab storage", error);
    Events.publish(errors, failure);
    return failure;
  }
  function flush(): Promise<void> {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (!dirty.size) return active;
    // Capture values now. A later batch must never overtake an earlier native write.
    const batch: DB.Change[] = [];
    const platform = globalThis as { structuredClone?: (value: unknown) => unknown };
    try {
      for (const [key, value] of dirty)
        batch.push([key, platform.structuredClone ? platform.structuredClone(value) : value]);
    } catch (error) {
      return Promise.reject(reportFailure(error));
    }
    // Writes are serialized. Only the last queued batch can release or retry a key.
    const token = Symbol();
    for (const [key] of batch) pending.set(key, token);
    dirty.clear();
    const previous = active.catch(() => {});
    const task = previous.then(async () => {
      inFlight = true;
      // Events already buffered precede this write, even if it emits no change.
      for (const [key] of batch) incoming.delete(key);
      try {
        await port.write(batch);
      } catch (error) {
        for (const [key, value] of batch)
          if (pending.get(key) === token && !dirty.has(key))
            dirty.set(key, value);
        throw reportFailure(error);
      } finally {
        for (const [key] of batch) {
          if (pending.get(key) === token) pending.delete(key);
        }
        inFlight = false;
        apply();
      }
    });
    active = task;
    return task;
  }
  try {
    const initial = await port.read();
    applying = true;
    try {
      DB.atomic(db, (draft) => {
        for (const [key, value] of initial)
          if (!dirty.has(key)) DB.put(draft, key, value);
      });
    } finally {
      applying = false;
    }
    ready = true;
    apply();
    if (dirty.size) schedule();
  } catch (error) {
    unlisten();
    unwatch();
    port.close?.();
    throw new StorageError("Cannot open new-tab storage", error);
  }
  return Object.assign(errors, {
    flush,
    dispose() {
      if (disposed) return;
      disposed = true;
      // Drain edits still waiting for the batching timer before closing the port.
      const closing = timer !== undefined ? flush() : active;
      unlisten();
      unwatch();
      void closing.then(
        () => port.close?.(),
        () => port.close?.(),
      );
    },
  });
}
