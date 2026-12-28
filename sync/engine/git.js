const git = require("isomorphic-git");
const {request} = require("isomorphic-git/http/web");
const FS = require("@isomorphic-git/lightning-fs");
const {fail, LIMITS, parseXbel, serializeXbel} = require("./tree.cjs");
const {parseHtml, serializeHtml} = require("./html.cjs");

// Older Git servers advertise an empty repository using only
// the service header and two flush packets. isomorphic-git misidentifies it
// as protocol v2 and sends ls-refs to a v1 server. Match the complete frame,
// never a failed request, a truncated prefix or a generic empty response.
const emptyAdvertisement = new TextEncoder().encode("001e# service=git-upload-pack\n00000000");
class EmptyGitAdvertisement extends Error {}
async function checkAdvertisement(body) {
  const iterator=body[Symbol.asyncIterator]?.() || body[Symbol.iterator]();
  const prefix=[];
  let offset=0;
  for (;;) {
    const {done,value}=await iterator.next();
    if (done) {
      if (offset===emptyAdvertisement.length) throw new EmptyGitAdvertisement();
      fail("SyncGitRequestFailed");
    }
    if (!value.length) continue;
    prefix.push(value);
    for (const byte of value) {
      if (offset===emptyAdvertisement.length) fail("SyncGitRequestFailed");
      if (byte!==emptyAdvertisement[offset++]) {
        return (async function* replay(){
          yield* prefix;
          yield* iterator;
        })();
      }
    }
  }
}

