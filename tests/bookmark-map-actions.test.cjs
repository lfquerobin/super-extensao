const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { menuPlacement, mapZoom, folderToggleWidth, approachingTools } =
  require("./helpers/load-ts.cjs")(path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts"));

test("the menu follows the row edge and flips before overflowing the viewport", () => {
  const frame = { left: 0, top: 68, right: 1024, bottom: 640 };
  const bounds = { left: 420, right: 630, top: 78, bottom: 110 };
  const folder = menuPlacement(frame, bounds, 240, 300, true);
  assert.equal(folder.side, "left");
  assert.equal(folder.x + 240, bounds.left - folderToggleWidth * mapZoom);
  assert.equal(folder.y, frame.top + 6);
  const link = menuPlacement(frame, bounds, 190, 130, false);
  assert.equal(link.side, "right");
  assert.equal(link.x, bounds.right);
  assert.equal(menuPlacement(frame, { ...bounds, left: 100 }, 240, 300, true).side, "right");
  assert.equal(menuPlacement(frame, { ...bounds, right: 920 }, 240, 130, false).side, "left");
});

test("narrow screens keep the complete action area reachable without covering the owner", () => {
  for (const width of [320, 390, 460]) {
    for (let y = 68; y <= 465; y += 14) {
      const frame = { left: 0, top: 68, right: width, bottom: 500 };
      const row = { left: 60, right: 300, top: y, bottom: y + 32 };
      const menu = menuPlacement(frame, row, 280, 320, true);
      assert.ok(menu.x >= 6 && menu.x + 280 <= width - 6);
      assert.ok(menu.y >= 74 && menu.y + Math.min(menu.maxHeight, 320) <= 494);
      assert.ok(menu.maxHeight >= 190);
      assert.ok(menu.side === "above" ? menu.y + Math.min(320, menu.maxHeight) <= row.top : menu.y >= row.bottom);
    }
  }
});

test("a diagonal across adjacent rows survives until the pointer turns away from the actions", () => {
  const bounds = { left: 170, right: 380, top: 90, bottom: 350 };
  const origin = { x: 480, y: 220 };
  assert.ok(approachingTools(origin, { x: 410, y: 285 }, bounds, "left", 6));
  assert.ok(!approachingTools(origin, { x: 480, y: 258 }, bounds, "left", 6));
  assert.ok(!approachingTools(origin, { x: 435, y: 333 }, bounds, "left", 6));
  assert.ok(approachingTools({ x: 30, y: 220 }, { x: 135, y: 162 }, bounds, "right", 6));
  assert.ok(approachingTools({ x: 275, y: 45 }, { x: 240, y: 75 }, bounds, "below", 6));
  assert.ok(approachingTools({ x: 275, y: 395 }, { x: 302, y: 370 }, bounds, "above", 6));
});

test("the corner control only limits menus that cross its column", () => {
  const frame = {left:0,top:68,right:360,bottom:400};
  const corner = {left:304,right:344,top:348,bottom:388};
  const row = {left:80,right:340,top:170,bottom:202};
  const menu = menuPlacement(frame,row,280,350,true,corner);
  assert.ok(menu.x+280 > corner.left && menu.maxHeight > 0);
  assert.ok(menu.y+menu.maxHeight <= corner.top-6);
  const left = {...row,left:10,right:210};
  assert.deepEqual(menuPlacement(frame,left,240,350,true,corner),menuPlacement(frame,left,240,350,true));
});
