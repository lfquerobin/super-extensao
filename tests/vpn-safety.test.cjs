const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
function load(relative,mocks={},globals={}){const file=path.resolve(__dirname,'..',relative),exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,URL,Promise,Date,AbortController,Response,setTimeout,clearTimeout,...globals,require:id=>mocks[id]||(id.endsWith('.cjs') ? require(path.resolve(path.dirname(file),id)) : undefined)||load(path.relative(path.resolve(__dirname,'..'),path.resolve(path.dirname(file),id+'.ts')),mocks,globals)},{filename:file});return exports;}
const {NetworkGuard}=load('vpn/engine/network-guard.ts');const {verifyTunnel}=load('vpn/engine/tunnel-probe.ts');
test('only current, same-endpoint probe denials generate a specific diagnostic',async()=>{
 for(const [status,reason] of [[403,/VpnProbeForbidden/],[451,/VpnProbeForbidden/],[407,/VpnProbeAuthRequired/]]) {
  await assert.rejects(verifyTunnel(async()=>new Response(null,{status}),()=>true),reason);
  let current=true;
  assert.equal(await verifyTunnel(async()=>{current=false;return new Response(null,{status});},()=>current),false);
 }
 const alternate='https://protonvpn.com/';
 assert.equal(await verifyTunnel(async url=>{
  assert.equal(url,alternate);
  return {url:alternate,status:200,ok:true};
 },()=>true,100,alternate),true);
 assert.equal(await verifyTunnel(async()=>({url:alternate,status:403}),()=>true),false);
});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(shared={armed:false,allowed:false}){const events=[];const ports={installBlock:async()=>{events.push('block');shared.armed=true;},removeBlock:async()=>{events.push('remove');shared.armed=false;},allow:async()=>{events.push('allow');shared.allowed=true;},revoke:async()=>{events.push('revoke');shared.allowed=false;},status:async()=>({armed:shared.armed,blocked:shared.armed&&!shared.allowed})};return {guard:new NetworkGuard(ports),ports,events,shared};}
test('guard installs persistent block before opening only a verified session allowance',async()=>{const f=fixture();await f.guard.block();assert.equal((await f.guard.status()).blocked,true);assert.equal(await f.guard.open(async()=>true),true);assert.deepEqual(f.events,['block','revoke','allow']);assert.equal(f.shared.armed,true);await f.guard.block();assert.equal(f.shared.allowed,false);});
test('browser restart removes session allowance and worker bootstrap reblocks before recovery',async()=>{const shared={armed:true,allowed:false},f=fixture(shared);await f.guard.bootstrap();assert.equal((await f.guard.status()).blocked,true);assert.deepEqual(f.events,['block','revoke']);});
test('failed block writes still revoke old allowances and failures never release traffic',async()=>{const f=fixture({armed:true,allowed:true});f.ports.installBlock=async()=>{throw Error('storage');};await assert.rejects(f.guard.block(),/storage/);assert.equal(f.shared.allowed,false);assert.equal(f.shared.armed,true);});
test('false block readback and false allow readback are rejected',async()=>{const f=fixture();f.ports.installBlock=async()=>{};await assert.rejects(f.guard.block(),/GuardFailed/);const g=fixture();await g.guard.block();g.ports.allow=async()=>{};await assert.rejects(g.guard.open(async()=>true),/GuardFailed/);assert.equal(g.shared.allowed,false);});
test('guard never opens for stale or unconfirmed proxy intent',async()=>{const f=fixture();await f.guard.block();assert.equal(await f.guard.open(async()=>false),false);assert.ok(!f.events.includes('allow'));});
test('a block during the preflight proxy check prevents even a temporary allowance',async()=>{
  const f=fixture(),gate=deferred();
  await f.guard.block();
  let checks=0;
  const opening=f.guard.open(async()=>++checks===2 ? gate.promise : true);
  await tick();
  assert.equal(checks,2);
  const fault=f.guard.block();
  gate.resolve(true);
  assert.equal(await opening,false);
  await fault;
  assert.ok(!f.events.includes('allow'));
});
test('a block during final readback revokes the allowance before another install starts',async()=>{
  const f=fixture(),gate=deferred();
  await f.guard.block();
  const status=f.ports.status;
  f.ports.status=async()=>{if(f.shared.allowed)await gate.promise;return status();};
  const opening=f.guard.open(async()=>true);
  await tick();
  assert.equal(f.shared.allowed,true);
  const fault=f.guard.block();
  gate.resolve();
  assert.equal(await opening,false);
  await fault;
  assert.deepEqual(f.events.slice(-3),['revoke','block','revoke']);
  assert.equal(f.shared.allowed,false);
});
test('a concurrent fault revokes an in-flight allow and the late open cannot succeed',async()=>{const f=fixture(),gate=deferred();await f.guard.block();const allow=f.ports.allow;f.ports.allow=async()=>{await gate.promise;await allow();};const opening=f.guard.open(async()=>true);await tick();const fault=f.guard.block();gate.resolve();assert.equal(await opening,false);await fault;assert.equal(f.shared.allowed,false);});
test('verification failure after opening revokes allowance and a later attempt can retry',async()=>{const f=fixture();await f.guard.block();let count=0;assert.equal(await f.guard.open(async()=>++count<3),false);assert.equal(f.shared.allowed,false);assert.equal(await f.guard.open(async()=>true),true);});
test('only explicit current release removes the durable blocker',async()=>{const f=fixture();await f.guard.block();await f.guard.disarm(()=>false);assert.equal(f.shared.armed,true);await f.guard.disarm(()=>true);assert.equal(f.shared.armed,false);assert.equal(f.shared.allowed,false);});
test('exceptions while opening revoke the session allowance without removing persistent rules',async()=>{const f=fixture();await f.guard.block();f.ports.allow=async()=>{f.shared.allowed=true;throw Error('native');};await assert.rejects(f.guard.open(async()=>true),/native/);assert.equal(f.shared.armed,true);assert.equal(f.shared.allowed,false);});
function nativeGuard(config){let dynamic=[{id:42,priority:1,action:{type:'block'},condition:{urlFilter:'unrelated'}}],session=[];const api={getDynamicRules:async()=>dynamic,getSessionRules:async()=>session,updateDynamicRules:async({removeRuleIds,addRules=[]})=>{dynamic=dynamic.filter(r=>!removeRuleIds.includes(r.id)).concat(JSON.parse(JSON.stringify(addRules)));},updateSessionRules:async({removeRuleIds,addRules=[]})=>{session=session.filter(r=>!removeRuleIds.includes(r.id)).concat(JSON.parse(JSON.stringify(addRules)));}};const {networkGuard,bootstrapNetworkGuard}=load('vpn/runtime/vpn/networkGuard.ts',{'./feature-storage':{featureEntry:()=>({get:async()=>typeof config==='function'?config():config})}}, {chrome:{runtime:{id:'own-extension'},declarativeNetRequest:api}});return {guard:networkGuard,bootstrap:bootstrapNetworkGuard,api,dynamic:()=>dynamic,session:()=>session};}
test('native guard preserves unrelated rules and covers navigation, subresources, WebSocket and recovery exceptions',async()=>{const f=nativeGuard();await f.guard.block();assert.equal(f.dynamic().length,5);const rule=f.dynamic().find(r=>r.id===880001);assert.ok(rule.condition.resourceTypes.includes('main_frame'));assert.equal(rule.condition.excludedResourceTypes,undefined);assert.ok(new RegExp(rule.condition.regexFilter).test('wss://private.test/'));assert.ok(new RegExp(rule.condition.regexFilter).test('https://private.test/'));assert.ok(rule.condition.excludedInitiatorDomains.includes('own-extension'));assert.ok(rule.condition.excludedRequestDomains.includes('account.proton.me'));await f.guard.open(async()=>true);assert.equal(f.session()[0].priority>rule.priority,true);await f.guard.disarm(()=>true);assert.equal(f.dynamic()[0].id,42);assert.equal(f.dynamic().length,1);});
test('native guard readback ignores property ordering and rejects changed conditions',async()=>{const f=nativeGuard();await f.guard.block();const rule=f.dynamic().find(r=>r.id===880001);rule.condition={resourceTypes:[...rule.condition.resourceTypes].reverse(),excludedRequestDomains:['account.protonvpn.com','account.proton.me'],excludedInitiatorDomains:['own-extension'],regexFilter:rule.condition.regexFilter};assert.equal((await f.guard.status()).armed,true);rule.condition.requestDomains=['only.test'];assert.equal((await f.guard.status()).armed,false);});
test('native rule quota failures fail closed rather than pretending protection is available',async()=>{const f=nativeGuard();f.api.updateDynamicRules=async()=>{throw Error('quota');};await assert.rejects(f.guard.block(),/GuardFailed/);assert.equal(f.session().length,0);});
test('tunnel verification uses HTTPS HEAD, no cookies, no credentials and no redirect/cache fallback',async()=>{let called;assert.equal(await verifyTunnel(async(url,init)=>{called={url,init};return new Response(null,{status:200});},()=>true),true);assert.equal(called.url,'https://api.protonvpn.ch/tests/ping');assert.equal(called.init.method,'HEAD');assert.equal(called.init.credentials,'omit');assert.equal(called.init.redirect,'error');assert.equal(called.init.cache,'no-store');assert.equal(called.init.headers,undefined);});
test('tunnel verification rejects stale operations, failure status and foreign response origin',async()=>{let calls=0;assert.equal(await verifyTunnel(async()=>{calls++;},()=>false),false);assert.equal(calls,0);assert.equal(await verifyTunnel(async()=>new Response(null,{status:503}),()=>true),false);assert.equal(await verifyTunnel(async()=>{const r=new Response(null,{status:200});Object.defineProperty(r,'url',{value:'https://evil.test/'});return r;},()=>true),false);});
test('tunnel deadline releases callers even for a fetch ignoring abort and never reopens late',async()=>{const gate=deferred();let signal;assert.equal(await verifyTunnel(async(_,init)=>{signal=init.signal;return gate.promise;},()=>true,5),false);assert.equal(signal.aborted,true);gate.resolve(new Response(null,{status:200}));await tick();});
test('PAC is mandatory, routes protected destinations without DIRECT fallback and never resolves DNS',()=>{const routing=require('../vpn/engine/routing.js');const config=routing.createFixedConfig('proxy.test',443,{mode:'include',filteredDomains:['private.test']});const script=routing.createPacScript(config);assert.equal(script.pacScript.mandatory,true);let dns=0;const scope={isInNet:()=>{dns++;throw Error('DNS leak');}};vm.runInNewContext(script.pacScript.data,scope);assert.equal(scope.FindProxyForURL('https://private.test/','private.test'),'HTTPS proxy.test:443');assert.equal(dns,0);assert.equal(scope.FindProxyForURL('https://other.test/','other.test'),'DIRECT');assert.equal(scope.FindProxyForURL('https://protonvpn.com/','protonvpn.com'),'DIRECT');assert.equal(scope.FindProxyForURL('https://api.protonvpn.ch/tests/ping','api.protonvpn.ch'),'HTTPS proxy.test:443');});
test('privacy warnings ignore optional notification preferences, deduplicate and consume runtime errors',()=>{const calls=[];let observed=0;const runtime={get lastError(){observed++;return {message:'blocked by OS'};}};const {emitPrivacyWarning}=load('vpn/runtime/notifications/privacyWarning.ts',{'../tools/locale':{getLocale:()=> 'pt-BR'}},{chrome:{runtime,notifications:{create:(id,options,done)=>{calls.push({id,options});done();}}}});emitPrivacyWarning();emitPrivacyWarning();assert.equal(calls.length,1);assert.equal(calls[0].options.requireInteraction,true);assert.match(calls[0].options.message,/Bloqueio/);assert.equal(observed,1);});
test('request failures ask for verification and browser fallback or unsafe WebRTC block immediately', () => {
 const callbacks = {}, events = [];
 const {initPrivacyWatchers} = load('vpn/runtime/vpn/initPrivacyWatchers.ts', {
  '../state': {
   getCurrentStateIfDefined: () => ({name: 'on', proxyEnabled: false}),
   privacyFault: () => events.push(['hold']),
   checkProxyConnection: (...args) => events.push(['verify', ...args]),
  },
  '../webrtc/state': {WebRTCState: {DISABLED: 'disable_non_proxied_udp'}},
 }, {chrome: {
  proxy: {onProxyError: {addListener: fn => callbacks.proxy = fn}},
  webRequest: {onErrorOccurred: {addListener: fn => callbacks.request = fn}},
  privacy: {network: {webRTCIPHandlingPolicy: {onChange: {addListener: fn => callbacks.privacy = fn}}}},
 }});
 initPrivacyWatchers();
 initPrivacyWatchers();
 callbacks.proxy({fatal: true});
 callbacks.request({error: 'net::ERR_NETWORK_CHANGED', url: 'https://site.test/', timeStamp: 99});
 callbacks.request({error: 'net::ERR_INVALID_AUTH_CREDENTIALS'});
 callbacks.request({error: 'net::ERR_BLOCKED_BY_CLIENT'});
 callbacks.proxy({fatal: false});
 callbacks.privacy({levelOfControl: 'controlled_by_other_extensions', value: 'default'});
 assert.deepEqual(events, [['verify'], ['verify', 'https://site.test/', 99], ['hold'], ['hold']]);
});
test('legacy credential nudge performs no request and the state adapter no longer invokes it',()=>{let fetched=false;load('vpn/runtime/vpn/transmitCredentialsToProxy.ts',{}, {fetch:()=>{fetched=true;}}).transmitCredentialsToProxy('evil.test','private-user','private-password');assert.equal(fetched,false);assert.ok(!fs.readFileSync(path.resolve(__dirname,'../vpn/runtime/state.ts'),'utf8').includes('transmitCredentialsToProxy'));});
test('speculative networking protection verifies control, disables prediction and restores only its regular preference',async()=>{
 let details={value:true,levelOfControl:'controllable_by_this_extension'},cleared=0;const api={runtime:{},privacy:{network:{networkPredictionEnabled:{get:(_,done)=>done(details),set:(value,done)=>{assert.equal(value.scope,'regular');assert.equal(value.value,false);details={value:false,levelOfControl:'controlled_by_this_extension'};done();},clear:(options,done)=>{assert.equal(options.scope,'regular');cleared++;done();}}}}};
 const {chromiumPrediction}=load('vpn/engine/chromium-prediction.ts');await chromiumPrediction(api).protect();await chromiumPrediction(api).restore();assert.equal(cleared,1);details={value:true,levelOfControl:'controlled_by_other_extensions'};await assert.rejects(chromiumPrediction(api).protect(),/PredictionFailed/);api.runtime.lastError={message:'API error'};await assert.rejects(chromiumPrediction(api).restore(),/PredictionFailed/);
});

