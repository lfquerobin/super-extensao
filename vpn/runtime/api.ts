import type { Session } from "./account/Session";
import { broadcastMessage, type ExtensionUpdate } from "./tools/broadcastMessage";
import { getUpdateError, setUpdateError } from "./tools/update";
import { httpClient, presentHttpError } from "./httpClient";

export type ResponseResult = ArrayBuffer | Record<string, unknown>;
export interface ApiError {
  Code: number;
  Error: string;
  httpStatus: number;
  Warning?: boolean;
  authRetried?: boolean;
  Details?: Record<string, unknown>;
}
type Failure = Partial<ApiError> & {status?: number; name?: string; message?: string};
function inspect(value: unknown): Failure {
  return value && typeof value === "object" ? value as Failure : {};
}

export function isNetworkError(value: unknown) {
  const {name, message} = inspect(value);
  return name === "NetworkError" || /^(NetworkError |(?:TypeError: )?Failed to fetch)/.test(message || "");
}
export function isNotModified(value: unknown) {
  const {status, httpStatus} = inspect(value);
  return status === 304 || httpStatus === 304;
}
export const isUnauthorizedError = (e: unknown): e is ApiError => inspect(e).httpStatus === 401;
export const isForbiddenError = (e: unknown) => inspect(e).httpStatus === 403;
export const isInvalidTokenError = (e: unknown) => isUnauthorizedError(e) && inspect(e).Code === 401;
export const needsLogout = (e: unknown) => [2027, 2028].includes(inspect(e).Code ?? 0);
export const isRetriableError = (e: unknown) => [429, 503].includes(inspect(e).Code ?? 0);

export function jsonRequest(method: string, payload: unknown, custom: Record<string,string> = {}): RequestInit {
  const mime = "application/json";
  return {method, body: JSON.stringify(payload), headers: {Accept: mime, "Content-Type": mime, ...custom}};
}

export async function fetchApi(path: string, init?: RequestInit, base?: string, account?: Session) {
  return httpClient.raw(path, init, base, account).catch(failure => { throw presentHttpError(failure); });
}

function upgradeRequired(error: ApiError): never {
  broadcastMessage<ExtensionUpdate>("updateExtension", {error});
  throw error;
}

export async function fetchJson<T, D extends ResponseResult = ResponseResult>(
  path: string, init?: RequestInit, base?: string, decode?: (response: Response, data: D) => T,
): Promise<T> {
  const pending = await getUpdateError();
  if (pending) return upgradeRequired(pending);
  try {
    return await httpClient.json<T,D>(path, init, base, decode);
  } catch (error) {
    if (inspect(error).Code !== 5003) throw presentHttpError(error);
    setUpdateError(error as ApiError);
    return upgradeRequired(error as ApiError);
  }
}
