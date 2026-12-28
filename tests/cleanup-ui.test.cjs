const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture,tick}=require('./popup-fixture.cjs');
test('histórico diferencia pendências, dados na revisita e verificações encerradas sem aviso de sucesso',async t=>{
  const f=await fixture({cleanupProbeState:{pending:[{id:'last',types:['indexedDB']}]},
    cleanupReports:[{id:'last',startedAt:Date.now(),status:'completed',trigger:'exit',
      items:[{type:'indexedDB',status:'completed',checked:0,deferred:3,revisited:1,foundLater:1}]}]});
  t.after(f.close);
  const row=f.d.querySelector('#cleanupHistoryItems li').textContent;
  assert.match(row,/Pendentes 1.*Verificadas na revisita 1.*Com dados na revisita 1.*sem verificação 1/);
  assert.equal(f.d.getElementById('latestCleanup').hidden,true);
  assert.equal(f.d.getElementById('popupStatus').textContent,'');
});
test('limpeza profunda pede consentimento por categoria e os presets não a ativam',async t=>{
  const f=await fixture({clearHistory:false});
  t.after(f.close);
  const toggle=f.d.getElementById('clearIndexedDB');
  assert.equal(toggle.checked,false);
  toggle.click();await tick();
  f.d.querySelector('[data-confirm=cancel]').click();await tick();
  assert.equal(toggle.checked,false);
  assert.notEqual(f.local.clearIndexedDB,true);
  toggle.click();await tick();
  f.d.querySelector('[data-confirm=accept]').click();await tick();
  assert.equal(f.local.clearIndexedDB,true);
  assert.equal(f.d.getElementById('popupStatus').textContent,'');
  f.d.getElementById('clearNow').click();await tick();
  assert.match(f.d.querySelector('dialog[open]').textContent,/IndexedDB/);
  f.d.querySelector('[data-confirm=accept]').click();await tick();
  const msg=f.requests.find(r=>r.action==='clearNow');
  assert.deepEqual(JSON.parse(msg.expectedPlan),[{type:'indexedDB',options:{since:0,excludeOrigins:['http://cookie.example','https://cookie.example']}}]);
  assert.equal(f.d.getElementById('popupStatus').textContent,'');
  f.d.querySelector('[data-preset=strong]').click();await tick();
  f.d.querySelector('[data-confirm=accept]').click();await tick();
  assert.equal(f.local.clearIndexedDB,false);
  assert.deepEqual(f.errors,[]);
});
test('a troca de seção reinicia a rolagem e as ações de pausa devolvem o foco ao botão visível', async t => {
  const f = await fixture();
  t.after(f.close);
  const main = f.d.querySelector('main');
  const byId = id => f.d.getElementById(id);
  main.scrollTop = 230;
  byId('tab-tabs').click();
  assert.equal(main.scrollTop, 0);
  byId('tab-cleanup').click();
  const toggle = byId('pauseToggle');
  const duration = f.d.querySelector('[data-duration="30"]');
  toggle.click();
  duration.focus();
  duration.dispatchEvent(new f.w.KeyboardEvent('keydown', {key:'Escape', bubbles:true, cancelable:true}));
  assert.equal(f.d.activeElement, toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(f.requests.length, 0);
  toggle.click();
  duration.focus();
  duration.click();
  await tick();
  assert.equal(f.d.activeElement, toggle);
  assert.ok(byId('pauseMenu').hidden);
  await f.w.chrome.storage.local.set({paused:true, pauseUntil:null});
  await tick();
  byId('resume').focus();
  await f.w.chrome.storage.local.set({paused:false});
  await tick();
  assert.equal(f.d.activeElement, toggle);
  assert.ok(byId('pauseRow').hidden);
});
test('o popup mantém interruptores rotulados e o vínculo entre filtro, título e ajuda após a geração', async () => {
  const f = await fixture();
  try {
    const switches = f.d.querySelectorAll('input.ui-switch[type="checkbox"][role="switch"]');
    assert.equal(switches.length, 23);
    for (const control of switches) {
      const label = control.closest('label.ui-toggle');
      assert.ok(label?.textContent.trim());
      assert.equal(label.control, control);
    }
    for (const tab of ['history', 'exceptions', 'cache', 'local-storage']) {
      const panel = f.d.getElementById('panel-' + tab);
      const group = panel.querySelector('fieldset.ui-fieldset');
      const mode = group.querySelector('select.ui-control');
      const title = panel.querySelector('h2.ui-title');
      assert.ok(title.textContent.trim());
      assert.equal(group.getAttribute('aria-labelledby'), title.id);
      assert.equal(mode.getAttribute('aria-describedby'), group.querySelector('.ui-note[role="status"]').id);
      assert.ok(group.querySelector('form.ui-form[data-domain-editor]'));
    }
    assert.equal(f.d.querySelector('#autoplayForm button').type, 'submit');
    assert.equal(f.d.querySelector('#clearNow').type, 'button');
  } finally { f.close(); }
});
async function add(f,prefix,value) {f.d.getElementById(prefix+'DomainInput').value=value;f.d.getElementById(prefix+'DomainForm').dispatchEvent(new f.w.Event('submit',{bubbles:true,cancelable:true}));await tick();}
test('remover os modelos de proteção preserva os domínios já gravados', async () => {
  const f = await fixture({
    excludedSites: ['google.com'],
    excludedCacheSites: ['mail.google.com'],
    excludedLocalStorageSites: ['accounts.google.com'],
  });
  try {
    assert.equal(f.d.getElementById('cleanupServiceForm'), null);
    const lists = [
      ['exceptions', 'domainList', 'excludedSites', 'google.com'],
      ['cache', 'cacheDomainList', 'excludedCacheSites', 'mail.google.com'],
      ['local-storage', 'localStorageDomainList', 'excludedLocalStorageSites', 'accounts.google.com'],
    ];
    for (const [tab, list, key, domain] of lists) {
      f.d.getElementById('tab-' + tab).click();
      assert.ok(f.d.getElementById(list).textContent.includes(domain));
      assert.deepEqual(f.local[key], [domain]);
    }
    assert.deepEqual(f.errors, []);
  } finally { f.close(); }
});
test('preferência de notificação preserva a alteração após falha e permite tentar novamente', async () => {
  let fail = true;
  const writes = [];
  const f = await fixture({}, {set: async values => {
    if (!Object.hasOwn(values, 'cleanupNotifications')) return;
    writes.push(values.cleanupNotifications);
    if (fail) throw Error('Falha simulada');
  }});
  try {
    const setting = f.d.getElementById('cleanupNotifications');
    const retry = f.d.getElementById('cleanupNotificationRetry');
    assert.equal(setting.checked, true);
    setting.click();
    await tick();
    assert.equal(setting.checked, false);
    assert.equal(retry.hidden, false);
    assert.equal(f.local.cleanupNotifications, undefined);
    fail = false;
    retry.click();
    await tick();
    assert.equal(f.local.cleanupNotifications, false);
    setting.click();
    setting.click();
    await tick();
    assert.deepEqual(writes, [false, false, true, false]);
    assert.equal(f.local.cleanupNotifications, false);
    assert.equal(retry.hidden, true);
  } finally { f.close(); }
});
test('novas abas salvam e removem exceções isoladamente, com ações de limpeza só na primeira aba',async()=>{
  const f=await fixture();try{
    assert.deepEqual(f.errors,[]);
    for(const [tab,prefix,key] of [['history','history','excludedHistorySites'],['cache','cache','excludedCacheSites'],['local-storage','localStorage','excludedLocalStorageSites']]) {
      f.d.getElementById('tab-'+tab).click();
      assert.equal(f.d.getElementById('panel-'+tab).hidden,false);
      assert.equal(f.d.getElementById('cleanupActions').hidden,true);
      assert.equal(f.w.getComputedStyle(f.d.getElementById('cleanupFooter')).display,'none');
      assert.equal(f.w.getComputedStyle(f.d.getElementById('cleanupActions')).display,'none');
      await add(f,prefix,'https://keep.example/path');assert.deepEqual(f.local[key],['keep.example']);
      assert.deepEqual(f.local.excludedSites,['cookie.example']);
      assert.equal(f.d.getElementById(prefix+'ListCount').textContent,'1 domínio');
    }
    f.d.querySelector('#cacheDomainList button').click();await tick();
    assert.deepEqual(f.local.excludedCacheSites,[]);assert.deepEqual(f.local.excludedLocalStorageSites,['keep.example']);
    f.d.getElementById('tab-cleanup').click();assert.equal(f.d.getElementById('cleanupActions').hidden,false);
    assert.notEqual(f.w.getComputedStyle(f.d.getElementById('cleanupFooter')).display,'none');
    for(const tab of ['exceptions','bookmarks','autoplay','tabs','sync','vpn']){f.d.getElementById('tab-'+tab).click();assert.equal(f.d.getElementById('cleanupActions').hidden,true);
      assert.equal(f.w.getComputedStyle(f.d.getElementById('cleanupFooter')).display,'none');}
    assert.equal(f.d.getElementById('error').hidden,true);
  }finally{f.close();}
});
test('espelhar as quatro categorias confirma as remoções e desvincula sem apagar domínios',async t=>{
  const keys = ['excludedSites','excludedCacheSites','excludedHistorySites','excludedLocalStorageSites'];
  const writes = [];
  const f = await fixture({excludedSites:['old.test'],historyCleanupMode:'include',includedHistorySites:['keep.test']},
    {set(values){if (values['cleanupWatch:excludedSites']) writes.push(values);}});
  t.after(f.close);
  const get = id=>f.d.getElementById(id);
  get('tab-bookmarks').click();
  get('importStrategy').value='mirror';
  get('importAll').click(); await tick();
  get('loadFolders').click(); await tick();
  assert.ok(get('importBookmarks').hidden);
  get('linkFolder').click(); await tick();
  const dialog = f.d.querySelector('dialog[open]');
  assert.match(dialog.textContent,/old\.test/);
  assert.match(dialog.textContent,/outro modo ativo/);
  dialog.querySelector('[data-confirm=cancel]').click(); await tick();
  assert.deepEqual(f.local.excludedSites,['old.test']);
  get('linkFolder').click(); await tick();
  f.d.querySelector('[data-confirm=accept]').click(); await tick();
  assert.equal(writes.length,1);
  for (const key of keys) {
    assert.deepEqual(f.local[key],['cookie.example','new.example']);
    assert.equal(f.local['cleanupWatch:'+key].mirror,true);
    assert.equal(f.local['cleanupWatch:'+key].id,'1');
  }
  assert.equal(f.local.historyCleanupMode,'include');
  assert.deepEqual(f.local.includedHistorySites,['keep.test']);
  assert.equal(get('domainInput').disabled,true);
  assert.equal(get('domainList').querySelector('button').disabled,true);
  assert.match(get('linkStatus').textContent,/Espelhar pasta/);
  assert.equal(get('popupStatus').childElementCount,0);
  get('unlinkAll').click(); await tick();
  f.d.querySelector('[data-confirm=accept]').click(); await tick();
  for (const key of keys) {
    assert.equal(f.local['cleanupWatch:'+key],null);
    assert.deepEqual(f.local[key],['cookie.example','new.example']);
  }
  assert.equal(get('domainInput').disabled,false);
  assert.equal(get('popupStatus').childElementCount,0);
  assert.equal(get('unlinkAll').hidden,true);
  assert.deepEqual(f.errors,[]);
});

test('adicionar e vincular preserva entradas, inclusive quando não há novos domínios',async t=>{
  const existing = ['cookie.example','new.example','old.test'];
  const f = await fixture({includedSites:existing,cookieCleanupMode:'include',includedCacheSites:existing,
    includedLocalStorageSites:existing,includedHistorySites:existing});
  t.after(f.close);
  const get = id=>f.d.getElementById(id);
  get('tab-bookmarks').click();
  get('importAll').click(); await tick();
  get('loadFolders').click(); await tick();
  get('linkFolder').click(); await tick();
  f.d.querySelector('[data-confirm=accept]').click(); await tick();
  for (const key of ['includedSites','includedCacheSites','includedHistorySites','includedLocalStorageSites']) {
    assert.deepEqual(f.local[key],existing);
    assert.equal(f.local['cleanupWatch:'+key].mirror,undefined);
    assert.equal(f.local['cleanupWatch:'+key].id,'1');
  }
  assert.deepEqual(f.errors,[]);
});

test('espelho individual recusa alterações após a prévia e permite nova tentativa',async t=>{
  let fail=true;
  const f = await fixture({excludedSites:['cookie.example','new.example','old.test']},
    {set(values){if(fail && values['cleanupWatch:excludedSites']) throw Error('disk');}});
  t.after(f.close);
  const get = id=>f.d.getElementById(id);
  get('tab-bookmarks').click();
  get('importStrategy').value='mirror';
  get('importStrategy').dispatchEvent(new f.w.Event('change')); await tick();
  get('loadFolders').click(); await tick();
  const accept=async()=>{
    get('linkFolder').click(); await tick();
    f.d.querySelector('[data-confirm=accept]').click(); await tick();
  };
  get('linkFolder').click(); await tick();
  await f.w.chrome.storage.local.set({excludedSites:['other.test']});
  f.d.querySelector('[data-confirm=accept]').click(); await tick();
  assert.match(get('error').textContent,/mudaram/);
  await accept();
  assert.deepEqual(f.local.excludedSites,['other.test']);
  assert.equal(f.local['cleanupWatch:excludedSites'],undefined);
  fail=false; await accept();
  assert.equal(get('error').hidden,true);
  assert.equal(get('popupStatus').childElementCount,0);
  assert.deepEqual(f.local.excludedSites,['cookie.example','new.example']);
  assert.equal(f.local['cleanupWatch:excludedSites'].mirror,true);
  assert.equal(f.local['cleanupWatch:excludedCacheSites'],undefined);
  get('bookmarkWatch').click(); await tick();
  assert.equal(f.local['cleanupWatch:excludedSites'],null);
  assert.deepEqual(f.local.excludedSites,['cookie.example','new.example']);
});
test('importação de favoritos pré-seleciona o destino da aba e calcula duplicados por lista',async()=>{
  const f=await fixture();try{
    f.d.getElementById('cacheGoImport').click();await tick();assert.equal(f.d.getElementById('importTarget').value,'cache');
    f.d.getElementById('loadFolders').click();await tick();assert.match(f.d.getElementById('previewCount').textContent,/2/);
    f.d.getElementById('importBookmarks').click();await tick();
    assert.deepEqual(f.local.excludedCacheSites,['cookie.example','new.example']);assert.deepEqual(f.local.excludedSites,['cookie.example']);
    assert.equal(f.d.getElementById('popupStatus').textContent, '');
    f.d.getElementById('tab-cache').click();
    assert.equal(f.d.getElementById('popupStatus').textContent,'');
    f.d.getElementById('tab-bookmarks').click();
    f.d.getElementById('importTarget').value='cookies';f.d.getElementById('importTarget').dispatchEvent(new f.w.Event('change'));await tick();
    assert.match(f.d.getElementById('previewCount').textContent,/1/);
    f.d.getElementById('localStorageGoImport').click();await tick();f.d.getElementById('importBookmarks').click();await tick();
    assert.deepEqual(f.local.excludedLocalStorageSites,['cookie.example','new.example']);assert.deepEqual(f.local.excludedSites,['cookie.example']);
    assert.equal(f.d.getElementById('error').hidden,true);
  }finally{f.close();}
});
test('nova aba é restaurada e traduções não descartam rascunhos nem listas',async()=>{
  const f=await fixture({popupView:{tab:'local-storage',lastCleanupTab:'local-storage'}});try{
    assert.equal(f.d.getElementById('panel-local-storage').hidden,false);
    f.d.getElementById('localStorageDomainInput').value='draft.example';
    await f.w.SuperPreferences.locale.set('en');await tick();
    assert.equal(f.d.getElementById('tab-local-storage').textContent,'Local stor.');
    assert.equal(f.d.getElementById('tab-cleanup').textContent,'General');
    assert.equal(f.d.querySelector('#panel-cache h2').textContent,'Cache by website');
    assert.equal(f.d.getElementById('localStorageDomainInput').value,'draft.example');
    f.d.getElementById('tab-autoplay').click();f.d.getElementById('section-cleanup').click();
    assert.equal(f.d.getElementById('panel-local-storage').hidden,false);
    assert.deepEqual(f.errors,[]);
  }finally{f.close();}
});

async function select(f,id,value) {
  f.d.getElementById(id).value=value;
  f.d.getElementById(id).dispatchEvent(new f.w.Event('change',{bubbles:true}));await tick();
}
test('cada tipo mantém inclusão e exclusão separadas, com gravação automática e sem ativar a limpeza',async()=>{
  const f=await fixture({clearCookies:false,clearCache:false,clearLocalStorage:false});try{
    for(const [prefix,modeKey,includeKey,excludeKey] of [['','cookieCleanupMode','includedSites','excludedSites'],
      ['cache','cacheCleanupMode','includedCacheSites','excludedCacheSites'],['localStorage','localStorageCleanupMode','includedLocalStorageSites','excludedLocalStorageSites']]) {
      const id=name=>prefix?prefix+name[0].toUpperCase()+name.slice(1):name;
      const original=f.local[excludeKey];
      await select(f,id('listMode'),'include');assert.equal(f.local[modeKey],'include');
      assert.match(f.d.getElementById(id('listModeHelp')).textContent,/inclusão vazia/);
      f.d.getElementById(id('domainInput')).value='only.example';
      f.d.getElementById(id('domainForm')).dispatchEvent(new f.w.Event('submit',{bubbles:true,cancelable:true}));await tick();
      assert.deepEqual(f.local[includeKey],['only.example']);assert.deepEqual(f.local[excludeKey],original);
      await select(f,id('listMode'),'exclude');
      assert.equal(f.d.getElementById(id('domainList')).textContent.includes('only.example'),false);
      await select(f,id('listMode'),'include');f.d.querySelector('#'+id('domainList')+' button').click();await tick();
      assert.deepEqual(f.local[includeKey],[]);assert.deepEqual(f.local[excludeKey],original);
    }
    assert.equal(f.local.clearCookies,false);assert.equal(f.local.clearCache,false);assert.equal(f.local.clearLocalStorage,false);
    assert.equal(f.d.getElementById('error').hidden,true);assert.deepEqual(f.errors,[]);
  }finally{f.close();}
});

test('importação respeita tipo e modo e ignora duplicados somente na lista escolhida',async()=>{
  const f=await fixture({cacheCleanupMode:'include',includedCacheSites:['new.example'],excludedCacheSites:['exclude.example']});try{
    f.d.getElementById('cacheGoImport').click();await tick();assert.equal(f.d.getElementById('importMode').value,'include');
    f.d.getElementById('loadFolders').click();await tick();
    assert.match(f.d.getElementById('previewCount').textContent,/1/);
    f.d.getElementById('importBookmarks').click();await tick();
    assert.deepEqual(f.local.includedCacheSites,['cookie.example','new.example']);assert.deepEqual(f.local.excludedCacheSites,['exclude.example']);
    await select(f,'importMode','exclude');assert.equal(f.local.cacheCleanupMode,'exclude');assert.equal(f.d.getElementById('cacheListMode').value,'exclude');
    f.d.getElementById('importBookmarks').click();await tick();
    assert.deepEqual(f.local.excludedCacheSites,['cookie.example','exclude.example','new.example']);
    assert.deepEqual(f.local.includedCacheSites,['cookie.example','new.example']);assert.deepEqual(f.local.excludedSites,['cookie.example']);
    assert.deepEqual(f.errors,[]);
  }finally{f.close();}
});

test('inclusão vazia mostra aviso e não envia limpeza manual quando não há alvos',async()=>{
  const f=await fixture({clearHistory:false,clearCache:true,cacheCleanupMode:'include'});try{
    f.d.getElementById('clearNow').click();await tick();
    assert.ok(!f.requests.some(request=>request.action==='clearNow'));
    assert.match(f.d.getElementById('popupStatus').textContent,/Nenhum site para limpar/);
    assert.equal(f.d.getElementById('error').hidden,true);
  }finally{f.close();}
});

test('falha ao trocar o modo mantém as listas e o modo efetivamente salvo',async()=>{
  let fail=true;
  const f=await fixture({}, {set:async values=>{if(fail&&'cookieCleanupMode' in values)throw Error('simulated storage failure');}});try{
    f.d.getElementById('tab-exceptions').click();
    await select(f,'listMode','include');
    assert.equal(f.local.cookieCleanupMode,undefined);assert.equal(f.d.getElementById('listMode').value,'exclude');
    assert.deepEqual(f.local.excludedSites,['cookie.example']);assert.equal(f.d.getElementById('filterEditor').disabled,false);
    assert.equal(f.d.getElementById('error').hidden,false);
    f.d.getElementById('tab-cleanup').click();
    assert.equal(f.d.getElementById('error').hidden,true);
    f.d.getElementById('tab-exceptions').click();
    fail=false;f.d.querySelector('#error button').click();await tick();assert.equal(f.local.cookieCleanupMode,'include');
    assert.deepEqual(f.local.excludedSites,['cookie.example']);assert.deepEqual(f.errors,[]);
  }finally{f.close();}
});

test('falha de leitura após trocar o modo bloqueia a lista antiga até carregar o destino correto',async()=>{
  let failReads=false;
  const f=await fixture({excludedCacheSites:['keep.example'],includedCacheSites:['target.example']},{
    set:async values=>{if(values.cacheCleanupMode==='include')failReads=true;},
    get:async keys=>{if(failReads&&keys?.cacheCleanupMode)throw Error('read failed');}
  });try{
    await select(f,'cacheListMode','include');
    assert.equal(f.local.cacheCleanupMode,'include');assert.equal(f.d.getElementById('cacheFilterEditor').disabled,true);
    assert.equal(f.d.getElementById('cacheFilterRetry').hidden,false);
    f.d.querySelector('#cacheDomainList button').click();await tick();assert.deepEqual(f.local.excludedCacheSites,['keep.example']);
    failReads=false;f.d.getElementById('cacheFilterRetry').click();await tick();
    assert.equal(f.d.getElementById('cacheFilterEditor').disabled,false);assert.equal(f.d.getElementById('cacheFilterRetry').hidden,true);
    assert.match(f.d.getElementById('cacheDomainList').textContent,/target.example/);
    assert.doesNotMatch(f.d.getElementById('cacheDomainList').textContent,/keep.example/);
    assert.equal(f.d.getElementById('error').hidden,true);assert.deepEqual(f.errors,[]);
  }finally{f.close();}
});

test('uma leitura antiga não substitui o modo mais recente',async()=>{
  let armed=false,release;
  const f=await fixture({excludedCacheSites:['old.example'],includedCacheSites:['latest.example']}, {get:async keys=>{
    if(armed&&keys?.cacheCleanupMode){armed=false;await new Promise(resolve=>{release=resolve;});}
  }});try{
    armed=true;await f.w.chrome.storage.local.set({excludedCacheSites:['old-updated.example']});await tick();
    await f.w.chrome.storage.local.set({cacheCleanupMode:'include'});await tick();
    assert.equal(f.d.getElementById('cacheListMode').value,'include');
    release();await tick();
    assert.equal(f.d.getElementById('cacheListMode').value,'include');
    assert.match(f.d.getElementById('cacheDomainList').textContent,/latest.example/);
    assert.doesNotMatch(f.d.getElementById('cacheDomainList').textContent,/old.example/);
  }finally{f.close();}
});

test('trocar o modo durante uma importação pendente não escreve na lista anterior ou na nova',async()=>{
  let armed=false,release;
  const f=await fixture({}, {get:async keys=>{
    if(armed&&Object.keys(keys||{}).length===1&&Array.isArray(keys.excludedCacheSites)) {armed=false;await new Promise(resolve=>{release=resolve;});}
  }});try{
    f.d.getElementById('cacheGoImport').click();await tick();f.d.getElementById('loadFolders').click();await tick();
    armed=true;f.d.getElementById('importBookmarks').click();await tick();
    await select(f,'importMode','include');release();await tick();
    assert.equal(f.local.excludedCacheSites,undefined);assert.equal(f.local.includedCacheSites,undefined);
    f.d.getElementById('importBookmarks').click();await tick();
    assert.deepEqual(f.local.includedCacheSites,['cookie.example','new.example']);assert.equal(f.local.excludedCacheSites,undefined);
    assert.deepEqual(f.errors,[]);
  }finally{f.close();}
});

test('limpar exclusões pede confirmação e altera somente a lista do tipo escolhido',async()=>{
  const f=await fixture({excludedSites:['cookies.example'],excludedCacheSites:['cache.example'],excludedLocalStorageSites:['local.example'],
    includedSites:['include.example'],includedCacheSites:['include-cache.example'],includedLocalStorageSites:['include-local.example'],clearCookies:true});try{
    for(const [button,key,modeKey] of [['clearExclusions','excludedSites','cookieCleanupMode'],['cacheClearExclusions','excludedCacheSites','cacheCleanupMode'],['localStorageClearExclusions','excludedLocalStorageSites','localStorageCleanupMode']]){
      const before=structuredClone(f.local);
      f.d.getElementById(button).click();await tick();assert.ok(f.d.querySelector('dialog[open]'));
      assert.match(f.d.querySelector('dialog').textContent,/próximas limpezas/);
      assert.deepEqual(f.local,before);
      f.d.querySelector('[data-confirm="accept"]').click();await tick();
      assert.deepEqual(f.local[key],[]);assert.equal(f.d.getElementById(button).disabled,true);
      for(const other of Object.keys(before).filter(name=>name!==key))assert.deepEqual(f.local[other],before[other]);
      assert.equal(f.local[modeKey],before[modeKey]);
    }
    assert.equal(f.requests.filter(request=>request.action==='clearNow').length,0);assert.deepEqual(f.errors,[]);
  }finally{f.close();}
});

test('cancelar ou trocar para inclusão durante a confirmação preserva a lista de exclusão',async()=>{
  const f=await fixture({includedSites:['include.example']});try{
    f.d.getElementById('tab-exceptions').click();
    f.d.getElementById('clearExclusions').click();await tick();
    f.d.querySelector('[data-confirm="cancel"]').click();await tick();assert.deepEqual(f.local.excludedSites,['cookie.example']);
    f.d.getElementById('clearExclusions').click();await tick();
    await f.w.chrome.storage.local.set({cookieCleanupMode:'include'});await tick();
    f.d.querySelector('[data-confirm="accept"]').click();await tick();
    assert.deepEqual(f.local.excludedSites,['cookie.example']);assert.deepEqual(f.local.includedSites,['include.example']);
    assert.equal(f.d.getElementById('clearExclusions').hidden,true);assert.match(f.d.getElementById('popupStatus').textContent,/mudou/);
  }finally{f.close();}
});

test('novos sites adicionados durante a confirmação não são apagados sem revisão',async()=>{
  const f=await fixture();try{
    f.d.getElementById('tab-exceptions').click();
    f.d.getElementById('clearExclusions').click();await tick();
    await f.w.chrome.storage.local.set({excludedSites:['cookie.example','new.example']});await tick();
    f.d.querySelector('[data-confirm="accept"]').click();await tick();
    assert.deepEqual(f.local.excludedSites,['cookie.example','new.example']);assert.match(f.d.getElementById('popupStatus').textContent,/mudou/);
    assert.equal(f.d.getElementById('clearExclusions').disabled,false);
  }finally{f.close();}
});

test('falha ao limpar exclusões mantém os sites e permite nova tentativa',async()=>{
  let fail=true;
  const f=await fixture({}, {set:async values=>{if(fail&&values.excludedSites?.length===0)throw Error('write failed');}});try{
    f.d.getElementById('tab-exceptions').click();
    f.d.getElementById('clearExclusions').click();await tick();f.d.querySelector('[data-confirm="accept"]').click();await tick();
    assert.deepEqual(f.local.excludedSites,['cookie.example']);assert.equal(f.d.getElementById('error').hidden,false);
    assert.equal(f.d.getElementById('clearExclusions').disabled,false);
    fail=false;f.d.getElementById('clearExclusions').click();await tick();f.d.querySelector('[data-confirm="accept"]').click();await tick();
    assert.deepEqual(f.local.excludedSites,[]);assert.equal(f.d.getElementById('error').hidden,true);assert.deepEqual(f.errors,[]);
  }finally{f.close();}
});

test('prévia explica a retenção só nos sites preservados e a remoção total nos demais',async t=>{
  const f = await fixture({clearHistory:true,historyDays:30,historyCleanupMode:'exclude',excludedHistorySites:['keep.test']});
  t.after(f.close);
  const byId = id=>f.d.getElementById(id);
  assert.match(byId('historyScope').textContent,/28 dias/);
  for (const id of ['historyPeriodHelp','historyListModeHelp']) {
    assert.match(byId(id).textContent,/últimos 28 dias.*demais sites, apagar todas/);
  }
  byId('clearNow').click();
  await tick();
  const dialog = f.d.querySelector('dialog[open]');
  assert.match(dialog.textContent,/últimos 28 dias.*demais sites, apagar todas/);
  assert.match(dialog.textContent,/keep\.test/);
  assert.equal(f.requests.some(item=>item.action==='clearNow'),false);
  assert.deepEqual(f.errors,[]);
});
test('histórico salva o período, abre a lista certa e confirma a combinação com sites',async t=>{
  const f = await fixture({clearHistory:true,historyCleanupMode:'include',includedHistorySites:['example.test']});
  t.after(f.close);
  const byId = id=>f.d.getElementById(id);
  const period = byId('historyDays');
  assert.deepEqual(Array.from(period.options,option=>option.value),['0','7','14','28']);
  assert.equal(period.value,'0');
  for (const value of ['7','14','28']) {
    period.value = value;
    period.dispatchEvent(new f.w.Event('change'));
    await tick();
    assert.equal(f.local.historyDays,Number(value));
  }
  await tick();
  assert.equal(f.local.historyDays,28);
  assert.equal(byId('historyPeriodHelp').hidden,false);
  byId('historyScope').click();
  assert.equal(byId('panel-history').hidden,false);
  assert.equal(byId('historyListMode').value,'include');
  byId('tab-cleanup').click();
  byId('clearNow').click();
  await tick();
  const dialog = f.d.querySelector('dialog[open]');
  assert.match(dialog.textContent,/mais de 28 dias/);
  assert.match(dialog.textContent,/visitas recentes/);
  assert.match(dialog.textContent,/example\.test/);
  dialog.querySelector('[data-confirm="accept"]').click();
  await tick();
  const request = f.requests.find(item=>item.action==='clearNow');
  assert.match(request.expectedPlan,/"historyDays":28/);
  assert.deepEqual(f.errors,[]);
});
test('Limpar agora mostra a prévia e só envia o plano depois da confirmação', async () => {
  const f = await fixture({clearCookies: true});
  try {
    f.d.getElementById('clearNow').click();
    await tick();
    const dialog = f.d.querySelector('dialog[open]');
    assert.match(dialog.textContent, /Revisar limpeza/);
    assert.match(dialog.textContent, /https:\/\/cookie\.example/);
    assert.equal(f.requests.length, 0);
    dialog.querySelector('[data-confirm="accept"]').click();
    await tick();
    const request = f.requests.find(item => item.action === 'clearNow');
    assert.match(request.expectedPlan, /cookie\.example/);
    assert.deepEqual(f.errors, []);
  } finally { f.close(); }
});

test('aviso de exclusões fica na aba de origem quando a gravação termina após navegar', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const f = await fixture({}, {set: async values => {
    if (values.excludedCacheSites) await pending;
  }});
  try {
    f.d.getElementById('tab-cache').click();
    await add(f, 'cache', 'keep.example');
    f.d.getElementById('tab-cleanup').click();
    release();
    await tick();
    assert.deepEqual(f.local.excludedCacheSites, ['keep.example']);
    assert.equal(f.d.getElementById('popupStatus').textContent, '');
    f.d.getElementById('tab-cache').click();
    assert.equal(f.d.getElementById('popupStatus').textContent, '');
    f.d.getElementById('tab-exceptions').click();
    assert.equal(f.d.getElementById('popupStatus').textContent, '');
  } finally { release(); f.close(); }
});

