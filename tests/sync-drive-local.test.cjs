const {test}=require("node:test");
const assert=require("node:assert/strict");
const {encode,decode,fingerprint}=require("../sync/engine/crypto.cjs");
const {protectSettingsState}=require("../sync/engine/settings-state.cjs");
const {findDriveBackups,restoreDrive}=require("../sync/source/drive-recovery.cjs");
const settings=require("../sync/engine/settings.cjs");
const embedded=require("../sync/engine/embedded.cjs");
const key="superSync:oauthClients", engine="superSync:engine[p]";
const current={googleClientId:"local",googleClientSecret:"local-secret"};
const old={googleClientId:"old",googleClientSecret:"old-secret"};
const profile={type:"google-drive",password:"example-password",bookmark_file:"bookmarks.xbel",
  localRoot:"0",includeSettings:true,settingsCategories:["credentials"]};
function device(){
  const data={[key]:{...current}};
  const area={
    async get(keys){
      if (!keys) return structuredClone(data);
      return structuredClone(Object.fromEntries([keys].flat().filter(k=>k in data).map(k=>[k,data[k]])));
    },
    async set(patch){Object.assign(data,structuredClone(patch));},
  };
  return {data,area,api:{storage:{local:area,sync:area}}};
}
const payload=google=>encode(JSON.stringify({format:"super-settings",version:1,data:{
  credentials:{google,images:{giphy:"shared"}}}}),profile.password);
