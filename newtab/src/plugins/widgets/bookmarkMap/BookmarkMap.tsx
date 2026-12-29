import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createAutoSave, AutoSave, AutoSaveState } from "../../../../../ui/autosave";
import { UiContext } from "../../../contexts/ui";
import { iconLabel, t } from "../../../locales/ui";
import { UiActions, UiAsyncState, UiButton, UiCard, UiCheck, UiDialog, UiField, UiFieldset, UiForm, UiInput, UiNotice, UiSelect, UiSurfaceButton, UiTitle } from "../../../ui";
import { Icon } from "../../../views/shared";
import {
  defaultStyle, folderColors, folderIcons, FolderStyle, setFolderStyle,
  Bookmark, BookmarkSnapshot, bookmarkUrl, searchAddress, createBookmarkItem, openBookmark, openBookmarkTabs, openPrivateSettings,
  OrderMode, PrivateAccessRequired, canDragBookmark, folderOrder, moveBookmark, pathTo,
  defaultMapAppearance, defaultPointerSensitivity, MapAppearance, readAutoOpen, readMapAppearance, readPointerSensitivity, removeBookmark, setAutoOpen, setFolderOrder, setMapAppearance, setPointerSensitivity, setPrivate, updateBookmark, useBookmarkTree,
} from "./browserBookmarks";
import { isAlongPreviewRows, isBetweenPreviewRows, approachingTools, folderToggleWidth, menuPlacement, MenuSide, isInPreviewApproach, isInPreviousColumnApproach, isNearWire, longColumnSize, columnWindow, mapLayout, mapZoom, Point, revealRange, wirePath } from "./mapLayout";
import { AlbumBackdrop, SpotifyMiniPlayer, useSpotifySettings } from "./SpotifyPlayer";
import { SpotifySettings } from "./spotify";
import GitHubLibrary from "./GitHubLibrary";
import { BookmarkFavicon, FolderIcon, bookmarkTitle, preventMiddleAutoScroll } from "./bookmarkPresentation";
import { BookmarkSearchPanel, SearchResult, useBookmarkSearchResults } from "./BookmarkSearchPanel";
import { BookmarkMove, dropHint } from "./BookmarkMove";
import { BookmarkMapHeader } from "./BookmarkMapHeader";
import { reducedMotion, useBookmarkCamera } from "./useBookmarkCamera";
import { ItemDrag, ItemTarget, useBookmarkDrag } from "./useBookmarkDrag";
import "./BookmarkMap.css";

type Patch = { title?: string; url?: string };
type NativeDialog = HTMLDialogElement & { open: boolean; close(): void; showModal(): void };
const renderScrollStep = 160;
const renderMargin = 320;
const openWithoutConfirmation = 5;
type FolderOpening = { folder: Bookmark; ids: string[] };
type PendingLinkOpening = { id: string; backgroundTab: boolean; fromSearch: boolean };
type BookmarkCreation = { parent: Bookmark; kind: "bookmark" | "folder" };

type PrivacyDraft = { enabled: boolean; state: AutoSaveState<boolean>; writer: AutoSave<boolean> };
type StylePatch = Partial<FolderStyle>;
type StyleDraft = { patch: StylePatch; state: AutoSaveState<StylePatch>; writer: AutoSave<StylePatch> };

type GraphState = {
  repository?: boolean;
  matches: Set<string>;
  highlightedId?: string;
  appearance(id: string): FolderStyle;
  customize(id: string): void;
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
  activate: (node: Bookmark, backgroundTab?: boolean, fromSearch?: boolean, additive?: boolean) => void;
  edit: (node: Bookmark) => void;
  add: (target: BookmarkCreation) => void;
  canMove: (node: Bookmark) => boolean;
  requestMove: (node: Bookmark) => void;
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
      <UiButton className="ui-button-secondary ui-button-compact" onClick={() => void writer.retry()}>{t("Try again")}</UiButton>
    </span>
  );
  return null;
}

function useFolderStyles(data: BookmarkSnapshot) {
  const [styleDrafts, setStyleDrafts] = useState<Record<string, StyleDraft>>({});
  const queues = useRef(new Map<string, { writer: AutoSave<StylePatch>; pending: StylePatch }>());
  const appearance = (id: string) => ({ ...defaultStyle, ...data.styles.get(id), ...styleDrafts[id]?.patch });

  function createQueue(id: string) {
    // Only replay unsaved fields. Another tab may have updated a completed field.
    const queue = {
      pending: {} as StylePatch,
      writer: createAutoSave<StylePatch>({
        write: async patch => {
          const changes = { ...queue.pending, ...patch };
          queue.pending = {};
          try {
            await setFolderStyle(id, changes);
          } catch (error) {
            queue.pending = { ...changes, ...queue.pending };
            throw error;
          }
        },
        onState: state => setStyleDrafts(current => ({
          ...current, [id]: { ...current[id], state },
        })),
      }),
    };
    queues.current.set(id, queue);
    return queue;
  }

  const changeStyle = (id: string, patch: StylePatch) => {
    const queue = queues.current.get(id) ?? createQueue(id);
    queue.pending = { ...queue.pending, ...patch };
    setStyleDrafts(current => ({
      ...current, [id]: { ...current[id], patch: { ...current[id]?.patch, ...patch }, writer: queue.writer },
    }));
    void queue.writer.set(queue.pending);
  };

  useEffect(() => {
    const settled = Object.keys(styleDrafts).filter(id => !styleDrafts[id].state.saving &&
      (!styleDrafts[id].state.error || !data.nodes.has(id)));
    if (!settled.length) return;
    for (const id of settled) queues.current.delete(id);
    setStyleDrafts(current => {
      const remaining = { ...current };
      for (const id of settled) delete remaining[id];
      return remaining;
    });
  }, [data]);
  return { styleDrafts, appearance, changeStyle };
}

function FolderAppearance({ node, value, draft, change, close }: {
  node: Bookmark; value: FolderStyle; draft?: StyleDraft; change(patch: StylePatch): void; close(): void;
}) {
  const title = useId();
  return <UiDialog onDismiss={close} initialFocus={panel => panel.querySelector<HTMLInputElement>("input:checked")}
    className="bm-editor bm-folder-appearance ui-confirmation" aria-labelledby={title}>
    <header>
      <UiTitle id={title}>{t("Folder appearance")}</UiTitle>
      <UiButton className="bm-icon-button ui-button-secondary" aria-label={t("Close")} onClick={close}><Icon name="x" size={17} /></UiButton>
    </header>
    <div className="bm-folder-sample"><FolderIcon appearance={value} /><span>{bookmarkTitle(node)}</span></div>
    <UiFieldset>
      <legend>{t("Icon")}</legend>
      {folderIcons.map(icon => <UiCheck key={icon} title={iconLabel(icon)}>
        <UiInput type="radio" name="folderIcon" aria-label={iconLabel(icon)} checked={icon === value.icon} onChange={() => change({ icon })} />
        <Icon name={icon} size={18} colour={folderColors[value.color]} />
      </UiCheck>)}
    </UiFieldset>
    <UiFieldset>
      <legend>{t("Color")}</legend>
      {(Object.keys(folderColors) as FolderStyle["color"][]).map(color => <UiCheck key={color} title={t(color)}>
        <UiInput type="radio" name="folderColor" aria-label={t(color)} checked={color === value.color} onChange={() => change({ color })} />
        {folderColors[color] ? <span style={{ backgroundColor: folderColors[color] }} /> : <Icon name="slash" size={17} />}
      </UiCheck>)}
    </UiFieldset>
    {draft && <SaveStatus slot={draft} />}
    <UiButton className="ui-button-secondary" onClick={() => change(defaultStyle)}>{t("Restore defaults")}</UiButton>
  </UiDialog>;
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
    <UiCard as="section" className="bm-editor" hidden={hidden} aria-label={editLabel} onKeyDown={finishOnEnter}>
      <header><UiTitle>{editLabel}</UiTitle><UiButton className="bm-icon-button ui-button-secondary" aria-label={t("Close")} onClick={onClose}><Icon name="x" size={17} /></UiButton></header>
      <UiField>{t("Name")}<UiInput ref={titleInput} value={title} aria-invalid={!validTitle} onChange={event => saveTitle(event.target.value)} /></UiField>
      {!validTitle && <span role="alert">{t("Enter a bookmark name.")}</span>}
      <SaveStatus slot={titleWriter} />
      {node.url !== undefined && <>
        <UiField>{t("Address")}<UiInput type="url" value={url} aria-invalid={!validUrl} onChange={event => saveUrl(event.target.value)} /></UiField>
        {!validUrl && <span role="alert">{t("Enter a valid address.")}</span>}
        <SaveStatus slot={urlWriter} />
      </>}
    </UiCard>
  );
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

  return <UiForm className="bm-editor bm-add-bookmark ui-card" aria-label={label} noValidate onSubmit={submit}>
    <header><UiTitle>{label}</UiTitle>
      <UiButton className="bm-icon-button ui-button-secondary" disabled={saving} aria-label={t("Close")} onClick={onClose}><Icon name="x" size={17} /></UiButton>
    </header>
    <small>{bookmarkTitle(target.parent)}</small>
    <UiField>{t("Name")}<UiInput ref={titleInput} value={title} required disabled={saving}
      aria-invalid={attempted && !validTitle} onChange={event => setTitle(event.target.value)} /></UiField>
    {attempted && !validTitle && <span role="alert">{folder ? t("Enter a folder name.") : t("Enter a bookmark name.")}</span>}
    {!folder && <>
      <UiField>{t("Address")}<UiInput ref={urlInput} type="url" value={url} placeholder="https://" required disabled={saving}
        aria-invalid={attempted && !validUrl} onChange={event => setUrl(event.target.value)} /></UiField>
      {attempted && !validUrl && <span role="alert">{t("Enter a valid address.")}</span>}
    </>}
    {failed && <span role="alert">{folder ? t("Could not add this folder.") : t("Could not add this bookmark.")}</span>}
    <UiButton type="submit" className="ui-button-primary" disabled={saving}>{label}</UiButton>
  </UiForm>;
}