test('prediction already disabled by browser policy is protected without attempting a forbidden write or clear',async()=>{
 const details={value:false,levelOfControl:'not_controllable'};let writes=0,clears=0;
 const api={runtime:{},privacy:{network:{networkPredictionEnabled:{get:(_,done)=>done(details),set:()=>{writes++;throw Error('managed');},clear:()=>{clears++;throw Error('managed');}}}}};
 const {chromiumPrediction,predictionIsProtected}=load('vpn/engine/chromium-prediction.ts');
 await chromiumPrediction(api).protect();await chromiumPrediction(api).restore();
 assert.equal(writes,0);assert.equal(clears,0);assert.equal(predictionIsProtected(details),true);
 for(const value of [true,undefined,'false']) {
  details.value=value;
  await assert.rejects(chromiumPrediction(api).protect(),/PredictionFailed/);
  assert.equal(predictionIsProtected(details),false);
 }
 assert.equal(predictionIsProtected({value:false,levelOfControl:'controlled_by_other_extensions'}),true);
 assert.equal(predictionIsProtected({value:false,levelOfControl:'controllable_by_this_extension'}),false);
});

test('privacy watcher accepts managed-off prediction and still blocks when policy enables it',()=>{
 let prediction,faults=0;
 const {initPrivacyWatchers}=load('vpn/runtime/vpn/initPrivacyWatchers.ts',{
  '../state':{getCurrentStateIfDefined:()=>({name:'on'}),privacyFault:()=>faults++},
  '../webrtc/state':{WebRTCState:{DISABLED:'disable_non_proxied_udp'}},
 },{chrome:{privacy:{network:{networkPredictionEnabled:{onChange:{addListener:fn=>prediction=fn}}}}}});
 initPrivacyWatchers();prediction({value:false,levelOfControl:'not_controllable'});assert.equal(faults,0);
 prediction({value:true,levelOfControl:'not_controllable'});assert.equal(faults,1);
 prediction({value:false,levelOfControl:'controlled_by_other_extensions'});assert.equal(faults,1);
 prediction({value:true,levelOfControl:'controlled_by_other_extensions'});assert.equal(faults,2);
});

