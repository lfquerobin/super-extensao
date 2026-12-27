export async function send(type,...params) {
  const response = await chrome.runtime.sendMessage({channel:"super-sync",type,params});
  if (!response || response.error) throw Object.assign(Error(response?.error || "SyncStorageFailed"),{driveAuth:response?.driveAuth});
  return response.params?.[0];
}

function onStatusChange(callback) {
  const handler = msg => {
    if (msg.channel==="super-sync" && msg.type==="status:update") callback();
  };
  chrome.runtime.onMessage.addListener(handler);
  return ()=>chrome.runtime.onMessage.removeListener(handler);
}

const storage={local:{
  async get({oauthClients}) {
    const key="superSync:oauthClients";
    return {oauthClients:(await chrome.storage.local.get(key))[key] || oauthClients};
  },
  set({oauthClients}) {
    const key="superSync:oauthClients";
    const write=()=>chrome.storage.local.set({[key]:oauthClients});
    return globalThis.navigator?.locks ? navigator.locks.request(key,write) : write();
  },
}};
function bookmarksCall(method,...params) {
  return new Promise((resolve,reject)=>chrome.bookmarks[method](...params,value=>{
    if (chrome.runtime.lastError) reject(Error("SyncLocalFolderMissing"));
    else resolve(value);
  }));
}
export default {storage,bookmarks:{
  getTree:()=>bookmarksCall("getTree"),
  getSubTree:id=>bookmarksCall("getSubTree",id),
  get:id=>bookmarksCall("get",id),
},getSingleton:async()=>({onStatusChange})};
