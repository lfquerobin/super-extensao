const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const base = path.resolve(__dirname, '..');
const rulesContext = vm.createContext({URL});
vm.runInContext(fs.readFileSync(path.join(base, 'rules.js'), 'utf8'), rulesContext);
const R = rulesContext.ClearRules;
const plain = value => JSON.parse(JSON.stringify(value));
const defaults = {enabled:true, clearHistory:true, clearCache:false, clearCookies:false, clearDownloads:false, clearFormData:false, clearLocalStorage:false, excludedSites:[]};
const popupSender = {id:'test', url:'chrome-extension://test/popup.html'};
function worker(initial = {}, beforeWrite, bookmarks, visits=false) {
  const state = {...defaults, ...initial};
  const calls = [];
  const notifications = [];
  // Module host, cleanup and VPN observe the same message stream.
  const messageListeners = [];
  const listeners = {message(...args) {
    const results = messageListeners.map(listener => listener(...args));
    if (results.includes(true)) return true;
  }};
  const event = name => {
    const handlers = [];
    listeners[name] = (...args) => handlers.forEach(fn => fn(...args));
    return {addListener(fn) { handlers.push(fn); }};
  };
  const chrome = {
    bookmarks,
    storage: {local: {
      async get(keys) {
        if (keys === null) return {...state};
        if (Array.isArray(keys)) return Object.fromEntries(keys.filter(k => k in state).map(k => [k, state[k]]));
        return {...keys, ...state};
      },
      async set(values) { await beforeWrite?.(values); Object.assign(state, values); }
    }},
    browsingData: {
      async remove(options, data) { calls.push({method:'remove', options, data}); if (state.fail) throw new Error('simulated API failure'); },
      async removeCookies(options) { calls.push({method:'removeCookies', options}); if (state.failCookies) throw new Error('simulated cookie failure'); }
    },
    windows: {async getAll() { return state.windows || []; }, async create() { return {id:50}; }, onCreated:event('created'), onRemoved:event('removed')},
    tabs: {onRemoved:event('tabRemoved'),...(visits?{onUpdated:event('updated'),query:async()=>[]}: {})},
    runtime: {id:'test', onStartup:event('startup'), onInstalled:event('installed'), onConnect:event('connect'),
      onMessage:{addListener(fn) {messageListeners.push(fn);}}, getURL: x => 'chrome-extension://test/' + x},
    action: {async setBadgeText() {}, async setBadgeBackgroundColor() {}},
    alarms: {async getAll() { return []; }, async clear() {}, create() {}, onAlarm:event('alarm')},
    notifications: {async create(id, options) { notifications.push({id, options}); }, async clear() {}, onClicked:event('notification'), onButtonClicked:event('notificationButton')},
    i18n: {getMessage: key => key}
  };
  const context = vm.createContext({chrome, URL, TextEncoder, console, setTimeout:() => 0, clearTimeout(){}, crypto:require('node:crypto').webcrypto});
  // This suite isolates the existing cleanup worker; tab protection is covered
  // by its dedicated integration suite.
  context.importScripts = (...files) => { for (const file of files) if (file !== 'src/tabs/tab-guard.js' && !file.startsWith('sync/') && (!file.startsWith('vpn/') || file === 'vpn/engine/routing.js')) vm.runInContext(fs.readFileSync(path.join(base, file), 'utf8'), context); };
  vm.runInContext(fs.readFileSync(path.join(base, 'background.js'), 'utf8'), context);
  return {state, calls, notifications, listeners, context};
}
const deep = {clearHistory:false,clearIndexedDB:true,clearServiceWorkers:true,clearCacheStorage:true,clearFileSystems:true};
test('histórico global é consultado sem aba e a falha de verificação não repete a exclusão',async()=>{
  for (const unavailable of [true,false]){
    const w=worker();
    let search;
    w.context.chrome.history={search:async query=>{
      search=query;
      if(unavailable)throw Error('unavailable');
      return [{url:'https://private.example/path'}];
    }};
    await vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
    const report=w.state.cleanupReports[0];
    assert.equal(search.endTime,report.startedAt);
    assert.equal(search.maxResults,1);
    assert.equal(w.calls.length,1);
    assert.equal(report.items[0][unavailable?'historyUnavailable':'historyRemaining'],true);
    assert.doesNotMatch(JSON.stringify(report),/private\.example/);
  }
});
async function visit(w,url,incognito=false) {
  await w.context.SuperModuleHost.ready;
  w.listeners.updated(12,{status:'complete'},{id:12,url,incognito});
  await new Promise(resolve=>setImmediate(resolve));
  await vm.runInContext('SuperCleanup.clearQueue',w.context);
}
test('pendências sobrevivem à reinicialização, falha de leitura e dados recriados sem repetir remoção',async()=>{
  const w=worker({...deep,excludedSites:['keep.example']},null,null,true);
  await visit(w,'https://keep.example/');
  await visit(w,'https://private.example/',true);
  await visit(w,'https://target.example/secret?q=123');
  assert.equal(w.state.cleanupProbeState.recent.length,1);
  await vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
  const {cleanupProbeState,cleanupReports}=w.state;
  assert.equal(cleanupProbeState.pending.length,1);
  assert.doesNotMatch(JSON.stringify({cleanupProbeState,cleanupReports}),/example|secret|q=123/);
  const next=worker(structuredClone(w.state),null,null,true);
  let probes=0;
  next.context.chrome.scripting={executeScript:async()=>{
    if(++probes===1)throw Error('navigation');
    return [{result:{indexedDB:true,cacheStorage:false,serviceWorkers:false,fileSystems:false}}];
  }};
  await visit(next,'https://keep.example/');
  await visit(next,'https://target.example/',true);
  assert.equal(probes,0);
  await visit(next,'https://target.example/other');
  assert.equal(next.state.cleanupProbeState.pending.length,1);
  await visit(next,'https://target.example/other');
  await visit(next,'https://target.example/again');
  assert.equal(probes,2);
  assert.equal(next.state.cleanupProbeState.pending.length,0);
  const items=next.state.cleanupReports[0].items;
  assert.ok(items.every(item=>item.revisited===1 && item.remaining===0));
  assert.equal(items.find(item=>item.type==='indexedDB').foundLater,1);
  assert.equal(next.calls.length,0);
});
test('a fila preserva mais de 24 origens e respeita validade, pausa e novas exclusões',async()=>{
  const w=worker(deep,null,null,true);
  for(let i=0;i<27;i++)await visit(w,'https://site'+i+'.test/');
  assert.equal(w.state.cleanupProbeState.recent.length,27);
  await vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
  assert.equal(w.state.cleanupProbeState.pending.length,27);
  for(const kind of ['pause','expired','scope']){
    const settings=structuredClone(w.state);
    if(kind==='pause') settings.paused=true;
    if(kind==='scope') settings.excludedSites=['site26.test'];
    if(kind==='expired') for(const entry of settings.cleanupProbeState.pending) entry.at=0;
    const next=worker(settings,null,null,true);
    let probes=0;
    next.context.chrome.scripting={executeScript:async()=>{probes++;return [];}};
    await visit(next,'https://site26.test/');
    assert.equal(probes,0);
    assert.equal(next.state.cleanupProbeState?.pending.length || 0,0);
  }
});
for (const count of [26,100,500,1000]) test('verifica '+count+' origens únicas em lotes de até 25, inclusive após reiniciar',async()=>{
  const tabs=Array.from({length:count},(_,i)=>({id:i+1,url:'https://site'+i+'.example/a'}));
  tabs.push({id:count+1,url:'https://site0.example/b'},{id:count+2,url:'https://keep.example/'},
    {id:count+3,url:'https://private.example/',incognito:true});
  const config={...deep,excludedSites:['keep.example']};
  const observed=new Set();
  let running=0,peak=0;
  const scripting={executeScript:async({args:[origin]})=>{
    peak=Math.max(peak,++running);
    await new Promise(resolve=>setImmediate(resolve));
    running--;
    observed.add(origin);
    return [{result:{indexedDB:false,cacheStorage:false,serviceWorkers:false,fileSystems:false}}];
  }};
  function setup(initial){
    const w=worker(initial,null,null,true);
    w.context.chrome.tabs.query=async()=>tabs;
    w.context.chrome.scripting=scripting;
    return w;
  }
  const w=setup(config);
  await w.context.SuperModuleHost.ready;
  await new Promise(resolve=>setImmediate(resolve));
  await vm.runInContext('SuperCleanup.clearQueue',w.context);
  assert.equal(w.state.cleanupProbeState.recent.length,count);
  await vm.runInContext('SuperCleanup.requestClear("manual")',w.context);
  assert.equal(peak,25);
  assert.equal(observed.size,count);
  assert.ok(w.state.cleanupReports.at(-1).items.every(i=>i.checked===count && i.unchecked===0));
  w.context.chrome.tabs.query=async()=>[];
  await vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
  assert.equal(w.state.cleanupProbeState.pending.length,count);
  observed.clear();peak=0;
  const next=setup(structuredClone(w.state));
  await next.context.SuperModuleHost.ready;
  await new Promise(resolve=>setImmediate(resolve));
  await vm.runInContext('SuperCleanup.clearQueue',next.context);
  assert.equal(peak,25);
  assert.equal(next.state.cleanupProbeState.pending.length,0);
  assert.ok(next.state.cleanupReports.at(-1).items.every(i=>i.revisited===count));
  assert.deepEqual(observed,new Set(tabs.slice(0,count).map(t=>new URL(t.url).origin)));
  assert.equal(next.calls.length,0);
});
test('limpeza profunda combina as inclusões e prioriza cada exclusão sem ampliar o alcance',()=>{
  const filters={...deep,historyCleanupMode:'include',includedHistorySites:['a.test','b.test','c.test'],
    cacheCleanupMode:'include',includedCacheSites:['b.test','c.test','d.test'],excludedSites:['b.test']};
  const steps=plain(R.cleanupSteps(filters));
  assert.deepEqual(steps.map(s=>s.type),['serviceWorkers','cacheStorage','indexedDB','fileSystems']);
  for(const step of steps) assert.deepEqual(step.options,{since:0,origins:['http://c.test','https://c.test']});
  assert.equal(R.cleanupSteps({...filters,excludedLocalStorageSites:['c.test']}).length,0);
  assert.equal(R.cleanupSteps({...filters,includedHistorySites:[]}).length,0);
  assert.throws(()=>R.cleanupSteps({...filters,excludedSites:null}));
  assert.equal(R.cleanupSteps({clearHistory:false}).length,0);
});
test('resíduos não passam em silêncio e a verificação não acessa origens protegidas ou privadas',async()=>{
  const w=worker({...deep,excludedSites:['keep.test']});
  w.context.chrome.tabs.query=async()=>[
    {id:1,url:'https://keep.test/'},{id:2,url:'https://probe.test/private'},
    {id:3,url:'https://private.test/',incognito:true},{id:4,url:'https://blocked.test/'}
  ];
  const probes=[];
  w.context.chrome.scripting={executeScript:async({target})=>{
    probes.push(target.tabId);
    if(target.tabId===4) throw Error('restricted');
    return [{result:{indexedDB:true,serviceWorkers:false,fileSystems:false,cacheStorage:false}}];
  }};
  await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")',w.context),/CleanupFailed/);
  assert.deepEqual(probes,[2,4]);
  const report=w.state.cleanupReports.at(-1);
  assert.equal(report.status,'partial');
  assert.equal(report.items.find(item=>item.type==='indexedDB').remaining,1);
  assert.ok(report.items.every(item=>item.checked===1 && item.unchecked===1));
  assert.doesNotMatch(JSON.stringify(report),/\.test|private/);
  assert.equal(w.state.lastClearTime,undefined);
});
test('sem abas acessíveis não inventa verificação nem amplia o filtro após falha',async()=>{
  const w=worker({...deep,excludedCacheSites:['keep.test']});
  await vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
  assert.ok(w.state.cleanupReports.at(-1).items.every(i=>i.checked===0));
  w.state.fail=true;
  await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")',w.context));
  assert.equal(w.calls.length,8);
  assert.ok(w.calls.every(call=>call.options.excludeOrigins.includes('https://keep.test')));
});
test('o cache do leitor é verificado e a ausência da API bloqueia a operação antes da primeira exclusão',async()=>{
  const w=worker({clearCache:true,clearReaderCache:true});
  await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")',w.context));
  assert.equal(w.calls.length,0);
  const deleted=[];
  w.context.caches={delete:async key=>{deleted.push(key);return true;},has:async()=>true};
  await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")',w.context));
  assert.deepEqual(deleted,['bookmark-map-public-v1']);
  assert.equal(w.state.cleanupReports.at(-1).status,'partial');
});
test('ao reativar a limpeza, restaura a pausa ainda válida e descarta a vencida', async () => {
  for (const active of [true,false]) {
    const when=Date.now()+(active?60000:-60000), alarms=[];
    const w=worker({paused:true,pauseUntil:new Date(when).toISOString()});
    w.context.chrome.alarms.create=(name,details)=>{if(name==='pause-resume') alarms.push(details.when);};
    await w.context.SuperModuleHost.ready;
    await vm.runInContext('SuperCleanup.clearQueue',w.context);
    assert.equal(w.state.paused,active);
    assert.deepEqual(alarms,active?[when]:[]);
  }
});
async function pauseFixture(when, beforeWrite, existing) {
  const w = worker({paused:!!when, pauseUntil:when ? new Date(when).toISOString() : null}, beforeWrite);
  const alarm = 'pause-resume';
  w.when = existing;
  Object.assign(w.context.chrome.alarms, {
    async create(name, details) { if (name === alarm) w.when = details.when; },
    async clear(name) { if (name === alarm) w.when = undefined; },
    async get(name) { if (name === alarm && w.when) return {scheduledTime:w.when}; },
  });
  w.send = message => new Promise(resolve => w.listeners.message(message, popupSender, resolve));
  await w.context.SuperModuleHost.ready;
  await vm.runInContext('SuperCleanup.clearQueue', w.context);
  return w;
}
test('falha ao retomar ou alterar uma pausa conserva o alarme da duração salva', async () => {
  const when = Date.now() + 3600000;
  const rejectPause = values => { if ('paused' in values) throw Error('disk'); };
  const w = await pauseFixture(when, rejectPause, when + 60000);
  assert.equal(w.when, when);
  for (const message of [{action:'resume'}, {action:'pause',duration:5}, {action:'pause',duration:0}]) {
    assert.equal((await w.send(message)).ok, false);
    assert.equal(w.when, when);
    assert.equal(w.state.paused, true);
    assert.equal(Date.parse(w.state.pauseUntil), when);
  }
  const idle = await pauseFixture(null, rejectPause, when);
  assert.equal(idle.when, undefined);
  assert.equal((await idle.send({action:'pause', duration:5})).ok, false);
  assert.equal(idle.when, undefined);
});
test('alarme consumido é reagendado se falhar a retomada automática', async () => {
  let reject = true;
  const w = await pauseFixture(Date.now()+600000, values => {
    if (reject && values.paused === false) throw Error('disk');
  });
  w.state.pauseUntil = new Date(Date.now()-1000).toISOString();
  const fire = async () => {
    w.when = undefined;
    w.listeners.alarm({name:'pause-resume'});
    await new Promise(resolve => setImmediate(resolve));
    await vm.runInContext('SuperCleanup.clearQueue', w.context);
  };
  await fire();
  assert.equal(w.state.paused, true);
  assert.ok(w.when > Date.now());
  reject = false;
  await fire();
  assert.equal(w.state.paused, false);
  assert.equal(w.when, undefined);
});
test('a recuperação do alarme não sobrescreve a próxima duração na fila', async () => {
  const w = await pauseFixture(Date.now()+600000, values => {
    if (values.paused === false) throw Error('disk');
  });
  const [failed, saved] = await Promise.all([w.send({action:'resume'}), w.send({action:'pause',duration:90})]);
  assert.equal(failed.ok, false);
  assert.equal(saved.ok, true);
  assert.equal(w.when, Date.parse(w.state.pauseUntil));
  assert.ok(w.when > Date.now()+3600000);
});
test('a limpeza automática só notifica falhas e respeita a preferência', async () => {
  for (const cleanupNotifications of [true, false]) {
    const w = worker({cleanupNotifications, fail:true, pendingClear:true});
    await assert.rejects(vm.runInContext('SuperCleanup.handleStartup()',w.context));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(w.notifications.length,Number(cleanupNotifications));
    if (cleanupNotifications) assert.match(w.notifications[0].options.message,/não foi concluída/);
  }
});
test('o worker serializa a preferência de notificações de janelas diferentes', async () => {
  let release, start;
  const stalled = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { start = resolve; });
  const writes = [];
  const w = worker({}, async values => {
    if (!Object.hasOwn(values, 'cleanupNotifications')) return;
    writes.push(values.cleanupNotifications);
    if (writes.length === 1) { start(); await stalled; }
  });
  const send = value => new Promise(resolve => w.listeners.message({action:'setCleanupNotifications', value}, popupSender, resolve));
  const first = send(false);
  await started;
  const second = send(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [false]);
  release();
  assert.deepEqual(plain(await Promise.all([first, second])), [{ok:true}, {ok:true}]);
  assert.deepEqual(writes, [false, true]);
  assert.equal(w.state.cleanupNotifications, true);
});
test('normaliza URLs, internacionalização e duplicados; rejeita esquemas e curingas', () => {
  assert.equal(R.normalizeDomain(' HTTPS://ExAmPle.com/path?q=1 '), 'example.com');
  assert.equal(R.normalizeDomain('https://ação.com'), 'xn--ao-siap.com');
  assert.deepEqual(plain(R.normalizeList(['example.com', 'https://EXAMPLE.com/x'])), ['example.com']);
  for (const bad of ['*.example.com', 'chrome://settings', 'file:///a', 'https://u:p@example.com', 'a b', '.example.com', 'https://']) assert.throws(() => R.normalizeDomain(bad));
});
test('lista legada de cookies não altera cache e localStorage sem exceções próprias', () => {
  const plan = plain(R.removalPlan({...defaults, clearCookies:true, clearCache:true, clearLocalStorage:true, excludedSites:['example.com']}));
  assert.deepEqual(plan, [
    {method:'remove', options:{since:0}, data:{history:true, cache:true, localStorage:true}},
    {method:'removeCookies', options:{since:0, excludeOrigins:['http://example.com', 'https://example.com']}}
  ]);
});
test('favoritos incluem subpastas opcionalmente e ignoram URLs incompatíveis', () => {
  const folder = {id:'1', title:'Sites', children:[{url:'https://example.com/a'}, {url:'http://example.com/b'}, {url:'javascript:alert(1)'}, {id:'2',title:'Subpasta',children:[{url:'https://www.example.org/x'}]}]};
  assert.deepEqual(plain(R.bookmarkDomains(folder, false)), {domains:['example.com'], skipped:1});
  assert.deepEqual(plain(R.bookmarkDomains(folder, true)), {domains:['example.com', 'www.example.org'], skipped:1});
  assert.deepEqual(plain(R.bookmarkFolders([{id:'0', children:[folder]}])), [{id:'1',label:'Sites'}, {id:'2', label:'Sites / Subpasta'}]);
});
test('lista inválida cancela a operação antes de qualquer exclusão', async () => {
  for (const excludedSites of [null, 'example.com', ['*.example.com']]) {
    const w = worker({excludedSites, clearCookies:true});
    await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")', w.context));
    assert.equal(w.calls.length, 0);
    assert.ok(w.state.lastClearErrorAt);
    assert.equal(w.state.lastClearTime, undefined);
  }
});
test('automação desativada, pausada ou com janela reaberta não exclui dados', async () => {
  for (const settings of [{enabled:false}, {paused:true}, {paused:true,pauseUntil:new Date(Date.now()+60000).toISOString()}, {windows:[{id:1}]}]) {
    const w = worker(settings);
    const result = await vm.runInContext('SuperCleanup.requestClear("exit")', w.context);
    assert.equal(result.cleared, false); assert.equal(w.calls.length, 0);
  }
});
test('módulo desligado ignora fechamento e reinício mesmo com limpeza pendente e cookies selecionados', async () => {
  const w = worker({'superModules:cleanup':false, clearCookies:true, clearLocalStorage:true,
    pendingSession:{id:'old'}, pendingClear:true, lastExitTime:123});
  w.listeners.removed(1);
  await w.context.SuperModuleHost.ready;
  await new Promise(resolve => setImmediate(resolve));
  const reopened = worker(plain(w.state));
  reopened.listeners.created({id:2, type:'normal'});
  reopened.listeners.startup();
  await reopened.context.SuperModuleHost.ready;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.calls.length + reopened.calls.length, 0);
  assert.equal(reopened.state.pendingSession.id, 'old');
});

