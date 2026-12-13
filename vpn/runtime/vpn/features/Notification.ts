import { featureEntry } from "../feature-storage";
import { preference } from "./preference";

export const Notification = preference("notification", featureEntry("notification"), {value:true});
