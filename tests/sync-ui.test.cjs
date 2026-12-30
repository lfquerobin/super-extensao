const { test } = require("node:test");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");
const root = path.resolve(__dirname, "..");
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
async function boot(initial = {}) {
  const warnings = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => warnings.push(e.message));
  vc.on("error", (e) => warnings.push(String(e)));
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="syncPanel"><div id="syncApp"></div></div></body></html>',
    {
      url: "https://extension.test/popup.html",
      runScripts: "outside-only",
      pretendToBeVisual: true,
      virtualConsole: vc,
    }
  );
  const w = dom.window;
  const events = () => {
    const listeners = new Set();
    return {
      addListener(fn) {
        listeners.add(fn);
      },
      removeListener(fn) {
        listeners.delete(fn);
      },
      emit(...args) {
        listeners.forEach((fn) => fn(...args));
      },
    };
  };
  const changed = events(),
    messages = events();
  const local = { ...initial.local },
    sync = { ...initial.sync };
  const calls = [];
  const area = (state, name) => ({
    get(keys, cb) {
      let r;
      if (keys == null) r = { ...state };
      else if (typeof keys === "string") r = { [keys]: state[keys] };
      else if (Array.isArray(keys))
        r = Object.fromEntries(
          keys.filter((k) => k in state).map((k) => [k, state[k]])
        );
      else
        r = {
          ...keys,
          ...Object.fromEntries(
            Object.keys(keys)
              .filter((k) => k in state)
              .map((k) => [k, state[k]])
          ),
        };
      cb?.(r);
      return Promise.resolve(r);
    },
    set(data, cb) {
      initial.beforeSet?.(data);
      const changes = {};
      for (const [k, v] of Object.entries(data)) {
        changes[k] = { oldValue: state[k], newValue: v };
        state[k] = v;
      }
      changed.emit(changes, name);
      cb?.();
      return Promise.resolve();
    },
    remove(keys, cb) {
      for (const k of [].concat(keys)) delete state[k];
      cb?.();
      return Promise.resolve();
    },
  });
  w.chrome = {
    runtime: {
      id: "test",
      getURL: (p) => "https://extension.test/" + p,
      onMessage: messages,
      sendMessage(data, cb) {
        calls.push(data);
        const response = {
          channel: "super-sync",
          type: data.type + "Response",
          params: [!initial.locked],
        };
        cb?.(response);
        return Promise.resolve(response);
      },
    },
    storage: {
      local: area(local, "local"),
      sync: area(sync, "sync"),
      onChanged: changed,
    },
    identity: { getRedirectURL: () => "https://test.chromiumapp.org/", launchWebAuthFlow(request, callback) { callback(initial.oauthFlow?.(request)); } },
    bookmarks: {
      get(ids, cb) {
        cb(
          []
            .concat(ids)
            .map((id) => ({
              id,
              syncing: initial.browserSync,
              title: id === "0" ? "" : initial.folderTitle ?? "Favoritos",
              parentId: id === "0" ? undefined : "0",
              children: [],
            }))
        );
      },
      getTree(cb) {
        initial.onTree?.();
        cb([
          {
            id: "0",
            title: "",
            children: [
              { id: "1", title: "Favoritos", parentId: "0", children: [] },
            ],
          },
        ]);
      },
    },
    tabs: {query(_options, callback) {callback([]);}},
    i18n: { getUILanguage: () => "pt-BR" },
    permissions: {
      contains(_options, callback) { callback(initial.permissionsGranted !== false); },
      request(_p, cb) {
        cb(true);
      },
    },
  };
  w.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
  w.fetch = async () => ({ status: 207, ok: true, text: async () => "" });
  w.alert = (message) => warnings.push("alert: " + message);
  w.confirm = () => true;
  w.TextEncoder = TextEncoder;
  w.TextDecoder = TextDecoder;
  w.eval(fs.readFileSync(path.join(root, "preferences.js"), "utf8"));
  w.eval(fs.readFileSync(path.join(root, "sync/js/options.js"), "utf8"));

  await tick();
  const app = w.superSyncApp;
  const route = async (path) => {
    await app.$router.push(path);
    await tick();
  };
  const component = (name) => {
    function vnode(node) {
      if (!node) return;
      if (node.component) {
        if (node.component.type.name === name) return node.component.proxy;
        const child = vnode(node.component.subTree); if (child) return child;
      }
      if (Array.isArray(node.children)) for (const child of node.children) { const found = vnode(child); if (found) return found; }
    }
    return vnode(app.$.subTree);
  };
  return {
    w,
    local,
    sync,
    calls,
    warnings,
    app,
    route,
    component,
    close() {
      w.superSyncUnmount();
      w.close();
    },
  };
}
const profile = {
  type: "git",
  label: "Trabalho",
  url: "https://example.test/dav/",
  username: "test",
  password: "private-test",
  localRoot: "1",
  rootPath: "/Favoritos",
  bookmark_file: "bookmarks.xbel",
  bookmark_file_type: "xbel",
  enabled: true,
  failsafe: true,
  strategy: "default",
  syncInterval: 15,
  nestedSync: true,
};
test("shared sync headings, password controls and accessible descriptions work across views", async () => {
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:{...profile,branch:"main",syncIntervalEnabled:true}})}});
  try {
    const doc=ui.w.document;
    const article=doc.querySelector(".sync-profile");
    assert.equal(doc.getElementById(article.getAttribute("aria-labelledby")).textContent,profile.label);
    for (const path of ["/","/connections","/importexport","/options/saved"]) {
      await ui.route(path);
      assert.ok(doc.querySelector(".sync-section-title h2.ui-title")?.textContent.trim(),path);
    }
    const field=doc.querySelector("[data-git-secret]");
    const toggle=field.parentElement.querySelector("button.ui-button-icon");
    const label=toggle.getAttribute("aria-label");
    toggle.click();await tick();
    assert.equal(field.type,"text");
    assert.notEqual(toggle.getAttribute("aria-label"),label);
    toggle.click();await tick();
    assert.equal(field.type,"password");
    const auto=ui.component("OptionAutoSync").$el.querySelector("input");
    assert.ok(doc.getElementById(auto.getAttribute("aria-describedby"))?.textContent.trim());
    assert.equal(doc.querySelector("input.ui-range").getAttribute("aria-valuetext"),"15 min");
    assert.deepEqual(ui.warnings,[]);
  } finally { ui.close(); }
});
test('sync progress uses actual milestones including zero and keeps retry scoped to one profile', async () => {
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:profile})}});
  try {
    const card=ui.component("AccountCard"), doc=ui.w.document;
    assert.equal(card.status,"ready");
    for(const value of [0,0.6,1]) {
      card.data.syncing=value;
      await tick();
      const progress=doc.querySelector(".sync-profile progress");
      assert.equal(progress.value,value*100);
      assert.equal(progress.getAttribute("aria-label"),"Sincronizando");
      assert.doesNotMatch(doc.querySelector(".sync-profile").textContent,/Aplicando|Finalizando/);
      assert.equal(card.available,false);
    }
    card.data.syncing=true;await tick();
    assert.equal(doc.querySelector(".sync-profile progress").hasAttribute("value"),false);
    card.data.syncing=false;
    card.data.lastSync=Date.now();
    await tick();
    assert.equal(card.status,"ok");
    assert.equal(doc.querySelector(".sync-profile .sync-status, .sync-profile .ui-async-state"), null);
    assert.match(doc.querySelector(".sync-profile").textContent,/Última sincronização/);
    card.data.error="Failed to read file";await tick();
    const retry=doc.querySelector('.sync-profile [data-action="retry"]');
    assert.match(retry.textContent,/Tentar novamente/);
    retry.click();await tick();
    const calls=ui.calls.filter(item=>item.type==="syncAccount");
    assert.equal(calls.length,1);
    assert.deepEqual(Array.from(calls[0].params),["saved"]);
    assert.deepEqual(ui.warnings,[]);
  } finally {ui.close();}
});
test('refresh retry retains the open form and unsaved input but a lock unmounts the form', async () => {
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:profile})}});
  try {
    await ui.route("/options/saved");
    const form=ui.component("AccountOptions");
    const dispatch=ui.app.$store.dispatch.bind(ui.app.$store);
    ui.app.$store.dispatch=async(type,value)=>{
      if(type==="STORE_ACCOUNT" || type==="LOAD_ACCOUNTS") throw Error("SyncStorageFailed");
      return dispatch(type,value);
    };
    form.data.label="Retained input";await tick();
    assert.ok(form.saveError);
    await ui.app.loadAccounts();await tick();
    assert.match(ui.w.document.querySelector(".sync-error").textContent,/atualizar os perfis/);
    ui.app.$store.dispatch=dispatch;
    ui.w.document.querySelector(".sync-error button").click();await tick();
    assert.equal(ui.component("AccountOptions"),form);
    assert.equal(form.data.label,"Retained input");
    await form.autoSave.retry();await tick();
    assert.equal(JSON.parse(ui.local["superSync:accounts"]).saved.label,"Retained input");
    ui.local["superSync:accountsLocked"]=true;
    await ui.app.loadAccounts();await tick();
    assert.equal(ui.component("AccountOptions"),undefined);
    assert.ok(ui.w.document.querySelector(".sync-unlock"));
    assert.deepEqual(ui.warnings,[]);
  } finally {ui.close();}
});
test('sync retry never repeats a one-way replacement or prints a raw service error',async()=>{
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:profile})}});
  try {
    const card=ui.component("AccountCard"),doc=ui.w.document,actions=[];
    const retry=()=>doc.querySelector('.sync-profile [data-action="retry"]');
    ui.app.$store.dispatch=async action=>{
      actions.push(action);
      if(actions.length<3) throw Error("https://private:secret@example.test/failure");
    };
    card.confirmDirection="up";
    await card.runDirection();await tick();
    assert.equal(retry(),null);
    assert.doesNotMatch(doc.body.textContent,/private:secret/);
    await card.onTriggerSync();await tick();
    retry().click();await tick();
    assert.equal(retry(),null);
    assert.deepEqual(actions,["TRIGGER_SYNC_UP","TRIGGER_SYNC","TRIGGER_SYNC"]);
    assert.deepEqual(ui.warnings,[]);
  } finally {ui.close();}
});
test('profile autosave keeps the latest edit during a slow write and waits before leaving', async () => {
  const ui = await boot({local: {'superSync:accounts': JSON.stringify({saved: profile})}});
  try {
    await ui.route('/options/saved');
    const dispatch = ui.app.$store.dispatch.bind(ui.app.$store);
    let release, count = 0;
    ui.app.$store.dispatch = async (type, value) => {
      if (type === 'STORE_ACCOUNT' && ++count === 1) await new Promise(resolve => {release = resolve;});
      return dispatch(type, value);
    };
    const options = ui.component('AccountOptions');
    options.data.label = 'Primeira';await tick();
    assert.equal(options.saving, true);
    assert.equal(ui.w.document.querySelector("progress.sync-saving").getAttribute("aria-label"), "Gravando configurações");
    options.data.label = profile.label;await tick();
    const leaving = ui.app.$router.push('/');await tick();
    assert.equal(ui.app.$route.path, '/options/saved');
    release();await leaving;await tick();
    assert.equal(count, 2);
    assert.equal(JSON.parse(ui.local['superSync:accounts']).saved.label, profile.label);
    assert.equal(ui.app.$route.path, '/');assert.deepEqual(ui.warnings, []);
  } finally {ui.close();}
});

