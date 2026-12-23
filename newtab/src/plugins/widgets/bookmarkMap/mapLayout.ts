import type { Bookmark } from "./browserBookmarks";

export type Point = {
  node: Bookmark;
  linkCount?: number;
  trunkX?: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

type Wire = { parent: Point; children: Point[] };
export const mapZoom = 1.08;
export const longColumnSize = 48;
const rowPitch = 38;

// Experimental Blood module. Instantiated only from the packaged extension,
// with no imports. Never block rendering, fetch remote code or persist state.
type BloodGeometry = {
  __wasm_call_ctors?(): void;
  memory: WebAssembly.Memory;
  blood_alloc(bytes: number, alignment: number): number;
  blood_free(pointer: number, bytes: number): void;
  bm_window_pair(first: number, pitch: number, count: number, low: number, high: number): number;
  bm_windows(...args: number[]): number;
  bm_root(): number;
  bm_camera_offset(position: number, extent: number, origin: number): number;
  bm_corridor(fx: number, fy: number, px: number, py: number, near: number, far: number, top: number, bottom: number, margin: number): number;
  bm_column_bound(first: number, pitch: number, count: number, y: number, after: number): number;
};
let bloodGeometry: BloodGeometry | undefined;
let bloodRequested = false;
let bloodFullGeometry = false;
let bloodBatchGeometry = false;
let batchScratch = 0, batchBytes = 0;
const batchWires = new WeakMap<readonly Wire[], number[]>();
function checkedPair(first: number, end: number, count: number): [number, number] {
  if (!Number.isInteger(first) || !Number.isInteger(end) || first < 0 || end < first || end > count)
    throw Error("Invalid Blood window");
  return [first, end];
}
function batchable(children: Point[]) {
  return children.length > longColumnSize && children.length <= 1000000 &&
    regularColumns.has(children) && Number.isFinite(children[0].y);
}
const regularColumns = new WeakSet<Point[]>();
function bloodStatus(status: string) {
  if (typeof document !== "undefined") document.documentElement.dataset.bloodMap = status;
}
function disableBlood(error: unknown) {
  bloodGeometry = undefined;
  batchScratch = batchBytes = 0;
  bloodFullGeometry = false;
  bloodBatchGeometry = false;
  bloodStatus("fallback");
  console.warn("[Blood map] TypeScript fallback", error);
}

// Exposed to the differential test; normal activation happens once below.
export function installBloodMapGeometry(module: WebAssembly.Module, mode: "columns" | "all" | "batch" = "all") {
  if (WebAssembly.Module.imports(module).length) throw new Error("Unexpected WASM imports");
  const exports = new WebAssembly.Instance(module, {}).exports as unknown as BloodGeometry;
  for (const name of ["bm_root", "bm_camera_offset", "bm_corridor", "bm_column_bound"] as const)
    if (typeof exports[name] !== "function") throw new Error("Missing WASM export: " + name);
  exports.__wasm_call_ctors?.();
  if (exports.bm_root() !== 1) throw new Error("WASM geometry self-test failed");
  if (mode === "batch" && (typeof exports.bm_window_pair !== "function" || typeof exports.bm_windows !== "function"))
    throw Error("Missing Blood batch exports");
  bloodGeometry = exports;
  batchScratch = batchBytes = 0;
  bloodBatchGeometry = mode === "batch";
  bloodFullGeometry = mode === "all";
  bloodStatus(bloodBatchGeometry ? "blood-batch" : bloodFullGeometry ? "blood-all" : "blood-columns");
}
export function resetBloodMapGeometry() {
  bloodGeometry = undefined;
  batchScratch = batchBytes = 0;
  bloodFullGeometry = false;
  bloodBatchGeometry = false;
  bloodStatus("typescript");
}
function requestBloodGeometry() {
  if (bloodRequested || typeof window === "undefined" || window.location.protocol !== "chrome-extension:") return;
  bloodRequested = true;
  const requestedMode = new URLSearchParams(window.location.search).get("blood");
  if (requestedMode === "off") {
    bloodStatus("typescript");
    return;
  }
  bloodStatus("loading");
  void (async () => {
    try {
      const response = await fetch(new URL("blood-map.wasm", window.location.href).href);
      if (!response.ok) throw new Error("WASM asset not available");
      const mode = requestedMode === "batch" ? "batch" : requestedMode === "all" ? "all" : "columns";
      installBloodMapGeometry(await WebAssembly.compile(await response.arrayBuffer()), mode);
      console.info("[Blood map] Blood 0.0.20 WASM active:", mode);
    } catch (error) { disableBlood(error); }
  })();
}
// Rows are strictly increasing in y within a wire. Keep both viewport edges
// inclusive and retain interactive rows outside the window in their DOM order.
export function columnWindow(children: Point[], min: number, max: number, retained: ReadonlySet<Point>, pair?: readonly [number, number]): Point[] {
  if (children.length <= longColumnSize) return children;
  function bound(y: number, after: boolean) {
    if (bloodGeometry && regularColumns.has(children) && Number.isFinite(y)) {
      try {
        const index = bloodGeometry.bm_column_bound(children[0].y, rowPitch, children.length, y, +after);
        if (!Number.isInteger(index) || index < 0 || index > children.length) throw new Error("Invalid WASM row index");
        return index;
      } catch (error) { disableBlood(error); }
    }
    let left = 0, right = children.length;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      const row = children[mid].y;
      if (row < y || (after && row === y)) left = mid + 1;
      else right = mid;
    }
    return left;
  }
  if (!pair && bloodBatchGeometry && bloodGeometry && batchable(children) &&
      Number.isFinite(min) && Number.isFinite(max) && min <= max) {
    try {
      const packed = bloodGeometry.bm_window_pair(children[0].y, rowPitch, children.length, min, max);
      pair = checkedPair(Math.floor(packed / 4294967296), packed % 4294967296, children.length);
    } catch (error) { disableBlood(error); }
  }
  const first = pair?.[0] ?? bound(min, false), end = pair?.[1] ?? bound(max, true);
  const visible = children.slice(first, end);
  for (const point of retained) {
    if (point.y >= min && point.y <= max) continue;
    // Different wires can have the same vertical coordinates.
    if (children[bound(point.y, false)] === point) visible.push(point);
  }
  if (visible.length > end - first) visible.sort((a, b) => a.y - b.y);
  return visible;
}

