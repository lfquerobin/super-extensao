import { getRuntime } from "./tools/getRuntime";
import { BackgroundData } from "./messaging/MessageType";
import { canAccessPaidServers } from "./account/user/canAccessPaidServers";

let paid = false;
getRuntime()?.onMessage.addListener((message: any) => {
  if (message?.event === BackgroundData.USER) paid = canAccessPaidServers(message.user);
  return false;
});

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
export const getActivityCheckInterval = () => 20_000;
export const getLocationRefreshInterval = () => (paid ? 10 : 30) * minute;
export const getLogicalCheckUpRefreshInterval = () => (paid ? 5 : 20) * minute;
export const getLogicalLoadsRefreshInterval = () => paid ? 15 * minute : hour;
export const getLogicalsTTL = () => paid ? 6 * hour : day;
export const getLogicalsBlockingUpdateTTL = () => 8 * getLogicalsTTL();
export const getUserTTL = () => (paid ? 10 : 20) * minute;
export const getPmUserTTL = getUserTTL;
export const getUserBlockingUpdateTTL = () => 3 * day;
export const getFeatureFlagTTL = getLogicalsTTL;
export const getIdleThreshold = () => (paid ? 7 : 3) * day;
