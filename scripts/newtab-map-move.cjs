// The caller creates these isolated fixtures, with both folders on the bookmark bar.
const assert = require("node:assert/strict");

module.exports = async function checkMapMove(page, folder, link, destination) {
  const button = id => page.locator(`.bm-viewport button[data-bookmark-id="${id}"]`);
  const picker = page.locator(".bm-move");
  const search = picker.getByRole("combobox");
  const parentId = () => page.evaluate(async id => (await chrome.bookmarks.get(id))[0].parentId, link.id);
  await button(folder.id).focus();
  await page.keyboard.press("ArrowRight");
  await button(link.id).focus();
  await page.keyboard.press("m");
  await search.waitFor();
  assert.ok(await search.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Escape");
  await picker.waitFor({ state: "detached" });
  assert.equal(await parentId(), folder.id);

  for (const target of [destination, folder]) {
    await button(link.id).focus();
    await page.keyboard.press("m");
    await search.fill(target.title);
    await picker.getByRole("option", { selected: true }).filter({ hasText: target.title }).waitFor();
    await page.keyboard.press("Enter");
    await picker.waitFor({ state: "detached" });
    await page.waitForFunction(id => document.activeElement?.dataset.bookmarkId === id, link.id);
    assert.equal(await parentId(), target.id);
    await page.locator(".bm-move-confirmed").filter({ hasText: target.title }).waitFor();
  }
  console.log("PASS move bookmark across folders, Escape, native tree, feedback and keyboard focus");
};