test('desativar entre etapas preserva os dados de login e registra o que já foi apagado', async () => {
  for (const key of ['superModules:cleanup', 'enabled']) {
    const w = worker({clearCookies:true, clearLocalStorage:true}, update => {
      if (update.activeCleanupReport?.items.some(item => item.status === 'completed'))
        w.state[key] = false;
    });
    const result = await vm.runInContext('SuperCleanup.requestClear("startup")', w.context);
    assert.equal(result.cleared, false);
    assert.equal(w.calls.length, 1);
    assert.deepEqual(plain(w.calls[0].data), {history:true});
    const report = w.state.cleanupReports.at(-1);
    assert.equal(report.status, 'partial');
    assert.equal(report.items.find(item => item.type === 'cookies').status, 'skipped');
    assert.equal(w.state.activeCleanupReport, null);
  }
});

function confirmHistory(w,settings) {
  const expectedPlan = R.cleanupPlanToken(R.cleanupSteps(settings));
  return new Promise(resolve => w.listeners.message({action:'clearNow',settings,expectedPlan},popupSender,resolve));
}
test('histórico sem sites apaga somente visitas anteriores ao limite escolhido', async () => {
  for (const historyDays of [7,14,28]) {
    const settings = {...defaults,historyDays};
    const w = worker(settings);
    const ranges = [];
    w.context.chrome.history = {async deleteRange(range) { ranges.push(range); }};
    const start = Date.now();
    assert.equal((await confirmHistory(w,settings)).cleared,true);
    assert.equal(ranges.length,1);
    assert.equal(ranges[0].startTime,0);
    const boundary = ranges[0].endTime + historyDays * 86400000;
    assert.ok(boundary >= start && boundary <= Date.now());
    assert.deepEqual(w.calls,[]);
  }
});
test('histórico por site respeita origens, listas e revisitas durante a busca', async () => {
  const old = Date.now() - 40*86400000;
  const urls = ['https://a.test/path','http://a.test/','https://sub.a.test/','https://a.test:8080/',
    'https://a.test/new','https://a.test/mixed','file:///local','https://other.test/'];
  for (const mode of ['include','exclude']) {
    const settings = {...defaults,historyDays:30,historyCleanupMode:mode,[mode+'dHistorySites']:['a.test']};
    const w = worker(settings);
    const deleted = [];
    w.context.chrome.history = {
      async search(query) {
        assert.equal(query.startTime,0);
        assert.ok(query.maxResults>100);
        return urls.map(url=>({url,lastVisitTime:url.endsWith('new')?Date.now():old}));
      },
      async deleteRange() { assert.equal(mode,'exclude'); },
      async getVisits({url}) {
        return [{visitTime:old},...(url.endsWith('mixed')?[{visitTime:Date.now()}]:[])];
      },
      async deleteUrl({url}) { deleted.push(url); }
    };
    assert.equal((await confirmHistory(w,settings)).cleared,true);
    assert.deepEqual(deleted,mode==='include'?[urls[0],urls[1]]:[urls[2],urls[3],urls[7]]);
    assert.deepEqual(w.calls,[]);
    assert.doesNotMatch(JSON.stringify(w.state.cleanupReports),/a\.test|other\.test/);
  }
});
test('preservar por prazo mantém só visitas recentes da lista, inclusive em páginas revisitadas', async () => {
  for (const historyDays of [7,14,28]) {
    const now = Date.now(), day = 86400000;
    const recent = now - 2*day, old = now - 40*day;
    const keep = 'https://keep.test/page', other = 'https://other.test/page';
    const visits = new Map([[keep,[old,recent]], [other,[recent]]]);
    const w = worker({historyDays, excludedHistorySites:['keep.test'], pendingSession:{id:'test'}});
    w.context.chrome.history = {
      async search() { return [...visits.keys()].map(url=>({url,lastVisitTime:recent})); },
      async deleteUrl({url}) { visits.delete(url); },
      async deleteRange({startTime,endTime}) {
        assert.equal(startTime,0);
        assert.ok(endTime >= now-historyDays*day && endTime <= Date.now()-historyDays*day);
        for (const [url,times] of visits) visits.set(url,times.filter(time=>time>=endTime));
      }
    };
    await vm.runInContext('SuperCleanup.handleWindowRemoved(1)',w.context);
    assert.deepEqual([...visits],[[keep,[recent]]]);
    assert.equal(w.state.lastClearReason,'exit');
  }
});
test('histórico distingue falha total de exclusões parciais sem registrar URLs',async()=>{
  for (const failure of ['all','batch','next','range','skipped']) {
    const w = worker(failure === 'skipped'
      ? {historyDays:7, historyCleanupMode:'include', includedHistorySites:['private.test']}
      : {historyDays:7, excludedHistorySites:['keep.test']});
    const rows = Array.from({length:17}, (_,i)=>({url:'https://private.test/'+i,lastVisitTime:1}));
    w.context.chrome.history = {
      async search(){ return rows; },
      async getVisits({url}){ return [{visitTime:url===rows[0].url ? Date.now() : 1}]; },
      async deleteUrl({url}){
        if (failure==='all' || failure==='skipped' || (failure==='batch' && url===rows[1].url) ||
            (failure==='next' && url===rows[16].url)) throw Error('unavailable');
      },
      async deleteRange(){ throw Error('unavailable'); }
    };
    await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")',w.context),/CleanupFailed/);
    const report = w.state.cleanupReports.at(-1);
    const expected = ['all','skipped'].includes(failure) ? 'failed' : 'partial';
    assert.equal(report.status,expected,failure);
    assert.equal(report.items[0].status,expected,failure);
    assert.doesNotMatch(JSON.stringify(report),/private\.test/);
  }
});
test('histórico automático aplica inclusão sem limite de idade e para ao reabrir a janela',async()=>{
  for (const reopen of [false,true]) {
    const w = worker({historyCleanupMode:'include',includedHistorySites:['a.test']});
    const deleted = [];
    w.context.chrome.history = {
      async search() {
        if (reopen) w.state.windows = [{id:2}];
        return [{url:'https://a.test/item'},{url:'https://b.test/item'}];
      },
      async deleteUrl({url}) { deleted.push(url); }
    };
    const run = vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
    if (reopen) await assert.rejects(run,/CleanupFailed/);
    else assert.equal((await run).cleared,true);
    assert.deepEqual(deleted,reopen ? [] : ['https://a.test/item']);
    assert.deepEqual(w.calls,[]);
  }
});
test('histórico nunca amplia a limpeza se o filtro estiver vazio, inválido, indisponível ou alterado',async()=>{
  assert.deepEqual(plain(R.cleanupSteps({...defaults,historyCleanupMode:'include'})),[]);
  for (const historyDays of [null,-1,1,'7',31]) assert.throws(()=>R.cleanupSteps({...defaults,historyDays}));
  const settings = {...defaults,excludedHistorySites:['keep.test']};
  const w = worker(settings);
  assert.equal((await confirmHistory(w,settings)).ok,false);
  w.context.chrome.history = {
    async search() { w.state.historyDays=7; return [{url:'https://other.test/'}]; },
    async deleteUrl() { w.calls.push('unexpected'); }
  };
  assert.equal((await confirmHistory(w,settings)).ok,false);
  assert.deepEqual(w.calls,[]);
});
test('limpeza manual funciona durante pausa e usa as exceções confirmadas', async () => {
  const w = worker({paused:true, enabled:false});
  const response = await new Promise(resolve => w.listeners.message({action:'clearNow', settings:{...defaults, clearCookies:true, excludedSites:['keep.example']}}, popupSender, resolve));
  assert.equal(response.ok, true); assert.equal(response.cleared, true);
  assert.deepEqual(plain(w.calls[1].options.excludeOrigins), ['http://keep.example','https://keep.example']);
  assert.equal(w.state.lastClearReason, 'manual'); assert.ok(w.state.lastClearTime);
});
test('falha parcial preserva sessão pendente e não registra sucesso; próxima abertura tenta de novo', async () => {
  const w = worker({clearCookies:true, pendingSession:{id:'old',markedAt:1}, failCookies:true});
  await assert.rejects(vm.runInContext('SuperCleanup.clearPendingSession("exit", {id:"old", markedAt:1})', w.context));
  assert.equal(w.state.pendingSession.id, 'old'); assert.equal(w.state.lastClearTime, undefined);
  w.state.failCookies = false;
  await vm.runInContext('SuperCleanup.handleStartup()', w.context);
  assert.equal(w.state.lastClearReason, 'startup'); assert.ok(w.state.lastClearTime);
  assert.notEqual(w.state.pendingSession.id, 'old');
});
test('snapshot manual inválido retorna erro ao popup', async () => {
  const w = worker();
  const response = await new Promise(resolve => w.listeners.message({action:'clearNow', settings:{excludedSites:['*.example.com']}}, popupSender, resolve));
  assert.equal(response.ok, false); assert.equal(w.calls.length, 0);
});
test('uma lista não confirma a seleção manual e não pode apagar o histórico padrão', async () => {
  const w = worker();
  const response = await new Promise(resolve => w.listeners.message({action:'clearNow', settings:[]}, popupSender, resolve));
  assert.equal(response.ok, false);
  assert.equal(w.calls.length, 0);
  assert.equal(w.state.lastClearTime, undefined);
});
test('pedidos manuais incompletos nunca herdam a exclusão de histórico', async () => {
  for (const settings of [{}, {excludedSites:[]}, {clearCache:'true'}, {clearCookies:true,clearHistory:1}]) {
    const w = worker();
    const reply = await new Promise(resolve => w.listeners.message({action:'clearNow',settings},popupSender,resolve));
    assert.equal(reply.ok,false);
    assert.equal(w.calls.length,0);
  }
  const w = worker();
  const reply = await new Promise(resolve => w.listeners.message({action:'clearNow',settings:{clearCache:true}},popupSender,resolve));
  assert.equal(reply.cleared,true);
  assert.deepEqual(plain(w.calls),[{method:'remove',options:{since:0},data:{cache:true}}]);
});

