// Exact compareTrees implementation from main 6dd713f.
function compareTrees(local, remote) {
  function entries(root) {
    const result = new Map();
    function visit(folder, path) {
      // Paths are arrays, so titles containing '/' cannot collide with nesting.
      for (const item of folder.children) {
        const next = [...path, item.title];
        const key = JSON.stringify([
          item.kind,
          next,
          item.kind === "bookmark" ? item.url : null,
        ]);
        result.set(key, (result.get(key) || 0) + 1);
        if (item.kind === "folder") visit(item, next);
      }
    }
    visit(root, []);
    return result;
  }
  const left = entries(local),
    right = entries(remote);
  let common = 0,
    localOnly = 0,
    remoteOnly = 0;
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const l = left.get(key) || 0,
      r = right.get(key) || 0;
    common += Math.min(l, r);
    localOnly += Math.max(0, l - r);
    remoteOnly += Math.max(0, r - l);
  }
  // This is an inventory, not an executable merge/deletion plan. Identity,
  // ordering and concurrent edits need the future three-way reconciliation.
  return {
    common,
    localOnly,
    remoteOnly,
    localTotal: common + localOnly,
    remoteTotal: common + remoteOnly,
  };
}
module.exports = {compareTrees};
