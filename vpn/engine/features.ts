/** Device policy, user choice and defaults, independent of storage and UI. */
export interface FeatureConfig<T extends object = object> {
  controllable: boolean;
  controlMessage?: string;
  config?: T;
}
export type FeaturePolicies = Record<string, FeatureConfig>;
export interface FeatureConfigPorts {
  managed(): Promise<FeaturePolicies | undefined>;
  bundled(): Promise<FeaturePolicies>;
  managedUnavailable(error: unknown): boolean;
}
export class FeatureConfigStore {
  private value?: FeaturePolicies;
  private pending?: Promise<FeaturePolicies>;
  private revision = 0;
  constructor(private readonly ports: FeatureConfigPorts) {}
  peek(): FeaturePolicies | undefined {
    return this.value;
  }
  set(value: FeaturePolicies | undefined): void {
    this.revision++;
    this.value = value;
    this.pending = undefined;
  }
  private load(): Promise<FeaturePolicies> {
    if (this.value) return Promise.resolve(this.value);
    if (this.pending) return this.pending;
    const revision = this.revision;
    const task = (async () => {
      let managed: FeaturePolicies | undefined;
      try {
        managed = await this.ports.managed();
      } catch (error) {
        if (!this.ports.managedUnavailable(error)) throw error;
      }
      const value = managed ?? (await this.ports.bundled());
      if (revision !== this.revision) return this.load();
      this.value = value;
      return value;
    })();
    this.pending = task;
    void task.then(
      () => {
        if (this.pending === task) this.pending = undefined;
      },
      () => {
        if (this.pending === task) this.pending = undefined;
      },
    );
    return task;
  }
  async get<T extends object = object>(
    name: string,
  ): Promise<FeatureConfig<T>> {
    return {
      controllable: true,
      ...(await this.load())[name],
    } as FeatureConfig<T>;
  }
}

/** A locked policy never reads private user settings, even when it omits a value. */
export function resolvePreference<T extends object>(
  policy: FeatureConfig<T>, fallback: T, read: () => Promise<T | undefined>,
) {
  const defaultValue = policy.config ?? fallback;
  const canEdit = policy.controllable === true;
  return {
    isControllable: () => canEdit,
    async getConfig(): Promise<T> {
      if (!canEdit) return defaultValue;
      const saved = await read();
      return saved ?? defaultValue;
    },
  };
}
