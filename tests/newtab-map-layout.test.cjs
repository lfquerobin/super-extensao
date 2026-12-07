const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { isNearWire, mapLayout, pointerCameraSpeed, wirePath } = require("./helpers/load-ts.cjs")(path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts"));

test("the map connects only direct children to the centered root", () => {
  const links = Array.from({ length: 60 }, (_, index) => ({ id: "link-" + index, url: "https://example.test/" + index }));
  const heavy = { id: "heavy", title: "Long sibling ".repeat(24), children: links };
  const light = { id: "light", children: [{ id: "light-link", url: "https://example.test/light" }] };
  const root = { id: "root", children: [heavy, light] };
  const viewport = { width: 1200, height: 700, centerY: 315 };
  const titleWidth = node => node.title?.length * 8 || 0;
  const scene = mapLayout(root, viewport, "heavy", 66, titleWidth, new Set());
  const [first, second] = scene.points;
  assert.equal(scene.points.length, 2);
  assert.equal(scene.height, viewport.height);
  assert.equal(scene.origin.y, viewport.centerY);
  assert.equal(scene.origin.x + scene.origin.width / 2, 348);
  assert.equal(second.y - first.y, 38);
  assert.equal((first.y + second.y) / 2, scene.origin.y);
  const trunk = (scene.origin.x + scene.origin.width + first.x) / 2;
  const route = wirePath(scene.origin, scene.points);
  assert.ok(route.startsWith(`M${scene.origin.x + scene.origin.width},${scene.origin.y}H${trunk}`));
  assert.ok(route.includes(`M${trunk},${first.y}H${first.x}`));

  const entered = mapLayout(heavy, viewport, "heavy", 132, titleWidth, new Set());
  assert.equal(entered.origin.node.id, "heavy");
  assert.equal(entered.origin.x + entered.origin.width / 2, 348);
  assert.equal(entered.points.length, 60);
  assert.ok(entered.points[0].y > 0);
  assert.ok(entered.points.at(-1).y < entered.height);
  assert.ok(entered.height > viewport.height);

  const finalLink = { id: "final", title: "A very long title ".repeat(16), url: "https://example.test/final" };
  const nested = { id: "nested", title: "Long active folder ".repeat(3), children: [finalLink] };
  light.children.push(nested);
  const preview = mapLayout(root, viewport, "heavy", 66, titleWidth, new Set(["light", "nested"]));
  assert.equal(preview.wires.length, 3);
  assert.deepEqual(preview.points.slice(0, 2), scene.points);
  assert.equal(preview.wires[1].parent.node.id, "light");
  assert.equal(preview.wires[2].parent.node.id, "nested");
  const wire = preview.wires[1];
  const wireTrunk = (wire.parent.x + wire.parent.width + wire.children[0].x) / 2;
  const childY = wire.children.at(-1).y;
  assert.equal(isNearWire(wire, wireTrunk, (wire.parent.y + childY) / 2, 15), true);
  assert.equal(isNearWire(wire, wire.children[0].x - 2, childY + 15, 15), true);
  assert.equal(isNearWire(wire, wire.children[0].x - 2, childY + 16, 15), false);
  assert.equal(preview.wires[1].children[0].x, second.x + 196 + 34);
  assert.ok(first.x + first.width > preview.wires[1].children[0].x);
  assert.equal(preview.wires[2].children[0].x, preview.wires[2].parent.x + preview.wires[2].parent.width + 34);
  assert.equal(preview.points.at(-1).node.id, "final");
  assert.ok(preview.points.at(-1).width > titleWidth(finalLink));
  assert.ok(preview.width > preview.points.at(-1).x + preview.points.at(-1).width);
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
