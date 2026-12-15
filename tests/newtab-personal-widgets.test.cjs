const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-ts.cjs");
const widget = (file, globals = {}) =>
  load(
    "newtab/src/plugins/widgets/" + file + ".ts",
    { URLSearchParams, ...globals },
    { "../../../locales/ui": { t: (key) => key } }
  );
test("legacy links retain icon, label and order while editing, never navigate to scripts", () => {
  const { move, destination } = widget("links/types");
  const a = { url: "https://example.org/path", icon: "_favicon", name: "A" },
    b = { url: "https://b.example.org" };
  const original = [a, b];
  assert.equal(move(original, 1, 0)[1], a);
  assert.equal(original[0], a);
  assert.equal(destination(a.url).href, a.url);
  for (const value of ["javascript:alert(1)", "data:text/html,hello", "https://", ""])
    assert.equal(destination(value), null);
});
test("legacy tasks preserve IDs, completion and limits", () => {
  const { visibleTasks } = widget("todo/types");
  const items = [
    { id: "a", completed: false },
    { id: "b", completed: true },
    { id: "c", completed: false },
  ];
  assert.equal(visibleTasks(items, false, 1)[0].id, "c");
  assert.equal(visibleTasks(items, true, 0).length, 3);
  assert.equal(visibleTasks(items, false, 0).length, 2);
  assert.equal(items.length, 3);
});
test("weather accepts zero coordinates, isolates units and reads old hourly values", async () => {
  const { forecast, current, placeKey } = widget("weather/api", {
    fetch: async (url) => {
      assert.equal(new URL(url).searchParams.get("temperature_unit"), "fahrenheit");
      return {
        ok: true,
        json: async () => ({
          hourly: {
            time: [10, 20],
            temperature_2m: [11, 22],
            apparent_temperature: [1, 2],
            relativehumidity_2m: [10, 20],
            weathercode: [0, 1],
          },
        }),
      };
    },
  });
  const config = { latitude: 0, longitude: 0, units: "us" };
  const cache = await forecast(config);
  assert.equal(current(cache.conditions, 19000).temperature, 11);
  assert.equal(current(cache.conditions, 20000).humidity, 20);
  assert.notEqual(placeKey(config), placeKey({ ...config, longitude: 10 }));
  assert.notEqual(placeKey(config), placeKey({ ...config, units: "si" }));
  assert.equal(placeKey({ ...config, longitude: 181 }), null);
});
test("unavailable and malformed services do not return an empty replacement for cached data", async () => {
  for (const response of [{ ok: false }, { ok: true, json: async () => ({}) }]) {
    const globals = { fetch: async () => response };
    await assert.rejects(widget("weather/api", globals).forecast({ latitude: 1, longitude: 2 }));
    await assert.rejects(widget("nba/api", globals).schedule());
  }
});
test("NBA periods use saved timezone, halftime, overtime and final", () => {
  const { periodText } = widget("nba/api");
  const game = { period: { current: 0, maxRegular: 4 }, startTimeUTC: "2025-08-01T04:00:00Z" };
  assert.match(periodText(game, "UTC"), /04:00/);
  game.period.current = 4;
  assert.equal(periodText(game, null), "Final");
  game.period.current = 5;
  game.clock = "02:03";
  assert.match(periodText(game, null), /OT.*02:03/);
  game.period.isHalftime = true;
  assert.equal(periodText(game, null), "Halftime");
});

test("pre-v2 data retains task identities and position through deterministic import", () => {
  const { decode } = load("newtab/engine/formats.ts");
  const source = {
    dashboard: { background: "core/backgrounds/colour", widgets: ["widgets/todo", "extra/widgets/weather"] },
    storage: {
      "widgets/todo": {
        settings: { show: 4 },
        local: { items: [{ id: "123", contents: "test", completed: false }] },
      },
      "extra/widgets/weather": { settings: { latitude: 0, longitude: 1 }, local: { details: true } },
    },
    settings: { timezone: "UTC", locale: "en" },
  };
  const first = decode(source);
  assert.deepEqual(first, decode(source));
  assert.equal(first["widget/legacy-0"].display.position, "middleCentre");
  assert.equal(first["data/legacy-0"].items[0].id, "123");
  assert.equal(first["data/legacy-1"].showDetails, true);
  assert.equal(first["data/legacy-1"].latitude, 0);
  assert.throws(() => decode({ ...source, dashboard: { ...source.dashboard, widgets: ["unknown"] } }));
});

test("weather rejects out-of-range humidity without discarding valid endpoints", async () => {
  let humidity;
  const api = widget("weather/api", { fetch: async () => Response.json({ hourly: {
    time: [1], apparent_temperature: [0], temperature_2m: [1], weathercode: [2], relativehumidity_2m: [humidity],
  } }) });
  const location = { latitude: 0, longitude: 0 };
  for (humidity of [-1, 101]) await assert.rejects(api.forecast(location));
  for (humidity of [0, 100]) assert.equal((await api.forecast(location)).conditions[0].humidity, humidity);
});

test("invalid team logos cannot enter the NBA viewer from the API or cache", async () => {
  const game = { period: { current: 1 }, hTeam: { triCode: "AAA" }, vTeam: { triCode: "BBB" } };
  const api = widget("nba/api", { fetch: async () => Response.json({ data: { schedule: [game] } }) });
  assert.ok(api.valid(game));
  for (const team of [game.hTeam, game.vTeam]) {
    team.logo = 42;
    assert.equal(api.valid(game), false);
    await assert.rejects(api.schedule());
    team.logo = null;
    assert.ok(api.valid(game));
  }
});
