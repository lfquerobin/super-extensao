import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { MutableRefObject, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { defaultPointerSensitivity } from "./browserBookmarks";
import { pointerCameraOffset } from "./mapLayout";

export const reducedMotion = typeof matchMedia === "function"
  ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;

type CameraPosition = { left: number; top: number };
type Drag = CameraPosition & { pointer: number; button: number; x: number; y: number; moved?: boolean };
type PointerPan = { x: number; y: number; request?: number; lastFrame?: number; elapsed?: number };
type WheelPan = { target: CameraPosition; base: CameraPosition; request?: number; lastFrame?: number };

type PointerPosition = { target?: EventTarget | null } & Pick<PointerEvent, "pointerType" | "clientX" | "clientY">;

// At low browser zoom, one CSS pixel can round back to the current
// scroll offset. Advance by at least one device pixel without overshooting.
function cameraStep(frame: HTMLDivElement, progress: number) {
  const quantum = Math.max(1, 1 / (frame.ownerDocument.defaultView?.devicePixelRatio || 1));
  return (delta: number) => Math.sign(delta) * Math.min(Math.abs(delta), Math.max(quantum, Math.abs(delta) * progress));
}

export function useBookmarkCamera({ active, viewport, itemDrag, centerY, marginX, rootScrollTop,
  pointerSensitivity, panningDisabled, onDragStart, canFollowPointer }: {
  active: boolean;
  viewport: RefObject<HTMLDivElement>;
  itemDrag: MutableRefObject<unknown>;
  centerY: number;
  marginX: number;
  rootScrollTop: number;
  pointerSensitivity: number;
  panningDisabled: boolean;
  onDragStart(): void;
  canFollowPointer(event: PointerPosition): boolean;
}) {
  const drag = useRef<Drag>();
  const pointerPan = useRef<PointerPan>();
  const pointerSensitivityRef = useRef(pointerSensitivity);
  const resumeFromView = useRef(false);
  const manualOffset = useRef<CameraPosition>({ left: 0, top: 0 });
  const wheelPan = useRef<WheelPan>();
  const suppressPanClick = useRef(false);
  const suppressMiddleClick = useRef(false);

  const resetPointerPan = useCallback(() => {
    const request = pointerPan.current?.request;
    if (request !== undefined) cancelAnimationFrame(request);
    pointerPan.current = undefined;
  }, []);
  const resetCameraPan = useCallback(() => {
    resetPointerPan();
    const request = wheelPan.current?.request;
    if (request !== undefined) cancelAnimationFrame(request);
    wheelPan.current = undefined;
  }, [resetPointerPan]);
  const centerCamera = useCallback((animate = false) => {
    resetCameraPan();
    resumeFromView.current = false;
    manualOffset.current = { left: 0, top: 0 };
    const behavior = animate && !reducedMotion?.matches ? "smooth" : "auto";
    viewport.current?.scrollTo({ left: marginX, top: rootScrollTop, behavior });
  }, [marginX, rootScrollTop, resetCameraPan]);

  useEffect(() => {
    const frame = viewport.current;
    if (!active || !frame) return;
    const document = frame.ownerDocument;
    const browserWindow = document.defaultView;
    document.addEventListener("visibilitychange", resetCameraPan);
    browserWindow?.addEventListener("blur", resetCameraPan);
    browserWindow?.addEventListener("focus", resetCameraPan);
    return () => {
      document.removeEventListener("visibilitychange", resetCameraPan);
      browserWindow?.removeEventListener("blur", resetCameraPan);
      browserWindow?.removeEventListener("focus", resetCameraPan);
      resetCameraPan();
    };
  }, [active, resetCameraPan]);

  const cameraAtPointer = useCallback((frame: HTMLDivElement, x: number, y: number): CameraPosition => {
    const bounds = frame.getBoundingClientRect();
    const pageHeight = frame.ownerDocument.defaultView?.innerHeight ?? bounds.bottom;
    const localX = Math.max(0, Math.min(bounds.width, x - bounds.left));
    const localY = Math.max(0, Math.min(pageHeight, y)) - bounds.top;
    const gain = pointerSensitivityRef.current / defaultPointerSensitivity;
    return {
      left: marginX + pointerCameraOffset(localX, bounds.width, bounds.width / 2) * gain,
      top: rootScrollTop + pointerCameraOffset(localY, bounds.height, centerY) * gain,
    };
  }, [marginX, rootScrollTop, centerY]);

  const applyWheelPan = useCallback(function advance(frame: HTMLDivElement, motion: WheelPan, time: number) {
    const left = frame.scrollLeft, top = frame.scrollTop;
    const targetLeft = Math.min(motion.target.left, frame.scrollWidth - frame.clientWidth);
    const targetTop = Math.min(motion.target.top, frame.scrollHeight - frame.clientHeight);
    const dx = targetLeft - left;
    const dy = targetTop - top;
    const elapsed = motion.lastFrame === undefined ? 16 : Math.min(50, time - motion.lastFrame);
    const instant = reducedMotion?.matches;
    const progress = instant ? 1 : 1 - Math.exp(-elapsed / 55);
    const step = cameraStep(frame, progress);
    frame.scrollTo({
      left: left + step(dx),
      top: top + step(dy),
      behavior: "auto",
    });
    if (frame.scrollLeft !== left) manualOffset.current.left = frame.scrollLeft - motion.base.left;
    if (frame.scrollTop !== top) manualOffset.current.top = frame.scrollTop - motion.base.top;
    if (instant || (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) || (frame.scrollLeft === left && frame.scrollTop === top)) {
      wheelPan.current = undefined;
    } else {
      motion.lastFrame = time;
      motion.request = requestAnimationFrame(next => advance(frame, motion, next));
    }
  }, []);

  const startWheelPan = useCallback((event: WheelEvent) => {
    if (event.ctrlKey || event.defaultPrevented || !event.cancelable || drag.current || itemDrag.current) return;
    // A compact menu consumes its own wheel gestures, including at its edges.
    if ((event.target as Element)?.closest?.(".bm-node-tools[data-scroll]")) return;
    const frame = event.currentTarget as HTMLDivElement;
    const mode = event.deltaMode;
    const horizontal = event.shiftKey && event.deltaX === 0;
    const deltaX = (horizontal ? event.deltaY : event.deltaX) * (mode === 1 ? 40 : mode === 2 ? frame.clientWidth : 1);
    const deltaY = (horizontal ? 0 : event.deltaY) * (mode === 1 ? 40 : mode === 2 ? frame.clientHeight : 1);
    if (!deltaX && !deltaY) return;

    event.preventDefault();
    resetPointerPan();
    const base = cameraAtPointer(frame, event.clientX, event.clientY);
    const motion = wheelPan.current ?? { target: { left: frame.scrollLeft, top: frame.scrollTop }, base };
    // Reverse from the visible position when the user changes direction mid-scroll.
    const target = (current: number, pending: number, delta: number, limit: number) => {
      const from = (pending - current) * delta < 0 ? current : pending;
      return Math.max(0, Math.min(limit, from + delta));
    };
    motion.target = {
      left: target(frame.scrollLeft, motion.target.left, deltaX, frame.scrollWidth - frame.clientWidth),
      top: target(frame.scrollTop, motion.target.top, deltaY, frame.scrollHeight - frame.clientHeight),
    };
    motion.base = base;
    wheelPan.current = motion;
    if (motion.request === undefined) {
      motion.request = requestAnimationFrame(time => applyWheelPan(frame, motion, time));
    }
  }, [applyWheelPan, cameraAtPointer, resetPointerPan]);

  useLayoutEffect(() => {
    const frame = viewport.current;
    if (!active || !frame) return;
    frame.addEventListener("wheel", startWheelPan, { passive: false });
    return () => frame.removeEventListener("wheel", startWheelPan);
  }, [active, startWheelPan]);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panningDisabled || event.pointerType !== "mouse" || (event.button !== 0 && event.button !== 1)) return;
    const middle = event.button === 1;
    const target = event.target as Element;
    if (target.closest("label, input, select, [data-tools-for]")
      || (target.closest("button") && (!middle || !target.closest("[data-bookmark-id]")))) return;
    suppressPanClick.current = false;
    if (middle) event.preventDefault();
    resetCameraPan();
    const frame = event.currentTarget;
    drag.current = {
      pointer: event.pointerId, button: event.button,
      x: event.clientX, y: event.clientY, left: frame.scrollLeft, top: frame.scrollTop,
    };
    if (!middle) {
      onDragStart();
      frame.setPointerCapture(event.pointerId);
      frame.setAttribute("data-dragging", "");
    }
  };

  const dragCamera = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    const frame = event.currentTarget;
    if (start && start.pointer === event.pointerId) {
      if (start.button === 1 && !start.moved) {
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return true;
        frame.setPointerCapture(event.pointerId);
        frame.setAttribute("data-dragging", "");
        suppressMiddleClick.current = true;
        onDragStart();
      }
      frame.scrollLeft = start.left + start.x - event.clientX;
      frame.scrollTop = start.top + start.y - event.clientY;
      start.moved ||= event.clientX !== start.x || event.clientY !== start.y;
      if (start.moved) {
        if (start.button === 0) suppressPanClick.current = true;
        const base = cameraAtPointer(frame, event.clientX, event.clientY);
        manualOffset.current = { left: frame.scrollLeft - base.left, top: frame.scrollTop - base.top };
      }
      return true;
    }
    return false;
  };

  const applyPointerPan = (frame: HTMLDivElement, motion: PointerPan, time?: number) => {
    motion.request = undefined;
    const base = cameraAtPointer(frame, motion.x, motion.y);
    const currentLeft = frame.scrollLeft, currentTop = frame.scrollTop;
    const left = Math.max(0, Math.min(frame.scrollWidth - frame.clientWidth, base.left + manualOffset.current.left));
    const top = Math.max(0, Math.min(frame.scrollHeight - frame.clientHeight, base.top + manualOffset.current.top));
    const dx = left - currentLeft, dy = top - currentTop;
    const settleX = reducedMotion?.matches || Math.abs(dx) <= 1;
    const settleY = reducedMotion?.matches || Math.abs(dy) <= 1;
    const elapsed = time !== undefined && motion.lastFrame !== undefined ? Math.min(50, time - motion.lastFrame) : 16;
    const previousElapsed = motion.elapsed ?? 0;
    const accelerationTime = 96;
    const responseTime = 65;
    // Gradually pick up speed after reentry, then slow down as the camera approaches the latest target.
    const ramp = Math.min(1, (previousElapsed + elapsed / 2) / accelerationTime);
    const progress = 1 - Math.exp(-elapsed * ramp / responseTime);
    const step = cameraStep(frame, progress);
    if (dx || dy) {
      frame.scrollTo({
        left: settleX ? left : currentLeft + step(dx),
        top: settleY ? top : currentTop + step(dy),
        behavior: "auto",
      });
    }
    if ((settleX && settleY) || (frame.scrollLeft === currentLeft && frame.scrollTop === currentTop)) {
      motion.elapsed = undefined;
      motion.lastFrame = undefined;
    } else {
      motion.elapsed = previousElapsed + elapsed;
      motion.lastFrame = time;
      motion.request = requestAnimationFrame(next => applyPointerPan(frame, motion, next));
    }
  };

  const moveCamera = (event: Pick<PointerEvent, "pointerType" | "clientX" | "clientY">) => {
    const frame = viewport.current;
    if (!active || !frame || wheelPan.current || drag.current || itemDrag.current || event.pointerType !== "mouse"
      || !canFollowPointer(event)) return;
    if (frame.clientWidth <= 2 || frame.clientHeight <= 2) {
      resetCameraPan();
      return;
    }

    const { clientX: x, clientY: y } = event;
    // Keyboard and click navigation can reveal a distant row. Resume
    // tracking from that view instead of jumping to the old pointer offset.
    if (resumeFromView.current) {
      const base = cameraAtPointer(frame, x, y);
      manualOffset.current = { left: frame.scrollLeft - base.left, top: frame.scrollTop - base.top };
      resumeFromView.current = false;
    }
    const motion = pointerPan.current ?? { x, y };
    pointerPan.current = motion;
    motion.x = x;
    motion.y = y;
    if (pointerSensitivityRef.current > 0 && motion.request === undefined) {
      motion.request = requestAnimationFrame(time => applyPointerPan(frame, motion, time));
    }
  };

  useLayoutEffect(() => {
    if (pointerSensitivityRef.current === pointerSensitivity) return;
    pointerSensitivityRef.current = pointerSensitivity;
    if (pointerSensitivity === 0) {
      resetPointerPan();
      return;
    }
    const motion = pointerPan.current;
    if (motion) moveCamera({ pointerType: "mouse", clientX: motion.x, clientY: motion.y });
  }, [pointerSensitivity, moveCamera, resetPointerPan]);

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = undefined;
    event.currentTarget.removeAttribute("data-dragging");
  };

  const endUnmovedMiddleDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.button === 1 && !drag.current.moved) endDrag(event);
  };

  return {
    resetPointerPan, resetCameraPan, centerCamera, resumeFromView, manualOffset, suppressMiddleClick, suppressPanClick,
    startDrag, dragCamera, endDrag, endUnmovedMiddleDrag, moveCamera,
  };
}
