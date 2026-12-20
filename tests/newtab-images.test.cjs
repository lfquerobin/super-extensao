const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'newtab/src');
const React = require('../newtab/node_modules/react');
const { act, Simulate } = require('../newtab/node_modules/react-dom/test-utils');
const { createRoot } = require('../newtab/node_modules/react-dom/client');
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(options = {}) {
  const storage = { 'superNewtab:imageProviders': { ...(options.keys || {}) } }, calls = [], listeners = new Set(), cache = new Map();
  const browser = { storage: { local: {
    async get(key) { await options.get?.(key); return { [key]: storage[key] }; },
    async set(values) { await options.set?.(values); Object.assign(storage, values); for (const listener of listeners) listener(Object.fromEntries(Object.keys(values).map(key => [key, { newValue: values[key] }])), 'local'); },
  }, sync: { set() { throw Error('Keys must not sync'); } }, onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) } } };
  const globals = { console, Headers, Request, Response, Blob, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, BUILD_TARGET: 'chromium', UNSPLASH_API_KEY: undefined, GIPHY_API_KEY: undefined, browser,
    fetch: async (...args) => { calls.push(args); return options.fetch ? options.fetch(...args) : Promise.reject(Error('Unexpected request')); }, ...(options.globals || {}) };
  function load(relative) {
    const filename = path.resolve(source, relative);
    if (filename.endsWith('.json')) return JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (cache.has(filename)) return cache.get(filename);
    const exports = {}; cache.set(filename, exports);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
    vm.runInNewContext(compiled, { ...globals, exports, require(name) {
      if (options.mocks && name in options.mocks) return options.mocks[name];
      if (/\.(sass|css)$/.test(name)) return {};
      if (name.endsWith('.png')) return { __esModule: true, default: name };
      if (name === 'react') return React;
      if (name.endsWith('/locales/ui')) return { t: text => text };
      if (name === './useTime') return { useTime: () => new Date(options.now || 1000) };
      if (name.startsWith('.')) {
        let target = path.resolve(path.dirname(filename), name);
        if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.tsx');
        if (!path.extname(target) && fs.existsSync(target + '.js')) return require(target + '.js');
        if (!path.extname(target)) target += fs.existsSync(target + '.ts') ? '.ts' : '.tsx';
        return load(target);
      }
      throw Error(name);
    } }, { filename });
    return exports;
  }
  return { load, storage, calls, listeners };
}
const photo = { urls: { raw: 'https://images.unsplash.com/photo-test' }, links: { html: 'https://unsplash.com/photos/test' }, user: { name: 'Photographer', links: { html: 'https://unsplash.com/@test' } }, location: { title: 'Place' } };
const photoConfig = { by: 'search', collections: '', topics: '', featured: false, search: 'nature' };
test('React controls share the catalog and preserve controlled values, checkbox state and disabled actions', async () => {
  const ui = dom(), f = fixture(), { UiField, UiInput, UiSelect, UiButton, UiCard } = f.load('ui/index.tsx');
  let typed, selected, clicks = 0;
  try {
    await act(async () => ui.root.render(React.createElement(UiCard, { as: 'fieldset' },
      React.createElement(UiField, { htmlFor: 'draft' }, 'Draft'),
      React.createElement(UiInput, { id: 'draft', value: 'saved', onChange: event => { typed = event.target.value; } }),
      React.createElement(UiInput, { type: 'checkbox', checked: true, readOnly: true }),
      React.createElement(UiSelect, { value: 'en', onChange: event => { selected = event.target.value; } }, React.createElement('option', { value: 'en' }, 'English'), React.createElement('option', { value: 'pt-BR' }, 'Português')),
      React.createElement(UiButton, { disabled: true, onClick: () => clicks++ }, 'Save'))));
    const d = ui.d.window.document;
    assert.equal(d.querySelector('label').control, d.getElementById('draft'));
    assert.equal(d.querySelector('select').value, 'en');
    assert.equal(d.querySelector('[type="checkbox"]').checked, true);
    assert.ok(d.querySelector('fieldset.ui-card'));
    await act(async () => { Simulate.change(d.getElementById('draft'), { target: { value: 'typed' } }); Simulate.change(d.querySelector('select'), { target: { value: 'pt-BR' } }); d.querySelector('button').click(); });
    assert.equal(typed, 'typed'); assert.equal(selected, 'pt-BR'); assert.equal(clicks, 0);
    assert.equal(d.querySelector('button').type, 'button');
  } finally { await ui.close(); }
});
test('map surfaces and inline fields forward focus without submitting or inheriting form sizing', async () => {
  const ui = dom(), {UiSurfaceButton, UiInlineInput, UiForm} = fixture().load('ui/index.tsx');
  const input = React.createRef(), button = React.createRef();
  let submitted = false;
  try {
    await act(async () => ui.root.render(React.createElement(UiForm, {onSubmit:e=>{ e.preventDefault(); submitted = true; }},
      React.createElement(UiInlineInput, { ref:input, role:'combobox', 'aria-label':'Search', defaultValue:'test' }),
      React.createElement(UiSurfaceButton, { ref:button, className:'bm-node', onClick:()=>input.current.focus() }, 'Open'))));
    assert.equal(button.current.type, 'button');
    assert.equal(button.current.className, 'ui-surface-button bm-node');
    assert.equal(input.current.className, 'ui-inline-input');
    assert.equal(input.current.value, 'test');
    button.current.click();
    assert.equal(ui.d.window.document.activeElement, input.current);
    assert.equal(submitted, false);
  } finally { await ui.close(); }
});
test('React primitives preserve catalog semantics, input refs, and button defaults inside forms', async () => {
  const ui = dom(), components = fixture().load('ui/index.tsx');
  const { UiForm, UiToggle, UiSwitch, UiInput, UiButton, UiFieldset, UiHeading,
    UiEmpty, UiNav, UiTab, UiSr, UiAsyncState } = components;
  const input = React.createRef(), button = React.createRef(), form = React.createRef();
  const h = React.createElement;
  let submits = 0, retries = 0;
  try {
    await act(async () => ui.root.render(
      h(UiForm, { ref: form, onSubmit: event => { event.preventDefault(); submits++; } },
        h(UiHeading, null, 'Settings'),
        h(UiFieldset, null,
          h(UiToggle, null, 'Enabled', h(UiSwitch, { defaultChecked: true })),
          h(UiInput, { ref: input, type: 'range', defaultValue: 30 }),
          h(UiButton, { ref: button, onClick: () => input.current.focus() }, 'Focus')),
        h(UiNav, null, h(UiTab, null, 'Tab'), h(UiTab, { as: 'a', href: '#panel' }, 'Link')),
        h(UiEmpty, { as: 'section' }, h(UiSr, null, 'Nothing here')),
        h(UiAsyncState, { className: 'bm-notice', kind: 'error', text: 'Error',
          retry: 'Retry', onRetry: () => retries++ }))));
    const doc = ui.d.window.document;
    assert.equal(form.current, doc.querySelector('form.ui-form'));
    assert.equal(button.current, doc.querySelector('fieldset.ui-fieldset button.ui-button'));
    assert.equal(input.current, doc.querySelector('input.ui-range'));
    assert.ok(doc.querySelector('label.ui-toggle input.ui-switch[type=checkbox][role=switch]:checked'));
    assert.ok(doc.querySelector('.ui-section-heading'));
    assert.ok(doc.querySelector('section.ui-empty .ui-sr-only'));
    assert.ok(doc.querySelector('nav.ui-nav button.ui-tab[type=button]'));
    assert.ok(doc.querySelector('a.ui-tab[href="#panel"]:not([type])'));
    button.current.click();
    assert.equal(doc.activeElement, input.current);
    doc.querySelector('.bm-notice.ui-async-state[role=alert] button').click();
    assert.equal(retries, 1);
    assert.equal(submits, 0);
  } finally { await ui.close(); }
  assert.equal(input.current, null);
  assert.equal(button.current, null);
});