test('a seleção e o plano da confirmação manual devem concordar mesmo com preferências atuais iguais ao plano', async () => {
  const w = worker();
  const expectedPlan = R.cleanupPlanToken(R.cleanupSteps(defaults));
  const settings = {...defaults,clearHistory:false,clearCache:true};
  const reply = await new Promise(resolve => w.listeners.message({action:'clearNow',settings,expectedPlan}, popupSender, resolve));
  assert.equal(reply.error,'CleanupSettingsChanged');
  assert.equal(w.calls.length,0);
});

test('fechamento durante pausa não vira limpeza retroativa quando a pausa termina', async () => {
  const w = worker({pendingSession:{id:'paused-session'},paused:true,pauseUntil:new Date(Date.now()+60000).toISOString()});
  await vm.runInContext('SuperCleanup.handleWindowRemoved(7)',w.context);
  assert.equal(w.calls.length,0);
  const next = worker({...plain(w.state),pauseUntil:new Date(Date.now()-60000).toISOString()});
  await vm.runInContext('SuperCleanup.handleStartup()',next.context);
  assert.equal(next.calls.length,0);
  await vm.runInContext('SuperCleanup.handleWindowRemoved(8)',next.context);
  assert.equal(next.calls.length,1);
});
test('manifest preserva o ID fixo do Chromium e permissões da sincronização', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3); assert.equal(manifest.update_url, undefined);
  const {createPublicKey, createHash} = require('node:crypto');
  const der = Buffer.from(manifest.key, 'base64');
  assert.equal(createPublicKey({key:der, format:'der', type:'spki'}).asymmetricKeyType, 'rsa');
  const id = createHash('sha256').update(der).digest('hex').slice(0,32)
    .replace(/./g, digit => 'abcdefghijklmnop'[parseInt(digit,16)]);
  assert.equal(id, 'bejianggboeiagdnagiaanhngmapnbdh');
  assert.deepEqual(manifest.optional_permissions || [], []);
  for(const permission of ['bookmarks','identity','unlimitedStorage','tabGroups']) assert.ok(manifest.permissions.includes(permission));
  assert.deepEqual(manifest.host_permissions, ['http://*/*','https://*/*']);
  for (const file of ['background.js','popup.html','rules.js','popup.js','popup.css', ...Object.values(manifest.icons)]) assert.ok(fs.existsSync(path.join(base,file)), file);
});
test('regras de autoplay priorizam subdomínios específicos e respeitam desligamento', () => {
  const ctx=vm.createContext({URL});
  vm.runInContext(fs.readFileSync(path.join(base,'navigation-rules.js'),'utf8'),ctx);
  const S=ctx.SuperTools;
  const settings={enabled:true,globalBehavior:'block',siteSettings:{'example.com':'allow','video.example.com':'block'}};
  assert.equal(S.autoplayPolicy('www.example.com',settings).block,false);
  assert.equal(S.autoplayPolicy('video.example.com',settings).block,true);
  assert.equal(S.autoplayPolicy('notexample.com',settings).block,true);
  assert.equal(S.autoplayPolicy('video.example.com',{...settings,enabled:false}).block,false);
  assert.equal(S.normalizeHostname('https://EXAMPLE.com:8443/path'),'example.com');
  const guard=S.tabSettings({enabled:true,scope:'first'});
  assert.equal(S.protectsWindow(guard,2,1,2),false);
  assert.equal(S.protectsWindow(guard,1,1,2),true);
  assert.equal(S.protectsWindow(guard,2,1,1),true);
  assert.equal(S.isNewTab({url:'https://example.com/newtab/'}),false);
  assert.equal(S.isNewTab({url:'chrome://newtab/'}),true);
});
test('Nova guia personalizada é reconhecida sem confundir reservas ou páginas de outra extensão', () => {
  const ctx=vm.createContext({URL});
  vm.runInContext(fs.readFileSync(path.join(base,'navigation-rules.js'),'utf8'),ctx);
  const S=ctx.SuperTools;
  const dashboard='chrome-extension://super/newtab/index.html';
  assert.equal(S.isNewTab({url:dashboard},dashboard),true);
  assert.equal(S.isNewTab({url:dashboard+'?custom=1#settings'},dashboard),true);
  assert.equal(S.isNewTab({url:'chrome-extension://super/spare-tab.html'},dashboard),false);
  assert.equal(S.isNewTab({url:'chrome-extension://other/newtab/index.html'},dashboard),false);
  assert.equal(S.isNewTab({url:'https://example.com/newtab/index.html'},dashboard),false);
  assert.equal(S.isNewTab({url:dashboard,pendingUrl:'https://example.com'},dashboard),false);
});

