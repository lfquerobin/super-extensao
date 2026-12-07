const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), ts = require("typescript");
const { JSDOM } = require("jsdom");
const React = require("../newtab/node_modules/react");
const ReactDOM = require("../newtab/node_modules/react-dom");
const { act, Simulate } = require("../newtab/node_modules/react-dom/test-utils");
const { createRoot } = require("../newtab/node_modules/react-dom/client");

test("bookmark widget reads the live tree, saves edits and opens private bookmarks only in a private window", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "https://extension.test/" });
  const w = dom.window, doc = w.document;
  const previous = { window: global.window, document: global.document, flag: global.IS_REACT_ACT_ENVIRONMENT };
  global.window = w;
  global.document = doc;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  w.HTMLElement.prototype.attachEvent = w.HTMLElement.prototype.detachEvent = () => {};
  w.HTMLElement.prototype.scrollTo = function ({ left = 0, top = 0 }) {
    this.scrollLeft = Math.max(0, left);
    this.scrollTop = Math.max(0, top);
  };
  w.HTMLElement.prototype.scrollBy = function ({ left = 0, top = 0 }) {
    this.scrollTo({ left: this.scrollLeft + left, top: this.scrollTop + top });
  };
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; this.querySelector("button").focus(); };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const signal = () => {
    const handlers = new Set();
    return {
      addListener: handler => handlers.add(handler), removeListener: handler => handlers.delete(handler),
      fire: (...args) => handlers.forEach(handler => handler(...args)),
      count: () => handlers.size,
    };
  };
  const item = { id: "3", parentId: "4", title: "Cloudflare", url: "https://www.cloudflare.com/" };
  const archive = { id: "2", parentId: "0", title: "Arquivo", children: [] };
  const reference = { id: "6", parentId: "4", title: "Documentação", children: [
    { id: "7", parentId: "6", title: "Referência", url: "https://example.test/guide" },
  ] };
  const folder = { id: "4", parentId: "1", title: "Infraestrutura", children: [item, reference] };
  const tree = { id: "0", title: "", children: [{ id: "1", folderType: "bookmarks-bar", parentId: "0", title: "Barra", children: [folder] }, archive] };
  const bookmarks = {
    onCreated: signal(), onRemoved: signal(), onMoved: signal(), onChanged: signal(), onChildrenReordered: signal(), onImportEnded: signal(),
    getTree: async () => structuredClone([tree]),
    update: async (id, change) => {
      assert.equal(id, item.id);
      Object.assign(item, change);
      bookmarks.onChanged.fire(id, change);
      return structuredClone(item);
    },
  };
  const windows = [], tabs = [], values = {};
  let privateAllowed = false;
  const storage = {
    onChanged: signal(),
    local: {
      get: async keys => Object.fromEntries(keys.filter(key => key in values).map(key => [key, values[key]])),
      set: async changes => { Object.assign(values, changes); storage.onChanged.fire(changes, "local"); },
      remove: async key => { delete values[key]; storage.onChanged.fire({ [key]: {} }, "local"); },
    },
  };
  const browser = {
    storage, bookmarks,
    extension: { isAllowedIncognitoAccess: async () => privateAllowed },
    windows: { create: async value => windows.push(value) },
    tabs: { getCurrent: async () => ({ id: 7 }), update: async (id, value) => tabs.push([id, value]) },
  };
  const mocks = {
    react: React, "react-dom": ReactDOM, "webextension-polyfill": browser,
    "../../../contexts/ui": { UiContext: React.createContext({ settings: false }) },
    "../../../locales/ui": { t: text => text },
    "../../../views/shared": { Icon: () => null },
    "../../../../../ui/autosave": require("../ui/autosave"),
  };
  const source = path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap");
  function load(name) {
    const file = path.join(source, name);
    const exports = {};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
    }).outputText, {
      exports, document: doc, URL, navigator: w.navigator, CSS: { escape: value => value }, setTimeout, clearTimeout,
      matchMedia: () => ({ matches: false }), ResizeObserver: class { observe() {} disconnect() {} },
      require(id) {
        if (id in mocks) return mocks[id];
        if (id.endsWith(".css")) return {};
        if (id === "./browserBookmarks") return load("browserBookmarks.ts");
        if (id === "./mapLayout") return load("mapLayout.ts");
        throw Error(id);
      },
    }, { filename: file });
    return exports;
  }
  const widget = load("BookmarkMap.tsx").default;
  const renderer = createRoot(doc.getElementById("root"));
  const query = selector => doc.querySelector(selector);
  const key = value => doc.activeElement.dispatchEvent(new w.KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }));
  const settle = () => new Promise(resolve => setTimeout(resolve, 115));
  try {
    await act(async () => renderer.render(React.createElement(React.StrictMode, null, React.createElement(widget))));
    await act(async () => query(".bm-trigger").click());
    assert.equal(query("dialog").open, true);
    assert.equal(query('[data-bookmark-id="3"]').textContent, "Cloudflare");
    assert.equal(query('[data-bookmark-id="1"]'), null);
    assert.equal(query(".bm-point[hidden]"), null);
    assert.equal(bookmarks.onChanged.count(), 1);
    await act(async () => key("ArrowRight"));
    assert.equal(doc.activeElement.dataset.bookmarkId, "4");
    assert.equal(query(".bm-point[hidden]"), null);
    await act(async () => doc.activeElement.click());
    assert.equal(query(".bm-point[hidden]"), null);
    const wireCount = doc.querySelectorAll(".bm-wires path").length;
    await act(async () => {
      Simulate.pointerMove(query('[data-bookmark-id="6"]'), { pointerType: "mouse", clientX: 320, clientY: 200 });
      await settle();
    });
    assert.ok(query('[data-bookmark-id="3"]').closest("[hidden]"));
    assert.equal(query('[data-bookmark-id="2"]').closest("[hidden]"), null);
    assert.equal(query('[data-bookmark-id="7"]').closest("[hidden]"), null);
    assert.equal(doc.querySelectorAll(".bm-wires path").length, wireCount);
    await act(async () => Simulate.pointerLeave(query(".bm-layout"), { pointerType: "mouse" }));
    assert.equal(query(".bm-point[hidden]"), null);
    archive.children = [{ id: "8", parentId: archive.id, title: "Item externo", url: "https://example.test/elsewhere" }];
    await act(async () => { bookmarks.onCreated.fire(); await settle(); });
    await act(async () => {
      Simulate.pointerMove(query('[data-bookmark-id="4"]'), { pointerType: "mouse", clientX: 140, clientY: 210 });
      await settle();
    });
    assert.ok(query('[data-bookmark-id="8"]').closest("[hidden]"));
    assert.equal(query('[data-bookmark-id="7"]').closest("[hidden]"), null);
    await act(async () => query('[data-bookmark-id="6"]').click());
    await act(async () => Simulate.pointerLeave(query(".bm-layout"), { pointerType: "mouse" }));
    assert.ok(query('[data-bookmark-id="8"]').closest("[hidden]"));
    assert.ok(query('[data-bookmark-id="3"]').closest("[hidden]"));
    assert.equal(query('[data-bookmark-id="7"]').closest("[hidden]"), null);
    await act(async () => key("Backspace"));
    assert.equal(query(".bm-trail [aria-current]").textContent, "Infraestrutura");
    assert.equal(query('[data-bookmark-id="3"]').closest("[hidden]"), null);
    await act(async () => key("Backspace"));
    assert.equal(query(".bm-trail [aria-current]").textContent, "Bookmark root");
    assert.equal(query(".bm-point[hidden]"), null);
    await act(async () => key("ArrowRight"));
    await act(async () => key("ArrowRight"));
    assert.equal(doc.activeElement.dataset.bookmarkId, "3");
    await act(async () => query(".bm-link-tools input").click());
    assert.equal(values["superBookmarkMap/private/3"], true);
    await act(async () => query('[data-bookmark-id="3"]').click());
    assert.match(query(".bm-notice").textContent, /private mode/);
    assert.equal(tabs.length, 0);
    assert.equal(windows.length, 0);
    privateAllowed = true;
    await act(async () => query('[data-bookmark-id="3"]').click());
    assert.equal(windows[0].incognito, true);
    assert.equal(windows[0].url, item.url);
    await act(async () => query(".bm-link-tools button").click());
    const name = query(".bm-editor input");
    await act(async () => { name.value = "Cloudflare DNS"; Simulate.change(name); await settle(); });
    assert.equal(item.title, "Cloudflare DNS");
    assert.equal(query('[data-bookmark-id="3"]').textContent, item.title);
    await act(async () => key("Escape"));
    assert.equal(query(".bm-editor").hidden, true);
    await act(async () => key("r"));
    assert.equal(query(".bm-trail [aria-current]").textContent, "Bookmark root");
    assert.equal(query(".bm-point[hidden]"), null);
    const frame = query(".bm-viewport");
    const canvas = query(".bm-canvas");
    Object.defineProperties(frame, { clientWidth: { value: 900 }, scrollWidth: { value: 2600 } });
    archive.children = Array.from({ length: 400 }, (_, index) => ({
      id: String(10 + index), parentId: archive.id, title: `Favorito ${index} · ${"Título longo ".repeat(12)}`, url: `https://example.test/${index}`,
    }));
    await act(async () => {
      bookmarks.onImportEnded.fire();
      frame.dispatchEvent(new w.Event("scroll"));
      await settle();
    });
    assert.equal(canvas.querySelectorAll(".bm-link").length, 402);
    assert.equal(canvas.querySelectorAll(".bm-point[hidden]").length, 0);
    assert.equal(canvas.style.getPropertyValue("--bm-fit"), "");
    await act(async () => query(".bm-pan-ahead").click());
    assert.ok(frame.scrollLeft > 0);
    await act(async () => key("r"));
    assert.equal(frame.scrollLeft, 0);
    assert.equal(query(".bm-canvas"), canvas);
    await act(async () => key("Escape"));
    assert.equal(query("dialog").open, false);
    assert.equal(bookmarks.onChanged.count(), 0);
  } finally {
    await act(async () => renderer.unmount());
    w.close();
    global.window = previous.window;
    global.document = previous.document;
    global.IS_REACT_ACT_ENVIRONMENT = previous.flag;
  }
});
