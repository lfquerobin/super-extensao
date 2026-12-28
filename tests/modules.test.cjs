const {test} = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {JSDOM} = require('jsdom');
const modules = require('../modules.js');
const root = path.resolve(__dirname,'..');
const tick = () => new Promise(resolve => setImmediate(resolve));
const plain = value => JSON.parse(JSON.stringify(value));
function worker(initial = {}, options = {}) {
  const state = {...initial}, session = {}, calls = [], events = [], timers = [], wake = {};
  let scripts = [], dynamic = [], rules = [], controlled = options.controlled || false;
  const chrome = {
    runtime:{id:'test',getURL: p => 'chrome-extension://test/'+p,onMessage:{addListener: fn => events.push(fn)},
      onMessageExternal:{addListener:fn=>{wake.external=fn;}},onStartup:{addListener:fn=>{wake.startup=fn;}},reload:()=>calls.push('reload')},
    storage:{onChanged:{addListener:fn=>{wake.storage=fn;}},
      managed:{setAccessLevel:details=>options.access?.('managed',details)},
      sync:{setAccessLevel:async details=>options.access?.('sync',details)},
      local:{setAccessLevel:async details=>options.access?.('local',details),
      get:async defaults => {if(options.readFail || options.failOnce && !options.retried++) throw Error('storage');return {...defaults,...state};},
      set:async values => {if(options.writeFail) throw Error('storage');Object.assign(state,values);calls.push('write');}},
      session:{setAccessLevel:async details=>options.access?.('session',details),
        get:async defaults=>({...defaults,...session}),set:async values=>Object.assign(session,values)}},
    alarms:{onAlarm:{addListener:fn=>{wake.alarm=fn;}},create:async name=>calls.push('restore:'+name),getAll:async()=>[{name:'superVpn:recovery'},{name:'super-sync:checkSync'},{name:'pause-resume'},{name:'unrelated'}],clear:async name=>calls.push('alarm:'+name)},
    bookmarks:{onCreated:{addListener:fn=>{wake.bookmark=fn;}}},
    notifications:{onClicked:{addListener:fn=>{wake.notification=fn;}}},
    webRequest:{onAuthRequired:{addListener:fn=>{wake.auth=fn;}}},
    action:{setBadgeText:async()=>{}},
    proxy:{settings:{get:async()=>({levelOfControl:controlled?'controlled_by_this_extension':'controllable_by_this_extension'}),clear:async()=>{calls.push('proxy-clear');if(!options.releaseFail)controlled=false;}}},
    privacy:{network:{webRTCIPHandlingPolicy:{get:async()=>({levelOfControl:'controllable_by_this_extension'}),clear:async()=>{}}}},
    declarativeNetRequest:{getDynamicRules:async()=>dynamic,getSessionRules:async()=>rules,
      updateDynamicRules:async change=>{dynamic=dynamic.filter(rule=>!change.removeRuleIds.includes(rule.id));},
      updateSessionRules:async change=>{rules=rules.filter(rule=>!change.removeRuleIds.includes(rule.id));}},
    tabs:{query:async()=>[],remove:async()=>{},update:async()=>{}},
    scripting:{getRegisteredContentScripts:async()=>scripts,
      unregisterContentScripts:async ({ids})=>{scripts=scripts.filter(script=>!ids.includes(script.id));},
      registerContentScripts:async list=>{scripts.push(...plain(list));},executeScript:async()=>{}},
  };
  const context = vm.createContext({chrome,console,URL,setTimeout:fn=>{timers.push(fn);return timers.length;},navigator:{userAgent:'Chrome/157.0'}});
  for (const file of ['modules.js','module-host.js','navigation-rules.js']) vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
  const host = context.SuperModuleHost;
  const message = async (data,sender={id:'test',url:'chrome-extension://test/popup.html'}) => {
    return new Promise(resolve => {
      const accepted = events[0](data,sender,response=>resolve(response));
      if (!accepted) resolve(undefined);
    });
  };
  return {host,context,chrome,state,session,calls,timers,wake,message,options,get scripts(){return scripts;},
    setRules: value=>{dynamic=value;},get dynamic(){return dynamic;}};
}

test('module defaults preserve all six features and invalid stored flags fail closed',async()=>{
  assert.deepEqual(modules.normalize({}),Object.fromEntries(modules.ids.map(id=>[id,true])));
  assert.equal(modules.normalize({'superModules:vpn':false}).vpn,false);
  assert.equal(modules.normalize({'superModules:vpn':'true'}).vpn,false);
});

