const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { mapLayout, pointerCameraSpeed, wirePath } = require("./helpers/load-ts.cjs")(path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts"));

test("the open map holds the first level steady while giving dense branches space and joining the connectors", () => {
  const links = Array.from({ length: 630 }, (_, index) => ({ id: "link-" + index, url: "https://example.test/" + index }));
  const heavy = { id: "heavy", children: [{ id: "subtree", children: links }] };
  const light = { id: "light", children: [{ id: "light-link", url: "https://example.test/light" }] };
  const root = { id: "root", children: [heavy, light] };
  const viewport = { width: 1200, height: 700, centerY: 315 };
  const overview = mapLayout(root, viewport, "root");
  const zoomed = mapLayout(root, viewport, "heavy");
  const find = (scene, id) => scene.points.find(point => point.node.id === id);
  assert.equal(overview.points.length, 635);
  assert.ok(overview.height > viewport.height);
  assert.ok(overview.rootY >= viewport.centerY);
  assert.equal(find(overview, "root").x + find(overview, "root").width / 2, 600);
  for (const scene of [overview, zoomed]) {
    const first = find(scene, "heavy");
    const second = find(scene, "light");
    assert.equal(second.y - first.y, 38);
    assert.equal((first.y + second.y) / 2, scene.rootY);
    const wire = scene.wires.find(wire => wire.parent.node.id === "heavy");
    const child = find(scene, "subtree");
    const trunk = wire.trunk;
    assert.notEqual(trunk, scene.wires.find(wire => wire.parent.node.id === "light").trunk);
    assert.match(wirePath(wire.parent, wire.children, trunk), new RegExp(`M${first.x + first.width},${first.y}H${trunk}.*M${trunk},${child.y}H${child.x}`));
  }
  const firstLink = find(overview, "link-0");
  const opened = find(zoomed, "link-0");
  assert.equal(firstLink.width, opened.width);
  assert.equal(firstLink.height, opened.height);
  assert.ok(find(overview, "link-1").y - firstLink.y > firstLink.height);
  assert.ok(find(zoomed, "link-1").y - opened.y > opened.height);
  assert.ok(firstLink.x > find(overview, "subtree").x + find(overview, "subtree").width);
  assert.ok(find(zoomed, "light-link").y > find(zoomed, "link-629").y + opened.height);
  assert.ok(find(zoomed, "subtree").x > find(overview, "subtree").x);
  const leafWires = overview.wires.find(wire => wire.parent.node.id === "subtree");
  assert.equal(wirePath(leafWires.parent, []), "");
  const filtered = wirePath(leafWires.parent, [leafWires.children[1]]);
  assert.ok(filtered.includes(`,${leafWires.children[1].y}H${leafWires.children[1].x}`));
  assert.ok(!filtered.includes(`,${leafWires.children[0].y}H${leafWires.children[0].x}`));
});

test("pointer camera accelerates at either edge while leaving the center still", () => {
  assert.equal(pointerCameraSpeed(400, 800), 0);
  assert.equal(pointerCameraSpeed(300, 800), 0);
  assert.equal(pointerCameraSpeed(0, 0), 0);
  assert.equal(pointerCameraSpeed(0, 800), -1.4);
  assert.equal(pointerCameraSpeed(800, 800), 1.4);
  assert.ok(pointerCameraSpeed(780, 800) > pointerCameraSpeed(650, 800));
  assert.ok(pointerCameraSpeed(20, 800) < pointerCameraSpeed(150, 800));
});
