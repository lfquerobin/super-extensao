import { chromiumProxy } from "../../engine/chromium";
import { ownsAuthEndpoint } from "../../engine/proxy-auth";
import { getCredentials } from "../account/credentials/getConnectionCredentials";
import { getCurrentStateIfDefined, getAuthCredentials, privacyFault, isProxyKnownHost } from "../state";
import { isPending } from "../tools/proxyAuth";
import { requestMaxAge } from "../config";

type Challenge = chrome.webRequest.OnAuthRequiredDetails;
type Reply = chrome.webRequest.BlockingResponse;

export function authHandler(request: Challenge, callback?: (reply: Reply) => void): undefined {
  if (!callback) return undefined;
  if (!request.isProxy) {
    callback({});
    return undefined;
  }
  const initial = getCurrentStateIfDefined();
  const {host, port} = request.challenger;
  const matches = () => initial === getCurrentStateIfDefined() &&
    isProxyKnownHost(host) && initial?.data.server?.proxyPort === port;
  const active = matches();
  let completed = false;
  function respond(answer: Reply, persisted = false) {
    if (completed) return;
    completed = true;
    clearTimeout(deadline);
    try {
      if (answer.cancel && (matches() || (persisted && initial === getCurrentStateIfDefined())))
        privacyFault();
    } finally {
      callback!(answer);
    }
  }
  const deadline = setTimeout(() => respond({cancel:true}), 1000 * Math.min(requestMaxAge, 20));
  async function decide() {
    if (!active) {
      // During restoration only an exact challenge for the extension's own proxy is cancelled.
      const settings = await chromiumProxy(chrome).read();
      const owned = ownsAuthEndpoint(settings, request.challenger);
      respond(owned ? {cancel:true} : {}, owned);
      return;
    }
    if (isPending(request)) return respond({cancel:true});
    const secret = await getCredentials();
    if (completed) return;
    const valid = secret && matches() && !isPending(request);
    const reply = valid ? getAuthCredentials(secret, request) : undefined;
    respond(reply || {cancel:true});
  }
  void decide().catch(() => respond(active ? {cancel:true} : {}));
  return undefined;
}
