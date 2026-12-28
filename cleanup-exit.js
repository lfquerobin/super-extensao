"use strict";
// A late connection is rejected if cleanup already finished.
const exitPort = chrome.runtime.connect({name:"cleanup-exit"});
exitPort.onDisconnect.addListener(() => window.close());
setTimeout(() => window.close(), 240000);
SuperI18n.ready.then(() => {
  document.querySelector("p").textContent = SuperI18n.text("Limpando…");
});
