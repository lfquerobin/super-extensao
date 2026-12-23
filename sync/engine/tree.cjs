// Super Extensão: provider-independent bookmark snapshots and comparisons.
const { XMLParser, XMLValidator, XMLBuilder } = require("fast-xml-parser");
const LIMITS = { bytes: 20 * 1024 * 1024, nodes: 100000, depth: 100 };
function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function normalizeUrl(value) {
  try {
    value = value.replace(/^edge:\/\//i, "chrome://");
    const parsed = new URL(value);
    if (["http:", "https:", "ftp:"].includes(parsed.protocol))
      return parsed.href;
    if (
      ["chrome:", "edge:", "chrome-extension:"].includes(parsed.protocol) &&
      parsed.hostname &&
      !parsed.pathname
    ) {
      parsed.pathname = "/";
      return parsed.href;
    }
    return value;
  } catch {
    fail("SyncInvalidUrl");
  }
}
function parseXbel(text) {
  if (
    typeof text !== "string" ||
    new TextEncoder().encode(text).length > LIMITS.bytes
  )
    fail("SyncFileTooLarge");
  // External/custom entities and DTDs are unnecessary for the supported format.
  // The legacy writer emits this standard external declaration. Strip it as
  // inert syntax; never resolve a DTD or accept an internal entity declaration.
  const highest = text.match(/<!---?\s*highestId\s*:\s*(\d+)\s*:/)?.[1];
  text = text.replace(
    /<!DOCTYPE\s+xbel\s+PUBLIC\s+"\+\/\/IDN python\.org\/\/DTD XML Bookmark Exchange Language 1\.0\/\/EN\/\/XML"\s+"http:\/\/pyxml\.sourceforge\.net\/topics\/dtds\/xbel\.dtd"\s*>/i,
    ""
  );
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail("SyncUnsupportedXml");
  if (XMLValidator.validate(text) !== true) fail("SyncInvalidFile");
  let xml;
  try {
    xml = new XMLParser({
      preserveOrder: true,
      ignorePiTags: true,
      ignoreAttributes: false,
      parseTagValue: false,
      trimValues: false,
      processEntities: true,
      maxNestedTags: LIMITS.depth + 2,
    }).parse(text);
  } catch (error) {
    fail(
      /nested|depth/i.test(error.message)
        ? "SyncTreeTooLarge"
        : "SyncInvalidFile"
    );
  }
  const roots = xml.filter(
    (entry) => !Object.keys(entry).every((key) => key.startsWith("?"))
  );
  if (roots.length !== 1 || !Array.isArray(roots[0].xbel))
    fail("SyncInvalidFile");
  let count = 0;
  const ids = new Set();
  const textOf = (nodes) =>
    (nodes || [])
      .map(
        (node) =>
          node["#text"] ?? (node["#cdata"] ? textOf(node["#cdata"]) : "")
      )
      .join("");
  const unsupported = node =>
    (typeof node["#text"] === "string" && node["#text"].trim()) ||
    Object.keys(node).some(key => !["title", "desc", "info", "#text", ":@"].includes(key));
  function children(nodes, depth) {
    if (depth > LIMITS.depth) fail("SyncTreeTooLarge");
    const result = [];
    for (const node of nodes) {
      const kind =
        "folder" in node ? "folder" : "bookmark" in node ? "bookmark" : null;
      if (!kind) {
        if (unsupported(node)) fail("SyncUnsupportedXml");
        continue;
      }
      if (++count > LIMITS.nodes) fail("SyncTreeTooLarge");
      const attrs = node[":@"] || {},
        id = attrs["@_id"];
      if (id !== undefined) {
        if (ids.has(String(id))) fail("SyncDuplicateIds");
        ids.add(String(id));
      }
      const content = node[kind];
      if (kind === "bookmark" && content.some(unsupported)) fail("SyncUnsupportedXml");
      const titles = content.filter((item) => "title" in item);
      if (titles.length > 1) fail("SyncInvalidFile");
      if (titles[0]?.title.some(entry => !("#text" in entry || "#cdata" in entry)))
        fail("SyncUnsupportedXml");
      const item = {
        kind,
        title: titles.length ? textOf(titles[0].title) : "",
        attributes: attrs,
        meta: content.filter((entry) => "desc" in entry || "info" in entry),
      };
      if (id !== undefined) item.id = String(id);
      if (kind === "folder") item.children = children(content, depth + 1);
      else {
        if (typeof attrs["@_href"] !== "string") fail("SyncInvalidFile");
        item.url = normalizeUrl(attrs["@_href"]);
      }
      result.push(item);
    }
    return result;
  }
  return {
    kind: "folder",
    title: "",
    children: children(roots[0].xbel, 0),
    attributes: roots[0][":@"] || {},
    meta: roots[0].xbel.filter(
      (node) => "title" in node || "desc" in node || "info" in node
    ),
    highestId: Number(highest || 0),
  };
}
function fromBrowserTree(root) {
  const {tabFields,pick} = require("./node-metadata.cjs");
  let count = 0;
  function convert(node, depth) {
    if (node?.unmodifiable) fail("SyncManagedBookmarks");
    if (depth > LIMITS.depth || ++count > LIMITS.nodes)
      fail("SyncTreeTooLarge");
    if (!node || typeof node.id !== "string" || typeof node.title !== "string")
      fail("SyncInvalidLocalTree");
    return typeof node.url === "string"
      ? {
          kind: "bookmark",
          id: node.id,
          title: node.title,
          url: normalizeUrl(node.url),
          ...pick(node,tabFields),
        }
      : {
          kind: "folder",
          id: node.id,
          title: root.id === "0" && depth === 1
            ? ({ "bookmarks-bar": "Bookmarks Bar", other: "Other Bookmarks", mobile: "Mobile Bookmarks" }[node.folderType]
              || { "1": "Bookmarks Bar", "2": "Other Bookmarks", "3": "Mobile Bookmarks" }[node.id]
              || node.title)
            : node.title,
          children: (node.children || []).map((child) =>
            convert(child, depth + 1)
          ),
          ...pick(node,tabFields),
        };
  }
  const tree = convert(root, 0);
  if (tree.kind !== "folder") fail("SyncInvalidLocalTree");
  return tree;
}
// The same canonical key is used by both the original diagnostic inventory
// and the optional Blood implementation. No key is hashed or normalized anew.
function visitInventory(root, consume) {
  function visit(folder, path) {
    for (const item of folder.children) {
      const next = [...path, item.title];
      const key = JSON.stringify([
        item.kind, next, item.kind === "bookmark" ? item.url : null,
      ]);
      consume(key);
      if (item.kind === "folder") visit(item, next);
    }
  }
  visit(root, []);
}
function compareTrees(local, remote, bloodModule) {
  const result = (common, localTotal, remoteTotal) => ({
    common, localOnly: localTotal - common, remoteOnly: remoteTotal - common,
    localTotal, remoteTotal,
  });
  if (bloodModule) {
    try {
      // Read-only experimental inventory. Never use it to authorize a merge
      // or deletion. Any failure falls back to the original exact comparison.
      return require("./blood-inventory.cjs").inventory(bloodModule, local, remote, visitInventory);
    } catch {
      // The regular inventory below remains available.
    }
  }
  function entries(root) {
    const values = new Map();
    visitInventory(root, key => values.set(key, (values.get(key) || 0) + 1));
    return values;
  }
  const left = entries(local), right = entries(remote);
  let common = 0, localOnly = 0, remoteOnly = 0;
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const l = left.get(key) || 0, r = right.get(key) || 0;
    common += Math.min(l, r);
    localOnly += Math.max(0, l - r);
    remoteOnly += Math.max(0, r - l);
  }
  return result(common, common + localOnly, common + remoteOnly);
}

module.exports = { LIMITS, fail, parseXbel, fromBrowserTree, compareTrees, visitInventory };

function serializeXbel(tree, highestId) {
  function nodes(folder) {
    return folder.children.map((item) => {
      const attributes = { ...item.attributes, "@_id": String(item.id) };
      if (item.kind === "bookmark") attributes["@_href"] = item.url;
      return {
        [item.kind]: [
          { title: [{ "#text": item.title }] },
          ...(item.meta || []),
          ...(item.kind === "folder" ? nodes(item) : []),
        ],
        ":@": attributes,
      };
    });
  }
  const body = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    format: true,
  }).build([
    {
      xbel: [...(tree.meta || []), ...nodes(tree)],
      ":@": { "@_version": "1.0", ...tree.attributes },
    },
  ]);
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<!--- highestId :' +
    highestId +
    ": for Super Extensão -->\n" +
    body
  );
}
module.exports.serializeXbel = serializeXbel;

module.exports.normalizeUrl = normalizeUrl;