// One call covers all regular long columns; irregular columns and exceptional
// numeric inputs use the unchanged TypeScript/previous Blood path.
export function columnWindows(wires: readonly Wire[], min: number, max: number, retained: ReadonlySet<Point>) {
  const e = bloodGeometry;
  if (!bloodBatchGeometry || !e || wires.length <= 1 || !Number.isFinite(min) || !Number.isFinite(max) || min > max)
    return wires.map(({ children }) => columnWindow(children, min, max, retained));
  let eligible = batchWires.get(wires);
  if (!eligible) {
    eligible = [];
    wires.forEach(({children}, i) => { if (batchable(children)) eligible!.push(i); });
    batchWires.set(wires, eligible);
  }
  if (eligible.length <= 1) return wires.map(({ children }) => columnWindow(children, min, max, retained));
  try {
    const count = eligible.length * 2, bytes = count * 12;
    if (batchBytes < bytes) {
      if (batchScratch) e.blood_free(batchScratch, batchBytes);
      batchScratch = e.blood_alloc(bytes, 16) >>> 0;
      batchBytes = bytes;
      if (!batchScratch) throw Error("Blood batch allocation failed");
    }
    const input = new Float64Array(e.memory.buffer, batchScratch, count);
    const output = new Uint32Array(e.memory.buffer, batchScratch + count * 8, count);
    eligible.forEach((index, i) => {
      const children = wires[index].children;
      input[i * 2] = children[0].y;
      input[i * 2 + 1] = children.length;
    });
    if (e.bm_windows(batchScratch, count, batchScratch + count * 8, count, rowPitch, min, max) !== eligible.length)
      throw Error("Invalid Blood batch count");
    let cursor = 0;
    return wires.map(({children}, index) => {
      const pair = eligible![cursor] === index
        ? checkedPair(output[cursor * 2], output[cursor++ * 2 + 1], children.length) : undefined;
      return columnWindow(children, min, max, retained, pair);
    });
  } catch (error) {
    disableBlood(error);
    return wires.map(({children}) => columnWindow(children, min, max, retained));
  }
}

const wireCornerRadius = 8;
const columnGap = 34;
type Segment = [x1: number, y1: number, x2: number, y2: number];
type Position = { x: number; y: number };
type CorridorTarget = { nearX: number; farX: number; top: number; bottom: number };