test('o relatório mostra falha parcial no histórico e na categoria afetada', async () => {
  const f = await fixture({cleanupReports: [{id:'partial', startedAt:Date.now(), trigger:'exit',
    status:'partial', items:[{type:'history', status:'partial'}]}]});
  try {
    assert.equal(f.d.getElementById('latestCleanup').hidden, false);
    assert.equal(f.d.getElementById('reportTitle').textContent, 'Falha parcial');
    assert.match(f.d.getElementById('reportItems').textContent, /histórico.*falha parcial/i);
  } finally { f.close(); }
});

test('a aba Geral mantém limpezas concluídas apenas no histórico recolhido', async () => {
  const startedAt = Date.now() - 3000;
  const f = await fixture({cleanupReports: [
    {id: 'old', startedAt, status: 'completed', trigger: 'exit', items: [{type: 'cache', status: 'completed'}]},
    {id: 'recent', startedAt: startedAt + 1000, status: 'completed', trigger: 'manual', items: [{type: 'history', status: 'completed'}]}
  ]});
  try {
    const history = f.d.getElementById('cleanupHistory');
    assert.equal(f.d.getElementById('latestCleanup').hidden, true);
    assert.equal(f.d.getElementById('reportTitle').textContent, '');
    assert.equal(history.querySelectorAll('details').length, 2);
    assert.match(history.querySelector('li').textContent, /histórico/i);
    assert.equal(history.hidden, false);
    assert.equal(history.open, false);
    assert.match(history.textContent, /cache/i);
    history.open = true;
    f.d.getElementById('tab-cache').click();
    f.d.getElementById('tab-cleanup').click();
    assert.equal(history.open, false);
    assert.equal(f.local.cleanupReports.length, 2);
  } finally { f.close(); }
});

