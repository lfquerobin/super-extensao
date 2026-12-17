(function () {
  "use strict";
  let currentHost = "";
  let currentAutoplay;
  // Only the edited fields are replayed on the latest persisted settings.
  // Changes arriving during a write are merged into the next batch.
  function settingsEditor(section, key, defaults, normalize, apply, draw, diff, equal = sameFields) {
    let reading = 0, storageRevision = 0, writing, persisted;
    function redraw() {
      if (persisted) draw(apply(persisted, saver.values()), persisted);
    }
    const saver = draftSaver(section, patch => serializeMutation(async () => {
      let data, revision;
      do {
        revision = storageRevision;
        data = await chrome.storage.local.get({[key]:defaults});
      } while (revision !== storageRevision);
      const next = apply(equal(persisted, data[key]) ? persisted : normalize(data[key]), patch);
      writing = {next, external:{}};
      try {
        await chrome.storage.local.set({[key]:next});
        const {external} = writing;
        for (const field of Object.keys(external)) if (saver.has(field)) delete external[field];
        if (Object.keys(external).length) saver.set(external);
        ++reading;
        persisted = next;
        redraw();
      } finally { writing = undefined; }
    }));
    async function refresh() {
      const id = ++reading;
      const data = await chrome.storage.local.get({[key]:defaults});
      if (id !== reading) return;
      persisted = normalize(data[key]);
      redraw();
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[key]) return;
      storageRevision++;
      const {oldValue, newValue} = changes[key];
      ++reading;
      // The storage event can arrive on either side of the set() promise.
      if (equal(writing?.next, newValue) || equal(persisted, newValue)) return;
      const updated = normalize(newValue);
      if (writing) {
        Object.assign(writing.external, diff(normalize(oldValue), updated));
      }
      persisted = updated;
      redraw();
    });
    return {refresh, redraw, async change(patch) {
      await saver.set(patch);
      if (saver.failed) redraw();
      return !saver.failed;
    }};
  }
  function sameFields(a, b) {
    if (!a || !b || typeof b !== "object") return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
  }
  function sameAutoplay(a, b) {
    return a && b && a.enabled === b.enabled && a.globalBehavior === b.globalBehavior &&
      sameFields(a.siteSettings, b.siteSettings);
  }
  function differences(before, after) {
    const patch = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (before[key] !== after[key]) patch[key] = after[key] ?? null;
    }
    return patch;
  }
  const rulesPatch = rules => Object.fromEntries(Object.entries(rules).map(([domain, value]) => ["site:" + domain, value]));
  function applyAutoplay(settings, patch) {
    if (!Object.keys(patch).length) return settings;
    settings = {...settings, siteSettings:{...settings.siteSettings}};
    for (const [key, value] of Object.entries(patch)) {
      if (!key.startsWith("site:")) settings[key] = value;
      else if (value === null) delete settings.siteSettings[key.slice(5)];
      else settings.siteSettings[key.slice(5)] = value;
    }
    return settings;
  }
  function flatten({enabled, globalBehavior, siteSettings}) {
    return {enabled, globalBehavior, ...rulesPatch(siteSettings)};
  }
  let autoplayEditor;
  function changeAutoplay(patch) { return autoplayEditor.change(patch); }
  function renderAutoplay(settings, persisted) {
    currentAutoplay = persisted;
    $("autoplayEnabled").checked = settings.enabled;
    $("autoplayInactive").hidden = persisted.enabled;
    $("autoplayDefault").value = settings.globalBehavior;
    renderRules(settings.siteSettings);
    renderCurrentRule();
  }
  function renderCurrentRule() {
    const persisted = currentAutoplay;
    $("currentAutoplayRule").value = displayedRules[currentHost] || "default";
    $("currentAutoplayRule").disabled = !currentHost;
    if (currentHost && persisted?.enabled) {
      const policy = SuperTools.policyForSettings(currentHost,persisted);
      $("currentAutoplayEffective").textContent = SuperI18n.t(policy.matched?"uiAutoplayMatched":"uiAutoplayGlobal",{action:SuperI18n.text(policy.block?"Bloqueando":"Permitindo"),domain:policy.matched});
    } else $("currentAutoplayEffective").textContent = "";
  }
  let displayedRules = {};
  function renderRules(rules) {
    displayedRules = rules;
    const list = $("autoplayRules");
    const filter = $("autoplaySearch").value.trim().toLowerCase();
    const policy = $("autoplayFilter").value;
    const domains = Object.keys(rules);
    const entries = domains.filter(domain => domain.includes(filter) && (policy === "all" || rules[domain] === policy))
      .sort((a,b) => a.localeCompare(b));
    const filtered = Boolean(filter) || policy !== "all";
    $("autoplayCount").textContent = SuperI18n.t(filtered ? "uiDomainResults" :
      entries.length === 1 ? "uiDomainsOne" : "uiDomainsMany", {count:entries.length,total:domains.length});
    const choices = [
      {value: "allow", label: SuperI18n.text("Permitir")}, {value: "block", label: SuperI18n.text("Bloquear")},
    ];
    SuperDomainList.renderDomainList(list, entries.map(domain => ({domain, value:rules[domain], choices})), {
      fallback: filter ? $("autoplaySearch") : policy !== "all" ? $("autoplayFilter") : $("autoplayDomain"),
      labelRevision: SuperI18n.locale,
      removeLabel: domain => SuperI18n.t("uiRemoveRule", {domain}),
      choiceLabel: domain => SuperI18n.t("uiAutoplayLabel", {domain}),
      onChoice: handle((domain, value) => changeAutoplay(rulesPatch({[domain]:value})), "autoplay"),
      onRemove: handle(domain => changeAutoplay(rulesPatch({[domain]:null})), "autoplay"),
    });
    $("autoplayEmpty").hidden=entries.length>0;
    $("autoplayEmpty").textContent=filtered?SuperI18n.text("Nenhuma regra corresponde à busca."):SuperI18n.text("Nenhuma regra por site.");
  }
  function renderTabs(settings, persisted) {
    $("tabGuardEnabled").checked=settings.enabled;
    $("tabGuardScope").value=settings.scope;
    $("singleNewTab").checked=settings.singleNewTab;
    $("newTabLast").checked=settings.newTabLast;
    $("newTabLast").disabled=!settings.singleNewTab;
    const effect = {last:"uiTabGuardLast", first:"uiTabGuardFirst", every:"uiTabGuardEvery"};
    $("tabGuardEffect").textContent = SuperI18n.t(persisted.enabled ? effect[persisted.scope] : "uiTabGuardInactive");
    $("tabGuardEffect").classList.toggle("filter-inactive", !persisted.enabled);
    $("tabExitHelp").hidden = !persisted.enabled;
  }
  async function initAutoplay() {
    autoplayEditor = settingsEditor("autoplay", "autoplay", SuperTools.AUTOPLAY_DEFAULTS, SuperTools.autoplaySettings,
      applyAutoplay, renderAutoplay, (a,b) => differences(flatten(a),flatten(b)), sameAutoplay);
    SuperI18n.watch(()=>{ $("currentAutoplayHost").textContent=currentHost||SuperI18n.text("Abra um site HTTP/HTTPS para ajustar sua regra");autoplayEditor.redraw(); });
    let revision = 0, windowId;
    async function refreshHost() {
      const read = ++revision;
      currentHost = "";
      $("currentAutoplayRule").disabled = true;
      let host = "", tab;
      try {
        [tab] = await chrome.tabs.query({active:true,currentWindow:true});
        if (!tab?.pendingUrl && /^https?:\/\//u.test(tab?.url))
          host = SuperTools.normalizeHostname(new URL(tab.url).hostname);
      } catch {}
      if (read !== revision) return;
      windowId = tab?.windowId;
      currentHost = host;
      $("currentAutoplayHost").textContent = host || SuperI18n.text("Abra um site HTTP/HTTPS para ajustar sua regra");
      // Navigation changes the effective rule, not the saved list or its focus.
      if (currentAutoplay) renderCurrentRule();
    }
    if (new URLSearchParams(location.search).get("view") === "sidepanel") {
      const localWindow = tab => windowId === undefined || tab?.windowId === windowId;
      chrome.tabs.onActivated.addListener(info => { if (localWindow(info)) return refreshHost(); });
      chrome.tabs.onUpdated.addListener((id, changes, tab) => {
        if (tab.active && localWindow(tab) && (changes.url || changes.status === "complete" || tab.pendingUrl))
          void refreshHost();
      });
    }
    await refreshHost();
    await autoplayEditor.refresh();
    $("autoplayEnabled").addEventListener("change",handle(event => changeAutoplay({enabled:event.target.checked}), "autoplay"));
    $("autoplayDefault").addEventListener("change",handle(event => changeAutoplay({globalBehavior:event.target.value}), "autoplay"));
    $("currentAutoplayRule").addEventListener("change",handle(event => {
      if (!currentHost) return;
      const permission = event.target.value;
      return changeAutoplay(rulesPatch({[currentHost]:permission === "default" ? null : permission}));
    }, "autoplay"));
    $("autoplayForm").addEventListener("submit",handle(async event => {
      event.preventDefault();
      const input = $("autoplayDomain"), raw = input.value;
      const domain = SuperTools.normalizeHostname(raw);
      const permission = $("autoplayPermission").value;
      if (lastNotice?.tab === "autoplay") {lastNotice = undefined; renderNotice();}
      if (await changeAutoplay(rulesPatch({[domain]:permission})) && input.value === raw) input.value = "";
    }, "autoplay"));
    $("autoplaySearch").addEventListener("input",() => renderRules(displayedRules));
    $("autoplayFilter").addEventListener("change",() => renderRules(displayedRules));
    $("exportAutoplay").addEventListener("click",() => {
      const json=JSON.stringify({siteSettings:currentAutoplay.siteSettings,globalBehavior:currentAutoplay.globalBehavior},null,2);
      const url=URL.createObjectURL(new Blob([json],{type:"application/json"}));
      const a=document.createElement("a");a.href=url;a.download="super-extensao-autoplay.json";a.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
      notify(SuperI18n.text("Regras de autoplay exportadas."), "success", "autoplay");
    });
    $("chooseAutoplayImport").addEventListener("click",() => $("autoplayImportFile").click());
    $("autoplayImportFile").addEventListener("change",handle(async () => {
      const file=$("autoplayImportFile").files[0];if(!file)return;
      try {
        const invalid = () => notifyMessage("uiInvalidrulesfile758a3", undefined, "error", "autoplay");
        if (file.size > 1024 * 1024) return notifyMessage("uiTherulesfilemustbe45d35", undefined, "error", "autoplay");
        let rules;
        try {
          const data = JSON.parse(await file.text());
          if (Array.isArray(data) && data.some(domain => typeof domain !== "string")) return invalid();
          const raw = Array.isArray(data)
            ? Object.fromEntries(data.map(domain => [domain, "allow"]))
            : data?.siteSettings;
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) return invalid();
          rules = SuperTools.autoplaySettings({siteSettings:raw}).siteSettings;
        } catch {
          return invalid();
        }
        if (!Object.keys(rules).length) return notifyMessage("uiNovalidrulesfoundin56d52", undefined, "error", "autoplay");
        if (lastNotice?.tab === "autoplay") { lastNotice = undefined; renderNotice(); }
        await changeAutoplay(rulesPatch(rules));
      } finally {$("autoplayImportFile").value="";}
    }, "autoplay"));
  }
  async function initTabs() {
    const editor = settingsEditor("tabs", "tabGuard", SuperTools.TAB_DEFAULTS, SuperTools.tabSettings,
      (settings, patch) => SuperTools.tabSettings({...settings, ...patch}), renderTabs, differences);
    SuperI18n.watch(editor.redraw);
    await editor.refresh();
    for (const [id, key] of Object.entries({tabGuardEnabled:"enabled",tabGuardScope:"scope",singleNewTab:"singleNewTab",newTabLast:"newTabLast"})) {
      $(id).addEventListener("change", handle(event => {
        const value = key === "scope" ? event.target.value : event.target.checked;
        const patch = {[key]:value};
        if (key === "singleNewTab") {
          $("newTabLast").disabled = !value;
          if (!value) patch.newTabLast = $("newTabLast").checked = false;
        }
        return editor.change(patch);
      }, "tabs"));
    }
  }
  async function initTools() {
    await SuperI18n.ready;
    await globalThis.SuperModulesUI?.ready;
    const enabled = id => !globalThis.SuperModulesUI || SuperModulesUI.isEnabled(id);
    const autoplay = enabled("autoplay"), tabs = enabled("tabs");
    if (!autoplay && !tabs) return;
    if (autoplay) void initAutoplay().catch(showError);
    if (tabs) void initTabs().catch(showError);
  }
  initTools().catch(showError);
})();
