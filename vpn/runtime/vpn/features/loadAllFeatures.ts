import { SecureCore } from "./SecureCore";
import { Notification } from "./Notification";
import { AutoConnect } from "./AutoConnect";
import { PreventWebrtcLeak } from "./PreventWebrtcLeak";
import { SplitTunneling } from "./SplitTunneling";
import { Recents } from "./Recents";

async function read<F extends { getConfig(): Promise<object> }>(pending: Promise<F>) {
  const feature = await pending;
  const config = await feature.getConfig() as Awaited<ReturnType<F["getConfig"]>>;
  return { feature, config };
}

export async function loadAllFeatures() {
  const [secureCore, notification, autoConnect, preventWebrtcLeak, splitTunneling, recents] =
    await Promise.all([
      read(SecureCore.create()), read(Notification.create()), read(AutoConnect.create()),
      read(PreventWebrtcLeak.create()), read(SplitTunneling.create()), read(Recents.create()),
    ]);
  return { secureCore, notification, autoConnect, preventWebrtcLeak, splitTunneling, recents };
}