test('profile autosave reports failure, retains input and retries without a Save button', async () => {
  const ui = await boot({local: {'superSync:accounts': JSON.stringify({saved: profile})}});
  try {
    await ui.route('/options/saved');
    const dispatch = ui.app.$store.dispatch.bind(ui.app.$store);let fail = true;
    ui.app.$store.dispatch = async (type, value) => {
      if (type === 'STORE_ACCOUNT' && fail) throw Error('private storage failure');
      return dispatch(type, value);
    };
    const options = ui.component('AccountOptions');options.data.label = 'Mantido';await tick();
    assert.equal(options.saving, false);assert.match(options.error, /gravação/);
    assert.equal(ui.w.document.querySelectorAll('.sync-settings [role="alert"]').length, 1);
    assert.ok(ui.w.document.querySelector('.sync-settings [role="alert"] button'));
    assert.equal(JSON.parse(ui.local['superSync:accounts']).saved.label, profile.label);
    await ui.route('/');assert.equal(ui.app.$route.path, '/options/saved');
    assert.equal(options.data.label, 'Mantido');
    fail = false;ui.w.document.querySelector('.sync-settings [role="alert"] button').click();await tick();
    assert.equal(options.error, '');assert.equal(JSON.parse(ui.local['superSync:accounts']).saved.label, 'Mantido');
    await ui.route('/');assert.equal(ui.app.$route.path, '/');assert.deepEqual(ui.warnings, []);
  } finally {ui.close();}
});

test('invalid profile input is not persisted and correcting it resumes autosave', async () => {
  const ui = await boot({local: {'superSync:accounts': JSON.stringify({saved: profile})}});
  try {
    await ui.route('/options/saved');const options = ui.component('AccountOptions');
    const dispatch = ui.app.$store.dispatch.bind(ui.app.$store);let release, first = true;
    ui.app.$store.dispatch = async (type, data) => {
      if (type === 'STORE_ACCOUNT' && first) {first = false;await new Promise(resolve => {release = resolve;});}
      return dispatch(type, data);
    };
    options.data.label = 'Valid edit';await tick();
    options.data.url = 'invalid-url';await tick();
    release();await options.autoSave.flush();await tick();
    assert.equal(JSON.parse(ui.local['superSync:accounts']).saved.url, profile.url);
    assert.ok(options.error);assert.ok(ui.w.document.querySelector('input[aria-invalid="true"]'));
    assert.equal(ui.w.document.querySelector('.sync-settings [role="alert"] button'), null);
    options.data.url = 'https://updated.example/repo.git';await tick();
    assert.equal(JSON.parse(ui.local['superSync:accounts']).saved.url, 'https://updated.example/repo.git');
    assert.equal(options.error, '');assert.deepEqual(ui.warnings, []);
  } finally {ui.close();}
});
test("catalog switch and textarea retain native attributes and two-way values", async () => {
  const ui = require("./helpers/vue.cjs")();
  try {
    const vm = ui.mount({
      data: () => ({ enabled: true, draft: "Initial" }),
      template: '<UiToggle><UiSwitch v-model="enabled" /></UiToggle><UiControl as="textarea" v-model.lazy="draft" />',
    });
    const toggle = ui.w.document.querySelector(".ui-toggle input.ui-switch");
    assert.equal(toggle.type, "checkbox");
    assert.equal(toggle.getAttribute("role"), "switch");
    assert.equal(toggle.checked, true);
    toggle.click();
    assert.equal(vm.enabled, false);
    await vm.$nextTick();
    const textarea = ui.w.document.querySelector("textarea.ui-control");
    assert.equal(textarea.value, "Initial");
    textarea.value = "Changed";
    textarea.dispatchEvent(new ui.w.Event("input"));
    assert.equal(vm.draft, "Initial");
    textarea.dispatchEvent(new ui.w.Event("change"));
    assert.equal(vm.draft, "Changed");
    vm.enabled = true;
    await vm.$nextTick();
    assert.equal(toggle.checked, true);
  } finally { ui.close(); }
});

