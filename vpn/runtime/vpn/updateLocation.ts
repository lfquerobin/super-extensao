import { getLocation } from "../account/getLocation";
import { RefreshTokenError } from "../account/RefreshTokenError";
import { getLocationRefreshInterval } from "../intervals";
import { setJitterInterval } from "../tools/delay";
import { logOut } from "../state";
import { handleError } from "../tools/failures";

export function updateLocation() {
  const interval = getLocationRefreshInterval();
  function refresh() {
    void getLocation().catch(error => {
      if (error instanceof RefreshTokenError || error?.logout) logOut(false);
      else handleError(error);
    });
  }
  setJitterInterval(interval, interval * 0.1, refresh);
  const device = navigator as Navigator & {connection?: EventTarget};
  device.connection?.addEventListener("change", refresh);
}