test('prediction disabled by another extension needs no write and restore never enables it',async()=>{
 let details={value:false,levelOfControl:'controlled_by_other_extensions'},writes=0,clears=0;
 const api={runtime:{},privacy:{network:{networkPredictionEnabled:{get:(_,done)=>done(details),set:()=>{writes++;throw Error('another extension owns it');},clear:({scope},done)=>{assert.equal(scope,'regular');clears++;done();}}}}};
 const {chromiumPrediction}=load('vpn/engine/chromium-prediction.ts');
 await chromiumPrediction(api).protect();assert.equal(writes,0);
 await chromiumPrediction(api).restore();assert.equal(clears,1);assert.equal(details.value,false);
 details={value:true,levelOfControl:'controlled_by_other_extensions'};
 await assert.rejects(chromiumPrediction(api).protect(),/PredictionFailed/);
 assert.equal(writes,0);
});
test('a canceled current-proxy authentication challenge triggers blocking and warning, not silent continuation',async()=>{
 let warnings=0;const state={name:'on',data:{server:{proxyHost:'proxy.test',proxyPort:443}}};const {authHandler}=load('vpn/runtime/vpn/authHandler.ts',{'../state':{privacyFault:()=>warnings++,getCurrentStateIfDefined:()=>state,isProxyKnownHost:host=>host==='proxy.test',getAuthCredentials:()=>undefined},'../tools/proxyAuth':{isPending:()=>false},'../config':{requestMaxAge:20},'../account/credentials/getConnectionCredentials':{getCredentials:async()=>undefined}});
 const response=await new Promise(resolve=>authHandler({isProxy:true,challenger:{host:'proxy.test',port:443}},resolve));assert.equal(response.cancel,true);assert.equal(warnings,1);
 await new Promise(resolve=>authHandler({isProxy:false,challenger:{host:'proxy.test',port:443}},resolve));assert.equal(warnings,1);
});
test('WebRTC protection is mandatory even for legacy disabled preferences or feature configuration',async()=>{
 const {PreventWebrtcLeak}=load('vpn/runtime/vpn/features/PreventWebrtcLeak.ts',{'./ToggleFeature':{ToggleFeature:class{}},'./getFeatureConfig':{getFeatureConfig:async()=>({config:{value:false},controllable:true})},'../feature-storage':{featureEntry:()=>({})},'../../tools/locale':{getLocale:()=> 'pt-BR'}});
 const feature=await PreventWebrtcLeak.create();assert.equal((await feature.getConfig()).value,true);assert.equal(feature.isControllable(),false);assert.match(feature.getControlMessage(),/Obrigatória/);
});
test('main-frame redirect wins over block, confirmed allowance wins over redirect, background requests stay blocked',async()=>{
 const f=nativeGuard();await f.guard.block();const page=f.dynamic().find(r=>r.id===880004),block=f.dynamic().find(r=>r.id===880001);assert.equal(page.action.redirect.extensionPath,'/vpn-blocked.html');assert.deepEqual(Array.from(page.condition.resourceTypes),['main_frame']);assert.equal(page.condition.excludedInitiatorDomains,undefined);assert.ok(page.priority>block.priority);assert.ok(!JSON.stringify(page).includes('regexSubstitution'));await f.guard.open(async()=>true);assert.ok(f.session()[0].priority>page.priority);assert.deepEqual(Array.from(f.session()[0].condition.excludedInitiatorDomains),[]);assert.ok(f.dynamic().find(r=>r.id===880003).priority>f.session()[0].priority);
});
test('startup upgrades legacy blocking rules and revokes any old allowance',async()=>{
 const f=nativeGuard();await f.guard.block();await f.guard.open(async()=>true);await f.api.updateDynamicRules({removeRuleIds:[880004]});assert.equal((await f.guard.status()).armed,false);await f.bootstrap();assert.equal((await f.guard.status()).blocked,true);assert.ok(f.dynamic().some(r=>r.id===880004));assert.equal(f.session().length,0);
});
test('readback rejects a modified redirect target rather than confirming protection',async()=>{
 const f=nativeGuard();await f.guard.block();f.dynamic().find(r=>r.id===880004).action.redirect.extensionPath='/other.html';assert.equal((await f.guard.status()).armed,false);await f.bootstrap();assert.equal((await f.guard.status()).blocked,true);
});

