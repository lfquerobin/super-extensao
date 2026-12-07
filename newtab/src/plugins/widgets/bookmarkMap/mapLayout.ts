import type { Bookmark } from "./browserBookmarks";

export type Point = {
  node: Bookmark;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  compact: boolean;
};

export type Wire = { parent: Point; d: string };

export function mapLayout(
  root: Bookmark,
  viewport: { width: number; height: number; centerY: number },
  expanded: ReadonlySet<string>,
  focus: string,
) {
  const points: Point[] = [];
  const wires: Wire[] = [];
  const weights = new Map<string, number>();
  const branches = new Map<Point, Point[]>();
  let top = 0;
  let bottom = 0;
  let right = 0;

  function weight(node: Bookmark): number {
    const previous = weights.get(node.id);
    if (previous !== undefined) return previous;
    const total = Math.max(1, (node.children || []).reduce((sum, child) => sum + weight(child), 0));
    weights.set(node.id, total);
    return total;
  }

  function place(node: Bookmark, depth: number, x: number, y: number, lane: number, compact: boolean): Point {
    const active = node.id === focus && depth !== 0 && !compact;
    const width = compact ? node.url === undefined ? 12 : 7 : depth === 0 ? 66 : depth === 1 ? 186 : node.url === undefined ? 132 : 148;
    const height = compact ? Math.min(node.url === undefined ? 5 : 3, lane * .8) : depth < 2 ? 30 : 24;
    const point = { node, x, y, width: active ? width + 10 : width, height: active ? height + 4 : height, depth, compact };
    points.push(point);
    top = Math.min(top, y - point.height / 2);
    bottom = Math.max(bottom, y + point.height / 2);
    right = Math.max(right, x + point.width);
    const children = node.children || [];
    if (!children.length) return point;

    const readable = depth === 0 || expanded.has(node.id);
    const pitch = depth === 0 ? 38 : 30;
    const total = readable ? pitch * children.length : Math.max(.01, lane * .9);
    const units = readable ? children.length : weight(node);
    const gap = readable ? depth === 0 ? 34 : 24 : 16;
    // Keep the start of a long expanded list within reach of its parent.
    const above = readable && depth > 0
      ? Math.min(total / 2, Math.max(60, viewport.centerY + y - 30))
      : total / 2;
    let boundary = y - above;
    const descendants = children.map(child => {
      const space = total * (readable ? 1 : weight(child)) / units;
      const next = place(child, depth + 1, x + point.width + gap, boundary + space / 2, space, !readable);
      boundary += space;
      return next;
    });
    branches.set(point, descendants);
    return point;
  }

  const rootX = Math.max(24, Math.round(viewport.width / 2) - 33);
  place(root, 0, rootX, 0, 38, false);
  const rootY = Math.max(viewport.centerY, 28 - top);
  for (const point of points) point.y += rootY;
  for (const [parent, children] of branches) {
    const start = parent.x + parent.width;
    const trunk = (start + children[0].x) / 2;
    const minY = Math.min(parent.y, children[0].y);
    const maxY = Math.max(parent.y, children[children.length - 1].y);
    const d = [
      `M${start},${parent.y}H${trunk} M${trunk},${minY}V${maxY}`,
      ...children.map(child => `M${trunk},${child.y}H${child.x}`),
    ].join(" ");
    wires.push({ parent, d });
  }
  return {
    points, wires, rootY,
    width: Math.max(viewport.width, right + 170),
    height: Math.max(viewport.height, rootY + bottom + 28),
  };
}