test('legacy document bundle entries respect the module flag when opened directly',async()=>{
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'super-module-wrapper-'));
  try {
    const file=path.join(temp,'bundle.js');fs.writeFileSync(file,'globalThis.started = true;');
    require('../scripts/module-bundle.cjs').wrapModule(file,'vpn');
    const source=fs.readFileSync(file,'utf8');
    for(const enabled of [false,true]) {
      const context=vm.createContext({document:{},chrome:{storage:{local:{get:async()=>({'superModules:vpn':enabled})}}}});
      vm.runInContext(source,context);await tick();assert.equal(context.started===true,enabled);
    }
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
});

test('disabled module factories never initialize; cold worker requests wait for registration',async()=>{
  const w = worker({'superModules:vpn':false});let vpn = 0, sync = 0;
  w.host.register('vpn',()=>vpn++);
  w.host.register('sync',()=>{sync++;w.host.message('sync',(_data,_sender,reply)=>reply({ready:true}));});
  const response = await w.message({channel:'super-sync',type:'getUnlocked',params:[]});
  assert.deepEqual(plain(response),{ready:true});assert.equal(vpn,0);assert.equal(sync,1);
  const off = await w.message({channel:'super-vpn',type:'connectionState'});
  assert.equal(off.result.error.message,'ModuleDisabled');
  assert.ok(w.scripts.every(script=>script.id.startsWith('super-autoplay')));
});

test('sync notification clicks wake an enabled module and wait for its handler', async () => {
  for (const enabled of [true, false]) {
    const w = worker({'superModules:sync': enabled});
    const received = [];
    w.host.register('sync', () => w.host.event('sync', 'notifications.onClicked', id => received.push(id)));
    w.wake.notification('super-sync-failed-test');
    await w.host.ready;
    await tick();
    assert.deepEqual(received, enabled ? ['super-sync-failed-test'] : []);
  }
});

test('all modules can be off without initializing any engine or registering content scripts',async()=>{
  const initial = Object.fromEntries(modules.ids.map(id=>[modules.key(id),false]));const w=worker(initial);let starts=0;
  for(const id of modules.ids)w.host.register(id,()=>starts++);
  await w.host.ready;assert.equal(starts,0);assert.deepEqual(w.scripts,[]);
  assert.ok(w.calls.includes('alarm:superVpn:recovery'));assert.ok(w.calls.includes('alarm:super-sync:checkSync'));
  assert.ok(!w.calls.includes('alarm:unrelated'));
});

test('disabling VPN releases owned controls and rules before persisting and reloading',async()=>{
  const w=worker({'superVpn:account':'preserved','superSync:accounts':'preserved'}, {controlled:true});
  await w.host.ready;w.setRules([{id:880001},{id:881001},{id:7}]);let stopped=false;
  w.host.onStop('vpn',async next=>{assert.equal(next,false);stopped=true;});
  const response=await w.message({action:'modules:set',id:'vpn',value:false});
  assert.equal(response.ok,true);assert.equal(stopped,true);assert.equal(w.state['superModules:vpn'],false);
  assert.ok(w.calls.indexOf('proxy-clear')<w.calls.indexOf('write'));
  assert.deepEqual(w.dynamic,[{id:7}]);assert.ok(w.scripts.every(script=>!script.id.startsWith('super-vpn')));
  assert.equal(w.state['superVpn:account'],'preserved');assert.equal(w.state['superSync:accounts'],'preserved');
  assert.ok(!w.calls.includes('reload'));w.timers[0]();assert.ok(w.calls.includes('reload'));
});

test('failed VPN release never marks the module disabled or reloads the extension',async()=>{
  const w=worker({}, {controlled:true,releaseFail:true});await w.host.ready;
  const response=await w.message({action:'modules:set',id:'vpn',value:false});
  assert.equal(response.ok,false);assert.equal(response.error,'ModuleVpnReleaseFailed');
  assert.equal(w.state['superModules:vpn'],undefined);assert.equal(w.host.isEnabled('vpn'),true);assert.equal(w.timers.length,0);
});

