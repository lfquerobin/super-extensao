const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const { fingerprint } = require('../sync/engine/crypto.cjs');
function boot(config = {}) {
  const calls = [], store = { 'superSync:accountsLocked': null, 'superSync:oauthClients': { googleClientId: 'client' } };
  const session = config.session || {};
  let clickNotification;
  const account = id => {
    const data = { type: 'google-drive', localRoot: id === 'a' ? '1' : '2', bookmark_file: 'bookmarks.xbel', refreshToken: 'private', strategy: 'default', enabled: true };
    return { id, data, getData: () => data, async setData(change) { Object.assign(data, change); }, async latest() { return {...data}; }, async legacy() {return {cache:{},mapping:{}};} };
  };
  const accounts = { a: account('a'), b: account('b') };
  const get = async keys => typeof keys === 'string' ? { [keys]: store[keys] } : { ...keys, ...Object.fromEntries(Object.keys(keys).filter(key => key in store).map(key => [key, store[key]])) };
  const chrome = { storage: { local: { get, async set(values) { Object.assign(store, values); } } }, bookmarks: { async getSubTree(id) { return [{ id, title: '', children: [] }]; }, async get(id) { return [{ id, title: '', children: [] }]; } } };
  chrome.storage.session = {
    async get(key) { return {[key]:session[key]}; },
    async set(values) { Object.assign(session, values); },
    async remove(key) { delete session[key]; },
  };
  chrome.runtime = {getURL: path => `chrome-extension://test/${path}`};
  chrome.tabs = {async create({url}) { calls.push(['open', url]); }};
  chrome.notifications = {
    onClicked:{addListener(fn) { clickNotification = fn; }},
    async create(id, options) { calls.push(['failure-notice', id, options]); },
    async clear(id) { calls.push(['clear-notice', id]); },
  };
  const browser = { storage: { local: { get } }, tabs: { getCurrent: async () => ({}) } };
  class Controller {
    start(initialize) { const ready=initialize(); return ()=>ready; }
    constructor() { this.enabled = true; }
    async syncAccount(id) { calls.push(['legacy', id]); return config.legacyOutcome?.(id); }
    async checkAccount(id) { calls.push(['legacy-check', id]); }
    async scheduleSync(id) { calls.push(['schedule', id]); }
    async scheduleCheck(id) { calls.push(['schedule-check', id]); }
    async cancelSync(id, keepEnabled) {
      calls.push(['legacy-cancel', id]);
      await accounts[id].setData({scheduled:false, checkScheduled:false, ...(!keepEnabled ? {enabled:false} : {})});
    }
    async getUnlocked() { return !store['superSync:accountsLocked']; }
    async unlock() { store['superSync:accountsLocked'] = null; }
    _isRequest(data) { return data?.channel === 'super-sync' && data.type === 'syncAccount'; }
    async onLoad() {}
    async updateStatus() {}
    async clearPendingNotification() {}
    async showPendingNotification(account) { calls.push(['notice', account.id]); }
    async onchange() {}
  }
  const dependencies = {
    './drive-diagnostics.cjs':require('../sync/engine/drive-diagnostics.cjs'),
    './authorize.cjs':{...require('../sync/engine/authorize.cjs'),authorizeDrive:config.authorize},
    './controller.cjs':{service:()=>({controller:new Controller(),profiles:{reconnectDrive:config.reconnect},accounts:{get:async id=>accounts[id],getAllAccounts:async()=>Object.values(accounts)}})},
    './logger.cjs':{logger:{log(value){calls.push(['log',value]);}}},
    './tabs.cjs':{createTabResource:()=>({})},
    '../source/catalog.cjs':{i18n:{setLocales(){},async load(){}}},
    '../source/messages': { uiMessages: { SyncLocalFolderMissing:{en:'Choose folder'}, SyncSettingsConflict:{'pt-BR':'Conflito de preferência'}, SyncGoogleAuthorizationRequired:{en:'Check access'}, SyncConflict: { 'pt-BR': 'Conflito seguro' }, SyncGoogleNetworkFailed: { 'pt-BR': 'Falha de conexão' },
      SyncFailureNoticeTitle: {'pt-BR':'Falha na sincronização'}, SyncFailureNoticeBody: {'pt-BR':'Abra a sincronização.'},
    }, requestStageMessages: { oauth: { 'pt-BR': 'autenticação', en: 'authentication' } } },
    './crypto.cjs': { fingerprint },
    './settings-state.cjs': {...require('../sync/engine/settings-state.cjs')},
    './settings-merge.cjs': {...require('../sync/engine/settings-merge.cjs')},
    './settings-profiles.cjs': {...require('../sync/engine/settings-profiles.cjs')},
    './map-settings.cjs': {...require('../sync/engine/map-settings.cjs')},
    '../providers.cjs': require('../sync/providers.cjs'),
    './git': { createGitClient: () => ({}) },
    './runner.cjs': { ...require('../sync/engine/runner.cjs'), async synchronize(input) { calls.push(['own', input.id, input.profile.strategy, input.dryRun]); await input.validate(); return config.execute ? config.execute(input) : { local: 0, server: 0 }; } },
  };
  for (const value of Object.values(dependencies)) value.__esModule = true;
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(require.resolve('../sync/engine/background-entry.js'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(source, { exports, require: name => { if (!dependencies[name]) throw Error(name); return dependencies[name]; }, chrome, setInterval, clearInterval, setTimeout, clearTimeout, AbortController, console, SuperPreferences: { locale: { get: async () => 'pt-BR', watch() {} } } });
  return { controller: exports.controller, accounts, store, calls, clickNotification, area:chrome.storage.local };
}
test('startup reads pending flags independently of sealed backups and respects paused journals',async()=>{
  const f=boot();
  f.store['superSync:engine[a]']={base:{$sealedCredentials:'unreadable'},journal:{paused:true}};
  f.store['superSync:engine[b]']={journal:{paused:false}};
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.accounts.a.data.scheduled,undefined);
  assert.equal(f.accounts.b.data.scheduled,true);
});
test('a failed status write clears the busy flag without replaying the remote operation',async()=>{
  const f=boot();
  await new Promise(resolve=>setImmediate(resolve));
  const account=f.accounts.a, save=account.setData.bind(account);
  let finishes=0;
  account.setData=async change=>{
    if(change.syncing===false && ++finishes===1) throw Error('storage busy');
    await save(change);
  };
  await f.controller.syncAccount('a');
  assert.equal(finishes,2);
  assert.equal(account.data.syncing,false);
  assert.equal(f.calls.filter(([name])=>name==='own').length,1);
});
test('a transient mapping read failure does not lose a removed bookmark',async()=>{
  const f=boot();
  await new Promise(resolve=>setImmediate(resolve));
  const get=f.area.get, key='superSync:engine[a]';
  f.store[key]={mapping:{deleted:'remote'}};
  let reads=0;
  f.area.get=async keys=>{
    if(keys===key && ++reads===1) throw Error('storage busy');
    return get(keys);
  };
  const scheduled=[];
  f.controller.scheduleSyncOrCheck=account=>scheduled.push(account.id);
  await f.controller.onchange('deleted',{});
  await new Promise(resolve=>setTimeout(resolve,400));
  assert.equal(reads,2);
  assert.deepEqual(scheduled,['a']);
});
test('failed real syncs notify once per profile until success, including across a worker restart', async () => {
  const session = {};
  let fails = true;
  const config = {session, legacyOutcome: () => fails ? 'failure' : 'success', async execute() {
    if (fails) throw Object.assign(Error('private remote URL'), {code:'SyncConflict'});
    return {local:0, server:0};
  }};
  let f = boot(config);
  f.accounts.b.data.type = 'git';
  await f.controller.checkAccount('a');
  assert.equal(f.calls.filter(([type]) => type === 'failure-notice').length, 0);
  await f.controller.syncAccount('a');
  await f.controller.syncAccount('a');
  await f.controller.syncAccount('b');
  const notices = f.calls.filter(([type]) => type === 'failure-notice');
  assert.equal(notices.length, 2);
  assert.match(notices[0][2].title, /Google Drive/);
  assert.match(notices[1][2].title, /Git/);
  assert.doesNotMatch(JSON.stringify(notices), /private remote URL|Conflito seguro/);
  await f.clickNotification(notices[0][1]);
  assert.ok(f.calls.some(([type,url]) => type === 'open' && url.endsWith('sync/html/options.html#/')));

  f = boot(config);
  await f.controller.syncAccount('a');
  assert.equal(f.calls.filter(([type]) => type === 'failure-notice').length, 0);
  fails = false;
  await f.controller.syncAccount('a');
  fails = true;
  await f.controller.syncAccount('a');
  assert.equal(f.calls.filter(([type]) => type === 'failure-notice').length, 1);
});
test('cancel before recovery starts keeps backups and prevents rescheduling on unlock', async () => {
  const f = boot();
  await new Promise(resolve => setImmediate(resolve));
  f.store['superSync:engine[a]'] = { schema:1, journal:{stage:'apply'}, backups:['snapshot'] };
  f.accounts.a.data.scheduled = true;
  await f.controller.cancelSync('a', true);
  await f.controller.unlock();
  assert.equal(f.accounts.a.data.scheduled, false);
  assert.equal(f.accounts.a.data.enabled, true);
  assert.equal(f.store['superSync:engine[a]'].journal.paused, true);
  assert.deepEqual(f.store['superSync:engine[a]'].backups, ['snapshot']);
});
test('cancelled syncs do not post a failure notification', async () => {
  const f = boot({execute: async () => { throw Object.assign(Error('cancelled'), {code:'SyncCancelled'}); }});
  await f.controller.syncAccount('a');
  assert.equal(f.calls.filter(([type]) => type === 'failure-notice').length, 0);
});
test('Git, Drive and tabs share the same native execution queue', async () => {
  const f = boot();
  await f.controller.syncAccount('a');
  assert.ok(f.calls.some(([type, id]) => type === 'own' && id === 'a'));
  assert.equal(f.accounts.a.data.syncEngine, 'super-drive-v1');
  assert.equal(f.accounts.a.data.syncing, false);
  f.accounts.b.data.type = 'git'; await f.controller.syncAccount('b');
  assert.equal(f.accounts.b.data.syncEngine, 'super-git-v1');
  f.accounts.b.data.localRoot = 'tabs'; await f.controller.syncAccount('b');
  assert.equal(f.calls.filter(([type]) => type === 'own').length, 3);
});
test('locked profiles never execute; directional actions reach the same core and conflicts become localized status', async () => {
  const f = boot({ execute: async () => { throw Object.assign(Error('hidden detail'), { code: 'SyncConflict' }); } });
  f.store['superSync:accountsLocked'] = 'locked'; await f.controller.syncAccount('a'); assert.equal(f.calls.length, 0);
  f.store['superSync:accountsLocked'] = null; await f.controller.syncAccount('a', 'overwrite');
  assert.equal(f.calls.find(([type]) => type === 'own')[2], 'overwrite');
  assert.equal(f.accounts.a.data.error, 'Conflito seguro');
  assert.equal(f.accounts.a.data.syncing, false);
});
test('settings status includes only known category labels', async () => {
  for (const [category,detail,label] of [['newtab','tasks','Nova guia (tarefas)'],['vpn','server','VPN (última seleção de servidor)'],['newtab','private-task','Nova guia']]) {
    const f = boot({execute:async()=>{throw Object.assign(Error('hidden'),{code:'SyncSettingsConflict',category,detail});}});
    await f.controller.syncAccount('a');
    assert.equal(f.accounts.a.data.error,label+' — Conflito de preferência');
  }
  for (const readingReason of ['name','private/repo']) {
    const f = boot({execute:async()=>{throw Object.assign(Error('hidden'),{code:'SyncSettingsConflict',category:'reading',readingReason});}});
    await f.controller.syncAccount('a');
    assert.equal(f.accounts.a.data.error,'Progresso de leitura'+(readingReason==='name'?' (nome do repositório)':'')+' — Conflito de preferência');
  }
  for (const category of ['reading','private/repo']) {
    const f = boot({execute:async()=>{throw Object.assign(Error('hidden'),{code:'SyncSettingsConflict',category});}});
    await f.controller.syncAccount('a');
    assert.equal(f.accounts.a.data.error,(category==='reading'?'Progresso de leitura — ':'')+'Conflito de preferência');
  }
});
test('own runs are serialized, duplicate requests share execution and cancellation reaches the running signal', async () => {
  let began, release;
  const started = new Promise(resolve => { began = resolve; });
  const hold = new Promise(resolve => { release = resolve; });
  let input;
  const f = boot({ execute: async args => { if (args.id === 'a') { input = args; began(); await hold; } return { local: 0, server: 0 }; } });
  const first = f.controller.syncAccount('a'); await started;
  const duplicate = f.controller.syncAccount('a'), second = f.controller.syncAccount('b');
  await f.controller.cancelSync('a', true); assert.equal(input.signal.aborted, true);
  await assert.rejects(() => f.controller.resetOwnSync('a'), /SyncProfileBusy/);
  release(); await Promise.all([first, duplicate, second]);
  assert.deepEqual(f.calls.filter(([type]) => type === 'own').map(([, id]) => id), ['a', 'b']);
});
test('a manual sync requested during a notification-only check is queued instead of discarded', async () => {
  let began, release;
  const ready = new Promise(resolve => { began = resolve; }), hold = new Promise(resolve => { release = resolve; });
  const f = boot({ execute: async input => { if (input.dryRun) { began(); await hold; } return { local: 0, server: 0 }; } });
  const check = f.controller.checkAccount('a'); await ready;
  const sync = f.controller.syncAccount('a'); release(); await Promise.all([check, sync]);
  assert.deepEqual(f.calls.filter(([type]) => type === 'own').map(call => call[3]), [true, false]);
});
test('canceling a queued run clears its scheduled flag without running it; resetting preserves backups', async () => {
  let began, release;
  const ready = new Promise(resolve => { began = resolve; }), hold = new Promise(resolve => { release = resolve; });
  const f = boot({ execute: async input => { if (input.id === 'a') { began(); await hold; } return { local: 0, server: 0 }; } });
  const running = f.controller.syncAccount('a'); await ready;
  f.accounts.b.data.scheduled = true;
  const queued = f.controller.syncAccount('b'); await new Promise(resolve => setTimeout(resolve, 0));
  await f.controller.cancelSync('b', true);
  assert.equal(f.accounts.b.data.scheduled, false);
  await assert.rejects(() => f.controller.assertOwnSyncIdle('a'), /SyncProfileBusy/);
  release(); await Promise.all([running, queued]);
  assert.equal(f.calls.filter(([kind, id]) => kind === 'own' && id === 'b').length, 0);
  f.store['superSync:engine[a]'] = { schema: 1, scope: 'scope', leaseOwner: 'owner', tree: {}, journal: {}, backups: ['backup'], migrationBackup: 'first' };
  await f.controller.resetOwnSync('a');
  const state = f.store['superSync:engine[a]'];
  assert.equal(state.leaseOwner, 'owner'); assert.deepEqual(state.backups, ['backup']); assert.equal(state.migrationBackup, 'first');
  assert.equal(state.journal, undefined); assert.equal(state.tree, undefined);
});
test('locking profiles during execution prevents later status writes from restoring plaintext credentials', async () => {
  let f;
  f = boot({ execute: async () => { f.store['superSync:accountsLocked'] = 'encrypted-lock'; throw Object.assign(Error('locked'), { code: 'SyncProfilesLocked' }); } });
  await f.controller.syncAccount('a');
  assert.equal(f.accounts.a.syncing, false);
  assert.equal(f.accounts.a.data.errorCount, undefined);
  assert.equal(f.accounts.a.data.lastSync, undefined);
  await f.controller.unlock();
  assert.equal(f.store['superSync:accountsLocked'], null);
});

test('Drive rejects invalid grants with the stage and safe provider code', async()=>{
  const f=boot({execute:async()=>{throw Object.assign(Error('private'),{
    code:'SyncGoogleAuthorizationRequired',requestStage:'oauth',authReason:'invalid_grant',status:400,
  });}});
  await f.controller.syncAccount('a');
  assert.match(f.accounts.a.data.error,/invalid_grant.*autenticação.*HTTP 400/);
  assert.equal(f.accounts.a.data.errorCode,'SyncGoogleAuthorizationRequired');
  assert.match(f.calls.find(([kind])=>kind==='log')[1],/stage=oauth reason=invalid_grant/);
});
test('unexpected OAuth error fields never enter the status or logs',async()=>{
  const f=boot({execute:async()=>{throw Object.assign(Error('private'),{
    code:'oauth?token=private',requestStage:'constructor',reason:'private',authReason:'private',
  });}});
  await f.controller.syncAccount('a');
  assert.equal(f.accounts.a.data.errorCode,'SyncGoogleRequestFailed');
  assert.doesNotMatch(JSON.stringify([f.accounts.a.data.error,f.calls.filter(([kind])=>kind==='log')]),/private|constructor/);
});
test('network failures show a localized request stage and sanitized diagnostic categories', async () => {
  const f = boot({ execute: async () => { throw Object.assign(new TypeError('private url/token'), { code: 'SyncGoogleNetworkFailed', requestStage: 'oauth', reason: 'TypeError' }); } });
  await f.controller.syncAccount('a');
  assert.equal(f.accounts.a.data.error, 'Falha de conexão (autenticação)');
  assert.equal(f.accounts.a.data.isTransientError, true);
  const log = f.calls.find(([kind]) => kind === 'log')[1];
  assert.match(log, /SyncGoogleNetworkFailed stage=oauth reason=TypeError/);
  assert.doesNotMatch(log, /private|token/);
});


test('removed providers never reach either engine or scheduler and preserve credentials for backup', async () => {
  const f = boot();
  await new Promise(resolve => setImmediate(resolve));
  for (const type of ['webdav', 'dropbox', 's3', 'nextcloud-bookmarks', 'nextcloud-folders', 'linkwarden', 'karakeep', 'unknown']) {
    Object.assign(f.accounts.b.data, { type, enabled: true, syncIntervalEnabled: true, syncOnStartupEnabled: true, scheduled: true, checkScheduled: true });
    const token = f.accounts.b.data.refreshToken;
    await f.controller.scheduleSync('b', true);
    await f.controller.scheduleCheck('b', true);
    await f.controller.syncAccount('b', 'overwrite', true);
    await f.controller.checkAccount('b');
    assert.equal(f.accounts.b.data.refreshToken, token);
    for (const key of ['enabled', 'syncIntervalEnabled', 'syncOnStartupEnabled', 'scheduled', 'checkScheduled', 'syncing']) assert.equal(f.accounts.b.data[key], false, type + ':' + key);
    await f.controller.scheduleAll();
    assert.equal(f.accounts.b.data.scheduled, false);
  }
  assert.equal(f.calls.filter(([kind, id]) => id === 'b' && ['own', 'legacy', 'legacy-check', 'schedule', 'schedule-check'].includes(kind)).length, 0);
  assert.equal(f.accounts.a.data.scheduled, true);
  f.store['superSync:accountsLocked'] = 'locked';
  f.accounts.b.data.enabled = true;
  await f.controller.scheduleSync('b');
  await f.controller.scheduleAll();
  assert.equal(f.accounts.b.data.enabled, true, 'locked profile must not be rewritten');
});


test('retired profiles clear stale status and cannot report bookmark visits', async () => {
  const f = boot();
  await new Promise(resolve => setImmediate(resolve));
  Object.assign(f.accounts.b.data, { type: 'nextcloud-bookmarks', error: 'old failure', pendingChanges: { local: 1 }, clickCountEnabled: true });
  await f.controller.syncAccount('b');
  assert.equal(f.accounts.b.data.error, null);
  assert.equal(f.accounts.b.data.pendingChanges, null);
  assert.equal(f.accounts.b.data.clickCountEnabled, false);
  await f.controller.onVisitUrl({ url: 'https://example.test/' });
  assert.equal(f.calls.filter(([kind, id]) => id === 'b' && ['own', 'legacy'].includes(kind)).length, 0);
});

test("Drive reconnect waits for login, prevents duplicate prompts and retries only the right profile",async()=>{
  let finish,started;
  const opened=new Promise(resolve=>{started=resolve;});
  const f=boot({
    authorize:async(_api,_request,id)=>{
      assert.equal(id,"remote");
      started();
      return new Promise(resolve=>{finish=resolve;});
    },
    reconnect:async(id,previous,credentials)=>{
      assert.equal(id,"a");
      assert.equal(previous.refreshToken,"private");
      f.accounts.a.data.refreshToken=credentials.refresh_token;
    },
  });
  f.store["superSync:engine[a]"]={fileId:"remote"};
  f.accounts.a.data.error="Google";
  f.accounts.a.data.errorCode="SyncGoogleAuthorizationRequired";
  const login=f.controller.reconnectDrive("a");
  await opened;
  await assert.rejects(f.controller.reconnectDrive("a"),/SyncProfileBusy/);
  await f.controller.syncAccount("a");
  assert.equal(f.calls.some(([name])=>name==="own"),false);
  finish({refresh_token:"renewed",username:"Name"});
  await login;
  assert.deepEqual(f.calls.filter(([name])=>name==="own"),[["own","a","default",false]]);
  assert.equal(f.accounts.b.data.refreshToken,"private");
  assert.equal(f.accounts.a.data.error,null);
  assert.equal(f.accounts.a.data.errorCode,null);
});
test("Drive sign-in cancellation does not write, retry or expose provider errors",async()=>{
  const f=boot({authorize:async()=>{throw Error("private");}});
  await assert.rejects(f.controller.reconnectDrive("a"),/^Error: SyncGoogleLoginFailed$/);
  assert.equal(f.accounts.a.data.refreshToken,"private");
  assert.equal(f.calls.some(([name])=>name==="own"),false);
  f.accounts.a.data.type="git";
  await assert.rejects(f.controller.reconnectDrive("a"),/SyncProfileChanged/);
});
test("Drive sign-in from profile settings does not clear or retry unrelated failures",async()=>{
  let renewed=false;
  const f=boot({
    authorize:async()=>({username:"Test",refresh_token:"new"}),
    reconnect:async(id,previous,credentials,config,checkpoint)=>{
      assert.equal(checkpoint.authFailure,false);
      renewed=true;
    },
  });
  f.accounts.a.data.error="Conflict";
  f.accounts.a.data.errorCode="SyncConflict";
  f.store["superSync:engine[a]"]={fileId:"remote"};
  await f.controller.reconnectDrive("a");
  assert.equal(renewed,true);
  assert.equal(f.calls.some(([name])=>name==="own"),false);
});

test('missing local folder is reported before contacting Drive',async()=>{
  const f=boot();
  f.accounts.a.data.localRoot=null;
  await f.controller.syncAccount('a');
  assert.equal(f.accounts.a.data.errorCode,'SyncLocalFolderMissing');
  assert.ok(!f.calls.some(([action])=>action==='own'));
});