function BookmarkRedirect({ onEscape }: { onEscape?: () => void }) {
  const label = useId();
  return <UiDialog onDismiss={() => {}} className="bm-redirect" aria-labelledby={label}
    onKeyDownCapture={event => { if (event.key === "Escape") onEscape?.(); }}>
    <span className="bm-redirect-spinner" aria-hidden="true" />
    <span id={label} role="status">{t("Redirecting…")}</span>
  </UiDialog>;
}

function ConfirmOpenFolder({ opening, onCancel, onConfirm }: {
  opening: FolderOpening; onCancel(): void; onConfirm(): void;
}) {
  const titleId = useId();
  const detailId = useId();
  return (
    <UiDialog onDismiss={onCancel} className="ui-confirmation" aria-labelledby={titleId} aria-describedby={detailId}>
      <UiTitle id={titleId}>{t("Open all bookmarks?")}</UiTitle>
      <p id={detailId}>
        <strong>{bookmarkTitle(opening.folder)}</strong>{"\n"}
        {t("Open {count} bookmarks from this folder?").replace("{count}", String(opening.ids.length))}
      </p>
      <UiActions className="ui-actions-end">
        <UiButton className="ui-button-secondary" onClick={onCancel}>{t("Cancel")}</UiButton>
        <UiButton className="ui-button-primary" onClick={onConfirm}>{t("Open tabs")}</UiButton>
      </UiActions>
    </UiDialog>
  );
}

function RemoveBookmark({ node, onCancel, onRemoved }: {
  node: Bookmark; onCancel(): void; onRemoved(): void;
}) {
  const cancelButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const titleId = useId();
  const descriptionId = useId();
  const folder = node.url === undefined;

  const cancel = () => { if (!inFlight.current) onCancel(); };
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
    onRemoved();
  };

  return (
    <UiDialog onDismiss={cancel} initialFocus={() => cancelButton.current}
      className="bm-editor bm-remove-bookmark ui-confirmation" role="alertdialog"
      aria-labelledby={titleId} aria-describedby={descriptionId}>
      <UiTitle id={titleId}>{folder ? t("Remove folder?") : t("Remove bookmark?")}</UiTitle>
      <p id={descriptionId}>
        <strong>{bookmarkTitle(node)}</strong>
        {folder ? t("The folder and all its contents will be removed.") : t("This bookmark will be removed.")}
      </p>
      {failed && <span role="alert">{folder ? t("Could not remove this folder.") : t("Could not remove this bookmark.")}</span>}
      <UiActions className="bm-remove-actions ui-actions-end">
        <UiButton ref={cancelButton} className="ui-button-secondary" disabled={saving} onClick={cancel}>{t("Cancel")}</UiButton>
        <UiButton className="ui-button-danger" disabled={saving} onClick={() => void confirm()}>
          {folder ? t("Remove folder") : t("Remove bookmark")}
        </UiButton>
      </UiActions>
    </UiDialog>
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
      <UiCheck title={inherited ? inheritedLabel : undefined}>
        <UiInput type="checkbox" checked={enabled} disabled={inherited}
          aria-label={inherited ? `${label} · ${inheritedLabel}` : label}
          onChange={event => graph.setPrivacy(node.id, event.target.checked)} />
        <span className="bm-switch" aria-hidden="true" />{label}
      </UiCheck>
      {!node.unmodifiable && <UiSurfaceButton aria-label={`${t("Edit")} ${bookmarkTitle(node)}`} onClick={() => graph.edit(node)}>
        <Icon name="edit-2" size={12} />{t("Edit")}
      </UiSurfaceButton>}
      {folder && <UiSurfaceButton onClick={() => graph.customize(node.id)}>
        <Icon name="sliders" size={12} />{t("Folder appearance")}
      </UiSurfaceButton>}
      {folder && !node.unmodifiable && <>
        <UiSurfaceButton onClick={() => graph.add({ parent: node, kind: "bookmark" })}>
          <Icon name="plus" size={12} />{t("Add bookmark")}
        </UiSurfaceButton>
        <UiSurfaceButton onClick={() => graph.add({ parent: node, kind: "folder" })}>
          <Icon name="folder-plus" size={12} />{t("Add folder")}
        </UiSurfaceButton>
      </>}
      {graph.canMove(node) && <UiSurfaceButton onClick={() => graph.requestMove(node)}
        aria-haspopup="dialog" title={t("Move to…") + " (M)"}>
        <Icon name="move" size={12} />{t("Move to…")}
      </UiSurfaceButton>}
      {ordering && <UiField className="bm-order">
        <span className="bm-order-icon" aria-hidden="true"><Icon name="list" size={12} /></span>
        <span>{t("Sort order")}</span>
        <UiSelect value={ordering.mode} disabled={!!ordering.inherited} onFocus={() => graph.focusOrder(node.id)}
          aria-describedby={ordering.inherited ? orderHint : undefined}
          onChange={event => graph.setOrder(node.id, event.currentTarget.value as OrderMode)}>
          <option value="manual">{t("Manual")}</option>
          <option value="folder">{t("A–Z in this folder")}</option>
          <option value="recursive">{t("A–Z with subfolders")}</option>
        </UiSelect>
        {ordering.inherited && <small id={orderHint}>{t("Sort order inherited from")} «{bookmarkTitle(ordering.inherited)}»</small>}
      </UiField>}
      {graph.canRemove(node) && <UiSurfaceButton className="bm-remove-action" onClick={() => graph.requestRemoval(node)}>
        <Icon name="trash-2" size={12} />{folder ? t("Remove folder") : t("Remove bookmark")}
      </UiSurfaceButton>}
      {!!draft?.state.error && (folder ? <span className="bm-folder-tools-status"><SaveStatus slot={draft} /></span> : <SaveStatus slot={draft} />)}
    </span>
  );
}

function BookmarkLink({ node, graph, buttonClass, mountTools }: {
  node: Bookmark; graph: GraphState; buttonClass: string; mountTools: boolean;
}) {
  const { enabled } = graph.privacy(node);
  const title = bookmarkTitle(node);
  return (
    <span className="bm-link-wrap">
      <UiSurfaceButton className={buttonClass + " bm-link"} data-bookmark-id={node.id}
        aria-label={enabled ? `${title} · ${t("Open in private tab")}` : title}
        title={title} aria-keyshortcuts={graph.canMove(node) ? "M" : undefined}
        onFocus={() => graph.focus(node)}
        onMouseDown={preventMiddleAutoScroll}
        onClick={() => graph.activate(node)}
        onAuxClick={event => { if (event.button === 1) graph.activate(node, true); }}>
        {graph.repository ? <Icon name="file-text" size={15} /> : <BookmarkFavicon url={node.url!} revision={graph.faviconRevision} />}
        <span>{title}</span><Icon name={graph.repository ? "book-open" : enabled ? "shield" : "arrow-up-right"} size={12} />
      </UiSurfaceButton>
      {mountTools && !graph.repository && <BookmarkTools node={node} graph={graph} />}
    </span>
  );
}

function FolderMenuToggle({ node, graph }: { node: Bookmark; graph: GraphState }) {
  const open = graph.folderMenuId === node.id;
  return <UiSurfaceButton className="bm-folder-menu" data-folder-menu-for={node.id}
    aria-label={`${open ? t("Close folder actions") : t("Folder actions")} · ${bookmarkTitle(node)}`}
    aria-expanded={open} onFocus={() => graph.focus(node)}
    onClick={() => graph.toggleFolderMenu(node)}>
    <Icon name={open ? "x" : "chevron-left"} size={13} />
  </UiSurfaceButton>;
}

