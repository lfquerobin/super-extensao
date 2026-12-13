import { Notification } from "../vpn/features/Notification";
import { triggerPromise } from "../tools/triggerPromise";

async function show(id:string, message:string) {
  if (!message || !chrome.notifications?.create) return;
  const config = await (await Notification.create()).getConfig();
  if (config.value) await chrome.notifications.create("proton-vpn-" + id, {
    type: "basic", title: "Super Extensão — VPN", iconUrl: "/icons/icon128.png", message,
  });
}

export function emitNotification(id:string, message:string) {
  triggerPromise(show(id, message));
}
