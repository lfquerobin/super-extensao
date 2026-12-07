const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { previewBranch, mapLayout, pointerCameraSpeed, wirePath } = require("./helpers/load-ts.cjs")(path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts"));

test("the map keeps first-level folders together and attaches connectors to their children", () => {
  const heavy = { id: "heavy", children: Array.from({ length: 60 }, (_, index) => ({ id: "link-" + index, url: "https://example.test/" + index })) };
  const light = { id: "light", children: [{ id: "light-link", url: "https://example.test/light" }] };
  const root = { id: "root", children: [heavy, light] };
  const viewport = { width: 1200, height: 700, centerY: 315 };
  for (const focus of ["root", "heavy"]) {
    const scene = mapLayout(root, viewport, focus);
    const find = id => scene.points.find(point => point.node.id === id);
    const first = find("heavy");
    const second = find("light");
    assert.ok(scene.height > viewport.height);
    assert.equal(find("root").x + find("root").width / 2, 264);
    assert.equal(second.y - first.y, 38);
    assert.equal((first.y + second.y) / 2, scene.rootY);
    const wire = scene.wires.find(wire => wire.parent.node.id === "heavy");
    const child = find("link-0");
    const trunk = wire.trunk;
    assert.notEqual(trunk, scene.wires.find(wire => wire.parent.node.id === "light").trunk);
    const route = wirePath(wire.parent, wire.children, trunk);
    assert.ok(route.startsWith(`M${first.x + first.width},${first.y}H${trunk}`));
    assert.ok(route.includes(`M${trunk},${child.y}H${child.x}`));
    assert.ok(find("link-1").y - child.y > child.height);
    assert.ok(find("light-link").y > find("link-59").y + child.height);
  }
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

test("the two-level window compacts dense branches and previews only immediate children", () => {
  const children = ["a", "b", "c"].map(id => ({
    id, children: Array.from({ length: 40 }, (_, index) => ({ id: id + index, url: "https://example.test/" + index })),
  }));
  const second = { id: "second", children };
  const root = { id: "root", children: [{ id: "first", children: [second] }] };
  const viewport = { width: 900, height: 600, centerY: 270 };
  const overview = mapLayout(root, viewport, "root");
  assert.deepEqual(Array.from(overview.points, point => point.node.id), ["root", "first", "second"]);
  assert.ok(overview.height < viewport.height + 60);

  const preview = previewBranch(overview, second, 300);
  assert.deepEqual(Array.from(preview.points, point => point.node.id), ["root", "second", "a", "b", "c"]);
  assert.equal(preview.points[1].y, overview.points[2].y);
  assert.equal(preview.points[3].y, 300);
  assert.equal(preview.points[3].y - preview.points[2].y, 34);
  assert.equal(preview.wires[0].parent, preview.points[1]);
  assert.equal(preview.wires[0].children[1], preview.points[3]);

  const entered = mapLayout(second, viewport, "second", 132);
  assert.equal(entered.points[0].node.id, "second");
  assert.equal(entered.points[0].x + entered.points[0].width / 2, overview.points[0].x + overview.points[0].width / 2);
  assert.equal(entered.points.length, 124);
  assert.equal(entered.points.find(point => point.node.id === "b1").depth, 2);
});
