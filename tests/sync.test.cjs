const {test}=require("node:test");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {profileStore}=require("../sync/engine/profiles.cjs");
const {messages}=require("../sync/source/catalog.cjs");
test("profile removal only touches its own keys", async()=>{
  const data={theme:"dark",excludedSites:["example.com"],"superSync:accounts":JSON.stringify({a:{type:"git"},b:{type:"google-drive"}}),
    "superSync:engine[a]":{},"superSync:bookmarks[a].cache":{},"superSync:engine[b]":{tree:{}}};
  const store=profileStore({get:async k=>({[k]:data[k]}),set:async values=>Object.assign(data,values),remove:async keys=>keys.forEach(k=>delete data[k])});
  await store.remove("a");
  assert.deepEqual(data,{theme:"dark",excludedSites:["example.com"],"superSync:accounts":JSON.stringify({b:{type:"google-drive"}}),"superSync:engine[b]":{tree:{}}});
});
test("profile catalog provides Portuguese and English with matching substitutions",()=>{
  for(const [key,[pt,en]] of Object.entries(messages)){
    assert.ok(pt.trim() && en.trim(),key);
    assert.deepEqual(pt.match(/\{\d+\}/g),en.match(/\{\d+\}/g),key);
  }
  const source=path.join(__dirname,"../sync/source");
  const screenKeys=fs.readdirSync(source,{recursive:true}).filter(n=>n.endsWith(".vue")).flatMap(n=>
    fs.readFileSync(path.join(source,n),"utf8").match(/(?:Label|Status|Description|Legacy)[A-Z]\w+/g) || []);
  for (const key of new Set(screenKeys)) if (!["StatusChange","LabelMobilesettings","LabelAllownetwork","DescriptionAllownetwork"].includes(key))
    assert.ok(messages[key],key);
});
test("worker and UI compile without the vendor tree or legacy aliases",()=>{
  const root=path.join(__dirname,"..");
  const sources=["scripts/sync-webpack.cjs",...["sync/engine","sync/source"].flatMap(dir=>
    fs.readdirSync(path.join(root,dir),{recursive:true}).filter(n=>/\.(js|cjs|vue)$/.test(n)).map(n=>path.join(dir,n)))];
  for (const file of sources) assert.doesNotMatch(fs.readFileSync(path.join(root,file),"utf8"),/@sync-engine|floccus-source/i,file);
});
