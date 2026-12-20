const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {JSDOM}=require('jsdom');const load=require('./helpers/load-ts.cjs');
const root=path.resolve(__dirname,'..');const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const blocked={status:'blocked',retryAvailable:true,signedIn:true,reason:'VpnTrafficBlocked'};
function fixture(hash = ''){
 const dom=new JSDOM(fs.readFileSync(path.join(root,'vpn-blocked.html'),'utf8'),{url:'https://extension.test/vpn-blocked.html'+hash}),w=dom.window;
 const exports={};const file=path.join(root,'vpn/source/blocked.js');
 const messages={VpnTrafficBlocked:{'pt-BR':'Rede pausada',en:'Network paused'},connectFastest:{'pt-BR':'Conectar ao mais rápido',en:'Connect to fastest'},VpnNoRecoveryServer:{'pt-BR':'Nenhum outro servidor compatível está disponível.',en:'No other compatible server is available.'}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,URL,chrome:{runtime:{getURL:p=>'chrome-extension://test/'+p}},require:id=>id.endsWith('render.cjs')?require('../ui/render.cjs'):id.includes('confirmation')?require('../ui/confirmation.js'):({messages})});
 let reply=async()=>blocked,locale,theme,disposed=0,poll;const calls=[],navigations=[];
 const request=async (type, mode)=>{calls.push(type);return reply(type, mode);};
 const app=exports.mountProtection(w.document.querySelector('main'),request,{locale:{watch(fn){locale=fn;fn('pt-BR');return ()=>disposed++;}},bindTheme(node){theme=node;return ()=>disposed++;}},{setInterval(fn){poll=fn;return 1;},clearInterval(){disposed++;}},url=>navigations.push(url));
 const $=id=>id==='confirm'?w.document.querySelector('[data-confirm=accept]'):id==='cancel'?w.document.querySelector('[data-confirm=cancel]'):w.document.getElementById(id);
 return {w,app,$,calls,navigations,setReply:fn=>{reply=fn;},locale:value=>locale(value),poll:()=>poll(),dispose:()=>{app.dispose();w.close();},get disposed(){return disposed;},get theme(){return theme;}};
}
test('local blocking page reads live state without reconnecting or releasing on load',async()=>{
 const f=fixture();try{await tick();assert.deepEqual(f.calls,['protectionStatus']);assert.equal(f.$('protection').dataset.status,'blocked');assert.equal(f.$('retry').hidden,false);assert.match(f.$('help').textContent,/Sites que usam VPN permanecem bloqueados/);assert.match(f.$('help').textContent,/escolher se sites fora da VPN/);assert.equal(f.w.document.querySelector('dialog'),null);}finally{f.dispose();}
});

test("unchanged background checks keep controls focused and leave the live region untouched", async () => {
 const f = fixture();
 try {
  await tick();
  const mutations = [], observer = new f.w.MutationObserver(list => mutations.push(...list));
  const retry = f.$("retry");
  retry.focus();
  observer.observe(f.$("protection"), { attributes: true, childList: true, subtree: true, characterData: true });
  const gate = deferred();
  f.setReply(() => gate.promise);
  f.poll(); f.poll();
  await tick();
  assert.equal(f.calls.length, 2);
  assert.equal(retry.disabled, false);
  assert.equal(f.w.document.activeElement, retry);
  gate.resolve({...blocked});
  await tick();
  assert.equal(f.w.document.activeElement, retry);
  assert.equal(mutations.length, 0);
  f.setReply(async () => ({...blocked, status:"connected", retryAvailable:false}));
  f.poll();await tick();
  assert.equal(f.$("protection").dataset.status, "connected");
  assert.equal(f.$("reason").hidden, true);
  assert.equal(f.$("error").hidden, true);
  assert.equal(f.$("releaseActions").hidden, true);
  assert.equal(f.w.document.activeElement, f.$("refresh"));
  observer.disconnect();
 } finally { f.dispose(); }
});

test("an explicit refresh takes precedence over an earlier automatic check", async () => {
 const f = fixture();
 try {
  await tick();
  const gate = deferred();
  f.setReply(() => gate.promise);
  f.poll();
  f.setReply(async () => ({...blocked,status:"connected",retryAvailable:false}));
  f.$("refresh").click();
  await tick();
  assert.equal(f.$("protection").dataset.status, "connected");
  gate.resolve(blocked);await tick();
  assert.equal(f.$("protection").dataset.status, "connected");
 } finally { f.dispose(); }
});

