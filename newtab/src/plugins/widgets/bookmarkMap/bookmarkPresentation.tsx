import React, { useState } from "react";
import { t } from "../../../locales/ui";
import { Icon } from "../../../views/shared";
import { Bookmark, bookmarkFavicon } from "./browserBookmarks";

export function bookmarkTitle(node: Bookmark) {
  return node.title || node.url || t("Unnamed folder");
}

export function preventMiddleAutoScroll(event: React.MouseEvent) {
  if (event.button === 1) event.preventDefault();
}

export function BookmarkFavicon({ url, revision }: { url: string; revision: number }) {
  const icon = bookmarkFavicon(url, revision);
  const [failedUrl, setFailedUrl] = useState<string>();
  if (!icon || failedUrl === icon) return <Icon name="globe" size={15} />;
  return <img className="bm-favicon" src={icon} alt="" width={15} height={15} loading="lazy"
    decoding="async" draggable={false} onError={() => setFailedUrl(icon)} />;
}
