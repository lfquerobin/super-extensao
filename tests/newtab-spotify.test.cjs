const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto, createHash } = require("node:crypto");
const { resolve } = require("node:path");
const load = require("./helpers/load-ts.cjs");

function fixture() {
  const values = {};
  const requests = [];
  const responses = [];
  let authorize, callbackState;
  const redirect = "https://test.chromiumapp.org/spotify";
  const local = {
    async get(keys) { return Object.fromEntries(keys.map(key => [key, values[key]])); },
    async set(data) { Object.assign(values, data); },
    async remove(key) { delete values[key]; },
  };
  const app = load(resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/spotify.ts"), {
    chrome: { storage: { local }, identity: {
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
  return { app, id, token, connect, requests, responses, invalidateState: () => { callbackState = "invalid"; }, authorize: () => authorize };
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
      album: { images: [{ url: "https://i.scdn.co/image/demo" }] },
      external_urls: { spotify: "https://open.spotify.com/track/demo" },
    },
  }));
  const track = await f.app.spotifyPlayback(signal, session);
  assert.equal(track.artists, "Artist");
  assert.equal(track.progress, 32000);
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
  await f.app.disconnectSpotify();
  assert.equal((await f.app.readSpotifySettings()).connected, false);
  assert.equal(f.requests.length, count);
});

test("Spotify rate limits suspend subsequent reads and commands", async () => {
  const f = fixture();
  const session = await f.connect();
  const { signal } = new AbortController();
  f.responses.push(new Response(null, { status: 429, headers: { "Retry-After": "17" } }));
  await assert.rejects(f.app.spotifyPlayback(signal, session), error => error.kind === "rate" && error.retryAt > Date.now() + 15000);
  await assert.rejects(f.app.spotifyCommand("pause", signal, session), { kind: "rate" });
  assert.equal(f.requests.length, 2);
});