test("new files and changes exclude Google credentials, even when sharing other keys",async()=>{
  const {data,api}=device();
  data["superNewtab:imageProviders"]={giphy:"shared"};
  const plan=await embedded.plan(api,profile,{},undefined,false);
  const decoded=JSON.parse(await decode(plan.content,profile.password));
  assert.deepEqual(decoded.data.credentials,{images:{giphy:"shared"}});
  assert.equal(settings.matches({[key]:{newValue:current}},"local"),false);
  assert.doesNotMatch(JSON.stringify(plan.step),/local-secret|googleClientId/);
});
test("legacy credentials cannot replace or clear the local pair, including pull and interrupted uploads",async()=>{
  for(const google of [old,{googleClientId:"partial"},undefined]){
    const content=await payload(google);
    for(const strategy of ["default","slave"]){
      const {data,api}=device();
      const p={...profile,strategy};
      const state={embedded:{base:{credentials:{google:current}},backups:[]}};
      const plan=await embedded.plan(api,p,state,content,false);
      await embedded.finish(api,p,state,plan.step,async()=>{});
      assert.deepEqual(data[key],current);
      assert.equal(data["superNewtab:imageProviders"].giphy,"shared");
      assert.doesNotMatch(JSON.stringify(state.embedded.base),/googleClient/);
      if (strategy==="default") assert.doesNotMatch(await decode(plan.content,p.password),/googleClient/);
      else assert.equal(plan.upload,false);
    }
    const text=embedded.append("<xbel/>",content);
    const clean=await embedded.scrub(text,profile);
    const plain=await decode(embedded.split(clean).content,profile.password);
    assert.doesNotMatch(plain,/googleClient/);
    assert.match(plain,/shared/);
    const step={before:{credentials:{google:current}},target:{credentials:{google}}};
    await embedded.verifyResume({preferences:step},profile,text);
    assert.doesNotMatch(JSON.stringify(step),/googleClient/);
  }
});
test("standalone settings scrub old OAuth on resume and preserve unrelated data without credential sync",async()=>{
  const {data,api}=device();
  const content=await payload(old);
  const file={exists:true,content};
  const options={api,file,password:profile.password,name:"settings.json",profile:{...profile,localRoot:"settings"}};
  const pending={keys:["credentials"],before:{credentials:{google:old}},
    target:{credentials:{google:old,images:{giphy:"shared"}}},digest:await fingerprint(content)};
  for (const [keys,state] of [[[],{}],[pending.keys,{journal:pending}]]) {
    const args={...options,keys,state};
    assert.ok((await settings.prepare({...args,dryRun:true})).stats.server);
    const plan=await settings.prepare(args);
    assert.equal(plan.upload,true);
    if (keys.length) assert.equal(plan.resumed,true);
    const clean=JSON.parse(await decode(plan.payload,profile.password)).data;
    assert.deepEqual(clean,{credentials:{images:{giphy:"shared"}}});
    assert.equal((await settings.prepare({...options,keys:[],file:{exists:true,content:plan.payload},state:{}})).upload,false);
    assert.deepEqual(data[key],current);
  }
  assert.deepEqual(pending.before.credentials.google,old);
});
test("recovery never takes a Google pair from a remote base or an interrupted write",async()=>{
  const {data,area}=device();
  const snapshot={credentials:{google:old}};
  data[engine]={base:snapshot,journal:{target:snapshot},embedded:{base:snapshot,backups:[]}};
  assert.deepEqual(await findDriveBackups(area),{entries:[],unreadable:false});
  await assert.rejects(restoreDrive(area,{key:engine,id:"gone",at:1},current),/SyncSettingsRecovery/);
  assert.deepEqual(data[key],current);
});
test("general restore ignores OAuth. Only explicit local recovery opens a distinct complete backup",async t=>{
  const previous=global.indexedDB;
  global.indexedDB=new (require("fake-indexeddb").IDBFactory)();
  t.after(()=>{global.indexedDB=previous;});
  const {area,data,api}=device();
  const snapshot=google=>({credentials:{google,images:{giphy:"shared"}}});
  const state={scope:"scope",embedded:{base:snapshot(old),backups:[old,current,{googleClientId:"partial"}]
    .map((google,i)=>({id:"b"+i,at:i+1,data:snapshot(google)}))}};
  await settings.restore({api,profile,id:"p",storage:{load:async()=>structuredClone(state),save:async()=>{}},
    validate:async()=>{}},"b0","scope");
  assert.equal(data["superNewtab:imageProviders"].giphy,"shared");
  assert.deepEqual(data[key],current);
  data[engine]=await protectSettingsState("p",state);
  assert.doesNotMatch(JSON.stringify(data[engine]),/old-secret/);
  const result=await findDriveBackups(area);
  assert.deepEqual(result,{unreadable:false,entries:[{key:engine,id:"b0",at:1}]});
  const [entry]=result.entries;
  await assert.rejects(restoreDrive(area,entry,old),/SyncSettingsChanged/);
  data["superSync:accountsLocked"]=true;
  await assert.rejects(restoreDrive(area,entry,current),/SyncProfilesLocked/);
  delete data["superSync:accountsLocked"];
  data["superNewtab:imageProviders"].giphy="new";
  await restoreDrive(area,entry,current);
  assert.deepEqual(data[key],old);
  assert.equal(data["superNewtab:imageProviders"].giphy,"new");
  data[engine].embedded.backups[0].data.$sealedCredentials.data[0]^=1;
  assert.equal((await findDriveBackups(area)).unreadable,true);
});

test("importing a different Drive client requires confirmation and preserves concurrent edits",async()=>{
  const {importDrivePair}=require("../sync/source/drive-recovery.cjs");
  const {data,area}=device();
  assert.equal(await importDrivePair(area,old,async()=>false),false);
  assert.deepEqual(data[key],current);
  await assert.rejects(importDrivePair(area,old,async()=>{
    data[key].googleClientId="changed";
    return true;
  }),/SyncSettingsChanged/);
  assert.equal(data[key].googleClientId,"changed");
  data[key].other="keep";
  assert.equal(await importDrivePair(area,old,async()=>true),true);
  assert.deepEqual(data[key],{...old,other:"keep"});
  assert.equal(await importDrivePair(area,old,()=>assert.fail()),true);
});
