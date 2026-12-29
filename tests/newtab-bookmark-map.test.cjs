const { test } = require("node:test");
const assert = require("./helpers/dom-assert.cjs");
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
  // jsdom has no CSS transitions. The album fade case supplies its own animation.
  w.Element.prototype.getAnimations ??= () => [];
  w.HTMLCanvasElement.prototype.getContext = () => ({ measureText: title => ({ width: title.length * 8 }) });
  w.HTMLElement.prototype.attachEvent = w.HTMLElement.prototype.detachEvent = () => {};
  w.HTMLElement.prototype.scrollTo = function ({ left = 0, top = 0 }) {
    this.scrollLeft = Math.max(0, left);
    this.scrollTop = Math.max(0, top);
  };
  w.HTMLElement.prototype.scrollBy = function ({ left = 0, top = 0 }) {
    this.scrollTo({ left: this.scrollLeft + left, top: this.scrollTop + top });
  };
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; (this.querySelector("button") ?? this).focus(); };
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
    { id: "7", parentId: "6", title: "Referência", children: [
      { id: "9", parentId: "7", title: "Guia completo de configuração · " + "referência ".repeat(9), url: "https://example.test/guide" },
    ] },
  ] };
  const folder = { id: "4", parentId: "1", title: "Infraestrutura", children: [item, reference] };
  const overlapping = { id: "8", parentId: "1", title: "Título em segundo plano ".repeat(14), url: "https://example.test/overlap" };
  const tree = { id: "0", title: "", children: [{ id: "1", folderType: "bookmarks-bar", parentId: "0", title: "Barra", children: [folder, overlapping] }, archive] };
  const createdBookmarks = [];
  const removedBookmarks = [];
  let rejectCreate = false;
  let rejectRemove = false;
  let rejectMove = false;
  let rejectTree = false;
  let treeReads = 0, pendingNativeRead;
  let rejectUpdate = false;
  let pendingUpdate;
  let pendingNavigation;
  let movesBeforeFailure;
  const findBookmark = (id, node = tree) => node.id === id ? node :
    node.children?.map(child => findBookmark(id, child)).find(Boolean);
  const bookmarks = {
    onCreated: signal(), onRemoved: signal(), onMoved: signal(), onChanged: signal(), onChildrenReordered: signal(),
    onImportBegan: signal(), onImportEnded: signal(),
    getTree: async () => {
      treeReads++;
      if (pendingNativeRead) await pendingNativeRead;
      if (rejectTree) throw Error("Bookmark tree unavailable");
      return structuredClone([tree]);
    },
    get: async id => [structuredClone(findBookmark(id))],
    getChildren: async id => structuredClone(findBookmark(id).children),
    create: async change => {
      if (rejectCreate) throw Error("Write failed");
      assert.equal(change.parentId, folder.id);
      const created = change.url === undefined ? { id: "504", ...change, children: [] } : { id: "500", ...change };
      folder.children.splice(change.index ?? folder.children.length, 0, created);
      createdBookmarks.push(created);
      bookmarks.onCreated.fire(created.id, created);
      return structuredClone(created);
    },
    update: async (id, change) => {
      if (rejectUpdate) throw Error("Write failed");
      await pendingUpdate;
      const target = id === folder.id ? folder : item;
      assert.equal(id, target.id);
      Object.assign(target, change);
      bookmarks.onChanged.fire(id, change);
      return structuredClone(target);
    },
    move: async (id, { parentId, index }) => {
      if (rejectMove) throw Error("Move failed");
      if (movesBeforeFailure === 0) {
        movesBeforeFailure = undefined;
        throw Error("Move failed");
      }
      if (movesBeforeFailure !== undefined) movesBeforeFailure--;
      const node = findBookmark(id);
      const from = findBookmark(node.parentId).children;
      const to = findBookmark(parentId).children;
      const previous = from.indexOf(node);
      from.splice(previous, 1);
      to.splice(index - Number(from === to && previous < index), 0, node);
      node.parentId = parentId;
      bookmarks.onMoved.fire(id);
      return structuredClone(node);
    },
    remove: async id => {
      if (rejectRemove) throw Error("Removal failed");
      assert.equal(id, "500");
      removedBookmarks.push(["bookmark", id]);
      folder.children = folder.children.filter(node => node.id !== id);
      bookmarks.onRemoved.fire(id);
    },
    removeTree: async id => {
      assert.equal(id, folder.id);
      removedBookmarks.push(["folder", id]);
      const bar = tree.children[0];
      bar.children = bar.children.filter(node => node.id !== id);
      bookmarks.onRemoved.fire(id);
    },
  };
  const windows = [], tabs = [], newTabs = [], values = {};
  let privateAllowed = false;
  let rejectFolderPrivacy = false;
  let pendingPrivacyWrite;
  let rejectAutoOpen = false;
  let rejectFolderOrder = false;
  let rejectPointerSensitivity = false;
  let pendingSensitivityWrite;
  let pendingBlurWrite;
  const stylesKey = "superBookmarkMap/folderStyles";
  let rejectStyle = false, pendingStyle;
  const blurKey = "superBookmarkMap/appearance/blur";
  const pointerSensitivityKey = "superBookmarkMap/pointerSpeed";
  const autoOpenKey = "superBookmarkMap/openOnNewTab";
  const storage = {
    onChanged: signal(),
    local: {
      getKeys: async () => Object.keys(values),
      get: async keys => Object.fromEntries(keys.filter(key => key in values).map(key => [key, values[key]])),
      set: async changes => {
        if (stylesKey in changes) {
          await pendingStyle;
          if (rejectStyle) throw Error("Write failed");
        }
        if (blurKey in changes) await pendingBlurWrite;
        if ("superBookmarkMap/private/3" in changes) await pendingPrivacyWrite;
        if (rejectFolderPrivacy && changes["superBookmarkMap/private/4"]) throw Error("Write failed");
        if (pointerSensitivityKey in changes) {
          if (rejectPointerSensitivity) throw Error("Write failed");
          await pendingSensitivityWrite;
        }
        if (rejectAutoOpen && autoOpenKey in changes) throw Error("Write failed");
        if (rejectFolderOrder && "superBookmarkMap/order/4" in changes) throw Error("Write failed");
        Object.assign(values, changes);
        storage.onChanged.fire(Object.fromEntries(Object.entries(changes).map(([key, newValue]) => [key, { newValue }])), "local");
      },
      remove: async keys => { for (const key of [keys].flat()) {delete values[key]; storage.onChanged.fire({ [key]: {} }, "local");} },
    },
  };
  const browser = {
    storage, bookmarks,
    runtime: { getURL: path => `chrome-extension://test${path}` },
    extension: { isAllowedIncognitoAccess: async () => privateAllowed },
    windows: { create: async value => windows.push(value) },
    tabs: {
      getCurrent: async () => ({ id: 7 }),
      update: async (id, value) => {
        await pendingNavigation;
        return tabs.push([id, value]);
      },
      create: async value => newTabs.push(value),
    },
  };
  const spotify = { enabled: false, clientId: "", connected: false, session: "" };
  const spotifyListeners = new Set();
  const mocks = {
    react: React, "react-dom": ReactDOM, "webextension-polyfill": browser,
    "../../../contexts/ui": { UiContext: React.createContext({ settings: false }) },
    "../../../locales/ui": { t: text => text, iconLabel: text => text },
    "../../../ui": require("./newtab-ui-fixture.cjs"),
    "../../../views/shared": { Icon: ({ name, colour }) => React.createElement("i", { "data-icon": name, style: { color: colour } }) },
    "./spotify": {
      readSpotifySettings: async () => ({ ...spotify }),
      watchSpotifySettings(listener) {
        spotifyListeners.add(listener);
        return () => spotifyListeners.delete(listener);
      },
      async saveSpotifySetting(patch) {
        Object.assign(spotify, patch);
        spotifyListeners.forEach(listener => listener());
      },
      spotifyRedirect: () => "https://test.chromiumapp.org/spotify",
      validSpotifyClient: () => false,
    },
    "../../../../../ui/autosave": require("../ui/autosave"),
    "../../../../../ui/modal": require("../ui/modal"),
  };
  let reducedMotion = false;
  let nextFrame = 0;
  // Keep the page's backdrop scheduler independent of the camera VM clock.
  const backdropFrames = new Map();
  w.requestAnimationFrame = callback => {
    backdropFrames.set(++nextFrame, callback);
    return nextFrame;
  };
  w.cancelAnimationFrame = id => backdropFrames.delete(id);
  const stepBackdrop = () => {
    const pending = [...backdropFrames.values()];
    backdropFrames.clear();
    pending.forEach(callback => callback());
  };
  const animationFrames = new Map();
  const stepCameraAnimation = () => {
    const pending = [...animationFrames.values()];
    animationFrames.clear();
    pending.forEach(callback => callback());
  };
  const source = path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap");
  const modules = new Map();
  const requests = [];
  const cached = new Map();
  let offline = false;
  let pendingTree, githubFailure;
  const repoFiles = ["10.md", "2.md", "a.txt"];
  function load(name) {
    const file = path.join(source, name);
    if (modules.has(file)) return modules.get(file);
    const exports = {};
    modules.set(file, exports);
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
    }).outputText, {
      exports, document: doc, URL, navigator: w.navigator, CSS: { escape: value => value }, setTimeout, clearTimeout,
      window: w, localStorage: w.localStorage, AbortController: w.AbortController, crypto, TextEncoder, TextDecoder, indexedDB: require("fake-indexeddb").indexedDB,
      caches: { open: async () => ({
        put: async (url, value) => cached.set(url, value),
        match: async url => cached.get(url)?.clone(),
      }) },
      fetch: async (url, options) => {
        requests.push({ url, options });
        if (offline) throw Error("offline");
        if (githubFailure) return new Response("sensitive response", githubFailure);
        if (pendingTree && url.includes("/trees/")) await pendingTree;
        return url.includes("/trees/") ? Response.json({ tree: repoFiles.map((path, i) =>
          ({ path: "Arc/" + path, type: "blob", sha: String(i).repeat(40) })) }) :
          new Response("# Chapter\n\nHello[^1]\n\n[^1]: Note\n\n<script>alert(1)</script>");
      },
      matchMedia: () => ({ get matches() { return reducedMotion; } }), ResizeObserver: class { observe() {} disconnect() {} },
      requestAnimationFrame(callback) {
        animationFrames.set(++nextFrame, callback);
        return nextFrame;
      },
      cancelAnimationFrame: id => animationFrames.delete(id),
      require(id) {
        if (id === "markdown-it" || id === "markdown-it-footnote") return require("../newtab/node_modules/" + id);
        if (id === "../../../../../credential-vault.cjs") return require("../credential-vault.cjs");
        if (id in mocks) return mocks[id];
        if (id.endsWith(".css")) return {};
        if (id.startsWith("./")) {
          const name = id.slice(2);
          const local = [`${name}.ts`, `${name}.tsx`].find(candidate => fs.existsSync(path.join(source, candidate)));
          if (local) return load(local);
        }
        throw Error(id);
      },
    }, { filename: file });
    return exports;
  }
  const { default: widget, BookmarkMapProvider, BookmarkMapSetting } = load("BookmarkMap.tsx");
  const renderer = createRoot(doc.getElementById("root"));
  const query = selector => doc.querySelector(selector);
  const key = (value, modifiers) => doc.activeElement.dispatchEvent(new w.KeyboardEvent("keydown", {
    key: value, bubbles: true, cancelable: true, ...modifiers,
  }));
  const settle = () => new Promise(resolve => setTimeout(resolve, 115));
  const auxClick = (element, button = 1) => element.dispatchEvent(new w.MouseEvent("auxclick", {
    button, bubbles: true, cancelable: true,
  }));
  const renderPage = (page, withWidget) => renderer.render(React.createElement(
    React.StrictMode, null, React.createElement(BookmarkMapProvider, { key: page },
      React.createElement("div", { className: "Dashboard" }, React.createElement("div", { className: "Background fullscreen" })),
      withWidget && React.createElement(widget), React.createElement(BookmarkMapSetting)),
  ));
  try {
    await act(async () => renderPage(1, true));
    assert.equal(query("dialog").open, false);
    await act(async () => query(".bm-trigger").click());
    assert.equal(query("dialog").open, true);
    const githubButton = query(".bm-library-trigger .bm-icon-button");
    assert.equal(githubButton.textContent, "");
    assert.ok(githubButton.querySelector('[data-icon="github"]'));
    assert.ok(githubButton.getAttribute("aria-label"));
    const openLibrary = () => act(async () => query('.bm-dialog button[aria-label="GitHub library"]').click());
    const openRepo = async (repo, token) => {
      await openLibrary();
      await act(async () => query(".gh-add").click());
      await act(async () => {
        const input = query(".gh-shelf form input");
        input.value = repo;
        Simulate.change(input);
      });
      query(".gh-shelf input[type=password]").value = token;
      await act(async () => query(".gh-buttons .ui-button-secondary").click());
      assert.equal(query(".gh-library"), null);
      assert.equal(doc.querySelectorAll(".bm-library-trigger button").length, 1);
      const back = query(".bm-library-trigger .bm-icon-button");
      assert.equal(back.textContent, "");
      assert.equal(back.getAttribute("aria-label"), "Back to map");
      assert.ok(back.querySelector('[data-icon="arrow-left"]'));
      assert.ok(query('.bm-header-actions button[aria-label="GitHub library"]'));
      assert.equal(query(".bm-origin button").textContent, repo.includes("public") ? "user/public" : "user/book");
      const folder = query('[data-bookmark-id="repo/Arc"]');
      if (folder.getAttribute("aria-expanded") !== "true") await act(async () => folder.click());
      assert.equal(query(".bm-node-tools, .bm-folder-menu"), null);
      assert.equal(query(".bm-link span").textContent, "2.md");
      await act(async () => query(".bm-link").click());
    };
    const backToMap = async () => {
      await act(async () => { query(".gh-library").dispatchEvent(new w.Event("cancel", { cancelable: true })); });
      assert.equal(query(".gh-reader"), null);
      assert.ok(query('[data-bookmark-id="repo/Arc/2.md"]'));
    };
    w.localStorage.setItem("bm.github.style", JSON.stringify({width:1000, size:16, spacing:1.8, theme:"map", step:"line"}));
    await openRepo("https://github.com/user/book.git", "test-secret");
    assert.equal(query(".gh-reader strong").lastChild.textContent, "2.md");
    assert.equal(query(".gh-reader article h1").textContent, "Chapter");
    assert.match(query(".gh-reader .footnotes").textContent, /Note/);
    assert.equal(query(".gh-reader script"), null);
    assert.match(query(".gh-stats").textContent, /words/);
    assert.match(query(".gh-stats").textContent, /characters/);
    const preferences = () => query('.gh-reader [aria-label="Reading preferences"]');
    await act(async () => preferences().click());
    const scrollStep = () => query('.gh-options [aria-label="Mouse wheel"]');
    assert.equal(scrollStep().value, "line");
    const proportional = () => query('.gh-options [role="switch"]');
    assert.equal(proportional().checked, false);
    assert.equal(query(".gh-reader article").style.maxWidth, "1000px");
    await act(async () => proportional().click());
    assert.equal(query(".gh-reader article").style.maxWidth, "60ch");
    await act(async () => proportional().click());
    assert.equal(query(".gh-reader article").style.maxWidth, "1000px");
    await act(async () => {
      scrollStep().value = "paragraph";
      Simulate.change(scrollStep());
    });
    assert.equal(JSON.parse(w.localStorage.getItem("bm.github.style")).step, "paragraph");
    await act(async () => preferences().click());
    assert.equal(requests.length, 2);
    assert.ok(requests.every(({ url, options }) => url.startsWith("https://api.github.com/repos/user/book/git/") &&
      options.headers.Authorization === "Bearer test-secret"));
    assert.equal(cached.size, 0);
    assert.ok(!JSON.stringify(w.localStorage).includes("test-secret"));
    await act(async () => query(".gh-details").click());
    assert.doesNotMatch(query(".gh-stats").textContent, /words|characters/);
    assert.ok(query(".gh-stats progress"));
    await act(async () => query(".gh-immersive").click());
    assert.equal(query(".gh-reader").dataset.immersive,"true");
    await act(async () => query(".gh-immersive").dispatchEvent(new w.KeyboardEvent("keydown", {key:"Escape", bubbles:true})));
    assert.equal(query(".gh-reader").dataset.immersive,"false");
    assert.equal(doc.activeElement,query(".gh-immersive"));
    await act(async () => query(".gh-reader footer button:last-child").click());
    assert.equal(query(".gh-reader strong").lastChild.textContent, "10.md");
    assert.equal(query(".gh-reader").dataset.compact,"true");
    assert.equal(query(".gh-reader article").style.maxWidth,"1000px");
    await act(async () => preferences().click());
    assert.equal(scrollStep().value, "paragraph");
    await act(async () => preferences().click());
    await backToMap();
    await act(async () => query(".bm-search-trigger").click());
    await act(async () => {
      const field = query(".bm-search input");
      field.value = "10.md";
      Simulate.change(field);
    });
    assert.equal(doc.querySelectorAll(".bm-search [role=option]").length, 1);
    await act(async () => key("Escape"));
    await openLibrary();
    const refreshRepo = () => query('.gh-repo-summary button[aria-label="Refresh repository"]');
    const chapterSearch = () => query('[aria-label="Search chapters"]');
    await act(async () => {
      chapterSearch().value = "11.md";
      Simulate.change(chapterSearch());
    });
    repoFiles.push("11.md");
    await act(async () => refreshRepo().click());
    assert.match(requests.at(-1).url, /trees\/HEAD/);
    assert.equal(requests.at(-1).options.headers.Authorization,"Bearer test-secret");
    assert.equal(chapterSearch().value,"11.md");
    assert.equal(query(".gh-shelf nav").textContent.includes("11.md"),true);
    assert.match(query(".gh-repo-summary").textContent,/3 Markdown/);
    assert.match(query(".gh-shelf [role=status]").textContent,/up to date/);
    repoFiles.pop();
    await act(async () => query(".gh-shelf > button").click());
    assert.equal(query(".gh-reader strong").lastChild.textContent, "10.md");
    await backToMap();
    await openRepo("user/public", "");
    assert.equal(requests.at(-1).options.headers.Authorization, undefined);
    assert.equal(cached.size, 2);
    await backToMap();
    offline = true;
    await openRepo("user/public", "");
    assert.match(query(".gh-reader footer").textContent, /Offline/);
    await backToMap();
    await openLibrary();
    await act(async () => refreshRepo().click());
    assert.match(query(".gh-error").textContent,/Offline/);
    assert.match(query(".gh-repo-summary").textContent,/2 Markdown/);
    await backToMap();
    await act(async () => query(".bm-library-trigger button").click());
    assert.ok(query('.bm-library-trigger [data-icon="github"]'));
    assert.equal(query('.bm-header-actions button[aria-label="GitHub library"]'), null);
    assert.ok(query('[data-bookmark-id="0"]'));
    assert.equal(query(".gh-library"), null);
    assert.equal(query(".bm-dialog").open, true);
    assert.equal(query(".bm-search input"), null);
    offline = false;
    await openLibrary();
    await act(async () => query(".gh-add").click());
    await act(async () => {
      const field = query(".gh-shelf form input");
      field.value = "user/saved";
      Simulate.change(field);
    });
    query(".gh-shelf input[type=password]").value = "dummy-test-only";
    await act(async () => {
      Simulate.submit(query(".gh-shelf form"));
      // IndexedDB and vault writes may finish on separate event loop turns.
      const deadline = Date.now() + 5000;
      while (!values["bm.github.user/saved:repository"] && Date.now() < deadline) await settle();
    });
    assert.equal(query(".gh-notice"),null);
    assert.equal(values["bm.github.user/saved:repository"].name,"saved");
    assert.equal(values["githubVault:user/saved"].iv.length,12);
    assert.ok(!JSON.stringify(values).includes("dummy-test-only"));
    assert.ok(!JSON.stringify(w.localStorage).includes("dummy-test-only"));
    await act(async () => query(".gh-star").click());
    assert.equal(values["bm.github.user/saved:repository"].favorite,true);
    await act(async () => query(".gh-row button[aria-expanded]").click());
    await act(async () => query(".gh-menu button").click());
    assert.equal(query(".gh-shelf form [type=submit]"), null);
    await act(async () => {
      const field = query(".gh-shelf form input:not([readonly])");
      for (const value of ["Book","My book"]) {field.value=value; Simulate.change(field);}
      await settle();
    });
    assert.equal(values["bm.github.user/saved:repository"].name,"My book");
    assert.equal(values["bm.github.user/saved:repository"].favorite,true);
    const persist = storage.local.set;
    storage.local.set = async patch => {
      if ("bm.github.user/saved:repository" in patch) throw Error("Write failed");
      return persist(patch);
    };
    const displayName = query(".gh-shelf form input:not([readonly])");
    await act(async () => {displayName.value="Retry title"; Simulate.change(displayName); await settle();});
    assert.equal(displayName.value,"Retry title");
    assert.equal(values["bm.github.user/saved:repository"].name,"My book");
    storage.local.set = persist;
    await act(async () => {query(".gh-shelf form [role=alert]").click(); await settle();});
    assert.equal(values["bm.github.user/saved:repository"].name,"Retry title");
    assert.equal(query(".gh-shelf form [role=alert]"),null);
    await act(async () => {query(".gh-shelf form header button").click(); await settle();});
    const savedKey = "githubVault:user/saved";
    const expired = values[savedKey];
    const submitToken = async value => {
      query(".gh-credential input").value = value;
      await act(async () => Simulate.submit(query(".gh-credential")));
      await act(settle);
    };
    githubFailure = {status:401};
    await act(async () => {query(".gh-open").click(); await settle();});
    assert.equal(query(".gh-error button").textContent,"Update credential");
    assert.doesNotMatch(query(".gh-error").textContent,/sensitive response/);
    await act(async () => query(".gh-error button").click());
    assert.equal(query(".gh-credential input").value,"");
    await submitToken("invalid-token");
    assert.equal(values[savedKey],expired);
    assert.match(query(".gh-shelf [role=alert]").textContent,/rejected/);
    await act(async () => query(".gh-credential button").click());
    assert.equal(values[savedKey],expired);
    githubFailure = {status:403,headers:{"X-RateLimit-Remaining":"0"}};
    await act(async () => {query(".gh-open").click(); await settle();});
    assert.equal(query(".gh-error button").textContent,"Try again");
    assert.match(query(".gh-error").textContent,/request limit/);
    githubFailure = {status:403};
    await act(async () => query(".gh-error button").click());
    assert.match(query(".gh-error").textContent,/permissions/);
    await act(async () => query(".gh-error button").click());
    githubFailure = undefined;
    await submitToken("renewed-test-only");
    assert.equal(query(".gh-library")?.textContent,undefined);
    assert.notEqual(values[savedKey],expired);
    assert.equal(values["bm.github.user/saved:repository"].favorite,true);
    assert.equal(requests.at(-1).options.headers.Authorization,"Bearer renewed-test-only");
    const renewed = values[savedKey];
    await act(async () => storage.onChanged.fire({[savedKey]:{newValue:renewed}}, "local"));
    const arc = query('[data-bookmark-id="repo/Arc"]');
    if (arc.getAttribute("aria-expanded") !== "true") await act(async () => arc.click());
    githubFailure = {status:401};
    await act(async () => query(".bm-link").click());
    assert.equal(query(".gh-reader .gh-error button").textContent,"Update credential");
    await act(async () => query(".gh-error button").click());
    githubFailure = undefined;
    await submitToken("reader-test-only");
    assert.equal(query(".gh-reader strong").lastChild.textContent,"2.md");
    assert.equal(requests.at(-1).options.headers.Authorization,"Bearer reader-test-only");
    assert.ok(!/reader-test-only|renewed-test-only/.test(JSON.stringify([values,w.localStorage])));
    await backToMap();
    await act(async () => storage.local.set({[savedKey]:expired}));
    await openLibrary();
    await act(async () => query(".gh-library").dispatchEvent(new w.Event("cancel",{cancelable:true})));
    await openLibrary();
    await act(async () => {query(".gh-open").click(); await settle();});
    assert.equal(requests.at(-1).options.headers.Authorization,"Bearer dummy-test-only");
    assert.equal(query(".gh-library"),null);
    // Another tab can forget the saved credential while this one is reading.
    const vaultKey = "githubVault:user/saved";
    const sealed = values[vaultKey];
    const branch = query('[data-bookmark-id="repo/Arc"]');
    if (branch.getAttribute("aria-expanded") !== "true") await act(async () => branch.click());
    await act(async () => query(".bm-link").click());
    const reading = requests.at(-1);
    assert.equal(reading.options.headers.Authorization, "Bearer dummy-test-only");
    await act(async () => storage.onChanged.fire({"githubVault:other/book": {}}, "local"));
    assert.ok(query(".gh-reader"));
    await act(async () => storage.local.remove(vaultKey));
    assert.equal(query(".gh-reader"), null);
    assert.ok(query('[data-bookmark-id="0"]'));
    assert.equal(reading.options.signal.aborted, true);
    await act(async () => storage.local.set({[vaultKey]: sealed}));
    await openLibrary();
    let releaseTree;
    pendingTree = new Promise(resolve => { releaseTree = resolve; });
    await act(async () => {query(".gh-open").click(); await settle();});
    const loading = requests.at(-1);
    assert.match(loading.url, /\/trees\//);
    assert.equal(loading.options.signal.aborted, false);
    await act(async () => {
      await storage.local.remove(vaultKey);
      assert.equal(loading.options.signal.aborted, true);
      releaseTree();
    });
    assert.ok(query('[data-bookmark-id="0"]'));
    assert.equal(query(".gh-access").textContent, "Token required");
    await act(async () => storage.local.set({[vaultKey]: sealed}));
    await act(async () => {query(".gh-open").click(); await settle();});
    assert.equal(query(".gh-library"), null);
    const metadataKey = "bm.github.user/saved:repository";
    const metadata = values[metadataKey];
    await act(async () => storage.local.remove(metadataKey));
    assert.ok(query('[data-bookmark-id="0"]'));
    await act(async () => storage.local.set({[metadataKey]: metadata}));
    await openLibrary();
    await act(async () => query(".gh-row button[aria-expanded]").click());
    await act(async () => query(".gh-menu button:nth-child(2)").click());
    await act(async () => query(".gh-menu button:last-child").click());
    assert.equal(values["githubVault:user/saved"],undefined);
    assert.equal(query(".gh-access").textContent,"Token required");
    await act(async () => query(".gh-row button[aria-expanded]").click());
    await act(async () => query(".gh-menu button:last-child").click());
    await act(async () => query(".gh-menu button:last-child").click());
    assert.equal(values["bm.github.user/saved:repository"],undefined);
    await act(async () => query(".gh-library").dispatchEvent(new w.Event("cancel",{cancelable:true})));
    const wallpaper = query(".Dashboard > .Background");
    const backgroundEffects = query(".bm-background-effects");
    assert.equal(backgroundEffects.dataset.active, "true");
    const wallpaperOffset = () => [
      wallpaper.style.getPropertyValue("--bm-background-x"),
      wallpaper.style.getPropertyValue("--bm-background-y"),
    ];
    const pointAtCorner = (pointerType, clientX = w.innerWidth) => {
      const event = new w.MouseEvent("pointermove", { clientX, clientY: 0 });
      Object.defineProperty(event, "pointerType", { value: pointerType });
      query(".bm-header button").dispatchEvent(event);
    };
    await act(async () => pointAtCorner("touch"));
    assert.deepEqual(wallpaperOffset(), ["", ""]);
    assert.equal(backdropFrames.size, 0);
    await act(async () => {
      pointAtCorner("mouse", 0);
      pointAtCorner("mouse");
    });
    assert.equal(backdropFrames.size, 1);
    assert.deepEqual(wallpaperOffset(), ["", ""]);
    const artworkViewer = doc.createElement("dialog");
    artworkViewer.className = "bm-spotify-viewer";
    query(".bm-dialog").append(artworkViewer);
    await act(async () => stepBackdrop());
    assert.deepEqual(wallpaperOffset(), ["2%", "-2%"]);
    assert.equal(query(".bm-dialog").style.getPropertyValue("--bm-background-x"), "");
    assert.equal(artworkViewer.style.getPropertyValue("--bm-background-x"), "2%");
    await act(async () => pointAtCorner("mouse", 0));
    await act(async () => query("dialog").dispatchEvent(new w.Event("pointerleave")));
    assert.deepEqual(wallpaperOffset(), ["", ""]);
    assert.equal(backdropFrames.size, 0);
    assert.equal(artworkViewer.style.getPropertyValue("--bm-background-x"), "");
    artworkViewer.remove();
    await act(async () => {
      pointAtCorner("mouse");
      w.dispatchEvent(new w.Event("blur"));
      stepBackdrop();
    });
    assert.deepEqual(wallpaperOffset(), ["", ""]);
    reducedMotion = true;
    await act(async () => pointAtCorner("mouse"));
    assert.equal(backdropFrames.size, 0);
    assert.deepEqual(wallpaperOffset(), ["", ""]);
    reducedMotion = false;
    const node = id => query(`[data-bookmark-id="${id}"]`);
    const current = () => query(".bm-trail [aria-current]").textContent;
    const search = () => query(".bm-search input");
    const searchFor = async text => act(async () => { search().value = text; Simulate.change(search()); });
    const edgeButtons = ".bm-pan-ahead, .bm-pan-back, .bm-home-edge";
    assert.equal(node("1"), null);
    assert.ok(node("2"));
    assert.ok(node("4"));
    assert.equal(node("3"), null);
    assert.equal(query(edgeButtons), null);
    assert.equal(bookmarks.onChanged.count(), 1);
    const folderConfirmation = () => query("dialog.ui-confirmation");
    const backgroundTabs = links => links.map(url => ({ url, active: false }));
    const takeNewTabs = () => newTabs.splice(0).map(tab => ({ ...tab }));

    const checkCount = (id, count) => {
      const button = node(id);
      assert.equal(button.querySelector(".bm-link-count").textContent, String(count));
      const label = `${findBookmark(id).title} · ${count} ${count === 1 ? "link" : "links"} in this folder and its subfolders`;
      assert.equal(button.title, label + " · Ctrl + click or Ctrl + Enter to keep other folders open");
      assert.equal(button.getAttribute("aria-keyshortcuts"), id === "2" ? "Control+Enter" : "Control+Enter M");
      assert.equal(button.getAttribute("aria-label"), label);
    };
    checkCount("2", 0);
    checkCount("4", 2);
    assert.equal(node("8").querySelector(".bm-link-count"), null);
    await act(async () => node("4").click());
    checkCount("6", 1);
    // Simulate native events from another tab, including repeated URLs.
    const duplicate = (id, parentId) => ({ ...item, id, parentId });
    folder.children.push(duplicate("a", "4"));
    reference.children.push(duplicate("b", "6"), duplicate("c", "6"));
    await act(async () => { bookmarks.onCreated.fire("c"); await settle(); });
    checkCount("4", 5);
    checkCount("6", 3);
    assert.equal(node("b"), null);
    const locate = () => query(".bm-locate");
    const match = id => node(id).closest(".bm-point").dataset.match;
    await act(async () => node("3").focus());
    await act(async () => key("f"));
    await searchFor("CLOUDFLARE www");
    assert.equal(match("3"), "selected");
    assert.equal(match("a"), "match");
    assert.equal(locate().closest("[role=listbox]"), null);
    await act(async () => {
      Simulate.pointerMove(doc.querySelectorAll(".bm-search [role=option]")[1], { pointerType: "mouse" });
      await new Promise(resolve => setTimeout(resolve, 220));
    });
    assert.equal(match("a"), "selected");
    await searchFor("");
    assert.equal(query("[data-match]"), null);
    assert.equal(locate(), null);
    await searchFor("cloudflare");
    await act(async () => key("ArrowUp"));
    assert.equal(query('.bm-search [aria-selected="true"]').textContent, "Search Google for «cloudflare»");
    assert.equal(locate(), null);
    await act(async () => key("ArrowUp"));
    const selectedOption = () => query('.bm-search [aria-selected="true"]');
    assert.match(selectedOption().textContent, /Documentação/);
    assert.equal(node("b"), null);
    assert.ok(node("6").closest("[data-active-path]"));
    await act(async () => key("Escape"));
    assert.equal(doc.activeElement, node("3"));
    assert.equal(node("b"), null);
    await act(async () => key("f"));
    await searchFor("cloudflare");
    await act(async () => key("ArrowUp"));
    await act(async () => key("ArrowUp"));
    await act(async () => key("ArrowUp"));
    await act(async () => { await bookmarks.move("c", { parentId: "4", index: 3 }); await settle(); });
    assert.match(selectedOption().textContent, /Documentação/);
    checkCount("4", 5);
    checkCount("6", 2);
    reference.children.pop();
    folder.children.splice(2);
    await act(async () => { bookmarks.onRemoved.fire("b"); await settle(); });
    assert.equal(match("3"), "selected");
    assert.equal(search().getAttribute("aria-activedescendant"), selectedOption().id);
    await act(async () => key("Escape"));
    checkCount("4", 2);
    checkCount("6", 1);
    archive.children = Array.from({ length: 1234 }, (_, i) => duplicate("bulk-" + i, "2"));
    const readsBeforeImport = treeReads;
    await act(async () => {
      bookmarks.onChanged.fire("2");
      bookmarks.onImportBegan.fire();
      for (const node of archive.children) bookmarks.onCreated.fire(node.id, node);
      await settle();
    });
    assert.equal(treeReads, readsBeforeImport);
    await act(async () => { bookmarks.onImportEnded.fire(); await settle(); });
    assert.equal(treeReads, readsBeforeImport + 1);
    checkCount("2", 1234);
    archive.children = [];
    await act(async () => { bookmarks.onRemoved.fire("bulk-0"); await settle(); });
    checkCount("2", 0);
    const originalUrl = item.url;
    // Hold getTree until the stale click has been checked, even on slow runners.
    let releaseNativeRead;
    pendingNativeRead = new Promise(resolve => { releaseNativeRead = resolve; });
    item.url = "https://example.test/updated";
    await act(async () => { bookmarks.onChanged.fire(item.id, { url: item.url }); node("3").click(); });
    assert.match(query(".bm-notice").textContent, /Loading bookmarks/);
    assert.equal(tabs.length, 0);
    await act(async () => {
      releaseNativeRead();
      pendingNativeRead = undefined;
      await settle();
    });
    assert.equal(tabs.pop()[1].url, item.url);
    await act(async () => w.dispatchEvent(new w.Event("pagehide")));
    item.url = originalUrl;
    await act(async () => { bookmarks.onChanged.fire(item.id, { url: item.url }); await settle(); });

    await act(async () => pointAtCorner("mouse"));
    await act(async () => stepBackdrop());
    assert.deepEqual(wallpaperOffset(), ["2%", "-2%"]);
    await act(async () => pointAtCorner("mouse", 0));
    const fadingAlbum = wallpaper.querySelector(".bm-spotify-backdrop");
    assert.equal(fadingAlbum.dataset.visible, "false");
    fadingAlbum.style.opacity = "0.4";
    let finishAlbumFade;
    const albumFade = new Promise(resolve => { finishAlbumFade = resolve; });
    fadingAlbum.getAnimations = () => [{ transitionProperty: "opacity", finished: albumFade }];
    await act(async () => query('.bm-header button[aria-label="Close"]').click());
    assert.equal(query("dialog").open, false);
    assert.equal(backdropFrames.size, 0);
    assert.deepEqual(wallpaperOffset(), ["2%", "-2%"]);
    assert.equal(backgroundEffects.dataset.active, "true");
    await act(async () => {
      fadingAlbum.style.removeProperty("opacity");
      finishAlbumFade();
    });
    assert.deepEqual(wallpaperOffset(), ["", ""]);
    assert.equal(backgroundEffects.dataset.active, "false");
    values["superBookmarkMap/private/3"] = true;
    rejectTree = true;
    await act(async () => query(".bm-trigger").click());
    assert.equal(backgroundEffects.dataset.active, "true");
    await act(async () => node("4").click());
    assert.match(query(".bm-notice").textContent, /Could not load bookmarks/);
    await act(async () => node("3").click());
    await act(async () => auxClick(node("4")));
    assert.equal(tabs.length + windows.length + newTabs.length, 0);
    rejectTree = false;
    await act(async () => query(".bm-notice button").click());
    await act(async () => node("3").click());
    assert.match(query(".bm-notice").textContent, /private mode/);
    await act(async () => key("r"));
    await act(async () => key("f"));
    await searchFor("cloudflare");
    assert.equal(node("3"), null);
    await act(async () => locate().click());
    assert.equal(search(), null);
    assert.equal(doc.activeElement, node("3"));
    assert.equal(match("3"), "selected");
    assert.ok(node("4").closest("[data-active-path]"));
    assert.equal(query(".bm-notice"), null);
    assert.equal(tabs.length + windows.length + newTabs.length, 0);
    await act(async () => key("ArrowDown"));
    assert.equal(query("[data-match]"), null);
    const readsBeforePrivacy = treeReads;
    delete values["superBookmarkMap/private/3"];
    await act(async () => { storage.onChanged.fire({ "superBookmarkMap/private/3": {} }, "local"); await settle(); });
    assert.equal(treeReads, readsBeforePrivacy);
    await act(async () => key("r"));

    await act(async () => auxClick(node("2")));
    assert.match(query(".bm-notice").textContent, /No links to open/);
    assert.equal(newTabs.length, 0);
    assert.equal(node("4").dispatchEvent(new w.MouseEvent("mousedown", {
      button: 1, bubbles: true, cancelable: true,
    })), false);
    await act(async () => auxClick(node("4")));
    assert.deepEqual(takeNewTabs(), backgroundTabs([item.url]));
    assert.equal(folderConfirmation(), null);
    assert.equal(current(), "Bookmark root");

    await act(async () => key("f"));
    await searchFor("infraestrutura");
    await act(async () => auxClick(query('.bm-search [aria-selected="true"]')));
    assert.deepEqual(takeNewTabs(), backgroundTabs([item.url]));
    assert.equal(doc.activeElement, search());
    await act(async () => key("Escape"));
    await act(async () => key("c"));
    assert.equal(search(), null);
    await act(async () => key("f"));
    assert.equal(doc.activeElement, search());
    assert.equal(search().value, "");
    await searchFor("referencia");
    const matches = [...doc.querySelectorAll(".bm-search [role=option] strong")];
    assert.deepEqual(matches.map(match => match.textContent), [reference.children[0].children[0].title, "Referência", "Search Google for «referencia»"]);
    await act(async () => { key("r"); key("f"); });
    assert.equal(doc.activeElement, search());
    const result = query('.bm-search [aria-selected="true"]');
    assert.match(result.textContent, /Infraestrutura › Documentação › Referência/);
    assert.equal(node("9"), null);
    await act(async () => auxClick(result));
    assert.deepEqual({ ...newTabs.pop() }, { url: "https://example.test/guide", active: false });
    assert.equal(tabs.length, 0);
    assert.equal(doc.activeElement, search());
    const redirect = () => query(".bm-redirect");
    assert.equal(redirect(), null);
    const countsKey = "superBookmarkMap/openCounts";
    assert.equal(values[countsKey]["9"], 1);
    let rejectNavigation;
    pendingNavigation = new Promise((resolve, reject) => { rejectNavigation = reject; });
    await act(async () => result.click());
    assert.equal(redirect().open, true);
    assert.equal(redirect().querySelector("[role=status]").textContent, "Redirecting…");
    await act(async () => { key("f"); key("Escape"); });
    assert.equal(query(".bm-dialog").open, true);
    assert.equal(redirect().open, true);
    assert.equal(search(), null);
    assert.equal(tabs.length, 0);
    await act(async () => rejectNavigation(Error("Navigation failed")));
    assert.equal(values[countsKey]["9"], 1);
    assert.equal(redirect(), null);
    assert.match(query(".bm-notice").textContent, /Could not open this bookmark/);
    await act(async () => key("f"));
    await searchFor("guia completo");
    let completeNavigation;
    pendingNavigation = new Promise(resolve => { completeNavigation = resolve; });
    await act(async () => { bookmarks.onChanged.fire("9", {}); key("Enter"); });
    assert.equal(redirect(), null);
    assert.ok(search());
    await act(async () => settle());
    assert.equal(redirect().open, true);
    await act(async () => completeNavigation());
    assert.equal(values[countsKey]["9"], 2);
    pendingNavigation = undefined;
    assert.equal(redirect().open, true);
    assert.equal(tabs.pop()[1].url, "https://example.test/guide");
    await act(async () => w.dispatchEvent(new w.Event("pagehide")));
    assert.equal(redirect(), null);
    assert.equal(search(), null);
    await act(async () => key("r"));
    await act(async () => query(".bm-search-trigger").click());
    await searchFor("nenhum resultado");
    assert.equal(locate(), null);
    assert.equal(selectedOption().textContent, "Search Google for «nenhum resultado»");
    const mapFrame = query(".bm-viewport");
    const camera = () => [mapFrame.scrollLeft, mapFrame.scrollTop];
    let home = camera();
    const panCamera = () => mapFrame.scrollBy({ left: 80, top: 60 });
    const beforeSearchReturn = camera();
    panCamera();
    assert.notDeepEqual(camera(), beforeSearchReturn);
    await act(async () => key("Escape"));
    assert.equal(query("dialog").open, true);
    assert.equal(search(), null);
    assert.deepEqual(camera(), beforeSearchReturn);
    await act(async () => query(".bm-search-trigger").click());
    await act(async () => query(".bm-canvas").click());
    assert.equal(search(), null);
    assert.deepEqual(camera(), beforeSearchReturn);
    await act(async () => node("4").click());
    const folderHome = camera();
    panCamera();
    const beforeTabReturn = camera();
    Object.defineProperty(doc, "visibilityState", { configurable: true, value: "hidden" });
    await act(async () => doc.dispatchEvent(new w.Event("visibilitychange")));
    assert.notDeepEqual(camera(), folderHome);
    Object.defineProperty(doc, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => doc.dispatchEvent(new w.Event("visibilitychange")));
    assert.deepEqual(camera(), beforeTabReturn);
    assert.equal(current(), folder.title);
    await act(async () => w.dispatchEvent(new w.Event("focus")));
    assert.deepEqual(camera(), beforeTabReturn);
    await act(async () => key("r"));
    assert.deepEqual(camera(), home);
    const pointerAt = (target, clientX, clientY) => act(async () => {
      Simulate.pointerMove(target, { pointerType: "mouse", clientX, clientY });
    });
    const background = query(".bm-canvas");
    Object.defineProperties(mapFrame, {
      clientWidth: { configurable: true, value: 800 },
      clientHeight: { configurable: true, value: 600 },
      scrollWidth: { configurable: true, value: 1600 },
      scrollHeight: { configurable: true, value: 1200 },
    });
    mapFrame.getBoundingClientRect = () => ({ left: 0, top: 50, width: 800, height: 600 });
    mapFrame.scrollTo({ left: 300, top: 250 });
    const finishCameraAnimation = () => {
      for (let step = 0; step < 40 && animationFrames.size; step++) stepCameraAnimation();
      assert.equal(animationFrames.size, 0);
    };
    const dialog = query("dialog");
    const acrossPageBoundary = (name, x, y) => {
      const event = new w.MouseEvent(name, { clientX: x, clientY: y });
      Object.defineProperty(event, "pointerType", { value: "mouse" });
      return act(async () => dialog.dispatchEvent(event));
    };
    const settingsToggle = () => query('.bm-header button[aria-label="Bookmark map settings"]');
    const settingsPanel = () => query(".bm-settings-panel");
    const sensitivitySlider = () => settingsPanel().querySelector("input");
    const adjustSensitivity = speed => act(async () => {
      sensitivitySlider().value = speed;
      Simulate.change(sensitivitySlider());
    });
    assert.equal(settingsPanel().hidden, true);
    await act(async () => settingsToggle().click());
    assert.equal(settingsToggle().getAttribute("aria-expanded"), "true");
    assert.equal(sensitivitySlider().value, "100");
    assert.equal(sensitivitySlider().getAttribute("aria-valuetext"), "100%");
    const appearance = () => settingsPanel().querySelector(".bm-map-appearance");
    const [blurSlider, opacitySlider] = appearance().querySelectorAll('[type="range"]');
    const hideWidgets = appearance().querySelector('[type="checkbox"]');
    assert.equal(backgroundEffects.style.getPropertyValue("--bm-background-blur"), "6px");
    assert.equal(backgroundEffects.style.getPropertyValue("--bm-background-opacity"), "71%");
    let finishBlurWrite;
    pendingBlurWrite = new Promise(resolve => { finishBlurWrite = resolve; });
    await act(async () => {
      blurSlider.value = "12";
      Simulate.change(blurSlider);
      opacitySlider.value = "40";
      Simulate.change(opacitySlider);
      hideWidgets.click();
    });
    assert.equal(backgroundEffects.style.getPropertyValue("--bm-background-blur"), "12px");
    assert.equal(backgroundEffects.style.getPropertyValue("--bm-background-opacity"), "40%");
    assert.equal(backgroundEffects.dataset.hideWidgets, "true");
    assert.equal(values[blurKey], undefined);
    assert.equal(appearance().querySelector('[role="status"]'), null);
    await act(async () => finishBlurWrite());
    assert.equal(values[blurKey], 12);
    assert.equal(values["superBookmarkMap/appearance/opacity"], 40);
    assert.equal(values["superBookmarkMap/appearance/hideWidgets"], true);
    await act(async () => hideWidgets.click());
    assert.equal(backgroundEffects.dataset.hideWidgets, undefined);

    const spotifyCheckbox = () => settingsPanel().querySelector('.bm-spotify-settings [type="checkbox"]');
    assert.equal(query(".bm-spotify"), null);
    await act(async () => spotifyCheckbox().click());
    assert.match(query(".bm-spotify").textContent, /Connect Spotify/);
    await act(async () => spotifyCheckbox().click());
    assert.equal(query(".bm-spotify"), null);


    // The viewport was resized from the initial fallback to 800 x 600.
    await act(async () => key("r"));
    home = camera();
    await pointerAt(background, 620, 420);
    finishCameraAnimation();
    const defaultPosition = camera();
    const defaultOffset = defaultPosition.map((position, axis) => position - home[axis]);
    assert.ok(defaultOffset.every(offset => offset > 0));

    const expectOffset = scale => {
      const position = camera();
      for (let axis = 0; axis < position.length; axis++) {
        assert.ok(Math.abs(position[axis] - home[axis] - defaultOffset[axis] * scale) < 1);
      }
    };
    let finishSensitivityWrite;
    pendingSensitivityWrite = new Promise(resolve => { finishSensitivityWrite = resolve; });
    await adjustSensitivity(200);
    assert.equal(values[pointerSensitivityKey], undefined);
    assert.equal(settingsPanel().querySelector('[role="status"]'), null);
    await act(async () => finishSensitivityWrite());
    assert.equal(values[pointerSensitivityKey], 200);
    assert.equal(animationFrames.size, 1);
    assert.deepEqual(camera(), defaultPosition);
    finishCameraAnimation();
    expectOffset(2);
    await adjustSensitivity(50);
    finishCameraAnimation();
    expectOffset(.5);
    await adjustSensitivity(200);
    rejectPointerSensitivity = true;
    await adjustSensitivity(0);
    assert.equal(values[pointerSensitivityKey], 200);
    assert.match(settingsPanel().querySelector('[role="alert"]').textContent, /could not be saved/);
    const stoppedCamera = camera();
    await pointerAt(background, 35, 420);
    assert.equal(animationFrames.size, 0);
    assert.deepEqual(camera(), stoppedCamera);
    rejectPointerSensitivity = false;
    await act(async () => settingsPanel().querySelector('[role="alert"] button').click());
    assert.equal(values[pointerSensitivityKey], 0);
    await act(async () => { sensitivitySlider().focus(); key("Escape"); });
    assert.equal(settingsPanel().hidden, true);
    assert.equal(doc.activeElement, settingsToggle());
    assert.equal(dialog.open, true);
    await act(async () => settingsToggle().click());
    await adjustSensitivity(100);
    await act(async () => query(".bm-header h2").dispatchEvent(new w.Event("pointerdown", { bubbles: true })));
    assert.equal(settingsPanel().hidden, true);
    await acrossPageBoundary("pointerleave", 801, 420);
    mapFrame.scrollTo({ left: 300, top: 250 });

    const beforePointer = camera();
    await pointerAt(background, 770, 420);
    assert.deepEqual(camera(), beforePointer);
    assert.equal(animationFrames.size, 1);
    stepCameraAnimation();
    const intermediate = camera();
    assert.ok(intermediate[0] > beforePointer[0] && intermediate[1] > beforePointer[1]);
    finishCameraAnimation();
    const right = camera();
    assert.ok(right[0] > intermediate[0]);

    await acrossPageBoundary("pointerleave", 801, 420);
    await acrossPageBoundary("pointerenter", 35, 420);
    assert.deepEqual(camera(), right);
    stepCameraAnimation();
    const returning = camera();
    assert.ok(returning[0] < right[0]);
    stepCameraAnimation();
    assert.ok(returning[0] - camera()[0] > right[0] - returning[0]);
    await pointerAt(background, 200, 420);
    assert.equal(animationFrames.size, 1);
    finishCameraAnimation();
    const left = camera();
    assert.ok(left[0] < returning[0]);
    await pointerAt(background, 770, 420);
    finishCameraAnimation();
    assert.deepEqual(camera(), right);
    await pointerAt(background, 200, 420);
    finishCameraAnimation();
    assert.deepEqual(camera(), left);

    await pointerAt(background, 620, 310);
    assert.equal(animationFrames.size, 1);
    await act(async () => w.dispatchEvent(new w.Event("blur")));
    assert.equal(animationFrames.size, 0);
    await act(async () => w.dispatchEvent(new w.Event("focus")));
    await pointerAt(background, 770, 420);
    assert.deepEqual(camera(), left);
    finishCameraAnimation();
    assert.deepEqual(camera(), right);

    const wheel = (deltaY, options) => {
      const event = new w.WheelEvent("wheel", {
        bubbles: true, cancelable: true, clientX: 770, clientY: 420, deltaY, ...options,
      });
      background.dispatchEvent(event);
      return event.defaultPrevented;
    };
    assert.equal(wheel(60, { ctrlKey: true }), false);
    assert.equal(animationFrames.size, 0);
    assert.equal(wheel(40), true);
    assert.deepEqual(camera(), right);
    assert.equal(animationFrames.size, 1);
    stepCameraAnimation();
    assert.ok(camera()[1] > right[1] && camera()[1] < right[1] + 40);
    assert.equal(wheel(20), true);
    assert.equal(animationFrames.size, 1);
    finishCameraAnimation();
    assert.deepEqual(camera(), [right[0], right[1] + 60]);

    assert.equal(wheel(50), true);
    stepCameraAnimation();
    const beforeReverse = camera()[1];
    assert.equal(wheel(-20), true);
    stepCameraAnimation();
    assert.ok(camera()[1] < beforeReverse);
    finishCameraAnimation();
    assert.equal(camera()[1], beforeReverse - 20);
    wheel(right[1] + 60 - camera()[1]);
    finishCameraAnimation();
    await acrossPageBoundary("pointerleave", 801, 420);
    await acrossPageBoundary("pointerenter", 200, 420);
    finishCameraAnimation();
    assert.deepEqual(camera(), [left[0], left[1] + 60]);
    await pointerAt(background, 770, 420);
    finishCameraAnimation();
    await act(async () => mapFrame.dispatchEvent(new w.Event("scroll")));
    assert.deepEqual(camera(), [right[0], right[1] + 60]);

    // A 25% browser zoom rounds scroll positions in four CSS pixel increments.
    const lowZoomStart = mapFrame.scrollTop;
    const ratio = w.devicePixelRatio;
    w.devicePixelRatio = .25;
    mapFrame.scrollTo = function ({left, top}) {
      this.scrollLeft = left;
      this.scrollTop = lowZoomStart + Math.round((top - lowZoomStart) / 4) * 4;
    };
    wheel(25.5);
    finishCameraAnimation();
    assert.equal(mapFrame.scrollTop, lowZoomStart + 24);
    wheel(-24);
    finishCameraAnimation();
    assert.equal(mapFrame.scrollTop, lowZoomStart);
    delete mapFrame.scrollTo;
    w.devicePixelRatio = ratio;

    mapFrame.setPointerCapture = () => {};
    const mouse = { pointerType: "mouse", pointerId: 1, button: 0, clientY: 420 };
    await act(async () => Simulate.pointerDown(background, { ...mouse, clientX: 770 }));
    await act(async () => Simulate.pointerMove(background, { ...mouse, clientX: 710 }));
    await act(async () => Simulate.pointerUp(background, { ...mouse, clientX: 710 }));
    const dragged = camera();
    assert.ok(Math.abs(dragged[0] - (right[0] + 60)) < 1e-6);
    await acrossPageBoundary("pointerleave", 801, 420);
    await acrossPageBoundary("pointerenter", 200, 420);
    finishCameraAnimation();
    assert.ok(camera()[0] < dragged[0]);
    await pointerAt(background, 710, 420);
    finishCameraAnimation();
    assert.deepEqual(camera(), dragged);

    const beforeMiddleDrag = camera();
    const middle = { ...mouse, button: 1, buttons: 4 };
    const pressedBookmark = node("8");
    assert.equal(background.dispatchEvent(new w.MouseEvent("mousedown", {
      button: 1, bubbles: true, cancelable: true,
    })), false);
    await act(async () => Simulate.pointerDown(pressedBookmark, { ...middle, clientX: 710 }));
    await act(async () => Simulate.pointerMove(pressedBookmark, { ...middle, clientX: 668, clientY: 380 }));
    assert.deepEqual(camera(), [beforeMiddleDrag[0] + 42, beforeMiddleDrag[1] + 40]);
    await act(async () => Simulate.pointerUp(mapFrame, { ...middle, buttons: 0, clientX: 668, clientY: 380 }));
    await act(async () => auxClick(pressedBookmark));
    assert.equal(newTabs.length, 0);
    await pointerAt(background, 668, 380);
    finishCameraAnimation();
    assert.deepEqual(camera(), [beforeMiddleDrag[0] + 42, beforeMiddleDrag[1] + 40]);
    await act(async () => {
      Simulate.pointerDown(pressedBookmark, { ...middle, clientX: 668, clientY: 380 });
      Simulate.pointerUp(pressedBookmark, { ...middle, buttons: 0, clientX: 668, clientY: 380 });
      auxClick(pressedBookmark);
    });
    assert.equal(newTabs.pop().url, overlapping.url);

    await act(async () => key("r"));
    await pointerAt(background, 500, 200);
    finishCameraAnimation();
    const normalLeft = camera();
    await act(async () => key("r"));
    reducedMotion = true;
    const beforeReducedWheel = camera();
    assert.equal(wheel(1, { shiftKey: true, deltaMode: w.WheelEvent.DOM_DELTA_LINE }), true);
    assert.deepEqual(camera(), beforeReducedWheel);
    assert.equal(animationFrames.size, 1);
    stepCameraAnimation();
    assert.equal(animationFrames.size, 0);
    assert.deepEqual(camera(), [beforeReducedWheel[0] + 40, beforeReducedWheel[1]]);
    await act(async () => key("r"));
    await pointerAt(background, 500, 200);
    finishCameraAnimation();
    const reducedLeft = camera();
    assert.deepEqual(reducedLeft, normalLeft);
    await pointerAt(background, 650, 260);
    finishCameraAnimation();
    const reducedRight = camera();
    assert.ok(reducedRight[0] > reducedLeft[0] && reducedRight[1] > reducedLeft[1]);
    await acrossPageBoundary("pointerleave", 801, 420);
    await acrossPageBoundary("pointerenter", 500, 200);
    assert.deepEqual(camera(), reducedRight);
    stepCameraAnimation();
    assert.equal(animationFrames.size, 0);
    assert.deepEqual(camera(), reducedLeft);

    await act(async () => query(".bm-search-trigger").click());
    const beforeSearchMove = camera();
    await pointerAt(search(), 660, 260);
    finishCameraAnimation();
    assert.ok(camera()[0] > beforeSearchMove[0]);
    const header = query(".bm-header");
    const beforeHeaderMove = camera();
    const headerMove = new w.MouseEvent("pointermove", { bubbles: true, clientX: 720, clientY: 25 });
    Object.defineProperty(headerMove, "pointerType", { value: "mouse" });
    await act(async () => header.dispatchEvent(headerMove));
    finishCameraAnimation();
    assert.ok(camera()[0] > beforeHeaderMove[0]);
    assert.equal(animationFrames.size, 0);

    reducedMotion = false;
    await act(async () => key("Escape"));
    // Moving across a folder and its preview keeps tracking the pointer.
    await act(async () => key("r"));
    await pointerAt(node("4"), 300, 240);
    finishCameraAnimation();
    const overFolder = camera();
    await pointerAt(node("4"), 380, 255);
    finishCameraAnimation();
    assert.ok(camera()[0] > overFolder[0]);
    const overPreview = camera();
    await pointerAt(node("3"), 610, 275);
    finishCameraAnimation();
    assert.ok(camera()[0] > overPreview[0]);
    const overLink = camera();
    await pointerAt(node("3"), 670, 280);
    finishCameraAnimation();
    assert.ok(camera()[0] > overLink[0]);
    await pointerAt(node("4"), 350, 255);
    assert.equal(animationFrames.size, 1);
    await act(async () => node("4").click());
    assert.equal(animationFrames.size, 0);
    const afterClick = camera();
    await pointerAt(node("4"), 350, 255);
    finishCameraAnimation();
    assert.deepEqual(camera(), afterClick);
    await act(async () => key("r"));
    const cameraMenuToggle = node("4").closest(".bm-point").querySelector(".bm-folder-menu");
    await act(async () => cameraMenuToggle.click());
    const beforeMenuMove = camera();
    await pointerAt(query('[data-tools-for="4"] button'), 200, 200);
    assert.equal(animationFrames.size, 0);
    assert.deepEqual(camera(), beforeMenuMove);
    await pointerAt(cameraMenuToggle, 650, 260);
    finishCameraAnimation();
    assert.deepEqual(camera(), beforeMenuMove);
    assert.equal(cameraMenuToggle.getAttribute("aria-expanded"), "true");
    await act(async () => cameraMenuToggle.click());
    delete mapFrame.getBoundingClientRect;
    for (const key of ["clientWidth", "clientHeight", "scrollWidth", "scrollHeight"]) delete mapFrame[key];
    await act(async () => key("r"));
    assert.deepEqual(camera(), home);
    const hover = id => pointerAt(node(id), id === "4" ? 413 : 320, 200);
    await hover("4");
    assert.ok(node("3"));
    assert.equal(node("7"), null);
    const hoveredToggle = node("4").closest(".bm-point").querySelector(".bm-folder-menu");
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "false");
    const hoveredRow = node("4").closest(".bm-point");
    const rowSize = [hoveredRow.style.width, hoveredRow.style.height];
    const rightClick = target => {
      Simulate.pointerDown(target, { pointerType: "mouse", button: 2, buttons: 2 });
      return target.dispatchEvent(new w.MouseEvent("contextmenu", {
        bubbles: true, cancelable: true, button: 2,
      }));
    };
    await act(async () => {
      assert.equal(rightClick(node("4")), false);
    });
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "true");
    assert.equal(current(), "Bookmark root");
    await act(async () => { assert.equal(rightClick(node("4")), false); });
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "false");
    await act(async () => { assert.equal(rightClick(node("4")), false); });
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "true");
    await act(async () => key("Escape"));
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "false");
    await act(async () => {
      assert.equal(rightClick(background), true);
    });
    await act(async () => { hoveredToggle.focus(); hoveredToggle.click(); });
    assert.deepEqual([hoveredRow.style.width, hoveredRow.style.height], rowSize);
    assert.match(hoveredToggle.getAttribute("aria-label"), /^Close folder actions/);
    query('[data-tools-for="4"]').getBoundingClientRect = () => ({ left: 100, right: 320, top: 168, bottom: 232 });
    // Travelling diagonally through a sibling keeps the source branch and its actions.
    await pointerAt(node("8"), 338, 225);
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "true");
    assert.equal(hoveredRow.dataset.hovered, "true");
    await pointerAt(background, 314, 198);
    assert.ok(node("3"));
    assert.equal(node("4").closest(".bm-point").dataset.hovered, "true");
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "true");
    await pointerAt(background, 413, 221);
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "false");
    assert.equal(node("3"), null);
    assert.equal(query(".bm-point[data-hovered]"), null);
    await hover("4");
    await act(async () => {
      hoveredToggle.focus();
      hoveredToggle.click();
      hoveredRow.querySelector(".bm-folder-tools select").focus();
    });
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "true");
    await act(async () => query(".bm-search-trigger").focus());
    assert.equal(hoveredToggle.getAttribute("aria-expanded"), "false");
    await hover("4");
    await pointerAt(node("8"), 413, 226);
    assert.equal(Boolean(node("3")), false);
    assert.equal(node("8").closest(".bm-point").dataset.hovered, "true");
    await hover("4");
    const ancestor = node("4");
    const submenu = query('[data-tools-for="6"]');
    const menuBounds = () => ({ left: 100, right: 320, top: 168, bottom: 202, width: 220, height: 34 });
    submenu.getBoundingClientRect = menuBounds;
    ancestor.getBoundingClientRect = menuBounds;
    node("8").getBoundingClientRect = menuBounds;
    await hover("6");
    assert.ok(node("7"));
    assert.equal(ancestor.closest(".bm-point").hasAttribute("data-menu-covered"), false);
    const submenuToggle = node("6").closest(".bm-point").querySelector(".bm-folder-menu");
    await act(async () => submenuToggle.click());
    assert.equal(ancestor.closest(".bm-point").hasAttribute("data-menu-covered"), true);
    assert.equal(node("6").closest(".bm-point").hasAttribute("data-menu-covered"), false);
    assert.equal(node("8").closest(".bm-point").hasAttribute("data-menu-covered"), false);
    delete submenu.getBoundingClientRect;
    delete ancestor.getBoundingClientRect;
    delete node("8").getBoundingClientRect;
    await act(async () => submenuToggle.click());
    await hover("7");
    assert.equal(ancestor.closest(".bm-point").hasAttribute("data-menu-covered"), false);
    const guide = node("9");
    const guideTitle = reference.children[0].children[0].title;
    assert.equal(guide.textContent, guideTitle);
    assert.equal(guide.title, guideTitle);
    const guideRow = guide.closest(".bm-point");
    assert.ok(parseFloat(guideRow.style.width) >= 186);
    assert.ok(parseInt(guideRow.style.width, 10) < guideTitle.length * 8);
    assert.equal(guideRow.dataset.preview, "true");
    assert.equal(node("7").closest(".bm-point").dataset.path, "true");
    await hover("9");
    assert.equal(guideRow.dataset.hovered, "true");
    await pointerAt(guideRow.querySelector(".bm-link-tools input"), 0, 0);
    assert.equal(guideRow.dataset.hovered, "true");
    assert.equal(guideRow.querySelector(".bm-folder-menu"), null);
    const guideAction = guideRow.querySelector(".bm-link-tools button");
    await act(async () => {
      guideAction.focus();
      assert.equal(rightClick(guideAction), false);
    });
    assert.equal(guideRow.dataset.linkMenuClosed, "true");
    assert.equal(doc.activeElement, guide);
    assert.equal(guideRow.dataset.hovered, "true");
    await act(async () => { assert.equal(rightClick(guide), false); });
    assert.equal(guideRow.dataset.linkMenuClosed, undefined);
    assert.equal(current(), "Bookmark root");
    await act(async () => {
      auxClick(guide, 2);
      auxClick(node("7"), 2);
    });
    assert.equal(newTabs.length, 0);
    assert.equal(current(), "Bookmark root");
    assert.equal(guide.dispatchEvent(new w.MouseEvent("mousedown", {
      button: 1, bubbles: true, cancelable: true,
    })), false);
    await act(async () => auxClick(guide));
    assert.deepEqual({ ...newTabs.pop() }, { url: "https://example.test/guide", active: false });
    assert.equal(tabs.length, 0);
    await act(async () => w.dispatchEvent(new w.Event("blur")));
    assert.ok(node("9") === guide);
    await act(async () => w.dispatchEvent(new w.Event("focus")));
    assert.ok(node("9") === guide);
    await act(async () => guide.click());
    assert.equal(tabs.pop()[1].url, "https://example.test/guide");
    assert.equal(redirect().open, true);
    await act(async () => key("Escape"));
    assert.equal(redirect(), null);
    assert.equal(current(), "Bookmark root");
    await hover("2");
    assert.equal(node("9"), null);
    assert.equal(node("3"), null);
    await act(async () => node("4").click());
    assert.equal(query(".bm-origin button"), node("0"));
    assert.equal(current(), "Infraestrutura");
    await hover("6");
    assert.ok(node("7"));
    assert.equal(node("6").parentElement.dataset.pinned, undefined);
    await act(async () => Simulate.pointerLeave(mapFrame, { pointerType: "mouse" }));
    assert.equal(node("7"), null);
    assert.ok(node("3"));
    assert.equal(node("4").parentElement.dataset.pinned, "true");
    const siteIcon = node("3").querySelector("img");
    const siteIconURL = new URL(siteIcon.src);
    assert.equal(siteIconURL.pathname, "/_favicon/");
    assert.equal(siteIconURL.searchParams.get("pageUrl"), item.url);
    assert.equal(siteIcon.getAttribute("loading"), "lazy");
    assert.equal(node("4").querySelector("img"), null);
    await act(async () => Simulate.error(siteIcon));
    assert.equal(node("3").querySelector("img"), null);
    assert.equal(node("3").textContent, "Cloudflare");
    assert.ok(node("6"));
    assert.equal(node("7"), null);
    assert.ok(node("2"));
    assert.equal(query(edgeButtons), null);
    await act(async () => node("6").click());
    assert.equal(current(), "Documentação");
    assert.ok(node("7"));
    assert.equal(node("9"), null);
    await act(async () => node("7").click());
    assert.ok(node("9"));
    assert.deepEqual(Array.from(background.querySelectorAll("[data-active-path] > [data-bookmark-id]"), b => b.dataset.bookmarkId), ["4", "6", "7"]);
    await act(async () => node("2").dispatchEvent(new w.MouseEvent("click", { bubbles: true, ctrlKey: true })));
    assert.ok(node("9"));
    assert.ok(background.querySelector(".bm-empty"));
    await act(async () => node("2").click());
    assert.equal(doc.activeElement, node("2"));
    assert.ok(node("9"));
    await act(async () => node("7").click());
    assert.equal(node("9"), null);
    await act(async () => node("7").click());
    const moveReference = async (from, to) => {
      const moved = from.children.pop();
      moved.parentId = to.id;
      to.children.push(moved);
      await act(async () => { bookmarks.onMoved.fire(moved.id); await settle(); });
    };
    await moveReference(reference, archive);
    assert.ok(node("9"));
    assert.equal(doc.activeElement, node("7"));
    assert.ok(query('[data-trail-id="2"]'));
    await moveReference(archive, reference);
    assert.ok(node("9"));
    await act(async () => node("2").click());
    assert.ok(node("9"));
    await act(async () => query('[data-trail-id="4"]').click());
    assert.equal(node("7"), null);
    assert.equal(current(), "Infraestrutura");
    await act(async () => key("ArrowLeft"));
    assert.equal(current(), "Bookmark root");
    assert.equal(doc.activeElement, node("4"));
    await act(async () => key("ArrowRight"));
    assert.equal(current(), "Infraestrutura");
    await act(async () => key("ArrowRight"));
    assert.equal(doc.activeElement, node("3"));
    let finishPrivacyWrite;
    pendingPrivacyWrite = new Promise(resolve => { finishPrivacyWrite = resolve; });
    await act(async () => query('[data-tools-for="3"] input').click());
    await act(async () => query('[data-bookmark-id="3"]').click());
    assert.equal(query(".bm-notice"), null);
    assert.equal(values["superBookmarkMap/private/3"], undefined);
    await act(async () => { finishPrivacyWrite(); await settle(); });
    pendingPrivacyWrite = undefined;
    assert.equal(values["superBookmarkMap/private/3"], true);
    assert.match(query(".bm-notice").textContent, /private mode/);
    assert.equal(tabs.length, 0);
    assert.equal(windows.length, 0);
    await act(async () => auxClick(node("4")));
    assert.match(query(".bm-notice").textContent, /private mode/);
    assert.equal(windows.length, 0);
    assert.equal(newTabs.length, 0);
    privateAllowed = true;
    await act(async () => auxClick(node("3")));
    assert.equal(windows[0].incognito, true);
    assert.equal(windows[0].url, item.url);
    assert.equal(newTabs.length, 0);
    await act(async () => auxClick(node("4")));
    const singleLinkWindow = windows.pop();
    assert.deepEqual({ ...singleLinkWindow, url: Array.from(singleLinkWindow.url) }, {
      incognito: true, focused: false, url: [item.url],
    });
    assert.equal(newTabs.length, 0);
    await act(async () => query('[data-tools-for="3"] button').click());
    const name = query(".bm-editor input");
    rejectUpdate = true;
    await act(async () => { name.value = "Cloudflare (edited)"; Simulate.change(name); await settle(); });
    assert.match(query(".bm-editor [role=alert]").textContent, /could not be saved/);
    await act(async () => key("Enter"));
    assert.equal(query(".bm-editor").hidden, false);
    rejectUpdate = false;
    await act(async () => { query(".bm-editor [role=alert] button").click(); await settle(); });
    assert.equal(item.title, "Cloudflare (edited)");
    await act(async () => { await bookmarks.update(item.id, { title: "Cloudflare DNS" }); await settle(); });
    assert.equal(item.title, "Cloudflare DNS");
    assert.equal(name.value, item.title);
    assert.equal(query('[data-bookmark-id="3"]').textContent, item.title);
    await act(async () => key("Escape"));
    assert.equal(query(".bm-editor").hidden, true);
    await act(async () => key("r"));
    assert.equal(query(".bm-trail [aria-current]").textContent, "Bookmark root");
    assert.equal(query(".bm-point[hidden]"), null);
    await act(async () => key("f"));
    await searchFor("www.cloudflare.com");
    await act(async () => key("Enter"));
    assert.equal(windows.at(-1).incognito, true);
    assert.equal(windows.at(-1).url, item.url);
    await act(async () => key("f"));
    await searchFor("documentacao");
    await act(async () => key("ArrowUp"));
    assert.equal(selectedOption().textContent, "Search Google for «documentacao»");
    await act(async () => key("ArrowUp"));
    await act(async () => key("Enter"));
    assert.equal(current(), "Documentação");
    await act(async () => key("r"));
    const tools = id => query(`[data-tools-for="${id}"]`);
    const folderPrivacy = () => tools("4").querySelector("input");
    await hover("4");
    await pointerAt(folderPrivacy(), 335, 246);
    assert.equal(node("4").closest(".bm-point").dataset.hovered, "true");
    rejectFolderPrivacy = true;
    await act(async () => folderPrivacy().click());
    assert.match(tools("4").querySelector("[role=alert]").textContent, /could not be saved/);
    const beforeFailure = windows.length;
    await act(async () => node("3").click());
    assert.equal(windows.length, beforeFailure);
    assert.equal(tabs.length, 0);
    await act(async () => node("4").click());
    assert.ok(node("4").parentElement.contains(tools("4")));
    await act(async () => { assert.equal(rightClick(node("4")), false); });
    assert.equal(node("4").parentElement.querySelector(".bm-folder-menu").getAttribute("aria-expanded"), "true");
    rejectFolderPrivacy = false;
    await act(async () => { tools("4").querySelector("[role=alert] button").click(); await settle(); });
    assert.equal(values["superBookmarkMap/private/4"], true);
    assert.equal(tools("6").querySelector("input").disabled, true);
    assert.equal(tools("6").querySelector("input").checked, true);
    await act(async () => auxClick(node("4")));
    const privateWindow = windows.pop();
    assert.deepEqual({ ...privateWindow, url: Array.from(privateWindow.url) }, {
      incognito: true, focused: false, url: [item.url],
    });
    assert.equal(newTabs.length, 0);
    await act(async () => key("f"));
    await searchFor("guia configuracao");
    await act(async () => auxClick(query('.bm-search [aria-selected="true"]')));
    assert.equal(windows.length, beforeFailure + 1);
    assert.equal(windows.at(-1).url, "https://example.test/guide");
    assert.equal(windows.at(-1).incognito, true);
    assert.equal(newTabs.length, 0);
    await act(async () => key("Escape"));
    await act(async () => { folderPrivacy().click(); await settle(); });
    assert.equal(values["superBookmarkMap/private/4"], undefined);
    assert.equal(values["superBookmarkMap/private/3"], true);
    assert.equal(tools("6").querySelector("input").disabled, false);
    await act(async () => key("f"));
    await searchFor("guia configuracao");
    await act(async () => key("Enter"));
    assert.equal(tabs.pop()[1].url, "https://example.test/guide");
    assert.equal(redirect().open, true);
    await act(async () => w.dispatchEvent(new w.PageTransitionEvent("pageshow", { persisted: true })));
    assert.equal(redirect(), null);
    await act(async () => tools("4").querySelector("button").click());
    const folderName = query(".bm-editor input");
    assert.equal(query(".bm-editor").getAttribute("aria-label"), "Edit folder");
    assert.equal(query(".bm-editor input[type=url]"), null);
    await act(async () => { folderName.value = ""; Simulate.change(folderName); });
    await act(async () => key("Enter"));
    assert.equal(query(".bm-editor").hidden, false);
    let resolveUpdate;
    pendingUpdate = new Promise(resolve => { resolveUpdate = resolve; });
    await act(async () => { folderName.value = "Infraestrutura digital"; Simulate.change(folderName); });
    await act(async () => key("Enter"));
    assert.equal(query(".bm-editor").hidden, false);
    await act(async () => { resolveUpdate(); await settle(); });
    pendingUpdate = undefined;
    assert.equal(folder.title, "Infraestrutura digital");
    assert.equal(current(), folder.title);
    assert.equal(query(".bm-editor").hidden, true);
    const action = (id, name) => Array.from(tools(id).querySelectorAll("button")).find(button => button.textContent === name);
    const styleDialog = () => query(".bm-folder-appearance");
    const customize = id => act(async () => action(id, "Folder appearance").click());
    const pick = name => act(async () => styleDialog().querySelector(`input[aria-label="${name}"]`).click());
    const exitStyle = () => act(async () => key("Escape"));
    const refreshStyles = () => act(async () => { storage.onChanged.fire({ [stylesKey]: {} }, "local"); await settle(); });
    const originalTitle = archive.title;
    archive.title = folder.title;
    await refreshStyles();
    await customize("4");
    assert.equal(doc.activeElement.getAttribute("aria-label"), "folder");
    let releaseStyle;
    pendingStyle = new Promise(resolve => { releaseStyle = resolve; });
    await pick("book-open");
    await pick("Pink");
    await pick("Blue");
    assert.doesNotMatch(styleDialog().textContent, /Saving bookmark/);
    assert.equal(values[stylesKey], undefined);
    await act(async () => { releaseStyle(); await settle(); });
    assert.equal(values[stylesKey]["4"].color, "Blue");
    assert.equal(values[stylesKey]["4"].icon, "book-open");
    const rootWires = () => query(".bm-wires:not(.bm-preview-wires, .bm-active-wires)");
    assert.equal(rootWires().querySelectorAll("path").length, 1);
    assert.equal(rootWires().querySelector("path").style.stroke, "");
    assert.equal(query(".bm-preview-wires path").style.stroke, "");
    assert.equal(node("6").querySelector("i").dataset.icon, "folder");
    await exitStyle();
    assert.equal(styleDialog(), null);
    assert.equal(query("dialog").open, true);
    await customize("2");
    await pick("briefcase");
    rejectStyle = true;
    await pick("Orange");
    assert.ok(styleDialog().querySelector('[aria-label="Orange"]').checked);
    assert.equal(values[stylesKey]["2"].color, "Default");
    await exitStyle();
    await customize("2");
    rejectStyle = false;
    await act(async () => { styleDialog().querySelector('[role="alert"] button').click(); await settle(); });
    assert.equal(values[stylesKey]["2"].color, "Orange");
    assert.equal(values[stylesKey]["2"].icon, "briefcase");
    assert.equal(values[stylesKey]["4"].color, "Blue");
    await exitStyle();
    // Move and rename while the map is closed, then reload the real tree shape.
    await act(async () => query('.bm-header button[aria-label="Close"]').click());
    const originalFolderTitle = folder.title;
    const originalIndex = tree.children[0].children.indexOf(folder);
    await bookmarks.move("4", { parentId: "2", index: 0 });
    await bookmarks.update("4", { title: "Estudos" });
    await act(async () => query(".bm-trigger").click());
    await act(async () => node("2").click());
    assert.equal(node("4").querySelector("i").dataset.icon, "book-open");
    assert.equal(node("4").querySelector("span").textContent, "Estudos");
    // Custom colors belong to the icons, never to the wires.
    assert.equal(query(".bm-preview-wires").querySelectorAll("path").length, 1);
    assert.equal(doc.querySelectorAll(".bm-wires path[style], .bm-wires path[stroke]").length, 0);
    assert.equal(node("2").querySelector("i").dataset.icon, "briefcase");
    await act(async () => {
      await bookmarks.move("4", { parentId: "1", index: originalIndex });
      await bookmarks.update("4", { title: originalFolderTitle });
      archive.title = originalTitle;
      await settle();
    });
    await act(async () => node("4").click());
    values[stylesKey]["2"] = { icon: "invalid", color: "constructor" };
    await refreshStyles();
    assert.equal(node("2").querySelector("i").dataset.icon, "folder");
    const readsBeforeStyle = treeReads;
    values[stylesKey]["2"] = { icon: "music", color: "Green" };
    await refreshStyles();
    assert.equal(treeReads, readsBeforeStyle);
    assert.equal(node("2").querySelector("i").dataset.icon, "music");
    await customize("2");
    await act(async () => { styleDialog().querySelector(":scope > button").click(); await settle(); });
    assert.equal(values[stylesKey]["2"], undefined);
    assert.equal(values[stylesKey]["4"].icon, "book-open");
    await exitStyle();
    const { setFolderStyle } = load("browserBookmarks.ts");
    await assert.rejects(setFolderStyle("4", { color: "red" }), /Invalid folder/);
    await assert.rejects(setFolderStyle("4", { icon: "invalid" }), /Invalid folder/);
    await act(async () => {
      await Promise.all([setFolderStyle("4", { icon: "heart" }), setFolderStyle("4", { color: "Purple" })]);
      await settle();
    });
    assert.equal(values[stylesKey]["4"].icon, "heart");
    assert.equal(values[stylesKey]["4"].color, "Purple");
    const addButton = () => action("4", "Add bookmark");
    const folderMenu = () => node("4").closest(".bm-point").querySelector(".bm-folder-menu");
    await act(async () => key("r"));
    await act(async () => folderMenu().click());
    assert.equal(folderMenu().getAttribute("aria-expanded"), "true");
    await act(async () => folderMenu().click());
    assert.equal(folderMenu().getAttribute("aria-expanded"), "false");
    await act(async () => node("4").click());
    await act(async () => addButton().click());
    assert.equal(query(".bm-add-bookmark").getAttribute("aria-label"), "Add bookmark");
    await act(async () => key("r"));
    assert.ok(query(".bm-add-bookmark"));
    await act(async () => background.click());
    assert.equal(query(".bm-add-bookmark"), null);
    await act(async () => addButton().click());
    await act(async () => {
      query(".bm-add-bookmark header button").focus();
      key("f");
    });
    assert.equal(query(".bm-add-bookmark"), null);
    assert.ok(query(".bm-search input"));
    await act(async () => key("Escape"));
    await act(async () => action("4", "Edit").click());
    await act(async () => background.click());
    assert.equal(query(".bm-editor[aria-label='Edit folder']").hidden, true);
    await act(async () => key("r"));
    await hover("4");
    await act(async () => addButton().click());
    const addForm = () => query(".bm-add-bookmark");
    const formInputs = () => addForm().querySelectorAll("input");
    const submit = () => Simulate.submit(addForm());
    await act(async () => submit());
    assert.equal(createdBookmarks.length, 0);
    assert.equal(addForm().querySelectorAll('[aria-invalid="true"]').length, 2);
    await act(async () => {
      const [title, address] = formInputs();
      title.value = " Novo favorito ";
      address.value = "https://example.test";
      Simulate.change(title);
      Simulate.change(address);
    });
    rejectCreate = true;
    await act(async () => submit());
    assert.match(addForm().querySelector("[role=alert]").textContent, /Could not add/);
    assert.equal(formInputs()[0].value, " Novo favorito ");
    rejectCreate = false;
    await act(async () => {
      submit();
      submit();
      await settle();
    });
    assert.equal(createdBookmarks.length, 1);
    assert.equal(createdBookmarks[0].title, "Novo favorito");
    assert.equal(createdBookmarks[0].url, "https://example.test/");
    assert.equal(addForm(), null);
    assert.equal(current(), "Bookmark root");
    assert.equal(doc.activeElement, node("500"));
    await act(async () => key("r"));
    const frame = query(".bm-viewport");
    const canvas = query(".bm-canvas");
    const rootOffset = frame.scrollLeft;
    // A synthetic import exercises comparison, ordinary navigation and removal.
    const bar = tree.children[0];
    const folders = Array.from({ length: 15 }, (_, i) => ({
      id: "test-" + i, title: ["Tools", "Education", "Social"][i] ?? "Folder " + i, parentId: bar.id,
      children: Array.from({ length: [3, 7, 5, 60][i] ?? 0 }, (_, j) => ({
        id: "child-" + i + "-" + j, title: "Item " + j, parentId: "test-" + i, children: [],
      })),
    }));
    bar.children.push(...folders);
    await act(async () => { bookmarks.onImportEnded.fire(); await settle(); });
    const row = i => node(folders[i].id);
    const pinned = () => folders.filter((_, i) => row(i)?.parentElement.dataset.pinned).map(f => f.title);
    const positions = () => folders.map((_, i) => row(i).parentElement.style.top);
    const initial = positions();
    for (const i of [0, 1, 2]) {
      await hover(folders[i].id);
      await act(async () => row(i).click());
      assert.deepEqual(positions(), initial);
    }
    assert.deepEqual(pinned(), ["Social"]);
    await act(async () => row(0).click());
    await act(async () => row(1).dispatchEvent(new w.MouseEvent("click", { bubbles: true, ctrlKey: true })));
    await act(async () => { row(2).focus(); key("Enter", { ctrlKey: true }); });
    assert.deepEqual(pinned(), ["Tools", "Education", "Social"]);
    assert.deepEqual(positions(), initial);
    assert.equal(query(".bm-center"), null);
    await act(async () => row(1).click());
    assert.deepEqual(pinned(), ["Tools", "Social"]);
    await hover(folders[1].id);
    await hover(folders[3].id);
    await act(async () => key("Escape"));
    assert.equal(node("child-3-0"), null);
    assert.deepEqual(pinned(), ["Tools", "Social"]);
    await act(async () => node("child-2-0").click());
    await act(async () => node("child-2-1").click());
    assert.equal(node("child-2-0").getAttribute("aria-expanded"), "false");
    assert.deepEqual(pinned(), ["Tools", "Social"]);
    await act(async () => key("Escape"));
    assert.equal(doc.activeElement, node("child-2-1"));
    assert.equal(current(), "Social");
    bar.children.splice(-folders.length);
    await act(async () => { bookmarks.onRemoved.fire("test-2"); await settle(); });
    assert.equal(doc.activeElement, node("0"));
    assert.equal(current(), "Bookmark root");
    await act(async () => node("0").click());
    const archiveLinks = Array.from({ length: 400 }, (_, index) => ({
      id: String(10 + index), parentId: archive.id, title: `Favorito ${index} · ${"Título longo ".repeat(12)}`, url: `https://example.test/${index}`,
    }));
    const updateArchive = children => act(async () => {
      archive.children = children;
      bookmarks.onImportEnded.fire();
      await settle();
    });
    const nestedArchive = {
      id: "410", parentId: archive.id, title: "Subpasta", children: [
        { id: "411", parentId: "410", title: "Link da subpasta", url: "https://example.test/nested" },
      ],
    };
    await updateArchive([nestedArchive]);
    await act(async () => auxClick(node("2")));
    assert.match(query(".bm-notice").textContent, /No links to open/);
    assert.equal(newTabs.length, 0);

    const firstFiveArchiveLinks = archiveLinks.slice(0, 5);
    await updateArchive([...firstFiveArchiveLinks, nestedArchive]);
    await act(async () => auxClick(node("2")));
    assert.equal(folderConfirmation(), null);
    assert.deepEqual(takeNewTabs(), backgroundTabs(firstFiveArchiveLinks.map(link => link.url)));

    await updateArchive(archiveLinks.slice(0, 6));
    await act(async () => auxClick(node("2")));
    assert.match(folderConfirmation().textContent, /Arquivo/);
    assert.match(folderConfirmation().textContent, /6 bookmarks/);
    assert.equal(doc.activeElement.textContent, "Cancel");
    assert.equal(newTabs.length, 0);
    await act(async () => key("Escape"));
    assert.equal(folderConfirmation(), null);
    assert.equal(query(".bm-dialog").open, true);
    assert.equal(newTabs.length, 0);
    await act(async () => auxClick(node("2")));
    await act(async () => {
      const open = folderConfirmation().querySelector(".ui-button-primary");
      open.click();
      open.click();
    });
    assert.equal(folderConfirmation(), null);
    assert.deepEqual(takeNewTabs(), backgroundTabs(archive.children.map(link => link.url)));
    assert.equal(current(), "Bookmark root");
    await updateArchive(archiveLinks);
    await act(async () => key("f"));
    await searchFor("favorito titulo");
    const listbox = query(".bm-search [role=listbox]");
    assert.ok(listbox.querySelectorAll("[role=option]").length <= 24);
    assert.equal(selectedOption().getAttribute("aria-setsize"), "401");
    assert.equal(selectedOption().getAttribute("aria-posinset"), "1");
    await act(async () => key("ArrowUp"));
    assert.equal(selectedOption().getAttribute("aria-posinset"), "401");
    assert.equal(search().getAttribute("aria-activedescendant"), selectedOption().id);
    await act(async () => {
      listbox.scrollTop = 200 * 56;
      Simulate.scroll(listbox);
    });
    assert.match(listbox.querySelector('[aria-posinset="401"]').textContent, /Search Google/);
    assert.equal(selectedOption().getAttribute("aria-posinset"), "401");
    await act(async () => key("ArrowDown"));
    assert.equal(selectedOption().getAttribute("aria-posinset"), "1");
    await searchFor("favorito 399 titulo");
    assert.equal(listbox.querySelectorAll("[role=option]").length, 2);
    assert.equal(node("409"), null);
    await act(async () => locate().click());
    assert.equal(doc.activeElement, node("409"));
    assert.equal(match("409"), "selected");
    assert.ok(canvas.querySelectorAll(".bm-link").length < 48);
    await act(async () => key("r"));
    frame.dispatchEvent(new w.Event("scroll"));
    assert.deepEqual(Array.from(canvas.querySelectorAll(".bm-link"), link => link.dataset.bookmarkId), [overlapping.id]);
    await hover("2");
    const initialPreview = Array.from(canvas.querySelectorAll(".bm-link"), link => link.dataset.bookmarkId);
    assert.ok(initialPreview.includes(archiveLinks[0].id));
    assert.ok(initialPreview.length < 48);
    assert.equal(node(archiveLinks.at(-1).id), null);
    await act(async () => node("2").click());
    const firstArchive = archiveLinks[0];
    assert.ok(node(firstArchive.id));
    assert.ok(canvas.querySelectorAll(".bm-link").length < 48);
    assert.equal(tools(archiveLinks[1].id), null);
    await hover(archiveLinks[1].id);
    assert.ok(tools(archiveLinks[1].id).querySelector("button"));
    await act(async () => node(firstArchive.id).focus());
    assert.ok(tools(firstArchive.id).querySelector("input"));
    const lastArchive = archiveLinks.at(-1);
    await act(async () => {
      frame.scrollTop = parseFloat(canvas.style.height) * 1.08 - 350;
      frame.dispatchEvent(new w.Event("scroll"));
    });
    assert.ok(node(lastArchive.id));
    assert.equal(doc.activeElement, node(firstArchive.id));
    assert.ok(tools(firstArchive.id));
    assert.equal(tools(lastArchive.id), null);
    assert.ok(canvas.querySelectorAll(".bm-link").length < 48);
    await act(async () => key("ArrowDown"));
    assert.equal(doc.activeElement, node(archiveLinks[1].id));
    assert.equal(query(edgeButtons), null);
    frame.scrollLeft = 100;
    await act(async () => key("r"));
    assert.equal(frame.scrollLeft, rootOffset);
    assert.equal(query(".bm-canvas"), canvas);
    assert.equal(action("2", "Remove folder"), undefined);
    await act(async () => node("4").click());
    const ordering = id => tools(id).querySelector("select");
    const chooseOrder = (id, mode) => act(async () => {
      ordering(id).value = mode;
      Simulate.change(ordering(id));
      await settle();
    });
    const childIds = parent => parent.children.map(child => child.id);
    const alphabeticalTwin = { id: "501", parentId: folder.id, title: "cLOUDFLARE dns", url: "https://example.test/twin" };
    const empty = { id: "502", parentId: folder.id, title: "Arquivo vazio", children: [] };
    folder.children.unshift(alphabeticalTwin);
    folder.children.push(empty);
    await act(async () => { bookmarks.onImportEnded.fire(); await settle(); });
    await hover("6");
    const focusedOrder = ordering("6");
    await act(async () => {
      focusedOrder.focus();
      focusedOrder.value = "recursive";
      Simulate.change(focusedOrder);
      w.dispatchEvent(new w.Event("blur"));
      await settle();
    });
    assert.equal(doc.activeElement, focusedOrder);
    assert.equal(current(), folder.title);
    assert.equal(node("6").closest(".bm-point").dataset.hovered, "true");
    assert.ok(node("7"));
    const originalFolderOrder = childIds(folder);
    movesBeforeFailure = 1;
    await chooseOrder("4", "folder");
    assert.deepEqual(childIds(folder), originalFolderOrder);
    assert.equal(ordering("4").value, "manual");
    assert.match(query(".bm-notice").textContent, /Could not save the bookmark order/);
    rejectFolderOrder = true;
    await act(async () => { query(".bm-notice button").click(); await settle(); });
    assert.deepEqual(childIds(folder), originalFolderOrder);
    assert.equal(values["superBookmarkMap/order/4"], undefined);
    rejectFolderOrder = false;
    await act(async () => { query(".bm-notice button").click(); await settle(); });
    assert.deepEqual(childIds(folder), ["502", "6", "501", "3", "500"]);
    assert.equal(ordering("6").disabled, false);
    await act(async () => action("4", "Add folder").click());
    assert.equal(addForm().getAttribute("aria-label"), "Add folder");
    assert.equal(formInputs().length, 1);
    await act(async () => submit());
    assert.match(addForm().querySelector("[role=alert]").textContent, /Enter a folder name/);
    await act(async () => {
      formInputs()[0].value = " Acesso rápido ";
      Simulate.change(formInputs()[0]);
    });
    rejectCreate = true;
    await act(async () => submit());
    assert.match(addForm().querySelector("[role=alert]").textContent, /Could not add this folder/);
    assert.equal(formInputs()[0].value, " Acesso rápido ");
    rejectCreate = false;
    await act(async () => { submit(); await settle(); });
    assert.deepEqual(childIds(folder), ["504", "502", "6", "501", "3", "500"]);
    assert.equal(createdBookmarks.at(-1).title, "Acesso rápido");
    assert.equal(createdBookmarks.at(-1).url, undefined);
    assert.equal(doc.activeElement, node("504"));
    await act(async () => node("504").click());
    assert.match(canvas.querySelector(".bm-empty").textContent, /Empty folder/);
    folder.children.shift();
    await act(async () => { bookmarks.onRemoved.fire("504"); await settle(); });
    assert.equal(current(), folder.title);
    assert.equal(doc.activeElement, node("4"));
    const previousIcon = node("3").querySelector("img").src;
    const browserAdded = { id: "503", parentId: folder.id, title: "Aardvark", url: "https://example.test/added" };
    await act(async () => query('.bm-header button[aria-label="Close"]').click());
    folder.children.push(browserAdded);
    await act(async () => { query(".bm-trigger").click(); await settle(); });
    assert.equal(current(), "Bookmark root");
    assert.equal(node("3"), null);
    await act(async () => node("4").click());
    const visibleBookmarkOrder = () => Array.from(canvas.querySelectorAll(".bm-point button[data-bookmark-id]"), button => button.dataset.bookmarkId);
    assert.deepEqual(visibleBookmarkOrder(), ["4", "8", "2", "502", "6", "503", "501", "3", "500"]);
    assert.notEqual(node("3").querySelector("img").src, previousIcon);
    assert.equal(new URL(node("3").querySelector("img").src).searchParams.get("pageUrl"), item.url);
    assert.equal(childIds(folder).at(-1), "503");
    await chooseOrder("4", "manual");
    assert.deepEqual(childIds(folder), ["502", "6", "503", "501", "3", "500"]);
    folder.children.splice(folder.children.indexOf(browserAdded), 1);
    await act(async () => { bookmarks.onRemoved.fire("503"); await settle(); });
    await chooseOrder("4", "recursive");
    assert.equal(ordering("6").disabled, true);
    assert.match(tools("6").textContent, /Sort order inherited from.*Infraestrutura digital/);
    await act(async () => node("6").click());
    assert.equal(ordering("7").disabled, true);
    assert.match(tools("7").textContent, /Sort order inherited from.*Infraestrutura digital/);
    await act(async () => key("Backspace"));
    await chooseOrder("4", "manual");
    assert.deepEqual(childIds(folder), ["502", "6", "501", "3", "500"]);
    assert.equal(ordering("6").value, "recursive");
    assert.equal(ordering("6").disabled, false);
    await act(async () => node("6").click());
    assert.match(tools("7").textContent, /Sort order inherited from.*Documentação/);
    await act(async () => key("Backspace"));

    // Move picker and keyboard actions work independently of pointer drags.
    assert.equal(action("2", "Move to…"), undefined);
    await act(async () => action("4", "Move to…").click());
    const movePanel = () => query(".bm-move");
    const moveSearch = () => movePanel().querySelector('[role="combobox"]');
    const filterDestinations = value => act(async () => {
      moveSearch().value = value;
      Simulate.change(moveSearch());
    });
    assert.equal(doc.activeElement, moveSearch());
    await filterDestinations("Documentacao");
    assert.equal(movePanel().querySelector('[role="option"]'), null); // Descendant of 4.
    assert.ok(movePanel().querySelector(".ui-button-primary").disabled);
    await act(async () => key("Escape"));
    assert.equal(movePanel(), null);
    await act(async () => node("501").focus());
    await act(async () => key("End"));
    assert.equal(doc.activeElement, node("500"));
    await act(async () => key("Home"));
    assert.equal(doc.activeElement, node("502"));
    await act(async () => node("500").focus());
    await act(async () => key("m"));
    await filterDestinations("Documentacao");
    assert.equal(movePanel().querySelectorAll('[role="option"]').length, 2);
    await act(async () => key("ArrowDown"));
    assert.match(movePanel().querySelector('[aria-selected="true"]').textContent, /Referência/);
    assert.match(movePanel().textContent, /Alphabetical order/);
    assert.equal(movePanel().querySelector('input[type=number]'), null);
    await filterDestinations("arquivo vazio");
    rejectMove = true;
    await act(async () => { key("Enter"); await settle(); });
    assert.ok(movePanel().querySelector('[role="alert"]'));
    assert.equal(moveSearch().value, "arquivo vazio");
    assert.equal(findBookmark("500").parentId, folder.id);
    rejectMove = false;
    await act(async () => { key("Enter"); await settle(); });
    assert.equal(movePanel(), null);
    assert.equal(findBookmark("500").parentId, empty.id);
    assert.equal(doc.activeElement, node("500"));
    assert.equal(query(".bm-move-confirmed"), null);
    await act(async () => key("m"));
    await filterDestinations(folder.title);
    const position = movePanel().querySelector('input[type=number]');
    await act(async () => { position.value = "0"; Simulate.change(position); });
    assert.ok(movePanel().querySelector(".ui-button-primary").disabled);
    await act(async () => { position.value = position.max; Simulate.change(position); });
    assert.equal(movePanel().querySelector(".ui-button-primary").disabled, false);
    await act(async () => { movePanel().querySelector(".ui-button-primary").click(); await settle(); });
    assert.equal(findBookmark("500").parentId, folder.id);
    assert.equal(doc.activeElement, node("500"));

    const layout = query(".bm-layout");
    let captured = false;
    layout.setPointerCapture = () => { captured = true; };
    layout.hasPointerCapture = () => captured;
    layout.releasePointerCapture = () => { captured = false; };
    let hit;
    doc.elementFromPoint = () => hit?.();
    const itemPointer = (kind, target, x, y, buttons) => {
      const event = new w.MouseEvent(kind, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons });
      Object.defineProperties(event, { pointerType: { value: "mouse" }, pointerId: { value: 25 } });
      target.dispatchEvent(event);
    };
    const startItem = id => itemPointer("pointerdown", node(id), 0, 0, 1);
    const targetItem = (id, y = 20) => {
      hit = () => node(id);
      node(id).getBoundingClientRect = () => ({ top: 0, height: 40 });
      itemPointer("pointermove", layout, 30, y, 1);
    };
    const releaseItem = (y = 20) => itemPointer("pointerup", layout, 30, y, 0);
    const frameBounds = frame.getBoundingClientRect;
    frame.getBoundingClientRect = () => ({left: 0, top: 0, width: 800, height: 600});
    const startScroll = frame.scrollTop;
    await act(async () => {
      startItem("500");
      hit = () => canvas;
      itemPointer("pointermove", layout, 400, 594, 1);
      stepCameraAnimation();
    });
    assert.ok(frame.scrollTop > startScroll);
    assert.equal(captured, true);
    assert.ok(query(".bm-drop-hint"));
    await act(async () => w.dispatchEvent(new w.Event("blur")));
    assert.equal(captured, false);
    assert.equal(query(".bm-drop-hint"), null);
    assert.equal(animationFrames.size, 0);
    assert.equal(findBookmark("500").parentId, folder.id);
    frame.getBoundingClientRect = frameBounds;
    await act(async () => key("r"));
    await hover("4");
    await act(async () => {
      const bookmark = node("501");
      startItem("501");
      hit = () => bookmark;
      itemPointer("pointermove", bookmark, 8, 0, 1);
      itemPointer("pointerup", bookmark, 8, 0, 0);
      bookmark.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    });
    assert.equal(captured, false);
    assert.equal(tabs.pop()[1].url, alphabeticalTwin.url);
    await act(async () => w.dispatchEvent(new w.Event("pagehide")));
    await act(async () => {
      node("501").focus();
      startItem("501");
      targetItem("500", 38);
    });
    assert.equal(node("500").closest(".bm-point").dataset.drop, "after");
    await act(async () => { releaseItem(38); await settle(); });
    assert.deepEqual(childIds(folder), ["502", "6", "3", "500", "501"]);
    assert.equal(current(), "Bookmark root");
    assert.equal(node("4").closest(".bm-point").dataset.hovered, "true");
    assert.equal(doc.activeElement, node("501"));
    await act(async () => itemPointer("pointermove", node("500"), 30, 38, 0));
    assert.equal(node("4").closest(".bm-point").dataset.hovered, "true");
    await act(async () => node("4").click());
    await act(async () => { startItem("501"); targetItem("502"); });
    assert.equal(node("502").closest(".bm-point").dataset.drop, "inside");
    await act(async () => { releaseItem(); await settle(); });
    assert.deepEqual(childIds(empty), ["501"]);

    await act(async () => node("502").click());
    assert.equal(current(), "Arquivo vazio");
    await act(async () => {
      startItem("501");
      hit = () => query('[data-trail-id="4"]');
      itemPointer("pointermove", layout, 30, 20, 1);
      await new Promise(resolve => setTimeout(resolve, 475));
    });
    assert.equal(current(), folder.title);
    await act(async () => {
      targetItem("6");
      await new Promise(resolve => setTimeout(resolve, 475));
    });
    assert.ok(node("7"));
    await act(async () => {
      targetItem("7");
      await new Promise(resolve => setTimeout(resolve, 475));
    });
    assert.ok(node("9"));
    await act(async () => targetItem("9", 38));
    assert.equal(node("9").closest(".bm-point").dataset.drop, "after");
    const secondGuide = { id: "505", parentId: "7", title: "Zebra", url: "https://example.test/last-guide" };
    reference.children[0].children.push(secondGuide);
    await act(async () => { bookmarks.onCreated.fire(secondGuide.id, secondGuide); await settle(); });
    const firstRow = node("9").closest(".bm-point");
    const lastRow = node("505").closest(".bm-point");
    const gapX = (parseFloat(firstRow.style.left) + 10) * 1.08;
    const gapY = (parseFloat(firstRow.style.top) + parseFloat(firstRow.style.height) + 1) * 1.08;
    await act(async () => {
      hit = () => canvas;
      itemPointer("pointermove", layout, gapX, gapY, 1);
    });
    assert.equal(firstRow.dataset.drop, "after");
    assert.equal(lastRow.dataset.drop, undefined);
    await act(async () => { itemPointer("pointerup", layout, gapX, gapY, 0); await settle(); });
    assert.equal(alphabeticalTwin.parentId, "7");
    assert.deepEqual(childIds(reference.children[0]), ["501", "9", "505"]);
    assert.equal(current(), folder.title);
    assert.equal(node("7").closest(".bm-point").dataset.hovered, "true");
    assert.ok(node("501"));

    await hover("6");
    assert.ok(node("7"));
    await act(async () => { startItem("6"); targetItem("7"); releaseItem(); });
    assert.equal(reference.parentId, folder.id);
    await act(async () => {
      startItem("500");
      hit = () => null;
      itemPointer("pointermove", layout, 30, 20, 1);
      releaseItem();
    });
    assert.equal(findBookmark("500").parentId, folder.id);
    rejectMove = true;
    const toRoot = () => {
      startItem("500");
      hit = () => query('[data-trail-id="0"]');
      itemPointer("pointermove", layout, 30, 20, 1);
      releaseItem();
    };
    await act(async () => { toRoot(); await settle(); });
    assert.match(query(".bm-notice").textContent, /Could not save the bookmark order/);
    assert.equal(findBookmark("500").parentId, folder.id);
    rejectMove = false;
    // Use a second link to exercise the browser's fixed Bookmarks Bar destination.
    await act(async () => {
      startItem("3");
      hit = () => query('[data-trail-id="0"]');
      itemPointer("pointermove", layout, 30, 20, 1);
      releaseItem();
      await settle();
    });
    assert.equal(item.parentId, "1");
    await act(async () => key("r"));
    await act(async () => { startItem("3"); targetItem("4"); releaseItem(); await settle(); });
    assert.equal(item.parentId, folder.id);
    await act(async () => node("4").click());
    const confirmation = () => query(".bm-remove-bookmark");
    const confirm = () => confirmation().querySelector(".bm-remove-actions button:last-child");
    // Removing a styled folder also prunes its stored style. The storage event
    // invalidates the first getTree, so wait for React to commit the new tree.
    async function confirmRemoval(id, doubleClick = false) {
      const reads = treeReads;
      await act(async () => {
        confirm().click();
        if (doubleClick) confirm().click();
      });
      assert.equal(findBookmark(id), undefined);
      const deadline = performance.now() + 5000;
      while ((treeReads === reads || node(id)) && performance.now() < deadline) {
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
      }
      assert.ok(treeReads > reads, "expected a fresh bookmark tree after removal");
    }
    await act(async () => action("500", "Remove bookmark").click());
    assert.match(confirmation().textContent, /Novo favorito/);
    assert.equal(doc.activeElement.textContent, "Cancel");
    await act(async () => key("Escape"));
    assert.equal(confirmation(), null);
    assert.ok(node("500"));
    assert.deepEqual(removedBookmarks, []);
    await act(async () => action("500", "Remove bookmark").click());
    rejectRemove = true;
    await act(async () => confirm().click());
    assert.match(confirmation().querySelector("[role=alert]").textContent, /Could not remove this bookmark/);
    assert.ok(node("500"));
    rejectRemove = false;
    await confirmRemoval("500", true);
    assert.equal(confirmation(), null);
    assert.equal(node("500"), null);
    assert.ok(node("3"));
    assert.deepEqual(removedBookmarks, [["bookmark", "500"]]);
    await act(async () => action("4", "Remove folder").click());
    assert.match(confirmation().textContent, /Infraestrutura digital/);
    assert.match(confirmation().textContent, /all its contents/);
    await confirmRemoval("4");
    assert.equal(confirmation(), null);
    assert.equal(node("4"), null);
    assert.equal(values[stylesKey], undefined);
    assert.equal(current(), "Bookmark root");
    assert.deepEqual(removedBookmarks, [["bookmark", "500"], ["folder", "4"]]);
    await act(async () => key("Escape"));
    assert.equal(query("dialog").open, false);
    assert.equal(bookmarks.onChanged.count(), 0);
    assert.equal(bookmarks.onImportBegan.count(), 0);
    assert.equal(bookmarks.onImportEnded.count(), 0);

    await act(async () => query(".bm-trigger").click());
    await act(async () => settingsToggle().click());
    await adjustSensitivity(135);
    await act(async () => query('.bm-header button[aria-label="Close"]').click());
    await act(async () => query(".bm-trigger").click());
    assert.equal(settingsPanel().hidden, true);
    await act(async () => settingsToggle().click());
    assert.equal(sensitivitySlider().value, "135");
    await act(async () => query('.bm-header button[aria-label="Close"]').click());

    const setting = () => query("#root input[type=checkbox]");
    rejectAutoOpen = true;
    await act(async () => setting().click());
    assert.equal(setting().checked, true);
    assert.equal(values[autoOpenKey], undefined);
    assert.match(query("#root [role=alert]").textContent, /could not be saved/);
    rejectAutoOpen = false;
    await act(async () => query("#root [role=alert] button").click());
    assert.equal(values[autoOpenKey], true);
    assert.equal(query("dialog").open, false);
    // The long column was exercised above. Only one child is needed for startup hover.
    archive.children = archiveLinks.slice(0, 1);
    await act(async () => renderPage(2, false));
    assert.equal(query(".bm-trigger"), null);
    assert.equal(query("dialog").open, true);
    assert.ok(search());
    assert.ok(doc.activeElement === search());
    // Automatic opening must allow hover before a click, even after blur.
    const startupFrame = query(".bm-viewport");
    await act(async () => w.dispatchEvent(new w.Event("blur")));
    await hover("2");
    assert.ok(node("10"));
    assert.equal(node("2").parentElement.dataset.pinned, undefined);
    assert.equal(doc.activeElement, search());
    await act(async () => Simulate.pointerLeave(startupFrame, { pointerType: "mouse" }));
    assert.equal(node("10"), null);
    await hover("2");
    assert.ok(node("10"));
    await act(async () => w.dispatchEvent(new w.Event("focus")));
    await searchFor("arquivo");
    assert.equal(node("10"), null);
    await hover("2");
    assert.equal(node("10"), null);
    await searchFor("");
    await hover("2");
    assert.ok(node("10"));
    assert.equal(doc.activeElement, search());
    await act(async () => Simulate.pointerLeave(startupFrame, { pointerType: "mouse" }));
    await act(async () => settingsToggle().click());
    assert.equal(sensitivitySlider().value, "135");
    await act(async () => settingsToggle().click());
    await searchFor("arquivo");
    assert.match(query('.bm-search [aria-selected="true"]').textContent, /Arquivo/);
    await act(async () => key("Escape"));
    assert.equal(search(), null);
    assert.equal(query("dialog").open, true);
    await act(async () => query('.bm-header button[aria-label="Close"]').click());
    assert.equal(query("dialog").open, false);
    await act(async () => setting().click());
    assert.equal(values[autoOpenKey], false);
    await act(async () => renderPage(3, false));
    assert.equal(query("dialog").open, false);

    values[autoOpenKey] = true;
    const links = ["Alpha", "Beta", "Gamma", "Delta"].map(title => ({
      id: title, parentId: "1", title, url: "https://ranking.test/",
    }));
    tree.children = [{ id: "1", title: "Barra", children: links }];
    const options = () => [...doc.querySelectorAll(".bm-search [role=option] strong")].map(el => el.textContent);
    const google = "Search Google for «ranking»";
    await act(async () => renderPage(4, false));
    for (const empty of ["", "   "]) {
      await searchFor(empty);
      assert.deepEqual(options(), []);
    }
    await searchFor("alpha");
    assert.deepEqual(options(), ["Alpha", "Search Google for «alpha»"]);
    await searchFor("ranking");
    assert.deepEqual(options(), ["Alpha", "Beta", "Gamma", "Delta", google]);
    await act(async () => key("ArrowUp"));
    await act(async () => key("ArrowUp"));
    assert.equal(values[countsKey].Delta, undefined);
    await act(async () => auxClick(selectedOption()));
    assert.equal(values[countsKey].Delta, 1);
    assert.equal(options()[0], "Delta");
    await act(async () => key("Enter"));
    assert.equal(values[countsKey].Delta, 2);
    links.push(
      { id: "World", parentId: "1", title: "World", url: "https://world.test/x" },
      { id: "Xbox", parentId: "1", title: "Xbox", url: "https://xbox.test/" },
      { id: "X", parentId: "1", title: "X", url: "https://x.com/" },
    );
    await act(async () => renderPage(5, false));
    await searchFor("world");
    await act(async () => auxClick(selectedOption()));
    await searchFor("x");
    assert.deepEqual(options(), ["World", "X", "Xbox", "Search Google for «x»"]);
    assert.equal(selectedOption().querySelector("strong").textContent, "World");
    await searchFor("ranking");
    assert.deepEqual(options(), ["Delta", "Alpha", "Beta", "Gamma", google]);
    await act(async () => doc.querySelectorAll(".bm-search [role=option]")[2].click());
    assert.equal(values[countsKey].Beta, 1);
    links.splice(2, 1);
    await act(async () => renderPage(6, false));
    await searchFor("ranking");
    assert.deepEqual(options(), ["Delta", "Beta", "Alpha", google]);
    await act(async () => auxClick(doc.querySelectorAll(".bm-search [role=option]")[1]));
    assert.deepEqual(options(), ["Beta", "Delta", "Alpha", google]);
    const beforeGoogle = JSON.stringify(values[countsKey]);
    const toggleGoogle = () => act(async () => {
      const googleMode = search().placeholder === "Search Google";
      const caret = googleMode ? 0 : search().value.length;
      search().setSelectionRange(caret, caret);
      assert.equal(key(googleMode ? "ArrowLeft" : "ArrowRight"), false);
      assert.equal(doc.activeElement, search());
    });
    await act(async () => key("ArrowUp"));
    const previousSelection = selectedOption().textContent;
    assert.ok(locate());
    const beforeToggle = tabs.length;
    assert.match(query(".bm-search-hints").textContent, /Tab.*edit URL/);
    search().setSelectionRange(2, 2);
    await act(async () => assert.equal(key("ArrowRight"), true));
    search().select();
    await act(async () => assert.equal(key("ArrowRight"), true));
    await act(async () => assert.equal(key("Tab", {shiftKey:true}), true));
    await act(async () => assert.equal(key("Tab"), false));
    assert.equal(search().value, "https://ranking.test/");
    assert.equal(search().selectionStart, search().value.length);
    assert.equal(query(".bm-search-hints"), null);
    await act(async () => assert.equal(key("ArrowRight"), true));
    await searchFor("javascript:alert(1)");
    await act(async () => key("Enter"));
    assert.equal(search().hasAttribute("aria-invalid"), false);
    assert.equal(query('.bm-search [role="alert"]'), null);
    assert.equal(tabs.length, beforeToggle);
    await searchFor("https://ranking.test/temporary");
    await act(async () => key("Escape"));
    assert.equal(search().value, "ranking");
    assert.equal(selectedOption().textContent, previousSelection);
    assert.equal(links[0].url, "https://ranking.test/");
    assert.equal(tabs.length, beforeToggle);
    await act(async () => key("Shift", { shiftKey: true }));
    assert.ok(locate());
    await toggleGoogle();
    assert.deepEqual(options(), [google]);
    assert.ok(query(".bm-search-field > i > svg"));
    assert.ok(query('.bm-search [role="option"] > i > svg'));
    assert.equal(search().placeholder, "Search Google");
    await act(async () => assert.equal(key("Tab"), true));
    assert.equal(locate(), null);
    assert.equal(tabs.length, beforeToggle);
    search().setSelectionRange(2, 2);
    await act(async () => assert.equal(key("ArrowLeft"), true));
    await act(async () => key("ArrowDown"));
    await act(async () => w.dispatchEvent(new w.Event("blur")));
    await act(async () => search().blur());
    await act(async () => search().focus());
    assert.deepEqual(options(), [google]);
    await toggleGoogle();
    assert.equal(search().value, "ranking");
    assert.equal(selectedOption().textContent, previousSelection);
    assert.ok(query('.bm-search-field > [data-icon="search"]'));
    assert.deepEqual(options(), ["Beta", "Delta", "Alpha", google]);
    await toggleGoogle();
    await act(async () => key("Escape"));
    await act(async () => key("f"));
    assert.equal(search().placeholder, "Search bookmarks and history");
    await searchFor("");
    for (const method of ["click", "keyboard"]) {
      await toggleGoogle();
      assert.deepEqual(options(), []);
      assert.ok(query(".bm-search-field > i > svg"));
      await searchFor("ranking");
      assert.deepEqual(options(), [google]);
      if (method === "click") {
        assert.equal(selectedOption().dispatchEvent(new w.MouseEvent("mousedown", {
          button: 0, bubbles: true, cancelable: true,
        })), false);
        await act(async () => selectedOption().click());
      } else {
        await act(async () => key("Enter"));
      }
      assert.equal(tabs.at(-1)[1].url, "https://www.google.com/search?q=ranking");
      assert.equal(JSON.stringify(values[countsKey]), beforeGoogle);
      await act(async () => renderPage("tab-" + method, false));
    }
    assert.equal(tabs.length, beforeToggle + 2);
    await searchFor("alpha");
    await act(async () => key("Tab"));
    await searchFor("https://ranking.test/temporary");
    await act(async () => key("Enter"));
    assert.equal(tabs.at(-1)[1].url, "https://ranking.test/temporary");
    assert.equal(links[0].url, "https://ranking.test/");
    assert.equal(JSON.stringify(values[countsKey]), beforeGoogle);
    await act(async () => renderPage("after-draft", false));
    await searchFor("alpha");
    await act(async () => key("Tab"));
    await searchFor("");
    assert.equal(search().placeholder, "Search bookmarks and history");
    assert.equal(doc.activeElement, search());
    assert.equal(query('.bm-search [role="alert"]'), null);
    assert.deepEqual(options(), []);
    await searchFor("rockstar.com");
    assert.equal(selectedOption().textContent, "https://rockstar.com/");
    await toggleGoogle();
    assert.deepEqual(options(), ["Search Google for «rockstar.com»"]);
    await toggleGoogle();
    await act(async () => key("Enter"));
    assert.equal(tabs.at(-1)[1].url, "https://rockstar.com/");
    await act(async () => renderPage("after-domain", false));
    const term = "café & pão";
    for (const method of ["click", "keyboard"]) {
      const before = tabs.length;
      await searchFor(term);
      assert.deepEqual(options(), ["Search Google for «café & pão»"]);
      assert.equal(tabs.length, before);
      await act(async () => method === "click" ? selectedOption().click() : key("Enter"));
      assert.equal(tabs.length, before + 1);
      assert.equal(tabs.at(-1)[1].url, "https://www.google.com/search?q=caf%C3%A9+%26+p%C3%A3o");
      assert.equal(JSON.stringify(values[countsKey]), beforeGoogle);
      tree.children = [];
      await act(async () => renderPage(method, false));
    }

    tree.children = [{ id: "1", title: "Barra", children: [...links, { id: "5000", parentId: "1", title: "ranking", children: [] }] }];
    browser.history = { search: async ({ text }) => {
      if (text === "visited") return [{ title: "Visited", url: "https://visited.test/ranking" }];
      assert.equal(text, "ranking");
      return [
        { title: "Duplicate", url: "https://ranking.test/" },
        { title: "Less popular duplicate", url: "https://popular.test/ranking", visitCount: 1 },
        { title: "Unsafe", url: "javascript:alert(1)" },
        { title: "Visited", url: "https://visited.test/ranking", visitCount: 2, lastVisitTime: 200 },
        { title: "Popular", url: "https://popular.test/ranking", visitCount: 9, lastVisitTime: 100 },
        { title: "Recent", url: "https://recent.test/ranking", visitCount: 2, lastVisitTime: 300 },
      ];
    } };
    await act(async () => renderPage("history", false));
    await searchFor("ranking");
    await searchFor("visited");
    await act(async () => new Promise(resolve => setTimeout(resolve, 220)));
    assert.deepEqual(options(), ["Visited", "Search Google for «visited»"]);
    assert.match(selectedOption().textContent, /Visited/);
    await searchFor("ranking");
    await act(async () => new Promise(resolve => setTimeout(resolve, 220)));
    assert.deepEqual(options(), ["Beta", "Delta", "Alpha", "ranking", "Popular", "Recent", "Visited", google]);
    await act(async () => key("ArrowUp"));
    await act(async () => key("ArrowUp"));
    assert.match(selectedOption().textContent, /History/);
    const icon = selectedOption().querySelector("img.bm-favicon");
    assert.equal(new URL(icon.src).searchParams.get("pageUrl"), "https://visited.test/ranking");
    assert.equal(query(".bm-locate"), null);
    await act(async () => auxClick(selectedOption()));
    assert.deepEqual({ ...newTabs.pop() }, { url: "https://visited.test/ranking", active: false });
    await act(async () => key("Tab"));
    assert.equal(search().value, "https://visited.test/ranking");
    await searchFor("visited.test/temporary");
    await act(async () => key("Enter"));
    assert.equal(tabs.at(-1)[1].url, "https://visited.test/temporary");
    await act(async () => renderPage("history-direct", false));
    await searchFor("visited");
    await act(async () => new Promise(resolve => setTimeout(resolve, 220)));
    await act(async () => key("Enter"));
    assert.equal(tabs.at(-1)[1].url, "https://visited.test/ranking");
    assert.equal(JSON.stringify(values[countsKey]), beforeGoogle);
  } finally {
    await act(async () => renderer.unmount());
    w.close();
    global.window = previous.window;
    global.document = previous.document;
    global.IS_REACT_ACT_ENVIRONMENT = previous.flag;
  }
});
