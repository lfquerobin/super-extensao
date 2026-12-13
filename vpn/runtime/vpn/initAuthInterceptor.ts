import { authHandler } from "./authHandler";
import { clearPending, clearRequests } from "../tools/proxyAuth";
import { getCurrentStateIfDefined } from "../state";
import { getCredentials } from "../account/credentials/getConnectionCredentials";
import { hasRefreshToken } from "../account/refreshToken";
import { triggerPromise } from "../tools/triggerPromise";

let generation = 0;
const filter = {urls:["<all_urls>"]};

function prepare(): undefined {
  if (getCurrentStateIfDefined()?.proxyEnabled) triggerPromise(getCredentials());
  return undefined;
}

export function clearAuthInterceptor() {
  ++generation;
  clearRequests();
  const events = chrome.webRequest;
  events?.onCompleted?.removeListener(clearPending);
  events?.onErrorOccurred?.removeListener(clearPending);
  events?.onBeforeRequest?.removeListener(prepare);
}

export function initAuthInterceptor() {
  const events = chrome.webRequest;
  if (!events) return;
  const host = (globalThis as typeof globalThis & {SuperModuleHost?: {auth(fn: typeof authHandler):void}}).SuperModuleHost;
  // Keep the authentication callback registered during cold startup even if
  // there is no session. Only the credential prefetch listeners are transient.
  if (host) host.auth(authHandler);
  else if (!events.onAuthRequired.hasListener(authHandler)) {
    events.onAuthRequired.addListener(authHandler, filter, ["asyncBlocking"]);
  }
  const revision = ++generation;
  if (!events.onBeforeRequest.hasListener(prepare)) events.onBeforeRequest.addListener(prepare,filter);
  for (const event of [events.onCompleted, events.onErrorOccurred]) {
    if (!event.hasListener(clearPending)) event.addListener(clearPending,filter);
  }
  void hasRefreshToken().catch(() => false).then(available => {
    if (revision === generation && !available) clearAuthInterceptor();
  });
}
