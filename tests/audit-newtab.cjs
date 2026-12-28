// Run from the repository root with node --test tests/audit-newtab.cjs
const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-ts.cjs');
const mock={'../../../locales/ui':{t:x=>x}};
const native={UNSPLASH_API_KEY:undefined,GIPHY_API_KEY:undefined,structuredClone,AbortController,Headers,Request,URLSearchParams,fetch:async()=>{throw Error('No network')}};
const engine=name=>load('newtab/engine/'+name+'.ts',native);
const DB=engine('database'), {settings}=engine('settings'), {connect}=engine('persistence'), {extensionPort,indexedDBPort}=engine('browser-storage');
test('disposing before the timer runs drains the latest edit before closing the port',async()=>{
 const db=DB.init(),calls=[];
 const session=await connect(db,{read:async()=>[],write:async changes=>calls.push(JSON.stringify(changes)),close:()=>calls.push('closed')});
 DB.put(db,'note','first');DB.put(db,'note','last');
 session.dispose();session.dispose();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,['[["note","last"]]','closed']);
});
const plugin=(name,env={})=>load('newtab/src/plugins/'+name+'.ts',{...native,...env},mock);
const bg={id:'bg',key:'background/colour',display:{}},widget={id:'note',key:'widget/notes',order:0,display:{position:'middleCentre'}};
const good={version:3,background:bg,'widget/note':widget,'data/note':{items:['original']}};
const legacy={backgrounds:[{...bg,active:true}],widgets:[widget],data:{note:{items:['legacy']}}};
for(const [label,source] of Object.entries({
 future:{...good,version:4},'future with legacy fields':{...legacy,version:4},'large backup':{...good,'data/note':'a'.repeat(2097152)},
 'deep backup':{...good,'data/note':Array.from({length:65}).reduce(x=>[x],0)},'invalid timezone':{...good,timeZone:'Invalid/Zone'},
 'duplicate widgets':{...legacy,widgets:[widget,widget]},'collision background/widget':{...good,background:{...bg,id:'note'}},
 'invalid position':{...good,'widget/note':{...widget,display:{position:'invalid'}}},'nonfinite order':{...good,'widget/note':{...widget,order:NaN}},
})){
 test('Import preserves existing layout and cache: '+label,()=>{
 const db=DB.init(), cache=DB.init(), store=settings(db,cache);
 store.importStore(good);DB.put(cache,'bg',new Uint8Array([1,2]));
 const before=store.exportStore();let rejected=false;try{store.importStore(source)}catch{rejected=true}
 assert.deepEqual({same:before===store.exportStore(),cached:DB.get(cache,'bg')?.length,rejected},{same:true,cached:2,rejected:true});
 });
}
test('Adjacent reorder only writes the two changed records',async()=>{
 const db=DB.init(),store=settings(db,DB.init()), sizes=[];
 const port=await connect(db,{read:async()=>[],write:async rows=>sizes.push(rows.length)});
 try{for(let i=0;i<1000;i++) DB.put(db,'widget/'+i,{...widget,id:String(i),order:i});
 await port.flush();store.reorderWidget(10,11);await port.flush();assert.deepEqual(sizes,[1000,2])}finally{port.dispose()}
});
test('10k edits coalesce to one native batch of 10 keys, keeping latest values',async()=>{
 const db=DB.init(), out=[];
 const session=await connect(db,{read:async()=>[],write:async changes=>out.push(changes)});
 try{for(let i=0;i<10000;i++)DB.put(db,'key'+i%10,i);
 await session.flush();assert.equal(out.length,1);assert.equal(out[0].length,10);for(const [key,val] of out[0])assert.equal(val,9990+Number(key.slice(3)))}finally{session.dispose()}
});
test('Partial native write is retryable after remove fails',async()=>{
 const area={'demo/stale':'old','other/foo':'keep'};let fail=true;
 const db=DB.init(), port=extensionPort({get:async()=>area,set:async entries=>Object.assign(area,entries),remove:async keys=>{if(fail)throw Error('busy');for(const k of keys)delete area[k]}},undefined,'demo','sync');
 const session=await connect(db,port);
 try{DB.replace(db,[['changed',1]]);await assert.rejects(session.flush());fail=false;await session.flush();assert.deepEqual(area,{'demo/changed':1,'other/foo':'keep'})}finally{session.dispose()}
});
test('IndexedDB rejects a malformed record without committing any part of the transaction',async()=>{
 const idb=new (require('../newtab/node_modules/fake-indexeddb').IDBFactory)(), name='offline-test';
 const a=indexedDBPort(idb,name);await a.read();await a.write([['item','before']]);
 await assert.rejects(a.write([['item','after'],['uncloneable',()=>0]]));a.close();
 const b=indexedDBPort(idb,name);try{assert.equal(new Map(await b.read()).get('item'),'before')}finally{b.close()}
});
test('Legacy migration resumes image persistence after initial cache failure',async()=>{
 const {migrateLegacy}=engine('migration');let saved=false,removed=false,persisted=[];
 const ports={read:async()=>legacy,readCache:async()=>({bg:'image'}),remove:async()=>{removed=true}};
 const run=async fail=>{
  const db=DB.init(),cache=DB.init();DB.replace(db,structuredClone(persisted));
  return migrateLegacy(db,cache,settings(db,cache).importStore,{flush:async()=>{persisted=structuredClone([...db])}},{flush:async()=>{if(fail)throw Error('quota');saved=DB.get(cache,'bg')==='image'}},ports);
 };
 await assert.rejects(run(true));assert.equal(removed,false);await run(false);assert.equal(saved,true);assert.equal(removed,true)
});
const provider='backgrounds/shared/provider', base='superNewtab:imageProviders';
function storage(){let state={};return {local:{get:async()=>structuredClone(state),set:async obj=>Object.assign(state,obj)},read:()=>state[base]}}
for(const tabs of [1,2])test('Concurrent provider settings survive across '+tabs+' tab(s)',async()=>{
 const area=storage(),context={browser:{storage:area}},a=plugin(provider,context),b=tabs===1?a:plugin(provider,context);
 await Promise.all([a.saveProviderKey('unsplash','sample-u'),b.saveProviderKey('giphy','sample-g')]);assert.deepEqual(Object.keys(area.read()).sort(),['giphy','unsplash'])
});
const example={latitude:0,longitude:0,units:'si'};
const row={time:[1],temperature_2m:[12],apparent_temperature:[10],weathercode:[1],relativehumidity_2m:[90]};
const game={gameId:'a',period:{current:1,maxRegular:4},hTeam:{triCode:'ABC',logo:'https://example.invalid/a'},vTeam:{triCode:'XYZ'}};
function env(fetch){return {fetch,browser:{storage:{local:{get:async()=>({[base]:{unsplash:'fake-u',giphy:'fake-g'}})}}}}}
const gif={data:{url:'https://giphy.com/gifs/test',images:{original:{url:'https://media.giphy.com/test.gif'}}}};
const loader={count:0,push(){this.count++},pop(){this.count--}};
const apis={
 'widgets/weather/api':mod=>mod.forecast(example),'widgets/nba/api':mod=>mod.schedule(),
 'widgets/ipInfo/api':mod=>mod.getIpInfo(loader),'backgrounds/giphy/api':mod=>mod.getGif({tag:'test',nsfw:false},loader),
 'backgrounds/unsplash/api':mod=>mod.fetchImages({by:'search',search:'test'})
};
for(const [name,call] of Object.entries(apis))test(name+' rejects errors, malformed JSON and transport failures, omits credentials',async()=>{
 let calls=[],status;
 const obj=plugin(name,env(async (url,opt)=>{calls.push({url,opt});if(!status)throw Error('offline');return new Response('bad-json',{status})}));
 for(status of [200,401,403,429,500,503,0]){
 await assert.rejects(call(obj),err=>!/fake-[ug]/.test(err.message));assert.equal(loader.count,0)
 }
 assert.equal(calls.length,7);
 for(const {url,opt} of calls){
  assert.equal(opt.credentials,'omit');assert.match(String(url.url||url),/^https:/);
  if(name.startsWith('backgrounds')){
   assert.equal(opt.redirect,'error');
   assert.equal(opt.cache,'no-store');
   assert.equal(opt.referrerPolicy,'no-referrer');
  }
 }
});
test('GIPHY rejects incorrect media and balances loader',async()=>{
 let n=0;const api=plugin('backgrounds/giphy/api',env(async()=>++n===1?Response.json(gif):new Response('empty',{headers:{'content-type':'text/plain'}})));
 await assert.rejects(apis['backgrounds/giphy/api'](api),e=>e.code==='image');assert.equal(loader.count,0)
});
test('Unsplash caps the requested ten-photo batch',async()=>{
 const photo={urls:{raw:'https://images.unsplash.com/photo'},user:{name:'author',links:{html:'https://unsplash.com/user'}},links:{html:'https://unsplash.com/photo'}};
 const api=plugin('backgrounds/unsplash/api',env(async()=>Response.json(Array(1000).fill(photo))));
 const images=await api.fetchImages({by:'search'});assert.ok(images.length<=10,'batch returned '+images.length+' entries')
});
test('Unsplash resolution stays between 1920 and 3840 in 240px increments',()=>{
 const api=plugin('backgrounds/unsplash/api');for(let w=1;w<=7680;w+=7)for(let scale of [.5,1,1.25,2,3]){const x=api.calculateWidth(w,scale);assert.ok(x>=1920&&x<=3840&&x%240===0)}
});
test('Weather rejects malformed parallel arrays',async()=>{
 const mod=plugin('widgets/weather/api',env(async()=>Response.json({hourly:{...row,time:[1,2]}})));await assert.rejects(mod.forecast(example))
});
test('Weather rejects impossible humidity',async()=>{
 const mod=plugin('widgets/weather/api',env(async()=>Response.json({hourly:{...row,relativehumidity_2m:[150]}})));await assert.rejects(mod.forecast(example))
});
test('Weather omits request when coordinates invalid',async()=>{
 let calls=0;const mod=plugin('widgets/weather/api',env(async()=>{calls++;throw Error('bad')}));for(const latitude of [91,-91,Infinity,null,'0'])await assert.rejects(mod.forecast({...example,latitude}));assert.equal(calls,0)
});
test('NBA partial GraphQL response with errors cannot replace cache',async()=>{
 const mod=plugin('widgets/nba/api',env(async()=>Response.json({errors:[{message:'partial'}],data:{schedule:[game]}})));await assert.rejects(mod.schedule())
});
test('NBA rejects a non-text logo before the renderer calls startsWith',async()=>{
 const mod=plugin('widgets/nba/api',env(async()=>Response.json({data:{schedule:[{...game,hTeam:{...game.hTeam,logo:123}}]}})));
 await assert.rejects(mod.schedule())
});
test('IP widget rejects an invalid address',async()=>{
 const mod=plugin('widgets/ipInfo/api',env(async()=>Response.json({success:true,ip:'invalid-address'})));await assert.rejects(mod.getIpInfo(loader))
});
test('A pagehide without beforeunload persists a pending edit',async()=>{
 const events=new Map(),saved={};
 const window={addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k)};
 const sync={get:async()=>({}),set:async obj=>Object.assign(saved,obj),remove:async()=>{}};
 const storage=load('newtab/src/lib/db/storage.ts',{...native,window,browser:{storage:{sync}}});
 const db=DB.init();await storage.extension(db,'tabliss/config','sync');
 DB.put(db,'focus',true);events.get('pagehide')({persisted:false});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(saved['tabliss/config/focus'],true);
});
