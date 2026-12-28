const {test} = require("node:test");
const assert = require("node:assert/strict");
const {parseHtml, serializeHtml} = require("../sync/engine/html.cjs");
const {authorizeDrive} = require("../sync/engine/authorize.cjs");
const {profileStore} = require("../sync/engine/profiles.cjs");
const {dueAction} = require("../sync/engine/schedule.cjs");
const {service}=require("../sync/engine/controller.cjs");
const {createHash}=require("node:crypto");
const {encode}=require("../sync/engine/crypto.cjs");
test("offline polling preserves queued work and overdue intervals",()=>{
  for(const profile of [{scheduled:true},{checkScheduled:true,notifyOnly:true},{syncIntervalEnabled:true}])
    assert.equal(dueAction(profile,3600000,false),null);
});
test("an invalid stored account collection cannot be replaced with a new empty one",async()=>{
  for(const value of [null,'{"truncated":','{"broken":null}','{"broken":[]}']) {
    let writes=0;
    const store=profileStore({get:async key=>key==="superSync:accounts"?{[key]:value}:{},set:async()=>writes++});
    await assert.rejects(store.create({type:"git"}),/SyncStorageFailed/);
    assert.equal(writes,0);
  }
});
test("alarms recover failed startup and one failed profile does not starve the rest",async()=>{
  const events={},calls=[],state={"superSync:accounts":JSON.stringify({a:{type:"git",scheduled:true},b:{type:"git",scheduled:true}})};
  let starts=0,arms=0;
  const {controller}=service({storage:{local:{get:async key=>({[key]:state[key]}),set:async values=>Object.assign(state,values)}},
    alarms:{get:async()=>undefined,create:async()=>{if(++arms===1)throw Error("busy");}}},
    {event:(_,name,fn)=>events[name]=fn,message:()=>{}});
  controller.syncAccount=async id=>{calls.push(id);if(id==="a")throw Error("failure");};
  controller.start(async()=>{if(++starts===1)throw Error("storage");});
  await new Promise(resolve=>setImmediate(resolve));
  const alarm=()=>events["alarms.onAlarm"]({name:"super-sync:checkSync"});
  await Promise.all([alarm(),alarm()]);
  assert.equal(starts,2);assert.equal(arms,2);
  assert.deepEqual(calls,["a","b"]);
});
test("all nine production profile types keep unknown fields, mapping IDs, legacy cache and history after reload",async()=>{
  const types=["linkwarden","karakeep","nextcloud-folders","nextcloud-bookmarks","webdav","git","google-drive","dropbox","s3"];
  const records={},state={};
  for (const [i,type] of types.entries()) {
    const id="legacy-"+i;
    records[id]={type,enabled:false,password:"old-"+id,headers:{custom:"preserve"},unknownSetting:1};
    state["superSync:bookmarks["+id+"].cache"]={id:"tabs",children:[{id:7,url:"https://test.invalid/",title:"test"}]};
    state["superSync:bookmarks["+id+"].mappings"]=JSON.stringify({bookmarks:{LocalToServer:{"7":"88"}}});
    state["superSync:bookmarks["+id+"].continuation"]={pending:true};
    state["superSync:engine["+id+"]"]={history:[{status:"success"}],backups:[{local:{id:"tabs"}}]};
  }
  const prior=structuredClone(state);
  state["superSync:accounts"]=JSON.stringify(records);
  const area={get:async key=>({[key]:state[key]}),set:async patch=>Object.assign(state,patch)};
  const store=profileStore(area);
  for(const id of Object.keys(records)) {
    const old=await store.legacy(id);
    assert.equal(old.mapping[old.cache.children[0].id],"88");
    await store.patch(id,{scheduled:false});
    records[id].scheduled=false;
  }
  assert.deepEqual(await profileStore(area).read(),records);
  delete state["superSync:accounts"];
  assert.deepEqual(state,prior);
});
test("legacy profile unlock accepts raw AES-GCM fields and earlier CBC records in the same local batch",async()=>{
  const password="synthetic",hash=createHash("sha256").update(password).digest();
  function old(value,salt) {
    const {pbkdf2Sync,createCipheriv}=require("node:crypto");
    const iv=Buffer.alloc(16,3);
    const cipher=createCipheriv("aes-256-gcm",pbkdf2Sync(password,salt,250000,32,"sha256"),iv);
    return Buffer.concat([iv,cipher.update(value),cipher.final(),cipher.getAuthTag()]).toString("base64");
  }
  const cipher=require("node:crypto").createCipheriv("aes-256-cbc",hash,Buffer.from([58,14,9,204,174,93,77,98,12,248,11,160,143,24,119,20]));
  const state={"superSync:accountsLocked":old(hash.toString("hex"),"FLOCCUS"),"superSync:accounts":JSON.stringify({
    git:{type:"git",username:"client",password:old("git password","client"),passphrase:old("phrase","client")},
    dav:{type:"webdav",iv:"previous",password:Buffer.concat([cipher.update("dav password"),cipher.final()]).toString("hex")},
  })};
  const store=profileStore({get:async key=>({[key]:state[key]}),set:async patch=>Object.assign(state,patch)});
  await store.unlock(password);
  assert.deepEqual(await store.read(),{
    git:{type:"git",username:"client",password:"git password",passphrase:"phrase"},
    dav:{type:"webdav",password:"dav password"},
  });
});
test("unlock never treats a plaintext bookmark document as a protected credential",async()=>{
  const password="synthetic-only";
  const proof=await encode(createHash("sha256").update(password).digest("hex"),password);
  for (const field of ["password","passphrase"]) {
    const state={"superSync:accountsLocked":proof,"superSync:accounts":JSON.stringify({
      git:{type:"git",[field]:' \n<?xml version="1.0"?><xbel/>'}
    })};
    const original=structuredClone(state);
    const store=profileStore({get:async key=>({[key]:state[key]}),set:async patch=>Object.assign(state,patch)});
    await assert.rejects(store.unlock(password),/SyncDecryptionFailed/);
    assert.deepEqual(state,original);
  }
});
test("unlock decrypts all old records before committing, failures leave the original credentials untouched",async()=>{
  const password="synthetic-only";
  const encrypted=await encode("original",password);
  const all={git:{type:"git",password:encrypted},disabled:{type:"webdav",password:"broken"}};
  const state={"superSync:accounts":JSON.stringify(all),
    "superSync:accountsLocked":await encode(createHash("sha256").update(password).digest("hex"),password)};
  let failWrite=true,writes=0;
  const store=profileStore({get:async key=>({[key]:state[key]}),set:async data=>{
    writes++;
    if (failWrite) throw Error("disk");
    Object.assign(state,data);
  }});
  await assert.rejects(store.unlock("wrong"));
  await assert.rejects(store.unlock(password));
  assert.equal(writes,0);
  all.disabled.password=encrypted;
  state["superSync:accounts"]=JSON.stringify(all);
  await assert.rejects(store.unlock(password),/disk/);
  assert.ok(await store.lock());
  assert.deepEqual(await store.read(),all);
  failWrite=false;
  await store.unlock(password);
  assert.equal(await store.lock(),null);
  assert.equal((await store.read()).disabled.password,"original");
  await store.unlock(password);
  assert.equal(writes,2);
});
test("module routing waits for initialization, ignores other alarms and preserves retired profiles",async()=>{
  const all={manual:{type:"git"},queued:{type:"git",scheduled:true},alerts:{type:"google-drive",notifyOnly:true,checkScheduled:true},
    removed:{type:"webdav",scheduled:true}};
  const state={"superSync:accounts":JSON.stringify(all)};
  const events={},calls=[];
  const host={event:(_,name,handler)=>{events[name]=handler;},message:(_,handler)=>{events.message=handler;}};
  const {controller}=service({storage:{local:{get:async key=>({[key]:state[key]}),set:async values=>Object.assign(state,values)}},
    alarms:{get:async()=>undefined,create:async name=>calls.push(name)}},host);
  controller.syncAccount=async id=>calls.push(["sync",id]);
  controller.checkAccount=async id=>calls.push(["check",id]);
  let release;
  const initialization=new Promise(resolve=>{release=resolve;});
  controller.start(()=>initialization);
  await events["alarms.onAlarm"]({name:"other"});
  const alarm=events["alarms.onAlarm"]({name:"super-sync:checkSync"});
  assert.deepEqual(calls,["super-sync:checkSync"]);
  release();
  await alarm;
  assert.deepEqual(calls,["super-sync:checkSync",["sync","queued"],["check","alerts"]]);
  assert.equal(events.message({channel:"super-sync",type:"constructor",params:[]}),undefined);
  const response=await new Promise(resolve=>events.message({channel:"super-sync",type:"getUnlocked",params:[]},null,resolve));
  assert.deepEqual(response.params,[true]);
  controller.reconnectDrive=async()=>{throw Object.assign(Error("SyncGoogleLoginFailed"),{
    driveAuth:{stage:"exchange",reason:"invalid_client",status:401,description:"private"},
  });};
  const failed=await new Promise(resolve=>events.message({channel:"super-sync",type:"reconnectDrive",params:["manual"]},null,resolve));
  assert.equal(failed.error,"SyncGoogleLoginFailed");
  assert.deepEqual(failed.driveAuth,{stage:"exchange",reason:"invalid_client",status:401});
  assert.doesNotMatch(JSON.stringify(failed),/private/);
});
const marker = "<!DOCTYPE NETSCAPE-Bookmark-file-1>\n";
test("Netscape files retain legacy ID watermark, nested folders, escaped URLs, duplicate items and missing IDs", () => {
  const old = marker+'<!--- highestId :43: for Floccus bookmark sync browser extension -->\n<DL><p>\n<DT><H3 ID="8">Música &amp; &#60;eu&#62;</H3>\n<DL><p><DT><A HREF="https://ex.test/?x=1&amp;y=2" ID="9">A</A><DT><A href="https://ex.test/?x=1&amp;y=2">A</A></DL><p><DT><H3 ID="3">B</H3><DL><p></DL><p></DL><p>';
  const tree = parseHtml(old);
  assert.equal(tree.highestId, 43);
  assert.equal(tree.children[0].title, "Música & <eu>");
  assert.equal(tree.children[0].children[0].url, "https://ex.test/?x=1&y=2");
  assert.equal(tree.children[0].children[1].id, undefined);
  tree.children[0].children[1].id = "44";
  assert.deepEqual(parseHtml(serializeHtml(tree,44)), {...tree,highestId:44});
  for (const bad of ["", "<DL><DT><A>url?</A></DL>", "<DL><DT><H3>broken</H3></DL>", "<DL><DT><A href='https://x.test/'>x</A>", "<DL></DL><DL></DL>"])
    assert.throws(() => parseHtml(marker+bad), /SyncInvalid/);
});
test("Drive validates redirect and state before exchange and returns only the display name and refresh token", async () => {
  let request, calls=0;
  const api = {
    permissions:{contains:(_,cb)=>cb(true)},
    storage:{local:{get:async()=>({"superSync:oauthClients":{googleClientId:"client",googleClientSecret:"&secret"}})}},
    identity:{getRedirectURL:()=>"https://test.chromiumapp.org/",launchWebAuthFlow:({url},cb)=>{
      request = new URL(url).searchParams;
      cb(location+"?code=code&state="+(wrong?"wrong":request.get("state")));
    }},
  };
  const fetcher=async (url,init)=>{
    calls++;
    if(calls===1){
      const body=new URLSearchParams(init.body);
      assert.equal(body.get("client_secret"),"&secret");
      assert.equal(request.get("code_challenge_method"),"S256");
      assert.equal(require("node:crypto").createHash("sha256").update(body.get("code_verifier")).digest("base64url"),request.get("code_challenge"));
      return Response.json({access_token:"volatile",refresh_token:"refresh"});
    }
    assert.equal(init.headers.Authorization,"Bearer volatile");
    return Response.json({user:{displayName:"Mock"}});
  };
  let location="https://invalid.test/", wrong=false;
  await assert.rejects(authorizeDrive(api,fetcher));
  location=api.identity.getRedirectURL(); wrong=true;
  await assert.rejects(authorizeDrive(api,fetcher));
  assert.equal(calls,0);
  wrong=false;
  assert.deepEqual(await authorizeDrive(api,fetcher),{username:"Mock",refresh_token:"refresh"});
  assert.equal(calls,2);
});
test("legacy profiles keep disabled connections, nested mappings and concurrent edits across reload", async () => {
  const old={a:{type:"git",label:"old",password:"fake"},b:{type:"webdav",password:"old",enabled:false}};
  const state={"superSync:accounts":JSON.stringify(JSON.stringify(old)),"superSync:bookmarks[a].mappings":{folders:{LocalToServer:{f:7}},bookmarks:{LocalToServer:{b:8}}}};
  const area={get:async k=>({[k]:state[k]}),set:async data=>Object.assign(state,data)};
  const profiles=profileStore(area);
  await Promise.all([profiles.patch("a",{label:"new"}),profiles.patch("a",{syncing:0.1}),profiles.patch("a",{label:"last"})]);
  assert.deepEqual(await profileStore(area).read(),{a:{...old.a,label:"last",syncing:0.1},b:old.b});
  assert.deepEqual((await profiles.legacy("a")).mapping,{b:8,f:7});
  state["superSync:accountsLocked"]="locked";
  await assert.rejects(profiles.patch("a",{label:"bad"}));
  assert.equal(JSON.parse(state["superSync:accounts"]).a.label,"last");
});
test("scheduler respects explicit commands, checks, transient backoff and offline mode", () => {
  const p={syncIntervalEnabled:true,syncInterval:5,lastSync:1,lastCheck:310000,notifyOnly:true};
  assert.equal(dueAction(p,320000),null);
  assert.equal(dueAction(p,620000),"check");
  Object.assign(p,{error:"network",isTransientError:true,lastAttempt:620000,errorCount:2});
  assert.equal(dueAction(p,690000),null);
  assert.equal(dueAction(p,750000,false),null);
  assert.equal(dueAction(p,690000,true,true),"check");
  assert.equal(dueAction({...p,scheduled:true},690000),"sync");
  assert.equal(dueAction({...p,syncIntervalEnabled:false},750000),null);
});

