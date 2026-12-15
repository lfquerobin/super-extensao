import type { Session } from "./Session";
import { sessionStore } from "./sessionStore";
import { readSession } from "./readSession";
import { RefreshTokenError } from "./RefreshTokenError";
import { fetchJson, jsonRequest } from "../api";
import { StateChange } from "../messaging/MessageType";
import { sendMessageToBackground } from "../tools/sendMessageToBackground";
import { triggerPromise } from "../tools/triggerPromise";

export async function hasRefreshToken(account?: Session) {
  const current = account ?? await readSession();
  return Boolean(current.refreshToken);
}

async function exchange(account: Session): Promise<Session> {
  const {uid, refreshToken, redirectURI} = account;
  if (!uid || !refreshToken) throw new RefreshTokenError();
  const body = {
    ResponseType: "token",
    GrantType: "refresh_token",
    UID: uid,
    RefreshToken: refreshToken,
    RedirectURI: redirectURI || "https://protonvpn.com",
  };
  try {
    const response = await fetchJson<{AccessToken:string; RefreshToken:string}>(
      "auth/refresh", jsonRequest("POST", body, {"x-pm-uid": uid}),
    );
    if (typeof response?.AccessToken !== "string" || !response.AccessToken.trim() ||
        typeof response.RefreshToken !== "string" || !response.RefreshToken.trim())
      throw new Error("VpnInvalidSessionResponse");
    return {...account, accessToken:response.AccessToken, refreshToken:response.RefreshToken};
  } catch (reason) {
    if ((reason as {Code?:number})?.Code !== 10013) throw reason;
    const active = await readSession();
    if (active.uid !== uid || active.refreshToken !== refreshToken) throw reason;
    triggerPromise(sendMessageToBackground(StateChange.SIGN_OUT));
    throw new RefreshTokenError("VpnSessionUnavailable");
  }
}

export async function refreshToken(expected?: Session) {
  try {
    return await sessionStore.refresh(exchange, expected);
  } catch (error) {
    if (error instanceof Error && error.message === "VpnSessionUnavailable") throw new RefreshTokenError();
    throw error;
  }
}
