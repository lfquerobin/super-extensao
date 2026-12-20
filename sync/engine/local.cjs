const { fromBrowserTree, fail } = require("./tree.cjs");
const { copy, same, index, ROOT } = require("./model.cjs");
const mapSettings = require("./map-settings.cjs");
const {mapFields,pick} = require("./node-metadata.cjs");
async function read(bookmarks, root, settingsStorage) {
  let data;
  try {
    data = await bookmarks.getSubTree(String(root));
  } catch {
    fail("SyncLocalFolderMissing");
  }
  if (!data?.[0]) fail("SyncLocalFolderMissing");
  const tree = fromBrowserTree(data[0]);
  if (settingsStorage) await mapSettings.readLocal(tree, settingsStorage);
  return tree;
}
function find(tree, id) {
  if (String(tree.id) === String(id)) return tree;
  for (const child of tree.children || []) {
    const item = find(child, id);
    if (item) return item;
  }
}
function parent(tree, id) {
  if ((tree.children || []).some((child) => child.id === id)) return tree;
  for (const child of tree.children || []) {
    const result = parent(child, id);
    if (result) return result;
  }
}
function sameSettings(node, settings) {
  return node?.kind === settings.kind &&
    mapFields.every(key=>node[key] === settings[key]);
}

function withoutSelection(tree) {
  const result = copy(tree);
  function visit(node) {
    delete node.tabActive;
    delete node.groupColor;
    delete node.groupCollapsed;
    for (const child of node.children || []) visit(child);
  }
  visit(result);
  return result;
}