test("Drive reconnect verifies access to the previous file before returning credentials",async()=>{
  const api={permissions:{contains:(_,cb)=>cb(true)},
    storage:{local:{get:async()=>({"superSync:oauthClients":{googleClientId:"client"}})}},
    identity:{getRedirectURL:()=>"https://test.chromiumapp.org/",launchWebAuthFlow:({url},cb)=>
      cb(api.identity.getRedirectURL()+"?code=code&state="+new URL(url).searchParams.get("state"))}};
  let file={id:"other"};
  const request=async(url,init)=>{
    if(url.endsWith("/token")) return Response.json({access_token:"access",refresh_token:"new"});
    assert.equal(init.headers.Authorization,"Bearer access");
    if(url.includes("/about?")) return Response.json({user:{displayName:"Test"}});
    assert.equal(url,"https://www.googleapis.com/drive/v3/files/known?fields=id,trashed");
    return Response.json(file);
  };
  await assert.rejects(authorizeDrive(api,request,"known"),/SyncGoogleFileUnavailable/);
  file={id:"known",trashed:true};
  await assert.rejects(authorizeDrive(api,request,"known"),/SyncGoogleFileUnavailable/);
  file.trashed=false;
  assert.deepEqual(await authorizeDrive(api,request,"known"),{username:"Test",refresh_token:"new"});
});

