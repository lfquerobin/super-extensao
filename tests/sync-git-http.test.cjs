const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createGitClient}=require("../sync/engine/git.js");
const {execFileSync,spawnSync}=require("node:child_process");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),http=require("node:http");
const available=spawnSync("git",["--version"]).status===0;
test("Git only follows explicitly enabled, anonymous, bodyless GET redirects",async t=>{
  const git=require("node:module").createRequire(require.resolve("../sync/engine/git.js"))("isomorphic-git");
  t.mock.method(git,"init",async()=>{});
  t.mock.method(git,"addRemote",async()=>{});
  const url="https://repo.test/notes.git";
  let args,options;
  t.mock.method(git,"listServerRefs",async({http})=>{
    await http.request({url,...args});
    return [];
  });
  t.mock.method(global,"fetch",async(_,init)=>{options=init;return new Response("ok")});
  for (const [profile,request,redirect] of [
    [{}, {}, "error"],
    [{allowRedirects:true}, {}, "follow"],
    [{allowRedirects:true}, {headers:{Authorization:"Basic fixture"}}, "error"],
    [{allowRedirects:true,includeCredentials:true}, {}, "error"],
    [{allowRedirects:true}, {method:"POST",body:[new Uint8Array([1])]}, "error"],
  ]){
    args=request;options=undefined;
    const client=createGitClient({url,...profile},undefined,{permissions:{contains:async()=>true}},()=>({}));
    try {
      await client.read();
      assert.equal(options.redirect,redirect);
      assert.equal(options.referrerPolicy,"no-referrer");
      assert.equal(options.cache,"no-store");
      assert.equal(options.credentials,profile.includeCredentials?"include":"omit");
    } finally {client.close();}
  }
});
test("legacy empty Git advertisements require both flush packets and no ls-refs request",async t=>{
  const git=require("node:module").createRequire(require.resolve("../sync/engine/git.js"))("isomorphic-git");
  t.mock.method(git,"init",async()=>{});
  t.mock.method(git,"addRemote",async()=>{});
  const url="https://empty.test/mock.git";
  const client=createGitClient({url},undefined,{permissions:{contains:async()=>true}},()=>({}));
  const empty="001e# service=git-upload-pack\n00000000";
  let data=empty,status=200;
  const methods=[];
  t.mock.method(global,"fetch",async(_,options)=>{
    methods.push(options.method);
    return new Response(new ReadableStream({start(controller){
      for (const byte of Buffer.from(data)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }}),{status,headers:{"content-type":"application/x-git-upload-pack-advertisement"}});
  });
  for (const malformed of ["",empty.slice(0,-4),empty.slice(0,-1),empty+"garbage"]) {
    data=malformed;
    await assert.rejects(client.read(),/SyncGitRequestFailed/);
  }
  data=empty;
  status=500;
  await assert.rejects(client.read(),/SyncGitRequestFailed/);
  status=200;
  assert.deepEqual(await client.read(),{exists:false,revision:null});
  assert.deepEqual(methods,Array(6).fill("GET"));
  client.close();
});
test("Git smart HTTP preserves unrelated files and rejects stale writers after journaling",{skip:!available,timeout:120000},async t=>{
  const {url,git,dir}=await localRemote(t);
  const make=file=>createGitClient({url,bookmark_file:file},undefined,{permissions:{contains:async()=>true}});
  const a=make("dir/sync.xbel"),b=make("other");
  const create=await a.read();assert.equal(create.exists,false);
  let candidate;
  await a.write(create,"one",null,null,async oid=>{candidate=oid;});
  assert.equal(git("-C",dir,"rev-parse","main"),candidate);
  const first=await a.read();
  assert.equal(first.content,"one");
  await b.write(await b.read(),"kept",null,null,async()=>{});
  await assert.rejects(a.write(first,"bad",null,null,async()=>{}),/SyncGitRevisionChanged/);
  await a.write(await a.read(),"two",null,null,async()=>{});
  assert.equal((await a.read()).content,"two");
  assert.equal(await a.contains(candidate),true);
  assert.equal(git("-C",dir,"show","main:other"),"kept");
  a.close();b.close();
});
async function localRemote(t){
  // The FS library keeps a lock watchdog alive for ten minutes after release.
  const timer=global.setTimeout;
  t.mock.method(global,"setTimeout",(fn,ms,...args)=>{
    const handle=timer(fn,ms,...args);
    return ms===600000?handle.unref():handle;
  });
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"super-sync-git-"));
  const dir=path.join(root,"mock.git");
  const git=(...args)=>execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  git("init","--bare","--initial-branch=main",dir);
  git("-C",dir,"config","http.receivepack","true");
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,"http://localhost"), chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const input=Buffer.concat(chunks);
    const result=spawnSync("git",["http-backend"],{env:{...process.env,GIT_PROJECT_ROOT:root,
      GIT_HTTP_EXPORT_ALL:"1",REQUEST_METHOD:req.method,PATH_INFO:url.pathname,QUERY_STRING:url.search.slice(1),
      CONTENT_TYPE:req.headers["content-type"]||"",CONTENT_LENGTH:String(input.length)},input});
    if (result.status!==0) {res.writeHead(500);res.end();return;}
    const boundary=result.stdout.indexOf("\r\n\r\n");
    for(const line of result.stdout.subarray(0,boundary).toString().split("\r\n")) {
      const colon=line.indexOf(":");
      if (colon>0) res.setHeader(line.slice(0,colon),line.slice(colon+1).trim());
    }
    res.end(result.stdout.subarray(boundary+4));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true});});
  const url="http://127.0.0.1:"+server.address().port+"/mock.git";
  return {url,git,dir};
}

