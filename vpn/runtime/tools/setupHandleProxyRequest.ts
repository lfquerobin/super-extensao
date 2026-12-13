"use background";
import { initProxySettingsWatcher } from "../vpn/initProxySettingsWatcher";

// Chromium evaluates the fixed proxy or mandatory PAC installed by the controller.
export function setupHandleProxyRequest() {
  if (!chrome.proxy?.settings) return false;
  initProxySettingsWatcher();
  return true;
}
