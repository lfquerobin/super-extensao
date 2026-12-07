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
import "./BookmarkMap.css";

type Patch = { title?: string; url?: string };
type NativeDialog = HTMLDialogElement & { open: boolean; close(): void; showModal(): void };
type GraphState = {
  data: BookmarkSnapshot;
  chosen: string;
  trail: string[];
  focusDepth: number;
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
        onFocus={() => graph.focus(node)} onPointerEnter={() => graph.focus(node)}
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

function Branch({ node, graph, depth }: { node: Bookmark; graph: GraphState; depth: number }) {
  const isFolder = node.url === undefined;
  const children = node.children || [];
  const disabled = Boolean(node.parentId && node.parentId !== graph.chosen && graph.trail.includes(node.parentId) && !graph.trail.includes(node.id));
  const [expanded, setExpanded] = useState(false);
  const [offset, setOffset] = useState(0);
  const tail = node.id === graph.chosen;
  const classes = depth === 1 ? "bm-first" : "bm-branch";
  const buttonClass = depth === 1 ? "bm-node bm-major" : "bm-node";
  const expand = (target: HTMLButtonElement) => {
    graph.focus(node);
    if (children.length) {
      setOffset(target.offsetWidth * .08);
      setExpanded(true);
    }
  };
  return (
    <li ref={element => { element?.toggleAttribute("inert", disabled); }}
      className={classes}
      data-muted={disabled || undefined}
      data-behind={depth <= graph.focusDepth || undefined}
      data-ancestor-wire={depth < graph.focusDepth || undefined}
      data-expanded={expanded || undefined}
      style={{ "--bm-expansion": `${offset}px` } as React.CSSProperties}
      onPointerLeave={event => { if (!event.currentTarget.querySelector(":focus-visible")) setExpanded(false); }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(":hover")) setExpanded(false); }}>
      {isFolder ? (
        <button type="button" className={buttonClass} data-bookmark-id={node.id} data-selected={tail || undefined}
          aria-current={tail ? "location" : undefined} onClick={() => graph.activate(node)}
          onFocus={event => expand(event.currentTarget)} onPointerEnter={event => {
            if (event.pointerType === "mouse") expand(event.currentTarget);
          }}>
          <Icon name="folder" size={depth === 1 ? 15 : 13} /><span>{node.title || t("Unnamed folder")}</span>
          {depth === 1 && <Icon name="chevron-right" size={13} />}
        </button>
      ) : <BookmarkLink node={node} graph={graph} buttonClass={buttonClass} />}
      {!!children.length && <ul className="bm-descendants">
        {children.map(child => <Branch key={child.id} node={child} graph={graph} depth={depth + 1} />)}
      </ul>}
      {isFolder && !children.length && tail && <span className="bm-empty">{t("Empty folder")}</span>}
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

function BookmarkGraph({ data, dialog, active, close }: {
  data: BookmarkSnapshot; dialog: HTMLDialogElement | null; active: boolean; close(): void;
}) {
  const [selected, setSelected] = useState(data.root.id);
  const [focusId, setFocusId] = useState(data.root.id);
  const [editId, setEditId] = useState<string>();
  const [editorOpen, setEditorOpen] = useState(false);
  const [notice, setNotice] = useState<"private" | "open" | undefined>();
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const limits = useRef({ x: 0, left: 0, right: 0 });
  const hovered = useRef<string>();
  const edgeTimer = useRef<ReturnType<typeof setTimeout>>();
  const top = data.root.id;
  const chosen = data.nodes.has(selected) ? selected : top;
  const trail = useMemo(() => pathTo(data, chosen), [data, chosen]);
  const focusDepth = Math.max(0, pathTo(data, focusId).length - 1);
  const editable = editId === undefined ? undefined : data.nodes.get(editId);

  const focusButton = (id: string) => canvas.current?.querySelector<HTMLButtonElement>(`[data-bookmark-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  const enter = (id: string, focusButtonToo = false) => {
    clearTimeout(edgeTimer.current);
    setSelected(id);
    setFocusId(id);
    setNotice(undefined);
    if (focusButtonToo) focusButton(id);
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
    data, chosen, trail, focusDepth, activate,
    focus: node => {
      if (hovered.current === node.id) return;
      hovered.current = node.id;
      setFocusId(node.id);
    },
    edit: node => { setNotice(undefined); setEditId(node.id); setEditorOpen(true); },
  };

  useLayoutEffect(() => {
    const frame = viewport.current;
    const element = canvas.current;
    if (!active || !frame || !element) return;
    const position = () => {
      const width = frame.clientWidth;
      const mapWidth = element.offsetWidth;
      const height = element.offsetHeight;
      if (!width || !mapWidth || !height) return;
      const margin = Math.min(16, width * .035);
      const fit = (width - margin * 2) / mapWidth;
      const folderZoom = 1.045;
      const scale = Math.min(1, fit / folderZoom) * (chosen === top ? 1 : folderZoom);
      const left = margin;
      const right = Math.max(left, width - mapWidth * scale - margin);
      const focusButton = element.querySelector(`[data-bookmark-id="${CSS.escape(chosen)}"]`);
      const bounds = focusButton?.getBoundingClientRect();
      const whole = element.getBoundingClientRect();
      const currentScale = whole.width > 0 ? whole.width / mapWidth : 1;
      const localX = bounds ? (bounds.left - whole.left + bounds.width / 2) / currentScale : 0;
      const wanted = chosen === top ? (left + right) / 2 : width * .54 - localX * scale;
      const x = Math.max(left, Math.min(right, wanted));
      limits.current = { x, left, right };
      element.style.setProperty("--bm-fit", scale.toFixed(4));
      element.style.setProperty("--bm-x", x.toFixed(1) + "px");
      element.style.removeProperty("--bm-pan-x");
      element.style.removeProperty("--bm-pan-y");
      frame.style.height = Math.ceil(height * scale + 58) + "px";
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(frame);
    observer.observe(element);
    return () => observer.disconnect();
  }, [active, chosen, top, data]);

  const available = (node: Bookmark | undefined) => (node?.children || []).filter(child => {
    const parent = child.parentId;
    return !parent || parent === chosen || !trail.includes(parent) || trail.includes(child.id);
  });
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
    if (!["ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft"].includes(key) || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    let node = data.nodes.get((event.target as HTMLElement).dataset.bookmarkId || "") ?? data.root;
    const parentOf = (value: Bookmark) => value.parentId ? data.nodes.get(value.parentId) : undefined;
    let parent = parentOf(node);
    let next: Bookmark | undefined;
    if (key === "ArrowLeft") next = parent;
    if (key === "ArrowRight") next = available(node)[0];
    if (key === "ArrowUp" && parent) {
      const siblings = available(parent);
      next = siblings[siblings.indexOf(node) - 1];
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
      setFocusId(next.id);
      focusButton(next.id);
    }
  };
  const pan = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse" || editorOpen || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const element = canvas.current;
    if (!element || (event.target as HTMLElement).closest(".bm-link-wrap")) return;
    const area = event.currentTarget.getBoundingClientRect();
    const { x, left, right } = limits.current;
    const horizontal = ((event.clientX - area.left) / area.width - .5) * -54;
    element.style.setProperty("--bm-pan-x", Math.max(left - x, Math.min(right - x, horizontal)) + "px");
    element.style.setProperty("--bm-pan-y", ((event.clientY - area.top) / area.height - .5) * -26 + "px");
  };

  useEffect(() => {
    if (!active || !dialog) return;
    dialog.addEventListener("keydown", onKey);
    return () => dialog.removeEventListener("keydown", onKey);
  }, [active, dialog, onKey]);
  useEffect(() => () => clearTimeout(edgeTimer.current), [active]);

  return (
    <div className="bm-layout" onPointerMove={pan} onPointerLeave={() => {
      hovered.current = undefined;
      const focused = document.activeElement as HTMLElement | null;
      setFocusId((canvas.current?.contains(focused) && focused?.dataset.bookmarkId) || chosen);
      canvas.current?.style.removeProperty("--bm-pan-x");
      canvas.current?.style.removeProperty("--bm-pan-y");
    }}>
      {chosen !== top && <button type="button" className="bm-home-edge" aria-label={t("Back to bookmark root")} title={t("Back to bookmark root") + " · R"}
        onClick={() => enter(top)} onPointerEnter={event => {
          if (event.pointerType === "mouse" && !editorOpen) edgeTimer.current = setTimeout(() => enter(top), 160);
        }} onPointerLeave={() => clearTimeout(edgeTimer.current)}><Icon name="chevrons-left" size={16} /></button>}
      <nav className="bm-trail" aria-label={t("Bookmark path")}>
        {trail.map(id => <button type="button" key={id} aria-current={id === chosen ? "location" : undefined} onClick={() => enter(id)}>
          {id === top ? t("Bookmark root") : data.nodes.get(id)?.title || t("Unnamed folder")}
        </button>)}
      </nav>
      <div className="bm-viewport" ref={viewport}>
        <div className="bm-canvas" ref={canvas} data-focus-wire={focusDepth > 0 || undefined}>
          <div className="bm-origin"><button type="button" data-bookmark-id={top} onClick={() => enter(top)}>{t("Bookmark root")}</button></div>
          <ul className="bm-branches">
            {(data.root.children || []).map(node => <Branch key={node.id} node={node} graph={graph} depth={1} />)}
            {!data.root.children?.length && <li className="bm-empty">{t("No bookmarks yet.")}</li>}
          </ul>
        </div>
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
