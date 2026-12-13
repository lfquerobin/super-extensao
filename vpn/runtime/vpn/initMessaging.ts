import { isAccountUrl } from "../../engine/login";
import { createSession } from "../account/createSession";
import { RefreshTokenError } from "../account/RefreshTokenError";
import { forkSession } from "../messaging/forkSession";
import { routeMessage } from "../messaging/messaging";
import { BackgroundAction } from "../messaging/MessageType";
import { logOut } from "../state";
import { getRuntime } from "../tools/getRuntime";
import { handleAccountFork } from "./handleAccountFork";

type Sender = browser.runtime.MessageSender;
type Command = Parameters<typeof routeMessage>[0] & {channel?:string; respondTo?:string};

function failed(reason:unknown) {
  const error = reason instanceof Error ? {...reason, message:reason.message} : reason;
  return {received:true,success:false,result:{error}};
}

async function dispatch(command:Command) {
  try {
    const result = await routeMessage(command);
    const error = result && typeof result === "object" && "error" in result && result.error;
    return {received:true, success:!error, result};
  } catch (reason) {
    if (reason instanceof RefreshTokenError) {
      logOut(false);
      await createSession();
    }
    return failed(reason);
  }
}

async function external(command:Command, sender:Sender) {
  if (command?.type !== BackgroundAction.FORK || !isAccountUrl(sender.url || sender.tab?.url))
    return undefined;
  const reply = await forkSession(command);
  const tabId = sender.tab?.id;
  if (reply?.partnerId === "4" && tabId !== undefined) {
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (isAccountUrl(tab?.url))
      await chrome.tabs.update(tabId,{url:"https://vivaldi.com/protonvpn/welcome/"}).catch(() => undefined);
  }
  return reply;
}

export function initMessaging() {
  const runtime = getRuntime();
  function receive(command:Command, sender:Sender, reply:(result:unknown)=>void) {
    if (command?.channel !== "super-vpn" || command.respondTo === "none") return undefined;
    const source = sender.url || sender.tab?.url || "";
    if (command.type === BackgroundAction.FORK) {
      if (!isAccountUrl(source)) return undefined;
      const denied = {handled:true, response:{type:"error",payload:{message:"VpnOperationPending"}}};
      void handleAccountFork(command).then(reply, () => reply(denied));
    } else {
      if (!source.startsWith(runtime.getURL(""))) return undefined;
      void dispatch(command).then(reply, reason => reply(failed(reason)));
    }
    return true;
  }

  const host = (globalThis as typeof globalThis & {SuperModuleHost?: {
    message(name:string, callback:typeof receive):void;
    external(callback:typeof external):void;
  }}).SuperModuleHost;
  if (host) {
    host.message("vpn",receive);
    host.external(external);
  } else {
    runtime.onMessage.addListener(receive);
    runtime.onMessageExternal.addListener(external);
  }
}
