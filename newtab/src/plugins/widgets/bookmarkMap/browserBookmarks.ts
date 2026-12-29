import browser, { Bookmarks } from "webextension-polyfill";
import { useLayoutEffect, useRef, useState } from "react";

export type Bookmark = Bookmarks.BookmarkTreeNode;
const privatePrefix = "superBookmarkMap/private/";
const keyFor = (id: string) => privatePrefix + id;
const orderPrefix = "superBookmarkMap/order/";
const orderKey = (id: string) => orderPrefix + id;
const treeLock = "superBookmarkMap/tree";
let pendingWrite: Promise<unknown> = Promise.resolve();
const autoOpenKey = "superBookmarkMap/openOnNewTab";
const pointerSensitivityKey = "superBookmarkMap/pointerSpeed";
export const defaultPointerSensitivity = 100;
const faviconDocument = Date.now().toString(36);

function serialWrite<T>(key: string, write: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & {
    locks?: { request<V>(name: string, callback: () => Promise<V>): Promise<V> };
  }).locks;
  if (locks) return locks.request(key, write);
  const result = pendingWrite.then(write);
  pendingWrite = result.catch(() => undefined);
  return result;
}

const stylesKey = "superBookmarkMap/folderStyles";
export const folderIcons = ["folder", "book-open", "briefcase", "star", "music", "heart"] as const;
export const folderColors = {
  Default: undefined, Blue: "#85c5ff", Orange: "#ffb477", Green: "#78dbab", Purple: "#c7a5ff", Pink: "#ff9fc6",
};
export type FolderStyle = { icon: typeof folderIcons[number]; color: keyof typeof folderColors };
export const defaultStyle: FolderStyle = { icon: "folder", color: "Default" };

function readStyles(value: unknown) {
  const styles = new Map<string, FolderStyle>();
  if (value && typeof value === "object") {
    for (const [id, entry] of Object.entries(value)) {
      const icon = folderIcons.includes(entry?.icon) ? entry.icon : defaultStyle.icon;
      const color = typeof entry?.color === "string" && Object.prototype.hasOwnProperty.call(folderColors, entry.color)
        ? entry.color : defaultStyle.color;
      if (icon !== defaultStyle.icon || color !== defaultStyle.color) styles.set(id, { icon, color });
    }
  }
  return styles;
}

function storeStyles(styles: Map<string, FolderStyle>) {
  return styles.size ? browser.storage.local.set({ [stylesKey]: Object.fromEntries(styles) })
    : browser.storage.local.remove(stylesKey);
}

export function setFolderStyle(id: string, patch: Partial<FolderStyle>) {
  return serialWrite(treeLock, async () => {
    const [folder] = await browser.bookmarks.get(id);
    if (!folder || folder.url !== undefined) throw new Error("Missing folder");
    const styles = readStyles((await browser.storage.local.get([stylesKey]))[stylesKey]);
    const { icon, color } = { ...defaultStyle, ...styles.get(id), ...patch };
    if (!folderIcons.includes(icon) || typeof color !== "string" || !Object.prototype.hasOwnProperty.call(folderColors, color)) {
      throw new Error("Invalid folder appearance");
    }
    if (icon === defaultStyle.icon && color === defaultStyle.color) styles.delete(id);
    else styles.set(id, { icon, color });
    await storeStyles(styles);
  });
}

export async function readAutoOpen() {
  return (await browser.storage.local.get([autoOpenKey]))[autoOpenKey] === true;
}

export function setAutoOpen(enabled: boolean) {
  return serialWrite(autoOpenKey, () => browser.storage.local.set({ [autoOpenKey]: enabled }));
}

export async function readPointerSensitivity() {
  const value = (await browser.storage.local.get([pointerSensitivityKey]))[pointerSensitivityKey];
  return Number.isInteger(value) && value >= 0 && value <= 200 ? value as number : defaultPointerSensitivity;
}

export function setPointerSensitivity(sensitivity: number) {
  return serialWrite(pointerSensitivityKey, () => browser.storage.local.set({ [pointerSensitivityKey]: sensitivity }));
}

