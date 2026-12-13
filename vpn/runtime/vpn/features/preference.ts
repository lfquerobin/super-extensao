import { resolvePreference } from "../../../engine/features";
import type { CacheItem } from "../../tools/storage";
import { vpnText } from "../../tools/translate";
import { getFeatureConfig } from "./getFeatureConfig";

export function preference<T extends object>(key: string, entry: CacheItem<T>, fallback: T, enabled = true) {
  return {
    async create() {
      const policy = await getFeatureConfig<T>(key);
      return {
        ...resolvePreference(policy, fallback, () => entry.get()),
        isAvailable: () => enabled,
        getCacheItem: () => entry,
        getControlMessage: () => policy.controlMessage ?? vpnText("managed"),
      };
    },
  };
}
