import { getLocale } from "../../tools/locale";
import { featureEntry } from "../feature-storage";
import { getFeatureConfig } from "./getFeatureConfig";

export class PreventWebrtcLeak {
  static async create() {
    await getFeatureConfig("prevent-webrtc-leak");
    return new PreventWebrtcLeak();
  }
  isAvailable() { return true; }
  isControllable() { return false; }
  async getConfig() { return {value:true}; }
  getCacheItem() { return featureEntry("prevent-webrtc-leak"); }
  getControlMessage() {
    return getLocale().toLowerCase().startsWith("pt")
      ? "Obrigatória para proteger a conexão VPN."
      : "Required to protect the VPN connection.";
  }
}