function wireTrunkSegments(origin: Point, children: readonly Point[]): Segment[] {
  if (!children.length) return [];
  const start = origin.x + origin.width;
  const trunk = origin.trunkX ?? (start + children[0].x) / 2;
  const minY = Math.min(origin.y, children[0].y);
  const maxY = Math.max(origin.y, children[children.length - 1].y);
  return [
    [start, origin.y, trunk, origin.y],
    [trunk, minY, trunk, maxY],
  ];
}

export function wirePath(origin: Point, children: readonly Point[], visible = children): string {
  const segments = wireTrunkSegments(origin, children);
  if (!segments.length) return "";
  const first = children[0], last = children[children.length - 1];
  const [[start, , trunk], [, top, , bottom]] = segments;

  // Keep shared T junctions straight and round the ends of the vertical trunk.
  const topPoint = first.y < origin.y ? first : origin;
  const bottomPoint = last.y > origin.y ? last : origin;
  const topGap = topPoint === origin ? first.y - top : Math.min(origin.y, children[1]?.y ?? origin.y) - top;
  const bottomGap = bottomPoint === origin ? bottom - last.y
    : bottom - Math.max(origin.y, children[children.length - 2]?.y ?? origin.y);
  const radius = (point: Point, gap: number) =>
    Math.min(wireCornerRadius, gap, (bottom - top) / 2, Math.abs((point === origin ? start : point.x) - trunk));
  const topRadius = radius(topPoint, topGap);
  const bottomRadius = radius(bottomPoint, bottomGap);

  const arm = (point: Point, end: number) => {
    const atTop = point === topPoint;
    const corner = atTop ? topRadius : point === bottomPoint ? bottomRadius : 0;
    const y = point.y;
    if (!corner) return point === origin ? `M${start},${y}H${trunk}` : `M${trunk},${y}H${end}`;
    const curveX = trunk + Math.sign(end - trunk) * corner;
    const curveY = y + (atTop ? corner : -corner);
    return `M${trunk},${curveY}Q${trunk},${y} ${curveX},${y}H${end}`;
  };
  const arms = visible.map(child => arm(child, child.x));
  return [
    arm(origin, start),
    `M${trunk},${top + topRadius}V${bottom - bottomRadius}`,
    ...arms,
  ].join(" ");
}

export function isNearWire({ parent, children }: Wire, x: number, y: number, margin: number) {
  const closeToSegment = ([x1, y1, x2, y2]: Segment) => {
    const dx = Math.max(0, x1 - x, x - x2);
    const dy = Math.max(0, y1 - y, y - y2);
    return Math.hypot(dx, dy) <= margin;
  };
  const segments = wireTrunkSegments(parent, children);
  if (segments.some(closeToSegment)) return true;
  if (!children.length) return false;
  let start = 0, end = children.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    if (children[middle].y < y - margin) start = middle + 1;
    else end = middle;
  }
  const trunk = segments[1][0];
  while (start < children.length && children[start].y <= y + margin) {
    const child = children[start++];
    if (closeToSegment([trunk, child.y, child.x, child.y])) return true;
  }
  return false;
}

export function isInPointerCorridor(from: Position, pointer: Position, target: CorridorTarget, margin: number) {
  if (bloodFullGeometry && bloodGeometry && Number.isFinite(from.x) && Number.isFinite(from.y) && Number.isFinite(pointer.x) && Number.isFinite(pointer.y) &&
    Number.isFinite(target.nearX) && Number.isFinite(target.farX) && Number.isFinite(target.top) && Number.isFinite(target.bottom) && Number.isFinite(margin)) {
    try {
      const result = bloodGeometry.bm_corridor(from.x, from.y, pointer.x, pointer.y, target.nearX, target.farX, target.top, target.bottom, margin);
      if (result !== 0 && result !== 1) throw new Error("Invalid WASM corridor result");
      return result === 1;
    } catch (error) { disableBlood(error); }
  }
  return pointerCorridorJs(from, pointer, target, margin);
}
function pointerCorridorJs(from: Position, pointer: Position, target: CorridorTarget, margin: number) {
  const direction = Math.sign(target.nearX - from.x);
  const distance = (pointer.x - from.x) * direction;
  if (distance <= 0 || (pointer.x - target.farX) * direction > 0) return false;
  const progress = Math.min(1, distance / Math.abs(target.nearX - from.x));
  const top = from.y + (target.top - from.y) * progress;
  const bottom = from.y + (target.bottom - from.y) * progress;
  return pointer.y >= top - margin && pointer.y <= bottom + margin;
}

