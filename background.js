importScripts("preferences.js", "i18n.js", "rules.js", "modules.js", "module-host.js");
importScripts("navigation-rules.js", "src/tabs/tab-guard.js");
importScripts("src/cleanup/cleanup.js");
importScripts("toolbar-view.js");

async function handleVpnNotification(notificationId, buttonIndex = 0) {
  if (notificationId !== "super-vpn-privacy" || buttonIndex !== 0) return;
  await chrome.tabs.create({url: chrome.runtime.getURL("vpn-blocked.html")});
  await chrome.notifications.clear(notificationId);
}
if (chrome.notifications) {
  SuperModuleHost.listen("vpn", chrome.notifications.onClicked, handleVpnNotification);
  SuperModuleHost.listen("vpn", chrome.notifications.onButtonClicked, handleVpnNotification);
}

// Motor de sincronizacao isolado em superSync: e super-sync.
importScripts("sync/js/background-script.js");

// The host owns the VPN status overlay; cleanup pause badges remain independent.
importScripts("vpn/engine/routing.js", "vpn-indicator.js");

// Proton VPN has its own message channel and storage namespace.
importScripts("vpn/js/service.js");