test('return address stays local and is offered only after a confirmed VPN, without automatic navigation',async()=>{
 const f=fixture('#return=https://page.test/path?q=a%26b&token=private#section');
 try{
  await tick();assert.equal(f.$('return').hidden,true);assert.equal(f.navigations.length,0);
  assert.equal(f.$('destination').textContent,'Página de destino: page.test');
  assert.ok(!f.w.document.body.textContent.includes('private'));
  f.setReply(async()=>({...blocked,status:'connected',retryAvailable:false}));
  await f.app.refresh();assert.equal(f.$('return').hidden,false);assert.equal(f.$('return').textContent,'Voltar à página');
  assert.equal(f.navigations.length,0);f.locale('en');assert.equal(f.$('return').textContent,'Return to page');
  const before=f.calls.length;f.$('return').click();await tick();
  assert.deepEqual(f.calls.slice(before),['protectionStatus']);
  assert.deepEqual(f.navigations,['https://page.test/path?q=a%26b&token=private#section']);
  assert.equal(f.calls.includes('disconnect'),false);
 }finally{f.dispose();}
});

test('a new fault or unknown state at click time prevents returning even after a connected screen',async()=>{
 for(const status of ['blocked','unconfirmed','released']){
  const f=fixture('#return=https://page.test/');
  try{
   await tick();f.setReply(async()=>({...blocked,status:'connected'}));await f.app.refresh();
   f.setReply(async()=>({...blocked,status}));f.$('return').click();await tick();
   assert.equal(f.navigations.length,0);assert.equal(f.$('return').hidden,true);
  }finally{f.dispose();}
 }
});

test('return never navigates on worker failure or resends the click while verification is pending',async()=>{
 const f=fixture('#return=https://page.test/');
 try{
  await tick();f.setReply(async()=>({...blocked,status:'connected'}));await f.app.refresh();
  const gate=deferred();f.setReply(()=>gate.promise);const before=f.calls.length;
  f.$('return').click();f.$('return').click();await tick();assert.equal(f.$('return').disabled,true);
  assert.deepEqual(f.calls.slice(before),['protectionStatus']);
  gate.reject(Error('VpnWorkerTimedOut'));await tick();assert.equal(f.navigations.length,0);
  assert.equal(f.$('protection').dataset.status,'unconfirmed');
 }finally{f.dispose();}
});

test('a pending return check cannot navigate after the blocking page has been disposed',async()=>{
 const f=fixture('#return=https://page.test/');
 try{
  await tick();f.setReply(async()=>({...blocked,status:'connected'}));await f.app.refresh();
  const gate=deferred();f.setReply(()=>gate.promise);f.$('return').click();await tick();
  f.app.dispose();gate.resolve({...blocked,status:'connected'});await tick();assert.equal(f.navigations.length,0);
 }finally{f.dispose();}
});

