// Experimental, bounded, local-only Blood WASM adapters. Each search index
// owns an instance; its memory is collected with the corresponding snapshot.
export type BatchExports = {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?(): void;
  blood_alloc(bytes: number, alignment: number): number;
  blood_free(pointer: number, bytes: number): void;
  bm_root(): number;
  bm_search(...args: number[]): number;
  bm_windows(...args: number[]): number;
  bm_window_pair(...args: number[]): number;
};

export function batchInstance(module: WebAssembly.Module) {
  if (WebAssembly.Module.imports(module).length) throw Error("Unexpected Blood imports");
  const e = new WebAssembly.Instance(module, {}).exports as unknown as BatchExports;
  e.__wasm_call_ctors?.();
  if (e.bm_root() !== 1 || !e.memory || typeof e.bm_search !== "function") throw Error("Invalid Blood ABI");
  return e;
}
export function allocate(e: BatchExports, bytes: number) {
  const pointer = e.blood_alloc(Math.max(bytes, 16), 16) >>> 0;
  if (!pointer || pointer + bytes > e.memory.buffer.byteLength) throw Error("Blood allocation failed");
  return pointer;
}

const queryLimit = 4096;
export function createBloodSearch(module: WebAssembly.Module, rows: readonly string[]) {
  if (rows.length > 100000) throw Error("Blood index too large");
  const length = rows.reduce((n, row) => n + row.length, 0);
  if (length > 16 * 1024 * 1024) throw Error("Blood text index too large");
  const e = batchInstance(module);
  const n = rows.length;
  const data = allocate(e, length * 2);
  const offsets = allocate(e, (n + 1) * 4);
  const all = allocate(e, n * 4);
  const a = allocate(e, n * 4), b = allocate(e, n * 4);
  const query = allocate(e, queryLimit * 2);
  const terms = allocate(e, (queryLimit + 1) * 4);
  const text = new Uint16Array(e.memory.buffer, data, length);
  const starts = new Uint32Array(e.memory.buffer, offsets, n + 1);
  const candidates = new Uint32Array(e.memory.buffer, all, n);
  let at = 0;
  for (let i = 0; i < n; i++) {
    starts[i] = at;
    const row = rows[i];
    for (let j = 0; j < row.length; j++) text[at++] = row.charCodeAt(j);
    candidates[i] = i;
  }
  starts[n] = at;
  let prefix = "", previous = all, count = n;
  return {
    filter(value: string) {
      if (!value || value.length > queryLimit) throw Error("Unsupported Blood query length");
      const words = value.split(/\s+/);
      const queryView = new Uint16Array(e.memory.buffer, query, queryLimit);
      const termView = new Uint32Array(e.memory.buffer, terms, words.length + 1);
      let pos = 0;
      for (let i = 0; i < words.length; i++) {
        termView[i] = pos;
        for (let j = 0; j < words[i].length; j++) queryView[pos++] = words[i].charCodeAt(j);
      }
      termView[words.length] = pos;
      const input = value.startsWith(prefix) ? previous : all;
      const inputCount = input === all ? n : count;
      const output = input === a ? b : a;
      const matches = e.bm_search(data, length, offsets, n + 1, query, pos, terms, words.length + 1,
        input, inputCount, output, n) >>> 0;
      if (matches > inputCount) throw Error("Invalid Blood search result");
      const indices = new Uint32Array(e.memory.buffer, output, matches);
      // Copy out only returned IDs; no mutable WASM memory escapes this instance.
      const result = Array.from(indices);
      if (result.some((id, i) => id >= n || (i > 0 && id <= result[i - 1]))) throw Error("Invalid Blood search order");
      prefix = value;
      previous = output;
      count = matches;
      return result;
    },
  };
}

let compiled: WebAssembly.Module | undefined;
let loading = false;
export function searchBloodEnabled() {
  return typeof window !== "undefined" && window.location.protocol === "chrome-extension:" &&
    new URLSearchParams(window.location.search).get("bloodSearch") === "on";
}
export function prepareBloodSearch() {
  if (!searchBloodEnabled() || compiled || loading) return;
  loading = true;
  void (async () => {
    try {
      const response = await fetch(new URL("blood-map.wasm", window.location.href).href);
      if (!response.ok) throw Error("Blood search asset unavailable");
      const module = await WebAssembly.compile(await response.arrayBuffer());
      batchInstance(module);
      compiled = module;
      document.documentElement.dataset.bloodSearch = "ready";
    } catch {
      document.documentElement.dataset.bloodSearch = "fallback";
    }
  })();
}
export function getBloodSearchModule() { return searchBloodEnabled() ? compiled : undefined; }