function worker(url,initial,override={}) {
  const vm=require("node:vm");
  const profile={type:"git",localRoot:"settings",url,branch:"main",bookmark_file:"settings.json",
    passphrase:!override.localRoot || override.localRoot==="settings" || override.includeSettings ? "test-profile-only" : "",
    settingsConsent:true,enabled:false,...override};
  const local={...initial,"superSync:accounts":JSON.stringify({device:profile})};
  function area(data) {
    return {
      async get(keys) {
        if (keys==null) return structuredClone(data);
        if (typeof keys==="string") keys=[keys];
        const result=Array.isArray(keys)?{}:{...keys};
        for (const k of Array.isArray(keys)?keys:Object.keys(keys)) if (Object.hasOwn(data,k)) result[k]=data[k];
        return structuredClone(result);
      },
      async set(values){Object.assign(data,structuredClone(values));},
      async remove(keys){for (const k of [keys].flat()) delete data[k];}
    };
  }
  let receive,changed;
  const event={addListener(){}};
  const events=new Proxy({},{get:()=>event});
  const chrome={
    storage:{local:area(local),sync:area({}),session:area({}),onChanged:{addListener(fn){changed=fn;}}},
    runtime:{onStartup:event,onMessage:{addListener(fn){receive=fn;}},async sendMessage(){}},
    permissions:{contains:async()=>true},
    bookmarks:{...events,onCreated:event,onRemoved:event,onChanged:event,onMoved:event,
      getSubTree:async()=>[{id:"1",title:"Work",children:[{id:"2",title:"Example",url:"https://example.test/"}]}]},
    tabs:events,tabGroups:events,alarms:{onAlarm:event,get:async()=>true},
    notifications:{onClicked:event,clear:async()=>true,create:async()=>true}
  };
  const indexedDB = new (require("fake-indexeddb").IDBFactory)();
  const context=vm.createContext({indexedDB,chrome,crypto,console,fetch,Blob,Request,Response,Headers,
    URL,URLSearchParams,AbortController,AbortSignal,Uint8Array,ArrayBuffer,TextEncoder,TextDecoder,
    atob,btoa,structuredClone,queueMicrotask,setInterval,clearInterval,clearTimeout,
    setTimeout:(fn,ms,...args)=>setTimeout(fn,ms,...args).unref(),
    navigator:{onLine:true},SuperPreferences:{locale:{get:async()=>"pt-BR",watch(){}}}});
  context.self=context;
  vm.runInContext(fs.readFileSync(require.resolve("../sync/js/background-script.js"),"utf8"),context);
  async function send(type,...args) {
    const result=await new Promise(resolve=> {
      const params = ["receivedProfiles","addReceivedProfile"].includes(type) ? args : ["device",...args];
      assert.equal(receive({channel:"super-sync",type,params}, {}, resolve),true);
    });
    assert.equal(result.error,undefined);
    return result.params[0];
  }
  async function sync(strategy="default",conflict=false) {
    await send("syncAccount",strategy);
    const account=JSON.parse(local["superSync:accounts"]).device;
    if (conflict) assert.match(account.error,/conflito|mesm[ao]/i);
    else assert.ok(account.lastSync && !account.error,account.error);
  }
  return {local,sync,send,changed,indexedDB};
}

