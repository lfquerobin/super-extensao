const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { isAlongPreviewRows, isBetweenPreviewRows, isInPointerCorridor, isInPreviewApproach, isInPreviousColumnApproach, isNearWire, mapLayout, mapZoom, revealRange, pointerCameraOffset, wirePath } = require("./helpers/load-ts.cjs")(path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts"));

test("folder counters reserve a gap and digit widths without shifting link-only columns", () => {
  const folder = { id: "a", children: [{ id: "b", url: "https://example.test" }] };
  const layout = count => mapLayout({ id: "root", children: [folder] },
    { width: 1200, height: 600, centerY: 300 }, 66, () => 160, new Set(["a"]),
    undefined, new Map([["a", count]]));
  const [parent, child] = layout(1234).points;
  assert.equal(parent.width, 160 + 62 + 6 + 4 * 7);
  assert.equal(parent.width - layout(0).points[0].width, 21);
  assert.equal(child.width, 160 + 61);
  assert.equal(child.x, parent.x + parent.width + 34);
});

test("preview uses the narrowest card even when it is not the first row", () => {
  const root = { id: "r", children: [{ id: "link", url: "https://example.test" }, { id: "folder", children: [] }] };
  const [wire] = mapLayout(root, { width: 1200, height: 600, centerY: 300 }, 100,
    node => node.url ? 300 : 80, new Set()).wires;
  const [link, folder] = wire.children;
  assert.ok(folder.width < link.width);
  const from = { x: link.x - 50, y: link.y };
  const edge = folder.x + folder.width;
  for (const column of [wire, { ...wire, children: wire.children.slice() }]) {
    assert.equal(isInPreviewApproach(column, from, { x: edge, y: 300 }, 0), true);
    assert.equal(isInPreviewApproach(column, from, { x: edge + 1, y: 300 }, 0), false);
  }
});

test("repository names fit the root without overlapping the first connection", () => {
  const root = { id: "repo", title: "lfquerobin/rezero-webnovel", children: [{ id: "docs", children: [] }] };
  const layout = (width, labelWidth) => mapLayout(root, { width, height: 600, centerY: 300 },
    labelWidth, () => 50, new Set());
  const scene = layout(1200, 204);
  assert.equal(scene.origin.width, 204);
  assert.equal(scene.points[0].x - scene.origin.x - scene.origin.width, 68);
  assert.equal(layout(1200, 900).origin.width, 320);
  assert.equal(layout(320, 900).origin.width, 192);
});

test("the map connects only direct children to the left-offset root", () => {
  const links = Array.from({ length: 60 }, (_, index) => ({ id: "link-" + index, url: "https://example.test/" + index }));
  const heavy = { id: "heavy", title: "Long sibling ".repeat(24), children: links };
  const light = { id: "light", children: [{ id: "light-link", url: "https://example.test/light" }] };
  const root = { id: "root", children: [heavy, light] };
  const viewport = { width: 1200, height: 700, centerY: 315 };
  const titleWidth = node => node.title?.length * 8 || 0;
  const scene = mapLayout(root, viewport, 66, titleWidth, new Set());
  const [first, second] = scene.points;
  assert.equal(scene.points.length, 2);
  assert.equal(scene.height, viewport.height);
  assert.equal(scene.origin.y, viewport.centerY);
  assert.equal(scene.origin.x + first.x + first.width, viewport.width * .76);
  assert.equal(first.x - scene.origin.x - scene.origin.width, 68);
  assert.equal(second.y - first.y, 38);
  assert.equal((first.y + second.y) / 2, scene.origin.y);
  const trunk = (scene.origin.x + scene.origin.width + first.x) / 2;
  const route = wirePath(scene.origin, scene.points);
  assert.ok(route.startsWith(`M${scene.origin.x + scene.origin.width},${scene.origin.y}H${trunk}`));
  assert.ok(route.includes(`M${trunk},${first.y + 8}Q${trunk},${first.y} ${trunk + 8},${first.y}H${first.x}`));
  assert.ok(route.includes(`M${trunk},${second.y - 8}Q${trunk},${second.y} ${trunk + 8},${second.y}H${second.x}`));
  const culled = wirePath(scene.origin, scene.points, [first]);
  assert.ok(culled.includes(`V${second.y - 8}`));
  assert.ok(!culled.includes(`Q${trunk},${second.y} `));
  assert.match(wirePath(scene.origin, [{ ...first, y: scene.origin.y }]), /^[^Q]+$/);

  const entered = mapLayout(heavy, viewport, 132, titleWidth, new Set());
  assert.equal(entered.origin.node.id, "heavy");
  assert.equal(entered.bounds.left + entered.bounds.right, viewport.width * .76);
  assert.equal(entered.points.length, 60);
  assert.ok(entered.points[0].y > 0);
  assert.ok(entered.points.at(-1).y < entered.height);
  assert.ok(entered.height > viewport.height);

  const finalLink = { id: "final", title: "A very long title ".repeat(16), url: "https://example.test/final" };
  const nested = { id: "nested", title: "Long active folder", children: [finalLink] };
  light.children.push(nested);
  const preview = mapLayout(root, viewport, 66, titleWidth, new Set(["light", "nested"]), scene);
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
  const from = { x: second.x + second.width / 2, y: second.y };
  const diagonal = { x: (from.x + wire.children[0].x) / 2, y: (from.y + childY) / 2 };
  assert.equal(isNearWire(wire, diagonal.x, diagonal.y, 15), false);
  assert.equal(isInPreviewApproach(wire, from, diagonal, 15), true);
  assert.equal(isInPreviewApproach(wire, from, { x: wire.children[0].x + 4, y: (wire.children[0].y + childY) / 2 }, 15), true);
  assert.equal(isInPreviewApproach(wire, from, { ...diagonal, y: diagonal.y + 45 }, 15), false);
  assert.equal(isInPreviewApproach(wire, from, { x: from.x, y: second.y + 25 }, 15), false);
  const actions = { nearX: from.x - 100, farX: from.x - 275, top: from.y - 30, bottom: from.y + 30 };
  assert.equal(isInPointerCorridor(from, { x: from.x - 50, y: from.y + 16 }, actions, 6), true);
  assert.equal(isInPointerCorridor(from, { x: from.x - 170, y: from.y + 24 }, actions, 6), true);
  assert.equal(isInPointerCorridor(from, { x: from.x - 4, y: from.y + 16 }, actions, 6), false);
  assert.equal(isInPointerCorridor(from, { x: from.x + 50, y: from.y }, actions, 6), false);
  assert.equal(preview.wires[1].children[0].x, second.x + second.width + 34);
  assert.equal(preview.wires[2].children[0].x, preview.wires[2].parent.x + preview.wires[2].parent.width + 34);
  for (let index = 0; index < preview.wires.length - 1; index++) {
    const nextX = preview.wires[index + 1].children[0].x;
    for (const point of preview.wires[index].children) {
      assert.ok(point.x + point.width + 34 <= nextX);
    }
  }
  const compact = mapLayout(light, viewport, 66, () => 40, new Set());
  assert.ok(compact.points.every(point => point.width === (point.node.url ? 200 : 186)));
  assert.equal(first.width, 260);
  assert.ok(first.width < titleWidth(heavy));
  assert.ok(wire.children.every(point => point.width === (point.node.url ? 200 : titleWidth(nested) + 62)));
  assert.equal(preview.points.at(-1).node.id, "final");
  assert.equal(preview.points.at(-1).width, 320);
  assert.ok(preview.width > preview.points.at(-1).x + preview.points.at(-1).width);
});

test("parallel folders reserve space for long columns, nested branches and empty folders", () => {
  const folders = ["a", "b"].map(id => ({
    id, children: Array.from({ length: 90 }, (_, i) => ({ id: id + i, url: "https://example.test/" + i })),
  }));
  folders[0].children.push({ id: "nested", children: [{ id: "leaf" }, { id: "last" }] });
  folders.push({ id: "empty", children: [] });
  const layout = ids => mapLayout({ id: "root", children: folders },
    { width: 480, height: 320, centerY: 160 }, 66, () => 120, new Set(ids));
  const scene = layout(["a", "nested", "b", "empty"]);
  const [root, a, b, nested] = scene.wires;
  assert.equal(a.parent, root.children[0]);
  assert.equal(b.parent, root.children[1]);
  assert.equal(b.parent.y - a.parent.y, 38);
  assert.ok(b.children[0].y >= a.children.at(-1).y + 38);
  assert.ok(scene.empty[0].y >= b.children.at(-1).y + 38);
  assert.ok(scene.height > scene.empty[0].y);
  assert.ok(scene.width > nested.children[0].x + nested.children[0].width);
  const collapsed = layout(["b"]);
  assert.equal(collapsed.wires[1].parent.node.id, "b");
  assert.equal(collapsed.wires[1].children.length, 90);
  assert.ok(collapsed.height < scene.height);
});

test("preview gaps follow adjacent rows without extending beyond the column", () => {
  const children = [
    { x: 300, y: 100, width: 186, height: 30 },
    { x: 300, y: 138, width: 235, height: 30 },
    { x: 300, y: 176, width: 186, height: 34 },
  ];
  const wire = { children };
  const [first, middle, last] = children;
  assert.equal(isBetweenPreviewRows(wire, middle, { x: 520, y: 120 }), true);
  assert.equal(isBetweenPreviewRows(wire, first, { x: 350, y: 120 }), true);
  assert.equal(isBetweenPreviewRows(wire, middle, { x: 350, y: 155 }), true);
  assert.equal(isBetweenPreviewRows(wire, middle, { x: 299, y: 120 }), false);
  assert.equal(isBetweenPreviewRows(wire, middle, { x: 536, y: 120 }), false);
  assert.equal(isBetweenPreviewRows(wire, middle, { x: 350, y: 110 }), false);
  assert.equal(isBetweenPreviewRows(wire, last, { x: 350, y: 200 }), false);
});

test("vertical travel in a preview survives unequal widths and small movements outside either edge", () => {
  const folder = { node: { children: [] }, x: 320, y: 100, width: 240, height: 30 };
  const narrow = { ...folder, node: { url: "https://example.com/" }, width: 186, y: 138 };
  const last = { ...narrow, y: 176 };
  const column = { children: [folder, narrow, last] };
  assert.equal(isAlongPreviewRows(column, folder, { x: 550, y: 138 }, 6), true);
  assert.equal(isAlongPreviewRows(column, folder, { x: 550, y: 176 }, 6), true);
  assert.equal(isAlongPreviewRows(column, folder, { x: 550, y: 192 }, 6), false);
  assert.equal(isAlongPreviewRows(column, folder, { x: 567, y: 176 }, 6), false);
  assert.equal(isAlongPreviewRows(column, narrow, { x: 317, y: 119 }, 6), true);
  assert.equal(isAlongPreviewRows(column, narrow, { x: 313, y: 119 }, 6), false);
});

test("returning to a parent follows the diagonal and the connector through the gap", () => {
  const parent = { x: 100, y: 160, width: 186, height: 30 };
  const child = { x: 320, y: 84, width: 186, height: 30 };
  const from = { x: 360, y: 84 };
  const column = { children: [parent] };
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 310, y: 134 }, 6), true);
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 303, y: 101 }, 6), true);
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 310, y: 52 }, 6), false);
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 280, y: 160 }, 6), false);
});

