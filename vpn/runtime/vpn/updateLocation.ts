import { getLocation } from "../account/getLocation";
import { RefreshTokenError } from "../account/RefreshTokenError";
import { getLocationRefreshInterval } from "../intervals";
import { setJitterInterval } from "../tools/delay";
import { logOut } from "../state";
import { handleError } from "../tools/failures";

let listening = false;
let refreshing = false;

async function refreshOnce() {
  if (refreshing) return;
  refreshing = true;
  try {
    await getLocation();
  } catch (reason) {
    const expired = reason instanceof RefreshTokenError ||
      (reason as { logout?: boolean } | null)?.logout;
    if (expired) logOut(false);
    else handleError(reason);
  } finally {
    refreshing = false;
  }
}

export function updateLocation() {
  if (listening) return;
  const period = getLocationRefreshInterval();
  const wake = () => { void refreshOnce().catch(handleError); };
  setJitterInterval(period, period * 0.1, wake);
  listening = true;
  const { connection } = navigator as Navigator & { connection?: EventTarget };
  connection?.addEventListener("change", wake);
}