test('sync prepares a VPN disable before writing the preference and leaves sync running',async()=>{
  const w=worker({}, {controlled:true,releaseFail:true});
  await w.host.ready;
  w.host.onStop('vpn',async next=>assert.equal(next,false));
  await assert.rejects(w.host.prepareSyncedVpnDisable(),/ModuleVpnReleaseFailed/);
  assert.equal(w.host.isEnabled('vpn'),true);
  w.options.releaseFail=false;
  const resume=await w.host.prepareSyncedVpnDisable();
  assert.equal(w.host.isEnabled('vpn'),false);
  assert.equal(w.host.isEnabled('sync'),true);
  assert.equal(w.state['superModules:vpn'],undefined);
  assert.equal(w.timers.length,0);
  resume();
  assert.equal(w.host.isEnabled('vpn'),true);
});

test('module changes refuse to interrupt sync and roll back prepared module state',async()=>{
  const w=worker();await w.host.ready;let rolled=false;
  w.host.onStop('cleanup',async()=>()=>{rolled=true;assert.equal(w.host.isEnabled('cleanup'),true);});
  w.host.onStop('sync',async()=>{throw Error('ModuleSyncBusy');});
  const response=await w.message({action:'modules:set',id:'autoplay',value:false});
  assert.equal(response.error,'ModuleSyncBusy');assert.equal(rolled,true);
  assert.equal(w.host.isEnabled('autoplay'),true);assert.equal(w.state['superModules:autoplay'],undefined);
});

test('a disabled module can be enabled without changing its saved settings',async()=>{
  const w=worker({'superModules:sync':false,'superSync:accounts':'original'});await w.host.ready;
  const response=await w.message({action:'modules:set',id:'sync',value:true});
  assert.equal(response.ok,true);assert.equal(w.state['superModules:sync'],true);assert.equal(w.state['superSync:accounts'],'original');
});

test('disabling cleanup retires only its pending session and notices, preserving preferences',async()=>{
  const w=worker({pendingSession:{id:'old'},pendingClear:true,lastExitTime:12,
    pendingClearNotification:{id:'pending'},excludedSites:['example.org'],paused:true});
  const cleared=[];
  w.chrome.notifications.getAll=async()=>({'clear-done-old':true,'super-vpn-privacy':true,'super-sync-failed-2':true});
  w.chrome.notifications.clear=async key=>cleared.push(key);
  const result=await w.message({action:'modules:set',id:'cleanup',value:false});
  assert.equal(result.ok,true);
  assert.equal(w.state.pendingSession,null);assert.equal(w.state.pendingClear,false);
  assert.equal(w.state.lastExitTime,null);assert.equal(w.state.pendingClearNotification,null);
  assert.deepEqual(cleared,['clear-done-old']);
  assert.equal(w.state.paused,true);assert.deepEqual(w.state.excludedSites,['example.org']);
});

test('disabling tabs preserves a spare navigating away and unpins the last tab',async()=>{
  const w=worker(),url=w.chrome.runtime.getURL('spare-tab.html'),actions=[];
  w.session.tabGuardSession={owned:{1:10,2:20,3:30}};
  const tabs=[1,2,3].map(id=>({id,windowId:id*10,pinned:true,url}));
  tabs.push({id:4,windowId:30,url:'https://site.test/'});
  w.chrome.tabs.query=async({windowId})=>windowId ? tabs.filter(tab=>tab.windowId===windowId)
    .map(tab=>tab.id===1?{...tab,pendingUrl:'https://site.test/'}:tab) : tabs;
  w.chrome.tabs.remove=async id=>actions.push(['remove',id]);
  w.chrome.tabs.update=async(id,options)=>actions.push(['update',id,options.pinned,options.url]);
  assert.equal((await w.message({action:'modules:set',id:'tabs',value:false})).ok,true);
  assert.deepEqual(actions,[['update',2,false,'chrome://newtab/'],['remove',3]]);
});

test('disabled tabs recover a restored spare without session ownership or closing any tab',async()=>{
  const w=worker({'superModules:tabs':false}), actions=[];
  const url=w.chrome.runtime.getURL('spare-tab.html');
  const tabs=[{id:1,windowId:5,pinned:true,url},{id:2,windowId:5,pinned:false,url},
    {id:3,windowId:5,url,pendingUrl:'https://example.org/'},{id:4,windowId:5,url:'helium://newtab/'}];
  w.chrome.tabs.query=async()=>tabs;
  w.chrome.tabs.update=async(id,changes)=>actions.push([id,plain(changes)]);
  w.chrome.tabs.remove=async id=>actions.push(['remove',id]);
  await w.host.ready;
  assert.deepEqual(actions,[1,2].map(id=>[id,{pinned:false,url:'chrome://newtab/'}]));
});

