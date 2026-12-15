'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const vm=require('node:vm');
const {fixture}=require('./popup-fixture.cjs');
const {createAutoSave}=require('../ui/autosave.js');
const modules=require('../modules.js');
const head=readFileSync(resolve(__dirname,'modules.test.cjs'),'utf8').split(/^test\(/m)[0];
const worker=vm.runInThisContext('(function(require,__dirname){'+head+';return worker;})')(require,__dirname);
const tick=()=>new Promise(res=>setImmediate(res));
async function open(t,settings={},options={}){const p=await fixture(settings,options);t.after(()=>p.close());return p}
const update=(p,id,value)=>{const el=p.d.getElementById(id);el.value=value;el.dispatchEvent(new p.w.Event('change'))};
const setModule=(w,id,value)=>w.message({action:'modules:set',id,value});
test('module interactions: initial 64 combinations register only enabled scripts and factories',async()=>{
 for(let mask=0;mask<64;mask++){
   const state=Object.fromEntries(modules.ids.map((id,i)=>[modules.key(id),Boolean(mask&(1<<i))]));
   const w=worker(state),started=[];
   for(const id of modules.ids)w.host.register(id,()=>started.push(id));
   await w.host.ready;
   assert.deepEqual(started,modules.ids.filter(id=>state[modules.key(id)]));
   assert.equal(w.scripts.length,2*Number(state['superModules:vpn'])+2*Number(state['superModules:autoplay']));
   assert.equal(w.calls.includes('write'),false);
 }
});
test('module interactions: invalid settings rejected without a reload or a write',async()=>{
 const w=worker();await w.host.ready;
 for(const id of [...modules.ids,'unknown'])for(const v of ['false',null,1,{}]){
  const r=await setModule(w,id,v);assert.equal(r.ok,false);assert.equal(r.error,'ModuleInvalidSetting')
 }
 assert.equal(w.calls.includes('write'),false);assert.equal(w.timers.length,0)
});
test('module interactions: simultaneous toggle requests do not create multiple reloads',async()=>{
 const w=worker();await w.host.ready;
 const responses=await Promise.all(modules.ids.map(id=>setModule(w,id,false)));
 assert.equal(responses.filter(r=>r.ok).length,1);
 assert.equal(w.timers.length,1);assert.equal(w.calls.filter(c=>c==='write').length,1);
 assert.ok(responses.slice(1).every(r=>r.error==='ModuleChanging'));
});
test('module interactions: failure while restoring stopped workers must not lock future changes',async()=>{
 const w=worker({}, {writeFail:true});await w.host.ready;
 let attempts=0;w.host.onStop('cleanup',async()=>async()=>{if(++attempts===1)throw Error('rollback-failed')});
 assert.equal((await setModule(w,'sync',false)).ok,false);w.options.writeFail=false;
 const r=await setModule(w,'sync',false);assert.equal(r.ok,true,r.error);
});
test('module interactions: failed write restores handlers and a retry can succeed',async()=>{
 const w=worker({}, {writeFail:true});await w.host.ready;
 const initial=w.scripts.map(s=>s.id).sort();
 assert.equal((await setModule(w,'autoplay',false)).ok,false);
 assert.deepEqual(w.scripts.map(s=>s.id).sort(),initial);
 w.options.writeFail=false;
 assert.equal((await setModule(w,'autoplay',false)).ok,true);
 assert.equal(w.state['superModules:autoplay'],false);assert.equal(w.scripts.length,2);
});
test('module interactions: controller restores VPN protection or explicitly warns after failed persistence',async()=>{
 const w=worker({}, {controlled:true,writeFail:true});await w.host.ready;
 const r=await setModule(w,'vpn',false);assert.equal(r.ok,false);
 const current=await w.chrome.proxy.settings.get({});
 assert.ok(current.levelOfControl==='controlled_by_this_extension'||/Vpn|Proxy/i.test(r.error),JSON.stringify([r,current]));
});
test('autosave: rapid burst of 1000 edits coalesces to one snapshot',async()=>{
 const writes=[];const q=createAutoSave({write:async v=>writes.push(v)});
 for(let i=0;i<1000;i++)q.set({i});
 await q.flush();assert.deepEqual(writes,[{i:999}]);assert.equal(q.error,null)
});
test('autosave: late retry cannot overwrite a newer in-flight edit with obsolete data',async()=>{
 let unblock;const stalled=new Promise(resolve=>unblock=resolve);const writes=[];
 const q=createAutoSave({write:async v=>{writes.push(v);if(writes.length===1)throw Error('fail');if(v===2)await stalled}});
 await q.set(1);q.set(2);await tick();q.retry();unblock();await q.flush();assert.equal(writes.at(-1),2,JSON.stringify(writes));
});
test('popup: after rapid tab changes the persisted view must match the last click',async t=>{
 let unblock;const stalled=new Promise(resolve=>unblock=resolve);let n=0;
 const p=await open(t,{}, {set:async values=>{if(values.popupView&&++n===1)await stalled}});
 p.d.querySelector('#tab-autoplay').click();await tick();
 p.d.querySelector('#tab-tabs').click();await tick();unblock();await tick();await tick();
 assert.equal(p.local.popupView.tab,p.d.body.dataset.activeTab);
});
test('popup: failed preference save blocks destructive request and focuses retry',async t=>{
 const p=await open(t,{clearCache:false},{set:v=>{if('clearCache' in v)throw Error('simulated')}});
 p.d.querySelector('#clearCache').click();await tick();
 p.d.querySelector('#clearNow').click();await tick();
 assert.equal(p.d.activeElement,p.d.querySelector('#cleanupSave button'));
 assert.equal(p.requests.length,0);assert.equal(p.d.querySelector('dialog'),null);
});
test('popup: translator updates language, accessible names and references across both locales',async t=>{
 const p=await open(t);
 for(const language of ['en','pt-BR','en']){
   update(p,'language',language);await tick();
   assert.equal(p.d.documentElement.lang,language);
   assert.equal(p.d.getElementById('popupResize').getAttribute('aria-label'),language==='en'?'Adjust popup height':'Ajustar altura do popup');
   for(const e of p.d.querySelectorAll('[id]'))assert.equal(p.d.getElementById(e.id),e);
   for(const attr of ['aria-labelledby','aria-describedby','aria-controls','for'])for(const el of p.d.querySelectorAll('['+attr+']'))for(const id of el.getAttribute(attr).split(/\s+/))assert.ok(p.d.getElementById(id),id);
   for(const el of p.d.querySelectorAll('input,button,select'))if(!el.hidden)assert.ok(el.labels?.length||el.getAttribute('aria-label')||el.getAttribute('aria-labelledby')||el.title||(el.tagName==='BUTTON'&&el.textContent.trim()),el.outerHTML);
 }
 assert.deepEqual(p.errors,[]);
});
test('popup: all ten section selections expose one panel with the matching state',async t=>{
 const p=await open(t);
 for(const tab of ['cleanup','exceptions','cache','local-storage','bookmarks','autoplay','tabs','sync','vpn','modules']){
   p.d.getElementById('tab-'+tab).click();await tick();
   assert.deepEqual([...p.d.querySelectorAll('section[id^=panel-]:not([hidden])')].map(e=>e.id),['panel-'+tab]);
   assert.equal(p.d.getElementById('tab-'+tab).getAttribute('aria-pressed'),'true');
   assert.equal(p.d.getElementById('cleanupActions').hidden,tab!=='cleanup');
 }
 assert.deepEqual(p.errors,[]);
});
test('popup: Escape closes pause menu and restores focus to the opener',async t=>{
 const p=await open(t);const button=p.d.getElementById('pauseToggle');button.click();
 const option=p.d.querySelector('#pauseMenu button');option.focus();
 option.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
 assert.equal(p.d.activeElement,button);assert.equal(button.getAttribute('aria-expanded'),'false');
 assert.ok(p.d.getElementById('pauseMenu').hidden);assert.equal(p.requests.length,0)
});
test('popup: duplicate activation of clear opens one confirmation, dismiss returns focus without sending a request',async t=>{
 const p=await open(t,{clearHistory:true});const button=p.d.getElementById('clearNow');
 button.focus();button.click();button.click();await tick();
 assert.equal(p.d.querySelectorAll('[role=alertdialog]').length,1);
 const cancel=p.d.querySelector('[data-confirm=cancel]');assert.equal(p.d.activeElement,cancel);
 cancel.click();await tick();assert.equal(p.d.activeElement,button);assert.equal(p.requests.length,0);
});