test("two isolated compiled workers exchange settings over Git smart HTTP and restore locally",
  {skip:!available,timeout:120000}, async t=>{
    const {url,git,dir}=await localRemote(t);
    const a=worker(url,{theme:"light","superBookmarkMap/pointerSpeed":135,
      "bookmarkMap:spotify":{enabled:true,token:"privateA"},"bm.github.style":{size:22}});
    const b=worker(url,{"bookmarkMap:spotify":{token:"privateB"}});
    await a.sync();
    await b.sync();
    assert.equal(b.local.theme,"light");
    assert.equal(b.local["superBookmarkMap/pointerSpeed"],135);
    assert.deepEqual(b.local["bookmarkMap:spotify"],{enabled:true,token:"privateB"});
    assert.equal(b.local["bm.github.style"].size,22);
    b.local.theme="system";
    a.local.popupHeight=530;
    await b.sync();
    await a.sync();
    await b.sync();
    assert.equal(a.local.theme,"system");
    assert.equal(b.local.popupHeight,530);
    a.local.theme="light";
    b.local.theme="dark";
    await a.sync();
    await b.sync("default",true);
    assert.equal(b.local.theme,"dark");
    await b.sync("slave");
    assert.equal(b.local.theme,"light");
    const history=await b.send("settingsHistory");
    await b.send("restoreSettings",history[0].id);
    assert.equal(b.local.theme,"dark");
    // Enable automatic sync on A and simulate two edits within the debounce window.
    const accounts=JSON.parse(a.local["superSync:accounts"]);
    accounts.device.enabled=true;
    a.local["superSync:accounts"]=JSON.stringify(accounts);
    const head=()=>git("-C",dir,"rev-list","--count","main");
    const start=Number(head());
    for (const height of [480,520]) {
      a.local.popupHeight=height;
      a.changed({popupHeight:{newValue:height}},"local");
    }
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline && Number(head())===start)
      await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(Number(head()),start+1);
    await b.sync("slave");
    assert.equal(b.local.popupHeight,520);
    const payload=JSON.parse(git("-C",dir,"show","main:settings.json"));
    assert.deepEqual(Object.keys(payload).sort(),["ciphertext","salt"]);
  });