test("catalog controls preserve native select, password, IME, trim and warning semantics", async () => {
  const ui = await boot({local: {"superSync:accounts": JSON.stringify({saved: {...profile, failsafe: false}})}});
  const { document, Event } = ui.w;
  try {
    const warning = document.querySelector(".sync-profile .ui-notice-warning");
    assert.ok(warning);
    assert.equal(warning.hasAttribute("kind"), false);
    const language = document.querySelector(".sync-language select.ui-control");
    assert.equal(language.value, "pt-BR");
    language.value = "en";
    language.dispatchEvent(new Event("change", {bubbles: true}));
    await tick();
    assert.equal(ui.app.locale, "en");
    await ui.route("/connections");
    const secret = document.querySelector(".sync-connections input.ui-control[type=password]");
    assert.equal(secret.autocomplete, "new-password");
    secret.dispatchEvent(new Event("compositionstart"));
    secret.value = "  example  ";
    secret.dispatchEvent(new Event("input"));
    await tick();
    assert.equal(ui.component("Connections").oauth.googleClientSecret, "");
    secret.dispatchEvent(new Event("compositionend"));
    await tick();
    assert.equal(ui.local["superSync:oauthClients"].googleClientSecret, "example");
    assert.deepEqual(ui.warnings, []);
  } finally { ui.close(); }
});

test("sync interface navigates internally, switches language and isolates OAuth settings", async () => {
  const ui = await boot({
    local: { theme: "dark", excludedSites: ["example.com"] },
  });
  try {
    assert.match(ui.w.document.body.textContent, /Leve seus favoritos/);
    assert.equal(
      ui.w.document.querySelectorAll(".sync-navigation a").length,
      4
    );
    assert.equal(
      ui.w.document.querySelectorAll('a[target="_blank"]').length,
      0
    );
    await ui.route("/connections");
    const form = ui.component("Connections");
    form.oauth.googleClientId = "test-client";
    await tick();
    assert.equal(
      ui.local["superSync:oauthClients"].googleClientId,
      "test-client"
    );
    assert.equal(ui.local.theme, "dark");
    assert.deepEqual(ui.local.excludedSites, ["example.com"]);
    await ui.route("/");
    await ui.route("/connections");
    assert.equal(
      ui.component("Connections").oauth.googleClientId,
      "test-client"
    );
    await ui.w.SuperPreferences.locale.set("en");
    await tick();
    assert.match(
      ui.w.document.body.textContent,
      /Configure Google Drive access/
    );
    await ui.route("/new");
    assert.equal(ui.w.document.querySelectorAll(".sync-service").length, 2);
    const git = [...ui.w.document.querySelectorAll(".sync-service")].find(
      (el) => el.textContent.includes("Git")
    );
    git.click();
    await tick();
    assert.equal(ui.component("NewAccount").adapter, "git");
    assert.equal(git.getAttribute("aria-pressed"), "true");
    assert.deepEqual(ui.warnings, []);
  } finally {
    ui.close();
  }
});
test("existing profiles autosave edits, backup selects profiles and directional sync confirms", async () => {
  const ui = await boot({
    local: { "superSync:accounts": JSON.stringify({ saved: profile }) },
  });
  try {
    assert.equal(ui.w.document.querySelectorAll(".sync-profile").length, 1);
    assert.match(ui.w.document.body.textContent, /Trabalho/);
    const card = ui.component("AccountCard");
    card.confirmDirection = "up";
    await tick();
    assert.ok(!ui.calls.some((c) => c.type === "syncAccount"));
    await card.runDirection();
    await tick();
    assert.ok(
      ui.calls.some(
        (c) =>
          c.type === "syncAccount" &&
          c.params[0] === "saved" &&
          c.params[1] === "overwrite"
      )
    );
    await ui.route("/options/saved");
    const options = ui.component("AccountOptions");
    options.data.label = "Rascunho";
    await tick();
    assert.equal(ui.app.$store.state.accounts.saved.data.label, "Rascunho");
    await ui.route("/");
    assert.match(ui.w.document.body.textContent, /Rascunho/);
    await ui.route("/options/saved");
    const second = ui.component("AccountOptions");
    second.data.label = "Atualizado";
    await tick();
    assert.equal(
      JSON.parse(ui.local["superSync:accounts"]).saved.label,
      "Atualizado"
    );
    second.data.label = "Outro rascunho";
    await tick();
    assert.equal(ui.app.$store.state.accounts.saved.data.label, "Outro rascunho");
    await ui.route("/importexport");
    assert.equal(ui.component("ImportExport").selected.saved, true);
    assert.match(ui.w.document.body.textContent, /credenciais/);
    assert.deepEqual(ui.warnings, []);
  } finally {
    ui.close();
  }
});
test("wizard discards credentials on provider change and validates destinations before advancing", async t => {
  const ui = await boot();
  t.after(() => ui.close());
  await ui.route("/new");
  const wizard = ui.component("NewAccount");
  wizard.choose("git");
  await wizard.advance();
  await wizard.advance();
  await tick();
  assert.equal(wizard.currentStep, 2);
  wizard.server = "ftp://example.test/";
  await wizard.advance();
  assert.equal(wizard.currentStep, 2);
  wizard.server = "https://example.test/repo.git";
  wizard.password = "local-only";
  await wizard.advance();
  await tick();
  assert.equal(wizard.currentStep, 3);
  wizard.localRoot = "tabs";
  wizard.bookmark_file = "../unexpected.xbel";
  await wizard.advance();
  assert.equal(wizard.currentStep, 3);
  wizard.bookmark_file = "bookmarks.xbel";
  wizard.passphrase = "wizard-settings-password";
  await wizard.advance();
  await tick();
  assert.equal(wizard.currentStep, 4);
  assert.ok(ui.w.document.querySelector(".sync-wizard input[type=range]"));
  for (let step=0;step<4;step++) wizard.back();
  wizard.choose("google-drive");
  assert.equal(wizard.password, "");
  assert.equal(ui.local["superSync:accounts"], undefined);
  assert.deepEqual(ui.warnings, []);
});
test("Git wizard creates an engine-compatible profile", async () => {
  const ui = await boot();
  try {
    await ui.route("/new");
    const wizard = ui.component("NewAccount");
    Object.assign(wizard, {
      adapter: "git",
      label: "Pessoal",
      server: "https://example.test/dav/",
      username: "test",
      password: "test",
      passphrase: "wizard-settings-password",
      localRoot: "1",
      currentStep: 2,
    });
    wizard.currentStep = 4;
    await wizard.onCreate();
    await tick();
    assert.equal(wizard.currentStep, 5);
    const profiles = JSON.parse(ui.local["superSync:accounts"]);
    const data = Object.values(profiles)[0];
    assert.equal(data.type, "git");
    assert.equal(data.localRoot, "1");
    assert.equal(data.label, "Pessoal");
    await ui.route("/");
    assert.equal(ui.w.document.querySelectorAll(".sync-profile").length, 1);
    assert.deepEqual(ui.warnings, []);
  } finally {
    ui.close();
  }
});
test("locked engine keeps profile and credential views hidden", async () => {
  const ui = await boot({
    locked: true,
    local: { "superSync:accounts": JSON.stringify({ saved: profile }) },
  });
  try {
    await ui.route("/connections");
    assert.ok(ui.w.document.querySelector(".sync-unlock"));
    assert.equal(ui.w.document.querySelector(".sync-connections"), null);
    assert.equal(ui.w.document.querySelector(".sync-profile"), null);
    assert.deepEqual(ui.warnings, []);
  } finally {
    ui.close();
  }
});

