const assert = require("node:assert/strict");

module.exports = async function checkMapActions(page) {
  const {folder, link, destination} = await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root.children.find(node => node.folderType === "bookmarks-bar") || root.children[0];
    const folder = await chrome.bookmarks.create({parentId: bar.id, index: 0, title: "Map source"});
    const link = await chrome.bookmarks.create({parentId: folder.id, title: "Map link", url: "https://fixture.invalid/map"});
    const destination = await chrome.bookmarks.create({parentId: bar.id, index: 1, title: "Map destination"});
    // Hold the camera still for the measurements in this disposable profile.
    await chrome.storage.local.set({"superBookmarkMap/openOnNewTab": false, "superBookmarkMap/pointerSpeed": 0});
    await chrome.storage.sync.set({
      "tabliss/config/widget/map": {id: "map", key: "widget/bookmark-map", order: 0, display: {position: "topLeft"}},
    });
    return {folder, link, destination};
  });
  await page.reload();
  await page.locator(".bm-trigger").hover();
  const row = page.locator(`[data-bookmark-id="${folder.id}"]`);
  const tools = page.locator(`[data-tools-for="${folder.id}"]`);
  const viewport = page.viewportSize();
  await row.waitFor();
  await row.click({button: "right"});
  await tools.waitFor();
  assert.equal(await tools.getAttribute("data-side"), "left");
  const sizes = await tools.locator(":scope > :is(button,label)").evaluateAll(items =>
    items.map(el => el.getBoundingClientRect().height));
  assert.ok(sizes.length >= 8 && sizes.every(height => height >= 28), JSON.stringify(sizes));
  assert.ok(await tools.locator(".bm-order + .bm-remove-action").isVisible());
  const source = await row.boundingBox();
  const menu = await tools.boundingBox();
  // Traverse the adjacent row on the diagonal to the last action.
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.move(source.x + 10, source.y + source.height * 1.6);
  await page.mouse.move(menu.x + menu.width - 10, menu.y + menu.height - 20);
  assert.equal(await row.evaluate(el => el.parentElement.dataset.menuOpen), "true");
  assert.ok(await tools.isVisible());
  await page.keyboard.press("Escape");
  await tools.waitFor({state: "hidden"});
  await page.mouse.move(0, 0);
  await page.setViewportSize({width: 390, height: 380});
  await row.click({button: "right"});
  await tools.waitFor();
  await page.locator(`[data-tools-for="${folder.id}"][data-scroll]`).waitFor();
  const box = await tools.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 380, JSON.stringify(box));
  const frame = page.locator(".bm-viewport");
  const offset = await frame.evaluate(el => el.scrollTop);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 150);
  await page.waitForFunction(id => document.querySelector(`[data-tools-for="${id}"]`)?.scrollTop > 0, folder.id);
  assert.equal(await frame.evaluate(el => el.scrollTop), offset);
  const clearOfCorner = el => {
    const rect = el.getBoundingClientRect();
    const corner = document.querySelector(".bm-library-trigger button").getBoundingClientRect();
    return (rect.right <= corner.left || rect.bottom <= corner.top) &&
      el.contains(document.elementFromPoint(rect.right - 8, rect.top + rect.height / 2));
  };
  await page.setViewportSize({width:360,height:400});
  await page.waitForFunction(() => document.querySelector(".bm-viewport").clientWidth === 360);
  await tools.evaluate(el => el.scrollTop = el.scrollHeight);
  assert.ok(await tools.locator(".bm-remove-action").evaluate(clearOfCorner), "last action covered");
  await page.keyboard.press("Escape");
  await tools.waitFor({state: "hidden"});
  await page.mouse.move(0, 0);
  await page.keyboard.press("f");
  await page.locator(".bm-search input").fill("Map");
  const locate = page.locator(".bm-locate");
  await locate.waitFor();
  for (const [width,height] of [[320,360],[360,400]]) {
    await page.setViewportSize({width,height});
    assert.ok(await locate.evaluate(clearOfCorner), "locate covered at "+width);
  }
  await page.keyboard.press("Escape");
  await locate.waitFor({state:"hidden"});
  console.log("PASS search and folder actions clear the GitHub corner");
  await page.setViewportSize(viewport);
  await page.mouse.move(0, 0);
  await page.keyboard.press("r");
  console.log("PASS bookmark action targets, diagonal travel, Escape, edge placement and independent menu scrolling");
  await require("./newtab-map-move.cjs")(page, folder, link, destination);
};