test('only GET blocking redirects carry a return address and both page rules stay below the session allowance',async()=>{
 const f=nativeGuard();await f.guard.block();
 const form=f.dynamic().find(r=>r.id===880004),get=f.dynamic().find(r=>r.id===880005);
 assert.deepEqual(Array.from(form.condition.excludedRequestMethods),['get']);
 assert.equal(form.action.redirect.extensionPath,'/vpn-blocked.html');
 assert.deepEqual(Array.from(get.condition.requestMethods),['get']);
 assert.equal(get.action.redirect.regexSubstitution,'chrome-extension://own-extension/vpn-blocked.html#return=\\0');
 assert.equal(get.condition.regexFilter,'^https?://.*');
 await f.guard.open(async()=>true);assert.ok(f.session()[0].priority>get.priority);
});

test('missing or modified return rules are not accepted and startup revokes old allowances before upgrading',async()=>{
 for(const change of [rules=>rules.find(r=>r.id===880005).action.redirect.regexSubstitution='https://other.test/',rules=>delete rules.find(r=>r.id===880005).condition.requestMethods]){
  const f=nativeGuard();await f.guard.block();await f.guard.open(async()=>true);change(f.dynamic());
  assert.equal((await f.guard.status()).armed,false);await f.bootstrap();assert.equal((await f.guard.status()).blocked,true);
 }
 const f=nativeGuard();await f.guard.block();await f.guard.open(async()=>true);
 await f.api.updateDynamicRules({removeRuleIds:[880005]});assert.equal((await f.guard.status()).armed,false);
 await f.bootstrap();assert.equal((await f.guard.status()).blocked,true);
});
// DNR default masks omit main_frame when the resource arrays are absent/empty.
function matchesResource(rule,type){return rule.condition.resourceTypes?.length?rule.condition.resourceTypes.includes(type):rule.condition.excludedResourceTypes?.length?!rule.condition.excludedResourceTypes.includes(type):type!=='main_frame';}
function effective(rules,type){return rules.filter(rule=>matchesResource(rule,type)).sort((a,b)=>b.priority-a.priority)[0]?.action.type;}

