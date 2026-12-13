import { storage } from "../../tools/storage";
import { preference } from "./preference";

export const Recents = preference("recents", storage.item<{value:boolean}>("recents"), {value:true});
