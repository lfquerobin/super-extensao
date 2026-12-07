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

export function previewBranch(scene: Scene, branch: Bookmark, center: number): Scene {
  const parent = scene.points.find(point => point.node.id === branch.id);
  if (!parent || !branch.children?.length) return scene;
  const middle = (branch.children.length - 1) / 2;
  const children = branch.children.map((node, index) =>
    makePoint(node, 3, parent.x + parent.width + 24, center + (index - middle) * 34, ""));
  const offset = Math.max(0, 28 - children[0].y);
  const points = [scene.points[0], parent, ...children].map(point => ({ ...point, y: point.y + offset }));
  const last = points[points.length - 1];
  return {
    points,
    wires: [{ parent: points[1], children: points.slice(2) }],
    rootY: scene.rootY + offset,
    width: Math.max(scene.width, parent.x + parent.width + 24 + 148 + 180),
    height: Math.max(scene.height + offset, last.y + 80),
  };
}

function makePoint(node: Bookmark, depth: number, x: number, y: number, focus: string, rootWidth = 66): Point {
  const active = node.id === focus && depth !== 0;
  const width = depth === 0 ? rootWidth : depth === 1 ? 186 : node.url === undefined ? 132 : 148;
  const height = depth < 2 ? 30 : 24;
  return { node, x, y, width: active ? width + 10 : width, height: active ? height + 4 : height, depth };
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
  rootWidth = 66,
) {
  const points: Point[] = [];
  const wires: Wire[] = [];
  const secondLevel: Point[] = [];
  const pitch = 30;
  let row = 0;

  function addPoint(node: Bookmark, depth: number, x: number, y: number): Point {
    const point = makePoint(node, depth, x, y, focus, rootWidth);
    points.push(point);
    if (depth === 2) secondLevel.push(point);
    return point;
  }

  const rootCenter = Math.max(57, Math.min(360, Math.round(viewport.width * .22)));
  const origin = addPoint(root, 0, Math.max(12, rootCenter - rootWidth / 2), 0);
  const firstLevel = root.children || [];
  // Each main folder gets its own channel so long branches never draw on the same trunk.
  const firstLevelGap = firstLevel.length * 4 + 26;
  const first = firstLevel.map((node, index) => {
    const parent = addPoint(node, 1, origin.x + origin.width + 34, (index - (firstLevel.length - 1) / 2) * 38);
    const children = (node.children || []).map(child => {
      const point = addPoint(child, 2, parent.x + parent.width + firstLevelGap, row + pitch / 2);
      row += pitch;
      return point;
    });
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
