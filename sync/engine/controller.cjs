const {profileStore,normalize}=require("./profiles.cjs");
const {dueAction}=require("./schedule.cjs");
const {isSupportedProvider}=require("../providers.cjs");
const {diagnostic}=require("./drive-diagnostics.cjs");
const {logger}=require("./logger.cjs");

function accountRepository(profiles) {
  function view(id,data) {
    if (!data) throw Error("SyncProfileChanged");
    return {
      id,
      getData:()=>normalize(data),
      async setData(changes) {data=await profiles.patch(id,changes);},
      async latest() {return normalize((await profiles.read())[id]);},
      legacy:()=>profiles.legacy(id),
    };
  }
  return {
    async get(id) {return view(id,(await profiles.read())[id]);},
    async getAllAccounts() {return Object.entries(await profiles.read()).map(([id,data])=>view(id,data));},
  };
}

function service(api=chrome,host=globalThis.SuperModuleHost) {
  const area=api.storage.local;
  const profiles=profileStore(area);
  const accounts=accountRepository(profiles);
  const timers=new Map();
  const listen=(name,handler)=>{
    if (host) return host.event("sync",name,handler);
    const [group,event]=name.split(".");
    api[group]?.[event]?.addListener(handler);
  };
  let ready, polling;
  async function runDue(restored=false) {
    await ready();
    if (polling) return polling;
    polling=(async()=>{
      if (!controller.enabled || await profiles.lock()) return;
      const online=globalThis.navigator?.onLine!==false,key="superSync:wasOnline";
      const previous=(await area.get(key))[key];
      if (previous!==online) await area.set({[key]:online});
      for (const profile of await accounts.getAllAccounts()) {
        const data=profile.getData();
        if (!isSupportedProvider(data.type) || data.syncing) continue;
        const action=dueAction(data,Date.now(),online,restored || online && previous===false);
        if (!controller.enabled) break;
        try {
          if (action==="sync") await controller.syncAccount(profile.id);
          if (action==="check") await controller.checkAccount(profile.id);
        } catch {
          logger.log("Super Sync: scheduled profile failed");
        }
      }
    })().finally(()=>{polling=null;});
    return polling;
  }
  function later(id,callback) {
    clearTimeout(timers.get(id));
    timers.set(id,setTimeout(()=>{
      timers.delete(id);
      if (controller.enabled) callback().catch(()=>logger.log("Super Sync: scheduled action failed"));
    },2500));
  }
  async function trigger(filter) {
    await ready();
    if (!controller.enabled || await profiles.lock()) return;
    for (const account of await accounts.getAllAccounts()) {
      const data=account.getData();
      if (isSupportedProvider(data.type) && !data.syncing && filter(data))
        controller.scheduleSyncOrCheck(account);
    }
  }
  const allowed=new Set(["reconnectDrive","syncAccount","checkAccount","getUnlocked","scheduleSync","cancelSync","scheduleAll","unlock","resetOwnSync","assertOwnSyncIdle","settingsHistory","restoreSettings","receivedProfiles","addReceivedProfile"]);
  const controller={
    enabled:true,
    stopTimers() {for (const timer of timers.values()) clearTimeout(timer);timers.clear();},
    async getUnlocked() {return !await profiles.lock();},
    unlock:password=>profiles.unlock(password),
    async onLoad() {
      for (const account of await accounts.getAllAccounts()) {
        if (account.getData().syncing) await account.setData({syncing:false});
      }
      later("startup",()=>runDue());
    },
    async updateStatus() {
      await api.runtime.sendMessage({channel:"super-sync",type:"status:update",params:[]}).catch(()=>{});
    },
    async cancelSync(id,keepEnabled) {
      clearTimeout(timers.get("profile:"+id));
      await profiles.patch(id,{scheduled:false,checkScheduled:false,...(!keepEnabled?{enabled:false}:{})});
      await controller.updateStatus();
    },
    scheduleSync(id) {return controller.syncAccount(id);},
    scheduleCheck(id) {return controller.checkAccount(id);},
    scheduleSyncOrCheck(account) {
      later("profile:"+account.id,async()=>{
        const data=(await accounts.get(account.id)).getData();
        if (!data.enabled && !data.syncOnStartupEnabled || data.syncing) return;
        if (data.notifyOnly) await controller.scheduleCheck(account.id);
        else await controller.scheduleSync(account.id);
      });
    },
    async onchange(id,details) {
      const ancestors=new Set([String(id)]);
      let parent=details?.parentId;
      while (parent && !ancestors.has(parent)) {
        ancestors.add(parent);
        if (parent==="0") break;
        try {parent=(await api.bookmarks.get(parent))[0]?.parentId;} catch {break;}
      }
      await trigger(data=>data.enabled && ancestors.has(data.localRoot));
    },
    async clearPendingNotification(id) {await api.notifications?.clear("super-sync-pending-"+id).catch(()=>{});},
    _isRequest(msg) {
      return msg?.channel==="super-sync" && Array.isArray(msg.params) && allowed.has(msg.type) &&
        (["getUnlocked","scheduleAll","receivedProfiles"].includes(msg.type)?msg.params.length===0:typeof msg.params[0]==="string");
    },
    start(initialize) {
      // Concurrent events share one restore. A failed read must not permanently
      // poison the worker or let operations bypass journal recovery.
      let attempt;
      ready=()=>{
        if (!attempt) {
          attempt=Promise.resolve().then(initialize).catch(error=>{
            attempt=undefined;
            throw error;
          });
        }
        return attempt;
      };
      void ready().catch(()=>logger.log("Super Sync: recovery initialization failed"));
      const receive=(msg,_sender,reply)=>{
        if (!controller._isRequest(msg)) return;
        const respond=data=>reply({channel:"super-sync",type:msg.type+"Response",...data});
        ready().then(()=>controller[msg.type](...msg.params)).then(value=>respond({params:[value]}),
          error=>{
            const driveAuth=msg.type==="reconnectDrive" && diagnostic(error.driveAuth);
            respond({error:/^Sync[A-Za-z]+$/.test(error.message)?error.message:"SyncStorageFailed",params:[],
              ...(driveAuth?{driveAuth}:{})});
          });
        return true;
      };
      if (host) host.message("sync",receive);
      else api.runtime.onMessage.addListener(receive);
      for (const event of ["onChanged","onCreated","onRemoved","onMoved"])
        listen("bookmarks."+event,async(id,details)=>{await ready();await controller.onchange(id,details);});
      for (const event of ["tabs.onUpdated","tabs.onActivated","tabs.onRemoved","tabs.onMoved","tabs.onDetached","tabGroups.onCreated","tabGroups.onMoved","tabGroups.onRemoved","tabGroups.onUpdated"])
        listen(event,()=>trigger(data=>data.localRoot==="tabs" && data.enabled));
      listen("runtime.onStartup",()=>trigger(data=>data.syncOnStartupEnabled));
      listen("alarms.onAlarm",alarm=>alarm.name==="super-sync:checkSync"?runDue():undefined);
      globalThis.addEventListener?.("online",()=>later("online",()=>runDue(true)));
      const name="super-sync:checkSync";
      const arm=async()=>{
        if (!await api.alarms.get(name) && controller.enabled)
          await api.alarms.create(name,{periodInMinutes:1});
      };
      void arm().catch(arm).catch(()=>logger.log("Super Sync: alarm setup failed"));
      return ready;
    },
  };
  return {controller,accounts,profiles};
}
module.exports={service,accountRepository};
