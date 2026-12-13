const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
function load(file,mocks={}) {
 const exports={};const filename=path.resolve(__dirname,'..',file);
 const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 vm.runInNewContext(code,{exports,console:{warn(){}},require:id=>{
  if(id in mocks)return mocks[id];
  if(file.startsWith('vpn/engine/'))return load(path.relative(path.resolve(__dirname,'..'),path.resolve(path.dirname(filename),id+'.ts')));
  return {};
 }},{filename});return exports;
}
const selection=load('vpn/engine/selection.ts');
function fixture({enabled=true,catalog=[],locationError,healthError,tier=0,connected=false,stay=true,session={}}={}) {
 let ports;
 const errors = [], connections = [];
 let current = true;
 let verifications = 0;
 const active = {name: 'on', initializedAt: 100, proxyEnabled: connected, data: {get server() { return server; }}};
 const routing = require('../vpn/engine/routing.js');
 const state = load('vpn/runtime/state.ts',{
  '../engine/state':{ConnectionMachine:class {
   constructor(value) { ports = value; this.lifecycle = {guard: () => () => current}; }
   get() { ports.changed(active); }
   peek() { return active; }
   verifyConnection() { verifications++; }
   async connect(data, priorName) { connections.push({data, priorName}); }
  }},
  '../engine/routing':routing,
  '../engine/selection':selection,
  '../engine/diagnostics':{createConnectionDiagnostics:()=>({})},
  './tools/proxy':{getFixedServerConfig:routing.createFixedConfig},
  './log/log':{bind:()=>()=>{}},
  './tools/storage':{storage:{getItem:async()=>({value:enabled})}},
  './account/readSession':{readSession:async()=>session},
  './account/user/getUser':{getUser:async()=>({VPN:{}})},
  './account/user/getUserMaxTier':{getUserMaxTier:()=>tier},
  './account/getLocation':{getCountryAndCoordinates:async()=>{if(locationError)throw locationError;return {country:'BR',coordinates:{}};}},
  './vpn/getLogicals':{getSortedLogicals:async()=>catalog,isLogicalUp:item=>item.Status!==0,shouldStayOnLogical:async()=>{if(healthError)throw healthError;return stay;}},
  './vpn/Feature':{Feature:{SECURE_CORE:1}},
  './vpn/pickServerInLogical':{pickServerInLogical:item=>item.Servers?.[0]},
  './vpn/assertServerAccess':{assertServerAccess(){}},
  './config':{proxyPort:443,singleProxyPort:true},
  './tools/failures':{handleError:error=>errors.push(error)},
 });
 return {ports, errors, connections, state, get verifications() { return verifications; }, cancel: () => { current = false; }};
}
const candidate=(ID,Score,Features=0,Tier=0)=>({ID,Score,Name:ID,Features,Tier,Status:1,EntryCountry:'BR',ExitCountry:'BR',Servers:[{Domain:ID+'.test',Status:1}]});
const server={id:'old',name:'old',proxyHost:'old.test',proxyPort:443,secureCore:false,splitTunneling:{mode:'include',filteredDomains:['example.org']}};
test('startup recognizes stored Proton sessions without requesting a token', async () => {
  for (const session of [{}, {uid:'account', accessToken:'old'}, {refreshToken:'incomplete'}]) {
    assert.equal(await fixture({session}).ports.signedIn(), false);
  }
  assert.equal(await fixture({session:{uid:'account', refreshToken:'refresh'}}).ports.signedIn(), true);
});
test('failure recovery uses best eligible alternative, skipping failed, paid and special servers',async()=>{
 const f=fixture({catalog:[candidate('old',0),candidate('paid',0,0,2),candidate('core',0,1),candidate('tor',0,2),{...candidate('down',0),Status:0},candidate('slow',4),candidate('fast',1)]});
 const next=await f.ports.recoverServer(server,()=>true);
 assert.equal(next.id,'fast');assert.equal(next.proxyHost,'fast.test');assert.equal(next.proxyPort,443);
 assert.equal(next.splitTunneling,server.splitTunneling);assert.equal(next.secureCore,false);
});
test('fastest recovery preserves Secure Core and does not downgrade when no matching server exists',async()=>{
 const f=fixture({catalog:[candidate('regular',0),candidate('core',1,1)]});
 assert.equal((await f.ports.recoverServer({...server,secureCore:true},()=>true)).id,'core');
 const none=fixture({catalog:[candidate('regular',0)]});
 assert.equal(await none.ports.recoverServer({...server,secureCore:true},()=>true),undefined);
});

