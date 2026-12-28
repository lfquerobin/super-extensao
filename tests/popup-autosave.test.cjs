const {test} = require('node:test');
const assert = require('node:assert/strict');
const {fixture} = require('./popup-fixture.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));
test('duas janelas preservam domínios adicionados em paralelo', async t => {
  const a = await fixture(), b = await fixture();
  t.after(a.close); t.after(b.close);
  b.w.chrome.storage.local = a.w.chrome.storage.local;
  let queue = Promise.resolve();
  const locks = { request(name, run) {
    assert.equal(name, 'super-extension:popup-settings');
    queue = queue.then(run);
    return queue;
  }};
  for (const f of [a,b]) Object.defineProperty(f.w.navigator, 'locks', {value:locks});
  assert.deepEqual(await Promise.all([a.w.addDomains(['left.test']), b.w.addDomains(['right.test'])]), [1,1]);
  assert.deepEqual([...a.local.excludedSites].sort(), ['cookie.example','left.test','right.test']);
  await settle();
});
function change(f, id, value) {
  const input = f.d.getElementById(id);
  input.value = value;
  input.dispatchEvent(new f.w.Event('change'));
}
function holdFirst(key) {
  let release, active = 0;
  const gate = new Promise(resolve => { release = resolve; });
  return {
    release, peak:0, writes:[],
    async set(values) {
      if (!(key in values)) return;
      this.writes.push(values[key]);
      this.peak = Math.max(this.peak, ++active);
      if (this.writes.length === 1) await gate;
      active--;
    }
  };
}
test('ao editar idioma e tema em paralelo, o sucesso permanece silencioso', async t => {
  const gate = holdFirst('theme');
  const f = await fixture({}, gate);
  t.after(f.close);
  const host = f.d.getElementById('preferenceFeedback');
  change(f, 'theme', 'light');
  await settle();
  change(f, 'language', 'en');
  await settle();
  assert.equal(host.querySelector('#themeSave').textContent, '');
  assert.equal(host.querySelector('#languageSave [data-state=success]'), null);
  gate.release();
  await settle();
  assert.equal(host.querySelectorAll('[data-state=success]').length, 0);
  assert.equal(host.querySelector('#themeSave').textContent, '');
  change(f, 'theme', 'dark');
  await settle();
  assert.equal(host.querySelector('#languageSave').textContent, '');
  assert.equal(host.querySelector('#themeSave [data-state=success]'), null);
});

test('a troca de idioma mantém a falha de tema traduzida até repetir a gravação', async t => {
  let fail = true;
  const f = await fixture({}, {set(values) { if ('theme' in values && fail) throw Error('write'); }});
  t.after(f.close);
  change(f, 'theme', 'light');
  await settle();
  change(f, 'language', 'en');
  await settle();
  assert.match(f.d.querySelector('#themeSave [role=alert]').textContent, /Try again/i);
  f.d.getElementById('tab-tabs').click();
  assert.equal(f.d.getElementById('languageSave').textContent, '');
  assert.ok(f.d.querySelector('#themeSave [role=alert]'));
  fail = false;
  f.d.querySelector('#themeSave button').click();
  await settle();
  assert.equal(f.local.theme, 'light');
  assert.equal(f.d.querySelector('#themeSave [data-state=success]'), null);
  assert.equal(f.d.getElementById('languageSave').textContent, '');
});
for (const [id,key,steps,field] of [
  ['autoplayDefault','autoplay',['allow','block'],'globalBehavior'],
  ['tabGuardScope','tabGuard',['first','last','every'],'scope'],
  ['theme','theme',['dark','light','system']],
  ['language','tabliss/config/locale',['en','pt-BR','en']]
]) test(id+' mantém a última edição após reabrir',async t=>{
  const gate = holdFirst(key);
  const f = await fixture({},gate);
  t.after(f.close);
  for (const value of steps) {change(f,id,value); await settle();}
  gate.release();
  await settle();
  const saved = (key in f.local ? f.local : f.sync)[key];
  assert.equal(field ? saved[field] : saved,steps.at(-1));
  assert.equal(gate.peak,1);
  const reopened = await fixture(f.local,{sync:f.sync});
  t.after(reopened.close);
  assert.equal(reopened.d.getElementById(id).value,steps.at(-1));
});
test('cache falha sem sucesso estático, traduz e repete sem limpar',async t=>{
  let fail = true;
  const f = await fixture({clearCache:false},{set(values){
    if (fail && 'clearCache' in values) throw Error('cache');
  }});
  t.after(f.close);
  const panel = f.d.querySelector('#panel-cleanup');
  const cache = f.d.querySelector('#clearCache');
  cache.click();
  await settle();
  assert.equal(cache.checked,true);
  assert.equal(f.local.clearCache,false);
  assert.doesNotMatch(panel.textContent,/Salvo automaticamente/);
  assert.match(panel.querySelector('[role=alert]').textContent,/Tentar novamente/);
  change(f,'language','en');
  await settle();
  assert.match(panel.querySelector('[role=alert]').textContent,/Try again/i);
  fail=false;
  panel.querySelector('[role=alert] button').click();
  await settle();
  assert.equal(f.local.clearCache,true);
  assert.equal(panel.querySelector('[role=alert]'),null);
  assert.equal(panel.querySelector('#cleanupSave').textContent,'');
  assert.deepEqual(f.requests,[]);
});

test('Autoplay rejeita arquivos inteiros sem converter itens e mescla uma nova tentativa válida', async t => {
  const previous = {enabled:true, globalBehavior:'block', siteSettings:{'old.test':'block'}};
  let writes = 0;
  const f = await fixture({autoplay:structuredClone(previous)}, {
    set(values) { if ('autoplay' in values) writes++; }
  });
  t.after(f.close);
  f.d.querySelector('#tab-autoplay').click();
  const input = f.d.querySelector('#autoplayImportFile');
  const error = f.d.querySelector('#error');
  async function read(text, size = 10, expectedError) {
    Object.defineProperty(input, 'value', {configurable:true, writable:true, value:'rules.json'});
    Object.defineProperty(input, 'files', {configurable:true, value:[{text, size}]});
    input.dispatchEvent(new f.w.Event('change'));
    await settle();
    assert.equal(input.value, '');
    if (expectedError) {
      assert.equal(writes, 0);
      assert.deepEqual(f.local.autoplay, previous);
      assert.equal(f.d.querySelector('#autoplaySave [data-state="success"]'), null);
      assert.equal(error.hidden, false);
      assert.equal(error.textContent, expectedError);
    }
  }
  await read(async () => '[null, true, 123, ["site.example"]]', 40, 'Arquivo de regras inválido.');
  assert.equal(error.getAttribute('role'), 'alert');
  change(f, 'language', 'en');
  await settle();
  assert.equal(error.textContent, 'Invalid rules file.');
  for (const json of ['PRIVATE_TEST', 'null', '{}', '[{}]', '[{"toString":"PRIVATE_TEST"}]',
    '["example.test",true]', '[["site.example"]]', '{"siteSettings":[]}']) {
    await read(async () => json, json.length, 'Invalid rules file.');
  }
  await read(async () => { throw Error('PRIVATE_TEST'); }, 10, 'Invalid rules file.');
  await read(async () => '[]', 2, 'No valid rules found in the file.');
  await read(async () => '[]', 1024 * 1024 + 1, 'The rules file must be 1 MB or smaller.');
  await read(async () => '["EXAMPLE.test"]', 1024 * 1024);
  assert.equal(error.hidden, true);
  await read(async () => '{"siteSettings":{"deny.test":"block","pass.test":"allow"}}');
  assert.equal(writes, 2);
  const reopened = await fixture(f.local);
  t.after(reopened.close);
  assert.deepEqual(reopened.local.autoplay.siteSettings, {
    'old.test':'block', 'example.test':'allow', 'deny.test':'block', 'pass.test':'allow'
  });
  assert.equal(reopened.d.querySelectorAll('#autoplayRules select').length, 4);
});

test('Autoplay valida domínios e combina edições com uma alteração externa durante a gravação', async t => {
  const gate = holdFirst('autoplay');
  const f = await fixture({}, gate);
  t.after(f.close);
  const input = f.d.querySelector('#autoplayDomain');
  const add = value => {
    input.value = value;
    f.d.querySelector('#autoplayForm').requestSubmit();
  };
  f.d.querySelector('#tab-autoplay').click();
  add('*.example');
  await settle();
  assert.equal(gate.writes.length,0);
  assert.equal(f.d.querySelector('#error').hidden,false);
  add('a.example');
  await settle();
  add('b.example');
  input.value = 'draft.example';
  change(f,'autoplayDefault','allow');
  f.d.querySelector('#tab-tabs').click();
  await f.w.chrome.storage.local.set({autoplay:{enabled:false,siteSettings:{'external.example':'block'}}});
  change(f,'language','en');
  await settle();
  assert.equal(f.d.querySelector('#autoplayDefault').value,'allow');
  assert.equal(f.d.querySelector('#autoplaySave').textContent,'');
  assert.equal(f.d.querySelector('#panel-autoplay').hidden,true);
  assert.equal(f.d.querySelector('#popupStatus').textContent,'');
  gate.release();
  await settle();
  assert.deepEqual(f.local.autoplay,{enabled:false,globalBehavior:'allow',
    siteSettings:{'a.example':'allow','b.example':'allow','external.example':'block'}});
  assert.equal(input.value,'draft.example');
  assert.equal(f.d.querySelector('#error').hidden,true);
  assert.equal(f.d.querySelector('#tabsSave').textContent,'');
  assert.equal(f.d.querySelector('#autoplaySave').textContent,'');
});

test('falha antiga não apaga o último valor e a falha atual permite repetir no tema Sistema', async t => {
  const gate = holdFirst('theme');
  let failures = 2;
  const f = await fixture({}, {async set(values) {
    if (!('theme' in values)) return;
    await gate.set(values);
    if (failures-- > 0) throw Error('write');
  }});
  t.after(f.close);
  change(f,'theme','light');
  await settle();
  change(f,'theme','system');
  gate.release();
  await settle();
  assert.deepEqual(gate.writes,['light','system']);
  assert.equal(f.d.querySelector('#theme').value,'system');
  assert.equal(f.local.theme,undefined);
  f.d.querySelector('#themeSave button').click();
  await settle();
  assert.equal(f.local.theme,'system');
  assert.equal(f.d.documentElement.dataset.superTheme,'light');
  assert.equal(f.d.querySelector('#themeSave button'),null);
});

test('Abas conserva campos independentes após falha antiga e aceita alterações externas',async t=>{
  const gate = holdFirst('tabGuard');
  const f = await fixture({}, {async set(values) {
    if (!values.tabGuard) return;
    await gate.set(values);
    if (gate.writes.length===1) throw Error('old');
  }});
  t.after(f.close);
  change(f,'tabGuardScope','first');
  await settle();
  f.d.querySelector('#singleNewTab').click();
  f.d.querySelector('#newTabLast').click();
  change(f,'tabGuardScope','every');
  gate.release();
  await settle();
  assert.deepEqual(f.local.tabGuard,{enabled:true,scope:'every',singleNewTab:true,newTabLast:true});
  assert.equal(f.d.querySelector('#tabsSave [data-state]'),null);
  await f.w.chrome.storage.local.set({tabGuard:{scope:'last'}});
  await settle();
  assert.equal(f.d.querySelector('#tabGuardScope').value,'last');
});

test('preset não desfaz edição posterior nem grava cookies sem confirmação',async t=>{
  const gate = holdFirst('clearCache');
  const f = await fixture({},gate);
  t.after(f.close);
  f.d.querySelector('[data-preset=standard]').click();
  await settle();
  f.d.querySelector('#clearCache').click();
  f.d.querySelector('#clearFormData').click();
  gate.release();
  await settle();
  assert.deepEqual(gate.writes,[true,false]);
  assert.equal(gate.peak,1);
  assert.equal(f.local.clearFormData,true);
  assert.equal(f.d.querySelector('#clearCache').checked,false);
  f.d.querySelector('#clearCookies').click();
  f.d.querySelector('dialog button').click();
  await settle();
  f.d.querySelector('[data-preset=strong]').click();
  f.d.querySelector('dialog button').click();
  await settle();
  assert.equal(f.local.clearCookies,false);
  assert.equal(f.d.querySelector('#clearCookies').checked,false);
  assert.deepEqual(f.requests,[]);
});

test('Autoplay refaz a leitura se uma regra chega antes da mutação e preserva a edição rejeitada',async t=>{
  let release, hold = false, fail = true;
  const gate = new Promise(resolve=>{release=resolve;});
  const f = await fixture({},{
    async get(keys) {
      if (hold && keys.autoplay) {hold=false; await gate;}
    },
    set(values) {
      if (fail && values.autoplay?.globalBehavior==='allow') throw Error('write');
    }
  });
  t.after(f.close);
  hold=true;
  change(f,'autoplayDefault','allow');
  await settle();
  await f.w.chrome.storage.local.set({autoplay:{siteSettings:{'external.example':'allow'}}});
  release();
  await settle();
  assert.equal(f.d.querySelector('#autoplayDefault').value,'allow');
  assert.equal(f.d.querySelector('#autoplaySave [data-state]').dataset.state,'error');
  fail=false;
  f.d.querySelector('#autoplaySave button').click();
  await settle();
  assert.deepEqual(f.local.autoplay,{enabled:true,globalBehavior:'allow',siteSettings:{'external.example':'allow'}});
  assert.equal(f.d.querySelector('#autoplaySave [data-state]'),null);
});

test('uma nova edição de cache limpa o erro e não aciona a limpeza',async t=>{
  const f = await fixture({clearCache:false},{set(values){
    if (values.clearCache) throw Error('write');
  }});
  t.after(f.close);
  const cache=f.d.querySelector('#clearCache');
  cache.click();
  await settle();
  assert.ok(f.d.querySelector('#cleanupSave button'));
  cache.click();
  await settle();
  assert.equal(f.d.querySelector('#cleanupSave [data-state]'),null);
  assert.equal(f.d.querySelector('#cleanupSave button'),null);
  assert.equal(f.local.clearCache,false);
  assert.deepEqual(f.requests,[]);
});

test("Autoplay atualiza uma vez, mantém foco e filtra sem ler storage", async t => {
  const siteSettings = {"a.test":"block","b.test":"allow","c.test":"block"};
  let reads = 0, draws = 0;
  const f = await fixture({autoplay:{siteSettings}}, {get(keys){ if (keys.autoplay) reads++; }});
  t.after(f.close);
  f.d.getElementById("tab-autoplay").click();
  await settle();
  const original = f.w.SuperDomainList.renderDomainList;
  f.w.SuperDomainList.renderDomainList = (list,...args) => {
    if (list.id === "autoplayRules") draws++;
    original(list,...args);
  };
  const list = f.d.querySelector("#autoplayRules"), rows = [...list.children];
  const select = rows[1].querySelector("select");
  select.focus();
  select.value = "block";
  select.dispatchEvent(new f.w.Event("change"));
  await settle();
  assert.equal(draws,1);
  assert.equal(f.local.autoplay.siteSettings["b.test"],"block");
  assert.equal(f.d.activeElement,select);
  rows.forEach((row,i)=>assert.equal(list.children[i],row));
  const label = select.getAttribute("aria-label");
  change(f,"language","en");
  await settle();
  assert.notEqual(select.getAttribute("aria-label"),label);
  assert.equal(f.d.activeElement,select);
  const before = reads, search = f.d.querySelector("#autoplaySearch");
  search.focus();
  for (const value of ["b","b.test",""]) {
    search.value = value;
    search.dispatchEvent(new f.w.Event("input"));
    assert.equal(f.d.activeElement,search);
    assert.equal(list.children.length,value ? 1 : 3);
  }
  assert.equal(reads,before);
  assert.equal(list.children[1],rows[1]);
  for (const index of [0,1,0]) {
    const button = list.children[index].querySelector("button");
    button.focus();
    button.click();
    await settle();
    assert.equal(f.d.activeElement,list.querySelector("button") || f.d.querySelector("#autoplayDomain"));
  }
});

test("edições rápidas na mesma regra preservam o último valor e o controle focado", async t => {
  const gate = holdFirst("autoplay");
  const f = await fixture({autoplay:{siteSettings:{"a.test":"block"}}}, gate);
  t.after(f.close);
  f.d.getElementById("tab-autoplay").click();
  await settle();
  const select = f.d.querySelector("#autoplayRules select");
  select.focus();
  for (const value of ["allow","block"]) {
    select.value = value;
    select.dispatchEvent(new f.w.Event("change"));
    await settle();
  }
  assert.equal(gate.writes.length,1);
  gate.release();
  await settle();
  assert.equal(gate.peak,1);
  assert.deepEqual(gate.writes.map(v=>v.siteSettings["a.test"]),["allow","block"]);
  assert.equal(f.local.autoplay.siteSettings["a.test"],"block");
  assert.equal(select.value,"block");
  assert.equal(f.d.activeElement,select);
});
