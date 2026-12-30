/* SPDX-License-Identifier: MPL-2.0 */
const usesFolder = profile => !["tabs", "settings"].includes(profile.localRoot);

// Keep folder names as separate segments. A slash or an empty title is valid.
// The browser's invisible root has an empty path, distinct from a missing path.
function indexFolders(tree) {
  const paths = new Map(), matches = new Map();
  function visit(node, path) {
    if (node.url != null) return;
    const key = JSON.stringify(path);
    paths.set(node.id, path);
    matches.set(key, matches.has(key) ? null : node.id);
    for (const child of node.children || []) visit(child, [...path, child.title]);
  }
  for (const root of tree) visit(root, []);
  return { paths, matches };
}

function addFolderPaths(list, profiles, tree) {
  const { paths, matches } = indexFolders(tree);
  list.forEach((data, index) => {
    if (!usesFolder(data)) return;
    const path = paths.get(data.localRoot);
    if (!path) return;
    profiles[index].folderPath = path;
    if (!matches.get(JSON.stringify(path))) profiles[index].ambiguousFolder = true;
  });
}

// Only called after authentication. Never use a local ID supplied by a file.
async function resolveFolders(list, tree, choose) {
  const { paths, matches } = indexFolders(tree);
  const roots = [];
  for (const [index, profile] of list.entries()) {
    if (!usesFolder(profile)) continue;
    const path = profile.folderPath;
    if (path !== undefined && (!Array.isArray(path) || !path.every(part => typeof part === "string")))
      throw Error("InvalidBackup");
    const match = profile.ambiguousFolder ? null : matches.get(JSON.stringify(path));
    const id = match || await choose({ index, profile, path, duplicate: match === null, tree });
    if (!id) return null;
    if (!paths.has(id)) throw Error("InvalidBackup");
    roots[index] = id;
  }
  return roots;
}
module.exports = { usesFolder, addFolderPaths, resolveFolders };
