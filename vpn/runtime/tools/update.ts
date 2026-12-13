import type { ApiError } from "../api";
import { appVersion } from "../config";
import { storage } from "./storage";
import { triggerPromise } from "./triggerPromise";

type Notice = {version: string; time: number; error: ApiError};
const record = storage.item<Notice>("upgrade-error");
let notice: Notice | undefined;

export function setUpdateError(error: ApiError) {
  notice = {time: Date.now(), version:appVersion, error};
  triggerPromise(record.set(notice));
}

export async function getUpdateError() {
  const stored = notice || await record.get();
  const active = notice || stored;
  if (!active) return undefined;
  if (appVersion !== active.version || !Number.isFinite(active.time) || Date.now() - active.time > 7200000) {
    notice = undefined;
    triggerPromise(record.remove());
    return undefined;
  }
  return active.error;
}