test("the return corridor reaches other rows in the preceding column", () => {
  const parent = { x: 100, y: 84, width: 186, height: 30 };
  const next = { ...parent, y: 122 };
  const destination = { ...parent, y: 160 };
  const column = { children: [parent, next, destination] };
  const child = { x: 320, y: 178, width: 186, height: 30 };
  const from = { x: 365, y: 178 };
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 303, y: 165 }, 6), true);
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 283, y: 160 }, 6), true);
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 283, y: 185 }, 6), true);
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 303, y: 203 }, 6), false);
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 275, y: 160 }, 6), false);
  assert.equal(isInPreviousColumnApproach(column, parent, child, from, { x: 375, y: 165 }, 6), false);
});

test("pointer camera displacement responds to movement on either side of the origin", () => {
  const offset = position => pointerCameraOffset(position, 800, 240);
  const shift = (from, to) => offset(to) - offset(from);
  assert.equal(offset(240), 0);
  assert.equal(pointerCameraOffset(0, 0, 0), 0);
  assert.equal(shift(650, 650), 0);
  assert.ok(shift(240, 250) > 0 && shift(240, 230) < 0);
  assert.ok(shift(700, 720) > shift(240, 260));
  assert.ok(shift(50, 30) < shift(240, 220));
  assert.equal(shift(250, 320), -shift(320, 250));
});