function requestAction(f, url, type='main_frame', method='get') {
 const host = new URL(url).hostname;
 return effective(f.dynamic().filter(r=>r.id!==42).concat(f.session()).filter(({condition:c})=>
  (!c.regexFilter || new RegExp(c.regexFilter,'i').test(url)) &&
  !(c.excludedRequestDomains||[]).some(d=>host===d||host.endsWith('.'+d)) &&
  (!c.requestMethods || c.requestMethods.includes(method)) &&
  !(c.excludedRequestMethods||[]).includes(method)),type);
}
test('failure switch respects both modes, exact hosts, subdomains, ports and websocket requests', async()=>{
 for(const mode of ['exclude','include']) {
  const config={enabled:true,blockDirectOnFailure:false,mode,value:[
   {domain:'exact.test',withSubDomains:false,mode},
   {domain:'tree.test',withSubDomains:true,mode},
   {domain:'other-mode.test',withSubDomains:true,mode:mode==='include'?'exclude':'include'},
  ]};
  const f=nativeGuard(config);await f.guard.block();
  for(const [host,listed] of [['exact.test',true],['sub.exact.test',false],['tree.test',true],['sub.tree.test',true],['nottree.test',false],['other-mode.test',false]]) {
   const direct=mode==='exclude'?listed:!listed;
   assert.equal(requestAction(f,'https://'+host+':8443/path'),direct?'allow':'redirect',mode+': '+host);
   assert.equal(requestAction(f,'https://'+host+'/post','main_frame','post'),direct?'allow':'redirect');
   assert.equal(requestAction(f,'wss://'+host+'/socket','websocket'),direct?'allow':'block');
   assert.equal(requestAction(f,'https://'+host+'/script','script'),direct?'allow':'block');
  }
  if(mode==='include') {
   assert.equal(requestAction(f,'https://node.protonvpn.net/'),'redirect');
   assert.equal(requestAction(f,'https://api.protonvpn.ch./tests/ping'),'redirect');
   assert.equal(requestAction(f,'https://protonvpn.com/'),'allow');
   assert.equal(requestAction(f,'https://www.protonvpn.com/'),'allow');
  }
  await f.guard.open(async()=>true);
  assert.equal(requestAction(f,'https://exact.test/'),'allow');
  await f.bootstrap();
  assert.equal(requestAction(f,'https://exact.test/'),mode==='exclude'?'allow':'redirect');
  config.blockDirectOnFailure=true;await f.guard.block();
  for(const host of ['exact.test','outside.test']) assert.equal(requestAction(f,'https://'+host+'/'),'redirect');
  config.blockDirectOnFailure=false;config.enabled=false;await f.guard.block();
  assert.equal(requestAction(f,'https://outside.test/'),'redirect');
  await f.guard.disarm(()=>true);assert.deepEqual(f.dynamic().map(r=>r.id),[42]);
 }
});
test('invalid policy and exemption quota failures retain the full blocker and revoke session access',async()=>{
 const config={enabled:true,blockDirectOnFailure:false,mode:'exclude',value:[{domain:'direct.test',withSubDomains:true}]};
 const f=nativeGuard(config);await f.guard.block();await f.guard.open(async()=>true);
 const update=f.api.updateDynamicRules;f.api.updateDynamicRules=async value=>{
  if(value.addRules?.some(r=>r.id>=881000)) throw Error('quota');
  await update(value);
 };
 await assert.rejects(f.guard.block(),/GuardFailed/);
 assert.equal(requestAction(f,'https://direct.test/'),'redirect');assert.equal(f.session().length,0);
 f.api.updateDynamicRules=update;config.value[0].domain='bad.*';
 await assert.rejects(f.guard.block(),/GuardFailed/);
 assert.equal(requestAction(f,'https://outside.test/'),'redirect');
});
test('direct rule readback tolerates dictionary order and detects changed exemptions',async()=>{
 const f=nativeGuard({blockDirectOnFailure:false,mode:'exclude',value:[{domain:'direct.test',withSubDomains:false}]});
 await f.guard.block();
 const item=f.dynamic().find(r=>r.id>=881000);
 item.condition={resourceTypes:[...item.condition.resourceTypes].reverse(),regexFilter:item.condition.regexFilter};
 assert.equal((await f.guard.status()).armed,true);
 item.condition.regexFilter='.*';assert.equal((await f.guard.status()).armed,false);
 await f.bootstrap();assert.equal((await f.guard.status()).blocked,true);
 assert.equal(requestAction(f,'https://outside.test/'),'redirect');
});
test('confirmed session allowance covers actual main-frame requests and wins over the blocking page',async()=>{
 const f=nativeGuard();await f.guard.block();assert.equal(effective(f.dynamic().filter(r=>r.id!==42),'main_frame'),'redirect');
 await f.guard.open(async()=>true);const rules=f.dynamic().filter(r=>r.id!==42).concat(f.session());
 assert.equal(effective(rules,'main_frame'),'allow');assert.equal(effective(rules,'sub_frame'),'allow');assert.equal(effective(rules,'xmlhttprequest'),'allow');assert.equal(effective(rules,'websocket'),'allow');assert.equal(effective(rules,'webtransport'),'block');
 await f.guard.block();assert.equal(effective(f.dynamic().filter(r=>r.id!==42).concat(f.session()),'main_frame'),'redirect');
});
test('legacy empty resource exclusions cannot be mistaken for a navigation-capable allowance',async()=>{
 const f=nativeGuard();await f.guard.block();await f.guard.open(async()=>true);const allow=f.session()[0];delete allow.condition.resourceTypes;allow.condition.excludedResourceTypes=[];
 assert.equal(effective(f.dynamic().filter(r=>r.id!==42).concat(f.session()),'main_frame'),'redirect');assert.equal((await f.guard.status()).blocked,true);
});
test('readback requires all explicit resource types and rejects a missing main-frame allowance',async()=>{
 const f=nativeGuard();await f.guard.block();await f.guard.open(async()=>true);const allow=f.session()[0];allow.condition.resourceTypes=allow.condition.resourceTypes.filter(type=>type!=='main_frame');assert.equal((await f.guard.status()).blocked,true);
});


