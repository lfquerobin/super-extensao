"use strict";

// Snapshots contain JSON values. Only an absent key represents a deletion.
function get(record, key) {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function equal(left, right) {
  if (left === right) return true;
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length &&
      left.every((item, index) => equal(item, right[index]));
  }
  if (!record(left) || !record(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && equal(left[key], right[key]));
}

function unordered(category, field) {
  return (category === "cleanup" && /^(included|excluded)(History|Cache|LocalStorage)?Sites$/.test(field)) ||
    (category === "reading" && field.endsWith(":stars"));
}

// Membership changes are independent. An unchanged copy of a deleted item
// must not resurrect it, even when the other device cleared the entire list.
function mergeList(before, local, remote, category) {
  const base = new Set(before);
  const left = new Set(local);
  const right = new Set(remote);
  const result = [...new Set([...left, ...right])]
    .filter(item => !base.has(item) || (left.has(item) && right.has(item)))
    .sort();
  if (!result.length && (category === "cleanup" || local === undefined || remote === undefined)) return undefined;
  return result;
}

// Recent lists have no shared clock. Rank new entries ahead of unchanged
// history and break equal ranks identically on either device.
function mergeRecent(before = [], local, remote, vpn) {
  const key = item => vpn ? JSON.stringify(item,Object.keys(item).sort()) : item;
  const base = new Set(before.map(key));
  const ranked = list => new Map((vpn ? [...list].reverse() : list)
    .map((item,index) => [key(item),index]));
  const left = ranked(local), right = ranked(remote);
  const items = new Map([...local,...remote].map(item => [key(item),item]));
  const rank = id => Math.min(left.get(id) ?? Infinity,right.get(id) ?? Infinity);
  const result = [...items.keys()]
    .filter(id => !base.has(id) || (left.has(id) && right.has(id)))
    .sort((a,b) => Number(base.has(a))-Number(base.has(b)) || rank(a)-rank(b) || (a<b ? -1 : a>b ? 1 : 0))
    .slice(0,vpn ? 5 : 8).map(id => items.get(id));
  return vpn ? (result.length ? result.reverse() : undefined) : result;
}

// The reader restores an edge or a text character across different layouts.
// Pixel offsets alone are meaningful for older positions without a character.
function samePosition(a,b) {
  if (equal(a,b)) return true;
  if (!record(a) || !record(b)) return false;
  if (a.edge || b.edge) return a.edge === b.edge;
  return a.character !== undefined && a.inset !== undefined && b.inset !== undefined &&
    a.block === b.block && a.anchor === b.anchor && a.character === b.character;
}

// Only concurrent edits reach this point. A one-sided rewind still wins.
// Keep one complete snapshot: combining offsets from two screens is invalid.
function concurrentPosition(local,remote) {
  const edge = value => value.edge === "end" ? 1 : value.edge === "start" ? -1 : 0;
  if (edge(local) !== edge(remote)) return edge(local) > edge(remote) ? local : remote;
  if (local.block !== remote.block) return local.block > remote.block ? local : remote;
  if (local.anchor === remote.anchor && local.character !== undefined && remote.character !== undefined &&
      local.character > remote.character) return local;
  // Legacy pixel offsets and different text anchors are not comparable.
  return remote;
}

// The todo widget appends UUIDs. Keep existing order, then append both
// devices' batches in a stable order. Never match by text or array index.
function mergeTasks(before = [], local, remote) {
  const lists = [before, local, remote];
  if (!lists.every(list => Array.isArray(list) && list.every(task =>
    record(task) && typeof task.id === "string" && task.id.length))) return;
  const [base,left,right] = lists.map(list => new Map(list.map(task => [task.id,task])));
  if (base.size !== before.length || left.size !== local.length || right.size !== remote.length) return;
  const ids = [...base.keys()];
  const batches = [];
  for (const side of [left,right]) {
    const current = [...side.keys()];
    const added = current.filter(id => !base.has(id));
    if (!equal(current,[...ids.filter(id => side.has(id)),...added])) return;
    if (added.length) batches.push(added);
  }
  if (batches.length === 2) {
    const [a,b] = batches;
    if (equal(a,b.filter(id => left.has(id)))) batches.shift();
    else if (equal(b,a.filter(id => right.has(id)))) batches.pop();
    else if (a.some(id => right.has(id))) return;
    else if (batches[0][0] > batches[1][0]) batches.reverse();
  }
  const result = [];
  for (const id of [...ids,...batches.flat()]) {
    const a = left.get(id), b = right.get(id);
    if (!base.has(id) && a && b && !equal(a,b)) return;
    const task = reconcile(base.get(id),a,b,"newtab","task");
    if (task !== undefined) result.push(task);
  }
  return result;
}

function reconcile(before, local, remote, category, field = "") {
  if (unordered(category, field) && [before, local, remote].every(value =>
    value === undefined || (Array.isArray(value) && value.every(item => typeof item === "string"))
  )) return mergeList(before, local, remote, category);

  const position = category === "reading" && field.includes(":position:");
  const same = position ? samePosition : equal;
  if (same(local, remote)) return remote;
  // Visit each reading entry even when only the local pixel offsets changed.
  if (category !== "reading" || field || !record(local) || !record(remote)) {
    if (same(before, remote)) return local;
    if (same(before, local)) return remote;
  }

  if (position && record(local) && record(remote)) return concurrentPosition(local,remote);
  // Each chapter has its own position. With no timestamps, keep the shared
  // resume pointer on a tie instead of blocking all bookmark synchronization.
  if (category === "reading" && !position && field.endsWith(":last") &&
      typeof local === "string" && typeof remote === "string") return remote;

  if (Array.isArray(local) && Array.isArray(remote) &&
      ((category === "reading" && field === "recent") || (category === "vpn" && field === "last-choices"))) {
    return mergeRecent(before,local,remote,category === "vpn");
  }
  if (category === "newtab" && Array.isArray(local) && Array.isArray(remote)) {
    if (field === "days") return mergeList(before,local,remote,category);
    if (field === "items") {
      const tasks = mergeTasks(before,local,remote);
      if (tasks) return tasks;
    }
  }

  // The last VPN selection is a single connection target. Combining a
  // server ID with a different device's selection criteria can change it.
  const vpnChoice = category === "vpn" && field === "last-choice";
  // Never attach one device's mirror policy to another device's folder.
  const binding = category === "cleanup" && field.startsWith("cleanupWatch:");
  if (!position && !vpnChoice && !binding && record(local) && record(remote) && (before === undefined || record(before))) {
    const entries = [];
    for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const value = reconcile(get(before, key), get(local, key), get(remote, key), category, key);
      if (value !== undefined) entries.push([key, value]);
    }
    return Object.fromEntries(entries);
  }
  // Never include dynamic keys (URLs, repository paths, profile IDs) or values.
  const error = Object.assign(new Error("SyncSettingsConflict"), { code: "SyncSettingsConflict", category });
  if (vpnChoice) error.detail = "server";
  if (category === "vpn" && field === "value") error.detail = "routing";
  if (category === "newtab") {
    if (["task","items","contents","completed"].includes(field)) error.detail = "tasks";
    else if (["notes","links","messages"].includes(field)) error.detail = field;
  }
  if (category === "reading") {
    if (local === undefined || remote === undefined) error.readingReason = "removal";
    else if (["name","favorite","restricted"].includes(field)) error.readingReason = field;
  }
  throw error;
}

function merge(base, local, remote, categories, direction = "sync") {
  if (!["sync", "push", "pull"].includes(direction)) {
    throw Object.assign(new Error("SyncUnsupportedStrategy"), { code: "SyncUnsupportedStrategy" });
  }
  const result = new Map(Object.entries(remote));
  if (direction !== "pull") {
    for (const category of categories) {
      const value = direction === "push" ? get(local, category) :
        reconcile(get(base, category), get(local, category), get(remote, category), category);
      if (value === undefined) result.delete(category);
      else result.set(category, value);
    }
  }
  return structuredClone(Object.fromEntries(result));
}

module.exports = { merge, equal, samePosition };
