export interface CatalogCache<T> {
  value: T[];
  time: number;
  lastModified: string | null;
  statusId?: string;
  lastLoadUpdate?: number;
  owner?: string;
}
type CatalogUpdate<T> = { cache: CatalogCache<T>; fallback?: { error: unknown } };

export interface CatalogContext {
  owner: string;
  revision: string;
}
export interface CatalogLease {
  context: CatalogContext;
  generation: number;
}
export interface CatalogPorts<T> {
  context(): Promise<CatalogContext>;
  current(context: CatalogContext): boolean;
  read(): Promise<CatalogCache<T> | undefined>;
  write(value: CatalogCache<T>): Promise<void>;
  remove(): Promise<void>;
  fetch(cache?: CatalogCache<T>): Promise<CatalogCache<T>>;
  refresh(cache: CatalogCache<T>): Promise<CatalogCache<T>>;
  notModified(error: unknown): boolean;
  transient(error: unknown): boolean;
  freshness(): Promise<number>;
  blockingTTL(): number;
  loadTTL(): Promise<number>;
  compatible(cache: CatalogCache<T>): Promise<boolean>;
  now?(): number;
}
/** Own cache policy: awaited writes, shared refresh, bounded stale data, invalidation guards. */
export class ServerCatalog<T> {
  private generation = 0;
  private mutation: Promise<void> = Promise.resolve();
  private reading?: { key: string; promise: Promise<CatalogCache<T> | undefined> };
  private mutate(run: () => Promise<void>): Promise<void> {
    this.reading = undefined;
    const task = this.mutation.then(run);
    this.mutation = task.catch(() => {});
    return task;
  }
  private pending = new Map<string, Promise<CatalogUpdate<T>>>();
  constructor(private readonly ports: CatalogPorts<T>) {}
  private now(): number {
    return this.ports.now?.() ?? Date.now();
  }
  private check(context: CatalogContext, generation: number): void {
    if (generation !== this.generation || !this.ports.current(context))
      throw new Error("VpnCatalogChanged");
  }
  private valid(
    cache: CatalogCache<T> | undefined,
    context: CatalogContext,
  ): cache is CatalogCache<T> {
    return (
      !!cache &&
      cache.owner === context.owner &&
      Array.isArray(cache.value) &&
      Number.isFinite(cache.time) &&
      cache.time <= this.now()
    );
  }
  private update(
    context: CatalogContext,
    generation: number,
    cache: CatalogCache<T> | undefined,
    loads: boolean,
  ): Promise<CatalogUpdate<T>> {
    const key = JSON.stringify([context.owner, context.revision, generation]);
    const active = this.pending.get(key);
    if (active) return active;
    const promise = (async () => {
      this.check(context, generation);
      let next: CatalogCache<T>;
      try {
        next =
          loads && cache
            ? await this.ports.refresh(cache)
            : await this.ports.fetch(cache);
      } catch (error) {
        this.check(context, generation);
        if (cache && !loads && this.ports.notModified(error))
          next = { ...cache, time: this.now() };
        else if (
          cache &&
          this.ports.transient(error) &&
          this.now() - cache.time <= this.ports.blockingTTL() + 86400000
        ) return { cache, fallback: { error } };
        else throw error;
      }
      this.check(context, generation);
      if (
        !next ||
        !Array.isArray(next.value) ||
        !Number.isFinite(next.time) ||
        next.time > this.now()
      )
        throw new Error("VpnCatalogInvalidResponse");
      const value = { ...next, owner: context.owner };
      await this.mutate(async () => {
        this.check(context, generation);
        await this.ports.write(value);
      });
      this.check(context, generation);
      return { cache: value };
    })();
    this.pending.set(key, promise);
    // Both handlers return normally so a background failure never becomes unhandled.
    void promise.then(
      () => {
        if (this.pending.get(key) === promise) this.pending.delete(key);
      },
      () => {
        if (this.pending.get(key) === promise) this.pending.delete(key);
      },
    );
    return promise;
  }
  private async readCompatible() {
    const generation = this.generation;
    const context = await this.ports.context();
    this.check(context, generation);
    // Only combine overlapping storage reads for the same account and revision.
    // Scoring mutates individual server objects, so concurrent consumers need
    // independent snapshots. Do not hold on to a completed or failed read.
    const key = JSON.stringify([context.owner, context.revision, generation]);
    const active = this.reading;
    let saved: CatalogCache<T> | undefined;
    if (active?.key === key) {
      const snapshot = await active.promise;
      this.check(context, generation);
      saved = snapshot && structuredClone(snapshot);
    } else {
      const promise = this.mutation.then(() => {
        this.check(context, generation);
        return this.ports.read();
      });
      this.reading = { key, promise };
      try {
        saved = await promise;
      } finally {
        if (this.reading?.promise === promise) this.reading = undefined;
      }
    }
    this.check(context, generation);
    const cache = this.valid(saved, context) && await this.ports.compatible(saved) ? saved : undefined;
    this.check(context, generation);
    return { context, generation, cache };
  }
  async get(loads = false): Promise<T[]> {
    const { context, generation, cache } = await this.readCompatible();
    if (!cache || this.now() - cache.time >= this.ports.blockingTTL())
      return (await this.update(context, generation, cache, false)).cache.value;
    const age = this.now() - cache.time;
    const threshold = loads
      ? await this.ports.loadTTL()
      : await this.ports.freshness();
    this.check(context, generation);
    const loadTime =
      Number.isFinite(cache.lastLoadUpdate) &&
      cache.lastLoadUpdate! <= this.now()
        ? cache.lastLoadUpdate!
        : cache.time;
    const updateAge = loads ? this.now() - loadTime : age;
    if (updateAge >= threshold) {
      if (loads) return (await this.update(context, generation, cache, true)).cache.value;
      void this.update(context, generation, cache, false).catch(() => {});
    }
    return cache.value;
  }
  async forDisplay(force = false, onUnavailable?: () => void): Promise<{ value: T[]; refresh?: () => Promise<T[]> }> {
    const { context, generation, cache } = await this.readCompatible();
    const refresh = async () => {
      const result = await this.update(context, generation, cache, false);
      if (result.fallback) throw result.fallback.error;
      return result.cache.value;
    };
    if (!cache || this.now() - cache.time >= this.ports.blockingTTL()) {
      onUnavailable?.();
      return { value: await refresh() };
    }
    const shouldRefresh = force || this.now() - cache.time >= await this.ports.freshness();
    this.check(context, generation);
    return { value: cache.value, refresh: shouldRefresh ? refresh : undefined };
  }
  async capture(): Promise<CatalogLease> {
    const generation = this.generation,
      context = await this.ports.context();
    this.check(context, generation);
    return { context, generation };
  }
  async remember(
    item: T,
    id: (value: T) => string,
    lease: CatalogLease,
  ): Promise<void> {
    const { context, generation } = lease;
    await this.mutate(async () => {
      this.check(context, generation);
      const cache = await this.ports.read();
      this.check(context, generation);
      if (!this.valid(cache, context)) return;
      const value = [
        ...cache.value.filter((value) => id(value) !== id(item)),
        item,
      ];
      await this.ports.write({ ...cache, value });
      this.check(context, generation);
    });
  }
  async forget(): Promise<void> {
    this.generation++;
    this.pending.clear();
    await this.mutate(() => this.ports.remove());
  }
}
