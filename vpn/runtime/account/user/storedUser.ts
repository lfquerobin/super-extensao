import { storage, sessionDataStorageType, type AccountSnapshot } from "../../tools/storage";
import type { User, UserResult } from "./User";

type Snapshot = AccountSnapshot<User | UserResult>;
export const storedUser = storage.selfItem<Snapshot>("user", sessionDataStorageType);
