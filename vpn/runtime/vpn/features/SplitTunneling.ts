import { splitTunnelingEnabled } from "../../config";
import { featureEntry } from "../feature-storage";
import { preference } from "./preference";
import type { StoredWebsiteFilterList } from "../WebsiteFilter";

export const SplitTunneling = preference<StoredWebsiteFilterList>(
  "split-tunneling", featureEntry("split-tunneling"), {value:[]}, splitTunnelingEnabled,
);
