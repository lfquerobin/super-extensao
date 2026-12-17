// Full installed extension, empty temporary profile, no external services/accounts.
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "super-extension-integrity-"));
const extension = path.join(temp, "extension");
fs.mkdirSync(extension);
for (const name of fs.readdirSync(root)) {
  if (["icons", "_locales", "ui", "newtab", "sync", "vpn"].includes(name) ||
      /\.(?:js|css|html)$/.test(name) || name === "manifest.json")
    fs.cpSync(path.join(root, name), path.join(extension, name), {
      recursive: true, filter: source => !source.split(path.sep).includes("node_modules"),
    });
}
async function checkReaderPreferences(page) {
  // The restored spare tab may be active; exercise the actual reader in front.
  await page.bringToFront();
  await page.route("https://api.github.com/**", route =>
    route.request().url().includes("/trees/")
      ? route.fulfill({json: {tree: [{path: "chapter.md", type: "blob", sha: "a".repeat(40)}]}})
      : route.fulfill({body: "# Capítulo\n\n" + "Texto para leitura.\n\n".repeat(40) +
          "Um parágrafo longo com várias quebras de linha. ".repeat(100)}));
  await page.evaluate(async () => {
    await chrome.storage.sync.set({"tabliss/config/locale": "pt-BR"});
    await chrome.storage.local.set({"superBookmarkMap/openOnNewTab": true});
  });
  await page.reload();
  await page.locator(".bm-search input").press("Escape");
  const corner = page.locator(".bm-library-trigger button");
  const githubBox = await corner.boundingBox();
  await corner.click();
  await page.locator(".gh-shelf .gh-add").click();
  await page.locator('.gh-shelf input[placeholder="owner/repository"]').fill("example/book");
  await page.locator(".gh-buttons .ui-button-secondary").click();
  const chapter = page.locator('.bm-link[data-bookmark-id="repo/chapter.md"]');
  await chapter.waitFor();
  assert.equal(await corner.count(), 1);
  assert.equal(await corner.textContent(), "");
  assert.deepEqual(await corner.boundingBox(), githubBox);
  await chapter.click();
  await page.locator(".gh-reader article h1").waitFor();
  const panel = page.locator(".gh-options");
  const toggle = page.locator(".gh-reader header button[aria-expanded]");
  const paper = page.locator(".gh-paper");
  const before = await paper.boundingBox();
  await toggle.click();
  await panel.waitFor();
  assert.deepEqual(await paper.boundingBox(), before);
  await panel.locator("select").first().selectOption("paragraph");
  await panel.locator("select").last().selectOption("sepia");
  await panel.locator("input").first().press("ArrowRight");
  assert.equal(await panel.locator(".gh-adjust span").first().textContent(), "21 px");
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("bm.github.style")));
  const modes = {proportional:true, compact:false, focusLines:false};
  assert.deepEqual(await saved(), {step:"paragraph",theme:"sepia",size:21,spacing:1.8,width:700,...modes});
  await page.keyboard.press("Escape");
  await panel.waitFor({state:"hidden"});
  const notice = paper.locator(".gh-notice");
  await notice.locator('[role="status"]:not(:empty)').waitFor();
  const message = await notice.boundingBox();
  assert.ok(message.y + message.height <= before.y + before.height, "Save notice stays above chapter navigation");
  await notice.locator('[role="status"]:empty').waitFor({state:"attached"});
  assert.equal(await notice.evaluate(el => el.offsetHeight), 0, "No empty bar over the reader footer");
  assert.ok(await toggle.evaluate(el => el === document.activeElement));
  await toggle.click();
  for (const [width,height] of [[1280,720],[390,640],[320,360]]) {
    await page.setViewportSize({width,height});
    const fits = await panel.evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished));
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth && Array.from(el.querySelectorAll("select,input")).every(control =>
          control.getBoundingClientRect().right <= box.right);
    });
    assert.ok(fits, "Reading preferences overflow at " + width);
  }
  await panel.locator(".gh-reset").click();
  assert.deepEqual(await saved(), {step:"line",theme:"map",size:20,spacing:1.8,width:700,...modes});
  await page.setViewportSize({width:1280,height:720});
  await paper.click({position:{x:20,y:60}});
  await panel.waitFor({state:"hidden"});
  const view = page.locator(".gh-page");
  const line = view.locator("article p").nth(12);
  const lineY = (target = line) => target.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const view = el.closest(".gh-page");
    return range.getBoundingClientRect().top - view.getBoundingClientRect().top - parseFloat(getComputedStyle(view).paddingTop);
  });
  await view.evaluate((el,delta) => { el.scrollTop += delta; }, await lineY());
  await toggle.click();
  await panel.locator("input[type=range]").first().press("ArrowRight");
  assert.ok(Math.abs(await lineY()) < 1.5, "Font changes preserve the same line");
  const switches = panel.locator('[role="switch"]');
  await switches.first().click();
  await panel.locator("input[type=range]").last().press("ArrowRight");
  assert.equal((await saved()).width,720);
  await switches.first().click();
  assert.equal(await line.evaluate(el=>el.parentElement.style.maxWidth),"60ch");
  await switches.first().click();
  assert.equal(await line.evaluate(el=>el.parentElement.style.maxWidth),"720px");
  await switches.last().click();
  await page.keyboard.press("Escape");
  await page.waitForFunction(()=>parseFloat(document.querySelector(".gh-page").style.getPropertyValue("--focus-depth"))>0);
  assert.ok(Math.abs(await lineY()) < 1.5, "Width and focus changes preserve the same line");
  const footer = page.locator(".gh-reader footer");
  const fullHeight = (await footer.boundingBox()).height;
  await footer.locator(".gh-details").click();
  assert.ok((await footer.boundingBox()).height < fullHeight);
  await footer.locator("progress").waitFor();
  await page.locator(".gh-immersive").click();
  await footer.waitFor({state:"hidden"});
  await page.keyboard.press("Escape");
  await footer.waitFor();
  assert.ok(await page.locator(".gh-immersive").evaluate(el => el === document.activeElement));
  assert.ok(Math.abs(await lineY()) < 1.5, "Immersive reading preserves the same line");
  await view.focus();
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem("bm.github.example/book:position:chapter.md"))?.block===14);
  const nextLine = view.locator("article p").nth(13);
  assert.ok(Math.abs(await lineY(nextLine)) < 1.5, "First arrow after layout changes advances one line");
  await page.locator(".gh-reader header button").first().click();
  await chapter.click();
  await nextLine.waitFor();
  assert.ok(Math.abs(await lineY(nextLine)) < 1.5,"Reopening restores the next line");
  assert.equal((await saved()).focusLines,true);
  assert.equal((await saved()).compact,true);
  console.log("PASS proportional/manual width, three-line focus, compact footer, immersive Escape, position after reflow and reopening");
  const paragraph = view.locator("article p").last();
  await view.evaluate((el,delta) => { el.scrollTop += delta + 800; }, await lineY(paragraph));
  const start = await view.evaluate(el => el.scrollTop);
  await toggle.click();
  await panel.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const width = panel.locator('input[min="460"]');
  await width.scrollIntoViewIfNeeded();
  const track = await width.boundingBox();
  const fraction = await width.evaluate(el => (el.valueAsNumber - Number(el.min)) / (Number(el.max) - Number(el.min)));
  const x = track.x + 7 + (track.width - 14) * fraction; // 14px thumb
  const y = track.y + track.height / 2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  let previous = 720;
  for (let step = 1; step <= 32; step++) {
    await page.mouse.move(x + 4 * step,y);
    const current = Number(await width.inputValue());
    assert.ok(current >= previous, "A rightward drag must never narrow the text");
    previous = current;
  }
  assert.ok(previous > 900);
  assert.ok(Math.abs((await width.boundingBox()).x - track.x) < 1, "Width slider stays put");
  await page.mouse.move(x,y,{steps:32});
  await page.mouse.up();
  await page.keyboard.press("Escape");
  assert.equal((await saved()).width,720);
  assert.ok(Math.abs(await view.evaluate(el => el.scrollTop) - start) < 1.5, "Round trip keeps the same wrapped line");
  console.log("PASS stable width drag and reading position within a long paragraph");
  const lastLineY = () => paragraph.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const view = el.closest(".gh-page");
    const last = Array.from(range.getClientRects()).at(-1);
    return last.top - view.getBoundingClientRect().top - parseFloat(getComputedStyle(view).paddingTop);
  });
  const atEnd = async () => {
    await footer.locator('progress[value="100"]').waitFor();
    assert.ok(Math.abs(await lastLineY()) < 1.5, "Only the last wrapped line remains at the reading edge");
  };
  await view.focus();
  await page.keyboard.press("End");
  await atEnd();
  await page.keyboard.press("ArrowUp");
  await footer.locator('progress:not([value="100"])').waitFor();
  await view.hover();
  await page.mouse.wheel(0,120);
  await atEnd();
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("bm.github.example/book:position:chapter.md"))?.edge === "end");
  await page.locator(".gh-reader header button").first().click();
  await chapter.click();
  await atEnd();
  await page.setViewportSize({width:900,height:600});
  await page.waitForFunction(() => document.querySelector(".gh-page").clientHeight < 600);
  await atEnd();
  await page.setViewportSize({width:1280,height:720});
  console.log("PASS final visual line, progress, wheel, reopening and resize");
  await page.locator(".gh-reader header button").first().click();
  await chapter.waitFor();
  await corner.click();
  await page.locator('.bm-library-trigger button[aria-haspopup="dialog"]').waitFor();
  assert.deepEqual(await corner.boundingBox(), githubBox);
  console.log("PASS single back arrow and GitHub button at identical coordinates");
  console.log("PASS floating reader preferences, autosave, Escape, narrow layouts, reset and outside click");
}

