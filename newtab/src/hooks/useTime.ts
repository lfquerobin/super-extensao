import { useContext } from "react";

import { DisplayTimeContext, TimeContext } from "../contexts/time";

export function useTime(type: "absolute" | "zoned" = "zoned") {
  return useContext(TimeContext)[type];
}

export function useDisplayTime(type: "absolute" | "zoned" = "zoned") {
  return useContext(DisplayTimeContext)[type];
}
