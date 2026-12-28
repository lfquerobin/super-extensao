/* Module lifetime belongs to the worker. Preference changes are transactions. */
(() => {
  const api = chrome, modules = SuperModules;
  // Reapply on each worker start, including browser restarts. Never let a
  // failure in one area skip the other or interrupt VPN/cleanup recovery.
  async function restrictStorage(area) {
    try {
      await api.storage[area]?.setAccessLevel?.({accessLevel:'TRUSTED_CONTEXTS'});
    } catch { console.error('Could not restrict storage access', area); }
  }
  for (const area of ['local','sync','managed','session']) void restrictStorage(area);
  const eventRoutes = new Map();
  let externalRoute, authRoute;
  const factories = [], stopping = new Set(), stops = new Map(), routes = new Map();
  let values, changing = false, queue = Promise.resolve();
  const internal = sender => sender?.id === api.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(api.runtime.getURL(''));
  const settingsPages = new Set(['popup.html','options.html'].map(path => api.runtime.getURL(path)));
  function accountPage(sender) {
    try {
      const url = new URL(sender.url);
      return !url.username && !url.password && url.protocol === 'https:' &&
        ['https://account.proton.me','https://account.protonvpn.com'].includes(url.origin) &&
        (sender.origin === undefined || sender.origin === url.origin);
    } catch { return false; }
  }
  function acceptsCommand(id, message, sender) {
    if (sender?.id !== api.runtime.id || typeof sender.url !== 'string') return false;
    if (id === 'vpn' && message.type === 'fork') return accountPage(sender);
    const page = sender.url.split(/[?#]/, 1)[0];
    if (settingsPages.has(page)) return true;
    if (id === 'sync') return page === api.runtime.getURL('sync/html/options.html');
    if (page === api.runtime.getURL('vpn/interface.html')) return true;
    // The block page is web accessible. It only needs its recovery actions.
    return page === api.runtime.getURL('vpn-blocked.html') && (sender.frameId ?? 0) === 0 &&
      ['protectionStatus','retryProtection','disconnect'].includes(message.type);
  }
  const enabled = id => values?.[id] === true && !stopping.has(id);
  function listen(id, event, handler) {
    event.addListener((...args) => {
      void host.ready.then(() => {if (enabled(id)) return handler(...args);}).catch(() => console.warn('Module event failed', id));
    });
  }
  async function releaseVpn() {
    // Remove only controls owned by this extension; never clear another VPN.
    if (api.proxy?.settings) {
      const details = await api.proxy.settings.get({incognito: false});
      if (details.levelOfControl === 'controlled_by_this_extension') await api.proxy.settings.clear({scope: 'regular'});
      if ((await api.proxy.settings.get({incognito: false})).levelOfControl === 'controlled_by_this_extension') throw Error('ModuleVpnReleaseFailed');
    }
    const privacy = api.privacy?.network?.webRTCIPHandlingPolicy;
    if (privacy) {
      if ((await privacy.get({})).levelOfControl === 'controlled_by_this_extension') await privacy.clear({scope: 'regular'});
      if ((await privacy.get({})).levelOfControl === 'controlled_by_this_extension') throw Error('ModuleVpnReleaseFailed');
    }
    const dnr = api.declarativeNetRequest;
    if (dnr) {
      const ids = (await dnr.getDynamicRules()).filter(rule => (rule.id >= 880001 && rule.id <= 880005 || rule.id >= 881000 && rule.id <= 884000)).map(rule => rule.id);
      if (ids.length) await dnr.updateDynamicRules({removeRuleIds: ids});
      const session = (await dnr.getSessionRules()).filter(rule => (rule.id >= 880001 && rule.id <= 880005 || rule.id >= 881000 && rule.id <= 884000)).map(rule => rule.id);
      if (session.length) await dnr.updateSessionRules({removeRuleIds: session});
      if ((await dnr.getDynamicRules()).some(rule => (rule.id >= 880001 && rule.id <= 880005 || rule.id >= 881000 && rule.id <= 884000)) ||
          (await dnr.getSessionRules()).some(rule => (rule.id >= 880001 && rule.id <= 880005 || rule.id >= 881000 && rule.id <= 884000))) throw Error('ModuleVpnReleaseFailed');
    }
  }
  async function prepareSyncedVpnDisable() {
    await host.ready;
    if (!values.vpn) return;
    if (!enabled('vpn') || changing) throw Error('ModuleChanging');
    stopping.add('vpn');
    const resume = () => stopping.delete('vpn');
    try {
      await stops.get('vpn')?.(false);
      await releaseVpn();
      return resume;
    } catch (error) {
      resume();
      throw error;
    }
  }
  async function clearAlarms(id) {
    for (const alarm of await api.alarms.getAll()) {
      if (id === 'sync' ? alarm.name.startsWith('super-sync:') : id === 'vpn' ? alarm.name.startsWith('superVpn:') : ['pause-resume', 'cleanup-report-expiration','cleanup-probe-expiration'].includes(alarm.name))
        await api.alarms.clear(alarm.name);
    }
  }
  async function clearNotices(id) {
    const prefixes = {cleanup:'clear-done-', sync:'super-sync-failed-', vpn:'super-vpn-privacy'};
    if (!prefixes[id] || !api.notifications?.getAll) return;
    const notices = await api.notifications.getAll();
    await Promise.all(Object.keys(notices).filter(key => id === 'vpn'
      ? key === prefixes[id] : key.startsWith(prefixes[id])).map(key => api.notifications.clear(key)));
  }
  const content = [
    {id:'super-autoplay-main', module:'autoplay', js:['autoplay-main.js'], world:'MAIN', allFrames:true, matchOriginAsFallback:true},
    {id:'super-autoplay-bridge', module:'autoplay', js:['autoplay-bridge.js'], allFrames:true, matchOriginAsFallback:true},
    {id:'super-vpn-auth', module:'vpn', js:['vpn-auth-bridge.js'], world:'MAIN'},
    {id:'super-vpn-relay', module:'vpn', js:['vpn/js/browser-polyfill.min.js','vpn/js/transmit.js']},
  ];
  async function updateContent(next) {
    if (!api.scripting?.getRegisteredContentScripts) return;
    const major = Number(/(?:Chrome|Chromium|Edg)\/(\d+)/.exec(globalThis.navigator?.userAgent || '')?.[1] || 0);
    const wanted = content.filter(item => next[item.module]).map(({module, ...item}) => {
      const definition = {...item, runAt:'document_start', persistAcrossSessions:true,
        matches:module === 'vpn' ? ['https://account.proton.me/*','https://account.protonvpn.com/*'] : ['http://*/*','https://*/*']};
      if (major < 119) delete definition.matchOriginAsFallback;
      return definition;
    });
    const existing = await api.scripting.getRegisteredContentScripts();
    const own = new Set(content.map(item => item.id));
    const equal = (a,b) => ['js','matches'].every(key => JSON.stringify(a[key]) === JSON.stringify(b[key])) &&
      (a.world || 'ISOLATED') === (b.world || 'ISOLATED') && a.runAt === b.runAt &&
      !!a.allFrames === !!b.allFrames && !!a.matchOriginAsFallback === !!b.matchOriginAsFallback;
    const remove = existing.filter(item => own.has(item.id) && !wanted.some(next => next.id === item.id && equal(next,item))).map(item => item.id);
    if (remove.length) await api.scripting.unregisterContentScripts({ids:remove});
    const add = wanted.filter(item => !existing.some(old => old.id === item.id && equal(item,old)));
    if (add.length) await api.scripting.registerContentScripts(add);
  }

  async function releasePages(id) {
    if (!api.scripting?.executeScript || !['autoplay','vpn'].includes(id)) return;
    for (const tab of await api.tabs.query({})) {
      if (!Number.isInteger(tab.id) || !/^https?:\/\//.test(tab.url || '')) continue;
      const vpn = id === 'vpn';
      if (vpn && !['https://account.proton.me/', 'https://account.protonvpn.com/'].some(origin => tab.url.startsWith(origin))) continue;
      try {
        await api.scripting.executeScript({target:{tabId:tab.id, allFrames:!vpn}, world:'MAIN',
          func: module => {
            if (module === 'vpn') window.dispatchEvent(new Event('super-extension:vpn-disabled'));
            else document.dispatchEvent(new CustomEvent('super-extensao:autoplay-config',
              {detail: JSON.stringify({block:false, disabled:true})}));
          }, args:[id]});
      } catch { /* Restricted pages or tabs closed during teardown. */ }
    }
  }
  async function removeSpareTabs() {
    const url = api.runtime.getURL('spare-tab.html');
    const candidates = await api.tabs.query({url});
    const state = (await api.storage.session.get({tabGuardSession:{owned:{}}})).tabGuardSession;
    for (const tab of candidates) {
      if ((tab.pendingUrl || tab.url) !== url) continue;
      const siblings = await api.tabs.query({windowId:tab.windowId});
      const current = siblings.find(other => other.id === tab.id);
      if (!current || (current.pendingUrl || current.url) !== url) continue;
      // A restored page can outlive storage.session. Never close an untracked tab.
      const owned = current.pinned && state.owned?.[String(tab.id)] === tab.windowId;
      if (owned && siblings.length > 1) await api.tabs.remove(tab.id);
      else await api.tabs.update(tab.id, {pinned:false, url:'chrome://newtab/'});
    }
    if (state.firstWindowId != null || Object.keys(state.owned || {}).length)
      await api.storage.session.set({tabGuardSession:{firstWindowId:null,owned:{}}});
  }
  async function change(id, value) {
    if (!modules.ids.includes(id) || typeof value !== 'boolean') throw Error('ModuleInvalidSetting');
    await host.ready;
    if (changing) throw Error('ModuleChanging');
    if (values[id] === value) return {...values};
    const next = {...values, [id]:value}, undo = [];
    const alarms = await api.alarms.getAll();
    const badge = await api.action.getBadgeText?.({}) || '';
    let clearedBadge = false, vpnReleaseStarted = false;
    changing = true;
    modules.ids.forEach(item => stopping.add(item));
    try {
      // Reload stops all workers. Do not interrupt a synchronization or cleanup.
      // Ask the other modules first. A busy sync must not disconnect the VPN.
      for (const [item, stop] of stops) if (values[item] && item !== 'vpn') {
        const rollback = await stop(next[item]);
        if (rollback) undo.push(rollback);
      }
      vpnReleaseStarted = values.vpn && !next.vpn;
      if (values.vpn && stops.has('vpn')) {
        const rollback = await stops.get('vpn')(next.vpn);
        if (rollback) undo.push(rollback);
      }
      if (!next.vpn) {await releaseVpn();await clearAlarms('vpn');}
      if (!next.sync) await clearAlarms('sync');
      if (!next.cleanup) {await clearAlarms('cleanup');await api.action.setBadgeText({text:''});clearedBadge = true;}
      if (id === 'tabs' && !value) await removeSpareTabs();
      await updateContent(next);
      const settings = {[modules.key(id)]:value};
      // Never replay work from a previous enabled period, including upgrades
      // where cleanup had already been disabled before this version.
      if (id === 'cleanup') Object.assign(settings, {
        pendingSession:null, pendingClear:false, lastExitTime:null, pendingClearNotification:null, cleanupProbeState:null,
      });
      await api.storage.local.set(settings);
      values = next;
      if (!value) {
        await releasePages(id).catch(() => console.warn('Could not reach open pages', id));
        await clearNotices(id).catch(() => console.warn('Could not clear notifications', id));
      }
      // Reply first so the UI knows the change was persisted before it closes.
      setTimeout(() => api.runtime.reload(), 200);
      return {...values};
    } catch (error) {
      for (const alarm of alarms) {
        if (['pause-resume', 'cleanup-report-expiration','cleanup-probe-expiration'].includes(alarm.name) || /^(superVpn:|super-sync:)/.test(alarm.name)) {
          const details = {...(alarm.periodInMinutes ? {periodInMinutes:alarm.periodInMinutes} : {}),
            ...(alarm.scheduledTime ? {when:alarm.scheduledTime} : {delayInMinutes:1})};
          await api.alarms.create(alarm.name,details).catch(() => {});
        }
      }
      await updateContent(values).catch(() => {});
      if (clearedBadge) await api.action.setBadgeText({text:badge}).catch(() => {});
      stopping.clear();
      try {
        for (const rollback of undo.reverse()) {
          try { await rollback(); }
          catch { console.warn('Could not fully restore a stopped module'); }
        }
      } finally {
        changing = false;
      }
      // The old module flag alone cannot establish whether the proxy is active.
      if (vpnReleaseStarted && error?.message !== 'ModuleVpnReleaseFailed')
        throw Error('ModuleVpnStateUncertain');
      throw error;
    }
  }
  const host = globalThis.SuperModuleHost = {
    isEnabled: enabled, isLoading: () => values === undefined, listen, releaseVpn,
    prepareSyncedVpnDisable,
    register(id, start) {factories.push({id,start});},
    onStop(id, stop) {stops.set(id,stop);},
    message(id, handler) {routes.set(id,handler);},
    external(handler) {externalRoute = handler;},
    auth(handler) {authRoute = handler;},
    event(id, name, handler) {
      const key = id+':'+name;
      if (!eventRoutes.has(key)) eventRoutes.set(key,[]);
      eventRoutes.get(key).push(handler);
    },
    ready: null,
  };
  // Retry only the read. Never replay startup effects or assume defaults on failure.
  host.ready = modules.read(api).catch(() => modules.read(api)).then(async loaded => {
    values = loaded;
    if (!values.tabs) await removeSpareTabs().catch(() => console.warn('Could not release restored spare tabs'));
    if (!values.vpn) {await releaseVpn();await clearAlarms('vpn');}
    if (!values.sync) await clearAlarms('sync');
    if (!values.cleanup) {await clearAlarms('cleanup');await api.action.setBadgeText({text:''});}
    for (const {id,start} of factories) if (enabled(id)) start();
    await updateContent(values);
    return {...values};
  });
  host.ready.catch(() => console.warn('Module initialization failed'));
  // Frames share a single read. Resolve the domain from Chrome's sender
  // metadata, never from a URL or hostname supplied in the message.
  let autoplayRules;
  async function autoplayDecision(sender) {
    const url = new URL(sender.url);
    let hostname = '';
    if (['http:', 'https:'].includes(url.protocol)) hostname = url.hostname;
    else if (['about:', 'blob:', 'data:', 'filesystem:'].includes(url.protocol)) {
      for (const candidate of [sender.origin, sender.tab.url]) {
        if (candidate && /^https?:\/\//.test(candidate)) { hostname = new URL(candidate).hostname; break; }
      }
    }
    if (!hostname) return {block:true};
    await host.ready;
    if (!values.autoplay) return {block:false,disabled:true};
    const pending = autoplayRules ??= api.storage.local.get({autoplay:SuperTools.AUTOPLAY_DEFAULTS})
      .then(data => SuperTools.autoplaySettings(data.autoplay));
    try {
      const settings = await pending;
      return {block:SuperTools.policyForSettings(hostname, settings).block};
    } catch (error) {
      if (autoplayRules === pending) autoplayRules = undefined;
      throw error;
    }
  }
  api.storage.onChanged?.addListener((changes, area) => {
    if (area === 'sync' || area === 'local') {
      void host.ready.then(async () => {
        if (!enabled('sync')) return;
        for (const handler of eventRoutes.get('sync:storage.onChanged') || []) await handler(changes, area);
      }).catch(() => console.warn('Module event failed', 'sync', 'storage.onChanged'));
    }
    if (area !== 'local') return;
    const disabled = changes[modules.key('autoplay')]?.newValue === false;
    if (!disabled && !changes.autoplay) return;
    autoplayRules = undefined;
    if (!disabled && values?.autoplay === false) return;
    // Broadcast only invalidation. Each frame asks for its own policy.
    void api.tabs.query({discarded:false}).then(tabs => {
      for (const tab of tabs) {
        if (Number.isInteger(tab.id) && /^https?:\/\//.test(tab.url || ''))
          void api.tabs.sendMessage(tab.id, {action:'autoplay:refresh', disabled}).catch(() => {});
      }
    }).catch(() => console.warn('Could not refresh autoplay'));
  });
  api.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.action === 'autoplay:decision') {
      if (sender?.id !== api.runtime.id || !Number.isInteger(sender.tab?.id) || !sender.url) return;
      // Missing policy keeps the last decision in the frame, initially block.
      void autoplayDecision(sender).then(reply, () => reply({}));
      return true;
    }
    const control = ['modules:status','modules:set'].includes(message?.action);
    const id = message?.channel === 'super-sync' ? 'sync' : message?.channel === 'super-vpn' ? 'vpn' : null;
    if (!control && (!id || message.respondTo === 'none' || message.type === 'status:update')) return;
    if (control && !internal(sender)) return;
    if (message.action === 'modules:set' && !settingsPages.has(sender.url.split(/[?#]/, 1)[0])) return;
    if (id && !acceptsCommand(id,message,sender)) return;
    const failure = error => {
      const code = ['ModuleDisabled','ModuleChanging','ModuleInvalidSetting','ModuleSyncBusy',
        'ModuleVpnReleaseFailed','ModuleVpnStateUncertain'].includes(error?.message)
        ? error.message : 'ModuleUnavailable';
      reply(control ? {ok:false,error:code} : id === 'sync'
        ? {channel:'super-sync',type:message.type+'Response',error:code,params:[]}
        : {received:true,success:false,result:{error:{message:code}}});
    };
    if (control && message.action === 'modules:set') {
      if (changing) {failure(Error('ModuleChanging'));return;}
      const result = queue.then(() => change(message.id,message.value));
      queue = result.catch(() => {});
      result.then(result => reply({ok:true,modules:result,reloading:changing}),failure);
    } else void host.ready.then(() => {
      if (control) reply({ok:true,modules:{...values}});
      else if (!enabled(id)) failure(Error('ModuleDisabled'));
      else if (routes.has(id)) routes.get(id)(message,sender,reply);
      else failure(Error('ModuleUnavailable'));
    }).catch(failure);
    return true;
  });
  // Register wake-up listeners synchronously. Engines attach only after the
  // preference read, but the first bookmark/alarm event must not be lost.
  for (const name of ['tabs.onUpdated','tabs.onActivated','tabs.onRemoved','tabs.onMoved','tabs.onDetached',
    'tabGroups.onCreated','tabGroups.onMoved','tabGroups.onRemoved','tabGroups.onUpdated',
    'bookmarks.onChanged','bookmarks.onMoved','bookmarks.onRemoved','bookmarks.onCreated',
    'alarms.onAlarm','runtime.onStartup','notifications.onClicked']) {
    const [area,event] = name.split('.');
    api[area]?.[event]?.addListener((...args) => {
      void host.ready.then(async () => {
        if (!enabled('sync')) return;
        for (const handler of eventRoutes.get('sync:'+name) || []) await handler(...args);
      }).catch(() => console.warn('Module event failed', 'sync', name));
    });
  }
  api.runtime.onMessageExternal?.addListener((message,sender,reply) => {
    if (message?.type !== 'fork' || !accountPage(sender)) return;
    void host.ready.then(() => enabled('vpn') && externalRoute ? externalRoute(message,sender) :
      {type:'error',payload:{message:'ModuleDisabled'}}).then(reply,() => reply({type:'error',payload:{message:'ModuleUnavailable'}}));
    return true;
  });
  if (api.webRequest?.onAuthRequired) {
    const receiveAuth = (details,reply) => {
      void host.ready.then(() => {
        if (enabled('vpn') && authRoute) authRoute(details,reply);
        else reply({});
      }).catch(async () => {
        const own = details.isProxy && api.proxy?.settings &&
          (await api.proxy.settings.get({incognito:false}).catch(() => ({}))).levelOfControl === 'controlled_by_this_extension';
        reply(own ? {cancel:true} : {});
      });
    };
    try {api.webRequest.onAuthRequired.addListener(receiveAuth,{urls:['<all_urls>']},['asyncBlocking','extraHeaders']);}
    catch {api.webRequest.onAuthRequired.addListener(receiveAuth,{urls:['<all_urls>']},['asyncBlocking']);}
  }

})();
