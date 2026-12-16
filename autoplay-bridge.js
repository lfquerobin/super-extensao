/* The worker resolves this frame's policy. Neither world on the page needs
   access to storage or the list of exceptions. */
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
      const result = await chrome.runtime.sendMessage({action:"autoplay:decision"});
      if (id !== generation) return;
      if (result?.disabled) return stop();
      if (typeof result?.block === "boolean") latest = {block:result.block};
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
    chrome.runtime.onMessage.removeListener(onChange);
    window.removeEventListener("pageshow", restore);
  }
  function restore(event) {
    if (event.isTrusted && event.persisted) void refresh();
  }
  function onChange(message, sender) {
    if (sender?.id !== chrome.runtime.id || sender.tab || message?.action !== "autoplay:refresh") return;
    if (message.disabled) return stop();
    void refresh();
  }
  document.addEventListener("super-extensao:autoplay-ready", emit);
  window.addEventListener("pageshow", restore);
  chrome.runtime.onMessage.addListener(onChange);
  void refresh();
})();
