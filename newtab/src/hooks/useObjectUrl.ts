/* SPDX-License-Identifier: GPL-3.0-only */
import { useLayoutEffect, useState } from "react";

// Allocate only for committed renders. Each cleanup owns exactly one URL,
// including when React runs the mount effects a second time in StrictMode.
export function useObjectUrl(blob?: Blob) {
  const [source, setSource] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!blob) {
      setSource(null);
      return;
    }
    const resource = URL.createObjectURL(blob);
    setSource(resource);
    return () => URL.revokeObjectURL(resource);
  }, [blob]);
  return source;
}
