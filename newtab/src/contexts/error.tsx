/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";

type Notice = Pick<Error, "message">;
type Log = { errors: Notice[]; push: React.Dispatch<Notice> };
export const ErrorContext = React.createContext<Log>({ errors: [], push: () => {} });

export default function Notifications({ children }: { children: React.ReactNode }) {
  const [errors, push] = React.useReducer((items: Notice[], notice: Notice) =>
    [...items, { message: notice.message }], []);
  const value = React.useMemo(() => ({ errors, push }), [errors]);
  return <ErrorContext.Provider value={value}>{children}</ErrorContext.Provider>;
}

export function usePushError() {
  return React.useContext(ErrorContext).push;
}
