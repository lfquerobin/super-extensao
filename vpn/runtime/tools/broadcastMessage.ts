import { observe, VpnIOError } from "../../engine/io";
import type { ApiError } from "../api";
import type { ProxyServer } from "../vpn/ConnectionState";
import { getRuntime } from "./getRuntime";
import { handleError } from "./failures";

export type BroadcastMessage<K extends string, V> = {type: K; data: V};
export type ExtensionUpdate = BroadcastMessage<"updateExtension", {error?: ApiError}>;
export type ChangeStateMessage = BroadcastMessage<"changeState", {
  state: "blocked" | "logged-out" | "connecting" | "connected" | "disconnected";
  error?: {message:string} | ApiError;
  server?: ProxyServer;
}>;

async function deliver(type:string, data:unknown) {
  const envelope = {channel:"super-vpn",respondTo:"none",type,data};
  const task = getRuntime().sendMessage(envelope);
  await observe(task, 5000, new VpnIOError("VpnWorkerTimedOut"));
}

export function broadcastMessage<M extends BroadcastMessage<string, unknown>>(type:M["type"], data:M["data"]) {
  const host = globalThis as typeof globalThis & {SuperVpnIndicator?: {refresh(): unknown}};
  if (type === "changeState") void host.SuperVpnIndicator?.refresh();
  void deliver(type,data).catch(error => {
    // The popup may have closed between the state change and delivery.
    if (!/receiving end does not exist|message port closed before a response/i.test(error?.message || ""))
      handleError(error);
  });
}
