"use strict";

(() => {
  const stopTheme = SuperPreferences.bindTheme(document.documentElement);
  window.addEventListener("pagehide", event => { if (!event.persisted) stopTheme(); });

  // A browser can restore this page after the disabled worker has finished starting.
  async function checkProtection() {
    const settings = await chrome.storage.local.get({"superModules:tabs":true, tabGuard:{}});
    if (settings["superModules:tabs"] === true && settings.tabGuard?.enabled !== false) return;
    const tab = await chrome.tabs.getCurrent();
    if (tab && (tab.pendingUrl || tab.url) === chrome.runtime.getURL("spare-tab.html")) {
      await chrome.tabs.update(tab.id, {pinned:false, url:"chrome://newtab/"});
    }
  }
  document.documentElement.style.visibility = "hidden";
  checkProtection().catch(() => console.warn("Could not verify spare tab protection"))
    .finally(() => { document.documentElement.style.visibility = ""; });
})();
