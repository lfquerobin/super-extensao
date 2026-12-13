import { secureCoreEnabled } from "../../config";
import { featureEntry } from "../feature-storage";
import { preference } from "./preference";

export const SecureCore = preference("secure-core", featureEntry("secure-core"), {value:false}, secureCoreEnabled);