test('paid BR connection recovers to the best usable server after skipping earlier failures', async () => {
 const broken = {...candidate('no-endpoint', 0, 0, 2), Servers: []};
 const alternative = candidate('BR#92', 4, 0, 2);
 const catalog = [candidate('old', 0, 0, 2), broken, candidate('BR#91', 1, 0, 2), alternative];
 const f = fixture({tier: 2, catalog});
 const next = await f.ports.recoverServer(server, () => true, [server, {id: 'BR#91'}]);
 assert.equal(next.name, 'BR#92');
 assert.equal(next.exitCountry, 'BR');
 assert.equal(next.splitTunneling, server.splitTunneling);
});

test('only current VPN-routed requests can trigger verification', () => {
 const f = fixture({connected: true});
 f.state.checkProxyConnection('https://outside.example/', 110);
 f.state.checkProxyConnection('https://example.org/', 90);
 assert.equal(f.verifications, 0);
 f.state.checkProxyConnection('https://example.org/', 110);
 assert.equal(f.verifications, 1);
 const connecting = fixture();
 connecting.state.checkProxyConnection('https://example.org/', 110);
 assert.equal(connecting.verifications, 0);
});
test('disabled preference, cancellation and catalog errors keep current-server fallback',async()=>{
 for(const enabled of [true,false]) {
  const f=fixture({enabled,catalog:[candidate('fast',1)]});
  assert.equal(await f.ports.recoverServer(server,()=>false),undefined);
  if(!enabled)assert.equal(await f.ports.recoverServer(server,()=>true),undefined);
 }
 const f=fixture({locationError:Error('API unavailable')});
 assert.equal(await f.ports.recoverServer(server,()=>true),undefined);assert.equal(f.errors.length,1);
});
test('location and health API errors do not interrupt a working tunnel',async()=>{
 for(const error of [{locationError:Error('location timeout')},{healthError:Error('status timeout')}]) {
  const f=fixture(error);await f.ports.probe(server,()=>true);assert.equal(f.errors.length,1);
 }
});

test('a catalog outage flag asks for a tunnel verification before switching', async () => {
 const f = fixture({stay: false, connected: true});
 await f.ports.probe(server, () => true);
 assert.equal(f.verifications, 1);
 assert.equal(f.connections.length, 0);
});

test('manual fastest recovery selects another eligible server with the preference off', async () => {
 const f = fixture({enabled: false, catalog: [candidate('old', 0), candidate('alternative', 2)]});
 await f.state.requestConnectionRecovery('fastest');
 assert.equal(f.connections.length, 1);
 assert.equal(f.connections[0].data.server.id, 'alternative');
 assert.equal(f.connections[0].data.server.splitTunneling, server.splitTunneling);
 assert.equal(f.connections[0].priorName, 'old');
});

test('manual fastest recovery keeps the current intent when no alternative exists or the action is cancelled', async () => {
 const none = fixture({enabled: false, catalog: [candidate('old', 0)]});
 await assert.rejects(none.state.requestConnectionRecovery('fastest'), /VpnNoRecoveryServer/);
 assert.equal(none.connections.length, 0);

 const cancelled = fixture({enabled: false, catalog: [candidate('alternative', 2)]});
 const operation = cancelled.state.requestConnectionRecovery('fastest');
 cancelled.cancel();
 await operation;
 assert.equal(cancelled.connections.length, 0);
});