let context;
async function main() {
  const errors = [];
  context = await chromium.launchPersistentContext(path.join(temp, "profile"), {
    executablePath: process.env.CHROMIUM_PATH, headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  context.on("weberror", error => errors.push(error.error().message));
  await context.route(/^https?:\/\//, route => route.abort());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  const origin = worker.url().replace(/\/background\.js$/, "");
  assert.match(origin, /^chrome-extension:\/\/[a-z]+$/);
  await worker.evaluate(() => SuperModuleHost.ready);
  const state = await worker.evaluate(async () => ({
    version: chrome.runtime.getManifest().version,
    preferences: typeof SuperPreferences?.locale?.get === "function",
    routing: typeof SuperVpnRouting?.usesVpn === "function",
    diagnostics: typeof getVpnDiagnostics === "function",
    proxy: await chrome.proxy.settings.get({ incognito: false }),
  }));
  assert.equal(state.version, require("../manifest.json").version);
  assert.ok(state.preferences && state.routing && state.diagnostics);
  assert.notEqual(state.proxy.levelOfControl, "controlled_by_this_extension", "logged-out startup must not set a proxy");
  const page = await context.newPage();
  await page.goto(origin + "/popup.html");
  await page.locator("#clearNow").waitFor();
  const viewport = page.viewportSize();
  for (const [width, height] of [[520,600], [440,580], [360,360], [320,360]]) {
    await page.setViewportSize({width, height});
    const clipped = await page.locator(".popup-navigation button:visible").evaluateAll(buttons =>
      buttons.filter(button => button.scrollWidth > button.clientWidth + 2).map(button => button.id));
    assert.deepEqual(clipped, [], "Clipped navigation at " + width + "px: " + clipped.join(", "));
  }
  await page.setViewportSize(viewport);
  const switches = page.locator('input.ui-switch[type="checkbox"][role="switch"]');
  assert.equal(await switches.count(), 18);
  assert.ok(await switches.evaluateAll(nodes => nodes.every(node => node.labels?.length)));
  for (const panel of ["exceptions", "cache", "local-storage"]) {
    await page.locator("#tab-" + panel).click();
    const field = page.locator("#panel-" + panel + " [data-domain-input]");
    await field.waitFor();
    assert.ok(await field.evaluate(node => node.form && node.labels?.length > 0));
  }
  await page.locator("#tab-cleanup").click();
  await page.locator("#clearNow").click();
  await page.locator('dialog [data-confirm="cancel"]:focus').waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#clearNow:focus").waitFor();
  await page.locator('[data-tab="sync"]').click();
  await page.waitForFunction(() => Boolean(window.superSyncApp));
  await page.evaluate(async () => { await window.superSyncApp.$router.push("/new"); });
  await page.locator(".sync-service").first().waitFor();
  assert.equal(await page.locator(".sync-service").count(), 2);
  await page.locator('[data-tab="vpn"]').click();
  await page.waitForFunction(() => Boolean(window.SuperVpnReady));
  await page.evaluate(() => window.SuperVpnReady);
  assert.equal(await page.locator("#vpnPanelStatus").isVisible(), false);
  await page.goto(origin + "/newtab/index.html");
  await page.locator(".Dashboard").waitFor();
  await page.evaluate(() => chrome.storage.sync.set({
    "tabliss/config/timeZone": "Invalid/Zone",
    "tabliss/config/data/default-time": { timeZone: "Invalid/Zone", mode: "digital", hour12: false, showMinutes: true, showSeconds: true },
  }));
  await page.reload();
  await page.locator(".Time").first().waitFor();
  assert.doesNotMatch(await page.locator(".Time").first().innerText(), /Invalid|NaN/);
  await page.keyboard.press("s");
  const editor = page.locator("dialog.Settings[open]");
  await editor.waitFor();
  await editor.locator(".editor-heading button:focus").waitFor();
  for (let i=0; i<6; i++) {
    await page.keyboard.press("Tab");
    assert.ok(await editor.evaluate(dialog => dialog.contains(document.activeElement)));
  }
  await editor.locator(".editor-heading button").click();
  await editor.waitFor({state:"hidden"});
  // Simulate a late browser restore with no storage.session ownership record.
  const restored = await worker.evaluate(async () => {
    await chrome.storage.local.set({"superModules:tabs":false});
    const url = chrome.runtime.getURL("spare-tab.html");
    const spare = await chrome.tabs.create({url, pinned:true, active:false});
    for (let i=0; i<100; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      const tab = await chrome.tabs.get(spare.id);
      if (!tab.pinned && tab.url && tab.url !== url && tab.status === "complete")
        return {id:tab.id, url:tab.url};
    }
    throw Error("Restored spare page was not released");
  });
  assert.ok(/^(chrome|edge|helium):\/\/newtab\/?$/.test(restored.url) ||
    restored.url === origin + "/newtab/index.html", restored.url);
  await checkReaderPreferences(page);
  await page.close();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ nativeIntegrity: true, version: state.version,
    browser: context.browser()?.version(), checks: ["full-worker", "cleanup-panel", "switch-labels", "site-filters", "confirmation-focus", "sync-two-providers", "vpn-panel", "logged-out-proxy", "newtab-editor", "corrupt-timezone-recovery", "restored-spare", "no-page-errors"] }));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await context?.close();
  if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith("super-extension-integrity-"))
    fs.rmSync(temp, { recursive: true, force: true });
});
