const {test}=require("node:test");
const assert=require("node:assert/strict");
const {loginText}=require("../sync/engine/drive-diagnostics.cjs");
const {authorizeDrive}=require("../sync/engine/authorize.cjs");
const {GoogleDriveReader}=require("../sync/engine/google-drive.cjs");
function login(failure) {
  const redirect="https://example.chromiumapp.org/";
  const api={
    permissions:{contains:(_,cb)=>cb(failure!=="permissions")},
    storage:{local:{get:async()=>({"superSync:oauthClients":failure==="config"?{}:{googleClientId:"client"}})}},
    identity:{getRedirectURL:()=>redirect,launchWebAuthFlow:({url},cb)=>{
      if (failure==="consent") api.runtime={lastError:{message:"The user closed the window. private"}};
      const state=new URL(url).searchParams.get("state");
      if (failure==="duplicate") return cb(redirect+"?state="+state+"&state="+state+"&code=private");
      if (failure==="origin") return cb("https://other.invalid/?state="+state+"&code=private");
      cb(redirect+"?state="+state+(failure==="redirect"?"&error=access_denied&error_description=private":"&code=private"));
    }},
  };
  return authorizeDrive(api,async url=>{
    if (failure==="network") throw TypeError("private");
    if (failure==="exchange") return Response.json({error:"invalid_client",error_description:"private"},{status:401});
    if (failure==="unknown") return Response.json({error:"private"},{status:400});
    if (failure==="large") return Response.json({error:"invalid_client",detail:"private".repeat(3000)},{status:400});
    if (failure==="refresh") return Response.json({access_token:"private"});
    if (url.endsWith("/token")) return Response.json({access_token:"private",refresh_token:"private"});
    if (failure==="account") return Response.json({error:{errors:[{reason:"insufficientPermissions",message:"private"}]}},{status:403});
    if (url.includes("/about")) return Response.json({user:{displayName:"private"}});
    return Response.json({error:{status:"UNAUTHENTICATED"}},{status:401});
  },"known");
}
test("Drive login reports only validated causes, stages and HTTP status",async()=>{
  for (const [step,reason,status,stage=step] of [
    ["permissions","missingPermission"],["config","missingClient"],["consent","closed"],
    ["redirect","access_denied"],["exchange","invalid_client",401],
    ["duplicate","callback",undefined,"redirect"],["origin","callback",undefined,"redirect"],
    ["large","rejected",400,"exchange"],
    ["unknown","rejected",400,"exchange"],["refresh","missingRefresh",undefined,"exchange"],
    ["network","network",undefined,"exchange"],["account","insufficientPermissions",403],
    ["file","UNAUTHENTICATED",401],
  ]) {
    await assert.rejects(login(step),error=>{
      assert.deepEqual(error.driveAuth,{stage,reason,...(status?{status}:{})});
      for (const locale of ["pt-BR","en"]) {
        const text=loginText(error,locale);
        assert.ok(text);
        assert.doesNotMatch(text+JSON.stringify(error),/private/);
        if (status) assert.ok(text.includes("HTTP "+status));
      }
      return true;
    });
  }
});
test("Drive separates rejected refresh grants from rejected file lookups",async()=>{
  for (const [stage,reason,status] of [["oauth","invalid_grant",400],["list","authError",401]]) {
    const reader=new GoogleDriveReader({oauth:{googleClientId:"client"},refreshToken:"private",
      fetchImpl:async url=>stage==="list" && url.endsWith("/token")?Response.json({access_token:"private"}):
        Response.json({error:stage==="oauth"?reason:{errors:[{reason}]},error_description:"private"},{status})});
    await assert.rejects(reader.read("bookmarks.xbel"),error=>{
      assert.equal(error.requestStage,stage);
      assert.equal(error.authReason,reason);
      assert.equal(error.status,status);
      assert.doesNotMatch(JSON.stringify(error),/private/);
      return true;
    });
  }
});
