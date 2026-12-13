import {storage} from "../tools/storage";
import type {StoredWebsiteFilterList} from "./WebsiteFilter";

// Policies and local records have distinct identifiers for notifications.
// Resolve the handle once so the UI and routing code use the same record.
const toggle = (key: string) => storage.item<{value: boolean}>(key);
const records = Object.freeze({
  "auto-connect": toggle("auto-connect"),
  "secure-core": toggle("secure-core"),
  notification: toggle("notifications-enabled"),
  "prevent-webrtc-leak": toggle("prevent-webrtc-leak"),
  "split-tunneling": storage.item<StoredWebsiteFilterList>("split-tunneling"),
});

export function featureEntry<K extends keyof typeof records>(policy: K) {
  return records[policy];
}
