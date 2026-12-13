import { handleError } from "./failures";

export function triggerPromise(result: unknown): void {
  void Promise.resolve(result).catch(handleError);
}

export function catchPromise(result: unknown): void {
  void Promise.resolve(result).catch(() => undefined);
}
