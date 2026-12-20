import { UiInlineInput, UiSurfaceButton } from "../../../ui";
import React, { useState } from "react";
import { Icon } from "../../../views/shared";
import { t } from "../../../locales/ui";
import { useKeyPress } from "../../../hooks";
import { Props, defaultData, Task, visibleTasks } from "./types";
import "./TodoList.sass";

export default function Todo({ data, setData }: Props) {
  const state = { ...defaultData, ...data };
  const { items, show, keyBind = "T" } = state;
  const [completed, toggle] = useState(false);
  const [all, showAll] = useState(false);
  const [adding, add] = useState(false);
  const save = (items: Task[]) => setData({ ...state, items });
  useKeyPress(
    (e) => {
      if (e.repeat || e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      add(true);
    },
    [keyBind.toUpperCase(), keyBind.toLowerCase()]
  );
  const list = visibleTasks(items, completed, 0);
  return (
    <div className="Todo">
      <div className="TodoList">
        {visibleTasks(list, true, all ? 0 : show).map((item) => {
          const patch = (change: Partial<Task>) =>
            save(items.map((entry) => (entry.id === item.id ? { ...entry, ...change } : entry)));
          const remove = () => save(items.filter((entry) => entry.id !== item.id));
          return (
            <div className="TodoItem" key={item.id}>
              <UiSurfaceButton
                title={t("Task completed")}
                aria-pressed={item.completed}
                onClick={() => patch({ completed: !item.completed })}
              >
                <Icon name={item.completed ? "check-circle" : "circle"} />
              </UiSurfaceButton>
              <UiInlineInput
                aria-label={t("Task")}
                defaultValue={item.contents}
                key={item.contents}
                style={{ width: Math.max(4, item.contents.length + 1) + "ch" }}
                onBlur={(e) => {
                  const contents = e.currentTarget.value;
                  if (!contents.trim()) remove();
                  else if (contents !== item.contents) patch({ contents });
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Escape") e.currentTarget.value = item.contents;
                  if (["Enter", "Escape"].includes(e.key)) {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
              />
              <UiSurfaceButton title={t("Remove task")} onClick={remove}>
                <Icon name="x" />
              </UiSurfaceButton>
            </div>
          );
        })}
        {adding && (
          <UiInlineInput
            autoFocus
            aria-label={t("Add task")}
            onBlur={(e) => {
              const contents = e.currentTarget.value;
              if (contents.trim()) save([...items, { id: crypto.randomUUID(), contents, completed: false }]);
              add(false);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape") e.currentTarget.value = "";
              if (e.key === "Escape" || e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
        )}
      </div>
      <div>
        <UiSurfaceButton title={t("Add task")} onClick={() => add(true)}>
          <Icon name="plus" />
        </UiSurfaceButton>
        <UiSurfaceButton title={t("Show completed tasks")} aria-pressed={completed} onClick={() => toggle(!completed)}>
          <Icon name={completed ? "check-circle" : "circle"} />
        </UiSurfaceButton>
        {show > 0 && list.length > show && (
          <UiSurfaceButton title={t("Show all tasks")} aria-expanded={all} onClick={() => showAll(!all)}>
            <Icon name={all ? "chevron-up" : "chevron-down"} />
          </UiSurfaceButton>
        )}
      </div>
    </div>
  );
}