test('cache e armazenamento local recebem listas independentes sem restringir histórico ou cookies', () => {
  const plan = plain(R.removalPlan({...defaults, clearCookies:true, clearCache:true, clearLocalStorage:true,
    excludedSites:['cookie.example'], excludedCacheSites:['assets.example:8443'], excludedLocalStorageSites:['app.example']}));
  assert.deepEqual(plan, [
    {method:'remove', options:{since:0}, data:{history:true}},
    {method:'remove', options:{since:0,excludeOrigins:['http://assets.example:8443','https://assets.example:8443']}, data:{cache:true}},
    {method:'remove', options:{since:0,excludeOrigins:['http://app.example','https://app.example']}, data:{localStorage:true}},
    {method:'removeCookies', options:{since:0,excludeOrigins:['http://cookie.example','https://cookie.example']}}
  ]);
});
test('novas listas inválidas cancelam toda a limpeza antes da primeira remoção', async () => {
  for (const key of ['excludedCacheSites','excludedLocalStorageSites']) for (const value of [null,'example.com',['*.example.com']]) {
    const w=worker({[key]:value, clearCache:true,clearLocalStorage:true});
    await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")',w.context));assert.equal(w.calls.length,0);
  }
});
test('snapshot manual aplica as novas exceções e preserva listas armazenadas quando omitidas', async () => {
  for(const includeLists of [false,true]) {
    const w=worker({excludedCacheSites:['stored-cache.example'],excludedLocalStorageSites:['stored-local.example']});
    const settings={...defaults,clearCache:true,clearLocalStorage:true};
    if(includeLists) Object.assign(settings,{excludedCacheSites:['manual-cache.example'],excludedLocalStorageSites:['manual-local.example']});
    const response=await new Promise(resolve=>w.listeners.message({action:'clearNow',settings},popupSender,resolve));
    assert.equal(response.ok,true);
    assert.deepEqual(plain(w.calls.find(call=>call.data.cache).options.excludeOrigins),[`http://${includeLists?'manual':'stored'}-cache.example`,`https://${includeLists?'manual':'stored'}-cache.example`]);
    assert.deepEqual(plain(w.calls.find(call=>call.data.localStorage).options.excludeOrigins),[`http://${includeLists?'manual':'stored'}-local.example`,`https://${includeLists?'manual':'stored'}-local.example`]);
  }
});

