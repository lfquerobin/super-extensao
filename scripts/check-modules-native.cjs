// Isolated installed-extension validation. No real accounts or external traffic.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'super-modules-native-'));
const extension=path.join(temp,'extension');fs.mkdirSync(extension);
require('./installed-files.cjs').stage(root,extension);
let context;
// A CDP evaluation can stay pending when runtime.reload detaches its target.
async function bounded(operation,ms,step){
  let timer;
  try{
    return await Promise.race([operation,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Timed out: '+step)),ms);
    })]);
  }finally{clearTimeout(timer);}
}
async function main(){
  const errors=[];
  let worker,anchor;
  async function launch(){
    context=await chromium.launchPersistentContext(path.join(temp,'profile'),{executablePath:process.env.CHROMIUM_PATH,headless:!process.argv.includes('--visible'),
      ignoreDefaultArgs:['--disable-extensions'],args:['--host-resolver-rules=MAP * ~NOTFOUND',`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
    context.on('weberror',event=>errors.push(event.error().message));
    worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
    await bounded(worker.evaluate(()=>SuperModuleHost.ready),10000,'initializing modules');
    anchor=await context.newPage();
    await anchor.goto('chrome://extensions/');
    const devMode=anchor.locator('extensions-toolbar #devMode, developer-mode-switch #dev-switch:visible').first();
    const development = () => anchor.evaluate(async () =>
      (await chrome.developerPrivate.getProfileConfiguration()).inDeveloperMode);
    if (!await development()) await devMode.click();
    await anchor.waitForFunction(async () => (await chrome.developerPrivate.getProfileConfiguration()).inDeveloperMode);
  }
  await launch();
  const origin=worker.url().replace(/\/background\.js$/,'');
  async function diagnostics(){
    const info=await anchor.evaluate(async()=>{
      const extensions=await chrome.developerPrivate.getExtensionsInfo();
      return extensions.filter(item=>item.name==='Super Extensão').map(item=>({
        state:item.state,disableReasons:item.disableReasons,errors:item.runtimeErrors.map(e=>e.message),
        warnings:item.installWarnings
      }));
    });
    console.log('Extension state',JSON.stringify(info));
  }
  await diagnostics();
  let page;
  async function settings(){
    if(page&&!page.isClosed())await page.close();
    page=await context.newPage();await page.goto(origin+'/popup.html#modules');
    await page.locator('[data-module="vpn"]:not([disabled])').waitFor();
  }
  async function change(id,value){
    await settings();
    console.log('Changing module',id,value);
    // Space out consecutive runtime.reload calls in the same test profile.
    await bounded(require('./wait-for-browser.cjs')(worker,()=>performance.now()>2200),10000,'spacing reloads for '+id);
    await bounded(worker.evaluate(()=>{globalThis.__beforeModuleReload=true;}),5000,'marking worker for '+id);
    const control=page.locator(`[data-module="${id}"]`);
    assert.equal(await control.isChecked(),!value);
    await control.setChecked(value);
    // Verify the write acknowledgement, then close the popup like a toolbar popup.
    await page.locator('#modulesStatus[data-kind="idle"], #modulesStatus[data-kind="error"]').waitFor({state:'attached',timeout:8000});
    const status=await page.locator('#modulesStatus').evaluate(el=>({kind:el.dataset.kind,text:el.textContent}));
    assert.equal(status.kind,'idle',status.text);
    assert.equal(status.text,'');
    console.log('Module write acknowledged',id,value);
    await bounded(page.close(),5000,'closing popup for '+id);
    const deadline=Date.now()+20000;
    let lastProbe=Date.now(),reason='';
    const isReplacement=item=>item!==worker && item.url()===origin+'/background.js';
    // Avoid evaluating the retiring worker. Some browsers reuse its handle,
    // so still check the marker if no replacement event arrives.
    if(!context.serviceWorkers().some(isReplacement)){
      await context.waitForEvent('serviceworker',{predicate:isReplacement,timeout:1000}).catch(error=>{
        if(error.name!=='TimeoutError')throw error;
      });
    }
    while(true){
      if(Date.now()>deadline)throw Error('No fresh worker after changing '+id+' '+reason);
      await new Promise(resolve=>setTimeout(resolve,100));
      const workers=context.serviceWorkers();
      const candidate=workers.find(isReplacement) || workers.find(item=>item===worker);
      if(candidate && await bounded(candidate.evaluate(()=>!globalThis.__beforeModuleReload && !!globalThis.SuperModuleHost),
        1500,'checking replacement worker').catch(error=>{reason=error.message;return false;})){
        worker=candidate;
        break;
      }
      if(Date.now()-lastProbe>2000){
        lastProbe=Date.now();
        const probe=await context.newPage();
        try{
          await probe.goto(origin+'/popup.html#modules',{timeout:3000});
          reason=JSON.stringify(await bounded(probe.evaluate(()=>chrome.runtime.sendMessage({action:'modules:status'})),3000,'module status'));
        }catch(error){reason=error.message.split('\n')[0];}
        finally{await probe.close();}
        console.log('Wake check',id,context.serviceWorkers().length,reason);
        await diagnostics();
      }
    }
    const enabled=await bounded(worker.evaluate(async id=>{
      await SuperModuleHost.ready;
      return SuperModuleHost.isEnabled(id);
    },id),10000,'initializing worker for '+id);
    assert.equal(enabled,value);
    console.log('Fresh module worker ready',id,value);
  }
  await settings();assert.equal(await page.locator('[data-module]').count(),6);
  const review=path.join(root,'work/ui-review');fs.mkdirSync(review,{recursive:true});
  await page.setViewportSize({width:600,height:760});
  assert.equal(await page.locator('.main-nav').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await page.screenshot({path:path.join(review,'modules-enabled-dark.png'),animations:'disabled'});
  // Attach Playwright before navigation so the first request also uses the mock.
  async function fixture(url,body) {
    await context.route(url,route=>route.fulfill({contentType:'text/html',body}));
    const tab=await context.newPage();
    await tab.goto(url);
    assert.equal(tab.url(),url);
    return tab;
  }
  const account=await fixture('https://account.proton.me/','<!doctype html><title>Test</title>');
  await worker.evaluate(async()=>{
    await chrome.proxy.settings.set({scope:'regular',value:{mode:'fixed_servers',rules:{singleProxy:{scheme:'http',host:'localhost',port:12345}}}});
    await chrome.privacy.network.webRTCIPHandlingPolicy.set({value:'disable_non_proxied_udp',scope:'regular'});
    await chrome.declarativeNetRequest.updateDynamicRules({addRules:[{id:880001,priority:1,action:{type:'block'},condition:{urlFilter:'||synthetic-block.invalid',resourceTypes:['main_frame']}}]});
  });
  assert.equal(await account.evaluate(()=>chrome.runtime.sendMessage.toString().includes('jplgfhpm')),true);
  await change('vpn',false);
  assert.equal(await account.evaluate(()=>!!chrome.runtime?.sendMessage?.toString().includes('jplgfhpm')),false);
  await account.close();
  const off=await worker.evaluate(async()=>({
    proxy:(await chrome.proxy.settings.get({incognito:false})).levelOfControl,
    privacy:(await chrome.privacy.network.webRTCIPHandlingPolicy.get({})).levelOfControl,
    rules:(await chrome.declarativeNetRequest.getDynamicRules()).filter(rule=>rule.id===880001),
    diagnostics:typeof globalThis.getVpnDiagnostics,
    scripts:(await chrome.scripting.getRegisteredContentScripts()).map(script=>script.id),
  }));
  assert.notEqual(off.proxy,'controlled_by_this_extension');assert.notEqual(off.privacy,'controlled_by_this_extension');
  assert.equal(off.rules.length,0);assert.equal(off.diagnostics,'undefined');assert.ok(off.scripts.every(id=>!id.startsWith('super-vpn')));
  console.log('PASS disabled VPN releases owned proxy/privacy/rules and does not initialize its engine');
  const site=await fixture('https://modules-test.invalid/','<!doctype html><video autoplay></video>');
  assert.equal(await site.evaluate(()=>HTMLMediaElement.prototype.play.toString().includes('[native code]')),false);
  await site.waitForFunction(()=>!document.querySelector('video').autoplay);
  const exposed=await worker.evaluate(async()=>{
    const [tab]=await chrome.tabs.query({url:'https://modules-test.invalid/*'});
    for(const area of ['local','sync','session'])await chrome.storage[area].set({probe:1});
    const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:async()=>
      Promise.all(['local','sync','session','managed'].map(async area=>{
        try {await chrome.storage[area].get('probe');return true;} catch {return false;}
      }))});
    return result.result;
  });
  assert.deepEqual(exposed,[false,false,false,false]);
  await worker.evaluate(()=>chrome.storage.local.set({autoplay:{
    enabled:true,globalBehavior:'block',siteSettings:{'modules-test.invalid':'allow'}
  }}));
  await site.waitForFunction(()=>document.querySelector('video').autoplay);
  console.log('PASS isolated scripts cannot read storage and Autoplay receives updated policy');
  await change('autoplay',false);
  assert.equal(await site.evaluate(()=>HTMLMediaElement.prototype.play.toString().includes('[native code]')),true);
  await site.close();
  await settings();
  await worker.evaluate(async()=>{
    await chrome.storage.local.set({tabGuard:{enabled:true,scope:'every'}});
    await chrome.windows.create({url:'about:blank',focused:false});
  });
  await require('./wait-for-browser.cjs')(page,async()=> (await chrome.tabs.query({pinned:true})).some(tab=>tab.url===chrome.runtime.getURL('spare-tab.html') && tab.status==='complete'));
  await change('cleanup',false);
  await change('tabs',false);
  assert.equal(await worker.evaluate(async()=> (await chrome.tabs.query({pinned:true})).some(tab=>tab.url===chrome.runtime.getURL('spare-tab.html'))),false);
  // Start the sync scenario in a fresh browser process. This also verifies
  // persistence without chaining eight rapid runtime.reload calls on one CDP session.
  await context.close();
  await launch();
  await settings();
  const restored=await bounded(page.evaluate(()=>chrome.runtime.sendMessage({action:'modules:status'})),5000,'module status after restart');
  assert.deepEqual(restored.modules,{vpn:false,autoplay:false,cleanup:false,tabs:false,sync:true,newtab:true});
  console.log('PASS worker answers with persisted module state after browser restart');
  for(const id of ['sync','newtab'])await change(id,false);
  await settings();
  assert.equal(await page.locator('.main-nav button:visible').count(),1);
  assert.equal(await page.locator('[data-module]:checked').count(),0);
  await page.setViewportSize({width:600,height:760});
  await page.screenshot({path:path.join(root,'work/ui-review/modules-disabled-dark.png'),animations:'disabled'});
  const state=await worker.evaluate(async()=>({
    modules:await SuperModules.read(),alarms:(await chrome.alarms.getAll()).map(alarm=>alarm.name),
    scripts:await chrome.scripting.getRegisteredContentScripts(),
  }));
  assert.ok(Object.values(state.modules).every(value=>value===false));assert.equal(state.scripts.length,0);
  assert.ok(!state.alarms.some(name=>/^(superVpn:|super-sync:|pause-resume$)/.test(name)));
  const replies=await page.evaluate(async()=>({
    cleanup:await chrome.runtime.sendMessage({action:'clearNow',settings:{clearHistory:true,excludedSites:[]}}),
    sync:await chrome.runtime.sendMessage({channel:'super-sync',type:'getUnlocked',params:[]}),
  }));
  assert.equal(replies.cleanup.error,'ModuleDisabled');assert.equal(replies.sync.error,'ModuleDisabled');
  const profile={type:'git',label:'Synthetic retained profile',url:'https://example.invalid/repo.git',username:'synthetic-user',password:'synthetic-password',localRoot:'1',enabled:false};
  await worker.evaluate(async profile=>chrome.storage.local.set({'superSync:accounts':JSON.stringify({saved:profile}),'superSync:oauthClients':{googleClientId:'synthetic-client',googleClientSecret:'synthetic-secret'}}),profile);
  const blank=await context.newPage(),assets=[];
  blank.on('request',request=>assets.push(request.url()));await blank.goto(origin+'/newtab/index.html');
  await blank.locator('#super-settings').waitFor();
  await blank.waitForFunction(()=>document.querySelector('#root').style.minHeight==='100vh');
  assert.equal(await blank.locator('.Dashboard').count(),0);assert.ok(!assets.some(url=>/\/(main\.js|polyfills\.js|main\.css)$/.test(url)));
  const privileged = await blank.evaluate(async()=>{
    const send = message => chrome.runtime.sendMessage(message).then(
      response => response !== undefined, () => false);
    return Promise.all([send({channel:'super-sync',type:'getUnlocked',params:[]}),
      send({channel:'super-vpn',type:'user'})]);
  });
  assert.deepEqual(privileged,[false,false]);
  await blank.close();console.log('PASS all six modules off; no feature alarms/content scripts/dashboard bundle');
  await change('sync',true);
  await settings();
  const retained=await page.evaluate(async()=>({data:await chrome.storage.local.get(['superSync:accounts','superSync:oauthClients']),
    sync:await chrome.runtime.sendMessage({channel:'super-sync',type:'getUnlocked',params:[]})}));
  assert.equal(retained.sync.params[0],true);assert.deepEqual(JSON.parse(retained.data['superSync:accounts']).saved,profile);
  assert.equal(retained.data['superSync:oauthClients'].googleClientSecret,'synthetic-secret');
  await change('vpn',true);assert.equal(await worker.evaluate(()=>typeof globalThis.getVpnDiagnostics),'function');
  await settings();assert.equal(await page.locator('[data-module="sync"]').isChecked(),true);
  assert.equal(await page.locator('[data-module="vpn"]').isChecked(),true);
  assert.deepEqual(errors,[]);
  console.log('PASS reactivation restores engines without deleting saved profile/OAuth credentials');
  console.log('BROWSER',context.browser()?.version());
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  await context?.close();
  if(path.dirname(temp)===path.resolve(os.tmpdir())&&path.basename(temp).startsWith('super-modules-native-'))fs.rmSync(temp,{recursive:true,force:true});
});