test("Limpeza mantém as linhas e o foco ao remover por teclado", async t => {
  const f = await fixture({excludedSites:["a.test","b.test","c.test"]});
  t.after(f.close);
  f.d.getElementById("cookiesScope").click();
  await tick();
  const list = f.d.querySelector("#domainList"), middle = list.children[1];
  for (const index of [0,1,0]) {
    const button = list.children[index].querySelector("button");
    button.focus();
    assert.equal(f.d.activeElement,button);
    button.click();
    await tick();
    if (list.children.length) assert.equal(list.firstChild,middle);
    assert.equal(f.d.activeElement,list.querySelector("button") || f.d.querySelector("#domainInput"));
  }
});

test("buscar domínios não grava nem lê o storage e esconde a ação de apagar a lista toda", async t => {
  let reads=0, writes=0;
  const f=await fixture({excludedSites:["alpha.test","beta.test","other.test"]}, {
    get(){reads++;}, set(){writes++;}
  });
  t.after(f.close);
  const byId = id => f.d.getElementById(id);
  byId("cookiesScope").click();
  assert.equal(f.d.activeElement,byId("listMode"));
  await tick();
  const before=[reads,writes];
  const search=byId("domainSearch");
  search.focus();
  const filter=value=>{
    search.value=value;
    search.dispatchEvent(new f.w.Event("input"));
  };
  filter("BETA");
  assert.equal(byId("listCount").textContent,"1 de 3");
  assert.equal(byId("domainList").children.length,1);
  assert.match(byId("domainList").textContent,/beta.test/);
  assert.equal(byId("clearExclusions").hidden,true);
  assert.equal(byId("clearExclusions").disabled,true);
  byId("domainInput").value="draft.test";
  assert.equal(search.dispatchEvent(new f.w.KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true})),false);
  filter("none");
  assert.match(byId("emptyList").textContent,/Nenhum domínio corresponde/);
  filter("");
  assert.equal(byId("clearExclusions").hidden,false);
  assert.equal(byId("listCount").textContent,"3 domínios");
  assert.equal(f.d.activeElement,search);
  assert.deepEqual([reads,writes],before);
  filter("beta");
  const remove=byId("domainList").querySelector("button");
  remove.focus();
  remove.click();
  await tick();
  assert.deepEqual(f.local.excludedSites,["alpha.test","other.test"]);
  assert.equal(f.d.activeElement,search);
  await select(f,"listMode","include");
  assert.equal(search.value,"");
  assert.equal(byId("domainInput").value,"draft.test");
  assert.equal(byId("clearExclusions").hidden,true);
  assert.deepEqual(f.errors,[]);
});

