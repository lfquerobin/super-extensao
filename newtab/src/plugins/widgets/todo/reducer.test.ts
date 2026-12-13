import { visibleTasks } from "./types";

describe("existing task lists", () => {
  const tasks = [
    { id: "1", contents: "First", completed: false },
    { id: "2", contents: "Second", completed: false },
    { id: "3", contents: "Done", completed: true },
  ];
  test("completed tasks can be hidden without removing them", () => {
    expect(visibleTasks(tasks, false, 0)).toEqual(tasks.slice(0, 2));
    expect(visibleTasks(tasks, true, 0)).toEqual(tasks);
  });
  test("the visible limit applies after filtering", () => {
    expect(visibleTasks(tasks, false, 1)).toEqual([tasks[1]]);
    expect(visibleTasks(tasks, true, 1)).toEqual([tasks[2]]);
  });
});