test("compiled workers upgrade an existing Git profile with one file and one commit per edit",
  {skip:!available,timeout:120000}, async t=>{
    const {url,git,dir}=await localRemote(t);
    const profile={localRoot:"1",bookmark_file:"favorites.xbel"};
    const a=worker(url,{theme:"light"},profile);
    const b=worker(url,{}, {...profile,includeSettings:true});
    await a.sync();
    const read=()=>git("-C",dir,"show","main:favorites.xbel");
    const original=read();
    assert.match(original,/example.test/);
    const records=JSON.parse(a.local["superSync:accounts"]);
    records.device.passphrase="test-profile-only";
    a.local["superSync:accounts"]=JSON.stringify(records);
    await a.sync();
    assert.equal(read().split("<!-- SuperExtensao settings")[0].trimEnd(),original);
    assert.equal(git("-C",dir,"rev-list","--count","main"),"2");
    await b.sync();
    assert.equal(b.local.theme,"light");
    b.local.theme="system";
    await b.sync();
    await a.sync();
    assert.equal(a.local.theme,"system");
    assert.equal(git("-C",dir,"ls-tree","--name-only","main"),"favorites.xbel");
    assert.equal(git("-C",dir,"rev-list","--count","main"),"3");
    const history=await a.send("settingsHistory");
    await a.send("restoreSettings",history[0].id);
    assert.equal(a.local.theme,"light");
  });

test("compiled Git workers encrypt an existing HTML sync file and require its password",
  {skip:!available,timeout:120000}, async t=>{
    const {url,git,dir}=await localRemote(t);
    const profile={localRoot:"1",bookmark_file:"favorites.html",bookmark_file_type:"html"};
    const filePassphrase="fixture-only-file-password";
    const sender=worker(url,{},profile);
    const read=()=>git("-C",dir,"show","main:favorites.html");
    await sender.sync();
    const original=read();
    assert.match(original,/https:\/\/example\.test/);
    const accounts=JSON.parse(sender.local["superSync:accounts"]);
    accounts.device.filePassphrase=filePassphrase;
    sender.local["superSync:accounts"]=JSON.stringify(accounts);
    await sender.sync();
    const encrypted=read();
    assert.deepEqual(Object.keys(JSON.parse(encrypted)).sort(),["ciphertext","salt"]);
    assert.doesNotMatch(encrypted,/example\.test|fixture-only/);
    const {decode}=require("../sync/engine/crypto.cjs");
    const decoded = await decode(encrypted,filePassphrase,profile.bookmark_file);
    assert.equal(decoded.split("<!-- SuperExtensao settings")[0].trimEnd(),original);

    const receiver=worker(url,{},profile);
    for (const password of ["","wrong-file-password",filePassphrase]) {
      const profiles=JSON.parse(receiver.local["superSync:accounts"]);
      profiles.device.filePassphrase=password;
      receiver.local["superSync:accounts"]=JSON.stringify(profiles);
      await receiver.send("syncAccount","default");
      const account=JSON.parse(receiver.local["superSync:accounts"]).device;
      if (password===filePassphrase) assert.ok(account.lastSync && !account.error,account.error);
      else assert.equal(account.errorCode,"SyncDecryptionFailed");
      assert.equal(read(),encrypted);
    }
    assert.equal(git("-C",dir,"rev-list","--count","main"),"2");
  });

