const {categories,defaultCategories,settingsPassword,validPassphrase,validOptionalPassphrase,validateSettingsProfile} = require("../settings-profile.cjs");
const {decode} = require("./crypto.cjs");
const {assertSupportedProvider} = require("../providers.cjs");
// Created in memory by the backup importer. Never trust a profile ID from a file.
const importId = Symbol("importId");
const accounts = "superSync:accounts", locked = "superSync:accountsLocked";
const key = (id,name) => "superSync:bookmarks["+id+"]."+name;
const defaults = {enabled:false, syncIntervalEnabled:false, syncInterval:15, syncOnStartupEnabled:false, strategy:"default",
  failsafe:true, bookmark_file:"bookmarks.xbel", bookmark_file_type:"xbel"};
function withDefaults(data) {
  return {...defaults,...(data.type==="git"?{branch:"main"}:{}),
    ...(data.localRoot==="settings"?{bookmark_file:"settings.json",settingsCategories:[...defaultCategories],settingsConsent:false}:{}),
    ...data};
}
function normalize(data) {
  const profile=withDefaults(data);
  if (["git","google-drive"].includes(profile.type) && profile.localRoot && validPassphrase(settingsPassword(profile))) {
    if (profile.localRoot!=="settings") profile.includeSettings=true;
    profile.settingsCategories=[...categories];
  }
  return profile;
}
function profileStore(area) {
  let queue=Promise.resolve();
  function exclusive(task) {
    if (globalThis.navigator?.locks) return navigator.locks.request("superSync:accounts",task);
    const run=queue.then(task);
    queue=run.catch(()=>{});
    return run;
  }
  async function field(name, fallback) {
    let value=(await area.get(name))[name];
    if (value === undefined || (value === null && name !== accounts)) return fallback;
    try {
      for (let count=0; count<4 && typeof value==="string"; count++) value=JSON.parse(value);
    } catch { throw Error("SyncStorageFailed"); }
    if (!value || typeof value!=="object" || Array.isArray(value)) throw Error("SyncStorageFailed");
    return value;
  }
  async function read() {
    const all=await field(accounts,{});
    if (Object.values(all).some(item=>!item || typeof item!=="object" || Array.isArray(item)))
      throw Error("SyncStorageFailed");
    return all;
  }
  const lock=async()=>(await area.get(locked))[locked];
  function mutate(fn) {
    return exclusive(async()=>{
      if (await lock()) throw Error("SyncProfilesLocked");
      const data=await read();
      const result=fn(data);
      await area.set({[accounts]:JSON.stringify(data)});
      return result;
    });
  }
  function patch(id,changes) {
    return mutate(data=>{
      if (!Object.hasOwn(data,id)) throw Error("SyncProfileChanged");
      const next={...data[id],...changes};
      if (next.type==="git" && !validOptionalPassphrase(next.filePassphrase)) throw Error("UiInvalidConfig");
      if (next.localRoot==="settings" || next.includeSettings) validateSettingsProfile(next,data[id]);
      else if (data[id].localRoot==="settings" || data[id].includeSettings) {
        delete next.settingsCategories;
        delete next.settingsConsent;
      }
      else if (typeof next.settingsConsent!=="undefined") {
        if (typeof next.settingsConsent!=="boolean") throw Error("UiInvalidConfig");
        if (["localRoot","url","branch","bookmark_file","password","passphrase","filePassphrase"].some(key=>next[key]!==data[id][key]))
          next.settingsConsent=false;
      }
      if (next.receivedPending && next.localRoot && validPassphrase(settingsPassword(next)) &&
          (next.type!=="google-drive" || next.refreshToken)) delete next.receivedPending;
      if (data[id].catalogDetached && ["localRoot","label","url","branch","bookmark_file","password","enabled","syncIntervalEnabled","syncInterval","syncOnStartupEnabled","strategy"].some(key=>next[key]!==data[id][key])) delete next.catalogDetached;
      return data[id]=next;
    });
  }
  // Commit the rotated token and its matching checkpoint together. Never hold
  // the accounts lock while waiting for an interactive Google prompt.
  function reconnectDrive(id,previous,credentials,oauth,{oldScope,newScope,fileId,authFailure}) {
    return exclusive(async()=>{
      if (await lock()) throw Error("SyncProfilesLocked");
      const all=await read();
      const current=all[id];
      const engine="superSync:engine["+id+"]", clients="superSync:oauthClients";
      const values=await area.get([engine,clients]);
      const state=values[engine], config=values[clients];
      if (!current || current.type!=="google-drive" ||
          JSON.stringify(normalize(current))!==JSON.stringify(previous) ||
          config?.googleClientId!==oauth.googleClientId || config?.googleClientSecret!==oauth.googleClientSecret ||
          (state && state.scope!==oldScope) || (state?.fileId || state?.journal?.before?.id)!==fileId)
        throw Error("SyncProfileChanged");
      const next={...current,username:credentials.username,refreshToken:credentials.refresh_token};
      if (next.receivedPending && next.localRoot && validPassphrase(settingsPassword(next))) delete next.receivedPending;
      if (authFailure) Object.assign(next,{error:null,errorCode:null,errorCount:0,isTransientError:false});
      if (next.localRoot==="settings" || next.includeSettings) validateSettingsProfile(next,current);
      all[id]=next;
      const changes={[accounts]:JSON.stringify(all)};
      if (state && fileId) {
        state.scope=newScope;
        if (state.journal?.scope===oldScope) state.journal.scope=newScope;
        changes[engine]=state;
      } else if (state?.journal) throw Error("SyncProfileChanged");
      await area.set(changes);
    });
  }
  async function legacy(id) {
    const cache=await field(key(id,"cache"),{}), mappings=await field(key(id,"mappings"),{});
    return {cache,mapping:{...mappings.bookmarks?.LocalToServer,...mappings.folders?.LocalToServer}};
  }
  function create(data) {
    assertSupportedProvider(data.type);
    return mutate(all=>{
      const { [importId]: reserved, ...fields } = data;
      const id=reserved || crypto.randomUUID();
      // A previous attempt can have persisted even if its response was lost.
      if (!Object.hasOwn(all,id)) {
        const profile=withDefaults(fields);
        if (profile.type==="git" && !validOptionalPassphrase(profile.filePassphrase)) throw Error("UiInvalidConfig");
        if (profile.localRoot==="settings" || profile.includeSettings) validateSettingsProfile(profile,null,!!reserved);
        all[id]=profile;
      }
      return id;
    });
  }
  function createReceived(draft,key) {
    return mutate(all=>{
      const {destination} = require("./settings-profiles.cjs");
      const existing = Object.entries(all).find(([,profile])=>destination(profile)===key);
      if (existing) return existing[0];
      const id = crypto.randomUUID();
      const profile = withDefaults(draft);
      if (profile.localRoot === "settings" || profile.includeSettings) validateSettingsProfile(profile,null,true);
      all[id] = profile;
      return id;
    });
  }
  async function reset(id) {
    await area.remove(["cache","mappings","continuation"].map(name=>key(id,name)));
  }
  function remove(id) {
    return exclusive(async()=>{
      if (await lock()) throw Error("SyncProfilesLocked");
      const all=await read();
      delete all[id];
      const keys=["cache","mappings","continuation"].map(name=>key(id,name));
      keys.push("superSync:engine["+id+"]");
      // Clear the contents in the same write as the account. A failure in
      // the subsequent key cleanup can only leave empty placeholders.
      await area.set({[accounts]:JSON.stringify(all), ...Object.fromEntries(keys.map(k=>[k,null]))});
      await area.remove(keys);
    });
  }
  function unlock(password) {
    return exclusive(async()=>{
      const proof=await lock();
      if (!proof) return;
      const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(password)));
      const hex=Array.from(hash,n=>n.toString(16).padStart(2,"0")).join("");
      if (await decode(proof,password,"FLOCCUS")!==hex) throw Error("SyncDecryptionFailed");
      const all=await read();
      for (const data of Object.values(all)) {
        if (data.iv) {
          // Legacy pre-GCM records used a fixed IV, regardless of the stored iv field.
          const iv=Uint8Array.of(58,14,9,204,174,93,77,98,12,248,11,160,143,24,119,20);
          const key=await crypto.subtle.importKey("raw",hash,"AES-CBC",false,["decrypt"]);
          if (!/^(?:[a-f\d]{2})+$/i.test(data.password)) throw Error("SyncDecryptionFailed");
          const bytes=Uint8Array.from(data.password.match(/../g),s=>parseInt(s,16));
          data.password=new TextDecoder("utf-8",{fatal:true}).decode(await crypto.subtle.decrypt({name:"AES-CBC",iv},key,bytes));
          delete data.iv;
        } else {
          for (const field of ["password","passphrase"]) if (data[field]) {
            data[field]=await decode(data[field],password,data.username || "");
          }
        }
      }
      // Persist only after every profile decrypted. No intermediate unlocked state.
      await area.set({[accounts]:JSON.stringify(all),[locked]:null});
    });
  }
  return {read,patch,reconnectDrive,legacy,create,createReceived,reset,remove,unlock,lock};
}
module.exports = {profileStore,normalize,importId};
