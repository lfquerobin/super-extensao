(function () {
  "use strict";
  let currentHost = "";
  let currentAutoplay;
  // Only the edited fields are replayed on the latest persisted settings.
  // Changes arriving during a write are merged into the next batch.
  function settingsEditor(section, key, defaults, normalize, apply, draw, diff) {
    let reading = 0, storageRevision = 0, writing;
    const saver = draftSaver(section, patch => serializeMutation(async () => {
      let data, revision;
      do {
        revision = storageRevision;
        data = await chrome.storage.local.get({[key]:defaults});
      } while (revision !== storageRevision);
      const next = apply(normalize(data[key]), patch);
      writing = {next, external:{}};
      try {
        await chrome.storage.local.set({[key]:next});
        const {external} = writing;
        for (const field of Object.keys(external)) if (saver.has(field)) delete external[field];
        if (Object.keys(external).length) saver.set(external);
      } finally { writing = undefined; }
    }));
    async function refresh() {
      const id = ++reading;
      const data = await chrome.storage.local.get({[key]:defaults});
      if (id === reading) draw(apply(normalize(data[key]), saver.values()), normalize(data[key]));
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[key]) return;
      storageRevision++;
      const {oldValue, newValue} = changes[key];
      if (writing && Object.keys(diff(writing.next, normalize(newValue))).length) {
        Object.assign(writing.external, diff(normalize(oldValue), normalize(newValue)));
      }
      refresh().catch(error => showError(error, section));
    });
    return {refresh, async change(patch) {
      await saver.set(patch);
      await refresh();
      return !saver.failed;
    }};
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
    $("autoplayDefault").value = settings.globalBehavior;
    $("currentAutoplayRule").value = settings.siteSettings[currentHost] || "default";
    $("currentAutoplayRule").disabled = !currentHost;
    if (currentHost) {
      const policy = SuperTools.autoplayPolicy(currentHost,persisted);
      $("currentAutoplayEffective").textContent = !persisted.enabled ? SuperI18n.text("Controle desativado.") : SuperI18n.t(policy.matched?"uiAutoplayMatched":"uiAutoplayGlobal",{action:SuperI18n.text(policy.block?"Bloqueando":"Permitindo"),domain:policy.matched});
    }
    const list = $("autoplayRules");
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const filter = $("autoplaySearch").value.trim().toLowerCase();
    const entries = Object.entries(settings.siteSettings).filter(([domain]) => domain.includes(filter)).sort(([a],[b]) => a.localeCompare(b));
    SuperDomainList.renderDomainList(list, entries.map(([domain, permission]) => ({
      domain, value: permission, choices: [
        {value: "allow", label: SuperI18n.text("Permitir")}, {value: "block", label: SuperI18n.text("Bloquear")},
      ],
    })), {
      removeLabel: domain => SuperI18n.t("uiRemoveRule", {domain}),
      choiceLabel: domain => SuperI18n.t("uiAutoplayLabel", {domain}),
      onChoice: handle((domain, value) => changeAutoplay(rulesPatch({[domain]:value})), "autoplay"),
      onRemove: handle(domain => changeAutoplay(rulesPatch({[domain]:null})), "autoplay"),
    });
    if (focused) {
      const label = focused.getAttribute("aria-label");
      [...list.querySelectorAll("[aria-label]")].find(node => node.getAttribute("aria-label") === label)?.focus({preventScroll:true});
    }
    $("autoplayEmpty").hidden=entries.length>0;
    $("autoplayEmpty").textContent=filter?SuperI18n.text("Nenhuma regra corresponde à busca."):SuperI18n.text("Nenhuma regra por site.");
  }
  function renderTabs(settings) {
    $("tabGuardEnabled").checked=settings.enabled;
    $("tabGuardScope").value=settings.scope;
    $("singleNewTab").checked=settings.singleNewTab;
    $("newTabLast").checked=settings.newTabLast;
    $("newTabLast").disabled=!settings.singleNewTab;
  }
  async function initAutoplay() {
    autoplayEditor = settingsEditor("autoplay", "autoplay", SuperTools.AUTOPLAY_DEFAULTS, SuperTools.autoplaySettings,
      applyAutoplay, renderAutoplay, (a,b) => differences(flatten(a),flatten(b)));
    SuperI18n.watch(()=>{ $("currentAutoplayHost").textContent=currentHost||SuperI18n.text("Abra um site HTTP/HTTPS para ajustar sua regra");autoplayEditor.refresh().catch(error => showError(error,"autoplay")); });
    try {
      const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
      if (tab?.url && /^https?:\/\//u.test(tab.url)) currentHost=new URL(tab.url).hostname;
    } catch {}
    $("currentAutoplayHost").textContent=currentHost || SuperI18n.text("Abra um site HTTP/HTTPS para ajustar sua regra");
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
    $("autoplaySearch").addEventListener("input",handle(autoplayEditor.refresh, "autoplay"));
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
        if(file.size>1024*1024) throw new Error(SuperI18n.text("O arquivo de regras deve ter até 1 MB."));
        const data=JSON.parse(await file.text());
        const raw=Array.isArray(data)?Object.fromEntries(data.map(domain=>[domain,"allow"])):data?.siteSettings;
        if(!raw || typeof raw!=="object" || Array.isArray(raw))throw new Error(SuperI18n.text("Arquivo de regras inválido."));
        const parsed=SuperTools.autoplaySettings({siteSettings:raw});
        const count=Object.keys(parsed.siteSettings).length;
        if(!count)throw new Error(SuperI18n.text("Nenhuma regra válida encontrada no arquivo."));
        await changeAutoplay(rulesPatch(parsed.siteSettings));
      } finally {$("autoplayImportFile").value="";}
    }, "autoplay"));
  }
  async function initTabs() {
    const editor = settingsEditor("tabs", "tabGuard", SuperTools.TAB_DEFAULTS, SuperTools.tabSettings,
      (settings, patch) => SuperTools.tabSettings({...settings, ...patch}), renderTabs, differences);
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
