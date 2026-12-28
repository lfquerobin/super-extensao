import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { visibleTasks } from "./types";

describe("existing task lists", () => {
  const tasks = [
    { id: "1", contents: "First", completed: false },
    { id: "2", contents: "Second", completed: false },
    { id: "3", contents: "Done", completed: true },
  ];
  test("completed tasks can be hidden without removing them", () => {
    assert.deepEqual(visibleTasks(tasks, false, 0), tasks.slice(0, 2));
    assert.deepEqual(visibleTasks(tasks, true, 0), tasks);
  });
  test("the visible limit applies after filtering", () => {
    assert.deepEqual(visibleTasks(tasks, false, 1), [tasks[1]]);
    assert.deepEqual(visibleTasks(tasks, true, 1), [tasks[2]]);
  });
});