test('stored policy read errors keep the durable full blocker installed',async()=>{
 const f=nativeGuard(()=>{throw Error('storage');});
 await assert.rejects(f.guard.block(),/GuardFailed/);
 assert.equal(requestAction(f,'https://any.test/'),'redirect');
 assert.equal(f.session().length,0);
 assert.equal((await f.guard.status()).blocked,true);
});

function listPolicy(size, mode='include', prefix='host') {
 return {mode,enabled:true,blockDirectOnFailure:false,value:Array.from({length:size},(_,i)=>({
  domain:prefix+i+'.example',mode,withSubDomains:i%2===1,
 }))};
}

test('grouped exact and subtree protection fits DNR at 330, 331 and 500 domains',async()=>{
 for(const size of [330,331,500]) for(const mode of ['include','exclude']) {
  const f=nativeGuard(listPolicy(size,mode));
  await f.guard.block();
  const filters=f.dynamic().filter(r=>r.condition.regexFilter);
  assert.ok(filters.length+1<=1000);
  const selected=mode==='include'?'redirect':'allow';
  const other=mode==='exclude'?'redirect':'allow';
  for(const i of [0,1,size-1]){
   const host='host'+i+'.example';
   assert.equal(requestAction(f,'https://'+host+':8080/path?x=y'),selected);
   assert.equal(requestAction(f,'https://sub.'+host+'/'),i%2?selected:other);
   assert.equal(requestAction(f,'https://'+host+'.attacker.test/'),other);
   assert.equal(requestAction(f,'https://not'+host+'/'),other);
   assert.equal(requestAction(f,'wss://'+host+'/','websocket'),mode==='include'?'block':'allow');
  }
  const extra=filters.find(r=>r.id>=881000);
  extra.condition.isUrlFilterCaseSensitive=false;
  assert.equal((await f.guard.status()).armed,true);
  extra.condition.isUrlFilterCaseSensitive=true;
  assert.equal((await f.guard.status()).armed,false);
 }
});