test('inclusão e exclusão são independentes por tipo e não restringem histórico/formulários',()=>{
  const plan=plain(R.removalPlan({clearHistory:true,clearDownloads:true,clearFormData:true,clearCookies:true,clearCache:true,clearLocalStorage:true,
    cookieCleanupMode:'include',includedSites:['only.example'],excludedSites:['old.example'],
    cacheCleanupMode:'exclude',excludedCacheSites:['keep.example'],includedCacheSites:['unused.example'],
    localStorageCleanupMode:'include',includedLocalStorageSites:['local.example:8443']}));
  assert.deepEqual(plan,[
    {method:'remove',options:{since:0},data:{history:true,downloads:true,formData:true}},
    {method:'remove',options:{since:0,excludeOrigins:['http://keep.example','https://keep.example']},data:{cache:true}},
    {method:'remove',options:{since:0,origins:['http://local.example:8443','https://local.example:8443']},data:{localStorage:true}},
    {method:'removeCookies',options:{since:0,origins:['http://only.example','https://only.example']}}
  ]);
  assert.ok(plan.every(operation=>!(operation.options.origins&&operation.options.excludeOrigins)));
});

test('inclusão vazia nunca vira limpeza global, para nenhum dos três tipos',()=>{
  for(const [type,flag] of [['cookies','clearCookies'],['cache','clearCache'],['localStorage','clearLocalStorage']]) {
    const filter=R.SITE_FILTERS[type];
    assert.deepEqual(plain(R.removalPlan({[flag]:true,[filter.modeKey]:'include',[filter.includeKey]:[]})),[]);
    assert.equal(R.removalOptions([],'include'),null);
    assert.equal(R.removalPlan({[flag]:true,[filter.modeKey]:'exclude'}).length,1);
  }
});

