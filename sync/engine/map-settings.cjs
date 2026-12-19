const { fail, LIMITS } = require("./tree.cjs");
const { ROOT } = require("./model.cjs");
const { additional, pick } = require("./node-metadata.cjs");
const privateKey = (id) => "superBookmarkMap/private/" + id;
const orderKey = (id) => "superBookmarkMap/order/" + id;
const treeLock = "superBookmarkMap/tree";
const stylesKey = "superBookmarkMap/folderStyles";
const countsKey = "superBookmarkMap/openCounts";
const trailer = /\r?\n<!-- SuperExtensao bookmark-map (v\d+) ([^\r\n]*) -->\s*$/;
const isAutomaticOrder = (value) => value === "folder" || value === "recursive";

function visit(node, callback) {
  callback(node);
  for (const child of node.children || []) visit(child, callback);
}

async function readLocal(tree, storage) {
  const keys = [stylesKey,countsKey];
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
    const style = saved[stylesKey]?.[node.id];
    if (additional.folderIcon(node,style?.icon) && style.icon !== "folder") node.folderIcon = style.icon;
    if (additional.folderColor(node,style?.color) && style.color !== "Default") node.folderColor = style.color;
    const count = saved[countsKey]?.[node.id];
    if (additional.openCount(node,count)) node.openCount = count;
  });
}

async function saveLocal(storage, op) {
  const saved = await storage.get([stylesKey,countsKey]);
  const values = { [privateKey(op.id)]: op.openPrivately === true };
  if (op.kind === "folder") {
    values[orderKey(op.id)] = op.orderMode || "manual";
    const styles = {...saved[stylesKey]};
    if (op.folderIcon || op.folderColor) styles[op.id] = {icon:op.folderIcon || "folder",color:op.folderColor || "Default"};
    else delete styles[op.id];
    if (saved[stylesKey] || Object.keys(styles).length) values[stylesKey] = styles;
  }
  const counts = {...saved[countsKey]};
  if (op.openCount) counts[op.id] = op.openCount;
  else delete counts[op.id];
  if (saved[countsKey] || Object.keys(counts).length) values[countsKey] = counts;
  return storage.set(values);
}

function withLocalLock(op, callback) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return callback();
  const lockPrivate = () => locks.request(privateKey(op.id), () => locks.request(countsKey,callback));
  return op.kind === "folder" ? locks.request(treeLock, () => locks.request(stylesKey,lockPrivate)) : lockPrivate();
}

function parse(content, parseTree) {
  if (new TextEncoder().encode(content).length > LIMITS.bytes) fail("SyncFileTooLarge");
  const match = trailer.exec(content);
  if (!match) return parseTree(content);
  const extended = match[1] === "v2";
  if (match[1] !== "v1" && !extended) fail("SyncInvalidFile");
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
    if (!Array.isArray(entry) || entry.length !== (extended ? 4 : 3)) fail("SyncInvalidFile");
    const [id, privateMode, orderMode, details = {}] = entry;
    const node = nodes.get(id);
    if (!node || seen.has(id) || typeof privateMode !== "boolean" ||
        (orderMode !== null && (node.kind !== "folder" || !isAutomaticOrder(orderMode))))
      fail("SyncInvalidFile");
    seen.add(id);
    if (privateMode) node.openPrivately = true;
    if (orderMode) node.orderMode = orderMode;
    if (!details || typeof details !== "object" || Array.isArray(details)) fail("SyncInvalidFile");
    for (const [key,value] of Object.entries(details)) {
      if (!Object.hasOwn(additional,key) || !additional[key](node,value)) fail("SyncInvalidFile");
      node[key] = value;
    }
  }
  return tree;
}

function append(content, tree) {
  const entries = [];
  let extended = false;
  visit(tree, (node) => {
    const details = pick(node,Object.keys(additional));
    const hasDetails = Object.keys(details).length > 0;
    if (node.openPrivately || node.orderMode || hasDetails) {
      extended ||= hasDetails;
      entries.push([node === tree ? ROOT : node.id, node.openPrivately === true, node.orderMode || null,details]);
    }
  });
  // A trailer leaves the bookmark formats and the Drive encryption envelope intact.
  return entries.length
    ? content.trimEnd() + "\n<!-- SuperExtensao bookmark-map " + (extended ? "v2 " : "v1 ") +
      JSON.stringify(extended ? entries : entries.map(entry=>entry.slice(0,3))) + " -->\n"
    : content;
}

function matches(changes) {
  return Object.keys(changes).some(key=>key===stylesKey || key===countsKey ||
    key.startsWith(privateKey("")) || key.startsWith(orderKey("")));
}

module.exports = { readLocal, saveLocal, withLocalLock, parse, append, matches };
