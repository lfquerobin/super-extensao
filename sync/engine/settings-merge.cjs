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
  return (category === "cleanup" && /^(included|excluded)(Cache|LocalStorage)?Sites$/.test(field)) ||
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

function reconcile(before, local, remote, category, field = "") {
  if (unordered(category, field) && [before, local, remote].every(value =>
    value === undefined || (Array.isArray(value) && value.every(item => typeof item === "string"))
  )) return mergeList(before, local, remote, category);

  if (equal(local, remote) || equal(before, remote)) return local;
  if (equal(before, local)) return remote;

  // Ordered arrays (such as widget layouts) are indivisible. Merging by
  // index could apply one widget's settings to a different widget.
  if (!(category === "credentials" && field === "google") &&
      record(local) && record(remote) && (before === undefined || record(before))) {
    const entries = [];
    for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const value = reconcile(get(before, key), get(local, key), get(remote, key), category, key);
      if (value !== undefined) entries.push([key, value]);
    }
    return Object.fromEntries(entries);
  }
  throw Object.assign(new Error("SyncSettingsConflict"), { code: "SyncSettingsConflict" });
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

module.exports = { merge, equal };