test('inclusão vazia não registra limpeza concluída e tipos ignorados não aparecem no relatório',async()=>{
  const w=worker({clearHistory:false,clearCookies:true,clearCache:true,clearLocalStorage:true,
    cookieCleanupMode:'include',cacheCleanupMode:'include',localStorageCleanupMode:'include'});
  const skipped=await vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
  assert.equal(skipped.cleared,false);assert.equal(w.calls.length,0);assert.equal(w.state.lastClearTime,undefined);
  w.state.clearHistory=true;
  const result=await vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
  assert.equal(result.cleared,true);assert.deepEqual(plain(w.state.lastClearTypeKeys),['history']);
  assert.deepEqual(plain(w.calls),[{method:'remove',options:{since:0},data:{history:true}}]);
});

test('modo corrompido e listas de inclusão inválidas interrompem antes da primeira exclusão',async()=>{
  for(const invalid of [{cookieCleanupMode:null},{cacheCleanupMode:'all'},{localStorageCleanupMode:true},
    {includedSites:['*.example.com']},{includedCacheSites:null},{includedLocalStorageSites:'example.com'}]) {
    const w=worker({...invalid,clearHistory:true});
    await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")',w.context));
    assert.equal(w.calls.length,0);assert.ok(w.state.lastClearErrorAt);
  }
});

test('snapshot confirmado usa inclusão mesmo quando a configuração armazenada é de exclusão',async()=>{
  const w=worker({excludedSites:['keep.example']});
  const settings={clearHistory:false,clearCookies:true,cookieCleanupMode:'include',includedSites:['target.example']};
  const response=await new Promise(resolve=>w.listeners.message({action:'clearNow',settings},popupSender,resolve));
  assert.equal(response.cleared,true);
  assert.deepEqual(plain(w.calls),[{method:'removeCookies',options:{since:0,origins:['http://target.example','https://target.example']}}]);
});

test('popup antigo que omite o modo não amplia uma inclusão já armazenada',async()=>{
  const w=worker({cookieCleanupMode:'include',includedSites:['target.example']});
  const response=await new Promise(resolve=>w.listeners.message({action:'clearNow',settings:{clearHistory:false,clearCookies:true,excludedSites:[]}},popupSender,resolve));
  assert.equal(response.cleared,true);
  assert.deepEqual(plain(w.calls[0].options),{since:0,origins:['http://target.example','https://target.example']});
});

test('relatório registra sucesso e falha por tipo sem guardar endereços ou mensagens da API', async () => {
  const w = worker({clearCookies: true, excludedSites: ['private.example'], failCookies: true});
  await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")', w.context), /CleanupFailed/);
  const [report] = w.state.cleanupReports;
  assert.equal(report.status, 'partial');
  assert.deepEqual(plain(report.items), [
    {type: 'history', status: 'completed'},
    {type: 'cookies', status: 'failed', scope: 'exclude'}
  ]);
  assert.equal(w.state.activeCleanupReport, null);
  assert.doesNotMatch(JSON.stringify(report), /private\.example|simulated API|simulated cookie/);
});

test('worker recupera relatório interrompido e descarta relatórios antigos sem repetir limpeza só para gerar um resultado', async () => {
  const w = worker({
    cleanupReports: [{id: 'expired', startedAt: Date.now() - 8 * 86400000}],
    activeCleanupReport: {id: 'interrupted', status: 'running', startedAt: Date.now(),
      items: [{type: 'history', status: 'completed'}, {type: 'cache', status: 'running'}, {type: 'cookies', status: 'pending'}]}
  });
  await vm.runInContext('SuperCleanup.queueCleanup(SuperCleanup.reconcileCleanupReports)', w.context);
  const [report] = w.state.cleanupReports;
  assert.equal(w.state.cleanupReports.length, 1);
  assert.equal(report.status, 'unknown');
  assert.deepEqual(Array.from(report.items, item => item.status), ['completed', 'unknown', 'pending']);
  assert.equal(w.calls.length, 0);
});

test('comprovante anterior independe do relatório mais recente e impede repetir uma sessão concluída', async () => {
  const w = worker({clearCookies: true, pendingSession: {id: 'old', markedAt: 1}});
  await vm.runInContext('SuperCleanup.requestClear("exit", {sessionId: "old"})', w.context);
  assert.equal(w.state.completedCleanupSession.id, 'old');
  await vm.runInContext('SuperCleanup.requestClear("manual")', w.context);
  assert.equal(w.state.cleanupReports.at(-1).trigger, 'manual');
  w.calls.length = 0;
  await vm.runInContext('SuperCleanup.handleStartup()', w.context);
  assert.equal(w.calls.length, 0);
  assert.notEqual(w.state.pendingSession.id, 'old');
});

test('prévia desatualizada exige outra confirmação antes de qualquer chamada de limpeza', async () => {
  const initial = {...defaults, clearCookies: true, excludedSites: ['old.example']};
  const expectedPlan = R.cleanupPlanToken(R.cleanupSteps(initial));
  const w = worker({...initial, excludedSites: ['new.example']});
  const result = await new Promise(resolve =>
    w.listeners.message({action: 'clearNow', settings: initial, expectedPlan}, popupSender, resolve));
  assert.equal(result.ok, false);
  assert.equal(result.error, 'CleanupSettingsChanged');
  assert.equal(w.calls.length, 0);
});

test('migração remove dados da verificação de login e preserva o relatório e as exclusões', async () => {
  const report = {id: 'old', trigger: 'exit', startedAt: Date.now(), status: 'completed',
    items: [{type: 'cookies', status: 'completed', scope: 'exclude'}]};
  const receipt = {id: 'session', clearedAt: Date.now()};
  const w = worker({cleanupReports: [{...report, protectedServices: ['gmail'], loginChecks: {gmail: 'kept'}}],
    excludedSites: ['google.com'], completedCleanupSession: receipt});
  await vm.runInContext('SuperCleanup.queueCleanup(SuperCleanup.reconcileCleanupReports)', w.context);
  assert.deepEqual(JSON.parse(JSON.stringify(w.state.cleanupReports)), [report]);
  assert.deepEqual(w.state.excludedSites, ['google.com']);
  assert.deepEqual(w.state.completedCleanupSession, receipt);
});

