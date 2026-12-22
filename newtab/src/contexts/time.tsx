/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { utcToZonedTime } from "date-fns-tz";
import { zonedTime } from "../../engine/time";
import { useValue } from "../lib/db/react";
import { db } from "../db/state";

const initial = new Date();
export const TimeContext = React.createContext({ absolute: initial, zoned: initial });

// Background refreshes (weather, rotating photos and reading) still need time
// while hidden. Only the display widgets can safely pause their subscriptions.
export const DisplayTimeContext = React.createContext({ absolute: initial, zoned: initial });

export default function ClockService({ children }: { children: React.ReactNode }) {
  const zone = useValue(db, "timeZone");
  const [absolute, tick] = React.useState(() => new Date());
  const [display, updateDisplay] = React.useState(absolute);
  React.useEffect(() => {
    // Re-align each tick with the next wall-clock second. A suspended tab
    // must jump to the current instant when the user comes back.
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      const current = new Date();
      tick(current);
      if (!document.hidden) updateDisplay(current);
      timer = window.setTimeout(schedule, 1000 - current.getMilliseconds());
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, []);
  const at = React.useCallback((instant: Date) => ({
    absolute: instant, zoned: zonedTime(instant, zone, utcToZonedTime),
  }), [zone]);
  const visible = React.useMemo(() => at(display), [display, at]);
  const value = React.useMemo(() => absolute === display ? visible : at(absolute), [absolute, display, visible, at]);
  return <TimeContext.Provider value={value}>
    <DisplayTimeContext.Provider value={visible}>{children}</DisplayTimeContext.Provider>
  </TimeContext.Provider>;
}
