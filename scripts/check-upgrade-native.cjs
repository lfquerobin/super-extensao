const waitForBrowser = require("./wait-for-browser.cjs");
// Both installations use the same disposable path and Chromium profile.
const {chromium} = require("playwright");
const {execFileSync} = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const {stage} = require("./installed-files.cjs");
const root = path.resolve(__dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(),"super-upgrade-"));
const extension = path.join(temp,"extension"), previous = path.join(temp,"base");
let context;
async function launch(version) {
  context = await chromium.launchPersistentContext(path.join(temp,"profile"), {
    headless:true, executablePath:process.env.CHROMIUM_PATH,
    ignoreDefaultArgs:["--disable-extensions"],
    args:["--disable-extensions-except="+extension,"--load-extension="+extension,"--host-resolver-rules=MAP * ~NOTFOUND"]
  });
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
  await context.close();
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
  console.log("PASS 1.9.46 upgrade, preferences, cleanup, disabled profile, mappings, shortcuts and task autosave",context.browser()?.version());
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
  await context?.close();
  if(path.dirname(temp)===path.resolve(os.tmpdir()) && path.basename(temp).startsWith("super-upgrade-"))
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:300});
});
