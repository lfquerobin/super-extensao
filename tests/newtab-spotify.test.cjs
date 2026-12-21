const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto, createHash } = require("node:crypto");
const { resolve } = require("node:path");
const load = require("./helpers/load-ts.cjs");

test("Spotify bicubic enlargement preserves colour, interpolates edges and centres the crop", () => {
  const worker = { self: {}, ImageData: class {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  } };
  require("node:vm").runInNewContext(require("node:fs").readFileSync(
    resolve(__dirname, "../newtab/album-resize.js"), "utf8"), worker);
  const solid = worker.enlarge({ width: 1, height: 1, data: [225, 117, 41, 255] }, 7, 5);
  assert.deepEqual([...solid.data], Array(35).fill([225, 117, 41, 255]).flat());
  const input = { width: 2, height: 2, data: [
    0, 0, 0, 255, 255, 0, 0, 255,
    0, 255, 0, 255, 255, 255, 0, 255,
  ] };
  const square = worker.enlarge(input, 6, 6);
  const wide = worker.enlarge(input, 6, 4);
  assert.deepEqual(wide.data, square.data.slice(24, -24));
  assert.equal(square.data[8], 76, "Catmull-Rom at one third of the red gradient");
  assert.equal(square.data[12], 179);
  assert.deepEqual([...square.data.slice(-4)], [255, 255, 0, 255]);
});

function fixture(cache = new Map()) {
  const values = {};
  const requests = [];
  const responses = [];
  let authorize, callbackState;
  const redirect = "https://test.chromiumapp.org/spotify";
  const listeners = new Set();
  const changed = changes => listeners.forEach(listener => listener(changes,"local"));
  const local = {
    async get(keys) { return Object.fromEntries(keys.map(key => [key, values[key]])); },
    async set(data) { Object.assign(values, data); changed(data); },
    async remove(key) { delete values[key]; changed({[key]:undefined}); },
  };
  const app = load(resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/spotify.ts"), {
    localStorage: {
      getItem: key => cache.get(key) ?? null,
      setItem: (key, value) => cache.set(key, value),
      removeItem: key => cache.delete(key),
    },
    chrome: { storage: { local, onChanged: {
      addListener: listener => listeners.add(listener), removeListener: listener => listeners.delete(listener),
    } }, identity: {
      getRedirectURL: () => redirect,
      async launchWebAuthFlow({ url, interactive }) {
        assert.equal(interactive, true);
        authorize = new URL(url);
        return redirect + "?code=example-code&state=" + (callbackState ?? authorize.searchParams.get("state"));
      },
    } },
    navigator: { locks: { request: (_name, action) => action() } },
    crypto: webcrypto, TextEncoder, URLSearchParams, btoa, AbortController, DOMException,
    async fetch(url, options) {
      assert.ok(responses.length, "unexpected fetch");
      requests.push({ url, ...options });
      return responses.shift();
    },
  });
  const id = "a".repeat(32);
  const token = (access = "example-access") => Response.json({ access_token: access, refresh_token: "example-refresh", expires_in: 3600 });
  async function connect() {
    await app.saveSpotifySetting({ enabled: true, clientId: id });
    responses.push(token());
    await app.connectSpotify();
    return (await app.readSpotifySettings()).session;
  }
  return { app, id, token, connect, requests, responses, invalidateState: (invalid = true) => { callbackState = invalid ? "invalid" : undefined; }, authorize: () => authorize };
}

test("the player is off by default and signs in with a verified PKCE callback", async () => {
  const f = fixture();
  assert.equal((await f.app.readSpotifySettings()).enabled, false);
  await assert.rejects(f.app.saveSpotifySetting({ clientId: "bad" }), { kind: "auth" });
  await f.connect();
  const settings = await f.app.readSpotifySettings();
  assert.equal(settings.connected, true);
  assert.equal(settings.clientId, f.id);
  assert.doesNotMatch(JSON.stringify(settings), /example-access|example-refresh/);
  const query = f.authorize().searchParams;
  const params = f.requests[0].body;
  assert.equal(query.get("code_challenge_method"), "S256");
  assert.equal(query.get("code_challenge"), createHash("sha256").update(params.get("code_verifier")).digest("base64url"));
  assert.equal(query.get("redirect_uri"), f.app.spotifyRedirect());
  assert.equal(params.has("client_secret"), false);
  f.invalidateState();
  await assert.rejects(f.app.connectSpotify(), { kind: "auth" });
  assert.equal(f.requests.length, 1);
});

