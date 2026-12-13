import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";

export function repository(input: string) {
  const slug = input.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, "").replace(/\.git$/i, "");
  return /^[\w-]+\/[\w.-]+$/.test(slug) && !/\/\.+$/.test(slug) ? slug.toLowerCase() : "";
}

export type Entry = { path: string; sha: string; type: string };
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
  if (cache) await cache.put(url, response.clone()).catch(() => undefined);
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
parser.renderer.rules.image = (tokens, index) => {
  const image = tokens[index];
  return '<img loading="lazy" alt="' + parser.utils.escapeHtml(image.content) +
    '" data-file="' + parser.utils.escapeHtml(image.attrGet("src") || "") + '">';
};
export function renderChapter(source: string) {
  return parser.render(source);
}
