import type { API } from "../../types";
export type Link = { url: string; icon?: string; name?: string };
export type Data = { links: Link[]; columns: number; visible: boolean; linkOpenStyle: boolean };
export type Props = API<Data>;
export const defaults: Data = { links: [], visible: true, columns: 1, linkOpenStyle: false };

export function destination(raw: string) {
  try {
    const url = new URL(raw);
    return ["http:", "https:", "mailto:", "ftp:", "file:", "chrome:", "edge:", "chrome-extension:"].includes(
      url.protocol
    )
      ? url
      : null;
  } catch {
    return null;
  }
}
export function move(links: Link[], from: number, to: number) {
  if (!links[from] || !links[to]) return links;
  const rest = links.filter((_, i) => i !== from);
  return [...rest.slice(0, to), links[from], ...rest.slice(to)];
}