export const defaultMapAppearance = { blur: 6, opacity: 71, hideWidgets: false };
export type MapAppearance = typeof defaultMapAppearance;
const mapAppearanceKey = (setting: keyof MapAppearance) => "superBookmarkMap/appearance/" + setting;

export async function readMapAppearance(): Promise<MapAppearance> {
  const blurKey = mapAppearanceKey("blur"), opacityKey = mapAppearanceKey("opacity");
  const widgetsKey = mapAppearanceKey("hideWidgets");
  const saved = await browser.storage.local.get([blurKey, opacityKey, widgetsKey]);
  const readRange = (key: string, max: number, fallback: number) => {
    const value = saved[key];
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max ? value : fallback;
  };
  return {
    blur: readRange(blurKey, 24, defaultMapAppearance.blur),
    opacity: readRange(opacityKey, 100, defaultMapAppearance.opacity),
    hideWidgets: saved[widgetsKey] === true,
  };
}

export function setMapAppearance<K extends keyof MapAppearance>(setting: K, value: MapAppearance[K]) {
  const key = mapAppearanceKey(setting);
  return serialWrite(key, () => browser.storage.local.set({ [key]: value }));
}

export function updateBookmark(id: string, change: Bookmarks.UpdateChangesType) {
  return serialWrite(treeLock, async () => {
    if (change.title === undefined) return browser.bookmarks.update(id, change);
    const data = await readBookmarks();
    const node = data.nodes.get(id);
    const updated = await browser.bookmarks.update(id, change);
    const parentId = node?.parentId;
    if (parentId !== undefined && folderOrder(data, parentId).mode !== "manual") {
      const siblings = childrenOf(data, parentId);
      await applyOrder(nativeParent(data, parentId)!, siblings, siblings.map(
        sibling => sibling.id === id ? { ...sibling, title: updated.title } : sibling,
      ).sort(compareBookmarks));
    }
    return updated;
  });
}

export function createBookmarkItem(parentId: string, title: string, url?: string) {
  return serialWrite(treeLock, async () => {
    const data = await readBookmarks();
    const nativeId = nativeParent(data, parentId);
    if (nativeId === undefined) throw new Error("Missing bookmark folder");
    const details = { parentId: nativeId, title, ...(url === undefined ? {} : { url }) };
    if (folderOrder(data, parentId).mode === "manual") return browser.bookmarks.create(details);
    const children = childrenOf(data, parentId);
    const sorted = children.slice().sort(compareBookmarks);
    return withOrderRollback(async changes => {
      await applyOrder(nativeId, children, sorted, changes);
      const index = sorted.findIndex(child => compareBookmarks({ title, url }, child) < 0);
      return browser.bookmarks.create({ ...details, index: index < 0 ? sorted.length : index });
    });
  });
}

export function removeBookmark(node: Bookmark) {
  return serialWrite(treeLock, () =>
    node.url === undefined ? browser.bookmarks.removeTree(node.id) : browser.bookmarks.remove(node.id));
}

export function setPrivate(id: string, enabled: boolean) {
  const key = keyFor(id);
  return serialWrite(key, () => enabled ? browser.storage.local.set({ [key]: true }) : browser.storage.local.remove(key));
}

// Only the search field infers HTTPS. Stored bookmark addresses stay explicit.
export function searchAddress(value: string): string | undefined {
  const text = value.trim();
  if (/^https?:\/\//i.test(text)) return bookmarkUrl(text);
  if (!text.includes(".") || /[\s\\]/.test(text)) return;
  const authority = text.split(/[/?#]/, 1)[0];
  if (!/^[^:@]+(?::\d+)?$/.test(authority)) return;
  try {
    const url = new URL("https://" + text);
    const labels = url.hostname.split(".");
    if (labels.length >= 2 && labels.every(label => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)))
      return url.href;
  } catch {
    // Incomplete input is still a search term.
  }
}

export function bookmarkUrl(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    if (!["javascript:", "vbscript:", "data:"].includes(url.protocol)) return url.href;
  } catch {
    // A partial address stays in the editor until it becomes valid.
  }
}

export function bookmarkFavicon(value: string, revision: number) {
  const page = bookmarkUrl(value);
  if (!page || !/^https?:/.test(page)) return;
  const icon = new URL(browser.runtime.getURL("/_favicon/"));
  icon.searchParams.set("pageUrl", page);
  icon.searchParams.set("size", "32");
  // A fresh image URL lets Chromium look up icons that became available since the last view.
  icon.searchParams.set("revision", `${faviconDocument}-${revision}`);
  return icon.href;
}

const openCountsKey = "superBookmarkMap/openCounts";
type OpenCounts = Record<string, number>;

function readCounts(value: unknown): OpenCounts {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value).filter(([, n]) => Number.isSafeInteger(n) && n > 0));
}

