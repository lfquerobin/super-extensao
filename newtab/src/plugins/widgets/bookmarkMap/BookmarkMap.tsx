import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createAutoSave, AutoSave, AutoSaveState } from "../../../../../ui/autosave";
import { openModal } from "../../../../../ui/modal";
import { UiContext } from "../../../contexts/ui";
import { t } from "../../../locales/ui";
import { UiAsyncState, UiCheck, UiInput } from "../../../ui";
import { Icon } from "../../../views/shared";
import {
  Bookmark, BookmarkSnapshot, bookmarkFavicon, bookmarkUrl, createBookmarkItem, openBookmark, openBookmarkTabs, openPrivateSettings,
  BookmarkDrop, OrderMode, PrivateAccessRequired, canDragBookmark, canDropBookmark, folderOrder, moveBookmark,
  defaultMapAppearance, defaultPointerSensitivity, MapAppearance, readAutoOpen, readMapAppearance, readPointerSensitivity, removeBookmark, setAutoOpen, setFolderOrder, setMapAppearance, setPointerSensitivity, setPrivate, updateBookmark, useBookmarkTree,
} from "./browserBookmarks";
import { isAlongPreviewRows, isBetweenPreviewRows, isInPointerCorridor, isInPreviewApproach, isInPreviousColumnApproach, isNearWire, longColumnSize, mapLayout, pointerCameraOffset, Point, wirePath } from "./mapLayout";
import { AlbumBackdrop, SpotifyMapSettings, SpotifyMiniPlayer, useSpotifySettings } from "./SpotifyPlayer";
import { SpotifySettings } from "./spotify";
import "./BookmarkMap.css";

type Patch = { title?: string; url?: string };
type NativeDialog = HTMLDialogElement & { open: boolean; close(): void; showModal(): void };
type CameraPosition = { left: number; top: number };
type Drag = CameraPosition & { pointer: number; button: number; x: number; y: number; moved?: boolean };
type ItemTarget = BookmarkDrop & { trail?: boolean };
type ItemDrag = {
  id: string;
  pointer: number;
  x: number;
  y: number;
  active: boolean;
  capture: HTMLDivElement;
  hoverKey?: string;
  hoverTimer?: ReturnType<typeof setTimeout>;
};
type PointerPan = { x: number; y: number; request?: number; lastFrame?: number; elapsed?: number };
type WheelPan = { target: CameraPosition; base: CameraPosition; responseTime: number; request?: number; lastFrame?: number };
const mapZoom = 1.08;
const renderScrollStep = 160;
const renderMargin = 320;
const openWithoutConfirmation = 5;
type FolderOpening = { folder: Bookmark; ids: string[] };
type PendingLinkOpening = { id: string; backgroundTab: boolean; fromSearch: boolean };
type BookmarkCreation = { parent: Bookmark; kind: "bookmark" | "folder" };

type PrivacyDraft = { enabled: boolean; state: AutoSaveState<boolean>; writer: AutoSave<boolean> };
type GraphState = {
  privacy: (node: Bookmark) => { enabled: boolean; inherited: boolean; draft?: PrivacyDraft };
  setPrivacy: (id: string, enabled: boolean) => void;
  order: (id: string) => ReturnType<typeof folderOrder>;
  setOrder: (id: string, mode: OrderMode) => void;
  focusOrder: (id: string) => void;
  faviconRevision: number;
  target?: ItemTarget;
  folderMenuId?: string;
  closedLinkMenuId?: string;
  toggleFolderMenu: (node: Bookmark) => void;
  focus: (node: Bookmark) => void;
  activate: (node: Bookmark, backgroundTab?: boolean) => void;
  edit: (node: Bookmark) => void;
  add: (target: BookmarkCreation) => void;
  canRemove: (node: Bookmark) => boolean;
  requestRemoval: (node: Bookmark) => void;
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
      <button type="button" className="ui-button ui-button-secondary ui-button-compact" onClick={() => void writer.retry()}>{t("Try again")}</button>
    </span>
  );
  return <span role="status">{state.saving ? t("Saving bookmark…") : ""}</span>;
}

function EditBookmark({ node, hidden, onClose }: { node: Bookmark; hidden: boolean; onClose(): void }) {
  const [title, setTitle] = useState(node.title);
  const [url, setUrl] = useState(node.url ?? "");
  const titleInput = useRef<HTMLInputElement>(null);
  const activePatches = useRef<Patch>({});
  const titleWriter = useWriter<string>(async title => {
    await updateBookmark(node.id, { title });
    if (activePatches.current.title === title) delete activePatches.current.title;
  });
  const urlWriter = useWriter<string>(async url => {
    await updateBookmark(node.id, { url });
    if (activePatches.current.url === url) delete activePatches.current.url;
  });
  const validTitle = title.trim().length > 0 || title === node.title;
  const validUrl = bookmarkUrl(url);
  const editLabel = node.url === undefined ? t("Edit folder") : t("Edit bookmark");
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
    void titleWriter.writer.set(next);
  };
  const saveUrl = (value: string) => {
    const next = bookmarkUrl(value);
    setUrl(value);
    if (!next || next === (activePatches.current.url ?? node.url)) return;
    activePatches.current.url = next;
    void urlWriter.writer.set(next);
  };
  const finishOnEnter = async (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || !(event.target as HTMLElement).matches("input")) return;
    event.preventDefault();
    const editor = event.currentTarget;
    if (editor.querySelector('[aria-invalid="true"]')) return;
    await Promise.all([titleWriter.writer.flush(), urlWriter.writer.flush()]);
    if (editor.isConnected && !editor.hidden && !editor.querySelector('[aria-invalid="true"]')
      && !titleWriter.writer.error && !urlWriter.writer.error) onClose();
  };
  return (
    <section className="bm-editor ui-card" hidden={hidden} aria-label={editLabel} onKeyDown={finishOnEnter}>
      <header><strong className="ui-title">{editLabel}</strong><button type="button" className="bm-icon-button ui-button ui-button-secondary" aria-label={t("Close")} onClick={onClose}><Icon name="x" size={17} /></button></header>
      <label className="ui-field">{t("Name")}<input className="ui-control" ref={titleInput} value={title} aria-invalid={!validTitle} onChange={event => saveTitle(event.target.value)} /></label>
      {!validTitle && <span role="alert">{t("Enter a bookmark name.")}</span>}
      <SaveStatus slot={titleWriter} />
      {node.url !== undefined && <>
        <label className="ui-field">{t("Address")}<input className="ui-control" type="url" value={url} aria-invalid={!validUrl} onChange={event => saveUrl(event.target.value)} /></label>
        {!validUrl && <span role="alert">{t("Enter a valid address.")}</span>}
        <SaveStatus slot={urlWriter} />
      </>}
    </section>
  );
}

function bookmarkTitle(node: Bookmark) {
  return node.title || node.url || t("Unnamed folder");
}

function AddBookmarkItem({ target, inFlight, onClose, onCreated }: {
  target: BookmarkCreation; inFlight: React.MutableRefObject<boolean>; onClose(): void; onCreated(node: Bookmark): void;
}) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const validTitle = title.trim();
  const folder = target.kind === "folder";
  const validUrl = folder ? undefined : bookmarkUrl(url);
  const label = folder ? t("Add folder") : t("Add bookmark");

  useEffect(() => titleInput.current?.focus(), []);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    setAttempted(true);
    setFailed(false);
    if (!validTitle || (!folder && !validUrl)) {
      (validTitle ? urlInput : titleInput).current?.focus();
      return;
    }
    inFlight.current = true;
    setSaving(true);
    let created: Bookmark;
    try {
      created = await createBookmarkItem(target.parent.id, validTitle, validUrl);
    } catch {
      setSaving(false);
      setFailed(true);
      return;
    } finally {
      inFlight.current = false;
    }
    onCreated(created);
  };

  return <form className="bm-editor bm-add-bookmark ui-card" aria-label={label} noValidate onSubmit={submit}>
    <header><strong className="ui-title">{label}</strong>
      <button type="button" className="bm-icon-button ui-button ui-button-secondary" disabled={saving} aria-label={t("Close")} onClick={onClose}><Icon name="x" size={17} /></button>
    </header>
    <small>{bookmarkTitle(target.parent)}</small>
    <label className="ui-field">{t("Name")}<input className="ui-control" ref={titleInput} value={title} required disabled={saving}
      aria-invalid={attempted && !validTitle} onChange={event => setTitle(event.target.value)} /></label>
    {attempted && !validTitle && <span role="alert">{folder ? t("Enter a folder name.") : t("Enter a bookmark name.")}</span>}
    {!folder && <>
      <label className="ui-field">{t("Address")}<input className="ui-control" ref={urlInput} type="url" value={url} placeholder="https://" required disabled={saving}
        aria-invalid={attempted && !validUrl} onChange={event => setUrl(event.target.value)} /></label>
      {attempted && !validUrl && <span role="alert">{t("Enter a valid address.")}</span>}
    </>}
    {failed && <span role="alert">{folder ? t("Could not add this folder.") : t("Could not add this bookmark.")}</span>}
    {saving && <span role="status">{folder ? t("Saving folder…") : t("Saving bookmark…")}</span>}
    <button type="submit" className="ui-button ui-button-primary" disabled={saving}>{label}</button>
  </form>;
}

