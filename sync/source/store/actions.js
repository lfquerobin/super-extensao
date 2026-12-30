import browser, {send} from "../bridge";
import {usesFolder} from "../backup-folders.cjs";
import {serialize,importBatch,hasDrive} from "../backups.cjs";
import {logger} from "../../engine/logger.cjs";
import {downloadSyncLogs} from "../logs.cjs";
import {profileStore,normalize} from "../../engine/profiles.cjs";
import {assertSupportedProvider} from "../../providers.cjs";
import folders from "../folders";

const profiles=profileStore(chrome.storage.local);
const settings=new Set(["url","username","password","refreshToken","label","branch","bookmark_file","bookmark_file_type","localRoot",
  "strategy","enabled","syncIntervalEnabled","syncInterval","syncOnStartupEnabled","notifyOnly","notificationsEnabled",
  "allowNetwork","allowRedirects","includeCredentials","nestedSync","ignorePinnedTabs","failsafe","passphrase","filePassphrase","settingsConsent"]);
function permissions(options) {
  return new Promise(resolve=>chrome.permissions.request(options,ok=>resolve(!chrome.runtime.lastError && !!ok)));
}
let generation=0;
export const actionsDefinition={
  async LOAD_LOCKED({commit}) {commit("SET_LOCKED",!await send("getUnlocked"));},
  async UNLOCK({commit},password) {await send("unlock",password);commit("SET_LOCKED",false);},
  async LOAD_ACCOUNTS({commit}) {
    const request=++generation;
    try {
      if (await profiles.lock()) throw Error("SyncProfilesLocked");
      const entries=await Promise.all(Object.entries(await profiles.read()).map(async([id,raw])=>{
        const data=normalize(raw);
        const fullPath=await folders.getPathFromLocalId(data.localRoot);
        const label=data.label || (data.type==="google-drive"?"Google Drive":data.type)+" · "+data.bookmark_file;
        return [id,{id,data,label,fullPath}];
      }));
      if (request===generation) commit("LOAD_ACCOUNTS",Object.fromEntries(entries));
    } finally {commit("LOADING_END","accounts");}
  },
  async CREATE_ACCOUNT({dispatch},data) {
    const id=await profiles.create(data);
    await dispatch("LOAD_ACCOUNTS");
    return id;
  },
  async STORE_ACCOUNT({state,dispatch},{id,data}) {
    assertSupportedProvider(state.accounts[id]?.data.type);
    assertSupportedProvider(data.type);
    const patch=Object.fromEntries(Object.entries(data).filter(([key])=>settings.has(key)));
    // Drive credentials are rotated atomically by the worker. A stale editor
    // in another tab must never write the previous Google account back.
    if (data.type==="google-drive") {
      delete patch.refreshToken;
      delete patch.username;
    }
    await profiles.patch(id,patch);
    await dispatch("LOAD_ACCOUNTS");
  },
  async DELETE_ACCOUNT({dispatch},id) {
    await send("assertOwnSyncIdle",id);
    await profiles.remove(id);
    await dispatch("LOAD_ACCOUNTS");
  },
  async RESET_ACCOUNT({dispatch},id) {
    await send("resetOwnSync",id);
    await profiles.reset(id);
    await dispatch("LOAD_ACCOUNTS");
  },
  async IMPORT_ACCOUNTS({dispatch},input) {
    const {list,roots}=Array.isArray(input)?{list:input}:input;
    return importBatch(list,async data=>({id:await profiles.create(data.type==="google-drive"?{...data,refreshToken:null}:data)}),
      ()=>dispatch("LOAD_ACCOUNTS"),roots);
  },
  async EXPORT_ACCOUNTS({state},{ids,password}) {
    const list=ids.map(id=>state.accounts[id].data);
    const clients=password && hasDrive(list) ? (await browser.storage.local.get({oauthClients:{}})).oauthClients : null;
    const tree=password && list.some(usesFolder) ? await browser.bookmarks.getTree() : null;
    const bytes=await serialize(list,password,clients,tree);
    return logger.download("super-extensao-sync.json",new Blob([bytes],{type:"application/json"}));
  },
  DOWNLOAD_LOGS:(_,anonymous)=>downloadSyncLogs({logger,version:chrome.runtime.getManifest().version,anonymous}),
  RECONNECT_DRIVE:(_,id)=>send("reconnectDrive",id),
  CHECK_ACCOUNT:(_,id)=>send("checkAccount",id),
  TRIGGER_SYNC:(_,id)=>send("syncAccount",id),
  TRIGGER_SYNC_UP:(_,id)=>send("syncAccount",id,"overwrite"),
  TRIGGER_SYNC_DOWN:(_,id)=>send("syncAccount",id,"slave"),
  FORCE_SYNC:(_,id)=>send("syncAccount",id,null,true),
  TRIGGER_SYNC_ALL:()=>send("scheduleAll"),
  CANCEL_SYNC:(_,id)=>send("cancelSync",id,true),
  REQUEST_NOTIFICATION_PERMISSIONS:()=>permissions({permissions:["notifications"]}),
  REQUEST_NETWORK_PERMISSIONS:()=>permissions({origins:["https://www.googleapis.com/*","https://oauth2.googleapis.com/*"]}),
};
