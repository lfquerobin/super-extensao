import { forkPayload } from "../../engine/login";
import { requiresSignIn } from "../../engine/presentation";
import { getCurrentStateIfDefined } from "../state";
import { consumeFork } from "../account/fork/consumeFork";
import { getFreshUser } from "../account/user/getUser";
import { appId } from "../config";
import { vpnText } from "../tools/translate";
import { broadcastMessage } from "../tools/broadcastMessage";
import { triggerPromise } from "../tools/triggerPromise";
import type { ForkResponse } from "./ForkResponse";

// The account page needs its correlation ID. Neither session data nor service
// failures belong in the reply sent back across the extension boundary.
export async function forkSession(request: unknown): Promise<ForkResponse | undefined> {
  if (typeof request !== "object" || !request) return undefined;
  const correlation = (request as {token?:unknown}).token;
  const reply: ForkResponse = {type:"error"};
  if (typeof correlation === "string" && correlation.length > 0 && correlation.length <= 4096)
    reply.token = correlation;
  const payload = forkPayload(request, appId);
  if (!payload) return reply;
  try {
    const result = await consumeFork(payload);
    reply.type = "success";
    reply.partnerId = result.session.partnerId;
    reply.payload = {title:vpnText("signedIn"),message:vpnText("continue")};
    // A side panel can remain open across login with no change of tunnel state.
    const previous = getCurrentStateIfDefined();
    const rejection = previous?.data.error;
    triggerPromise(getFreshUser().then(user => {
      if (!user) return;
      // Keep a newer failure or a pending safety warning intact.
      if (previous && previous === getCurrentStateIfDefined() && !previous.data.blocked &&
          previous.data.error === rejection && requiresSignIn(rejection))
        delete previous.data.error;
      broadcastMessage<{type:"loginComplete";data:null}>("loginComplete", null);
    }));
  } catch {
    reply.payload = {message:vpnText("failure")};
  }
  return reply;
}
