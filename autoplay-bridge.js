/* Only this isolated script reads extension settings. The page receives one
   boolean, never cookie exceptions, bookmarks, or other extension settings. */
(function () {
  "use strict";
  let generation = 0;
  let latest = {block:true};
  function emit() {
    document.dispatchEvent(new CustomEvent("super-extensao:autoplay-config", {detail:JSON.stringify(latest)}));
  }
  async function refresh() {
    const id = ++generation;
    try {
      const values = await chrome.storage.local.get({autoplay:SuperTools.AUTOPLAY_DEFAULTS,'superModules:autoplay':true});
      const {autoplay} = values;
      if (id !== generation) return;
      let hostname = location.hostname;
      if (!hostname && document.referrer) {
        try { hostname = new URL(document.referrer).hostname; } catch { }
      }
      if (values['superModules:autoplay'] !== true) return stop();
      latest = {block:SuperTools.autoplayPolicy(hostname, autoplay).block};
      emit();
    } catch {
      // The MAIN script may already be waiting for a decision. Keep the last
      // known policy, defaulting to block until the first successful read.
      if (id === generation) emit();
    }
  }
  function stop() {
    generation++;
    latest = {block:false,disabled:true};
    emit();
    document.removeEventListener("super-extensao:autoplay-ready", emit);
    chrome.storage.onChanged.removeListener(onChange);
  }
  function onChange(changes, area) {
    if (area !== "local") return;
    if (changes['superModules:autoplay']?.newValue === false) return stop();
    if (changes.autoplay || changes['superModules:autoplay']) void refresh();
  }
  document.addEventListener("super-extensao:autoplay-ready", emit);
  chrome.storage.onChanged.addListener(onChange);
  void refresh();
})();
