/* A pinned spare tab keeps Ctrl+W from closing the last normal browser window.
   Only tabs created and tracked by this module may be removed by the guard. */
(() => {
  "use strict";
  let running = false;
  let dirty = false;
  let needsRetry = true;
  let closingWindows = new Set();
  const STATE_KEY = "tabGuardSession";
  const spareUrl = chrome.runtime.getURL("spare-tab.html");
  const dashboardUrl = chrome.runtime.getURL("newtab/index.html");
  const host = globalThis.SuperModuleHost;
  function listen(event, handler) {
    if (host) host.listen('tabs', event, handler);
    else event.addListener(handler);
  }
  async function reconcile() {
    const data = await chrome.storage.local.get({tabGuard:SuperTools.TAB_DEFAULTS});
    const settings = SuperTools.tabSettings(data.tabGuard);
    const stored = await chrome.storage.session.get({[STATE_KEY]:{firstWindowId:null, owned:{}}});
    const session = stored[STATE_KEY];
    const previousFirst = session.firstWindowId;
    let pruned = false;
    const windows = await chrome.windows.getAll({populate:true, windowTypes:["normal"]});
    const live = new Set(windows.flatMap(window => (window.tabs || []).map(tab => String(tab.id))));
    const owned = session.owned || {};
    for (const id of Object.keys(owned)) if (!live.has(id)) {
      delete owned[id];
      pruned = true;
    }
    if (!windows.some(window => window.id === session.firstWindowId)) session.firstWindowId = windows[0]?.id ?? null;
    session.owned = owned;
    // Save immediately after ownership changes so worker suspension can't lose it.
    async function save() { await chrome.storage.session.set({[STATE_KEY]:session}); }
    if (pruned || previousFirst !== session.firstWindowId) await save();
    for (const window of windows) {
      if (closingWindows.has(window.id)) continue;
      let tabs = window.tabs || [];
      if (!tabs.length) continue;
      const isOwned = tab => owned[String(tab.id)] === window.id;
      // Navigating or unpinning the spare turns it into the user's own tab.
      for (const tab of tabs) {
        const url = tab.pendingUrl || tab.url;
        if (isOwned(tab) && (!tab.pinned || (url && url !== spareUrl))) {
          delete owned[String(tab.id)]; await save();
        }
      }
      // Count tabs after deduplication so removing a duplicate cannot leave the window unprotected.
      if (settings.enabled && settings.singleNewTab) {
        const blanks = tabs.filter(tab => !tab.pinned && !isOwned(tab) && SuperTools.isNewTab(tab, dashboardUrl));
        const keep = blanks.find(tab => tab.active) || blanks[blanks.length - 1];
        const stillBlank = tab => tab && tab.windowId === window.id && !tab.pinned &&
          !isOwned(tab) && SuperTools.isNewTab(tab, dashboardUrl);
        for (const blank of blanks) if (blank.id !== keep.id) {
          // The snapshot may predate navigation, activation or a window transfer.
          const [candidate, retained] = await Promise.all([chrome.tabs.get(blank.id), chrome.tabs.get(keep.id)]);
          if (!stillBlank(candidate) || !stillBlank(retained) || candidate.active || closingWindows.has(window.id)) {
            return;
          }
          await chrome.tabs.remove(blank.id); tabs = tabs.filter(tab => tab.id !== blank.id);
        }
        if (settings.newTabLast && keep && keep.id !== tabs.at(-1)?.id) await chrome.tabs.move(keep.id,{index:-1});
      }
      const protectedWindow = SuperTools.protectsWindow(settings, window.id, session.firstWindowId, windows.length);
      const spares = tabs.filter(tab => isOwned(tab) ||
        (!settings.enabled && (tab.pendingUrl || tab.url) === spareUrl));
      const regular = tabs.filter(tab => !isOwned(tab));
      if (!protectedWindow || regular.length >= 2) {
        for (const spare of spares) {
          // The regular tabs may have closed or moved since getAll(). Check
          // ownership and the number of remaining tabs in the same snapshot.
          const siblings = await chrome.tabs.query({windowId:window.id});
          const current = siblings.find(tab => tab.id === spare.id);
          if (!current || closingWindows.has(window.id) || (current.pendingUrl || current.url) !== spareUrl) continue;
          if (protectedWindow && siblings.filter(tab => !isOwned(tab)).length < 2) break;
          if (isOwned(current) && current.pinned && siblings.length > 1) {
            await chrome.tabs.remove(spare.id);
            tabs = tabs.filter(tab => tab.id !== spare.id);
          } else {
            await chrome.tabs.update(spare.id,{pinned:false,url:"chrome://newtab/"});
          }
          delete owned[String(spare.id)]; await save();
        }
      } else if (tabs.length === 1) {
        const tab = tabs[0];
        if (isOwned(tab) || tab.pinned) {
          // Keep any existing user-pinned tab intact and open a regular new tab.
          await chrome.tabs.create({windowId:window.id,url:"chrome://newtab/",active:true});
        } else {
          const spare = await chrome.tabs.create({windowId:window.id,url:spareUrl,pinned:true,active:false,index:0});
          owned[String(spare.id)] = window.id; await save();
        }
      }
    }
  }
  async function schedule() {
    if (host && !host.isEnabled('tabs')) return;
    dirty = true;
    if (running) return;
    running = true;
    try {
      while (dirty) {
        dirty = false;
        try { await reconcile(); needsRetry = false; }
        catch (error) {
          needsRetry = true;
          // A tab/window can disappear while awaiting a Chrome API. The next
          // event retries from a fresh snapshot, without reopening closed windows.
          console.debug("Super Extensão: reconciliação de abas interrompida", String(error));
        }
      }
    } finally { running = false; }
  }
  listen(chrome.tabs.onCreated, schedule);
  listen(chrome.tabs.onUpdated, (_id, change) => {
    if (change.url || change.pinned !== undefined || (needsRetry && change.status === "complete")) void schedule();
  });
  chrome.tabs.onRemoved.addListener((_id, info) => {
    // A closing window must be remembered before the first reconcile on cold start.
    if (host && !host.isLoading() && !host.isEnabled('tabs')) return;
    if (info.isWindowClosing) { closingWindows.add(info.windowId); return; }
    void schedule();
  });
  listen(chrome.tabs.onAttached, schedule);
  listen(chrome.tabs.onDetached, schedule);
  listen(chrome.tabs.onMoved, schedule);
  // Activation alone changes neither ownership nor tab count. Keep it as a
  // recovery signal after transient errors and when a snapshot is in flight.
  listen(chrome.tabs.onActivated, () => { if (needsRetry || running) void schedule(); });
  listen(chrome.windows.onCreated, schedule);
  listen(chrome.windows.onRemoved, id => { closingWindows.delete(id); void schedule(); });
  listen(chrome.storage.onChanged, (changes, area) => { if (area === "local" && changes.tabGuard) void schedule(); });
  listen(chrome.runtime.onStartup, schedule);
  // Both features already supply defaults on read. Installing Tabs must not
  // initialize Autoplay, which can be disabled independently.
  listen(chrome.runtime.onInstalled, schedule);
  if (host) {
    host.onStop('tabs', async () => {
      while (running) await new Promise(resolve => setTimeout(resolve, 10));
      return () => schedule();
    });
    host.register('tabs', schedule);
  } else void schedule();
})();
