const waitForBrowser = require("./wait-for-browser.cjs");
// Isolated native newtab validation: requires Playwright and CHROMIUM_PATH.
// Uses only generated notes, configuration and images in a temporary profile.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, ".."),
  base = fs.mkdtempSync(path.join(os.tmpdir(), "super-newtab-audit-")),
  extension = path.join(base, "extension"),
  profile = path.join(base, "profile");
fs.mkdirSync(extension, { recursive: true });
for (const entry of ["newtab", "icons", "preferences.js", "modules.js", "ui-theme.css", "ui-components.css"])
  fs.cpSync(path.join(root, entry), path.join(extension, entry), {
    recursive: true,
    filter: source => !["node_modules", "dist"].includes(path.basename(source)),
  });
fs.writeFileSync(
  path.join(extension, "manifest.json"),
  JSON.stringify({
    manifest_version: 3,
    name: "Isolated newtab audit",
    version: "1.0",
    permissions: ["storage", "unlimitedStorage", "bookmarks"],
    background: { service_worker: "worker.js" },
    content_security_policy: require("../manifest.json").content_security_policy,
  })
);
fs.writeFileSync(
  path.join(extension, "worker.js"),
  "chrome.runtime.onInstalled.addListener(()=>{});"
);
let browser;
const errors = [];
async function launch() {
  browser = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  const w =
    browser.serviceWorkers()[0] ||
    (await browser.waitForEvent("serviceworker"));
  // All data and credentials in this profile are synthetic. Never contact a
  // real widget service, even if its default configuration enables fetching.
  await browser.route(/^https?:/, route => route.abort("internetdisconnected"));
  return w.url().split("/")[2];
}
// A preview can appear before the background selection or its Blob is durable.
async function waitForSavedImage(page, width) {
  await waitForBrowser(page, async expected => {
    const key = "tabliss/config/background";
    const background = (await chrome.storage.sync.get(key))[key];
    if (background?.key !== "background/image") return false;
    const photo = await new Promise((resolve, reject) => {
      const open = indexedDB.open("tabliss/cache");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        try {
          const read = db.transaction("changes").objectStore("changes").get(background.id);
          read.onsuccess = () => resolve(read.result?.[0]);
          read.onerror = () => reject(read.error);
        } catch (error) { reject(error); }
        finally { db.close(); }
      };
    });
    return photo instanceof Blob && (await photo.text()).includes('width="' + expected + '"');
  }, width);
}
async function checkRestoredImage(page, width) {
  await page.locator('.Overlay [aria-label="Customize new tab"]').click();
  await page.locator(".Settings").waitFor();
  const image = page.locator(".ImageSettings img");
  await image.waitFor();
  assert.equal(await image.evaluate(async img => {
    await img.decode();
    return img.naturalWidth;
  }), width);
}
async function main() {
  const id = await launch(),
    url = `chrome-extension://${id}/newtab/index.html`,
    page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.evaluate(() =>
    chrome.storage.sync.set({
      "tabliss/config/locale": "en",
      "tabliss/config/background": {
        id: "audit-colour",
        key: "background/colour",
        display: { blur: 0, luminosity: 0 },
      },
      "tabliss/config/widget/default-time": null,
      "tabliss/config/widget/default-greeting": null,
      "tabliss/config/widget/note": {
        id: "note",
        key: "widget/notes",
        order: 0,
        display: { position: "topLeft" },
      },
      "tabliss/config/data/note": {
        notes: [{ contents: "Audit note preserved" }],
      },
    })
  );
  await page.reload();
  await page.locator(".Dashboard").waitFor();
  assert.ok(
    (await page.locator("body").innerText()).includes("Audit note preserved")
  );
  console.log("PASS existing configuration and notes");
  await require("./newtab-contrast.cjs")(page);
  await page.keyboard.press("s");
  await page.locator(".Settings").waitFor();
  fs.mkdirSync(path.join(root,"work/ui-review"), {recursive:true});
  await page.screenshot({animations:"disabled",path:path.join(root,"work/ui-review/newtab-editor.png")});
  await page.evaluate(() => {document.documentElement.dataset.theme = "light";});
  await page.screenshot({animations:"disabled",path:path.join(root,"work/ui-review/newtab-editor-light.png")});
  await page.evaluate(() => {document.documentElement.dataset.theme = "dark";});
  const snapshot = () => page.evaluate(() => chrome.storage.sync.get(null));
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="widget/notes"]') })
    .selectOption("widget/notes");
  await waitForBrowser(page, async () =>
      Object.entries(await chrome.storage.sync.get(null)).filter(
        ([k, v]) => k.startsWith("tabliss/config/widget/") && v
      ).length === 2
  );
  const added = Object.entries(await snapshot()).find(
    ([k, v]) => k.startsWith("tabliss/config/widget/") && v && v.id !== "note"
  )[1].id;
  await page.getByTitle("Move widget up", { exact: true }).click();
  await waitForBrowser(page, async (id) =>
      (
        await chrome.storage.sync.get("tabliss/config/widget/" + id)
      )["tabliss/config/widget/" + id].order === 0,
    added
  );
  await page
    .locator("fieldset.Widget")
    .first()
    .getByTitle("Edit widget settings", { exact: true })
    .click();
  await page
    .locator("fieldset.Widget")
    .first()
    .getByText("Display Settings", { exact: true })
    .click();
  await page
    .locator("fieldset.Widget")
    .first()
    .locator(".PositionInput button")
    .last()
    .click();
  await waitForBrowser(page, async (id) =>
      (
        await chrome.storage.sync.get("tabliss/config/widget/" + id)
      )["tabliss/config/widget/" + id].display.position === "bottomRight",
    added
  );
  await page
    .locator("fieldset.Widget")
    .first()
    .getByTitle("Remove widget", { exact: true })
    .click();
  await waitForBrowser(page, async (id) =>
      (
        await chrome.storage.sync.get("tabliss/config/widget/" + id)
      )["tabliss/config/widget/" + id] === null,
    added
  );
  console.log("PASS add/reorder/remove widgets through editor");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="background/image"]') })
    .selectOption("background/image");
  await page
    .locator(".ImageSettings input[type=file]")
    .setInputFiles({
      name: "audit.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="green"/></svg>'
      ),
    });
  await page.locator(".ImageSettings img").waitFor();
  await waitForSavedImage(page, 32);
  await page.reload();
  await page.locator(".Dashboard").waitFor();
  await checkRestoredImage(page, 32);
  console.log("PASS uploaded local image after reload");
  const second = await browser.newPage();
  second.on("pageerror", (e) => errors.push(e.message));
  await second.goto(url);
  await second.locator(".Dashboard").waitFor();
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="pt-BR"]') })
    .selectOption("pt-BR");
  await second.waitForFunction(() => document.documentElement.lang === "pt-BR");
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="pt-BR"]') })
    .selectOption("en");
  await second.waitForFunction(() => document.documentElement.lang === "en");
  console.log("PASS shared language in two real tabs");
  const downloadEvent = page.waitForEvent("download");
  await page.getByText("Export", { exact: true }).click();
  const download = await downloadEvent;
  const exported = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
  assert.equal(exported.version, 3);
  assert.equal(exported["data/note"].notes[0].contents, "Audit note preserved");
  const before = await snapshot();
  const chooserEvent = page.waitForEvent("filechooser");
  await page.getByText("Import", { exact: true }).click();
  await (
    await chooserEvent
  ).setFiles({
    name: "future.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 999 })),
  });
  await page.locator(".Settings .ui-async-state[role=alert]").filter({hasText:"Invalid import"}).waitFor();
  assert.deepEqual(await snapshot(), before);
  assert.equal(
    await page
      .locator(".ImageSettings img")
      .evaluate((img) => img.complete && img.naturalWidth),
    32
  );
  console.log(
    "PASS export and rejected future import preserves settings/image"
  );
  const validChooser = page.waitForEvent("filechooser");
  await page.getByText("Import", { exact: true }).click();
  await (
    await validChooser
  ).setFiles({
    name: "valid.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(exported)),
  });
  await page.waitForFunction(
    () =>
      document.querySelector(".ImageSettings") &&
      !document.querySelector(".ImageSettings img")
  );
  console.log("PASS valid configuration import");
  // Valid imports intentionally clear image cache; upload again to test a durable restart.
  await page
    .locator(".ImageSettings input[type=file]")
    .setInputFiles({
      name: "restart.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="blue"/></svg>'
      ),
    });
  await page.locator(".ImageSettings img").waitFor();
  await waitForSavedImage(page, 48);
  await browser.close();
  const restarted = await launch();
  assert.equal(restarted, id);
  const reopened = await browser.newPage();
  reopened.on("pageerror", error => errors.push(error.message));
  await reopened.goto(url);
  await reopened.locator(".Dashboard").waitFor();
  assert.ok(
    (await reopened.locator("body").innerText()).includes(
      "Audit note preserved"
    )
  );
  await checkRestoredImage(reopened, 48);
  console.log(
    "PASS notes, configuration and local image after browser restart"
  );
  const picker = reopened.locator("select").filter({ has: reopened.locator('option[value="widget/notes"]') });
  const keys = await picker.locator("option").evaluateAll(options => options.map(o => o.value).filter(k => k.startsWith("widget/")));
  assert.equal(keys.length, 16);
  for (const key of keys) {
    if (key !== "widget/notes") await picker.selectOption(key);
  }
  const cards = reopened.locator("fieldset.Widget");
  assert.equal(await cards.count(), 16);
  for (let i = 0; i < keys.length; i++) {
    const card = cards.nth(i);
    await card.getByTitle("Edit widget settings", { exact: true }).click();
    await card.getByText("Display Settings", { exact: true }).click();
    await card.locator(".PositionInput button").last().click();
    await card.getByTitle("Close widget settings", { exact: true }).click();
  }
  const backgrounds = reopened.locator("select").filter({ has: reopened.locator('option[value="background/image"]') });
  for (const key of ["gradient", "giphy", "unsplash", "colour", "image"]) {
    await backgrounds.selectOption("background/" + key);
    await reopened.locator("div.Widget .settings input").first().waitFor();
    assert.doesNotMatch(await reopened.locator("body").innerText(), /plugin has crashed/i);
  }
  await waitForBrowser(reopened, async () => {
    const state = await chrome.storage.sync.get(null);
    return Object.entries(state).filter(([key, value]) =>
      key.startsWith("tabliss/config/widget/") && value?.display?.position === "bottomRight").length === 16;
  });
  await reopened.reload();
  await reopened.locator(".Dashboard").waitFor();
  await reopened.locator('.Overlay [aria-label="Customize new tab"]').click();
  await cards.nth(15).waitFor();
  assert.doesNotMatch(await reopened.locator("body").innerText(), /plugin has crashed/i);
  for (let i = 0; i < keys.length; i++) {
    await cards.first().getByTitle("Remove widget", { exact: true }).click();
  }
  assert.equal(await cards.count(), 0);
  console.log("PASS 16 widget panels, position changes, reload, removal and 5 backgrounds offline");
  const editor = reopened.locator('dialog.Settings');
  const opener = reopened.locator('.Overlay [aria-label="Customize new tab"]');
  await reopened.keyboard.press("Escape");
  await editor.waitFor({state:"detached"});
  assert.ok(await opener.evaluate(el => el === document.activeElement));
  await opener.click();
  await editor.waitFor();
  await editor.evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)));
  await reopened.keyboard.press("Escape");
  await reopened.keyboard.press("s");
  await reopened.locator('dialog.Settings[open]').waitFor();
  await editor.evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)));
  assert.ok(await editor.evaluate(el => el.open && el.contains(document.activeElement)));
  console.log("PASS editor Escape, focus restoration and immediate reopen");
  await require("./newtab-map-actions.cjs")(reopened);
  if (require("../manifest.json").version_name?.includes("Blood WASM")) {
    await reopened.waitForFunction(() => document.documentElement.dataset.bloodMap === "blood-columns");
    console.log("PASS packaged Blood WASM active in bookmark map");
  }
  console.log("BROWSER", browser.browser().version());
  assert.deepEqual(errors, []);
}
main()
  .catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    assert.ok(path.resolve(base).startsWith(path.resolve(os.tmpdir()) + path.sep + "super-newtab-audit-"));
    fs.rmSync(base, { recursive: true, force: true });
  });
