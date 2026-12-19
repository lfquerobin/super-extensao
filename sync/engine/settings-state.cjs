const {deviceVault} = require("../../credential-vault.cjs");

// Leave the journal and backup metadata readable without putting the keys
// copied from other devices into plaintext checkpoint snapshots.
async function protectSettingsState(id, state, opening = false) {
  if (!state) return state;
  const vault = deviceVault("super-sync-checkpoints");
  const from = opening ? "$sealedCredentials" : "credentials";
  const to = opening ? "credentials" : "$sealedCredentials";
  async function snapshot(data) {
    if (!data || !Object.hasOwn(data,from)) return data;
    const {[from]:value,...rest} = data;
    if (!opening && !Object.keys(value).length) return data;
    const scope = "superSync:engine[" + id + "]";
    rest[to] = opening ? JSON.parse(await vault.open(scope,value)) : await vault.seal(scope,JSON.stringify(value));
    return rest;
  }
  async function history(record) {
    if (!record) return record;
    const result = {...record};
    if (record.base) result.base = await snapshot(record.base);
    if (record.backups?.some(entry=>entry?.data)) {
      result.backups = await Promise.all(record.backups.map(async entry=>
        entry?.data ? {...entry,data:await snapshot(entry.data)} : entry));
    }
    return result;
  }
  const result = await history(state);
  if (state.embedded) result.embedded = await history(state.embedded);
  if (state.journal?.preferences) {
    const step = state.journal.preferences;
    result.journal = {...state.journal,preferences:{...step,before:await snapshot(step.before),target:await snapshot(step.target)}};
  } else if (state.journal?.keys) {
    result.journal = {...state.journal,before:await snapshot(state.journal.before),target:await snapshot(state.journal.target)};
  }
  return result;
}

module.exports = {protectSettingsState};
