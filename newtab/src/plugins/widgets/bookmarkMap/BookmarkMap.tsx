import React, { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createAutoSave, AutoSave, AutoSaveState } from "../../../../../ui/autosave";
import { UiContext } from "../../../contexts/ui";
import { t } from "../../../locales/ui";
import { Icon } from "../../../views/shared";
import {
  Bookmark, BookmarkSnapshot, bookmarkUrl, openBookmark, openPrivateSettings,
  PrivateAccessRequired, setPrivate, updateBookmark, useBookmarkTree,
} from "./browserBookmarks";
import { centerBranch, mapLayout, pointerCameraSpeed, Point, Wire, wirePath } from "./mapLayout";
import "./BookmarkMap.css";

type Patch = { title?: string; url?: string };
type NativeDialog = HTMLDialogElement & { open: boolean; close(): void; showModal(): void };
type Drag = { pointer: number; x: number; y: number; left: number; top: number };
type PointerMotion = { x: number; y: number; fractionX: number; fractionY: number; request: number; time?: number };
type GraphState = {
  data: BookmarkSnapshot;
  chosen: string;
  focus: (node: Bookmark) => void;
  activate: (node: Bookmark, privateMode?: boolean) => void;
  edit: (node: Bookmark) => void;
};

function useWriter<T>(write: (value: T) => Promise<unknown>) {
  const [state, setState] = useState<AutoSaveState<T>>({ saving: false, error: null });
  const active = useRef(false);
  const nextWrite = useRef(write);
  nextWrite.current = write;
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const [writer] = useState(() => createAutoSave<T>({
    write: value => nextWrite.current(value),
    onState: value => { if (active.current) setState(value); },
  }));
  return { state, writer };
}

function SaveStatus<T>({ slot }: { slot: { state: AutoSaveState<T>; writer: AutoSave<T> } }) {
  const { state, writer } = slot;
  if (state.error) return (
    <span role="alert" className="bm-save-error">
      {t("Bookmark change could not be saved.")}{" "}
      <button type="button" onClick={() => void writer.retry()}>{t("Try again")}</button>
    </span>
  );
  return <span role="status">{state.saving ? t("Saving bookmark…") : ""}</span>;
}

function EditBookmark({ node, hidden, onClose }: { node: Bookmark; hidden: boolean; onClose(): void }) {
  const [title, setTitle] = useState(node.title);
  const [url, setUrl] = useState(node.url ?? "");
  const titleInput = useRef<HTMLInputElement>(null);
  const titleWriter = useWriter<string>(title => updateBookmark(node.id, { title }));
  const urlWriter = useWriter<string>(url => updateBookmark(node.id, { url }));
  const activePatches = useRef<Patch>({});
  const validTitle = title.trim().length > 0 || title === node.title;
  const validUrl = bookmarkUrl(url);
  useEffect(() => {
    if (!hidden) titleInput.current?.focus();
  }, [hidden]);
  useEffect(() => {
    if (activePatches.current.title === undefined) setTitle(node.title);
    if (activePatches.current.url === undefined) setUrl(node.url ?? "");
  }, [node.title, node.url]);
  const saveTitle = (value: string) => {
    const next = value.trim();
    setTitle(value);
    if (!next || next === (activePatches.current.title ?? node.title)) return;
    activePatches.current.title = next;
    void titleWriter.writer.set(next).then(() => {
      if (!titleWriter.writer.error && activePatches.current.title === next) delete activePatches.current.title;
    });
  };
  const saveUrl = (value: string) => {
    const next = bookmarkUrl(value);
    setUrl(value);
    if (!next || next === (activePatches.current.url ?? node.url)) return;
    activePatches.current.url = next;
    void urlWriter.writer.set(next).then(() => {
      if (!urlWriter.writer.error && activePatches.current.url === next) delete activePatches.current.url;
    });
  };
  return (
    <section className="bm-editor" hidden={hidden} aria-label={t("Edit bookmark")}>
      <header><strong>{t("Edit bookmark")}</strong><button type="button" aria-label={t("Close")} onClick={onClose}><Icon name="x" size={17} /></button></header>
      <label>{t("Name")}<input ref={titleInput} value={title} aria-invalid={!validTitle} onChange={event => saveTitle(event.target.value)} /></label>
      {!validTitle && <span role="alert">{t("Enter a bookmark name.")}</span>}
      <SaveStatus slot={titleWriter} />
      <label>{t("Address")}<input type="url" value={url} aria-invalid={!validUrl} onChange={event => saveUrl(event.target.value)} /></label>
      {!validUrl && <span role="alert">{t("Enter a valid address.")}</span>}
      <SaveStatus slot={urlWriter} />
    </section>
  );
}