test("folder selection saves immediately and closing without selecting does not change scope", async () => {
  let reads = 0;
  const ui = await boot({onTree: () => reads++, local:{"superSync:accounts":JSON.stringify({saved:profile})}});
  try {
    await ui.route("/options/saved");
    const folder = ui.component("OptionSyncFolder");
    const picker = folder.$el.querySelector("button[aria-haspopup=dialog]");
    assert.equal(picker.type, "button");
    assert.equal(picker.tabIndex, 0);
    assert.ok(picker.getAttribute("aria-label").includes("Favoritos"));
    assert.ok(folder.$el.querySelector("[role=radiogroup]").getAttribute("aria-label"));
    picker.focus();
    picker.querySelector(".mdi-folder").click();
    await tick();
    assert.equal(reads, 1);
    let dialog = ui.w.document.querySelector('dialog[open]');
    assert.equal(dialog.querySelectorAll('input[type=radio]').length,2);
    dialog.dispatchEvent(new ui.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await tick();
    assert.equal(folder.value,'1');assert.equal(JSON.parse(ui.local["superSync:accounts"]).saved.localRoot,'1');
    assert.equal(ui.w.document.activeElement, picker);
    picker.click();await tick();
    assert.equal(reads, 2);
    dialog = ui.w.document.querySelector('dialog[open]');
    const selection=dialog.querySelector('input[type=radio]');selection.checked=true;
    selection.dispatchEvent(new ui.w.Event('change',{bubbles:true}));await tick();
    assert.equal(folder.value,'0');assert.equal(JSON.parse(ui.local["superSync:accounts"]).saved.localRoot,'0');
    assert.equal(dialog.querySelectorAll('button').length,1);
    assert.deepEqual(ui.warnings,[]);
  } finally {ui.close();}
});

test("folder titles retain slashes, Unicode and percent signs in account options and backup", async () => {
  const folderTitle = "Café / 100%";
  const ui = await boot({ folderTitle, local: {
    "superSync:accounts": JSON.stringify({ saved: { ...profile, label: "", localRoot: "1" } }),
  } });
  try {
    await ui.route("/options/saved");
    await tick();
    assert.equal(ui.component("AccountOptions").folderName, folderTitle);
    await ui.route("/importexport");
    assert.ok(ui.w.document.querySelector(".sync-backup-folder").textContent.includes(folderTitle));
    const backup = ui.component("ImportExport");
    assert.equal(backup.getFolderName("/old/bad%title"), "bad%title");
    assert.equal(backup.getFolderName("/old/"), backup.t("LabelUntitledfolder"));
    assert.equal(backup.getFolderName(""), backup.t("LabelRootfolder"));
    assert.deepEqual(ui.warnings, []);
  } finally { ui.close(); }
});

test('switching from tabs to folders persists only a real selection and closing restores the saved mode', async () => {
  const ui = await boot({local: {'superSync:accounts': JSON.stringify({saved: {...profile, localRoot: 'tabs'}})}});
  try {
    await ui.route('/options/saved');const folder = ui.component('OptionSyncFolder');
    folder.mode = 'folder';await tick();assert.equal(folder.finder, true);
    assert.equal(JSON.parse(ui.local['superSync:accounts']).saved.localRoot, 'tabs');
    folder.finder = false;await tick();assert.equal(folder.mode, 'tabs');
    await folder.onTriggerFinder();await tick();folder.selectFolder('1');await tick();
    assert.equal(folder.mode, 'folder');
    assert.equal(JSON.parse(ui.local['superSync:accounts']).saved.localRoot, '1');
    assert.deepEqual(ui.warnings, []);
  } finally {ui.close();}
});

test("Google Drive options keep normal synchronization controls without the comparison panel", async () => {
  const google = { ...profile, type: "google-drive", password: "", refreshToken: "private-refresh" };
  const ui = await boot({ local: { "superSync:accounts": JSON.stringify({ saved: google }) } });
  try {
    await ui.route("/options/saved");
    assert.equal(ui.component("GoogleDriveComparison"), undefined);
    assert.equal(ui.w.document.querySelector(".sync-comparison"), null);
    assert.ok(!ui.w.document.body.textContent.includes("Comparar com Google Drive"));
    assert.ok(ui.component("OptionsGoogleDrive"));
    await ui.route("/");
    await ui.component("AccountCard").onTriggerSync();
    assert.ok(ui.calls.some(call => call.type === "syncAccount" && call.params[0] === "saved"));
  } finally { ui.close(); }
});


test("removed providers stay readable for backup but cannot be created, imported, edited or synced", async () => {
  const old = { ...profile, type: "webdav" };
  const ui = await boot({ local: { "superSync:accounts": JSON.stringify({ saved: old }), "superSync:oauthClients": { dropboxClientId: "preserve-old-key" } } });
  try {
    const card = ui.component("AccountCard");
    assert.equal(card.supported, false);
    assert.equal(card.status, "disabled");
    assert.match(ui.w.document.body.textContent, /serviço foi desativado/);
    assert.equal(ui.w.document.querySelector(".sync-advanced"), null);
    assert.equal(ui.w.document.querySelector(".sync-profile button[disabled]").disabled, true);
    await ui.route("/options/saved");
    assert.equal(ui.component("OptionsWebdav"), undefined);
    assert.equal(ui.w.document.querySelector(".sync-save-row"), null);
    assert.match(ui.w.document.body.textContent, /exportação ou remoção/);
    const before = ui.local["superSync:accounts"];
    await assert.rejects(() => ui.app.$store.dispatch("CREATE_ACCOUNT", old), /SyncProviderDisabled/);
    await assert.rejects(() => ui.app.$store.dispatch("IMPORT_ACCOUNTS", [profile, old]), /SyncProviderDisabled/);
    await assert.rejects(() => ui.app.$store.dispatch("STORE_ACCOUNT", { id: "saved", data: profile }), /SyncProviderDisabled/);
    assert.equal(ui.local["superSync:accounts"], before);
    await ui.route("/importexport");
    assert.equal(ui.component("ImportExport").selected.saved, true);
    await ui.route("/connections");
    assert.ok(!ui.w.document.body.textContent.includes("Dropbox"));
    await tick();
    assert.equal(ui.local["superSync:oauthClients"].dropboxClientId, "preserve-old-key");
    assert.equal(ui.local["superSync:accounts"], before);
    assert.deepEqual(ui.warnings, []);
  } finally { ui.close(); }
});


test("native fields autosave Git credentials, booleans and intervals without a Save button", async () => {
  const ui = await boot({ local: { "superSync:accounts": JSON.stringify({ saved: { ...profile, branch: "main", syncIntervalEnabled: true } }) } });
  try {
    await ui.route("/options/saved");
    const options = ui.component("AccountOptions");
    const secret = ui.w.document.querySelector('input[type="password"]');
    assert.equal(secret.value, profile.password);
    secret.value = "updated-private-test";secret.dispatchEvent(new ui.w.Event("input", { bubbles: true }));await tick();
    assert.equal(options.data.password, "updated-private-test");
    assert.equal(JSON.parse(ui.local["superSync:accounts"]).saved.password, "updated-private-test");
    const auto = ui.component("OptionAutoSync").$el.querySelector('input[type="checkbox"]');
    auto.click();await tick();assert.equal(options.data.enabled, false);
    const failsafe = ui.component("OptionFailsafe").$el.querySelector('input[value="false"]');
    failsafe.click();await tick();assert.equal(options.data.failsafe, false);
    const direction = ui.component("OptionSyncStrategy").$el.querySelector('input[value="slave"]');
    direction.click();await tick();assert.equal(options.data.strategy, "slave");
    const interval = ui.component("OptionSyncInterval").$el.querySelector('input[type="range"]');
    interval.value="1";interval.dispatchEvent(new ui.w.Event("input", { bubbles:true }));await tick();assert.equal(options.data.syncInterval,10);
    await tick();
    const saved=JSON.parse(ui.local["superSync:accounts"]).saved;
    assert.equal(saved.password,"updated-private-test");assert.equal(saved.enabled,false);assert.equal(saved.failsafe,false);assert.equal(saved.strategy,"slave");assert.equal(saved.syncInterval,10);
    assert.deepEqual(ui.warnings,[]);
  } finally { ui.close(); }
});

test("Git file password is optional and saves after editing without changing its access token", async () => {
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:profile})}});
  try {
    await ui.route("/options/saved");
    const editor=ui.component("OptionPassphrase");
    const input=editor.$el.querySelector("input");
    const saved=()=>JSON.parse(ui.local["superSync:accounts"]).saved;
    const edit=value=>{
      input.value=value;
      input.dispatchEvent(new ui.w.Event("input",{bubbles:true}));
    };
    assert.equal(input.type,"password");
    assert.equal(input.value,"");
    edit("too-short");
    input.dispatchEvent(new ui.w.Event("blur"));
    await tick();
    assert.equal(input.validity.valid,false);
    assert.equal(saved().filePassphrase,undefined);
    edit("valid-before-typing-ends");
    await tick();
    assert.equal(saved().filePassphrase,undefined);
    edit("final-file-passphrase");
    input.dispatchEvent(new ui.w.Event("blur"));
    await tick();
    assert.equal(saved().filePassphrase,"final-file-passphrase");
    assert.equal(saved().password,profile.password);
    assert.deepEqual(ui.warnings,[]);
  } finally {ui.close();}
});