test("a prévia diferencia domínios e origens, preserva todos os detalhes e a confirmação explícita", async t => {
  const excludedSites=Array.from({length:100},(_,i)=>"site"+i+".example");
  const f=await fixture({clearCookies:true,excludedSites,clearCache:true,cacheCleanupMode:"include",
    includedCacheSites:["demo.test:8080"], localStorageCleanupMode:"include"});
  t.after(f.close);
  const byId=id=>f.d.getElementById(id);
  assert.equal(byId("cookiesScope").textContent,"Todos os sites, exceto 100 domínios");
  assert.equal(byId("cacheScope").textContent,"Somente 1 domínio");
  assert.match(byId("localStorageScope").textContent,/Nenhum site/);
  assert.equal(byId("localStorageFilterInactive").hidden,false);
  assert.equal(byId("cacheFilterInactive").hidden,true);
  byId("clearNow").click();
  await tick();
  const dialog=f.d.querySelector("dialog[open]");
  const summary=dialog.querySelector("p").textContent;
  assert.match(summary,/100 domínios/);
  assert.match(summary,/desconectar/);
  assert.doesNotMatch(summary,/site0.example/);
  const [cache,cookies]=dialog.querySelectorAll("details");
  assert.equal(cookies.open,false);
  assert.equal(cache.querySelectorAll("li").length,2);
  assert.match(cache.textContent,/https:\/\/demo.test:8080/);
  assert.equal(cookies.querySelectorAll("li").length,200);
  cookies.querySelector("summary").click();
  assert.ok(cookies.open);
  assert.equal(f.requests.length,0);
  dialog.querySelector("[data-confirm=cancel]").click();
  assert.equal(f.requests.length,0);
  await f.w.SuperPreferences.locale.set("en");
  await tick();
  assert.equal(byId("cookiesScope").textContent,"All sites except 100 domains");
  assert.equal(byId("cacheScope").textContent,"Only 1 domain");
  assert.deepEqual(f.errors,[]);
});

