import type { Bookmark } from "./browserBookmarks";

export type Point = {
  node: Bookmark;
  linkCount?: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

type Wire = { parent: Point; children: Point[] };
export const mapZoom = 1.08;
export const longColumnSize = 48;
const wireCornerRadius = 8;
const minColumnWidth = 186;
const maxColumnWidth = 720;
const columnGap = 34;
type Segment = [x1: number, y1: number, x2: number, y2: number];
type Position = { x: number; y: number };
type CorridorTarget = { nearX: number; farX: number; top: number; bottom: number };

function wireTrunkSegments(origin: Point, children: readonly Point[]): Segment[] {
  if (!children.length) return [];
  const start = origin.x + origin.width;
  const trunk = (start + children[0].x) / 2;
  const minY = Math.min(origin.y, children[0].y);
  const maxY = Math.max(origin.y, children[children.length - 1].y);
  return [
    [start, origin.y, trunk, origin.y],
    [trunk, minY, trunk, maxY],
  ];
}

export function wirePath(origin: Point, children: readonly Point[], visible = children, armsOnly = false): string {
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
  if (armsOnly) return arms.join(" ");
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
  anchor?: { origin: Point; widths: number[]; floor: number },
  linkCounts?: ReadonlyMap<string, number>,
) {
  const children = root.children ?? [];
  const pitch = 38;
  const longRoot = children.length > longColumnSize;
  const halfHeight = longRoot ? 17 : Math.max(0, (children.length - 1) * pitch / 2) + 17;
  // All measurements are in canvas units. Parallel branches share a column.
  const widths: number[] = [];
  function measure(parent: Bookmark, depth: number) {
    widths[depth] ??= minColumnWidth;
    for (const node of parent.children ?? []) {
      // Padding and borders, two gaps, favicon, trailing icon and rounding.
      const chrome = 20 + 12 + 15 + (node.url === undefined ? 13 : 12) + 2;
      const count = linkCounts?.get(node.id);
      // One additional flex gap and space for each tabular digit at 11px.
      const counter = count === undefined ? 0 : 6 + String(count).length * 7;
      widths[depth] = Math.max(widths[depth], Math.ceil(titleWidth(node)) + chrome + counter);
      if (node.url === undefined && expanded.has(node.id)) measure(node, depth + 1);
    }
  }
  measure(root, 0);
  const edge = 20;
  let budget = viewport.width - 2 * edge - rootWidth - widths.length * columnGap;
  // Give short columns their full width before sharing remaining space.
  const fixed = anchor?.widths ?? [];
  fixed.forEach((width, i) => {
    widths[i] = width;
    budget -= width;
  });
  const order = widths.map((_, i) => i).slice(fixed.length);
  // A deeper preview must not shrink the row under the pointer.
  if (!anchor) order.sort((a, b) => widths[a] - widths[b]);
  for (const [index, depth] of order.entries()) {
    const fairShare = anchor
      ? Math.floor(budget + (order.length - index - 1) * columnGap)
      : Math.floor(budget / (order.length - index));
    widths[depth] = Math.min(widths[depth], maxColumnWidth,
      Math.max(minColumnWidth, fairShare));
    budget -= widths[depth];
  }
  const treeWidth = rootWidth + widths.reduce((sum, width) => sum + columnGap + width, 0);
  const origin: Point = {
    node: root,
    x: anchor?.origin.x ?? Math.max(edge, (viewport.width - treeWidth) / 2),
    y: anchor?.origin.y ?? Math.max(viewport.centerY, halfHeight + 28),
    width: rootWidth,
    height: 30,
  };
  const points: Point[] = [];
  const wires: Wire[] = [];
  const empty: Point[] = [];
  let top = origin.y - 15;

  // Each open sibling gets a separate vertical band, including its descendants.
  // Closed rows still use the normal pitch alongside the preceding subtree.
  function place(parent: Point, floor: number, depth: number): number {
    const nodes = parent.node.children ?? [];
    const x = parent.x + parent.width + columnGap;
    if (!nodes.length) {
      empty.push(parent);
      return parent.y;
    }
    const middle = (nodes.length - 1) / 2;
    let y = parent === origin && !longRoot
      ? origin.y - middle * pitch
      : Math.max(floor, parent.y - Math.min(middle, 4) * pitch);
    const width = widths[depth];
    const column: Point[] = [];
    wires.push({ parent, children: column });
    let nextBand = floor;
    for (const node of nodes) {
      const open = node.url === undefined && expanded.has(node.id);
      if (open) y = Math.max(y, nextBand);
      const point = { node, linkCount: linkCounts?.get(node.id), x, y, width, height: 30 };
      top = Math.min(top, y - 15);
      column.push(point);
      points.push(point);
      if (open) nextBand = place(point, nextBand, depth + 1) + pitch;
      y += pitch;
    }
    return Math.max(y, nextBand) - pitch;
  }
  // Connectors stay inside the envelope of their endpoints.
  let floor = anchor?.floor ?? 45;
  let bottom = Math.max(origin.y, place(origin, floor, 0)) + 15;
  const fitsY = bottom - top <= 2 * Math.min(viewport.centerY, viewport.height - viewport.centerY) - 32;
  if (!anchor && fitsY) {
    const shift = viewport.centerY - (top + bottom) / 2;
    floor = Math.max(15, floor + shift);
    origin.y += shift;
    for (const point of points) point.y += shift;
    top += shift;
    bottom += shift;
  }
  const right = origin.x + treeWidth;
  return {
    origin, points, wires, empty, widths, fitsY, floor,
    bounds: { left: origin.x, right, top, bottom },
    width: Math.max(viewport.width, right + edge),
    height: Math.max(viewport.height, bottom + 16),
  };
}
