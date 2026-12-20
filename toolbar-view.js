// The popup and the side panel share a page, but only one owns the toolbar click.
(() => {
  if (!chrome.sidePanel?.setPanelBehavior || !chrome.action?.setPopup) return;
  const popup = chrome.runtime.getManifest().action.default_popup;
  const pages = [popup, "options.html"].map(path => chrome.runtime.getURL(path));
  async function apply(view) {
    const panel = view === "sidepanel";
    // Set up the destination before releasing the previous click handler.
    if (!panel) await chrome.action.setPopup({popup});
    await chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: panel});
    if (panel) await chrome.action.setPopup({popup: ""});
  }
  async function update(view) {
    const {toolbarView} = await chrome.storage.local.get({toolbarView: "popup"});
    try {
      await apply(view ?? toolbarView);
      if (view) await chrome.storage.local.set({toolbarView: view});
    } catch (error) {
      await apply(view ? toolbarView : "popup");
      throw error;
    }
  }
  // Restore on worker startup and serialize edits from all open extension pages.
  let queue = update().catch(() => console.warn("Could not restore toolbar view"));
  function setView(view) {
    const result = queue.then(() => update(view));
    queue = result.catch(() => {});
    return result;
  }
  // Settings sync runs in this worker and shares the same rollback and queue.
  globalThis.SuperToolbarView = Object.freeze({setView});
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.action !== "toolbar:setView" || sender.id !== chrome.runtime.id ||
        !pages.includes(sender.url?.split(/[?#]/, 1)[0]) || !["popup", "sidepanel"].includes(message.view)) return;
    setView(message.view).then(() => reply({ok: true}), () => reply({ok: false}));
    return true;
  });
})();
