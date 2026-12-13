import type { API } from "../../types";
import { t } from "../../../locales/ui";
interface Location { city: string; country: string; ip: string }
export type IpData = Location & { timestamp: number };
type Preferences = Location & { refreshInterval: number; displayCountry: boolean; displayCity: boolean };
export type Props = API<Preferences, IpData>;
export const defaultData: Preferences = {
  refreshInterval: 5, displayCity: true, displayCountry: true, city: "", country: "",
  get ip() { return t("Checking your public IP…"); },
};
