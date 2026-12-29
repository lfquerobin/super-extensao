const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createTabResource}=require("../sync/engine/tabs.cjs");
const {synchronize}=require("../sync/engine/runner.cjs");
const {parseXbel,serializeXbel}=require("../sync/engine/tree.cjs");
const {parse,append}=require("../sync/engine/map-settings.cjs");
const spare="chrome-extension://local/spare-tab.html?window=8";
const tab=(id,url,extra={})=>({id,url,title:url,windowId:8,index:id,groupId:-1,...extra});
const group={windowId:8,id:7,title:"Research"};
function fixture(initial=[tab(1,"https://pinned.test/",{pinned:true}),tab(2,spare,{pinned:true}),tab(3,"https://editable.test/")]) {
  const list=structuredClone(initial),writes=[],groups=[{...group}];
  let next=40;
  function updateIndices() {
    for(const id of new Set(list.map(t=>t.windowId))) list.filter(t=>t.windowId===id).forEach((t,i)=>t.index=i);
  }
  function insert(t,index) {
    const before=list.filter(other=>other.windowId===t.windowId)[index];
    list.splice(before?list.indexOf(before):list.length,0,t);
    updateIndices();
  }
  updateIndices();
  const api={
    runtime:{getURL:path=>"chrome-extension://local/"+path},
    windows:{create:async({url})=>{const id=++next;await api.tabs.create({windowId:id,url});return {id};}},
    tabGroups:{
      query:async()=>groups,
      get:async id=>groups.find(g=>g.id===id),
      update:async(id,changes)=>Object.assign(await api.tabGroups.get(id),changes),
    },
    tabs:{
      query:async({windowId,groupId})=>list.filter(t=>(windowId===undefined || windowId===t.windowId) && (groupId===undefined || groupId===t.groupId)),
      get:async id=>list.find(t=>t.id===id),
      create:async({windowId,url,index})=>{
        const t=tab(++next,url,{windowId});
        insert(t,index);writes.push(["create",url]);return t;
      },
      update:async(id,changes)=>{
        const item=await api.tabs.get(id);
        if (changes.active) for (const t of list) if (t.windowId===item.windowId) t.active=t===item;
        writes.push(["update",id,changes.url]);Object.assign(item,changes);
      },
      group:async({tabIds,groupId,createProperties})=>{
        if (groupId===undefined) {groupId=++next;groups.push({id:groupId,...createProperties});}
        for (const id of tabIds) (await api.tabs.get(id)).groupId=groupId;
        return groupId;
      },
      move:async(id,{windowId,index})=>{
        writes.push(["move",id,index]);
        const t=await api.tabs.get(id);list.splice(list.indexOf(t),1);t.windowId=windowId;insert(t,index);
      },
      remove:async id=>{writes.push(["remove",id]);list.splice(list.findIndex(t=>t.id===id),1);updateIndices();},
    },
  };
  const profile={type:"google-drive",localRoot:"tabs",ignorePinnedTabs:true,bookmark_file:"tabs.xbel"};
  let file={exists:false},state,uploads=0;
  function run(dryRun=false) {
    return synchronize({dryRun,id:"example",profile,oauth:{},bookmarks:createTabResource(api,profile,state),storage:{
      async load(){return structuredClone(state);},async save(_,value){state=structuredClone(value);},
    },client:{
      async read(){return file;},async generateId(){return "remote";},
      async write(_,content,name,id,commit){
        uploads++;
        const revision="revision-"+uploads;
        if(profile.type==="git") await commit(revision);
        file={exists:true,id:"remote",content,revision};
      },
    }});
  }
  return {api,profile,writes,list,run,get state(){return state;},get uploads(){return uploads;},
    edit(fn){const tree=parse(file.content,parseXbel);fn(tree);file.content=append(serializeXbel(tree,99),tree);}};
}