export function useOpenCounts() {
  const [counts, setCounts] = useState<OpenCounts>({});
  useLayoutEffect(() => {
    let stale = false;
    const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== "local" || !(openCountsKey in changes)) return;
      stale = true;
      setCounts(readCounts(changes[openCountsKey].newValue));
    };
    browser.storage.onChanged.addListener(changed);
    void browser.storage.local.get([openCountsKey]).then(saved => {
      if (!stale) setCounts(readCounts(saved[openCountsKey]));
    }).catch(() => console.warn("Bookmark counts unavailable"));
    return () => {
      stale = true;
      browser.storage.onChanged.removeListener(changed);
    };
  }, []);
  return counts;
}

// Read before navigating so the write can start as soon as tabs.update succeeds.
function countOpenings(ids: string[], open?: () => Promise<boolean>) {
  return serialWrite(openCountsKey, async () => {
    const saved = await browser.storage.local.get([openCountsKey]).catch(() => console.warn("Bookmark counts unavailable"));
    const navigatesCurrentTab = open ? await open() : false;
    if (saved) {
      const counts = readCounts(saved[openCountsKey]);
      for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
      await browser.storage.local.set({ [openCountsKey]: counts }).catch(() => console.warn("Bookmark counts not written"));
    }
    return navigatesCurrentTab;
  });
}

export class PrivateAccessRequired extends Error {}

export function openBookmark(url: string, isPrivate: boolean, backgroundTab = false, id?: string) {
  const open = () => openLink(url, isPrivate, backgroundTab);
  return isPrivate || id === undefined ? open() : countOpenings([id], open);
}

async function openLink(url: string, isPrivate: boolean, backgroundTab: boolean) {
  const destination = bookmarkUrl(url);
  if (!destination) throw new Error("Unsupported bookmark URL");
  if (isPrivate) {
    if (!await browser.extension.isAllowedIncognitoAccess()) throw new PrivateAccessRequired();
    await browser.windows.create({ incognito: true, focused: true, url: destination });
    return false;
  }
  if (backgroundTab) {
    await browser.tabs.create({ url: destination, active: false });
    return false;
  }
  const current = await browser.tabs.getCurrent();
  if (current?.id !== undefined) {
    await browser.tabs.update(current.id, { url: destination });
    return true;
  }
  await browser.tabs.create({ url: destination });
  return false;
}

export async function openBookmarkTabs(links: readonly { id: string; url: string; isPrivate: boolean }[]) {
  const regular: { id: string; url: string }[] = [], privateUrls: string[] = [];
  for (const { id, url, isPrivate } of links) {
    const destination = bookmarkUrl(url);
    if (!destination) throw new Error("Unsupported bookmark URL");
    if (isPrivate) {
      privateUrls.push(destination);
    } else regular.push({ id, url: destination });
  }
  if (privateUrls.length && !await browser.extension.isAllowedIncognitoAccess()) throw new PrivateAccessRequired();

  const opened: string[] = [];
  let failed = false;
  for (const { id, url } of regular) {
    try {
      await browser.tabs.create({ url, active: false });
      opened.push(id);
    } catch {
      failed = true;
    }
  }
  if (privateUrls.length) {
    try {
      await browser.windows.create({ incognito: true, focused: false, url: privateUrls });
    } catch {
      failed = true;
    }
  }
  if (opened.length) await countOpenings(opened);
  if (failed) throw new Error("Could not open all bookmark tabs");
}

