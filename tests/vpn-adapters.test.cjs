const {test} = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-ts.cjs");
const fixture = (file,mocks) => load("vpn/runtime/" + file + ".ts",{},mocks);

test("network changes and timers share a single location refresh and a single error response", async () => {
  const timers = [], events = [], errors = [], logouts = [], requests = [];
  class RefreshTokenError extends Error {}
  const { updateLocation } = load("vpn/runtime/vpn/updateLocation.ts", {
    navigator: { connection: { addEventListener(name, fn) {
      assert.equal(name, "change");
      events.push(fn);
    } } },
  }, {
    "../account/getLocation": { getLocation: () => new Promise((_, reject) => requests.push(reject)) },
    "../account/RefreshTokenError": { RefreshTokenError },
    "../intervals": { getLocationRefreshInterval: () => 10000 },
    "../tools/delay": { setJitterInterval: (period, radius, fn) => {
      assert.equal(period, 10000);
      assert.equal(radius, 1000);
      timers.push(fn);
    } },
    "../state": { logOut: value => logouts.push(value) },
    "../tools/failures": { handleError: value => errors.push(value) },
  });
  updateLocation();
  updateLocation();
  assert.equal(timers.length, 1);
  assert.equal(events.length, 1);
  const disconnected = new Error("offline");
  for (const error of [new RefreshTokenError(), disconnected, { logout: true }]) {
    events[0]();
    timers[0]();
    assert.equal(requests.length, 1);
    requests.shift()(error);
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.deepEqual(logouts, [false, false]);
  assert.deepEqual(errors, [disconnected]);
});

test("administrative policy reads either schema key with the Super Extensão key taking precedence",async()=>{
  const schema = require("../vpn/managed-storage-schema.json").properties;
  assert.equal(schema["bex-config"].$ref,schema["superVpn:config"].id);
  const data={"bex-config":{notification:{controllable:false}}};
  const {storage,Storage}=fixture("tools/storage",{
    "./nativeStorage":{nativeStorage:{get:async (area,key)=>{
      assert.equal(area,"managed");
      return key in data ? {[key]:data[key]} : {};
    }}}
  });
  const policy = storage.selfItem("config",Storage.MANAGED);
  assert.equal((await policy.get()).notification.controllable,false);
  data["superVpn:config"]={notification:{controllable:true}};
  assert.equal((await policy.get()).notification.controllable,true);
});

test("session renewal honors the owner and preserves metadata",async () => {
  const profile = {uid:"A",accessToken:"old",refreshToken:"r",persistent:true,partnerId:"4"};
  let latest = {...profile}, reply = {AccessToken:"new",RefreshToken:"next"};
  const sent = [];
  const {refreshToken} = fixture("account/refreshToken",{
    "./sessionStore":{sessionStore:{refresh:fn=>fn(profile)}},
    "./readSession":{readSession:async()=>latest},
    "../tools/sendMessageToBackground":{sendMessageToBackground:async command=>sent.push(command)},
    "../tools/triggerPromise":{triggerPromise:()=>{}},
    "../tools/getErrorMessage":{getErrorAsString:()=>"rejected"},
    "../api":{jsonRequest:(method,body,headers)=>({method,body,headers}),fetchJson:async(url,init)=>{
      assert.equal(url,"auth/refresh");
      assert.equal(init.method,"POST");
      assert.equal(init.headers["x-pm-uid"],"A");
      assert.equal(init.body.GrantType,"refresh_token");
      assert.equal(init.body.RefreshToken,"r");
      if(reply.Code) throw reply;
      return reply;
    }}
  });
  assert.deepEqual({...await refreshToken()},{...profile,accessToken:"new",refreshToken:"next"});
  for (const field of ["AccessToken", "RefreshToken"]) {
    reply = {AccessToken:"new", RefreshToken:"next", [field]:"  "};
    await assert.rejects(refreshToken(), /VpnInvalidSessionResponse/);
  }
  assert.equal(sent.length,0);
  reply = {Code:10013};
  latest = {...profile, refreshToken:"replaced"};
  await assert.rejects(refreshToken(),e=>e===reply);
  assert.equal(sent.length,0);
  latest = profile;
  await assert.rejects(refreshToken(), e=>e.logout===true);
  assert.deepEqual(sent,["signOut"]);
});

test("an in-place server port change invalidates a pending proxy challenge",async()=>{
  const state = {name:"on",data:{server:{proxyHost:"example.test",proxyPort:443}}};
  let finish, requests=0, faults=0;
  const {authHandler}=fixture("vpn/authHandler",{
    "../state":{getCurrentStateIfDefined:()=>state,privacyFault:()=>faults++,
      isProxyKnownHost:host=>state.data.server.proxyHost===host,
      getAuthCredentials:()=>{requests++;return {authCredentials:{username:"example",password:"fake"}}}},
    "../config":{requestMaxAge:20},
    "../account/credentials/getConnectionCredentials":{getCredentials:()=>new Promise(resolve=>finish=resolve)}
  });
  const result=new Promise(done=>authHandler({isProxy:true,requestId:"a",challenger:{host:"example.test",port:443}},done));
  state.data.server.proxyPort=4443;
  finish({});
  assert.equal((await result).cancel,true);
  assert.equal(requests,0);
  assert.equal(faults,0);
});

test("history keeps both legacy modes separate and serializes concurrent selections",async()=>{
  const history = [{value:{connected:true,logicalId:"old"},time:1}];
  const data = {"last-choices":{value:history}};
  let active = true;
  const choices = fixture("vpn/lastChoice",{
    "../config":{lastChoicesMemoryLimit:3},
    "../tools/storage":{Storage:{LOCAL:"local"},storage:{item:key=>({
      get:async()=>data[key],setValue:async value=>{data[key]={value}},
      remove:async()=>{delete data[key]},transactionValue:async(fn,defaultValue)=>{data[key]={value:fn(data[key]?.value??defaultValue)}}
    })}},
    "./features/Recents":{Recents:{create:async()=>({getConfig:async()=>({value:active})})}},
    "../tools/triggerPromise":{triggerPromise:()=>{}}
  });
  const pick=id=>choices.setLastChoice({connected:true,logicalId:id});
  await Promise.all([pick("a"),pick("b"),pick("a")]);
  assert.deepEqual(Array.from(await choices.getLastChoices(),choice=>choice.logicalId),["a","b","old"]);
  active=false;
  await pick("c");
  assert.equal((await choices.getLastChoice()).logicalId,"c");
  assert.equal((await choices.getLastChoices())[0].logicalId,"a");
  await choices.forgetLastChoices();
  assert.equal((await choices.getLastChoices()).length,0);
});
