const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const base=path.resolve(__dirname,'..');
function harness({deferHost = false, singleNewTab = false} = {}) {
  const events={};
  const event=name=>({addListener(fn){(events[name]||=[]).push(fn);}});
  let nextId=10;
  let windows=[{id:1,type:'normal',tabs:[{id:1,windowId:1,index:0,pinned:false,url:'https://example.com'}]}];
  const local={tabGuard:{enabled:true,scope:'every',singleNewTab}};
  const session={};
  let creates=0;
  const clone=x=>structuredClone(x);
  const emit=(name,...args)=>(events[name]||[]).forEach(fn=>fn(...args));
  const chrome={
    storage:{local:{async get(defaults){return {...clone(defaults),...clone(local)};},async set(data){Object.assign(local,data);}},session:{async get(defaults){return {...clone(defaults),...clone(session)};},async set(data){Object.assign(session,clone(data));}},onChanged:event('storage')},
    windows:{async getAll(){return clone(windows);},onCreated:event('windowCreated'),onRemoved:event('windowRemoved')},
    runtime:{getURL:file=>'chrome-extension://test/'+file,onStartup:event('startup'),onInstalled:event('installed')},
    tabs:{onCreated:event('created'),onUpdated:event('updated'),onRemoved:event('removed'),onAttached:event('attached'),onDetached:event('detached'),onMoved:event('moved'),onActivated:event('activated'),
      async query({windowId}){return clone(windows.find(win=>win.id===windowId)?.tabs || []);},
      async get(id){return clone(windows.flatMap(win=>win.tabs).find(tab=>tab.id===id));},
      async create(options){
        creates++;const win=windows.find(w=>w.id===options.windowId);if(!win)throw new Error('missing window');
        const tab={id:nextId++,windowId:win.id,index:options.index??win.tabs.length,pinned:!!options.pinned,url:options.url};
        win.tabs.splice(tab.index,0,tab);win.tabs.forEach((t,i)=>t.index=i);emit('created',clone(tab));return clone(tab);
      },
      async update(id,changes){for(const win of windows){const tab=win.tabs.find(t=>t.id===id);if(tab){Object.assign(tab,changes);emit('updated',id,changes,clone(tab));return clone(tab);}}},
      async remove(id){for(const win of windows){if(win.tabs.some(t=>t.id===id)){win.tabs=win.tabs.filter(t=>t.id!==id);win.tabs.forEach((t,i)=>t.index=i);emit('removed',id,{windowId:win.id,isWindowClosing:false});return;}}},
      async move(){}
    }
  };
  const ctx=vm.createContext({chrome,URL,console});
  let startHost;
  if (deferHost) {
    let start;
    let enabled = false;
    const ready = new Promise(resolve => {
      startHost = () => {
        enabled = true;
        start();
        resolve();
      };
    });
    ctx.SuperModuleHost = {
      isEnabled: () => enabled,
      isLoading: () => !enabled,
      onStop() {},
      register(_id, factory) { start = factory; },
      listen(_id, event, handler) { event.addListener((...args) => ready.then(() => handler(...args))); },
    };
  }
  vm.runInContext(fs.readFileSync(path.join(base,'navigation-rules.js'),'utf8'),ctx);
  vm.runInContext(fs.readFileSync(path.join(base,'src/tabs/tab-guard.js'),'utf8'),ctx);
  const settle=()=>new Promise(resolve=>setImmediate(()=>setImmediate(resolve)));
  return {emit,settle,chrome,local,session,startHost,get windows(){return windows;},set windows(value){windows=value;},get creates(){return creates;}};
}
test('escuta eventos de abas antes de o módulo carregar as preferências', async () => {
  const h = harness({deferHost:true});
  h.windows[0].tabs.push({id:2,windowId:1,index:1,pinned:false,url:'https://example.org'});
  h.emit('removed', 1, {windowId:1,isWindowClosing:true});
  h.windows[0].tabs.shift();
  h.startHost();
  await h.settle();
  assert.equal(h.creates, 0);
});
test('mantém a janela protegida quando duas novas guias são reduzidas a uma', async () => {
  const h = harness({singleNewTab:true});
  h.windows[0].tabs = [
    {id:1,windowId:1,index:0,pinned:false,url:'chrome://newtab/'},
    {id:2,windowId:1,index:1,pinned:false,url:'chrome://newtab/',active:true},
  ];
  await h.settle();
  assert.deepEqual(h.windows[0].tabs.map(tab => tab.id), [10, 2]);
  await h.chrome.tabs.remove(2);
  await h.settle();
  assert.deepEqual(h.windows[0].tabs.map(tab => [tab.id, tab.url]), [
    [10, 'chrome-extension://test/spare-tab.html'],
    [11, 'chrome://newtab/'],
  ]);
});
test('fechamento explícito de janela não cria novas abas mesmo com snapshot em transição',async()=>{
  const h=harness();await h.settle();
  assert.equal(h.creates,1);assert.equal(h.windows[0].tabs.length,2);
  const before=h.creates;
  h.emit('removed',1,{windowId:1,isWindowClosing:true});
  h.emit('activated',{tabId:10,windowId:1});
  await h.settle();assert.equal(h.creates,before);
  h.windows=[];h.emit('windowRemoved',1);await h.settle();
  assert.equal(h.creates,before);
});
test('ao desativar remove somente a reserva, preservando a aba do usuário',async()=>{
  const h=harness();await h.settle();
  h.local.tabGuard={enabled:false};h.emit('storage',{tabGuard:{newValue:h.local.tabGuard}},'local');await h.settle();
  assert.deepEqual(h.windows[0].tabs.map(t=>t.id),[1]);
});
test('reserva navegada pelo usuário deixa de ser propriedade da extensão',async()=>{
  const h=harness();await h.settle();
  const spare=h.windows[0].tabs.find(t=>t.id!==1);
  await h.chrome.tabs.update(spare.id,{url:'https://user.example'});await h.settle();
  h.local.tabGuard={enabled:false};h.emit('storage',{tabGuard:{newValue:h.local.tabGuard}},'local');await h.settle();
  assert.ok(h.windows[0].tabs.some(t=>t.id===spare.id));
});
test('desativar a proteção com apenas a reserva troca a página sem fechar a janela',async()=>{
  const h=harness();await h.settle();
  h.windows[0].tabs=h.windows[0].tabs.filter(tab=>tab.id===10);
  h.local.tabGuard={enabled:false};
  h.emit('storage',{tabGuard:{newValue:h.local.tabGuard}},'local');await h.settle();
  assert.deepEqual(h.windows[0].tabs.map(({id,pinned,url})=>[id,pinned,url]),[[10,false,'chrome://newtab/']]);
  assert.equal(h.creates,1);
});

