const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const manifest = require('../manifest.json');
const {fixture, tick} = require('./popup-fixture.cjs');
const source = name => fs.readFileSync(require.resolve('../' + name), 'utf8');

function host(initial) {
  const state = {toolbarView:initial};
  let listener;
  const url = path => 'chrome-extension://test/' + path;
  const chrome = {
    action:{async setPopup({popup}) {state.popup = popup;}},
    sidePanel:{async setPanelBehavior({openPanelOnActionClick}) {state.panel = openPanelOnActionClick;}},
    runtime:{id:'test', getManifest:()=>manifest, getURL:url, onMessage:{addListener(fn){listener = fn;}}},
    storage:{local:{
      async get() {return state;},
      async set(values) {
        if (state.fail) throw Error('storage unavailable');
        if ('toolbarView' in values) state.toolbarView = values.toolbarView;
      }
    }}
  };
  const context = {chrome,console};
  vm.runInNewContext(source('toolbar-view.js'), context);
  const change = (view, path = manifest.side_panel.default_path) => new Promise(resolve => {
    const result = listener({action:'toolbar:setView',view}, {id:'test',url:url(path)}, response=>resolve(response.ok));
    if (!result) resolve('ignored');
  });
  return {state,change,context};
}

test('synced toolbar choices apply immediately and roll back on storage failure', async () => {
  const {state,context} = host('popup');
  await tick();
  context.chrome.storage.sync = {async set() {}};
  const file = 'sync/engine/settings-registry.cjs';
  context.module = {exports:{}};
  context.require = require('node:module').createRequire(require.resolve('../' + file));
  vm.runInNewContext(source(file), context);
  const apply = toolbarView => context.module.exports.apply(context.chrome, {appearance:{toolbarView}});
  await apply('sidepanel');
  assert.deepEqual(state,{toolbarView:'sidepanel',popup:'',panel:true});
  state.fail = true;
  await assert.rejects(apply('popup'), /storage unavailable/);
  assert.deepEqual(state,{toolbarView:'sidepanel',popup:'',panel:true,fail:true});
});

test('toolbar restores the saved view, rolls back on failure and serializes window requests', async () => {
  const {state,change} = host('sidepanel');
  await tick();
  assert.deepEqual(state,{toolbarView:'sidepanel',popup:'',panel:true});
  assert.equal(await change('unknown'),'ignored');
  assert.equal(await change('popup','popup.html.other'),'ignored');
  state.fail = true;
  assert.equal(await change('popup'),false);
  assert.deepEqual(state,{toolbarView:'sidepanel',popup:'',panel:true,fail:true});
  state.fail = false;
  assert.deepEqual(await Promise.all([change('sidepanel'),change('popup','options.html?section=modules')]),[true,true]);
  assert.deepEqual(state,{toolbarView:'popup',popup:'popup.html',panel:false,fail:false});
});

test('view selection stays editable on failure and confirms only after application', async t => {
  let respond;
  const f = await fixture({}, {configureChrome(api) {
    api.sidePanel = {setPanelBehavior(){}};
    api.action = {setPopup(){}};
    api.runtime.sendMessage = message => {
      assert.equal(message.view,'sidepanel');
      return new Promise(resolve => {respond = resolve;});
    };
  }});
  t.after(f.close);
  const select = f.d.getElementById('toolbarView');
  const feedback = f.d.getElementById('toolbarViewSave');
  assert.equal(select.value,'popup');
  select.value = 'sidepanel';
  select.dispatchEvent(new f.w.Event('change'));
  await tick();
  assert.equal(feedback.textContent, '');
  respond({ok:false});
  await tick();
  assert.equal(select.value,'sidepanel');
  feedback.querySelector('button').click();
  await tick();
  respond({ok:true});
  await tick();
  assert.equal(feedback.querySelector('[data-state=success]'), null);
  await f.w.chrome.storage.local.set({toolbarView:'popup'});
  assert.equal(select.value,'popup');
  assert.deepEqual(f.errors,[]);
});

test('side panel ignores popup height and follows only the latest active site', async t => {
  let activate, update, resolveOlder;
  const route = new URL(manifest.side_panel.default_path,'https://extension.test').search;
  const f = await fixture({popupHeight:360}, {route, configureChrome(api) {
    api.tabs = {
      query:async()=>[{url:'https://first.example'}],
      onActivated:{addListener(fn){activate = fn;}},
      onUpdated:{addListener(fn){update = fn;}}
    };
  }});
  t.after(f.close);
  f.w.eval(source('src/popup/popup-resize.js'));
  assert.ok(f.d.getElementById('popupResize').hidden);
  assert.ok(f.d.documentElement.classList.contains('side-panel'));
  assert.ok(f.d.getElementById('toolbarViewGroup').hidden);
  const host = f.d.getElementById('currentAutoplayHost');
  assert.equal(host.textContent,'first.example');
  let redraws = 0;
  f.w.SuperDomainList.renderDomainList = () => { redraws++; };
  f.w.chrome.tabs.query = () => new Promise(resolve=>{resolveOlder = resolve;});
  const older = activate();
  assert.ok(f.d.getElementById('currentAutoplayRule').disabled);
  f.w.chrome.tabs.query = async()=>[{url:'https://current.example/'}];
  update(1,{url:'https://current.example/'},{active:true});
  resolveOlder([{url:'https://older.example/'}]);
  await older;
  assert.equal(host.textContent,'current.example');
  f.w.chrome.tabs.query = async()=>[{windowId:5,url:'https://current.example/',pendingUrl:'https://pending.example/'}];
  await activate();
  assert.ok(f.d.getElementById('currentAutoplayRule').disabled);
  f.w.chrome.tabs.query = async()=>[{windowId:5,url:'https://site.example./'}];
  update(1,{status:'complete'},{active:true,windowId:5});
  await tick();
  assert.equal(host.textContent,'site.example');
  f.w.chrome.tabs.query = async()=>[{url:'chrome://settings'}];
  await activate({windowId:6});
  assert.equal(host.textContent,'site.example');
  await activate({windowId:5});
  assert.ok(f.d.getElementById('currentAutoplayRule').disabled);
  assert.equal(redraws,0);
  assert.deepEqual(f.errors,[]);
});