test("playback is scoped to the active, enabled authorization and retries an expired token only once", async () => {
  const f = fixture();
  const session = await f.connect();
  const { signal } = new AbortController();
  f.responses.push(new Response(null, { status: 401 }), f.token("renewed"), Response.json({
    is_playing: true, progress_ms: 32000, item: {
      type: "track", name: "Fictional track", duration_ms: 200000, artists: [{ name: "Artist" }],
      album: { images: [
        { url: "https://i.scdn.co/image/small", width: 64, height: 64 },
        { url: "https://not-spotify.test/art", width: 1200, height: 1200 },
        { url: "https://i.scdn.co/image/large", width: 640, height: 640 },
        { url: "https://i.scdn.co/image/thumb", width: 300, height: 300 },
      ] },
      external_urls: { spotify: "https://open.spotify.com/track/demo" },
    },
  }));
  const track = await f.app.spotifyPlayback(signal, session);
  assert.equal(track.artists, "Artist");
  assert.equal(track.progress, 32000);
  assert.equal(track.artwork, "https://i.scdn.co/image/large");
  assert.equal(track.cover, "https://i.scdn.co/image/thumb");
  assert.equal(f.requests.at(-1).headers.Authorization, "Bearer renewed");
  f.responses.push(new Response(null, { status: 204 }));
  await f.app.spotifyCommand("next", signal, session);
  assert.equal(f.requests.at(-1).method, "POST");
  assert.match(f.requests.at(-1).url, /\/player\/next$/);
  f.responses.push(new Response(null, { status: 204 }));
  assert.equal(await f.app.spotifyPlayback(signal, session), null);
  const count = f.requests.length;
  await f.app.saveSpotifySetting({ enabled: false });
  await assert.rejects(f.app.spotifyPlayback(signal, session), { kind: "auth" });
  await f.app.saveSpotifySetting({ albumBackground: true });
  assert.equal((await f.app.readSpotifySettings()).albumBackground, true);
  f.responses.push(new Response(null, { status: 204 }));
  assert.equal(await f.app.spotifyPlayback(signal, session), null);
  await assert.rejects(f.app.spotifyCommand("pause", signal, session), { kind: "auth" });
  await f.app.disconnectSpotify();
  assert.equal((await f.app.readSpotifySettings()).connected, false);
  assert.equal(f.requests.length, count + 1);
  for (const call of f.requests) {
    assert.equal(call.redirect, "error");
    assert.equal(call.cache, "no-store");
    assert.equal(call.credentials, "omit");
  }
});

test("Spotify rate limits suspend subsequent reads and commands across tabs", async () => {
  const cache = new Map();
  const f = fixture(cache), other = fixture(cache);
  const session = await f.connect(), otherSession = await other.connect();
  const { signal } = new AbortController();
  f.responses.push(new Response(null, { status: 429, headers: { "Retry-After": "17" } }));
  await assert.rejects(f.app.spotifyPlayback(signal, session), error => error.kind === "rate" && error.retryAt > Date.now() + 15000);
  await assert.rejects(f.app.spotifyCommand("pause", signal, session), { kind: "rate" });
  assert.equal(f.requests.length, 2);
  await assert.rejects(other.app.spotifyPlayback(signal, otherSession), { kind: "rate" });
  assert.equal(other.requests.length, 1);
});

