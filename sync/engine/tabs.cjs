const {fail,normalizeUrl}=require("./tree.cjs");
const {find}=require("./local.cjs");

const {rematch,sessionId}=require("./restored-tabs.cjs");
const number=id=>Number(String(id).split("-").at(-1));
const windowId=id=>"window-"+id;
const groupId=id=>"group-"+id;
const folder=(id,title)=>({id,title,children:[]});
const asUrl=tab=>tab.pendingUrl || tab.url;
const normalUrl=value=>/^https?:\/\//i.test(value) || value==="about:blank" || value==="chrome://newtab/";

// Chromium exposes no title setter for a page, nor an order or title setter
// for windows. Keep those presentation fields in the confirmed snapshot.
// Native IDs, URLs, group membership and tab order always come from Chromium.
function createTabResource(api,profile,state={},legacy={}) {
  const {tabs,tabGroups,windows}=api;
  const spare=api.runtime.getURL("spare-tab.html");
  const ignored=t=>t.incognito || [t.url,t.pendingUrl].some(url=>url?.split(/[?#]/)[0]===spare);
  const pinned=t=>t.pinned && profile.ignorePinnedTabs;
  const aliases=new Map(), groupNames=new Map();
  const markers=new Set(state?.journal?.markers || []);
  let order=[],journal;
  function remember(node,localId) {
    if (!node || !localId) return;
    aliases.set(String(localId),node);
    if (String(localId).startsWith("window-")) order.push(String(localId));
  }
  function restore(tree) {
    if (!tree) return;
    order=[];
    function walk(node) {
      remember(node,node.id);
      for (const child of node.children || []) walk(child);
    }
    walk(tree);
  }
  if (state?.tree) {
    const inverse=Object.fromEntries(Object.entries(state.mapping || {}).map(([local,id])=>[id,local]));
    function walk(node) {
      remember(node,inverse[node.id]);
      for (const child of node.children || []) walk(child);
    }
    walk(state.tree);
  } else restore(legacy);
  function bind(plan) {
    journal=plan;
    restore(plan.expectedLocal);
    const op=plan.pending;
    if (op?.type==="create" && op.result) remember(op.item,op.result);
    if (op?.type==="update") aliases.set(op.id,{...aliases.get(op.id),...op.details});
  }
  if (state?.journal) bind(state.journal);

  let prepared;
  async function snapshot() {
    const list=await tabs.query({windowType:"normal"});
    const groups=new Map((await tabGroups.query({})).map(g=>[g.id,g]));
    return {list,groups};
  }
  async function getSubTree() {
    // Use the same snapshot for rematching and planning. The pre-write
    // validation must always read fresh tabs.
    const input=prepared || await snapshot();
    prepared=undefined;
    return [buildTree(input)];
  }
  function buildTree({list,groups}) {
    const result=folder("tabs",""),byWindow=new Map(),byGroup=new Map();
    for (const tab of list.filter(t=>!ignored(t)).sort((a,b)=>a.windowId-b.windowId || a.index-b.index)) {
      const id=String(tab.id),stored=aliases.get(id);
      if (pinned(tab) && !stored?.url) continue;
      const wid=windowId(tab.windowId);
      if (!byWindow.has(wid)) {
        const win=folder(wid,aliases.get(wid)?.title ?? "Window "+byWindow.size);
        byWindow.set(wid,win);
        result.children.push(win);
      }
      let parent=byWindow.get(wid);
      if (tab.groupId>=0) {
        const gid=groupId(tab.groupId),group=groups.get(tab.groupId);
        if (!group || group.windowId!==tab.windowId) fail("SyncLocalTreeChanged");
        if (!byGroup.has(gid)) {
          const child=folder(gid,group.title ?? groupNames.get(gid) ?? "");
          if (group.color && group.color!=="grey") child.groupColor=group.color;
          if (group.collapsed) child.groupCollapsed=true;
          byGroup.set(gid,child);
          parent.children.push(child);
        }
        parent=byGroup.get(gid);
      }
      if (markers.has(asUrl(tab))) continue;
      const url=normalizeUrl(pinned(tab)?stored.url:asUrl(tab));
      const title=stored?.url && normalizeUrl(stored.url)===url ? stored.title : tab.title || url;
      parent.children.push({id,title,url,
        ...((profile.ignorePinnedTabs ? stored?.tabPinned : tab.pinned) && {tabPinned:true}),
        ...(pinned(tab) ? stored?.tabActive && {tabActive:true} : tab.active && {tabActive:true}),
      });
    }
    const rank=new Map(order.map((id,i)=>[id,i]));
    result.children.sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
    return result;
  }
  async function prepareSession(id, previous) {
    const token=await sessionId(api,id);
    if (!previous.tree || previous.journal || (token && token===previous.tabSession))
      return {token};
    // Read without stale aliases, including when Chromium has recycled IDs.
    const saved=new Map(aliases), priorOrder=order;
    aliases.clear();
    order=[];
    prepared=await snapshot();
    const current=buildTree(prepared);
    if (!token && current.children.some(win=>saved.has(win.id))) {
      for (const [key,value] of saved) aliases.set(key,value);
      order=priorOrder;
      return {token};
    }
    const restored=rematch(current,previous.tree);
    const inverse=new Map(Object.entries(restored.mapping).map(([key,value])=>[value,key]));
    function apply(node) {
      remember(node,inverse.get(node.id));
      for (const child of node.children || []) apply(child);
    }
    apply(restored.tree);
    return {token,restored};
  }
  async function editable(id) {
    const tab=await tabs.get(Number(id));
    if (!tab || ignored(tab) || pinned(tab)) fail("SyncLocalTreeChanged");
    const expected=journal && find(journal.expectedLocal,String(id));
    if (expected?.url && normalizeUrl(asUrl(tab))!==expected.url) fail("SyncLocalTreeChanged");
    return tab;
  }
  async function location(parentId,index) {
    const group=parentId.startsWith("group-")?number(parentId):undefined;
    const win=group===undefined?number(parentId):(await tabGroups.get(group)).windowId;
    const all=await tabs.query({windowId:win});
    const list=all.filter(t=>!ignored(t) && !markers.has(asUrl(t)));
    const first=new Set();
    const entries=list.filter(t=>{
      if (group!==undefined) return t.groupId===group;
      if (!(t.groupId>=0)) return true;
      if (first.has(t.groupId)) return false;
      first.add(t.groupId);
      return true;
    });
    return {win,group,index:entries[index]?.index ?? (group!==undefined && entries.length?entries.at(-1).index+1:all.length)};
  }
  async function marker() {
    const url="about:blank#super-sync-"+crypto.randomUUID();
    markers.add(url);
    if (journal) {
      journal.markers=[...markers];
      await checkpoint(journal);
    }
    return url;
  }
  let checkpoint;
  async function clearMarkers(parentId,onlyEmpty=false) {
    const query=parentId.startsWith("window-")?{windowId:number(parentId)}:{groupId:number(parentId)};
    const list=await tabs.query(query);
    if (onlyEmpty && list.some(t=>!ignored(t) && !pinned(t) && !markers.has(asUrl(t)))) fail("SyncLocalTreeChanged");
    for (const t of list) {
      if (!markers.has(asUrl(t)) || ignored(t) || pinned(t)) continue;
      if (t.groupId>=0 && query.groupId===undefined) continue;
      const current=await tabs.get(t.id);
      if (markers.has(asUrl(current)) && !ignored(current) && !pinned(current)) await tabs.remove(t.id);
    }
  }
  // Removing the last tab would implicitly delete its group/window before
  // the folder operation is checkpointed. Keep it alive until then.
  async function retainParent(tab) {
    const group=tab.groupId>=0?tab.groupId:undefined;
    const query=group===undefined?{windowId:tab.windowId}:{groupId:group};
    const siblings=await tabs.query(query);
    if (siblings.some(t=>t.id!==tab.id && !ignored(t) && (!pinned(t)||aliases.has(String(t.id))))) return;
    const hold=await tabs.create({windowId:tab.windowId,url:await marker(),active:false});
    if (group!==undefined) await tabs.group({tabIds:[hold.id],groupId:group});
  }
  async function create({parentId,index,title,url}) {
    let id;
    if (parentId==="tabs") {
      const win=await windows.create({focused:false,url:await marker()});
      id=windowId(win.id);
    } else {
      const dest=await location(parentId,index);
      if (url && !normalUrl(url)) fail("SyncInvalidUrl");
      const tab=await tabs.create({windowId:dest.win,index:dest.index,url:url || await marker(),active:false});
      if (url) {
        id=String(tab.id);
        if (dest.group!==undefined) await tabs.group({tabIds:[tab.id],groupId:dest.group});
      } else {
        const group=await tabs.group({tabIds:[tab.id],createProperties:{windowId:dest.win}});
        await tabGroups.update(group,{title});
        id=groupId(group);
        groupNames.set(id,title);
      }
      await clearMarkers(parentId);
    }
    remember({title,url},id);
    return {id};
  }
  async function update(id,changes) {
    if (id.startsWith("group-")) {
      await tabGroups.update(number(id),{title:changes.title});
      groupNames.set(id,changes.title);
    } else if (!id.startsWith("window-")) {
      const tab=await editable(id);
      if (changes.url && normalizeUrl(asUrl(tab))!==normalizeUrl(changes.url)) {
        if (!normalUrl(changes.url)) fail("SyncInvalidUrl");
        await tabs.update(tab.id,{url:changes.url});
      }
    }
    aliases.set(id,{...aliases.get(id),...changes});
  }
  async function writeMetadata({id,key,value}) {
    if (key === "groupColor" || key === "groupCollapsed") {
      if (!id.startsWith("group-")) fail("SyncInvalidFile");
      const settings = key === "groupColor" ? {color:value || "grey"} : {collapsed:value === true};
      await tabGroups.update(number(id),settings);
      return;
    }
    if (!/^[0-9]+$/.test(id)) fail("SyncInvalidFile");
    const tab = await editable(id);
    await tabs.update(tab.id,key === "tabPinned" ? {pinned:value === true} : {active:true});
  }
  async function move(id,{parentId,index}) {
    if (parentId==="tabs") {
      order=order.filter(value=>value!==id);
      order.splice(index,0,id);
      return;
    }
    const dest=await location(parentId,index);
    if (id.startsWith("group-")) {
      await tabGroups.move(number(id),{windowId:dest.win,index:dest.index});
    } else {
      const tab=await editable(id);
      if (tab.windowId!==dest.win || (tab.groupId>=0 && tab.groupId!==dest.group)) {
        await retainParent(tab);
        if (tab.groupId>=0) await tabs.ungroup([tab.id]);
      }
      await tabs.move(tab.id,{windowId:dest.win,index:dest.index});
      if (dest.group!==undefined) await tabs.group({tabIds:[tab.id],groupId:dest.group});
    }
    await clearMarkers(parentId);
  }
  async function remove(id) {
    if (/^(window|group)-/.test(id)) {
      if (id.startsWith("group-")) {
        const group=await tabGroups.get(number(id));
        const others=await tabs.query({windowId:group.windowId});
        if (others.every(t=>t.groupId===group.id || ignored(t))) await tabs.create({windowId:group.windowId,url:await marker(),active:false});
      }
      return clearMarkers(id,true);
    }
    const tab=await editable(id);
    await retainParent(tab);
    await editable(id);
    await tabs.remove(tab.id);
  }
  function validateTarget(tree,local) {
    // Existing internal pages can stay open, but cannot be opened remotely.
    // Reject incompatible destinations before uploading or creating windows.
    const current = new Map();
    function visit(node,remember) {
      if (node.kind==="bookmark") {
        if (remember) current.set(node.id,node.url);
        else if (!normalUrl(node.url) && current.get(node.id)!==node.url) fail("SyncInvalidUrl");
      } else for (const child of node.children) visit(child,remember);
    }
    if (local) visit(local,true);
    visit(tree,false);
    for (const win of tree.children) {
      if (win.kind!=="folder" || !win.children.length || win.groupColor || win.groupCollapsed) fail("SyncInvalidFile");
      for (const entry of win.children) if (entry.kind==="folder" &&
        (!entry.children.length || entry.children.some(t=>t.kind!=="bookmark" || t.tabPinned))) fail("SyncInvalidFile");
    }
  }
  function normalizeVerified(actual,target) {
    const leaves = win=>win.children.flatMap(node=>node.kind==="folder"?node.children:[node]);
    const marked = new Set(target.children.filter(win=>leaves(win).some(tab=>tab.tabActive)).map(win=>win.id));
    for (const win of actual.children) if (!marked.has(win.id))
      for (const tab of leaves(win)) delete tab.tabActive;
    if (profile.ignorePinnedTabs) {
      const pinned = new Set(target.children.flatMap(leaves).filter(tab=>tab.tabPinned).map(tab=>tab.id));
      for (const tab of actual.children.flatMap(leaves)) {
        if (pinned.has(tab.id)) tab.tabPinned=true;
        else delete tab.tabPinned;
      }
    }
  }
  return {prepareSession,getSubTree,create,move,remove,update,writeMetadata,validateTarget,normalizeVerified,
    syncPins:!profile.ignorePinnedTabs,
    beginPlan(plan,save){bind(plan);checkpoint=save;}};
}
module.exports={createTabResource};