test("Drive token rotation preserves the checkpoint and other profiles in a single guarded write",async()=>{
  const {normalize}=require("../sync/engine/profiles.cjs");
  const oauth={googleClientId:"client"}, credentials={username:"Name",refresh_token:"new"};
  const saved={type:"google-drive",localRoot:"1",refreshToken:"old",error:"failed",lastSync:123,bookmark_file:"work.xbel"};
  const initial={a:saved,b:{type:"git",label:"Other"}};
  const state={"superSync:accounts":JSON.stringify(initial),"superSync:oauthClients":oauth,
    "superSync:engine[a]":{scope:"oldScope",fileId:"known",mapping:{x:1},journal:{scope:"oldScope",paused:true}}};
  let writes=0;
  const store=profileStore({get:async keys=>structuredClone(Object.fromEntries([].concat(keys).map(k=>[k,state[k]]))),
    set:async patch=>{writes++;Object.assign(state,patch);}});
  const renew=()=>store.reconnectDrive("a",normalize(saved),credentials,oauth,{oldScope:"oldScope",newScope:"newScope",fileId:"known",authFailure:true});
  state["superSync:accountsLocked"]="locked";
  await assert.rejects(renew(),/SyncProfilesLocked/);delete state["superSync:accountsLocked"];
  state["superSync:accounts"]=JSON.stringify({...initial,a:{...saved,refreshToken:"changed"}});
  await assert.rejects(renew(),/SyncProfileChanged/);
  assert.equal(writes,0);
  state["superSync:accounts"]=JSON.stringify(initial);
  await renew();
  assert.equal(writes,1);
  const result=await store.read();
  assert.deepEqual(result.b,initial.b);
  assert.equal(result.a.refreshToken,"new");
  assert.equal(result.a.lastSync,123);
  assert.equal(result.a.error,null);
  assert.deepEqual(state["superSync:engine[a]"],{scope:"newScope",fileId:"known",mapping:{x:1},journal:{scope:"newScope",paused:true}});
});
