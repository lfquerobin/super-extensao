import { timeoutAfter } from "../../tools/delay";
import { sendMessageToBackground } from "../../tools/sendMessageToBackground";
import { BackgroundData } from "../../messaging/MessageType";
import { InitUserError } from "../InitUserError";
import type { PmUser } from "./PmUser";

export function getPmUserFromBackground(deadline = 30_000) {
  return timeoutAfter(sendMessageToBackground<PmUser>(BackgroundData.PM_USER), deadline, "VpnWorkerTimedOut", InitUserError);
}
