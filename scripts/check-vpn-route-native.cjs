// Disposable extension. Real tab events and proxy controls, synthetic VPN state.
// Requests are fulfilled locally. No personal account or live endpoint is used.
const {chromium}=require("playwright");
const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"super-tab-route-"));
const extension=path.join(temp,"extension");
let context;
async function until(condition){
  for(let i=0;i<50;i++){
    if(await condition()) return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.fail("Timed out waiting for the expected active browser tab");
}
async function main(){
  fs.mkdirSync(extension);
  for(const file of ["vpn/engine/routing.js","vpn-indicator.js","icons/icon16.png","icons/icon32.png"]){
    const target=path.join(extension,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.copyFileSync(path.join(root,file),target);
  }
  fs.writeFileSync(path.join(extension,"manifest.json"),JSON.stringify({
    name:"Active route validation",version:"1.0",manifest_version:3,action:{},
    permissions:["proxy","storage","tabs","sidePanel"],background:{service_worker:"worker.js"},
    side_panel:{default_path:"popup.html?view=sidepanel"},
  }));
  fs.writeFileSync(path.join(extension,"popup.html"),'<!doctype html><title>Route check</title><script src="route.js"></script>');
  fs.writeFileSync(path.join(extension,"route.js"),`
    globalThis.checkRoute = async () => chrome.runtime.sendMessage({
      action: "vpn:activeRoute", windowId: (await chrome.windows.getCurrent()).id
    });
  `);
  fs.writeFileSync(path.join(extension,"worker.js"),`
    globalThis.SuperPreferences={locale:{get:async()=>"pt-BR"}};
    importScripts("vpn/engine/routing.js","vpn-indicator.js");
    SuperVpnIndicator.attach(()=>({connected:true,bypassList:["direct.example.test"]}));
  `);
  context=await chromium.launchPersistentContext(path.join(temp,"profile"),{
    executablePath:process.env.CHROMIUM_PATH,headless:true,
    ignoreDefaultArgs:["--disable-extensions"],
    args:["--host-resolver-rules=MAP * ~NOTFOUND","--load-extension="+extension,"--disable-extensions-except="+extension],
  });
  const worker=context.serviceWorkers()[0]||await context.waitForEvent("serviceworker");
  const popup=await context.newPage();
  await popup.goto(new URL("popup.html",worker.url()).href);
  const verdict=()=>popup.evaluate(()=>chrome.runtime.sendMessage({action:"vpn:activeRoute"}));
  await worker.evaluate(()=>chrome.proxy.settings.set({scope:"regular",value:{
    mode:"fixed_servers",rules:{singleProxy:{scheme:"http",host:"127.0.0.1",port:12345},bypassList:["direct.example.test"]},
  }}));
  assert.equal(await verdict(),"unavailable","internal page");
  const site=await context.newPage();
  await site.route("https://*.example.test/**",route=>route.fulfill({contentType:"text/html",body:"<title>Site</title>"}));
  await site.bringToFront();
  async function check(url,expected){
    await site.goto(url);
    await until(()=>popup.evaluate(async target=>{
      const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
      return tab?.url===target && tab.status==="complete" && !tab.pendingUrl;
    },url));
    assert.equal(await verdict(),expected);
  }
  await check("https://routed.example.test/","protected");
  await check("https://direct.example.test/","direct");
  await popup.evaluate(async()=>chrome.sidePanel.open({windowId:(await chrome.windows.getCurrent()).id}));
  await popup.waitForFunction(()=>chrome.extension.getViews().some(view=>view.location.search && view.checkRoute));
  const panelVerdict=()=>popup.evaluate(()=>chrome.extension.getViews().find(view=>view.location.search).checkRoute());
  assert.equal(await panelVerdict(),"direct");
  const other=await worker.evaluate(async()=> (await chrome.windows.create({url:"about:blank",focused:true})).id);
  await until(()=>popup.evaluate(async id=>(await chrome.windows.getLastFocused()).id===id,other));
  assert.equal(await verdict(),"direct","sender tab belongs to the original window");
  assert.equal(await panelVerdict(),"direct","side panel belongs to the original window");
  await worker.evaluate(id=>chrome.windows.remove(id),other);
  await worker.evaluate(()=>chrome.proxy.settings.clear({scope:"regular"}));
  assert.equal(await verdict(),"unavailable","lost proxy control");
  console.log("PASS active tab routed, bypassed, internal, two windows, side panel and lost proxy control");
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  await context?.close();
  const target=path.resolve(temp);
  if(path.dirname(target)!==path.resolve(os.tmpdir())||!path.basename(target).startsWith("super-tab-route-"))throw Error("Unexpected temporary path");
  fs.rmSync(target,{recursive:true,force:true,maxRetries:6,retryDelay:200});
});