test("the initial column reserves room on the right and stays vertically centered", () => {
  for (const [width, height] of [[1920, 1080], [1366, 768], [720, 640]]) {
    for (const inset of [52, 115]) {
      const view = { width: width / mapZoom, height: (height - 69) / mapZoom,
        centerY: (height - 69 + inset) / (2 * mapZoom) };
      for (const count of [1, 6]) {
        const links = Array.from({ length: count }, (_, i) => ({ id: String(i), url: "https://example.test/" + i,
          measured: i === 2 ? 420 : 40 + i * 10 }));
        const folder = { id: "folder", children: links };
        const scene = mapLayout({ id: "root", children: [folder] }, view, 105, n => n.measured ?? 65, new Set(["folder"]));
        const { left, right, top, bottom } = scene.bounds;
        assert.ok(left >= 20);
        assert.ok(left + scene.points[0].x + scene.points[0].width < view.width);
        assert.ok(right <= view.width || width === 720);
        assert.ok(Math.abs((top + bottom) * mapZoom - (height - 69 + inset)) < .01);
        const rows = scene.wires[1].children;
        for (const [index, point] of rows.entries()) {
          assert.equal(point.x, rows[0].x);
          assert.equal(point.width, rows[0].width);
          assert.ok(Math.abs(point.y - rows[0].y - index * 38) < .001);
          assert.ok(point.width >= Math.min(320, point.node.measured + 61));
        }
      }
    }
  }
});

