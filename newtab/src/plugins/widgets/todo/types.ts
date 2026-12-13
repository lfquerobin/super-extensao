import type { API } from "../../types";
export type Task = { id: string; contents: string; completed: boolean };
type Options = { show: number; keyBind?: string; items: Task[] };
export const defaultData: Options = { show: 3, keyBind: "T", items: [] };
export type Props = API<Options>;
export function visibleTasks(items: Task[], completed: boolean, limit: number) {
  const matching = completed ? items : items.filter((item) => !item.completed);
  return limit > 0 ? matching.slice(-limit) : matching;
}