function normalizeSearch(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function preventMiddleAutoScroll(event: React.MouseEvent) {
  if (event.button === 1) event.preventDefault();
}

function BookmarkRedirect({ onEscape }: { onEscape?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = useId();
  useLayoutEffect(() => openModal(dialog.current!, () => {}), []);
  return <dialog ref={dialog} className="bm-redirect" aria-labelledby={label}
    onKeyDownCapture={event => { if (event.key === "Escape") onEscape?.(); }}>
    <span className="bm-redirect-spinner" aria-hidden="true" />
    <span id={label} role="status">{t("Redirecting…")}</span>
  </dialog>;
}

function ConfirmOpenFolder({ opening, onCancel, onConfirm }: {
  opening: FolderOpening; onCancel(): void; onConfirm(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dismiss = useRef(onCancel);
  dismiss.current = onCancel;
  const titleId = useId();
  const detailId = useId();
  useLayoutEffect(() => openModal(dialog.current!, () => dismiss.current()), []);

  return (
    <dialog ref={dialog} className="ui-confirmation" aria-labelledby={titleId} aria-describedby={detailId}>
      <h2 id={titleId} className="ui-title">{t("Open all bookmarks?")}</h2>
      <p id={detailId}>
        <strong>{bookmarkTitle(opening.folder)}</strong>{"\n"}
        {t("Open {count} bookmarks from this folder?").replace("{count}", String(opening.ids.length))}
      </p>
      <div className="ui-actions ui-actions-end">
        <button type="button" className="ui-button ui-button-secondary" onClick={onCancel}>{t("Cancel")}</button>
        <button type="button" className="ui-button ui-button-primary" onClick={onConfirm}>{t("Open tabs")}</button>
      </div>
    </dialog>
  );
}

function RemoveBookmark({ node, onCancel, onRemoved }: {
  node: Bookmark; onCancel(): void; onRemoved(): void;
}) {
  const dialog = useRef<NativeDialog>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const titleId = useId();
  const descriptionId = useId();
  const folder = node.url === undefined;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    cancelButton.current?.focus();
  }, []);

  const cancel = () => {
    if (inFlight.current) return;
    dialog.current?.close();
    onCancel();
  };
  useEffect(() => {
    const element = dialog.current;
    const onNativeCancel = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    element?.addEventListener("cancel", onNativeCancel);
    return () => element?.removeEventListener("cancel", onNativeCancel);
  }, [onCancel]);
  const confirm = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFailed(false);
    try {
      await removeBookmark(node);
    } catch {
      inFlight.current = false;
      setSaving(false);
      setFailed(true);
      return;
    }
    dialog.current?.close();
    onRemoved();
  };

  return (
    <dialog ref={dialog} className="bm-editor bm-remove-bookmark ui-confirmation" role="alertdialog"
      aria-labelledby={titleId} aria-describedby={descriptionId}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }}>
      <strong className="ui-title" id={titleId}>{folder ? t("Remove folder?") : t("Remove bookmark?")}</strong>
      <p id={descriptionId}>
        <strong>{bookmarkTitle(node)}</strong>
        {folder ? t("The folder and all its contents will be removed.") : t("This bookmark will be removed.")}
      </p>
      {failed && <span role="alert">{folder ? t("Could not remove this folder.") : t("Could not remove this bookmark.")}</span>}
      {saving && <span role="status">{t("Removing…")}</span>}
      <div className="bm-remove-actions ui-actions ui-actions-end">
        <button ref={cancelButton} type="button" className="ui-button ui-button-secondary" disabled={saving} onClick={cancel}>{t("Cancel")}</button>
        <button type="button" className="ui-button ui-button-danger" disabled={saving} onClick={() => void confirm()}>
          {folder ? t("Remove folder") : t("Remove bookmark")}
        </button>
      </div>
    </dialog>
  );
}

function BookmarkTools({ node, graph }: { node: Bookmark; graph: GraphState }) {
  const { enabled, inherited, draft } = graph.privacy(node);
  const folder = node.url === undefined;
  const label = folder ? t("Open all in private tabs") : t("Open in private tab");
  const inheritedLabel = t("Required by a parent folder");
  const ordering = folder && !node.unmodifiable ? graph.order(node.id) : undefined;
  const orderHint = useId();
  return (
    <span className={`bm-node-tools ${folder ? "bm-folder-tools" : "bm-link-tools"}`} data-tools-for={node.id}>
      <label title={inherited ? inheritedLabel : undefined}>
        <input type="checkbox" checked={enabled} disabled={inherited}
          aria-label={inherited ? `${label} · ${inheritedLabel}` : label}
          onChange={event => graph.setPrivacy(node.id, event.target.checked)} />
        <span className="bm-switch" aria-hidden="true" />{label}
      </label>
      {!node.unmodifiable && <button type="button" aria-label={`${t("Edit")} ${bookmarkTitle(node)}`} onClick={() => graph.edit(node)}>
        <Icon name="edit-2" size={12} />{t("Edit")}
      </button>}
      {folder && !node.unmodifiable && <>
        <button type="button" onClick={() => graph.add({ parent: node, kind: "bookmark" })}>
          <Icon name="plus" size={12} />{t("Add bookmark")}
        </button>
        <button type="button" onClick={() => graph.add({ parent: node, kind: "folder" })}>
          <Icon name="folder-plus" size={12} />{t("Add folder")}
        </button>
      </>}
      {graph.canRemove(node) && <button type="button" onClick={() => graph.requestRemoval(node)}>
        <Icon name="trash-2" size={12} />{folder ? t("Remove folder") : t("Remove bookmark")}
      </button>}
      {ordering && <label className="bm-order">
        <span className="bm-order-icon" aria-hidden="true"><Icon name="list" size={12} /></span>
        <span>{t("Sort order")}</span>
        <select value={ordering.mode} disabled={!!ordering.inherited} onFocus={() => graph.focusOrder(node.id)}
          aria-describedby={ordering.inherited ? orderHint : undefined}
          onChange={event => graph.setOrder(node.id, event.currentTarget.value as OrderMode)}>
          <option value="manual">{t("Manual")}</option>
          <option value="folder">{t("A–Z in this folder")}</option>
          <option value="recursive">{t("A–Z with subfolders")}</option>
        </select>
        {ordering.inherited && <small id={orderHint}>{t("Sort order inherited from")} «{bookmarkTitle(ordering.inherited)}»</small>}
      </label>}
      {draft && (folder ? <span className="bm-folder-tools-status"><SaveStatus slot={draft} /></span> : <SaveStatus slot={draft} />)}
    </span>
  );
}

function BookmarkFavicon({ url, revision }: { url: string; revision: number }) {
  const icon = bookmarkFavicon(url, revision);
  const [failedUrl, setFailedUrl] = useState<string>();
  if (!icon || failedUrl === icon) return <Icon name="globe" size={15} />;
  return <img className="bm-favicon" src={icon} alt="" width={15} height={15} loading="lazy"
    decoding="async" draggable={false} onError={() => setFailedUrl(icon)} />;
}

function BookmarkLink({ node, graph, buttonClass }: { node: Bookmark; graph: GraphState; buttonClass: string }) {
  const { enabled } = graph.privacy(node);
  const title = bookmarkTitle(node);
  return (
    <span className="bm-link-wrap">
      <button type="button" className={buttonClass + " bm-link"} data-bookmark-id={node.id}
        aria-label={enabled ? `${title} · ${t("Open in private tab")}` : title}
        title={title}
        onFocus={() => graph.focus(node)}
        onMouseDown={preventMiddleAutoScroll}
        onClick={() => graph.activate(node)}
        onAuxClick={event => { if (event.button === 1) graph.activate(node, true); }}>
        <BookmarkFavicon url={node.url!} revision={graph.faviconRevision} /><span>{title}</span><Icon name={enabled ? "shield" : "arrow-up-right"} size={12} />
      </button>
      <BookmarkTools node={node} graph={graph} />
    </span>
  );
}

function FolderMenuToggle({ node, graph }: { node: Bookmark; graph: GraphState }) {
  const open = graph.folderMenuId === node.id;
  return <button type="button" className="bm-folder-menu" data-folder-menu-for={node.id}
    aria-label={`${open ? t("Close folder actions") : t("Folder actions")} · ${bookmarkTitle(node)}`}
    aria-expanded={open} onFocus={() => graph.focus(node)}
    onClick={() => graph.toggleFolderMenu(node)}>
    <Icon name={open ? "x" : "chevron-left"} size={13} />
  </button>;
}

