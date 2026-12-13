import React from "react";
import { usePushError } from "../contexts/error";

export function useFullscreen() {
  const report = usePushError();
  const active = React.useSyncExternalStore(onFullscreenChange, () => !!document.fullscreenElement);
  const toggle = React.useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (error) {
      if (error instanceof Error) report(error);
    }
  }, [report]);
  return [active, document.fullscreenEnabled ? toggle : false] as const;
}

function onFullscreenChange(update: () => void) {
  document.addEventListener("fullscreenchange", update);
  return () => document.removeEventListener("fullscreenchange", update);
}
