const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { mapLayout } = require("./helpers/load-ts.cjs")(path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts"));

test("the map holds the root and first level steady while opening a dense branch and joining the connectors", () => {
  const links = Array.from({ length: 630 }, (_, index) => ({ id: "link-" + index, url: "https://example.test/" + index }));
  const heavy = { id: "heavy", children: [{ id: "subtree", children: links }] };
  const light = { id: "light", children: [{ id: "light-link", url: "https://example.test/light" }] };
  const root = { id: "root", children: [heavy, light] };
  const viewport = { width: 1200, height: 700, centerY: 315 };
  const overview = mapLayout(root, viewport, new Set(["root"]), "root");
  const zoomed = mapLayout(root, viewport, new Set(["root", "heavy", "subtree"]), "heavy");
  const find = (scene, id) => scene.points.find(point => point.node.id === id);
  assert.equal(overview.points.length, 635);
  assert.equal(overview.height, viewport.height);
  assert.equal(overview.rootY, viewport.centerY);
  assert.equal(find(overview, "root").x + find(overview, "root").width / 2, 600);
  for (const scene of [overview, zoomed]) {
    const first = find(scene, "heavy");
    const second = find(scene, "light");
    assert.equal(second.y - first.y, 38);
    assert.equal((first.y + second.y) / 2, scene.rootY);
    const wire = scene.wires.find(wire => wire.parent.node.id === "heavy");
    const child = find(scene, "subtree");
    const trunk = (first.x + first.width + child.x) / 2;
    assert.match(wire.d, new RegExp(`M${first.x + first.width},${first.y}H${trunk}.*M${trunk},${child.y}H${child.x}`));
  }
  assert.ok(find(overview, "link-0").compact && find(overview, "link-0").height < 3);
  assert.ok(!find(zoomed, "link-0").compact && find(zoomed, "link-0").height === 24);
  assert.ok(find(zoomed, "light-link").compact);
  assert.ok(find(zoomed, "subtree").x > find(overview, "subtree").x);
});