test('saídas duplicadas, inclusive após reinício do worker, só consomem uma sessão', async () => {
  const w = worker({pendingSession:{id:'session-1946',markedAt:12}});
  await w.context.SuperModuleHost.ready;
  await Promise.all([1, 2].map(() => vm.runInContext('SuperCleanup.handleWindowRemoved(8)', w.context)));
  assert.equal(w.calls.length, 1);
  const restarted = worker(plain(w.state));
  await restarted.context.SuperModuleHost.ready;
  await vm.runInContext('SuperCleanup.handleWindowRemoved(8)', restarted.context);
  assert.equal(restarted.calls.length, 0);
  await vm.runInContext('SuperCleanup.handleWindowCreated({id:9,type:"normal"})', restarted.context);
  await vm.runInContext('SuperCleanup.handleWindowRemoved(9)', restarted.context);
  assert.equal(restarted.calls.length, 1);
});

test('sem a API de cookies não inicia nem a etapa global do plano', async () => {
  const w = worker({clearCookies:true, excludedSites:['sub.example.org']});
  delete w.context.chrome.browsingData.removeCookies;
  await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")', w.context));
  assert.equal(w.calls.length, 0);
  assert.equal(w.state.cleanupReports.at(-1).status, 'blocked');
});

test('a limpeza concluída não notifica e descarta recibos de versões anteriores', async () => {
  const w = worker({pendingClear:true,lastExitTime:123,pendingClearNotification:{id:'old'}});
  await vm.runInContext('SuperCleanup.handleStartup()', w.context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.state.successfulClearCount, 1);
  assert.equal(w.state.pendingClearNotification,null);
  assert.equal(w.notifications.length,0);
});

test('mudança do filtro automático durante a preparação bloqueia a remoção', async () => {
  const w = worker({clearCookies:true}, update=>{
    if (update.activeCleanupReport) w.state.excludedSites=['changed.example'];
  });
  await assert.rejects(vm.runInContext('SuperCleanup.requestClear("exit")', w.context), /CleanupSettingsChanged/);
  assert.equal(w.calls.length,0);
  assert.equal(w.state.activeCleanupReport,null);
});

test('janela temporária aguarda a remoção e fecha sem criar outra sessão', async () => {
  const w = worker({windows:[{id:1}],pendingSession:{id:'active'}});
  await w.context.SuperModuleHost.ready;
  const tick = () => new Promise(resolve=>setImmediate(resolve));
  const order = [];
  let finish;
  w.context.chrome.windows.create = async options => {
    order.push(options.state);
    const popup = {type:'popup',id:50};
    w.state.windows.push(popup);
    w.listeners.created(popup);
    w.listeners.connect({name:'cleanup-exit',sender:{url:options.url},onDisconnect:{addListener(){}},
      disconnect(){
        order.push('close');
        w.state.windows = [];
        w.listeners.tabRemoved(44,{isWindowClosing:true,windowId:50});
        w.listeners.removed(50);
      }});
    return popup;
  };
  w.context.chrome.browsingData.remove = async () => {
    order.push('start');
    await new Promise(resolve=>{finish=resolve;});
    order.push('done');
  };
  for (const tab of [1,2]) w.listeners.tabRemoved(tab,{isWindowClosing:true,windowId:1});
  await tick();
  assert.deepEqual(order,['minimized']);
  w.state.windows = [{id:50}];
  w.listeners.removed(1);
  await tick();
  assert.deepEqual(order,['minimized','start']);
  finish();
  await tick();
  assert.deepEqual(order,['minimized','start','done','close']);
  assert.equal(w.state.pendingSession,null);
  assert.equal(w.state.completedCleanupSession.id,'active');
  assert.equal(w.notifications.length,0);
});

test('janela temporária respeita pausa e outras janelas, e sua falha não bloqueia a saída',async()=>{
  for (const extra of [{paused:true},{windows:[{id:1},{id:2}]},{}]) {
    const w = worker({pendingSession:{id:'active'},windows:[{id:1}],...extra});
    await w.context.SuperModuleHost.ready;
    let attempted = false;
    w.context.chrome.windows.create = async()=>{attempted=true;throw Error('shutdown');};
    w.listeners.tabRemoved(1,{isWindowClosing:true,windowId:1});
    await new Promise(resolve=>setImmediate(resolve));
    w.state.windows = w.state.windows.slice(1);
    w.listeners.removed(1);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(attempted,!extra.paused && !extra.windows);
    assert.equal(w.calls.length,attempted ? 1 : 0);
  }
});

test('evento de fechamento só limpa na última janela e não repete ao iniciar', async () => {
  const w = worker({windows:[{id:2}], pendingSession:{id:'active'}});
  await w.context.SuperModuleHost.ready;
  w.listeners.removed(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.calls.length, 0);
  assert.equal(w.state.pendingSession.id, 'active');
  w.state.windows = [];
  w.listeners.removed(2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.calls.length, 1);
  assert.equal(w.state.lastClearReason, 'exit');
  assert.equal(w.state.pendingSession, null);
  assert.equal(w.notifications.length, 0);
  const reopened = worker(plain(w.state));
  await reopened.context.SuperModuleHost.ready;
  reopened.listeners.startup();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reopened.calls.length, 0);
});

test('janelas criadas antes de startup só recuperam uma saída incompleta', async () => {
  for (const interrupted of [false, true]) {
    const previous = worker({pendingSession:{id:'previous'}});
    if (!interrupted) {
      await vm.runInContext('SuperCleanup.handleWindowRemoved(1)', previous.context);
      assert.equal(previous.state.lastClearReason, 'exit');
    }
    const w = worker(plain(previous.state));
    await w.context.SuperModuleHost.ready;
    w.listeners.created({id:2,type:'normal'});
    w.listeners.created({id:3,type:'normal'});
    w.listeners.startup();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(w.calls.length, interrupted ? 1 : 0);
    assert.equal(w.state.completedCleanupSession.id, 'previous');
    assert.equal(w.notifications.length, 0);
    const current = w.state.pendingSession.id;
    assert.notEqual(current, 'previous');
    w.state.windows = [{id:3}];
    await vm.runInContext('SuperCleanup.handleWindowRemoved(2)', w.context);
    assert.equal(w.state.pendingSession.id, current);
    w.state.windows = [];
    await vm.runInContext('SuperCleanup.handleWindowRemoved(3)', w.context);
    assert.equal(w.state.completedCleanupSession.id, current);
    assert.equal(w.state.lastClearReason, 'exit');
    assert.equal(w.calls.length, interrupted ? 2 : 1);
  }
});

test('duas entregas de startup não consomem a sessão nova', async () => {
  const w=worker({pendingSession:{id:'before',markedAt:10}});
  await w.context.SuperModuleHost.ready;
  w.listeners.startup();
  w.listeners.startup();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(w.calls.length,1);
  assert.equal(w.state.completedCleanupSession.id,'before');
  assert.ok(w.state.pendingSession.id);
  assert.notEqual(w.state.pendingSession.id,'before');
});

