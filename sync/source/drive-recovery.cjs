// Only inspect local pre-change backups. Never use the remote base or a pending target.
const {deviceVault}=require("../../credential-vault.cjs");
const clientKey="superSync:oauthClients";
const lockKey="superSync:accountsLocked";
const fields=["googleClientId","googleClientSecret"];
const same=(a,b)=>fields.every(key=>(a?.[key] || "")===(b?.[key] || ""));
const complete=value=>fields.every(key=>typeof value?.[key]==="string" && value[key].trim() && value[key].length<=4096 && !value[key].includes("\0"));

function googlePair(value) {
  return complete(value) ? Object.fromEntries(fields.map(field=>[field,value[field]])) : null;
}

async function inspect(area,selection) {
  const vault=deviceVault("super-sync-checkpoints");
  const initial=await area.get([lockKey,clientKey]);
  if (initial[lockKey]) throw Error("SyncProfilesLocked");
  const keys=selection?[selection.key]:area.getKeys?await area.getKeys():Object.keys(await area.get(null));
  const entries=[];
  let unreadable=false;
  for (const key of keys) {
    if (!/^superSync:engine\[[^\]]+\]$/.test(key)) continue;
    const state=(await area.get(key))[key];
    for (const history of [state,state?.embedded]) {
      if (!Array.isArray(history?.backups)) continue;
      for (const entry of history.backups) {
        if (!entry?.data || !entry.id || !Number.isFinite(entry.at)) continue;
        if (selection && (selection.id!==entry.id || selection.at!==entry.at)) continue;
        try {
          const sealed=entry.data.$sealedCredentials;
          const credentials=sealed?JSON.parse(await vault.open(key,sealed)):entry.data.credentials;
          const candidate=credentials?.google;
          if (!complete(candidate) || same(candidate,initial[clientKey])) continue;
          if (selection) return googlePair(candidate);
          entries.push({key,id:entry.id,at:entry.at});
        } catch {unreadable=true;}
      }
    }
  }
  if (selection) throw Error("SyncSettingsRecovery");
  return {entries:entries.sort((a,b)=>b.at-a.at),unreadable};
}
async function restoreDrive(area,selection,expected) {
  return writeDrivePair(area,await inspect(area,selection),expected);
}
async function writeDrivePair(area,value,expected) {
  const pair=googlePair(value);
  if (!pair) throw Error("InvalidBackup");
  const restore=async()=>{
    const current=await area.get([lockKey,clientKey]);
    if (current[lockKey]) throw Error("SyncProfilesLocked");
    if (!same(current[clientKey],expected)) throw Error("SyncSettingsChanged");
    const next={...current[clientKey],...pair};
    await area.set({[clientKey]:next});
    return next;
  };
  return globalThis.navigator?.locks ? navigator.locks.request(clientKey,restore) : restore();
}
async function importDrivePair(area,pair,confirmReplace) {
  const current=(await area.get(clientKey))[clientKey];
  if (same(current,pair)) return true;
  if (fields.some(key=>current?.[key]) && !await confirmReplace()) return false;
  await writeDrivePair(area,pair,current);
  return true;
}
module.exports={googlePair,importDrivePair,findDriveBackups:area=>inspect(area),restoreDrive};
