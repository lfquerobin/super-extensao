const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createGitClient}=require("../sync/engine/git.js");
const {execFileSync,spawnSync}=require("node:child_process");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),http=require("node:http");
const available=spawnSync("git",["--version"]).status===0;
test("Git smart HTTP preserves unrelated files and rejects stale writers after journaling",{skip:!available,timeout:120000},async t=>{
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