test('missing provider keys stop before network requests instead of sending undefined credentials', async () => {
  const f = fixture(), api = f.load('plugins/backgrounds/unsplash/api.ts'), gif = f.load('plugins/backgrounds/giphy/api.ts');
  await assert.rejects(() => api.fetchImages(photoConfig), error => error.code === 'key');
  await assert.rejects(() => gif.getGif({ tag: '', nsfw: false }, { push() {}, pop() {} }), error => error.code === 'key');
  assert.equal(f.calls.length, 0);
});

test('React shared modal cancels with Escape and restores focus to its opener', async () => {
  const ui = dom(), f = fixture(), {UiModal} = f.load('ui/index.tsx');
  const opener = ui.d.window.document.createElement('button');opener.textContent='Open';ui.d.window.document.body.append(opener);opener.focus();
  function Dialog() {
    const [open,setOpen]=React.useState(true);
    return open ? React.createElement(UiModal,{title:'Settings error',closeLabel:'Close',onClose:()=>setOpen(false)},React.createElement('p',null,'Details')) : null;
  }
  try {
    await act(async()=>ui.root.render(React.createElement(Dialog)));
    const dialog=ui.d.window.document.querySelector('dialog');
    assert.equal(dialog.open,true);assert.equal(dialog.getAttribute('aria-label'),'Settings error');
    assert.equal(ui.d.window.document.activeElement.textContent,'Close');
    await act(async()=>dialog.dispatchEvent(new ui.d.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
    assert.equal(ui.d.window.document.querySelector('dialog'),null);assert.equal(ui.d.window.document.activeElement,opener);
  } finally {await ui.close();}
});
test('image keys persist only locally, preserve the other provider and notify subscribed views', async () => {
  const f = fixture({ keys: { giphy: 'giphy-local' } }), provider = f.load('plugins/backgrounds/shared/provider.ts');
  let changes = 0; const stop = provider.watchProviderKeys(() => changes++);
  await provider.saveProviderKey('unsplash', '  access-local  ');
  assert.equal(await provider.readProviderKey('unsplash'), 'access-local');
  assert.equal(await provider.readProviderKey('giphy'), 'giphy-local');
  assert.equal(changes, 1); stop(); assert.equal(f.listeners.size, 0);
});
test('Unsplash validates the response and preserves photo attribution', async () => {
  const f = fixture({ keys: { unsplash: 'access-local' }, fetch: async () => new Response(JSON.stringify([photo])) });
  const images = await f.load('plugins/backgrounds/unsplash/api.ts').fetchImages(photoConfig);
  assert.equal(images[0].src, photo.urls.raw); assert.equal(images[0].credit.userName, 'Photographer');
  assert.equal(f.calls[0][1].headers.get('Authorization'), 'Client-ID access-local');
  assert.equal(f.calls[0][1].redirect, 'error'); assert.equal(f.calls[0][1].credentials, 'omit');
  assert.equal(new URL(f.calls[0][0]).searchParams.get('query'), 'nature');
});
test('authorization/rate errors and malformed provider bodies remain typed and never expose credentials', async () => {
  for (const status of [401, 403, 429, 503]) {
    const f = fixture({ keys: { unsplash: 'private-access' }, fetch: async () => new Response('private-access', { status }) });
    await assert.rejects(() => f.load('plugins/backgrounds/unsplash/api.ts').fetchImages(photoConfig), error => error.code === 'http' && error.status === status && !error.message.includes('private'));
  }
  for (const body of [{ errors: ['Rejected'] }, [{ urls: null }], 'not json']) {
    const f = fixture({ keys: { unsplash: 'key' }, fetch: async () => new Response(typeof body === 'string' ? body : JSON.stringify(body)) });
    await assert.rejects(() => f.load('plugins/backgrounds/unsplash/api.ts').fetchImages(photoConfig), error => error.code === 'response');
  }
});
test('GIPHY validates missing original data and always releases its loading state after failure', async () => {
  for (const body of [{ data: [] }, { data: { images: {} } }, { meta: { status: 429 } }]) {
    let pending = 0;
    const f = fixture({ keys: { giphy: 'key' }, fetch: async () => new Response(JSON.stringify(body)) });
    await assert.rejects(() => f.load('plugins/backgrounds/giphy/api.ts').getGif({ tag: 'nature', nsfw: false }, { push() { pending++; }, pop() { pending--; } }));
    assert.equal(pending, 0); assert.equal(f.calls.length, 1);
  }
});
test('GIPHY loads valid image bytes, keeps attribution and does not pass API credentials to the image host', async () => {
  let pending = 0;
  const f = fixture({ keys: { giphy: 'giphy-local' }, fetch: async (url) => typeof url === 'string'
    ? new Response(new Blob(['image'], { type: 'image/webp' }))
    : new Response(JSON.stringify({ data: { url: 'https://giphy.com/gifs/test', images: { original: { webp: 'https://media.giphy.com/test.webp' } } } })) });
  const gif = await f.load('plugins/backgrounds/giphy/api.ts').getGif({ tag: 'nature', nsfw: false }, { push() { pending++; }, pop() { pending--; } });
  assert.equal(pending, 0); assert.equal(gif.data.type, 'image/webp'); assert.equal(gif.link, 'https://giphy.com/gifs/test');
  assert.equal(new URL(f.calls[0][0].url).searchParams.get('api_key'), 'giphy-local');
  assert.equal(f.calls[1][1].headers, undefined);
});
function dom() {
  const d = new JSDOM('<div id="root"></div>', { url: 'https://extension.test/newtab/' });
  // React DOM is loaded before the fixture window and uses its legacy input listener.
  const input = d.window.HTMLInputElement.prototype;
  input.attachEvent = function(name, fn) { this.addEventListener(name.slice(2), fn); };
  input.detachEvent = function(name, fn) { this.removeEventListener(name.slice(2), fn); };
  const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
  global.window = d.window; global.document = d.window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(d.window.document.querySelector('#root'));
  return { root, d, async close() { await act(async () => root.unmount()); d.window.close(); global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.act; } };
}
test('failed refresh keeps the last cached image, surfaces the error and does not retry on every render', async () => {
  const ui = dom(), f = fixture(); let requests = 0, text;
  const { useRotatingCache } = f.load('hooks/useCache.ts');
  function View() {
    const [cache, setCache] = React.useState({ items: ['last-image'], cursor: 0, rotated: 1000, deps: [] });
    const [error, setError] = React.useState(null);
    const item = useRotatingCache(async () => { requests++; throw Error('offline'); }, { cache, setCache }, 100000, [], setError);
    text = [item, error?.message]; return React.createElement('p', null, item);
  }
  try { await act(async () => { ui.root.render(React.createElement(View)); await tick(); });
    assert.deepEqual(text, ['last-image', 'offline']); assert.equal(requests, 1);
    await act(async () => { ui.root.render(React.createElement(View)); await tick(); }); assert.equal(requests, 1);
  } finally { await ui.close(); }
});
test('legacy developerexcuses settings rotate local notes hourly in both languages without reading the old quote', async () => {
  const ui = dom();
  let now = 0;
  const mocks = {
    '../../hooks/useTime': { useTime: () => new Date(now) },
    '../../contexts/error': { usePushError: () => assert.fail },
  };
  const f = fixture({ globals: { window: ui.d.window }, mocks });
  const locale = mocks['../../locales/ui'] = f.load('locales/ui.ts');
  const { Quotation } = f.load('plugins/local/reading.tsx');
  async function render(time, language) {
    now = time;
    locale.setUiLocale(language);
    await act(async () => {
      ui.root.render(React.createElement(Quotation, {
        data: { category: 'developerexcuses' },
        cache: { quote: 'Legacy', timestamp: now, author: 'Legacy' },
        loader: { push: assert.fail, pop: assert.fail }, setCache: assert.fail,
      }));
    });
    return ui.d.window.document.body.textContent;
  }
  try {
    const first = await render(0, 'pt-BR');
    assert.match(first, /patinho de borracha/);
    assert.doesNotMatch(first, /Legacy/);
    assert.equal(await render(3599999, 'pt-BR'), first);
    assert.match(await render(3600000, 'pt-BR'), /erro de digitação/);
    assert.match(await render(3600000, 'en'), /fixed the typo/);
    assert.equal(f.calls.length, 0);
  } finally { await ui.close(); }
});

test('a newer quotation wins over a delayed request and a failed refresh leaves the last item visible', async () => {
  const ui = dom(), reports = [], writes = [], pending = [];
  let count = 0;
  const f = fixture({
    globals: { window: ui.d.window },
    mocks: {
      '../../hooks/useTime': { useTime: () => new Date(1700000000000) },
      '../../contexts/error': { usePushError: () => value => reports.push(value.message) },
    },
    fetch: () => new Promise(resolve => pending.push(resolve)),
  });
  const { Quotation } = f.load('plugins/local/reading.tsx');
  const render = category => act(async () => {
    ui.root.render(React.createElement(Quotation, {
      loader: { push() { count++; }, pop() { count--; } },
      cache: { quote: 'Existing', timestamp: 0 }, data: { category }, setCache: value => writes.push(value),
    }));
    await tick();
  });
  const reply = (i, quote) => act(async () => {
    pending[i](new Response(JSON.stringify({ contents: { quotes: [{ quote }] } })));
    await tick();
  });
  try {
    await render('sports'); await render('life');
    assert.equal(f.calls[0][1].signal.aborted, true);
    await reply(1, 'Current'); await reply(0, 'Expired');
    assert.deepEqual(writes.map(entry => entry.quote), ['Current.']);
    await render('funny'); await reply(2, '');
    assert.equal(count, 0);
    assert.equal(reports.length, 1);
    assert.equal(writes.length, 1);
    assert.match(ui.d.window.document.body.textContent, /Existing/);
  } finally { await ui.close(); }
});
test('editing a note keeps unrecognized fields and the additional notes from an old backup', async () => {
  const ui = dom(), saved = [];
  const f = fixture({ mocks: { 'react-dom': require('../newtab/node_modules/react-dom') } });
  const { Scratchpad } = f.load('plugins/local/text.tsx');
  const data = { extra: 4, notes: [{ contents: 'First', tag: 'old' }, { contents: 'Second' }] };
  try {
    await act(async () => ui.root.render(React.createElement(Scratchpad, { data, setData: value => saved.push(value) })));
    const input = ui.d.window.document.querySelector('[role=textbox]');
    assert.equal(input.innerText, 'First');
    input.innerText = 'Edited';
    await act(async () => Simulate.input(input));
    assert.deepEqual(JSON.parse(JSON.stringify(saved)), [{ extra: 4, notes: [{ contents: 'Edited', tag: 'old' }, { contents: 'Second' }] }]);
    assert.equal(data.notes[0].contents, 'First');
  } finally { await ui.close(); }
});
test('preview object URLs survive strict remounts and every allocation is revoked once', async () => {
  const ui = dom(), active = new Set();
  let allocated = 0;
  const f = fixture({ globals: { URL: {
    createObjectURL() { const id = String(++allocated); active.add(id); return id; },
    revokeObjectURL(id) { assert.equal(active.delete(id), true); },
  } } });
  const { useObjectUrl } = f.load('hooks/useObjectUrl.ts');
  function Preview({ file }) { return React.createElement('p', null, useObjectUrl(file)); }
  try {
    for (const file of [new Blob(['first']), new Blob(['second'])]) {
      await act(async () => ui.root.render(React.createElement(React.StrictMode, null, React.createElement(Preview, { file }))));
      assert.deepEqual([...active], [ui.d.window.document.querySelector('p').textContent]);
    }
  } finally { await ui.close(); }
  assert.equal(active.size, 0);
});
test('small image batches keep a valid cursor and stale configuration responses are discarded', async () => {
  const ui = dom(), f = fixture(), { useRotatingCache } = f.load('hooks/useCache.ts');
  let resolveOld, latest, config = 'a';
  const old = new Promise(resolve => { resolveOld = resolve; });
  function View() {
    const [cache, setCache] = React.useState(undefined);
    latest = cache;
    const item = useRotatingCache(() => config === 'a' ? old : Promise.resolve(['new']), { cache, setCache }, 100000, [config]);
    return React.createElement('p', null, item);
  }
  try {
    await act(async () => { ui.root.render(React.createElement(View)); await tick(); });
    config = 'b'; await act(async () => { ui.root.render(React.createElement(View)); await tick(); });
    await act(async () => { resolveOld(['old']); await tick(); });
    assert.equal(latest.cursor, 0); assert.deepEqual(latest.items, ['new']); assert.equal(ui.d.window.document.body.textContent, 'new');
  } finally { await ui.close(); }
});
test('provider key writes preserve both providers during concurrent edits', async () => {
  let release, count = 0;
  const f = fixture({set: async () => {if (++count === 1) await new Promise(resolve => {release = resolve;});}});
  const {saveProviderKey} = f.load('plugins/backgrounds/shared/provider.ts');
  const first = saveProviderKey('unsplash', 'old');await tick();
  const second = saveProviderKey('giphy', 'other-key');
  const last = saveProviderKey('unsplash', 'latest');await tick();
  assert.equal(count, 1);release();await Promise.all([first, second, last]);
  assert.deepEqual(JSON.parse(JSON.stringify(f.storage['superNewtab:imageProviders'])), {unsplash: 'latest', giphy: 'other-key'});
});

test('failed provider-key loading cannot overwrite the stored key and retry reloads it', async () => {
  let fail = true;
  const ui = dom(), f = fixture({keys: {unsplash: 'existing-key', giphy: 'other-key'}, get: async () => {
    if (fail) throw Error('read failure');
  }});
  const {ProviderAccess} = f.load('plugins/backgrounds/shared/ProviderAccess.tsx');
  try {
    await act(async () => {ui.root.render(React.createElement(ProviderAccess, {provider: 'unsplash'}));await tick();});
    assert.equal(ui.d.window.document.querySelector('input').disabled, true);
    assert.equal(f.storage['superNewtab:imageProviders'].unsplash, 'existing-key');
    fail = false;
    await act(async () => {ui.d.window.document.querySelector('button').click();await tick();});
    const input = ui.d.window.document.querySelector('input');
    assert.equal(input.disabled, false);assert.equal(input.value, 'existing-key');
    assert.equal(f.storage['superNewtab:imageProviders'].giphy, 'other-key');
    assert.equal(ui.d.window.document.querySelector('button'), null);
  } finally {await ui.close();}
});

test('provider access autosaves input, displays a failed write and retries', async () => {
  let fail = true;
  const ui = dom(), f = fixture({set: async () => {if (fail) throw Error('storage failure');}});
  const {ProviderAccess} = f.load('plugins/backgrounds/shared/ProviderAccess.tsx');
  try {
    await act(async () => {ui.root.render(React.createElement(ProviderAccess, {provider: 'unsplash'}));await tick();});
    const input = ui.d.window.document.querySelector('input');
    await act(async () => {Simulate.change(input, {target: {value: 'new-key'}});await tick();});
    assert.equal(f.storage['superNewtab:imageProviders'].unsplash, undefined);
    assert.equal(input.value, 'new-key');assert.match(ui.d.window.document.body.textContent, /Unable to read or save/);
    fail = false;
    await act(async () => {ui.d.window.document.querySelector('button').click();await tick();});
    assert.equal(f.storage['superNewtab:imageProviders'].unsplash, 'new-key');
    assert.equal(ui.d.window.document.querySelector('button'), null);
  } finally {await ui.close();}
});

test('provider access settings save through the local key store and trigger a new revision', async () => {
  const ui = dom(), f = fixture(), { ProviderAccess, useProviderRevision } = f.load('plugins/backgrounds/shared/ProviderAccess.tsx');
  let revision;
  function View() { revision = useProviderRevision(); return React.createElement(ProviderAccess, { provider: 'unsplash' }); }
  try {
    await act(async () => { ui.root.render(React.createElement(View)); await tick(); });
    const input = ui.d.window.document.querySelector('input');
    await act(async () => { Simulate.change(input, { target: { value: 'local-access' } }); });
    await act(async () => { await tick(); });
    assert.equal(ui.d.window.document.querySelector('button'), null);
    assert.equal(f.storage['superNewtab:imageProviders'].unsplash, 'local-access');
    await act(async () => {await new Promise(resolve => setTimeout(resolve, 350));});
    assert.equal(revision, 1);
    assert.doesNotMatch(ui.d.window.document.body.textContent, /retry automatically/);
  } finally { await ui.close(); }
  assert.equal(f.listeners.size, 0);
});
test('image loading failures keep the last loaded image and release the loading counter on teardown', async () => {
  const ui = dom(), images = []; let pending = 0, ready, error, src = 'https://images.unsplash.com/one';
  const f = fixture({ globals: { Image: class { constructor() { images.push(this); } } } });
  const { useProviderImage } = f.load('plugins/backgrounds/shared/useProviderImage.ts');
  const loader = { push() { pending++; }, pop() { pending--; } };
  function View() { ready = useProviderImage(src, loader, value => { error = value; }); return null; }
  try {
    await act(async () => ui.root.render(React.createElement(View)));
    await act(async () => images[0].onload()); assert.equal(ready, src); assert.equal(pending, 0);
    src = 'https://images.unsplash.com/two'; await act(async () => ui.root.render(React.createElement(View)));
    await act(async () => images[1].onerror()); assert.equal(ready, 'https://images.unsplash.com/one'); assert.equal(error.code, 'image'); assert.equal(pending, 0);
    src = 'https://images.unsplash.com/three'; await act(async () => ui.root.render(React.createElement(View))); assert.equal(pending, 1);
  } finally { await ui.close(); }
  assert.equal(pending, 0);
});

test('a decoded image replaces the old wallpaper without doubling the brightness adjustment', async () => {
  const ui = dom(), images = [];
  const f = fixture({
    globals: { Image: class { constructor() { images.push(this); } } },
    mocks: {
      '../../lib/db/react': { useValue: (_, key) => key === 'background'
        ? { display: { luminosity: -0.2, blur: 4 } } : false },
      '../../db/state': { db: {} },
    },
  });
  const { useProviderImage } = f.load('plugins/backgrounds/shared/useProviderImage.ts');
  const { default: Backdrop } = f.load('views/shared/Backdrop.tsx');
  let pending = 0, failed;
  const loader = { push() { pending++; }, pop() { pending--; } };
  function View({ src }) {
    const ready = useProviderImage(src, loader, error => { failed = error.code; });
    return React.createElement(Backdrop, { className: 'image', ready: !!ready,
      style: { backgroundImage: ready ? 'url(' + ready + ')' : undefined } });
  }
  const show = src => act(async () => ui.root.render(React.createElement(View, { src })));
  const layers = () => [...ui.d.window.document.querySelectorAll('.image')];
  const finish = el => act(async () => {
    const event = new ui.d.window.Event('animationend', { bubbles: true });
    Object.defineProperty(event, 'animationName', { value: 'wallpaper-in' });
    el.dispatchEvent(event);
  });
  try {
    await show('first');
    await act(async () => images[0].onload());
    const original = layers()[0];
    await finish(original);
    await show('second');
    let resolveDecode;
    images[1].decode = () => new Promise(resolve => { resolveDecode = resolve; });
    const decoding = images[1].onload();
    assert.equal(pending, 1);
    assert.deepEqual(layers(), [original]);
    await act(async () => { resolveDecode(); await decoding; });
    const incoming = layers()[1];
    assert.equal(layers()[0], original);
    assert.match(incoming.style.backgroundImage, /second/);
    assert.equal(incoming.parentElement.style.opacity, '0.8');
    assert.equal(incoming.style.opacity, '');
    assert.equal(incoming.style.filter, 'blur(4px)');
    await finish(incoming);
    assert.deepEqual(layers(), [incoming]);
    await show('corrupt');
    images[2].decode = async () => { throw Error('invalid image'); };
    await act(async () => images[2].onload());
    assert.equal(pending, 0);
    assert.equal(failed, 'image');
    assert.deepEqual(layers(), [incoming]);
  } finally { await ui.close(); }
});

test('prefetching a single-image batch does not jump the cache cursor beyond its contents', async () => {
  const ui = dom(), f = fixture(), { useRotatingCache } = f.load('hooks/useCache.ts');
  let latest;
  function View() {
    const [cache, setCache] = React.useState({ items: ['first'], cursor: 0, rotated: 1000, deps: [] }); latest = cache;
    const item = useRotatingCache(() => Promise.resolve(['second']), { cache, setCache }, 100000, []);
    return React.createElement('p', null, item);
  }
  try { await act(async () => { ui.root.render(React.createElement(View)); await tick(); });
    assert.equal(latest.cursor, 0); assert.deepEqual([...latest.items], ['first', 'second']);
    assert.equal(ui.d.window.document.body.textContent, 'first');
  } finally { await ui.close(); }
});
test('GIPHY handles a rejected image result in the component without losing the cached background', async () => {
  const ui = dom(), f = fixture({ keys: { giphy: 'key' }, fetch: async () => new Response(JSON.stringify({ data: [] })), mocks: {
    '../../../hooks': { useObjectUrl: blob => blob ? 'blob:cached' : null },
    '../../../views/shared/Backdrop': { __esModule: true, default: props => React.createElement('div', { 'data-background': props.style.backgroundImage }) },
  } });
  const { default: Giphy } = f.load('plugins/backgrounds/giphy/Giphy.tsx');
  let pending = 0, saved = false;
  try {
    await act(async () => { ui.root.render(React.createElement(Giphy, {
      cache: { data: new Blob(['image']), link: 'https://giphy.com/gifs/cached' },
      data: { tag: 'nature', nsfw: false, expand: false }, setCache: () => { saved = true; },
      loader: { push() { pending++; }, pop() { pending--; } },
    })); await tick(); });
    assert.equal(f.calls.length, 1); assert.equal(pending, 0); assert.equal(saved, false);
    assert.match(ui.d.window.document.querySelector('[role="alert"]').textContent, /No images found/);
    assert.match(ui.d.window.document.querySelector('[data-background]').dataset.background, /blob:cached/);
  } finally { await ui.close(); }
});


test('IP widget uses the updated HTTPS service and preserves the timestamp and loader on every result', async () => {
  for (const body of [{ success: true, ip: '203.0.113.5', city: 'Test city', country: 'Test country' }, { success: true, ip: '2001:db8::1' }]) {
    const f = fixture({ fetch: async () => new Response(JSON.stringify(body)) });
    let pending = 0;
    const result = await f.load('plugins/widgets/ipInfo/api.ts').getIpInfo({ push() { pending++; }, pop() { pending--; } });
    assert.equal(result.ip, body.ip); assert.equal(result.city, body.city || '');
    assert.equal(result.country, body.country || ''); assert.ok(Number.isFinite(result.timestamp)); assert.equal(pending, 0);
    assert.equal(f.calls[0][0], 'https://ipwho.is/'); assert.equal(f.calls[0][1].credentials, 'omit');
    assert.equal(f.calls[0][1].cache, 'no-store'); assert.equal(f.calls[0][1].redirect, 'error');
  }
  for (const response of [new Response('private details', { status: 429 }), new Response('bad json'), new Response(JSON.stringify({ success: false, message: 'private details' })), new Response(JSON.stringify({ success: true, ip: null }))]) {
    let pending = 0;
    const f = fixture({ fetch: async () => response });
    await assert.rejects(() => f.load('plugins/widgets/ipInfo/api.ts').getIpInfo({ push() { pending++; }, pop() { pending--; } }), error => /Unable to update IP information/.test(error.message) && !error.message.includes('private'));
    assert.equal(pending, 0);
  }
});

test('Unsplash location uses name and remains compatible with older title responses', async () => {
  for (const [location, expected] of [[{ name: 'New place', title: 'Old place' }, 'New place'], [{ title: 'Old place' }, 'Old place'], [null, undefined]]) {
    const f = fixture({ keys: { unsplash: 'test-key' }, fetch: async () => new Response(JSON.stringify([{ ...photo, location }])) });
    const [image] = await f.load('plugins/backgrounds/unsplash/api.ts').fetchImages(photoConfig);
    assert.equal(image.credit.location, expected);
  }
});


test('IP refresh failure keeps cached information and reports the failure without an unhandled rejection', async () => {
  const ui = dom(), errors = [], saved = [];
  let pending = 0;
  const f = fixture({ fetch: async () => { throw Error('private network detail'); }, mocks: {
    '../../../hooks': { useCachedEffect(effect) { React.useEffect(effect, []); } },
    '../../../utils': { MINUTES: 60000 },
    '../../../api': { usePushError: () => error => errors.push(error.message) },
  } });
  const { default: IpInfo } = f.load('plugins/widgets/ipInfo/IpInfo.tsx');
  try {
    await act(async () => { ui.root.render(React.createElement(IpInfo, {
      cache: { ip: '203.0.113.5', city: 'Cached city', country: 'Cached country', timestamp: 0 },
      setCache: value => saved.push(value), loader: { push() { pending++; }, pop() { pending--; } },
    })); await tick(); });
    assert.match(ui.d.window.document.body.textContent, /203.0.113.5.*Cached city.*Cached country/);
    assert.equal(saved.length, 0); assert.equal(pending, 0); assert.equal(errors.length, 1);
    assert.match(errors[0], /Unable to update IP information/); assert.ok(!errors[0].includes('private'));
  } finally { await ui.close(); }
});

test('independent tabs serialize both provider keys using one Web Lock', async () => {
  let queue = Promise.resolve(), writes = 0;
  const navigator = { locks: { request(key, callback) {
    assert.equal(key, 'superNewtab:imageProviders');
    writes++;
    return queue = queue.then(callback);
  } } };
  const values = {};
  const browser = { storage: { local: {
    get: async () => structuredClone(values),
    set: async updates => Object.assign(values, updates),
  } } };
  const tab = () => fixture({ globals: { browser, navigator } }).load('plugins/backgrounds/shared/provider.ts');
  await Promise.all([tab().saveProviderKey('unsplash', 'one'), tab().saveProviderKey('giphy', 'two')]);
  assert.equal(writes, 2);
  assert.deepEqual(structuredClone(values['superNewtab:imageProviders']), { unsplash: 'one', giphy: 'two' });
});

test('Unsplash limits oversized responses to the ten requested photos', async () => {
  const f = fixture({ keys: { unsplash: 'test' }, fetch: async () => Response.json([...Array(10).fill(photo), null]) });
  const api = f.load('plugins/backgrounds/unsplash/api.ts');
  assert.equal((await api.fetchImages(photoConfig)).length, 10);
});

test('IP widget validates address syntax before replacing cached data', async () => {
  let ip;
  const f = fixture({ fetch: async () => Response.json({ success: true, ip }) });
  const api = f.load('plugins/widgets/ipInfo/api.ts'), loader = { push() {}, pop() {} };
  for (ip of ['unknown', '999.0.0.1', '127.1', '2001:db8::1::2', '::1/path'])
    await assert.rejects(api.getIpInfo(loader));
  for (ip of ['0.0.0.0', '::1', '::ffff:192.0.2.1'])
    assert.equal((await api.getIpInfo(loader)).ip, ip);
});

test('GIPHY recovery checks the new key, preserves rejected edits and resumes without a second API request', async () => {
  const ui = dom(), saved = [], keys = { giphy: 'old-key', unsplash: 'untouched' };
  const f = fixture({ keys, mocks: {
    '../../../hooks': { useObjectUrl: () => null },
    '../../../views/shared/Backdrop': { __esModule: true, default: () => null },
  }, fetch: async url => {
    if (typeof url === 'string') return new Response(new Blob(['image'], { type: 'image/webp' }));
    if (new URL(url.url).searchParams.get('api_key') !== 'verified') return new Response('private', { status: 401 });
    return Response.json({ data: { url: 'https://giphy.com/gifs/one', images: { original: { webp: 'https://media.giphy.com/a.webp' } } } });
  }});
  const Giphy = f.load('plugins/backgrounds/giphy/Giphy.tsx').default;
  const doc = ui.d.window.document, storage = f.storage['superNewtab:imageProviders'];
  try {
    await act(async () => {
      ui.root.render(React.createElement(Giphy, {data: {tag: 'nature'}, setCache: gif => saved.push(gif), loader: {push(){}, pop(){}}}));
      await tick();
    });
    assert.equal(doc.querySelector('button').textContent, 'Update credential');
    await act(async () => doc.querySelector('button').click());
    const key = doc.querySelector('input');
    assert.equal(key.type, 'password'); assert.equal(key.value, '');
    key.value = 'bad';
    await act(async () => { Simulate.submit(doc.querySelector('form')); await tick(); });
    assert.equal(storage.giphy, 'old-key');
    assert.equal(f.storage['superNewtab:imageProviders'].giphy, 'old-key');
    assert.equal(key.value, 'bad');
    assert.doesNotMatch(doc.body.textContent, /private|old-key|bad/);
    key.value = 'verified';
    await act(async () => { Simulate.submit(doc.querySelector('form')); await tick(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 360)); });
    assert.equal(f.storage['superNewtab:imageProviders'].giphy, 'verified');
    assert.equal(f.storage['superNewtab:imageProviders'].unsplash, 'untouched');
    assert.equal(f.calls.length, 4);
    assert.equal(saved.length, 1);
    assert.equal(doc.querySelector('[role=alert]'), null);
  } finally { await ui.close(); }
});

test('image credential recovery separates missing keys, denied permission, rate limit and CDN failures', async () => {
  const ui = dom(), f = fixture({keys: {giphy:'current'}, fetch: async url =>
    typeof url === 'string' ? new Response('',{status:403}) : Response.json({data:{url:'https://giphy.com/one',images:{original:{webp:'https://media.giphy.com/img'}}}})});
  const { ProviderStatus } = f.load('plugins/backgrounds/shared/ProviderAccess.tsx');
  const { ProviderError } = f.load('plugins/backgrounds/shared/provider.ts');
  const doc = ui.d.window.document;
  let retries = 0;
  const show = async error => act(async () => ui.root.render(React.createElement(ProviderStatus, {
    provider:'unsplash', error, retry:()=>retries++, verify:async()=>assert.fail('unexpected key change'),
  })));
  try {
    await show(new ProviderError('key'));
    await act(async()=>doc.querySelector('button').click());
    assert.match(doc.body.textContent,/Unsplash Access Key/);
    await act(async()=>doc.querySelector('button[type=button]').click());
    assert.equal(doc.querySelector('input'),null);
    await show(new ProviderError('http',403));
    assert.match(doc.body.textContent,/permissions/);
    assert.equal(doc.querySelectorAll('button').length,2);
    for (const error of [new ProviderError('http',429), new ProviderError('network'), new ProviderError('image')]) {
      await show(error);
      assert.equal(doc.querySelector('button').textContent,'Try again');
      await act(async()=>doc.querySelector('button').click());
    }
    assert.equal(retries,3);
    await assert.rejects(f.load('plugins/backgrounds/giphy/api.ts').getGif({tag:'test'}, {push(){},pop(){}}), e=>e.code==='image');
    const quota = fixture({keys:{unsplash:'old'}, fetch:async()=>new Response('',{status:403,headers:{'X-Ratelimit-Remaining':'0'}})});
    await assert.rejects(quota.load('plugins/backgrounds/unsplash/api.ts').fetchImages(photoConfig), e=>e.status===429);
  } finally {await ui.close();}
});

test('background recovery never overwrites a newer key from another tab or commits a cancelled check', async () => {
  const f = fixture({keys:{unsplash:'active'}});
  const {saveProviderKey} = f.load('plugins/backgrounds/shared/provider.ts');
  const op = new AbortController();
  await assert.rejects(saveProviderKey('unsplash','late',{previous:'old',signal:op.signal}), e=>e.code==='changed');
  op.abort();
  await assert.rejects(saveProviderKey('unsplash','late',{previous:'active',signal:op.signal}), e=>e.code==='changed');
  assert.equal(f.storage['superNewtab:imageProviders'].unsplash,'active');
});
