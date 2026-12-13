import { PreventWebrtcLeak } from "../vpn/features/PreventWebrtcLeak";
import { setWebRTCState } from "./setWebRTCState";
import { WebRTCState } from "./state";

export async function preventLeak(enabled?:boolean) {
  const required = enabled ?? (await (await PreventWebrtcLeak.create()).getConfig()).value;
  if (!required) {
    await setWebRTCState(WebRTCState.CLEAR);
    return;
  }
  if (!await setWebRTCState(WebRTCState.DISABLED)) throw new Error("VpnWebRTCProtectionUnavailable");
}
