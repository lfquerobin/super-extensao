import { storage, type CacheWrappedValue } from "../tools/storage";
import { filterByChoice } from "../../engine/selection";
import { Recents } from "./features/Recents";
import { lastChoicesMemoryLimit } from "../config";
import type { Logical } from "./Logical";

export interface Choice {
  connected: boolean;
  logicalId?: string | number;
  pick?: "random" | "fastest" | "closest";
  tier?: number;
  city?: string | null;
  exitCountry?: string;
  entryCountry?: string;
  excludedFeatures?: number;
  requiredFeatures?: number;
  filter?: "other";
}
type Saved = CacheWrappedValue<Choice>;
const selected = storage.item<Saved>("last-choice");
const history = storage.item<CacheWrappedValue<Saved[]>>("last-choices");
const identity = (choice: Choice) => JSON.stringify([
  choice.logicalId, choice.pick, choice.tier, choice.city, choice.entryCountry,
  choice.exitCountry, choice.requiredFeatures, choice.excludedFeatures,
]);

let tail = Promise.resolve();
function serialize(operation: () => Promise<void>) {
  const result = tail.then(operation);
  tail = result.catch(() => undefined);
  return result;
}
export const forgetLastChoice = () => serialize(() => selected.remove());
export const forgetLastChoices = () => serialize(() => history.remove());

export function setLastChoice(choice: Choice) {
  const snapshot = {...choice};
  return serialize(async () => {
    await selected.setValue(snapshot);
    if (!snapshot.connected || !(await (await Recents.create()).getConfig()).value) return;
    await history.transactionValue(rows => {
      const remaining = rows.filter(row => identity(row.value) !== identity(snapshot));
      remaining.push({time: Date.now(), value:snapshot});
      return remaining.slice(-lastChoicesMemoryLimit);
    }, [] as Saved[]);
  });
}

export async function getLastChoice(): Promise<Choice> {
  await tail;
  return (await selected.get())?.value ?? {connected:false};
}

export async function getLastChoices(): Promise<Choice[]> {
  await tail;
  const rows = (await history.get())?.value ?? [];
  return rows.slice(-lastChoicesMemoryLimit).reverse().map(row => row.value);
}

export function getLogicalsFilteredByChoice(list: Logical[], choice: Choice, lookup?: (id: Logical["ID"]) => Logical[]) {
  const options = lookup && choice.logicalId !== undefined ? lookup(choice.logicalId) : list;
  return filterByChoice(options, choice);
}
