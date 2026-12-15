import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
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

export async function github(repo: string, token: string, sha: string, signal: AbortSignal) {
  if (!repository(repo) || (sha && !/^[a-f0-9]{40}$/i.test(sha))) throw Error();
  const url = "https://api.github.com/repos/" + repo + "/git/" +
    (sha ? "blobs/" + sha : "trees/HEAD?recursive=1");
  const cache = await (token ? undefined : caches.open("bookmark-map-public-v1").catch(() => undefined));
  if (signal.aborted) throw Error("Aborted");
  let response: Response;
  try {
    response = await fetch(url, {
      signal, credentials: "omit", redirect: "error", cache: "no-store",
      headers: {
        Accept: sha ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
    });
  } catch (error) {
    const saved = !signal.aborted && await cache?.match(url);
    if (saved) return { response: saved, offline: true };
    throw error;
  }
  if (!response.ok) throw Error(String(response.status));
  if (cache && !signal.aborted) {
    // The caller still receives the original response, including any parse error.
    const data = sha ? undefined : await response.clone().json().catch(() => undefined);
    if (!signal.aborted && (sha || validTree(data)))
      await cache.put(url, response.clone()).catch(() => undefined);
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

const parser = new MarkdownIt({ html: false }).use(footnote);
// Markdown normally collapses a tab-indented continuation into the previous
// line. Split prose before inline parsing, leaving lists and code blocks alone.
parser.core.ruler.before("inline", "reader-tabs", state => {
  let lines: string[] | undefined;
  state.tokens = state.tokens.flatMap((token, i, tokens) => {
    // A document indented from the first line becomes a single Markdown
    // code block. Preserve its formatting and expose the tab boundaries.
    if (token.type === "code_block" && token.map) {
      lines ??= state.src.split("\n");
      if (/^ *\t/.test(lines[token.map[0]])) token.attrSet("data-tab-lines", "");
    }
    if (token.type !== "inline" || token.level !== 1 || tokens[i - 1]?.type !== "paragraph_open" ||
        !token.content.includes("\t")) return [token];
    const parts = token.content.split(/\n *\t[ \t]*/);
    if (parts.length < 2) return [token];
    const result = [token];
    token.content = parts[0];
    for (const part of parts.slice(1)) {
      const inline = new state.Token("inline", "", 0);
      inline.content = part;
      inline.children = [];
      inline.level = token.level;
      result.push(new state.Token("paragraph_close", "p", -1), new state.Token("paragraph_open", "p", 1), inline);
    }
    return result;
  });
});
parser.renderer.rules.image = (tokens, index) => {
  const image = tokens[index];
  return '<img loading="lazy" alt="' + parser.utils.escapeHtml(image.content) +
    '" data-file="' + parser.utils.escapeHtml(image.attrGet("src") || "") + '">';
};
export function renderChapter(source: string) {
  return parser.render(source);
}

export function validTree(data: { tree?: Entry[] } | null | undefined) {
  const tree = data?.tree;
  return Array.isArray(tree) && tree.every(entry =>
    typeof entry?.path === "string" && typeof entry.type === "string" &&
    typeof entry.sha === "string" && /^[a-f0-9]{40}$/i.test(entry.sha));
}
