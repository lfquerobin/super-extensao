const { fail, LIMITS } = require("./tree.cjs");
const { ROOT } = require("./model.cjs");
const privateKey = (id) => "superBookmarkMap/private/" + id;
const orderKey = (id) => "superBookmarkMap/order/" + id;
const treeLock = "superBookmarkMap/tree";
const trailer = /\r?\n<!-- SuperExtensao bookmark-map (v\d+) ([^\r\n]*) -->\s*$/;
const isAutomaticOrder = (value) => value === "folder" || value === "recursive";

function visit(node, callback) {
  callback(node);
  for (const child of node.children || []) visit(child, callback);
}

async function readLocal(tree, storage) {
  const keys = [];
  visit(tree, (node) => {
    if (node.id === "0") return;
    keys.push(privateKey(node.id));
    if (node.kind === "folder") keys.push(orderKey(node.id));
  });
  let saved;
  try {
    saved = await storage.get(keys);
  } catch {
    fail("SyncStorageFailed");
  }
  visit(tree, (node) => {
    if (node.id === "0") return;
    if (saved[privateKey(node.id)] === true) node.openPrivately = true;
    if (node.kind === "folder" && isAutomaticOrder(saved[orderKey(node.id)]))
      node.orderMode = saved[orderKey(node.id)];
  });
}

function saveLocal(storage, op) {
  const values = { [privateKey(op.id)]: op.openPrivately === true };
  if (op.kind === "folder") values[orderKey(op.id)] = op.orderMode || "manual";
  return storage.set(values);
}

function withLocalLock(op, callback) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return callback();
  const lockPrivate = () => locks.request(privateKey(op.id), callback);
  return op.kind === "folder" ? locks.request(treeLock, lockPrivate) : lockPrivate();
}

function parse(content, parseTree) {
  if (new TextEncoder().encode(content).length > LIMITS.bytes) fail("SyncFileTooLarge");
  const match = trailer.exec(content);
  if (!match) return parseTree(content);
  if (match[1] !== "v1") fail("SyncInvalidFile");
  const tree = parseTree(content.slice(0, match.index));
  let entries;
  try {
    entries = JSON.parse(match[2]);
  } catch {
    fail("SyncInvalidFile");
  }
  if (!Array.isArray(entries) || entries.length > LIMITS.nodes + 1)
    fail("SyncInvalidFile");
  const nodes = new Map([[ROOT, tree]]);
  visit(tree, (node) => {
    if (node !== tree && node.id !== undefined) nodes.set(String(node.id), node);
  });
  const seen = new Set();
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 3) fail("SyncInvalidFile");
    const [id, privateMode, orderMode] = entry;
    const node = nodes.get(id);
    if (!node || seen.has(id) || typeof privateMode !== "boolean" ||
        (orderMode !== null && (node.kind !== "folder" || !isAutomaticOrder(orderMode))))
      fail("SyncInvalidFile");
    seen.add(id);
    if (privateMode) node.openPrivately = true;
    if (orderMode) node.orderMode = orderMode;
  }
  return tree;
}

function append(content, tree) {
  const entries = [];
  visit(tree, (node) => {
    if (node.openPrivately || node.orderMode)
      entries.push([node === tree ? ROOT : node.id, node.openPrivately === true, node.orderMode || null]);
  });
  // A trailer leaves the bookmark formats and the Drive encryption envelope intact.
  return entries.length
    ? content.trimEnd() + "\n<!-- SuperExtensao bookmark-map v1 " + JSON.stringify(entries) + " -->\n"
    : content;
}

module.exports = { readLocal, saveLocal, withLocalLock, parse, append };
