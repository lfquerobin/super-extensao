import { useEffect, useRef } from "react";
import type { MutableRefObject, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { canDragBookmark, canDropBookmark } from "./browserBookmarks";
import type { BookmarkDrop, BookmarkSnapshot } from "./browserBookmarks";
import { mapZoom } from "./mapLayout";
import type { Point } from "./mapLayout";

export type ItemTarget = BookmarkDrop & { trail?: boolean };
type DragPosition = Pick<ReactPointerEvent<HTMLDivElement>, "clientX" | "clientY" | "currentTarget">;
export type ItemDrag = {
  id: string;
  pointer: number;
  x: number;
  y: number;
  active: boolean;
  capture: HTMLDivElement;
  scrollFrame?: number;
  hoverKey?: string;
  hoverTimer?: ReturnType<typeof setTimeout>;
};

// Keep the middle still and accelerate only as the user approaches an edge.
export function edgeSpeed(offset: number, length: number) {
  if (offset < 0 || offset > length || length < 80) return 0;
  const distance = Math.min(offset, length - offset);
  if (distance >= 36) return 0;
  return (offset < length / 2 ? -1 : 1) * 680 * (1 - distance / 36) ** 2;
}

export function useBookmarkDrag({ active, disabled, data, chosen, renderedColumns, visiblePoints, canvas, itemDrag, viewport, onScroll,
  setDraggedId, setDropTarget, resetCameraPan, onDragActivated, onHover, onEnter, onDrop }: {
  active: boolean;
  disabled(): boolean;
  data: BookmarkSnapshot;
  chosen: string;
  renderedColumns: readonly (readonly Point[])[];
  visiblePoints: ReadonlyMap<string, Point>;
  canvas: RefObject<HTMLDivElement>;
  viewport: RefObject<HTMLDivElement>;
  onScroll(): void;
  itemDrag: MutableRefObject<ItemDrag | undefined>;
  setDraggedId(id?: string): void;
  setDropTarget(target?: ItemTarget): void;
  resetCameraPan(): void;
  onDragActivated(): void;
  onHover(id?: string): void;
  onEnter(id: string): void;
  onDrop(id: string, target: ItemTarget): void;
}) {
  const suppressItemClick = useRef(false);
  const lastDropPointer = useRef<{ x: number; y: number }>();

  const itemTargetAt = (event: DragPosition): ItemTarget | undefined => {
    const element = document.elementFromPoint(event.clientX, event.clientY);
    if (!element || !event.currentTarget.contains(element) || element.closest("[data-tools-for]")) return;
    const crumb = element.closest<HTMLElement>("[data-trail-id]");
    if (crumb?.dataset.trailId !== undefined) return { parentId: crumb.dataset.trailId, trail: true };
    const button = element.closest<HTMLElement>("button[data-bookmark-id]");
    const node = data.nodes.get(button?.dataset.bookmarkId ?? "");
    if (!node || !button) {
      if (!canvas.current?.contains(element)) return;
      const bounds = canvas.current.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / mapZoom;
      const y = (event.clientY - bounds.top) / mapZoom;
      for (let columnIndex = renderedColumns.length - 1; columnIndex >= 0; columnIndex -= 1) {
        const column = renderedColumns[columnIndex];
        for (let index = 1; index < column.length; index += 1) {
          const previous = column[index - 1], next = column[index];
          const bottom = previous.y + previous.height / 2, top = next.y - next.height / 2;
          if (x < previous.x || x > Math.max(previous.x + previous.width, next.x + next.width)
            || y < bottom || y > top || top - bottom > 12) continue;
          const after = previous.node.id !== itemDrag.current?.id
            && (next.node.id === itemDrag.current?.id || y < (bottom + top) / 2);
          const reference = after ? previous.node : next.node;
          if (reference.parentId !== undefined) {
            return { parentId: reference.parentId, referenceId: reference.id, side: after ? "after" : "before" };
          }
        }
      }
      return;
    }
    const parent = data.nodes.get(node.parentId ?? "");
    // A permanent folder has no sibling insertion zones. Its whole row is a destination.
    if (parent && visiblePoints.has(node.id) && !data.permanentIds.has(node.id)) {
      const bounds = button.getBoundingClientRect();
      const fraction = (event.clientY - bounds.top) / bounds.height;
      const edge = node.url === undefined ? .25 : .5;
      if (fraction < edge || fraction >= 1 - edge) {
        return { parentId: parent.id, referenceId: node.id, side: fraction < edge ? "before" : "after" };
      }
    }
    if (node.url === undefined) return { parentId: node.id };
  };

  const startItemDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || disabled()) return;
    const id = (event.target as Element).closest<HTMLButtonElement>(".bm-point button[data-bookmark-id]")?.dataset.bookmarkId;
    const node = data.nodes.get(id ?? "");
    if (!node || !canDragBookmark(data, node)) return;
    resetCameraPan();
    itemDrag.current = {
      id: node.id, pointer: event.pointerId, x: event.clientX, y: event.clientY, active: false, capture: event.currentTarget,
    };
  };

  const trackItemDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = itemDrag.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!event.buttons) { cancelItemDrag(); return; }
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      if (hit?.closest<HTMLElement>("button[data-bookmark-id]")?.dataset.bookmarkId === drag.id) return;
      drag.capture.setPointerCapture(event.pointerId);
      drag.active = true;
      suppressItemClick.current = true;
      setDraggedId(drag.id);
      onDragActivated();
      resetCameraPan();
    }
    event.preventDefault();
    const position = { clientX: event.clientX, clientY: event.clientY, currentTarget: drag.capture };
    if (drag.scrollFrame !== undefined) cancelAnimationFrame(drag.scrollFrame);
    updateTarget(drag, position);
    const frame = viewport.current;
    if (!frame || !frame.contains(document.elementFromPoint(event.clientX, event.clientY))) return;
    const bounds = frame.getBoundingClientRect();
    const dx = edgeSpeed(event.clientX - bounds.left, bounds.width);
    const dy = edgeSpeed(event.clientY - bounds.top, bounds.height);
    if (!dx && !dy) return;
    let previous: number | undefined;
    const advance = (now: number) => {
      if (itemDrag.current !== drag) return;
      const dt = previous === undefined ? 1 / 60 : Math.min(0.04, (now - previous) / 1000);
      previous = now;
      const left = frame.scrollLeft, top = frame.scrollTop;
      frame.scrollBy({ left: dx * dt, top: dy * dt, behavior: "auto" });
      if (frame.scrollLeft === left && frame.scrollTop === top) return;
      onScroll();
      // Re-evaluate against the latest virtualized rows under the stationary mouse.
      latestTarget.current(drag, position);
      drag.scrollFrame = requestAnimationFrame(advance);
    };
    drag.scrollFrame = requestAnimationFrame(advance);
  };

  const updateTarget = (drag: ItemDrag, event: DragPosition) => {
    const candidate = itemTargetAt(event);
    const target = candidate && canDropBookmark(data, drag.id, candidate) ? candidate : undefined;
    setDropTarget(target);
    if (target?.referenceId && target.parentId !== chosen) onHover(target.parentId);
    const hoverKey = target && !target.referenceId ? (target.trail ? "trail/" : "folder/") + target.parentId : undefined;
    if (drag.hoverKey === hoverKey) return;
    drag.hoverKey = hoverKey;
    clearTimeout(drag.hoverTimer);
    if (target && hoverKey) {
      drag.hoverTimer = setTimeout(() => {
        if (target.trail) {
          if (target.parentId !== chosen) onEnter(target.parentId);
        } else if (target.parentId !== chosen) {
          onHover(target.parentId);
        }
      }, 450);
    }
  };

  const latestTarget = useRef(updateTarget);
  latestTarget.current = updateTarget;

  const cancelItemDrag = (keepHover = false) => {
    const drag = itemDrag.current;
    if (!drag) return;
    itemDrag.current = undefined;
    if (drag.scrollFrame !== undefined) cancelAnimationFrame(drag.scrollFrame);
    clearTimeout(drag.hoverTimer);
    if (drag.active) {
      if (drag.capture.hasPointerCapture(drag.pointer)) drag.capture.releasePointerCapture(drag.pointer);
      setDraggedId(undefined);
      setDropTarget(undefined);
      if (!keepHover) onHover(undefined);
    }
  };

  const finishItemDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = itemDrag.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const target = drag.active ? itemTargetAt(event) : undefined;
    const valid = target && canDropBookmark(data, drag.id, target);
    if (valid) lastDropPointer.current = { x: event.clientX, y: event.clientY };
    cancelItemDrag(valid);
    if (target && valid) {
      onDrop(drag.id, target);
    }
  };

  const isAtLastDrop = (event: Pick<PointerEvent, "clientX" | "clientY">) => {
    const point = lastDropPointer.current;
    if (!point) return false;
    // Releasing pointer capture or rearranging rows can retarget the stationary pointer.
    if (point.x === event.clientX && point.y === event.clientY) return true;
    lastDropPointer.current = undefined;
    return false;
  };

  useEffect(() => {
    if (!active) cancelItemDrag();
    const reset = () => cancelItemDrag();
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("blur", reset);
      const drag = itemDrag.current;
      if (drag?.scrollFrame !== undefined) cancelAnimationFrame(drag.scrollFrame);
      clearTimeout(drag?.hoverTimer);
    };
  }, [active]);

  const resetDropPointer = () => { lastDropPointer.current = undefined; };
  return { startItemDrag, trackItemDrag, finishItemDrag, cancelItemDrag, suppressItemClick, isAtLastDrop, resetDropPointer };
}
