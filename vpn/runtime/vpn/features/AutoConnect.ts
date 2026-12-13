import { autoConnectEnabled } from "../../config";
import { featureEntry } from "../feature-storage";
import { preference } from "./preference";

export const AutoConnect = preference("auto-connect", featureEntry("auto-connect"), {value:autoConnectEnabled}, autoConnectEnabled);
