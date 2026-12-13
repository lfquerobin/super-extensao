import { connectionLifecycle, getCurrentStateIfDefined, privacyFault } from "../state";
import { hasProxy } from "../tools/proxy";

let watching = false;
async function inspect(change: {levelOfControl?:string}) {
  const snapshot = getCurrentStateIfDefined();
  if (snapshot?.name !== "on") return;
  if (change.levelOfControl !== "controlled_by_this_extension") return privacyFault();
  if (!snapshot.proxyEnabled) return;
  const valid = connectionLifecycle.guard();
  const applied = await hasProxy().catch(() => false);
  if (valid() && !applied) privacyFault();
}

export function initProxySettingsWatcher() {
  if (watching || !browser.proxy?.settings?.onChange) return;
  browser.proxy.settings.onChange.addListener(inspect);
  watching = true;
}

export function removeProxySettingsWatcher() {
  if (watching) browser.proxy?.settings?.onChange?.removeListener(inspect);
  watching = false;
}