export function openPrivateSettings() {
  const scheme = /\bEdg\//.test(navigator.userAgent) ? "edge" : "chrome";
  return browser.tabs.create({ url: `${scheme}://extensions/?id=${browser.runtime.id}` });
}

export type OrderMode = "manual" | "folder" | "recursive";
export type BookmarkDrop = {
  parentId: string;
  referenceId?: string;
  side?: "before" | "after";
};

export type BookmarkSnapshot = {
  repository?: boolean;
  root: Bookmark;
  nodes: Map<string, Bookmark>;
  linkCounts: ReadonlyMap<string, number>;
  privateIds: Set<string>;
  permanentIds: Set<string>;
  barId?: string;
  orders: Map<string, OrderMode>;
  styles: Map<string, FolderStyle>;
};

async function readMapMetadata() {
  const storage = browser.storage.local as typeof browser.storage.local & { getKeys?(): Promise<string[]> };
  if (!storage.getKeys) return;
  const keys = (await storage.getKeys()).filter(key =>
    key === stylesKey || key.startsWith(privatePrefix) || key.startsWith(orderPrefix));
  return keys.length ? storage.get(keys) : {};
}

async function readBookmarks(cleanStyles = false): Promise<BookmarkSnapshot> {
  // The live view observes metadata changes during both reads. Mutations
  // still read their exact keys after fetching the native tree.
  const [[nativeRoot], metadata] = await Promise.all([
    browser.bookmarks.getTree(),
    cleanStyles ? readMapMetadata().catch(() => undefined) : undefined,
  ]);
  if (!nativeRoot) throw new Error("Missing bookmark root");
  const sections = nativeRoot.children || [];
  const bar = sections.find(node => (node as Bookmark & { folderType?: string }).folderType === "bookmarks-bar")
    ?? sections.find(node => node.id === "1" && node.url === undefined);
  const root = bar ? {
    ...nativeRoot,
    children: sections.flatMap(node => node === bar
      ? (bar.children || []).map(child => ({ ...child, parentId: nativeRoot.id }))
      : [node]),
  } : nativeRoot;
  const nodes = new Map<string, Bookmark>();
  const stack = [root];
  for (let index = 0; index < stack.length; index += 1) {
    const node = stack[index];
    nodes.set(node.id, node);
    for (const child of node.children || []) stack.push(child);
  }
  // Parents precede their children in the map tree, so reverse order resolves each subtree once.
  const linkCounts = new Map<string, number>();
  for (let index = stack.length - 1; index >= 0; index--) {
    const node = stack[index];
    if (node.url !== undefined) continue;
    let total = 0;
    for (const child of node.children ?? []) {
      total += child.url === undefined ? linkCounts.get(child.id)! : 1;
    }
    linkCounts.set(node.id, total);
  }
  const saved: Record<string, unknown> = metadata ?? await browser.storage.local.get([
    stylesKey, ...stack.map(node => keyFor(node.id)), ...Array.from(linkCounts.keys(), orderKey),
  ]);
  const styles = readStyles(saved[stylesKey]);
  const privateIds = new Set<string>();
  const orders = new Map<string, OrderMode>();
  for (const [key, value] of Object.entries(saved)) {
    if (key.startsWith(privatePrefix) && value === true) {
      const id = key.slice(privatePrefix.length);
      if (nodes.has(id)) privateIds.add(id);
    } else if (key.startsWith(orderPrefix) && (value === "folder" || value === "recursive")) {
      const id = key.slice(orderPrefix.length);
      if (id !== root.id && linkCounts.has(id)) orders.set(id, value);
    }
  }
  // Only prune after a successful full native read, never from visible columns.
  if (cleanStyles && nativeRoot.children) {
    const count = styles.size;
    for (const id of styles.keys()) if (!nodes.has(id) && id !== bar?.id) styles.delete(id);
    if (styles.size !== count) await storeStyles(styles);
  }
  return { root, nodes, linkCounts, privateIds, orders, styles, barId: bar?.id, permanentIds: new Set(sections.map(node => node.id)) };
}

