"use background";
import { loginFlow } from "../account/loginFlow";
import type { LoginOptions } from "../../engine/login";
import { readSession } from "../account/readSession";
import { getFreshUser } from "../account/user/getUser";
import { getPmUser } from "../account/user/getPmUser";
import { createSession } from "../account/createSession";
import { privacyController } from "../webrtc/privacyController";
import { WebRTCState } from "../webrtc/state";
import { PreventWebrtcLeak } from "../vpn/features/PreventWebrtcLeak";
import { connectionLifecycle, getCurrentState, connectLogical, disconnect,
  getConnectionSnapshot, logOut } from "../state";
import { BackgroundAction, BackgroundData, PermissionGrant, SettingChange, StateChange,
  type BackgroundMessage } from "./MessageType";
import { setupHandleProxyRequest } from "../tools/setupHandleProxyRequest";
import { getProtectionStatus, retryProtection } from "../vpn/protectionPage";

async function applyPrivacy(preference: unknown) {
  if (!Object.values(WebRTCState).includes(preference as WebRTCState))
    throw new Error("VpnWebRTCInvalidState");
  const valid = connectionLifecycle.guard();
  const protectedSession = getCurrentState().name === "on";
  if (protectedSession) await (await PreventWebrtcLeak.create()).getConfig();
  return valid() && privacyController.apply(protectedSession ? WebRTCState.DISABLED : WebRTCState.CLEAR);
}

export async function routeMessage({type,data}: {type: BackgroundMessage; data?:unknown}) {
  switch (type) {
    case BackgroundAction.SET_WEBRTC:
      return applyPrivacy(data);
    case BackgroundAction.BEGIN_LOGIN:
      return loginFlow.begin(data as LoginOptions);
    case BackgroundAction.PROTECTION_STATUS:
      return getProtectionStatus();
    case BackgroundAction.RETRY_PROTECTION:
      return retryProtection(data === "fastest" ? "fastest" : undefined);
    case BackgroundData.CONNECTION_STATE:
      return getConnectionSnapshot();
    case BackgroundData.STATE: {
      const {server,blocked,starting,error} = getCurrentState().data;
      return {server,blocked,starting,error};
    }
    case BackgroundData.USER:
    case BackgroundData.PM_USER:
      if (!(await readSession()).uid) throw new Error("No session");
      if (type === BackgroundData.USER) return getFreshUser();
      return getPmUser(true);
    case StateChange.SIGN_OUT:
    case StateChange.SWITCH_ACCOUNT:
      logOut(type === StateChange.SIGN_OUT);
      return createSession();
    case StateChange.CONNECT: {
      const {logical,server,splitTunneling} = data as {
        logical: Parameters<typeof connectLogical>[0];
        server: Parameters<typeof connectLogical>[1];
        splitTunneling?: Parameters<typeof connectLogical>[2];
      };
      return connectLogical(logical,server,splitTunneling);
    }
    case StateChange.DISCONNECT:
      return disconnect();
    case StateChange.CONNECTING:
      return getCurrentState().checkConnectingState?.((data as {connectionAttemptTime:number}).connectionAttemptTime);
    case SettingChange.BYPASS_LIST:
      return getCurrentState().setOption?.(type, data as NonNullable<Parameters<typeof connectLogical>[2]>);
    case BackgroundAction.FORGET_ERROR:
      delete getCurrentState().data.error;
      return;
    case PermissionGrant.PROXY:
      setupHandleProxyRequest();
      return;
    default:
      // Account forks are handled only by the validated account relay.
      return;
  }
}
