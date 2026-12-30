const waitForBrowser = require("./wait-for-browser.cjs");
// Both installations use the same disposable path and Chromium profile.
const {launchBrowser, waitForRelease, runAttempts, LaunchTimeout, launchTimeoutExit} = require("./upgrade-browser.cjs");
const {execFileSync, spawnSync} = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const {stage} = require("./installed-files.cjs");
const root = path.resolve(__dirname, "..");
// Keep each attempt in its own process. The child closes Playwright and
// disposes its fixture before the parent can start the next attempt.
if (process.argv[2] !== "--attempt") {
  process.exitCode = runAttempts(attempt => {
    console.log("[upgrade] attempt", attempt, "of 2", process.platform, process.env.CHROMIUM_PATH);
    return spawnSync(process.execPath, [__filename, "--attempt"], {stdio:"inherit"});
  });
  return;
}

const playwright = require("playwright");
const temp = fs.mkdtempSync(path.join(os.tmpdir(),"super-upgrade-"));
const extension = path.join(temp,"extension"), previous = path.join(temp,"base");
const profile = path.join(temp,"profile");
let context;
async function launch(version) {
  context = await launchBrowser(playwright, profile, {
    headless:true, executablePath:process.env.CHROMIUM_PATH,
    ignoreDefaultArgs:["--disable-extensions"],
    args:["--disable-extensions-except="+extension,"--load-extension="+extension,"--host-resolver-rules=MAP * ~NOTFOUND"]
  }, version);
  await context.route(/^https?:/,route=>route.abort());
  const worker=context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  await worker.evaluate(()=>SuperModuleHost.ready);
  assert.equal(await worker.evaluate(()=>chrome.runtime.getManifest().version),version);
  return worker;
}
async function main() {
  const archive=path.join(temp,"base.tar");
  fs.mkdirSync(previous);
  execFileSync("git",["archive","-o",archive,"31867d1","--",".",":(exclude)vendor"],{cwd:root});
  // Git Bash tar interprets the drive letter in C:\... as a remote host.
  execFileSync("tar",["-xf",path.basename(archive),"-C",path.basename(previous)],{cwd:temp});
  stage(previous,extension);
  // This fixture exercises data upgrades within one identity. Actual pre-2.2.37
  // installations have a path-based ID and require an explicit backup/import.
  const legacyPath = path.join(extension, "manifest.json");
  const legacy = JSON.parse(fs.readFileSync(legacyPath, "utf8"));
  legacy.key = require("../manifest.json").key;
  fs.writeFileSync(legacyPath, JSON.stringify(legacy));
  const old=await launch("1.9.46");
  const url=old.url();
  // In 1.9.46 onInstalled writes installDate and the cleanup defaults together,
  // after SuperModuleHost.ready. Seed preferences only once that write commits.
  await waitForBrowser(old,async()=>!!(await chrome.storage.local.get("installDate")).installDate);
  const local={enabled:false,clearHistory:false,clearCookies:true,excludedSites:["keep.example"],
    includedCacheSites:["only.example:8080"],cacheCleanupMode:"include",theme:"dark",
    "superSync:accounts":JSON.stringify({fixture:{type:"git",enabled:false,label:"Synthetic",url:"https://fixture.invalid/x.git",localRoot:"1"}}),
    "superSync:bookmarks[fixture].mappings":JSON.stringify({folders:{LocalToServer:{"1":"old"}}}),
    cleanupNotifications:false,successfulClearCount:5};
  const layout={
    "tabliss/config/background":{id:"solid",key:"background/colour",display:{blur:0,luminosity:0}},
    "tabliss/config/widget/tasks":{id:"tasks",order:0,key:"widget/todo",display:{position:"topLeft"}},
    "tabliss/config/data/tasks":{items:[{id:"old",contents:"Test task",completed:false}],keyBind:"T",show:3},
    "tabliss/config/widget/links":{id:"links",order:1,key:"widget/links",display:{position:"bottomLeft"}},
    "tabliss/config/data/links":{links:[{url:"https://fixture.invalid/",name:"Local fixture"}],columns:1,visible:true}
  };
  await old.evaluate(async ({local,layout})=>{
    await chrome.storage.local.set(local);
    await chrome.storage.sync.set(layout);
  },{local,layout});
  const before=await old.evaluate(keys=>chrome.storage.local.get(keys),Object.keys(local));
  assert.deepEqual(before,local,"1.9.46 preferences before upgrade");
  // Helium can consolidate blank tabs. Keep its original upgrade fixture.
  if (!process.env.SUITE?.startsWith("Helium")) {
    // Two ordinary tabs let the old guard retire its pinned spare. Restoring
    // spare-tab.html during the upgrade can stall Playwright's page startup.
    await context.newPage();
    await waitForBrowser(old, async () => {
      const tabs = await chrome.tabs.query({windowType:"normal"});
      const spare = chrome.runtime.getURL("spare-tab.html");
      return tabs.filter(tab => !tab.pinned).length >= 2 &&
        !tabs.some(tab => (tab.pendingUrl || tab.url) === spare);
    });
  }
  await context.close();
  context = undefined;
  await waitForRelease(profile);
  console.log("[upgrade] original context closed, profile released");
  fs.renameSync(extension,path.join(temp,"old-extension"));
  stage(root,extension);
  const worker=await launch(require("../manifest.json").version);
  assert.equal(worker.url(),url);
  const saved=await worker.evaluate(async keys=>chrome.storage.local.get(keys),Object.keys(local));
  assert.deepEqual(saved,local);
  const page=await context.newPage();
  const errors=[];
  page.on("pageerror",err=>errors.push(err.message));
  await page.goto(url.replace("background.js","newtab/index.html"));
  const input=page.locator(".TodoItem input").first();
  await input.waitFor();
  assert.equal(await input.inputValue(),"Test task");
  assert.equal(await page.locator(".Links a").first().getAttribute("href"),"https://fixture.invalid/");
  await input.fill("Changed fixture");
  await input.press("Enter");
  await waitForBrowser(page, async()=> (await chrome.storage.sync.get("tabliss/config/data/tasks"))["tabliss/config/data/tasks"].items[0].contents==="Changed fixture");
  await page.reload();
  await input.waitFor();
  assert.equal(await input.inputValue(),"Changed fixture");
  assert.deepEqual(errors,[]);
  console.log("PASS 1.9.46 fixture with fixed ID upgrade, preferences, cleanup, disabled profile, mappings, shortcuts and task autosave",context.browser()?.version());
}
main().finally(async () => {
  try {
    await context?.close();
  } finally {
    if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith("super-upgrade-"))
      fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:300});
  }
}).catch(error => {
  console.error(error);
  process.exitCode = error instanceof LaunchTimeout ? launchTimeoutExit : 1;
  // A stalled browser may still hold Playwright's pipe open. Allow normal
  // teardown first, then let Playwright's process exit hook kill its child.
  if (error instanceof LaunchTimeout)
    setTimeout(() => process.exit(launchTimeoutExit), 2000).unref();
});
