// Auditoria local. Sem dependências de rede ou segredos reais.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const path=require('node:path');
const engine=name=>load(path.resolve(__dirname,'../vpn/engine/'+name+'.ts'),{Headers,Response,AbortController,Uint8Array,Date,structuredClone});
const {SessionStore}=engine('session');
const {RecoveryLoop}=engine('recovery');
test('a transient alarm failure retries once without duplicating the VPN listener',async()=>{
 let listens=0,attempts=0;
 const loop=new RecoveryLoop({listen:()=>listens++,arm:async()=>{if(++attempts===1)throw Error('busy')},recover:async()=>{},failed:()=>{}});
 loop.start();loop.start();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(attempts,2);assert.equal(listens,1);
});
const {WebRTCProtection, WebRTCState}=engine('webrtc');
const {HttpTransport}=engine('http');
const {createConnectionDiagnostics}=engine('diagnostics');
const {bestCandidate}=engine('selection');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function store(){
 let current={uid:'test',refreshToken:'oldR',accessToken:'oldA'};
 const calls={writes:0,clears:0,changes:0};
 const ports={read:async()=>({...current}),write:async v=>{calls.writes++;current={...v}},remove:async()=>{calls.clears++;current={}},changed:async()=>calls.changes++};
 return {s:new SessionStore(ports),ports,calls};
}
test('100 consultas concorrentes agrupam a renovação e persistem uma vez', async()=>{
 const {s,calls}=store(); let requests=0;
 const result=await Promise.all(Array.from({length:100},()=>s.refresh(async original=>{requests++;await tick();return {...original,accessToken:'a2',refreshToken:'r2'}})));
 assert.equal(requests,1);assert.equal(calls.writes,1);assert.ok(result.every(x=>x.accessToken==='a2'));
});
test('Renovação tardia após logout não restaura a sessão',async()=>{
 const {s,calls}=store(); let release;
 const task=s.refresh(async x=>{await new Promise(done=>release=done);return {...x,accessToken:'a2'}});
 await tick();await s.clear();release();await task;
 assert.equal(calls.writes,0);assert.equal((await s.read()).uid,undefined);
});
test('Falha de persistência não bloqueia a próxima tentativa',async()=>{
 const {s,ports}=store();const normal=ports.write;
 ports.write=async()=>{throw new Error('quota')};
 await assert.rejects(s.refresh(async x=>({...x,accessToken:'a2'})),/quota/);
 assert.equal((await s.read()).accessToken,'oldA');
 ports.write=normal;await s.refresh(async x=>({...x,accessToken:'a3'}));assert.equal((await s.read()).accessToken,'a3');
});
test('Erro de leitura no logout não impede remoção de credenciais',async()=>{
 const {s,ports,calls}=store();ports.read=async()=>{throw Error('read failed')};await s.clear();
 assert.equal(calls.clears,1);assert.equal(calls.changes,1);
});
for(const [name,part] of [['sem acesso',{AccessToken:''}],['sem renovação',{RefreshToken:null}],['acesso numérico',{AccessToken:42}],['renovação em objeto',{RefreshToken:{}}],['acesso em branco',{AccessToken:'   '}],['renovação em branco',{RefreshToken:'   '}]]){
 test('Renovação deve rejeitar resposta inválida antes de gravar — '+name,async()=>{
  const {s,calls}=store();
  const {refreshToken}=load(path.resolve(__dirname,'../vpn/runtime/account/refreshToken.ts'),{},{
   '../tools/sendMessageToBackground':{},'../tools/triggerPromise':{},'../tools/getErrorMessage':{},'../messaging/MessageType':{},'./readSession':{readSession:()=>s.read()},
   '../api':{fetchJson:async()=>({AccessToken:'fakeA',RefreshToken:'fakeR',...part}),jsonRequest:()=>({})},
   './RefreshTokenError':{RefreshTokenError:Error},'./sessionStore':{sessionStore:s}
  });
  const result=await Promise.allSettled([refreshToken()]);
  assert.equal(calls.writes,0,'resposta inválida chegou ao armazenamento');
  assert.equal(result[0].status,'rejected');assert.equal((await s.read()).accessToken,'oldA');
 });
}
test('100 alarmes simultâneos geram 1 recuperação e permitem nova rodada após falha',async()=>{
 let runs=0,listeners=0,armed=0;
 const loop=new RecoveryLoop({listen:()=>listeners++,arm:async()=>armed++,failed:()=>{},recover:async()=>{if(++runs===1)throw Error('offline')}});
 for(let i=0;i<10;i++)loop.start();
 const results=await Promise.allSettled(Array.from({length:100},()=>loop.wake()));
 assert.equal(armed,1);assert.equal(listeners,1);assert.equal(runs,1);assert.ok(results.every(r=>r.status==='rejected'));
 await loop.wake();assert.equal(runs,2);
});
test('WebRTC serializa alterações, confirma aplicação e se recupera de erro na gravação',async()=>{
 let state={levelOfControl:'controllable_by_this_extension'},writes=0;
 const ctl=new WebRTCProtection({available:()=>true,read:async()=>({...state}),write:async value=>{if(++writes===1)throw Error('locked');state={levelOfControl:'controlled_by_this_extension',value}},clear:async()=>{state={levelOfControl:'controllable_by_this_extension'}}});
 const result=await Promise.allSettled([ctl.apply(WebRTCState.DISABLED),ctl.apply(WebRTCState.DISABLED),ctl.apply(WebRTCState.CLEAR)]);
 assert.deepEqual(result.map(r=>r.status),['rejected','fulfilled','fulfilled']);assert.equal(writes,2);
 assert.equal(state.levelOfControl,'controllable_by_this_extension');
});
test('10 mil diagnósticos preservam limite e não reproduzem dados do erro',()=>{
 let warned=0;const d=createConnectionDiagnostics(entry=>{warned++;assert.equal(entry.reason,'VpnConnectionFailed');entry.reason='external-change'});
 for(let i=0;i<10000;i++)d.record('credentials','failed',new Error('FAKE-CREDENTIAL-'+i));
 const entries=d.read();assert.equal(entries.length,50);assert.equal(warned,10000);
 assert.ok(entries.every(e=>e.reason==='VpnConnectionFailed'));assert.ok(!JSON.stringify(entries).includes('FAKE-CREDENTIAL-'));
});
for(const status of [429,503])test('500 leituras em espera após HTTP '+status+' não repetem o envio',async()=>{
 let sends=0;const session={uid:'fake',generation:0};const storage=new Map();
 const client=new HttpTransport({baseUrl:'https://example.invalid/api/',session:async()=>session,current:()=>true,headers:async()=>({}),authorization:()=>({}),routes:[],now:()=>10000,
  cooldown:{get:async k=>storage.get(k),set:async(k,v)=>storage.set(k,v)},fetch:async()=>{sends++;return new Response('{}',{status,headers:{'Retry-After':'60'}})}});
 await client.raw('vpn/v2?test=fake-personal-value');
 const results=await Promise.all(Array.from({length:500},(_,i)=>client.raw('vpn/v2?i='+i)));
 assert.equal(sends,1);assert.equal(storage.size,1);assert.ok(!JSON.stringify([...storage]).includes('fake-personal-value'));assert.ok(results.every(r=>r.status===status));
});
test('Catálogo sintético com 10 mil entradas escolhe o menor custo elegível sem alterar a ordem', t=>{
 const catalog=Array.from({length:10000},(_,i)=>({ID:i,Name:'BR#'+i,Status:1,Tier:i%2,Score:(i*3571)%10000,Features:0,ExitCountry:'BR',EntryCountry:'BR'}));
 catalog[0].Status=0;
 const before=catalog.slice();
 const expected=catalog.filter(x=>x.Status===1&&x.Tier===0).reduce((a,b)=>a.Score<b.Score?a:b);
 const timings=[]; for(let i=0;i<25;i++){const start=performance.now(); const selected=bestCandidate(catalog,0,x=>x.Status===1);timings.push(performance.now()-start);assert.equal(selected,expected)}
 assert.ok(catalog.every((v,i)=>v===before[i]));timings.sort((a,b)=>a-b);t.diagnostic('mediana em ms '+timings[12].toFixed(2)+' / p95 '+timings[23].toFixed(2));
});
const {ServerCatalog}=engine('catalog');
function catalogFixture({owner='A',age=5000,error=503}={}){
 let sends=0,writes=0,current='A',reads=0;
 const now=100000000;
 const ports={context:async()=>({owner:current,revision:'1'}),current:ctx=>ctx.owner===current,read:async()=>{reads++;return {owner,time:now-age,value:['old']}},write:async()=>{writes++},fetch:async()=>{sends++;await tick();throw {status:error}},notModified:e=>e.status===304,transient:e=>e.status===503,blockingTTL:()=>1000,compatible:async()=>true,now:()=>now};
 return {service:new ServerCatalog(ports),switchAccount:()=>current='B',counts:()=>({sends,writes,reads})};
}
test('Catálogo de outra conta não vira fallback durante indisponibilidade',async()=>{
 const {service,counts}=catalogFixture({owner:'B'});
 await assert.rejects(service.get(),e=>e.status===503);assert.equal(counts().writes,0);
});
test('Catálogo vencido há mais de 24 h e respostas 403 não usam fallback',async()=>{
 for(const cfg of [{age:86401001},{error:403}]){
  const {service,counts}=catalogFixture(cfg);
  await assert.rejects(service.get(),e=>e.status===(cfg.error||503));assert.equal(counts().writes,0);
 }
});
test('304 seguido de mudança de conta descarta atualização antes de gravar',async()=>{
 const {service,switchAccount,counts}=catalogFixture({error:304});
 const job=service.get();await tick();switchAccount();
 await assert.rejects(job,/VpnCatalogChanged/);assert.equal(counts().writes,0);
});
test('100 consultas simultâneas do catálogo com HTTP 503 agrupam a rede e usam cache permitido',async t=>{
 const {service,counts}=catalogFixture();
 const results=await Promise.all(Array.from({length:100},()=>service.get()));
 assert.ok(results.every(items=>items[0]==='old'));assert.equal(counts().sends,1);assert.equal(counts().writes,0);t.diagnostic(JSON.stringify(counts()));
});
