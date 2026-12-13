import { ConfiguredFeature, type FeatureConfig } from "../../../engine/features";
import type { CacheItem } from "../../tools/storage";
import { vpnText } from "../../tools/translate";
import { getFeatureConfig } from "./getFeatureConfig";

export function preference<T extends object>(key: string, entry: CacheItem<T>, fallback: T, enabled = true) {
  class Preference extends ConfiguredFeature<T> {
    constructor(policy: FeatureConfig<T>) { super(policy); }
    override isAvailable() { return enabled; }
    getCacheItem() { return entry; }
    override getDefaultControlMessage() { return vpnText("managed"); }
    override getDefault() { return fallback; }
    override getUserConfig() { return entry.get(); }
  }
  return { create: async () => new Preference(await getFeatureConfig<T>(key)) };
}
