/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useObjectUrl } from "../../../hooks";
import Backdrop from "../../../views/shared/Backdrop";
import { ProviderStatus, useProviderRevision } from "../shared/ProviderAccess";
import { getGif } from "./api";
import { Props, defaultData } from "./types";
import "../shared/online.css";

export default function Animation({ data, cache, setCache, loader }: Props) {
  const { tag, nsfw, expand } = { ...defaultData, ...data };
  const revision = useProviderRevision();
  const [attempt, retry] = React.useReducer(n => n + 1, 0);
  const [failure, fail] = React.useState<unknown>();
  const src = useObjectUrl(cache?.data);
  React.useEffect(() => {
    let current = true;
    fail(null);
    getGif({ tag, nsfw }, loader).then(gif => {
      if (current) setCache(gif);
    }, reason => {
      if (current) fail(reason);
    });
    return () => { current = false; };
  }, [tag, nsfw, attempt, revision]);
  return <div className="Giphy fullscreen">
    {src && <Backdrop className="gif fullscreen"
      style={{ backgroundImage: "url(" + src + ")", backgroundSize: expand ? "cover" : "auto" }} />}
    {src && <div className="credit"><a href={cache?.link || "https://giphy.com/"}
      target="_blank" rel="noopener noreferrer">Powered by GIPHY</a></div>}
    <ProviderStatus error={failure} retry={retry} />
  </div>;
}