const collator = new Intl.Collator(undefined, { sensitivity: "accent" });
function compareBookmarks(a: Pick<Bookmark, "title" | "url">, b: Pick<Bookmark, "title" | "url">) {
  return Number(a.url !== undefined) - Number(b.url !== undefined) || collator.compare(a.title, b.title);
}

export function folderOrder(data: BookmarkSnapshot, id: string): { mode: OrderMode; inherited?: Bookmark } {
  let inherited: Bookmark | undefined;
  let parent = data.nodes.get(id)?.parentId;
  while (parent !== undefined) {
    const node = data.nodes.get(parent);
    if (data.orders.get(parent) === "recursive") inherited = node;
    parent = node?.parentId;
  }
  return { mode: inherited ? "recursive" : data.orders.get(id) ?? "manual", inherited };
}

function orderBookmarkView(data: BookmarkSnapshot) {
  if (!data.orders.size) return data;
  // Reflect edits made elsewhere without moving bookmarks just because the map was opened.
  const recursiveFolders = new Set<string>();
  for (const node of data.nodes.values()) {
    if (node.url !== undefined) continue;
    const inherited = recursiveFolders.has(node.parentId ?? "");
    const mode = data.orders.get(node.id);
    if (inherited || mode === "recursive") recursiveFolders.add(node.id);
    if ((inherited || mode) && node.children) node.children.sort(compareBookmarks);
  }
  return data;
}

function nativeParent(data: BookmarkSnapshot, id: string) {
  return id === data.root.id ? data.barId : id;
}

export function childrenOf(data: BookmarkSnapshot, id: string) {
  const children = data.nodes.get(id)?.children ?? [];
  return id === data.root.id ? children.filter(node => !data.permanentIds.has(node.id)) : children;
}

export function canDragBookmark(data: BookmarkSnapshot, node: Bookmark) {
  return node.parentId !== undefined && nativeParent(data, node.parentId) !== undefined
    && !data.permanentIds.has(node.id) && !node.unmodifiable;
}

export function canDropBookmark(data: BookmarkSnapshot, id: string, drop: BookmarkDrop) {
  const node = data.nodes.get(id);
  const parent = data.nodes.get(drop.parentId);
  if (!node || !canDragBookmark(data, node) || !parent || parent.url !== undefined
    || parent.unmodifiable || nativeParent(data, drop.parentId) === undefined) return false;
  for (let ancestor: Bookmark | undefined = parent; ancestor; ancestor = data.nodes.get(ancestor.parentId ?? "")) {
    if (ancestor.id === id) return false;
  }
  if (drop.referenceId === undefined) return true;
  const reference = data.nodes.get(drop.referenceId);
  return !!reference && reference.id !== id && reference.parentId === parent.id
    && canDragBookmark(data, reference);
}

type OrderChanges = Map<string, { original: readonly Bookmark[]; current: string[] }>;

async function applyOrder(parentId: string, children: readonly Bookmark[], sorted: readonly Bookmark[], changes?: OrderChanges) {
  if (sorted.every((node, index) => node.id === children[index].id)) return;
  const current = children.map(node => node.id);
  for (let index = 0; index < sorted.length; index += 1) {
    const id = sorted[index].id;
    if (current[index] === id) continue;
    // Earlier positions are already final, so each move pulls a later sibling forward.
    const previous = current.indexOf(id, index + 1);
    await browser.bookmarks.move(id, { parentId, index });
    if (changes && !changes.has(parentId)) changes.set(parentId, { original: children, current });
    current.splice(previous, 1);
    current.splice(index, 0, id);
  }
}

async function sortFolder(folder: Bookmark, mode: OrderMode, changes?: OrderChanges) {
  if (mode === "manual" || folder.unmodifiable) return;
  const children = folder.children ?? [];
  await applyOrder(folder.id, children, children.slice().sort(compareBookmarks), changes);
  if (mode === "recursive") {
    for (const child of children) {
      if (child.url === undefined) await sortFolder(child, mode, changes);
    }
  }
}

