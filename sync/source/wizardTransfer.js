// The popup closes on activation. Keep it alive until the new options tab has
// requested its draft. Only the one-time request ID ever appears in the URL.
export async function openWizardTab(draft, signal) {
  const id = crypto.randomUUID();
  const url = new URL(chrome.runtime.getURL("options.html"));
  url.searchParams.set("section", "sync");
  url.searchParams.set("handoff", id);
  url.hash = "/new";
  const tab = chrome.tabs.create({url:url.href, active:false});
  let timer, receive;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(reject, 15000);
      signal.addEventListener("abort", reject, {once:true});
      receive = (message, sender, reply) => {
        if (message?.action !== "sync:takeDraft" || message.id !== id ||
            sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
            sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL("options.html")) return;
        tab.then(created => {
          if (sender.tab?.id !== created.id || signal.aborted || !receive) return reply(null);
          chrome.runtime.onMessage.removeListener(receive);
          receive = null;
          reply(draft);
          resolve();
        }, reject);
        return true;
      };
      chrome.runtime.onMessage.addListener(receive);
      tab.catch(reject);
    });
  } finally {
    clearTimeout(timer);
    if (receive) chrome.runtime.onMessage.removeListener(receive);
    receive = null;
  }
}