test("pinned entries retain their previous URL and the spare tab is excluded even when pinned tabs sync",async()=>{
  const f=fixture();
  const tree=async cache=>(await createTabResource(f.api,f.profile,null,cache).getSubTree())[0].children[0].children;
  assert.deepEqual((await tree()).map(t=>t.id),["3"]);
  const old={children:[{id:1,title:"Old",url:"https://old.test/"}]};
  assert.equal((await tree(old))[0].url,"https://old.test/");
  const resource=createTabResource(f.api,f.profile,null,old);
  await assert.rejects(resource.update("1",{url:"https://example.test/"}),/SyncLocalTreeChanged/);
  await assert.rejects(resource.remove("1"),/SyncLocalTreeChanged/);
  await assert.rejects(resource.remove("2"),/SyncLocalTreeChanged/);
  f.profile.ignorePinnedTabs=false;
  assert.deepEqual((await tree()).map(t=>t.id),["1","3"]);
  assert.deepEqual(f.writes,[]);
});
test("existing internal pages stay open but remote navigation is rejected before writing",async()=>{
  const f=fixture([tab(1,"chrome://settings/"),tab(2,"https://allowed.test/")]);
  await f.run();
  f.edit(tree=>tree.children[0].children[1].url="chrome://extensions/");
  await assert.rejects(f.run(),/SyncInvalidUrl/);
  assert.equal(f.uploads,1);
  assert.equal(f.state.journal,null);
  assert.deepEqual(f.writes,[]);
});
test("same URL never reloads a page, changed URL navigates once",async()=>{
  const f=fixture(),resource=createTabResource(f.api,f.profile);
  await resource.update("3",{url:"https://editable.test"});
  await resource.update("3",{url:"https://changed.test/"});
  assert.deepEqual(f.writes,[["update",3,"https://changed.test/"]]);
});
test("window/group order and duplicates survive two syncs and a remote reorder",async()=>{
  const f=fixture([tab(1,"https://one.test/"),tab(2,"https://same.test/",{groupId:7}),tab(3,"https://same.test/",{groupId:7}),
    tab(4,"https://two.test/"),tab(5,"https://other.test/",{windowId:10})]);
  await f.run();await f.run();
  assert.equal(f.uploads,1);
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.state.tree.children[0].children.map(t=>t.title),["https://one.test/","Research","https://two.test/"]);
  assert.equal(f.state.tree.children[0].children[1].children.length,2);
  f.edit(tree=>{const nodes=tree.children[0].children;nodes.unshift(nodes.pop());});
  await f.run();await f.run();
  assert.deepEqual(f.writes,[["move",4,0]]);
  assert.equal(f.uploads,1);
});
test("new windows and groups use temporary tabs only during creation and remain stable on reload",async()=>{
  const f=fixture();await f.run();
  f.edit(tree=>tree.children.push({kind:"folder",title:"Window 1",id:"8",children:[
    {kind:"folder",id:"9",title:"Projects",children:[{kind:"bookmark",id:"10",title:"Example",url:"https://new.test/"}]},
  ]}));
  await f.run();
  assert.equal(f.list.length,4);
  assert.equal(f.list.at(-1).url,"https://new.test/");
  assert.equal(f.list.some(t=>t.url.startsWith("about:blank")),false);
  const actions=f.writes.length;await f.run();
  assert.equal(f.writes.length,actions);assert.equal(f.uploads,1);
});

test("restored tab and window IDs do not trigger upload or deletion",async()=>{
 const f=fixture([tab(1,"https://first.test/"),tab(2,"https://same.test/"),tab(3,"https://same.test/"),tab(4,"https://second.test/",{windowId:10})]);
 await f.run();
 for(const item of f.list){item.windowId+=100;item.id+=200;}
 await f.run();
 await f.run();
 assert.deepEqual(f.writes,[]);
 assert.equal(f.uploads,1);
 assert.equal(f.state.tree.children.length,2);
 assert.equal(f.state.tree.children[0].children.length,3);
});