test("overflow keeps a deep active row visible and allows returning to the root", () => {
  const links = Array.from({ length: 65 }, (_, i) => ({ id: String(i), url: "https://example.test/" + i }));
  const root = { id: "root", children: [{ id: "a", children: [{ id: "b", children: links }] }] };
  const view = { width: 480 / mapZoom, height: 600 / mapZoom, centerY: 350 / mapZoom };
  const scene = mapLayout(root, view, 100, () => 360, new Set(["a", "b"]));
  assert.ok(scene.bounds.right > view.width && !scene.fitsY);
  const last = scene.points.at(-1);
  const x = revealRange(last.x * mapZoom, (last.x + last.width) * mapZoom, 0, 480);
  const y = revealRange((last.y - 15) * mapZoom, (last.y + 15) * mapZoom, 100, 500);
  assert.ok(x > 0 && y > 100);
  assert.ok(last.x * mapZoom >= x + 16 && (last.x + last.width) * mapZoom <= x + 464);
  assert.ok((last.y - 15) * mapZoom >= y + 16 && (last.y + 15) * mapZoom <= y + 484);
  assert.equal(revealRange(50, 250, 0, 480, 0, 900), 34);
  assert.equal(revealRange(50, 250, x, 480), 34);
});

test("comparison packs groups around the active row and a preview preserves pinned cards", () => {
  const folders = Array.from({ length: 15 }, (_, i) => ({
    id: ["Tools", "Education", "Social", "Archive"][i - 6] ?? "folder-" + i,
    children: Array.from({ length: [3, 7, 5, 60][i - 6] ?? 0 }, (_, j) =>
      ({ id: i + "-" + j, url: "https://example.test/" + j })),
  }));
  const root = { id: "root", children: [...folders, { id: "long", url: "https://example.test" }] };
  for (const [width, height] of [[1920, 1080], [1366, 768], [640, 600]]) {
    const view = { width: width / mapZoom, height: height / mapZoom, centerY: height / 2 / mapZoom };
    const layout = (ids, anchor) => mapLayout(root, view, 90, node =>
      node.id === "long" || node.id === "9-0" ? 900 : 70, new Set(ids), anchor,
      new Map([["Tools", 1234]]), ["root", "Social"]);
    const ids = ["Tools", "Education", "Social"];
    const pinned = layout(ids);
    const [main, tools, education, social] = pinned.wires;
    assert.equal(main.children.at(-1).width, 320);
    assert.ok(main.children[6].width <= 260);
    for (const [i, row] of main.children.entries())
      assert.equal(row.y, main.children[0].y + i * 38);
    if (width >= 1366) {
      assert.ok(tools.children[0].y >= 31);
      assert.ok(social.children.at(-1).y <= view.height - 31);
    }
    if (width !== 1366) {
      assert.equal(social.children[2].y, social.parent.y);
      assert.ok(social.parent.trunkX > education.parent.trunkX);
    } else {
      // The group shifts down just enough for the first row to fit.
      assert.equal(tools.children[0].y, 31);
      assert.ok(education.parent.trunkX > social.parent.trunkX);
    }
    assert.ok(tools.children.at(-1).y + 38 < education.children[0].y);
    assert.ok(education.children.at(-1).y + 38 < social.children[0].y);
    assert.notEqual(tools.parent.trunkX, education.parent.trunkX);
    const preview = layout([...ids, "Archive"], pinned);
    for (const { node, x, y, width } of pinned.points) {
      const point = preview.points.find(p => p.node === node);
      assert.deepEqual([point.x, point.y, point.width], [x, y, width]);
    }
    assert.equal(preview.wires.at(-1).children.length, 60);
  }
});