test("Google Drive encryption changes and removal save automatically with a masked field", async () => {
  const original={...profile,type:"google-drive",password:"original-encryption",refreshToken:"private-refresh"};
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:original})}});
  try {
    await ui.route("/options/saved");const editor=ui.component("OptionPassphrase");
    const input=editor.$el.querySelector("input");assert.equal(input.type,"password");assert.equal(input.value,"original-encryption");
    input.value="new-encryption";input.dispatchEvent(new ui.w.Event("input",{bubbles:true}));await tick();
    assert.equal(JSON.parse(ui.local["superSync:accounts"]).saved.password,"new-encryption");
    input.value="";input.dispatchEvent(new ui.w.Event("input",{bubbles:true}));await tick();
    assert.equal(JSON.parse(ui.local["superSync:accounts"]).saved.password,"");
    assert.equal(JSON.parse(ui.local["superSync:accounts"]).saved.refreshToken,"private-refresh");
    assert.ok(!ui.w.document.querySelector('.sync-save-row button'));assert.deepEqual(ui.warnings,[]);
  } finally {ui.close();}
});


test("the migrated wizard keeps hash navigation and its backup shortcut", async () => {
 const ui=await boot();
 try {
  await ui.route("/new");
  const link=ui.w.document.querySelector('.form-buttons a[href="#/importexport"]');
  assert.ok(link);link.click();await tick();
  assert.equal(ui.app.$route.path,"/importexport");assert.ok(ui.component("ImportExport"));
  assert.deepEqual(ui.warnings,[]);
 } finally {ui.close();}
});


for (const type of ["git","google-drive"]) test(type+" protected backup uses shared password controls and retries a failed unlock", async t => {
  const google = {googleClientId:"synthetic-id",googleClientSecret:"synthetic-secret"};
  const key = "superSync:oauthClients";
  const ui = await boot({local: {[key]:google,"superSync:accounts": JSON.stringify({saved: {...profile,type}})}});
  t.after(() => ui.close());
  const {w} = ui;
  Object.defineProperty(w, "crypto", {value: require("node:crypto").webcrypto});
  let blob;
  w.URL.createObjectURL = value => { blob = value; return "blob:test"; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = () => {};
  await ui.route("/importexport");
  const backup = ui.component("ImportExport");
  const [out, into] = w.document.querySelectorAll(".sync-backup .ui-card-body");
  assert.equal(out.querySelector('[type="password"]'), null);
  out.querySelector(":scope > label input[type=checkbox]").click();
  await tick();
  async function submit(card, value) {
    const field = card.querySelector("label.ui-field input.ui-control[type=password]");
    assert.ok(field);
    assert.equal(field.maxLength, 256);
    assert.equal(field.autocomplete, "off");
    field.value = value;
    field.dispatchEvent(new w.Event("input"));
    field.dispatchEvent(new w.KeyboardEvent("keydown", {key:"Enter", cancelable:true}));
    await backup.$nextTick();
    assert.equal(field.disabled, true);
    for (let i = 0; backup.busy && i < 300; i++) await tick();
    assert.equal(backup.busy, false);
    await backup.$nextTick();
  }
  const password = "synthetic backup pass";
  await submit(out, password);
  assert.equal(backup.message, "");
  const text = await new Promise((resolve, reject) => {
    const reader = new w.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(blob);
  });
  assert.doesNotMatch(text,/synthetic-id|synthetic-secret/);
  delete ui.local[key];
  const picker = backup.$refs.filePicker;
  Object.defineProperty(picker, "files", {value:[{size:blob.size, text:async () => text}]});
  picker.dispatchEvent(new w.Event("change"));
  await tick();
  assert.equal(w.document.activeElement, into.querySelector("input[type=password]"));
  await submit(into, "incorrect backup pass");
  assert.equal(backup.message, "BackupLocked");
  assert.equal(into.querySelector("input[type=password]").value, "");
  assert.deepEqual(Object.keys(JSON.parse(ui.local["superSync:accounts"])), ["saved"]);
  assert.equal(ui.local[key],undefined);
  await submit(into, password);
  assert.deepEqual(ui.local[key] && {...ui.local[key]},type === "google-drive" ? google : undefined);
  assert.equal(backup.message, "");
  assert.equal(backup.created.length, 1);
  assert.equal(JSON.parse(ui.local["superSync:accounts"])[backup.created[0]].localRoot,"1");
  assert.equal(into.querySelector("[type=password]"), null);
  assert.deepEqual(ui.warnings, []);
});

test("the Vue 3 backup view exports compatible profiles and imports Git without modifying existing credentials", async () => {
 const google={...profile,type:"google-drive",password:"encryption-secret",refreshToken:"private-refresh"};
 const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:profile,google})}});
 try {
  let blob,download;
  ui.w.URL.createObjectURL=value=>{blob=value;return "blob:test-backup";};ui.w.URL.revokeObjectURL=()=>{};
  ui.w.HTMLAnchorElement.prototype.click=function(){download=this.download;};
  await ui.route("/importexport");const backup=ui.component("ImportExport");
  const backupCards = ui.w.document.querySelectorAll(".sync-backup .ui-card-body");
  assert.equal(backupCards.length, 2);
  assert.ok(backupCards[0].querySelector("h3.ui-title"));
  assert.ok(backupCards[1].querySelector("h3.ui-title"));
  assert.equal(backup.$refs.filePicker.hidden, true);
  let opened = false;
  backup.$refs.filePicker.click = () => { opened = true; };
  backupCards[1].querySelector("button").click();
  assert.equal(opened, true);
  backupCards[0].querySelector("button").click();
  await tick();
  const text=await new Promise((resolve,reject)=>{const reader=new ui.w.FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsText(blob);});
  assert.doesNotMatch(text,/private-test|private-refresh|encryption-secret/);
  const exported=JSON.parse(text);
  assert.equal(download,"super-extensao-sync.json");assert.equal(exported.length,2);
  assert.equal(exported.find(data=>data.type==="git").password,undefined);
  assert.equal(exported.find(data=>data.type==="google-drive").refreshToken,undefined);
  assert.equal(JSON.parse(ui.local["superSync:accounts"]).google.refreshToken,"private-refresh");
  ui.w.document.querySelectorAll(".sync-backup-profile input")[1].click();
  await backup.onTriggerExport();
  const selected=await new Promise(resolve=>{
    const reader=new ui.w.FileReader();
    reader.onload=()=>resolve(JSON.parse(reader.result));
    reader.readAsText(blob);
  });
  assert.deepEqual(selected.map(data=>data.type),["git"]);
  Object.defineProperty(backup.$refs.filePicker,"files",{configurable:true,value:[{size:blob.size,text:async()=>JSON.stringify(exported.filter(data=>data.type==="git"))}]});
  await backup.onFileSelect();await tick();
  const current=JSON.parse(ui.local["superSync:accounts"]);
  assert.equal(Object.keys(current).length,3);assert.equal(current.saved.password,profile.password);assert.equal(current.google.refreshToken,"private-refresh");
  const imported=Object.entries(current).find(([id])=>id!=="saved"&&id!=="google")[1];assert.equal(imported.type,"git");assert.equal(imported.password,"");assert.equal(imported.localRoot,null);
  const review=[...ui.w.document.querySelectorAll(".sync-backup button")].find(button=>button.textContent.includes("Configurar perfil"));
  review.click();
  await tick();
  const id=ui.app.$route.params.accountId;
  assert.ok(id && !["saved","google"].includes(id));
  const secret=ui.w.document.querySelector('input[type="password"]');
  secret.value="replacement-password";
  secret.dispatchEvent(new ui.w.Event("input",{bubbles:true}));
  await tick();
  assert.equal(JSON.parse(ui.local["superSync:accounts"])[id].password,"replacement-password");
  assert.equal(ui.warnings.length,0);
 } finally {ui.close();}
});


