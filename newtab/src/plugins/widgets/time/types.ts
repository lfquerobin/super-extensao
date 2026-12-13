import type { API } from "../../types";

interface ClockPreferences {
  name?: string;
  timeZone: string | null;
  mode: "digital" | "analogue";
  hour12: boolean;
  showDayPeriod?: boolean;
  showSeconds: boolean;
  showMinutes: boolean;
  showDate: boolean;
}
export const defaultData: ClockPreferences = {
  timeZone: null, mode: "digital", hour12: false, showDayPeriod: true,
  showSeconds: false, showMinutes: true, showDate: false,
};
export type Props = API<ClockPreferences>;