test('a reserva não fecha a janela se a última aba comum sair depois da leitura inicial',async()=>{
  const h=harness();await h.settle();
  const snapshot=h.chrome.windows.getAll;
  h.chrome.windows.getAll=async()=>{
    const previous=await snapshot();
    h.windows[0].tabs=h.windows[0].tabs.filter(tab=>tab.id===10);
    return previous;
  };
  h.local.tabGuard={enabled:false};
  h.emit('storage',{tabGuard:{newValue:h.local.tabGuard}},'local');
  await h.settle();
  assert.deepEqual(h.windows[0].tabs.map(({id,pinned,url})=>[id,pinned,url]),[[10,false,'chrome://newtab/']]);
});

test('restauração tardia verifica os dois interruptores e respeita navegação pendente',async()=>{
  const url='chrome-extension://test/spare-tab.html';
  for (const [enabled,protection,pendingUrl,redirect] of [
    [false,true,undefined,true],[true,false,undefined,true],[true,true,undefined,false],
    [false,false,'https://site.test/',false],
  ]) {
    const updates=[];
    const chrome={runtime:{getURL:()=>url},storage:{local:{get:async()=>({'superModules:tabs':enabled,tabGuard:{enabled:protection}})}},
      tabs:{getCurrent:async()=>({id:42,url,pendingUrl}),update:async(id,options)=>updates.push([id,options.pinned,options.url])}};
    const ctx={chrome,console,document:{documentElement:{style:{}}},window:{addEventListener(){}},SuperPreferences:{bindTheme(){}}};
    vm.runInNewContext(fs.readFileSync(path.join(base,'spare-tab.js'),'utf8'),ctx);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(updates,redirect?[[42,false,'chrome://newtab/']]:[]);
  }
});
