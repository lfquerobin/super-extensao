/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { utcToZonedTime } from "date-fns-tz";
import { zonedTime } from "../../engine/time";
import { useValue } from "../lib/db/react";
import { db } from "../db/state";

const initial = new Date();
export const TimeContext = React.createContext({ absolute: initial, zoned: initial });

export default function ClockService({ children }: { children: React.ReactNode }) {
  const zone = useValue(db, "timeZone");
  const [absolute, tick] = React.useState(() => new Date());
  React.useEffect(() => {
    // Re-align each tick with the next wall-clock second. A suspended tab
    // must jump to the current instant when the user comes back.
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      const current = new Date();
      tick(current);
      timer = window.setTimeout(schedule, 1000 - current.getMilliseconds());
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, []);
  const value = React.useMemo(() => ({
    absolute,
    zoned: zonedTime(absolute, zone, utcToZonedTime),
  }), [absolute, zone]);
  return <TimeContext.Provider value={value}>{children}</TimeContext.Provider>;
}