function nativeResult(before, after, op) {
  const expected = find(before,op.id), actual = find(after,op.id);
  if (!expected || !actual || actual[op.key] !== op.value) return false;
  const snapshot = copy(before);
  const item = find(snapshot,op.id);
  if (op.key === "tabPinned") {
    const owner = parent(snapshot,op.id), result = parent(after,op.id);
    if (result?.id !== owner?.id) return false;
    owner.children.splice(owner.children.findIndex(child=>child.id===op.id),1);
    owner.children.splice(result.children.findIndex(child=>child.id===op.id),0,item);
  }
  if (op.value === undefined) delete item[op.key];
  else item[op.key] = op.value;
  return same(withoutSelection(snapshot),withoutSelection(after));
}
function simulate(before, op, createdId) {
  const tree = copy(before);
  if (op.type === "create") {
    const item = {
      kind: op.item.kind,
      id: String(createdId),
      title: op.item.title,
    };
    if (item.kind === "folder") item.children = [];
    else item.url = op.item.url;
    find(tree, op.parentId).children.splice(op.index, 0, item);
  } else if (op.type === "settings") {
    const node = find(tree, op.id);
    for (const key of mapFields) delete node[key];
    Object.assign(node,pick(op,mapFields));
  } else if (op.type === "update") Object.assign(find(tree, op.id), op.details);
  else if (op.type === "move") {
    const old = parent(tree, op.id),
      item = find(tree, op.id);
    old.children.splice(
      old.children.findIndex((child) => child.id === op.id),
      1
    );
    find(tree, op.parentId).children.splice(op.index, 0, item);
  } else if (op.type === "remove") {
    const old = parent(tree, op.id);
    old.children.splice(
      old.children.findIndex((child) => child.id === op.id),
      1
    );
  }
  return tree;
}
function nextOperation(journal, current, settingsStorage, nativeMetadata, syncPins = true) {
  const target = index(journal.target),
    inverse = Object.fromEntries(
      Object.entries(journal.mapping).map(([local, remote]) => [remote, local])
    );
  inverse[ROOT] = current.id;
  // Index this snapshot only. The next operation reads a fresh tree.
  const byId = new Map(), parentById = new Map();
  function visit(node, owner) {
    byId.set(String(node.id), node);
    if (owner) parentById.set(String(node.id), owner);
    for (const child of node.children || []) visit(child, node);
  }
  visit(current);
  const adjust = (key, when=()=>true) => {
    if (!nativeMetadata || (key === "tabPinned" && !syncPins)) return;
    for (const [id,item] of Object.entries(target.nodes)) {
      const node = byId.get(String(inverse[id]));
      if (node && node[key] !== item[key] && when(item,node))
        return {type:"nativeSettings",id:node.id,key,value:item[key]};
    }
  };
  // Unpin before moving a tab into a group. Pin new tabs only after their
  // destination group or window has been resolved.
  const unpin = adjust("tabPinned",(wanted,actual)=>actual.tabPinned && !wanted.tabPinned);
  if (unpin) return unpin;
  const queue = (folder) => {
    for (const item of folder.children || []) {
      const localId = inverse[item.id],
        desiredParent = inverse[target.nodes[item.id].parent];
      if (!desiredParent) fail("SyncInvalidIds");
      const node = localId && byId.get(String(localId));
      if (current.id === "0" && desiredParent === "0" &&
          (!node || node.kind !== "folder" || parentById.get(localId)?.id !== "0" || node.title !== item.title))
        fail("SyncRootLayoutChanged");
      if (!node)
        return {
          type: "create",
          canonical: item.id,
          parentId: desiredParent,
          index: byId.get(String(desiredParent)).children.length,
          item: {
            kind: item.kind,
            title: item.title,
            ...(item.kind === "bookmark" ? { url: item.url } : {}),
          },
        };
      if (node.kind !== item.kind) fail("SyncInvalidIds");
      const oldParent = parentById.get(localId);
      if (oldParent.id !== desiredParent)
        return { type: "move", id: localId, parentId: desiredParent, index: 0 };
      const details = {};
      if (node.title !== item.title) details.title = item.title;
      if (node.kind === "bookmark" && node.url !== item.url)
        details.url = item.url;
      if (Object.keys(details).length)
        return { type: "update", id: localId, details };
      if (item.kind === "folder") {
        const op = queue(item);
        if (op) return op;
      }
    }
  };
  const update = queue(journal.target);
  if (update) return update;
  // Retained descendants have already moved out. Delete leaves, never removeTree.
  function extras(folder) {
    for (const item of folder.children || []) {
      if (item.kind === "folder") {
        const op = extras(item);
        if (op) return op;
      }
      if (!target.nodes[journal.mapping[item.id]]) {
        if (current.id === "0" && folder.id === "0") fail("SyncRootLayoutChanged");
        return { type: "remove", id: item.id };
      }
    }
  }
  const removal = extras(current);
  if (removal) return removal;
  const pin = adjust("tabPinned");
  if (pin) return pin;
  for (const [folder, ids] of Object.entries(target.order)) {
    const actual = byId.get(String(inverse[folder]));
    if (current.id === "0" && folder === ROOT) continue;
    for (let position = 0; position < ids.length; position++) {
      const localId = inverse[ids[position]];
      if (actual.children[position]?.id !== localId)
        return {
          type: "move",
          id: localId,
          parentId: actual.id,
          index: position,
        };
    }
  }
  if (settingsStorage) {
    const actual = index(current).nodes;
    for (const [id, desired] of [[ROOT, journal.target], ...Object.entries(target.nodes)]) {
      const localId = inverse[id];
      if (localId === "0") continue;
      const node = id === ROOT ? current : actual[localId];
      if (!sameSettings(node, desired))
        return {
          type: "settings", id: localId, kind: desired.kind,
          ...pick(desired,mapFields),
        };
    }
  }
  return adjust("tabActive",wanted=>wanted.tabActive === true) || adjust("groupColor") || adjust("groupCollapsed");
}
async function apply({
  bookmarks,
  settingsStorage,
  journal,
  save,
  signal,
  validate = async () => {},
}) {
  const check = () => {
    if (signal?.aborted) fail("SyncCancelled");
  };
  const nativeMetadata = Boolean(bookmarks.writeMetadata);
  const equivalent = nativeMetadata ? (a,b)=>same(withoutSelection(a),withoutSelection(b)) : same;
  bookmarks.beginPlan?.(journal,save);
  let attempted=false;
  while (true) {
    check();
    const current = await read(bookmarks, journal.root, settingsStorage);
    if (journal.pending) {
      const op = journal.pending;
      if (op.type === "nativeSettings" && nativeResult(journal.expectedLocal,current,op)) {
        journal.expectedLocal = current;
        journal.pending = null;
        await save(journal);
        continue;
      }
      if (op.type === "settings") {
        const node = find(current, op.id);
        if (sameSettings(node, op)) {
          journal.expectedLocal = simulate(journal.expectedLocal, op);
          journal.pending = null;
          await save(journal);
          continue;
        }
        if (!same(current, journal.expectedLocal) &&
            sameSettings(node, find(journal.expectedLocal, op.id))) {
          journal.pending = null;
          await save(journal);
          fail("SyncLocalTreeChanged");
        }
      }
      if (op.type === "create" && !op.result) {
        const beforeIds = new Set(
          (find(journal.expectedLocal, op.parentId)?.children || []).map(
            (node) => node.id
          )
        );
        const candidates = (find(current, op.parentId)?.children || []).filter(
          (node) =>
            !beforeIds.has(node.id) &&
            node.kind === op.item.kind &&
            node.title === op.item.title &&
            node.url === op.item.url
        );
        if (candidates.length === 1) op.result = candidates[0].id;
        else if (candidates.length > 1) fail("SyncRecoveryConflict");
      }
      if (!["settings","nativeSettings"].includes(op.type) && (op.type !== "create" || op.result)) {
        const after = simulate(journal.expectedLocal, op, op.result);
        if (equivalent(current, after)) {
          if (op.type === "create")
            journal.mapping[String(op.result)] = op.canonical;
          if (op.type === "remove") delete journal.mapping[op.id];
          journal.expectedLocal = current;
          journal.pending = null;
          await save(journal);
          continue;
        }
      }
      if (!equivalent(current,journal.expectedLocal)) fail("SyncRecoveryConflict");
      if (attempted) fail("SyncLocalWriteFailed");
      // The API call never committed; retry the already-persisted operation.
    } else {
      if (!equivalent(current,journal.expectedLocal)) fail("SyncLocalTreeChanged");
      if (nativeMetadata) journal.expectedLocal=current;
      attempted=false;
      const op = nextOperation(journal,current,settingsStorage,nativeMetadata,bookmarks.syncPins);
      if (!op) return journal.mapping;
      journal.pending = op;
      await save(journal);
    }
    check();
    await validate();
    check();
    // Persisting the plan and verifying the account are asynchronous. Never
    // apply an operation to a snapshot that changed while those calls ran.
    if (journal.pending.type !== "settings") {
      const fresh = await read(bookmarks, journal.root, settingsStorage);
      check();
      if (!equivalent(fresh,journal.expectedLocal)) {
        journal.pending = null;
        await save(journal);
        fail("SyncRecoveryConflict");
      }
    }
    attempted=true;
    try {
      const op = journal.pending;
      if (op.type === "settings") {
        await mapSettings.withLocalLock(op, async () => {
          check();
          await validate();
          check();
          const before = await read(bookmarks, journal.root, settingsStorage);
          check();
          if (!same(before, journal.expectedLocal)) {
            journal.pending = null;
            await save(journal);
            fail("SyncLocalTreeChanged");
          }
          await mapSettings.saveLocal(settingsStorage, op);
          const after = await read(bookmarks, journal.root, settingsStorage);
          if (!sameSettings(find(after, op.id), op)) fail("SyncRecoveryConflict");
          journal.expectedLocal = simulate(before, op);
          journal.pending = null;
          await save(journal);
        });
      } else if (op.type === "nativeSettings") {
        await bookmarks.writeMetadata(op);
      } else if (op.type === "create") {
        const created = await bookmarks.create({
          parentId: op.parentId,
          index: op.index,
          title: op.item.title,
          ...(op.item.kind === "bookmark" ? { url: op.item.url } : {}),
        });
        op.result = String(created.id);
        await save(journal);
      } else if (op.type === "update")
        await bookmarks.update(op.id, op.details);
      else if (op.type === "move")
        await bookmarks.move(op.id, { parentId: op.parentId, index: op.index });
      else await bookmarks.remove(op.id);
    } catch (error) {
      const pending = journal.pending;
      const url = pending?.type === "create" ? pending.item.url :
        pending?.type === "update" ? pending.details.url : undefined;
      // A definitive URL rejection is not a transient browser failure.
      // Keep the checkpoint until the remote document has been corrected.
      if (url && (error.code === "SyncInvalidUrl" || /^Invalid URL\.?$/i.test(error.message)) &&
          equivalent(await read(bookmarks, journal.root, settingsStorage),journal.expectedLocal)) {
        journal.pending = null;
        journal.paused = true;
        journal.rejectedUrl = true;
        await save(journal);
        fail("SyncInvalidUrl");
      }
      if (typeof error.code === "string" && error.code.startsWith("Sync"))
        throw error;
      fail("SyncLocalWriteFailed");
    }
    // The next iteration verifies the exact resulting tree before checkpointing.
  }
}
module.exports = { read, find, simulate, nextOperation, apply };