export function isInPreviewApproach({ children }: Wire, from: Position, pointer: Position, margin: number) {
  const first = children[0];
  if (!first || from.x >= first.x) return false;
  const last = children[children.length - 1];
  const farX = children.reduce((right, child) => Math.min(right, child.x + child.width), first.x + first.width);
  return isInPointerCorridor(from, pointer, {
    nearX: first.x, farX, top: first.y - first.height / 2, bottom: last.y + last.height / 2,
  }, margin);
}

export function isInPreviousColumnApproach(
  { children }: Wire, parent: Point, child: Point, from: Position, pointer: Position, margin: number,
) {
  const first = children[0], last = children[children.length - 1];
  const edge = children.reduce((right, row) => Math.min(right, row.x + row.width), parent.x + parent.width);
  const multipleRows = children.length > 1;
  const farX = multipleRows ? edge - margin : edge;
  const edgePadding = multipleRows ? margin * 2 : 0;
  if (pointer.x >= from.x || pointer.x < farX) return false;
  return isInPointerCorridor(from, pointer, {
    nearX: edge, farX,
    top: first.y - first.height / 2 - edgePadding,
    bottom: last.y + last.height / 2 + edgePadding,
  }, margin) || (pointer.x <= child.x && isNearWire({ parent, children: [child] }, pointer.x, pointer.y, margin));
}

export function isBetweenPreviewRows({ children }: Wire, current: Point, { x, y }: Position) {
  const index = children.indexOf(current);
  if (index < 0) return false;
  const neighbor = children[index + (y < current.y ? -1 : 1)];
  if (!neighbor) return false;
  const [upper, lower] = y < current.y ? [neighbor, current] : [current, neighbor];
  return y >= upper.y + upper.height / 2 && y <= lower.y - lower.height / 2 &&
    x >= current.x && x <= current.x + Math.max(current.width, neighbor.width);
}

export function isAlongPreviewRows({ children }: Wire, current: Point, { x, y }: Position, margin: number) {
  const first = children[0], last = children[children.length - 1];
  return x >= current.x - margin && x <= current.x + current.width + margin &&
    y >= first.y - first.height / 2 && y <= last.y + last.height / 2;
}

export function pointerCameraOffset(position: number, extent: number, origin: number): number {
  if (bloodFullGeometry && bloodGeometry && Number.isFinite(position) && Number.isFinite(extent) && Number.isFinite(origin)) {
    try {
      const value = bloodGeometry.bm_camera_offset(position, extent, origin);
      if (!Number.isFinite(value)) throw new Error("Invalid WASM camera offset");
      return value;
    } catch (error) { disableBlood(error); }
  }
  return pointerCameraOffsetJs(position, extent, origin);
}
function pointerCameraOffsetJs(position: number, extent: number, origin: number): number {
  if (extent <= 2) return 0;
  const neutral = Math.max(1, Math.min(extent - 1, origin));
  const delta = position - neutral;
  const range = delta < 0 ? neutral : extent - neutral;
  const distance = Math.min(1, Math.abs(delta) / range);
  return delta * (.16 + .15 * distance ** 2);
}

// Reveal the active card first, then as much of its branch as will fit.
export function revealRange(start: number, end: number, scroll: number, extent: number,
  before = 0, after = 0) {
  const margin = 16;
  const room = Math.max(0, extent - (end - start) - margin * 2);
  const leading = Math.min(room, before);
  const trailing = Math.min(room - leading, after);
  if (start - leading < scroll + margin) return start - leading - margin;
  if (end + trailing > scroll + extent - margin) return end + trailing - extent + margin;
  return scroll;
}