test("Spotify quota responses respect Retry-After even in a different tab", async () => {
  const cache = new Map();
  const first = fixture(cache), second = fixture(cache);
  const session = await first.connect(), other = await second.connect();
  first.responses.push(Response.json({ error: { reason: "QUOTA_EXCEEDED" } }, {
    status: 429, headers: { "Retry-After": "3600" },
  }));
  const { signal } = new AbortController();
  await assert.rejects(first.app.spotifyPlayback(signal, session),
    error => error.kind === "quota" && error.retryAt > Date.now() + 3599000);
  await assert.rejects(second.app.spotifyPlayback(signal, other), { kind: "rate" });
  assert.equal(second.requests.length, 1);
});

test("disconnecting clears cached artwork and playback without clearing unrelated settings", async () => {
  const cache = new Map([["unrelated", "keep"]]);
  const f = fixture(cache);
  await f.connect();
  for (const suffix of ["", ".image", ".image.url"]) cache.set("bm.spotify.preview.v1" + suffix, "cached");
  await f.app.disconnectSpotify();
  assert.deepEqual([...cache], [["unrelated", "keep"]]);
});

test("incomplete playback and invalid refresh data are errors, while repeated 401 invalidates the grant", async () => {
  const f = fixture();
  const session = await f.connect();
  const poll = () => f.app.spotifyPlayback(new AbortController().signal, session);
  const denied = () => new Response(null, { status: 401 });
  f.responses.push(Response.json({ is_playing: true, item: { type: "track", name: "Incomplete" } }));
  await assert.rejects(poll(), { kind: "network" });
  f.responses.push(denied(), Response.json({ access_token: "bad-expiry", expires_in: "unknown" }));
  await assert.rejects(poll(), { kind: "network" });
  assert.equal((await f.app.readSpotifySettings()).connected, true);
  f.responses.push(denied(), f.token("renewed"), denied());
  await assert.rejects(poll(), { kind: "auth" });
  assert.equal((await f.app.readSpotifySettings()).connected, false);
  assert.equal(f.responses.length, 0);
});

test("concurrent Spotify tabs reuse only a recent confirmed poll in their own session", async () => {
  const fs = require("node:fs"), ts = require("typescript"), vm = require("node:vm");
  const source = resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/SpotifyPlayer.tsx");
  const code = ts.transpileModule(fs.readFileSync(source, "utf8") + "\nexport { pollPlayback };", {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
  });
  const store = new Map(), locks = new Map();
  let reads = 0;
  function tab(session) {
    const exports = {};
    vm.runInNewContext(code.outputText, {
      exports, Date, DOMException,
      localStorage: { getItem: key => store.get(key), setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
      navigator: { locks: { request(name, fn) {
        const next = (locks.get(name) || Promise.resolve()).then(fn);
        locks.set(name, next.catch(() => {}));
        return next;
      } } },
      require: id => id !== "./spotify" ? {} : {
        spotifyPlayback: async () => {
          reads++;
          return { title: "Song", artists: "Artist", url: "https://open.spotify.com/track/test",
            duration: 60000, progress: 0, sampledAt: Date.now(), playing: true };
        },
      },
    });
    return (force = false) => exports.pollPlayback({ connected: true, session }, new AbortController().signal, force);
  }
  const first = tab("a"), second = tab("a");
  const tracks = await Promise.all([first(), second()]);
  assert.equal(tracks[1].title, "Song");
  assert.equal(reads, 1);
  await second(true);
  assert.equal(reads, 2, "a command or retry forces a live update");
  await tab("b")();
  assert.equal(reads, 3);
  const key = "bm.spotify.preview.v1";
  store.set(key, JSON.stringify({ ...JSON.parse(store.get(key)), started: Date.now() - 6000 }));
  await tab("b")();
  assert.equal(reads, 4, "old previews are never used as fresh playback");
});

test("Spotify keeps failed toggles for retry and commits only valid Client IDs without blur", async t => {
  const React = require("../newtab/node_modules/react");
  const { createRoot } = require("../newtab/node_modules/react-dom/client");
  const { act, Simulate } = require("../newtab/node_modules/react-dom/test-utils");
  const { JSDOM } = require("jsdom");
  const fs = require("node:fs"), ts = require("typescript"), vm = require("node:vm");
  const dom = new JSDOM("<main></main>");
  const previous = [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT];
  [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT] = [dom.window, dom.window.document, true];
  const root = createRoot(document.querySelector("main"));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT] = previous;
  });
  const exports = {}, writes = [];
  const settings = { enabled: false, clientId: "", connected: false };
  const source = resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/SpotifyPlayer.tsx");
  const code = ts.transpileModule(fs.readFileSync(source, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
  });
  const dependencies = {
    react: React,
    "../../../locales/ui": { t: value => value },
    "../../../ui": require("./newtab-ui-fixture.cjs"),
    "./spotify": {
      validSpotifyClient: value => /^[a-f0-9]{32}$/.test(value),
      spotifyRedirect: () => "https://example.test",
      async saveSpotifySetting(patch) {
        writes.push({ ...patch });
        if (writes.length === 1) throw Error("storage unavailable");
        Object.assign(settings, patch);
      },
    },
  };
  vm.runInNewContext(code.outputText, { exports, require: id => dependencies[id] || {} });
  await act(async () => root.render(React.createElement(exports.SpotifyMapSettings, { settings })));
  const checkbox = document.querySelector("input[type=checkbox]");
  await act(async () => checkbox.click());
  assert.equal(settings.enabled, false);
  assert.equal(checkbox.checked, true);
  await act(async () => [...document.querySelectorAll("button")].find(node => node.textContent === "Try again").click());
  assert.equal(settings.enabled, true);
  const input = document.querySelector("input[type=text]");
  const enter = value => act(async () => { input.value = value; Simulate.change(input); });
  await enter("abc");
  assert.equal(writes.length, 2);
  await enter("a".repeat(32));
  assert.equal(settings.clientId, "a".repeat(32));
  await enter("");
  await enter("b".repeat(32));
  assert.equal(settings.clientId, "b".repeat(32));
  assert.equal(writes.length, 4, "replacing a key does not persist temporary empty input");
});