test('preflight accounts for existing filters, RE2 refusals and limits without writing',async()=>{
 const {validateGuard,planGuard}=require('../vpn/engine/guard-plan.cjs');
 const config=listPolicy(500);
 const dnr={
  MAX_NUMBER_OF_REGEX_RULES:planGuard(config).length+4,
  getDynamicRules:async()=>[{id:880001,condition:{regexFilter:'existing'}}],
  isRegexSupported:async({regex,requireCapturing})=>{
   assert.equal(requireCapturing,regex.endsWith('.*'));
   return {isSupported:true};
  },
 };
 await validateGuard(config,dnr);
 await assert.rejects(validateGuard(config,{...dnr,getDynamicRules:async()=>[{id:5,condition:{regexFilter:'external'}}]}),/VpnRoutingCapacity/);
 await assert.rejects(validateGuard(config,{...dnr,isRegexSupported:async()=>({isSupported:false})}),/VpnRoutingCapacity/);
 await assert.rejects(validateGuard(listPolicy(1001),dnr),/VpnRoutingCapacity/);
 await assert.rejects(validateGuard(listPolicy(500,'include','a'.repeat(48)),dnr),/VpnRoutingCapacity/);
 assert.throws(()=>planGuard(listPolicy(1,'exclude','bad|')),/VpnInvalidRoutingRules/);
});

test('oversized legacy lists and rejected grouped rules leave the full blocker installed',async()=>{
 for(const size of [500,1001]){
  const f=nativeGuard(listPolicy(size));
  const write=f.api.updateDynamicRules;
  f.api.updateDynamicRules=async change=>{
   if(change.addRules.some(r=>r.id>=881000)) throw Error('quota');
   return write(change);
  };
  await assert.rejects(f.guard.block(),/VpnTrafficGuardFailed/);
  assert.equal((await f.guard.status()).blocked,true);
  assert.equal(requestAction(f,'https://otherwise-direct.test/'),'redirect');
  assert.equal(f.session().length,0);
 }
});
