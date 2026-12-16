const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const root = path.resolve(__dirname, '..');
const loadTs = require('./helpers/load-ts.cjs');
const cache = new Map(), core = name => loadTs(path.join(root, 'newtab/engine', name + '.ts'), { crypto: require('node:crypto').webcrypto }, {}, cache);
const { createCatalog, pluginDefinitions } = core('catalog'), DB = core('database'), { defaults } = core('model'), { editorActions } = core('editor');
function bindings(value = {}) { return new Map(Array.from(pluginDefinitions, entry => [entry.key, value])); }
// Synthetic v3 layouts. These test the storage/editor contract independently
// from remote services and the UI mounted by each individual plugin.
const legacy = {
  'background/colour': { colour: '#112233' },
  'background/gradient': { angle: 70, from: '#112233', to: '#ffffff', type: 'linear-gradient' },
  'background/image': {}, 'background/giphy': { tag: 'sky', expand: true },
  'background/unsplash': { paused: true },
  'widget/bookmark-map': {}, 'widget/css': { input: '.Time {color: red}' },
  'widget/github': { username: 'test' }, 'widget/greeting': { name: 'Pessoa' },
  'widget/ipInfo': { refreshInterval: 30 }, 'widget/links': { links: [] },
  'widget/literature-clock': {}, 'widget/message': { messages: ['One', 'Two'] },
  'widget/nba': {}, 'widget/notes': { notes: [{ contents: 'First' }, { contents: 'Second' }] },
  'widget/quote': {}, 'widget/search': {}, 'widget/time': { timeZone: 'America/Sao_Paulo' },
  'widget/todo': {}, 'widget/weather': {}, 'widget/workHours': { days: [2], startTime: '21:30', endTime: '05:30' },
};
for (const { key } of pluginDefinitions.filter(item => !item.webOnly)) {
  test('v3 editor round trip and removal for ' + key, () => {
    assert.ok(Object.hasOwn(legacy, key));
    const widget = key.startsWith('widget/');
    const slot = widget ? 'widget/old' : 'background';
    const layout = { ...defaults('en'), version: 3, 'data/old': legacy[key],
      [slot]: { id: 'old', key, order: 2, display: widget ? { position: 'topLeft' } : { blur: 0, luminosity: 0 } } };
    const open = input => {
      const db = DB.init(defaults('en')), cache = DB.init();
      const actions = editorActions(db, cache, createCatalog(bindings(), x => x));
      actions.importStore(input);
      return { db, cache, actions };
    };
    const first = open(layout);
    if (widget) first.actions.setWidgetDisplay('old', { position: 'bottomRight' });
    else first.actions.setBackgroundDisplay('old', { blur: 7 });
    const { db, cache, actions } = open(JSON.parse(first.actions.exportStore()));
    const saved = DB.get(db, slot);
    assert.equal(saved.key, key);
    assert.equal(widget ? saved.display.position : saved.display.blur, widget ? 'bottomRight' : 7);
    assert.deepEqual(JSON.parse(JSON.stringify(DB.get(db, 'data/old'))), legacy[key]);
    DB.put(cache, 'old', new Blob(['synthetic']));
    DB.put(cache, 'other', 'keep');
    if (widget) actions.removeWidget('old');
    else actions.setBackground('background/colour');
    assert.equal(DB.get(db, 'data/old'), undefined);
    assert.equal(DB.get(cache, 'old'), undefined);
    assert.equal(DB.get(cache, 'other'), 'keep');
  });
}
test('own catalog retains legacy identities, enforces target availability and sorts labels after language changes', () => {
  let translated = false;
  const catalog = createCatalog(bindings({ implementation: true }), text => translated ? ({ Notes: 'AAA', Time: 'ZZZ' }[text] || text) : text);
  assert.equal(catalog.list('widget').length, 16); assert.equal(catalog.list('background').length, 5);
  assert.equal(catalog.find('widget/js'), undefined); assert.throws(() => catalog.get('widget/js'));
  assert.equal(catalog.get('widget/notes').name, 'Notes');
  translated = true; assert.equal(catalog.get('widget/notes').name, 'AAA');
  assert.equal(catalog.list('widget')[0].key, 'widget/notes');
  assert.equal(catalog.list('widget').at(-1).key, 'widget/time');
  assert.equal(catalog.get('background/image').supportsBackdrop, true);
  assert.equal(catalog.get('widget/notes').implementation, true);
  assert.equal(catalog.get('widget/bookmark-map').name, 'Bookmark map');
  assert.equal(createCatalog(bindings(), x => x, 'web').list('widget').length, 17);
  assert.throws(() => createCatalog(new Map(), x => x), /Missing plugin binding/);
  assert.throws(() => catalog.get('missing'), /Unable to find config/);
});
test('editor validates new selections and rejects stale background edits without damaging imported unknown plugins', () => {
  const db = DB.init(defaults('en')), cacheDb = DB.init(), catalog = createCatalog(bindings(), x => x), actions = editorActions(db, cacheDb, catalog);
  for (const key of ['background/colour', 'widget/js', 'widget/unknown']) assert.throws(() => actions.addWidget(key));
  assert.throws(() => actions.setBackground('widget/time'));
  const old = DB.get(db, 'background'); actions.setBackground('background/image');
  actions.setBackgroundDisplay(old.id, { blur: 50 }); assert.equal(DB.get(db, 'background').display.blur, 0);
  const current = DB.get(db, 'background'); actions.setBackgroundDisplay(current.id, { blur: 12 }); actions.setBackgroundDisplay(current.id, { luminosity: 0.4 });
  assert.equal(DB.get(db, 'background').display.blur, 12);
  actions.importStore({ ...JSON.parse(actions.exportStore()), 'widget/unknown': { id: 'unknown', key: 'widget/unknown', order: 9, display: { position: 'topLeft' } }, 'data/unknown': { keep: true } });
  assert.equal(DB.get(db, 'data/unknown').keep, true);
  actions.removeWidget('unknown'); assert.equal(DB.get(db, 'data/unknown'), undefined);
});

