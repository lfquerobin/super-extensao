import type { Bookmark } from "./browserBookmarks";

export type Point = {
  node: Bookmark;
  x: number;
  y: number;
  width: number;
  height: number;
};

export function wirePath(origin: Point, children: readonly Point[]): string {
  if (!children.length) return "";
  const start = origin.x + origin.width;
  const trunk = (start + children[0].x) / 2;
  const minY = Math.min(origin.y, children[0].y);
  const maxY = Math.max(origin.y, children[children.length - 1].y);
  return [
    `M${start},${origin.y}H${trunk} M${trunk},${minY}V${maxY}`,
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
  const children = root.children ?? [];
  const pitch = 38;
  const halfHeight = Math.max(0, (children.length - 1) * pitch / 2) + 17;
  const rootCenter = Math.max(57, Math.min(360, Math.round(viewport.width * .22)));
  const origin: Point = {
    node: root,
    x: Math.max(12, rootCenter - rootWidth / 2),
    y: Math.max(viewport.centerY, halfHeight + 28),
    width: rootWidth,
    height: 30,
  };
  const childX = origin.x + origin.width + 34;
  const points: Point[] = children.map((node, index) => ({
    node,
    x: childX,
    y: origin.y + (index - (children.length - 1) / 2) * pitch,
    width: node.id === focus ? 196 : 186,
    height: node.id === focus ? 34 : 30,
  }));

  return {
    origin,
    points,
    width: Math.max(viewport.width, childX + (children.length ? 196 + 200 : 0)),
    height: Math.max(viewport.height + origin.y - viewport.centerY, origin.y + halfHeight + 28),
  };
}