test("autoplay combina permissão e busca, e abas indica o efeito da proteção persistida", async t => {
  const f=await fixture({autoplay:{enabled:false,siteSettings:{"a.test":"allow","b.test":"block","c.demo":"block"}},
    tabGuard:{enabled:false,scope:"every",singleNewTab:true,newTabLast:true}});
  t.after(f.close);
  const byId=id=>f.d.getElementById(id);
  assert.equal(byId("autoplayInactive").hidden,false);
  assert.equal(byId("tabExitHelp").hidden,true);
  assert.match(byId("tabGuardEffect").textContent,/desativada/);
  byId("autoplaySearch").value="test";
  byId("autoplaySearch").dispatchEvent(new f.w.Event("input"));
  await select(f,"autoplayFilter","block");
  assert.equal(byId("autoplayCount").textContent,"1 de 3");
  assert.equal(byId("autoplayRules").children.length,1);
  assert.match(byId("autoplayRules").textContent,/b.test/);
  assert.equal(f.local.autoplay.siteSettings["a.test"],"allow");
  byId("tabGuardEnabled").click();
  await tick();
  assert.equal(byId("tabExitHelp").hidden,false);
  assert.match(byId("tabGuardEffect").textContent,/Cada janela normal/);
  assert.equal(f.local.tabGuard.newTabLast,true);
  await f.w.SuperPreferences.locale.set("en");
  await tick();
  assert.equal(byId("autoplayCount").textContent,"1 of 3");
  assert.match(byId("tabGuardEffect").textContent,/Each regular window/);
  assert.deepEqual(f.errors,[]);
});