test('storage is restricted even without active modules and autoplay returns only the sender frame decision',async()=>{
  const levels = {};
  const off = worker(Object.fromEntries(modules.ids.map(id=>[modules.key(id),false])), {
    access:(area,details)=>{levels[area]=plain(details);},
  });
  await off.host.ready;
  assert.deepEqual(levels,Object.fromEntries(['local','sync','managed','session'].map(area=>[area,{accessLevel:'TRUSTED_CONTEXTS'}])));
  const sender = {id:'test',url:'https://media.site.test/video',tab:{id:1,url:'https://another.test/'}};
  const request = {action:'autoplay:decision',hostname:'another.test'};
  assert.deepEqual(plain(await off.message(request,sender)),{disabled:true,block:false});
  const w = worker({autoplay:{siteSettings:{'site.test':'allow'}},private:'secret'});
  assert.deepEqual(plain(await w.message(request,sender)),{block:false});
  assert.deepEqual(plain(await w.message(request,{...sender,url:'about:blank',origin:'https://media.site.test'})),{block:false});
  assert.deepEqual(plain(await w.message({...request,hostname:'site.test'},{...sender,url:sender.tab.url})),{block:true});
  assert.equal(await w.message(request,{...sender,id:'foreign'}),undefined);
  assert.equal(await w.message(request),undefined);
  assert.deepEqual(w.scripts.find(script=>script.id==='super-autoplay-bridge').js,['autoplay-bridge.js']);
  const sent = [];
  w.chrome.tabs.query = async()=>[sender.tab];
  w.chrome.tabs.sendMessage = async (id,message)=>sent.push([id,plain(message)]);
  w.state.autoplay = {};
  w.wake.storage({autoplay:{newValue:{}}},'local');
  await tick();
  assert.deepEqual(sent,[[1,{action:'autoplay:refresh',disabled:false}]]);
  assert.deepEqual(plain(await w.message(request,sender)),{block:true});
});

test('autoplay disable wins over pending decisions and removes the isolated listener',async()=>{
  const dom=new JSDOM('',{url:'https://site.test/',runScripts:'outside-only'});
  try {
    const w=dom.window, events=[];
    let listener,resolve;
    w.chrome={runtime:{id:'test',sendMessage:()=>new Promise(done=>{resolve=done;}),onMessage:{
      addListener:fn=>{listener=fn;},removeListener:fn=>{assert.equal(fn,listener);listener=null;},
    }}};
    w.document.addEventListener('super-extensao:autoplay-config',event=>events.push(JSON.parse(event.detail)));
    w.eval(fs.readFileSync(path.join(root,'autoplay-bridge.js'),'utf8'));
    listener({action:'autoplay:refresh',disabled:true},{id:'foreign'});
    assert.equal(events.length,0);
    listener({action:'autoplay:refresh',disabled:true},{id:'test'});
    resolve({block:true});await tick();
    w.document.dispatchEvent(new w.Event('super-extensao:autoplay-ready'));
    assert.equal(listener,null);assert.deepEqual(events,[{block:false,disabled:true}]);
  } finally {dom.window.close();}
});

test('sync and VPN commands are limited to their own surfaces and recovery actions',async()=>{
  const w=worker();
  for(const id of ['sync','vpn']) w.host.register(id,()=>w.host.message(id,(_cmd,_sender,reply)=>reply(id)));
  await w.host.ready;
  const request=(page,type='user',extra={})=>w.message({type,channel:type==='getUnlocked'?'super-sync':'super-vpn',params:[]},
    {id:'test',url:w.chrome.runtime.getURL(page),...extra});
  for(const page of ['popup.html?view=sidepanel','options.html#vpn']){
    assert.equal(await request(page),'vpn');
    assert.equal(await request(page,'getUnlocked'),'sync');
  }
  assert.equal(await request('sync/html/options.html','getUnlocked'),'sync');
  assert.equal(await request('vpn/interface.html'),'vpn');
  for(const page of ['newtab/index.html','popup.html.other','spare-tab.html','cleanup-exit.html','vpn-blocked.html']){
    assert.equal(await request(page),undefined);
    assert.equal(await request(page,'getUnlocked'),undefined);
  }
  for(const type of ['protectionStatus','disconnect','retryProtection']){
    assert.equal(await request('vpn-blocked.html#return=https://local.test/',type,{frameId:0}),'vpn');
    assert.equal(await request('vpn-blocked.html',type,{frameId:1}),undefined);
  }
  assert.equal(await request('popup.html','user',{id:'other'}),undefined);
  const url='https://account.proton.me/authorize';
  assert.equal(await request('','fork',{url,origin:'https://account.proton.me'}),'vpn');
  assert.equal(await request('','user',{url}),undefined);
  for(const sender of [{url,origin:'https://other.test'},{url:'https://other.test',tab:{url}},{url:undefined,tab:{url}}]){
    assert.equal(await request('','fork',sender),undefined);
    assert.equal(w.wake.external({type:'fork'},sender,()=>assert.fail()),undefined);
  }
});

