/* Shared by the popup, worker and isolated tests. No browser calls here. */
(function (root) {
  "use strict";
  function normalizeDomain(value) {
    if (typeof value !== "string") throw new Error("Informe um domínio ou uma URL HTTP/HTTPS.");
    const input = value.trim();
    if (!input || /[\s*]/u.test(input)) throw new Error("Domínio inválido. Não use espaços nem curingas (*).");
    // Bare host:port entries may have come from either HTTP or HTTPS. Preserve
    // their explicit port across repeated normalization, including port 443.
    const bare = !input.includes("://");
    const url = new URL(bare ? `https://${input}` : input);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname) {
      throw new Error("Use somente domínios ou URLs HTTP/HTTPS sem usuário e senha.");
    }
    const hostname = url.hostname.replace(/\.+$/u, "").toLowerCase();
    if (!hostname || hostname.startsWith(".") || hostname.includes("..")) throw new Error("Domínio inválido.");
    // Keep non-default ports for exact cache/localStorage origins.
    const port = url.port || (bare && /:0*443$/.test(input.split(/[/?#]/, 1)[0]) ? "443" : "");
    return hostname + (port ? `:${port}` : "");
  }
  function normalizeList(values) {
    if (!Array.isArray(values)) throw new Error("Lista de exceções inválida; limpeza cancelada.");
    return [...new Set(values.map(normalizeDomain))].sort();
  }
  const SITE_FILTERS = Object.freeze({
    history: {excludeKey:'excludedHistorySites',includeKey:'includedHistorySites',modeKey:'historyCleanupMode'},
    cookies: {excludeKey:'excludedSites',includeKey:'includedSites',modeKey:'cookieCleanupMode'},
    cache: {excludeKey:'excludedCacheSites',includeKey:'includedCacheSites',modeKey:'cacheCleanupMode'},
    localStorage: {excludeKey:'excludedLocalStorageSites',includeKey:'includedLocalStorageSites',modeKey:'localStorageCleanupMode'}
  });
  function normalizeMode(value) {
    if (value === undefined) return 'exclude';
    if (value !== 'include' && value !== 'exclude') throw new Error('Modo de limpeza inválido; limpeza cancelada.');
    return value;
  }
  const historyPeriods = Object.freeze([0,7,14,28]);
  function historyPeriod(days) {
    return days === 30 ? 28 : days;
  }
  function filterDefaults() {
    return {historyDays:0, ...Object.fromEntries(Object.values(SITE_FILTERS).flatMap(item => [[item.modeKey,'exclude'],[item.excludeKey,[]],[item.includeKey,[]]]))};
  }
  function removalOptions(values, mode = 'exclude') {
    mode = normalizeMode(mode);
    const hosts = normalizeList(values);
    const origins = [...new Set(hosts.flatMap(host => [new URL(`http://${host}`).origin, new URL(`https://${host}`).origin]))];
    if (mode === 'include') return origins.length ? {since:0,origins} : null;
    return origins.length ? {since: 0, excludeOrigins: origins} : {since: 0};
  }
  // A new storage type must never broaden any of the existing site filters.
  const deepTypes = Object.freeze(["serviceWorkers", "cacheStorage", "indexedDB", "fileSystems"]);
  function deepScope(filters) {
    const excluded = new Set();
    let included;
    for (const filter of Object.values(filters)) {
      if (!filter) return null;
      for (const origin of filter.excludeOrigins || []) excluded.add(origin);
      if (filter.origins) {
        const allowed = new Set(filter.origins);
        included = included ? included.filter(origin => allowed.has(origin)) : filter.origins;
      }
    }
    if (included) {
      const origins = included.filter(origin => !excluded.has(origin));
      return origins.length ? {since:0, origins} : null;
    }
    return excluded.size ? {since:0, excludeOrigins:[...excluded].sort()} : {since:0};
  }
  function removalPlan(settings) {
    // Validate both lists and all modes before deleting any data. Missing legacy
    // settings preserve the exclusion behavior; an empty inclusion never clears all.
    const options = {};
    for (const [type, filter] of Object.entries(SITE_FILTERS)) {
      const excluded = normalizeList(settings[filter.excludeKey] === undefined ? [] : settings[filter.excludeKey]);
      const included = normalizeList(settings[filter.includeKey] === undefined ? [] : settings[filter.includeKey]);
      const mode = normalizeMode(settings[filter.modeKey]);
      options[type] = removalOptions(mode === 'include' ? included : excluded,mode);
    }
    const days = settings.historyDays === undefined ? 0 : historyPeriod(settings.historyDays);
    if (!historyPeriods.includes(days)) throw Error("Invalid history period");
    const history = options.history;
    const customHistory = history && (days || history.origins || history.excludeOrigins);
    const cookieOptions = options.cookies;
    const scope = deepScope(options);
    const scoped = [
      ...deepTypes.map(type => ({key:"clear"+type[0].toUpperCase()+type.slice(1), type, options:scope})),
      {key:"clearCache", type:"cache", options:options.cache},
      {key:"clearLocalStorage", type:"localStorage", options:options.localStorage}
    ];
    const globalData = {};
    if (settings.clearHistory === true && history && !customHistory) globalData.history = true;
    for (const [key, type] of [["clearDownloads", "downloads"], ["clearFormData", "formData"]]) {
      if (settings[key] === true) globalData[type] = true;
    }
    for (const item of scoped) if (settings[item.key] === true && item.options && !item.options.excludeOrigins && !item.options.origins) globalData[item.type] = true;
    const plan = Object.keys(globalData).length ? [{method:"remove", options:{since:0}, data:globalData}] : [];
    if (settings.clearHistory === true && customHistory)
      plan.unshift({method:"removeHistory", options:{...history,historyDays:days}, data:{history:true}});
    for (const item of scoped) if (settings[item.key] === true && (item.options?.excludeOrigins || item.options?.origins))
      plan.push({method:"remove", options:item.options, data:{[item.type]:true}});
    if (settings.clearReaderCache === true)
      plan.push({method:"readerCache", options:{}, data:{readerCache:true}});
    // Cookies run last, preserving the original worker's dedicated cookie API.
    if (settings.clearCookies === true && cookieOptions) plan.push({method: "removeCookies", options: cookieOptions});
    return plan;
  }
  function cleanupSteps(settings) {
    return removalPlan(settings).flatMap(operation => {
      const types = operation.method === "removeCookies" ? ["cookies"] : Object.keys(operation.data);
      return types.map(type => ({type, options: operation.options}));
    });
  }
  function cleanupPlanToken(steps) {
    return JSON.stringify(steps);
  }
  function bookmarkDomains(folder, recursive = true, normalize = normalizeDomain) {
    const domains = new Set();
    let skipped = 0;
    function visit(node, top) {
      if (node.url) {
        try {
          // Bookmarks must be URLs, never treat javascript:/file: as a hostname.
          const url = new URL(node.url);
          if (!["https:", "http:"].includes(url.protocol)) throw new Error();
          domains.add(normalize(url.href));
        } catch { skipped++; }
      } else if (top || recursive) {
        for (const child of node.children || []) visit(child, false);
      }
    }
    visit(folder, true);
    return {domains: [...domains].sort(), skipped};
  }
  function bookmarkFolders(tree, includeNodes = false) {
    const folders = [];
    function visit(node, path, route) {
      if (node.url) return;
      const next = node.title ? [...path, node.title] : path;
      const steps = node.id === "0" ? route : [...route, !route.length && node.folderType
        ? "type:" + node.folderType : "title:" + (node.title || "")];
      if (node.id !== "0") folders.push({id: node.id, label: next.join(" / ") || "Favoritos", ...(includeNodes ? {node, route:steps} : {})});
      for (const child of node.children || []) visit(child, next, steps);
    }
    tree.forEach(node => visit(node, [], []));
    return folders;
  }
  const watchKeys = Object.values(SITE_FILTERS).flatMap(({includeKey,excludeKey}) =>
    [includeKey,excludeKey].map(key => "cleanupWatch:" + key));
  function resolveWatch(folders, {route, recursive, mirror}) {
    const policy = mirror === true ? {mirror:true} : {};
    const matches = folders.filter(folder => JSON.stringify(folder.route) === JSON.stringify(route));
    if (matches.length !== 1) return {...policy,route,recursive,id:null,missing:true,seen:[],
      label:route.map(step => step.slice(step.indexOf(":")+1)).join(" / ")};
    const {id,label,node} = matches[0];
    return {...policy,id,label,route,recursive,seen:bookmarkDomains(node,recursive).domains};
  }
  const rules = {deepTypes, historyPeriods, historyPeriod, watchKeys, resolveWatch, SITE_FILTERS, filterDefaults, normalizeMode, normalizeDomain, normalizeList, removalOptions, removalPlan, cleanupSteps, cleanupPlanToken, bookmarkDomains, bookmarkFolders};
  if (typeof module !== "undefined" && module.exports) module.exports = rules;
  else root.ClearRules = rules;
})(globalThis);
