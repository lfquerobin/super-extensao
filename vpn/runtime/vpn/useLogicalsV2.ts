import { getFeatureFlag } from "../featureFlag/getFeatureFlag";

export const useLogicalsV2 = () => getFeatureFlag("BinaryServerStatus");