test('unexpected module failures omit the underlying private details',async()=>{
  const w=worker();await w.host.ready;
  w.host.onStop('sync',async()=>{throw Error('private profile and token')});
  assert.deepEqual(plain(await w.message({action:'modules:set',id:'sync',value:false})),
    {ok:false,error:'ModuleUnavailable'});
});

test('module settings reject foreign senders and malformed values',async()=>{
  const w=worker();await w.host.ready;
  assert.equal(await w.message({action:'modules:set',id:'vpn',value:false},{id:'test',url:'https://account.proton.me/'}),undefined);
  assert.equal((await w.message({action:'modules:set',id:'vpn',value:'false'})).error,'ModuleInvalidSetting');
  assert.equal((await w.message({action:'modules:set',id:'unknown',value:false})).error,'ModuleInvalidSetting');
  assert.equal(w.calls.filter(call=>call==='write').length,0);
});

test('only the extension settings surfaces can change module state', async () => {
  const w = worker();
  await w.host.ready;
  const change = {action:'modules:set',id:'cleanup',value:false};
  for (const path of ['newtab/index.html','popup.html.other','spare-tab.html','vpn-blocked.html']) {
    assert.equal(await w.message(change,{id:'test',url:w.chrome.runtime.getURL(path)}),undefined);
  }
  assert.equal(w.calls.includes('write'),false);
  for (const path of ['popup.html?view=sidepanel#/','options.html?section=modules']) {
    const current = worker();
    const response = await current.message(change,{id:'test',url:current.chrome.runtime.getURL(path)});
    assert.equal(response.ok,true);
  }
});

test('a transient cold read respects disabled modules and starts each enabled module once',async()=>{
  const w=worker({'superModules:vpn':false},{failOnce:true,retried:0}), starts=[];
  for(const id of ['sync','vpn']) w.host.register(id,()=>starts.push(id));
  await w.host.ready;
  assert.deepEqual(starts,['sync']);
  assert.equal(w.options.retried,2);
});
test('storage read failure starts no module and provides no editable status',async()=>{
  const w=worker({}, {readFail:true});let starts=0;w.host.register('vpn',()=>starts++);
  await assert.rejects(w.host.ready);assert.equal(starts,0);
  assert.equal((await w.message({action:'modules:status'})).ok,false);
});

test('first settings, bookmark and alarm events on a cold worker wait for engine attachment',async()=>{
  const w=worker(),received=[];
  w.wake.storage({theme:{newValue:'light'}},'local');
  w.wake.bookmark('7',{title:'first edit'});w.wake.alarm({name:'super-sync:checkSync'});
  w.host.register('sync',()=>{
    w.host.event('sync','storage.onChanged',(changes,area)=>received.push(area+':'+changes.theme.newValue));
    w.host.event('sync','bookmarks.onCreated',(id)=>received.push('bookmark:'+id));
    w.host.event('sync','alarms.onAlarm',alarm=>received.push(alarm.name));
  });
  await w.host.ready;await tick();
  assert.deepEqual(received,['local:light','bookmark:7','super-sync:checkSync']);
});

test('cold proxy challenges and valid account forks wait for their VPN handlers',async()=>{
  const w=worker();
  const authentication=new Promise(resolve=>w.wake.auth({isProxy:true},resolve));
  const fork=new Promise(resolve=>assert.equal(w.wake.external({type:'fork'},{url:'https://account.proton.me/authorize'},resolve),true));
  w.host.register('vpn',()=>{
    w.host.auth((_details,reply)=>reply({cancel:true}));
    w.host.external(async message=>({type:'handled',original:message.type}));
  });
  assert.deepEqual(plain(await authentication),{cancel:true});
  assert.deepEqual(plain(await fork),{type:'handled',original:'fork'});
  assert.equal(w.wake.external({type:'fork'},{url:'https://account.proton.me.evil.test/'},()=>assert.fail()),undefined);
});