test("default sync transfers modules and saved keys between workers without transferring their login sessions",
  {skip:!available,timeout:120000}, async t=>{
    const {url,git,dir}=await localRemote(t);
    const profile={localRoot:"1",bookmark_file:"favorites.xbel",passphrase:"fixture-sync-password"};
    const spotifyId="1".repeat(32);
    const sender=worker(url,{
      "superModules:vpn":false,"superModules:cleanup":false,
      "superSync:oauthClients":{googleClientId:"fixture-google-id",googleClientSecret:"fixture-google-secret"},
      "superNewtab:imageProviders":{giphy:"fixture-giphy-key"},
      "bookmarkMap:spotify":{clientId:spotifyId,session:"sender-login"},
      "bookmarkMap:spotifyGrant":{access:"sender-access"},
      "bm.github.owner/repo:repository":{name:"Book",restricted:true,favorite:true},
    },profile);
    const receiver=worker(url,{
      "bookmarkMap:spotify":{clientId:spotifyId,session:"receiver-login"},
      "bookmarkMap:spotifyGrant":{access:"receiver-access"},
    },profile);
    const {deviceVault}=require("../credential-vault.cjs");
    const tokenKey="githubVault:owner/repo";
    sender.local[tokenKey]=await deviceVault("super-github-vault",sender.indexedDB).seal("owner/repo","fixture-repository-token");
    const accounts=JSON.parse(sender.local["superSync:accounts"]);
    accounts.extra={type:"git",url,branch:"main",localRoot:"tabs",bookmark_file:"tabs.xbel",
      label:"Shared tabs",syncInterval:43,username:"portable-user",password:"fixture-profile-token"};
    accounts.drive={type:"google-drive",localRoot:"settings",bookmark_file:"preferences.json",
      label:"Drive settings",refreshToken:"fixture-drive-session"};
    sender.local["superSync:accounts"]=JSON.stringify(accounts);
    await sender.sync();
    await receiver.sync();
    assert.equal(receiver.local["superModules:vpn"],false);
    assert.equal(receiver.local["superModules:cleanup"],false);
    assert.equal(receiver.local["superSync:oauthClients"],undefined);
    assert.equal(receiver.local["superNewtab:imageProviders"].giphy,"fixture-giphy-key");
    assert.equal(receiver.local["bookmarkMap:spotify"].session,"receiver-login");
    assert.equal(receiver.local["bookmarkMap:spotifyGrant"].access,"receiver-access");
    assert.equal(await deviceVault("super-github-vault",receiver.indexedDB).open("owner/repo",receiver.local[tokenKey]),"fixture-repository-token");
    const catalog=await receiver.send("receivedProfiles");
    assert.deepEqual(Array.from(catalog,item=>item.label).sort(),["Drive settings","Shared tabs"]);
    assert.doesNotMatch(JSON.stringify(catalog),/fixture-profile-token|fixture-drive-session/);
    for (const item of catalog) {
      const id=await receiver.send("addReceivedProfile",item.key);
      const imported=JSON.parse(receiver.local["superSync:accounts"])[id];
      if (item.type==="git") {
        assert.equal(imported.syncInterval,43);
        assert.equal(imported.password,"fixture-profile-token");
      } else assert.equal(imported.refreshToken,undefined);
      assert.equal(imported.enabled,false);
    }
    const file=git("-C",dir,"show","main:favorites.xbel");
    for (const content of [file,JSON.stringify(sender.local["superSync:engine[device]"]),JSON.stringify(receiver.local["superSync:engine[device]"]),JSON.stringify(receiver.local["superSync:receivedProfiles"])])
      assert.doesNotMatch(content,/fixture-google-secret|fixture-repository-token|fixture-giphy-key|fixture-profile-token|fixture-drive-session|(?:sender|receiver)-(?:login|access)/);
  });

test("compiled Git worker distinguishes denied credentials, permissions and temporary failures",async t=>{
  let status,headers;
  const server=http.createServer((_req,res)=>{
    res.writeHead(status,headers);
    res.end("private-response");
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const url="http://127.0.0.1:"+server.address().port+"/mock.git";
  const device=worker(url,{}, {username:"test",password:"test-only"});
  for(const [httpStatus,code,transient,extra] of [
    [401,"SyncGitAuthorizationRequired",false],[403,"SyncGitAccessDenied",false],
    [404,"SyncGitNotFound",false],[429,"SyncGitRateLimited",true],
    [403,"SyncGitRateLimited",true,{"X-RateLimit-Remaining":"0"}],[503,"SyncGitRequestFailed",true],
  ]){
    status=httpStatus;headers=extra || {};
    await device.send("checkAccount");
    const account=JSON.parse(device.local["superSync:accounts"]).device;
    assert.equal(account.errorCode,code);
    assert.equal(account.isTransientError,transient);
    assert.doesNotMatch(account.error,/private-response|test-only/);
  }
});