const Branch = React.memo(function Branch({ point, graph, expanded, pinned, activePath, foreground, hovered, mountTools }: {
  mountTools: boolean;
  point: Point; graph: GraphState; expanded: boolean; pinned: boolean; activePath: boolean; foreground: boolean; hovered: boolean;
}) {
  const { node, width, height, x, y, linkCount } = point;
  const folderLabel = graph.repository ? `${bookmarkTitle(node)} · ${linkCount} Markdown` : linkCount === undefined ? undefined : `${bookmarkTitle(node)} · ${linkCount === 1
    ? t("1 link in this folder and its subfolders")
    : t("{count} links in this folder and its subfolders").replace("{count}", String(linkCount))}`;
  const isFolder = node.url === undefined;
  const buttonClass = "bm-node bm-major";
  const target = graph.target;
  const drop = target?.referenceId === node.id ? target.side
    : target && !target.trail && !target.referenceId && target.parentId === node.id ? "inside" : undefined;
  return (
    <li className="bm-point" data-path={expanded || undefined} data-pinned={pinned || undefined}
      data-match={graph.highlightedId === node.id ? "selected" : graph.matches.has(node.id) ? "match" : undefined}
      data-active-path={activePath || undefined} data-preview={foreground || undefined} data-hovered={hovered || undefined}
      data-menu-open={graph.folderMenuId === node.id || undefined} data-drop={drop}
      data-link-menu-closed={graph.closedLinkMenuId === node.id || undefined}
      style={{ left: x, top: y - height / 2, width, height }}>
      {isFolder ? <>
        <UiSurfaceButton className={buttonClass} data-bookmark-id={node.id}
          title={folderLabel + " · " + t("Ctrl + click or Ctrl + Enter to keep other folders open")}
          aria-label={folderLabel} aria-expanded={expanded} aria-keyshortcuts={graph.canMove(node) ? "Control+Enter M" : "Control+Enter"}
          aria-description={t("Ctrl + click or Ctrl + Enter to keep other folders open")}
          onClick={event => graph.activate(node, false, false, event.ctrlKey)}
          onKeyDown={event => {
            if (event.ctrlKey && event.key === "Enter") {
              event.preventDefault();
              if (!event.repeat) graph.activate(node, false, false, true);
            }
          }}
          onMouseDown={preventMiddleAutoScroll}
          onAuxClick={event => { if (event.button === 1) graph.activate(node, true); }}
          onFocus={() => graph.focus(node)}>
          <FolderIcon appearance={graph.appearance(node.id)} /><span>{bookmarkTitle(node)}</span>
          <small className="bm-link-count" aria-hidden="true">{linkCount}</small>
          <Icon name="chevron-right" size={13} />
        </UiSurfaceButton>
        {!graph.repository && <FolderMenuToggle node={node} graph={graph} />}
        {mountTools && !graph.repository && <BookmarkTools node={node} graph={graph} />}
      </> : <BookmarkLink node={node} graph={graph} buttonClass={buttonClass} mountTools={mountTools} />}
    </li>
  );
});

function hasFocusedOrder(ancestor: HTMLElement | null) {
  const focused = ancestor?.ownerDocument.activeElement;
  return !!focused?.matches(".bm-order select") && !!ancestor?.contains(focused);
}