const React = require('../newtab/node_modules/react');
const { act, Simulate } = require('../newtab/node_modules/react-dom/test-utils');
const { createRoot } = require('../newtab/node_modules/react-dom/client');
function fixture() {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://extension.test' }), w = dom.window;
  const previous = { window: global.window, document: global.document, flag: global.IS_REACT_ACT_ENVIRONMENT };
  global.window = w; global.document = w.document; global.IS_REACT_ACT_ENVIRONMENT = true;
  const modules = new Map();
  function load(file) {
    if (!path.extname(file)) file += fs.existsSync(file + '.ts') ? '.ts' : fs.existsSync(file + '.tsx') ? '.tsx' : '.js';
    if (file.endsWith('.json') || file.endsWith('.js')) return require(file);
    if (modules.has(file)) return modules.get(file);
    const exports = {}; modules.set(file, exports);
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText, {
      exports, console, window: w, document: w.document, localStorage: w.localStorage, Element: w.Element,
      Blob, URL: w.URL, crypto: require('node:crypto').webcrypto,
      require(name) {
        if (name === 'react') return React;
        if (name === 'react-error-boundary') return require('../newtab/node_modules/react-error-boundary');
        if (/\.(css|sass)$/.test(name)) return {};
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name));
        throw Error(name);
      }
    }, { filename: file });
    return exports;
  }
  const dbApi = load(path.join(root, 'newtab/engine/database.ts')), db = dbApi.init(defaults('en')), cacheDb = dbApi.init();
  const Editor = load(path.join(root, 'newtab/editor/Editor.tsx')).default;
  let pending = 0, closed = 0; const captured = [];
  function Panel(api) { captured.push(api); React.useEffect(() => { api.loader.push(); return () => api.loader.pop(); }, [api.loader]); return React.createElement('div', { className: 'provider-settings' }, 'provider settings'); }
  const catalog = load(path.join(root, 'newtab/engine/catalog.ts')).createCatalog(bindings({ dashboardComponent: () => null, settingsComponent: Panel }), text => dbApi.get(db, 'locale') === 'pt-BR' ? ({ Notes: 'Anotações', Background: 'Fundo', Settings: 'Configurações', 'Choose a widget': 'Adicionar widget' }[text] || text) : text);
  const props = { db, cache: cacheDb, catalog,
    t: text => dbApi.get(db, 'locale') === 'pt-BR' ? ({ Background: 'Fundo', Settings: 'Configurações', 'Choose a widget': 'Adicionar widget' }[text] || text) : text,
    ui: load(path.join(root, 'newtab/src/ui/index.tsx')),
    toggleSettings: () => closed++, pushLoader: () => pending++, popLoader: () => pending--,
    confirm: async () => false, Logo: () => React.createElement('h1', null, 'Super Extensão'),
    TimeZoneInput: ({ timeZone, onChange }) => React.createElement('input', { className: 'time-zone', value: timeZone || '', onChange: e => onChange(e.target.value || null) }),
    Failure: () => React.createElement('span', null, 'failed'), Icon: ({ name }) => React.createElement('span', null, name),
    IconButton: ({ primary, children, ...props }) => React.createElement('button', props, children) };
  const renderer = createRoot(w.document.getElementById('root'));
  return { dom, props, db, DB: dbApi, cacheDb, captured, load, pending: () => pending, closed: () => closed,
    async mount() { await act(async () => renderer.render(React.createElement(React.StrictMode, null, React.createElement(Editor, props)))); },
    async unmount() { await act(async () => renderer.unmount()); },
    async dispose() { await act(async () => renderer.unmount()); dom.window.close(); global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.flag; },
  };
}
function button(text, within = document) { const el = Array.from(within.querySelectorAll('button')).find(x => x.textContent === text || x.title === text); assert.ok(el, 'button: ' + text); return el; }
function widgetCards() { return Array.from(document.querySelectorAll('fieldset.ui-editor')); }
function selectWidget() { return Array.from(document.querySelectorAll('select')).find(x => x.querySelector('option[value="widget/notes"]')); }
test('modal editor contains focus, blocks dashboard shortcuts, closes with Escape and returns focus', async () => {
  const f = fixture(), w = f.dom.window;
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const events = [];
  const { useKeyPress } = f.load(path.join(root, 'newtab/src/hooks/useKeyPress.ts'));
  const shortcuts = createRoot(document.createElement('div'));
  function DashboardKeys() {
    useKeyPress(event => events.push(event.key), ['1', 't', 'f', 'w', 's']);
    return null;
  }
  const press = (key, options = {}) => document.activeElement.dispatchEvent(
    new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
  try {
    await act(async () => shortcuts.render(React.createElement(DashboardKeys)));
    press('1');
    await f.mount();
    const dialog = document.querySelector('dialog.Settings[open][aria-modal="true"]');
    assert.equal(dialog.getAttribute('aria-label'), 'Settings');
    const close = dialog.querySelector('button[aria-label="Close"]');
    assert.equal(document.activeElement, close);
    press('Tab', { shiftKey: true });
    assert.equal(document.activeElement, button('Reset'));
    press('Tab');
    assert.equal(document.activeElement, close);
    for (const key of ['1', 't', 'f', 'w', 's']) press(key);
    assert.deepEqual(events, ['1']);
    press('Escape', { isComposing: true });
    press('Escape', { ctrlKey: true });
    assert.equal(f.closed(), 0);
    press('Escape');
    assert.equal(f.closed(), 1);
    await f.unmount();
    assert.equal(document.activeElement, opener);
    press('t');
    assert.deepEqual(events, ['1', 't']);
  } finally {
    await act(async () => shortcuts.unmount());
    await f.dispose();
  }
});

test('editor releases focus immediately and ignores an interrupted exit after reopening', async () => {
  const f = fixture();
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  let exits = 0;
  const render = active => {
    f.props.dialog = { active, onExited() { exits++; } };
    return f.mount();
  };
  try {
    await render(true);
    const dialog = document.querySelector('dialog.Settings');
    let finish;
    dialog.getAnimations = () => [
      { animationName: 'infinite-loader', finished: new Promise(() => {}) },
      { transitionProperty: 'opacity', finished: new Promise(resolve => { finish = resolve; }) },
    ];
    await render(false);
    assert.ok(document.activeElement === opener, document.activeElement.outerHTML.slice(0, 150));
    assert.equal(dialog.open, false);
    assert.equal(exits, 0);
    await render(true);
    await act(async () => finish());
    assert.equal(exits, 0);
    assert.equal(dialog.open, true);
    assert.ok(dialog.contains(document.activeElement));
    await render(false);
    await act(async () => finish());
    assert.equal(exits, 1);
    await render(true);
    dialog.getAnimations = () => [];
    await render(false);
    assert.equal(exits, 2, 'no pending transition means immediate disposal');
  } finally { await f.dispose(); }
});

test('editor dismisses from the close button and outside the panel without dismissing on inner clicks', async () => {
  const f = fixture();
  try {
    await f.mount();
    const dialog = document.querySelector('dialog.Settings');
    dialog.getBoundingClientRect = () => ({ left: 12, top: 12, right: 472, bottom: 400 });
    const click = x => dialog.dispatchEvent(new f.dom.window.MouseEvent('click', {
      clientX: x, clientY: 35, bubbles: true, cancelable: true,
    }));
    click(100);
    assert.equal(f.closed(), 0);
    click(600);
    assert.equal(f.closed(), 1);
    button('Close', dialog).click();
    assert.equal(f.closed(), 2);
  } finally { await f.dispose(); }
});

test('own editor adds, reorders, configures and removes widgets with immediate configuration updates and live language', async () => {
  const f = fixture();
  try {
    await f.mount(); assert.equal(widgetCards().length, 2);
    await act(async () => Simulate.change(selectWidget(), { target: { value: 'widget/notes' } }));
    assert.equal(widgetCards().length, 3);
    const notes = Array.from(f.db.cache.values()).find(x => x?.key === 'widget/notes'); assert.ok(notes);
    let card = widgetCards().find(x => x.getAttribute('aria-label') === 'Notes');
    await act(async () => Simulate.click(button('Edit widget settings', card)));
    assert.match(card.textContent, /provider settings/);
    await act(async () => Simulate.click(button('Move widget up', card)));
    assert.equal(widgetCards()[1].getAttribute('aria-label'), 'Notes');
    const disclosures = Array.from(card.querySelectorAll("details"));
    assert.deepEqual(disclosures.map(section => section.querySelector("summary").textContent), ["Display Settings", "Font Settings"]);
    await act(async () => { disclosures[1].open = true; Simulate.toggle(disclosures[1]); });
    assert.equal(disclosures[1].querySelector("summary").textContent, "Font Settings");
    const font = card.querySelector('input[type="text"]');
    await act(async () => Simulate.change(font, { target: { value: 'monospace' } }));
    assert.equal(f.DB.get(f.db, 'widget/' + notes.id).display.fontFamily, 'monospace');
    const oldApi = f.captured.at(-1);
    await act(async () => f.DB.put(f.db, 'locale', 'pt-BR'));
    card = widgetCards().find(x => x.getAttribute('aria-label') === 'Anotações'); assert.ok(card);
    assert.match(document.body.textContent, /Fundo/); assert.match(selectWidget().textContent, /Adicionar widget/);
    await act(async () => Simulate.click(button('Remove widget', card)));
    oldApi.setData({ resurrected: true }); assert.equal(f.DB.get(f.db, 'data/' + notes.id), undefined);
    await act(async () => f.DB.put(f.db, 'widget/unknown', { id: 'unknown', key: 'widget/unknown', order: 10, display: { position: 'topLeft' } }));
    const unknown = widgetCards().find(x => x.getAttribute('aria-label') === 'widget/unknown'); assert.ok(unknown);
    await act(async () => Simulate.click(button('Remove widget', unknown)));
    const background = Array.from(document.querySelectorAll('select')).find(x => x.querySelector('option[value="background/image"]'));
    await act(async () => Simulate.change(background, { target: { value: 'background/image' } }));
    assert.equal(f.DB.get(f.db, 'background').key, 'background/image');
    await act(async () => document.activeElement.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert.equal(f.closed(), 1);
    await f.unmount(); assert.equal(f.pending(), 0); assert.equal(f.db.listeners.size, 0); assert.equal(f.cacheDb.listeners.size, 0);
  } finally { await f.dispose(); }
});

test('closing the editor invalidates pending import and reset confirmation without overwriting current settings', async () => {
  const f = fixture(); let resolveFile, resolveConfirm;
  f.props.confirm = () => new Promise(resolve => { resolveConfirm = resolve; });
  f.dom.window.HTMLInputElement.prototype.click = function() {};
  try {
    await f.mount();
    await act(async () => f.DB.put(f.db, 'data/default-time', { keep: true }));
    await act(async () => Simulate.click(button('Reset')));
    await f.unmount(); await act(async () => resolveConfirm(true));
    assert.equal(f.DB.get(f.db, "data/default-time").keep, true);
    // Use a fresh mount for the asynchronous file read.
  } finally { await f.dispose(); }
  const g = fixture(); g.dom.window.HTMLInputElement.prototype.click = function() {};
  try {
    await g.mount(); await act(async () => g.DB.put(g.db, 'data/default-time', { keep: true }));
    await act(async () => Simulate.click(button('Import')));
    const input = document.querySelector('dialog.Settings[open] input[type="file"]'); assert.ok(input);
    Object.defineProperty(input, 'files', { value: [{ text: () => new Promise(resolve => { resolveFile = resolve; }) }] });
    await act(async () => input.dispatchEvent(new g.dom.window.Event('change')));
    await g.unmount();
    await act(async () => resolveFile(JSON.stringify({ version: 3, background: { id: 'replaced', key: 'background/colour', display: {} } })));
    assert.equal(g.DB.get(g.db, 'data/default-time').keep, true); assert.equal(g.DB.get(g.db, 'background').id, 'default-gradient');
  } finally { await g.dispose(); }
});

test('editor exports compatible JSON and rejects invalid imports before replacing settings', async () => {
  const f = fixture(); let exported, revoked, download;
  f.dom.window.URL.createObjectURL = blob => { exported = blob; return 'blob:test'; };
  f.dom.window.URL.revokeObjectURL = url => { revoked = url; };
  f.dom.window.HTMLAnchorElement.prototype.click = function() { download = this.download; };
  f.dom.window.HTMLInputElement.prototype.click = function() {};
  async function importFile(value) {
    await act(async () => Simulate.click(button('Import')));
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [{ text: async () => JSON.stringify(value) }] });
    await act(async () => input.dispatchEvent(new f.dom.window.Event('change')));
  }
  try {
    await f.mount(); await act(async () => f.DB.put(f.db, 'data/default-time', { keep: true }));
    await act(async () => Simulate.click(button('Export')));
    const backup = JSON.parse(await exported.text());
    assert.equal(backup.version, 3); assert.equal(backup['data/default-time'].keep, true);
    assert.equal(download, 'tabliss.json'); assert.equal(revoked, 'blob:test');
    await importFile({ ...backup, version: 999 });
    assert.match(document.querySelector('[role="alert"]').textContent, /Invalid import file/);
    assert.equal(f.DB.get(f.db, 'data/default-time').keep, true);
    const restored = { ...backup, 'data/default-time': { restored: true } };
    await importFile(restored); assert.equal(f.DB.get(f.db, 'data/default-time').restored, true);
    // A declined reset leaves the now-imported configuration intact.
    await act(async () => Simulate.click(button('Reset')));
    assert.equal(f.DB.get(f.db, 'data/default-time').restored, true);
  } finally { await f.dispose(); }
});