test("Google Drive settings delegate to the worker, handle denial and reload the saved credential", async () => {
 const original={...profile,type:"google-drive",password:"encryption-secret",refreshToken:"old-private-refresh"};
 const config={permissionsGranted:false,local:{"superSync:accounts":JSON.stringify({saved:original}),"superSync:oauthClients":{googleClientId:"test-client",googleClientSecret:"test-secret"}}};
 const ui=await boot(config);
 try {
  await ui.route("/options/saved");const drive=ui.component("OptionsGoogleDrive"),options=ui.component("AccountOptions");
  const {authorizeDrive}=require("../sync/engine/authorize.cjs");
  const {profileStore,normalize}=require("../sync/engine/profiles.cjs");
  const send=ui.w.chrome.runtime.sendMessage;
  ui.w.chrome.runtime.sendMessage=async message=>{
    if (message.type!=="reconnectDrive") return send(message);
    assert.deepEqual(Array.from(message.params),["saved"]);
    const credentials=await authorizeDrive(ui.w.chrome,ui.w.fetch || fetch).catch(()=>null);
    if (!credentials) return {error:"SyncGoogleLoginFailed"};
    await profileStore(ui.w.chrome.storage.local).reconnectDrive("saved",normalize(original),credentials,ui.local["superSync:oauthClients"],{});
    return {params:[]};
  };
  await drive.authenticate();await tick();assert.ok(drive.authError);assert.equal(drive.authenticating,false);assert.equal(options.data.refreshToken,"old-private-refresh");
  config.permissionsGranted=true;
  Object.defineProperty(ui.w.crypto,"subtle",{value:require("node:crypto").webcrypto.subtle});
  config.oauthFlow=request=>{const url=new URL(request.url);assert.equal(url.hostname,"accounts.google.com");assert.equal(url.searchParams.get("client_id"),"test-client");return "https://test.chromiumapp.org/?state="+url.searchParams.get("state")+"&code=synthetic-code";};
  const requests=[];ui.w.fetch=async url=>{requests.push(url);return {status:200,ok:true,json:async()=>url.includes("oauth2.googleapis.com")?{access_token:"synthetic-access",refresh_token:"new-private-refresh"}:{user:{displayName:"Synthetic Account"}}};};
  await drive.authenticate();await tick();
  assert.equal(drive.authError,"");assert.equal(drive.authenticating,false);assert.equal(requests.length,2);
  assert.equal(options.data.refreshToken,"new-private-refresh");assert.equal(options.data.username,"Synthetic Account");assert.equal(options.data.password,"encryption-secret");
  assert.equal(JSON.parse(ui.local["superSync:accounts"]).saved.refreshToken,"new-private-refresh");
  options.data.refreshToken="stale-window";
  options.data.label="Edited";
  await tick();const saved=JSON.parse(ui.local["superSync:accounts"]).saved;assert.equal(saved.refreshToken,"new-private-refresh");assert.equal(saved.password,"encryption-secret");assert.ok(!JSON.stringify(saved).includes("synthetic-access"));
  assert.deepEqual(ui.warnings,[]);
 } finally {ui.close();}
});

test("legacy file retries a failed second write without duplicating Git or restoring Drive tokens", async () => {
  let writes = 0;
  const ui = await boot({
    local:{"superSync:accounts":JSON.stringify({saved:profile})},
    beforeSet(data) {
      if ("superSync:accounts" in data && ++writes === 2) throw new Error("private-service-marker");
    }
  });
  try {
    await ui.route("/importexport");
    const backup = ui.component("ImportExport");
    const google = {...profile,type:"google-drive",password:"drive-secret",refreshToken:"refresh-marker"};
    const load = async list => {
      const file = new Blob([JSON.stringify(list)]);
      Object.defineProperty(backup.$refs.filePicker,"files",{configurable:true,value:[file]});
      await backup.onFileSelect();
      await tick();
    };
    await load([profile,{type:"dropbox"}]);
    assert.equal(writes,0);
    await load([profile,google]);
    const body = () => ui.w.document.body.textContent;
    assert.match(body(),/1\/2/);
    assert.doesNotMatch(body(),/private-service-marker|drive-secret|refresh-marker/);
    const previous = JSON.parse(ui.local["superSync:accounts"]);
    assert.equal(Object.keys(previous).length,2);
    await backup.runImport();
    await tick();
    const current = JSON.parse(ui.local["superSync:accounts"]);
    assert.equal(Object.keys(current).length,3);
    for (const id of Object.keys(previous)) assert.deepEqual(current[id],previous[id]);
    const drive = Object.values(current).find(data=>data.type==="google-drive");
    assert.equal(drive.refreshToken,null);
    assert.equal(drive.password,"drive-secret");
    assert.equal(drive.enabled,false);
    assert.doesNotMatch(body(),/Importação concluída/);
    assert.deepEqual(ui.warnings,[]);
  } finally { ui.close(); }
});

test("only the requested options tab can take a wizard draft, once and in memory", async t => {
  const ui = await boot();
  t.after(() => ui.close());
  const {document,chrome} = ui.w;
  document.body.dataset.activeTab = "sync";
  const link = document.createElement("a");
  link.id = "openOptions";
  document.body.append(link);
  let launch;
  chrome.tabs.create = async options => { launch = options; return {id:42}; };
  await ui.route("/new");
  const wizard = ui.component("NewAccount");
  Object.assign(wizard,{currentStep:3,refreshToken:"private-refresh",passphrase:"private-pass",visible:true});
  link.click();
  await tick();
  assert.equal(launch.active,false);
  const url = new URL(launch.url);
  const id = url.searchParams.get("handoff");
  assert.ok(id);
  assert.equal(url.hash,"#/new");
  assert.doesNotMatch(JSON.stringify([launch,ui.local,ui.sync]),/private-/);
  const replies = [];
  const take = async (tabId,frameId,source,token=id) => {
    chrome.runtime.onMessage.emit({action:"sync:takeDraft",id:token},
      {id:chrome.runtime.id,frameId,url:chrome.runtime.getURL(source),tab:{id:tabId}},
      draft => { if (draft) replies.push(draft); });
    await tick();
  };
  await take(41,0,"options.html");
  await take(42,1,"options.html");
  await take(42,0,"popup.html");
  await take(42,0,"options.html","wrong");
  assert.equal(replies.length,0);
  await take(42,0,"options.html#/new");
  await take(42,0,"options.html#/new");
  assert.equal(replies.length,1);
  assert.equal(replies[0].currentStep,3);
  assert.equal(replies[0].refreshToken,"private-refresh");
  assert.equal(replies[0].passphrase,"private-pass");
  assert.ok(!("visible" in replies[0]));
  assert.deepEqual(ui.warnings,[]);
});