test('disabled VPN does not intercept website/proxy credentials or consume login forks',async()=>{
  const w=worker({'superModules:vpn':false});
  const reply=await new Promise(resolve=>w.wake.auth({isProxy:false},resolve));
  assert.deepEqual(plain(reply),{});
  const fork=await new Promise(resolve=>w.wake.external({type:'fork'},{url:'https://account.proton.me/'},resolve));
  assert.equal(fork.payload.message,'ModuleDisabled');
});

test('failed persistence restores existing alarms and content registration without claiming success',async()=>{
  const w=worker({}, {writeFail:true});await w.host.ready;
  const response=await w.message({action:'modules:set',id:'sync',value:false});
  assert.equal(response.ok,false);assert.equal(w.state['superModules:sync'],undefined);
  assert.equal(w.host.isEnabled('sync'),true);assert.ok(w.calls.includes('restore:super-sync:checkSync'));
  assert.equal(w.scripts.length,4);assert.equal(w.timers.length,0);
});

test('disabled new tab loads neither the dashboard nor provider integrations',async()=>{
  const dom=new JSDOM('<div id="root"></div><button id="super-settings">Settings</button>',{url:'https://extension.test/newtab/index.html',runScripts:'outside-only'});
  try {
    const w=dom.window;let theme=0;
    w.chrome={runtime:{openOptionsPage(){}},storage:{onChanged:{addListener(){}}}};
    w.SuperModules={read:async()=>({newtab:false}),key:modules.key};w.SuperPreferences={bindTheme(){theme++;}};
    w.eval(fs.readFileSync(path.join(root,'newtab/loader.js'),'utf8'));await tick();
    assert.equal(w.document.querySelectorAll('script').length,0);assert.equal(theme,1);
    assert.equal(w.document.querySelector('link[href="main.css"]'),null);
  } finally {dom.window.close();}
});

test('disabled popup tools skip active tab and feature reads, retry repeats the failed choice',async()=>{
  const dom=new JSDOM(fs.readFileSync(path.join(root,'popup.html'),'utf8'),{
    url:'https://extension.test/popup.html',runScripts:'outside-only'
  });
  try {
    const w=dom.window,requests=[],reads=[];
    w.SuperI18n={ready:Promise.resolve(),watch(){},t:key=>key,text:key=>key};
    w.SuperPreferences={bindTheme:()=>()=>{}};
    w.SuperAsyncState={renderAsyncState(){}};
    w.chrome={
      tabs:{query:async()=>{reads.push('activeTab');return [];}},
      storage:{local:{get:async defaults=>{
        reads.push(...Object.keys(defaults));
        return Object.fromEntries(Object.keys(defaults).map(key=>[key,false]));
      }}},
      runtime:{sendMessage:async request=>{
        requests.push(plain(request));
        return requests.length===1 ? {ok:false,error:'ModuleSyncBusy'} : {ok:true,modules:{tabs:true}};
      }}
    };
    for (const file of ['ui/async-state.js','ui/autosave.js','modules.js','src/popup/modules-popup.js','rules.js','navigation-rules.js','popup.js','src/popup/tools-popup.js'])
      vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),dom.getInternalVMContext(),{filename:file});
    await tick();
    assert.equal(w.document.body.dataset.activeTab,'modules');
    assert.deepEqual(reads.filter(key=>!key.startsWith('superModules:')),['popupView']);
    const input=w.document.querySelector('[data-module="tabs"]'),retry=w.document.getElementById('modulesRetry');
    input.click();await tick();
    assert.equal(input.checked,false);assert.equal(retry.hidden,false);
    retry.click();await tick();
    assert.deepEqual(requests,[{action:'modules:set',id:'tabs',value:true},requests[0]]);
    assert.equal(input.checked,true);assert.equal(retry.hidden,true);
  } finally {dom.window.close();}
});

test('module descriptions explain the effect of switching off without claiming a current state', () => {
  const pt = require('../_locales/pt_BR/messages.json');
  const en = require('../_locales/en/messages.json');
  for (const page of ['popup.html', 'options.html']) {
    const dom = new JSDOM(fs.readFileSync(path.join(root, page), 'utf8'));
    try {
      for (const id of modules.ids) {
        const control = dom.window.document.querySelector(`input[data-module="${id}"]`);
        const help = control.closest('label').querySelector('small[data-i18n]');
        const key = help.dataset.i18n;
        assert.equal(help.textContent, pt[key].message);
        assert.doesNotMatch(help.textContent, /^Desligado\s*:/i);
        assert.doesNotMatch(en[key].message, /^Off\s*:/i);
      }
    } finally { dom.window.close(); }
  }
});
