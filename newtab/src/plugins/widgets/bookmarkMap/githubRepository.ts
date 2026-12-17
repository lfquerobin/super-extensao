import type { Bookmark, BookmarkSnapshot } from "./browserBookmarks";

export function repository(input: string) {
  const slug = input.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, "").replace(/\.git$/i, "");
  return /^[\w-]+\/[\w.-]+$/.test(slug) && !/\/\.+$/.test(slug) ? slug.toLowerCase() : "";
}

export type Entry = { path: string; sha: string; type: string };

// Only the graph receives this transient tree. No browser bookmark is created.
export function repositoryTree(repo: string, files: Entry[]): BookmarkSnapshot {
  const root: Bookmark = { id: "repo", title: repo, children: [] };
  const nodes = new Map([[root.id, root]]);
  const linkCounts = new Map<string, number>();
  for (const file of files) {
    const parts = file.path.split("/");
    const title = parts.pop()!;
    let parent = root;
    for (const name of parts) {
      const id = parent.id + "/" + name;
      let folder = nodes.get(id);
      if (!folder) {
        folder = { id, title: name, parentId: parent.id, children: [] };
        parent.children!.push(folder);
        nodes.set(id, folder);
      }
      linkCounts.set(id, (linkCounts.get(id) || 0) + 1);
      parent = folder;
    }
    const leaf = { id: "repo/" + file.path, parentId: parent.id, title, url: file.path };
    parent.children!.push(leaf);
    nodes.set(leaf.id, leaf);
  }
  return { root, nodes, linkCounts, privateIds: new Set(), permanentIds: new Set(nodes.keys()),
    styles: new Map(), orders: new Map(), repository: true };
}
export const markdown = /\.(md|markdown|mdown)$/i;
export function chapters(entries: Entry[]) {
  const order = new Intl.Collator("pt-BR", { numeric: true });
  return entries.filter(item => item.type === "blob" && markdown.test(item.path))
    .sort((a, b) => order.compare(a.path, b.path));
}

// Cache only small public files. CacheStorage keeps insertion order and has no TTL.
async function remember(cache: Cache, url: string, response: Response, signal: AbortSignal) {
  const limit = 2 * 1024 * 1024;
  if (Number(response.headers.get("Content-Length")) > limit) return;
  const reader = response.clone().body?.getReader();
  if (!reader) return;
  let size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit || signal.aborted) {
      void reader.cancel().catch(() => {});
      return;
    }
  }
  if (signal.aborted) return;
  await cache.put(url, response.clone());
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - 96)).map(key => cache.delete(key)));
}

type Failure = "auth" | "forbidden" | "missing" | "rate" | "network";
export class GitHubError extends Error {
  constructor(public kind: Failure) { super(kind); }
}

export async function github(repo: string, token: string, sha: string, signal: AbortSignal) {
  if (!repository(repo) || (sha && !/^[a-f0-9]{40}$/i.test(sha))) throw Error();
  const url = "https://api.github.com/repos/" + repo + "/git/" +
    (sha ? "blobs/" + sha : "trees/HEAD?recursive=1");
  const cache = await (token ? undefined : caches.open("bookmark-map-public-v1").catch(() => undefined));
  if (signal.aborted) throw Error("Aborted");
  const saved = await cache?.match(url).catch(() => undefined);
  if (signal.aborted) throw Error("Aborted");
  if (sha && saved) return { response: saved, offline: false };
  const etag = saved?.headers.get("ETag");
  let response: Response;
  try {
    response = await fetch(url, {
      signal, credentials: "omit", redirect: "error", cache: "no-store",
      headers: {
        Accept: sha ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        ...(etag ? { "If-None-Match": etag } : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
    });
  } catch (error) {
    if (saved && !signal.aborted) return { response: saved, offline: true };
    throw error;
  }
  if (response.status === 304 && saved) return { response: saved, offline: false };
  if (!response.ok) {
    if (response.status === 401) throw new GitHubError("auth");
    if (response.status === 429 || (response.status === 403 &&
      (response.headers.get("X-RateLimit-Remaining") === "0" || response.headers.has("Retry-After"))))
      throw new GitHubError("rate");
    if (response.status === 403) throw new GitHubError("forbidden");
    if (response.status === 404) throw new GitHubError("missing");
    throw new GitHubError("network");
  }
  if (cache && !signal.aborted) {
    // The caller still receives the original response, including any parse error.
    const data = sha ? undefined : await response.clone().json().catch(() => undefined);
    if (!signal.aborted && (sha || validTree(data)))
      await remember(cache, url, response, signal).catch(() => undefined);
  }
  return { response, offline: false };
}

export function relative(path: string, href: string) {
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) return "";
  try {
    const base = "https://local.invalid/" + path.split("/").map(encodeURIComponent).join("/");
    const url = new URL(href, base);
    return url.origin === "https://local.invalid" ? decodeURIComponent(url.pathname.slice(1)) : "";
  } catch { return ""; }
}

export function validTree(data: { tree?: Entry[] } | null | undefined) {
  const tree = data?.tree;
  return Array.isArray(tree) && tree.every(entry =>
    typeof entry?.path === "string" && typeof entry.type === "string" &&
    typeof entry.sha === "string" && /^[a-f0-9]{40}$/i.test(entry.sha));
}
