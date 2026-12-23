// Read-only comparison of two bookmark snapshots using the packaged,
// freestanding Blood module. JS interns complete canonical strings: there
// are no hash collisions, changes to merge policy or connection to storage.
function inventory(module, local, remote, visit) {
  if (WebAssembly.Module.imports(module).length) throw Error("Unexpected Blood imports");
  const e = new WebAssembly.Instance(module, {}).exports;
  e.__wasm_call_ctors?.();
  if (e.bm_root() !== 1 || typeof e.bm_inventory !== "function") throw Error("Invalid Blood inventory ABI");
  const ids = new Map();
  const list = root => {
    const values = [];
    visit(root, key => {
      if (values.length >= 100000) throw Error("Blood tree too large");
      if (!ids.has(key)) ids.set(key, ids.size);
      values.push(ids.get(key));
    });
    return values;
  };
  const left = list(local), right = list(remote);
  const words = left.length + right.length + ids.size;
  if (words === 0) return {common:0, localOnly:0, remoteOnly:0, localTotal:0, remoteTotal:0};
  const bytes = words * 4;
  const p = e.blood_alloc(bytes, 16) >>> 0;
  if (!p || p + bytes > e.memory.buffer.byteLength) throw Error("Blood inventory allocation failed");
  const data = new Uint32Array(e.memory.buffer, p, words);
  data.set(left);
  data.set(right, left.length);
  data.fill(0, left.length + right.length);
  const common = e.bm_inventory(p, left.length, p + left.length * 4, right.length,
    p + (left.length + right.length) * 4, ids.size) >>> 0;
  if (common > Math.min(left.length, right.length)) throw Error("Invalid Blood inventory result");
  return {
    common, localOnly: left.length - common, remoteOnly: right.length - common,
    localTotal: left.length, remoteTotal: right.length,
  };
}
module.exports = {inventory};
