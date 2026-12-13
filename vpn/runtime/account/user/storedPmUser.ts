import { storage, sessionDataStorageType, type AccountSnapshot } from "../../tools/storage";
import type { PmUser, PmUserResult } from "./PmUser";

type Snapshot = AccountSnapshot<PmUser | PmUserResult>;
export const storedPmUser = storage.item<Snapshot>("pmUser", sessionDataStorageType);