for (const adapter of ["git","google-drive"]) {
  test("settings wizard requires encryption and includes all settings on "+adapter, async t=>{
    const ui=await boot();
    t.after(()=>ui.close());
    await ui.route("/new");
    const wizard=ui.component("NewAccount"),doc=ui.w.document;
    Object.assign(wizard,{adapter,server:"https://example.test/repo.git",password:"local-token",refreshToken:"local-refresh",currentStep:3});
    await tick();
    doc.querySelector('input[type=radio][value=settings]').click();
    await tick();
    assert.equal(wizard.bookmark_file,"settings.json");
    assert.equal(wizard.ready,false);
    assert.equal(doc.querySelector(".sync-category-grid"),null);
    wizard.passphrase="encryption-test-phrase";
    wizard.bookmark_file="../unsafe.json";
    assert.equal(wizard.ready,false);
    wizard.bookmark_file="settings.json";
    await wizard.advance();
    await wizard.onCreate();
    await tick();
    assert.equal(wizard.currentStep,5);
    const [[id,data]]=Object.entries(JSON.parse(ui.local["superSync:accounts"]));
    assert.equal(data.localRoot,"settings");
    assert.equal(data.settingsConsent,false);
    assert.ok(data.settingsCategories.includes("credentials"));
    assert.ok(data.settingsCategories.includes("images"));
    assert.ok(data.settingsCategories.includes("vpn"));
    assert.equal(data.password,adapter==="git"?"local-token":"encryption-test-phrase");
    if(adapter==="git") assert.equal(data.passphrase,"encryption-test-phrase");
    await ui.route("/");
    assert.match(doc.querySelector(".sync-folder").textContent,/Configurações da extensão/);
    await ui.route("/options/"+id);
    const stored=()=>JSON.parse(ui.local["superSync:accounts"])[id];
    const options=ui.component("AccountOptions");
    const edit=ui.component("SettingsConsent");
    edit.authorize();
    doc.querySelector('[data-confirm=cancel]').click();
    await tick();
    assert.equal(stored().settingsConsent,false);
    edit.authorize();
    doc.querySelector('[data-confirm=accept]').click();
    await tick();
    assert.equal(stored().settingsConsent,true);
    options.data.bookmark_file="another.xbel";
    await tick();
    assert.equal(stored().bookmark_file,"settings.json");
    options.data.bookmark_file="another.json";
    await tick();
    assert.equal(stored().bookmark_file,"another.json");
    assert.equal(stored().settingsConsent,false);
    assert.deepEqual(ui.warnings,[]);
  });
}

test("settings history restores only a confirmed entry and sends its ID",async t=>{
  const data={...profile,localRoot:"settings",bookmark_file:"settings.json",passphrase:"test-passphrase"};
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:data})}});
  t.after(()=>ui.close());
  await ui.route("/options/saved");
  const history=ui.component("SettingsHistory"),entry={id:"snapshot",at:Date.now()};
  const requests=[];
  ui.w.chrome.runtime.sendMessage=async message=>{
    requests.push(message);
    return {params:[message.type==="settingsHistory"?[entry]:true]};
  };
  await history.load();
  assert.deepEqual(Array.from(requests[0].params),["saved"]);
  for (const decision of ["cancel","accept"]) {
    const request=history.restore(entry);
    ui.w.document.querySelector('[data-confirm='+decision+']').click();
    await request;
    assert.equal(requests.length,decision==="accept"?2:1);
  }
  assert.equal(requests[1].type,"restoreSettings");
  assert.deepEqual(Array.from(requests[1].params),["saved","snapshot"]);
  assert.equal(history.error,"");
  assert.equal(history.busy,false);
  assert.deepEqual(ui.warnings,[]);
});

test("existing Git profile includes settings as soon as its encryption password is configured",async t=>{
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved:profile})}});
  t.after(()=>ui.close());
  await ui.route("/options/saved");
  const stored=()=>JSON.parse(ui.local["superSync:accounts"]).saved;
  const options=ui.component("AccountOptions");
  assert.doesNotMatch(ui.w.document.body.textContent,/Sincronizar configurações neste arquivo/);
  assert.match(ui.w.document.body.textContent,/inclui as configurações e as chaves cadastradas/);
  options.data.passphrase="separate-test-phrase";
  await tick();
  assert.equal(stored().passphrase,"separate-test-phrase");
  assert.equal(ui.app.$store.state.accounts.saved.data.includeSettings,true);
  assert.equal(stored().password,profile.password);
  assert.equal(stored().bookmark_file,profile.bookmark_file);
  assert.equal(stored().localRoot,profile.localRoot);
  assert.ok(ui.app.$store.state.accounts.saved.data.settingsCategories.includes("images"));
  assert.ok(ui.app.$store.state.accounts.saved.data.settingsCategories.includes("credentials"));
  assert.deepEqual(ui.warnings,[]);
});

test("Drive login works from the profile card for stored errors in either language and new error codes",async()=>{
  const saved={...profile,type:"google-drive",refreshToken:"test-only",
    error:"Confira a configuração do Google em Conexões e a autorização deste perfil. (autenticação) (HTTP 400)"};
  const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved,other:profile})}});
  try {
    const card=ui.component("AccountCard"), doc=ui.w.document;
    const action=()=>doc.querySelector(".sync-profile [data-action=retry]");
    assert.equal(action().textContent,"Entrar novamente");
    assert.match(doc.querySelector(".sync-profile").textContent,/autenticação.*HTTP 400/);
    assert.match(doc.querySelector(".sync-profile details").textContent,/Tentar novamente/);
    let finish;
    ui.w.chrome.runtime.sendMessage=message=>{
      assert.equal(message.type,"reconnectDrive");
      assert.deepEqual(Array.from(message.params),["saved"]);
      assert.equal(finish,undefined);
      return new Promise(resolve=>{finish=resolve;});
    };
    action().click();action().click();await tick();
    assert.equal(action().disabled,true);
    finish({error:"SyncGoogleLoginFailed"});await tick();
    assert.equal(action().disabled,false);
    assert.match(doc.body.textContent,/Não foi possível concluir o login/);
    assert.equal(card.data.refreshToken,"test-only");
    ui.w.chrome.runtime.sendMessage=async()=>({error:"SyncGoogleLoginFailed",
      driveAuth:{stage:"exchange",reason:"invalid_client",status:401,message:"private"}});
    action().click();await tick();
    assert.match(doc.body.textContent,/Troca do código por token.*invalid_client.*HTTP 401/);
    assert.doesNotMatch(doc.body.textContent,/private/);
    card.actionError="";
    card.data.error="Check the Google configuration in Connections and this profile’s authorization. (HTTP 401)";
    await tick();assert.equal(action().textContent,"Entrar novamente");
    card.data.error="Other (HTTP 400)";await tick();
    assert.equal(action().textContent,"Tentar novamente");
    card.data.errorCode="SyncGoogleAuthorizationRequired";await tick();
    assert.equal(action().textContent,"Entrar novamente");
    card.data.type="git";await tick();assert.equal(action().textContent,"Tentar novamente");
    card.data.type="google-drive";card.data.refreshToken=null;await tick();
    assert.equal(action().textContent,"Autorizar");
    assert.deepEqual(ui.warnings,[]);
  } finally {ui.close();}
});

