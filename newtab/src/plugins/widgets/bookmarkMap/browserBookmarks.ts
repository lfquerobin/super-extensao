import browser, { Bookmarks } from "webextension-polyfill";
import { useEffect, useState } from "react";

export type Bookmark = Bookmarks.BookmarkTreeNode;
const privatePrefix = "superBookmarkMap/private/";
const keyFor = (id: string) => privatePrefix + id;
const autoOpenKey = "superBookmarkMap/openOnNewTab";

function serialWrite<T>(key: string, write: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & {
    locks?: { request<V>(name: string, callback: () => Promise<V>): Promise<V> };
  }).locks;
  return locks ? locks.request(key, write) : write();
}

export async function readAutoOpen() {
  return (await browser.storage.local.get([autoOpenKey]))[autoOpenKey] === true;
}

export function setAutoOpen(enabled: boolean) {
  return serialWrite(autoOpenKey, () => browser.storage.local.set({ [autoOpenKey]: enabled }));
}

export function updateBookmark(id: string, change: Bookmarks.UpdateChangesType) {
  return serialWrite("superBookmarkMap/bookmark/" + id, () => browser.bookmarks.update(id, change));
}

export function createBookmark(parentId: string, title: string, url: string) {
  return browser.bookmarks.create({ parentId, title, url });
}

export function removeBookmark(node: Bookmark) {
  return serialWrite("superBookmarkMap/bookmark/" + node.id, () =>
    node.url === undefined ? browser.bookmarks.removeTree(node.id) : browser.bookmarks.remove(node.id));
}

export function setPrivate(id: string, enabled: boolean) {
  const key = keyFor(id);
  return serialWrite(key, () => enabled ? browser.storage.local.set({ [key]: true }) : browser.storage.local.remove(key));
}

export function bookmarkUrl(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    if (!["javascript:", "vbscript:", "data:"].includes(url.protocol)) return url.href;
  } catch {
    // A partial address stays in the editor until it becomes valid.
  }
}

export class PrivateAccessRequired extends Error {}

export async function openBookmark(url: string, isPrivate: boolean, backgroundTab = false) {
  const destination = bookmarkUrl(url);
  if (!destination) throw new Error("Unsupported bookmark URL");
  if (isPrivate) {
    if (!await browser.extension.isAllowedIncognitoAccess()) throw new PrivateAccessRequired();
    await browser.windows.create({ incognito: true, focused: true, url: destination });
    return;
  }
  if (backgroundTab) {
    await browser.tabs.create({ url: destination, active: false });
    return;
  }
  const current = await browser.tabs.getCurrent();
  if (current?.id !== undefined) await browser.tabs.update(current.id, { url: destination });
  else await browser.tabs.create({ url: destination });
}

export async function openBookmarkTabs(links: readonly { url: string; isPrivate: boolean }[]) {
  const regular: string[] = [], privateUrls: string[] = [];
  for (const { url, isPrivate } of links) {
    const destination = bookmarkUrl(url);
    if (!destination) throw new Error("Unsupported bookmark URL");
    (isPrivate ? privateUrls : regular).push(destination);
  }
  if (privateUrls.length && !await browser.extension.isAllowedIncognitoAccess()) throw new PrivateAccessRequired();

  let failed = false;
  for (const url of regular) {
    try {
      await browser.tabs.create({ url, active: false });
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
  if (failed) throw new Error("Could not open all bookmark tabs");
}

export function openPrivateSettings() {
  const scheme = /\bEdg\//.test(navigator.userAgent) ? "edge" : "chrome";
  return browser.tabs.create({ url: `${scheme}://extensions/?id=${browser.runtime.id}` });
}

export type BookmarkSnapshot = {
  root: Bookmark;
  nodes: Map<string, Bookmark>;
  privateIds: Set<string>;
  permanentIds: Set<string>;
};

async function readBookmarks(): Promise<BookmarkSnapshot> {
  const [nativeRoot] = await browser.bookmarks.getTree();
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
  const saved = await browser.storage.local.get(Array.from(nodes.keys(), keyFor));
  const privateIds = new Set(Array.from(nodes.keys()).filter(id => saved[keyFor(id)] === true));
  return { root, nodes, privateIds, permanentIds: new Set(sections.map(node => node.id)) };
}

export function useBookmarkTree(active: boolean) {
  const [data, setData] = useState<BookmarkSnapshot>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      const request = ++generation;
      try {
        const next = await readBookmarks();
        if (!disposed && request === generation) {
          setData(next);
          setFailed(false);
        }
      } catch {
        if (!disposed && request === generation) setFailed(true);
      }
    };
    const refresh = () => {
      generation += 1;
      clearTimeout(timer);
      timer = setTimeout(load, 55);
    };
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === "local" && Object.keys(changes).some(key => key.startsWith(privatePrefix))) refresh();
    };
    type BookmarkEvent = { addListener(listener: () => void): void; removeListener(listener: () => void): void };
    const events = browser.bookmarks as typeof browser.bookmarks & {
      onChildrenReordered?: BookmarkEvent;
      onImportEnded?: BookmarkEvent;
    };
    events.onCreated.addListener(refresh);
    events.onRemoved.addListener(refresh);
    events.onChanged.addListener(refresh);
    events.onMoved.addListener(refresh);
    events.onChildrenReordered?.addListener(refresh);
    events.onImportEnded?.addListener(refresh);
    browser.storage.onChanged.addListener(changed);
    void load();
    return () => {
      disposed = true;
      clearTimeout(timer);
      events.onCreated.removeListener(refresh);
      events.onRemoved.removeListener(refresh);
      events.onChanged.removeListener(refresh);
      events.onMoved.removeListener(refresh);
      events.onChildrenReordered?.removeListener(refresh);
      events.onImportEnded?.removeListener(refresh);
      browser.storage.onChanged.removeListener(changed);
    };
  }, [active, retry]);
  return { data, failed, reload: () => { setFailed(false); setRetry(value => value + 1); } };
}