function BookmarkGraph({ data, readChapter, dialog, active, close, reload, loadFailed, isCurrent, faviconRevision, initialSearchOpen, pointerSensitivity, spotify, onSpotifyArtwork, openMapSettings }: {
  readChapter?(path: string): void;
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
  const [selection, setSelection] = useState([data.root.id]);
  const [expanded, setExpanded] = useState(() => new Set<string>());
  const collapsed = useRef<string>();
  const [hoveredId, setHoveredId] = useState<string>();
  const [styleId, setStyleId] = useState<string>();
  const styleNode = styleId ? data.nodes.get(styleId) : undefined;
  const { styleDrafts, appearance, changeStyle } = useFolderStyles(data);
  const pendingStyle = Object.keys(styleDrafts).find(id => data.nodes.has(id) &&
    styleDrafts[id].state.error);
  const [folderMenuId, setFolderMenuId] = useState<string>();
  const [closedLinkMenuId, setClosedLinkMenuId] = useState<string>();
  const [focusTitle, setFocusTitle] = useState<{ text: string; above: boolean }>();
  const [focusId, setFocusId] = useState(data.root.id);
  const [editId, setEditId] = useState<string>();
  const [editorOpen, setEditorOpen] = useState(false);
  const [addTarget, setAddTarget] = useState<BookmarkCreation>();
  const [removeNode, setRemoveNode] = useState<Bookmark>();
  const [moveNode, setMoveNode] = useState<Bookmark>();
  const [moved, setMoved] = useState<{ id: string; parentId: string; locate?: boolean }>();
  useEffect(() => {
    if (!moved) return;
    const timer = setTimeout(() => setMoved(undefined), 2800);
    return () => clearTimeout(timer);
  }, [moved]);
  const [folderOpening, setFolderOpening] = useState<FolderOpening>();
  const openingFolder = useRef(false);
  const [redirecting, setRedirecting] = useState<"opening" | "leaving">();
  const redirectInProgress = useRef<symbol>();
  const pendingLinkOpening = useRef<PendingLinkOpening>();
  const [query, setQuery] = useState<string | undefined>(initialSearchOpen ? "" : undefined);
  // Keep the original query and selection alive. Drafts never reach search or storage.
  const [urlDraft, setUrlDraft] = useState<{ value: string; sourceId?: string; private: boolean }>();
  const editingUrl = urlDraft !== undefined;
  const [googleOnly, setGoogleOnly] = useState(false);
  const [resultId, setResultId] = useState<string>();
  const [locatedId, setLocatedId] = useState<string>();
  const searchView = useRef<{ left: number; top: number; offset: { left: number; top: number } }>();
  const [notice, setNotice] = useState<"private" | "open" | "openFolder" | "emptyFolder" | "saving" | "saveError" | "refresh" | undefined>();
  const [organizing, setOrganizing] = useState(false);
  const [organizeFailure, setOrganizeFailure] = useState<() => void>();
  const organizationWrite = useRef(false);
  const pendingOrders = useRef(new Map<string, () => Promise<unknown>>());
  const [draggedId, setDraggedId] = useState<string>();
  const [dropTarget, setDropTarget] = useState<ItemTarget>();
  const itemDrag = useRef<ItemDrag>();
  const droppedFocus = useRef<{ id: string; snapshot: BookmarkSnapshot }>();
  const [privacyDrafts, setPrivacyDrafts] = useState<Record<string, PrivacyDraft>>({});
  const privacyWriters = useRef(new Map<string, AutoSave<boolean>>());
  const [size, setSize] = useState({ width: 960, height: 620, centerY: 310, inset: 0 });
  const [renderWindow, setRenderWindow] = useState<{ folderId: string; top: number }>();
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchReturnFocus = useRef<HTMLElement | null>(null);
  const restoreSearchFocus = useRef(false);
  const selectedResult = useRef<HTMLLIElement>(null);
  const lastPointer = useRef<{ x: number; y: number }>();
  const hoverAnchor = useRef<{ id: string; x: number; y: number }>();
  const lastOrigin = useRef<{ left: number; top: number; size: typeof size }>();
  const cameraTarget = useRef<{ id: string; center: boolean; focus?: boolean; anchor?: DOMRect }>();
  const addedItem = useRef<string>();
  const creatingItem = useRef(false);
  const top = data.root.id;
  const chosen = [...selection].reverse().find(id => data.nodes.has(id)) ?? top;
  const trail = useMemo(() => pathTo(data, chosen), [data.nodes, chosen]);
  const rootLabel = t("Bookmark root");
  const originLabel = data.repository ? data.root.title : rootLabel;
  const hoveredNode = hoveredId === undefined ? undefined : data.nodes.get(hoveredId);
  const previewId = hoveredNode?.children?.length ? hoveredId : hoveredNode?.parentId;
  const visibleFolders = useMemo(() => {
    const open = new Set(expanded);
    if (previewId) for (const id of pathTo(data, previewId).slice(1)) open.add(id);
    return open;
  }, [data.nodes, expanded, previewId]);
  const measureTitle = useMemo(() => {
    const context = document.createElement("canvas").getContext("2d");
    const font = `${13 * mapZoom}px system-ui, "Segoe UI", sans-serif`;
    const widths = new Map<string, number>();
    return (title: string, root = false) => {
      const key = (root ? "650:" : "400:") + title;
      const cached = widths.get(key);
      if (cached !== undefined) return cached;
      if (context) context.font = root ? "650 " + font : font;
      const width = context ? context.measureText(title).width / mapZoom : title.length * 13;
      widths.set(key, width);
      return width;
    };
  }, [data.nodes]);
  const layout = useCallback((open: Set<string>, anchor?: ReturnType<typeof mapLayout>) => mapLayout(data.root, {
    width: size.width / mapZoom,
    height: size.height / mapZoom,
    centerY: size.centerY / mapZoom,
  }, Math.max(66, Math.ceil(measureTitle(originLabel, true)) + 24),
  node => measureTitle(bookmarkTitle(node)), open, anchor, data.linkCounts, trail), [trail, data.root, data.linkCounts, size, originLabel, measureTitle]);
  const pinnedScene = useMemo(() => layout(expanded), [layout, expanded]);
  const scene = useMemo(() => visibleFolders.size === expanded.size
    ? pinnedScene : layout(visibleFolders, pinnedScene), [layout, expanded, visibleFolders, pinnedScene]);
  const marginX = Math.round(size.width * .4);
  // Space above the origin keeps upward-growing comparisons scrollable.
  const marginY = Math.round(size.height * .4) + Math.max(0, Math.ceil(-scene.bounds.top * mapZoom));
  const rootScrollTop = marginY;
  const visiblePoints = scene.pointsById;
  const hasLongColumn = useMemo(() => scene.wires.some(wire => wire.children.length > longColumnSize), [scene]);
  const windowTop = renderWindow?.folderId === chosen ? renderWindow.top : rootScrollTop;
  const minY = (windowTop - marginY - renderMargin) / mapZoom;
  const maxY = (windowTop - marginY + size.height + renderScrollStep + renderMargin) / mapZoom;
  const outside = (id?: string) => {
    const point = hasLongColumn && id !== undefined ? visiblePoints.get(id) : undefined;
    return point && (point.y < minY || point.y > maxY) ? point : undefined;
  };
  // Hovering between mounted rows does not change the window or its SVG.
  const focused = outside(focusId), hovered = outside(hoveredId);
  const dragged = outside(draggedId), destination = outside(dropTarget?.parentId);
  const renderedColumns = useMemo(() => {
    const retained = new Set<Point>();
    if (hasLongColumn) {
      for (const point of [focused, hovered, dragged, destination]) if (point) retained.add(point);
      for (const id of visibleFolders) {
        const point = visiblePoints.get(id);
        if (point) retained.add(point);
      }
    }
    return scene.wires.map(({ children }) => columnWindow(children, minY, maxY, retained));
  }, [scene, hasLongColumn, minY, maxY, focused, hovered, dragged, destination, visibleFolders, visiblePoints]);
  const renderedPoints = useMemo(() => renderedColumns.flat(), [renderedColumns]);
  const wirePaths = useMemo(() => scene.wires.map(({ parent, children }, index) =>
    wirePath(parent, children, renderedColumns[index])), [scene, renderedColumns]);
  const syncRenderWindow = (frame: HTMLDivElement) => {
    if (!hasLongColumn) return;
    const top = Math.floor(frame.scrollTop / renderScrollStep) * renderScrollStep;
    setRenderWindow(current => current?.folderId === chosen && current.top === top ? current : { folderId: chosen, top });
  };
  const foreground = previewId && visibleFolders.has(previewId) ? previewId : undefined;
  const editable = editId === undefined ? undefined : data.nodes.get(editId);
  const searching = query !== undefined;
  // Automatic opening shows an empty search field before the first click.
  const hasSearchText = Boolean(query?.trim());
  const results = useBookmarkSearchResults(data, query, googleOnly);
  const matches = useMemo(() => {
    const ids = new Set<string>();
    for (const { node } of results) if (node) ids.add(node.id);
    return ids;
  }, [results]);
  const selectedIndex = results.length ? Math.max(0, results.findIndex(({ id }) => id === resultId)) : -1;
  const selectedId = results[selectedIndex]?.id;
  const selected = results[selectedIndex];
  const selectedUrl = data.repository || googleOnly ? undefined : selected?.history?.url ?? selected?.node?.url;
  useLayoutEffect(() => {
    // Let the first history match take focus when Google was the only provisional result.
    if (!googleOnly && resultId !== selectedId && (resultId || selectedId !== "google-search")) setResultId(selectedId);
  }, [googleOnly, resultId, selectedId]);
  const highlightedId = searching ? results[selectedIndex]?.node?.id : locatedId;
  const activeTrail = highlightedId && data.nodes.has(highlightedId) ? pathTo(data, highlightedId) : trail;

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

  const {
    resetPointerPan, resetCameraPan, centerCamera, resumeFromView, manualOffset, suppressMiddleClick, suppressPanClick,
    startDrag, dragCamera, endDrag, endUnmovedMiddleDrag, moveCamera,
  } = useBookmarkCamera({
    active, viewport, itemDrag, centerY: size.centerY, marginX, rootScrollTop,
    pointerSensitivity, panningDisabled: Boolean(editorOpen || addTarget),
    onDragStart: () => setHoveredId(undefined),
    canFollowPointer: event => !(event.target as Element | undefined)?.closest?.("[data-tools-for], [data-folder-menu-for], .bm-origin")
      && !editorOpen && !addTarget && !styleNode && !removeNode && !moveNode && !folderOpening
      && !redirectInProgress.current && !isAtLastDrop(event),
  });

  const startSearch = () => {
    pendingLinkOpening.current = undefined;
    resetCameraPan();
    searchReturnFocus.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setResultId(undefined);
  };
  const closeSearch = (restoreFocus = true) => {
    if (pendingLinkOpening.current?.fromSearch) pendingLinkOpening.current = undefined;
    restoreSearchFocus.current = restoreFocus;
    searchView.current = undefined;
    setQuery(undefined);
    setUrlDraft(undefined);
    setGoogleOnly(false);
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
  }, [searching, redirecting, editingUrl]);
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
      : hoveredNode?.url !== undefined && hoveredId !== closedLinkMenuId
        ? ".bm-point[data-hovered]:not([data-link-menu-closed]) .bm-link-tools"
        : ".bm-point:has(:focus-visible):not([data-link-menu-closed]) .bm-link-tools");
    if (!menu?.dataset.toolsFor) return;
    const frame = viewport.current;
    const owner = buttonFor(menu.dataset.toolsFor);
    if (!frame || !owner) return;
    const corner = frame.closest(".bm-dialog")?.querySelector(".bm-library-trigger");
    const folder = menu.classList.contains("bm-folder-tools");
    const ancestors = pathTo(data, menu.dataset.toolsFor).slice(0, -1).map(buttonFor);
    const covered: { point: HTMLElement; overlap: boolean }[] = [];
    const place = () => {
      const view = frame.getBoundingClientRect();
      const row = owner.getBoundingClientRect();
      if (view.width && view.height && row.width) {
        const width = menu.getBoundingClientRect().width;
        const position = menuPlacement(view, row, width, menu.scrollHeight * mapZoom, folder, corner?.getBoundingClientRect());
        if (menu.dataset.side !== position.side) menu.dataset.side = position.side;
        menu.style.left = (position.x - row.left) / mapZoom + "px";
        menu.style.top = (position.y - row.top) / mapZoom + "px";
        menu.style.maxHeight = Math.floor(position.maxHeight / mapZoom) + "px";
        menu.toggleAttribute("data-scroll", menu.scrollHeight > menu.clientHeight);
        menu.toggleAttribute("data-offscreen", row.bottom < view.top || row.top > view.bottom ||
          row.right < view.left || row.left > view.right);
      }
      const bounds = menu.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      // Read every ancestor before invalidating styles on any of them.
      covered.length = 0;
      for (const button of ancestors) {
        const point = button?.closest<HTMLElement>(".bm-point[data-path], .bm-origin[data-folder]");
        if (!button || !point) continue;
        const rect = button.getBoundingClientRect();
        const overlap = rect.left < bounds.right && rect.right > bounds.left
          && rect.top < bounds.bottom && rect.bottom > bounds.top;
        if (overlap !== point.hasAttribute("data-menu-covered")) covered.push({ point, overlap });
      }
      for (const { point, overlap } of covered) point.toggleAttribute("data-menu-covered", overlap);
    };
    place();
    frame.addEventListener("scroll", place);
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    observer.observe(frame);
    if (corner) observer.observe(corner);
    return () => {
      frame.removeEventListener("scroll", place);
      observer.disconnect();
      ancestors.forEach(button => button?.parentElement?.removeAttribute("data-menu-covered"));
      menu.removeAttribute("data-offscreen");
    };
  }, [active, data, draggedId, focusId, folderMenuId, closedLinkMenuId, hoveredId, renderedColumns]);
  const moveTo = (id: string, center: boolean) => {
    const frame = viewport.current;
    const button = buttonFor(id);
    if (!frame || !button) return;
    if (id === top && center) {
      centerCamera((data.root.children?.length ?? 0) <= longColumnSize);
      return;
    }
    const visible = frame.getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    resumeFromView.current = true;
    if (!visible.width || !visible.height) return;
    const wire = center ? scene.wires.find(wire => wire.parent.node.id === id) : undefined;
    const first = wire?.children[0];
    const span = wire && first ? (first.x + Math.max(...wire.children.slice(0, 3).map(row => row.width))
      - wire.parent.x - wire.parent.width) * mapZoom : 0;
    const left = revealRange(bounds.left - visible.left + frame.scrollLeft, bounds.right - visible.left + frame.scrollLeft,
        frame.scrollLeft, visible.width, 0, span);
    const above = wire && first ? Math.max(0, wire.parent.y - first.y) * mapZoom : 0;
    const last = wire?.children.at(-1);
    const fits = last && first && (last.y - first.y + first.height) * mapZoom + 32 <= visible.height - size.inset;
    const end = fits ? last : wire?.children[2] ?? first;
    const below = wire && end ? Math.max(0, end.y - wire.parent.y) * mapZoom : 0;
    const y = revealRange(bounds.top - visible.top + frame.scrollTop, bounds.bottom - visible.top + frame.scrollTop,
        frame.scrollTop + size.inset, visible.height - size.inset, above, below) - size.inset;
    const boundedLeft = Math.max(0, Math.min(left, frame.scrollWidth - frame.clientWidth));
    const boundedTop = Math.max(0, Math.min(y, frame.scrollHeight - frame.clientHeight));
    if (boundedLeft !== frame.scrollLeft || boundedTop !== frame.scrollTop) {
      resetCameraPan();
      manualOffset.current = { left: boundedLeft - marginX, top: boundedTop - rootScrollTop };
      frame.scrollTo({ left: boundedLeft, top: boundedTop, behavior: "auto" });
    }
  };
  const focusButton = (id: string, center = false) => {
    const button = buttonFor(id);
    if (!button && visiblePoints.has(id) && id !== focusId) {
      cameraTarget.current = { id, center: false };
      setFocusId(id);
      return;
    }
    button?.focus({ preventScroll: true });
    moveTo(id, center);
  };
  const enter = (id: string, { collapse, locate, exclusive }: { collapse?: string; locate?: string; exclusive?: boolean } = {}) => {
    pendingLinkOpening.current = undefined;
    resetCameraPan();
    const path = pathTo(data, id);
    const next = new Set(expanded);
    const index = trail.indexOf(id);
    const prune = collapse ?? (index >= 0 ? trail[index + 1] : undefined);
    if (id === top && !collapse && !locate) next.clear();
    else if (prune && !locate) {
      for (const open of next) if (pathTo(data, open).includes(prune)) next.delete(open);
    }
    if (exclusive) {
      const parent = path.at(-2);
      for (const open of next) {
        const branch = pathTo(data, open);
        const level = branch.indexOf(parent ?? "");
        if (level >= 0 && branch[level + 1] && branch[level + 1] !== id) next.delete(open);
      }
    }
    for (const ancestor of path.slice(1)) next.add(ancestor);
    setExpanded(next);
    collapsed.current = collapse;
    setFolderMenuId(undefined);
    setHoveredId(undefined);
    setClosedLinkMenuId(undefined);
    setLocatedId(locate);
    const target = locate ?? collapse ?? id;
    const anchor = (collapse || exclusive !== undefined) && !locate
      ? buttonFor(target)?.getBoundingClientRect() : undefined;
    cameraTarget.current = { id: target, center: !collapse, focus: true, anchor };
    setSelection(path);
    setFocusId(target);
    setNotice(undefined);
  };
  const collapseFolder = (node: Bookmark) => {
    enter(trail.includes(node.id) ? node.parentId ?? top : chosen, { collapse: node.id });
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
      return [{ id, url: node.url, path: pathTo(data, id) }];
    });
    if (!links.length) { setNotice("emptyFolder"); return; }
    const blocker = openingBlocker(links.flatMap(link => link.path));
    if (blocker) { setNotice(blocker); return; }

    setNotice(undefined);
    openingFolder.current = true;
    void openBookmarkTabs(links.map(({ id, url, path }) => ({ id, url, isPrivate: path.some(storedPrivateRule) })))
      .catch(error => setNotice(error instanceof PrivateAccessRequired ? "private" : "openFolder"))
      .finally(() => { openingFolder.current = false; });
  };
  const requestOpenFolder = (folder: Bookmark) => {
    if (data.repository || folder.id === top || openingFolder.current || folderOpening || editorOpen || addTarget || removeNode) return;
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
  const activate = (node: Bookmark, backgroundTab = false, fromSearch = false, additive = false) => {
    if (redirectInProgress.current) return;
    pendingLinkOpening.current = undefined;
    if (node.url === undefined) {
      if (fromSearch) closeSearch();
      if (backgroundTab) requestOpenFolder(node);
      else if (!fromSearch && expanded.has(node.id)) collapseFolder(node);
      else enter(node.id, { exclusive: !fromSearch && !additive });
      return;
    }
    if (data.repository) {
      if (searching) closeSearch(false);
      if (fromSearch || (node.parentId && node.parentId !== top && !expanded.has(node.parentId))) {
        enter(node.parentId ?? top, { locate: node.id });
      }
      readChapter?.(node.url);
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
    launch(node.url, path.some(storedPrivateRule), backgroundTab, fromSearch, node.id);
  };
  const launch = (url: string, isPrivate: boolean, backgroundTab: boolean, fromSearch: boolean, id?: string) => {
    if (fromSearch) closeSearch();
    setNotice(undefined);
    const redirect = backgroundTab ? undefined : Symbol();
    if (redirect) {
      redirectInProgress.current = redirect;
      setRedirecting("opening");
      resetCameraPan();
    }
    void openBookmark(url, isPrivate, backgroundTab, id)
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
  const locateResult = () => {
    const node = selectedId && data.nodes.get(selectedId);
    if (!node) return;
    closeSearch(false);
    enter(node.parentId ?? top, { locate: node.id });
  };
  const openResult = ({ node, history, address }: SearchResult, background = false) => {
    if (address) return launch(address, false, background, !background);
    if (history) return launch(history.url, false, background, !background);
    if (node) return activate(node, background, !background);
    if (data.repository || !query?.trim() || redirectInProgress.current) return;
    const google = new URL("https://www.google.com/search");
    google.searchParams.set("q", query);
    launch(google.href, false, background, !background);
  };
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
    repository: data.repository, matches, highlightedId,
    appearance,
    customize: id => {
      resetCameraPan();
      setFolderMenuId(undefined);
      setStyleId(id);
    },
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
    canMove: node => !data.repository && !organizing && canDragBookmark(data, node),
    requestMove: node => {
      if (!graph.canMove(node) || addTarget || editorOpen || moveNode) return;
      resetCameraPan();
      setFolderMenuId(undefined);
      setNotice(undefined);
      setOrganizeFailure(undefined);
      setMoved(undefined);
      setMoveNode(node);
    },
    requestRemoval: node => {
      if (!canRemove(node) || addTarget || editorOpen || removeNode) return;
      resetCameraPan();
      setNotice(undefined);
      setRemoveNode(node);
    },
  };

  // Memoized rows only read presentation data during render. Route events
  // through the latest committed handlers so edits and drag guards stay current.
  const latestGraph = useRef(graph);
  useLayoutEffect(() => { latestGraph.current = graph; });
  const branchGraph = useMemo<GraphState>(() => ({
    ...graph,
    customize: id => latestGraph.current.customize(id),
    setPrivacy: (id, enabled) => latestGraph.current.setPrivacy(id, enabled),
    setOrder: (id, mode) => latestGraph.current.setOrder(id, mode),
    focusOrder: id => latestGraph.current.focusOrder(id),
    toggleFolderMenu: node => latestGraph.current.toggleFolderMenu(node),
    focus: node => latestGraph.current.focus(node),
    activate: (...args) => latestGraph.current.activate(...args),
    edit: node => latestGraph.current.edit(node),
    add: target => latestGraph.current.add(target),
    requestMove: node => latestGraph.current.requestMove(node),
    requestRemoval: node => latestGraph.current.requestRemoval(node),
  }), [data, rootLabel, styleDrafts, privacyDrafts, organizing, matches, highlightedId,
    faviconRevision, dropTarget, folderMenuId, closedLinkMenuId]);

  useLayoutEffect(() => {
    const frame = viewport.current;
    if (!active || !frame) return;
    const controls = frame.closest(".bm-layout")!.querySelectorAll<HTMLElement>(
      ".bm-search, .bm-trail:not([data-at-root]), .bm-spotify");
    const resize = () => {
      const width = frame.clientWidth, height = frame.clientHeight;
      if (!width || !height) return;
      let inset = 0;
      for (const control of Array.from(controls)) {
        inset = Math.max(inset, control.offsetTop + control.offsetHeight);
      }
      inset = Math.min(inset, Math.max(0, height - 70));
      setSize(current => {
        const resized = current.width !== width || current.height !== height;
        if (!resized && current.inset === inset) return current;
        // Showing the trail must not recenter the map after the click.
        const centerY = resized || chosen === top ? (height + inset) / 2 : current.centerY;
        return { width, height, centerY, inset };
      });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(frame);
    controls.forEach(control => observer.observe(control));
    return () => observer.disconnect();
  }, [active, chosen, searching, editorOpen, addTarget, spotify]);

  useLayoutEffect(() => {
    if (!active) {
      lastOrigin.current = undefined;
      manualOffset.current = { left: 0, top: 0 };
      resetCameraPan();
      setHoveredId(undefined);
      setFolderMenuId(undefined);
      setClosedLinkMenuId(undefined);
      setQuery(undefined);
      setUrlDraft(undefined);
      setGoogleOnly(false);
      setLocatedId(undefined);
      searchView.current = undefined;
      setRemoveNode(undefined);
      setMoveNode(undefined);
      setMoved(undefined);
      setStyleId(undefined);
      setFolderOpening(undefined);
      return;
    }
    const frame = viewport.current;
    if (!frame) return;
    if (frame.clientWidth === size.width && frame.clientHeight === size.height) {
      const previous = lastOrigin.current;
      if (!previous || previous.size !== size || previous.top !== rootScrollTop) {
        resetCameraPan();
        if (previous?.left !== marginX) {
          frame.scrollLeft = previous ? frame.scrollLeft + marginX - previous.left : marginX;
        }
        if (previous?.top !== rootScrollTop) {
          frame.scrollTop = previous ? frame.scrollTop + rootScrollTop - previous.top : rootScrollTop;
        }
        lastOrigin.current = { left: marginX, top: rootScrollTop, size };
        if (previous && previous.size !== size && !cameraTarget.current && !itemDrag.current && !frame.hasAttribute("data-dragging")) {
          const resized = previous.size.width !== size.width || previous.size.height !== size.height;
          moveTo(visiblePoints.has(focusId) ? focusId : chosen, resized);
        }
      }
    }
    const intent = cameraTarget.current;
    if (intent) {
      cameraTarget.current = undefined;
      // A nested click can promote a previously displaced comparison group.
      // Preserve the clicked center before revealing any newly visible children.
      const rect = intent.anchor && buttonFor(intent.id)?.getBoundingClientRect();
      if (rect && intent.anchor) {
        frame.scrollLeft += rect.left - intent.anchor.left + (rect.width - intent.anchor.width) / 2;
        frame.scrollTop += rect.top - intent.anchor.top;
        manualOffset.current = { left: frame.scrollLeft - marginX, top: frame.scrollTop - rootScrollTop };
      }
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
    if (searching && !searchView.current && (lastOrigin.current || !frame.clientWidth)) {
      searchView.current = { left: frame.scrollLeft, top: frame.scrollTop, offset: { ...manualOffset.current } };
    }
  }, [active, chosen, data, focusId, scene, marginX, rootScrollTop, size.width, size.height, visiblePoints, resetCameraPan, searching]);

  useLayoutEffect(() => {
    if (!active) {
      setSelection([top]);
      setExpanded(new Set());
      setFocusId(top);
      collapsed.current = undefined;
      return;
    }
    // Rebuild ancestry after external moves and discard missing branches.
    const next = new Set<string>();
    for (const id of expanded) {
      for (const ancestor of pathTo(data, id).slice(1)) next.add(ancestor);
    }
    setExpanded(next);
    if (!data.nodes.has(focusId) || selection.length !== trail.length || trail.some((id, i) => id !== selection[i])) {
      setSelection(trail);
      setFocusId(chosen);
      if (!searching) cameraTarget.current = { id: chosen, center: true, focus: true };
    }
    if (!hoveredNode) setHoveredId(undefined);
  }, [active, data.nodes]);

  useLayoutEffect(() => {
    // Reveal the relocated item only after the new snapshot includes its new parent.
    if (!active || !moved?.locate || data.nodes.get(moved.id)?.parentId !== moved.parentId) return;
    enter(moved.parentId, { locate: moved.id });
    setMoved({ ...moved, locate: false });
  }, [active, moved, data]);

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || styleNode || removeNode || moveNode || folderOpening || redirectInProgress.current) return;
    const key = event.key;
    if (key === "Escape") {
      pendingLinkOpening.current = undefined;
      event.preventDefault();
      event.stopPropagation();
      if (itemDrag.current?.active) cancelItemDrag();
      else if (addTarget) closeAddItem();
      else if (editorOpen) closeEditor();
      else if (editingUrl) setUrlDraft(undefined);
      else if (searching) {
        resetCameraPan();
        const view = searchView.current;
        if (view) {
          manualOffset.current = view.offset;
          viewport.current?.scrollTo({ left: view.left, top: view.top });
        }
        closeSearch();
      }
      else if (folderMenuId !== undefined) {
        if ((event.target as Element).closest?.(".bm-folder-tools")) {
          buttonFor(folderMenuId)?.focus({ preventScroll: true });
        }
        setFolderMenuId(undefined);
      }
      else if (hoveredNode?.url && closedLinkMenuId !== hoveredId) {
        setClosedLinkMenuId(hoveredId);
        if ((event.target as Element).closest?.(".bm-link-tools")) buttonFor(hoveredNode.id)?.focus({ preventScroll: true });
      }
      else if (hoveredId && visibleFolders.size > expanded.size) {
        collapsed.current = hoveredId;
        setHoveredId(undefined);
        if (!pinnedScene.pointsById.has(focusId)) focusButton(chosen);
      }
      else if (chosen !== top) collapseFolder(data.nodes.get(chosen)!);
      else if (expanded.size) {
        const last = Array.from(expanded).reverse().find(id => data.nodes.has(id));
        if (last) collapseFolder(data.nodes.get(last)!);
      }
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
      const input = searchInput.current;
      if (!input || event.target !== input) return;
      if (urlDraft) {
        if (key === "Enter") {
          event.preventDefault();
          const destination = searchAddress(urlDraft.value) ?? bookmarkUrl(urlDraft.value);
          if (!destination) return;
          const path = urlDraft.sourceId ? pathTo(data, urlDraft.sourceId) : [];
          const blocker = urlDraft.sourceId && openingBlocker(path);
          if (blocker) return setNotice(blocker);
          launch(destination, urlDraft.private || path.some(storedPrivateRule), false, true);
        }
        return;
      }
      if (key === "Tab" && !event.shiftKey && selectedUrl) {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        pendingLinkOpening.current = undefined;
        const sourceId = selected.node?.id;
        setUrlDraft({ value: selectedUrl, sourceId, private: !!sourceId && pathTo(data, sourceId).some(privateRule) });
        return;
      }
      if (!data.repository && !event.shiftKey && !event.repeat && input.selectionStart === input.selectionEnd &&
          ((!googleOnly && key === "ArrowRight" && input.selectionEnd === input.value.length) ||
           (googleOnly && key === "ArrowLeft" && input.selectionStart === 0))) {
        event.preventDefault();
        event.stopPropagation();
        setGoogleOnly(!googleOnly);
        return;
      }
      if (key === "Enter" && selectedIndex >= 0) {
        event.preventDefault();
        openResult(results[selectedIndex]);
      }
      if ((key === "ArrowUp" || key === "ArrowDown") && results.length) {
        event.preventDefault();
        if (googleOnly) return;
        const step = key === "ArrowDown" ? 1 : -1;
        setResultId(results[(selectedIndex + step + results.length) % results.length].id);
      }
      return;
    }
    const itemId = target.closest<HTMLElement>("button[data-bookmark-id]")?.dataset.bookmarkId;
    if (itemId && !event.shiftKey && shortcut === "m") {
      const node = data.nodes.get(itemId);
      if (node && graph.canMove(node)) {
        event.preventDefault();
        if (!event.repeat) graph.requestMove(node);
      }
      return;
    }
    if (itemId && !event.shiftKey && (key === "Home" || key === "End")) {
      const parent = data.nodes.get(itemId)?.parentId;
      const siblings = (parent ? data.nodes.get(parent) : data.root)?.children;
      const next = key === "Home" ? siblings?.[0] : siblings?.at(-1);
      if (next) {
        event.preventDefault();
        resetCameraPan();
        focusButton(next.id);
      }
      return;
    }
    if (shortcut === "r") {
      event.preventDefault();
      event.stopPropagation();
      enter(top);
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
      enter(data.nodes.get(chosen)?.parentId || top);
      return;
    }
    if (!["ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft"].includes(key) || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    resetCameraPan();
    setLocatedId(undefined);
    const id = (event.target as Element).closest<HTMLElement>("[data-bookmark-id]")?.dataset.bookmarkId;
    const child = id ? visiblePoints.get(id)?.node : undefined;
    const parent = (child?.parentId && data.nodes.get(child.parentId)) || data.root;
    const children = parent.children ?? [];
    const index = child ? children.findIndex(node => node.id === child.id) : -1;
    if (key === "ArrowLeft" && child && expanded.has(child.id)) {
      collapseFolder(child);
      return;
    }
    if (key === "ArrowRight" && child && child.url === undefined) {
      if (!expanded.has(child.id)) enter(child.id, { exclusive: true });
      else if (child.children?.length) focusButton(child.children[0].id);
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
  const { startItemDrag, trackItemDrag, finishItemDrag, cancelItemDrag, suppressItemClick, isAtLastDrop, resetDropPointer } = useBookmarkDrag({
    active, disabled: () => Boolean(organizationWrite.current || searching || editorOpen || addTarget || styleNode || removeNode || moveNode || folderOpening),
    data, chosen, renderedColumns, visiblePoints, canvas, itemDrag, viewport, setDraggedId, setDropTarget, resetCameraPan,
    onScroll: () => { resumeFromView.current = true; },
    onDragActivated: () => {
      setFolderMenuId(undefined);
      setMoved(undefined);
    },
    onHover: setHoveredId,
    onEnter: enter,
    onDrop: (id, target) => {
      if (buttonFor(id) === document.activeElement) droppedFocus.current = { id, snapshot: data };
      if (!target.trail && target.parentId !== chosen) setHoveredId(target.parentId);
      organize(async () => {
        if (await moveBookmark(id, target, data.nodes.get(id)?.parentId)) setMoved({ id, parentId: target.parentId });
      });
    },
  });
  const onItemPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    pendingLinkOpening.current = undefined;
    suppressItemClick.current = false;
    suppressPanClick.current = false;
    suppressMiddleClick.current = false;
    if (event.button !== 2 && folderMenuId !== undefined
      && !(event.target as Element).closest(".bm-folder-menu, [data-tools-for]")) setFolderMenuId(undefined);
    resetDropPointer();
    resetPointerPan();
    if (!data.repository) startItemDrag(event);
  };

  const toggleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if (editorOpen || addTarget || styleNode || removeNode || moveNode || folderOpening || itemDrag.current?.active) return;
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
    if (dragCamera(event) || hasSearchText) return;
    if (event.pointerType !== "mouse" || editorOpen || addTarget || styleNode || removeNode || moveNode || folderOpening) {
      resetCameraPan();
      return;
    }
    // The first movement after entering an unfocused page can have zero
    // movementX/Y. Ignore only retargeting at an already observed position.
    if (event.nativeEvent.isTrusted) {
      if (lastPointer.current?.x === event.clientX && lastPointer.current.y === event.clientY) return;
      lastPointer.current = { x: event.clientX, y: event.clientY };
    }
    const tools = target.closest<HTMLElement>("[data-tools-for], [data-folder-menu-for]");
    if (tools || target.closest(".bm-origin")) resetPointerPan();
    const item = target.closest<HTMLButtonElement>("button[data-bookmark-id]");
    const id = item?.dataset.bookmarkId ?? tools?.dataset.toolsFor ?? tools?.dataset.folderMenuFor;
    let nextHover = hoveredId;
    let approachingMenu = false;
    if (id !== collapsed.current) collapsed.current = undefined;
    if (id === top || (id && id === collapsed.current)) nextHover = undefined;
    else if (id !== hoveredId) {
      const point = id === undefined ? undefined : visiblePoints.get(id);
      const hovered = hoveredId === undefined ? undefined : visiblePoints.get(hoveredId);
      const anchor = hoverAnchor.current;
      const hoverButton = hovered && anchor?.id === hoveredId && buttonFor(hovered.node.id);
      const isChild = point && point.node.parentId === hoveredId;
      const isParent = id !== undefined && id === hovered?.node.parentId;
      const isSibling = point && point.node.parentId === hovered?.node.parentId;
      let approaching = false;
      if (hovered && hoverButton && anchor && anchor.id === hoveredId) {
        const pointer = { x: event.clientX, y: event.clientY };
        const margin = 6;
        const actions = ((hovered.node.url !== undefined && hoveredId !== closedLinkMenuId) || folderMenuId === hoveredId)
          ? hoverButton.parentElement?.querySelector<HTMLElement>(".bm-node-tools") : undefined;
        if (actions) {
          const side = (actions.dataset.side as MenuSide | undefined) ?? (hovered.node.url === undefined ? "left" : "right");
          // A diagonal towards the actions may cross another row. Purely
          // vertical travel still switches rows immediately, without a timer.
          approaching = approachingTools(anchor, pointer, actions.getBoundingClientRect(), side, margin);
          approachingMenu = approaching;
        }
        const canvasBounds = !approaching && !isChild && !isParent && !isSibling
          ? canvas.current?.getBoundingClientRect() : undefined;
        if (canvasBounds) {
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
              const preceding = scene.wires.find(wire => wire.parent.node.id === incoming.parent.node.parentId);
              approaching = isBetweenPreviewRows(incoming, hovered, position) ||
                isAlongPreviewRows(incoming, hovered, position, tolerance) ||
                (!!preceding && (!point || !preceding.children.includes(point)) &&
                  isInPreviousColumnApproach(preceding, incoming.parent, hovered, toCanvas(anchor), position, tolerance));
            }
          }
        }
      }
      if (!approaching) nextHover = point?.node.id;
    }
    if (approachingMenu && !itemDrag.current) {
      resetPointerPan();
      event.stopPropagation();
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
      onPointerDownCapture={onItemPointerDown}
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
        if ((!suppressItemClick.current && !suppressPanClick.current) || event.detail === 0) return;
        suppressItemClick.current = false;
        suppressPanClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}>
      {spotify && <SpotifyMiniPlayer key={spotify.session} settings={spotify} active={active}
        showPlayer={chosen === top && spotify.enabled} openSettings={openMapSettings} onArtwork={onSpotifyArtwork} />}
      <nav className="bm-trail" aria-label={t("Bookmark path")} data-at-root={chosen === top || undefined}>
        {trail.map(id => <UiSurfaceButton key={id} data-trail-id={id}
          data-drop={dropTarget?.trail && dropTarget.parentId === id ? "inside" : undefined} aria-current={id === chosen ? "location" : undefined} onClick={() => enter(id)}>
          {id === top ? originLabel : data.nodes.get(id)?.title || t("Unnamed folder")}
        </UiSurfaceButton>)}
      </nav>
      <div className="bm-stage"
        onClick={() => { setLocatedId(undefined); if (searching) closeSearch(false); }}
        onAuxClick={() => { if (searching) closeSearch(false); }}>
        <div className="bm-viewport" ref={viewport} onPointerDown={startDrag} onPointerMove={pan}
          onContextMenu={data.repository ? undefined : toggleContextMenu}
          onFocus={event => {
            const button = event.target;
            if (locatedId && button.dataset.bookmarkId !== locatedId) setLocatedId(undefined);
            const label = button.querySelector("span");
            if (button.matches(".bm-major:focus-visible") && label && label.scrollWidth > label.clientWidth) {
              setFocusTitle({ text: label.textContent ?? button.title, above: button.getBoundingClientRect().top > size.height / 2 });
            }
          }}
          onBlur={event => {
            setFocusTitle(undefined);
            const menu = event.target.closest("[data-menu-open]");
            if (menu && event.relatedTarget?.closest?.("[data-menu-open]") !== menu) setFolderMenuId(undefined);
            const link = event.target.closest("[data-link-menu-closed]");
            if (link && event.relatedTarget?.closest?.("[data-link-menu-closed]") !== link) setClosedLinkMenuId(undefined);
          }}
          onMouseDown={preventMiddleAutoScroll}
          onScroll={event => syncRenderWindow(event.currentTarget)} onPointerLeave={event => {
            lastPointer.current = undefined;
            endUnmovedMiddleDrag(event);
            collapsed.current = undefined;
            if (event.pointerType === "mouse") {
              if (folderMenuId !== undefined && !menuHasFocusedOrder()) setFolderMenuId(undefined);
              setClosedLinkMenuId(undefined);
            }
            if (!hasSearchText && !editorOpen && !addTarget && !itemDrag.current?.active && !isAtLastDrop(event) && !hasFocusedOrder(viewport.current)) setHoveredId(undefined);
          }}
          onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
          <div className="bm-world" style={{ padding: `${marginY}px ${marginX}px` }}>
            <div className="bm-scrim" aria-hidden="true" />
            <div className="bm-canvas" ref={canvas} style={{ width: scene.width, height: scene.height, zoom: mapZoom,
              "--bm-toggle-width": folderToggleWidth + "px", "--bm-menu-max": Math.max(1, (size.width - 12) / mapZoom) + "px" } as React.CSSProperties}>
              <svg width={scene.width} height={scene.height} className="bm-wires" aria-hidden="true">
                {scene.wires[0] && <path d={wirePaths[0]} />}
              </svg>
              {(scene.wires.length > 1 || scene.empty.length > 0) && <svg width={scene.width} height={scene.height} className="bm-wires bm-preview-wires" aria-hidden="true">
                {scene.empty.map(child => {
                  const parent = visiblePoints.get(child.node.id) ?? scene.origin;
                  return <path key={"empty-" + child.node.id} d={wirePath(parent, [child])} />;
                })}
                {scene.wires.slice(1).map(({ parent }, index) =>
                  <path key={parent.node.id} data-foreground={parent.node.id === foreground || undefined}
                    strokeDasharray={expanded.has(parent.node.id) ? undefined : "5 4"}
                    d={wirePaths[index + 1]} />)}
              </svg>}
              {activeTrail.length > 1 && <svg width={scene.width} height={scene.height} className="bm-wires bm-active-wires" aria-hidden="true">
                {activeTrail.slice(1).map((id, index) => {
                  const parent = index ? visiblePoints.get(activeTrail[index]) : scene.origin;
                  const child = visiblePoints.get(id);
                  return parent && child && <path key={id} d={wirePath(parent, [child])} />;
                })}
              </svg>}
              <div className="bm-origin"
                data-drop={dropTarget && !dropTarget.trail && !dropTarget.referenceId && dropTarget.parentId === top ? "inside" : undefined}
                style={{ left: scene.origin.x, top: scene.origin.y, width: scene.origin.width }}>
                <UiSurfaceButton data-bookmark-id={top} title={originLabel} onClick={() => enter(top)}
                  onAuxClick={event => { if (event.button === 1) requestOpenFolder(data.root); }}>
                  {originLabel}
                </UiSurfaceButton>
              </div>
              <ul>
                {/* Virtual rows need their actions only while interacting with them. */}
                {renderedPoints.map(point => <Branch key={point.node.id} point={point} graph={branchGraph} expanded={visibleFolders.has(point.node.id)} pinned={expanded.has(point.node.id)} activePath={activeTrail.includes(point.node.id)}
                  mountTools={!hasLongColumn || point.node.id === focusId || point.node.id === hoveredId || point.node.id === folderMenuId}
                  foreground={foreground !== undefined && point.node.parentId === foreground} hovered={point.node.id === hoveredId} />)}
                {scene.empty.map(parent => <li key={"empty-" + parent.node.id} className="bm-empty"
                  style={{ position: "absolute", left: parent.x, top: parent.y - 14 }}>
                  {t(parent.node.id === top ? "No bookmarks yet." : "Empty folder")}
                </li>)}
              </ul>
            </div>
          </div>
        </div>
      </div>
      {!editorOpen && !addTarget && <BookmarkSearchPanel data={data} query={query} results={results}
        googleOnly={googleOnly} canEditUrl={!!selectedUrl} draft={urlDraft?.value}
        selectedIndex={selectedIndex} faviconRevision={faviconRevision} searchButton={searchButton}
        searchInput={searchInput} selectedResult={selectedResult} startSearch={startSearch} closeSearch={closeSearch}
        onQueryChange={value => {
          if (urlDraft && value) return setUrlDraft({ ...urlDraft, value });
          if (!value) {
            setUrlDraft(undefined);
            setGoogleOnly(false);
          }
          pendingLinkOpening.current = undefined;
          if (value.trim()) setHoveredId(undefined);
          setQuery(value);
          setResultId(undefined);
        }}
        onSelect={setResultId} onLocate={locateResult}
        onOpen={openResult} />}
      {focusTitle && <div className="bm-focus-title" data-above={focusTitle.above || undefined} aria-hidden="true">{focusTitle.text}</div>}
      {editable && <EditBookmark key={editable.id} node={editable} hidden={!editorOpen} onClose={closeEditor} />}
      {addTarget && <AddBookmarkItem target={addTarget} inFlight={creatingItem} onClose={closeAddItem} onCreated={node => {
        addedItem.current = node.id;
        setAddTarget(undefined);
      }} />}
      {active && styleNode && <FolderAppearance node={styleNode} value={appearance(styleNode.id)}
        draft={styleDrafts[styleNode.id]} change={patch => changeStyle(styleNode.id, patch)}
        close={() => { setStyleId(undefined); focusButton(styleNode.id); }} />}
      {active && moveNode && <BookmarkMove data={data} item={moveNode}
        cancel={() => {
          setMoveNode(undefined);
          focusButton(buttonFor(moveNode.id) ? moveNode.id : chosen);
        }}
        moved={parentId => {
          setMoveNode(undefined);
          setMoved({ id: moveNode.id, parentId, locate: true });
          reload();
        }} />}
      {active && removeNode && <RemoveBookmark node={removeNode}
        onCancel={() => {
          setRemoveNode(undefined);
          focusButton(buttonFor(removeNode.id) ? removeNode.id : chosen);
        }}
        onRemoved={() => {
          setRemoveNode(undefined);
          if (chosen === removeNode.id) enter(removeNode.parentId ?? top);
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
      {active && !styleNode && pendingStyle && !notice && !organizing && !organizeFailure && !loadFailed &&
        <UiNotice as="div" className="bm-notice">
          <strong>{bookmarkTitle(data.nodes.get(pendingStyle)!)}</strong>
          <SaveStatus slot={styleDrafts[pendingStyle]} />
        </UiNotice>}
      {draggedId && <UiNotice as="div" className="bm-notice bm-drop-hint" role="status">
        {dropHint(data, dropTarget)}
      </UiNotice>}
      {organizeFailure && <UiAsyncState className="bm-notice" kind="error"
        text={t("Could not save the bookmark order.")} retry={t("Try again")} onRetry={organizeFailure} />}
      {!organizing && !organizeFailure && notice === "refresh" && !loadFailed && !isCurrent(data)
        && <UiAsyncState className="bm-notice" kind="loading" text={t("Loading bookmarks…")} />}
      {!organizing && !organizeFailure && notice && notice !== "refresh" && notice !== "saving" && <UiNotice as="div" className="bm-notice" role="alert">
        {notice === "private" && t("Allow the extension in private mode to open this bookmark.")}
        {notice === "open" && t("Could not open this bookmark.")}
        {notice === "openFolder" && t("Could not open all bookmarks in this folder.")}
        {notice === "emptyFolder" && t("No links to open in this folder.")}
        {notice === "saveError" && t("Bookmark change could not be saved.")}
        {notice === "private" && <UiButton className="ui-button-secondary ui-button-compact" onClick={() => void openPrivateSettings().catch(() => setNotice("open"))}>{t("Extension settings")}</UiButton>}
      </UiNotice>}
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
    <UiSurfaceButton className="bm-trigger" aria-label={t("Bookmark map")} title={t("Bookmark map")}
      aria-controls={map.id} aria-expanded={map.active} onClick={event => map.open(event.currentTarget)}
      onPointerEnter={event => { if (event.pointerType === "mouse") map.open(event.currentTarget); }}>
      <Icon name="star" size="1em" />
    </UiSurfaceButton>
  );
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
  const mapSettingsButton = useRef<HTMLButtonElement>(null);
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
    for (const layer of [element?.querySelector<HTMLElement>(".bm-spotify-viewer"), background]) {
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
    // Keep inherited properties off the dialog. Only the wallpaper and the
    // optional artwork viewer move, and the viewer can open between frames.
    const motionLayers = () => [background, element.querySelector<HTMLElement>(".bm-spotify-viewer")];
    let pending: number | undefined;
    let clientX = 0, clientY = 0;
    const cancelBackground = () => {
      if (pending !== undefined) page.cancelAnimationFrame(pending);
      pending = undefined;
    };
    const centerBackground = () => {
      cancelBackground();
      if (!element.open) return;
      for (const layer of motionLayers()) {
        if (!layer) continue;
        layer.style.removeProperty("--bm-background-x");
        layer.style.removeProperty("--bm-background-y");
      }
    };
    const offset = (position: number, size: number) => {
      const fraction = Math.max(0, Math.min(1, position / Math.max(1, size)));
      return `${(fraction * 2 - 1) * 2}%`;
    };
    const paintBackground = () => {
      pending = undefined;
      if (!element.open) return;
      const x = offset(clientX, page.innerWidth);
      const y = offset(clientY, page.innerHeight);
      for (const layer of motionLayers()) {
        if (!layer) continue;
        layer.style.setProperty("--bm-background-x", x);
        layer.style.setProperty("--bm-background-y", y);
      }
    };
    // Preserve every hover transition but paint only the latest position per frame.
    const moveBackground = (event: PointerEvent) => {
      if (reducedMotion?.matches || event.pointerType !== "mouse") return;
      clientX = event.clientX;
      clientY = event.clientY;
      pending ??= page.requestAnimationFrame(paintBackground);
    };
    reducedMotion?.addEventListener?.("change", centerBackground);
    element.addEventListener("pointermove", moveBackground, true);
    element.addEventListener("pointerleave", centerBackground);
    page.addEventListener("blur", centerBackground);
    return () => {
      cancelBackground();
      reducedMotion?.removeEventListener?.("change", centerBackground);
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
        <UiAsyncState kind={saveState.error ? "error" : autoOpen === undefined ? "loading" : ""}
          text={t(saveState.error ? "The bookmark map setting could not be saved." : "Loading...")}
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
          <GitHubLibrary active={active}>{view => {
            const snapshot = view?.tree ?? data;
            return <>
              <BookmarkMapHeader libraryButton={view?.libraryButton} active={active} dialog={dialog} mapSettingsOpen={mapSettingsOpen}
                mapSettingsButton={mapSettingsButton} onOpenChange={setMapSettingsOpen} close={close}
                sensitivity={{
                  value: pointerSensitivity, loadError: sensitivityLoadError, control: sensitivityWriter,
                  retryLoad: () => { setSensitivityLoadError(false); setSensitivityLoadAttempt(attempt => attempt + 1); },
                  set: value => { setPointerSensitivityDraft(value); void sensitivityWriter.writer.set(value); },
                }}
                appearanceSettings={{
                  appearance, update: updateAppearance, blur: blurWriter, opacity: opacityWriter, widgets: widgetsWriter,
                  loadError: appearanceLoadError,
                  retryLoad: () => { setAppearanceLoadError(false); setAppearanceLoadAttempt(attempt => attempt + 1); },
                }}
                spotify={spotify} />
              {snapshot && <BookmarkGraph key={view?.tree.root.title ?? "bookmarks"} data={snapshot}
                readChapter={view?.select} dialog={dialog.current} active={active} close={view?.exit ?? close} reload={reload}
                loadFailed={!view && failed} isCurrent={view ? value => value === snapshot : isCurrent}
                faviconRevision={faviconRevision} initialSearchOpen={!view && opening === "automatic"}
                pointerSensitivity={pointerSensitivity ?? defaultPointerSensitivity} spotify={spotify.settings} onSpotifyArtwork={setSpotifyArtwork}
                openMapSettings={() => { setMapSettingsOpen(true); mapSettingsButton.current?.focus({ preventScroll: true }); }} />}
            </>;
          }}</GitHubLibrary>
          {failed && <UiAsyncState className="bm-notice" kind="error" text={t("Could not load bookmarks.")}
            retry={t("Try again")} onRetry={reload} />}
          {!data && !failed && active && <p className="bm-loading" role="status">{t("Loading bookmarks…")}</p>}
        </dialog>,
        document.body,
      )}
    </BookmarkMapContext.Provider>
  );
}