test("starting Drive login in a popup transfers the draft once before OAuth and resumes in the new tab",async t=>{
  const popup=await boot();
  t.after(()=>popup.close());
  await popup.route("/new");
  const wizard=popup.component("NewAccount");
  Object.assign(wizard,{label:"Work",currentStep:2});
  let launch,draft;
  popup.w.chrome.tabs.create=async options=>{launch=options;return {id:42};};
  const start=wizard.advance();await tick();
  assert.equal(launch.active,false);
  const id=new URL(launch.url).searchParams.get("handoff");
  popup.w.chrome.runtime.onMessage.emit({action:"sync:takeDraft",id},
    {id:"test",frameId:0,url:launch.url,tab:{id:42}},value=>{draft=value;});
  await start;
  assert.equal(draft.authorize,true);
  assert.equal(wizard.currentStep,2);
  assert.equal(popup.local["superSync:accounts"],undefined);
  let active=false;
  const tab=await boot({local:{"superSync:oauthClients":{googleClientId:"test-client"}},
    oauthFlow:({url})=>{
      assert.equal(active,true);
      return "https://test.chromiumapp.org/?code=code&state="+new URL(url).searchParams.get("state");
    }});
  t.after(()=>tab.close());
  const {w}=tab;
  w.document.getElementById("syncApp").dataset.handoff=id;
  w.chrome.tabs.getCurrent=async()=>({id:42});
  w.chrome.tabs.update=async(target,options)=>{active=target===42 && options.active;};
  const send=w.chrome.runtime.sendMessage;
  w.chrome.runtime.sendMessage=async msg=>msg.action==="sync:takeDraft" && msg.id===id?draft:send(msg);
  Object.defineProperty(w.crypto,"subtle",{value:require("node:crypto").webcrypto.subtle});
  w.fetch=async url=>Response.json(url.includes("oauth2.googleapis.com")?
    {access_token:"access",refresh_token:"temporary"}:{user:{displayName:"Name"}});
  await tab.route("/new");
  const resumed=tab.component("NewAccount");
  for(let i=0;i<20 && resumed.busy;i++) await tick();
  assert.equal(resumed.currentStep,3);
  assert.equal(resumed.refreshToken,"temporary");
  assert.equal(resumed.label,"Work");
  assert.equal(tab.local["superSync:accounts"],undefined);
  assert.deepEqual(tab.warnings,[]);
});

for(const [code,button,notifyOnly] of [
  ["SyncGitAuthorizationRequired","Atualizar credencial",false],
  ["SyncGitAccessDenied","Revisar acesso",true],
  ["SyncGitNotFound","Revisar acesso",false],
]){
  test("Git recovery targets the right field and retries only after persistence: "+code,async t=>{
    const saved={...profile,errorCode:code,error:"Access failed",notifyOnly};
    const ui=await boot({local:{"superSync:accounts":JSON.stringify({saved,other:profile})}});
    t.after(()=>ui.close());
    const doc=ui.w.document;
    const action=doc.querySelector(".sync-profile [data-action=retry]");
    assert.equal(action.textContent,button);
    action.click();await tick();
    assert.equal(ui.app.$route.path,"/options/saved");
    const field=doc.querySelector("[data-git-secret]");
    assert.equal(field.type,"password");
    assert.equal(doc.activeElement,code==="SyncGitNotFound"?doc.querySelector("[data-git-url]"):field);
    const retry=Array.from(doc.querySelectorAll("button")).find(b=>b.textContent==="Tentar novamente");
    assert.ok(retry);
    let release;
    const dispatch=ui.app.$store.dispatch.bind(ui.app.$store);
    ui.app.$store.dispatch=async(type,value)=>{
      if(type==="STORE_ACCOUNT") await new Promise(resolve=>{release=resolve;});
      return dispatch(type,value);
    };
    field.value="new-token";
    field.dispatchEvent(new ui.w.Event("input",{bubbles:true}));await tick();
    assert.equal(retry.disabled,true);
    release();await tick();
    assert.equal(retry.disabled,false);
    const profiles=JSON.parse(ui.local["superSync:accounts"]);
    assert.equal(profiles.saved.password,"new-token");
    assert.equal(profiles.other.password,profile.password);
    retry.click();retry.click();await tick();
    assert.equal(ui.app.$route.path,"/");
    const calls=ui.calls.filter(msg=>["syncAccount","checkAccount"].includes(msg.type));
    assert.equal(calls.length,1);
    assert.equal(calls[0].type,notifyOnly?"checkAccount":"syncAccount");
    assert.deepEqual(Array.from(calls[0].params),["saved"]);
    assert.deepEqual(ui.warnings,[]);
  });
}

for (const type of ["git","google-drive"]) {
  test(type+": native sync warning follows the selected bookmark folder only",async()=>{
    const saved={...profile,type,password:"",refreshToken:"private-refresh",branch:"main"};
    const ui=await boot({browserSync:true,local:{"superSync:accounts":JSON.stringify({saved})}});
    try {
      await ui.route("/options/saved");
      const folder=ui.component("OptionSyncFolder");
      assert.match(folder.$el.textContent,/navegador já sincroniza/);
      folder.mode="tabs";
      await tick();
      assert.doesNotMatch(folder.$el.textContent,/navegador já sincroniza/);
      assert.deepEqual(ui.warnings,[]);
    } finally {ui.close();}
  });
}

test("encrypted import prompts before writes for absent and duplicate paths, supports cancel and manual choice", async t=>{
  const ui=await boot();
  t.after(()=>ui.close());
  const {w}=ui;
  Object.defineProperty(w,"crypto",{value:require("node:crypto").webcrypto});
  await ui.route("/importexport");
  const backup=ui.component("ImportExport");
  const google={googleClientId:"id",googleClientSecret:"secret"};
  const password="test backup password";
  const bytes=await require("../sync/source/backups.cjs").serialize(
    [{...profile,type:"google-drive"},profile],password,google,
    [{id:"0",title:"",children:[{id:"1",title:"Old"}]}]);
  const file={size:bytes.length,text:async()=>Buffer.from(bytes).toString()};
  Object.defineProperty(backup.$refs.filePicker,"files",{value:[file]});
  async function start(){
    await backup.onFileSelect();
    backup.importPassword=password;
    return backup.runImport();
  }
  async function dialog(){
    for(let i=0;i<300 && !w.document.querySelector("dialog[open]");i++) await tick();
    return w.document.querySelector("dialog[open]");
  }
  let pending=start();
  const first=await dialog();
  assert.match(first.textContent,/Old/);
  first.querySelector("button").click();
  await pending;
  assert.equal(ui.local["superSync:oauthClients"],undefined);
  assert.equal(ui.local["superSync:accounts"],undefined);
  w.chrome.bookmarks.getTree=cb=>cb([{id:"0",title:"",children:[{id:"4",title:"Old"},{id:"5",title:"Old"}]}]);
  pending=start();
  for(const index of [2,1]){
    const modal=await dialog();
    assert.match(modal.textContent,/Mais de uma pasta|Multiple folders/);
    assert.equal(modal.querySelectorAll("button")[1].disabled,true);
    modal.querySelectorAll("input")[index].click();
    await tick();
    modal.querySelectorAll("button")[1].click();
    await tick();
  }
  await pending;
  const accounts=JSON.parse(ui.local["superSync:accounts"]);
  assert.deepEqual([...backup.created].map(id=>accounts[id].localRoot),["5","4"]);
  assert.equal(backup.message,"");
  assert.deepEqual(ui.warnings,[]);
});