test("pinned and active tabs and group appearance survive a remote edit",async()=>{
  const f=fixture([tab(1,"https://first.test/",{active:true}),tab(2,"https://second.test/",{groupId:7})]);
  f.profile.ignorePinnedTabs=false;
  await f.run();
  f.edit(tree=>{
    const [first,group]=tree.children[0].children;
    first.tabPinned=true;
    delete first.tabActive;
    group.groupColor="purple";
    group.children[0].tabActive=true;
  });
  await f.run();
  assert.equal(f.list[0].pinned,true);
  assert.equal(f.list[0].active,false);
  assert.equal(f.list[1].active,true);
  assert.equal((await f.api.tabGroups.get(7)).color,"purple");
  f.edit(tree=>{
    const [first,group]=tree.children[0].children;
    first.tabActive=true;
    delete group.children[0].tabActive;
    group.groupCollapsed=true;
  });
  await f.run();
  assert.equal((await f.api.tabGroups.get(7)).collapsed,true);
  assert.equal(f.list[0].active,true);
  const writes=f.writes.length;
  await f.run();
  assert.equal(f.writes.length,writes);
  assert.equal(f.uploads,1);
});

for (const type of ["git","google-drive"]) {
  function session(list) {
    const f=fixture(list);
    let data={};
    f.api.storage={session:{async get(){return {...data};},async set(value){Object.assign(data,value);}}};
    Object.assign(f.profile,{type,url:"https://repo.test/tabs.git",branch:"main"});
    f.restart=()=>{
      data={};
      for(const item of f.list){item.windowId+=100;item.id+=200;}
    };
    return f;
  }
  test(type+": a remote closure survives restart and a changed page title",async()=>{
    const f=session([tab(1,"https://a.test/"),tab(2,"https://b.test/")]);
    await f.run();
    f.edit(tree=>tree.children[0].children.pop());
    f.restart();
    f.list[1].title="Reloading";
    const confirmed=structuredClone(f.state);
    assert.equal((await f.run(true)).local,1);
    assert.deepEqual(f.state,confirmed);
    assert.deepEqual(f.writes,[]);
    await f.run();
    await f.run();
    assert.deepEqual(f.list.map(t=>t.url),["https://a.test/"]);
    assert.equal(f.uploads,1);
    assert.deepEqual(f.writes,[["remove",202]]);
  });
  test(type+": partial restore keeps the missing window, normal closures still propagate",async()=>{
    const f=session([tab(1,"https://a.test/"),tab(2,"https://b.test/",{windowId:9})]);
    await f.run();
    f.restart();
    f.list.pop();
    await f.run();
    assert.equal(f.uploads,1);
    assert.deepEqual(f.list.map(t=>t.url).sort(),["https://a.test/","https://b.test/"]);
    f.list.pop();
    await f.run();
    assert.equal(f.uploads,2);
    assert.equal(f.state.tree.children.length,1);
  });
  test(type+": restored windows follow their contents even with recycled IDs and duplicate URLs",async()=>{
    const f=session([tab(1,"https://shared.test/"),tab(2,"https://a.test/"),
      tab(3,"https://shared.test/",{windowId:9}),tab(4,"https://b.test/",{windowId:9})]);
    await f.run();
    f.restart();
    for(const item of f.list){item.windowId=117-item.windowId;item.id=205-item.id;}
    await f.run();
    await f.run();
    assert.equal(f.uploads,1);
    assert.deepEqual(f.writes,[]);
    assert.equal(f.state.mapping["window-9"],f.state.tree.children[0].id);
  });
  test(type+": a fresh session with unrelated content preserves the original window",async()=>{
    const f=session([tab(1,"https://a.test/")]);
    await f.run();
    f.restart();
    f.list[0].url=f.list[0].title="https://other.test/";
    await f.run();
    await f.run();
    assert.equal(new Set(f.list.map(t=>t.windowId)).size,2);
    assert.deepEqual(f.list.map(t=>t.url).sort(),["https://a.test/","https://other.test/"]);
    assert.equal(f.uploads,2);
  });
  test(type+": unnamed groups remain unnamed when Chromium changes IDs",async()=>{
    const f=session([tab(1,"https://a.test/",{groupId:7})]);
    const g=await f.api.tabGroups.get(7);
    g.title="";
    await f.run();
    f.restart();
    Object.assign(g,{windowId:108,id:27});
    f.list[0].groupId=27;
    await f.run();
    assert.equal(f.state.tree.children[0].children[0].title,"");
    assert.equal(f.uploads,1);
    assert.deepEqual(f.writes,[]);
  });
}