test("the Spotify backdrop fades across album, playback, map and setting changes", async () => {
  const React = require("../newtab/node_modules/react");
  const { createRoot } = require("../newtab/node_modules/react-dom/client");
  const { act } = require("../newtab/node_modules/react-dom/test-utils");
  const { JSDOM } = require("jsdom");
  const fs = require("node:fs"), ts = require("typescript"), vm = require("node:vm");
  const dom = new JSDOM('<div class="Dashboard"><div class="Background"></div></div><main id="root"></main>', { pretendToBeVisual: true });
  const previous = [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT];
  [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT] = [dom.window, dom.window.document, true];
  const exports = {}, calls = [];
  const { document } = dom.window;
  const fixtureTrack = {
    title: "Demo", artists: "Artist", cover: "https://i.scdn.co/image/thumb",
    artwork: "https://i.scdn.co/image/large", url: "https://open.spotify.com/track/demo",
    playing: true, progress: 1000, duration: 240000, sampledAt: Date.now(),
  };
  let playback = fixtureTrack;
  const stored = new Map([["bm.spotify.preview.v1", "{"]]); // A live response must repair truncated JSON.
  const localStorage = {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: key => stored.delete(key),
  };
  const cachedImage = "data:image/jpeg;base64,YWJj";
  const scheduled = new Map(), loading = new Map(), tickers = new Set();
  let timer = 0;
  const dependencies = {
    react: React,
    "react-dom": require("../newtab/node_modules/react-dom"),
    "../../../locales/ui": { t: value => value },
    "../../../ui": require("./newtab-ui-fixture.cjs"),
    "../../../views/shared": { Icon: () => null },
    "../../../../../ui/modal": require("../ui/modal"),
    "./spotify": {
      SpotifyError: class extends Error {},
      spotifyPlayback: async () => playback,
      spotifyCommand: async value => calls.push(value),
    },
  };
  const source = resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/SpotifyPlayer.tsx");
  const code = ts.transpileModule(fs.readFileSync(source, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
  });
  const jobs = [];
  vm.runInNewContext(code.outputText, {
    exports, document, window: dom.window, Date, AbortController, localStorage,
    Worker: class {
      constructor(url) { this.url = url; jobs.push(this); }
      postMessage(data) { this.data = data; }
      terminate() { this.stopped = true; }
    },
    setInterval(fn) { tickers.add(fn); return fn; },
    clearInterval(fn) { tickers.delete(fn); },
    fetch: async () => ({ ok: true, blob: async () => ({ size: 3, type: "image/jpeg" }) }),
    FileReader: class {
      readAsDataURL() { this.result = cachedImage; this.onload(); }
    },
    setTimeout(fn, delay) {
      scheduled.set(++timer, { fn, delay });
      return timer;
    },
    clearTimeout(id) { scheduled.delete(id); },
    Image: class {
      set src(value) {
        if (value === fixtureTrack.artwork || value === cachedImage) this.onload?.();
        else loading.set(value, this);
      }
    },
    require: id => dependencies[id],
  });
  const root = createRoot(document.getElementById("root"));
  const wallpaper = document.querySelector(".Dashboard > .Background");
  function MapPreview({ active, albumBackground, showPlayer }) {
    const [artwork, setArtwork] = React.useState();
    const settings = { enabled: true, albumBackground, connected: true, session: "test" };
    return React.createElement(React.Fragment, null,
      React.createElement(exports.AlbumBackdrop, { wallpaper, visible: active, src: albumBackground ? artwork : undefined }),
      React.createElement(exports.SpotifyMiniPlayer, { settings, active, showPlayer, onArtwork: setArtwork, openSettings() {} }));
  }
  const render = (showPlayer, active = true, albumBackground = true) =>
    root.render(React.createElement(MapPreview, { showPlayer, active, albumBackground }));
  try {
    await act(async () => render(true));
    assert.equal(tickers.size, 1);
    await act(async () => render(false));
    assert.equal(tickers.size, 0, "artwork alone does not run a progress clock");
    await act(async () => render(true));
    assert.equal(tickers.size, 1);
    assert.equal(document.querySelector(".bm-spotify-cover img").src, fixtureTrack.cover);
    // Mount another tab with the shared cache and hold its live request open.
    await act(async () => root.render(null));
    let respond;
    playback = new Promise(resolve => { respond = resolve; });
    await act(async () => render(true));
    const preview = document.querySelector(".bm-spotify-backdrop");
    assert.equal(preview.dataset.visible, "true");
    assert.equal(preview.querySelector("img").src, cachedImage);
    assert.equal(document.querySelector(".bm-spotify-cover img").src, cachedImage);
    assert.equal(document.querySelector(".bm-spotify-info a").textContent, fixtureTrack.title);
    await act(async () => respond(null));
    assert.equal(preview.dataset.visible, "false");
    assert.ok(preview.querySelector("img"), "keep the previous cover until opacity finishes");
    await act(async () => {
      const event = new dom.window.Event("transitionend", { bubbles: true });
      Object.defineProperty(event, "propertyName", { value: "opacity" });
      preview.dispatchEvent(event);
    });
    assert.equal(preview.querySelector("img"), null);
    assert.ok(![...stored.values()].includes(cachedImage));
    await act(async () => root.render(null));
    playback = fixtureTrack;
    await act(async () => render(true));
    const backdrop = document.querySelector(".bm-spotify-backdrop");
    assert.equal(backdrop.dataset.visible, "true");
    assert.ok(backdrop.matches(".Dashboard > .Background > .bm-spotify-backdrop"));
    const cover = document.querySelector("button.bm-spotify-cover");
    const thumb = cover.querySelector("img");
    const thumbContext = { drawImage() {} };
    thumb.nextElementSibling.getContext = () => thumbContext;
    Object.defineProperties(thumb, { naturalWidth: { value: 300 }, naturalHeight: { value: 300 } });
    thumb.dispatchEvent(new dom.window.Event("load"));
    assert.equal(thumbContext.imageSmoothingQuality, "high");
    assert.equal(thumb.nextElementSibling.width, 44);
    cover.focus();
    await act(async () => cover.click());
    const viewer = document.querySelector(".bm-spotify-viewer");
    assert.equal(viewer.open, true);
    const [image, canvas] = viewer.children;
    assert.equal(image.src, fixtureTrack.artwork);
    const draws = [];
    const context = { drawImage(...args) { draws.push(args); } };
    canvas.getContext = () => context;
    Object.defineProperties(image, { naturalWidth: { value: 640 }, naturalHeight: { value: 640 } });
    image.width = image.height = 400;
    image.dispatchEvent(new dom.window.Event("load"));
    assert.equal(context.imageSmoothingQuality, "high");
    assert.deepEqual(draws, [[image, 0, 0, 400, 400]]);
    assert.equal(canvas.hidden, false);
    image.width = image.height = 640;
    dom.window.dispatchEvent(new dom.window.Event("resize"));
    assert.equal(canvas.hidden, true);
    assert.equal(draws.length, 1);
    const background = backdrop.querySelector("img");
    Object.defineProperties(background, { naturalWidth: { value: 640 }, naturalHeight: { value: 640 } });
    background.width = 1920;
    background.height = 1080;
    const painted = [];
    background.nextElementSibling.getContext = () => ({ putImageData: pixels => painted.push(pixels) });
    background.dispatchEvent(new dom.window.Event("load"));
    await new Promise(resolve => dom.window.setTimeout(resolve, 130));
    assert.equal(jobs[0].url, "album-resize.js");
    assert.equal(jobs[0].data.width, 2074);
    assert.equal(jobs[0].data.height, 1166);
    dom.window.dispatchEvent(new dom.window.Event("resize"));
    assert.equal(jobs[0].stopped, true);
    jobs[0].onmessage({ data: jobs[0].data });
    assert.equal(painted.length, 0);
    await new Promise(resolve => dom.window.setTimeout(resolve, 130));
    jobs[1].onmessage({ data: jobs[1].data });
    assert.equal(painted.length, 1);
    assert.equal(background.nextElementSibling.hidden, false);
    await act(async () => viewer.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    assert.equal(document.querySelector(".bm-spotify-viewer"), null);
    assert.equal(document.activeElement, cover);
    await act(async () => cover.click());
    const reopenedViewer = document.querySelector(".bm-spotify-viewer");
    await act(async () => reopenedViewer.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, clientX: reopenedViewer.getBoundingClientRect().right + 1,
    })));
    assert.equal(document.querySelector(".bm-spotify-viewer"), null);
    assert.equal(document.activeElement, cover);
    const nextArtwork = "https://i.scdn.co/image/new-album";
    playback = { ...fixtureTrack, artwork: nextArtwork };
    const images = () => Array.from(backdrop.querySelectorAll("img"), image => image.src);
    await act(async () => document.querySelector('[aria-label="Next track"]').click());
    await act(async () => {
      const [id, next] = [...scheduled].find(([, task]) => task.delay === 550);
      scheduled.delete(id);
      await next.fn();
    });
    assert.equal(backdrop.dataset.visible, "true");
    assert.deepEqual(images(), [fixtureTrack.artwork]);

    await act(async () => loading.get(nextArtwork).onload());
    const incoming = backdrop.querySelector("img[data-incoming]");
    assert.equal(incoming.src, nextArtwork);
    assert.deepEqual(images(), [fixtureTrack.artwork, nextArtwork]);
    assert.equal(backdrop.dataset.visible, "true");
    await act(async () => {
      const event = new dom.window.Event("animationend", { bubbles: true });
      Object.defineProperty(event, "animationName", { value: "bm-spotify-artwork-in" });
      incoming.dispatchEvent(event);
    });
    assert.deepEqual(images(), [nextArtwork]);
    assert.equal(backdrop.firstElementChild, incoming, "promotion keeps the decoded image mounted");
    const finishFadeOut = async () => act(async () => {
      const event = new dom.window.Event("transitionend", { bubbles: true });
      Object.defineProperty(event, "propertyName", { value: "opacity" });
      backdrop.dispatchEvent(event);
    });
    const player = document.querySelector(".bm-spotify");
    await act(async () => render(true, false));
    assert.equal(document.querySelector(".bm-spotify"), player);
    assert.equal(scheduled.size, 0, "closing stops polling");
    assert.equal(document.querySelector(".bm-spotify-backdrop"), backdrop);
    assert.equal(backdrop.dataset.visible, "false");
    assert.deepEqual(images(), [nextArtwork], "closing retains the artwork during the fade");
    await finishFadeOut();
    assert.equal(backdrop.firstElementChild, incoming, "closing keeps the decoded image after the fade");

    loading.delete(nextArtwork);
    await act(async () => render(true));
    assert.equal(document.querySelector("button.bm-spotify-cover"), cover);
    assert.equal(backdrop.firstElementChild, incoming);
    assert.equal(backdrop.dataset.visible, "true", "opening fades in without reloading the artwork");
    assert.equal(loading.has(nextArtwork), false);
    await act(async () => render(true, true, false));
    assert.equal(backdrop.dataset.visible, "false");
    assert.deepEqual(images(), [nextArtwork], "disabling retains the artwork during the fade");
    await finishFadeOut();
    assert.deepEqual(images(), []);
    await act(async () => render(true));
    await act(async () => loading.get(nextArtwork).onload());
    assert.equal(backdrop.dataset.visible, "true", "re-enabling fades in on the existing layer");
    await act(async () => document.querySelector('[aria-label="Pause playback"]').click());
    assert.equal(tickers.size, 0, "paused playback stops the progress clock");
    assert.deepEqual(calls, ["next", "pause"]);
    assert.equal(backdrop.dataset.visible, "false");
    assert.ok(backdrop.querySelector("img"), "retain the artwork during the fade");
    await act(async () => render(false));
    assert.equal(document.querySelector(".bm-spotify"), null);
    assert.equal(document.querySelector(".bm-spotify-backdrop"), backdrop);

    // Exercise the backdrop independently of polling and the player UI.
    const show = (src, visible = true) => act(async () =>
      root.render(React.createElement(exports.AlbumBackdrop, { wallpaper, visible, src })));
    await show(fixtureTrack.artwork);
    const layer = document.querySelector(".bm-spotify-backdrop");
    const broken = "https://i.scdn.co/image/broken";
    const late = "https://i.scdn.co/image/late";
    await show(late);
    let resolveDecode;
    const stale = loading.get(late);
    stale.decode = () => new Promise(resolve => { resolveDecode = resolve; });
    await act(async () => stale.onload());
    await show(broken);
    await act(async () => resolveDecode());
    assert.equal(layer.querySelectorAll("img").length, 1, "a late decode cannot replace the current artwork");
    await act(async () => loading.get(broken).onerror());
    assert.equal(layer.dataset.visible, "false", "return to wallpaper after a network failure");
    assert.equal(layer.firstElementChild.src, fixtureTrack.artwork, "retain the old layer only for the fade");
    await act(async () => {
      const event = new dom.window.Event("transitionend", { bubbles: true });
      Object.defineProperty(event, "propertyName", { value: "opacity" });
      layer.dispatchEvent(event);
    });
    assert.equal(layer.firstElementChild, null);
    await show(broken, false);
    await show(broken);
    await act(async () => loading.get(broken).onload());
    assert.equal(layer.dataset.visible, "true", "reopen retries the same URL");
    await show(late);
    const corrupt = loading.get(late);
    corrupt.decode = async () => { throw Error("invalid bytes"); };
    await act(async () => corrupt.onload());
    assert.equal(layer.dataset.visible, "false", "decode failure also restores the wallpaper");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT] = previous;
  }
});