function BookmarkLink({ node, graph, buttonClass }: { node: Bookmark; graph: GraphState; buttonClass: string }) {
  const saved = graph.data.privateIds.has(node.id);
  const { state, writer } = useWriter<boolean>(enabled => setPrivate(node.id, enabled));
  const [pending, setPending] = useState<boolean>();
  useEffect(() => {
    if (!state.saving && !state.error && pending === saved) setPending(undefined);
  }, [pending, saved, state.error, state.saving]);
  const enabled = pending ?? saved;
  const title = node.title || node.url;
  return (
    <span className="bm-link-wrap">
      <button type="button" className={buttonClass + " bm-link"} data-bookmark-id={node.id}
        aria-label={enabled ? `${title} · ${t("Open in private tab")}` : title}
        title={title}
        onFocus={() => graph.focus(node)}
        onClick={() => { if (!state.saving && !state.error) graph.activate(node, enabled); }}>
        <span>{title}</span><Icon name={enabled ? "shield" : "arrow-up-right"} size={12} />
      </button>
      <span className="bm-link-tools">
        <label><input type="checkbox" checked={enabled} onChange={event => {
          const next = event.target.checked;
          setPending(next);
          void writer.set(next);
        }} /><span className="bm-switch" aria-hidden="true" />{t("Open in private tab")}</label>
        {!node.unmodifiable && <button type="button" aria-label={`${t("Edit")} ${title}`} onClick={() => graph.edit(node)}>
          <Icon name="edit-2" size={12} />{t("Edit")}
        </button>}
        <SaveStatus slot={{ state, writer }} />
      </span>
    </span>
  );
}

function Branch({ point, graph, visible }: {
  point: Point; graph: GraphState; visible: boolean;
}) {
  const { node, depth, width, height, x, y } = point;
  const isFolder = node.url === undefined;
  const tail = node.id === graph.chosen;
  const buttonClass = depth === 1 ? "bm-node bm-major" : "bm-node";
  return (
    <li className="bm-point" data-depth={depth} hidden={!visible}
      style={{ left: x, top: y - height / 2, width, height }}>
      {isFolder ? (
        <button type="button" className={buttonClass} data-bookmark-id={node.id} data-selected={tail || undefined}
          title={node.title || t("Unnamed folder")}
          aria-current={tail ? "location" : undefined} onClick={() => graph.activate(node)}
          onFocus={() => graph.focus(node)}>
          <Icon name="folder" size={depth === 1 ? 15 : 13} /><span>{node.title || t("Unnamed folder")}</span>
          {depth === 1 && <Icon name="chevron-right" size={13} />}
        </button>
      ) : <BookmarkLink node={node} graph={graph} buttonClass={buttonClass} />}
      {isFolder && !node.children?.length && tail && <span className="bm-empty">{t("Empty folder")}</span>}
    </li>
  );
}

function pathTo(data: BookmarkSnapshot, id: string): string[] {
  const path: string[] = [];
  let node = data.nodes.get(id);
  while (node) {
    path.unshift(node.id);
    node = node.parentId ? data.nodes.get(node.parentId) : undefined;
  }
  return path;
}

