/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";

type Panels = { errors: boolean; settings: boolean; pending: number };
type Command = "errors" | "settings" | "begin" | "finish";
const initial: Panels = { errors: false, settings: false, pending: 0 };
function transition(state: Panels, command: Command): Panels {
  switch (command) {
    case "begin": return { ...state, pending: state.pending + 1 };
    case "finish": return state.pending ? { ...state, pending: state.pending - 1 } : state;
    default: return { ...state, [command]: !state[command] };
  }
}
function actions(dispatch: React.Dispatch<Command>) {
  return {
    toggleSettings: () => dispatch("settings"),
    toggleErrors: () => dispatch("errors"),
    pushLoader: () => dispatch("begin"),
    popLoader: () => dispatch("finish"),
  };
}
export const UiContext = React.createContext({ ...initial, ...actions(() => {}) });

export default function UserInterface({ children }: { children: React.ReactNode }) {
  const [panels, send] = React.useReducer(transition, initial);
  const api = React.useMemo(() => actions(send), [send]);
  const value = React.useMemo(() => ({ ...panels, ...api }), [panels, api]);
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}