test("domínio inválido fica junto ao campo até a edição, sem alterar as três listas", async t => {
  const f = await fixture();
  t.after(f.close);
  const error = f.d.getElementById("error");
  for (const [tab, key] of [["exceptions","excludedSites"],["cache","excludedCacheSites"],["local-storage","excludedLocalStorageSites"]]) {
    f.d.getElementById("tab-"+tab).click();
    const input = f.d.querySelector("#panel-"+tab+" [data-domain-input]");
    const before = f.local[key];
    input.value = "invalid domain";
    input.dispatchEvent(new f.w.KeyboardEvent("keydown", {key:"Enter", bubbles:true}));
    await tick();
    assert.equal(error.hidden,false);
    assert.equal(input.closest("label").nextElementSibling,error);
    assert.equal(input.getAttribute("aria-invalid"),"true");
    assert.equal(input.getAttribute("aria-describedby"),"error");
    assert.deepEqual(f.local[key],before);
    input.value = "example.test";
    input.dispatchEvent(new f.w.Event("input",{bubbles:true}));
    assert.equal(error.hidden,true);
    assert.equal(error.previousElementSibling.id,"preferenceFeedback");
    assert.equal(input.hasAttribute("aria-invalid"),false);
    assert.equal(input.hasAttribute("aria-describedby"),false);
  }
});