function Branch({ point, graph, expanded, foreground, hovered }: {
  point: Point; graph: GraphState; expanded: boolean; foreground: boolean; hovered: boolean;
}) {
  const { node, width, height, x, y } = point;
  const isFolder = node.url === undefined;
  const buttonClass = "bm-node bm-major";
  const target = graph.target;
  const drop = target?.referenceId === node.id ? target.side
    : target && !target.trail && !target.referenceId && target.parentId === node.id ? "inside" : undefined;
  return (
    <li className="bm-point" data-path={expanded || undefined} data-preview={foreground || undefined} data-hovered={hovered || undefined}
      data-menu-open={graph.folderMenuId === node.id || undefined} data-drop={drop}
      data-link-menu-closed={graph.closedLinkMenuId === node.id || undefined}
      style={{ left: x, top: y - height / 2, width, height }}>
      {isFolder ? <>
        <button type="button" className={buttonClass} data-bookmark-id={node.id}
          title={bookmarkTitle(node)} aria-expanded={node.children?.length ? expanded : undefined}
          onClick={() => graph.activate(node)}
          onMouseDown={preventMiddleAutoScroll}
          onAuxClick={event => { if (event.button === 1) graph.activate(node, true); }}
          onFocus={() => graph.focus(node)}>
          <Icon name="folder" size={15} /><span>{bookmarkTitle(node)}</span>
          <Icon name="chevron-right" size={13} />
        </button>
        <FolderMenuToggle node={node} graph={graph} />
        <BookmarkTools node={node} graph={graph} />
      </> : <BookmarkLink node={node} graph={graph} buttonClass={buttonClass} />}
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

function hasFocusedOrder(ancestor: HTMLElement | null) {
  const focused = ancestor?.ownerDocument.activeElement;
  return !!focused?.matches(".bm-order select") && !!ancestor?.contains(focused);
}

function BookmarkGraph({ data, dialog, active, close, reload, loadFailed, isCurrent, faviconRevision, initialSearchOpen, pointerSensitivity, spotify, onSpotifyArtwork, openMapSettings }: {
  data: BookmarkSnapshot; dialog: HTMLDialogElement | null; active: boolean; close(): void; reload(): void;
  loadFailed: boolean;
  isCurrent(snapshot: BookmarkSnapshot): boolean;
  initialSearchOpen: boolean;
  faviconRevision: number;
  pointerSensitivity: number;
  spotify?: SpotifySettings;
  onSpotifyArtwork(src?: string): void;
  openMapSettings(): void;
}) {
  const [selected, setSelected] = useState(data.root.id);
  const [hoveredId, setHoveredId] = useState<string>();
  const [folderMenuId, setFolderMenuId] = useState<string>();
  const [closedLinkMenuId, setClosedLinkMenuId] = useState<string>();
  const [focusId, setFocusId] = useState(data.root.id);
  const [editId, setEditId] = useState<string>();
  const [editorOpen, setEditorOpen] = useState(false);
  const [addTarget, setAddTarget] = useState<BookmarkCreation>();
  const [removeNode, setRemoveNode] = useState<Bookmark>();
  const [folderOpening, setFolderOpening] = useState<FolderOpening>();
  const openingFolder = useRef(false);
  const [redirecting, setRedirecting] = useState<"opening" | "leaving">();
  const redirectInProgress = useRef<symbol>();
  const pendingLinkOpening = useRef<PendingLinkOpening>();
  const [query, setQuery] = useState<string | undefined>(initialSearchOpen ? "" : undefined);
  const [resultIndex, setResultIndex] = useState(0);
  const [notice, setNotice] = useState<"private" | "open" | "openFolder" | "emptyFolder" | "saving" | "saveError" | "refresh" | undefined>();
  const [organizing, setOrganizing] = useState(false);
  const [organizeFailure, setOrganizeFailure] = useState<() => void>();
  const organizationWrite = useRef(false);
  const pendingOrders = useRef(new Map<string, () => Promise<unknown>>());
  const [draggedId, setDraggedId] = useState<string>();
  const [dropTarget, setDropTarget] = useState<ItemTarget>();
  const itemDrag = useRef<ItemDrag>();
  const suppressItemClick = useRef(false);
  const suppressMiddleClick = useRef(false);
  const lastDropPointer = useRef<{ x: number; y: number }>();
  const droppedFocus = useRef<{ id: string; snapshot: BookmarkSnapshot }>();
  const [privacyDrafts, setPrivacyDrafts] = useState<Record<string, PrivacyDraft>>({});
  const privacyWriters = useRef(new Map<string, AutoSave<boolean>>());
  const [size, setSize] = useState({ width: 960, height: 620, centerY: 310 });
  const [renderWindow, setRenderWindow] = useState<{ folderId: string; top: number }>();
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchReturnFocus = useRef<HTMLElement | null>(null);
  const restoreSearchFocus = useRef(false);
  const selectedResult = useRef<HTMLLIElement>(null);
  const resultsId = useId();
  const drag = useRef<Drag>();
  const pointerPan = useRef<PointerPan>();
  const pointerSensitivityRef = useRef(pointerSensitivity);
  const manualOffset = useRef<CameraPosition>({ left: 0, top: 0 });
  const wheelPan = useRef<WheelPan>();
  const hoverAnchor = useRef<{ id: string; x: number; y: number }>();
  const lastOrigin = useRef<{ left: number; top: number }>();
  const cameraTarget = useRef<{ id: string; center: boolean; focus?: boolean }>();
  const addedItem = useRef<string>();
  const creatingItem = useRef(false);
  const top = data.root.id;
  const chosen = data.nodes.has(selected) ? selected : top;
  const trail = useMemo(() => pathTo(data, chosen), [data, chosen]);
  const currentRoot = data.nodes.get(chosen) ?? data.root;
  const originLabel = chosen === top ? t("Bookmark root") : bookmarkTitle(currentRoot);
  const hoveredNode = hoveredId === undefined ? undefined : data.nodes.get(hoveredId);
  const previewId = hoveredNode?.children?.length ? hoveredId : hoveredNode?.parentId;
  const preview = useMemo(() => {
    const path = previewId ? pathTo(data, previewId) : [];
    const index = path.indexOf(chosen);
    return new Set(index < 0 ? [] : path.slice(index + 1));
  }, [data, chosen, previewId]);
  const measureTitle = useMemo(() => {
    const context = document.createElement("canvas").getContext("2d");
    if (context) context.font = "13px system-ui, sans-serif";
    const widths = new Map<string, number>();
    return (title: string) => {
      const cached = widths.get(title);
      if (cached !== undefined) return cached;
      const width = context?.measureText(title).width ?? title.length * 13;
      widths.set(title, width);
      return width;
    };
  }, [data]);
  const scene = useMemo(() => mapLayout(currentRoot, {
    width: size.width / mapZoom,
    height: size.height / mapZoom,
    centerY: size.centerY / mapZoom,
  }, Math.max(66, Math.ceil(measureTitle(originLabel)) + 24),
  node => measureTitle(bookmarkTitle(node)), preview), [currentRoot, size, originLabel, measureTitle, preview]);
  const marginX = Math.round(size.width * .4);
  const marginY = Math.round(size.height * .4);
  const rootScrollTop = marginY + scene.origin.y * mapZoom - size.centerY;
  const visiblePoints = useMemo(() => new Map(scene.points.map(point => [point.node.id, point])), [scene]);
  const hasLongColumn = scene.wires.some(wire => wire.children.length > longColumnSize);
  const windowTop = renderWindow?.folderId === chosen ? renderWindow.top : rootScrollTop;
  const renderedColumns = useMemo(() => {
    const min = (windowTop - marginY - renderMargin) / mapZoom;
    const max = (windowTop - marginY + size.height + renderScrollStep + renderMargin) / mapZoom;
    // Keep interactive rows mounted as the camera moves away from them.
    return scene.wires.map(({ children }) => children.length <= longColumnSize ? children : children.filter(
      ({ node, y }) => (y >= min && y <= max) || node.id === focusId || node.id === hoveredId
        || node.id === draggedId || node.id === dropTarget?.parentId || preview.has(node.id),
    ));
  }, [scene.wires, windowTop, marginY, size.height, focusId, hoveredId, draggedId, dropTarget?.parentId, preview]);
  const syncRenderWindow = (frame: HTMLDivElement) => {
    if (!hasLongColumn) return;
    const top = Math.floor(frame.scrollTop / renderScrollStep) * renderScrollStep;
    setRenderWindow(current => current?.folderId === chosen && current.top === top ? current : { folderId: chosen, top });
  };
  const foreground = previewId && preview.has(previewId) ? previewId : undefined;
  const editable = editId === undefined ? undefined : data.nodes.get(editId);
  const searching = query !== undefined;
  const searchIndex = useMemo(() => Array.from(data.nodes.values())
    .filter(node => node.id !== top)
    .sort((a, b) => Number(a.url === undefined) - Number(b.url === undefined))
    .map(node => ({
      node,
      text: normalizeSearch(`${bookmarkTitle(node)} ${node.url ?? ""}`),
    })), [data, top]);
  const results = useMemo(() => {
    const text = normalizeSearch(query?.trim() ?? "");
    if (!text) return [];
    const terms = text.split(/\s+/);
    return searchIndex.filter(entry => terms.every(term => entry.text.includes(term)));
  }, [query, searchIndex]);
  const selectedIndex = Math.min(resultIndex, results.length - 1);
  const resultId = (index: number) => `${resultsId}-${index}`;

  useEffect(() => {
    setNotice(current => current === "refresh" ? undefined : current);
  }, [data]);

  useEffect(() => {
    setPrivacyDrafts(current => {
      const settled = Object.keys(current).filter(id => {
        const { enabled, state } = current[id];
        return !state.saving && !state.error && enabled === data.privateIds.has(id);
      });
      if (!settled.length) return current;
      const remaining = { ...current };
      for (const id of settled) delete remaining[id];
      return remaining;
    });
  }, [data.privateIds, privacyDrafts]);

  useEffect(() => {
    if (notice !== "saving") return;
    const drafts = Object.values(privacyDrafts);
    if (!drafts.some(draft => draft.state.saving)) {
      setNotice(drafts.some(draft => draft.state.error) ? "saveError" : undefined);
    }
  }, [notice, privacyDrafts]);

  const setPrivacy = (id: string, enabled: boolean) => {
    let writer = privacyWriters.current.get(id);
    if (!writer) {
      const autosave: AutoSave<boolean> = createAutoSave<boolean>({
        write: value => setPrivate(id, value),
        onState: state => setPrivacyDrafts(current => ({
          ...current, [id]: { ...current[id], state, writer: autosave },
        })),
      });
      privacyWriters.current.set(id, autosave);
      writer = autosave;
    }
    const slot = { enabled, writer, state: { saving: true, error: null } };
    setPrivacyDrafts(current => ({ ...current, [id]: slot }));
    setNotice(undefined);
    void writer.set(enabled);
  };

  const storedPrivateRule = (id: string) => data.privateIds.has(id);
  const privateRule = (id: string) => privacyDrafts[id]?.enabled ?? storedPrivateRule(id);
  const privacy = (node: Bookmark) => {
    const inherited = pathTo(data, node.id).slice(0, -1).some(privateRule);
    return { enabled: inherited || privateRule(node.id), inherited, draft: privacyDrafts[node.id] };
  };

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
    manualOffset.current = { left: 0, top: 0 };
    const behavior = animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto";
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

  const startSearch = () => {
    pendingLinkOpening.current = undefined;
    setHoveredId(undefined);
    searchReturnFocus.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setResultIndex(0);
  };
  const closeSearch = (restoreFocus = true) => {
    if (pendingLinkOpening.current?.fromSearch) pendingLinkOpening.current = undefined;
    restoreSearchFocus.current = restoreFocus;
    setQuery(undefined);
  };

  const finishRedirect = useCallback(() => {
    redirectInProgress.current = undefined;
    setRedirecting(undefined);
  }, []);
  useEffect(() => {
    const page = dialog?.ownerDocument.defaultView;
    if (!active || !page) return;
    const restorePage = (event: PageTransitionEvent) => {
      if (event.persisted) finishRedirect();
    };
    page.addEventListener("pagehide", finishRedirect);
    page.addEventListener("pageshow", restorePage);
    return () => {
      page.removeEventListener("pagehide", finishRedirect);
      page.removeEventListener("pageshow", restorePage);
    };
  }, [active, dialog, finishRedirect]);

  useLayoutEffect(() => {
    if (redirecting) return;
    if (searching) {
      searchInput.current?.focus();
      const end = searchInput.current?.value.length ?? 0;
      searchInput.current?.setSelectionRange(end, end);
    } else if (restoreSearchFocus.current) {
      restoreSearchFocus.current = false;
      const previous = searchReturnFocus.current;
      (previous?.isConnected ? previous : searchButton.current)?.focus({ preventScroll: true });
    }
  }, [searching, redirecting]);
  useLayoutEffect(() => {
    selectedResult.current?.scrollIntoView?.({ block: "nearest" });
  }, [selectedIndex, results]);

  const buttonFor = (id: string) => canvas.current?.querySelector<HTMLButtonElement>(`[data-bookmark-id="${CSS.escape(id)}"]`);
  const menuHasFocusedOrder = () => hasFocusedOrder(canvas.current?.querySelector("[data-menu-open]") ?? null);
  useLayoutEffect(() => {
    const focus = droppedFocus.current;
    if (!focus || (active && focus.snapshot === data)) return;
    droppedFocus.current = undefined;
    if (active && document.activeElement === document.body) buttonFor(focus.id)?.focus({ preventScroll: true });
  }, [active, data]);
  useLayoutEffect(() => {
    if (!active || draggedId) return;
    const menu = canvas.current?.querySelector<HTMLElement>(folderMenuId !== undefined
      ? "[data-menu-open] > .bm-folder-tools"
      : hoveredId !== undefined
        ? ".bm-point[data-hovered]:not([data-link-menu-closed]) .bm-link-tools"
        : ".bm-point:has(:focus-visible):not([data-link-menu-closed]) .bm-link-tools");
    if (!menu?.dataset.toolsFor) return;
    const bounds = menu.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const covered: HTMLElement[] = [];
    for (const id of pathTo(data, menu.dataset.toolsFor).slice(0, -1)) {
      const button = buttonFor(id);
      const point = button?.closest<HTMLElement>(".bm-point[data-path], .bm-origin[data-folder]");
      if (!button || !point) continue;
      const row = button.getBoundingClientRect();
      if (row.left < bounds.right && row.right > bounds.left && row.top < bounds.bottom && row.bottom > bounds.top) {
        point.setAttribute("data-menu-covered", "");
        covered.push(point);
      }
    }
    return () => covered.forEach(point => point.removeAttribute("data-menu-covered"));
  }, [active, data, draggedId, focusId, folderMenuId, closedLinkMenuId, hoveredId, renderedColumns]);
  const moveTo = (id: string, center: boolean) => {
    const frame = viewport.current;
    const button = buttonFor(id);
    if (!frame || !button) return;
    if (id === chosen && center) {
      centerCamera((currentRoot.children?.length ?? 0) <= longColumnSize);
      return;
    }
    const behavior = center && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto";
    const visible = frame.getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    const margin = 16;
    const reveal = (start: number, end: number, scroll: number, extent: number) => {
      if (start < scroll + margin) return start - margin;
      if (end > scroll + extent - margin) return end - extent + margin;
      return scroll;
    };
    const left = reveal(bounds.left - visible.left + frame.scrollLeft, bounds.right - visible.left + frame.scrollLeft,
      frame.scrollLeft, visible.width);
    const y = reveal(bounds.top - visible.top + frame.scrollTop, bounds.bottom - visible.top + frame.scrollTop,
      frame.scrollTop, visible.height);
    const boundedLeft = Math.max(0, Math.min(left, frame.scrollWidth - frame.clientWidth));
    const boundedTop = Math.max(0, Math.min(y, frame.scrollHeight - frame.clientHeight));
    if (boundedLeft !== frame.scrollLeft || boundedTop !== frame.scrollTop) {
      resetCameraPan();
      frame.scrollTo({ left: boundedLeft, top: boundedTop, behavior });
    }
  };
  const focusButton = (id: string) => {
    const button = buttonFor(id);
    if (!button && visiblePoints.has(id) && id !== focusId) {
      cameraTarget.current = { id, center: false };
      setFocusId(id);
      return;
    }
    button?.focus({ preventScroll: true });
    moveTo(id, false);
  };
  const enter = (id: string, focusButtonToo = false) => {
    pendingLinkOpening.current = undefined;
    resetCameraPan();
    if (id !== chosen) {
      setRenderWindow(undefined);
      setFolderMenuId(undefined);
    }
    setHoveredId(undefined);
    setClosedLinkMenuId(undefined);
    cameraTarget.current = { id, center: true, focus: focusButtonToo };
    if (id === chosen && id === focusId) {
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
  const closeAddItem = () => {
    if (!addTarget || creatingItem.current) return;
    setAddTarget(undefined);
    focusButton(addTarget.parent.id);
  };
  const openingBlocker = (path: readonly string[]) => {
    if (path.some(id => privacyDrafts[id]?.state.error)) return "saveError";
    if (path.some(id => privacyDrafts[id]?.state.saving)) return "saving";
    if (!isCurrent(data)) return "refresh";
  };
  const openFolder = ({ folder, ids }: FolderOpening) => {
    if (openingFolder.current) return;
    const links = ids.flatMap(id => {
      const node = data.nodes.get(id);
      if (!node?.url || node.parentId !== folder.id || !bookmarkUrl(node.url)) return [];
      return [{ url: node.url, path: pathTo(data, id) }];
    });
    if (!links.length) { setNotice("emptyFolder"); return; }
    const blocker = openingBlocker(links.flatMap(link => link.path));
    if (blocker) { setNotice(blocker); return; }

    setNotice(undefined);
    openingFolder.current = true;
    void openBookmarkTabs(links.map(({ url, path }) => ({ url, isPrivate: path.some(storedPrivateRule) })))
      .catch(error => setNotice(error instanceof PrivateAccessRequired ? "private" : "openFolder"))
      .finally(() => { openingFolder.current = false; });
  };
  const requestOpenFolder = (folder: Bookmark) => {
    if (folder.id === top || openingFolder.current || folderOpening || editorOpen || addTarget || removeNode) return;
    if (!isCurrent(data)) { setNotice("refresh"); return; }
    const ids = (folder.children ?? [])
      .filter(child => child.url !== undefined && bookmarkUrl(child.url))
      .map(child => child.id);
    const opening = { folder, ids };
    if (ids.length > openWithoutConfirmation) {
      resetCameraPan();
      setNotice(undefined);
      setFolderOpening(opening);
    } else {
      openFolder(opening);
    }
  };
  const activate = (node: Bookmark, backgroundTab = false, fromSearch = false) => {
    if (redirectInProgress.current) return;
    pendingLinkOpening.current = undefined;
    if (node.url === undefined) {
      if (fromSearch) closeSearch();
      if (backgroundTab) requestOpenFolder(node);
      else enter(node.id, true);
      return;
    }
    const path = pathTo(data, node.id);
    const blocker = openingBlocker(path);
    if (blocker) {
      setNotice(blocker);
      if (!loadFailed && blocker !== "saveError") {
        pendingLinkOpening.current = { id: node.id, backgroundTab, fromSearch };
      }
      return;
    }
    if (fromSearch) closeSearch();
    setNotice(undefined);
    const redirect = backgroundTab ? undefined : Symbol();
    if (redirect) {
      redirectInProgress.current = redirect;
      setRedirecting("opening");
      resetCameraPan();
    }
    void openBookmark(node.url, path.some(storedPrivateRule), backgroundTab)
      .then(navigatesCurrentTab => {
        if (!redirect || redirectInProgress.current !== redirect) return;
        if (navigatesCurrentTab) setRedirecting("leaving");
        else finishRedirect();
      })
      .catch(error => {
        if (redirect) {
          if (redirectInProgress.current !== redirect) return;
          finishRedirect();
        }
        setNotice(error instanceof PrivateAccessRequired ? "private" : "open");
      });
  };
  const openResult = (node: Bookmark) => activate(node, false, true);
  useEffect(() => {
    if (!active || loadFailed) {
      pendingLinkOpening.current = undefined;
      return;
    }
    const pending = pendingLinkOpening.current;
    if (!pending || !isCurrent(data)) return;
    const node = data.nodes.get(pending.id);
    if (node?.url === undefined) {
      pendingLinkOpening.current = undefined;
      setNotice("open");
      return;
    }
    activate(node, pending.backgroundTab, pending.fromSearch);
  }, [active, data, loadFailed, privacyDrafts]);
  const canRemove = (node: Bookmark) => node.id !== top && !data.permanentIds.has(node.id) && !node.unmodifiable;
  const organize = (write: () => Promise<unknown>, orderId?: string) => {
    if (organizationWrite.current) {
      if (orderId !== undefined) pendingOrders.current.set(orderId, write);
      return;
    }
    organizationWrite.current = true;
    setOrganizing(true);
    setOrganizeFailure(undefined);
    void write().catch(() => setOrganizeFailure(() => () => organize(write))).finally(() => {
      organizationWrite.current = false;
      const next = pendingOrders.current.entries().next();
      if (!next.done) {
        const [id, write] = next.value;
        pendingOrders.current.delete(id);
        organize(write, id);
        return;
      }
      setOrganizing(false);
      reload();
    });
  };
  const graph: GraphState = {
    privacy, setPrivacy, activate, canRemove, faviconRevision,
    order: id => folderOrder(data, id),
    setOrder: (id, mode) => organize(() => setFolderOrder(id, mode), id),
    focusOrder: id => {
      resetCameraPan();
      if (id !== chosen) setHoveredId(id);
    },
    target: dropTarget,
    folderMenuId, closedLinkMenuId,
    toggleFolderMenu: node => setFolderMenuId(current => current === node.id ? undefined : node.id),
    focus: node => setFocusId(node.id),
    edit: node => {
      if (addTarget) return;
      resetCameraPan();
      setNotice(undefined);
      setEditId(node.id);
      setEditorOpen(true);
    },
    add: target => {
      if (addTarget || editorOpen) return;
      resetCameraPan();
      setNotice(undefined);
      setAddTarget(target);
    },
    requestRemoval: node => {
      if (!canRemove(node) || addTarget || editorOpen || removeNode) return;
      resetCameraPan();
      setNotice(undefined);
      setRemoveNode(node);
    },
  };

  useLayoutEffect(() => {
    const frame = viewport.current;
    if (!active || !frame) return;
    let previousWidth = frame.clientWidth, previousHeight = frame.clientHeight;
    const resize = () => {
      const width = frame.clientWidth, height = frame.clientHeight;
      if (width !== previousWidth || height !== previousHeight) resetCameraPan();
      previousWidth = width;
      previousHeight = height;
      const centerY = Math.round((frame.ownerDocument.defaultView?.innerHeight || height) / 2 - frame.getBoundingClientRect().top);
      if (width && height) setSize(current => current.width === width && current.height === height && current.centerY === centerY
        ? current : { width, height, centerY });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [active, resetCameraPan]);

  useLayoutEffect(() => {
    if (!active) {
      lastOrigin.current = undefined;
      manualOffset.current = { left: 0, top: 0 };
      resetCameraPan();
      setHoveredId(undefined);
      setFolderMenuId(undefined);
      setClosedLinkMenuId(undefined);
      setQuery(undefined);
      setRemoveNode(undefined);
      setFolderOpening(undefined);
      return;
    }
    const frame = viewport.current;
    if (!frame) return;
    if (frame.clientWidth === size.width && frame.clientHeight === size.height) {
      const previous = lastOrigin.current;
      if (!previous || previous.left !== marginX || previous.top !== rootScrollTop) {
        resetCameraPan();
        if (previous?.left !== marginX) {
          frame.scrollLeft = previous ? frame.scrollLeft + marginX - previous.left : marginX;
        }
        if (previous?.top !== rootScrollTop) {
          frame.scrollTop = previous ? frame.scrollTop + rootScrollTop - previous.top : rootScrollTop;
        }
        lastOrigin.current = { left: marginX, top: rootScrollTop };
      }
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
    const added = addedItem.current;
    if (added && data.nodes.has(added)) {
      addedItem.current = undefined;
      if (visiblePoints.has(added)) focusButton(added);
    }
    syncRenderWindow(frame);
  }, [active, chosen, data, focusId, scene, marginX, rootScrollTop, size.width, size.height, visiblePoints, resetCameraPan]);

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || removeNode || folderOpening || redirectInProgress.current) return;
    const key = event.key;
    if (key === "Escape") {
      pendingLinkOpening.current = undefined;
      event.preventDefault();
      event.stopPropagation();
      if (itemDrag.current?.active) cancelItemDrag();
      else if (addTarget) closeAddItem();
      else if (editorOpen) closeEditor();
      else if (searching) closeSearch();
      else if (folderMenuId !== undefined) setFolderMenuId(undefined);
      else close();
      return;
    }
    const target = event.target as Element;
    const shortcut = key.toLowerCase();
    if (itemDrag.current?.active || target.closest?.("select, .bm-sensitivity-field input, .bm-map-appearance, .bm-spotify-settings, .bm-spotify") || event.ctrlKey || event.metaKey || event.altKey) return;
    if (editorOpen || addTarget) {
      if ((shortcut !== "r" && shortcut !== "f") || creatingItem.current
        || target.closest?.("input, textarea, [contenteditable]")) return;
      if (addTarget) closeAddItem();
      else closeEditor();
    }
    if (searching) {
      if (event.target !== searchInput.current) return;
      if (key === "Enter" && selectedIndex >= 0) {
        event.preventDefault();
        openResult(results[selectedIndex].node);
      }
      if ((key === "ArrowUp" || key === "ArrowDown") && results.length) {
        event.preventDefault();
        const step = key === "ArrowDown" ? 1 : -1;
        setResultIndex((selectedIndex + step + results.length) % results.length);
      }
      return;
    }
    if (shortcut === "r") {
      event.preventDefault();
      event.stopPropagation();
      enter(top, true);
      return;
    }
    if (shortcut === "f") {
      event.preventDefault();
      event.stopPropagation();
      startSearch();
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
    resetCameraPan();
    const id = (event.target as Element).closest<HTMLElement>("[data-bookmark-id]")?.dataset.bookmarkId;
    const child = id ? visiblePoints.get(id)?.node : undefined;
    const parent = (child?.parentId && data.nodes.get(child.parentId)) || currentRoot;
    const children = parent.children ?? [];
    const index = child ? children.findIndex(node => node.id === child.id) : -1;
    if (key === "ArrowLeft" && !child && currentRoot.parentId) {
      enter(currentRoot.parentId, true);
      return;
    }
    if (key === "ArrowRight" && child && child.url === undefined) {
      enter(child.id, true);
      return;
    }
    let next: Bookmark | undefined;
    if (key === "ArrowLeft" && child) next = parent;
    if (key === "ArrowUp" && child) next = children[index - 1] ?? parent;
    if (key === "ArrowDown" || (key === "ArrowRight" && !child)) next = children[index + 1];
    if (next) {
      if (next.id === focusId) {
        focusButton(next.id);
        return;
      }
      cameraTarget.current = { id: next.id, center: false };
      setFocusId(next.id);
    }
  };
  const cameraAtPointer = useCallback((frame: HTMLDivElement, x: number, y: number, reducedMotion: boolean): CameraPosition => {
    const bounds = frame.getBoundingClientRect();
    const rootX = (scene.origin.x + scene.origin.width / 2) * mapZoom;
    const pageHeight = frame.ownerDocument.defaultView?.innerHeight ?? bounds.bottom;
    const localX = Math.max(0, Math.min(bounds.width, x - bounds.left));
    const localY = Math.max(0, Math.min(pageHeight, y)) - bounds.top;
    const gain = pointerSensitivityRef.current / defaultPointerSensitivity * (reducedMotion ? .5 : 1);
    return {
      left: marginX + pointerCameraOffset(localX, bounds.width, rootX) * gain,
      top: rootScrollTop + pointerCameraOffset(localY, bounds.height, size.centerY) * gain,
    };
  }, [marginX, rootScrollTop, scene.origin, size.centerY]);

  const applyWheelPan = useCallback(function advance(frame: HTMLDivElement, motion: WheelPan, time: number) {
    const left = frame.scrollLeft, top = frame.scrollTop;
    const targetLeft = Math.min(motion.target.left, frame.scrollWidth - frame.clientWidth);
    const targetTop = Math.min(motion.target.top, frame.scrollHeight - frame.clientHeight);
    const dx = targetLeft - left;
    const dy = targetTop - top;
    const elapsed = motion.lastFrame === undefined ? 16 : Math.min(50, time - motion.lastFrame);
    const progress = 1 - Math.exp(-elapsed / motion.responseTime);
    const step = (delta: number) => Math.sign(delta) * Math.min(Math.abs(delta), Math.max(1, Math.abs(delta) * progress));
    frame.scrollTo({
      left: left + step(dx),
      top: top + step(dy),
      behavior: "auto",
    });
    if (frame.scrollLeft !== left) manualOffset.current.left = frame.scrollLeft - motion.base.left;
    if (frame.scrollTop !== top) manualOffset.current.top = frame.scrollTop - motion.base.top;
    if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) {
      wheelPan.current = undefined;
    } else {
      motion.lastFrame = time;
      motion.request = requestAnimationFrame(next => advance(frame, motion, next));
    }
  }, []);

  const startWheelPan = useCallback((event: WheelEvent) => {
    if (event.ctrlKey || event.defaultPrevented || !event.cancelable || drag.current || itemDrag.current) return;
    const frame = event.currentTarget as HTMLDivElement;
    const mode = event.deltaMode;
    const horizontal = event.shiftKey && event.deltaX === 0;
    const deltaX = (horizontal ? event.deltaY : event.deltaX) * (mode === 1 ? 40 : mode === 2 ? frame.clientWidth : 1);
    const deltaY = (horizontal ? 0 : event.deltaY) * (mode === 1 ? 40 : mode === 2 ? frame.clientHeight : 1);
    if (!deltaX && !deltaY) return;

    event.preventDefault();
    resetPointerPan();
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const base = cameraAtPointer(frame, event.clientX, event.clientY, reducedMotion);
    const responseTime = reducedMotion ? 28 : 55;
    const motion = wheelPan.current ?? { target: { left: frame.scrollLeft, top: frame.scrollTop }, base, responseTime };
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
    motion.responseTime = responseTime;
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

  const itemTargetAt = (event: React.PointerEvent<HTMLDivElement>): ItemTarget | undefined => {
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
    if (parent && visiblePoints.has(node.id)) {
      const bounds = button.getBoundingClientRect();
      const fraction = (event.clientY - bounds.top) / bounds.height;
      const edge = node.url === undefined ? .25 : .5;
      if (fraction < edge || fraction >= 1 - edge) {
        if (!data.permanentIds.has(node.id)) {
          return { parentId: parent.id, referenceId: node.id, side: fraction < edge ? "before" : "after" };
        }
        return;
      }
    }
    if (node.url === undefined) return { parentId: node.id };
  };

  const startItemDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    pendingLinkOpening.current = undefined;
    suppressItemClick.current = false;
    suppressMiddleClick.current = false;
    if (event.button !== 2 && folderMenuId !== undefined
      && !(event.target as Element).closest(".bm-folder-menu, [data-tools-for]")) setFolderMenuId(undefined);
    lastDropPointer.current = undefined;
    if (event.pointerType !== "mouse" || event.button !== 0 || organizationWrite.current || searching
      || editorOpen || addTarget || removeNode || folderOpening) return;
    const id = (event.target as Element).closest<HTMLButtonElement>(".bm-point button[data-bookmark-id]")?.dataset.bookmarkId;
    const node = data.nodes.get(id ?? "");
    if (!node || !canDragBookmark(data, node)) return;
    resetCameraPan();
    itemDrag.current = {
      id: node.id, pointer: event.pointerId, x: event.clientX, y: event.clientY, active: false, capture: event.currentTarget,
    };
  };

  const trackItemDrag = (event: React.PointerEvent<HTMLDivElement>) => {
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
      setFolderMenuId(undefined);
      resetCameraPan();
    }
    event.preventDefault();
    const candidate = itemTargetAt(event);
    const target = candidate && canDropBookmark(data, drag.id, candidate) ? candidate : undefined;
    setDropTarget(target);
    if (target?.referenceId && target.parentId !== chosen) setHoveredId(target.parentId);
    const hoverKey = target && !target.referenceId ? (target.trail ? "trail/" : "folder/") + target.parentId : undefined;
    if (drag.hoverKey === hoverKey) return;
    drag.hoverKey = hoverKey;
    clearTimeout(drag.hoverTimer);
    if (target && hoverKey) {
      drag.hoverTimer = setTimeout(() => {
        if (target.trail) {
          if (target.parentId !== chosen) enter(target.parentId);
        } else if (target.parentId !== chosen) {
          setHoveredId(target.parentId);
        }
      }, 450);
    }
  };

  const cancelItemDrag = (keepHover = false) => {
    const drag = itemDrag.current;
    if (!drag) return;
    itemDrag.current = undefined;
    clearTimeout(drag.hoverTimer);
    if (drag.active) {
      if (drag.capture.hasPointerCapture(drag.pointer)) drag.capture.releasePointerCapture(drag.pointer);
      setDraggedId(undefined);
      setDropTarget(undefined);
      if (!keepHover) setHoveredId(undefined);
    }
  };

  const finishItemDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = itemDrag.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const target = drag.active ? itemTargetAt(event) : undefined;
    const valid = target && canDropBookmark(data, drag.id, target);
    if (valid) lastDropPointer.current = { x: event.clientX, y: event.clientY };
    cancelItemDrag(valid);
    if (target && valid) {
      if (buttonFor(drag.id) === document.activeElement) droppedFocus.current = { id: drag.id, snapshot: data };
      if (!target.trail && target.parentId !== chosen) setHoveredId(target.parentId);
      organize(() => moveBookmark(drag.id, target));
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
    return () => clearTimeout(itemDrag.current?.hoverTimer);
  }, [active]);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (editorOpen || addTarget || event.pointerType !== "mouse" || (event.button !== 0 && event.button !== 1)) return;
    const middle = event.button === 1;
    const target = event.target as Element;
    if (target.closest("label, input, select, [data-tools-for]")
      || (target.closest("button") && (!middle || !target.closest("[data-bookmark-id]")))) return;
    if (middle) event.preventDefault();
    resetCameraPan();
    const frame = event.currentTarget;
    drag.current = {
      pointer: event.pointerId, button: event.button,
      x: event.clientX, y: event.clientY, left: frame.scrollLeft, top: frame.scrollTop,
    };
    if (!middle) {
      setHoveredId(undefined);
      frame.setPointerCapture(event.pointerId);
      frame.setAttribute("data-dragging", "");
    }
  };
  const toggleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if (editorOpen || addTarget || removeNode || folderOpening || itemDrag.current?.active) return;
    const trigger = (event.target as Element).closest<HTMLElement>("button[data-bookmark-id], .bm-folder-menu, [data-tools-for]");
    const id = trigger?.dataset.bookmarkId ?? trigger?.dataset.folderMenuFor ?? trigger?.dataset.toolsFor;
    const node = id === undefined ? undefined : data.nodes.get(id);
    if (!node || node.id === top) {
      setFolderMenuId(undefined);
      setClosedLinkMenuId(undefined);
      return;
    }
    event.preventDefault();
    resetCameraPan();
    if (node.url === undefined) {
      setClosedLinkMenuId(undefined);
      graph.toggleFolderMenu(node);
      return;
    }
    setFolderMenuId(undefined);
    const point = trigger?.closest(".bm-point");
    const open = closedLinkMenuId !== node.id && point?.matches("[data-hovered], :has(:focus-visible)");
    if (open && point?.querySelector(".bm-link-tools")?.contains(point.ownerDocument.activeElement)) {
      buttonFor(node.id)?.focus({ preventScroll: true });
    }
    setClosedLinkMenuId(open ? node.id : undefined);
    if (!open) setHoveredId(node.id);
  };
  const pan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (itemDrag.current || isAtLastDrop(event) || (organizationWrite.current && hasFocusedOrder(viewport.current))) return;
    const target = event.target as Element;
    const start = drag.current;
    const frame = event.currentTarget;
    if (start && start.pointer === event.pointerId) {
      if (start.button === 1 && !start.moved) {
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
        frame.setPointerCapture(event.pointerId);
        frame.setAttribute("data-dragging", "");
        suppressMiddleClick.current = true;
        setHoveredId(undefined);
      }
      frame.scrollLeft = start.left + start.x - event.clientX;
      frame.scrollTop = start.top + start.y - event.clientY;
      start.moved ||= event.clientX !== start.x || event.clientY !== start.y;
      if (start.moved) {
        const base = cameraAtPointer(frame, event.clientX, event.clientY, matchMedia("(prefers-reduced-motion: reduce)").matches);
        manualOffset.current = { left: frame.scrollLeft - base.left, top: frame.scrollTop - base.top };
      }
      return;
    }
    if (event.pointerType !== "mouse" || editorOpen || addTarget || removeNode || folderOpening) {
      resetCameraPan();
      return;
    }
    const tools = target.closest<HTMLElement>("[data-tools-for], [data-folder-menu-for]");
    const item = target.closest<HTMLButtonElement>("button[data-bookmark-id]");
    const id = item?.dataset.bookmarkId ?? tools?.dataset.toolsFor ?? tools?.dataset.folderMenuFor;
    let nextHover = hoveredId;
    let approachingMenu = false;
    if (id === chosen) nextHover = undefined;
    else if (id !== hoveredId) {
      const point = id === undefined ? undefined : visiblePoints.get(id);
      const hovered = hoveredId === undefined ? undefined : visiblePoints.get(hoveredId);
      const anchor = hoverAnchor.current;
      const hoverButton = hovered && buttonFor(hovered.node.id);
      const isChild = point && point.node.parentId === hoveredId;
      const isParent = id !== undefined && id === hovered?.node.parentId;
      const isSibling = point && point.node.parentId === hovered?.node.parentId;
      let approaching = false;
      if (hovered && hoverButton && anchor && anchor.id === hoveredId && !isChild && !isParent && !isSibling) {
        const pointer = { x: event.clientX, y: event.clientY };
        const margin = 6;
        const actions = ((hovered.node.url !== undefined && hoveredId !== closedLinkMenuId) || folderMenuId === hoveredId)
          ? hoverButton.parentElement?.querySelector<HTMLElement>(".bm-node-tools") : undefined;
        const actionBounds = actions?.getBoundingClientRect();
        if (actionBounds) {
          const onLeft = hovered.node.url === undefined;
          const padding = 12 * mapZoom;
          approaching = isInPointerCorridor(anchor, pointer, {
            nearX: onLeft ? actionBounds.right - padding : actionBounds.left + padding,
            farX: onLeft ? actionBounds.left : actionBounds.right,
            top: actionBounds.top, bottom: actionBounds.bottom,
          }, margin);
          approachingMenu = approaching && folderMenuId === hoveredId;
        }
        const canvasBounds = canvas.current?.getBoundingClientRect();
        if (!approaching && canvasBounds) {
          const toCanvas = ({ x, y }: { x: number; y: number }) => ({
            x: (x - canvasBounds.left) / mapZoom, y: (y - canvasBounds.top) / mapZoom,
          });
          const position = toCanvas(pointer);
          const tolerance = margin / mapZoom;
          const outgoing = scene.wires.find(wire => wire.parent === hovered);
          if (outgoing && pointer.x > anchor.x) {
            approaching = isInPreviewApproach(outgoing, toCanvas(anchor), position, tolerance) ||
              (position.x >= hovered.x + hovered.width && position.x <= outgoing.children[0].x &&
                isNearWire(outgoing, position.x, position.y, tolerance));
          }
          if (!approaching) {
            const incomingIndex = scene.wires.findIndex(wire => wire.parent.node.id === hovered.node.parentId);
            if (incomingIndex > 0) {
              const incoming = scene.wires[incomingIndex];
              const preceding = scene.wires[incomingIndex - 1];
              approaching = isBetweenPreviewRows(incoming, hovered, position) ||
                isAlongPreviewRows(incoming, hovered, position, tolerance) ||
                ((!point || !preceding.children.includes(point)) &&
                  isInPreviousColumnApproach(preceding, incoming.parent, hovered, toCanvas(anchor), position, tolerance));
            }
          }
        }
      }
      if (!approaching) nextHover = point?.node.id;
    }
    if (nextHover !== hoveredId) setHoveredId(nextHover);
    if (closedLinkMenuId !== undefined && id !== closedLinkMenuId && nextHover !== closedLinkMenuId) {
      setClosedLinkMenuId(undefined);
    }
    if (folderMenuId !== undefined && id !== folderMenuId && !approachingMenu && !menuHasFocusedOrder()) {
      setFolderMenuId(undefined);
    }
    if (item && id !== undefined && id === nextHover) {
      hoverAnchor.current = { id, x: event.clientX, y: event.clientY };
    } else if (nextHover !== hoveredId) hoverAnchor.current = undefined;
  };
  const applyPointerPan = (frame: HTMLDivElement, motion: PointerPan, time?: number) => {
    motion.request = undefined;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const base = cameraAtPointer(frame, motion.x, motion.y, reducedMotion);
    const currentLeft = frame.scrollLeft, currentTop = frame.scrollTop;
    const left = Math.max(0, Math.min(frame.scrollWidth - frame.clientWidth, base.left + manualOffset.current.left));
    const top = Math.max(0, Math.min(frame.scrollHeight - frame.clientHeight, base.top + manualOffset.current.top));
    const dx = left - currentLeft, dy = top - currentTop;
    const settleX = Math.abs(dx) <= 1;
    const settleY = Math.abs(dy) <= 1;
    const elapsed = time !== undefined && motion.lastFrame !== undefined ? Math.min(50, time - motion.lastFrame) : 16;
    const previousElapsed = motion.elapsed ?? 0;
    const accelerationTime = reducedMotion ? 48 : 96;
    const responseTime = reducedMotion ? 40 : 65;
    // Gradually pick up speed after reentry, then slow down as the camera approaches the latest target.
    const ramp = Math.min(1, (previousElapsed + elapsed / 2) / accelerationTime);
    const progress = 1 - Math.exp(-elapsed * ramp / responseTime);
    const step = (delta: number) => Math.sign(delta) * Math.max(1, Math.abs(delta) * progress);
    if (dx || dy) {
      frame.scrollTo({
        left: settleX ? left : currentLeft + step(dx),
        top: settleY ? top : currentTop + step(dy),
        behavior: "auto",
      });
    }
    if (settleX && settleY) {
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
      || editorOpen || addTarget || removeNode || folderOpening || redirectInProgress.current || isAtLastDrop(event)) return;
    if (frame.clientWidth <= 2 || frame.clientHeight <= 2) {
      resetCameraPan();
      return;
    }

    const { clientX: x, clientY: y } = event;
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

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = undefined;
    event.currentTarget.removeAttribute("data-dragging");
  };
  useEffect(() => {
    if (!active || !dialog) return;
    const header = dialog.querySelector<HTMLElement>(".bm-header");
    const leaveMap = (event: PointerEvent) => {
      if (event.pointerType === "mouse") resetPointerPan();
    };
    const dismissEditor = (event: MouseEvent) => {
      if ((!editorOpen && !addTarget) || (event.target as Element).closest?.(".bm-editor:not([hidden]), .bm-header button, .bm-map-settings")) return;
      event.preventDefault();
      event.stopPropagation();
      if (addTarget) closeAddItem();
      else closeEditor();
    };
    dialog.addEventListener("keydown", onKey);
    dialog.addEventListener("click", dismissEditor, true);
    dialog.addEventListener("pointerleave", leaveMap);
    dialog.addEventListener("pointerenter", moveCamera);
    header?.addEventListener("pointermove", moveCamera);
    return () => {
      dialog.removeEventListener("keydown", onKey);
      dialog.removeEventListener("click", dismissEditor, true);
      dialog.removeEventListener("pointerleave", leaveMap);
      dialog.removeEventListener("pointerenter", moveCamera);
      header?.removeEventListener("pointermove", moveCamera);
    };
  }, [active, dialog, onKey, moveCamera, resetPointerPan]);

  return (
    <div className="bm-layout" data-item-dragging={draggedId || undefined}
      onPointerDownCapture={startItemDrag}
      onPointerMove={event => { trackItemDrag(event); moveCamera(event); }}
      onPointerUp={finishItemDrag}
      onPointerCancel={event => { if (itemDrag.current?.pointer === event.pointerId) cancelItemDrag(); }}
      onLostPointerCapture={event => { if (itemDrag.current?.pointer === event.pointerId) cancelItemDrag(); }}
      onAuxClickCapture={event => {
        if (event.button !== 1 || !suppressMiddleClick.current) return;
        suppressMiddleClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onClickCapture={event => {
        if (!suppressItemClick.current || event.detail === 0) return;
        suppressItemClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}>
      {spotify && <SpotifyMiniPlayer key={spotify.session} settings={spotify} active={active}
        showPlayer={chosen === top && spotify.enabled} openSettings={openMapSettings} onArtwork={onSpotifyArtwork} />}
      <nav className="bm-trail" aria-label={t("Bookmark path")} data-at-root={chosen === top || undefined}>
        {trail.map(id => <button type="button" key={id} data-trail-id={id}
          data-drop={dropTarget?.trail && dropTarget.parentId === id ? "inside" : undefined} aria-current={id === chosen ? "location" : undefined} onClick={() => enter(id)}>
          {id === top ? t("Bookmark root") : data.nodes.get(id)?.title || t("Unnamed folder")}
        </button>)}
      </nav>
      <div className="bm-stage"
        onClick={() => { if (searching) closeSearch(false); }}
        onAuxClick={() => { if (searching) closeSearch(false); }}>
        <div className="bm-viewport" ref={viewport} onPointerDown={startDrag} onPointerMove={pan}
          onContextMenu={toggleContextMenu}
          onBlur={event => {
            const menu = event.target.closest("[data-menu-open]");
            if (menu && event.relatedTarget?.closest?.("[data-menu-open]") !== menu) setFolderMenuId(undefined);
            const link = event.target.closest("[data-link-menu-closed]");
            if (link && event.relatedTarget?.closest?.("[data-link-menu-closed]") !== link) setClosedLinkMenuId(undefined);
          }}
          onMouseDown={preventMiddleAutoScroll}
          onScroll={event => syncRenderWindow(event.currentTarget)} onPointerLeave={event => {
            if (drag.current?.button === 1 && !drag.current.moved) endDrag(event);
            if (event.pointerType === "mouse") {
              if (folderMenuId !== undefined && !menuHasFocusedOrder()) setFolderMenuId(undefined);
              setClosedLinkMenuId(undefined);
            }
            if (!editorOpen && !addTarget && !itemDrag.current?.active && !isAtLastDrop(event) && !hasFocusedOrder(viewport.current)) setHoveredId(undefined);
          }}
          onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
          <div className="bm-world" style={{ padding: `${marginY}px ${marginX}px` }}>
            <div className="bm-scrim" aria-hidden="true" />
            <div className="bm-canvas" ref={canvas} style={{ width: scene.width, height: scene.height, zoom: mapZoom }}>
              <svg width={scene.width} height={scene.height} className="bm-wires" aria-hidden="true">
                {scene.wires[0] && <path d={wirePath(scene.wires[0].parent, scene.wires[0].children, renderedColumns[0])} />}
              </svg>
              {scene.wires.length > 1 && <svg width={scene.width} height={scene.height} className="bm-wires bm-preview-wires" aria-hidden="true">
                {scene.wires.slice(1).map(({ parent, children }, index) => <path key={parent.node.id} d={wirePath(parent, children, renderedColumns[index + 1])} />)}
              </svg>}
              <div className="bm-origin" data-folder={chosen !== top || undefined}
                data-menu-open={folderMenuId === chosen || undefined}
                data-drop={dropTarget && !dropTarget.trail && !dropTarget.referenceId && dropTarget.parentId === chosen ? "inside" : undefined}
                style={{ left: scene.origin.x, top: scene.origin.y, width: scene.origin.width }}>
                <button type="button" data-bookmark-id={chosen} onClick={() => enter(chosen, true)}
                  onMouseDown={chosen === top ? undefined : preventMiddleAutoScroll}
                  onAuxClick={event => { if (event.button === 1) requestOpenFolder(currentRoot); }}>
                  {originLabel}
                </button>
                {chosen !== top && <>
                  <FolderMenuToggle node={currentRoot} graph={graph} />
                  <BookmarkTools node={currentRoot} graph={graph} />
                </>}
              </div>
              <ul>
                {renderedColumns.flat().map(point => <Branch key={point.node.id} point={point} graph={graph} expanded={preview.has(point.node.id)}
                  foreground={foreground !== undefined && point.node.parentId === foreground} hovered={point.node.id === hoveredId} />)}
                {!scene.points.length && <li className="bm-empty" style={{ position: "absolute", left: scene.origin.x + scene.origin.width + 16, top: scene.origin.y - 14 }}>
                  {t(chosen === top ? "No bookmarks yet." : "Empty folder")}
                </li>}
              </ul>
            </div>
          </div>
        </div>
      </div>
      {!editorOpen && !addTarget && <div className="bm-search">
        <button type="button" className="bm-search-trigger bm-icon-button ui-button ui-button-secondary" ref={searchButton} hidden={searching}
          aria-label={t("Search bookmarks")} aria-keyshortcuts="F" title={t("Search bookmarks")} onClick={startSearch}>
          <Icon name="search" size={17} />
        </button>
        {searching && <div className="bm-search-panel ui-card">
          <div className="bm-search-field">
            <Icon name="search" size={17} />
            <input ref={searchInput} type="text" role="combobox" aria-label={t("Search bookmarks")}
              aria-autocomplete="list" aria-expanded={results.length > 0} aria-controls={resultsId}
              aria-activedescendant={selectedIndex >= 0 ? resultId(selectedIndex) : undefined}
              placeholder={t("Search bookmarks")} value={query} onChange={event => {
                pendingLinkOpening.current = undefined;
                setQuery(event.target.value);
                setResultIndex(0);
              }} />
            <button type="button" className="bm-icon-button ui-button ui-button-secondary" aria-label={t("Close search")} onClick={() => closeSearch()}>
              <Icon name="x" size={17} />
            </button>
          </div>
          <ul id={resultsId} role="listbox" aria-label={t("Search results")} hidden={!results.length}>
            {results.map(({ node }, index) => {
              const folders = pathTo(data, node.id).slice(1, -1).map(id => bookmarkTitle(data.nodes.get(id)!));
              const selected = index === selectedIndex;
              return <li key={node.id} id={resultId(index)} role="option" aria-selected={selected}
                ref={selected ? selectedResult : undefined} onClick={() => openResult(node)}
                onMouseDown={preventMiddleAutoScroll}
                onAuxClick={event => { if (event.button === 1) activate(node, true); }}>
                {node.url === undefined ? <Icon name="folder" size={15} /> : <BookmarkFavicon url={node.url} revision={faviconRevision} />}
                <span><strong>{bookmarkTitle(node)}</strong><small>{folders.join(" › ") || t("Bookmark root")}</small></span>
              </li>;
            })}
          </ul>
          {query?.trim() && !results.length && <p role="status">{t("No matching bookmarks.")}</p>}
        </div>}
      </div>}
      {editable && <EditBookmark key={editable.id} node={editable} hidden={!editorOpen} onClose={closeEditor} />}
      {addTarget && <AddBookmarkItem target={addTarget} inFlight={creatingItem} onClose={closeAddItem} onCreated={node => {
        addedItem.current = node.id;
        setAddTarget(undefined);
      }} />}
      {active && removeNode && <RemoveBookmark node={removeNode}
        onCancel={() => {
          setRemoveNode(undefined);
          focusButton(buttonFor(removeNode.id) ? removeNode.id : chosen);
        }}
        onRemoved={() => {
          setRemoveNode(undefined);
          if (chosen === removeNode.id) enter(removeNode.parentId ?? top, true);
          else {
            setHoveredId(undefined);
            setFocusId(chosen);
            focusButton(chosen);
          }
        }} />}
      {active && folderOpening && <ConfirmOpenFolder opening={folderOpening}
        onCancel={() => setFolderOpening(undefined)}
        onConfirm={() => {
          setFolderOpening(undefined);
          openFolder(folderOpening);
        }} />}
      {organizing && <div className="bm-notice ui-notice" role="status">{t("Saving bookmark order…")}</div>}
      {organizeFailure && <div className="bm-notice ui-notice" role="alert">
        {t("Could not save the bookmark order.")}{" "}
        <button type="button" className="ui-button ui-button-secondary ui-button-compact" onClick={organizeFailure}>{t("Try again")}</button>
      </div>}
      {!organizing && !organizeFailure && notice === "refresh" && !loadFailed && !isCurrent(data)
        && <div className="bm-notice ui-notice" role="status">{t("Loading bookmarks…")}</div>}
      {!organizing && !organizeFailure && notice && notice !== "refresh" && <div className="bm-notice ui-notice" role="alert">
        {notice === "private" && t("Allow the extension in private mode to open this bookmark.")}
        {notice === "open" && t("Could not open this bookmark.")}
        {notice === "openFolder" && t("Could not open all bookmarks in this folder.")}
        {notice === "emptyFolder" && t("No links to open in this folder.")}
        {notice === "saving" && t("Saving bookmark…")}
        {notice === "saveError" && t("Bookmark change could not be saved.")}
        {notice === "private" && <button type="button" className="ui-button ui-button-secondary ui-button-compact" onClick={() => void openPrivateSettings().catch(() => setNotice("open"))}>{t("Extension settings")}</button>}
      </div>}
      {active && redirecting && <BookmarkRedirect onEscape={redirecting === "leaving" ? finishRedirect : undefined} />}
    </div>
  );
}

const BookmarkMapContext = createContext<{
  id: string;
  active: boolean;
  open: (trigger: HTMLButtonElement) => void;
  preference: React.ReactNode;
} | null>(null);

export function BookmarkMapSetting() {
  return <>{useContext(BookmarkMapContext)?.preference}</>;
}

export default function BookmarkMap() {
  const map = useContext(BookmarkMapContext);
  if (!map) return null;
  return (
    <button type="button" className="bm-trigger" aria-label={t("Bookmark map")} title={t("Bookmark map")}
      aria-controls={map.id} aria-expanded={map.active} onClick={event => map.open(event.currentTarget)}
      onPointerEnter={event => { if (event.pointerType === "mouse") map.open(event.currentTarget); }}>
      <Icon name="star" size="1em" />
    </button>
  );
}

type AppearanceControl<T> = { state: AutoSaveState<T>; writer: AutoSave<T> };

function MapAppearanceSettings({ appearance, update, blur, opacity, widgets, loadError, retryLoad }: {
  appearance?: MapAppearance;
  update<K extends keyof MapAppearance>(setting: K, value: MapAppearance[K]): void;
  blur: AppearanceControl<number>;
  opacity: AppearanceControl<number>;
  widgets: AppearanceControl<boolean>;
  loadError: boolean;
  retryLoad(): void;
}) {
  const current = appearance ?? defaultMapAppearance;
  const controls = [blur, opacity, widgets];
  const failed = controls.find(control => control.state.error);
  return <section className="bm-map-appearance" aria-label={t("Map appearance")}>
    {([
      ["blur", "Background blur", 24, "px"],
      ["opacity", "Background opacity", 100, "%"],
    ] as const).map(([setting, label, max, unit]) => <label className="bm-sensitivity-field" key={setting}>
      <span>{t(label)}</span><span aria-hidden="true">{current[setting]}{unit}</span>
      <input type="range" min={0} max={max} step={1} value={current[setting]} disabled={!appearance}
        aria-valuetext={`${current[setting]}${unit}`}
        onChange={event => update(setting, event.currentTarget.valueAsNumber)} />
    </label>)}
    <UiCheck>
      <UiInput type="checkbox" checked={current.hideWidgets} disabled={!appearance}
        onChange={event => update("hideWidgets", event.currentTarget.checked)} />
      {t("Hide new tab widgets while the map is open")}
    </UiCheck>
    <UiAsyncState kind={loadError || failed ? "error" : !appearance ? "loading" : ""}
      text={t(loadError ? "Could not load the bookmark map setting." : failed
        ? "The bookmark map setting could not be saved." : "Loading...")}
      retry={loadError || failed ? t("Try again") : undefined}
      onRetry={() => loadError ? retryLoad() : void failed?.writer.retry()} />
  </section>;
}

export function BookmarkMapProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useContext(UiContext);
  const [opening, setOpening] = useState<"automatic" | "manual">();
  const active = opening !== undefined;
  const spotify = useSpotifySettings(active);
  const [spotifyArtwork, setSpotifyArtwork] = useState<string>();
  const [fadingArtwork, setFadingArtwork] = useState<HTMLElement>();
  const backgroundActive = active || fadingArtwork !== undefined;
  const [wallpaper, setWallpaper] = useState<HTMLElement | null>(null);
  const [faviconRevision, setFaviconRevision] = useState(0);
  const [autoOpen, setAutoOpenDraft] = useState<boolean>();
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const preferenceWriter = useWriter(setAutoOpen);
  const sensitivityWriter = useWriter(setPointerSensitivity);
  const [pointerSensitivity, setPointerSensitivityDraft] = useState<number>();
  const [sensitivityLoadError, setSensitivityLoadError] = useState(false);
  const [sensitivityLoadAttempt, setSensitivityLoadAttempt] = useState(0);
  const [appearance, setAppearance] = useState<MapAppearance>();
  const [appearanceLoadError, setAppearanceLoadError] = useState(false);
  const [appearanceLoadAttempt, setAppearanceLoadAttempt] = useState(0);
  const blurWriter = useWriter((value: number) => setMapAppearance("blur", value));
  const opacityWriter = useWriter((value: number) => setMapAppearance("opacity", value));
  const widgetsWriter = useWriter((value: boolean) => setMapAppearance("hideWidgets", value));
  const appearanceWriters: { [K in keyof MapAppearance]: AutoSave<MapAppearance[K]> } =
    { blur: blurWriter.writer, opacity: opacityWriter.writer, hideWidgets: widgetsWriter.writer };
  const updateAppearance = <K extends keyof MapAppearance>(setting: K, value: MapAppearance[K]) => {
    setAppearance(previous => ({ ...(previous ?? defaultMapAppearance), [setting]: value }));
    void appearanceWriters[setting].set(value);
  };
  const [mapSettingsOpen, setMapSettingsOpen] = useState(false);
  const mapSettings = useRef<HTMLDivElement>(null);
  const mapSettingsButton = useRef<HTMLButtonElement>(null);
  const mapSettingsId = useId();
  const startupHandled = useRef(false);
  const dialog = useRef<NativeDialog>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const id = useId();
  const { data, failed, reload, isCurrent } = useBookmarkTree(active);
  const close = () => {
    const page = dialog.current?.ownerDocument;
    const artwork = page?.querySelector<HTMLElement>(".Dashboard > .Background > .bm-spotify-backdrop");
    const artworkVisible = artwork && (artwork.dataset.visible === "true"
      || Number(page?.defaultView?.getComputedStyle(artwork).opacity) > 0);
    setFadingArtwork(artworkVisible ? artwork : undefined);
    startupHandled.current = true;
    setOpening(undefined);
    setMapSettingsOpen(false);
    dialog.current?.close();
    trigger.current?.focus({ preventScroll: true });
    trigger.current = null;
  };
  useEffect(() => {
    let disposed = false;
    void readAutoOpen().then(enabled => {
      if (disposed) return;
      setAutoOpenDraft(enabled);
      if (enabled && !startupHandled.current) setOpening("automatic");
      startupHandled.current = true;
    }).catch(() => {
      if (disposed) return;
      startupHandled.current = true;
      setLoadError(true);
    });
    return () => { disposed = true; };
  }, [loadAttempt]);
  useEffect(() => {
    let disposed = false;
    void readPointerSensitivity().then(sensitivity => {
      if (!disposed) setPointerSensitivityDraft(sensitivity);
    }).catch(() => {
      if (!disposed) setSensitivityLoadError(true);
    });
    return () => { disposed = true; };
  }, [sensitivityLoadAttempt]);
  useEffect(() => {
    let disposed = false;
    void readMapAppearance().then(value => {
      if (!disposed) setAppearance(value);
    }).catch(() => {
      if (!disposed) setAppearanceLoadError(true);
    });
    return () => { disposed = true; };
  }, [appearanceLoadAttempt]);
  useEffect(() => {
    const element = dialog.current;
    if (!active || !mapSettingsOpen || !element) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!mapSettings.current?.contains(event.target as Node)) setMapSettingsOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setMapSettingsOpen(false);
      mapSettingsButton.current?.focus({ preventScroll: true });
    };
    element.addEventListener("pointerdown", dismissOutside, true);
    element.addEventListener("keydown", dismissOnEscape, true);
    return () => {
      element.removeEventListener("pointerdown", dismissOutside, true);
      element.removeEventListener("keydown", dismissOnEscape, true);
    };
  }, [active, mapSettingsOpen]);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (active && !settings && element && !element.open) {
      setFaviconRevision(value => value + 1);
      element.showModal();
    }
    if (settings && active) close();
  }, [active, settings]);
  useLayoutEffect(() => {
    if (active || !fadingArtwork) return;
    const fade = fadingArtwork.getAnimations().find((animation: Animation & { transitionProperty?: string }) =>
      animation.transitionProperty === "opacity");
    if (!fade) {
      setFadingArtwork(undefined);
      return;
    }
    let disposed = false;
    const clear = () => { if (!disposed) setFadingArtwork(undefined); };
    void fade.finished.then(clear, clear);
    return () => { disposed = true; };
  }, [active, fadingArtwork]);
  useLayoutEffect(() => {
    if (backgroundActive) return;
    const element = dialog.current;
    const background = element?.ownerDocument.querySelector<HTMLElement>(".Dashboard > .Background");
    for (const layer of [element, background]) {
      layer?.style.removeProperty("--bm-background-x");
      layer?.style.removeProperty("--bm-background-y");
    }
  }, [backgroundActive]);
  useEffect(() => {
    const element = dialog.current;
    const page = element?.ownerDocument.defaultView;
    const background = element?.ownerDocument.querySelector<HTMLElement>(".Dashboard > .Background");
    setWallpaper(background ?? null);
    if (!active || !element || !page) return;
    const motionLayers = background ? [element, background] : [element];
    const centerBackground = () => {
      if (!element.open) return;
      for (const layer of motionLayers) {
        layer.style.removeProperty("--bm-background-x");
        layer.style.removeProperty("--bm-background-y");
      }
    };
    const offset = (position: number, size: number) => {
      const fraction = Math.max(0, Math.min(1, position / Math.max(1, size)));
      return `${(fraction * 2 - 1) * 2}%`;
    };
    const moveBackground = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const x = offset(event.clientX, page.innerWidth);
      const y = offset(event.clientY, page.innerHeight);
      for (const layer of motionLayers) {
        layer.style.setProperty("--bm-background-x", x);
        layer.style.setProperty("--bm-background-y", y);
      }
    };
    element.addEventListener("pointermove", moveBackground, true);
    element.addEventListener("pointerleave", centerBackground);
    page.addEventListener("blur", centerBackground);
    return () => {
      element.removeEventListener("pointermove", moveBackground, true);
      element.removeEventListener("pointerleave", centerBackground);
      page.removeEventListener("blur", centerBackground);
    };
  }, [active]);
  useEffect(() => {
    const element = dialog.current;
    if (!element || !active) return;
    const cancel = (event: Event) => { event.preventDefault(); close(); };
    element.addEventListener("cancel", cancel);
    return () => element.removeEventListener("cancel", cancel);
  }, [active]);
  const { state: saveState, writer } = preferenceWriter;
  const preference = (
    <div>
      <UiCheck>
        <UiInput type="checkbox" checked={autoOpen === true} disabled={autoOpen === undefined}
          onChange={event => {
            const enabled = event.currentTarget.checked;
            setAutoOpenDraft(enabled);
            void writer.set(enabled);
          }} />{" "}
        {t("Open the bookmark map in every new tab")}
      </UiCheck>
      {loadError ? (
        <UiAsyncState kind="error" text={t("Could not load the bookmark map setting.")} retry={t("Try again")}
          onRetry={() => { setLoadError(false); setLoadAttempt(attempt => attempt + 1); }} />
      ) : (
        <UiAsyncState kind={saveState.error ? "error" : saveState.saving || autoOpen === undefined ? "loading" : ""}
          text={t(saveState.error ? "The bookmark map setting could not be saved." : saveState.saving ? "Saving settings…" : "Loading...")}
          retry={saveState.error ? t("Try again") : undefined} onRetry={() => void writer.retry()} />
      )}
    </div>
  );
  return (
    <BookmarkMapContext.Provider value={{ id, active, preference, open: button => {
      if (settings || active) return;
      startupHandled.current = true;
      trigger.current = button;
      setFadingArtwork(undefined);
      setOpening("manual");
    } }}>
      {children}
      <AlbumBackdrop wallpaper={wallpaper} visible={active} src={spotify.settings?.albumBackground ? spotifyArtwork : undefined} />
      {createPortal(
        <div className="bm-background-effects" aria-hidden="true"
          data-active={backgroundActive} data-hide-widgets={appearance?.hideWidgets || undefined}
          style={{
            "--bm-background-blur": `${appearance?.blur ?? defaultMapAppearance.blur}px`,
            "--bm-background-opacity": `${appearance?.opacity ?? defaultMapAppearance.opacity}%`,
          } as React.CSSProperties} />,
        document.body,
      )}
      {createPortal(
        <dialog id={id} className="bm-dialog" data-opening={opening} ref={dialog} aria-label={t("Bookmark map")}>
          <header className="bm-header">
            <h2 className="ui-title"><Icon name="star" size={17} />{t("Bookmark map")}</h2>
            <div className="bm-header-actions">
              <div className="bm-map-settings" ref={mapSettings}>
                <button type="button" className="bm-icon-button ui-button ui-button-secondary" ref={mapSettingsButton}
                  aria-label={t("Bookmark map settings")} title={t("Bookmark map settings")}
                  aria-controls={mapSettingsId} aria-expanded={mapSettingsOpen} onClick={() => setMapSettingsOpen(open => !open)}>
                  <Icon name="settings" size={17} />
                </button>
                <section className="bm-settings-panel ui-card" id={mapSettingsId} hidden={!mapSettingsOpen}
                  aria-label={t("Bookmark map settings")}>
                  <label className="bm-sensitivity-field">
                    <span>{t("Mouse sensitivity")}</span>
                    <span aria-hidden="true">{pointerSensitivity ?? defaultPointerSensitivity}%</span>
                    <input type="range" min={0} max={200} step={1} value={pointerSensitivity ?? defaultPointerSensitivity}
                      aria-valuetext={`${pointerSensitivity ?? defaultPointerSensitivity}%`} disabled={pointerSensitivity === undefined}
                      onChange={event => {
                        const sensitivity = event.currentTarget.valueAsNumber;
                        setPointerSensitivityDraft(sensitivity);
                        void sensitivityWriter.writer.set(sensitivity);
                      }} />
                  </label>
                  {sensitivityLoadError ? (
                    <UiAsyncState kind="error" text={t("Could not load the bookmark map setting.")} retry={t("Try again")}
                      onRetry={() => { setSensitivityLoadError(false); setSensitivityLoadAttempt(attempt => attempt + 1); }} />
                  ) : (
                    <UiAsyncState kind={sensitivityWriter.state.error ? "error" : pointerSensitivity === undefined ? "loading" : ""}
                      text={t(sensitivityWriter.state.error ? "The bookmark map setting could not be saved." : "Loading...")}
                      retry={sensitivityWriter.state.error ? t("Try again") : undefined} onRetry={() => void sensitivityWriter.writer.retry()} />
                  )}
                  {mapSettingsOpen && <>
                    <MapAppearanceSettings appearance={appearance} update={updateAppearance} blur={blurWriter}
                      opacity={opacityWriter} widgets={widgetsWriter} loadError={appearanceLoadError}
                      retryLoad={() => { setAppearanceLoadError(false); setAppearanceLoadAttempt(attempt => attempt + 1); }} />
                    <SpotifyMapSettings {...spotify} />
                  </>}
                </section>
              </div>
              <button type="button" className="bm-icon-button ui-button ui-button-secondary" aria-label={t("Close")} onClick={close}><Icon name="x" size={17} /></button>
            </div>
          </header>
          {data && <BookmarkGraph data={data} dialog={dialog.current} active={active} close={close} reload={reload}
            loadFailed={failed} isCurrent={isCurrent} faviconRevision={faviconRevision} initialSearchOpen={opening === "automatic"}
            pointerSensitivity={pointerSensitivity ?? defaultPointerSensitivity} spotify={spotify.settings} onSpotifyArtwork={setSpotifyArtwork}
            openMapSettings={() => { setMapSettingsOpen(true); mapSettingsButton.current?.focus({ preventScroll: true }); }} />}
          {failed && <div className="bm-notice ui-notice" role="alert">{t("Could not load bookmarks.")} <button type="button" className="ui-button ui-button-secondary ui-button-compact" onClick={reload}>{t("Try again")}</button></div>}
          {!data && !failed && active && <p className="bm-loading" role="status">{t("Loading bookmarks…")}</p>}
        </dialog>,
        document.body,
      )}
    </BookmarkMapContext.Provider>
  );
}
