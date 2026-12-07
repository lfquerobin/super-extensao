import type { Bookmark } from "./browserBookmarks";

export type Point = {
  node: Bookmark;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
};

export type Wire = { parent: Point; children: Point[]; trunk?: number };
type Scene = { points: Point[]; wires: Wire[]; rootY: number; width: number; height: number };

export function centerBranch(scene: Scene, id: string, center: number, branchY?: number): Scene {
  const wire = scene.wires.find(connection => connection.parent.node.id === id);
  if (!wire) return scene;
  const ys = new Map<string, number>();
  if (branchY !== undefined && wire.parent.depth > 1) ys.set(id, branchY);
  const middle = (wire.children.length - 1) / 2;
  const gap = 34;
  const shift = center - wire.children[Math.floor(middle)].y;
  const byId = new Map(scene.points.map(point => [point.node.id, point]));
  for (const [index, child] of wire.children.entries()) {
    ys.set(child.node.id, center + (index - middle) * gap);
    const pending = [...(child.node.children || [])];
    while (pending.length) {
      const node = pending.pop()!;
      const point = byId.get(node.id);
      if (point) ys.set(node.id, point.y + shift);
      for (const next of node.children || []) pending.push(next);
    }
  }
  let min = 0, max = scene.height;
  for (const point of scene.points) {
    const y = ys.get(point.node.id) ?? point.y;
    min = Math.min(min, y - point.height / 2 - 16);
    max = Math.max(max, y + point.height / 2 + 32);
  }
  const points = scene.points.map(point => ({ ...point, y: (ys.get(point.node.id) ?? point.y) - min }));
  const updated = new Map(points.map(point => [point.node.id, point]));
  const outgoing = new Map(scene.wires.map(connection => [connection.parent.node.id, connection]));
  const wireGaps = new Map(wire.children.map((point, index) => {
    const childWire = outgoing.get(point.node.id);
    const headroom = childWire ? childWire.children[0].x - point.x - point.width : 0;
    return [point.node.id, headroom > 0 ? point.x + point.width + headroom * (index + 1) / (wire.children.length + 1) : undefined];
  }));
  const wires = scene.wires.map(wire => ({
    parent: updated.get(wire.parent.node.id)!,
    children: wire.children.map(child => updated.get(child.node.id)!),
    trunk: wireGaps.get(wire.parent.node.id) ?? wire.trunk,
  }));
  return { ...scene, points, wires, rootY: scene.rootY - min, height: max - min };
}

export function wirePath(parent: Point, children: readonly Point[], channel?: number): string {
  if (!children.length) return "";
  const start = parent.x + parent.width;
  const trunk = channel ?? (start + children[0].x) / 2;
  const minY = Math.min(parent.y, children[0].y);
  const maxY = Math.max(parent.y, children[children.length - 1].y);
  return [
    `M${start},${parent.y}H${trunk} M${trunk},${minY}V${maxY}`,
    ...children.map(child => `M${trunk},${child.y}H${child.x}`),
  ].join(" ");
}

export function pointerCameraSpeed(position: number, extent: number): number {
  const edge = Math.min(190, extent * .27);
  if (edge <= 0) return 0;
  const distance = Math.max(0, Math.min(1, (edge - Math.min(position, extent - position)) / edge));
  if (!distance) return 0;
  return (position < extent / 2 ? -1 : 1) * 1.4 * distance ** 2;
}

export function mapLayout(
  root: Bookmark,
  viewport: { width: number; height: number; centerY: number },
  focus: string,
) {
  const points: Point[] = [];
  const wires: Wire[] = [];
  const weights = new Map<string, number>();
  const secondLevel: Point[] = [];
  const pitch = 30;
  let row = 0;

  function weight(node: Bookmark): number {
    const previous = weights.get(node.id);
    if (previous !== undefined) return previous;
    const total = Math.max(1, (node.children || []).reduce((sum, child) => sum + weight(child), 0));
    weights.set(node.id, total);
    return total;
  }

  function addPoint(node: Bookmark, depth: number, x: number, y: number): Point {
    const active = node.id === focus && depth !== 0;
    const width = depth === 0 ? 66 : depth === 1 ? 186 : node.url === undefined ? 132 : 148;
    const height = depth < 2 ? 30 : 24;
    const point = { node, x, y, width: active ? width + 10 : width, height: active ? height + 4 : height, depth };
    points.push(point);
    if (depth === 2) secondLevel.push(point);
    return point;
  }

  function placeBranch(node: Bookmark, depth: number, x: number): Point {
    const span = weight(node) * pitch;
    const parent = addPoint(node, depth, x, row + span / 2);
    const children = (node.children || []).map(child => placeBranch(child, depth + 1, x + parent.width + 24));
    if (children.length) wires.push({ parent, children });
    else row += pitch;
    return parent;
  }

  const rootCenter = Math.max(57, Math.min(360, Math.round(viewport.width * .22)));
  const origin = addPoint(root, 0, rootCenter - 33, 0);
  const firstLevel = root.children || [];
  // Each main folder gets its own channel so long branches never draw on the same trunk.
  const firstLevelGap = firstLevel.length * 4 + 26;
  const first = firstLevel.map((node, index) => {
    const parent = addPoint(node, 1, origin.x + origin.width + 34, (index - (firstLevel.length - 1) / 2) * 38);
    const children = (node.children || []).map(child => placeBranch(child, 2, parent.x + parent.width + firstLevelGap));
    if (children.length) {
      wires.push({ parent, children, trunk: parent.x + 204 + index * 4 });
      row += 12;
    }
    return parent;
  });
  if (first.length) wires.push({ parent: origin, children: first });

  // Center an actual second-level node instead of landing between two long branches.
  const offset = secondLevel[Math.floor(secondLevel.length / 2)]?.y || 0;
  let top = 0, bottom = 0, right = 0;
  for (const point of points) {
    if (point.depth >= 2) point.y -= offset;
    top = Math.min(top, point.y - point.height / 2);
    bottom = Math.max(bottom, point.y + point.height / 2);
    right = Math.max(right, point.x + point.width);
  }
  const rootY = viewport.centerY + 28 - top;
  for (const point of points) point.y += rootY;
  return {
    points, wires, rootY,
    width: Math.max(viewport.width, right + Math.max(170, viewport.width - rootCenter)),
    height: Math.max(viewport.height, rootY + bottom + viewport.height - viewport.centerY),
  };
}
