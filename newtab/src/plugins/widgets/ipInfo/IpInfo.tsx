/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { usePushError } from "../../../api";
import { getIpInfo } from "./api";
import { Props, defaultData } from "./types";

export default function Address({ cache, loader, data, setCache }: Props) {
  const prefs = { ...defaultData, ...data };
  const report = usePushError();
  const interval = Math.max(1, prefs.refreshInterval || 5) * 60000;
  const expires = (cache?.timestamp ?? 0) + interval;
  React.useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      getIpInfo(loader).then(info => {
        if (live) setCache(info);
      }).catch(error => {
        if (!live) return;
        report(error);
        timer = setTimeout(refresh, interval);
      });
    }
    if (expires <= Date.now()) refresh();
    else timer = setTimeout(refresh, expires - Date.now());
    return () => { live = false; clearTimeout(timer); };
  }, [expires, interval]);
  if (!cache) return null;
  const fields = [cache.ip || prefs.ip, prefs.displayCity && (cache.city || prefs.city),
    prefs.displayCountry && (cache.country || prefs.country)];
  return <div className="IpInfo">{fields.filter(Boolean).join(", ")}</div>;
}
