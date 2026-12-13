import { Storage, storage, type CacheWrappedValue } from "../tools/storage";
import type { ProxyServer } from "./ConnectionState";

export const connectedServer = storage.item<CacheWrappedValue<ProxyServer | undefined>>("connectedServer",Storage.SESSION);