// No checkout. Only tree objects along the bookmark path change, so ignored
// files, executable bits, symlinks elsewhere and unrelated folders survive.
function temporaryFs() {
  const files = new Map();
  let root;
  return new FS("super-sync-"+crypto.randomUUID(), {db:{
    loadSuperblock:()=>root, saveSuperblock:value=>{root=value;},
    readFile:id=>files.get(id), writeFile:(id,data)=>files.set(id,data),
    unlink:id=>files.delete(id), close(){},
  }});
}
function createGitClient(profile, signal, api=chrome, filesystem=temporaryFs) {
  const {url,branch="main",bookmark_file:id="bookmarks.xbel",bookmark_file_type:format="xbel"} = profile;
  if (typeof id!=="string" || id.split("/").some(s=>!s || /^(?:\.{1,2}|\.git)$/i.test(s) || /[\\\0]/.test(s)))
    fail("SyncGitInvalidPath");
  if (!["html","xbel"].includes(format)) fail("SyncInvalidFile");
  const address = new URL(url);
  if (!["https:","http:"].includes(address.protocol) || address.username || address.password) fail("SyncGitInvalidPath");
  const path = id.split("/"), ref="refs/heads/"+branch;
  const repo = {dir:"/sync",fs:null};
  let revision, parents;
  const network = {
    url, onAuth:()=>({username:profile.username,password:profile.password}),
    http:{request:async args=>{
      if (new URL(args.url).origin!==address.origin) fail("SyncGitPermissions");
      // A redirect must never forward a pack, authentication or browser cookies.
      const follow = profile.allowRedirects === true && !profile.includeCredentials &&
        (args.method ?? "GET") === "GET" && !args.body && !new Headers(args.headers).has("authorization");
      const timeout=AbortSignal.timeout(60000);
      const response=await request({...args,signal:signal?AbortSignal.any([signal,timeout]):timeout,
        fetchOptions:{redirect:follow?"follow":"error",cache:"no-store",referrerPolicy:"no-referrer",
          credentials:profile.includeCredentials === true?"include":"omit"}});
      // Some hosts signal an exhausted request quota with 403 instead of 429.
      if (response.statusCode===403 && (response.headers?.["retry-after"] || response.headers?.["x-ratelimit-remaining"]==="0"))
        fail("SyncGitRateLimited");
      if (response.statusCode===200 && args.url.endsWith("/info/refs?service=git-upload-pack") &&
          response.headers["content-type"]==="application/x-git-upload-pack-advertisement")
        response.body=await checkAdvertisement(response.body);
      return response;
    }},
  };
  async function run(task) {
    if (signal?.aborted) fail("SyncCancelled");
    try {
      if (!await api.permissions.contains({origins:[address.origin+"/*"]})) fail("SyncGitPermissions");
      if (!repo.fs) {
        repo.fs=filesystem();
        await git.init({...repo,defaultBranch:branch});
        await git.addRemote({...repo,url,remote:"origin"});
      }
      return await task();
    } catch(error) {
      if (signal?.aborted) fail("SyncCancelled");
      if (error.code?.startsWith?.("Sync")) throw error;
      // isomorphic-git handles the initial auth challenge. Only its final
      // rejection reaches here. Do not persist the provider's response body.
      if (error.code==="HttpError") {
        const status=error.data?.statusCode;
        const code=({203:"SyncGitAuthorizationRequired",401:"SyncGitAuthorizationRequired",
          403:"SyncGitAccessDenied",404:"SyncGitNotFound",429:"SyncGitRateLimited"})[status];
        if (code) throw Object.assign(Error(code),{code,status});
      }
      if (error.code==="PushRejectedError" ||
          error.code==="GitPushError" && /stale|non-fast-forward|cannot lock ref|failed to update ref|fetch first/i.test(error.message))
        fail("SyncGitRevisionChanged");
      fail("SyncGitRequestFailed");
    }
  }
  async function read() {
    const refs=await git.listServerRefs({...network,prefix:ref,protocolVersion:1}).catch(error=>{
      if (error instanceof EmptyGitAdvertisement) return [];
      throw error;
    });
    const head=refs.find(row=>row.ref===ref)?.oid || null;
    if (head && revision!==head) {
      const result=await git.fetch({...repo,...network,ref,remoteRef:ref,singleBranch:true,depth:10,tags:false});
      if (result.fetchHead!==head) fail("SyncGitRevisionChanged");
    }
    let oid=head;
    const levels=[];
    for (const [index,part] of path.entries()) {
      const tree=oid?(await git.readTree({...repo,oid})).tree:[];
      levels.push(tree);
      const entry=tree.find(row=>row.path===part);
      if (entry && (index===path.length-1 ? !["100644","100755"].includes(entry.mode) : entry.type!=="tree")) fail("SyncGitInvalidPath");
      oid=entry?.oid;
    }
    revision=head;
    parents=levels;
    if (!oid) return {exists:false,revision};
    const {blob}=await git.readBlob({...repo,oid});
    if (blob.byteLength>LIMITS.bytes) fail("SyncFileTooLarge");
    return {exists:true,id,revision,content:new TextDecoder("utf-8",{fatal:true}).decode(blob)};
  }
  async function write(file,payload,record) {
    if (!parents || file.revision!==revision) fail("SyncGitRevisionChanged");
    let oid=await git.writeBlob({...repo,blob:new TextEncoder().encode(payload)});
    for (let i=path.length-1;i>=0;--i) {
      const name=path[i], entries=parents[i], current=entries.find(row=>row.path===name);
      const replacement={path:name,oid,...(i===path.length-1 ? {type:"blob",mode:current?.mode || "100644"} : {type:"tree",mode:"040000"})};
      oid=await git.writeTree({...repo,tree:[...entries.filter(row=>row.path!==name),replacement]});
    }
    const commit=await git.commit({...repo,ref,tree:oid,parent:revision?[revision]:[],noUpdateBranch:true,
      author:{name:"Super Extensão",email:"sync@extension.invalid"},message:profile.localRoot==="settings"?"Sincronizar configurações":"Sincronizar favoritos"});
    await record(commit);
    const result=await git.push({...repo,...network,ref:commit,remoteRef:ref,onPrePush:({remoteRef})=>{
      if (remoteRef.oid!==(revision || "0".repeat(40))) fail("SyncGitRevisionChanged");
      return true;
    }});
    if (result.error) fail("SyncGitRequestFailed");
    parents=null;
  }
  return {
    parse:format==="html"?parseHtml:parseXbel,serialize:format==="html"?serializeHtml:serializeXbel,
    generateId:async()=>id, read:()=>run(read),
    write:(file,payload,_name,_id,record)=>run(()=>write(file,payload,record)),
    contains:async ancestor=>!!revision && (revision===ancestor ||
      await git.isDescendent({...repo,oid:revision,ancestor}).catch(()=>false)),
    close(){ repo.fs=null; parents=null; revision=undefined; },
  };
}
module.exports={createGitClient};