test("expired Spotify authorization can be renewed in the player without replaying a command", async t => {
  const React = require("../newtab/node_modules/react");
  const { createRoot } = require("../newtab/node_modules/react-dom/client");
  const { act } = require("../newtab/node_modules/react-dom/test-utils");
  const { JSDOM } = require("jsdom");
  const fs = require("node:fs"), ts = require("typescript"), vm = require("node:vm");
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true, url:"https://extension.test/" });
  const previous = [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT];
  [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT] = [dom.window, dom.window.document, true];
  const root = createRoot(document.querySelector("main"));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT] = previous;
  });
  const f = fixture(), session = await f.connect();
  await f.app.saveSpotifySetting({albumBackground:true});
  const source = resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/SpotifyPlayer.tsx");
  const code = ts.transpileModule(fs.readFileSync(source, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {}, dependencies = {
    react: React, "./spotify": f.app, "../../../locales/ui": { t: value => value },
    "../../../ui": require("./newtab-ui-fixture.cjs"), "../../../views/shared": {Icon:()=>null},
  };
  vm.runInNewContext(code.outputText, {
    exports, document, AbortController, localStorage:dom.window.localStorage,
    setTimeout, clearTimeout, setInterval, clearInterval, require:id=>dependencies[id] || {},
  });
  function Player() {
    const {settings} = exports.useSpotifySettings(true);
    return settings && React.createElement(exports.SpotifyMiniPlayer, {
      key:settings.session, settings, showPlayer:true, active:true, onArtwork(){},
      openSettings(){assert.fail("recovery must open Spotify directly");},
    });
  }
  const song = () => Response.json({item:{type:"track",name:"Test song",duration_ms:60000,
    external_urls:{spotify:"https://open.spotify.com/track/test"}}});
  const status = status => new Response(null,{status});
  const button = name => [...document.querySelectorAll("button")].find(b=>b.textContent===name);
  const mount = () => act(async()=>root.render(React.createElement(Player)));
  const signIn = async () => {
    await act(async()=>button("Sign in again").click());
    // PKCE uses node:crypto's worker pool, outside the React microtask queue.
    for (let i=0; i<100 && button("Working…"); i++)
      await act(async()=>new Promise(resolve=>setTimeout(resolve,1)));
  };
  f.responses.push(song());
  await mount();
  f.responses.push(status(401),status(400));
  await act(async()=>document.querySelector('[aria-label="Next track"]').click());
  assert.match(document.body.textContent,/session has expired/);
  await act(async()=>root.render(null));
  await mount();
  f.invalidateState();
  await signIn();
  assert.match(document.querySelector('[role=alert]').textContent,/Could not connect Spotify/);
  const failed = await f.app.readSpotifySettings();
  assert.equal(failed.connected,false);
  assert.equal(failed.requiresLogin,true);
  assert.equal(failed.session,session);
  f.invalidateState(false);
  f.responses.push(f.token("restored"),song());
  await signIn();
  const restored = await f.app.readSpotifySettings();
  assert.equal(restored.connected,true);
  assert.equal(restored.requiresLogin,false);
  assert.equal(restored.albumBackground,true);
  assert.equal(restored.clientId,f.id);
  assert.notEqual(restored.session,session);
  assert.equal(f.requests.filter(r=>r.url.endsWith("/next")).length,1);
  assert.equal(f.requests.at(-1).method,"GET");
  assert.equal(f.requests.at(-1).headers.Authorization,"Bearer restored");
  assert.match(document.body.textContent,/Test song/);
  await assert.rejects(f.app.connectSpotify(session),{kind:"auth"});
  for (const [code,message,retry] of [[403,/denied access/,false],[503,/Could not update/,true],[429,/asked us to wait/,false]]) {
    await act(async()=>root.render(null));
    f.responses.push(status(code));
    await mount();
    assert.match(document.body.textContent,message);
    assert.equal(!!button("Try again"),retry);
    assert.equal(button("Sign in again"),undefined);
    assert.equal((await f.app.readSpotifySettings()).connected,true);
  }
  assert.equal(f.responses.length,0);
});