test('manual blocking pages and unsafe destinations have no return action even with the VPN connected',async()=>{
 for(const hash of ['', '#return=javascript:alert(1)', '#return=data:text/html,test', '#return=chrome://settings', '#return=https://user:password@page.test/', '#return=//page.test/', '#return=https:page.test']){
  const f=fixture(hash);
  try{
   await tick();f.setReply(async()=>({...blocked,status:'connected'}));await f.app.refresh();
   assert.equal(f.$('return').hidden,true);f.$('return').click();await tick();assert.equal(f.navigations.length,0);
  }finally{f.dispose();}
 }
});
test('reconnect keeps blocking when recovery is still waiting and only a confirmed snapshot reports success',async()=>{
 const f=fixture();try{await tick();f.$('retry').click();await tick();assert.ok(f.calls.includes('retryProtection'));assert.equal(f.$('protection').dataset.status,'blocked');assert.match(f.$('notice').textContent,/bloqueio permanece/);
 f.setReply(async()=>({...blocked,status:'connected',retryAvailable:false}));f.poll();await tick();assert.equal(f.$('protection').dataset.status,'connected');assert.equal(f.$('release').hidden,true);assert.equal(f.calls.includes('disconnect'),false);}finally{f.dispose();}
});
test('the blocked page can explicitly pick the fastest alternative while keeping the guard active', async () => {
 const f = fixture();
 try {
  await tick();
  const fastest = f.$('connectFastest');
  assert.equal(fastest.hidden, false);
  assert.equal(fastest.textContent, 'Conectar ao mais rápido');
  const modes = [];
  f.setReply(async (type, mode) => {
   if (type === 'retryProtection') modes.push(mode);
   return blocked;
  });
  fastest.click();
  await tick();
  assert.deepEqual(modes, ['fastest']);
  assert.equal(f.$('protection').dataset.status, 'blocked');
  assert.ok(!f.calls.includes('disconnect'));
  f.setReply(async (type) => {
   if (type === 'retryProtection') throw Error('VpnNoRecoveryServer');
   return blocked;
  });
  fastest.click();
  await tick();
  assert.match(f.$('notice').textContent, /Nenhum outro servidor compatível/);
  f.setReply(async () => ({...blocked, signedIn: false}));
  await f.app.refresh();
  assert.equal(fastest.hidden, true);
 } finally {
  f.dispose();
 }
});
test('releasing requires a separate confirmation and waits for guard readback',async()=>{
 const f=fixture();try{await tick();f.$('release').click();assert.ok(f.w.document.querySelector('dialog[open]'));assert.equal(f.calls.includes('disconnect'),false);f.$('cancel').click();await tick();assert.equal(f.calls.includes('disconnect'),false);
 const gate=deferred();f.setReply(type=>type==='disconnect'?gate.promise:Promise.resolve({...blocked,status:'released',retryAvailable:false}));f.$('release').click();f.$('confirm').click();await tick();assert.equal(f.calls.filter(x=>x==='disconnect').length,1);assert.notEqual(f.$('protection').dataset.status,'released');assert.equal(f.w.document.querySelector('dialog'),null);assert.equal(f.$('retry').disabled,true);gate.resolve();await tick();assert.equal(f.$('protection').dataset.status,'released');}finally{f.dispose();}
});
test('worker failure never announces a release, never auto-retries a mutation and remains queryable',async()=>{
 const f=fixture();try{await tick();f.setReply(async()=>{throw Error('VpnOperationPending');});f.$('retry').click();await tick();assert.equal(f.$('protection').dataset.status,'unconfirmed');assert.equal(f.calls.filter(x=>x==='retryProtection').length,1);f.poll();await tick();assert.equal(f.calls.filter(x=>x==='retryProtection').length,1);assert.equal(f.$('refresh').disabled,false);}finally{f.dispose();}
});
test('shared release confirmation cancels when VPN recovers or the page is disposed',async()=>{
 const f=fixture();try{
  await tick();f.$('release').click();assert.equal(f.w.document.activeElement.dataset.confirm,'cancel');
  f.setReply(async()=>({...blocked,status:'connected',retryAvailable:false}));await f.app.refresh();await tick();
  assert.equal(f.w.document.querySelector('dialog'),null);assert.equal(f.calls.includes('disconnect'),false);
  f.setReply(async()=>blocked);await f.app.refresh();f.$('release').click();f.app.dispose();await tick();
  assert.equal(f.w.document.querySelector('dialog'),null);assert.equal(f.calls.includes('disconnect'),false);
 }finally{f.dispose();}
});
test('a delayed state read cannot overwrite a newer explicit release',async()=>{
 const f=fixture();try{await tick();const old=deferred();f.$('release').click();f.setReply(()=>old.promise);const query=f.app.refresh();
 // The previously opened confirmation is preserved during polling.
 f.setReply(async type=>type==='disconnect'?undefined:{...blocked,status:'released',retryAvailable:false});f.$('confirm').click();await tick();assert.equal(f.$('protection').dataset.status,'released');old.resolve(blocked);await query;assert.equal(f.$('protection').dataset.status,'released');}finally{f.dispose();}
});
test('unknown reasons render no service data; locale and theme are shared and polling is disposed',async()=>{
 const f=fixture();try{await tick();f.setReply(async()=>({...blocked,reason:'<img src=x onerror=alert(1)> private-token',retryAvailable:false}));await f.app.refresh();assert.equal(f.$('reason').textContent,'');assert.equal(f.$('retry').hidden,true);f.locale('en');assert.match(f.$('title').textContent,/Browsing paused/);assert.deepEqual(Array.from(f.w.document.querySelectorAll('img'), image=>image.getAttribute('src')),['icons/super-icon.svg']);assert.equal(f.w.document.querySelector('img[onerror]'),null);assert.ok(!f.w.document.body.textContent.includes('private-token'));assert.equal(f.theme,f.w.document.documentElement);f.app.dispose();assert.equal(f.disposed,3);const count=f.calls.length;f.poll();await tick();assert.equal(f.calls.length,count);}finally{f.dispose();}
});
function stateFixture(){
 let generation=0,current={name:'on',data:{error:{message:'secret service error',AccessToken:'private'}}},guard={armed:true,blocked:true},view={signedIn:true,state:{state:'connecting'}},retries=0;
 const {getProtectionStatus,retryProtection}=load(path.join(root,'vpn/runtime/vpn/protectionPage.ts'),{}, {'../state':{connectionLifecycle:{capture:()=>generation,isCurrent:n=>n===generation},getCurrentState:()=>current,getConnectionSnapshot:async()=>view,requestConnectionRecovery:async()=>{retries++;}},'./networkGuard':{networkGuard:{status:async()=>guard}}});
 return {status:getProtectionStatus,retry:retryProtection,set:values=>{if(values.current)current=values.current;if(values.guard)guard=values.guard;if(values.view)view=values.view;if(values.bump)generation++;},get retries(){return retries;}};
}
test('protection status exports a closed reason and no credentials and uses actual guard state',async()=>{
 const f=stateFixture();assert.equal((await f.status()).status,'blocked');assert.equal((await f.status()).reason,'VpnTrafficBlocked');assert.ok(!JSON.stringify(await f.status()).includes('private'));f.set({guard:{armed:true,blocked:false}});assert.equal((await f.status()).status,'unconfirmed');f.set({view:{signedIn:true,state:{state:'connected'}}});assert.equal((await f.status()).status,'connected');
});
test('recovery never restores an intent after explicit disconnect or logout',async()=>{
 const f=stateFixture();await f.retry();assert.equal(f.retries,1);f.set({current:{name:'off',data:{}},guard:{armed:false,blocked:false},view:{signedIn:true,state:{state:'disconnected'}}});assert.equal((await f.status()).status,'released');await assert.rejects(f.retry(),/RecoveryUnavailable/);assert.equal(f.retries,1);
});
test('the public redirect target exposes no automatic commands or original URL replay',()=>{
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json')));assert.deepEqual(manifest.web_accessible_resources[0].resources,['vpn-blocked.html']);const entry=fs.readFileSync(path.join(root,'vpn/source/blocked-index.js'),'utf8');let mounted=0;const self={};const exports={};vm.runInNewContext(ts.transpileModule(entry,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,window:{top:{},self},require:id=>id==='./blocked'?{mountProtection:()=>{mounted++;}}:{sendMessageTo:()=>{throw Error('unexpected command');}}});assert.equal(mounted,0);const html=fs.readFileSync(path.join(root,'vpn-blocked.html'),'utf8');assert.ok(!/https?:\/\//.test(html));assert.ok(!html.includes('onclick='));
});
test('a state change during guard inspection invalidates the page snapshot',async()=>{
 let generation=0;const gate=deferred();const {getProtectionStatus}=load(path.join(root,'vpn/runtime/vpn/protectionPage.ts'),{},{'../state':{connectionLifecycle:{capture:()=>generation,isCurrent:n=>generation===n},getConnectionSnapshot:()=>gate.promise,getCurrentState:()=>({name:'on',data:{}})},'./networkGuard':{networkGuard:{status:async()=>({armed:true,blocked:false})}}});
 const query=getProtectionStatus();generation++;gate.resolve({signedIn:true,state:{state:'connected'}});await assert.rejects(query,/VpnOperationCancelled/);
});
test('guard read failures propagate rather than pretending networking is released',async()=>{
 const {getProtectionStatus}=load(path.join(root,'vpn/runtime/vpn/protectionPage.ts'),{},{'../state':{connectionLifecycle:{capture:()=>0,isCurrent:()=>true},getConnectionSnapshot:async()=>({signedIn:false,state:{state:'logged-out'}}),getCurrentState:()=>({name:'initial',data:{}})},'./networkGuard':{networkGuard:{status:async()=>{throw Error('VpnTrafficGuardFailed');}}}});await assert.rejects(getProtectionStatus(),/VpnTrafficGuardFailed/);
});
test('the emitted standalone page bundle boots with only local resources and reads the worker',async()=>{
 const dom=new JSDOM(fs.readFileSync(path.join(root,'vpn-blocked.html'),'utf8'),{url:'https://extension.test/vpn-blocked.html',runScripts:'outside-only'}),w=dom.window,calls=[];
 w.chrome={runtime:{getURL:p=>'chrome-extension://test/'+p,sendMessage:async message=>{calls.push(message);return {received:true,result:blocked};}}};
 w.SuperPreferences={bindTheme:()=>()=>{},locale:{watch(fn){fn('en');return ()=>{};}}};
 try{w.eval(fs.readFileSync(path.join(root,'vpn/blocked.js'),'utf8'));await tick();assert.equal(w.document.querySelector('main').dataset.status,'blocked');assert.match(w.document.querySelector('h1').textContent,/Browsing paused/);assert.deepEqual(calls.map(x=>x.type),['protectionStatus']);w.dispatchEvent(new w.Event('pagehide'));}finally{w.close();}
});
