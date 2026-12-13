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
export declare class FeatureConfigStore {
    private readonly ports;
    private value?;
    private pending?;
    private revision;
    constructor(ports: FeatureConfigPorts);
    peek(): FeaturePolicies | undefined;
    set(value: FeaturePolicies | undefined): void;
    private load;
    get<T extends object = object>(name: string): Promise<FeatureConfig<T>>;
}
export declare function resolvePreference<T extends object>(policy: FeatureConfig<T>, fallback: T, read: () => Promise<T | undefined>): {
    isControllable: () => boolean;
    getConfig(): Promise<T>;
};