test('atualização preserva os dados da sessão anterior e preferências válidas', async () => {
  const w=worker({pendingSession:{id:'before',markedAt:10},enabled:false,clearHistory:false,historyDays:30,excludedSites:['kept.example']});
  await w.context.SuperModuleHost.ready;
  w.listeners.installed({reason:'update'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(w.state.pendingSession.id,'before');
  assert.equal(w.state.enabled,false);
  assert.equal(w.state.clearHistory,false);
  assert.equal(w.state.historyDays,28);
  assert.deepEqual(w.state.excludedSites,['kept.example']);
  assert.equal(w.calls.length,0);
});

test('a limpeza manual não duplica avisos do popup no sistema', async () => {
  const w = worker();
  await vm.runInContext('SuperCleanup.requestClear("manual")',w.context);
  w.state.fail = true;
  await assert.rejects(vm.runInContext('SuperCleanup.requestClear("manual")',w.context));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(w.notifications.length,0);
});

test('somente o popup ou a página de opções desta extensão pode solicitar limpeza ou alterar a automação', async () => {
  const w = worker();
  await w.context.SuperModuleHost.ready;
  const invalid = [undefined, {}, {id:'test'}, {id:'other', url:popupSender.url},
    {id:'test',url:'https://site.example/'}, {id:'test',url:'chrome-extension://test/newtab/index.html'},
    {id:'test',url:'chrome-extension://test/popup.html.other'},
    {id:'test',url:'chrome-extension://test/options.html.other'}, {id:'other',url:'chrome-extension://test/options.html'}];
  for (const sender of invalid) for (const action of ['pause','resume','clearNow','setCleanupNotifications']) {
    const accepted = w.listeners.message({action, settings:defaults, value:false}, sender, () => assert.fail('unexpected response'));
    assert.equal(accepted, undefined);
  }
  assert.equal(w.calls.length,0);
  const result = await new Promise(resolve => w.listeners.message(
    {action:'setCleanupNotifications', value:false}, {...popupSender,url:popupSender.url+'#modules'}, resolve));
  assert.equal(result.ok, true);
  assert.equal(w.state.cleanupNotifications, false);
  const options = await new Promise(resolve => w.listeners.message(
    {action:'setCleanupNotifications', value:true}, {id:'test',url:'chrome-extension://test/options.html?section=cleanup#/'}, resolve));
  assert.equal(options.ok, true);
  assert.equal(w.state.cleanupNotifications, true);
});

test('acompanha novos domínios em segundo plano por pasta, subpastas e destino', async () => {
  const direct = 'cleanupWatch:excludedSites', recursive = 'cleanupWatch:includedCacheSites';
  const folder = {id:'1',title:'Sites',children:[{url:'https://old.test'}]};
  const tree = [{id:'0',children:[folder]}];
  const watch = {id:'1',label:'Sites',seen:['old.test'],recursive:false};
  let changed, scan;
  const w = worker({[direct]:watch,[recursive]:{...watch,recursive:true},excludedSites:['manual.test']},
    undefined,{getTree:async()=>tree,onCreated:{addListener(fn){changed=fn;}}});
  await w.context.SuperModuleHost.ready;
  await vm.runInContext('SuperCleanup.clearQueue',w.context);
  w.context.setTimeout = fn => {scan=fn;return 1;};
  async function update() {
    changed();
    await new Promise(resolve=>setImmediate(resolve));
    scan();
    await vm.runInContext('SuperCleanup.clearQueue',w.context);
  }
  folder.children.push({url:'https://new.test/a'},{url:'https://new.test/b'},{url:'file:///local'},
    {id:'2',title:'Sub',children:[{url:'https://nested.test'}]});
  await update();
  assert.deepEqual(plain(w.state.excludedSites),['manual.test','new.test']);
  assert.deepEqual(plain(w.state.includedCacheSites),['nested.test','new.test']);
  w.state.excludedSites = ['manual.test'];
  folder.children.push({url:'https://another.test'});
  await update();
  assert.deepEqual(plain(w.state.excludedSites),['another.test','manual.test']);
  tree[0].children = [];
  await update();
  assert.equal(w.state[direct].missing,true);
  assert.deepEqual(plain(w.state.excludedSites),['another.test','manual.test']);
});

test('espelho acompanha a pasta nas quatro listas, preserva pastas ausentes e aceita pasta vazia',async()=>{
  const keys = Object.values(R.SITE_FILTERS).map(item=>item.excludeKey);
  const initial = {includedSites:['untouched.test']};
  for (const key of keys) {
    initial[key] = ['extra.test'];
    initial['cleanupWatch:'+key] = {id:null,route:['title:Barra'],mirror:true,recursive:true,seen:[]};
  }
  const folder = {id:'1',title:'Barra',children:[{url:'https://one.test'},{url:'https://one.test/other'},
    {id:'2',title:'Sub',children:[{url:'https://two.test'}]}]};
  const root = {id:'0',children:[folder]};
  let changed,scan;
  const w = worker(initial,undefined,{getTree:async()=>[root],onRemoved:{addListener(fn){changed=fn;}}});
  await w.context.SuperModuleHost.ready;
  await vm.runInContext('SuperCleanup.clearQueue',w.context);
  w.context.setTimeout = fn=>{scan=fn;return 1};
  const check = expected=>{
    for (const key of keys) assert.deepEqual(plain(w.state[key]),expected);
    assert.deepEqual(w.state.includedSites,['untouched.test']);
  };
  async function refresh(){
    changed(); await new Promise(resolve=>setImmediate(resolve)); scan();
    await vm.runInContext('SuperCleanup.clearQueue',w.context);
  }
  check(['one.test','two.test']);
  folder.children.shift();
  await refresh(); check(['one.test','two.test']);
  folder.children.shift();
  await refresh(); check(['two.test']);
  root.children=[];
  await refresh(); check(['two.test']);
  assert.equal(w.state['cleanupWatch:excludedSites'].missing,true);
  root.children=[folder]; folder.children=[];
  await refresh(); check([]);
  folder.children.push({url:'https://after.test'});
  await refresh(); check(['after.test']);
});
test('atualiza o espelho antes de limpar mesmo com evento de favoritos ainda pendente',async()=>{
  const key='cleanupWatch:excludedCacheSites';
  const folder={id:'77',title:'Sites',children:[{url:'https://first.test'}]};
  const w=worker({clearCache:true,clearHistory:false,[key]:{id:'77',mirror:true,recursive:true,seen:[]}},
    undefined,{getTree:async()=>[{id:'0',children:[folder]}]});
  await w.context.SuperModuleHost.ready;
  await vm.runInContext('SuperCleanup.clearQueue',w.context);
  folder.children.push({url:'https://last.test'});
  await vm.runInContext('SuperCleanup.requestClear("exit")',w.context);
  assert.ok(w.calls[0].options.excludeOrigins.includes('https://last.test'));
});
test('uma pasta recebida depois da configuração acompanha somente novos domínios',async()=>{
  const key='cleanupWatch:excludedSites';
  const folder={id:'77',title:'Pasta',children:[{url:'https://before.test'}]};
  let created,scan;
  const w=worker({[key]:{id:null,route:['title:Pasta'],seen:[],missing:true,recursive:true}},undefined,{
    getTree:async()=>[{id:'0',children:[folder]}],onCreated:{addListener(fn){created=fn;}}
  });
  await w.context.SuperModuleHost.ready;
  await vm.runInContext('SuperCleanup.clearQueue',w.context);
  assert.equal(w.state[key].id,'77');
  assert.deepEqual(plain(w.state.excludedSites),[]);
  w.context.setTimeout=fn=>{scan=fn;return 1};
  folder.children.push({url:'https://after.test'});
  created();await new Promise(resolve=>setImmediate(resolve));
  scan();await vm.runInContext('SuperCleanup.clearQueue',w.context);
  assert.deepEqual(plain(w.state.excludedSites),['after.test']);
});