function FirstLevel({ root, rootWire, wires, points, viewport, width, height, viewportHeight, centerY, graph, visible, goRoot, syncWires }: {
  root: Point; rootWire?: Wire; wires: Wire[]; points: Point[]; viewport: React.RefObject<HTMLDivElement>;
  width: number; height: number; viewportHeight: number; centerY: number; graph: GraphState;
  visible(point: Point): boolean; goRoot(): void;
  syncWires: React.MutableRefObject<(() => void) | undefined>;
}) {
  const fits = points.length * 38 <= viewportHeight - 40;
  const anchor = points.find(point => point.node.id === graph.chosen) || root;
  const dockOffset = fits ? centerY - anchor.y : 0;
  const position = (point: Point) => ({ ...point, y: point.y + dockOffset });
  const connected = wires.map(wire => ({ ...wire, children: wire.children.filter(visible) })).filter(wire => wire.children.length);
  const paths = useRef(new Map<string, SVGPathElement>());
  useLayoutEffect(() => {
    const frame = viewport.current;
    if (!frame) return;
    const update = () => {
      const scrollTop = fits ? frame.scrollTop : 0;
      for (const wire of connected) {
        const path = wirePath(position(wire.parent), wire.children.map(point => ({ ...point, y: point.y - scrollTop })), wire.trunk);
        paths.current.get(wire.parent.node.id)?.setAttribute("d", path);
      }
    };
    update();
    syncWires.current = update;
    frame.addEventListener("scroll", update, { passive: true });
    return () => {
      frame.removeEventListener("scroll", update);
      syncWires.current = undefined;
    };
  });
  return (
      <div className="bm-dock" data-sticky={fits || undefined}>
        <svg width={width} height={fits ? viewportHeight : height} className="bm-wires" aria-hidden="true">
          {rootWire && <path d={wirePath(position(rootWire.parent), rootWire.children.map(position))} />}
          {connected.map(wire => <path key={wire.parent.node.id} data-wire-from={wire.parent.node.id} ref={element => {
            if (element) paths.current.set(wire.parent.node.id, element);
            else paths.current.delete(wire.parent.node.id);
          }} />)}
        </svg>
        <div className="bm-origin" style={{ left: root.x, top: position(root).y, width: root.width }}>
          <button type="button" data-bookmark-id={root.node.id} onClick={goRoot}>{t("Bookmark root")}</button>
        </div>
        <ul>
          {points.map(point => <Branch key={point.node.id} point={position(point)} graph={graph} visible />)}
        </ul>
      </div>
  );
}

