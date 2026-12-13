import { broadcastMessage, type ChangeStateMessage } from "./broadcastMessage";
import type { ConnectionState } from "../vpn/ConnectionState";

export function notifyStateChange(state: ChangeStateMessage["data"]["state"], detail: ConnectionState["data"] = {}) {
  const {server, error} = detail;
  const message = error instanceof Error ? {message:error.message} : error;
  broadcastMessage<ChangeStateMessage>("changeState", {state, server, error:message});
}