export function mapLayout(
  root: Bookmark,
  viewport: { width: number; height: number; centerY: number },
  rootWidth: number,
  titleWidth: (node: Bookmark) => number,
  expanded: ReadonlySet<string>,
  anchor?: { origin: Point; widths: number[]; cardWidths: Map<string, number>; groups: Map<string, number> },
  linkCounts?: ReadonlyMap<string, number>,
  activePath: readonly string[] = [],
) {
  requestBloodGeometry();
  const pitch = rowPitch;
  const edge = 20;
  const groupGap = 10;
  const available = 2 * Math.min(viewport.centerY, viewport.height - viewport.centerY);
  const widths: number[] = [];
  const cardWidths = new Map<string, number>();
  const groups = new Map<string, number>();
  const points: Point[] = [];
  const wires: Wire[] = [];
  const empty: Point[] = [];
  const rootLimit = Math.min(320, viewport.width * .6);
  const origin: Point = {
    node: root, width: Math.max(80, Math.min(rootLimit, rootWidth)), height: 30,
    x: 0, y: anchor?.origin.y ?? viewport.centerY,
  };
  let top = origin.y - 15, bottom = origin.y + 15;
  let parents = [origin];
  let right = 0;
  for (let depth = 0; parents.length; depth++) {
    const rows = parents.map(parent => {
      const nodes = parent.node.children ?? [];
      const count = Math.max(1, nodes.length);
      const middle = (count - 1) / 2;
      const fits = (count - 1) * pitch + 62 <= available;
      const offset = depth === 0 ? (count > longColumnSize ? 0 : middle) : fits ? middle : Math.min(middle, 4);
      const fixed = anchor?.groups.get(parent.node.id);
      return { parent, nodes, height: count * pitch, y: fixed ?? parent.y - offset * pitch, fixed };
    });

    // Allocate only this column. A grandchild never changes its parent's pitch.
    if (!anchor) {
      const pivot = Math.max(0, rows.findIndex(row => activePath.includes(row.parent.node.id)));
      // If every group fits, constrain the active group's preferred center
      // just enough to leave room on either side for its siblings.
      if (depth && rows.length > 1) {
        const space = (sum: number, row: typeof rows[number]) => sum + row.height + groupGap;
        const before = rows.slice(0, pivot).reduce(space, 0);
        const after = rows.slice(pivot).reduce(space, 0) - groupGap - pitch;
        const min = viewport.centerY - available / 2 + 31 + before;
        const max = viewport.centerY + available / 2 - 31 - after;
        if (min <= max) rows[pivot].y = Math.max(min, Math.min(max, rows[pivot].y));
      }
      for (let i = pivot - 1; i >= 0; i--)
        rows[i].y = Math.min(rows[i].y, rows[i + 1].y - rows[i].height - groupGap);
      for (let i = pivot + 1; i < rows.length; i++)
        rows[i].y = Math.max(rows[i].y, rows[i - 1].y + rows[i - 1].height + groupGap);
    } else {
      // A single preview path adds at most one group per depth. Find the
      // nearest free interval without displacing any pinned group.
      for (const row of rows) {
        if (row.fixed !== undefined) continue;
        let above = row.y, below = row.y;
        for (const other of rows) {
          if (other.fixed !== undefined && below < other.y + other.height + groupGap && below + row.height + groupGap > other.y)
            below = other.y + other.height + groupGap;
        }
        for (let i = rows.length - 1; i >= 0; i--) {
          const other = rows[i];
          if (other.fixed !== undefined && above < other.y + other.height + groupGap && above + row.height + groupGap > other.y)
            above = other.y - row.height - groupGap;
        }
        row.y = row.y - above < below - row.y ? above : below;
      }
    }

    let folderWidth = 186, linkWidth = 200;
    for (const { nodes } of rows) for (const node of nodes) {
      const title = Math.ceil(titleWidth(node));
      const count = linkCounts?.get(node.id);
      const counter = count === undefined ? 0 : 6 + String(count).length * 7;
      if (node.url === undefined) folderWidth = Math.max(folderWidth, Math.min(depth ? 280 : 260, title + 62 + counter));
      else linkWidth = Math.max(linkWidth, Math.min(320, title + 61));
    }
    const column = rows.reduce((width, row) => row.nodes.reduce((max, node) =>
      Math.max(max, node.url === undefined ? folderWidth : linkWidth), width), 0);
    widths.push(anchor?.widths[depth] ?? (column || 200));
    const gap = !depth && viewport.width >= 800 ? columnGap * 2 : columnGap;
    if (!depth) {
      // Reserve space for one outgoing column without moving the root on expansion.
      const free = viewport.width - origin.width - gap - widths[0];
      const reserve = Math.min(320 + columnGap, viewport.width * .24);
      origin.x = anchor?.origin.x ?? Math.max(edge, (free - reserve) / 2);
      right = origin.x + origin.width;
    }
    const x = right + gap;
    const next: Point[] = [];
    for (const [index, { parent, nodes, y, height }] of rows.entries()) {
      groups.set(parent.node.id, y);
      top = Math.min(top, y - 15);
      bottom = Math.max(bottom, y + height - pitch + 15);
      // Outer groups turn closer to the source, leaving the inner
      // lanes clear even when several trunks span the same vertical range.
      const rank = y + height - pitch < parent.y ? index + 1
        : y > parent.y ? rows.length - index : rows.length;
      if (depth && (rows.length > 1 || parent.x + parent.width !== right)) parent.trunkX = right + columnGap * rank / (rows.length + 1);
      if (!nodes.length) {
        empty.push({ ...parent, x, y });
        continue;
      }
      const children = nodes.map((node, i) => {
        const width = anchor?.cardWidths.get(node.id) ??
          Math.min(widths[depth], node.url === undefined ? folderWidth : linkWidth);
        cardWidths.set(node.id, width);
        const point = { node, linkCount: linkCounts?.get(node.id), x, y: y + i * pitch, width, height: 30 };
        points.push(point);
        if (node.url === undefined && expanded.has(node.id)) next.push(point);
        return point;
      });
      regularColumns.add(children);
      wires.push({ parent, children });
    }
    parents = next;
    right = x + widths[depth];
  }
  const fitsY = bottom - top <= available - 32;
  return {
    origin, points, wires, empty, widths, cardWidths, fitsY, groups,
    bounds: { left: origin.x, right, top, bottom },
    width: Math.max(viewport.width, right + edge),
    height: Math.max(viewport.height, bottom + 16),
  };
}