test('acompanhar favoritos grava a pasta e o modo, permite repetir falhas e preserva a lista', async t => {
  const name = 'cleanupWatch:excludedSites';
  let fail = true;
  const f = await fixture({}, {set(values) {
    if (values[name] && fail) throw Error('storage failed');
  }});
  t.after(f.close);
  const get = id => f.d.getElementById(id);
  get('loadFolders').click();
  await tick();
  get('includeSubfolders').click();
  await tick();
  get('bookmarkWatch').click();
  await tick();
  assert.equal(f.local[name], undefined);
  assert.ok(get('bookmarkWatch').checked);
  fail = false;
  get('bookmarkWatchSave').querySelector('button').click();
  await tick();
  assert.deepEqual(f.local[name], {id:'1',label:'Sites',recursive:false,route:['title:Sites'],seen:['cookie.example','new.example']});
  assert.deepEqual(f.local.excludedSites,['cookie.example']);
  for (const mode of ['include','exclude']) {
    get('importMode').value = mode;
    get('importMode').dispatchEvent(new f.w.Event('change',{bubbles:true}));
    await tick();
    assert.equal(get('bookmarkWatch').checked,mode === 'exclude');
  }
  get('bookmarkWatch').click();
  await tick();
  assert.equal(f.local[name],null);
  assert.deepEqual(f.local.excludedSites,['cookie.example']);
});
