'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const source=name=>readFileSync(resolve(__dirname,'..',name),'utf8');
const pause=()=>new Promise(res=>setImmediate(res));
// Reuse the exact Chrome API doubles shipped in this revision.
function fixture(name,symbol) {
 const head=source('tests/'+name+'.test.cjs').split(/^test\(/m)[0];
 return vm.runInThisContext('(function(require,__dirname){'+head+';return '+symbol+';})')(require,__dirname)
}
const setup=fixture('cleanup','worker'), guard=fixture('tab-guard','harness');
const R=require('../rules.js');
const command=w=>vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
test('cleanup: six flags, four independent origin filters and four history periods',()=>{
 const kinds=['history','cookies','cache','localStorage','downloads','formData'];
 let cases=0;
 for(let mask=0;mask<64;mask++) for(let code=0;code<256;code++) for(const historyDays of [0,7,14,28]){
   const opts={historyDays}, expected=new Map();
   for(const [i,type] of kinds.entries()){
     const enabled=!!(mask & (1<<i));
     opts['clear'+type[0].toUpperCase()+type.slice(1)]=enabled;
     const want={since:0};
     if(i<4){
       const f=R.SITE_FILTERS[type], mode=(code>>(i*2))&3;
       opts[f.modeKey]=(mode&1)?'include':'exclude';
       opts[f.includeKey]=opts[f.excludeKey]=(mode&2)?['safe'+i+'.example']:[];
       if(mode===1)continue;
       if(mode&2)want[(mode&1)?'origins':'excludeOrigins']=['http://safe'+i+'.example','https://safe'+i+'.example'];
       if(type==='history' && (historyDays || mode))want.historyDays=historyDays;
     }
     if(enabled)expected.set(type,want);
   }
   const steps=R.cleanupSteps(opts);
   assert.equal(steps.length,expected.size);
   for(const {type,options} of steps){
     assert.deepEqual(options,expected.get(type));
     assert.ok(expected.delete(type));
   }
   cases++;
 }
 assert.equal(cases,65536);
});
test('cleanup: failed storage before report blocks deletion',async()=>{
 const w=setup({},async v=>{if(v.activeCleanupReport)throw Error('quota')});
 await assert.rejects(command(w));
 assert.equal(w.calls.length,0);
 assert.equal(w.state.lastClearTime,undefined);
});
test('cleanup: no matching origins never produces a global operation after disabled types',async()=>{
 const w=setup({clearHistory:false,clearCookies:true,cookieCleanupMode:'include',includedSites:[],clearCache:false,clearLocalStorage:false});
 assert.equal((await command(w)).cleared,false);assert.equal(w.calls.length,0);
});
test('cleanup: failed API followed by successful retry does not persist site or error details',async()=>{
 const w=setup({fail:true,clearCache:true,excludedCacheSites:['private.example']});
 await assert.rejects(command(w));w.state.fail=false;assert.ok((await command(w)).cleared);
 assert.doesNotMatch(JSON.stringify(w.state.cleanupReports),/private\.example|simulated API/);
 assert.equal(w.state.cleanupReports.at(-1).status,'completed');
});
test('cleanup: distinct nondefault origin ports preserved',()=>{
 const options=R.removalOptions(['site.example:8443','site.example:8080'],'include');
 assert.equal(options.origins.length,4);assert.ok(options.origins.includes('https://site.example:8443'));
 assert.equal(options.origins.includes('https://site.example'),false);
});
test('cleanup: concrete origin with explicitly entered HTTP port 443 remains in scope',()=>{
 const opts=R.removalOptions(R.normalizeList(['http://site.example:443']),'exclude');
 assert.ok(opts.excludeOrigins.includes('http://site.example:443'),JSON.stringify(opts));
});
test('preferences: read rejection falls back, write rejection reaches caller, next write succeeds',async()=>{
 let fail=true,applied; const listeners=new Set(); const logs=[];
 const storage={onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)},
  local:{get:async()=>{throw Error('unavailable')},set:async v=>{if(fail) throw Error('quota');applied=v.theme}}};
 const ctx=vm.createContext({chrome:{storage},console:{error:(...args)=>logs.push(args)}});
 vm.runInContext(source('preferences.js'),ctx);
 const seen=[];const {theme}=ctx.SuperPreferences;const dispose=theme.watch(v=>seen.push(v));
 await pause();assert.deepEqual(seen,['dark']);assert.equal(logs.length,1);
 assert.deepEqual(logs[0],['Could not read preference','theme']);
 await assert.rejects(theme.set('light'),/quota/);assert.equal(applied,undefined);
 fail=false;await theme.set('light');assert.equal(applied,'light');
 dispose();assert.equal(listeners.size,0);
});
test('preferences: 200 subscribers torn down during pending reads do not publish',async()=>{
 const listeners=new Set();let release;
 const delayed=new Promise(res=>release=res);
 const storage={onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)},sync:{get:()=>delayed}};
 const ctx=vm.createContext({chrome:{storage},console});vm.runInContext(source('preferences.js'),ctx);
 let count=0;const stops=Array.from({length:200},()=>ctx.SuperPreferences.locale.watch(()=>count++));
 stops.forEach(f=>f());release({'tabliss/config/locale':'en'});await pause();
 assert.equal(listeners.size,0);assert.equal(count,0);
});
test('tabs: 500 concurrent activation events do not create duplicate spare tabs',async()=>{
 const h=guard();let reads=0;const initial=h.chrome.windows.getAll;
 h.chrome.windows.getAll=async(...a)=>{reads++;return initial(...a)};
 for(let i=0;i<500;i++)h.emit('activated',{tabId:1,windowId:1});await h.settle();
 assert.equal(h.creates,1);assert.equal(h.windows[0].tabs.length,2);assert.ok(reads<=4,reads);
});
test('tabs: session storage temporarily unavailable, no destructive action and next event recovers',async()=>{
 const h=guard();const set=h.chrome.storage.session.set;
 h.chrome.storage.session.set=async()=>{throw Error('unavailable')};await h.settle();
 assert.equal(h.windows[0].tabs[0].id,1);assert.equal(h.creates,0);
 h.chrome.storage.session.set=set;h.emit('activated',{tabId:1,windowId:1});await h.settle();assert.equal(h.creates,1);
});
test('tabs: keep user-pinned tab and pending navigation while deduplicating new tabs',async()=>{
 const h=guard({singleNewTab:true});
 h.windows[0].tabs=[1,2,3,4].map(id=>({id,index:id-1,url:'chrome://newtab/',windowId:1,active:id===4,pinned:id===1,...(id===2?{pendingUrl:'https://safe.example'}:{})}));
 await h.settle();assert.deepEqual(h.windows[0].tabs.map(t=>t.id),[1,2,4]);
});
test('tabs: no redundant session writes on 25 sequential activations without changes',async()=>{
 const h=guard();await h.settle();
 h.windows[0].tabs=Array.from({length:100},(_,index)=>({
  id:100+index,index,windowId:1,pinned:false,url:'https://example.invalid/'+index,
 }));
 h.emit('created',h.windows[0].tabs[99]);await h.settle();
 let scans=0;const get=h.chrome.windows.getAll;
 h.chrome.windows.getAll=async()=>{scans++;return get()};
 let writes=0;const set=h.chrome.storage.session.set;
 h.chrome.storage.session.set=async v=>{writes++;return set(v)};
 for(let i=0;i<25;i++){h.emit('activated',{windowId:1,tabId:100+i});await h.settle()}
 h.emit('updated',1,{status:'complete'});await h.settle();
 assert.equal(writes,0);assert.equal(scans,0);
 h.emit('updated',1,{pinned:true});await h.settle();assert.ok(scans>0);
});
function page(){
 const dom=new JSDOM('<body><video autoplay></video><div></div></body>',{url:'https://media.example/',runScripts:'outside-only'});
 const w=dom.window;let plays=0;const native=w.HTMLMediaElement.prototype.play=async function(){plays++};
 w.HTMLMediaElement.prototype.pause=function(){};
 const config=detail=>w.document.dispatchEvent(new w.CustomEvent('super-extensao:autoplay-config',{detail:JSON.stringify(detail)}));
 return {w,config,native,get plays(){return plays},video:w.document.querySelector('video')};
}
test('autoplay: malformed setting does not release, closed shadow root covered, disable restores native method',async t=>{
 const p=page(); t.after(()=>p.w.close());p.w.eval(source('autoplay-main.js'));p.config({block:true});
 const root=p.w.document.querySelector('div').attachShadow({mode:'closed'});root.innerHTML='<audio autoplay></audio>';await pause();
 assert.equal(root.querySelector('audio').autoplay,false);assert.equal(p.video.autoplay,false);p.config({block:'wrong'});
 await assert.rejects(p.video.play(),{name:'NotAllowedError'});assert.equal(p.plays,0);
 p.config({block:false,disabled:true});assert.equal(p.w.HTMLMediaElement.prototype.play,p.native);
 assert.equal(p.video.autoplay,true);
});
test('autoplay: reactivating blocking reaches previously observed open and closed roots',async t=>{
 const p=page();t.after(()=>p.w.close());p.w.eval(source('autoplay-main.js'));
 p.config({block:false});
 const media=['open','closed'].map(mode=>{
  const root=p.w.document.body.appendChild(p.w.document.createElement('div')).attachShadow({mode});
  root.innerHTML='<video autoplay></video>';
  return root.querySelector('video');
 });
 await pause();assert.ok(media.every(el=>el.autoplay));
 p.config({block:true});await pause();assert.ok(media.every(el=>!el.autoplay));
 p.config({block:false,disabled:true});assert.ok(media.every(el=>el.autoplay));
});
test('autoplay: bridge exposes only policy and drops stale result',async t=>{
 const p=page();t.after(()=>p.w.close());let changed;const pending=[],events=[];
 p.w.chrome={runtime:{id:'test',sendMessage:()=>new Promise(r=>pending.push(r)),onMessage:{addListener:f=>changed=f}}};
 p.w.document.addEventListener('super-extensao:autoplay-config',e=>events.push(JSON.parse(e.detail)));
 p.w.eval(source('autoplay-bridge.js'));changed({action:'autoplay:refresh'},{id:'test'});
 pending[1]({block:false,siteSettings:{'media.example':'allow','private.example':'block'}});await pause();
 pending[0]({block:true});await pause();
 assert.deepEqual(events,[{block:false}]);
});
test('autoplay: page started before bridge receives a decision after failed settings read',async t=>{
 const p=page();t.after(()=>p.w.close());
 p.w.chrome={runtime:{id:'test',sendMessage:async()=>{throw Error('read failure')},onMessage:{addListener(){}}}};
 p.w.eval(source('autoplay-main.js'));p.w.eval(source('autoplay-bridge.js'));
 const decision=p.video.play().then(()=> 'allow',()=> 'block');
 assert.equal(await Promise.race([decision,new Promise(r=>setTimeout(()=>r('pending'),100))]),'block');
});
test('cleanup: after browser reopens during history removal stop subsequent cookie removal',async()=>{
 const w=setup({clearCookies:true});
 const remove=w.context.chrome.browsingData.remove;
 w.context.chrome.browsingData.remove=async (...a)=>{await remove(...a);w.state.windows=[{id:1}]};
 await command(w);
 assert.equal(w.calls.some(c=>c.method==='removeCookies'),false);
});
test('cleanup: after pause during history removal stop subsequent cookie removal',async()=>{
 const w=setup({clearCookies:true});
 const remove=w.context.chrome.browsingData.remove;
 w.context.chrome.browsingData.remove=async (...a)=>{await remove(...a);w.state.paused=true};
 await command(w);
 assert.equal(w.calls.some(c=>c.method==='removeCookies'),false);
 assert.equal(w.state.cleanupReports.at(-1).status,'partial');
});
test('cleanup: when exception list changes mid-exit do not apply obsolete cookie plan',async()=>{
 const w=setup({clearCookies:true});
 const remove=w.context.chrome.browsingData.remove;
 w.context.chrome.browsingData.remove=async (...a)=>{await remove(...a);w.state.excludedSites=['keep.example']};
 await command(w);
 const cookies=w.calls.find(c=>c.method==='removeCookies');
 assert.ok(!cookies||cookies.options.excludeOrigins?.includes('https://keep.example'));
});
test('tabs: navigation starts after list snapshot before deduplication',async()=>{
 const h=guard({singleNewTab:true});
 h.windows[0].tabs=[1,2].map(id=>({id,index:id-1,url:'chrome://newtab/',windowId:1,active:id===2,pinned:false}));
 const set=h.chrome.storage.session.set;let once=true;
 h.chrome.storage.session.set=async v=>{
  if(once){once=false;await h.chrome.tabs.update(1,{url:'https://destination.example'})}
  return set(v);
 };
 await h.settle();
 assert.ok(h.windows[0].tabs.some(t=>t.url==='https://destination.example'));
});