// Position the tools in screen pixels. Only the final offsets are converted
// to the zoomed canvas. A short viewport scrolls the menu independently.
type Bounds = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
export type MenuSide = "left" | "right" | "above" | "below";
export const folderToggleWidth = 26;
export function menuPlacement(frame: Bounds, row: Bounds, width: number, height: number, folder: boolean, corner?: Bounds) {
  const inset = 6;
  const left = frame.left + inset, right = frame.right - inset;
  const top = frame.top + inset;
  const before = row.left - (folder ? folderToggleWidth * mapZoom : 0);
  const fitsLeft = before - width >= left;
  const fitsRight = row.right + width <= right;
  const lateral = fitsLeft && (folder || !fitsRight) ? "left" : fitsRight ? "right" : undefined;
  const start = lateral === "left" ? before - width : lateral === "right" ? row.right : (row.left + row.right - width) / 2;
  const x = Math.max(left, Math.min(start, right - width));
  const overlapsCorner = corner && x + width > corner.left && x < corner.right;
  const bottom = (overlapsCorner ? Math.min(frame.bottom, corner.top) : frame.bottom) - inset;
  const side: MenuSide = lateral ?? (row.top - top > bottom - row.bottom ? "above" : "below");
  const available = side === "above" ? row.top - top : side === "below" ? bottom - row.bottom : bottom - top;
  const maxHeight = Math.max(0, Math.min(bottom - top, available));
  const visible = Math.min(height, maxHeight);
  const y = side === "above" ? row.top - visible : side === "below" ? row.bottom : (row.top + row.bottom - visible) / 2;
  return {
    side,
    x,
    y: Math.max(top, Math.min(y, bottom - visible)),
    maxHeight,
  };
}

export function approachingTools(from: Position, pointer: Position, bounds: Bounds, side: MenuSide, margin: number) {
  // Transpose the corridor when the menu has to open vertically.
  if (side === "above" || side === "below") {
    return isInPointerCorridor({ x: from.y, y: from.x }, { x: pointer.y, y: pointer.x }, {
      nearX: side === "above" ? bounds.bottom : bounds.top,
      farX: side === "above" ? bounds.top : bounds.bottom,
      top: bounds.left, bottom: bounds.right,
    }, margin);
  }
  return isInPointerCorridor(from, pointer, {
    nearX: side === "left" ? bounds.right : bounds.left,
    farX: side === "left" ? bounds.left : bounds.right,
    top: bounds.top, bottom: bounds.bottom,
  }, margin);
}
