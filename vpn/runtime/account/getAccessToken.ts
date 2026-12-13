import { readSession } from "./readSession";
import { refreshToken } from "./refreshToken";

export async function getAccessToken() {
  const session = await readSession();
  if (session.accessToken) return session.accessToken;
  return (await refreshToken(session)).accessToken;
}