function BookmarkGraph({ data, dialog, active, close }: {
  data: BookmarkSnapshot; dialog: HTMLDialogElement | null; active: boolean; close(): void;
}) {
  const [selected, setSelected] = useState(data.root.id);
  const [focusId, setFocusId] = useState(data.root.id);
  const [hoveredBranch, setHoveredBranch] = useState<string>();
  const [editId, setEditId] = useState<string>();
  const [editorOpen, setEditorOpen] = useState(false);
  const [notice, setNotice] = useState<"private" | "open" | undefined>();
  const [horizontal, setHorizontal] = useState({ back: false, ahead: false });
  const [size, setSize] = useState({ width: 960, height: 620, centerY: 310 });
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const syncWires = useRef<() => void>();
  const drag = useRef<Drag>();
  const motion = useRef<PointerMotion>();
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>();
  const previewTarget = useRef<string>();
  const hoverPosition = useRef<{ center: number; nodeY: number }>();
  const selectedPosition = useRef<{ id: string; y: number }>();
  const cursor = useRef<{ x: number; y: number }>();
  const lastOrigin = useRef<number>();
  const cameraTarget = useRef<{ id: string; center: boolean; focus?: boolean }>();
  const edgeTimer = useRef<ReturnType<typeof setTimeout>>();
  const top = data.root.id;
  const chosen = data.nodes.has(selected) ? selected : top;
  const trail = useMemo(() => pathTo(data, chosen), [data, chosen]);
  const overview = useMemo(() => mapLayout(data.root, size, focusId), [data, size, focusId]);
  const branchId = hoveredBranch ?? (chosen !== top ? chosen : undefined);
  const scene = useMemo(() => {
    if (!branchId) return overview;
    const point = overview.points.find(point => point.node.id === branchId);
    if (!point) return overview;
    const hover = hoveredBranch ? hoverPosition.current : undefined;
    const anchor = selectedPosition.current?.id === branchId ? selectedPosition.current.y : point.y;
    return centerBranch(overview, branchId, hover?.center ?? anchor, hover?.nodeY ?? anchor);
  }, [overview, branchId, hoveredBranch]);
  const isolated = useMemo(() => {
    const branch = branchId === undefined ? undefined : data.nodes.get(branchId);
    if (!branch) return;
    const ids = new Set<string>();
    const pending = [branch];
    while (pending.length) {
      const node = pending.pop()!;
      ids.add(node.id);
      for (const child of node.children || []) pending.push(child);
    }
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const point of scene.points) {
      if (!ids.has(point.node.id)) continue;
      left = Math.min(left, point.x - 16);
      right = Math.max(right, point.x + point.width + 160);
      top = Math.min(top, point.y - point.height / 2 - 16);
      bottom = Math.max(bottom, point.y + point.height / 2 + 16);
    }
    return { ids, ancestors: new Set(pathTo(data, branch.id)), left, right, top, bottom };
  }, [data, branchId, scene]);
  const visible = (point: Point) => point.depth < 2 || !isolated ||
    isolated.ids.has(point.node.id) || isolated.ancestors.has(point.node.id);
  const levels = useMemo(() => ({
    first: scene.points.filter(point => point.depth === 1),
    deeper: scene.points.filter(point => point.depth >= 2),
    rootWire: scene.wires.find(wire => wire.parent.depth === 0),
    dockedWires: scene.wires.filter(wire => wire.parent.depth === 1),
    deeperWires: scene.wires.filter(wire => wire.parent.depth >= 2),
  }), [scene]);
  const pointsById = useMemo(() => new Map(scene.points.map(point => [point.node.id, point])), [scene]);
  const editable = editId === undefined ? undefined : data.nodes.get(editId);

  const returnToOverview = () => {
    clearTimeout(hoverTimer.current);
    previewTarget.current = undefined;
    setHoveredBranch(undefined);
  };
  const checkHover = () => {
    if (!hoveredBranch || !isolated || !cursor.current || !canvas.current || editorOpen) return;
    const bounds = canvas.current.getBoundingClientRect();
    const x = cursor.current.x - bounds.left, y = cursor.current.y - bounds.top;
    if (x < isolated.left || x > isolated.right || y < isolated.top || y > isolated.bottom) returnToOverview();
  };

  const stopFollowing = () => {
    if (!motion.current) return;
    window.cancelAnimationFrame(motion.current.request);
    motion.current = undefined;
  };
  const resetLook = () => {
    stopFollowing();
    canvas.current?.style.removeProperty("--bm-look-x");
    canvas.current?.style.removeProperty("--bm-look-y");
  };

  const followPointer = (frame: HTMLDivElement, time: number) => {
    const state = motion.current;
    if (!state) return;
    const elapsed = Math.min(32, Math.max(0, time - (state.time ?? time)));
    state.time = time;
    const maxLeft = Math.max(0, frame.scrollWidth - frame.clientWidth);
    const maxTop = Math.max(0, frame.scrollHeight - frame.clientHeight);
    const left = Math.max(0, Math.min(maxLeft, frame.scrollLeft + state.fractionX + state.x * elapsed));
    const top = Math.max(0, Math.min(maxTop, frame.scrollTop + state.fractionY + state.y * elapsed));
    frame.scrollLeft = left;
    frame.scrollTop = top;
    syncWires.current?.();
    state.fractionX = left - frame.scrollLeft;
    state.fractionY = top - frame.scrollTop;
    const canMoveX = state.x < 0 ? left > 0 : state.x > 0 && left < maxLeft;
    const canMoveY = state.y < 0 ? top > 0 : state.y > 0 && top < maxTop;
    if (canMoveX || canMoveY) state.request = window.requestAnimationFrame(now => followPointer(frame, now));
    else motion.current = undefined;
  };

  const buttonFor = (id: string) => canvas.current?.querySelector<HTMLButtonElement>(`[data-bookmark-id="${CSS.escape(id)}"]`);
  const moveTo = (id: string, center: boolean) => {
    const frame = viewport.current;
    const button = buttonFor(id);
    const point = pointsById.get(id);
    if (!frame || !button || !point) return;
    const behavior = center && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto";
    if (id === top && center) {
      frame.scrollTo({ top: scene.rootY - size.centerY, left: 0, behavior });
      return;
    }
    const visible = frame.getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    const margin = 16;
    const reveal = (start: number, end: number, scroll: number, extent: number) => {
      if (start < scroll + margin) return start - margin;
      if (end > scroll + extent - margin) return end - extent + margin;
      return scroll;
    };
    const referenceX = scene.points[0].x + scene.points[0].width / 2;
    const left = center ? point.x + point.width / 2 - referenceX
      : reveal(point.x, point.x + point.width, frame.scrollLeft, visible.width);
    const docked = point.depth === 1 && levels.first.length * 38 <= size.height - 40;
    const children = point.node.children || [];
    const first = children.length && pointsById.get(children[0].id);
    const last = children.length && pointsById.get(children[children.length - 1].id);
    const y = center && docked && first && last ? (first.y + last.y) / 2 - size.centerY :
      center && !docked ? point.y - size.centerY :
        reveal(bounds.top - visible.top + frame.scrollTop, bounds.bottom - visible.top + frame.scrollTop, frame.scrollTop, visible.height);
    const boundedLeft = Math.max(0, Math.min(left, frame.scrollWidth - frame.clientWidth));
    const boundedTop = Math.max(0, Math.min(y, frame.scrollHeight - frame.clientHeight));
    if (boundedLeft !== frame.scrollLeft || boundedTop !== frame.scrollTop) {
      frame.scrollTo({ left: boundedLeft, top: boundedTop, behavior });
    }
  };
  const focusButton = (id: string) => {
    buttonFor(id)?.focus({ preventScroll: true });
    moveTo(id, false);
  };
  const enter = (id: string, focusButtonToo = false) => {
    resetLook();
    clearTimeout(edgeTimer.current);
    const point = pointsById.get(id);
    selectedPosition.current = point && id !== top ? { id, y: point.y - (scene.rootY - overview.rootY) } : undefined;
    returnToOverview();
    cameraTarget.current = { id, center: true, focus: focusButtonToo };
    if (id === chosen && id === focusId && !hoveredBranch) {
      if (focusButtonToo) buttonFor(id)?.focus({ preventScroll: true });
      moveTo(id, true);
      cameraTarget.current = undefined;
    }
    setSelected(id);
    setFocusId(id);
    setNotice(undefined);
  };
  const closeEditor = () => {
    setEditorOpen(false);
    if (editId !== undefined) focusButton(editId);
  };
  const activate = (node: Bookmark, privateMode?: boolean) => {
    if (node.url === undefined) {
      enter(node.id);
      return;
    }
    setNotice(undefined);
    void openBookmark(node.url, privateMode ?? data.privateIds.has(node.id)).catch(error => {
      setNotice(error instanceof PrivateAccessRequired ? "private" : "open");
    });
  };
  const graph: GraphState = {
    data, chosen, activate,
    focus: node => { clearTimeout(hoverTimer.current); setFocusId(node.id); },
    edit: node => { resetLook(); setNotice(undefined); setEditId(node.id); setEditorOpen(true); },
  };

  useLayoutEffect(() => {
    const frame = viewport.current;
    const element = canvas.current;
    if (!active || !frame || !element) return;
    const updateEdges = () => {
      const back = frame.scrollLeft > 2;
      const ahead = frame.scrollLeft + frame.clientWidth < frame.scrollWidth - 2;
      setHorizontal(current => current.back === back && current.ahead === ahead ? current : { back, ahead });
    };
    const resize = () => {
      const width = frame.clientWidth, height = frame.clientHeight;
      const centerY = Math.round((frame.ownerDocument.defaultView?.innerHeight || height) / 2 - frame.getBoundingClientRect().top);
      if (width && height) setSize(current => current.width === width && current.height === height && current.centerY === centerY
        ? current : { width, height, centerY });
      updateEdges();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(frame);
    observer.observe(element);
    frame.addEventListener("scroll", updateEdges, { passive: true });
    return () => {
      observer.disconnect();
      frame.removeEventListener("scroll", updateEdges);
    };
  }, [active]);

  useLayoutEffect(() => {
    if (!active) {
      lastOrigin.current = undefined;
      cursor.current = undefined;
      setHoveredBranch(undefined);
      return;
    }
    const frame = viewport.current;
    if (!frame) return;
    if (frame.clientHeight) {
      const rootScroll = scene.rootY - size.centerY;
      const delta = lastOrigin.current === undefined ? rootScroll - frame.scrollTop : rootScroll - lastOrigin.current;
      if (delta) {
        frame.scrollTop += delta;
        syncWires.current?.();
      }
      lastOrigin.current = rootScroll;
    }
    const intent = cameraTarget.current;
    if (intent) {
      cameraTarget.current = undefined;
      if (intent.center) {
        if (intent.focus) buttonFor(intent.id)?.focus({ preventScroll: true });
        moveTo(intent.id, true);
      }
      else focusButton(intent.id);
    }
  }, [active, scene, size.centerY, hoveredBranch]);

  const available = (node: Bookmark | undefined) => (node?.children || []).filter(child =>
    chosen === top || child.parentId === top || trail.includes(child.id) || pathTo(data, child.id).includes(chosen));
  const onKey = (event: KeyboardEvent) => {
    const key = event.key;
    if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (editorOpen) closeEditor();
      else close();
      return;
    }
    if (editorOpen || event.ctrlKey || event.metaKey || event.altKey) return;
    if (key.toLowerCase() === "r") {
      event.preventDefault();
      event.stopPropagation();
      enter(top, true);
      return;
    }
    if (key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      enter(data.nodes.get(chosen)?.parentId || top, true);
      return;
    }
    if (!["ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft"].includes(key) || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    resetLook();
    returnToOverview();
    let node = data.nodes.get((event.target as HTMLElement).dataset.bookmarkId || "") ?? data.root;
    const parentOf = (value: Bookmark) => value.parentId ? data.nodes.get(value.parentId) : undefined;
    let parent = parentOf(node);
    let next: Bookmark | undefined;
    if (key === "ArrowLeft") next = parent;
    if (key === "ArrowRight") next = available(node)[0];
    if (key === "ArrowUp" && parent) {
      while (!next && parent) {
        const siblings = available(parent);
        next = siblings[siblings.indexOf(node) - 1];
        node = parent;
        parent = parentOf(node);
      }
      if (!next && node.id === top) next = data.root;
    }
    if (key === "ArrowDown") {
      if (node.id === top) next = available(node)[0];
      while (!next && parent) {
        const siblings = available(parent);
        next = siblings[siblings.indexOf(node) + 1];
        node = parent;
        parent = parentOf(node);
      }
    }
    if (next) {
      if (next.id === focusId && !hoveredBranch) {
        focusButton(next.id);
        return;
      }
      cameraTarget.current = { id: next.id, center: false };
      setFocusId(next.id);
    }
  };
  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || (event.target as Element).closest("button, label, input")) return;
    resetLook();
    returnToOverview();
    const frame = event.currentTarget;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: frame.scrollLeft, top: frame.scrollTop };
    frame.setPointerCapture(event.pointerId);
    frame.setAttribute("data-dragging", "");
  };
  const pan = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (event.pointerType === "mouse") {
      cursor.current = { x: event.clientX, y: event.clientY };
      checkHover();
    }
    const start = drag.current;
    const frame = event.currentTarget;
    if (start && start.pointer === event.pointerId) {
      frame.scrollLeft = start.left + start.x - event.clientX;
      frame.scrollTop = start.top + start.y - event.clientY;
      syncWires.current?.();
      return;
    }
    if (event.pointerType === "mouse" && !editorOpen) {
      const button = target.closest<HTMLButtonElement>("button[data-bookmark-id]");
      const id = button?.dataset.bookmarkId;
      const point = id ? pointsById.get(id) : undefined;
      const candidate = point && point.depth > 0 ? id : undefined;
      if (previewTarget.current !== candidate) {
        clearTimeout(hoverTimer.current);
        previewTarget.current = candidate;
        if (candidate && point) hoverTimer.current = setTimeout(() => {
          const offset = scene.rootY - overview.rootY;
          hoverPosition.current = { center: frame.scrollTop + size.centerY - offset, nodeY: point.y - offset };
          setHoveredBranch(candidate);
        }, 90);
      }
      if (point?.depth === 0) returnToOverview();
    }
    if (event.pointerType !== "mouse" || editorOpen || target.closest("button, input, label, .bm-link-tools") ||
      matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stopFollowing();
      return;
    }
    const bounds = frame.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const offsetX = event.clientX - bounds.left, offsetY = event.clientY - bounds.top;
    canvas.current?.style.setProperty("--bm-look-x", ((.5 - offsetX / bounds.width) * 18).toFixed(1) + "px");
    canvas.current?.style.setProperty("--bm-look-y", ((.5 - offsetY / bounds.height) * 14).toFixed(1) + "px");
    const x = pointerCameraSpeed(offsetX, bounds.width);
    const y = pointerCameraSpeed(offsetY, bounds.height);
    if (!x && !y) {
      stopFollowing();
      return;
    }
    if (motion.current) {
      motion.current.x = x;
      motion.current.y = y;
    } else {
      motion.current = { x, y, fractionX: 0, fractionY: 0, request: window.requestAnimationFrame(time => followPointer(frame, time)) };
    }
  };
  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = undefined;
    event.currentTarget.removeAttribute("data-dragging");
  };
  const moveSideways = (direction: number) => {
    resetLook();
    const frame = viewport.current;
    if (!frame) return;
    frame.scrollBy({ left: frame.clientWidth * .45 * direction, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  useEffect(() => {
    if (!active || !dialog) return;
    dialog.addEventListener("keydown", onKey);
    return () => dialog.removeEventListener("keydown", onKey);
  }, [active, dialog, onKey]);
  useEffect(() => () => {
    resetLook();
    clearTimeout(edgeTimer.current);
    clearTimeout(hoverTimer.current);
  }, [active]);

  return (
    <div className="bm-layout" onPointerLeave={() => {
      returnToOverview();
      cursor.current = undefined;
      const focused = document.activeElement as HTMLElement | null;
      setFocusId((canvas.current?.contains(focused) && focused?.dataset.bookmarkId) || chosen);
    }}>
      {chosen !== top && <button type="button" className="bm-home-edge" aria-label={t("Back to bookmark root")} title={t("Back to bookmark root") + " · R"}
        onClick={() => enter(top)} onPointerEnter={event => {
          if (event.pointerType === "mouse" && !editorOpen) edgeTimer.current = setTimeout(() => enter(top), 160);
        }} onPointerLeave={() => clearTimeout(edgeTimer.current)}><Icon name="chevrons-left" size={16} /></button>}
      <nav className="bm-trail" aria-label={t("Bookmark path")} data-at-root={chosen === top || undefined}>
        {trail.map(id => <button type="button" key={id} aria-current={id === chosen ? "location" : undefined} onClick={() => enter(id)}>
          {id === top ? t("Bookmark root") : data.nodes.get(id)?.title || t("Unnamed folder")}
        </button>)}
      </nav>
      <div className="bm-stage">
      <div className="bm-viewport" ref={viewport} onPointerDown={startDrag} onPointerMove={pan} onPointerLeave={() => {
        cursor.current = undefined;
        returnToOverview();
        resetLook();
      }} onScroll={checkHover}
        onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
        <div className="bm-canvas" ref={canvas} style={{ width: scene.width, height: scene.height }}>
          <svg width={scene.width} height={scene.height} className="bm-wires" aria-hidden="true">
            {levels.deeperWires.filter(wire => visible(wire.parent)).map(wire => {
              const path = wirePath(wire.parent, wire.children.filter(visible));
              return path && <path key={wire.parent.node.id} d={path} />;
            })}
          </svg>
          <FirstLevel root={scene.points[0]} rootWire={levels.rootWire} points={levels.first} wires={levels.dockedWires} viewport={viewport}
            width={scene.width} height={scene.height} viewportHeight={size.height} centerY={size.centerY}
            graph={graph} visible={visible} goRoot={() => enter(top)} syncWires={syncWires} />
          <ul className="bm-branches">
            {levels.deeper.map(point => <Branch key={point.node.id} point={point} graph={graph} visible={visible(point)} />)}
            {!data.root.children?.length && <li className="bm-empty" style={{ position: "absolute", left: scene.points[0].x + 74, top: scene.rootY - 14 }}>{t("No bookmarks yet.")}</li>}
          </ul>
        </div>
      </div>
      {horizontal.back && <button type="button" className="bm-pan-edge bm-pan-back" aria-label={t("Pan map left")} onClick={() => moveSideways(-1)}><Icon name="chevron-left" size={16} /></button>}
      {horizontal.ahead && <button type="button" className="bm-pan-edge bm-pan-ahead" aria-label={t("Pan map right")} onClick={() => moveSideways(1)}><Icon name="chevron-right" size={16} /></button>}
      </div>
      {editable?.url !== undefined && <EditBookmark key={editable.id} node={editable} hidden={!editorOpen} onClose={closeEditor} />}
      {notice && <div className="bm-notice" role="alert">
        {notice === "private" ? t("Allow the extension in private mode to open this bookmark.") : t("Could not open this bookmark.")}
        {notice === "private" && <button type="button" onClick={() => void openPrivateSettings().catch(() => setNotice("open"))}>{t("Extension settings")}</button>}
      </div>}
    </div>
  );
}

export default function BookmarkMap() {
  const { settings } = useContext(UiContext);
  const [active, setActive] = useState(false);
  const dialog = useRef<NativeDialog>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { data, failed, reload } = useBookmarkTree(active);
  const close = () => {
    setActive(false);
    dialog.current?.close();
    trigger.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const element = dialog.current;
    if (active && !settings && element && !element.open) element.showModal();
    if (settings && active) close();
  }, [active, settings]);
  useEffect(() => {
    const element = dialog.current;
    if (!element || !active) return;
    const cancel = (event: Event) => { event.preventDefault(); close(); };
    element.addEventListener("cancel", cancel);
    return () => element.removeEventListener("cancel", cancel);
  }, [active]);
  return (
    <>
      <button type="button" ref={trigger} className="bm-trigger" aria-label={t("Bookmark map")} title={t("Bookmark map")}
        aria-controls={id} aria-expanded={active} onClick={() => { if (!settings) setActive(true); }}
        onPointerEnter={event => { if (!settings && event.pointerType === "mouse") setActive(true); }}>
        <Icon name="star" size="1em" />
      </button>
      {createPortal(
        <dialog id={id} className="bm-dialog" ref={dialog} aria-label={t("Bookmark map")}>
          <header className="bm-header">
            <h2><Icon name="star" size={17} />{t("Bookmark map")}</h2>
            <button type="button" aria-label={t("Close")} onClick={close}><Icon name="x" size={22} /></button>
          </header>
          {data && <BookmarkGraph data={data} dialog={dialog.current} active={active} close={close} />}
          {failed && <div className="bm-notice" role="alert">{t("Could not load bookmarks.")} <button type="button" onClick={reload}>{t("Try again")}</button></div>}
          {!data && !failed && active && <p className="bm-loading" role="status">{t("Loading bookmarks…")}</p>}
        </dialog>,
        document.body,
      )}
    </>
  );
}
