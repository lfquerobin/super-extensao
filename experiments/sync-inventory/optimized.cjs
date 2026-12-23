// Identical canonical keys. Keep one multiset instead of two maps and a union.
// Read only; duplicate folder paths and bookmarks remain multiplicity-aware.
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
function compareTreesOptimized(local, remote) {
  const counts = new Map();
  let localTotal = 0, remoteTotal = 0, common = 0;
  visitInventory(local, key => {
    counts.set(key, (counts.get(key) || 0) + 1);
    localTotal++;
  });
  visitInventory(remote, key => {
    const count = counts.get(key) || 0;
    if (count > 0) {
      counts.set(key, count - 1);
      common++;
    }
    remoteTotal++;
  });
  return {
    common, localOnly: localTotal - common, remoteOnly: remoteTotal - common,
    localTotal, remoteTotal,
  };
}
module.exports = { compareTreesOptimized, visitInventory };