async function restoreFolderOrders(changes: OrderChanges) {
  const errors: unknown[] = [];
  for (const [id, { original, current }] of Array.from(changes).reverse()) {
    try {
      const children = await browser.bookmarks.getChildren(id);
      // An external edit may have changed the folder after our last move.
      if (children.length !== current.length || children.some((node, index) => node.id !== current[index])) {
        throw new Error("Bookmark order changed before it could be restored");
      }
      await applyOrder(id, children, original);
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

// Only roll back preparatory sorts if no other editor has changed their result.
async function withOrderRollback<T>(action: (changes: OrderChanges) => Promise<T>) {
  const changes: OrderChanges = new Map();
  try {
    return await action(changes);
  } catch (error) {
    const restoreErrors = await restoreFolderOrders(changes);
    if (restoreErrors.length) throw new AggregateError([error, ...restoreErrors], "Could not restore bookmark order");
    throw error;
  }
}

export function setFolderOrder(id: string, mode: OrderMode) {
  return serialWrite(treeLock, async () => {
    const data = await readBookmarks();
    const folder = data.nodes.get(id);
    if (!folder || folder.url !== undefined || id === data.root.id || folder.unmodifiable || folderOrder(data, id).inherited) {
      throw new Error("Bookmark folder cannot change its order");
    }
    const previous = folderOrder(data, id).mode;
    return withOrderRollback(async changes => {
      // Leaving automatic order retains the visible sequence as the starting manual order.
      await sortFolder(folder, previous === "recursive" || mode === "manual" ? previous : mode, changes);
      await browser.storage.local.set({ [orderKey(id)]: mode });
    });
  });
}

export function moveBookmark(id: string, drop: BookmarkDrop, expectedParent?: string) {
  return serialWrite(treeLock, async () => {
    const data = await readBookmarks();
    if (!canDropBookmark(data, id, drop) || (expectedParent !== undefined && data.nodes.get(id)?.parentId !== expectedParent)) {
      if (expectedParent !== undefined) throw new Error("Bookmark or destination changed");
      return false;
    }
    const node = data.nodes.get(id)!;
    const { parentId, referenceId, side } = drop;
    const nativeId = nativeParent(data, parentId)!;
    const children = childrenOf(data, parentId);
    const previous = children.findIndex(child => child.id === id);
    const siblings = children.filter(child => child.id !== id);
    const mode = folderOrder(data, parentId).mode;
    return withOrderRollback(async changes => {
      let index = siblings.length;
      if (mode !== "manual") {
        const sorted = siblings.slice().sort(compareBookmarks);
        const existing = previous >= 0 ? children.slice().sort(compareBookmarks) : sorted;
        await applyOrder(nativeId, children, existing, changes);
        if (previous >= 0) return false;
        const next = sorted.findIndex(child => compareBookmarks(node, child) < 0);
        if (next >= 0) index = next;
      } else if (referenceId !== undefined) {
        index = siblings.findIndex(child => child.id === referenceId) + Number(side === "after");
      }
      if (node.url === undefined && (mode === "recursive" || folderOrder(data, node.id).inherited)) {
        await sortFolder(node, "recursive", changes);
      }
      if (index === previous) return false;
      // Chromium takes the destination index before removing the source sibling.
      await browser.bookmarks.move(id, { parentId: nativeId, index: index + Number(previous >= 0 && previous < index) });
      return true;
    });
  });
}

// Style and privacy writes do not affect native order or geometry. Read the
// changed keys together under the same lock as a full refresh, keeping the
// previous tree immutable until the entire batch is available.
async function refreshMetadata(base: BookmarkSnapshot, keys: string[]): Promise<BookmarkSnapshot> {
  const saved = await browser.storage.local.get(keys);
  let { styles, privateIds } = base;
  for (const key of keys) {
    if (key === stylesKey) {
      styles = readStyles(saved[key]);
      // Only a fresh native tree may authorize pruning stale style entries.
      for (const id of styles.keys()) {
        if (!base.nodes.has(id) && id !== base.barId) return orderBookmarkView(await readBookmarks(true));
      }
    } else {
      const id = key.slice(privatePrefix.length);
      if (!base.nodes.has(id)) continue;
      if (privateIds === base.privateIds) privateIds = new Set(privateIds);
      if (saved[key] === true) privateIds.add(id);
      else privateIds.delete(id);
    }
  }
  return { ...base, styles, privateIds };
}

export function useBookmarkTree(active: boolean) {
  const [data, setData] = useState<BookmarkSnapshot>();
  const current = useRef<BookmarkSnapshot>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useLayoutEffect(() => {
    if (!active) return;
    let disposed = false;
    let importing = false;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout>;
    let base: BookmarkSnapshot | undefined;
    const pendingKeys = new Set<string>();
    const load = async () => {
      const request = ++generation;
      try {
        const next = await serialWrite(treeLock, async () => {
          if (disposed || request !== generation) return;
          if (base && pendingKeys.size) return refreshMetadata(base, [...pendingKeys]);
          return orderBookmarkView(await readBookmarks(true));
        });
        if (next && !disposed && request === generation) {
          base = next;
          pendingKeys.clear();
          current.current = next;
          setData(next);
          setFailed(false);
        }
      } catch {
        if (!disposed && request === generation) setFailed(true);
      }
    };
    const schedule = () => {
      if (importing) return;
      generation += 1;
      current.current = undefined;
      clearTimeout(timer);
      timer = setTimeout(load, 55);
    };
    const refresh = () => {
      base = undefined;
      pendingKeys.clear();
      schedule();
    };
    const beginImport = () => {
      importing = true;
      generation += 1;
      current.current = undefined;
      clearTimeout(timer);
    };
    const endImport = () => {
      importing = false;
      refresh();
    };
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area !== "local" || importing) return;
      const keys = Object.keys(changes);
      if (keys.some(key => key.startsWith(orderPrefix))) return refresh();
      const metadata = keys.filter(key => key === stylesKey || key.startsWith(privatePrefix));
      if (!metadata.length) return;
      if (base) for (const key of metadata) pendingKeys.add(key);
      schedule();
    };
    type BookmarkEvent = { addListener(listener: () => void): void; removeListener(listener: () => void): void };
    const events = browser.bookmarks as typeof browser.bookmarks & {
      onChildrenReordered?: BookmarkEvent;
      onImportBegan?: BookmarkEvent;
      onImportEnded?: BookmarkEvent;
    };
    events.onCreated.addListener(refresh);
    events.onRemoved.addListener(refresh);
    events.onChanged.addListener(refresh);
    events.onMoved.addListener(refresh);
    events.onChildrenReordered?.addListener(refresh);
    if (events.onImportEnded) events.onImportBegan?.addListener(beginImport);
    events.onImportEnded?.addListener(endImport);
    browser.storage.onChanged.addListener(changed);
    void load();
    return () => {
      disposed = true;
      current.current = undefined;
      clearTimeout(timer);
      events.onCreated.removeListener(refresh);
      events.onRemoved.removeListener(refresh);
      events.onChanged.removeListener(refresh);
      events.onMoved.removeListener(refresh);
      events.onChildrenReordered?.removeListener(refresh);
      if (events.onImportEnded) events.onImportBegan?.removeListener(beginImport);
      events.onImportEnded?.removeListener(endImport);
      browser.storage.onChanged.removeListener(changed);
    };
  }, [active, retry]);
  return {
    data, failed,
    isCurrent: (snapshot: BookmarkSnapshot) => current.current === snapshot,
    reload: () => { current.current = undefined; setFailed(false); setRetry(value => value + 1); },
  };
}

export function pathTo(data: BookmarkSnapshot, id: string): string[] {
  const path: string[] = [];
  let node = data.nodes.get(id);
  while (node) {
    path.unshift(node.id);
    node = node.parentId ? data.nodes.get(node.parentId) : undefined;
  }
  return path;
}
